// The Node host of the OStim VN Studio MCP tools (view/dev/studio/js/mcp/tools.js): the shared modules (check-core,
// script-text, wouldplay), the installed scenes, actor types and characters (read like the app's server, app/src-tauri, does),
// and script packs and quests (read, write). The Studio page has its own host for the same tools (js/mcp/host.js).
// The MO2 instance is only read. apply_review can also edit an explicitly named, Git-tracked source pack.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), http = require("http");

const ROOT = path.resolve(__dirname, "..", "..");
const STUDIO_JS = path.join(ROOT, "web", "js");
const SC = require(path.join(STUDIO_JS, "mcp", "scenes.js"));
const SD = require(path.join(STUDIO_JS, "scene-desc.js"));
const Review = require("../lib/script-review.js");
// machine-local paths: env vars, then local.config.json (tools/lib/config.js); "" when not set (those parts are skipped)
const CONFIG = require(path.join(ROOT, "tools", "lib", "config.js")).load();
const { configured, SnapshotError } = require("../lib/snapshot.js");
const SNAPSHOT = configured(CONFIG);
const EXT = require("./external.js");
/** what external.js needs to know: the repo, the instance and game folders, the "(Claude)" mods allowed for writes */
const extCfg = () => ({ root: ROOT, mo2: CONFIG.mo2, mods: CONFIG.mods, gameRoot: CONFIG.gameRoot, externalPacks: CONFIG.externalPacks, writableMods: CONFIG.writableMods });
const MO2_MODS = CONFIG.mods || "";
const MO2_MODLIST = CONFIG.modlist || "";
const SCENES_DIR = CONFIG.ostimScenes || "";
const ANIM_DIR = process.env.OSV_ANIM || (fs.existsSync(path.join(ROOT, "out", "anim-all", "index.json")) ? path.join(ROOT, "out", "anim-all") : path.join(ROOT, "out", "anim"));
const SERVE_URL = process.env.OSV_SERVE_URL || "http://127.0.0.1:8777";
const GAME_URL = process.env.OSV_GAME_URL || "http://127.0.0.1:8790";

class UserError extends Error {
  /** an error the caller can fix: what is wrong, how to fix it, and a corrected call when there is one */
  constructor(message, fix, example) { super(message); this.fix = fix; this.example = example; }
}

// ---------------------------------------------------------------- shared modules (reloaded when the file changes)

const mods = {};
function fresh(file, load) {
  const st = fs.statSync(file);
  const m = mods[file];
  if (m && m.mtime === st.mtimeMs && m.size === st.size) return m.value;
  const value = load(file);
  mods[file] = { mtime: st.mtimeMs, size: st.size, value };
  return value;
}
function requireFresh(file) { return fresh(file, (f) => { delete require.cache[require.resolve(f)]; return require(f); }); }
/** check-core.js, the checker the Studio and tools/check-scripts.js use */
const CheckCore = () => requireFresh(path.join(STUDIO_JS, "check-core.js"));
/** script-text.js (docs/script-text.md) */
const ScriptText = () => requireFresh(path.join(STUDIO_JS, "script-text.js"));
/** translate-core.js: the main language and the translations of a pack */
const TranslateCore = () => requireFresh(path.join(STUDIO_JS, "translate-core.js"));
/** effects.js: a story's effects in words, and a walk through it with the player's choices */
const Effects = () => requireFresh(path.join(STUDIO_JS, "play", "effects.js"));
/** wouldplay.js: a browser script (window.WouldPlay); run in a sandbox whose window has CheckCore */
function WouldPlay() {
  const cc = CheckCore();
  const file = path.join(STUDIO_JS, "play", "wouldplay.js");
  const w = fresh(file, (f) => {
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(f, "utf8"), sandbox, { filename: f });
    return sandbox.window;
  });
  w.CheckCore = cc;
  w.OsvStandIns = requireFresh(path.join(ROOT, "vendor", "ostimvn-core", "overlay", "js", "stand-ins.js"));
  return w.WouldPlay;
}

// ---------------------------------------------------------------- JSON files

const readText = (f) => fs.readFileSync(f, "utf8");
/** parse as the game does: a UTF-8 BOM is fine */
const parseJson = (t) => JSON.parse(String(t).replace(/^\uFEFF/, ""));
function readJson(f) { try { return parseJson(readText(f)); } catch (e) { return null; } }

