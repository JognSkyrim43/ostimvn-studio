// OStim VN Studio: the window (Tauri) over the local server (osv_studio::server).
//   OStimVNStudio.exe                     the app (portable; run it from MO2 for the best results)
//   OStimVNStudio.exe --serve [--port N]  the server only, no window (tests, a browser)
//   --repo <dir>                          dev mode on that checkout (found by itself when the exe is inside one)
//   --state <dir>                         the app's own folder instead of %LOCALAPPDATA%\OStimVN Studio
//   OStimVNStudio.exe --mcp               MCP over stdio for AI apps that only start a command: passed on to the running
//                                         app's /mcp endpoint (mcp.rs); without the app, the tools say to open it first
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use osv_studio::layout::{find_repo, Layout};
use osv_studio::server::{self, App, Hooks};
use osv_studio::settings::{DevConfig, Settings, Source};
use osv_studio::{assets, mo2, platform};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

const WEBVIEW2_URL: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

struct Args {
    serve: bool,
    mcp: bool,
    port: u16,
    repo: Option<PathBuf>,
    state: Option<PathBuf>,
}

fn args() -> Args {
    let mut a = Args { serve: false, mcp: false, port: 8777, repo: None, state: None };
    let mut it = std::env::args().skip(1);
    while let Some(x) = it.next() {
        match x.as_str() {
            "--serve" => a.serve = true,
            "--mcp" => a.mcp = true,
            "--port" => a.port = it.next().and_then(|p| p.parse().ok()).unwrap_or(8777),
            "--repo" => a.repo = it.next().map(PathBuf::from),
            "--state" => a.state = it.next().map(PathBuf::from),
            _ => {}
        }
    }
    a
}

#[cfg(windows)]
fn attach_console() {
    // a windows-subsystem exe has no console: borrow the one it was started from, for --serve's output
    unsafe {
        windows_sys::Win32::System::Console::AttachConsole(windows_sys::Win32::System::Console::ATTACH_PARENT_PROCESS);
    }
}
#[cfg(not(windows))]
fn attach_console() {}

fn fail(msg: &str) -> ! {
    platform::show_message("OStim VN Studio", msg, false);
    eprintln!("{msg}");
    std::process::exit(1);
}

fn layout(a: &Args) -> (Layout, Option<DevConfig>) {
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf));
    if let Some(repo) = a.repo.clone().or_else(|| exe_dir.as_deref().and_then(find_repo)) {
        let mut l = Layout::dev(&repo);
        if let Some(s) = &a.state {
            l.use_state(s);
        }
        let cfg = DevConfig::read(&repo);
        return (l, Some(cfg));
    }
    // never next to the exe: run from MO2 that is inside Data, where writes go to MO2's overwrite folder
    let state = a.state.clone().or_else(|| dirs::data_local_dir().map(|d| d.join("OStimVN Studio"))).unwrap_or_else(|| fail("No folder for the app's files (%LOCALAPPDATA%)."));
    let bundle = assets::unpack(&state).unwrap_or_else(|e| fail(&format!("Could not unpack the Studio's files into {}: {e}", state.display())));
    let docs = dirs::document_dir().or_else(dirs::home_dir).unwrap_or_else(|| state.clone());
    let mut l = Layout::portable(&bundle, &state, &docs);
    if a.state.is_some() {
        l.use_state(&state);
    }
    (l, None)
}

/// Run from MO2 (its VFS is hooked into this process and into every process it starts), WebView2's processes crash
/// (0xc0000005) and the window closes at once. So the app starts itself again from Windows' shell, outside the VFS,
/// and leaves a note (`<state>/from-mo2.json`: the instance and profile MO2 ran) for the new one, which then reads
/// that MO2 instance directly, as when it is picked in the setup. Returns only when that did not work.
const FROM_MO2: &str = "from-mo2.json";

