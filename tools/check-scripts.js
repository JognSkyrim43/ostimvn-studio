// Checks OStim VN scripts and trigger lines for mistakes that otherwise show only in play.
// usage: node tools/check-scripts.js [more script pack folders, or folders that hold packs...]
//   default: the built-in packs (scripts/<pack>/), the example mods' packs (examples/<mod>/OStimVN/scripts/<pack>/) and
//   view/data/lines.js. A pack is a folder with pack.json and *.json files of { "<script id>": script }.
//   Exit code 1 when there are errors (warnings don't count).
// Checks: start beat exists; every beat has exactly one of next / choices / end; every `next` exists; every beat is
// reachable from the start; every beat can reach an end; `who` is player / partner / partnerN / narrator; texts are
// strings or language maps with English; {placeholders} are known; two scripts don't share a start scene; the fields
// of cast, setup, requires, trigger and sets (docs/schema.md, spec/script.schema.json); a beat's scene that is not
// base OStim (an animation pack's) has a `fallback` in base OStim, else a warning: without that pack the script is off.
// An id that starts with "OStim" but is not a base scene gets "a typo?" with the closest base ids instead.
// The scenes are the ones tools/studio-mcp/data.js reads (every installed scene in the MO2 instance, so both tools give
// the same answers); base OStim's ids come from OSTIM_SCENES (default: the instance's OStim Standalone), or the prefix
// "OStim" when that folder is not there.
// Pairing versions (docs/versions.md sections 2 and 3): `pairing` (letters or a list of slots with actor types), `versionOf` targets, and each beat's scene and
// fallbacks against the pairing (actor count, slot sexes) for base OStim scenes; a transition scene as the first scene or a fallback.
// A file that doesn't load, a pack.json without a name and a script id defined twice are reported, never thrown.
// A pack's quests.json (docs/quests.md) is checked with the Studio's quest checker (js/quest-core.js) against the
// pack's own stories; a pack with quests needs "api": 2 in pack.json.
// Also lists each language's missing lines (translation coverage).
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const CheckCore = require("../web/js/check-core.js");
const QuestCore = require("../web/js/quest-core.js");

const root = path.join(__dirname, "..");
const API_VERSION = require("../vendor/ostimvn-core/spec/api-version.json").api;   // the API version of this OStim VN (spec/api-version.json; docs/api.md section 1)
let errors = 0, warnings = 0;
const rel = (f) => path.relative(root, f) || f;
// trigger lines (a JS file)
const sandbox = { window: {} };
vm.createContext(sandbox);
try { vm.runInContext(fs.readFileSync(path.join(root, "vendor/ostimvn-core/overlay/data/lines.js"), "utf8"), sandbox); }
catch (e) { console.log(`ERROR vendor/ostimvn-core/overlay/data/lines.js: does not load: ${e.message}`); process.exit(1); }
const lines = sandbox.window.OSV_LINES || {};