function childCI(d, name) {
  try {
    for (const c of fs.readdirSync(d)) if (c.toLowerCase() === name.toLowerCase() && fs.statSync(path.join(d, c)).isDirectory()) return path.join(d, c);
  } catch (e) { /* not there */ }
  return null;
}
function enabledMods() {
  try { return readText(MO2_MODLIST).replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.startsWith("+")).map((l) => l.slice(1).trim()); }
  catch (e) { try { return fs.readdirSync(MO2_MODS); } catch (e2) { return []; } }
}
function modSub(m, parts) { let d = path.join(MO2_MODS, m); for (const p of parts) { d = d && childCI(d, p); } return d; }

// ---------------------------------------------------------------- scenes

let SCENES = null;   // { list, byLower: Map, base: Set(ids), source }
const sceneRecord = SC.record;
// a scene file on disk: no "actions" there means it has none (not that they are unknown, as in the animation export)
const fileRecord = (id, j, pack, mod) => Object.assign(SC.record(id, j, pack, mod), { noActions: false });
function walkJson(d, cb) {
  let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walkJson(f, cb);
    else if (e.name.toLowerCase().endsWith(".json")) cb(f, e.name.slice(0, -5));
  }
}
function sceneFolders() {
  return enabledMods().map((mod) => [mod, modSub(mod, ["SKSE", "Plugins", "OStim", "scenes"])]).filter(([, dir]) => dir);
}
/** every installed scene, read once: the enabled mods' SKSE/Plugins/OStim/scenes (modlist.txt top wins, like
    app/src-tauri/src/gamedata.rs installed_scenes), then base OStim's folder and the animation export's index for ids still missing.
    Without the MO2 instance: the preview server's /api/scenes (not with { server: false }: tools/check-scripts.js).
    All scenes, no filter. */
async function scenes(opt) {
  if (SCENES) return SCENES;
  if (SNAPSHOT) {
    const { list, base } = SNAPSHOT.read("scenes.json");
    return setScenes(list, base, SNAPSHOT.context().source);
  }
  const byLower = new Map(), base = new Set();
  const add = (rec) => { if (!byLower.has(rec.id.toLowerCase())) byLower.set(rec.id.toLowerCase(), rec); };
  for (const [m, d] of sceneFolders()) {
    walkJson(d, (f, id) => {
      if (byLower.has(id.toLowerCase())) return;
      const j = readJson(f);
      if (!j || typeof j !== "object") return;
      const top = path.relative(d, path.dirname(f)).split(path.sep)[0];
      add(fileRecord(id, j, top && top !== "." && top !== "" ? top : m, m));
    });
  }
  walkJson(SCENES_DIR, (f, id) => {
    base.add(id);
    if (byLower.has(id.toLowerCase())) return;
    const j = readJson(f);
    if (j && typeof j === "object") add(fileRecord(id, j, "OStim Standalone", "OStim Standalone"));
  });
  // the animation export: a preview flag, and scenes the installed list lacks
  const idx = readJson(path.join(ANIM_DIR, "index.json"));
  for (const [id, s] of Object.entries((idx && idx.scenes) || {})) {
    const have = byLower.get(id.toLowerCase());
    const preview = (s.speeds || []).some((sp) => (sp.clips || []).some(Boolean));
    if (have) { have.preview = preview; continue; }
    const rec = sceneRecord(id, s, s.pack || "", s.pack || "");
    rec.preview = preview;
    add(rec);
  }
  let source = "files";
  if (!byLower.size && !(opt && opt.server === false)) {
    try {
      for (const s of await getJson(SERVE_URL + "/api/scenes", 5000)) {
        const rec = sceneRecord(s.id, s, s.pack || "", s.pack || "");
        rec.actors = (s.actors || []).map((a) => Object.assign({}, a));
        add(rec);
        if (s.pack === "OStim Standalone") base.add(s.id);
      }
      source = SERVE_URL + "/api/scenes";
    } catch (e) { source = "none"; }
  }
  return setScenes([...byLower.values()], base, source);
}
function setScenes(list, base, source) {
  const index = SC.index(list, new Set(base), source, require("../lib/scene-assets.js").load(CONFIG));
  index.notes = sceneNotes();
  SD.annotate(index.list, index.notes);
  SCENES = index;
  return SCENES;
}

// ---------------------------------------------------------------- OStimNet's scene descriptions, intents, positions

/** an installed OStimNet's data as the game sees it (SKSE/Plugins/OStimNet: animationsDescriptions/*.json and
    OStimNetMetaData.json; MO2's overwrite folder, where OStim Navigator saves the player's own descriptions, then
    the enabled mods, top wins a file), or null. The same as GET /api/ostimnet (the app's server) */
