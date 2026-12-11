//! The Studio's pack API (docs/archive/2026-12-04-studio-plan.md, "Server API") (the browser Studio uses it too, `--serve`), with these rules:
//! a pack `dir` is `/`-separated and lies strictly under one of the layout's pack roots; nothing is written outside
//! the editable roots, the export folder or (on request) a new folder in the MO2 mods folder.

use crate::layout::{Layout, PackRoot};
use crate::util::*;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

mod output;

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
                "storiesOnly": meta.get("storiesOnly").and_then(Value::as_bool).unwrap_or(false),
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
        .filter(|f| valid_pack_file(f) && !NOT_SCRIPTS.contains(&f.as_str()))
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
        && safe_rel_path(f).is_some_and(|parts| parts.len() == 1)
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
    if !safe_pack_dir(name) || safe_rel_path(name).is_none() {
        return err(400, "dir: lower-case letters, digits, . _ -", None);
    }
    let root = &l.roots[l.new_root];
    let d = root.abs.join(name);
    let _guard = output::LOCK.lock().unwrap();
    if d.exists() || pack_id_taken(l, name) {
        return err(409, "exists", None);
    }
    let display = j.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(name);
    let author = j.get("author").and_then(Value::as_str).unwrap_or("");
    if let Err(e) = write_new_pack(&d, name, display, author) {
        return err(500, "write failed", Some(e.to_string()));
    }
    (200, json!({ "ok": true, "dir": format!("{}/{name}", root.prefix) }))
}

fn pack_id_taken(l: &Layout, id: &str) -> bool {
    packs(l).as_array().into_iter().flatten()
        .any(|p| p["id"].as_str().is_some_and(|other| other.eq_ignore_ascii_case(id)))
}

