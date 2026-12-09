// Embeds the Studio's web files and the bundled script packs into the exe (one portable file), under the names the
// server serves them by (src/layout.rs mounts):
//   view/              core's overlay page (vendor/ostimvn-core/overlay), with view/dev/ = vendor/ostimvn-core/overlay-dev,
//                      view/dev/studio/ = web/ (minus web/anim and web/data/local) and js/pex-read.js =
//                      vendor/ostimvn-core/lib/pex-read.js, view/dev/anim.* = web/anim/
//   ui/                app/ui/
//   scripts/ostimvn/   core's dev test pack (vendor/ostimvn-core/tests/packs/ostimvn)
//   packs/             core's built-in portrait packs (vendor/ostimvn-core/packs)
//   examples/<mod>/OStimVN/  each finished example's OStimVN/ folder (scripts and portraits; an example whose pack.json
//                      says "status": "draft" is not finished and stays out, as in tools/release.ps1)
// Core's files come only from vendor/ostimvn-core, git-ignored: this build first runs node tools/prepare.js, which copies
// core at core.ref there (tools/sync-core.js) and writes web/js/spec.js and web/js/mcp/manifest.json from source.
// Nothing made from a user's installed mods is embedded: the scene asset index (scene-assets.json) is read at run time
// from the user's own install (server.rs App::scene_assets), and the build fails if one would be embedded.
// At run time the files are unpacked once per build into the app's own folder (src/assets.rs), so the server reads
// plain files in dev and portable mode alike.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

fn walk(dir: &Path, base: &Path, prefix: &str, out: &mut Vec<(String, PathBuf)>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let p = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if p.is_dir() {
            // web/data/local: third-party scene data made on this machine (tools/ostimnet-data.js), never embedded;
            // web/anim: the scene preview page, embedded as view/dev/anim.* (main)
            if (name == "local" && p.parent().is_some_and(|d| d.ends_with("web/data"))) || (name == "anim" && p.parent() == Some(base) && base.ends_with("web")) {
                continue;
            }
            walk(&p, base, prefix, out);
        } else {
            let rel = p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
            out.push((format!("{prefix}{rel}"), p));
        }
    }
}

