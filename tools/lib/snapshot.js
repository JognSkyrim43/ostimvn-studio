"use strict";
const fs = require("fs"), path = require("path");
const { ROOT } = require("./config.js");

const FORMAT = "ostim-vn-game-snapshot";
const VERSION = 2;
const MAX_AGE = 14 * 24 * 60 * 60 * 1000;
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const files = {
  "scenes.json": (x) => object(x) && Array.isArray(x.list) && Array.isArray(x.base),
  "ostimnet.json": (x) => x === null || (object(x) && object(x.descriptions) && object(x.meta)),
  "actor-types.json": (x) => object(x) && x.npc === "npc" &&
    Object.entries(x).every(([k, v]) => typeof v === "string" && v.toLowerCase() === k),
  "game-index.json": (x) => object(x) && ["plugins", "npcs", "places", "quests"].every((k) => Array.isArray(x[k])),
  "game-dialogue.json": (x) => object(x) && Array.isArray(x.plugins) && Array.isArray(x.lines),
  "characters.json": (x) => object(x) && Array.isArray(x.list) && !Object.hasOwn(x, "fallback"),
};

function isSnapshotFile(name, value) {
  if (object(value) && value.format === FORMAT) return true;
  // Recognize pre-marker exports as well, including a v1 character list with its fixture fallback.
  if (name === "characters.json" && object(value) && Array.isArray(value.fallback) && Array.isArray(value.list)) return true;
  return Object.hasOwn(files, name) && files[name](value);
}

class SnapshotError extends Error {}
const fail = (file, why) => new SnapshotError(`Game snapshot ${file}: ${why}. Re-export the snapshot on Windows and copy the whole folder again.`);
const resolve = (dir) => path.resolve(ROOT, dir);

function read(dir, name, valid) {
  const file = path.join(dir, name);
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!valid(value)) throw new Error("unexpected JSON contents");
    return value;
  } catch (e) { throw fail(file, e.message); }
}

function manifest(dir) {
  const name = "manifest.json";
  const m = read(dir, name, object);
  if (m.format !== FORMAT) throw fail(path.join(dir, name), "unrecognized format marker");
  if (m.version !== VERSION) throw fail(path.join(dir, name), `format version ${m.version} is unsupported (expected ${VERSION})`);
  if (typeof m.profile !== "string" || !Number.isFinite(Date.parse(m.created)) ||
      !["mods", "plugins", "sceneMods"].every((k) => Array.isArray(m[k])))
    throw fail(path.join(dir, name), "invalid profile, timestamp or load order");
  return m;
}

function liveConfigured(c) {
  const env = process.env;
  return !!(c.mo2 || c.mods || c.modlist || c.gameRoot || c.ostimScenes ||
    (env.OSV_INDEX_MODS && env.OSV_INDEX_MODLIST) || env.OSV_INDEX_DATA);
}

function configured(c) {
  if (!c.snapshot || liveConfigured(c)) return null;
  return open(resolve(c.snapshot));
}

function open(dir) {
  const cache = new Map();
  let m;
  function validate() {
    m = m || manifest(dir);
    // Check every required file before a tool can fall back or write anything.
    for (const name of Object.keys(files)) {
      const file = path.join(dir, name);
      try {
        if (!fs.statSync(file).isFile()) throw new Error("expected a file");
        fs.accessSync(file, fs.constants.R_OK);
      } catch (e) { throw fail(file, e.message); }
    }
    return m;
  }
  function context() {
    validate();
    const source = `snapshot ${m.profile} ${new Date(m.created).toISOString().slice(0, 10)}`;
    const warning = Date.now() - Date.parse(m.created) > MAX_AGE
      ? `Warning: ${source} is older than 14 days. Re-export it on Windows.` : undefined;
    return { source, warning, pluginBrowserUnavailable: "Extend a mod requires the original plugin files. Open the Studio with the live load order." };
  }
  return {
    context,
    validate,
    read(name) {
      if (!Object.hasOwn(files, name)) throw new Error(`unknown snapshot file '${name}'`);
      validate();
      if (!cache.has(name)) {
        const entry = read(dir, name, (x) => object(x) && x.format === FORMAT && files[name](x.data));
        cache.set(name, entry.data);
      }
      return cache.get(name);
    },
  };
}

module.exports = { FORMAT, VERSION, SnapshotError, configured, open, isSnapshotFile, fileNames: Object.keys(files) };

// The Python host uses the same configuration, validation and diagnostics as the Node host.
if (require.main === module) {
  try {
    const snap = configured(require("./config.js").load());
    const name = process.argv[2];
    const value = snap && (name === "context" ? snap.context() : snap.read(name));
    console.log(JSON.stringify(value));
  } catch (e) {
    console.log(JSON.stringify({ error: e.message, snapshot: true }));
    process.exitCode = 1;
  }
}
