#!/usr/bin/env node
// Script packs <-> plain text with markers (docs/script-text.md), for rewriting or translating with AI.
//   node tools/script-text.js export <pack dir> [--lang ru] [--source en] [--script id,id] [--out file.txt]
//   node tools/script-text.js import <pack dir> <file.txt> [--lang ru] [--file new-scripts.json] [--dry]
//   node tools/script-text.js diff <pack dir> [--base rev | --base-dir dir] [--script id,id] [--lang xx] [--out f.md]
//   node tools/script-text.js apply-review <pack dir> <verdicts.md> --diff <diff.md> [--dry]
// The pack's main language (pack.json "language", default "en") is the story; any other --lang is a translation.
// import merges the text into the pack's JSON files (each script back into the file that holds it; new scripts into
// --file, default the pack's first file), prints a report, and writes nothing with --dry or when there are errors.
"use strict";
const fs = require("fs"), path = require("path");
const ST = require("../web/js/script-text.js");
const TC = require("../web/js/translate-core.js");

const args = process.argv.slice(2);
const opt = Object.create(null); const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith("--")) {
    const k = args[i].slice(2);
    opt[k] = k === "dry" ? true : args[i + 1]?.startsWith("--") ? undefined : args[++i];
  } else pos.push(args[i]);
}
const [cmd, dir, file] = pos;
if (!cmd || !dir || !fs.existsSync(dir)) {
  console.error("usage: script-text.js export <pack dir> [--lang xx] [--source en] [--script a,b] [--out f.txt]\n       script-text.js import <pack dir> <f.txt> [--lang xx] [--file x.json] [--dry]\n       script-text.js diff <pack dir> [--base rev | --base-dir dir] [--script a,b] [--lang xx] [--out f.md]\n       script-text.js apply-review <pack dir> <verdicts.md> --diff <diff.md> [--dry]");
  process.exit(2);
}
if (cmd === "diff" || cmd === "apply-review") {
  const D = require("./studio-mcp/data.js");
  try {
    const flags = cmd === "diff" ? ["base", "base-dir", "script", "lang", "out"] : ["diff", "dry"];
    const unknown = Object.keys(opt).filter((flag) => !flags.includes(flag));
    if (unknown.length) throw new Error("unknown option(s): --" + unknown.join(", --"));
    if (pos.length > (cmd === "diff" ? 2 : 3)) throw new Error("unexpected positional argument");
    const pack = D.loadPack(path.resolve(dir));
    if (cmd === "diff") {
      if ("base" in opt && "base-dir" in opt) throw new Error("choose either --base or --base-dir");
      for (const flag of ["base", "base-dir", "script", "lang", "out"]) {
        if (flag in opt && !opt[flag]) throw new Error("provide a value for --" + flag);
      }
      const base = opt["base-dir"] ? D.loadPack(path.resolve(opt["base-dir"])) : D.Review.gitBase(pack.dir, opt.base || "HEAD");
      const md = D.Review.diff(pack, base, { lang: opt.lang, ids: opt.script?.split(",") });
      if (opt.out) fs.writeFileSync(opt.out, md);
      else process.stdout.write(md);
    } else {
      if (!file || !opt.diff) throw new Error("provide <verdicts.md> and --diff <diff.md>");
      const r = D.Review.apply(pack, fs.readFileSync(opt.diff, "utf8"), fs.readFileSync(file, "utf8"));
      for (const c of r.changes) console.log("#" + c.number + " " + c.action + ": " + JSON.stringify(c.text));
      for (const e of r.errors) console.error("ERROR " + e.where + ": " + e.msg + "\n  FIX: " + e.fix);
      if (r.errors.length) throw new Error(r.errors.length + " error(s): nothing written");
      if (!Object.keys(r.scripts).length) console.log("no text changes");
      else if (opt.dry) console.log("dry run: would write " + [...new Set(Object.keys(r.scripts).map((id) => pack.owner[id]))].join(", "));
      else console.log("wrote " + D.saveScriptFiles(pack, r.scripts).join(", "));
    }
  } catch (e) {
    console.error("ERROR: " + e.message);
    if (e.fix) console.error("FIX: " + e.fix);
    process.exitCode = 1;
  }
  return;
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "pack.json" && f !== "quests.json").sort();
const data = {}, owner = {}, broken = {};
for (const f of files) {
  // a BOM is fine (the game skips it); a file that doesn't parse is reported and never written
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8").replace(/^\uFEFF/, ""));
    if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("not a JSON object { \"<script id>\": script }");
    data[f] = j;
  } catch (e) { broken[f] = e.message; console.error(`ERROR ${f}: does not load: ${e.message} (left as it is)`); continue; }
  for (const id of Object.keys(data[f])) { if (owner[id]) console.error(`warn  script '${id}' is in ${owner[id]} and ${f}: the later file wins`); owner[id] = f; }
}
const all = Object.assign({}, ...files.map((f) => data[f]));
const metaFile = path.join(dir, "pack.json");
let savedMeta;
try { savedMeta = JSON.parse(fs.readFileSync(metaFile, "utf8").replace(/^\uFEFF/, "")); } catch (e) { /* no pack.json: English */ }
const meta = savedMeta || {};
const main = TC.mainOf(meta);

