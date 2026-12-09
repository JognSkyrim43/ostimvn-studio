//! The web files and bundled packs embedded in the exe (build.rs), unpacked once per build into
//! `<state>/bundled/<hash>/`. Older unpacked builds are removed.

use std::path::{Path, PathBuf};

mod embedded {
    include!(concat!(env!("OUT_DIR"), "/assets.rs"));
}

pub fn hash() -> &'static str {
    embedded::HASH
}

/// One embedded file by its path (`view/...`, `ui/...`).
pub fn file(rel: &str) -> Option<&'static [u8]> {
    embedded::FILES.iter().find(|(r, _)| *r == rel).map(|(_, b)| *b)
}

/// Unpacks the embedded files under `state/bundled/` (once for each build) and returns that folder.
pub fn unpack(state: &Path) -> std::io::Result<PathBuf> {
    let base = state.join("bundled");
    let dir = base.join(embedded::HASH);
    let done = dir.join(".complete");
    if !done.exists() {
        if dir.exists() {
            std::fs::remove_dir_all(&dir)?;
        }
        for (rel, bytes) in embedded::FILES {
            let to = dir.join(rel);
            if let Some(p) = to.parent() {
                std::fs::create_dir_all(p)?;
            }
            std::fs::write(&to, bytes)?;
        }
        std::fs::write(&done, b"")?;
    }
    if let Ok(rd) = std::fs::read_dir(&base) {
        for e in rd.flatten() {
            if e.file_name() != embedded::HASH {
                let _ = std::fs::remove_dir_all(e.path());
            }
        }
    }
    Ok(dir)
}
