//! The local HTTP server the app's window loads: the static `view/` tree (the Studio at /dev/studio/, the overlay
//! page for Play mode), the app's own pages at /app/, the Studio API (studio.rs), the mock of the DLL's web API
//! (mock.rs) and the app API (/api/app/...: setup, scan, settings, install into MO2). In dev mode it is also the
//! browser Studio's server (`OStimVNStudio --serve`, tools/ui-serve.ps1), and reads a portable game snapshot
//! (snapshot.rs) when the machine config names one.
//!
//! It listens on 127.0.0.1 only. Requests must name this server in `Host` (no DNS rebinding) and, when they carry an
//! `Origin`, come from this server's own pages: a web page in a browser can't write files through it.

use crate::gamedata::GameData;
use crate::layout::Layout;
use crate::mo2;
use crate::platform::Env;
use crate::settings::{DevConfig, Settings, Source};
use crate::studio::{self, Reply};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};

/// What only the window can do: native folder pickers and opening a folder in Explorer.
pub trait Hooks: Send + Sync {
    fn has_folder_picker(&self) -> bool {
        false
    }
    fn pick_folder(&self) -> Option<PathBuf> {
        None
    }
    fn open_path(&self, _path: &Path) -> bool {
        false
    }
}

pub struct NoHooks;
impl Hooks for NoHooks {}

#[derive(Default)]
pub struct ScanState {
    pub running: bool,
    pub step: String,
    pub done: usize,
    pub total: usize,
    pub log: Vec<String>,
    pub error: Option<String>,
    pub result: Option<Value>,
}

pub struct App {
    pub layout: Layout,
    pub env: Env,
    pub dev_config: Option<DevConfig>,
    pub version: String,
    settings: Mutex<Settings>,
    game: Mutex<Option<GameData>>,
    /// The offline game index (gameindex.rs): the load order's characters, places, quests and dialogue.
    game_index: Mutex<crate::gameindex::Cache>,
    scan: Mutex<ScanState>,
    stop: AtomicBool,
    mock_settings: Mutex<Value>,
    pub port: AtomicU16,
    pub check_origin: bool,
    hooks: Box<dyn Hooks>,
    /// The live MCP endpoint's link to the open Studio page (mcp.rs).
    pub mcp: crate::mcp::Bridge,
}

pub struct Req {
    pub method: String,
    /// The path as sent (percent-encoded), without the query.
    pub path: String,
    pub query: String,
    pub host: Option<String>,
    pub origin: Option<String>,
    pub body: Vec<u8>,
}

pub struct Resp {
    pub status: u16,
    pub content_type: String,
    pub body: Vec<u8>,
    pub location: Option<String>,
}

fn json_resp(status: u16, v: &Value) -> Resp {
    Resp { status, content_type: "application/json; charset=utf-8".into(), body: serde_json::to_vec(v).unwrap(), location: None }
}

fn reply(r: Reply) -> Resp {
    json_resp(r.0, &r.1)
}

