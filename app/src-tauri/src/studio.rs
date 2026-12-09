//! The Studio's pack API (docs/archive/2026-12-04-studio-plan.md, "Server API") (the browser Studio uses it too, `--serve`), with these rules:
//! a pack `dir` is `/`-separated and lies strictly under one of the layout's pack roots; nothing is written outside
//! the editable roots, the export folder or (on request) a new folder in the MO2 mods folder.

use crate::layout::{Layout, PackRoot};
use crate::util::*;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

pub type Reply = (u16, Value);

fn err(status: u16, error: &str, detail: Option<String>) -> Reply {
    let mut o = json!({ "error": error });
    if let Some(d) = detail {
        o["detail"] = json!(d);
    }
    (status, o)
}

/// The folder of a pack dir and its root, or None (`..`, `\`, a leading `/`, or not strictly under a root).
pub fn studio_dir<'a>(l: &'a Layout, rel: &str) -> Option<(PathBuf, &'a PackRoot)> {
    if rel.is_empty() || rel.contains('\\') || rel.starts_with('/') || rel.contains(':') || rel.contains('\0') {
        return None;
    }
    let parts: Vec<&str> = rel.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == ".." || *p == ".") {
        return None;
    }
    for r in &l.roots {
        let pre: Vec<&str> = r.prefix.split('/').collect();
        if parts.len() > pre.len() && parts[..pre.len()] == pre[..] {
            let mut path = r.abs.clone();
            for p in &parts[pre.len()..] {
                path.push(p);
            }
            return Some((path, r));
        }
    }
    None
}

fn has_json(d: &Path) -> bool {
    std::fs::read_dir(d).into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().ends_with(".json"))
}

fn sorted_dirs(d: &Path) -> Vec<String> {
    let mut v: Vec<String> =
        std::fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

/// GET /api/studio/packs: [{ dir, id, name, editable }]
pub fn packs(l: &Layout) -> Value {
    let mut bases: Vec<(String, PathBuf, bool)> = Vec::new();
    for r in &l.roots {
        if r.examples {
            for m in sorted_dirs(&r.abs) {
                bases.push((format!("{}/{m}/OStimVN/scripts", r.prefix), r.abs.join(&m).join("OStimVN").join("scripts"), r.editable));
            }
        } else {
            bases.push((r.prefix.clone(), r.abs.clone(), r.editable));
        }
    }
    let mut out = Vec::new();
    for (rel, d, editable) in bases {
        for pack in sorted_dirs(&d) {
            let pd = d.join(&pack);
            if !has_json(&pd) {
                continue;
            }
            let meta = read_json(&pd.join("pack.json"));
            let mut e = json!({
                "dir": format!("{rel}/{pack}"),
                "id": meta.get("id").cloned().unwrap_or(json!(pack)),
                "name": meta.get("name").cloned().unwrap_or(json!(pack)),
                "editable": editable,
            });
            // the home page groups and orders the examples by these (docs/reference.md section 2)
            for k in ["category", "summary", "order", "description"] {
                if let Some(v) = meta.get(k).filter(|v| v.is_string() || v.is_number()) {
                    e[k] = v.clone();
                }
            }
            // what the example needs besides OStim VN (OCreatures for the creature stories)
            if let Some(v) = meta.get("requires").filter(|v| v.is_array()) {
                e["requires"] = v.clone();
            }
            out.push(e);
        }
    }
    Value::Array(out)
}

fn pack_files(d: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(d)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|f| f.ends_with(".json") && !NOT_SCRIPTS.contains(&f.as_str()))
        .collect();
    v.sort();
    v
}

/// the .json files of a pack that hold no scripts: its manifest and its quests (docs/quests.md)
const NOT_SCRIPTS: [&str; 2] = ["pack.json", "quests.json"];

