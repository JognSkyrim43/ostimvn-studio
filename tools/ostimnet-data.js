#!/usr/bin/env node
// Makes the local scene data of the Studio and its MCP tools. None of it is tracked in git or shipped: the scene
// descriptions and the wording of the auto-description are tetherball88's (used with the author's permission, not
// covered by OStim VN's licence; credit in each file's "about").
//   web/data/local/ostimnet-scenes.json   the scene descriptions, intents and positions of OStimNet
//        (https://github.com/tetherball88/OStimNet): read where no OStimNet is installed (an installed OStimNet, and
//        the player's own descriptions in MO2's overwrite folder, win: js/scene-desc.js)
//   web/data/local/scene-tables.json      the wording of the auto-description for scenes without one: OStim Navigator's
//        phrase tables (SceneDescriptionData.h) and the sentence templates of its builder (SceneDescriptionBuilder.cpp),
//        https://github.com/tetherball88/OStimNavigator. Without it such a scene gets a plain line of OStim's codewords.
//   web/data/ostim-actions.json           OStim NG's action aliases and tags (tracked; ids, no wording)
// Source: both repos at the commits pinned below, fetched once (a sparse, shallow git fetch of the few files needed)
// into the git-ignored cache out/cache/tetherball88/. It says what it downloads before it does.
// --offline (or no network): the cache, else the installed OStimNet of the MO2 profile in local.config.json, read only
// (descriptions, intents and positions; the tables need the cache).
//   node tools/ostimnet-data.js [--offline] [--local-only] [--net <SKSE/Plugins/OStimNet folder>] [--actions <OStim's actions folder>]
// The Studio MCP (tools/studio-mcp) runs it once with --offline --local-only when the local data is missing.
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const CONFIG = require("./lib/config.js").load();
const OUT = path.join(ROOT, "web", "data");
const LOCAL = path.join(OUT, "local");   // git-ignored, not embedded in the Studio exe, not staged
const CACHE = path.join(ROOT, "out", "cache", "tetherball88");   // git-ignored

const PINS = {
  ostimnet: { repo: "https://github.com/tetherball88/OStimNet", commit: "ba79805bae5ab6faa9354eec0b77441c656f7ef2", size: "about 2 MB",
    paths: ["SKSE/Plugins/OStimNet/animationsDescriptions", "SKSE/Plugins/OStimNet/OStimNetMetaData.json"] },
  navigator: { repo: "https://github.com/tetherball88/OStimNavigator", commit: "4d1064695ff220984792f2ea2555d9e35986dc2c", size: "about 130 KB",
    paths: ["SKSE_Source/src/SceneDescriptionData.h", "SKSE_Source/src/SceneDescriptionBuilder.cpp"] },
};

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const flagVal = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const offline = flag("--offline");
const localOnly = flag("--local-only");   // leave the tracked ostim-actions.json alone
const netArg = flagVal("--net");
const actionsArg = flagVal("--actions");
if (args.length) { console.error("unknown arguments: " + args.join(" ")); process.exit(2); }

const parse = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, ""));
function childCI(d, name) {
  try { for (const c of fs.readdirSync(d)) if (c.toLowerCase() === name.toLowerCase()) return path.join(d, c); } catch (e) { /* none */ }
  return null;
}
function sub(d, parts) { for (const p of parts) d = d && childCI(d, p); return d; }
function enabledMods() {
  try { return fs.readFileSync(CONFIG.modlist, "utf8").split(/\r?\n/).filter((l) => l.startsWith("+")).map((l) => l.slice(1).trim()); } catch (e) { return []; }
}
function findInMods(parts) {
  for (const m of enabledMods()) { const d = sub(path.join(CONFIG.mods || "", m), parts); if (d) return d; }
  return null;
}

// ---------------------------------------------------------------- the pinned sources