fn not_found() -> Resp {
    json_resp(404, &json!({ "error": "not found" }))
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("txt" | "md") => "text/plain; charset=utf-8",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// The decoded parts of a URL path below a root, or None for `..`, `\`, `:` or NUL.
fn safe_parts(rel: &str) -> Option<Vec<String>> {
    let rel = percent_encoding::percent_decode_str(rel).decode_utf8().ok()?.into_owned();
    if rel.contains('\\') || rel.contains('\0') || rel.contains(':') {
        return None;
    }
    let parts: Vec<String> = rel.split('/').filter(|p| !p.is_empty() && *p != ".").map(str::to_owned).collect();
    (!parts.iter().any(|p| p == "..")).then_some(parts)
}

fn file_resp(path: &Path) -> Resp {
    match std::fs::read(path) {
        Ok(body) => Resp { status: 200, content_type: content_type(path).into(), body, location: None },
        Err(_) => not_found(),
    }
}

fn static_file(root: &Path, url_path: &str, rel: &str) -> Resp {
    let Some(parts) = safe_parts(rel) else { return not_found() };
    serve_path(parts.iter().fold(root.to_path_buf(), |p, x| p.join(x)), url_path)
}

fn serve_path(path: PathBuf, url_path: &str) -> Resp {
    if path.is_dir() {
        if !url_path.ends_with('/') {
            return Resp { status: 301, content_type: "text/plain".into(), body: Vec::new(), location: Some(format!("{url_path}/")) };
        }
        return file_resp(&path.join("index.html"));
    }
    file_resp(&path)
}

impl App {
    pub fn new(layout: Layout, env: Env, dev_config: Option<DevConfig>, hooks: Box<dyn Hooks>) -> Arc<App> {
        let settings = Settings::load(&layout.state);
        // what a rescan could not delete because the page still had a file of it open
        let _ = std::fs::remove_dir_all(layout.state.join("anim.old"));
        Arc::new(App {
            layout,
            env,
            dev_config,
            version: env!("OSV_VERSION").into(),
            settings: Mutex::new(settings),
            game: Mutex::new(None),
            game_index: Mutex::new(crate::gameindex::Cache::default()),
            scan: Mutex::new(ScanState::default()),
            stop: AtomicBool::new(false),
            mock_settings: Mutex::new(crate::mock::default_settings()),
            port: AtomicU16::new(0),
            check_origin: true,
            hooks,
            mcp: crate::mcp::Bridge::default(),
        })
    }

    /// For tests: no Host / Origin check.
    pub fn without_origin_check(mut self: Arc<App>) -> Arc<App> {
        Arc::get_mut(&mut self).expect("not shared yet").check_origin = false;
        self
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    /// Use the source chosen in setup, with the exe's Data folder or the dev config as defaults.
    pub fn source(&self) -> Option<Source> {
        self.settings().source
            .or_else(|| self.env.data.as_ref().map(|d| Source::Data { data: d.clone() }))
            .or_else(|| self.dev_config.as_ref().and_then(DevConfig::source))
    }

    /// The scene asset index (scene-assets.json, generated per machine from the installed animation packs; never
    /// embedded): the installed OStim VN mod named in the dev config, else the game data (a Data folder's
    /// OStimVN/scene-assets.json, or the first enabled MO2 mod that has one), else the dev config's core checkout.
    /// None: the checker skips the prop and furniture warnings (tools/lib/scene-assets.js reads it the same way).
    pub fn scene_assets(&self) -> Option<PathBuf> {
        let rel = Path::new("OStimVN").join("scene-assets.json");
        let dev = self.dev_config.as_ref();
        let mut tries: Vec<PathBuf> = Vec::new();
        if let Some((mods, name)) = dev.and_then(|c| Some((c.mods.clone()?, c.install_mod.clone()?))) {
            tries.push(mods.join(name).join(&rel));
        }
        if let Some(source) = self.source() {
            tries.extend(crate::gamedata::layers_of(&source).into_iter().map(|(_, dir)| dir.join(&rel)));
        }
        if let Some(core) = dev.and_then(|c| c.core_repo.clone()) {
            tries.push(core.join("data").join(&rel));
        }
        tries.into_iter().find(|f| f.is_file())
    }

    /// The MO2 mods folder "Install into MO2" copies to, if known.
    pub fn mo2_mods(&self) -> Option<PathBuf> {
        let s = self.settings();
        s.mo2_mods.or_else(|| match s.source {
            Some(Source::Data { .. }) => None,
            Some(Source::Mo2 { mods, .. }) => Some(mods),
            None => self.env.mo2_instance.as_ref().and_then(|d| mo2::read_instance(d)).map(|i| i.mods)
                .or_else(|| self.dev_config.as_ref().and_then(|c| c.mods.clone())),
        }).filter(|m| m.is_dir())
    }

    fn game_data(&self, source: Option<&Source>) -> GameData {
        let base = if self.env.data.is_none() && self.settings().source.is_none() {
            self.dev_config.as_ref().and_then(|c| c.ostim_scenes.clone())
        } else {
            None
        };
        GameData::new(source, base)
    }

    fn previews_enabled(&self) -> bool {
        let s = self.settings.lock().unwrap();
        s.previews.as_deref() != Some("none")
            && (s.source.is_none() || s.last_scan.is_some())
            && !s.last_scan.as_ref().is_some_and(|scan| scan["previews"] == 0)
    }

    fn with_game<T>(&self, f: impl FnOnce(&mut GameData) -> T) -> T {
        let mut g = self.game.lock().unwrap();
        if g.is_none() {
            *g = Some(self.game_data(self.source().as_ref()));
        }
        f(g.as_mut().unwrap())
    }

    /// The portable game snapshot the Studio reads instead of a load order: dev mode, a `snapshot` in the machine
    /// config and no game data source set (snapshot.rs).
    pub fn snapshot(&self) -> Option<crate::snapshot::Snapshot> {
        if self.env.data.is_some() || self.settings().source.is_some() {
            return None;
        }
        self.dev_config.as_ref().and_then(|c| c.snapshot.clone()).map(crate::snapshot::Snapshot::new)
    }

    fn reset_game(&self) {
        *self.game.lock().unwrap() = None;
        *self.game_index.lock().unwrap() = Default::default();
    }

    fn allowed(&self, req: &Req) -> bool {
        if !self.check_origin {
            return true;
        }
        let port = self.port.load(Ordering::Relaxed);
        let hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
        if !req.host.as_ref().is_some_and(|h| hosts.iter().any(|x| x.eq_ignore_ascii_case(h))) {
            return false;
        }
        match &req.origin {
            None => true,
            Some(o) => hosts.iter().any(|h| o.eq_ignore_ascii_case(&format!("http://{h}"))),
        }
    }

    pub fn info(&self) -> Value {
        let s = self.settings();
        let l = &self.layout;
        let root = &l.roots[l.new_root];
        json!({
            "app": true, "dev": l.dev, "version": self.version,
            "packs": root.prefix, "packsPath": root.abs.to_string_lossy(),
            "mods": l.mods_label, "modsPath": l.mods_out.to_string_lossy(),
            "state": l.state.to_string_lossy(),
            "underMo2": self.env.under_mo2,
            "data": self.env.data.as_ref().map(|d| d.to_string_lossy().into_owned()),
            "source": self.source(),
            "folderPicker": self.hooks.has_folder_picker(),
            "mo2Mods": self.mo2_mods().map(|m| m.to_string_lossy().into_owned()),
            "setupDone": s.setup_done || l.dev && self.source().is_some(),
            "previews": s.previews,
            "lastScan": s.last_scan,
            "anim": self.previews_enabled() && l.anim_dir().join("index.json").is_file(),
            "prefs": s.prefs,
            "port": self.port.load(Ordering::Relaxed),
            // for the AI apps' settings: OStimVNStudio.exe --mcp (js/guide/connect.js)
            "exe": std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned()),
        })
    }

    fn update_settings(&self, f: impl FnOnce(&mut Settings)) -> std::io::Result<()> {
        let mut s = self.settings.lock().unwrap();
        f(&mut s);
        s.save(&self.layout.state)
    }

    fn mock_scenes(&self) -> Value {
        self.with_game(|g| Value::Array(g.installed_scenes().clone()))
    }
}

fn parse_body(body: &[u8]) -> Result<Value, Resp> {
    serde_json::from_slice::<Value>(if body.is_empty() { b"{}" } else { body }).map_err(|_| json_resp(400, &json!({ "error": "bad json" })))
}

/// Handles one request (the server's whole routing; tests call it directly).
pub fn route(app: &Arc<App>, req: &Req) -> Resp {
    if !app.allowed(req) {
        return json_resp(403, &json!({ "error": "forbidden", "detail": "only this app's own pages may call it" }));
    }
    let q: Vec<(String, String)> = form_urlencoded::parse(req.query.as_bytes()).into_owned().collect();
    let qget = |k: &str| q.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone()).unwrap_or_default();
    let p = percent_encoding::percent_decode_str(&req.path).decode_utf8_lossy().into_owned();
    let m = req.method.as_str();
    let l = &app.layout;
    if (m == "GET" || m == "HEAD") && (p == "/" || p == "/app/setup.html" && !q.iter().any(|(k, _)| k == "settings")) {
        let done = app.info()["setupDone"].as_bool() == Some(true);
        if p == "/" || done {
            let page = if done { "/dev/studio/" } else { "/app/setup.html" };
            return Resp { status: 302, content_type: "text/plain".into(), body: Vec::new(), location: Some(page.into()) };
        }
    }
    macro_rules! body {
        () => {
            match parse_body(&req.body) {
                Ok(v) => v,
                Err(r) => return r,
            }
        };
    }
    if p == "/api/studio/snapshot" && m == "GET" {
        return match app.snapshot().map(|s| s.context()) {
            None => json_resp(200, &Value::Null),
            Some(Ok(c)) => json_resp(200, &c),
            Some(Err(e)) => json_resp(500, &json!({ "error": e, "snapshot": true })),
        };
    }
    if let Some(s) = app.snapshot() {
        if let Some(r) = snapshot_route(&s, &p, m, &qget) {
            return match r {
                Ok(r) => r,
                Err(e) => json_resp(500, &json!({ "error": e, "snapshot": true })),
            };
        }
    }
    let dev = app.dev_config.as_ref().filter(|_| l.dev);
    let mock_characters = dev.is_some_and(|c| c.mock_characters);
    match (p.as_str(), m) {
        ("/api/scenes", "GET") => return json_resp(200, &app.mock_scenes()),
        ("/api/ostimnet", "GET") => return json_resp(200, &app.with_game(|g| g.ostimnet())),
        ("/api/actor-types", "GET") => return json_resp(200, &json!(app.with_game(|g| g.actor_types().clone()))),
        ("/api/nearby", "GET") if !mock_characters => return json_resp(200, &json!([])),
        ("/api/characters" | "/api/studio/gamedata", "GET") if p != "/api/characters" || !mock_characters => {
            let characters_api = p == "/api/characters";
            let a = crate::gameindex::Query {
                kind: if characters_api { "npc".into() } else { qget("kind") },
                query: qget("q").chars().take(270).collect(),
                npc: qget("npc"),
                quest: qget("quest"),
                first: qget("first"),
                limit: qget("limit").parse::<usize>().unwrap_or(30).clamp(1, 200),
            };
            let src = if dev.is_some_and(|c| c.fixture_index) {
                None
            } else if let Some(s) = app.source() {
                Some(crate::gameindex::source_of(&s, &l.state))
            } else {
                return json_resp(409, &json!({ "error": "Choose an MO2 profile or the game's Data folder in Studio Settings." }));
            };
            let r = crate::gameindex::query(&mut app.game_index.lock().unwrap(), src.as_ref(), &a);
            return match r {
                Ok(v) if characters_api => json_resp(200, &v["list"]),
                Ok(v) => json_resp(200, &v),
                Err(e) => json_resp(400, &json!({ "error": e })),
            };
        }
        ("/api/studio/plugins", "GET") => {
            let list: Vec<Value> = app.with_game(|g| g.plugins()).into_iter().map(|(name, layer, size, _)| json!({ "name": name, "mod": layer, "size": size })).collect();
            return json_resp(200, &json!(list));
        }
        ("/api/studio/plugin", "GET") => {
            let want = qget("name").to_lowercase();
            let Some((name, _, size, path)) = app.with_game(|g| g.plugins()).into_iter().find(|(n, ..)| n.to_lowercase() == want) else {
                return json_resp(404, &json!({ "error": "no such plugin in the enabled mods" }));
            };
            if size > 64 * 1024 * 1024 {
                return json_resp(413, &json!({ "error": "the plugin is larger than 64 MB" }));
            }
            if qget("strings") == "1" {
                let Some(source) = app.source() else { return not_found() };
                return json_resp(200, &crate::gameindex::plugin_strings(&source, &name));
            }
            return match std::fs::read(&path) {
                Ok(body) => Resp { status: 200, content_type: "application/octet-stream".into(), body, location: None },
                Err(e) => json_resp(500, &json!({ "error": "read failed", "detail": e.to_string() })),
            };
        }
        ("/api/studio/script", "GET") => {
            let Some(path) = app.with_game(|g| g.script_file(&qget("name"))) else {
                return json_resp(404, &json!({ "error": "no loose script of that name in the enabled mods" }));
            };
            return match std::fs::read(&path) {
                Ok(body) if body.len() <= 8 * 1024 * 1024 => Resp { status: 200, content_type: "application/octet-stream".into(), body, location: None },
                Ok(_) => json_resp(413, &json!({ "error": "the script is larger than 8 MB" })),
                Err(e) => json_resp(500, &json!({ "error": "read failed", "detail": e.to_string() })),
            };
        }
        ("/api/furniture-types", "GET") => return json_resp(200, &json!(app.with_game(|g| g.furniture_types()))),
        ("/api/studio/packs", "GET") => return json_resp(200, &studio::packs(l)),
        ("/api/studio/pack", "GET") => {
            return match studio::pack(l, &qget("dir")) {
                Some(mut v) => {
                    if let Some(source) = app.source() {
                        let src = crate::gameindex::source_of(&source, &l.state);
                        let mut cache = app.game_index.lock().unwrap();
                        let origins = cache.actor_origins(&src);
                        origins.quests(&mut v["quests"]);
                        for stories in v["files"].as_object_mut().into_iter().flat_map(|files| files.values_mut()).filter_map(Value::as_object_mut) {
                            origins.stories(stories);
                        }
                    }
                    json_resp(200, &v)
                }
                None => json_resp(404, &json!({ "error": "no such pack" })),
            }
        }
        ("/api/studio/save", "POST") => return reply(studio::save(l, &body!())),
        ("/api/studio/new", "POST") => return reply(studio::new_pack(l, &body!())),
        ("/api/studio/copy", "POST") => return reply(studio::copy_pack(l, &body!())),
        ("/api/studio/scene-ids", "GET") => {
            let ids: Vec<String> = qget("ids").split(',').filter(|i| !i.is_empty() && i.chars().count() <= 120).take(200).map(str::to_owned).collect();
            return json_resp(200, &app.with_game(|g| g.scene_ids(&ids)));
        }
        ("/api/studio/export", "POST") => {
            let body = body!();
            let src = app.source().map(|s| crate::gameindex::source_of(&s, &l.state));
            let scene_assets = app.scene_assets();
            let mut cache = app.game_index.lock().unwrap();
            return reply(studio::export(l, &body, scene_assets.as_deref(), src.as_ref().map(|s| cache.actor_origins(s))));
        }
        ("/api/studio/mod-file", "POST") => return reply(studio::mod_file(l, &body!())),
        ("/api/scripts", _) => return json_resp(200, &studio::all_scripts(l)),
        ("/mcp", "POST") => {
            return match crate::mcp::handle_post(&app.mcp, &l.studio_web(), &req.body) {
                Ok(Some(v)) => json_resp(200, &v),
                Ok(None) => Resp { status: 202, content_type: "application/json".into(), body: Vec::new(), location: None },
                Err(e) => json_resp(400, &e),
            }
        }
        // no server-to-client stream and no sessions: the answer to each POST is its response
        ("/mcp", _) => return json_resp(405, &json!({ "error": "POST only" })),
        ("/api/mcp/code", "GET") => return json_resp(200, &json!({ "code": crate::mcp::code_version(&l.studio_web()) })),
        ("/api/mcp/poll" | "/api/mcp/status", "GET") if q.iter().any(|(k, _)| k == "page") && qget("v") != crate::mcp::code_version(&l.studio_web()) => {
            // a page running older code (or code from before versions): no calls; it reloads
            app.mcp.stale_seen(&page_of(&q));
            return json_resp(200, &json!({ "calls": [], "reload": true, "code": crate::mcp::code_version(&l.studio_web()) }));
        }
        ("/api/mcp/poll", "GET") => {
            let calls = app.mcp.poll(&page_of(&q), crate::mcp::POLL_WAIT);
            return json_resp(200, &json!({ "calls": calls, "status": app.mcp.status(Some(&page_of(&q))) }));
        }
        ("/api/mcp/reply", "POST") => {
            let j = body!();
            let ok = j.get("id").and_then(Value::as_u64).is_some_and(|id| app.mcp.reply(id, j.get("response").cloned().unwrap_or(Value::Null)));
            return json_resp(if ok { 200 } else { 404 }, &json!({ "ok": ok }));
        }
        ("/api/mcp/status", "GET") => {
            // the page's heartbeat, also while it works on a call (a page that stops sending it is gone)
            if let Some(page) = q.iter().find(|(k, _)| k == "page") {
                app.mcp.seen(&page.1);
            }
            return json_resp(200, &app.mcp.status(q.iter().find(|(k, _)| k == "page").map(|p| p.1.as_str())));
        }
        // the page is closing (pagehide): another open page takes the calls at once
        ("/api/mcp/bye", "POST") => {
            app.mcp.bye(&page_of(&q));
            return json_resp(200, &json!({ "ok": true }));
        }
        _ => {}
    }
    if let Some(r) = app_route(app, &p, m, &req.body) {
        return r;
    }
    if mock_characters || !matches!(p.as_str(), "/api/characters" | "/api/nearby") {
        let mut ms = app.mock_settings.lock().unwrap();
        if let Some(r) = crate::mock::route(l, &mut ms, m, &p, &qget, &req.body, app.port.load(Ordering::Relaxed)) {
            return match r {
                crate::mock::MockReply::Json(s, v) => json_resp(s, &v),
                crate::mock::MockReply::File(path, t) => {
                    let mut r = file_resp(&path);
                    r.content_type = t.into();
                    r
                }
            };
        }
    }
    for (prefix, root) in [("/anim-fixture/", l.anim_fixture.clone()), ("/anim/", l.anim_dir())] {
        if let Some(rel) = req.path.strip_prefix(prefix) {
            let ok_ext = rel.ends_with(".json") || rel.ends_with(".bin");
            if m != "GET" || !ok_ext || (prefix == "/anim/" && !app.previews_enabled()) {
                return not_found();
            }
            return static_file(&root, &req.path, rel);
        }
    }
    if m != "GET" && m != "HEAD" {
        return not_found();
    }
    if let Some(rel) = req.path.strip_prefix("/app/") {
        return static_file(&l.ui, &req.path, rel);
    }
    if req.path == "/app" {
        return Resp { status: 301, content_type: "text/plain".into(), body: Vec::new(), location: Some("/app/".into()) };
    }
    // the scene asset index: from this machine's install (App::scene_assets), never from the bundle; 404 without one
    if req.path == "/data/scene-assets.json" {
        return app.scene_assets().map_or_else(not_found, |f| file_resp(&f));
    }
    // the pages: view/ of the bundle, or in dev mode the overlay with the Studio's own parts mounted (layout.rs)
    let Some(parts) = safe_parts(req.path.trim_start_matches('/')) else { return not_found() };
    serve_path(l.view_path(&parts.join("/")), &req.path)
}