/// GET /api/studio/pack?dir=: { dir, meta, files, errors, stamps, quests } (a file that doesn't load is named in
/// errors). quests: the pack's quests.json or null; it and pack.json have stamps and save through /api/studio/save.
pub fn pack(l: &Layout, rel: &str) -> Option<Value> {
    let (d, root) = studio_dir(l, rel)?;
    if !d.is_dir() {
        return None;
    }
    let (mut files, mut errors, mut stamps) = (Map::new(), Map::new(), Map::new());
    for f in pack_files(&d) {
        let p = d.join(&f);
        stamps.insert(f.clone(), file_stamp(&p));
        match load_json_object(&p) {
            Ok(j) => {
                files.insert(f, Value::Object(j));
            }
            Err(e) => {
                errors.insert(f, json!(e));
            }
        }
    }
    let mut quests = Value::Null;
    let qf = d.join("quests.json");
    if qf.exists() {
        stamps.insert("quests.json".into(), file_stamp(&qf));
        match load_json_object(&qf) {
            Ok(q) => quests = Value::Object(q),
            Err(e) => {
                errors.insert("quests.json".into(), json!(e));
            }
        }
    }
    let mut meta = Map::new();
    if d.join("pack.json").exists() {
        stamps.insert("pack.json".into(), file_stamp(&d.join("pack.json")));
        match load_json_object(&d.join("pack.json")) {
            Ok(m) => meta = m,
            Err(e) => {
                errors.insert("pack.json".into(), json!(e));
            }
        }
    }
    Some(json!({ "dir": rel, "meta": meta, "files": files, "errors": errors, "stamps": stamps, "quests": quests, "editable": root.editable }))
}

fn valid_pack_file(f: &str) -> bool {
    f.len() > 5
        && f.ends_with(".json")
        && f.chars().all(|c| c.is_ascii_alphanumeric() || "._ -".contains(c))
        && !f.starts_with('.')
}

/// POST /api/studio/save { dir, file, content, base, force }
pub fn save(l: &Layout, j: &Value) -> Reply {
    let dir = j.get("dir").and_then(Value::as_str).unwrap_or("");
    let file = j.get("file").and_then(Value::as_str).unwrap_or("");
    let Some((d, root)) = studio_dir(l, dir).filter(|(d, _)| d.is_dir()) else { return err(400, "not a pack file", None) };
    if !valid_pack_file(file) {
        return err(400, "not a pack file", None);
    }
    if !root.editable {
        return err(403, "read-only", Some("This pack comes with the Studio and is read-only. Pack menu > Copy to my packs makes an editable copy.".into()));
    }
    let Some(content) = j.get("content").filter(|c| c.is_object()) else { return err(400, "content must be an object", None) };
    let path = d.join(file);
    let force = j.get("force").and_then(Value::as_bool).unwrap_or(false);
    let base = j.get("base").and_then(Value::as_str);
    if path.exists() {
        if let Err(e) = load_json_object(&path) {
            return err(409, "broken", Some(format!("{file} on disk does not load ({e}): fix it in a text editor, then reload")));
        }
        let cur = file_stamp(&path);
        if !force && !cur.is_null() && base != cur["hash"].as_str() {
            let mut r = err(409, "changed", Some(format!("{file} changed on disk since the Studio loaded it")));
            r.1["stamp"] = cur;
            return r;
        }
    } else if base.is_some_and(|b| !b.is_empty()) && !force {
        let mut r = err(409, "changed", Some(format!("{file} was deleted on disk since the Studio loaded it")));
        r.1["stamp"] = Value::Null;
        return r;
    }
    if let Err(e) = std::fs::write(&path, pretty(content)) {
        return err(500, "write failed", Some(e.to_string()));
    }
    (200, json!({ "ok": true, "dir": dir, "file": file, "stamp": file_stamp(&path) }))
}

fn write_new_pack(d: &Path, id: &str, name: &str, author: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(d)?;
    let mut meta = Map::new();
    meta.insert("id".into(), json!(id));
    meta.insert("name".into(), json!(name.chars().take(120).collect::<String>()));
    if !author.is_empty() {
        meta.insert("author".into(), json!(author.chars().take(120).collect::<String>()));
    }
    meta.insert("version".into(), json!("1.0.0"));
    std::fs::write(d.join("pack.json"), pretty(&Value::Object(meta)))?;
    std::fs::write(d.join("scripts.json"), "{}\n")
}