/// an unfinished example: one of its packs' pack.json says "status": "draft" (docs/reference.md)
fn is_draft(osv: &Path) -> bool {
    let Ok(rd) = fs::read_dir(osv.join("scripts")) else { return false };
    rd.flatten().any(|p| {
        let text = fs::read_to_string(p.path().join("pack.json")).unwrap_or_default();
        let flat: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        flat.contains("\"status\":\"draft\"")
    })
}

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let repo = manifest.join("..").join("..");
    let core = repo.join("vendor").join("ostimvn-core");
    // the generated inputs (vendor/ostimvn-core, web/js/spec.js, web/js/mcp/manifest.json, the example plugins);
    // prepare.js writes only what changed, so this does not make cargo rebuild for nothing
    let status = std::process::Command::new("node").arg(repo.join("tools").join("prepare.js")).current_dir(&repo).status();
    match status {
        Ok(s) if s.success() => {}
        Ok(s) => panic!("node tools/prepare.js failed ({s}): it needs an ostimvn-core checkout (coreRepo in local.config.json, or OSV_CORE_REPO)"),
        Err(e) => panic!("node tools/prepare.js: could not run node ({e})"),
    }
    for f in ["core.ref", "tools/prepare.js", "tools/sync-core.js"] {
        println!("cargo:rerun-if-changed={}", repo.join(f).display());
    }
    let mut files = Vec::new();
    // view/: the pages' tree, put together from its parts and listed in the order one folder walk would give
    let mut view = Vec::new();
    for (dir, prefix) in [("vendor/ostimvn-core/overlay", "view/"), ("vendor/ostimvn-core/overlay-dev", "view/dev/"), ("web", "view/dev/studio/")] {
        let d = repo.join(dir);
        println!("cargo:rerun-if-changed={}", d.display());
        walk(&d, &d, prefix, &mut view);
    }
    // core's .pex reader, served with the Studio's scripts
    let pex = core.join("lib").join("pex-read.js");
    println!("cargo:rerun-if-changed={}", pex.display());
    view.push(("view/dev/studio/js/pex-read.js".to_owned(), pex));
    for f in ["anim.html", "anim.js"] {
        let p = repo.join("web").join("anim").join(f);
        println!("cargo:rerun-if-changed={}", p.display());
        view.push((format!("view/dev/{f}"), p));
    }
    view.sort_by(|a, b| a.0.split('/').cmp(b.0.split('/')));
    files.extend(view);
    for (dir, prefix) in [("app/ui", "ui/"), ("vendor/ostimvn-core/tests/packs/ostimvn", "scripts/ostimvn/"), ("vendor/ostimvn-core/packs", "packs/")] {
        let d = repo.join(dir);
        println!("cargo:rerun-if-changed={}", d.display());
        walk(&d, &d, prefix, &mut files);
    }
    let ex = repo.join("examples");
    println!("cargo:rerun-if-changed={}", ex.display());
    if let Ok(rd) = fs::read_dir(&ex) {
        let mut mods: Vec<_> = rd.flatten().filter(|e| e.path().is_dir()).collect();
        mods.sort_by_key(|e| e.file_name());
        for m in mods {
            let name = m.file_name().to_string_lossy().into_owned();
            let osv = m.path().join("OStimVN");
            if is_draft(&osv) {
                continue;
            }
            walk(&osv, &osv, &format!("examples/{name}/OStimVN/"), &mut files);
        }
    }
    // data made from a user's installed mods never goes into the exe
    if let Some((rel, _)) = files.iter().find(|(rel, _)| rel.ends_with("scene-assets.json") || rel.contains("/data/local/")) {
        panic!("{rel}: generated from installed mods, must not be embedded");
    }
    // the file list, for checking what the exe carries (out/embedded-files.txt)
    let _ = fs::create_dir_all(repo.join("out"));
    let _ = fs::write(repo.join("out").join("embedded-files.txt"), files.iter().map(|(rel, _)| rel.as_str()).collect::<Vec<_>>().join("\n") + "\n");
    // FNV-1a over names and bytes: a new build with other files unpacks again
    let mut hash: u64 = 0xcbf29ce484222325;
    let mut eat = |b: &[u8]| {
        for x in b {
            hash ^= *x as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
    };
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("assets.rs");
    let mut f = fs::File::create(&out).unwrap();
    writeln!(f, "pub static FILES: &[(&str, &[u8])] = &[").unwrap();
    for (rel, path) in &files {
        eat(rel.as_bytes());
        eat(&fs::read(path).unwrap());
        let abs = fs::canonicalize(path).unwrap();
        writeln!(f, "    ({rel:?}, include_bytes!({:?})),", abs.to_string_lossy()).unwrap();
    }
    writeln!(f, "];").unwrap();
    writeln!(f, "pub const HASH: &str = \"{hash:016x}\";").unwrap();
    // the OStim VN API version (core's spec/api-version.json): a pack whose pack.json "api" is above it is left out
    let api_file = core.join("spec").join("api-version.json");
    println!("cargo:rerun-if-changed={}", api_file.display());
    // (no JSON crate in the build script: the file's one "api" key, a whole number)
    let api_text = fs::read_to_string(&api_file).expect("spec/api-version.json");
    let api: u64 = api_text.match_indices("\"api\"").find_map(|(i, key)| {
        let rest = api_text[i + key.len()..].trim_start().strip_prefix(':')?;
        rest.trim_start().chars().take_while(char::is_ascii_digit).collect::<String>().parse().ok()
    }).expect("spec/api-version.json: \"api\" is a whole number");
    fs::write(PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("spec.rs"), format!("pub const API_VERSION: u64 = {api};\n")).unwrap();
    // VERSION at the repo root is the Studio's version: the app reports it and the exe's file version carries it
    let version_file = repo.join("VERSION");
    println!("cargo:rerun-if-changed={}", version_file.display());
    let version = fs::read_to_string(&version_file).unwrap_or_default().trim().to_owned();
    println!("cargo:rustc-env=OSV_VERSION={version}");
    let numeric = version.split(['-', '+']).next().unwrap_or("0.0.0").to_owned();
    std::env::set_var("TAURI_CONFIG", format!("{{\"version\": \"{numeric}\"}}"));
    tauri_build::build();
}
