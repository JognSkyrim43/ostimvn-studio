//! The installed game data the Studio reads (never writes): the OStim scenes, actor types and furniture types of the
//! enabled mods. The data is a list of layers laid out like `Data`, highest priority first: one Data folder (run
//! from MO2, its VFS shows every enabled mod there), or an MO2 profile's enabled mods read from outside MO2.

use crate::settings::Source;
use crate::util::{levenshtein, load_json_object, path_ci, walk_files};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub struct GameData {
    /// (name, folder), highest priority first.
    pub layers: Vec<(String, PathBuf)>,
    /// Base OStim's scenes folder (for the typo check and the slots of base scenes packs name).
    pub base_dir: Option<PathBuf>,
    base_index: Option<HashMap<String, PathBuf>>,
    installed: Option<Vec<Value>>,
    actor_types: Option<Vec<String>>,
    /// MO2's overwrite folder (an MO2 source): OStim Navigator saves the player's own scene descriptions there.
    overwrite: Option<PathBuf>,
    ostimnet: Option<Value>,
}

/// The layers of a source, highest priority first. An MO2 profile whose modlist.txt can't be read gives every mod
/// folder (unordered), as tools/studio-mcp/data.js does for the actor types.
pub fn layers_of(source: &Source) -> (Vec<(String, PathBuf)>, bool) {
    match source {
        Source::Data { data } => (vec![("Data".into(), data.clone())], true),
        Source::Mo2 { mods, modlist, .. } => match osv_anim::mods::enabled_mods(modlist) {
            Ok(names) => (names.into_iter().map(|n| (n.clone(), mods.join(n))).filter(|(_, d)| d.is_dir()).collect(), true),
            Err(_) => {
                let mut all: Vec<(String, PathBuf)> = std::fs::read_dir(mods)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .filter(|e| e.path().is_dir())
                    .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
                    .collect();
                all.sort();
                (all, false)
            }
        },
    }
}

fn scenes_dir(layer: &Path) -> Option<PathBuf> {
    path_ci(layer, &["SKSE", "Plugins", "OStim", "scenes"])
}

/// A scene actor slot as /api/scenes gives it: intendedSex, the type when the scene sets one (lower case),
/// dominant when tagged, the requirements (lower case) when it has some. As dll/src/Scenes.cpp.
pub fn slot_of(a: &Map<String, Value>) -> Value {
    let mut o = Map::new();
    o.insert("intendedSex".into(), a.get("intendedSex").cloned().unwrap_or(Value::Null));
    if let Some(t) = a.get("type").and_then(Value::as_str).filter(|t| !t.is_empty()) {
        o.insert("type".into(), json!(t.to_lowercase()));
    }
    let tags = a.get("tags").and_then(Value::as_array);
    if tags.is_some_and(|t| t.iter().any(|x| x.as_str().is_some_and(|s| s.eq_ignore_ascii_case("dominant")))) {
        o.insert("dominant".into(), json!(true));
    }
    let req: Vec<Value> = a
        .get("requirements")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|r| r.as_str().map(|s| json!(s.to_lowercase())))
        .collect();
    if !req.is_empty() {
        o.insert("requirements".into(), Value::Array(req));
    }
    Value::Object(o)
}

fn slots(j: &Map<String, Value>) -> Vec<Value> {
    j.get("actors").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object).map(slot_of).collect()
}

fn lower_strings(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_lowercase).collect()
}

/// The scene's actions as `{ type, actor, target }` (the type in lower case), as tools/studio-mcp reads them.
fn actions(j: &Map<String, Value>) -> Vec<Value> {
    j.get("actions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|a| {
            let t = a.get("type")?.as_str()?;
            Some(json!({ "type": t.to_lowercase(), "actor": a.get("actor").cloned().unwrap_or(Value::Null), "target": a.get("target").cloned().unwrap_or(Value::Null) }))
        })
        .collect()
}

fn speeds(j: &Map<String, Value>) -> usize {
    j.get("speeds").and_then(Value::as_array).map_or(0, Vec::len)
}

