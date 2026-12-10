//! Finding MO2 instances from outside MO2 (the fallback when the Studio is not run from MO2) and reading their
//! ModOrganizer.ini. Read only: nothing in an MO2 instance is ever written here.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq)]
pub struct Instance {
    pub name: String,
    /// The folder of ModOrganizer.ini.
    pub dir: PathBuf,
    pub game: String,
    pub mods: PathBuf,
    pub overwrite: PathBuf,
    pub data: Option<PathBuf>,
    pub profiles: PathBuf,
    pub profile_list: Vec<String>,
    pub selected_profile: Option<String>,
    pub portable: bool,
}

impl Instance {
    pub fn to_json(&self) -> Value {
        let readiness: HashMap<&str, Value> = self.profile_list.iter()
            .map(|p| (p.as_str(), self.profile_readiness(p)))
            .collect();
        json!({
            "name": self.name, "dir": self.dir.to_string_lossy(), "game": self.game,
            "mods": self.mods.to_string_lossy(), "profiles": self.profile_list,
            "selectedProfile": self.selected_profile, "portable": self.portable,
            "profileReadiness": readiness,
        })
    }

    fn profile_readiness(&self, profile: &str) -> Value {
        let profile = self.profiles.join(profile);
        let Ok(mods) = osv_anim::mods::enabled_mods(&profile.join("modlist.txt")) else {
            return Value::Null;
        };
        let layers: Vec<_> = mods.iter().map(|name| self.mods.join(name)).collect();
        let scenes = layers.iter().any(|p| has_scenes(p));
        let vn_installed = layers.iter().any(|p| p.join("OStimVN.esp").is_file());
        let vn_enabled = std::fs::read_to_string(profile.join("plugins.txt")).ok().map(|list| {
            list.trim_start_matches('\u{feff}').lines().any(|line| line.trim().eq_ignore_ascii_case("*OStimVN.esp"))
        });
        json!({ "scenes": scenes, "ostimVn": if vn_installed { vn_enabled } else { Some(false) } })
    }
}

fn has_scenes(layer: &Path) -> bool {
    crate::util::path_ci(layer, &["SKSE", "Plugins", "OStim", "scenes"]).is_some_and(|p| p.is_dir())
}

/// Is there a mod with OStim's scenes in this mods folder (a quick look, one level deep)?
fn has_ostim(mods: &Path) -> bool {
    std::fs::read_dir(mods)
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| has_scenes(&e.path()))
}

/// A Qt settings value as MO2 writes it: `@ByteArray(...)` unwrapped, quotes dropped, `\\` as `\`.
fn ini_value(v: &str) -> String {
    let mut v = v.trim();
    if let Some(inner) = v.strip_prefix("@ByteArray(").and_then(|x| x.strip_suffix(')')) {
        v = inner;
    }
    if v.len() >= 2 && v.starts_with('"') && v.ends_with('"') {
        v = &v[1..v.len() - 1];
    }
    v.replace("\\\\", "\\")
}

/// `section/key` (lower case) -> value.
pub fn parse_ini(text: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut section = String::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') && line.ends_with(']') {
            section = line[1..line.len() - 1].to_lowercase();
        } else if let Some((k, v)) = line.split_once('=') {
            out.insert(format!("{section}/{}", k.trim().to_lowercase()), ini_value(v));
        }
    }
    out
}

fn resolve(dir: &Path, base: &Path, v: Option<&String>, default: &str) -> PathBuf {
    match v.filter(|s| !s.is_empty()) {
        Some(s) => {
            let s = s.replace("%BASE_DIR%", &base.to_string_lossy());
            let p = PathBuf::from(&s);
            if p.is_absolute() || s.chars().nth(1) == Some(':') { p } else { dir.join(p) }
        }
        None => base.join(default),
    }
}