/// The routes a game snapshot answers in place of the load order (as tools/lib/snapshot.js serves the Node tools), or
/// None for the others. A snapshot file that is missing or broken is an error (500), never a fallback.
fn snapshot_route(s: &crate::snapshot::Snapshot, p: &str, m: &str, qget: &dyn Fn(&str) -> String) -> Option<Result<Resp, String>> {
    const ROUTES: [&str; 9] = ["/api/scenes", "/api/studio/scene-ids", "/api/ostimnet", "/api/actor-types", "/api/characters", "/api/nearby", "/api/studio/plugins", "/api/studio/plugin", "/api/studio/gamedata"];
    if m != "GET" || !ROUTES.contains(&p) {
        return None;
    }
    let run = || -> Result<Resp, String> {
        Ok(match p {
            "/api/scenes" => {
                let snap = s.read("scenes.json")?;
                let base: HashSet<String> = snap["base"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_lowercase).collect();
                let list: Vec<Value> = snap["list"].as_array().into_iter().flatten().map(|sc| {
                    let mut sc = sc.clone();
                    let b = sc["id"].as_str().is_some_and(|id| base.contains(&id.to_lowercase()));
                    if let Some(o) = sc.as_object_mut() {
                        o.insert("base".into(), json!(b));
                    }
                    sc
                }).collect();
                json_resp(200, &Value::Array(list))
            }
            "/api/studio/scene-ids" => {
                // base: a base OStim scene of the snapshot; scene: its record; near: for an unknown "OStim..." id, the
                // closest base ids (a likely typo)
                let snap = s.read("scenes.json")?;
                let base: Vec<String> = snap["base"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
                let mut out = Map::new();
                for i in qget("ids").split(',').filter(|i| !i.is_empty() && i.chars().count() <= 120).take(200) {
                    let li = i.to_lowercase();
                    let scene = snap["list"].as_array().into_iter().flatten().find(|x| x["id"].as_str().is_some_and(|id| id.to_lowercase() == li)).cloned();
                    let mut near: Vec<&String> = Vec::new();
                    if !base.is_empty() && li.starts_with("ostim") && scene.is_none() {
                        near = base.iter().collect();
                        near.sort_by_key(|b| (crate::util::levenshtein(&li, b, 8), (*b).clone()));
                        near.truncate(3);
                    }
                    out.insert(i.to_owned(), json!({ "base": base.iter().any(|b| b.to_lowercase() == li), "scene": scene, "near": near }));
                }
                json_resp(200, &Value::Object(out))
            }
            "/api/ostimnet" => json_resp(200, &s.read("ostimnet.json")?),
            "/api/actor-types" => json_resp(200, &Value::Array(s.read("actor-types.json")?.as_object().map(|o| o.values().cloned().collect()).unwrap_or_default())),
            "/api/characters" => {
                let q = qget("q").to_lowercase();
                let limit = qget("limit").parse::<usize>().unwrap_or(300);
                let snap = s.read("characters.json")?;
                let txt = |c: &Value, k: &str| c[k].as_str().unwrap_or("").to_owned();
                let mut out: Vec<Value> = snap["list"].as_array().into_iter().flatten().filter(|c| {
                    if q.is_empty() { c["unique"].as_bool() == Some(true) } else { format!("{} {} {}", txt(c, "name"), txt(c, "id"), txt(c, "edid")).to_lowercase().contains(&q) }
                }).cloned().collect();
                out.sort_by(|a, b| (a["unique"].as_bool() != Some(true)).cmp(&(b["unique"].as_bool() != Some(true))).then_with(|| txt(a, "name").cmp(&txt(b, "name"))));
                out.truncate(limit);
                json_resp(200, &Value::Array(out))
            }
            "/api/nearby" => {
                s.validate()?;
                json_resp(200, &json!([]))
            }
            "/api/studio/plugins" | "/api/studio/plugin" => {
                let c = s.context()?;
                json_resp(409, &json!({ "error": c["pluginBrowserUnavailable"], "snapshot": true }))
            }
            "/api/studio/gamedata" => {
                let a = crate::gameindex::Query {
                    kind: qget("kind"),
                    query: qget("q").chars().take(270).collect(),
                    npc: qget("npc"),
                    quest: qget("quest"),
                    first: qget("first"),
                    limit: qget("limit").parse::<usize>().unwrap_or(30).clamp(1, 200),
                };
                if !["npc", "place", "quest", "dialogue"].contains(&a.kind.as_str()) {
                    return Ok(json_resp(400, &json!({ "error": "kind must be npc, place, quest or dialogue" })));
                }
                let c = s.context()?;
                let ix = s.read(if a.kind == "dialogue" { "game-dialogue.json" } else { "game-index.json" })?;
                let source = c["source"].as_str().unwrap_or("").to_owned();
                let warning = c["warning"].as_str().map(str::to_owned);
                match crate::gameindex::answer(&ix, "lines", source, warning, &a) {
                    Ok(v) => json_resp(200, &v),
                    Err(e) => json_resp(400, &json!({ "error": e })),
                }
            }
            _ => unreachable!("ROUTES"),
        })
    };
    Some(run())
}

/// /api/app/...: what the setup and settings pages and the Studio's app-only buttons call.
fn app_route(app: &Arc<App>, p: &str, m: &str, body: &[u8]) -> Option<Resp> {
    let body = || parse_body(body);
    let r = match (p, m) {
        ("/api/app/info", "GET") => json_resp(200, &app.info()),
        ("/api/app/detect", "GET") => {
            let instances: Vec<Value> = mo2::find_instances(&mo2::candidate_roots()).iter().map(mo2::Instance::to_json).collect();
            let current = app.env.mo2_instance.as_ref().and_then(|d| mo2::read_instance(d)).map(|i| i.to_json());
            json_resp(200, &json!({
                "underMo2": app.env.under_mo2,
                "data": app.env.data.as_ref().map(|d| d.to_string_lossy().into_owned()),
                "gameData": app.env.game_data.iter().map(|d| json!({ "path": d.to_string_lossy(), "ostim": crate::util::path_ci(d, &["SKSE", "Plugins", "OStim", "scenes"]).is_some() })).collect::<Vec<_>>(),
                "mo2Instance": current,
                "instances": instances,
            }))
        }
        ("/api/app/instance", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            let dir = PathBuf::from(j.get("dir").and_then(Value::as_str).unwrap_or(""));
            match mo2::read_instance(&dir) {
                Some(i) => json_resp(200, &i.to_json()),
                None if dir.join("mods").is_dir() && dir.join("profiles").is_dir() => {
                    json_resp(404, &json!({ "error": "no ModOrganizer.ini", "detail": "That folder has mods and profiles but no ModOrganizer.ini: pick the folder MO2's ModOrganizer.ini is in." }))
                }
                None => json_resp(404, &json!({ "error": "not an MO2 instance", "detail": "No ModOrganizer.ini in that folder. Pick the folder of your MO2 instance (where ModOrganizer.ini is)." })),
            }
        }
        ("/api/app/browse", "POST") => match app.hooks.pick_folder() {
            Some(p) => json_resp(200, &json!({ "path": p.to_string_lossy() })),
            None if !app.hooks.has_folder_picker() => json_resp(501, &json!({ "error": "Paste the folder path instead." })),
            None => json_resp(200, &json!({ "path": null })),
        },
        ("/api/app/source", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            let (source, mods) = match j.get("kind").and_then(Value::as_str) {
                Some("data") => {
                    let d = PathBuf::from(j.get("data").and_then(Value::as_str).unwrap_or(""));
                    if !d.is_dir() {
                        return Some(json_resp(400, &json!({ "error": "no such folder" })));
                    }
                    (Source::Data { data: d }, None)
                }
                Some("mo2") => {
                    let dir = PathBuf::from(j.get("instance").and_then(Value::as_str).unwrap_or(""));
                    let Some(i) = mo2::read_instance(&dir) else {
                        return Some(json_resp(400, &json!({ "error": "not an MO2 instance", "detail": "No ModOrganizer.ini in that folder." })));
                    };
                    let profile = j.get("profile").and_then(Value::as_str).map(str::to_owned).or(i.selected_profile.clone()).unwrap_or_default();
                    if !i.profile_list.contains(&profile) {
                        return Some(json_resp(400, &json!({ "error": "no such profile", "profiles": i.profile_list })));
                    }
                    let modlist = i.profiles.join(&profile).join("modlist.txt");
                    (Source::Mo2 { mods: i.mods.clone(), modlist, instance: Some(i.dir.clone()), profile: Some(profile) }, Some(i.mods))
                }
                _ => return Some(json_resp(400, &json!({ "error": "kind: data or mo2" }))),
            };
            let scan = app.scan.lock().unwrap();
            if scan.running {
                return Some(json_resp(409, &json!({ "error": "Stop the scan before changing game sources." })));
            }
            let res = app.update_settings(|s| {
                if s.source.as_ref() != Some(&source) {
                    s.source = Some(source.clone());
                    s.mo2_mods = mods;
                    s.last_scan = None;
                }
            });
            app.reset_game();
            match res {
                Ok(()) => json_resp(200, &json!({ "ok": true, "source": source })),
                Err(e) => json_resp(500, &json!({ "error": "could not save the settings", "detail": e.to_string() })),
            }
        }
        ("/api/app/mo2-mods", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            let d = j.get("dir").and_then(Value::as_str).map(PathBuf::from);
            let d = d.map(|d| mo2::read_instance(&d).map(|i| i.mods).unwrap_or(d));
            if d.as_ref().is_some_and(|d| !d.is_dir()) {
                return Some(json_resp(400, &json!({ "error": "no such folder" })));
            }
            let _ = app.update_settings(|s| s.mo2_mods = d.clone());
            json_resp(200, &json!({ "ok": true, "mo2Mods": d.map(|d| d.to_string_lossy().into_owned()) }))
        }
        ("/api/app/prefs", "POST") => {
            // the Studio's own choices (how you work: AI or by hand, the tutorial's place): merged key by key
            let j = match body() {
                Ok(Value::Object(j)) => j,
                Ok(_) => return Some(json_resp(400, &json!({ "error": "an object" }))),
                Err(r) => return Some(r),
            };
            let res = app.update_settings(|s| {
                for (k, v) in j {
                    if v.is_null() {
                        s.prefs.remove(&k);
                    } else {
                        s.prefs.insert(k, v);
                    }
                }
            });
            match res {
                Ok(()) => json_resp(200, &json!({ "ok": true, "prefs": app.settings().prefs })),
                Err(e) => json_resp(500, &json!({ "error": "could not save the settings", "detail": e.to_string() })),
            }
        }
        ("/api/app/setup-done", "POST") => {
            match app.update_settings(|s| s.setup_done = true) {
                Ok(()) => json_resp(200, &json!({ "ok": true })),
                Err(e) => json_resp(500, &json!({ "error": "could not save setup", "detail": e.to_string() })),
            }
        }
        ("/api/app/scan", "GET") => json_resp(200, &scan_status(app)),
        ("/api/app/scan", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            let previews = j.get("previews").and_then(Value::as_str).unwrap_or("all").to_owned();
            if !["all", "base", "none"].contains(&previews.as_str()) {
                return Some(json_resp(400, &json!({ "error": "previews: all, base or none" })));
            }
            start_scan(app, previews)
        }
        ("/api/app/scan/stop", "POST") => {
            app.stop.store(true, Ordering::Relaxed);
            json_resp(200, &json!({ "ok": true }))
        }
        ("/api/app/install-mod", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            reply(studio::install_mod(&app.layout, app.mo2_mods().as_deref(), &j))
        }
        ("/api/app/open", "POST") => {
            let j = match body() {
                Ok(j) => j,
                Err(r) => return Some(r),
            };
            let l = &app.layout;
            let path = match j.get("what").and_then(Value::as_str) {
                Some("mods") => Some(l.mods_out.clone()),
                Some("packs") => Some(l.roots[l.new_root].abs.clone()),
                Some("state") => Some(l.state.clone()),
                Some("export") => j.get("name").and_then(Value::as_str).filter(|n| crate::util::safe_mod_name(n)).map(|n| l.mods_out.join(n)),
                Some("mo2-mods") => app.mo2_mods(),
                _ => None,
            };
            let Some(path) = path else { return Some(json_resp(400, &json!({ "error": "what: mods, packs, state, export or mo2-mods" }))) };
            let _ = std::fs::create_dir_all(&path);
            if app.hooks.open_path(&path) {
                json_resp(200, &json!({ "ok": true, "path": path.to_string_lossy() }))
            } else {
                json_resp(501, &json!({ "error": "can't open folders here", "path": path.to_string_lossy() }))
            }
        }
        _ => return None,
    };
    Some(r)
}

fn scan_status(app: &App) -> Value {
    let s = app.scan.lock().unwrap();
    let tail: Vec<&String> = s.log.iter().rev().take(40).collect::<Vec<_>>().into_iter().rev().collect();
    json!({ "running": s.running, "step": s.step, "done": s.done, "total": s.total, "log": tail, "error": s.error, "result": s.result })
}

fn start_scan(app: &Arc<App>, previews: String) -> Resp {
    {
        let mut s = app.scan.lock().unwrap();
        if s.running {
            return json_resp(409, &json!({ "error": "running" }));
        }
        *s = ScanState { running: true, step: "Reading the installed scenes".into(), ..Default::default() };
    }
    app.stop.store(false, Ordering::Relaxed);
    let app2 = app.clone();
    std::thread::spawn(move || {
        let r = run_scan(&app2, &previews);
        let mut s = app2.scan.lock().unwrap();
        match r {
            Ok(v) => {
                s.step = "Done".into();
                s.result = Some(v.clone());
                let _ = app2.update_settings(|st| {
                    st.previews = Some(previews.clone());
                    st.last_scan = Some(v);
                });
            }
            Err(e) => {
                s.step = "Stopped".into();
                s.error = Some(e);
            }
        }
        s.running = false;
    });
    json_resp(202, &json!({ "ok": true }))
}

struct ScanSink<'a>(&'a App);

