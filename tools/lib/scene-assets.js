// Where the scene asset index (scene-assets.json: which scenes need which prop plugins, body meshes and furniture) is
// on this machine. It is generated from the installed animation packs (core's tools/check-scene-assets.py) and never
// committed or embedded. The Studio reads it, in this order (env OSV_SCENE_ASSETS, a file, wins: the tests use it):
//   1. the installed OStim VN mod: <mods>/<installMod>/OStimVN/scene-assets.json (local.config.json: mo2, installMod)
//   2. a core checkout: <coreRepo>/data/OStimVN/scene-assets.json (local.config.json: coreRepo)
// Without one, the checker skips the prop and furniture warnings (one notice says so).
// app/src-tauri/src/server.rs finds it the same way (and in the game's Data folder when it has one).
"use strict";
const fs = require("fs"), path = require("path");

/** the candidate files, first wins */
function candidates(cfg = require("./config.js").load()) {
  const out = [];
  if (process.env.OSV_SCENE_ASSETS) return [path.resolve(process.env.OSV_SCENE_ASSETS)];
  if (cfg.mods && cfg.installMod) out.push(path.join(cfg.mods, cfg.installMod, "OStimVN", "scene-assets.json"));
  if (cfg.coreRepo) out.push(path.resolve(require("./config.js").ROOT, cfg.coreRepo, "data", "OStimVN", "scene-assets.json"));
  return out;
}

/** the index's path, or null */
const find = (cfg) => candidates(cfg).find((f) => fs.existsSync(f)) || null;

let noticed = false;
/** the parsed index, or null (with one notice on stderr: the prop and furniture warnings are off) */
function load(cfg) {
  const file = find(cfg);
  if (file) {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { if (!noticed) console.error(`scene assets: ${file} is not valid JSON (${e.message}); prop and furniture warnings are off`); noticed = true; return null; }
  }
  if (!noticed) console.error("scene assets: no scene-assets.json in the installed OStim VN mod or the core checkout (local.config.json); prop and furniture warnings are off");
  noticed = true;
  return null;
}

module.exports = { candidates, find, load };