/// POST /api/studio/copy { dir, to, name }: an editable copy of a pack (a bundled example) in the new-pack root.
/// `name` (optional) is the copy's display name in its pack.json, so it can't be mistaken for the original.
pub fn copy_pack(l: &Layout, j: &Value) -> Reply {
    let dir = j.get("dir").and_then(Value::as_str).unwrap_or("");
    let Some((src, _)) = studio_dir(l, dir).filter(|(d, _)| d.is_dir()) else { return err(404, "no such pack", None) };
    let to = j.get("to").and_then(Value::as_str).unwrap_or("");
    if !safe_pack_dir(to) || safe_rel_path(to).is_none() {
        return err(400, "to: lower-case letters, digits, . _ -", None);
    }
    let root = &l.roots[l.new_root];
    let d = root.abs.join(to);
    let _guard = output::LOCK.lock().unwrap();
    if d.exists() || pack_id_taken(l, to) {
        return err(409, "exists", None);
    }
    let mut documents = Vec::new();
    for f in std::iter::once("pack.json".to_owned()).chain(pack_files(&src)).chain(std::iter::once("quests.json".to_owned())) {
        let path = src.join(&f);
        if NOT_SCRIPTS.contains(&f.as_str()) && !path.exists() {
            continue;
        }
        match load_json_object(&path) {
            Ok(m) => documents.push((f, m)),
            Err(e) => return err(422, "broken", Some(format!("{f}: {e}"))),
        }
    }
    let mut meta = Map::new();
    if documents.first().is_some_and(|(f, _)| f == "pack.json") {
        meta = documents.remove(0).1;
    }
    meta.insert("id".into(), json!(to));
    meta.remove("storiesOnly");
    if let Some(name) = j.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        meta.insert("name".into(), json!(name.chars().take(120).collect::<String>()));
    }
    // Match StudioNames.storyPrefix so the editor and copies share the same namespace.
    let prefix = if to.contains(['.', '_']) || to.starts_with("pack--") {
        format!("pack--{}", to.bytes().map(|b| format!("{b:02x}")).collect::<String>())
    } else {
        to.to_owned()
    };
    let ids: HashMap<_, _> = documents.iter().filter(|(f, _)| f != "quests.json")
        .flat_map(|(_, m)| m.keys()).map(|id| (id.clone(), format!("{prefix}-{id}"))).collect();
    if let Some(sources) = meta.get_mut("translatedFrom").and_then(Value::as_object_mut) {
        for lang in sources.values_mut().filter_map(Value::as_object_mut) {
            *lang = std::mem::take(lang).into_iter().map(|(key, pair)| {
                let key = key.split_once('/').and_then(|(id, field)| ids.get(id).map(|new| format!("{new}/{field}"))).unwrap_or(key);
                (key, pair)
            }).collect();
        }
    }
    let plugin = documents.iter().find(|(f, _)| f == "quests.json").map(|(_, m)| {
        let old = m.get("plugin").and_then(Value::as_str).unwrap_or("").to_owned();
        // QuestCore allows 59 characters before the extension and the writer uses the first 40 for editor ids.
        use sha1::{Digest, Sha1};
        let hash = format!("{:x}", Sha1::digest(to.as_bytes()));
        let suffix = format!("{}_{}.esp", &hash[..16], &to[..to.len().min(37)]);
        let candidate = format!("OSVQ_{suffix}");
        let new = if old.eq_ignore_ascii_case(&candidate) { format!("OSVC_{suffix}") } else { candidate };
        (old, new)
    });
    let rewrite = |value: Option<&mut Value>| {
        if let Some(v) = value {
            if let Some(new) = v.as_str().and_then(|old| ids.get(old)) {
                *v = json!(new);
            }
        }
    };
    for (f, data) in &mut documents {
        if f == "quests.json" {
            data.insert("plugin".into(), json!(plugin.as_ref().unwrap().1));
            for quest in data.get_mut("quests").and_then(Value::as_object_mut).into_iter().flatten().map(|(_, v)| v) {
                for start in quest.get_mut("starts").and_then(Value::as_array_mut).into_iter().flatten() {
                    rewrite(start.get_mut("story"));
                    for story in start.get_mut("stories").and_then(Value::as_array_mut).into_iter().flatten() {
                        rewrite(Some(story));
                    }
                }
            }
        } else {
            *data = std::mem::take(data).into_iter().map(|(id, mut story)| {
                rewrite(story.get_mut("versionOf"));
                rewrite(story.get_mut("soloFallback"));
                // setup.positions and setup.dominant refer to cast roles, whose keys travel with the story.
                for beat in story.get_mut("beats").and_then(Value::as_object_mut).into_iter().flatten().map(|(_, v)| v) {
                    if let Some(then) = beat.get_mut("then") {
                        rewrite(then.get_mut("story"));
                        rewrite(then.get_mut("fallback"));
                    }
                }
                (ids[&id].clone(), story)
            }).collect();
        }
    }
    documents.push(("pack.json".into(), meta));
    let result = (|| {
        let stage = output::stage(&root.abs)?;
        for (f, doc) in documents {
            let mut v = Value::Object(doc);
            if let Some((old, new)) = &plugin {
                remap_form_refs(&mut v, old, new);
            }
            fs::write(stage.path().join(f), pretty(&v))?;
        }
        fs::rename(stage.path(), &d)
    })();
    if let Err(e) = result {
        return err(500, "write failed", Some(e.to_string()));
    }
    (200, json!({ "ok": true, "dir": format!("{}/{to}", root.prefix) }))
}

// Form references may be values (an actor id) or map keys (quest/global conditions).
fn remap_form_refs(value: &mut Value, old: &str, new: &str) {
    let remap = |s: &str| {
        let (plugin, id) = s.split_once('|')?;
        (!old.is_empty() && plugin.eq_ignore_ascii_case(old) && (1..=8).contains(&id.len())
            && id.bytes().all(|c| c.is_ascii_hexdigit())).then(|| format!("{new}|{id}"))
    };
    match value {
        Value::String(s) => {
            if let Some(replacement) = remap(s) {
                *s = replacement;
            }
        }
        Value::Array(items) => items.iter_mut().for_each(|v| remap_form_refs(v, old, new)),
        Value::Object(m) => {
            *m = std::mem::take(m).into_iter().map(|(k, mut v)| {
                remap_form_refs(&mut v, old, new);
                (remap(&k).unwrap_or(k), v)
            }).collect();
        }
        _ => {}
    }
}

fn mod_dir(l: &Layout, name: &str) -> Option<PathBuf> {
    (safe_mod_name(name) && safe_rel_path(name).is_some()).then(|| l.mods_out.join(name))
}