/** the cached checkout of a pinned repo, fetched when missing (unless offline); null when not available */
function pinned(name) {
  const p = PINS[name], dir = path.join(CACHE, name + "-" + p.commit.slice(0, 12));
  if (p.paths.every((x) => fs.existsSync(path.join(dir, x)))) return dir;
  if (offline) return null;
  console.log(`downloading ${p.repo} at commit ${p.commit} (${p.size}: ${p.paths.join(", ")}) into ${path.relative(ROOT, dir)}`);
  const tmp = dir + ".part";
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const git = (...a) => cp.execFileSync("git", ["-C", tmp, ...a], { stdio: ["ignore", "ignore", "pipe"], timeout: 120000 });
  try {
    git("init", "-q");
    git("remote", "add", "origin", p.repo);
    git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", p.commit);
    git("sparse-checkout", "set", "--no-cone", ...p.paths.map((x) => "/" + x));
    git("checkout", "-q", "FETCH_HEAD");
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    console.error(`download failed (${String((e.stderr || e.message || "")).trim().split("\n").pop()})`);
    return null;
  }
  fs.rmSync(path.join(tmp, ".git"), { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  return dir;
}

// ---------------------------------------------------------------- C++ reading (the two OStim Navigator files)

/** tokens of C++ source: strings (adjacent literals joined), names, numbers, punctuation; comments dropped */
function tokens(src) {
  const out = [];
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith("//", i)) { i = src.indexOf("\n", i); if (i < 0) break; continue; }
    if (src.startsWith("/*", i)) { i = src.indexOf("*/", i) + 2; continue; }
    if (c === '"') {
      let s = ""; i++;
      while (src[i] !== '"') {
        if (src[i] === "\\") { const e = src[i + 1]; s += e === "n" ? "\n" : e === "t" ? "\t" : e; i += 2; } else s += src[i++];
        if (i >= src.length) throw new Error("unterminated string");
      }
      i++;
      const last = out[out.length - 1];
      if (last && last.str !== undefined && last.adj) last.str += s; else out.push({ str: s, adj: true });
      continue;
    }
    const m = /^[A-Za-z_][\w]*(::[A-Za-z_]\w*)*|^\d+/.exec(src.slice(i, i + 200));
    if (m) { out.push({ name: m[0] }); i += m[0].length; continue; }
    out.push({ p: c }); i++;
  }
  for (const t of out) delete t.adj;
  return out;
}
const TIERS = { "ActionRoleTier::Primary": 1, "ActionRoleTier::Secondary": 2, "ActionRoleTier::Supporting": 3, "ActionRoleTier::Silent": 4 };
/** the braced initializer of `<name> = { ... };` as nested arrays of strings, numbers and booleans */
function initializer(src, name) {
  const at = src.search(new RegExp("\\b" + name + "\\s*=\\s*\\{"));
  if (at < 0) throw new Error("no " + name);
  const tk = tokens(src.slice(src.indexOf("{", at)));
  let i = 0;
  const value = () => {
    const t = tk[i++];
    if (t.p === "{") {
      const list = [];
      while (tk[i].p !== "}") { list.push(value()); if (tk[i].p === ",") i++; }
      i++;
      return list;
    }
    if (t.str !== undefined) return t.str;
    if (t.name === "true" || t.name === "false") return t.name === "true";
    if (t.name in TIERS) return TIERS[t.name];
    if (t.name === "nullptr") return "";
    throw new Error(name + ": cannot read " + JSON.stringify(t));
  };
  return value();
}

/** a C++ string expression ("..." + names) as a template; names maps each identifier to its placeholder */
function template(expr, names) {
  let out = "";
  for (const part of splitTop(expr, "+")) {
    const p = part.trim().replace(/^std::string\((.*)\)$/s, "$1").trim();
    const lit = /^"((?:[^"\\]|\\.)*)"$/s.exec(p);
    if (lit) { out += lit[1].replace(/\\(.)/g, "$1"); continue; }
    if (!(p in names)) throw new Error("unknown name " + p + " in " + expr.trim());
    out += names[p];
  }
  return out;
}
function splitTop(s, sep) {
  const parts = []; let cur = "", q = false, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === "\\") cur += s[++i]; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (sep === ":" && s.startsWith("::", i)) { cur += "::"; i++; continue; }
    else if (depth === 0 && s.startsWith(sep, i)) { parts.push(cur); cur = ""; i += sep.length - 1; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}
const ROLE_NAMES = { tModPoss: "{T_mod_of}", "tProf.ref": "{T}", "tProf.poss()": "{T_poss}", "tProf.of()": "{T_of}", "aProf.ref": "{A}", "aProf.poss()": "{A_poss}", "aProf.of()": "{A_of}" };

/** the sentence templates in the builder's code: position wording by role, the suffixes for implied positions, the
    two-handed and the group clauses, and its organ, shaft and strap-on words */