// script packs (JSON): a folder with pack.json is a pack; any other folder is searched one level down for packs
const isPack = (d) => fs.existsSync(path.join(d, "pack.json"));
const packDirs = [];
function addDir(d) {
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) return;
  if (isPack(d)) { packDirs.push(d); return; }
  for (const n of fs.readdirSync(d).sort()) { const c = path.join(d, n); if (fs.statSync(c).isDirectory() && isPack(c)) packDirs.push(c); }
}
const args = process.argv.slice(2).map((f) => path.resolve(f));
if (args.length) args.forEach(addDir);
else {
  addDir(path.join(root, "scripts"));
  addDir(path.join(root, "vendor", "ostimvn-core", "tests", "packs", "ostimvn"));   // the built-in dev test pack (osvdev-basic)
  const ex = path.join(root, "examples");
  if (fs.existsSync(ex)) fs.readdirSync(ex).sort().forEach((m) => addDir(path.join(ex, m, "OStimVN", "scripts")));
}
const later = [];
const err = (where, msg) => { errors++; console.log(`ERROR ${where}: ${msg}`); };
const warn = (where, msg) => { warnings++; console.log(`warn  ${where}: ${msg}`); };
function errLater(w, m) { later.push(() => err(w, m)); }
function warnLater(w, m) { later.push(() => warn(w, m)); }
// a JSON file as the game reads it: a UTF-8 BOM is fine (nlohmann skips it), anything else that doesn't parse is an error
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const scripts = {}, origin = {}, packOf = {};
const questPacks = [];
const packApiOf = {};   // pack name -> its pack.json "api"
const requirementsOf = {};
const langOf = {};   // script id -> its pack's main language (pack.json "language", default "en")   // [{ dir, data, api, own: { id: script } }]: checked once every pack is read
for (const d of packDirs) {
  let packName = path.basename(d), packApi = 1, packLang = "en", requirements;
  try {
    const m = readJson(path.join(d, "pack.json"));
    if (!m || typeof m !== "object" || Array.isArray(m)) errLater(rel(d) + "/pack.json", "is not a JSON object");
    else {
      requirements = m.requires;
      if (!m.name) warnLater(rel(d) + "/pack.json", "no name");
      if (m.id) packName = String(m.id);
      // "api": the lowest OStim VN API version the pack needs (docs/api.md section 1); quests need API 2
      if ("api" in m && !(Number.isInteger(m.api) && m.api >= 1)) errLater(rel(d) + "/pack.json", "\"api\" is not a whole number >= 1");
      else if (m.api > API_VERSION) {
        warnLater(rel(d) + "/pack.json", `needs API ${m.api}; this OStim VN has API ${API_VERSION}, which leaves the pack out`);
        continue;
      }
      if (Number.isInteger(m.api)) packApi = m.api;
      // "language": the main language every text is written in (docs/reference.md, "Text and translations")
      if ("language" in m && !(typeof m.language === "string" && /^[a-z]{2}$/.test(m.language))) errLater(rel(d) + "/pack.json", "\"language\" is not a two-letter lower-case code (\"en\", \"de\")");
      else if (m.language) packLang = m.language;
    }
  } catch (e) { errLater(rel(d) + "/pack.json", "does not load: " + e.message); }
  packApiOf[packName] = packApi;
  const inPack = {}, own = {};
  // quests.json: the pack's quests (docs/quests.md), not scripts
  if (fs.existsSync(path.join(d, "quests.json"))) {
    try { questPacks.push({ dir: d, data: readJson(path.join(d, "quests.json")), api: packApi, own }); }
    catch (e) { errLater(`${rel(d)}/quests.json`, "does not load: " + e.message + " (the game leaves out the pack's quests)"); }
  }
  for (const f of fs.readdirSync(d).filter((n) => n.endsWith(".json") && n !== "pack.json" && n !== "quests.json").sort()) {
    let data;
    try { data = readJson(path.join(d, f)); }
    catch (e) { errLater(`${rel(d)}/${f}`, "does not load: " + e.message + " (the game skips this file)"); continue; }
    if (!data || typeof data !== "object" || Array.isArray(data)) { errLater(`${rel(d)}/${f}`, 'is not a JSON object { "<script id>": script }'); continue; }
    for (const [id, sc] of Object.entries(data)) {
      if (inPack[id]) errLater(`script '${id}'`, `defined twice in one pack: ${inPack[id]} and ${f} (the later file wins)`);
      else if (scripts[id]) warnLater(`script '${id}'`, `defined in ${origin[id]} and ${rel(d)}/${f}: the later pack wins`);
      inPack[id] = f; own[id] = sc;
      scripts[id] = sc; origin[id] = `${rel(d)}/${f}`; packOf[id] = packName; langOf[id] = packLang; requirementsOf[id] = requirements;
    }
  }
}
// the installed scenes, read as the Studio MCP reads them (tools/studio-mcp/data.js): every enabled mod's OStim scene
// files in the MO2 instance (tools/lib/config.js), base OStim's folder (OSTIM_SCENES) and the animation export's index.
// Each scene's slots (intendedSex, type, dominant, requirements), destination and furniture feed the pairing,
// transition and furniture checks; base OStim's ids the fallback checks. Without the instance: base OStim's folder only,
// and without that the prefix "OStim". Only read here; no scene id is printed unless a script names it.
async function main() {
const D = require("./studio-mcp/data.js");
const S = await D.scenes({ server: false });
// isBase: base OStim's ids in any letter case (the checker then says which spelling to use); typo: an "OStim..." id no
// installed scene has, with the closest base ids (only those are printed). The same options as the MCP's check
const opts = D.checkOptions(S);

// the checks themselves are in the Studio's shared checker
let result;
try { result = CheckCore.check(scripts, Object.assign(opts, { lines, packOf: (id) => packOf[id] || "", mainOf: (id) => langOf[id] || "en", requiresOf: (id) => requirementsOf[id], apiOf: (id) => packOf[id] ? packApiOf[packOf[id]] || 1 : null })); }
catch (e) { err("checker", "stopped on an unexpected value: " + (e && e.stack || e)); result = { items: [], langs: new Set(["en"]), texts: [] }; }
for (const i of CheckCore.groupSceneAssets(result.items)) {
  (i.level === "error" ? err : warn)(i.where, i.msg);
  for (const beat of i.beats || []) console.log(`      ${beat.story}/${beat.beat}: ${beat.scenes.join(", ")}`);
}
// a beat whose scenes are none of them installed in this load order (as the MCP's check says)
D.notInstalled(S, scripts).forEach((i) => warn(i.where, i.msg));
const langs = result.langs, texts = result.texts;

later.forEach((f) => f());
// watch stories (docs/api.md section 12) need API 3: an older OStim VN would play them as player stories
for (const [id, s] of Object.entries(scripts)) {
  const pk = packOf[id];
  if (s && s.watch === true && pk && (packApiOf[pk] || 1) < 3) err(`script '${id}'`, `a watch story needs "api": 3 in its pack.json (pack '${pk}')`);
}
// quests (docs/quests.md): each pack's quests.json against the pack's own stories
for (const qp of questPacks) {
  const bases = QuestCore.summonBases(qp.data), npcs = new Map(), missing = new Set();
  for (const base of bases) {
    const { list, source } = await D.gameIndex("npc", { query: base, limit: 1 });
    const npc = list.find((x) => x.id.toLowerCase() === base.toLowerCase());
    if (npc) npcs.set(base.toLowerCase(), npc);
    else if (!/demo|fixture/i.test(source)) missing.add(base.toLowerCase());
  }
  const r = QuestCore.check(qp.data, { scripts: qp.own, scenes: S.checkMap, actorTypes: Object.keys(D.actorTypes()),
    npcOf: (base) => npcs.get(base.toLowerCase()), missingNpc: (base) => missing.has(base.toLowerCase()) });
  if (bases.length && qp.api < 4) err(`${rel(qp.dir)}/pack.json`, 'Summon needs "api": 4');
  for (const i of r.items) (i.level === "error" ? err : warn)(`${rel(qp.dir)}/quests.json: ${i.where}`, i.msg);
  if (qp.api < 2) err(`${rel(qp.dir)}/pack.json`, 'the pack has quests (quests.json): set "api": 2 (older OStim VN versions don\'t know quests)');
}
// translation coverage: per language, the texts it has of those not written in it (only a count: a missing translation
// shows the main language in game, so it is no problem)
const coverage = [...langs].filter((c) => texts.some((x) => x.main !== c && typeof x.t === "object" && x.t[c] != null)).map((c) => {
  const of = texts.filter((x) => x.main !== c), done = of.filter((x) => typeof x.t === "object" && x.t[c] != null).length;
  return `${c} ${done}/${of.length}`;
});
console.log(`${Object.keys(scripts).length} scripts, ${texts.length} texts` + (coverage.length ? `; translated: ${coverage.join(", ")}` : ""));
console.log(errors ? `${errors} error(s), ${warnings} warning(s)` : `OK (${warnings} warning(s))`);
process.exit(errors ? 1 : 0);
}
main().catch((e) => { console.log("ERROR checker: " + (e && e.stack || e)); process.exit(1); });