const NAME_RULE: &str = "name: letters, digits, spaces and . _ ( ) & ' + - (no slashes), up to 80";

fn output_error(e: io::Error) -> Reply {
    if e.kind() == io::ErrorKind::AlreadyExists {
        err(409, "output conflict", Some(e.to_string()))
    } else {
        err(500, "write failed", Some(e.to_string()))
    }
}

/// POST /api/studio/export { dir, name, questFiles? }: publish the saved pack and its built plugin together.
pub fn export(l: &Layout, j: &Value, scene_assets: Option<&Path>, mut origins: Option<&mut crate::gameindex::ActorOrigins>) -> Reply {
    let rel = j.get("dir").and_then(Value::as_str).unwrap_or("");
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some((d, _)) = studio_dir(l, rel).filter(|(d, _)| d.is_dir()) else { return err(404, "no such pack", None) };
    let Some(mod_) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    let _guard = output::LOCK.lock().unwrap();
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
    if !safe_rel_path(&pid).is_some_and(|p| p.len() == 1) {
        return err(400, "invalid pack id", Some(pid));
    }
    let (expected_plugin, extension) = extension_of(&quests);
    let quest_files = match quest_output(j, &expected_plugin) {
        Ok(files) => files,
        Err(reply) => return reply,
    };
    let masters = quest_files.iter().find(|(name, _)| *name == expected_plugin)
        .map(|(_, bytes)| crate::gameindex::exported_masters(bytes)).unwrap_or_default();
    let stage = match output::stage(&l.mods_out) {
        Ok(stage) => stage,
        Err(e) => return output_error(e),
    };
    let dst = stage.path().join("OStimVN").join("scripts").join(&pid);
    if let Err(e) = fs::create_dir_all(&dst) {
        return err(500, "write failed", Some(e.to_string()));
    }
    let mut written = Vec::new();
    for f in std::iter::once("pack.json".to_owned()).chain(files.iter().map(|(f, _)| f.clone())).chain(std::iter::once("quests.json".to_owned())) {
        if d.join(&f).exists() {
            if let Err(e) = std::fs::copy(d.join(&f), dst.join(&f)) {
                return err(500, "write failed", Some(e.to_string()));
            }
            written.push(format!("OStimVN/scripts/{pid}/{f}"));
        }
    }
    if let Some(stamp) = j["questStamp"].as_str() {
        if file_stamp(&dst.join("quests.json"))["hash"].as_str() != Some(stamp) {
            return err(409, "quests changed", Some("The saved quests changed during export. Reload the mod and export again.".into()));
        }
    }
    // The authoring model keeps the meeting editor settings. The game reads the generated
    // onEnd.globals effects and the plugin conditions, so the published JSON follows core's schema.
    let mut runtime_quests = Value::Object(quests.clone());
    let mut runtime_changed = origins.as_mut().is_some_and(|o| o.quests(&mut runtime_quests));
    if let Some(origins) = origins {
        for (file, stories) in &mut files {
            if origins.stories(stories) {
                if let Err(e) = fs::write(dst.join(file), pretty(&Value::Object(stories.clone()))) {
                    return output_error(e);
                }
            }
        }
    }
    for quest in runtime_quests.get_mut("quests").and_then(Value::as_object_mut).into_iter().flat_map(|q| q.values_mut()) {
        for start in quest.get_mut("starts").and_then(Value::as_array_mut).into_iter().flatten() {
            if let Some(start) = start.as_object_mut() {
                runtime_changed |= start.remove("meeting").is_some();
                // Older Studio packs omitted follow. Core treats a missing key as opting in.
                if start.contains_key("say") && !start.contains_key("follow")
                    && !["on", "interact", "spell"].iter().any(|key| start.contains_key(*key))
                {
                    start.insert("follow".into(), Value::Bool(false));
                    runtime_changed = true;
                }
                if let Some(fids) = start.get_mut("fids").and_then(Value::as_object_mut) {
                    runtime_changed |= fids.remove("meetingFrom").is_some();
                    runtime_changed |= fids.remove("meetingUntil").is_some();
                }
            }
        }
    }
    if runtime_changed {
        if let Err(e) = fs::write(dst.join("quests.json"), pretty(&runtime_quests)) {
            return output_error(e);
        }
    }
    for (f, bytes) in quest_files {
        let to = stage.path().join(&f);
        if let Err(e) = fs::create_dir_all(to.parent().unwrap()).and_then(|_| fs::write(&to, bytes)) {
            return output_error(e);
        }
        written.push(f);
    }
    let language = pack_language(&meta);
    let titles: std::collections::BTreeMap<_, _> = files.iter().flat_map(|(_, data)| data.iter()).filter_map(|(id, sc)| {
        let t = sc.get("title")?;
        let title = t.as_str().or_else(|| t[language].as_str()).filter(|s| !s.trim().is_empty())
            .or_else(|| t["en"].as_str().filter(|s| !s.trim().is_empty()))
            .or_else(|| t.as_object()?.values().filter_map(Value::as_str).find(|s| !s.trim().is_empty()))?;
        Some((id.as_str(), title))
    }).collect();
    let mut scripts = Vec::new();
    for (_, data) in &files {
        for (sid, sc) in data {
            let ver = sc.get("versionOf").and_then(Value::as_str).filter(|s| !s.is_empty());
            let main = ver.map(|v| titles.get(v).copied().unwrap_or(v));
            let mut line = format!("  {}", titles.get(sid.as_str()).copied().or(main).unwrap_or(sid));
            if let Some(v) = main {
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
    let (plugin, ext) = if written.contains(&expected_plugin) { (expected_plugin, extension) } else { (String::new(), None) };
    lines.extend(extension_lines(&plugin, &ext));
    if !masters.is_empty() {
        lines.push(String::new());
        lines.push("Required plugins (masters of the quest plugin). Install and enable these before enabling this mod:".into());
        lines.extend(masters.iter().map(|name| format!("  {name}")));
    }
    if let Some(index) = scene_assets {
        let index = Value::Object(read_json(index));
        let mut plugins = std::collections::BTreeMap::new();
        for beat in files.iter().flat_map(|(_, data)| data.values()).filter_map(|s| s["beats"].as_object()).flat_map(|b| b.values()) {
            let mut scenes: Vec<_> = ["scene", "sceneMissing"].iter().filter_map(|k| beat[*k].as_str()).collect();
            match &beat["fallback"] {
                Value::Array(ids) => scenes.extend(ids.iter().filter_map(Value::as_str)),
                Value::String(id) => scenes.push(id),
                _ => {}
            }
            for id in scenes {
                if let Some(props) = index["scenes"][id.to_lowercase()]["props"].as_array() {
                    for plugin in props.iter().filter_map(|p| p["plugin"].as_str()) {
                        plugins.entry(plugin.to_lowercase()).or_insert(plugin);
                    }
                }
            }
        }
        if !plugins.is_empty() {
            lines.extend([String::new(), "Plugins used by this mod's scenes. Enable the plugins for the scenes you use:".into()]);
            lines.extend(plugins.values().map(|name| format!("  {name}")));
        }
    }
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
    if let Err(e) = fs::write(stage.path().join("README.txt"), lines.join("\r\n")).and_then(|_| fs::write(stage.path().join("meta.ini"), meta_ini)) {
        return err(500, "write failed", Some(e.to_string()));
    }
    written.push("README.txt".into());
    written.push("meta.ini".into());
    let old = match output::manifest(&mod_) {
        Ok(old) => old,
        Err(e) => return output_error(e),
    };
    if let Err(e) = output::publish(stage, &mod_, name, &written, old.as_deref()) {
        return output_error(e);
    }
    written.push(output::MARKER.into());
    (200, json!({ "ok": true, "path": mod_.to_string_lossy(), "rel": format!("{}/{name}", l.mods_label), "pack": pid, "files": written, "plugin": plugin }))
}

fn quest_output(j: &Value, plugin: &str) -> Result<Vec<(String, Vec<u8>)>, Reply> {
    let Some(files) = j.get("questFiles") else { return Ok(Vec::new()) };
    let invalid = || err(400, "questFiles: expected the pack's plugin and optional SEQ file", None);
    let files = files.as_array().filter(|a| a.len() <= 2).ok_or_else(invalid)?;
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let (stem, ext) = plugin.rsplit_once('.').ok_or_else(invalid)?;
    if !safe_rel_path(plugin).is_some_and(|p| p.len() == 1)
        || !["esp", "esl"].iter().any(|e| ext.eq_ignore_ascii_case(e)) {
        return Err(invalid());
    }
    let seq = format!("SEQ/{stem}.seq");
    let mut paths = HashSet::new();
    let mut output = Vec::new();
    for f in files {
        let path = f["path"].as_str().filter(|p| *p == plugin || *p == seq).ok_or_else(invalid)?;
        if !paths.insert(path) {
            return Err(invalid());
        }
        output.push((path.to_owned(), binary_bytes(f)?));
    }
    if !paths.contains(plugin) {
        return Err(invalid());
    }
    Ok(output)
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

/// Biggest binary file the Studio API takes (decoded).
pub const MOD_FILE_MAX: usize = 64 * 1024 * 1024;

fn binary_bytes(j: &Value) -> Result<Vec<u8>, Reply> {
    use base64::Engine;
    let b64 = j.get("base64").and_then(Value::as_str).ok_or_else(|| err(400, "base64: the file's bytes as base64", None))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| err(400, "base64 does not decode", None))?;
    if bytes.len() > MOD_FILE_MAX {
        return Err(err(413, "too large", Some(format!("at most {} MB", MOD_FILE_MAX / 1024 / 1024))));
    }
    Ok(bytes)
}

/// POST /api/studio/mod-file { name, path, base64 }: publish a single extra file and record its ownership.
pub fn mod_file(l: &Layout, j: &Value) -> Reply {
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some(mod_) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    let rel = j.get("path").and_then(Value::as_str).unwrap_or("");
    let Some(parts) = safe_rel_path(rel) else {
        return err(400, "invalid relative path", None);
    };
    let joined = parts.join("/");
    if joined.eq_ignore_ascii_case(output::MARKER) {
        return err(400, "reserved file name", None);
    }
    let bytes = match binary_bytes(j) {
        Ok(bytes) => bytes,
        Err(reply) => return reply,
    };
    let _guard = output::LOCK.lock().unwrap();
    let path = mod_.join(&joined);
    let result = (|| {
        let old = output::manifest(&mod_)?;
        let mut files: Vec<_> = old.as_deref().unwrap_or_default().iter()
            .filter(|f| if cfg!(windows) { f.to_lowercase() != joined.to_lowercase() } else { **f != joined })
            .cloned().collect();
        let stage = output::stage(&l.mods_out)?;
        output::copy_files(&mod_, stage.path(), &files)?;
        let to = stage.path().join(&joined);
        fs::create_dir_all(to.parent().unwrap())?;
        fs::write(to, &bytes)?;
        files.push(joined.clone());
        output::publish(stage, &mod_, name, &files, old.as_deref())
    })();
    if let Err(e) = result {
        return output_error(e);
    }
    (200, json!({ "ok": true, "path": path.to_string_lossy(), "rel": format!("{}/{name}/{joined}", l.mods_label), "bytes": bytes.len() }))
}

/// POST /api/app/install-mod { name, as?, update?, mods?, destination?, confirmMods? }: mirror the export manifest.
/// `mods` checks the configured default, while `destination` selects an existing folder for this copy.
/// With `update: true` the existing Studio install's manifest authorizes replacement of its managed files.
pub fn install_mod(l: &Layout, mo2_mods: Option<&Path>, j: &Value) -> Reply {
    let name = j.get("name").and_then(Value::as_str).unwrap_or("");
    let Some(src) = mod_dir(l, name) else { return err(400, NAME_RULE, None) };
    let _guard = output::LOCK.lock().unwrap();
    let files = match output::manifest(&src) {
        Ok(Some(files)) if files.iter().any(|f| f == "meta.ini") => files,
        Ok(_) => return err(404, "not exported", Some(format!("Export the pack as \"{name}\" first. For exports from an older Studio, choose a new folder name."))),
        Err(e) => return output_error(e),
    };
    let mods = match j.get("destination") {
        Some(value) => {
            let Some(dir) = value.as_str().map(Path::new).filter(|m| m.is_absolute()) else {
                return err(400, "invalid destination", Some("Enter the full path to a folder.".into()));
            };
            if !dir.is_dir() {
                let detail = if dir.exists() { "The install destination is a file. Choose a folder." }
                    else { "The install folder doesn't exist. Choose an existing folder or create it first." };
                return err(400, "invalid destination", Some(detail.into()));
            }
            dir
        }
        None => {
            let Some(mods) = mo2_mods.filter(|m| m.is_dir()) else {
                return err(409, "no-mo2", Some("Choose an existing mods folder in Export.".into()));
            };
            if let Some(shown) = j.get("mods") {
                if shown.as_str().map(Path::new) != Some(mods) {
                    return err(409, "destination changed", Some("The MO2 mods folder changed. Reopen Export to see the current destination.".into()));
                }
            }
            mods
        }
    };
    let target = j.get("as").and_then(Value::as_str).unwrap_or(name);
    if !safe_mod_name(target) || safe_rel_path(target).is_none() {
        return err(400, NAME_RULE, None);
    }
    let dst = mods.join(target);
    let update = j.get("update").and_then(Value::as_bool).unwrap_or(false);
    let old = match output::manifest(&dst) {
        Ok(old) => old,
        Err(e) => return output_error(e),
    };
    if dst.exists() {
        if fs::canonicalize(&dst).ok() == fs::canonicalize(&src).ok() {
            return err(409, "same folder", Some("Choose a mods folder outside the export folder.".into()));
        }
        let suggest = (2..100).map(|n| format!("{target} ({n})")).find(|c| !mods.join(c).exists()).unwrap_or_default();
        if old.is_none() {
            return (409, json!({ "error": "exists", "detail": format!("The destination already has a folder named \"{target}\". Choose a different name."), "suggest": suggest }));
        }
        if !update {
            return (409, json!({ "error": "installed", "detail": format!("\"{target}\" was installed by the Studio before. Update it?"), "canUpdate": true, "suggest": suggest }));
        }
    }
    // Check the resolved directory so an alternate spelling or a junction still asks for confirmation.
    if let Some(live) = mo2_mods.and_then(|p| fs::canonicalize(p).ok()) {
        if fs::canonicalize(mods).ok().as_ref() == Some(&live)
            && j["confirmMods"].as_str().map(Path::new) != Some(live.as_path())
        {
            return (409, json!({ "error": "confirm-mo2", "mods": live }));
        }
    }
    let result = (|| {
        let stage = output::stage(mods)?;
        output::copy_files(&src, stage.path(), &files)?;
        output::publish(stage, &dst, name, &files, old.as_deref())
    })();
    if let Err(e) = result {
        return output_error(e);
    }
    (200, json!({ "ok": true, "path": dst.to_string_lossy(), "name": target, "files": files.len(), "updated": old.is_some() }))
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

    #[test]
    fn export_keeps_follow_opt_in() {
        let tmp = tempfile::tempdir().unwrap();
        let layout = Layout::portable(tmp.path(), tmp.path(), tmp.path());
        let pack = tmp.path().join("packs").join("test-pack");
        fs::create_dir_all(&pack).unwrap();
        fs::write(pack.join("pack.json"), r#"{"id":"test-pack"}"#).unwrap();
        fs::write(pack.join("scripts.json"), r#"{"test-story":{"title":"At the inn"}}"#).unwrap();
        let quests = json!({ "quests": { "test": { "starts": [
            { "id": "old-talk", "say": "Hello." },
            { "id": "escort", "say": "Come with me.", "follow": true },
            { "id": "prompt", "interact": "Greet" }
        ] } } });
        fs::write(pack.join("quests.json"), pretty(&quests)).unwrap();

        let (status, response) = export(&layout, &json!({ "dir": "my-packs/test-pack", "name": "Test Pack" }), None, None);
        assert_eq!(status, 200, "{response}");
        let folder = Path::new(response["path"].as_str().unwrap());
        let published: Value = serde_json::from_slice(&fs::read(folder.join("OStimVN/scripts/test-pack/quests.json")).unwrap()).unwrap();
        let starts = &published["quests"]["test"]["starts"];
        assert_eq!(starts[0]["follow"], false);
        assert_eq!(starts[1]["follow"], true);
        assert!(starts[2].get("follow").is_none());
        assert_eq!(fs::read_to_string(pack.join("quests.json")).unwrap(), pretty(&quests));
    }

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