function installedOStimNet() {
  if (SNAPSHOT) return SNAPSHOT.read("ostimnet.json");
  const roots = [];
  if (MO2_MODS) { const ow = childCI(path.dirname(MO2_MODS), "overwrite"); if (ow) roots.push(ow); }
  for (const m of enabledMods()) roots.push(path.join(MO2_MODS, m));
  const files = new Map();
  let metaFile = null;
  for (const r of roots) {
    let d = r; for (const p of ["SKSE", "Plugins", "OStimNet"]) d = d && childCI(d, p);
    if (!d) continue;
    if (!metaFile) { const m = fs.readdirSync(d).find((f) => f.toLowerCase() === "ostimnetmetadata.json"); if (m) metaFile = path.join(d, m); }
    const dd = childCI(d, "animationsDescriptions");
    if (dd) for (const f of fs.readdirSync(dd)) if (f.toLowerCase().endsWith(".json") && !files.has(f.toLowerCase())) files.set(f.toLowerCase(), path.join(dd, f));
  }
  if (!files.size && !metaFile) return null;
  const descriptions = {}, meta = {};
  for (const k of [...files.keys()].sort()) {
    const j = readJson(files.get(k));
    if (j && typeof j === "object") for (const [id, t] of Object.entries(j)) if (typeof t === "string") descriptions[id] = t;
  }
  const mj = metaFile ? readJson(metaFile) : null;
  for (const [id, m] of Object.entries((mj && typeof mj === "object" && mj) || {}))
    if (m && typeof m === "object") meta[id.toLowerCase()] = [typeof m.intent === "string" ? m.intent : "", Array.isArray(m.positions) ? m.positions.filter((x) => typeof x === "string") : []];
  return { descriptions, meta, files: files.size };
}
/** the notes the scene records get (js/scene-desc.js): the local copy (data/local, made by tools/ostimnet-data.js, not
    in git), an installed OStimNet over it. The first time a local file is missing (no snapshot), the generator runs once,
    offline and best effort: from its download cache, else the installed OStimNet (descriptions only) */
let GENERATED = false;
function sceneNotes() {
  const data = path.join(ROOT, "web", "data"), local = path.join(data, "local");
  const names = ["ostimnet-scenes.json", "scene-tables.json"];
  if (!GENERATED && !SNAPSHOT && !process.env.OSV_NO_GENERATE && names.some((n) => !fs.existsSync(path.join(local, n))) && fs.existsSync(path.join(ROOT, "tools", "ostimnet-data.js"))) {
    GENERATED = true;
    try { require("child_process").spawnSync(process.execPath, [path.join(ROOT, "tools", "ostimnet-data.js"), "--offline", "--local-only"], { cwd: ROOT, timeout: 60000, stdio: "ignore" }); } catch (e) { /* best effort */ }
  }
  return SD.notes(readJson(path.join(local, "ostimnet-scenes.json")), installedOStimNet(), readJson(path.join(data, "ostim-actions.json")), readJson(path.join(local, "scene-tables.json")));
}
const sceneOf = SC.sceneOf;
/** check-core's scene options for these scenes (js/mcp/scenes.js), shared by the MCP's check and tools/check-scripts.js */
const checkOptions = (S) => SC.checkOptions(S, CheckCore());
const notInstalled = SC.notInstalled;

// ---------------------------------------------------------------- actor types

let TYPES = null;
/** OStim's actor types (the enabled mods' "actor properties" files, plus npc), as /api/actor-types */
function actorTypes() {
  if (SNAPSHOT) return SNAPSHOT.read("actor-types.json");
  if (TYPES) return TYPES;
  const seen = { npc: "npc" };
  for (const m of enabledMods()) {
    const d = modSub(m, ["SKSE", "Plugins", "OStim", "actor properties"]);
    if (!d) continue;
    for (const f of fs.readdirSync(d).sort()) {
      if (!f.toLowerCase().endsWith(".json")) continue;
      const j = readJson(path.join(d, f));
      const t = j && typeof j.type === "string" ? j.type : null;
      if (t && /^[A-Za-z0-9_ -]{1,64}$/.test(t) && !seen[t.toLowerCase()]) seen[t.toLowerCase()] = t;
    }
  }
  // scene slot types too (a pack may use a type its actor-properties files spell differently)
  if (SCENES) for (const s of SCENES.list) for (const a of s.actors) if (a.type && !seen[a.type]) seen[a.type] = a.type;
  TYPES = seen;
  return TYPES;
}

// ---------------------------------------------------------------- characters