/// Reads an instance from its ModOrganizer.ini (or a folder that has one).
pub fn read_instance(path: &Path) -> Option<Instance> {
    let ini = if path.is_dir() { path.join("ModOrganizer.ini") } else { path.to_path_buf() };
    let text = std::fs::read(&ini).ok()?;
    let text = String::from_utf8_lossy(text.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&text)).into_owned();
    let ini_map = parse_ini(&text);
    let dir = ini.parent()?.to_path_buf();
    let base = ini_map.get("settings/base_directory").filter(|s| !s.is_empty()).map(|s| {
        let p = PathBuf::from(s);
        if p.is_absolute() || s.chars().nth(1) == Some(':') { p } else { dir.join(p) }
    });
    let base = base.unwrap_or_else(|| dir.clone());
    let mods = resolve(&dir, &base, ini_map.get("settings/mod_directory"), "mods");
    let overwrite = resolve(&dir, &base, ini_map.get("settings/overwrite_directory"), "overwrite");
    let data = ini_map.get("general/gamepath").filter(|p| !p.is_empty())
        .and_then(|p| crate::util::path_ci(&resolve(&dir, &base, Some(p), ""), &["Data"]));
    let profiles = resolve(&dir, &base, ini_map.get("settings/profiles_directory"), "profiles");
    let mut profile_list: Vec<String> = std::fs::read_dir(&profiles)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().join("modlist.txt").is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    profile_list.sort_by_key(|s| s.to_lowercase());
    let portable = dir.join("portable.txt").exists() || dir.join("ModOrganizer.exe").exists();
    Some(Instance {
        name: dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        game: ini_map.get("general/gamename").cloned().unwrap_or_default(),
        selected_profile: ini_map.get("general/selected_profile").cloned().filter(|p| profile_list.contains(p)),
        portable,
        dir,
        mods,
        overwrite,
        data,
        profiles,
        profile_list,
    })
}

/// ModOrganizer.ini files in `root` and up to `depth` levels below it.
fn scan(root: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if root.join("ModOrganizer.ini").is_file() {
        out.push(root.join("ModOrganizer.ini"));
    }
    if depth == 0 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(root) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_lowercase();
        // big system and game folders that never hold an instance
        if name.starts_with('$') || name.starts_with('.') || ["windows", "programdata", "system volume information", "steamapps", "node_modules"].contains(&name.as_str()) {
            continue;
        }
        if e.file_type().is_ok_and(|t| t.is_dir()) {
            scan(&e.path(), depth - 1, out);
        }
    }
}

/// Where instances usually are: each global instance (`%LOCALAPPDATA%\ModOrganizer\<name>`), and portable ones in
/// the usual folders (drive roots, Games, Modding, Wabbajack lists, the account's home folders), two levels deep.
pub fn candidate_roots() -> Vec<(PathBuf, usize)> {
    let mut roots = Vec::new();
    if let Some(local) = dirs::data_local_dir() {
        roots.push((local.join("ModOrganizer"), 1));
    }
    if let Some(home) = dirs::home_dir() {
        for sub in ["", "Documents", "Desktop", "Downloads", "Games", "Modding"] {
            roots.push((home.join(sub), if sub.is_empty() { 1 } else { 2 }));
        }
    }
    if cfg!(windows) {
        for letter in b'C'..=b'Z' {
            let drive = PathBuf::from(format!("{}:\\", letter as char));
            if !drive.is_dir() {
                continue;
            }
            roots.push((drive.clone(), 2));
            for sub in ["Games", "Modding", "Mods", "Wabbajack", "Program Files", "Program Files (x86)", "SteamLibrary"] {
                roots.push((drive.join(sub), 2));
            }
        }
    }
    roots
}