fn length(j: &Map<String, Value>) -> Value {
    match j.get("length") {
        Some(v) if v.as_f64().is_some_and(|x| x != 0.0) => v.clone(),
        _ => json!(0),
    }
}

impl GameData {
    pub fn new(source: Option<&Source>, base_dir: Option<PathBuf>) -> GameData {
        let layers = source.map(|s| layers_of(s).0).unwrap_or_default();
        // base OStim's scenes: the configured folder, else the scenes of the layer that has OStim's DLL
        let base_dir = base_dir.filter(|d| d.is_dir()).or_else(|| {
            layers
                .iter()
                .find(|(_, d)| path_ci(d, &["SKSE", "Plugins"]).is_some_and(|p| p.join("OStim.dll").is_file() || has_file_ci(&p, "ostim.dll")))
                .and_then(|(_, d)| scenes_dir(d))
        });
        let overwrite = match source {
            Some(Source::Mo2 { mods, .. }) => mods.parent().and_then(|p| path_ci(p, &["overwrite"])),
            _ => None,
        };
        GameData { layers, base_dir, base_index: None, installed: None, actor_types: None, overwrite, ostimnet: None }
    }

    /// Every installed scene (each layer's SKSE/Plugins/OStim/scenes; the higher layer wins an id), in the
    /// /api/scenes shape, like the DLL's list in game (pack = the top folder under scenes/, else the layer's name).
    /// Metadata only (slots, furniture, moves, length). Read once.
    pub fn installed_scenes(&mut self) -> &Vec<Value> {
        if self.installed.is_none() {
            let mut found: Vec<(String, Map<String, Value>, String)> = Vec::new();
            let mut seen = HashSet::new();
            for (name, layer) in &self.layers {
                let Some(d) = scenes_dir(layer) else { continue };
                let mut files = Vec::new();
                walk_files(&d, &mut files);
                for f in files {
                    let fname = f.file_name().unwrap_or_default().to_string_lossy().into_owned();
                    if !fname.to_lowercase().ends_with(".json") {
                        continue;
                    }
                    let id = fname[..fname.len() - 5].to_owned();
                    if seen.contains(&id.to_lowercase()) {
                        continue;
                    }
                    let Ok(j) = load_json_object(&f) else { continue };
                    let rel = f.parent().and_then(|p| p.strip_prefix(&d).ok()).and_then(|p| p.components().next());
                    let pack = rel.map_or(name.clone(), |c| c.as_os_str().to_string_lossy().into_owned());
                    seen.insert(id.to_lowercase());
                    found.push((id, j, pack));
                }
            }
            let out = found
                .into_iter()
                .map(|(id, j, pack)| {
                    json!({
                        "id": id,
                        "name": j.get("name").filter(|v| v.as_str().is_some_and(|s| !s.is_empty())).cloned().unwrap_or(json!(id)),
                        "pack": pack,
                        "actors": slots(&j),
                        "navigations": j.get("navigations").and_then(Value::as_array).into_iter().flatten()
                            .filter_map(|n| n.get("destination").filter(|d| d.as_str().is_some_and(|s| !s.is_empty())).cloned())
                            .collect::<Vec<_>>(),
                        "destination": j.get("destination").cloned().unwrap_or(Value::Null),
                        "furniture": j.get("furniture").cloned().unwrap_or(Value::Null),
                        "length": length(&j),
                        "speeds": speeds(&j),
                        // the Studio's live MCP searches by actions (find_scenes)
                        "actions": actions(&j),
                        "tags": lower_strings(j.get("tags")),
                        "noRandomSelection": j.get("noRandomSelection").and_then(Value::as_bool).unwrap_or(false),
                        "actorTags": j.get("actors").and_then(Value::as_array).into_iter().flatten().filter(|a| a.is_object()).map(|a| lower_strings(a.get("tags"))).collect::<Vec<_>>(),
                        // the first speed's animation: a scene without an OStimNet description takes the one of a
                        // scene that plays the same (view/dev/studio/js/scene-desc.js)
                        "anim0": j.get("speeds").and_then(Value::as_array).and_then(|s| s.first()).and_then(|s| s.get("animation")).and_then(Value::as_str).map(str::to_lowercase).unwrap_or_default(),
                    })
                })
                .collect();
            self.installed = Some(out);
        }
        self.installed.as_ref().unwrap()
    }