function getJson(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeout || 800 }, (res) => {
      let b = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => { if (res.statusCode !== 200) return reject(new Error("HTTP " + res.statusCode)); try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}
/** the mocks' fixture list of characters (spec/api-fixtures/characters.json; the app's mock reads it too) */
function fixtureCharacters() {
  const f = readJson(path.join(ROOT, "vendor", "ostimvn-core", "spec", "api-fixtures", "characters.json"));
  return (f && f.characters) || [];
}
/** characters: the game's DLL web server when the game runs, else the preview server's mock, else the mock's fixture */
async function characters(q, limit) {
  const normalize = (c) => {
    const id = actorOrigin(c.id), ref = actorOrigin(c.ref, true);
    return id === c.id && ref === c.ref ? c : {
      ...c, id, plugin: id.split("|")[0], formId: id.split("|")[1], ...(ref ? { ref } : {}),
    };
  };
  if (SNAPSHOT) {
    const { list } = SNAPSHOT.read("characters.json");
    return { source: SNAPSHOT.context().source, list: GI.characters({ npcs: list.map(normalize) }, q, limit || 50) };
  }
  const qs = `?q=${encodeURIComponent(q || "")}&limit=${limit || 50}`;
  for (const [url, label] of [[GAME_URL, "the game (OStimVN.dll web server)"], [SERVE_URL, "the Studio server's mock (tools/ui-serve.ps1, the app)"]]) {
    try { const list = await getJson(url + "/api/characters" + qs, 700); if (Array.isArray(list)) return { source: label, list: list.map(normalize) }; } catch (e) { /* next */ }
  }
  const s = String(q || "").toLowerCase();
  const list = fixtureCharacters().filter((c) => (s ? c.name.toLowerCase().includes(s) || c.id.toLowerCase().includes(s) : c.unique));
  return { source: "the mock's fixture list (spec/api-fixtures/characters.json; the game is not running: start it for every character)", list: list.slice(0, limit || 50) };
}

// ---------------------------------------------------------------- the offline game index (tools/lib/game-index.js)

const GI = require(path.join(ROOT, "tools", "lib", "game-index.js"));
const GAME_SRC = GI.sourceOf(CONFIG);
let actorOrigins, originsAt = 0;
function actorOrigin(id, placed) {
  if (typeof id !== "string" || !id.includes("|")) return id;
  if (!actorOrigins || Date.now() - originsAt >= 120000) {
    actorOrigins = GI.actorOrigins(GI.sourceOf(CONFIG, { live: true }));
    originsAt = Date.now();
  }
  return actorOrigins(id, placed);
}
/** the load order's characters ("npc"), places, quests or dialogue: { source, list } (dialogue: { source, total, lines }) */
async function gameIndex(kind, a) { return GI.query(GAME_SRC, kind, a); }
/** "<plugin>|<6 hex>" -> the console's form id in this load order (tools/lib/console-ids.js), or null */
let CIDS = null;
function consoleId(id) { if (!CIDS) CIDS = require(path.join(ROOT, "tools", "lib", "console-ids.js")).resolver(GAME_SRC); return CIDS(id); }

// ---------------------------------------------------------------- packs

// OSV_STUDIO_DIR (a folder under out/, repo-relative or absolute): an isolated Studio for one run (tools/mcp-bench).
// New packs go there, it is the only folder list_packs shows, and the only one writes may go to.
const STUDIO_DIR = () => {
  const d = process.env.OSV_STUDIO_DIR;
  if (!d) return "out/studio";
  return (path.isAbsolute(d) ? path.relative(ROOT, d) : d).split(path.sep).join("/").replace(/\/+$/, "");
};
const ISOLATED = () => !!process.env.OSV_STUDIO_DIR;
/** "out/studio/x" means the isolated Studio's folder when there is one */
const studioPath = (rel) => ISOLATED() && /^out\/studio\//.test(rel) ? STUDIO_DIR() + rel.slice("out/studio".length) : rel;

const PACK_ROOTS = () => {
  if (ISOLATED()) return [[STUDIO_DIR(), true]];
  const out = [["scripts", true]];
  const ex = path.join(ROOT, "examples");
  if (fs.existsSync(ex)) for (const m of fs.readdirSync(ex).sort()) out.push([`examples/${m}/OStimVN/scripts`, true]);
  // core's dev test packs, vendored (read-only: tools/sync-core.js overwrites them)
  out.push(["vendor/ostimvn-core/tests/packs", false], ["out/studio", true]);
  return out;
};
/** a folder as the tools show it: repo-relative, or (a pack outside the repo, open_pack) its absolute path */
const relOf = (abs) => {
  const r = path.relative(ROOT, abs);
  return (r === ".." || r.startsWith(".." + path.sep) || path.isAbsolute(r) ? path.resolve(abs) : r).split(path.sep).join("/");
};
/** the packs outside the repo that open_pack (or local.config.json "externalPacks") registered; none in an isolated Studio */
const externalPacks = () => (ISOLATED() ? [] : EXT.packs(extCfg()));
/** the registered outside pack a folder belongs to, when writing there is safe; else null */
function externalWritable(abs) {
  if (ISOLATED()) return null;
  const p = EXT.packOf(abs, extCfg());
  return p && !EXT.refusal(abs, extCfg()) ? p : null;
}
/** open_pack: register the packs at an absolute path (a pack folder or a mod folder with OStimVN/scripts/<pack>) */
function openPack(dir, opt) {
  if (ISOLATED()) throw new UserError("this Studio is isolated (OSV_STUDIO_DIR): it opens no packs outside its folder");
  try { return EXT.open(dir, extCfg(), opt); }
  catch (e) { throw new UserError(e.message, 'give the absolute path of a pack folder (with pack.json) or of a mod folder with OStimVN/scripts/<pack>; "create": true makes a new pack in an empty folder', { path: "C:/my-mods/My Stories (Claude)" }); }
}
const isPackDir = (d) => { try { return fs.statSync(d).isDirectory() && fs.existsSync(path.join(d, "pack.json")); } catch (e) { return false; } };

/** every pack the Studio lists (the same folders as the app's server, app/src-tauri/src/layout.rs) */
function listPacks() {
  const out = [];
  for (const [rel] of PACK_ROOTS()) {
    const d = path.join(ROOT, rel);
    let children;
    try { children = fs.readdirSync(d, { withFileTypes: true }); }
    catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") continue; throw e; }
    for (const child of children.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!child.isDirectory() && !child.isSymbolicLink()) continue;
      const pd = path.join(d, child.name);
      try {
        if (fs.readdirSync(pd).some((f) => f.endsWith(".json"))) out.push(pd);
      } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e; }
    }
  }
  return out.concat(externalPacks());
}