/// Every instance found under the given roots, without duplicates.
pub fn find_instances(roots: &[(PathBuf, usize)]) -> Vec<Instance> {
    let mut inis = Vec::new();
    for (r, depth) in roots {
        scan(r, *depth, &mut inis);
    }
    let mut out: Vec<Instance> = Vec::new();
    for ini in inis {
        let Some(i) = read_instance(&ini) else { continue };
        let key = std::fs::canonicalize(&i.dir).unwrap_or(i.dir.clone());
        if !out.iter().any(|o| std::fs::canonicalize(&o.dir).unwrap_or(o.dir.clone()) == key) {
            out.push(i);
        }
    }
    // instances with OStim first, then Skyrim ones
    out.sort_by_key(|i| (!has_ostim(&i.mods), !i.game.to_lowercase().contains("skyrim"), i.name.to_lowercase()));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_instance(dir: &Path, ini: &str) {
        std::fs::create_dir_all(dir.join("profiles/Default")).unwrap();
        std::fs::create_dir_all(dir.join("profiles/Second")).unwrap();
        std::fs::write(dir.join("profiles/Default/modlist.txt"), "+OStim Standalone\n+OStim VN\n").unwrap();
        std::fs::write(dir.join("profiles/Default/plugins.txt"), "*ostimvn.esp\n").unwrap();
        std::fs::write(dir.join("profiles/Second/modlist.txt"), "-OStim Standalone\n+OStim VN\n").unwrap();
        std::fs::write(dir.join("profiles/Second/plugins.txt"), "OStimVN.esp\n").unwrap();
        std::fs::create_dir_all(dir.join("mods/OStim Standalone/SKSE/Plugins/OStim/scenes")).unwrap();
        std::fs::create_dir_all(dir.join("mods/OStim VN")).unwrap();
        std::fs::write(dir.join("mods/OStim VN/OStimVN.esp"), "").unwrap();
        std::fs::write(dir.join("ModOrganizer.ini"), ini).unwrap();
    }

    #[test]
    fn reads_portable_and_global_instances() {
        let t = tempfile::tempdir().unwrap();
        let portable = t.path().join("Games/MO2");
        fake_instance(&portable, "[General]\ngameName=Skyrim Special Edition\nselected_profile=@ByteArray(Second)\n\n[Settings]\n");
        std::fs::write(portable.join("portable.txt"), "").unwrap();
        let global = t.path().join("Local/ModOrganizer/Skyrim Special Edition");
        let base = t.path().join("Elsewhere");
        fake_instance(&base, "");
        let ini = format!(
            "[General]\ngameName=Skyrim Special Edition\nselected_profile=@ByteArray(Default)\n[Settings]\nbase_directory={}\nmod_directory=%BASE_DIR%/mods\n",
            base.to_string_lossy().replace('\\', "\\\\")
        );
        std::fs::create_dir_all(&global).unwrap();
        std::fs::write(global.join("ModOrganizer.ini"), ini).unwrap();

        let found = find_instances(&[(t.path().join("Games"), 2), (t.path().join("Local/ModOrganizer"), 1)]);
        assert_eq!(found.len(), 2, "{found:?}");
        let p = found.iter().find(|i| i.portable).unwrap();
        assert_eq!(p.selected_profile.as_deref(), Some("Second"));
        assert_eq!(p.profile_list, vec!["Default", "Second"]);
        assert_eq!(p.mods, portable.join("mods"));
        let g = found.iter().find(|i| !i.portable).unwrap();
        assert_eq!(g.mods, PathBuf::from(format!("{}/mods", base.to_string_lossy())));
        assert_eq!(g.profiles, base.join("profiles"));
        assert_eq!(g.selected_profile.as_deref(), Some("Default"));
        let readiness = &g.to_json()["profileReadiness"];
        assert_eq!(readiness["Default"], json!({ "scenes": true, "ostimVn": true }));
        assert_eq!(readiness["Second"], json!({ "scenes": false, "ostimVn": false }));
    }

    #[test]
    fn ini_values() {
        let m = parse_ini("[General]\ngamePath=@ByteArray(C:\\\\path\\\\Skyrim)\n[Settings]\nx=\"a b\"\n");
        assert_eq!(m["general/gamepath"], "C:\\path\\Skyrim");
        assert_eq!(m["settings/x"], "a b");
    }
}