/// POST /api/studio/new { dir, name, author }: a new pack in the new-pack root.
pub fn new_pack(l: &Layout, j: &Value) -> Reply {
    let name = j.get("dir").and_then(Value::as_str).unwrap_or("");
    if !safe_pack_dir(name) {
        return err(400, "dir: lower-case letters, digits, . _ -", None);
    }
    let root = &l.roots[l.new_root];
    let d = root.abs.join(name);
    if d.exists() {
        return err(409, "exists", None);
    }
    let display = j.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(name);
    let author = j.get("author").and_then(Value::as_str).unwrap_or("");
    if let Err(e) = write_new_pack(&d, name, display, author) {
        return err(500, "write failed", Some(e.to_string()));
    }
    (200, json!({ "ok": true, "dir": format!("{}/{name}", root.prefix) }))
}

/// POST /api/studio/copy { dir, to, name }: an editable copy of a pack (a bundled example) in the new-pack root.
/// `name` (optional) is the copy's display name in its pack.json, so it can't be mistaken for the original.
pub fn copy_pack(l: &Layout, j: &Value) -> Reply {
    let dir = j.get("dir").and_then(Value::as_str).unwrap_or("");
    let Some((src, _)) = studio_dir(l, dir).filter(|(d, _)| d.is_dir()) else { return err(404, "no such pack", None) };
    let to = j.get("to").and_then(Value::as_str).unwrap_or("");
    if !safe_pack_dir(to) {
        return err(400, "to: lower-case letters, digits, . _ -", None);
    }
    let root = &l.roots[l.new_root];
    let d = root.abs.join(to);
    if d.exists() {
        return err(409, "exists", None);
    }
    std::fs::create_dir_all(&d).ok();
    for f in std::iter::once("pack.json".to_owned()).chain(pack_files(&src)).chain(std::iter::once("quests.json".to_owned())) {
        if src.join(&f).is_file() {
            if let Err(e) = std::fs::copy(src.join(&f), d.join(&f)) {
                return err(500, "write failed", Some(e.to_string()));
            }
        }
    }
    if let Some(name) = j.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        let mut meta = load_json_object(&d.join("pack.json")).unwrap_or_default();
        meta.entry("id").or_insert_with(|| json!(to));
        meta.insert("name".into(), json!(name.chars().take(120).collect::<String>()));
        if let Err(e) = std::fs::write(d.join("pack.json"), pretty(&Value::Object(meta))) {
            return err(500, "write failed", Some(e.to_string()));
        }
    }
    (200, json!({ "ok": true, "dir": format!("{}/{to}", root.prefix) }))
}

fn mod_dir(l: &Layout, name: &str) -> Option<PathBuf> {
    safe_mod_name(name).then(|| l.mods_out.join(name))
}

const NAME_RULE: &str = "name: letters, digits, spaces and . _ ( ) & ' + - (no slashes), up to 80";

