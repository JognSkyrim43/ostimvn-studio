#!/usr/bin/env node
/* End-to-end checks of the Studio's home page, both guide paths and the live MCP link, in headless Chrome (driven
   over the DevTools protocol: no npm packages) against the Studio's server (the desktop app's, run with --serve) on
   the fake game of tools/studio-mock.js.
     1. /mcp with no page open: initialize and tools/list answer from the manifest, a tool call says to open the Studio
     2. home page and the first-launch choice; the "By hand" guide, step by step, to its end
     3. the "With an AI assistant" guide: this script plays the AI app, calling the tools over POST /mcp, and checks
        that each change shows in the page (the activity list, one undo step named "AI: ...", the open mod)
     2b. Extend a mod (docs/extend-a-mod.md), at the end of the By hand group: the made-up "Mock Romance.esp" of the
        mock game is picked and browsed, and its quest stage, faction, global and topic become hooks of the quest
     3b. Play's states and the layout: a mod with no story (an empty state, no scene), a quest's Talk (the start's
        actor plays the partner, the dialogue box beside the panel, the quest moves on by itself), a choice that leads
        to a scene step with no lines (a note with a way on), the toolbar's More menu, and the top bar, the steps and
        the editors at 1280x720 and 390x844
   Screenshots go to out/studio-e2e/. The mods it makes (out/studio/e2e-*) are deleted at the end.
     4. a careless user on the guides (1280x720): wandering to other sections mid-step, menus, Escape, a double
        click, text only in another language, choices that would get stuck, a reload, Back, another mod open, a
        result deleted; the page never scrolls, the card never covers its target or the fields it asks for; the AI
        path without an AI app, and skipped to the end on an empty mod
     5. (--opencode) a real OpenCode session: `opencode run` with the Studio's link in opencode.json makes one tool
        call, and the page shows it
   Four groups (1+3+5 the AI guide, 2 By hand, 3b Play, 4 the careless user) run side by side, each with its own
   server (ports N to N+3) and its own headless browser; their lines are printed group by group. Only Play's browser
   has software WebGL (it keeps a few cores busy); the others run as on a machine without a GPU. The waits are on the
   page's real state (idle, a step reached), not fixed sleeps.
   usage: node tools/studio-e2e.js [--app] [--opencode [provider/model]] [--port N] [--only ai,hand,play,careless]
                                   [--gl] [--keep] [--chrome <path>]
     --app   the same as no flag (kept for older command lines: the app's server is the only one)
     --only  just these groups
     --gl    software WebGL in every group (the scene preview in every screenshot; slower)
   OSV_E2E_BASE=<url> runs the groups one after the other against that server.
   Needs Google Chrome (or Chromium / Edge) and an app build (cd app/src-tauri && cargo build). Exit code 1 when a
   check fails. */
"use strict";
// the flows: tools/studio-e2e/ (lib.js the shared part; ai.js, hand.js, play.js, careless.js one group each)
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const mock = require("./studio-mock.js");
const { ROOT, SHOTS, argv, opt, PORT, group, base, log, ok, mcp, tool, waitFor, launchChrome, counts } = require("./studio-e2e/lib.js");
const { noPage, aiPath, openCode } = require("./studio-e2e/ai.js");
const { handPath } = require("./studio-e2e/hand.js");
const { playAndLayout } = require("./studio-e2e/play.js");
const { carelessPath } = require("./studio-e2e/careless.js");

/** the Studio's server (the app's, --serve) on the fake game, its state in out/mock-game/e2e-state-<port> */
function startServer(cfg, port) {
  const state = path.join(mock.OUT, "e2e-state-" + port);
  fs.rmSync(state, { recursive: true, force: true });
  return cp.spawn(mock.appBinary(), ["--serve", "--repo", ROOT, "--state", state, "--port", String(port)], { env: Object.assign({}, process.env, mock.env(cfg)), stdio: ["ignore", "ignore", "pipe"] });
}