function builderTemplates(src) {
  const t = { geometryRoles: {}, suffixes: {}, groupSelf: {}, organs: {} };
  const g0 = src.indexOf("const bool targetIsSubj");
  if (g0 < 0) throw new Error("no position wording (targetIsSubj)");
  const gsrc = src.slice(g0, src.indexOf("\n}", g0));
  for (const m of gsrc.matchAll(/if \(pos == "(\w+)"\) \{\s*return ([\s\S]*?);\s*\}/g)) {
    const alt = splitTop(m[2], "?");
    if (alt.length === 2) {
      if (alt[0].trim() !== "targetIsSubj") throw new Error("position " + m[1] + ": condition " + alt[0].trim());
      const [whenTarget, other] = splitTop(alt[1], ":");
      t.geometryRoles[m[1]] = [template(other, ROLE_NAMES), template(whenTarget, ROLE_NAMES)];
    } else { const s = template(m[2], ROLE_NAMES); t.geometryRoles[m[1]] = [s, s]; }
  }
  for (const m of src.matchAll(/actions\[(\w+)AnchorIdx\]\.positionSuffix = ("(?:[^"\\]|\\.)*");/g)) t.suffixes[m[1].toLowerCase()] = template(m[2], {});
  const two = /rc\.text\s*=\s*(profiles\[a\.actor\]\.ref[^;]*with one hand[^;]*);/.exec(src);
  if (!two) throw new Error("no two-handed clause");
  t.twoHands = template(two[1], { "profiles[a.actor].ref": "{A}", "profiles[a.target].of()": "{T_of}", orgA: "{T_organ}", "profiles[b.target].of()": "{U_of}", orgB: "{U_organ}" });
  for (const m of src.matchAll(/if \(!grouped(\w+?)Mast\.empty\(\)\)[\s\S]*?JoinCommaAnd\(refs\) \+ ("(?:[^"\\]|\\.)*")/g)) t.groupSelf[m[1].toLowerCase()] = template(m[2], {});
  const organ = /std::string ResolveOrganWord[\s\S]*?\n\}/.exec(src);
  if (!organ) throw new Error("no ResolveOrganWord");
  for (const m of organ[0].matchAll(/if \(organ == "(\w+)"\) \{\s*return owner\.hasStrapon \? "(\w+)" : "(\w+)";/g)) { t.organs[m[1]] = m[3]; t.strapon = m[2]; }
  const shaft = /std::string ResolveShaftWord[\s\S]*?return "(\w+)";\s*\}\s*return "(\w+)";/.exec(src);
  if (!shaft) throw new Error("no ResolveShaftWord");
  t.shaft = shaft[2];
  for (const k of ["missionary", "cowgirl"]) if (!t.geometryRoles[k]) throw new Error("no position wording for " + k);
  if (!t.suffixes.dp || !t.groupSelf.male || !t.groupSelf.female || !t.strapon) throw new Error("builder templates incomplete");
  return t;
}

function makeTables(dir) {
  const src = (f) => fs.readFileSync(path.join(dir, "SKSE_Source", "src", f), "utf8");
  const data = src("SceneDescriptionData.h");
  const phrases = {};
  for (const [k, f] of initializer(data, "kActionPhrases")) {
    const s = (j) => (typeof f[j] === "string" ? f[j] : "");
    phrases[k] = [s(0), s(1), s(2), s(3), s(4), s(5), s(6), s(7), typeof f[8] === "number" ? f[8] : 3, f[9] === true, f[10] === true];
  }
  const geometry = Object.fromEntries(initializer(data, "kPositionGeometry").map(([k, [text, colloquial]]) => [k, [text, colloquial === true]]));
  const T = builderTemplates(src("SceneDescriptionBuilder.cpp"));
  const bodyParts = Object.assign(Object.fromEntries(initializer(data, "kBodyPartLabels")), T.organs);
  delete T.organs;
  const p = PINS.navigator;
  const tables = {
    about: `The wording of the auto-description: the phrase tables (SceneDescriptionData.h) and sentence templates (SceneDescriptionBuilder.cpp) of OStim Navigator by tetherball88 (${p.repo}, commit ${p.commit}), used with the author's permission. Not covered by OStim VN's licence; local only, made by tools/ostimnet-data.js.`,
    phrases, geometry, bodyParts, ...T,
  };
  if (Object.keys(phrases).length < 50) throw new Error("only " + Object.keys(phrases).length + " phrases");
  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(path.join(LOCAL, "scene-tables.json"), JSON.stringify(tables) + "\n");
  console.log(`local/scene-tables.json: ${Object.keys(phrases).length} phrases, ${Object.keys(geometry).length} positions, ${Object.keys(T.geometryRoles).length} role wordings (OStim Navigator ${p.commit.slice(0, 7)})`);
}

// ---------------------------------------------------------------- descriptions, intents, positions

function makeDescriptions(netDir, from) {
  // every file of animationsDescriptions, in name order (a later file wins an id, as OStimNet reads them)
  const descriptions = {};
  const dd = sub(netDir, ["animationsDescriptions"]);
  let files = 0;
  for (const f of (dd ? fs.readdirSync(dd) : []).filter((x) => x.toLowerCase().endsWith(".json")).sort()) {
    const j = parse(path.join(dd, f));
    files++;
    for (const [id, t] of Object.entries(j)) if (typeof t === "string" && t.trim()) {
      for (const k of Object.keys(descriptions)) if (k !== id && k.toLowerCase() === id.toLowerCase()) delete descriptions[k];
      descriptions[id] = t.trim();
    }
  }
  // intents and positions (OStimNetMetaData.json): only entries that say something
  const meta = {};
  const mf = childCI(netDir, "OStimNetMetaData.json");
  for (const [id, m] of Object.entries(mf ? parse(mf) : {})) {
    const intent = typeof m.intent === "string" ? m.intent.trim().toLowerCase() : "";
    const pos = Array.isArray(m.positions) ? m.positions.filter((p) => typeof p === "string" && p).map((p) => p.toLowerCase()) : [];
    if (intent || pos.length) meta[id.toLowerCase()] = [intent, pos];
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1)));
  const note = {
    about: `Scene descriptions, intents and positions from OStimNet by tetherball88 (${PINS.ostimnet.repo}; here: ${from}), used with the author's permission. Not covered by OStim VN's licence; local only, made by tools/ostimnet-data.js.`,
    descriptions: sorted(descriptions), meta: sorted(meta),
  };
  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(path.join(LOCAL, "ostimnet-scenes.json"), JSON.stringify(note) + "\n");
  console.log(`local/ostimnet-scenes.json: ${Object.keys(descriptions).length} descriptions from ${files} files, ${Object.keys(meta).length} intents/positions (${from})`);
}