/// POST /api/studio/export { dir, name }: the pack's saved files as an MO2 mod in <mods out>/<name>/.
pub fn export(l: &Layout, j: &Value) -> Reply {
    let rel = j.get("dir").and_then(Value::as_str).unwrap_or("");
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some((d, _)) = studio_dir(l, rel).filter(|(d, _)| d.is_dir()) else { return err(404, "no such pack", None) };
    let Some(mod_) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    let mut broken = Map::new();
    let mut meta = Map::new();
    if d.join("pack.json").exists() {
        match load_json_object(&d.join("pack.json")) {
            Ok(m) => meta = m,
            Err(e) => {
                broken.insert("pack.json".into(), json!(e));
            }
        }
    }
    let mut files: Vec<(String, Map<String, Value>)> = Vec::new();
    for f in pack_files(&d) {
        match load_json_object(&d.join(&f)) {
            Ok(m) => files.push((f, m)),
            Err(e) => {
                broken.insert(f, json!(e));
            }
        }
    }
    let mut quests = Map::new();
    if d.join("quests.json").exists() {
        match load_json_object(&d.join("quests.json")) {
            Ok(m) => quests = m,
            Err(e) => {
                broken.insert("quests.json".into(), json!(e));
            }
        }
    }
    if !broken.is_empty() {
        let detail = broken.iter().map(|(k, v)| format!("{k} ({})", v.as_str().unwrap_or(""))).collect::<Vec<_>>().join(", ");
        return (409, json!({ "error": "broken", "detail": format!("files that don't load: {detail}"), "files": broken }));
    }
    if files.is_empty() {
        return err(409, "empty", Some("the pack has no script files".into()));
    }
    let base_name = d.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut pid = meta.get("id").map(|v| v.as_str().map(str::to_owned).unwrap_or_else(|| v.to_string())).unwrap_or_else(|| base_name.clone());
    let pid_ok = !pid.is_empty()
        && pid.len() <= 64
        && pid.as_bytes()[0].is_ascii_alphanumeric()
        && pid.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    if !pid_ok {
        pid = base_name;
    }
    let dst = mod_.join("OStimVN").join("scripts").join(&pid);
    if dst.is_dir() {
        // our own output: the pack folder is replaced whole
        let _ = std::fs::remove_dir_all(&dst);
    }
    if let Err(e) = std::fs::create_dir_all(&dst) {
        return err(500, "write failed", Some(e.to_string()));
    }
    let mut written = Vec::new();
    // quests.json goes too; the Studio's quest export (POST /api/studio/mod-file) then adds the plugin and the SEQ file
    for f in std::iter::once("pack.json".to_owned()).chain(files.iter().map(|(f, _)| f.clone())).chain(std::iter::once("quests.json".to_owned())) {
        if d.join(&f).exists() {
            if let Err(e) = std::fs::copy(d.join(&f), dst.join(&f)) {
                return err(500, "write failed", Some(e.to_string()));
            }
            written.push(format!("OStimVN/scripts/{pid}/{f}"));
        }
    }
    let mut scripts = Vec::new();
    for (_, data) in &files {
        for (sid, sc) in data {
            let t = sc.get("title");
            let t = match t {
                Some(Value::Object(m)) => m.get("en").and_then(Value::as_str).filter(|s| !s.is_empty()).or_else(|| m.values().next().and_then(Value::as_str)).unwrap_or("").to_owned(),
                Some(Value::String(s)) => s.clone(),
                _ => String::new(),
            };
            let ver = sc.get("versionOf").and_then(Value::as_str).filter(|s| !s.is_empty());
            let mut line = format!("  {sid}");
            if !t.is_empty() {
                line += &format!(" - {t}");
            }
            if let Some(v) = ver {
                let pairing = sc.get("pairing").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("any");
                line += &format!(" (version of {v}, {pairing})");
            }
            scripts.push(line);
        }
    }
    let str_of = |k: &str, def: &str| meta.get(k).filter(|v| !v.is_null() && v.as_str() != Some("")).map(|v| v.as_str().map(str::to_owned).unwrap_or_else(|| v.to_string())).unwrap_or_else(|| def.to_owned());
    let pname = str_of("name", &pid);
    let version = str_of("version", "1.0.0");
    let author = str_of("author", "");
    let mut lines = vec![
        format!("{pname}{} (version {version})", if author.is_empty() { String::new() } else { format!(" by {author}") }),
        String::new(),
        "A story pack for OStim VN (Skyrim SE). Needs OStim Standalone and OStim VN.".into(),
    ];
    let (plugin, ext) = extension_of(&quests);
    lines.extend(extension_lines(&plugin, &ext));
    lines.extend([
        String::new(),
        format!("Scripts (OStimVN/scripts/{pid}/):"),
    ]);
    lines.extend(scripts);
    lines.extend([
        String::new(),
        "Install with Mod Organizer 2:".into(),
        format!("  1. Copy the folder \"{name}\" into MO2's mods folder (in MO2: Open > Open Mods folder)."),
    ]);
    lines.extend(install_step(&plugin, &ext));
    lines.extend([
        "  3. Start the game. OStimVN.log (Documents/My Games/Skyrim Special Edition/SKSE) lists the scripts it loaded.".into(),
        String::new(),
        "Made with the OStim VN Studio.".into(),
        String::new(),
    ]);
    let comments = format!("{pname}: an OStim VN story pack ({pid}). Made with the OStim VN Studio.").replace('\n', " ");
    let meta_ini = format!("[General]\r\ngameName=SkyrimSE\r\nmodid=0\r\nversion={version}\r\ninstalled=true\r\ncomments={comments}\r\n");
    if let Err(e) = std::fs::write(mod_.join("README.txt"), lines.join("\r\n")).and_then(|_| std::fs::write(mod_.join("meta.ini"), meta_ini)) {
        return err(500, "write failed", Some(e.to_string()));
    }
    written.push("README.txt".into());
    written.push("meta.ini".into());
    (200, json!({ "ok": true, "path": mod_.to_string_lossy(), "rel": format!("{}/{name}", l.mods_label), "pack": pid, "files": written }))
}