/** where writes may go: a folder inside the repo under scripts/, out/ or examples/<mod>/OStimVN/scripts/ */
function writable(abs) {
  if (externalWritable(abs)) return true;
  const rel = path.relative(ROOT, abs).split(path.sep).join("/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  if (ISOLATED()) return rel.startsWith(STUDIO_DIR() + "/");
  return /^(scripts|out)\/[^/]/.test(rel) || /^examples\/[^/]+\/OStimVN\/scripts\/[^/]/.test(rel);
}

/** a pack by folder (repo-relative, e.g. "out/studio/my-pack") or by id / folder name. -> absolute dir or null */
function findPack(arg) {
  if (typeof arg !== "string" || !arg.trim()) return null;
  const a = arg.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (a.includes("/")) {
    const abs = path.resolve(ROOT, studioPath(a));
    return isPackDir(abs) || (fs.existsSync(abs) && fs.statSync(abs).isDirectory() && fs.readdirSync(abs).some((f) => f.endsWith(".json"))) ? abs : null;
  }
  for (const d of listPacks()) {
    const meta = readJson(path.join(d, "pack.json")) || {};
    if (path.basename(d) === a || meta.id === a) return d;
  }
  return null;
}

/** a pack folder's files: { dir, rel, meta, files: { name: { text, data } }, broken: { name: error }, scripts, owner } */
function loadPack(dir) {
  const files = {}, broken = {}, scripts = {}, owner = {};
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json") && n !== "pack.json" && n !== "quests.json").sort()) {
    const text = readText(path.join(dir, f));
    try {
      const data = parseJson(text);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error('not a JSON object { "<script id>": script }');
      for (const s of Object.values(data)) {
        for (const role of Object.values(s?.cast || {})) {
          if (typeof role?.id === "string") role.id = actorOrigin(role.id);
        }
      }
      files[f] = { text, data };
      for (const [id, s] of Object.entries(data)) { scripts[id] = s; owner[id] = f; }
    } catch (e) { broken[f] = e.message; }
  }
  const meta = readJson(path.join(dir, "pack.json")) || {};
  return { dir, rel: relOf(dir), id: String(meta.id || path.basename(dir)), meta, files, broken, scripts, owner };
}

/** a new pack folder with pack.json, like the Studio's New pack (POST /api/studio/new) */
function createPack(abs, name, author) {
  if (!writable(abs)) throw new UserError(`can't make a pack at '${relOf(abs)}': packs are made under ${ISOLATED() ? STUDIO_DIR() + "/" : "scripts/ or out/ inside the repo"}`, `use a plain id like "my-story" (made in out/studio/my-story) or a path like "out/studio/my-story"`);
  if (fs.existsSync(abs) && fs.readdirSync(abs).length && !isPackDir(abs)) throw new UserError(`'${relOf(abs)}' exists and is not a pack (no pack.json)`, "pick another pack name");
  fs.mkdirSync(abs, { recursive: true });
  if (!fs.existsSync(path.join(abs, "pack.json"))) {
    const meta = { id: path.basename(abs), name: String(name || path.basename(abs)).slice(0, 120) };
    if (author) meta.author = String(author).slice(0, 120);
    meta.version = "1.0.0";
    writeAtomic(path.join(abs, "pack.json"), JSON.stringify(meta, null, 2) + "\n");
  }
  return abs;
}