/** one group of checks: its own server, its own Chrome (so its own storage and its own MCP link), its lines kept */
async function runGroup(g, cfg, stamp, made, allErrors) {
  const port = g.port;
  const server = process.env.OSV_E2E_BASE ? null : startServer(cfg, port);
  let serr = ""; if (server) server.stderr.on("data", (d) => { serr += d; });
  let B = null;
  try {
    await waitFor(async () => (await fetch(base() + "/dev/studio/")).ok, 15000, "the dev server");
    if (g.before) await g.before();
    B = await launchChrome({ gl: g.gl || argv.includes("--gl"), cache: g.name });
    const tg = Date.now();
    await g.run(B, stamp, made);
    g.secs = (Date.now() - tg) / 1000;
  } catch (e) {
    counts.failed++; log("  FAIL " + e.message);
    if (B) { try { log("  shot " + path.relative(ROOT, await B.shot("zz-failure-" + g.name))); } catch (e2) { /* page gone */ } }
    if (B && B.errors.length) log("  page errors: " + B.errors.slice(-5).join("\n    "));
    if (serr.trim()) log(serr.trim().split("\n").slice(-12).join("\n"));
  } finally {
    if (B) { allErrors.push(...B.errors); await B.close(); }
    if (server) server.kill();
  }
}

async function main() {
  const cfg = mock.build();
  if (!process.env.OSV_E2E_BASE) {
    const bin = mock.appBinary();
    if (!bin) { log("No app build: cd app/src-tauri && cargo build"); process.exit(1); }
    log("Server: " + path.relative(ROOT, bin));
  }
  const stamp = Date.now().toString(36);
  const made = [], allErrors = [];
  // four groups that share nothing but the mods folder (each mod has its own name), in the order of their lines.
  // Against a server given in OSV_E2E_BASE they run one after the other.
  /** on a fresh browser: the first-launch choice made, and (aiCalls) the server has answered an AI app's calls */
  const asBefore = async (B, aiCalls) => {
    await B.go(base() + "/dev/studio/"); await B.eval(`(Prefs.set({ guide: "ai" }), true)`);
    if (aiCalls) { await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "studio-e2e", version: "1" } }); await tool("list_packs"); }
  };
  const groups = [
    { name: "ai", before: noPage, run: async (B, st, m) => {
      m.push(await aiPath(B, st));
      if (argv.includes("--opencode")) { await B.eval("OsvMcpBridge.panel(true)"); await openCode(B); }
    } },
    { name: "hand", run: async (B, st, m) => { m.push(await handPath(B, st)); } },
    { name: "play", gl: true, run: async (B, st, m) => { await asBefore(B); m.push(...await playAndLayout(B, st)); } },
    // the careless user's AI path needs a server that has answered calls (Connect is done)
    { name: "careless", run: async (B, st, m) => { await asBefore(B, true); m.push(...await carelessPath(B, st)); } },
  ];
  if (opt("--only")) groups.splice(0, groups.length, ...groups.filter((g) => opt("--only").split(",").includes(g.name)));
  groups.forEach((g, i) => { g.port = PORT + i; g.lines = []; g.base = process.env.OSV_E2E_BASE || `http://127.0.0.1:${g.port}`; });
  const t0 = Date.now();
  try {
    const run = (g) => group.run(g, () => runGroup(g, cfg, stamp, made, allErrors));
    if (process.env.OSV_E2E_BASE) { for (const g of groups) await run(g); } else await Promise.all(groups.map(run));
    // the AI group's lines first, as before: MCP with no page open is its first check
    for (const g of groups) for (const l of g.lines) console.log(l);
    const errs = allErrors.filter((e) => !/favicon|anim\/index\.json|Failed to load resource|WebGL context could not be created/i.test(String(e)));
    ok(!errs.length, "no errors in the page", errs.slice(0, 5));
  } finally {
    if (!argv.includes("--keep")) {
      for (const d of made) if (/^out\/studio\/e2e-/.test(d)) fs.rmSync(path.join(ROOT, ...d.split("/")), { recursive: true, force: true });
      for (const d of fs.existsSync(path.join(ROOT, "out", "studio")) ? fs.readdirSync(path.join(ROOT, "out", "studio")) : []) if (/^e2e-/.test(d)) fs.rmSync(path.join(ROOT, "out", "studio", d), { recursive: true, force: true });
      for (const d of fs.existsSync(path.join(ROOT, "out", "studio-mods")) ? fs.readdirSync(path.join(ROOT, "out", "studio-mods")) : []) if (/^E2E /i.test(d)) fs.rmSync(path.join(ROOT, "out", "studio-mods", d), { recursive: true, force: true });
    }
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed in ${((Date.now() - t0) / 1000).toFixed(1)} s (${groups.map((g) => g.name + " " + (g.secs ? g.secs.toFixed(1) + " s" : "-")).join(", ")}). Screenshots: ${path.relative(ROOT, SHOTS)}/`);
  process.exit(counts.failed ? 1 : 0);
}
if (require.main === module) main();
module.exports = { launchChrome, mcp, tool };