/// The pack's plugin ("" without one) and the mod it extends, (its plugin, its name), from quests.json
/// (docs/extend-a-mod.md).
fn extension_of(q: &Map<String, Value>) -> (String, Option<(String, String)>) {
    let plugin = q.get("plugin").and_then(Value::as_str).unwrap_or("").to_owned();
    let ext = q.get("extends").and_then(Value::as_object).and_then(|x| {
        let p = x.get("plugin").and_then(Value::as_str).filter(|s| !s.is_empty())?.to_owned();
        let n = x.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned).unwrap_or_else(|| p.clone());
        Some((p, n))
    });
    (plugin, ext)
}

fn extension_lines(plugin: &str, ext: &Option<(String, String)>) -> Vec<String> {
    let Some((p, n)) = ext else { return Vec::new() };
    vec![
        format!("It extends {n} ({p}): install and enable that mod first. This mod holds none of its files;"),
        format!("{p} is a master of {}, so the game won't load it without that mod.", if plugin.is_empty() { "the plugin" } else { plugin }),
    ]
}

fn install_step(plugin: &str, ext: &Option<(String, String)>) -> Vec<String> {
    if plugin.is_empty() {
        return vec![
            "  2. Press F5 in MO2 (or restart it), then tick the mod in the left pane. It has no plugin, so its place in".into(),
            "     the load order doesn't matter.".into(),
        ];
    }
    vec![
        format!("  2. Press F5 in MO2 (or restart it), then tick the mod in the left pane and its plugin {plugin} in the"),
        format!("     right pane (a light plugin: it takes no load order slot){}", ext.as_ref().map(|(p, _)| format!("; it loads after {p}.")).unwrap_or_else(|| ".".into())),
    ]
}

/// Biggest file POST /api/studio/mod-file takes (decoded).
pub const MOD_FILE_MAX: usize = 64 * 1024 * 1024;

/// POST /api/studio/mod-file { name, path, base64 }: one binary file into the exported mod folder
/// <mods out>/<name>/<path> (folders made as needed; an existing file there is replaced).
pub fn mod_file(l: &Layout, j: &Value) -> Reply {
    use base64::Engine;
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some(mod_) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    let rel = j.get("path").and_then(Value::as_str).unwrap_or("");
    let Some(parts) = safe_rel_path(rel) else {
        return err(400, "path: relative, / separated, no '..', '.', drive letters, ':' or <>\"|?*", None);
    };
    let Some(b64) = j.get("base64").and_then(Value::as_str) else { return err(400, "base64: the file's bytes as base64", None) };
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) else { return err(400, "base64 does not decode", None) };
    if bytes.len() > MOD_FILE_MAX {
        return err(413, "too large", Some(format!("at most {} MB", MOD_FILE_MAX / 1024 / 1024)));
    }
    let mut path = mod_.clone();
    for p in &parts {
        path.push(p);
    }
    if path.is_dir() {
        return err(409, "is a folder", None);
    }
    if let Some(parent) = path.parent() {
        if let Err(e) = std::fs::create_dir_all(parent) {
            return err(500, "write failed", Some(e.to_string()));
        }
    }
    if let Err(e) = std::fs::write(&path, &bytes) {
        return err(500, "write failed", Some(e.to_string()));
    }
    let joined = parts.join("/");
    (200, json!({ "ok": true, "path": path.to_string_lossy(), "rel": format!("{}/{name}/{joined}", l.mods_label), "bytes": bytes.len() }))
}

