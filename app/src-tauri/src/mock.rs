//! A MOCK of OStimVN.dll's web API (ostimvn-core's dll/src/Web.cpp and spec/web-api.md): a small fixture list of
//! characters (not game data), portrait packs (the built-in read-only ones, editable ones made through the mock in
//! `<mock>/portraits`, and fixture packs standing in for mod packs) and the overlay's settings, kept in memory.

use crate::layout::Layout;
use crate::studio::{portrait_links, story_name, story_packs, API_VERSION};
use crate::util::{pretty, read_json};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::LazyLock;

/// The characters the mock stands in for the game with (spec/api-fixtures/characters.json, shared with
/// the Studio MCP): { player, characters, nearby }.
static CHARACTERS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../vendor/ostimvn-core/spec/api-fixtures/characters.json")).expect("valid spec/api-fixtures/characters.json")
});

pub fn fixture() -> Value {
    CHARACTERS["characters"].clone()
}
fn nearby_ids() -> Vec<&'static str> {
    CHARACTERS["nearby"].as_array().into_iter().flatten().filter_map(Value::as_str).collect()
}

pub fn default_settings() -> Value {
    json!({"portraits": true, "psize": 72, "size": "m", "textBg": true, "labels": null, "lang": "auto", "starts": 0, "cursorKey": 56, "cursorKeyName": "Left Alt"})
}

