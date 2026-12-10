// The server's API against fake fixtures (a bundle, a game Data folder and an MO2 instance made in a temp folder;
// no game files): the Studio contract of docs/archive/2026-12-04-studio-plan.md, the path rules, the app API.

use osv_studio::layout::Layout;
use osv_studio::platform::Env;
use osv_studio::server::{route, App, NoHooks, Req, Resp};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn write(p: &Path, s: &str) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, s).unwrap();
}

struct Fx {
    _t: tempfile::TempDir,
    root: PathBuf,
    app: Arc<App>,
}

fn scene(actors: &str, extra: &str) -> String {
    format!(r#"{{"name": "A scene", "length": 2.0, "actors": [{actors}], "speeds": [{{"animation": "a"}}], "navigations": [] {extra}}}"#)
}

fn fixture() -> Fx {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().to_path_buf();
    let bundle = root.join("bundle");
    write(&bundle.join("view/index.html"), "<p>overlay</p>");
    write(&bundle.join("view/dev/studio/index.html"), "<p>studio</p>");
    write(&bundle.join("ui/setup.html"), "<p>setup</p>");
    write(&bundle.join("examples/demo/OStimVN/scripts/demo/pack.json"), r#"{"id": "demo", "name": "Demo"}"#);
    write(&bundle.join("examples/demo/OStimVN/scripts/demo/scripts.json"), r#"{"demo-1": {"title": {"en": "Hi"}, "beats": {"a": {"scene": "OStimStandingMF"}}}}"#);
    write(&bundle.join("scripts/ostimvn/scripts.json"), "{}");
    // a game Data folder as MO2's VFS shows it
    let data = root.join("Game/Data");
    write(&data.join("Skyrim.esm"), "");
    write(&data.join("SKSE/Plugins/OStim.dll"), "");
    write(&data.join("SKSE/Plugins/OStim/scenes/OStim2P/OStimStandingMF.json"), &scene(r#"{"intendedSex": "male", "tags": ["Dominant"]}, {"intendedSex": "female"}"#, ""));
    write(&data.join("SKSE/Plugins/OStim/scenes/OAR/OARKissFF.json"), &scene(r#"{"intendedSex": "female", "type": "Npc"}, {"intendedSex": "female"}"#, r#", "furniture": "bed""#));
    write(&data.join("SKSE/Plugins/OStim/actor properties/wolf.json"), r#"{"type": "Wolf"}"#);
    write(&data.join("SKSE/Plugins/OStim/furniture types/bed.json"), r#"{"supertype": "none"}"#);
    // an MO2 instance with two profiles
    let mo2 = root.join("MO2");
    write(&mo2.join("ModOrganizer.ini"), "[General]\ngameName=Skyrim Special Edition\nselected_profile=@ByteArray(Default)\n");
    write(&mo2.join("profiles/Default/modlist.txt"), "# comment\n+Top Pack\n-Disabled\n+OStim Standalone\n");
    write(&mo2.join("mods/OStim Standalone/SKSE/Plugins/OStim/scenes/OStimStandingMF.json"), &scene(r#"{"intendedSex": "male"}, {"intendedSex": "female"}"#, ""));
    write(&mo2.join("mods/Top Pack/skse/plugins/ostim/scenes/TopSceneMM.json"), &scene(r#"{"intendedSex": "male"}, {"intendedSex": "male"}"#, ""));
    write(&mo2.join("mods/Disabled/SKSE/Plugins/OStim/scenes/NotThere.json"), &scene("", ""));
    write(&mo2.join("mods/Someone Else/readme.txt"), "not ours");
    // Only active plugins are listed, with their highest-priority file.
    write(&mo2.join("profiles/Default/plugins.txt"), "*Their Mod.esp\nInactive.esp\n");
    write(&mo2.join("mods/Top Pack/Inactive.esp"), "TES4 inactive");
    write(&mo2.join("overwrite/Their Mod.esp"), "TES4 overwrite");
    write(&mo2.join("mods/Top Pack/Their Mod.esp"), "TES4 top");
    write(&mo2.join("mods/OStim Standalone/Their Mod.esp"), "TES4 lower");
    write(&mo2.join("mods/Top Pack/scripts/TheirQuestFragments.pex"), "pex top");
    write(&mo2.join("mods/OStim Standalone/Scripts/TheirQuestFragments.pex"), "pex lower");
    write(&mo2.join("mods/Disabled/Scripts/HiddenScript.pex"), "pex hidden");
    write(&mo2.join("mods/OStim Standalone/Skyrim.esm"), "");
    write(&mo2.join("mods/Disabled/Hidden.esp"), "");
    let layout = Layout::portable(&bundle, &root.join("state"), &root.join("Documents"));
    let app = App::new(layout, Env::default(), None, Box::new(NoHooks)).without_origin_check();
    Fx { _t: t, root, app }
}

fn call(app: &Arc<App>, method: &str, url: &str, body: Option<Value>) -> (u16, Value) {
    let r = raw(app, method, url, body.map(|b| serde_json::to_vec(&b).unwrap()).unwrap_or_default(), None, None);
    let v = serde_json::from_slice(&r.body).unwrap_or(Value::Null);
    (r.status, v)
}

fn raw(app: &Arc<App>, method: &str, url: &str, body: Vec<u8>, host: Option<&str>, origin: Option<&str>) -> Resp {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    route(app, &Req { method: method.into(), path: path.into(), query: query.into(), host: host.map(Into::into), origin: origin.map(Into::into), body })
}

#[test]
fn packs_save_new_copy() {
    let f = fixture();
    let (s, packs) = call(&f.app, "GET", "/api/studio/packs", None);
    assert_eq!(s, 200);
    let dirs: Vec<&str> = packs.as_array().unwrap().iter().map(|p| p["dir"].as_str().unwrap()).collect();
    assert_eq!(dirs, vec!["examples/demo/OStimVN/scripts/demo", "scripts/ostimvn"]);
    assert_eq!(packs[0]["editable"], json!(false));

    // a bundled pack is read-only
    let (s, v) = call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "file": "scripts.json", "content": {}})));
    assert_eq!((s, v["error"].as_str()), (403, Some("read-only")));

    // new pack, then the stamp rules of save
    let (s, v) = call(&f.app, "POST", "/api/studio/new", Some(json!({"dir": "walk", "name": "A walk", "author": "me"})));
    assert_eq!((s, v["dir"].as_str()), (200, Some("my-packs/walk")));
    assert_eq!(call(&f.app, "POST", "/api/studio/new", Some(json!({"dir": "walk"}))).0, 409);
    assert_eq!(call(&f.app, "POST", "/api/studio/new", Some(json!({"dir": "../x"}))).0, 400);
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs%2Fwalk", None);
    assert_eq!(pk["meta"], json!({"id": "walk", "name": "A walk", "author": "me", "version": "1.0.0"}));
    let hash = pk["stamps"]["scripts.json"]["hash"].as_str().unwrap().to_owned();
    let content = json!({"w-1": {"title": {"en": "Ünïcode"}, "beats": {}}});
    let (s, v) = call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": "scripts.json", "content": content, "base": hash})));
    assert_eq!(s, 200, "{v}");
    let file = f.root.join("state/packs/walk/scripts.json");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "{\n  \"w-1\": {\n    \"title\": {\n      \"en\": \"Ünïcode\"\n    },\n    \"beats\": {}\n  }\n}\n");
    // stale base: 409 changed; force overwrites
    let (s, v) = call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": "scripts.json", "content": {}, "base": hash})));
    assert_eq!((s, v["error"].as_str()), (409, Some("changed")));
    assert_eq!(call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": "scripts.json", "content": {}, "base": hash, "force": true}))).0, 200);
    // a broken file on disk is never overwritten, even with force; the load names it in errors
    std::fs::write(f.root.join("state/packs/walk/bad.json"), "{ nope").unwrap();
    let (s, v) = call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": "bad.json", "content": {}, "force": true})));
    assert_eq!((s, v["error"].as_str()), (409, Some("broken")));
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/walk", None);
    assert!(pk["errors"]["bad.json"].is_string() && pk["files"].get("bad.json").is_none());
    // deleted on disk since loaded
    let (s, v) = call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": "gone.json", "content": {}, "base": "abc"})));
    assert_eq!((s, v["error"].as_str()), (409, Some("changed")));
    // a BOM is fine
    std::fs::write(f.root.join("state/packs/walk/bom.json"), "\u{feff}{\"b\": {}}").unwrap();
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/walk", None);
    assert!(pk["files"]["bom.json"]["b"].is_object());

    // path rules
    for bad in ["my-packs/../../x", "my-packs", "/etc", "my-packs\\walk", "other/x", "my-packs//walk", "C:/path"] {
        assert_eq!(call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": bad, "file": "scripts.json", "content": {}}))).0, 400, "{bad}");
    }
    for bad in ["../x.json", "a/b.json", "x.txt", ".json"] {
        assert_eq!(call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/walk", "file": bad, "content": {}}))).0, 400, "{bad}");
    }

    // copy a bundled pack into my packs
    let (s, v) = call(&f.app, "POST", "/api/studio/copy", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "to": "demo-copy"})));
    assert_eq!((s, v["dir"].as_str()), (200, Some("my-packs/demo-copy")));
    assert!(f.root.join("state/packs/demo-copy/scripts.json").is_file());
    // with a name: the copy's pack.json says it is a copy, the original keeps its name
    let (s, _) = call(&f.app, "POST", "/api/studio/copy", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "to": "demo-copy-2", "name": "Demo <b>&</b> Björn (copy)"})));
    assert_eq!(s, 200);
    let meta: Value = serde_json::from_str(&std::fs::read_to_string(f.root.join("state/packs/demo-copy-2/pack.json")).unwrap()).unwrap();
    assert_eq!(meta["name"], "Demo <b>&</b> Björn (copy)");
    assert!(meta["id"].is_string());
    let (_, list) = call(&f.app, "GET", "/api/studio/packs", None);
    let names: Vec<&str> = list.as_array().unwrap().iter().filter_map(|p| p["name"].as_str()).collect();
    assert!(names.contains(&"Demo <b>&</b> Björn (copy)"), "{names:?}");
}

#[test]
fn quests_json() {
    let f = fixture();
    assert_eq!(call(&f.app, "POST", "/api/studio/new", Some(json!({"dir": "qp", "name": "Quests"}))).0, 200);
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/qp", None);
    assert_eq!(pk["quests"], Value::Null);
    assert!(pk["stamps"]["pack.json"]["hash"].is_string());
    // quests.json saves like a script file, then comes back as `quests` (never as a script file) with its stamp
    let q = json!({"plugin": "OSVQ_Qp.esp", "npcs": {}, "quests": {}});
    assert_eq!(call(&f.app, "POST", "/api/studio/save", Some(json!({"dir": "my-packs/qp", "file": "quests.json", "content": q}))).0, 200);
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/qp", None);
    assert_eq!(pk["quests"], q);
    assert!(pk["files"].get("quests.json").is_none() && pk["stamps"]["quests.json"]["hash"].is_string());
    let (_, all) = call(&f.app, "GET", "/api/scripts", None);
    assert!(all.get("plugin").is_none() && all.get("npcs").is_none());
    // export and copy take it along
    let (s, v) = call(&f.app, "POST", "/api/studio/export", Some(json!({"dir": "my-packs/qp", "name": "Qp"})));
    assert_eq!(s, 200, "{v}");
    assert!(v["files"].as_array().unwrap().contains(&json!("OStimVN/scripts/qp/quests.json")));
    assert_eq!(call(&f.app, "POST", "/api/studio/copy", Some(json!({"dir": "my-packs/qp", "to": "qp2"}))).0, 200);
    assert!(f.root.join("state/packs/qp2/quests.json").is_file());
    // a broken quests.json: named in errors, and export refuses
    std::fs::write(f.root.join("state/packs/qp/quests.json"), "{ nope").unwrap();
    let (_, pk) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/qp", None);
    assert!(pk["errors"]["quests.json"].is_string() && pk["quests"].is_null());
    let (s, v) = call(&f.app, "POST", "/api/studio/export", Some(json!({"dir": "my-packs/qp", "name": "Qp"})));
    assert_eq!((s, v["error"].as_str()), (409, Some("broken")));
}

#[test]
fn export_mod_file_and_install() {
    let f = fixture();
    let data = f.root.join("Game/Data");
    write(&data.join("OStimVN/scene-assets.json"),
        r#"{"scenes":{"ostimstandingmf":{"props":[{"plugin":"SceneProps.esp"}]}}}"#);
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "data", "data": data}))).0, 200);
    let (s, v) = call(&f.app, "POST", "/api/studio/export", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "name": "My Demo"})));
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["rel"], json!("Documents/OStim VN Studio/mods/My Demo"));
    assert_eq!(v["files"], json!(["OStimVN/scripts/demo/pack.json", "OStimVN/scripts/demo/scripts.json", "README.txt", "meta.ini", "ostimvn-studio.json"]));
    let mod_ = f.root.join("Documents/OStim VN Studio/mods/My Demo");
    assert!(mod_.join("ostimvn-studio.json").is_file());
    let readme = std::fs::read_to_string(mod_.join("README.txt")).unwrap();
    assert!(readme.contains("  Hi\r\n") && !readme.contains("demo-1"));
    assert!(readme.contains("  SceneProps.esp\r\n"));
    assert!(readme.contains("It has no plugin"));
    assert!(std::fs::read_to_string(mod_.join("meta.ini")).unwrap().starts_with("[General]\r\ngameName=SkyrimSE\r\n"));
    assert_eq!(call(&f.app, "POST", "/api/studio/export", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "name": "../x"}))).0, 400);

    // mod-file: one binary file into the exported mod folder
    let (s, v) = call(&f.app, "POST", "/api/studio/mod-file", Some(json!({"name": "My Demo", "path": "Scripts/Quest.pex", "base64": "AAEC/w=="})));
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["rel"], json!("Documents/OStim VN Studio/mods/My Demo/Scripts/Quest.pex"));
    assert_eq!(std::fs::read(mod_.join("Scripts/Quest.pex")).unwrap(), vec![0, 1, 2, 255]);
    assert_eq!(PathBuf::from(v["path"].as_str().unwrap()), mod_.join("Scripts").join("Quest.pex"));
    for (name, path) in [("My Demo", "../x.esp"), ("My Demo", "/x.esp"), ("My Demo", "C:/path.esp"), ("My Demo", "a/./b"), ("a/b", "x.esp"), ("..", "x.esp"), ("My Demo", "")] {
        let (s, _) = call(&f.app, "POST", "/api/studio/mod-file", Some(json!({"name": name, "path": path, "base64": "AA=="})));
        assert_eq!(s, 400, "{name} {path}");
    }
    assert_eq!(call(&f.app, "POST", "/api/studio/mod-file", Some(json!({"name": "My Demo", "path": "x.esp", "base64": "not base64!"}))).0, 400);

    // install into MO2: no mods folder known yet
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo"})));
    assert_eq!((s, v["error"].as_str()), (409, Some("no-mo2")));
    let mo2 = f.root.join("MO2");
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "mo2", "instance": mo2.to_string_lossy()}))).0, 200);
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo", "destination": mo2.join("mods")})));
    assert_eq!((s, v["error"].as_str()), (409, Some("confirm-mo2")));
    assert!(!mo2.join("mods/My Demo").exists());
    let confirm = v["mods"].clone();
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo", "confirmMods": confirm})));
    assert_eq!(s, 200, "{v}");
    assert!(mo2.join("mods/My Demo/OStimVN/scripts/demo/scripts.json").is_file());
    assert!(mo2.join("mods/My Demo/Scripts/Quest.pex").is_file());
    // again: it is ours, so it may be updated, only when asked
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo"})));
    assert_eq!((s, v["error"].as_str(), v["suggest"].as_str()), (409, Some("installed"), Some("My Demo (2)")));
    std::fs::write(mo2.join("mods/My Demo/extra-by-hand.txt"), "kept").unwrap();
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo", "update": true, "confirmMods": confirm})));
    assert_eq!((s, v["updated"].as_bool()), (200, Some(true)));
    assert!(mo2.join("mods/My Demo/extra-by-hand.txt").is_file());
    // another mod's folder is never touched, update or not
    call(&f.app, "POST", "/api/studio/export", Some(json!({"dir": "examples/demo/OStimVN/scripts/demo", "name": "Someone Else"})));
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "Someone Else", "update": true})));
    assert_eq!((s, v["error"].as_str()), (409, Some("exists")));
    assert_eq!(std::fs::read_dir(mo2.join("mods/Someone Else")).unwrap().count(), 1);
    let (s, _) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "Someone Else", "as": "Someone Else (2)", "confirmMods": confirm})));
    assert_eq!(s, 200);
    let scratch = f.root.join("scratch mods");
    std::fs::create_dir(&scratch).unwrap();
    let (s, v) = call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "My Demo", "destination": scratch})));
    assert_eq!(s, 200, "{v}");
    assert!(scratch.join("My Demo/Scripts/Quest.pex").is_file());
    let (_, info) = call(&f.app, "GET", "/api/app/info", None);
    assert_eq!(info["mo2Mods"].as_str(), mo2.join("mods").to_str());
}