if (cmd === "export") {
  const lang = opt.lang || main;
  const outdated = lang !== main ? new Set(TC.entries(all, { main, lang, meta }).filter((e) => e.status === "outdated").map((e) => e.key)) : null;
  const txt = ST.toText(all, { lang, main, outdated, source: opt.source, ids: opt.script ? opt.script.split(",") : undefined });
  if (opt.out) { fs.writeFileSync(opt.out, txt); console.error(`wrote ${opt.out}`); } else process.stdout.write(txt);
} else if (cmd === "import") {
  const r = ST.fromText(fs.readFileSync(file, "utf8"), all, { lang: opt.lang, main });
  for (const it of r.report) console.log(`${it.level.padEnd(5)} ${it.where}: ${it.msg}`);
  const errors = r.report.filter((x) => x.level === "error").length;
  const target = opt.file || files.find((f) => !broken[f]) || (broken["scripts.json"] ? "scripts-new.json" : "scripts.json");
  if (broken[target]) { console.log(`ERROR ${target} does not load: fix it first; nothing written`); process.exit(1); }
  const touched = new Set();
  for (const [id, sc] of Object.entries(r.scripts)) {
    const f = owner[id] || target;
    data[f] = data[f] || {};
    data[f][id] = sc; touched.add(f);
  }
  if (errors || opt.dry) { console.log(errors ? `${errors} error(s): nothing written` : `dry run: would write ${[...touched].join(", ")}`); process.exit(errors ? 1 : 0); }
  if (r.lang === main && touched.size && savedMeta) {
    const baseline = TC.baseline(meta, all);
    if (baseline !== meta) { fs.writeFileSync(metaFile, JSON.stringify(baseline, null, 2) + "\n"); touched.add("pack.json"); }
  }
  for (const f of touched) if (f !== "pack.json") fs.writeFileSync(path.join(dir, f), JSON.stringify(data[f], null, 2) + "\n");
  // a translation: the texts it filled count as translated from today's main text (pack.json "translatedFrom")
  if (r.lang !== main && fs.existsSync(metaFile)) {
    const merged = Object.assign({}, ...files.map((f) => data[f]), ...[...touched].map((f) => data[f]));
    const tf = TC.record(meta, merged, { main, lang: r.lang, confirm: r.translated });
    if (JSON.stringify(tf) !== JSON.stringify(meta.translatedFrom)) { meta.translatedFrom = tf; fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n"); touched.add("pack.json"); }
  }
  console.log(`wrote ${[...touched].join(", ")} (language ${r.lang}${r.lang !== main ? ", a translation" : ""})`);
} else { console.error("unknown command " + cmd); process.exit(2); }
