#!/usr/bin/env node
// The Studio MCP's tools from the command line: for agents that can run commands but have no MCP client
// (DeepSeek, Qwen, mimo, any shell-only agent). Same tools, same checks, same replies as tools/studio-mcp/server.js.
//
//   node tools/osv-studio.js                          list the tools
//   node tools/osv-studio.js help <tool>              what a tool does, its arguments and an example
//   node tools/osv-studio.js guide                    the writing guide (start here)
//   node tools/osv-studio.js <tool> key=value ...     call a tool; a value that is JSON (a number, true, a list, an
//                                                     object) is read as JSON, anything else is text
//   node tools/osv-studio.js <tool> --json '{...}'    the arguments as one JSON object
//   node tools/osv-studio.js <tool> --file args.json  the arguments from a file (no shell quoting problems)
//   node tools/osv-studio.js <tool> -                 the arguments as JSON on stdin
//
// The reply goes to stdout. Exit code 0 when the tool succeeded, 1 on an ERROR reply (it says how to fix it).
"use strict";
const fs = require("fs");
const { callTool, TOOLS, INSTRUCTIONS } = require("./studio-mcp/server.js");

function usage() {
  const lines = TOOLS.map((t) => `  ${t.name.padEnd(16)} ${t.description.split("\n")[0].slice(0, 100)}`);
  return `${INSTRUCTIONS}\n\nUsage: node tools/osv-studio.js <tool> key=value ...   (help <tool> for its arguments)\n\nTools:\n${lines.join("\n")}`;
}

function help(name) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return null;
  const req = new Set(t.inputSchema.required);
  const args = Object.entries(t.inputSchema.properties).map(([k, p]) =>
    `  ${k}${req.has(k) ? " (required)" : ""}: ${p.type || "any"}${p.enum ? " one of " + p.enum.join(", ") : ""}${p.description ? " - " + p.description : ""}`);
  return `${t.name}\n\n${t.description}\n\nArguments:\n${args.join("\n") || "  none"}\n\nCall: node tools/osv-studio.js ${t.name} ${[...req].map((k) => k + "=...").join(" ")}`;
}

function parseArgs(rest) {
  if (rest[0] === "--json") return JSON.parse(rest[1] || "{}");
  if (rest[0] === "--file") return JSON.parse(fs.readFileSync(rest[1], "utf8"));
  if (rest[0] === "-") return JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  if (rest.length === 1 && /^\s*\{/.test(rest[0])) return JSON.parse(rest[0]);
  const out = {};
  for (const a of rest) {
    const i = a.indexOf("=");
    if (i <= 0) throw new Error(`'${a}' is not key=value (or use --json '{...}' / --file args.json)`);
    const k = a.slice(0, i), v = a.slice(i + 1);
    let val = v;
    if (/^(-?\d+(\.\d+)?|true|false|null)$/.test(v) || /^\s*[[{"]/.test(v)) { try { val = JSON.parse(v); } catch { val = v; } }
    out[k] = val;
  }
  return out;
}

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === "--help" || name === "-h" || name === "list") { console.log(usage()); return 0; }
  if (name === "help") {
    const h = rest[0] ? help(rest[0]) : usage();
    if (!h) { console.log(`ERROR: no tool '${rest[0]}'\n\n${usage()}`); return 1; }
    console.log(h);
    return 0;
  }
  let args;
  try { args = parseArgs(rest); } catch (e) { console.log(`ERROR: ${e.message}\nFIX: node tools/osv-studio.js help ${name}`); return 1; }
  const r = await callTool(name, args);
  console.log(r.content.map((c) => c.text).join("\n"));
  return r.isError ? 1 : 0;
}

main().then((code) => process.exit(code), (e) => { console.log("ERROR: " + (e && e.stack)); process.exit(1); });
