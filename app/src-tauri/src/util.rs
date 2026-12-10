//! Small helpers shared by the server modules: JSON files, stamps, name rules.

use serde_json::{json, Map, Value};
use sha1::{Digest, Sha1};
use std::path::{Path, PathBuf};

/// A JSON object from a file, or an error message. A UTF-8 BOM is fine (the game's parser skips it).
pub fn load_json_object(path: &Path) -> Result<Map<String, Value>, String> {
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes)).into_owned();
    match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(_) => Err("the file is not a JSON object { \"script id\": script }".into()),
        Err(e) => Err(e.to_string()),
    }
}

/// An object from a file, or an empty one when it is missing or does not load.
pub fn read_json(path: &Path) -> Map<String, Value> {
    load_json_object(path).unwrap_or_default()
}

/// Pretty JSON as the Studio writes it: 2 spaces, UTF-8 (no escapes), LF, a newline at the end.
pub fn pretty(v: &Value) -> String {
    let mut s = serde_json::to_string_pretty(v).unwrap_or_else(|_| "{}".into());
    s.push('\n');
    s
}

/// The hash the Studio sends back on save, to find changes made on disk since it loaded the file.
pub fn file_stamp(path: &Path) -> Value {
    let Ok(data) = std::fs::read(path) else { return Value::Null };
    let hash = Sha1::digest(&data).iter().map(|b| format!("{b:02x}")).collect::<String>();
    let mtime = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0.0, |d| d.as_secs_f64());
    json!({ "hash": hash, "mtime": mtime })
}

/// A mod folder name: letters, digits, spaces and . _ ( ) & ' + -, no slashes, up to 80, not ending in a dot or space.
pub fn safe_mod_name(n: &str) -> bool {
    let mut chars = n.chars();
    let Some(first) = chars.next() else { return false };
    first.is_ascii_alphanumeric()
        && n.len() <= 80
        && n.chars().all(|c| c.is_ascii_alphanumeric() || " ._()&'+-".contains(c))
        && !n.ends_with('.')
        && !n.ends_with(' ')
}

/// A pack folder: `[a-z0-9][a-z0-9._-]{0,63}`.
pub fn safe_pack_dir(n: &str) -> bool {
    let b = n.as_bytes();
    !b.is_empty()
        && b.len() <= 64
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"._-".contains(c))
}

/// A path inside a mod folder as the client sends it (`Scripts/x.pex`, `MyQuest.esp`): relative, `/` or `\`
/// separated, no empty, `.` or `..` part, no drive letter or `:`, none of `<>"|?*` or control characters, no part
/// ending in a dot or space (Windows drops them), at most 16 parts. The parts, or None.
pub fn safe_rel_path(p: &str) -> Option<Vec<String>> {
    if p.is_empty() || p.encode_utf16().count() > 400 || p.starts_with('/') || p.starts_with('\\') {
        return None;
    }
    let parts: Vec<&str> = p.split(['/', '\\']).collect();
    if parts.len() > 16 {
        return None;
    }
    let mut out = Vec::new();
    for part in parts {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with('.')
            || part.ends_with(' ')
            || part.chars().any(|c| c.is_control() || ":<>\"|?*".contains(c))
        {
            return None;
        }
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
            || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
        if reserved {
            return None;
        }
        out.push(part.to_owned());
    }
    Some(out)
}

/// The child of `d` named `name`, ignoring case (MO2 mods mix SKSE/skse, OStim/Ostim).
pub fn child_ci(d: &Path, name: &str) -> Option<PathBuf> {
    let exact = d.join(name);
    if exact.is_dir() {
        return Some(exact);
    }
    std::fs::read_dir(d).ok()?.flatten().find_map(|e| {
        let n = e.file_name();
        (n.to_string_lossy().eq_ignore_ascii_case(name) && e.path().is_dir()).then(|| e.path())
    })
}

/// `d/a/b/c` with each part matched ignoring case.
pub fn path_ci(d: &Path, parts: &[&str]) -> Option<PathBuf> {
    let mut cur = d.to_path_buf();
    for p in parts {
        cur = child_ci(&cur, p)?;
    }
    Some(cur)
}

/// Find a file in a directory, ignoring its name's case.
pub fn file_ci(dir: &Path, name: &str) -> Option<PathBuf> {
    let exact = dir.join(name);
    if exact.is_file() {
        return Some(exact);
    }
    std::fs::read_dir(dir).ok()?.flatten().find_map(|e| {
        (e.file_name().to_string_lossy().eq_ignore_ascii_case(name) && e.path().is_file()).then(|| e.path())
    })
}

/// Every file below `dir` (sorted per folder), recursively.
pub fn walk_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let p = e.path();
        if p.is_dir() {
            walk_files(&p, out);
        } else {
            out.push(p);
        }
    }
}

/// Copies a folder tree (files and folders only).
pub fn copy_tree(src: &Path, dst: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    walk_files(src, &mut files);
    std::fs::create_dir_all(dst)?;
    let mut written = Vec::new();
    for f in files {
        let rel = f.strip_prefix(src).unwrap();
        let to = dst.join(rel);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::copy(&f, &to)?;
        written.push(rel.to_path_buf());
    }
    Ok(written)
}

/// A path as `/`-separated text (the client's view of a relative path).
pub fn slash(p: &Path) -> String {
    p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/")
}

pub fn levenshtein(a: &str, b: &str, cap: usize) -> usize {
    let a: Vec<char> = a.to_lowercase().chars().collect();
    let b: Vec<char> = b.to_lowercase().chars().collect();
    if a.len().abs_diff(b.len()) > cap {
        return cap + 1;
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut row = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            row[j] = (prev[j] + 1).min(row[j - 1] + 1).min(prev[j - 1] + usize::from(a[i - 1] != b[j - 1]));
        }
        if row.iter().min().copied().unwrap_or(0) > cap {
            return cap + 1;
        }
        prev = row;
    }
    prev[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rel_paths() {
        assert_eq!(safe_rel_path("MyQuest.esp").unwrap(), vec!["MyQuest.esp"]);
        assert_eq!(safe_rel_path("Scripts\\a.pex").unwrap(), vec!["Scripts", "a.pex"]);
        for bad in ["", "/a", "\\a", "a/../b", "..", "C:/path", "c:x", "a//b", "a/./b", "a/b.", "con.txt", "a|b", "COM1"] {
            assert!(safe_rel_path(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn names() {
        assert!(safe_mod_name("My Story (v2)"));
        assert!(!safe_mod_name("a/b"));
        assert!(!safe_mod_name(".."));
        assert!(!safe_mod_name("x."));
        assert!(safe_pack_dir("an-evening.walk_2"));
        assert!(!safe_pack_dir("Up"));
        assert!(!safe_pack_dir("-a"));
        assert_eq!(levenshtein("OStimStandingMF", "OStimStandinMF", 3), 1);
    }
}