fn leave_vfs(a: &Args) {
    let env = platform::detect();
    let inst = env.mo2_instance.as_deref().and_then(mo2::read_instance);
    let (l, _) = layout(a);
    let _ = std::fs::create_dir_all(&l.state);
    if let Some(i) = &inst {
        let note = serde_json::json!({ "instance": i.dir, "profile": i.selected_profile });
        let _ = std::fs::write(l.state.join(FROM_MO2), note.to_string());
    }
    let Ok(exe) = std::env::current_exe() else { return };
    let exe = platform::real_exe(&exe, inst.as_ref().map(|i| i.mods.as_path()), inst.as_ref().map(|i| i.dir.join("overwrite")).as_deref());
    let server = l.state.join("server.json");
    let before = std::fs::metadata(&server).and_then(|m| m.modified()).ok();
    // if Explorer started it inside the VFS after all, the new one must not try again (it sees this variable then)
    std::env::set_var("OSV_LEFT_VFS", "1");
    if !platform::start_from_shell(&exe) {
        return;
    }
    // the new one writes server.json once it is up; MO2 waits for this process, so wait for that, then end
    for _ in 0..100 {
        std::thread::sleep(std::time::Duration::from_millis(200));
        if std::fs::metadata(&server).and_then(|m| m.modified()).ok() != before {
            std::process::exit(0);
        }
    }
}

/// The note `leave_vfs` left (fresh only): the MO2 instance and profile to read, for the setup.
fn from_mo2(state: &Path) -> Option<(mo2::Instance, Option<String>)> {
    let path = state.join(FROM_MO2);
    let fresh = std::fs::metadata(&path).and_then(|m| m.modified()).ok()?.elapsed().is_ok_and(|e| e.as_secs() < 60);
    let note: serde_json::Value = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok())?;
    let _ = std::fs::remove_file(&path);
    if !fresh {
        return None;
    }
    let inst = mo2::read_instance(Path::new(note["instance"].as_str()?))?;
    let profile = note["profile"].as_str().map(str::to_owned).filter(|p| inst.profile_list.contains(p));
    Some((inst, profile))
}

struct WindowHooks(Arc<OnceLock<tauri::AppHandle>>);

impl Hooks for WindowHooks {
    fn has_folder_picker(&self) -> bool {
        true
    }
    fn pick_folder(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        let h = self.0.get()?;
        h.dialog().file().set_title("Pick a folder").blocking_pick_folder()?.into_path().ok()
    }
    fn open_path(&self, path: &Path) -> bool {
        use tauri_plugin_opener::OpenerExt;
        let Some(h) = self.0.get() else { return false };
        h.opener().open_path(path.to_string_lossy(), None::<&str>).is_ok()
    }
}

/// `--mcp`: the state folder the running app uses (its port is in `<state>/server.json`) and the tools' manifest.
fn mcp_proxy(a: &Args) -> ! {
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf));
    let repo = a.repo.clone().or_else(|| exe_dir.as_deref().and_then(find_repo));
    let state = a.state.clone().or_else(|| repo.as_ref().map(|r| Layout::dev(r).state)).or_else(|| dirs::data_local_dir().map(|d| d.join("OStimVN Studio")));
    let Some(state) = state else { std::process::exit(1) };
    const MANIFEST: &str = "view/dev/studio/js/mcp/manifest.json";
    let manifest = match &repo {
        Some(r) => std::fs::read(r.join("web/js/mcp/manifest.json")).ok(),
        None => assets::file(MANIFEST).map(<[u8]>::to_vec),
    }
    .and_then(|b| serde_json::from_slice(&b).ok())
    .unwrap_or(serde_json::Value::Null);
    osv_studio::mcp::stdio_proxy(&state, manifest);
    std::process::exit(0)
}