#[test]
fn reexport_and_update_replace_the_managed_manifest() {
    let f = fixture();
    let dir = "examples/demo/OStimVN/scripts/demo";
    let pack = f.root.join("bundle").join(dir);
    let export = |quest_files| call(&f.app, "POST", "/api/studio/export",
        Some(json!({"dir": dir, "name": "Demo", "questFiles": quest_files})));
    let artifacts = |stem| {
        use base64::Engine;
        let mut header = Vec::new();
        for master in [b"Skyrim.esm\0".as_slice(), b"ExampleFollower.esp\0"] {
            header.extend(b"MAST");
            header.extend((master.len() as u16).to_le_bytes());
            header.extend(master);
            header.extend(b"DATA\x08\0\0\0\0\0\0\0\0\0");
        }
        let mut plugin = Vec::from(b"TES4");
        plugin.extend((header.len() as u32).to_le_bytes());
        plugin.extend([0; 16]);
        plugin.extend(header);
        json!([
            {"path": format!("{stem}.esp"), "base64": base64::engine::general_purpose::STANDARD.encode(plugin)},
            {"path": format!("SEQ/{stem}.seq"), "base64": "AA=="}
        ])
    };
    write(&pack.join("quests.json"), r#"{"plugin":"First.esp"}"#);
    let (s, v) = export(artifacts("First"));
    assert_eq!((s, v["plugin"].as_str()), (200, Some("First.esp")), "{v}");
    let output = PathBuf::from(v["path"].as_str().unwrap());
    let readme = std::fs::read_to_string(output.join("README.txt")).unwrap();
    assert!(readme.contains("First.esp"));
    assert!(readme.contains("  Skyrim.esm\r\n  ExampleFollower.esp\r\n"));
    write(&output.join("OStimVN/scripts/demo/by-hand.txt"), "export notes");
    write(&output.join("Manual.esp"), "my plugin");
    let mo2 = f.root.join("MO2");
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "mo2", "instance": mo2}))).0, 200);
    let confirm = std::fs::canonicalize(mo2.join("mods")).unwrap();
    let install = |update| call(&f.app, "POST", "/api/app/install-mod", Some(json!({"name": "Demo", "update": update, "mods": mo2.join("mods"), "confirmMods": confirm})));
    assert_eq!(install(false).0, 200);
    let installed = mo2.join("mods/Demo");
    assert!(installed.join("First.esp").exists());
    assert!(!installed.join("Manual.esp").exists());
    write(&installed.join("OStimVN/scripts/demo/by-hand.txt"), "install notes");

    write(&pack.join("quests.json"), r#"{"plugin":"Second.esp"}"#);
    assert_eq!(export(json!([{"path":"Second.esp","base64":"!"}])).0, 400);
    assert!(output.join("First.esp").exists());
    assert!(!output.join("Second.esp").exists());
    assert_eq!(export(artifacts("Second")).0, 200);
    assert!(!output.join("First.esp").exists());
    assert!(!output.join("SEQ/First.seq").exists());
    assert_eq!(install(true).0, 200);
    assert!(!installed.join("First.esp").exists());
    assert!(!installed.join("SEQ/First.seq").exists());
    assert!(installed.join("Second.esp").exists());
    assert!(installed.join("SEQ/Second.seq").exists());

    let (s, v) = export(json!([]));
    assert_eq!((s, v["plugin"].as_str()), (200, Some("")));
    let readme = std::fs::read_to_string(output.join("README.txt")).unwrap();
    assert!(readme.contains("It has no plugin") && !readme.contains("Second.esp") && !readme.contains("ExampleFollower.esp"));
    assert_eq!(install(true).0, 200);
    for folder in [&output, &installed] {
        assert!(!folder.join("Second.esp").exists());
        assert!(!folder.join("SEQ/Second.seq").exists());
    }
    assert_eq!(std::fs::read_to_string(output.join("OStimVN/scripts/demo/by-hand.txt")).unwrap(), "export notes");
    assert_eq!(std::fs::read_to_string(installed.join("OStimVN/scripts/demo/by-hand.txt")).unwrap(), "install notes");

    write(&pack.join("quests.json"), r#"{"plugin":"Manual.esp"}"#);
    assert_eq!(export(artifacts("Manual")).0, 409);
    assert_eq!(std::fs::read_to_string(output.join("Manual.esp")).unwrap(), "my plugin");
    assert_eq!(std::fs::read_to_string(output.join("README.txt")).unwrap(), readme);
}

#[test]
fn copy_remaps_story_and_plugin_references() {
    let f = fixture();
    let dir = "examples/demo/OStimVN/scripts/demo";
    let pack = f.root.join("bundle").join(dir);
    write(&pack.join("other.json"), r#"{
        "lead": {"title": "Solo"},
        "demo-2": {
            "versionOf": "demo-1", "soloFallback": "lead",
            "cast": {"lead":{"id":"Old.esp|000801"}},
            "setup": {"positions":["player","lead"],"dominant":["lead"]},
            "beats": {"end":{"then":{"story":"demo-1","fallback":"other-pack-story","ref":"old.esp|000800"}}}
        }
    }"#);
    write(&pack.join("quests.json"), r#"{"plugin":"Old.esp","extends":{"plugin":"Other.esp"},"quests":{"meeting":{"starts":[{"story":"demo-1"},{"stories":["demo-2","other-pack-story"],"when":{"globals":{"OLD.ESP|000800":">0"}}}]}}}"#);
    let (s, v) = call(&f.app, "POST", "/api/studio/copy", Some(json!({"dir": dir, "to": "my-demo"})));
    assert_eq!(s, 200, "{v}");
    let (_, p) = call(&f.app, "GET", "/api/studio/pack?dir=my-packs/my-demo", None);
    assert_eq!(p["meta"]["id"], "my-demo");
    assert!(p["files"]["scripts.json"]["my-demo-demo-1"].is_object());
    let story = &p["files"]["other.json"]["my-demo-demo-2"];
    assert_eq!(story["versionOf"], "my-demo-demo-1");
    assert_eq!(story["soloFallback"], "my-demo-lead");
    assert_eq!(story["setup"], json!({"positions":["player","lead"],"dominant":["lead"]}));
    let plugin = p["quests"]["plugin"].as_str().unwrap();
    assert_ne!(plugin, "Old.esp");
    assert_eq!(p["quests"]["extends"]["plugin"], "Other.esp");
    let form = format!("{plugin}|000800");
    assert_eq!(story["cast"]["lead"]["id"], format!("{plugin}|000801"));
    assert_eq!(story["beats"]["end"]["then"], json!({"story":"my-demo-demo-1","fallback":"other-pack-story","ref":form}));
    let starts = &p["quests"]["quests"]["meeting"]["starts"];
    assert_eq!(starts[0]["story"], "my-demo-demo-1");
    assert_eq!(starts[1]["stories"], json!(["my-demo-demo-2", "other-pack-story"]));
    assert_eq!(starts[1]["when"]["globals"][&form], ">0");
}

#[test]
fn game_data_from_data_folder_and_mo2() {
    let f = fixture();
    let (_, types) = call(&f.app, "GET", "/api/actor-types", None);
    assert_eq!(types, json!(["npc"]));
    let data = f.root.join("Game/Data");
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "data", "data": data.to_string_lossy()}))).0, 200);
    assert_eq!(call(&f.app, "GET", "/api/actor-types", None).1, json!(["npc", "Wolf"]));
    assert_eq!(call(&f.app, "GET", "/api/furniture-types", None).1, json!([{"id": "bed", "supertype": "none"}]));
    let (_, scenes) = call(&f.app, "GET", "/api/scenes", None);
    let by_id = |id: &str| scenes.as_array().unwrap().iter().find(|s| s["id"] == id).cloned().unwrap();
    let s = by_id("OStimStandingMF");
    assert_eq!(s["pack"], json!("OStim2P"));
    assert_eq!(s["base"], true);
    assert_eq!(s["actors"], json!([{"intendedSex": "male", "dominant": true}, {"intendedSex": "female"}]));
    let s = by_id("OARKissFF");
    assert_eq!((s["pack"].as_str(), s["furniture"].as_str()), (Some("OAR"), Some("bed")));
    assert_eq!(s["actors"][0]["type"], json!("npc"));
    assert_eq!(s["base"], false);
    // scene-ids: a base id, a typo, and an unknown one
    let (_, ids) = call(&f.app, "GET", "/api/studio/scene-ids?ids=OStimStandingMF,OStimStandinMF,OARKissFF,Other", None);
    assert_eq!(ids["OStimStandingMF"]["base"], json!(true));
    assert_eq!(ids["OStimStandinMF"]["near"], json!(["OStimStandingMF"]));
    assert_eq!(ids["Other"], json!({"base": false, "near": null}));
    assert_eq!(ids["OARKissFF"]["base"], false);

    // an MO2 profile: enabled mods only, the top of modlist.txt wins, folder names in any case
    let mo2 = f.root.join("MO2");
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "mo2", "instance": mo2.to_string_lossy(), "profile": "Nope"}))).0, 400);
    assert_eq!(call(&f.app, "POST", "/api/app/source", Some(json!({"kind": "mo2", "instance": mo2.to_string_lossy()}))).0, 200);
    let (_, scenes) = call(&f.app, "GET", "/api/scenes", None);
    let mut ids: Vec<&str> = scenes.as_array().unwrap().iter().map(|s| s["id"].as_str().unwrap()).collect();
    ids.sort();
    assert_eq!(ids, vec!["OStimStandingMF", "TopSceneMM"]);
    let (_, info) = call(&f.app, "GET", "/api/app/info", None);
    assert_eq!(info["source"]["profile"], json!("Default"));
    assert_eq!(PathBuf::from(info["mo2Mods"].as_str().unwrap()), mo2.join("mods"));

    // "Extend a mod": the plugins of the enabled mods, and one plugin's bytes
    let (_, plugins) = call(&f.app, "GET", "/api/studio/plugins", None);
    assert_eq!(plugins, json!([{"name": "Their Mod.esp", "mod": "Overwrite", "size": 14}]));
    let r = raw(&f.app, "GET", "/api/studio/plugin?name=their%20mod.esp", Vec::new(), None, None);
    assert_eq!((r.status, r.body.as_slice()), (200, b"TES4 overwrite".as_slice()));
    assert_eq!(call(&f.app, "GET", "/api/studio/plugin?name=Hidden.esp", None).0, 404);
    assert_eq!(call(&f.app, "GET", "/api/studio/plugin?name=Inactive.esp", None).0, 404);
    // a loose compiled script as the game loads it (the top mod wins, any case), never a disabled mod's or a path
    let r = raw(&f.app, "GET", "/api/studio/script?name=theirquestfragments", Vec::new(), None, None);
    assert_eq!((r.status, r.body.as_slice()), (200, b"pex top".as_slice()));
    assert_eq!(call(&f.app, "GET", "/api/studio/script?name=HiddenScript", None).0, 404);
    assert_eq!(call(&f.app, "GET", "/api/studio/script?name=..%2FTheirQuestFragments", None).0, 404);
}