#[derive(Deserialize)]
struct FixturePack {
    manifest: Map<String, Value>,
    files: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct PortraitFixture {
    packs: BTreeMap<String, FixturePack>,
    story: FixtureStory,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FixtureStory {
    portrait_story: String,
    portrait_packs: Vec<String>,
}

const FIXTURE_JSON: &str = include_str!("../../../vendor/ostimvn-core/spec/api-fixtures/portraits.json");
static PORTRAIT_FIXTURE: LazyLock<PortraitFixture> = LazyLock::new(|| {
    serde_json::from_str(FIXTURE_JSON).expect("valid mock portrait fixture")
});

fn portrait_stories(l: &Layout) -> BTreeMap<String, String> {
    let fixture = &PORTRAIT_FIXTURE.story;
    let mut stories: BTreeMap<_, _> = fixture.portrait_packs.iter().map(|id| (id.clone(), fixture.portrait_story.clone())).collect();
    let mut packs: Vec<_> = story_packs(l).collect();
    packs.sort_by(|a, b| a.0.cmp(&b.0));
    for (pack, _, meta) in packs {
        for id in portrait_links(&meta) {
            stories.entry(id.to_owned()).or_insert_with(|| story_name(&pack, &meta).to_owned());
        }
    }
    stories
}

pub(crate) fn safe_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}

/// `Plugin.esp|0A2C8E` -> `Plugin.esp/0A2C8E`, `player` -> `player`.
pub fn rel_of(cid: &str) -> Option<String> {
    if cid == "player" {
        return Some("player".into());
    }
    let (plugin, form) = cid.split_once('|')?;
    let ok_plugin = !plugin.is_empty() && !plugin.contains("..") && !plugin.chars().any(|c| "\\/:*?\"<>|".contains(c));
    let ok_form = !form.is_empty() && form.len() <= 8 && form.chars().all(|c| c.is_ascii_hexdigit());
    (ok_plugin && ok_form).then(|| format!("{plugin}/{form}"))
}

struct Pack {
    id: String,
    manifest: Map<String, Value>,
    dir: Option<PathBuf>,
    files: Option<&'static BTreeMap<String, String>>,
}

fn portraits_rw(l: &Layout) -> PathBuf {
    l.mock.join("portraits")
}

fn all_packs(l: &Layout) -> Vec<Pack> {
    let mut out = Vec::new();
    for root in [l.portraits_ro.clone(), portraits_rw(l)] {
        let mut dirs: Vec<PathBuf> = std::fs::read_dir(&root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        dirs.sort();
        for d in dirs {
            out.push(Pack { id: d.file_name().unwrap().to_string_lossy().into_owned(), manifest: read_json(&d.join("pack.json")), dir: Some(d), files: None });
        }
    }
    for (id, pack) in &PORTRAIT_FIXTURE.packs {
        out.push(Pack { id: id.clone(), manifest: pack.manifest.clone(), dir: None, files: Some(&pack.files) });
    }
    out
}

fn info(p: &Pack, stories: &BTreeMap<String, String>) -> Map<String, Value> {
    let m = &p.manifest;
    let g = |k: &str, d: Value| m.get(k).cloned().unwrap_or(d);
    let mut o = Map::new();
    o.insert("id".into(), json!(p.id));
    o.insert("name".into(), g("name", json!(p.id)));
    o.insert("author".into(), g("author", json!("")));
    o.insert("version".into(), g("version", json!("")));
    o.insert("description".into(), g("description", json!("")));
    o.insert("facing".into(), json!(if m.get("facing").and_then(Value::as_str) == Some("right") { "right" } else { "left" }));
    o.insert("scale".into(), g("scale", json!(1.0)));
    o.insert("editable".into(), json!(m.get("editable").and_then(Value::as_bool) == Some(true)));
    o.insert("priority".into(), json!(m.get("priority").and_then(Value::as_f64).unwrap_or(0.0).clamp(-1000.0, 1000.0)));
    if m.get("role").and_then(Value::as_str) == Some("fallback") {
        o.insert("role".into(), json!("fallback"));
    }
    if let Some(story) = stories.get(&p.id) {
        o.insert("story".into(), json!(story));
    }
    o
}

fn char_folder(m: &Map<String, Value>, cid: &str) -> Option<String> {
    if let Some(f) = m.get("characters").and_then(|c| c.get(cid)).and_then(|c| c.get("folder")).and_then(Value::as_str).filter(|s| !s.is_empty()) {
        return (!f.contains("..")).then(|| f.to_owned());
    }
    rel_of(cid)
}

fn quote(s: &str) -> String {
    const SET: &percent_encoding::AsciiSet = &percent_encoding::NON_ALPHANUMERIC.remove(b'/').remove(b'_').remove(b'.').remove(b'-').remove(b'~');
    percent_encoding::utf8_percent_encode(s, SET).to_string()
}

fn images_of(p: &Pack, folder: &str) -> Map<String, Value> {
    let mut out = Map::new();
    if let Some(files) = p.files {
        for rel in files.keys() {
            let (dir, base) = rel.rsplit_once('/').unwrap_or(("", rel));
            if dir == folder {
                let stem = base.rsplit_once('.').map_or(base, |x| x.0).to_lowercase();
                out.insert(stem, json!(format!("/portraits/{}/{rel}", p.id)));
            }
        }
    } else if let Some(d) = &p.dir {
        let fd = d.join(folder);
        let mut names: Vec<String> = std::fs::read_dir(&fd).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        for f in names {
            let Some((stem, ext)) = f.rsplit_once('.') else { continue };
            if ["png", "webp"].contains(&ext.to_lowercase().as_str()) {
                out.insert(stem.to_lowercase(), json!(format!("/portraits/{}", quote(&format!("{}/{folder}/{f}", p.id)))));
            }
        }
    }
    out
}

fn settings_file(l: &Layout) -> PathBuf {
    l.mock.join("portraits.json")
}

fn read_settings(l: &Layout) -> Map<String, Value> {
    let mut j = read_json(&settings_file(l));
    j.remove("playingStory");
    j.entry("characters").or_insert(json!({}));
    j.entry("packOrder").or_insert(json!([]));
    j.entry("disabled").or_insert(json!([]));
    j
}

fn write_settings(l: &Layout, j: &Map<String, Value>) {
    let _ = std::fs::create_dir_all(&l.mock);
    let _ = std::fs::write(settings_file(l), pretty(&Value::Object(j.clone())));
}

/// The folder to write a character's images in (editable packs; "user" is made on first use).
fn writable(l: &Layout, pack: &str, cid: &str) -> Result<PathBuf, &'static str> {
    let pack = if pack.is_empty() { "user" } else { pack };
    let (Some(rel), true) = (rel_of(cid), safe_id(pack)) else { return Err("bad character id or pack") };
    let d = portraits_rw(l).join(pack);
    if !d.join("pack.json").exists() {
        if pack != "user" {
            return Err("no such pack (or it comes from a mod and is read-only)");
        }
        let _ = std::fs::create_dir_all(&d);
        let _ = std::fs::write(d.join("pack.json"), pretty(&json!({"name": "My portraits", "editable": true, "facing": "left"})));
    }
    if !read_json(&d.join("pack.json")).get("editable").is_some_and(|v| v.as_bool() == Some(true)) {
        return Err("this pack comes from a mod and is read-only");
    }
    Ok(rel.split('/').fold(d, |p, x| p.join(x)))
}

pub enum MockReply {
    Json(u16, Value),
    File(PathBuf, &'static str),
}

fn ok() -> MockReply {
    MockReply::Json(200, json!({"ok": true}))
}

fn bad(s: &str) -> MockReply {
    MockReply::Json(400, json!({"error": s}))
}

/// The mock's routes; None when the path is not one of them.
pub fn route(l: &Layout, settings: &mut Value, method: &str, p: &str, q: &dyn Fn(&str) -> String, body: &[u8], port: u16) -> Option<MockReply> {
    let body_json = || serde_json::from_slice::<Value>(if body.is_empty() { b"{}" } else { body });
    Some(match (p, method) {
        ("/api/info", _) => MockReply::Json(200, json!({"version": "mock", "api": API_VERSION, "port": port})),
        ("/api/settings", "POST") => {
            let Ok(j) = body_json() else { return Some(bad("the body is not JSON")) };
            let Some(o) = j.as_object() else { return Some(bad("an object is needed")) };
            for (k, v) in o {
                if settings.get(k).is_some() && k != "cursorKey" && k != "cursorKeyName" {
                    settings[k] = v.clone();
                }
            }
            MockReply::Json(202, json!({"ok": true}))
        }
        ("/api/settings", _) => MockReply::Json(200, settings.clone()),
        ("/api/characters", _) => {
            let s = q("q").to_lowercase();
            let limit: usize = q("limit").parse().unwrap_or(300);
            let mut out: Vec<Value> = fixture()
                .as_array()
                .unwrap()
                .iter()
                .filter(|c| {
                    let name = c["name"].as_str().unwrap_or("").to_lowercase();
                    if s.is_empty() { c["unique"].as_bool() == Some(true) } else { name.contains(&s) }
                })
                .cloned()
                .collect();
            out.sort_by_key(|c| (c["unique"].as_bool() != Some(true), c["name"].as_str().unwrap_or("").to_owned()));
            out.truncate(limit);
            MockReply::Json(200, Value::Array(out))
        }
        ("/api/nearby", _) => {
            let mut out = vec![CHARACTERS["player"].clone()];
            let nearby = nearby_ids();
            for (i, c) in fixture().as_array().unwrap().iter().filter(|c| nearby.contains(&c["id"].as_str().unwrap_or(""))).enumerate() {
                let mut c = c.clone();
                c["distance"] = json!(300 + 150 * i);
                out.push(c);
            }
            MockReply::Json(200, Value::Array(out))
        }
        ("/api/apply", "POST") => ok(),
        ("/api/packs", "GET") => {
            let mut out = Vec::new();
            let stories = portrait_stories(l);
            for pk in all_packs(l) {
                let mut ids: Vec<String> = pk.manifest.get("characters").and_then(Value::as_object).map(|m| m.keys().cloned().collect()).unwrap_or_default();
                if let Some(d) = &pk.dir {
                    for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
                        let a = e.file_name().to_string_lossy().into_owned();
                        let ext = a.rsplit_once('.').map(|x| x.1.to_lowercase()).unwrap_or_default();
                        if a == "player" && e.path().is_dir() {
                            ids.push("player".into());
                        } else if ["esm", "esp", "esl"].contains(&ext.as_str()) && e.path().is_dir() {
                            for b in std::fs::read_dir(e.path()).into_iter().flatten().flatten() {
                                ids.push(format!("{a}|{}", b.file_name().to_string_lossy()));
                            }
                        }
                    }
                }
                ids.sort();
                ids.dedup();
                let mut o = info(&pk, &stories);
                o.insert("characters".into(), json!(ids));
                out.push(Value::Object(o));
            }
            MockReply::Json(200, Value::Array(out))
        }
        ("/api/packs", "POST") => {
            let j = body_json().unwrap_or(json!({}));
            let name: String = j.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("My portraits").chars().take(80).collect();
            let mut base = String::new();
            for c in name.to_lowercase().chars() {
                if c.is_ascii_lowercase() || c.is_ascii_digit() {
                    base.push(c);
                } else if !base.ends_with('-') {
                    base.push('-');
                }
            }
            let mut base: String = base.trim_matches('-').chars().take(48).collect();
            if base.is_empty() {
                base = "my-portraits".into();
            }
            let (mut pid, mut n) = (base.clone(), 2);
            while portraits_rw(l).join(&pid).exists() || PORTRAIT_FIXTURE.packs.contains_key(&pid) {
                pid = format!("{base}-{n}");
                n += 1;
            }
            let d = portraits_rw(l).join(&pid);
            let _ = std::fs::create_dir_all(&d);
            let _ = std::fs::write(d.join("pack.json"), pretty(&json!({"name": name, "editable": true, "facing": "left"})));
            MockReply::Json(200, json!({"id": pid}))
        }
        ("/api/portraits", _) => {
            let cid = q("id");
            let mut out = Vec::new();
            let stories = portrait_stories(l);
            for pk in all_packs(l) {
                let Some(folder) = char_folder(&pk.manifest, &cid) else { continue };
                let imgs = images_of(&pk, &folder);
                if imgs.is_empty() {
                    continue;
                }
                let i = info(&pk, &stories);
                let c = pk.manifest.get("characters").and_then(|c| c.get(&cid)).unwrap_or(&Value::Null);
                let mut portrait = json!({"pack": pk.id, "name": i["name"], "editable": i["editable"], "priority": i["priority"],
                    "facing": c.get("facing").cloned().unwrap_or(i["facing"].clone()),
                    "scale": c.get("scale").cloned().unwrap_or(i["scale"].clone()), "images": imgs});
                for key in ["role", "story"] {
                    if let Some(value) = i.get(key) {
                        portrait[key] = value.clone();
                    }
                }
                if let Some(sex @ ("F" | "M")) = c.get("sex").and_then(Value::as_str) {
                    portrait["sex"] = json!(sex);
                }
                out.push(portrait);
            }
            MockReply::Json(200, Value::Array(out))
        }
        ("/api/portrait-settings", "GET") => {
            let mut s = read_settings(l);
            // The Studio preview's Director plays inside the page. There is no active game story on this server.
            if q("playing") == "1" {
                s.insert("playingStory".into(), Value::Null);
            }
            MockReply::Json(200, Value::Object(s))
        }
        ("/api/portrait-settings", "POST") => {
            let cid = q("id");
            if rel_of(&cid).is_none() {
                return Some(bad("bad character id"));
            }
            let mut all = read_settings(l);
            let s = body_json().unwrap_or(json!({}));
            let mut clean = Map::new();
            if s.get("hidden").is_some_and(|v| v.as_bool().unwrap_or(!v.is_null())) {
                clean.insert("hidden".into(), json!(true));
            }
            if let Some(f) = s.get("facing") {
                clean.insert("facing".into(), json!(if f.as_str() == Some("right") { "right" } else { "left" }));
            }
            if let Some(x) = s.get("scale").and_then(Value::as_f64) {
                clean.insert("scale".into(), json!(x.clamp(0.3, 2.0)));
            }
            if let Some(pk) = s.get("pack").and_then(Value::as_str).filter(|p| safe_id(p)) {
                clean.insert("pack".into(), json!(pk));
            }
            let chars = all.get_mut("characters").and_then(Value::as_object_mut).unwrap();
            if clean.is_empty() {
                chars.remove(&cid);
            } else {
                chars.insert(cid, Value::Object(clean));
            }
            write_settings(l, &all);
            ok()
        }
        ("/api/pack-settings", "POST") => {
            let mut all = read_settings(l);
            let s = body_json().unwrap_or(json!({}));
            for k in ["packOrder", "disabled"] {
                if let Some(a) = s.get(k).and_then(Value::as_array) {
                    all.insert(k.into(), json!(a.iter().filter_map(Value::as_str).filter(|v| safe_id(v)).collect::<Vec<_>>()));
                }
            }
            write_settings(l, &all);
            ok()
        }
        ("/api/portrait", "PUT") | ("/api/portrait", "DELETE") => {
            let emo = q("emotion");
            let d = match writable(l, &q("pack"), &q("id")) {
                Ok(d) => d,
                Err(e) => return Some(bad(e)),
            };
            if emo.is_empty() || emo.len() > 32 || !safe_id(&emo) {
                return Some(bad("bad emotion"));
            }
            for ext in ["png", "webp"] {
                let _ = std::fs::remove_file(d.join(format!("{emo}.{ext}")));
            }
            if method == "DELETE" {
                return Some(ok());
            }
            let ext = if body.starts_with(b"\x89PNG\r\n\x1a\n") {
                "png"
            } else if body.len() >= 12 && &body[..4] == b"RIFF" && &body[8..12] == b"WEBP" {
                "webp"
            } else {
                return Some(bad("the image must be a PNG or WebP"));
            };
            let _ = std::fs::create_dir_all(&d);
            let _ = std::fs::write(d.join(format!("{emo}.{ext}")), body);
            ok()
        }
        _ if p.starts_with("/portraits/") => {
            let rel = percent_encoding::percent_decode_str(&p["/portraits/".len()..]).decode_utf8_lossy().into_owned();
            let (pid, inner) = rel.split_once('/').unwrap_or((&rel, ""));
            let mut path: Option<PathBuf> = None;
            if let Some(pack) = PORTRAIT_FIXTURE.packs.get(pid) {
                // the fixture's files are core paths (packs/...): under the folder that holds the built-in packs
                path = pack.files.get(inner).map(|src| l.portraits_ro.parent().unwrap_or(&l.root).join(src));
            } else if !rel.contains("..") && !rel.contains('\\') && !rel.contains(':') {
                for root in [l.portraits_ro.clone(), portraits_rw(l)] {
                    let cand = rel.split('/').fold(root.clone(), |a, b| a.join(b));
                    if cand.starts_with(&root) && cand.is_file() {
                        path = Some(cand);
                        break;
                    }
                }
            }
            match path.filter(|p| p.is_file()) {
                Some(p) => {
                    let t = if p.extension().is_some_and(|e| e == "png") { "image/png" } else { "image/webp" };
                    MockReply::File(p, t)
                }
                None => MockReply::Json(404, json!({"error": "not found"})),
            }
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portrait_routes_match_the_shared_fixture() {
        let fixture: Value = serde_json::from_str(FIXTURE_JSON).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let layout = Layout::dev(tmp.path());
        let future = tmp.path().join("scripts/future");
        std::fs::create_dir_all(&future).unwrap();
        std::fs::write(future.join("pack.json"), pretty(&fixture["futureManifest"])).unwrap();
        std::fs::write(future.join("story.json"), r#"{"future-story": {}}"#).unwrap();
        assert!(crate::studio::all_scripts(&layout).get("future-story").is_none());

        let malformed = portraits_rw(&layout).join("malformed");
        std::fs::create_dir_all(&malformed).unwrap();
        std::fs::write(malformed.join("pack.json"), pretty(&fixture["packs"]["mock-whiterun"]["manifest"])).unwrap();
        write_settings(&layout, json!({"playingStory": fixture["story"]}).as_object().unwrap());

        let request = |method, path, playing| {
            let query = |k: &str| match k {
                "id" => "Skyrim.esm|0A2C8E",
                "playing" => playing,
                "pack" => "malformed",
                "emotion" => "default",
                _ => "",
            }.to_owned();
            match route(&layout, &mut Value::Null, method, path, &query, b"", 0) {
                Some(MockReply::Json(status, data)) => (status, data),
                _ => panic!("expected JSON for {method} {path}"),
            }
        };

        let (status, rows) = request("GET", "/api/portraits", "");
        assert_eq!(status, 200);
        let keys = ["pack", "editable", "priority", "role", "sex", "story"];
        let mut actual: Vec<Value> = rows.as_array().unwrap().iter().map(|row| {
            Value::Object(keys.iter().filter_map(|key| row.get(*key).map(|v| (key.to_string(), v.clone()))).collect())
        }).collect();
        actual.sort_by(|a, b| a["pack"].as_str().cmp(&b["pack"].as_str()));
        assert_eq!(Value::Array(actual), fixture["lydiaPortraits"]);

        let (_, packs) = request("GET", "/api/packs", "");
        let malformed = packs.as_array().unwrap().iter().find(|pack| pack["id"] == "malformed").unwrap();
        assert_eq!(malformed["editable"], false);
        for method in ["PUT", "DELETE"] {
            let (status, reply) = request(method, "/api/portrait", "");
            assert_eq!(status, 400);
            assert!(reply["error"].as_str().unwrap().contains("read-only"));
        }
        assert!(request("GET", "/api/portrait-settings", "").1.get("playingStory").is_none());
        assert_eq!(request("GET", "/api/portrait-settings", "1").1.get("playingStory"), Some(&Value::Null));

        // The same manifest starts supplying links once its minimum API is supported.
        let mut manifest = fixture["futureManifest"].clone();
        manifest["api"] = json!(API_VERSION);
        std::fs::write(future.join("pack.json"), pretty(&manifest)).unwrap();
        assert_eq!(crate::studio::all_scripts(&layout)["future-story"]["portraitPacks"], json!(["mock-whiterun"]));
        assert_eq!(portrait_stories(&layout)["mock-whiterun"], manifest["name"].as_str().unwrap());
    }
}
