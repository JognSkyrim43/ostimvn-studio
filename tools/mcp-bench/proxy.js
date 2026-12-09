#!/usr/bin/env node
/* The Studio MCP server (tools/studio-mcp/server.js, stdio) for one benchmark run, with every tool call logged.
   Any MCP client (Codex CLI, Claude Code, the OpenRouter loop in bench.js) starts this as its stdio server:
     node tools/mcp-bench/proxy.js --env <run>/env.json --log <run>/calls.jsonl
   --env: a JSON object of environment variables for the server (bench.js writes it: the fake game of
   tools/studio-mock.js, and with --real-index the real load order's characters, places, quests and dialogue).
   --log: one JSON line per tools/call: {t, tool, args, error, reply, ms}. The adapters' own output differs; this
   log is the same for all of them, so the scorer reads it. */
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");

const argv = process.argv.slice(2);
const opt = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
const envFile = opt("--env"), logFile = opt("--log");
const env = Object.assign({}, process.env, envFile ? JSON.parse(fs.readFileSync(envFile, "utf8")) : {});
const ROOT = path.join(__dirname, "..", "..");
const srv = cp.spawn(process.execPath, [path.join(ROOT, "tools", "studio-mcp", "server.js")], { cwd: ROOT, env, stdio: ["pipe", "pipe", "inherit"] });

const pending = new Map();
const log = (o) => { if (logFile) fs.appendFileSync(logFile, JSON.stringify(o) + "\n"); };
function lines(stream, fn) {
  let buf = "";
  stream.setEncoding("utf8");
  stream.on("data", (c) => {
    buf += c;
    for (let i; (i = buf.indexOf("\n")) >= 0;) { const l = buf.slice(0, i); buf = buf.slice(i + 1); fn(l); }
  });
}
lines(process.stdin, (l) => {
  try {
    const m = JSON.parse(l);
    if (m && m.method === "tools/call" && m.id !== undefined) pending.set(m.id, { t: Date.now(), tool: m.params && m.params.name, args: m.params && m.params.arguments });
  } catch (e) { /* passed on as is; the server answers the parse error */ }
  srv.stdin.write(l + "\n");
});
lines(srv.stdout, (l) => {
  process.stdout.write(l + "\n");
  try {
    const m = JSON.parse(l), p = m && pending.get(m.id);
    if (p) {
      pending.delete(m.id);
      const error = !!(m.error || (m.result && m.result.isError));
      const reply = m.error ? m.error.message : ((m.result && m.result.content) || []).map((c) => c.text).join("\n");
      log({ t: new Date(p.t).toISOString(), tool: p.tool, args: p.args, error, reply, ms: Date.now() - p.t });
    }
  } catch (e) { /* not ours */ }
});
process.stdin.on("end", () => srv.stdin.end());
srv.on("exit", (c) => process.exit(c || 0));
