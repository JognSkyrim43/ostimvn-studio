#!/usr/bin/env node
/* Every test suite of OStim VN Studio (the editor, its MCP tools, the example packs, the Studio app), one after the
   other, with one summary at the end. CI and people call this, so "the Studio's suite" is this list. Each suite is its
   own process (its output goes to out/test-logs/<name>.log); the summary shows its pass count as the suite prints it.
   Core (the ostimvn-core repo) has its own list.
   usage: node tools/run-tests.js [--cargo] [--only a,b] [--skip a,b] [--list]   ("prepare" runs first unless skipped)
     --cargo    also cargo test in app/src-tauri and tools/osv-anim
   Exit code 0 when every suite passed. tools/run-tests.ps1 is the same for PowerShell. */
"use strict";
const fs = require("fs"), path = require("path");
const { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, "..");

const node = (...args) => [process.execPath, ...args];
const SUITES = [
  // first the generated files every suite reads (all git-ignored): core at core.ref in vendor/ostimvn-core, web/js/spec.js,
  // the MCP manifest and the example plugins (tools/prepare.js; core comes from the checkout in local.config's coreRepo)
  ["prepare", node("tools/prepare.js")],
  ["script-packs", node("tools/check-scripts.js")],
  ["studio-mcp", node("--test", "tools/studio-mcp/test.js")],
  ["quests", node("tools/test-quests.js")],
  ["examples", node("tools/test-examples.js")],
  ["watch-checker", node("tools/test-watch-checker.js")],
  ["seating", node("tools/test-seating.js")],
  ["scene-picker", node("--test", "tools/test-scene-picker.js")],
  // core's harness fixtures (vendor/ostimvn-core/spec/fixtures/harness) through the checker: the same answers as the DLL
  ["core-fixtures", node("tools/test-core-fixtures.js")],
  ["review-notes", node("tools/test-review-notes.js")],
  ["portrait-tool", node("tools/portraits/test.js")],
  ["portrait-preview", node("--test", "tools/test-portrait-preview.js")],
  ["studio-safety", node("tools/test-studio-safety.js")],
  ["install-pack", node("tools/test-install-pack.js")],
  ["script-review", node("--test", "tools/test-script-review.js")],
  ["snapshot", node("--test", "tools/test-snapshot.js")],
  ["privacy", node("tools/privacy-check.js")],
  // nothing adult in what git tracks: the user's own content stays in git-ignored local files
  ["sfw", node("tools/sfw-check.js")],
];
const CARGO = [
  ["cargo-app", ["cargo", "test", "--locked"], "app/src-tauri"],
  ["cargo-anim", ["cargo", "test", "--locked"], "tools/osv-anim"],
];

/** the pass/fail counts a suite printed: node:test's "ℹ pass N", "N passed, M failed", "OK (N passed)", ctest, cargo */
function counts(text) {
  let m = text.match(/^ℹ pass (\d+)\s*\n^ℹ fail (\d+)/m);
  if (m) return { pass: +m[1], fail: +m[2] };
  const cargo = [...text.matchAll(/^test result: \w+\. (\d+) passed; (\d+) failed/gm)];
  if (cargo.length) return cargo.reduce((a, c) => ({ pass: a.pass + +c[1], fail: a.fail + +c[2] }), { pass: 0, fail: 0 });
  m = text.match(/tests passed, (\d+) tests failed out of (\d+)/);
  if (m) return { pass: +m[2] - +m[1], fail: +m[1] };
  const all = [...text.matchAll(/(\d+) passed(?:, (\d+) failed)?/g)];
  if (all.length) { const last = all[all.length - 1]; return { pass: +last[1], fail: +(last[2] || 0) }; }
  return null;
}

function main() {
  const argv = process.argv.slice(2);
  const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? null : (argv[i + 1] || "").split(",").filter(Boolean); };
  let suites = SUITES.map(([name, cmd, cwd]) => ({ name, cmd, cwd }));
  if (argv.includes("--cargo")) suites.push(...CARGO.map(([name, cmd, cwd]) => ({ name, cmd, cwd })));
  const only = opt("--only"), skip = opt("--skip");
  for (const n of [...(only || []), ...(skip || [])]) {
    if (!suites.some((s) => s.name === n)) { console.error(`unknown suite '${n}' (--list shows them)`); process.exit(2); }
  }
  if (only) suites = suites.filter((s) => only.includes(s.name) || s.name === "prepare");   // prepare always runs unless skipped
  if (skip) suites = suites.filter((s) => !skip.includes(s.name));
  if (argv.includes("--list")) { for (const s of suites) console.log(s.name.padEnd(14), s.cmd.join(" ").replace(process.execPath, "node")); return; }

  const logs = path.join(ROOT, "out", "test-logs");
  fs.mkdirSync(logs, { recursive: true });
  const rows = [];
  for (const s of suites) {
    if (rows.length && rows[0].name === "prepare" && !rows[0].ok) break;   // nothing else can run without it
    const t0 = Date.now();
    process.stdout.write(`${s.name} ... `);
    const r = spawnSync(s.cmd[0], s.cmd.slice(1), { cwd: path.join(ROOT, s.cwd || ""), encoding: "utf8", maxBuffer: 64 << 20 });
    const text = (r.stdout || "") + (r.stderr || "") + (r.error ? "\n" + r.error.message : "");
    fs.writeFileSync(path.join(logs, s.name + ".log"), text);
    const c = counts(text), ok = r.status === 0 && (!c || c.fail === 0);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const skipped = [...text.matchAll(/^\s+skip(?:ped)? (\D.*)$/gmi)].map((match) => match[1].trim());
    if (/^ℹ skipped [1-9]/m.test(text)) skipped.push(text.match(/^ℹ skipped (\d+)/m)[1] + " tests");
    rows.push({ name: s.name, ok, c, secs, skipped });
    console.log(`${ok ? "ok" : "FAILED"}${c ? ` (${c.pass} passed, ${c.fail} failed)` : ""} ${secs}s`);
    if (!ok) console.log(text.trim().split(/\r?\n/).slice(-15).map((l) => "    " + l).join("\n"));
  }
  const failed = rows.filter((r) => !r.ok);
  const total = rows.reduce((a, r) => a + (r.c ? r.c.pass : 0), 0);
  console.log(`\n${rows.length - failed.length}/${rows.length} suites passed, ${total} counted checks` +
    (failed.length ? `; FAILED: ${failed.map((r) => r.name).join(", ")}` : "") + ` (logs: ${path.relative(ROOT, logs)})`);
  for (const row of rows) for (const reason of row.skipped) console.log(`  Skipped in ${row.name}: ${reason}`);
  for (const suite of suites.slice(rows.length)) console.log(`  Skipped ${suite.name}: prepare failed`);
  process.exit(failed.length ? 1 : 0);
}

if (require.main === module) main();
module.exports = { counts };