/// The marker a mod installed by the Studio carries (what it wrote), so a later install may update that mod and
/// never touches any other.
pub const MARKER: &str = "ostimvn-studio.json";

/// POST /api/app/install-mod { name, as?, update? }: copies the exported <mods out>/<name>/ into the MO2 mods folder
/// as a new mod folder `as` (default name). An existing folder is never overwritten, except one the Studio
/// installed itself (its marker file) with `update: true`, where only the files it wrote before are replaced.
pub fn install_mod(l: &Layout, mo2_mods: Option<&Path>, j: &Value) -> Reply {
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some(src) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    if !src.join("meta.ini").is_file() {
        return err(404, "not exported", Some(format!("Export the pack as \"{name}\" first.")));
    }
    let Some(mods) = mo2_mods.filter(|m| m.is_dir()) else {
        return err(409, "no-mo2", Some("The MO2 mods folder is not known: pick your MO2 instance in Settings, or copy the folder by hand.".into()));
    };
    let target = j.get("as").and_then(Value::as_str).unwrap_or(name);
    if !safe_mod_name(target) {
        return err(400, NAME_RULE, None);
    }
    let dst = mods.join(target);
    let update = j.get("update").and_then(Value::as_bool).unwrap_or(false);
    let mut old: Vec<String> = Vec::new();
    if dst.exists() {
        let marker = read_json(&dst.join(MARKER));
        let ours = marker.get("studio").and_then(Value::as_bool) == Some(true);
        let suggest = (2..100).map(|n| format!("{target} ({n})")).find(|c| !mods.join(c).exists()).unwrap_or_default();
        if !ours {
            return (409, json!({ "error": "exists", "detail": format!("MO2 already has a mod folder \"{target}\". The Studio never changes another mod: pick another name."), "suggest": suggest }));
        }
        if !update {
            return (409, json!({ "error": "installed", "detail": format!("\"{target}\" was installed by the Studio before. Update it?"), "canUpdate": true, "suggest": suggest }));
        }
        old = marker.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f.as_str().map(str::to_owned)).collect();
    }
    for f in &old {
        if let Some(parts) = safe_rel_path(f) {
            let mut p = dst.clone();
            for x in &parts {
                p.push(x);
            }
            let _ = std::fs::remove_file(&p);
        }
    }
    let written = match copy_tree(&src, &dst) {
        Ok(w) => w,
        Err(e) => return err(500, "copy failed", Some(e.to_string())),
    };
    let files: Vec<String> = written.iter().map(|p| slash(p)).filter(|f| f != MARKER).collect();
    let marker = json!({ "studio": true, "name": name, "files": files });
    if let Err(e) = std::fs::write(dst.join(MARKER), pretty(&marker)) {
        return err(500, "write failed", Some(e.to_string()));
    }
    (200, json!({ "ok": true, "path": dst.to_string_lossy(), "name": target, "files": files.len(), "updated": !old.is_empty() }))
}

/// Scene ids the Studio's packs name in a beat (scene or fallback).
pub fn referenced_scene_ids(l: &Layout) -> HashSet<String> {
    let mut ids = HashSet::new();
    for p in packs(l).as_array().into_iter().flatten() {
        let Some(pk) = pack(l, p["dir"].as_str().unwrap_or("")) else { continue };
        for data in pk["files"].as_object().into_iter().flatten().map(|(_, v)| v) {
            for sc in data.as_object().into_iter().flatten().map(|(_, v)| v) {
                for b in sc.get("beats").and_then(Value::as_object).into_iter().flatten().map(|(_, v)| v) {
                    let mut add = |x: &Value| {
                        if let Some(s) = x.as_str().filter(|s| !s.is_empty()) {
                            ids.insert(s.to_owned());
                        }
                    };
                    if let Some(s) = b.get("scene") {
                        add(s);
                    }
                    match b.get("fallback") {
                        Some(Value::Array(a)) => a.iter().for_each(&mut add),
                        Some(v) => add(v),
                        None => {}
                    }
                }
            }
        }
    }
    ids
}