// ---------------------------------------------------------------- writing pack files (keeps untouched scripts' text)

function writeAtomic(file, text) {
  const tmp = path.join(path.dirname(file), "." + path.basename(file) + ".tmp-" + process.pid);
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
}

/** the top-level entries of a JSON object's text: [{ key, value (text), indent }], or null when it can't be scanned */
function topEntries(text) {
  let i = 0;
  const s = text.replace(/^\uFEFF/, "");
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const str = () => { if (s[i] !== '"') throw 0; const b = i++; while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1; i++; return s.slice(b, i); };
  const value = () => {
    const b = i;
    if (s[i] === '"') { str(); return s.slice(b, i); }
    if (s[i] === "{" || s[i] === "[") {
      let depth = 0;
      while (i < s.length) {
        const c = s[i];
        if (c === '"') { str(); continue; }
        if (c === "{" || c === "[") depth++;
        if (c === "}" || c === "]") { depth--; if (!depth) { i++; return s.slice(b, i); } }
        i++;
      }
      throw 0;
    }
    while (i < s.length && !/[,}\]\s]/.test(s[i])) i++;
    return s.slice(b, i);
  };
  try {
    ws(); if (s[i] !== "{") return null; i++;
    const out = [];
    ws(); if (s[i] === "}") return out;
    for (;;) {
      ws();
      const lineStart = s.lastIndexOf("\n", i) + 1, before = s.slice(lineStart, i);
      const indent = before.trim() === "" ? before : "  ";
      const key = JSON.parse(str()); ws(); if (s[i] !== ":") return null; i++; ws();
      out.push({ key, value: value(), indent });
      ws();
      if (s[i] === ",") { i++; continue; }
      if (s[i] === "}") return out;
      return null;
    }
  } catch (e) { return null; }
}

/** JSON in a readable, compact style: an object or list that fits in `width` stays on one line */
function pretty(v, ind, width) {
  ind = ind || ""; width = width || 110;
  const one = (x) => (x && typeof x === "object"
    ? Array.isArray(x) ? (x.length ? "[" + x.map(one).join(", ") + "]" : "[]")
      : (Object.keys(x).length ? "{ " + Object.entries(x).map(([k, y]) => JSON.stringify(k) + ": " + one(y)).join(", ") + " }" : "{}")
    : JSON.stringify(x));
  if (!v || typeof v !== "object") return JSON.stringify(v);
  const flat = one(v);
  if (flat.length + ind.length <= width && !/\n/.test(flat)) return flat;
  const n = ind + "  ";
  if (Array.isArray(v)) return "[\n" + v.map((x) => n + pretty(x, n, width)).join(",\n") + "\n" + ind + "]";
  return "{\n" + Object.entries(v).map(([k, x]) => n + JSON.stringify(k) + ": " + pretty(x, n, width)).join(",\n") + "\n" + ind + "}";
}

/** a pack file's new text: changed[id] = script (new value) or null (removed); untouched scripts keep their text */
function fileText(oldText, data, changed) {
  const eol = /\r\n/.test(oldText || "") ? "\r\n" : "\n", bom = /^\uFEFF/.test(oldText || "") ? "\uFEFF" : "";
  const entries = oldText != null ? topEntries(oldText) : [];
  const keepOld = entries && entries.length === Object.keys(parseJsonSafe(oldText)).length;
  const indent = (entries && entries[0] && entries[0].indent) || "  ";
  const parts = [];
  const seen = new Set();
  if (keepOld) for (const e of entries) {
    seen.add(e.key);
    if (Object.prototype.hasOwnProperty.call(changed, e.key)) { if (changed[e.key] !== null) parts.push([e.key, pretty(changed[e.key], indent)]); }
    else parts.push([e.key, e.value]);
  }
  else for (const [k, v] of Object.entries(data)) { seen.add(k); if (!Object.prototype.hasOwnProperty.call(changed, k)) parts.push([k, pretty(v, indent)]); else if (changed[k] !== null) parts.push([k, pretty(changed[k], indent)]); }
  for (const [k, v] of Object.entries(changed)) if (!seen.has(k) && v !== null) parts.push([k, pretty(v, indent)]);
  const body = parts.length ? "{\n" + parts.map(([k, v]) => indent + JSON.stringify(k) + ": " + v).join(",\n") + "\n}\n" : "{}\n";
  return bom + body.replace(/\r?\n/g, eol);
}
function parseJsonSafe(t) { try { return t == null ? {} : parseJson(t) || {}; } catch (e) { return {}; } }

