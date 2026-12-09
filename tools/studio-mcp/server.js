#!/usr/bin/env node
// osv-studio: an MCP server (stdio, JSON-RPC 2.0, one message per line) for writing OStim VN stories.
// No npm dependencies. docs/mcp.md: how to register it, the tools, a worked session.
//   node tools/studio-mcp/server.js
//   node tools/studio-mcp/server.js --manifest   writes web/js/mcp/manifest.json, git-ignored (what the app's /mcp
//                                                answers while no Studio page is open; tools/prepare.js writes it)
// Env (optional): MO2_MODS, MO2_MODLIST, OSTIM_SCENES, OSV_ANIM (as the app's server), OSV_SERVE_URL (default
// http://127.0.0.1:8777), OSV_GAME_URL (default http://127.0.0.1:8790). Logs go to stderr; stdout is the protocol only.
// The protocol and the tools are shared with the Studio page (view/dev/studio/js/mcp/): the app's live MCP runs them
// against the packs open in the Studio, this server against the files on disk.
"use strict";
const fs = require("fs"), path = require("path");
const D = require("./data.js");
const { TOOLS, guideText, NODE_ONLY } = require("./tools.js");
const { makeProtocol, INSTRUCTIONS } = require(path.join(D.ROOT, "web", "js", "mcp", "protocol.js"));

const log = (...a) => process.stderr.write("[osv-studio] " + a.join(" ") + "\n");
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

function readResource(uri) {
  if (uri === "osv://guide") return guideText("all");
  if (uri === "osv://example") return guideText("example");
  if (uri === "osv://schema") return fs.readFileSync(path.join(D.ROOT, "vendor", "ostimvn-core", "spec", "script.schema.json"), "utf8");
  return null;
}
const P = makeProtocol({ TOOLS, UserError: D.UserError, readResource, log,
  beforeTool: D.SNAPSHOT && (() => {
    try { return D.SNAPSHOT.context(); }
    catch (e) { throw new D.UserError(e.message); }
  }) });
const { callTool } = P;

const MANIFEST = path.join(D.ROOT, "web", "js", "mcp", "manifest.json");
const manifestText = () => {
  const manifest = P.manifest();
  // The desktop/web endpoint forwards calls to the browser, which has no Git host.
  manifest.tools = manifest.tools.filter((t) => t.name !== "diff_text" && t.name !== "apply_review" && !NODE_ONLY.includes(t.name));
  return JSON.stringify(manifest, null, 1) + "\n";
};

module.exports = { callTool, readResource, TOOLS, INSTRUCTIONS, handle: P.handle, manifestText, MANIFEST };

// run as the MCP server only when started directly (tools/osv-studio.js requires this file for callTool)
if (require.main === module) {
  if (process.argv.includes("--manifest")) {
    const want = manifestText();
    fs.writeFileSync(MANIFEST, want);
    log("wrote", path.relative(D.ROOT, MANIFEST));
    process.exit(0);
  }
  let buf = "", queue = Promise.resolve();
  const handleOut = async (msg) => { const r = await P.handle(msg); if (r) send(r); };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const raw = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!raw) continue;
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error: " + e.message } }); continue; }
      // one at a time, in order (edits read and write pack files)
      queue = queue.then(() => (Array.isArray(msg) ? Promise.all(msg.map(handleOut)) : handleOut(msg))).catch((e) => log("failed:", e && e.stack));
    }
  });
  process.stdin.on("end", () => queue.then(() => process.exit(0)));
  log(`ready (repo ${D.ROOT})`);
}
