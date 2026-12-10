//! Publish a staged set of files while preserving everything outside Studio's manifest.

use crate::util::{load_json_object, pretty, safe_rel_path};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

pub(super) const MARKER: &str = "ostimvn-studio.json";

// Export, install and the MCP binary-file endpoint share the same output folders.
pub(super) static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(super) fn stage(root: &Path) -> io::Result<TempDir> {
    fs::create_dir_all(root)?;
    tempfile::Builder::new().prefix(".ostimvn-studio-").tempdir_in(root)
}

fn conflict(message: impl Into<String>) -> io::Error {
    io::Error::new(ErrorKind::AlreadyExists, message.into())
}

fn metadata(path: &Path) -> io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(m) => {
            #[cfg(windows)]
            let reparse = {
                use std::os::windows::fs::MetadataExt;
                m.file_attributes() & 0x400 != 0
            };
            #[cfg(not(windows))]
            let reparse = m.file_type().is_symlink();
            if reparse {
                return Err(conflict(format!("{} is a link", path.display())));
            }
            Ok(Some(m))
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

fn key(path: &str) -> String {
    if cfg!(windows) { path.to_lowercase() } else { path.to_owned() }
}

fn valid_file(path: &str) -> bool {
    !path.contains('\\') && !path.eq_ignore_ascii_case(MARKER) && safe_rel_path(path).is_some()
}

pub(super) fn manifest(dir: &Path) -> io::Result<Option<Vec<String>>> {
    if let Some(m) = metadata(dir)? {
        if !m.is_dir() {
            return Err(conflict(format!("{} is a file", dir.display())));
        }
    }
    let path = dir.join(MARKER);
    if metadata(&path)?.is_none() {
        return Ok(None);
    }
    let invalid = || conflict(format!("{} has an invalid Studio manifest", dir.display()));
    let m = load_json_object(&path).map_err(|_| invalid())?;
    if m.get("studio").and_then(Value::as_bool) != Some(true) {
        return Err(invalid());
    }
    let mut seen = HashSet::new();
    m.get("files").and_then(Value::as_array).ok_or_else(invalid)?.iter()
        .map(|f| f.as_str().filter(|f| valid_file(f) && seen.insert(key(f))).map(str::to_owned).ok_or_else(invalid))
        .collect::<io::Result<_>>().map(Some)
}

// Validate every ancestor before accessing a managed file, including Windows junctions.
fn file(dir: &Path, rel: &str) -> io::Result<Option<PathBuf>> {
    let mut path = dir.to_owned();
    let mut parts = rel.split('/').peekable();
    while let Some(part) = parts.next() {
        path.push(part);
        let Some(m) = metadata(&path)? else { return Ok(None) };
        if (parts.peek().is_some() && !m.is_dir()) || (parts.peek().is_none() && !m.is_file()) {
            return Err(conflict(format!("{} blocks a Studio output path", path.display())));
        }
    }
    Ok(Some(path))
}

pub(super) fn copy_files(src: &Path, dst: &Path, files: &[String]) -> io::Result<()> {
    for f in files {
        let from = file(src, f)?.ok_or_else(|| io::Error::new(ErrorKind::NotFound, format!("Missing exported file {f}")))?;
        let to = dst.join(f);
        fs::create_dir_all(to.parent().unwrap())?;
        fs::copy(from, to)?;
    }
    Ok(())
}

fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to.parent().unwrap())?;
    fs::rename(from, to)
}

pub(super) fn publish(payload: TempDir, dst: &Path, name: &str, files: &[String], old: Option<&[String]>) -> io::Result<()> {
    let mut seen = HashSet::new();
    if files.iter().any(|f| !valid_file(f) || !seen.insert(key(f))) {
        return Err(conflict("The export contains duplicate or invalid file paths."));
    }
    fs::write(payload.path().join(MARKER), pretty(&json!({ "studio": true, "name": name, "files": files })))?;
    if metadata(dst)?.is_none() {
        return fs::rename(payload.path(), dst);
    }

    let old_files: HashSet<_> = old.unwrap_or_default().iter().map(|f| key(f)).collect();
    for f in files {
        if file(dst, f)?.is_some() && !old_files.contains(&key(f)) {
            return Err(conflict(format!("{f} is already there and has no Studio ownership record. Choose a new folder name.")));
        }
    }
    let mut previous = Vec::new();
    if let Some(old) = old {
        for f in old.iter().map(String::as_str).chain([MARKER]) {
            if let Some(path) = file(dst, f)? {
                previous.push((path, f));
            }
        }
    }

    // Move only owned files out of the way. Keep them until every staged file is in place.
    let backup = stage(dst.parent().unwrap())?;
    let mut moved = Vec::new();
    let mut placed = Vec::new();
    let result = (|| {
        for (path, f) in previous {
            let to = backup.path().join(f);
            move_file(&path, &to)?;
            moved.push((to, path));
        }
        for f in files.iter().map(String::as_str).chain([MARKER]) {
            let from = payload.path().join(f);
            let to = dst.join(f);
            move_file(&from, &to)?;
            placed.push((to, from));
        }
        Ok(())
    })();
    if let Err(e) = result {
        let mut restored = true;
        for (from, to) in placed.into_iter().rev().chain(moved.into_iter().rev()) {
            restored &= move_file(&from, &to).is_ok();
        }
        if !restored {
            let recovery = backup.keep();
            return Err(io::Error::other(format!("{e}. Previous files that could not be restored are in {}", recovery.display())));
        }
        return Err(e);
    }
    // Empty formerly managed directories are dispensable. remove_dir leaves hand-added files alone.
    for f in old.unwrap_or_default() {
        let mut path = dst.join(f);
        while path.pop() && path != dst {
            if fs::remove_dir(&path).is_err() {
                break;
            }
        }
    }
    Ok(())
}
