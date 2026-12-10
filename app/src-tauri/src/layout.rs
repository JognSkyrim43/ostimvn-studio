//! Where things live. Two modes:
//! - dev: the exe (or `--repo`) is inside an OStim VN Studio checkout (the `studio/` folder). Packs are the checkout's
//!   (scripts/, examples/, out/studio/) and core's dev test packs (vendor/ostimvn-core/tests/packs, listed as
//!   tests/packs/), exports go to out/studio-mods/, state to out/studio-app/: the same roots as the Studio MCP. The
//!   pages are put together from web/ (the Studio) and vendor/ostimvn-core/ (the overlay) as the exe has them (`mounts`).
//!   The Studio reads core only through vendor/ostimvn-core (tools/sync-core.js fills it).
//! - portable: the exe alone (in an MO2 mod's Tools folder, or any folder). The embedded files are unpacked into the
//!   state folder, `%LOCALAPPDATA%\OStimVN Studio` (never next to the exe: run from MO2, writes under Data would land in
//!   MO2's overwrite folder). The bundled packs are read-only; the writer's own packs are in `<state>/packs`, exports in
//!   `Documents\OStim VN Studio\mods`.

use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct PackRoot {
    /// The first part(s) of a pack `dir` as the client sees it (`scripts`, `examples`, `my-packs`).
    pub prefix: String,
    pub abs: PathBuf,
    pub editable: bool,
    /// `examples/<mod>/OStimVN/scripts/<pack>` instead of `<prefix>/<pack>`.
    pub examples: bool,
}

#[derive(Clone, Debug)]
pub struct Layout {
    pub dev: bool,
    /// The repo, or the unpacked bundle.
    pub root: PathBuf,
    /// The pages' tree (`/` of the server): the unpacked bundle's view/; in dev mode the overlay, under `mounts`.
    pub view: PathBuf,
    /// Dev mode: parts of the pages' tree that live elsewhere (`view/dev/studio/` is web/ ...), as (path under `/`,
    /// folder or file), most specific first. Empty in portable mode (the bundle's view/ has them in place).
    pub mounts: Vec<(String, PathBuf)>,
    pub ui: PathBuf,
    /// Settings, the WebView2 profile, the scene previews, the mock's files.
    pub state: PathBuf,
    /// The pack roots, in listing order.
    pub roots: Vec<PackRoot>,
    /// The root new packs go into (an index into `roots`).
    pub new_root: usize,
    pub mods_out: PathBuf,
    /// How exports are named on screen (`out/studio-mods`, `Documents/OStim VN Studio/mods`).
    pub mods_label: String,
    pub mock: PathBuf,
    /// The built-in portrait packs (read-only, like MO2 mods).
    pub portraits_ro: PathBuf,
    pub anim_fixture: PathBuf,
    /// The repo's own scene preview export, used in dev mode when the app made none.
    pub anim_dev: Option<PathBuf>,
}

/// The Studio checkout above `start` (a folder with web/index.html and app/src-tauri/Cargo.toml), if any.
pub fn find_repo(start: &Path) -> Option<PathBuf> {
    start.ancestors().find(|d| d.join("web/index.html").is_file() && d.join("app/src-tauri/Cargo.toml").is_file()).map(Path::to_path_buf)
}

/// The files of core the Studio reads (tools/sync-core.js), inside a Studio checkout.
pub fn vendor(repo: &Path) -> PathBuf {
    repo.join("vendor").join("ostimvn-core")
}

impl Layout {
    pub fn dev(repo: &Path) -> Layout {
        let root = repo.to_path_buf();
        let out = root.join("out");
        let state = out.join("studio-app");
        let anim_dev = std::env::var_os("OSV_ANIM").map(PathBuf::from).or_else(|| {
            let all = out.join("anim-all");
            Some(if all.join("index.json").is_file() { all } else { out.join("anim") })
        });
        let core = vendor(&root);
        let web = root.join("web");
        Layout {
            dev: true,
            view: core.join("overlay"),
            mounts: vec![
                ("dev/studio/js/pex-read.js".into(), core.join("lib").join("pex-read.js")),
                ("dev/studio".into(), web.clone()),
                ("dev/anim.html".into(), web.join("anim").join("anim.html")),
                ("dev/anim.js".into(), web.join("anim").join("anim.js")),
                ("dev".into(), core.join("overlay-dev")),
            ],
            ui: root.join("app").join("ui"),
            roots: vec![
                PackRoot { prefix: "scripts".into(), abs: root.join("scripts"), editable: true, examples: false },
                PackRoot { prefix: "examples".into(), abs: root.join("examples"), editable: true, examples: true },
                PackRoot { prefix: "tests/packs".into(), abs: core.join("tests").join("packs"), editable: true, examples: false },
                PackRoot { prefix: "out/studio".into(), abs: out.join("studio"), editable: true, examples: false },
            ],
            new_root: 3,
            mods_out: out.join("studio-mods"),
            mods_label: "out/studio-mods".into(),
            mock: out.join("mock"),
            portraits_ro: core.join("packs"),
            anim_fixture: out.join("anim-fixture"),
            anim_dev,
            state,
            root,
        }
    }