    /// "Extend a mod" (docs/extend-a-mod.md): the .esp / .esm / .esl files at the top of each layer, highest priority
    /// first wins a name, not the base game's; (name, layer name, size, path), sorted by name. Read only.
    pub fn plugins(&self) -> Vec<(String, String, u64, PathBuf)> {
        const OFFICIAL: [&str; 5] = ["skyrim.esm", "update.esm", "dawnguard.esm", "hearthfires.esm", "dragonborn.esm"];
        let mut out: Vec<(String, String, u64, PathBuf)> = Vec::new();
        for (name, layer) in &self.layers {
            let mut files: Vec<PathBuf> = std::fs::read_dir(layer).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
            files.sort();
            for f in files {
                let file = f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                let low = file.to_lowercase();
                if !(low.ends_with(".esp") || low.ends_with(".esm") || low.ends_with(".esl")) || OFFICIAL.contains(&low.as_str()) {
                    continue;
                }
                if out.iter().any(|(n, ..)| n.to_lowercase() == low) {
                    continue;
                }
                let size = std::fs::metadata(&f).map(|m| m.len()).unwrap_or(0);
                out.push((file, name.clone(), size, f));
            }
        }
        out.sort_by_key(|(n, ..)| n.to_lowercase());
        out
    }

    /// GET /api/studio/script?name=: the compiled script `Scripts/<name>.pex` as the game loads it from loose files
    /// (MO2's overwrite folder first, then the layers: the highest one wins), for "Extend a mod": which quest stages
    /// of another mod start a scene (js/pex-read.js). Scripts packed in a BSA are not read.
    pub fn script_file(&self, name: &str) -> Option<PathBuf> {
        if name.is_empty() || name.len() > 128 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return None;
        }
        let file = format!("{name}.pex");
        self.overwrite.iter().cloned().chain(self.layers.iter().map(|(_, d)| d.clone())).find_map(|r| {
            let dir = path_ci(&r, &["Scripts"])?;
            std::fs::read_dir(&dir).ok()?.flatten().map(|e| e.path())
                .find(|p| p.is_file() && p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(&file)))
        })
    }

    /// GET /api/ostimnet: an installed OStimNet's scene data as the game sees it (SKSE/Plugins/OStimNet:
    /// animationsDescriptions/*.json and OStimNetMetaData.json; MO2's overwrite folder first, then the layers, the
    /// higher one wins a file): `{ descriptions: { id: text }, meta: { lower id: [intent, positions] }, files }`, or
    /// null. As tools/studio-mcp/data.js installedOStimNet. Read once.
    pub fn ostimnet(&mut self) -> Value {
        if self.ostimnet.is_none() {
            let roots: Vec<PathBuf> = self.overwrite.iter().cloned().chain(self.layers.iter().map(|(_, d)| d.clone())).collect();
            let mut files: Vec<(String, PathBuf)> = Vec::new();
            let mut meta_file: Option<PathBuf> = None;
            for r in &roots {
                let Some(d) = path_ci(r, &["SKSE", "Plugins", "OStimNet"]) else { continue };
                if meta_file.is_none() {
                    meta_file = std::fs::read_dir(&d).into_iter().flatten().flatten().map(|e| e.path())
                        .find(|p| p.is_file() && p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("OStimNetMetaData.json")));
                }
                let Some(dd) = path_ci(&d, &["animationsDescriptions"]) else { continue };
                for e in std::fs::read_dir(&dd).into_iter().flatten().flatten() {
                    let name = e.file_name().to_string_lossy().to_lowercase();
                    if name.ends_with(".json") && e.path().is_file() && !files.iter().any(|(n, _)| *n == name) {
                        files.push((name, e.path()));
                    }
                }
            }
            let v = if files.is_empty() && meta_file.is_none() {
                Value::Null
            } else {
                files.sort();
                let mut desc = Map::new();
                for (_, f) in &files {
                    let Ok(j) = load_json_object(f) else { continue };
                    for (id, t) in j {
                        if t.is_string() {
                            desc.insert(id, t);
                        }
                    }
                }
                let mut meta = Map::new();
                if let Some(mf) = &meta_file {
                    for (id, m) in load_json_object(mf).unwrap_or_default() {
                        let Some(m) = m.as_object() else { continue };
                        let intent = m.get("intent").and_then(Value::as_str).unwrap_or("");
                        let pos: Vec<Value> = m.get("positions").and_then(Value::as_array).into_iter().flatten().filter(|p| p.is_string()).cloned().collect();
                        meta.insert(id.to_lowercase(), json!([intent, pos]));
                    }
                }
                json!({ "descriptions": desc, "meta": meta, "files": files.len() })
            };
            self.ostimnet = Some(v);
        }
        self.ostimnet.clone().unwrap_or(Value::Null)
    }

    /// The OStim actor types the layers define: the `type` of every JSON in SKSE/Plugins/OStim/actor properties/
    /// (any case), plus "npc". Names only, in the file's spelling, sorted, read once.
    pub fn actor_types(&mut self) -> &Vec<String> {
        if self.actor_types.is_none() {
            let mut seen: Vec<(String, String)> = vec![("npc".into(), "npc".into())];
            for (_, layer) in &self.layers {
                let Some(d) = path_ci(layer, &["SKSE", "Plugins", "OStim", "actor properties"]) else { continue };
                let mut files: Vec<PathBuf> = std::fs::read_dir(&d).into_iter().flatten().flatten().map(|e| e.path()).collect();
                files.sort();
                for f in files {
                    if !f.to_string_lossy().to_lowercase().ends_with(".json") {
                        continue;
                    }
                    let Ok(j) = load_json_object(&f) else { continue };
                    let Some(t) = j.get("type").and_then(Value::as_str) else { continue };
                    let ok = !t.is_empty() && t.len() <= 64 && t.chars().all(|c| c.is_ascii_alphanumeric() || "_ -".contains(c));
                    if ok && !seen.iter().any(|(k, _)| *k == t.to_lowercase()) {
                        seen.push((t.to_lowercase(), t.to_owned()));
                    }
                }
            }
            let mut rest: Vec<String> = seen.into_iter().filter(|(k, _)| k != "npc").map(|(_, v)| v).collect();
            rest.sort_by_key(|s| s.to_lowercase());
            let mut out = vec!["npc".to_owned()];
            out.extend(rest);
            self.actor_types = Some(out);
        }
        self.actor_types.as_ref().unwrap()
    }

    /// OStim's furniture types: `{ id, supertype }` from SKSE/Plugins/OStim/furniture types/*.json (higher layer wins).
    pub fn furniture_types(&self) -> Vec<Value> {
        let mut out: Vec<Value> = Vec::new();
        let mut seen = HashSet::new();
        for (_, layer) in &self.layers {
            let Some(d) = path_ci(layer, &["SKSE", "Plugins", "OStim", "furniture types"]) else { continue };
            let mut files = Vec::new();
            walk_files(&d, &mut files);
            for f in files {
                let name = f.file_name().unwrap_or_default().to_string_lossy().into_owned();
                if !name.to_lowercase().ends_with(".json") || !seen.insert(name.to_lowercase()) {
                    continue;
                }
                let Ok(j) = load_json_object(&f) else { continue };
                out.push(json!({ "id": &name[..name.len() - 5], "supertype": j.get("supertype").cloned().unwrap_or(Value::Null) }));
            }
        }
        out
    }

    /// { scene id: file } of base OStim's scenes, read once. Never sent whole to the client.
    pub fn base_index(&mut self) -> &HashMap<String, PathBuf> {
        if self.base_index.is_none() {
            let mut idx = HashMap::new();
            if let Some(d) = &self.base_dir {
                let mut files = Vec::new();
                walk_files(d, &mut files);
                for f in files {
                    let name = f.file_name().unwrap_or_default().to_string_lossy().into_owned();
                    if let Some(id) = name.strip_suffix(".json") {
                        idx.entry(id.to_owned()).or_insert(f);
                    }
                }
            }
            self.base_index = Some(idx);
        }
        self.base_index.as_ref().unwrap()
    }

    /// The slots, destination and furniture of the base scenes named in `ids`. Navigations are kept only between
    /// them (no other scene id leaves the server).
    pub fn base_scene_meta(&mut self, ids: &HashSet<String>) -> Vec<Value> {
        let idx = self.base_index();
        let mut found: Vec<(String, Map<String, Value>)> = Vec::new();
        let mut names: Vec<&String> = ids.iter().filter(|i| idx.contains_key(*i)).collect();
        names.sort();
        for id in names {
            if let Ok(j) = load_json_object(&idx[id]) {
                found.push((id.clone(), j));
            }
        }
        let have: HashSet<&str> = found.iter().map(|(i, _)| i.as_str()).collect();
        found
            .iter()
            .map(|(id, j)| {
                let dest = j.get("destination").and_then(Value::as_str);
                json!({
                    "id": id, "name": id, "pack": "OStim Standalone",
                    "actors": slots(j),
                    "navigations": j.get("navigations").and_then(Value::as_array).into_iter().flatten()
                        .filter_map(|n| n.get("destination").and_then(Value::as_str).filter(|d| have.contains(d)).map(|d| json!(d)))
                        .collect::<Vec<_>>(),
                    "destination": match dest { Some(d) if have.contains(d) => json!(d), Some(d) if !d.is_empty() => json!("(another scene)"), _ => Value::Null },
                    "furniture": j.get("furniture").cloned().unwrap_or(Value::Null),
                    "length": length(j),
                    "speeds": speeds(j),
                })
            })
            .collect()
    }

    /// The base ids closest to `sid` (CheckCore.nearest's rule): the best and one edit worse, at most n.
    pub fn nearest_base(&mut self, sid: &str, n: usize) -> Vec<String> {
        let cap = 3.max(sid.chars().count() / 5);
        let mut hits: Vec<(usize, String)> = self
            .base_index()
            .keys()
            .map(|k| (levenshtein(sid, k, cap), k.clone()))
            .filter(|(d, _)| *d <= cap)
            .collect();
        hits.sort();
        let Some(best) = hits.first().map(|h| h.0) else { return vec![] };
        hits.into_iter().filter(|(d, _)| *d <= best + 1).map(|(_, k)| k).take(n).collect()
    }

    /// What the Studio asks about scene ids it doesn't know: { id: { base, near, scene } }.
    pub fn scene_ids(&mut self, ids: &[String]) -> Value {
        let base: HashSet<String> = ids.iter().filter(|i| self.base_index().contains_key(*i)).cloned().collect();
        let meta: HashMap<String, Value> =
            self.base_scene_meta(&base).into_iter().map(|m| (m["id"].as_str().unwrap_or("").to_owned(), m)).collect();
        let any = !self.base_index().is_empty();
        let mut out = Map::new();
        for i in ids {
            let v = if base.contains(i) {
                json!({ "base": true, "near": [], "scene": meta.get(i).cloned().unwrap_or(Value::Null) })
            } else if any && i.to_lowercase().starts_with("ostim") {
                json!({ "base": false, "near": self.nearest_base(i, 3) })
            } else {
                json!({ "base": false, "near": null })
            };
            out.insert(i.clone(), v);
        }
        Value::Object(out)
    }

    /// The character skeleton for the previews: the highest layer's meshes/actors/character/character assets/skeleton.hkx.
    pub fn skeleton(&self) -> Option<PathBuf> {
        self.layers.iter().find_map(|(_, d)| {
            let dir = path_ci(d, &["meshes", "actors", "character", "character assets"])?;
            let f = dir.join("skeleton.hkx");
            if f.is_file() {
                return Some(f);
            }
            std::fs::read_dir(&dir).ok()?.flatten().map(|e| e.path()).find(|p| {
                p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("skeleton.hkx"))
            })
        })
    }
}

fn has_file_ci(dir: &Path, name: &str) -> bool {
    std::fs::read_dir(dir).into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(name))
}