#[test]
fn scan_reports_base_count_and_hides_previous_previews() {
    let f = fixture();
    let data = f.root.join("Game/Data");
    // Switching away from an MO2 profile clears its implicit install destination.
    let mo2 = f.root.join("MO2");
    let env = Env { data: Some(data.clone()), mo2_instance: Some(mo2.clone()), ..Env::default() };
    let app = App::new(f.app.layout.clone(), env, None, Box::new(NoHooks)).without_origin_check();
    assert_eq!(call(&app, "POST", "/api/app/source", Some(json!({"kind": "mo2", "instance": mo2}))).0, 200);
    let (_, info) = call(&app, "GET", "/api/app/info", None);
    assert_eq!(info["source"]["kind"], "mo2");
    assert!(info["mo2Mods"].is_string());

    // The old export includes a scene that was removed from the source.
    write(&f.root.join("state/anim/index.json"), r#"{"scenes":{"Removed":{"speeds":[{"clips":["old.bin"]}]}}}"#);
    call(&app, "POST", "/api/app/source", Some(json!({"kind": "data", "data": data.to_string_lossy()})));
    assert!(call(&app, "GET", "/api/app/info", None).1["mo2Mods"].is_null());
    assert_eq!(call(&app, "POST", "/api/app/scan", Some(json!({"previews": "base"}))).0, 202);
    let mut st = Value::Null;
    for _ in 0..200 {
        st = call(&app, "GET", "/api/app/scan", None).1;
        if st["running"] == json!(false) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    assert_eq!(st["result"]["scenes"], json!(2), "{st}");
    assert_eq!(st["result"]["baseScenes"], 1);
    assert_eq!(call(&app, "GET", "/anim/index.json", None).0, 404);
    let (_, scenes) = call(&app, "GET", "/api/scenes", None);
    assert_eq!(scenes.as_array().unwrap().len(), 2);
    assert!(scenes.as_array().unwrap().iter().all(|s| s["id"] != "Removed"));
    assert!(st["result"]["warning"].as_str().unwrap().contains("skeleton"));
    assert_eq!(call(&app, "GET", "/api/app/info", None).1["lastScan"]["scenes"], json!(2));
}

#[test]
fn static_files_and_origin_rules() {
    let f = fixture();
    assert_eq!(raw(&f.app, "GET", "/dev/studio/", vec![], None, None).body, b"<p>studio</p>");
    let r = raw(&f.app, "GET", "/dev/studio", vec![], None, None);
    assert_eq!((r.status, r.location.as_deref()), (301, Some("/dev/studio/")));
    assert_eq!(raw(&f.app, "GET", "/app/setup.html", vec![], None, None).body, b"<p>setup</p>");
    for bad in ["/../state/settings.json", "/%2e%2e/bundle/view/index.html", "/dev/..%5c..%5cx", "/anim/../x.json"] {
        assert_eq!(raw(&f.app, "GET", bad, vec![], None, None).status, 404, "{bad}");
    }
    // with the check on (the real server): only this server's own pages
    let layout = Layout::portable(&f.root.join("bundle"), &f.root.join("state2"), &f.root.join("Documents"));
    let app = App::new(layout, Env::default(), None, Box::new(NoHooks));
    app.port.store(8777, std::sync::atomic::Ordering::Relaxed);
    let body = serde_json::to_vec(&json!({"dir": "x"})).unwrap();
    assert_eq!(raw(&app, "POST", "/api/studio/new", body.clone(), Some("127.0.0.1:8777"), Some("https://evil.example")).status, 403);
    assert_eq!(raw(&app, "GET", "/api/studio/packs", vec![], Some("evil.example:8777"), None).status, 403);
    assert_eq!(raw(&app, "POST", "/api/studio/new", body, Some("127.0.0.1:8777"), Some("http://127.0.0.1:8777")).status, 200);
    assert_eq!(raw(&app, "GET", "/api/studio/packs", vec![], Some("localhost:8777"), None).status, 200);
}

#[test]
fn studio_entry_uses_persisted_setup_state() {
    let f = fixture();
    let entry = |app| raw(app, "GET", "/", vec![], None, None).location;
    assert_eq!(entry(&f.app).as_deref(), Some("/app/setup.html"));
    assert_eq!(call(&f.app, "POST", "/api/app/setup-done", Some(json!({}))).0, 200);
    let reopened = App::new(
        Layout::portable(&f.root.join("bundle"), &f.root.join("state"), &f.root.join("Documents")),
        Env::default(), None, Box::new(NoHooks),
    ).without_origin_check();
    assert_eq!(entry(&reopened).as_deref(), Some("/dev/studio/"));
    let setup = raw(&reopened, "GET", "/app/setup.html", vec![], None, None);
    assert_eq!(setup.location.as_deref(), Some("/dev/studio/"));
    assert_eq!(raw(&reopened, "GET", "/app/setup.html?settings=1", vec![], None, None).body, b"<p>setup</p>");
    assert_eq!(raw(&reopened, "GET", "/index.html?studio=1", vec![], None, None).body, b"<p>overlay</p>");
}

#[test]
fn dev_mode_reads_the_repo() {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap();
    let t = tempfile::tempdir().unwrap();
    let mut layout = Layout::dev(&repo);
    layout.state = t.path().to_path_buf();
    let demo = osv_studio::settings::DevConfig { fixture_index: true, mock_characters: true, ..Default::default() };
    let app = App::new(layout, Env::default(), Some(demo), Box::new(NoHooks)).without_origin_check();
    let (_, packs) = call(&app, "GET", "/api/studio/packs", None);
    let dirs: Vec<&str> = packs.as_array().unwrap().iter().map(|p| p["dir"].as_str().unwrap()).collect();
    assert!(dirs.contains(&"tests/packs/ostimvn"), "{dirs:?}");
    assert!(dirs.iter().any(|d| d.starts_with("examples/") && d.contains("/OStimVN/scripts/")));
    assert!(dirs.iter().any(|d| d.starts_with("tests/packs/")));
    let r = raw(&app, "GET", "/dev/studio/", vec![], None, None);
    assert!(String::from_utf8_lossy(&r.body).contains("OStim VN Studio"));
    let (_, scripts) = call(&app, "GET", "/api/scripts", None);
    assert_eq!(scripts["osvdev-basic"]["pack"], json!("ostimvn"));
    let (_, chars) = call(&app, "GET", "/api/characters?q=ly", None);
    assert_eq!(chars[0]["name"], json!("Lydia"));
    let (_, npc) = call(&app, "GET", "/api/studio/gamedata?kind=npc&q=skyrim.esm%7C01347b", None);
    assert_eq!(npc["source"], json!("Demo data (the Studio mock)"));
    assert_eq!(npc["list"][0]["id"], json!("Skyrim.esm|01347B"));
}

#[test]
fn portable_does_not_fall_back_to_demo_characters() {
    let f = fixture();
    let layout = Layout::portable(&f.root.join("bundle"), &f.root.join("fresh-state"), &f.root.join("Documents"));
    let app = App::new(layout, Env::default(), None, Box::new(NoHooks)).without_origin_check();
    for path in ["/api/characters?q=ly", "/api/studio/gamedata?kind=npc&q=camilla"] {
        let (status, data) = call(&app, "GET", path, None);
        assert_eq!(status, 409);
        assert!(data["error"].as_str().unwrap().contains("Studio Settings"));
    }
    assert_eq!(call(&app, "GET", "/api/nearby", None).1, json!([]));
}

/// A portable game snapshot (dev mode, `snapshot` in the machine config, no load order): the server answers from its
/// files, refuses the plugin browser, and says to re-export when a file is missing or of another format version.
#[test]
fn game_snapshot_routes() {
    let f = fixture();
    let snap = f.root.join("snapshot");
    let file = |name: &str, data: Value| write(&snap.join(name), &json!({ "format": "ostim-vn-game-snapshot", "data": data }).to_string());
    let manifest = |created: &str, version: i64| {
        write(&snap.join("manifest.json"), &json!({ "format": "ostim-vn-game-snapshot", "version": version, "profile": "Default", "created": created, "mods": [], "plugins": [], "sceneMods": [] }).to_string())
    };
    manifest("2020-01-02T03:04:05.000Z", 2);
    file("scenes.json", json!({ "list": [{ "id": "OStimStandingMF", "name": "Standing" }, { "id": "Extra", "name": "Extra" }], "base": ["ostimstandingmf"] }));
    file("ostimnet.json", json!({ "descriptions": { "Extra": "A walk." }, "meta": {} }));
    file("actor-types.json", json!({ "npc": "npc", "wolf": "Wolf" }));
    file("game-index.json", json!({ "plugins": [], "npcs": [{ "id": "Mock.esp|000800", "name": "Mira", "edid": "MockMira", "unique": true }], "places": [], "quests": [] }));
    file("game-dialogue.json", json!({ "plugins": [], "lines": [] }));
    file("characters.json", json!({ "list": [{ "id": "Mock.esp|000800", "name": "Mira", "edid": "MockMira", "unique": true }, { "id": "Mock.esp|000801", "name": "Guard", "edid": "MockGuard", "unique": false }] }));
    let layout = Layout::portable(&f.root.join("bundle"), &f.root.join("state-snap"), &f.root.join("Documents"));
    let dev = osv_studio::settings::DevConfig { snapshot: Some(snap.clone()), ..Default::default() };
    let app = App::new(layout, Env::default(), Some(dev), Box::new(NoHooks)).without_origin_check();

    let (_, ctx) = call(&app, "GET", "/api/studio/snapshot", None);
    assert_eq!(ctx["source"], json!("snapshot Default 2020-01-02"));
    assert!(ctx["warning"].as_str().unwrap().contains("older than 14 days"));
    let (_, scenes) = call(&app, "GET", "/api/scenes", None);
    assert_eq!(scenes.as_array().unwrap().iter().map(|s| s["base"].clone()).collect::<Vec<_>>(), vec![json!(true), json!(false)]);
    assert_eq!(call(&app, "GET", "/api/ostimnet", None).1["descriptions"]["Extra"], json!("A walk."));
    assert_eq!(call(&app, "GET", "/api/actor-types", None).1, json!(["npc", "Wolf"]));
    assert_eq!(call(&app, "GET", "/api/characters", None).1.as_array().unwrap().len(), 1, "no query: the unique ones");
    assert_eq!(call(&app, "GET", "/api/characters?q=guard", None).1[0]["name"], json!("Guard"));
    assert_eq!(call(&app, "GET", "/api/nearby", None).1, json!([]));
    let (status, plugins) = call(&app, "GET", "/api/studio/plugins", None);
    assert_eq!((status, &plugins["error"]), (409, &ctx["pluginBrowserUnavailable"]));
    let (_, npc) = call(&app, "GET", "/api/studio/gamedata?kind=npc&q=mira", None);
    assert_eq!((npc["source"].as_str(), npc["list"][0]["id"].as_str()), (Some("snapshot Default 2020-01-02"), Some("Mock.esp|000800")));
    assert!(npc["warning"].is_string());
    let (_, ids) = call(&app, "GET", "/api/studio/scene-ids?ids=OStimStandingMF,OStimStandinMF", None);
    assert_eq!((&ids["OStimStandingMF"]["base"], &ids["OStimStandinMF"]["near"]), (&json!(true), &json!(["ostimstandingmf"])));

    std::fs::remove_file(snap.join("game-dialogue.json")).unwrap();
    let (status, err) = call(&app, "GET", "/api/scenes", None);
    assert_eq!(status, 500);
    assert!(err["error"].as_str().unwrap().contains("game-dialogue.json") && err["error"].as_str().unwrap().contains("Re-export"), "{err}");
    file("game-dialogue.json", json!({ "plugins": [], "lines": [] }));
    manifest("2020-01-02T03:04:05.000Z", 3);
    let (status, err) = call(&app, "GET", "/api/studio/gamedata?kind=place", None);
    assert_eq!(status, 500);
    assert!(err["error"].as_str().unwrap().contains("format version 3"), "{err}");
}