    /// `bundle`: the unpacked embedded files; `state`: the app's own folder; `documents`: the account's Documents folder.
    pub fn portable(bundle: &Path, state: &Path, documents: &Path) -> Layout {
        let mods_out = documents.join("OStim VN Studio").join("mods");
        Layout {
            dev: false,
            root: bundle.to_path_buf(),
            view: bundle.join("view"),
            mounts: Vec::new(),
            ui: bundle.join("ui"),
            roots: vec![
                PackRoot { prefix: "my-packs".into(), abs: state.join("packs"), editable: true, examples: false },
                PackRoot { prefix: "examples".into(), abs: bundle.join("examples"), editable: false, examples: true },
                PackRoot { prefix: "scripts".into(), abs: bundle.join("scripts"), editable: false, examples: false },
            ],
            new_root: 0,
            mods_label: "Documents/OStim VN Studio/mods".into(),
            mods_out,
            mock: state.join("mock"),
            portraits_ro: bundle.join("packs"),
            anim_fixture: state.join("anim-fixture"),
            anim_dev: None,
            state: state.to_path_buf(),
        }
    }

    /// An explicit --state also keeps the exports in that directory.
    pub fn use_state(&mut self, state: &Path) {
        self.state = state.to_path_buf();
        self.mods_out = state.join("mods");
        self.mods_label = self.mods_out.to_string_lossy().into_owned();
    }

    /// Where a path of the pages' tree (`dev/studio/js/x.js`, no leading slash) is: under its mount, else under `view`.
    /// `rel` is already checked (no `..`).
    pub fn view_path(&self, rel: &str) -> PathBuf {
        let rel = rel.trim_end_matches('/');
        for (at, path) in &self.mounts {
            if rel == at {
                return path.clone();
            }
            if let Some(rest) = rel.strip_prefix(at.as_str()).and_then(|r| r.strip_prefix('/')) {
                return path.join(rest);
            }
        }
        self.view.join(rel)
    }

    /// The Studio's own pages (`view/dev/studio/`): web/ in dev mode.
    pub fn studio_web(&self) -> PathBuf {
        self.view_path("dev/studio")
    }

    /// The scene preview export the app made (`<state>/anim`), else in dev mode the repo's.
    pub fn anim_dir(&self) -> PathBuf {
        let own = self.state.join("anim");
        if own.join("index.json").is_file() {
            return own;
        }
        self.anim_dev.clone().unwrap_or(own)
    }

    /// The folders the overlay's script list (`/api/scripts`) reads, as the DLL reads Data/OStimVN/scripts/.
    pub fn script_dirs(&self) -> Vec<PathBuf> {
        let mut out = Vec::new();
        // first the dev test pack tests/packs/ostimvn (osvdev-basic), as a dev install stages it into
        // Data/OStimVN/scripts/ostimvn; a single pack folder, not a folder of packs
        if let Some(t) = self.roots.iter().find(|r| r.prefix == "tests/packs") {
            out.push(t.abs.join("ostimvn"));
        }
        for r in &self.roots {
            if r.examples {
                let mut mods: Vec<PathBuf> = std::fs::read_dir(&r.abs).into_iter().flatten().flatten().map(|e| e.path()).collect();
                mods.sort();
                out.extend(mods.into_iter().map(|m| m.join("OStimVN").join("scripts")));
            } else if r.prefix != "tests/packs" && r.prefix != "out/studio" {
                out.push(r.abs.clone());
            }
        }
        out
    }
}
