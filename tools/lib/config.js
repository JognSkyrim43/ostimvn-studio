// Machine-local paths for the OStim VN Studio tools: environment variables first, then the git-ignored
// `local.config.json` at the repo root (or, when there is none, the one in the folder above;
// copy `local.config.example.json`), then defaults derived from those. The same rules are implemented in
// app/src-tauri/src/settings.rs and core's tools/config.ps1; keep them in step.
//
//   key               env var               default
//   mo2               OSV_MO2               (none) the MO2 instance folder
//   profile           OSV_PROFILE           (none) the MO2 profile name
//   gameRoot          OSV_GAME_ROOT         (none)
//   snapshot          OSV_SNAPSHOT          (none) exported game data when no live paths are configured
//   mods              MO2_MODS              <mo2>/mods
//   modlist           MO2_MODLIST           <mo2>/profiles/<profile>/modlist.txt
//   ostimScenes       OSTIM_SCENES          <mods>/OStim Standalone/SKSE/Plugins/OStim/scenes
//   skeleton          OSV_SKELETON          <mods>/XP32 Maximum Skeleton Special Extended - XPMSSE/meshes/actors/character/character assets/skeleton.hkx
//   logDir            OSV_LOG_DIR           <Documents>/My Games/Skyrim Special Edition/SKSE
//   installMod        OSV_INSTALL_MOD       "OStim VN" (the mod folder name core's tools/install.ps1 writes)
//   backups           OSV_BACKUPS           (none) where tools/install-pack.js puts its snapshot of profiles/ + ModOrganizer.ini
//   changelog         OSV_CHANGELOG         (none) the Markdown file tools/install-pack.js appends each install to
//   coreRepo          OSV_CORE_REPO         (none) an ostimvn-core checkout: tools/sync-core.js reads core.ref from it, and
//                                           its data/OStimVN/scene-assets.json is the second place the scene asset index is read
//   externalPacks     (file only)           [] story packs outside the repo the Studio MCP opens (open_pack adds more)
//   writableMods      (file only)           [] "(Claude)" mod folders in <mods> the Studio MCP may write a pack into
//   (build keys: buildDir, commonlib, vcpkgRoot, vcpkgInstalled, magelightInclude, hde64Src, buildOut, vsDevCmd,
//    offline; read by tools/config.ps1 and dll/CMakeLists.txt)
// A missing value is null: the tool skips what needs it.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");

const ROOT = path.resolve(__dirname, "..", "..");

function readFile() {
  const own = path.join(ROOT, "local.config.json"), up = path.join(ROOT, "..", "local.config.json");
  const file = process.env.OSV_CONFIG || (fs.existsSync(own) || !fs.existsSync(up) ? own : up);
  if (!fs.existsSync(file)) return {};
  try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); }
  catch (e) { throw new Error(`${file}: not valid JSON (${e.message})`); }
}

function load() {
  const f = readFile();
  const pick = (env, key) => process.env[env] || (typeof f[key] === "string" && f[key]) || null;
  const c = {
    mo2: pick("OSV_MO2", "mo2"),
    profile: pick("OSV_PROFILE", "profile"),
    gameRoot: pick("OSV_GAME_ROOT", "gameRoot"),
    snapshot: pick("OSV_SNAPSHOT", "snapshot"),
  };
  c.mods = pick("MO2_MODS", "mods") || (c.mo2 && path.join(c.mo2, "mods"));
  c.modlist = pick("MO2_MODLIST", "modlist") || (c.mo2 && c.profile && path.join(c.mo2, "profiles", c.profile, "modlist.txt"));
  c.ostimScenes = pick("OSTIM_SCENES", "ostimScenes") || (c.mods && path.join(c.mods, "OStim Standalone", "SKSE", "Plugins", "OStim", "scenes"));
  c.skeleton = pick("OSV_SKELETON", "skeleton") || (c.mods && path.join(c.mods, "XP32 Maximum Skeleton Special Extended - XPMSSE", "meshes", "actors", "character", "character assets", "skeleton.hkx"));
  c.logDir = pick("OSV_LOG_DIR", "logDir") || path.join(os.homedir(), "Documents", "My Games", "Skyrim Special Edition", "SKSE");
  c.installMod = pick("OSV_INSTALL_MOD", "installMod") || "OStim VN";
  c.backups = pick("OSV_BACKUPS", "backups");
  c.changelog = pick("OSV_CHANGELOG", "changelog");
  c.coreRepo = pick("OSV_CORE_REPO", "coreRepo");
  const list = (key) => (Array.isArray(f[key]) ? f[key].filter((x) => typeof x === "string" && x) : []);
  c.externalPacks = list("externalPacks");
  c.writableMods = list("writableMods");
  return c;
}

module.exports = { ROOT, load };

if (require.main === module) console.log(JSON.stringify(load(), null, 2));