/** write changed scripts into a loaded pack: each into the file that holds it, new ones into `newFile`. Refuses when a
    file changed on disk since it was loaded. -> [file names written] */
function savePack(pack, changed, newFile) {
  if (!writable(pack.dir)) throw new UserError(`the pack '${pack.rel}' is outside the folders this server writes (${ISOLATED() ? STUDIO_DIR() + "/" : "scripts/, out/, examples/<mod>/OStimVN/scripts/"})`, "copy the story into a pack under out/studio/ with write_story, or open a pack outside the repo with open_pack {\"path\": \"<absolute folder>\"}");
  const written = saveScriptFiles(pack, changed, newFile);
  // the API the stories need: 3 for a watch story, 5 for a seat, focus or swap
  const need = Math.max(0, ...Object.values(changed).map((story) => CheckCore().storyApi(story)));
  if (need && !(pack.meta.api >= need)) {
    const meta = readJson(path.join(pack.dir, "pack.json"));
    if (meta && !(meta.api >= need)) saveMeta(pack.dir, { ...meta, api: need });
  }
  return written;
}

function saveReview(pack, changed, explicitPath) {
  const dir = fs.realpathSync(pack.dir);
  const modRel = MO2_MODS ? path.relative(path.resolve(MO2_MODS), dir) : null;
  if (modRel != null && !path.isAbsolute(modRel) && modRel !== ".." && !modRel.startsWith(".." + path.sep))
    throw new UserError("the pack is in the installed MO2 mods", "apply the review to the source pack");
  if (!writable(dir)) {
    const files = [...new Set(Object.keys(changed).map((id) => pack.owner[id]))];
    if (ISOLATED() || !path.isAbsolute(explicitPath) || !isPackDir(dir)
      || files.some((f) => !f || !fs.lstatSync(path.join(dir, f)).isFile())
      || !Review.tracks(dir, ["pack.json", ...files])) {
      throw new UserError("this pack is read-only for review", "use an absolute path to a Git-tracked source pack, or copy the pack under out/studio/");
    }
  }
  return saveScriptFiles(pack, changed);
}

function saveScriptFiles(pack, changed, newFile) {
  const byFile = {};
  for (const [id, v] of Object.entries(changed)) {
    const f = pack.owner[id] || newFile;
    if (!f) throw new UserError(`no file for the new script '${id}'`, "give a file name (\"file\": \"my-story.json\")");
    if (!/^[A-Za-z0-9][A-Za-z0-9._ -]*\.json$/.test(f) || f === "pack.json") throw new UserError(`'${f}' is not a pack file name`, 'use a name like "my-story.json" (letters, digits, . _ -; not pack.json)');
    if (pack.broken[f]) throw new UserError(`${f} does not load (${pack.broken[f]}), so it is never written`, "fix the file by hand, or write the story into another file (\"file\": \"new.json\")");
    (byFile[f] = byFile[f] || {})[id] = v;
  }
  const pending = Object.entries(byFile).map(([f, ch]) => {
    const abs = path.join(pack.dir, f);
    const before = pack.files[f] ? pack.files[f].text : null;
    const now = fs.existsSync(abs) ? readText(abs) : null;
    if (now !== before) throw new UserError(`${pack.rel}/${f} changed on disk while this edit ran`, "repeat the call: it reads the file again");
    return { f, abs, text: fileText(before, pack.files[f] ? pack.files[f].data : {}, ch) };
  });
  if (pending.length) {
    const file = path.join(pack.dir, "pack.json"), original = readJson(file);
    // A malformed pack.json is left untouched, as with other files the tool cannot load.
    if (original) {
      const meta = TranslateCore().baseline(original, pack.scripts);
      if (meta !== original) writeAtomic(file, JSON.stringify(meta, null, 2) + "\n");
    }
  }
  for (const write of pending) writeAtomic(write.abs, write.text);
  return pending.map((write) => write.f);
}

// ---------------------------------------------------------------- the rest of the tools' host (js/mcp/tools.js, quest-tools.js)

