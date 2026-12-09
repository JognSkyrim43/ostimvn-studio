#!/usr/bin/env node
/* The Studio on a machine without Skyrim (a Mac): builds a fake game under out/mock-game/ and starts the Studio on it.
     out/mock-game/MO2/            an MO2 instance: ModOrganizer.ini, profiles/Default/modlist.txt, and mods with
                                   synthetic OStim scenes, actor types and furniture types, and a made-up romance
                                   mod's plugin (tools/lib/fake-plugin.js) for "Extend a mod"
     out/mock-game/Data/           the same files laid out like the game's Data folder (the app's "Data folder" setup)
     out/mock-game/local.config.json   the paths, so the user's own local.config.json is not read
   Everything is made up here (names, ids, numbers); no game file is copied or read.
   usage: node tools/studio-mock.js [--app] [--previews] [--real-index] [--port N] [--no-launch] [--clean]
     (default)   the Studio's server only, no window (the desktop app built from app/, its release or debug build,
                 CARGO_TARGET_DIR honoured, run with --serve): open http://127.0.0.1:8781/dev/studio/ in a browser.
                 Dev mode on this checkout, its own state in out/mock-game/app-state
     --app       the desktop app's window on the same server
     --serve     the default (kept for older command lines)
     --previews  also the 3D preview fixture (tools/anim-fixture.py -> out/anim-fixture), so scenes fx_* animate
     --real-index characters, places, quests and dialogue from this machine's real load order (read-only), not
                 the fixture list (tools/lib/game-fixture.json); the scenes and packs stay fake
     --no-launch build the folders and print the environment, start nothing (tools/studio-e2e.js uses this)
     --clean     delete out/mock-game first
   The Studio's new mods still go to out/studio/ (dev mode). Stop with Ctrl+C. */
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const { fakePlugin, fakeScripts, NAME: FAKE_PLUGIN } = require("./lib/fake-plugin.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "out", "mock-game");

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

// ---------------------------------------------------------------- the synthetic scenes
// [id, name, sexes, tags, actions, navigations, furniture, length]; the fx_* ids match tools/anim-fixture.py, so with
// --previews those have a 3D preview
const M = "male", F = "female";
const SCENES = [
  ["fx_stand", "Standing Pair", [M, F], ["standing", "romantic"], [["kissing", 0, 1]], ["fx_to_sit", "fx_stand_b", "mk_embrace"], null, 4],
  ["fx_to_sit", "Standing to Sitting", [M, F], ["transition"], [], [], null, 1.5, "fx_sit"],
  ["fx_sit", "Seated Pair", [M, F], ["sitting", "romantic"], [["holdinghands", 0, 1]], ["fx_stand", "fx_lie"], "bench", 3],
  ["fx_lie", "Reclining Pair", [M, F], ["lying", "romantic"], [["cuddling", 0, 1]], ["fx_stand", "mk_bed_close"], "bed", 3],
  ["fx_stand_b", "Standing Pair, wave", [M, F], ["standing"], [], ["fx_stand"], null, 2],
  ["mk_embrace", "Close Embrace", [M, F], ["standing", "hugging"], [["hugging", 0, 1]], ["fx_stand", "mk_kiss_deep"], null, 3],
  ["mk_kiss_deep", "Long Kiss", [M, F], ["standing", "kissing"], [["kissing", 0, 1]], ["mk_embrace"], null, 3],
  ["mk_bed_close", "Bed, close together", [M, F], ["lying", "intimate"], [["cuddling", 1, 0]], ["fx_lie"], "bed", 4],
  ["mk_ff_sit", "Two on a bench", [F, F], ["sitting", "romantic"], [["holdinghands", 0, 1]], ["mk_ff_kiss"], "bench", 3],
  ["mk_ff_kiss", "Bench kiss", [F, F], ["sitting", "kissing"], [["kissing", 0, 1]], ["mk_ff_sit"], "bench", 3],
  ["mk_mm_stand", "Shoulder to shoulder", [M, M], ["standing"], [["hugging", 0, 1]], [], null, 3],
  ["mk_solo_rest", "Resting alone", [F], ["sitting", "solo"], [], [], "chair", 2],
  ["mk_wolf_greet", "A wolf's greeting", [F, M], ["standing", "creature"], [], [], null, 2, null, [null, "MockWolf"]],
];

function sceneJson([, name, sexes, tags, actions, navs, furniture, length, destination, types]) {
  const j = {
    name, length,
    actors: sexes.map((s, i) => Object.assign({ intendedSex: s, tags: i === 0 && sexes.length > 1 ? ["dominant"] : [] }, types && types[i] ? { type: types[i] } : {})),
    speeds: [{ animation: name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), playbackSpeed: 1, displaySpeed: 1 }],
    navigations: navs.map((d) => ({ destination: d, description: "" })),
    actions: actions.map(([type, actor, target]) => ({ type, actor, target })),
    tags,
  };
  if (furniture) j.furniture = furniture;
  if (destination) j.destination = destination;
  return j;
}