fn main() {
    let a = args();
    if a.mcp {
        mcp_proxy(&a);
    }
    if a.serve {
        attach_console();
    } else if platform::webview2_version().is_none() {
        let msg = "OStim VN Studio needs the Microsoft Edge WebView2 Runtime, which Windows 10 and 11 normally have.\n\nIt is not installed on this PC. Open the download page now? (Get the \"Evergreen Bootstrapper\", run it, then start the Studio again.)";
        if platform::show_message("OStim VN Studio: WebView2 is missing", msg, true) {
            platform::open_url(WEBVIEW2_URL);
        }
        std::process::exit(1);
    }
    if !a.serve && platform::usvfs_loaded() {
        if std::env::var_os("OSV_LEFT_VFS").is_none() {
            leave_vfs(&a);
        }
        fail("OStim VN Studio could not start outside MO2's virtual file system, and its window can't run inside it.\n\nStart OStimVNStudio.exe by itself (double-click it), or in MO2's settings (Workarounds > Executables Blacklist) add msedgewebview2.exe.");
    }
    let (layout, dev) = layout(&a);
    let _ = std::fs::create_dir_all(&layout.state);
    let handle: Arc<OnceLock<tauri::AppHandle>> = Arc::new(OnceLock::new());
    let mut env = platform::detect();
    if let Some((inst, profile)) = from_mo2(&layout.state) {
        // started from MO2 (leave_vfs): read that instance and profile, as if picked in the setup
        let mut s = Settings::load(&layout.state);
        if let Some(p) = profile.or(inst.selected_profile.clone()) {
            s.source = Some(Source::Mo2 { mods: inst.mods.clone(), modlist: inst.profiles.join(&p).join("modlist.txt"), instance: Some(inst.dir.clone()), profile: Some(p) });
        }
        s.mo2_mods = Some(inst.mods.clone());
        let _ = s.save(&layout.state);
        env.under_mo2 = true;
        env.mo2_instance = Some(inst.dir);
    }
    let hooks: Box<dyn Hooks> = if a.serve { Box::new(server::NoHooks) } else { Box::new(WindowHooks(handle.clone())) };
    let app = App::new(layout, env, dev, hooks);
    let listener = server::bind(a.port).unwrap_or_else(|e| fail(&format!("Could not open a local port: {e}")));
    let port = listener.local_addr().map(|x| x.port()).unwrap_or(a.port);
    app.port.store(port, std::sync::atomic::Ordering::Relaxed);
    // where `OStimVNStudio --mcp` finds this app (the port is another one when 8777 is taken)
    let _ = std::fs::write(app.layout.state.join("server.json"), serde_json::json!({ "port": port, "pid": std::process::id() }).to_string());
    let base = format!("http://127.0.0.1:{port}");
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("tokio");
    let srv = app.clone();
    let server_thread = std::thread::spawn(move || {
        rt.block_on(async move {
            let l = tokio::net::TcpListener::from_std(listener).expect("listener");
            if let Err(e) = server::serve(srv, l).await {
                eprintln!("server: {e}");
            }
        })
    });
    let first = if app.info()["setupDone"].as_bool() == Some(true) { "/dev/studio/" } else { "/app/setup.html" };
    if a.serve {
        println!("OStim VN Studio server: {base}{first}  (state: {})", app.layout.state.display());
        let _ = server_thread.join();
        return;
    }
    let state = app.layout.state.clone();
    let url: tauri::Url = format!("{base}{first}").parse().unwrap();
    let local = format!("{base}/");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |tapp| {
            let _ = handle.set(tapp.handle().clone());
            tauri::WebviewWindowBuilder::new(tapp, "main", tauri::WebviewUrl::External(url))
                .title("OStim VN Studio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(900.0, 600.0)
                .data_directory(state.join("webview"))
                .on_navigation(move |u| {
                    // links out of the app open in the browser, not in the Studio's window
                    if u.as_str().starts_with(&local) {
                        return true;
                    }
                    if u.scheme() == "https" || u.scheme() == "http" {
                        let _ = tauri_plugin_opener::open_url(u.as_str(), None::<&str>);
                        return false;
                    }
                    true
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| fail(&format!("The window could not start: {e}")));
}