impl osv_anim::export::Sink for ScanSink<'_> {
    fn log(&mut self, line: &str) {
        let mut s = self.0.scan.lock().unwrap();
        s.log.push(line.to_owned());
        if s.log.len() > 400 {
            s.log.drain(..100);
        }
    }
    fn progress(&mut self, done: usize, total: usize) -> bool {
        let mut s = self.0.scan.lock().unwrap();
        s.done = done;
        s.total = total;
        !self.0.stop.load(Ordering::Relaxed)
    }
}

fn run_scan(app: &App, previews: &str) -> Result<Value, String> {
    let source = app.source().ok_or("Pick where your game data is first.")?;
    let mut g = app.game_data(Some(&source));
    let mut sink = ScanSink(app);
    use osv_anim::export::Sink;
    let installed = g.installed_scenes();
    let scene_id = |s: &Value| s["id"].as_str().map(str::to_owned);
    let scenes: Vec<String> = installed.iter().filter_map(scene_id).collect();
    let mut base_scenes: Vec<String> = installed.iter().filter(|s| s["base"] == true).filter_map(scene_id).collect();
    base_scenes.sort();
    let actor_types = g.actor_types().len() - 1;
    let furniture = g.furniture_types().len();
    let skeleton = app.settings().skeleton.or_else(|| app.dev_config.as_ref().and_then(|c| c.skeleton.clone())).filter(|p| p.is_file()).or_else(|| g.skeleton());
    sink.log(&format!("{} layers, {} scenes, {} creature types, {} furniture types", g.layers.len(), scenes.len(), actor_types, furniture));
    let osource = osv_anim::export::Source::Layers(g.layers.iter().rev().cloned().collect());
    *app.game.lock().unwrap() = Some(g);
    *app.game_index.lock().unwrap() = Default::default();
    let mut result = json!({ "scenes": scenes.len(), "baseScenes": base_scenes.len(), "actorTypes": actor_types, "furnitureTypes": furniture, "previews": 0, "previewMode": previews });
    if scenes.is_empty() {
        result["warning"] = json!("No OStim scenes were found. Is OStim Standalone installed and enabled in this profile?");
    }
    if previews == "none" || scenes.is_empty() {
        return Ok(result);
    }
    if previews == "base" && base_scenes.is_empty() {
        result["warning"] = json!("No base OStim Standalone scenes were found, so the 3D previews were not made.");
        return Ok(result);
    }
    let Some(skeleton) = skeleton else {
        result["warning"] = json!("No character skeleton (meshes/actors/character/character assets/skeleton.hkx, from XP32 Maximum Skeleton) was found, so the 3D previews were not made.");
        return Ok(result);
    };
    let list = if previews == "base" { base_scenes } else { scenes };
    {
        let mut s = app.scan.lock().unwrap();
        s.step = format!("Making 3D previews of {} scenes", list.len());
    }
    let state = &app.layout.state;
    let tmp = state.join("anim.new");
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let vanilla = app.layout.dev.then(|| app.layout.root.join("out").join("skeletons")).filter(|d| d.is_dir());
    let opts = osv_anim::export::ExportOptions { source: osource, skeleton, scenes: list, out: tmp.clone(), vanilla };
    let summary = osv_anim::export::export(&opts, &mut sink).map_err(|e| {
        let _ = std::fs::remove_dir_all(&tmp);
        if app.stop.load(Ordering::Relaxed) { "Stopped. The previews from before are kept.".to_owned() } else { format!("The previews failed: {e}") }
    })?;
    let cur = state.join("anim");
    let old = state.join("anim.old");
    let _ = std::fs::remove_dir_all(&old);
    if cur.exists() {
        std::fs::rename(&cur, &old).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, &cur).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&old);
    result["previews"] = json!(summary.preview_scenes);
    result["clips"] = json!(summary.clips);
    result["failedClips"] = json!(summary.failed_clips.len());
    result["clipFailures"] = json!(summary.failed_clips);
    Ok(result)
}

