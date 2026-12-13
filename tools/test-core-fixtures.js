// The Studio's checker on core's harness fixtures (vendor/ostimvn-core/spec/fixtures/harness/): the same packs and
// requires cases that core's offline harness (ostimvn-core's dll/tests/CoreCli.cpp, `ctest`) runs through the DLL's own pack
// loading and gates, judged against the same golden files. Only what both sides check: which scripts are off at load
// (the DLL) or errors (the checker), what a version inherits, and the requires cases the Studio can judge (hour, flags).
// usage: node tools/test-core-fixtures.js   (exit code 1 on a failure)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const CheckCore = require("../web/js/check-core.js");
const FIX = path.join(__dirname, "..", "vendor", "ostimvn-core", "spec", "fixtures", "harness");
const API = require("../vendor/ostimvn-core/spec/api-version.json").api;

let failed = 0, passed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}` + (detail ? `\n  ${detail}` : ""));
}
// equal as JSON values (object keys in any order: the DLL's json keeps them sorted)
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// the packs as check-scripts.js reads them: folders with pack.json in name order, files in name order, a later pack wins
// an id, a pack with a newer "api" left out, a file that does not parse skipped
const scripts = {}, packOf = {}, packApi = {};
const root = path.join(FIX, "packs");
for (const pack of fs.readdirSync(root).sort()) {
  const dir = path.join(root, pack);
  if (!fs.existsSync(path.join(dir, "pack.json"))) continue;
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, "pack.json"), "utf8")); } catch { /* the pack loads anyway */ }
  if (Number.isInteger(meta.api) && meta.api > API) continue;
  packApi[pack] = Number.isInteger(meta.api) ? meta.api : null;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json") && n !== "pack.json" && n !== "quests.json").sort()) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    for (const [id, s] of Object.entries(data)) { scripts[id] = s; packOf[id] = pack; }
  }
}
const load = JSON.parse(fs.readFileSync(path.join(FIX, "expected", "load.json"), "utf8"));

// off at load in the DLL <-> an error in the checker. Two known differences, both the checker being stricter or the
// DLL skipping: a versionOf spelled in another letter case (the DLL resolves it, the checker asks for the exact id), and
// a value that is not an object (the DLL skips it, the checker reports it).
{
  const result = CheckCore.check(scripts, { packOf: (id) => packOf[id] || "", apiOf: (id) => packApi[packOf[id]] ?? null });   // as check-scripts.js: the pack's "api"
  const withErrors = [...new Set(result.items.filter((i) => i.level === "error").map((i) => i.scriptId))].sort();
  const caseOnly = Object.keys(load.versionOf).filter((v) => scripts[v].versionOf !== load.versionOf[v]);
  const skipped = Object.keys(scripts).filter((id) => !(id in load.scripts) && !(id in load.off));
  const want = [...Object.keys(load.off), ...caseOnly, ...skipped].sort();
  ok("the checker reports errors on exactly the scripts the DLL turns off (plus a case-only versionOf and a non-object)",
    same(withErrors, want), `checker ${JSON.stringify(withErrors)}\n  want    ${JSON.stringify(want)}`);
  ok("the fixture keeps one case-only versionOf and one non-object script", caseOnly.length === 1 && skipped.length === 1);
}

// what a version takes from its main script: CheckCore.effective against the DLL's loaded script, field by field
for (const [v, main] of Object.entries(load.versionOf)) {
  if (scripts[v].versionOf !== main) continue;   // case-only spelling: the checker errors on it (above)
  const eff = CheckCore.effective(scripts, scripts[v]);
  const diff = CheckCore.INHERITED.filter((k) => !same(eff[k], load.scripts[v][k]));
  ok(`version '${v}' inherits the same fields as in the DLL`, diff.length === 0, `differs: ${diff.join(", ")}`);
}

// requires: the cases the Studio judges itself (hour and flags; the rest are toggles in Play mode) give the DLL's answer
{
  const standIns = require("../vendor/ostimvn-core/overlay/js/stand-ins.js");
  const window = { CheckCore, OsvStandIns: standIns, addEventListener() {} };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "play", "wouldplay.js"), "utf8"),
    vm.createContext({ window, self: window, console }));
  const W = window.WouldPlay;
  const cases = JSON.parse(fs.readFileSync(path.join(FIX, "gates.json"), "utf8")).cases;
  const gates = JSON.parse(fs.readFileSync(path.join(FIX, "expected", "gates.json"), "utf8"));
  let judged = 0;
  for (const [name, c] of Object.entries(cases)) {
    const rq = c.requires || {}, facts = c.facts || {};
    if (!Object.keys(rq).length || !Object.keys(rq).every((k) => k === "hour" || k === "flags") || gates[name].startsWith("invalid")) continue;
    judged++;
    const passes = W.requirementsPass(rq, {}, Object.assign({}, facts.flags), { game: { hour: facts.hour ?? 12, busy: false, pass: {} } });
    ok(`requires case '${name}': wouldplay ${passes ? "passes" : "fails"} as the DLL`, passes === (gates[name] === ""));
  }
  ok("the gate fixture has hour and flags cases for the Studio", judged >= 6);
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