let failed = false;
const nav = pinned("navigator");
if (nav) {
  try { makeTables(nav); } catch (e) { failed = true; console.error("scene-tables.json not written: " + e.message); }
} else console.log("scene-tables.json not written: no cached OStim Navigator" + (offline ? " (--offline)" : ""));

let netDir = netArg, from = netArg ? "the folder " + netArg : "";
if (!netDir) { const c = pinned("ostimnet"); if (c) { netDir = path.join(c, "SKSE", "Plugins", "OStimNet"); from = "commit " + PINS.ostimnet.commit; } }
if (!netDir) { netDir = findInMods(["SKSE", "Plugins", "OStimNet"]); if (netDir) from = "the installed OStimNet"; }
if (netDir && fs.existsSync(netDir)) makeDescriptions(netDir, from);
else { failed = true; console.error("ostimnet-scenes.json not written: no download, cache or installed OStimNet (--net <SKSE/Plugins/OStimNet folder>)"); }

// OStim NG's actions: aliases, tags, whether the actor uses a hand (the description builder's action table)
const actionsDir = actionsArg || (CONFIG.ostimScenes ? path.join(path.dirname(CONFIG.ostimScenes), "actions") : findInMods(["SKSE", "Plugins", "OStim", "actions"]));
if (localOnly) { /* the tracked ostim-actions.json stays as it is */ }
else if (actionsDir && fs.existsSync(actionsDir)) {
  const actions = {};
  for (const f of fs.readdirSync(actionsDir).filter((x) => x.toLowerCase().endsWith(".json")).sort()) {
    let j; try { j = parse(path.join(actionsDir, f)); } catch (e) { continue; }
    const strs = (l) => (Array.isArray(l) ? l.filter((x) => typeof x === "string").map((x) => x.toLowerCase()) : []);
    const req = strs(j.actor && j.actor.requirements);
    actions[f.slice(0, -5).toLowerCase()] = [strs(j.aliases), strs(j.tags), req.includes("hand") ? 1 : 0];
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "ostim-actions.json"), JSON.stringify({ about: "OStim NG's action types: [aliases, tags, actor uses a hand]. Made by tools/ostimnet-data.js from OStim's actions folder.", actions }) + "\n");
  console.log(`ostim-actions.json: ${Object.keys(actions).length} actions`);
} else console.log("no OStim actions folder: ostim-actions.json not written");
process.exit(failed ? 1 : 0);