const write = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n"); };

/** one mod's game files, written under `root` (an MO2 mod folder, or the Data folder) */
function writeGameFiles(root, what) {
  const ostim = path.join(root, "SKSE", "Plugins", "OStim");
  if (what.scenes) for (const s of SCENES) write(path.join(ostim, "scenes", "OStim Standalone", s[0] + ".json"), sceneJson(s));
  if (what.types) write(path.join(ostim, "actor properties", "mockwolf.json"), { type: "MockWolf", requirements: [] });
  if (what.furniture) {
    for (const [id, supertype] of [["bed", null], ["bench", "chair"], ["chair", null], ["table", null]])
      write(path.join(ostim, "furniture types", id + ".json"), Object.assign({ id }, supertype ? { supertype } : {}));
  }
}

/** a made-up OStimNet: scene descriptions ({{scenedata.actors.N}} names the actors), intents and positions; the
    player's own descriptions in MO2's overwrite folder (view/dev/studio/js/scene-desc.js reads both) */
function writeOStimNet(root, own) {
  const d = path.join(root, "SKSE", "Plugins", "OStimNet");
  // OStim Navigator saves an edit into the pack's own file, so MO2's overwrite folder gets a whole new copy of it
  write(path.join(d, "animationsDescriptions", "Mock.json"), {
    fx_stand: "{{scenedata.actors.0}} and {{scenedata.actors.1}} stand close and kiss under the mock lanterns.",
    fx_sit: own ? "{{scenedata.actors.0}} and {{scenedata.actors.1}} share a bench by the mock fire." : "{{scenedata.actors.0}} and {{scenedata.actors.1}} sit on a bench, holding hands.",
  });
  if (own) return;
  write(path.join(d, "OStimNetMetaData.json"), { fx_stand: { intent: "romantic", positions: ["standing"] }, mk_kiss_deep: { intent: "lustful", positions: [] } });
}

function build(out = OUT) {
  const MO2 = path.join(out, "MO2");
  const MODS = path.join(MO2, "mods");
  const DATA = path.join(out, "Data");
  if (flag("--clean")) fs.rmSync(out, { recursive: true, force: true });
  write(path.join(MO2, "ModOrganizer.ini"), "[General]\ngameName=Skyrim Special Edition\nselected_profile=@ByteArray(Default)\n\n[Settings]\n");
  write(path.join(MO2, "profiles", "Default", "modlist.txt"), "# made by tools/studio-mock.js\n+Mock Romance\n+Mock Creatures\n+OStim Standalone\n-Disabled Mock Mod\n");
  writeGameFiles(path.join(MODS, "OStim Standalone"), { scenes: true, furniture: true });
  writeGameFiles(path.join(MODS, "Mock Creatures"), { types: true });
  fs.mkdirSync(path.join(MODS, "Disabled Mock Mod"), { recursive: true });
  for (const dir of [path.join(MODS, "Mock Romance"), DATA]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, FAKE_PLUGIN), fakePlugin()); }
  // its quest's stage 50 script starts an OStim scene (Extend a mod's "their scene or yours" suggestion)
  for (const [n, b] of Object.entries(fakeScripts())) { fs.mkdirSync(path.join(MODS, "Mock Romance", "Scripts"), { recursive: true }); fs.writeFileSync(path.join(MODS, "Mock Romance", "Scripts", n + ".pex"), b); }
  writeOStimNet(path.join(MODS, "Mock Creatures"));
  writeOStimNet(path.join(MO2, "overwrite"), true);
  writeGameFiles(DATA, { scenes: true, types: true, furniture: true });
  writeOStimNet(DATA, true);
  write(path.join(DATA, "SKSE", "Plugins", "OStimNet", "OStimNetMetaData.json"), { fx_stand: { intent: "romantic", positions: ["standing"] }, mk_kiss_deep: { intent: "lustful", positions: [] } });
  write(path.join(out, "README.txt"), "Made by tools/studio-mock.js: a fake Skyrim Data folder and MO2 instance with synthetic OStim data.\nSafe to delete.\n");
  const cfg = { mo2: MO2, profile: "Default", mods: MODS, modlist: path.join(MO2, "profiles", "Default", "modlist.txt"),
    ostimScenes: path.join(MODS, "OStim Standalone", "SKSE", "Plugins", "OStim", "scenes") };
  write(path.join(out, "local.config.json"), cfg);
  if (flag("--previews")) {
    const r = cp.spawnSync(process.platform === "win32" ? "python" : "python3", [path.join(ROOT, "tools", "anim-fixture.py")], { stdio: "inherit" });
    if (r.status) console.warn("anim-fixture.py failed: no 3D previews");
  }
  return cfg;
}