/// A pack's main language: pack.json "language" when it is a two-letter lower-case code, else "en".
fn pack_language(meta: &Map<String, Value>) -> &str {
    meta.get("language").and_then(Value::as_str)
        .filter(|l| l.len() == 2 && l.bytes().all(|c| c.is_ascii_lowercase()))
        .unwrap_or("en")
}

// API_VERSION: spec/api-version.json (dll/src/Common.h kApiVersion), written by build.rs
include!(concat!(env!("OUT_DIR"), "/spec.rs"));

pub fn story_packs(l: &Layout) -> impl Iterator<Item = (String, PathBuf, Map<String, Value>)> {
    l.script_dirs().into_iter().flat_map(|base| {
        // an entry is a folder of packs, or one pack itself (tests/packs/ostimvn)
        let (base, packs) = if base.join("pack.json").is_file() {
            let name = base.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            (base.parent().map(PathBuf::from).unwrap_or_default(), vec![name])
        } else {
            let packs = sorted_dirs(&base);
            (base, packs)
        };
        packs.into_iter().filter_map(move |pack| {
            let dir = base.join(&pack);
            let manifest = dir.join("pack.json");
            if !manifest.is_file() {
                return None;
            }
            let meta = read_json(&manifest);
            if meta.get("api").and_then(Value::as_u64).is_some_and(|api| api > API_VERSION) {
                return None;
            }
            Some((pack, dir, meta))
        })
    })
}

pub fn portrait_links(meta: &Map<String, Value>) -> Vec<&str> {
    meta.get("portraits").and_then(Value::as_array).into_iter().flatten()
        .filter_map(Value::as_str).filter(|id| crate::mock::safe_id(id)).collect()
}

pub fn story_name<'a>(pack: &'a str, meta: &'a Map<String, Value>) -> &'a str {
    meta.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(pack)
}

/// Every script by id, as the DLL's "scripts" op returns them: { id: { ...script, pack, language } } (language: the
/// pack's main language, pack.json "language", default "en"); a later pack wins.
pub fn all_scripts(l: &Layout) -> Value {
    let mut out = Map::new();
    for (pack, d, meta) in story_packs(l) {
        let language = pack_language(&meta);
        let links = portrait_links(&meta);
        let story = story_name(&pack, &meta);
        for f in pack_files(&d) {
            if let Ok(m) = load_json_object(&d.join(&f)) {
                for (sid, sc) in m {
                    let Some(mut sc) = sc.as_object().cloned() else { continue };
                    sc.insert("pack".into(), json!(pack));
                    sc.insert("language".into(), json!(language));
                    sc.insert("portraitPacks".into(), json!(links));
                    sc.insert("portraitStory".into(), json!(story));
                    out.insert(sid, Value::Object(sc));
                }
            }
        }
    }
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    // The app had its own API_VERSION = 2 while the DLL had 3, so it hid every "api": 3 pack (all watch stories).
    #[test]
    fn packs_up_to_the_spec_api_version_load() {
        let tmp = tempfile::tempdir().unwrap();
        let layout = Layout::dev(tmp.path());
        for api in [2, 3, API_VERSION, API_VERSION + 1] {
            let dir = tmp.path().join("scripts").join(format!("api-{api}"));
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("pack.json"), format!(r#"{{"name": "api {api}", "api": {api}}}"#)).unwrap();
            std::fs::write(dir.join("story.json"), format!(r#"{{"story-api-{api}": {{}}}}"#)).unwrap();
        }
        let loaded: Vec<String> = story_packs(&layout).map(|(pack, _, _)| pack).collect();
        assert!(loaded.contains(&"api-3".to_owned()), "an \"api\": 3 pack (watch stories) loads: {loaded:?}");
        assert!(loaded.contains(&format!("api-{API_VERSION}")));
        assert!(!loaded.contains(&format!("api-{}", API_VERSION + 1)), "a pack that needs a newer API is left out");
        let spec: Value = serde_json::from_str(include_str!("../../../vendor/ostimvn-core/spec/api-version.json")).unwrap();
        assert_eq!(spec["api"].as_u64(), Some(API_VERSION));
    }
}