/// Serves `app` on `listener` until the process ends.
pub async fn serve(app: Arc<App>, listener: tokio::net::TcpListener) -> std::io::Result<()> {
    use axum::body::Body;
    use axum::extract::{Request, State};
    use axum::http::{header, HeaderValue, Response, StatusCode};
    async fn handler(State(app): State<Arc<App>>, req: Request) -> Response<Body> {
        let (parts, body) = req.into_parts();
        let bytes = match axum::body::to_bytes(body, 128 * 1024 * 1024).await {
            Ok(b) => b.to_vec(),
            Err(_) => return Response::builder().status(StatusCode::PAYLOAD_TOO_LARGE).body(Body::empty()).unwrap(),
        };
        let hv = |n: header::HeaderName| parts.headers.get(n).and_then(|v| v.to_str().ok()).map(str::to_owned);
        let req = Req {
            method: parts.method.as_str().to_owned(),
            path: parts.uri.path().to_owned(),
            query: parts.uri.query().unwrap_or("").to_owned(),
            host: hv(header::HOST),
            origin: hv(header::ORIGIN),
            body: bytes,
        };
        let head = req.method == "HEAD";
        let r = tokio::task::spawn_blocking(move || route(&app, &req)).await.unwrap_or_else(|_| json_resp(500, &json!({ "error": "server error" })));
        let mut b = Response::builder().status(r.status).header(header::CONTENT_TYPE, r.content_type).header(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        if let Some(loc) = r.location {
            b = b.header(header::LOCATION, loc);
        }
        b.body(if head { Body::empty() } else { Body::from(r.body) }).unwrap()
    }
    let router = axum::Router::new().fallback(handler).with_state(app);
    axum::serve(listener, router).await
}

/// Binds 127.0.0.1 on `port` (8777 when free), else on any free port.
pub fn bind(port: u16) -> std::io::Result<std::net::TcpListener> {
    let l = std::net::TcpListener::bind(("127.0.0.1", port)).or_else(|_| std::net::TcpListener::bind(("127.0.0.1", 0)))?;
    l.set_nonblocking(true)?;
    Ok(l)
}

/// The id a Studio page sends with its MCP poll (a tab, the app's window); "" from an older page.
fn page_of(q: &[(String, String)]) -> String {
    q.iter().find(|(k, _)| k == "page").map(|(_, v)| v.chars().take(64).collect()).unwrap_or_default()
}