/** the environment both servers read their game paths from (tools/lib/config.js, settings.rs DevConfig) */
function env(cfg) {
  const e = { OSV_CONFIG: path.join(OUT, "local.config.json"), OSV_MO2: cfg.mo2, OSV_PROFILE: cfg.profile, MO2_MODS: cfg.mods, MO2_MODLIST: cfg.modlist, OSTIM_SCENES: cfg.ostimScenes };
  if (flag("--previews") || fs.existsSync(path.join(ROOT, "out", "anim-fixture", "index.json"))) e.OSV_ANIM = path.join(ROOT, "out", "anim-fixture");
  // characters, places, quests and dialogue: the fixture list (tools/lib/game-fixture.json), not the fake plugin;
  // --real-index reads them (read-only) from this machine's real load order (local.config.json), so tests can look up
  // real places and quests while the scenes and packs stay fake
  if (flag("--real-index")) {
    const real = require("./lib/config.js").load();
    if (real.mods && real.modlist) Object.assign(e, { OSV_INDEX_MODS: real.mods, OSV_INDEX_MODLIST: real.modlist });
    else if (real.gameRoot) e.OSV_INDEX_DATA = path.join(real.gameRoot, "Data");
    else console.warn("--real-index: no load order in local.config.json, using the fixture list");
  }
  if (!e.OSV_INDEX_MODS && !e.OSV_INDEX_DATA) e.OSV_INDEX = "fixture";
  return e;
}

function appBinary() {
  const targets = [process.env.CARGO_TARGET_DIR, path.join(ROOT, "app", "src-tauri", "target")].filter(Boolean);
  const names = process.platform === "win32" ? ["OStimVNStudio.exe", "osv-studio.exe"] : ["OStimVNStudio", "osv-studio"];
  // the newest build: a release build left from an older checkout must not shadow the debug build just made
  let best = null, at = 0;
  for (const t of targets) for (const kind of ["release", "debug"]) for (const n of names) {
    const f = path.join(t, kind, n);
    const m = fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0;
    if (m > at) { best = f; at = m; }
  }
  return best;
}

function main() {
  const cfg = build();
  const e = env(cfg);
  const port = String(opt("--port", "8781"));
  console.log(`Fake game data in ${path.relative(ROOT, OUT)}/ (${SCENES.length} scenes, 1 actor type, 4 furniture types).`);
  if (flag("--no-launch")) { console.log(JSON.stringify(e, null, 2)); return; }
  const bin = appBinary();
  if (!bin) { console.error("No app build found. Build it: cd app/src-tauri && cargo build"); process.exit(1); }
  const args = ["--repo", ROOT, "--state", path.join(OUT, "app-state"), "--port", port].concat(flag("--app") ? [] : ["--serve"]);
  console.log(`Starting ${path.relative(ROOT, bin)} ${args.join(" ")}`);
  const child = cp.spawn(bin, args, { env: Object.assign({}, process.env, e), stdio: "inherit" });
  if (!flag("--app")) console.log(`Open http://127.0.0.1:${port}/dev/studio/   MCP endpoint: http://127.0.0.1:${port}/mcp`);
  const stop = () => { try { child.kill(); } catch (err) { /* gone already */ } };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  child.on("exit", (c) => process.exit(c || 0));
}

if (require.main === module) main();
module.exports = { build, env, appBinary, OUT, SCENES };