/** the folder a new pack goes to: a plain name -> out/studio/<name>, a path -> that folder in the repo */
const newPackDir = (p) => path.resolve(ROOT, p.includes("/") ? studioPath(p) : STUDIO_DIR() + "/" + p);
const questFile = (dir) => path.join(dir, "quests.json");
const hasQuests = (dir) => fs.existsSync(questFile(dir));
const packMeta = (dir) => readJson(path.join(dir, "pack.json"));
/** a pack's quests.json as a model, or null when the pack has none. A file that doesn't load is refused */
function loadQuests(dir) {
  const f = questFile(dir);
  if (!fs.existsSync(f)) return null;
  try {
    const model = parseJson(readText(f));
    for (const npc of Object.values(model?.npcs || {})) {
      if (typeof npc?.id === "string") npc.id = actorOrigin(npc.id);
      if (typeof npc?.ref === "string") npc.ref = actorOrigin(npc.ref, true);
    }
    const normalizeSummons = (owner) => {
      for (const summon of [].concat(owner?.summon || [])) {
        if (typeof summon?.base === "string") summon.base = actorOrigin(summon.base);
      }
    };
    for (const quest of Object.values(model?.quests || {})) {
      for (const start of Array.isArray(quest?.starts) ? quest.starts : []) {
        normalizeSummons(start);
        normalizeSummons(start?.onEnd);
        Object.values(start?.endings || {}).forEach(normalizeSummons);
      }
    }
    return model;
  }
  catch (e) { throw new UserError(`${relOf(f)} does not load: ${e.message}`, "fix it in a text editor (the tools never overwrite a file that doesn't load)"); }
}
/** writes pack.json whole (the main language, the translation record) */
function saveMeta(dir, meta) {
  if (!writable(dir)) throw new UserError(`the pack '${relOf(dir)}' is read-only`, "copy it first");
  writeAtomic(path.join(dir, "pack.json"), JSON.stringify(meta, null, 2) + "\n");
}
/** writes quests.json and sets the minimum API needed by its quest effects */
function saveQuests(dir, model) {
  writeAtomic(questFile(dir), pretty(model) + "\n");
  const pf = path.join(dir, "pack.json");
  const meta = readJson(pf) || { id: path.basename(dir), name: path.basename(dir) };
  const api = require("../../web/js/quest-core.js").summonBases(model).length ? 4 : 2;
  if (!(Number.isInteger(meta.api) && meta.api >= api)) { meta.api = api; writeAtomic(pf, JSON.stringify(meta, null, 2) + "\n"); }
}
/** the mod folder a pack's plugin goes to: <mod>/OStimVN/scripts/<pack> -> <mod>, else out/studio-mods/<pack id> (a pack
    outside the repo that isn't in a mod layout: out/studio-mods/<pack id> too) */
function modRootAbs(dir, pack) {
  if (path.basename(path.dirname(dir)).toLowerCase() === "scripts" && path.basename(path.resolve(dir, "..", "..")).toLowerCase() === "ostimvn") return path.resolve(dir, "..", "..", "..");
  if (ISOLATED()) return path.join(ROOT, STUDIO_DIR(), "..", "studio-mods", pack.id);
  return path.join(ROOT, "out", "studio-mods", pack.id);
}
const modRoot = (dir, pack) => relOf(modRootAbs(dir, pack));
/** files the page made (the quest plugin, its SEQ file) into the pack's mod folder: [{ path, bytes }] */
function writeModFiles(dir, pack, files, example) {
  const root = modRootAbs(dir, pack), rel = relOf(root);
  // a registered outside pack in a mod layout: its own mod folder, when that is safe to write (external.js)
  const outside = externalWritable(dir) && !EXT.refusal(root, extCfg()) && EXT.inside(dir, root);
  if (!outside && !/^(out|examples)\//.test(rel)) throw new UserError(`the mod folder '${rel}' is outside out/ and examples/`, "export from the Studio, or copy the pack under out/studio/", example);
  for (const f of files) {
    const abs = path.join(root, ...f.path.split("/"));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.bytes);
  }
}

module.exports = { ROOT, SCENES_DIR, ANIM_DIR, SNAPSHOT, SnapshotError, enabledMods, sceneFolders, walkJson, UserError, SceneDesc: SD, installedOStimNet, CheckCore, ScriptText, TranslateCore, saveMeta, WouldPlay, Effects, scenes, sceneOf, checkOptions, notInstalled, actorTypes, characters, fixtureCharacters, gameIndex,
  listPacks, findPack, loadPack, createPack, savePack, saveReview, saveScriptFiles, Review, writable, relOf, isPackDir, readJson, pretty, fileText, topEntries, writeAtomic,
  newPackDir, hasQuests, packMeta, loadQuests, saveQuests, modRoot, writeModFiles, openPack, externalPacks, CONFIG, consoleId };
