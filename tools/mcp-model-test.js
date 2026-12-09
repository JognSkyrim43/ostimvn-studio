#!/usr/bin/env node
/* Does a model other than Claude follow the osv-studio guidance? This script is the AI app: it starts the osv-studio
   MCP server (tools/studio-mcp/server.js, the same tool code the Studio page runs) on the fake game of
   tools/studio-mock.js, gives the model its tools (as OpenAI-style functions) and the server's instructions, sends one
   short user prompt through OpenRouter's chat completions API, runs each tool call the model makes and loops until the
   model stops or a cap is reached. No npm packages.
   The transcript (messages, tool calls, results, usage and cost; never the key) goes to out/mcp-model-test/, with a
   short summary: the tool call sequence, errors, check results, the features the guide recommends that went unused.
   usage: node tools/mcp-model-test.js [--model deepseek/deepseek-v4-flash] [--prompt "..."] [--max-calls 40]
                                       [--max-tokens 4000] [--budget 0.25] [--list]
     --list    print the tool list the model would get and stop (no API call, no key needed)
     --budget  stop when the run's OpenRouter cost (usage.cost) passes this many US$
   Key: OPENROUTER_API_KEY, or the file ~/.config/ostimvn/openrouter.key (OSV_CONFIG_DIR changes the folder).
   The stories the model makes go where new_story puts them (out/studio/<pack>); they are left for a look. */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), cp = require("child_process");
const mock = require("./studio-mock.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "out", "mcp-model-test");
const argv = process.argv.slice(2);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const MODEL = opt("--model", "deepseek/deepseek-v4-flash");
const PROMPT = opt("--prompt", "Write a short story with Lydia: a talk by the fire that can turn romantic, with a choice.");
const MAX_CALLS = Number(opt("--max-calls", "40"));
const MAX_TOKENS = Number(opt("--max-tokens", "4000"));
const BUDGET = Number(opt("--budget", "0.25"));
// what the guide recommends; the summary lists the ones the model never used
const RECOMMENDED = ["guide", "list_packs", "list_characters", "find_scenes", "next_scenes", "scene_info", "set_choice", "check", "would_play"];
const FEATURES = { tags: /"tags"/, emotion_or_face: /"(emotion|expression)"/, clothes: /"(undress|redress|clothes|strip)/, furniture: /"furniture"/ };

function apiKey() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  const f = path.join(process.env.OSV_CONFIG_DIR || path.join(os.homedir(), ".config", "ostimvn"), "openrouter.key");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : "";
}

/** the MCP server over stdio, on the fake game; characters from the fixture list (no game reachable) */
function startServer(args) {
  let env = process.env;
  if (!args) {
    const cfg = mock.build();
    env = Object.assign({}, process.env, mock.env(cfg), { OSV_GAME_URL: "http://127.0.0.1:9", OSV_SERVE_URL: "http://127.0.0.1:9" });
  }
  // args: another stdio server (tools/mcp-bench/proxy.js and its options) instead of the plain one on the fake game
  const srv = cp.spawn(process.execPath, args || [path.join(__dirname, "studio-mcp", "server.js")], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "", next = 1;
  const waiting = new Map();
  srv.stdout.setEncoding("utf8");
  srv.stdout.on("data", (c) => {
    buf += c;
    for (let i; (i = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line), w = waiting.get(m.id);
      if (w) { waiting.delete(m.id); w(m); }
    }
  });
  srv.stderr.on("data", () => {});
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = next++, t = setTimeout(() => reject(new Error("timeout: " + method)), 60000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: params || {} }) + "\n");
  });
  return { rpc, notify: (method) => srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"), stop: () => srv.kill() };
}

async function chat(key, messages, tools, model, maxTokens, extra) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(300000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "X-Title": "OStim VN MCP model test" },
    body: JSON.stringify({ model: model || MODEL, messages, tools, tool_choice: "auto", max_tokens: maxTokens || MAX_TOKENS, usage: { include: true }, ...(extra || {}) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`OpenRouter ${r.status}: ${JSON.stringify(j.error || j).slice(0, 500)}`);
  return j;
}

async function main() {
  const S = startServer();
  try {
    const init = await S.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-model-test", version: "1" } });
    S.notify("notifications/initialized");
    const list = await S.rpc("tools/list");
    const tools = list.result.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
    if (argv.includes("--list")) { for (const t of tools) console.log(t.function.name + ": " + t.function.description.split("\n")[0]); return; }
    const key = apiKey();
    if (!key) { console.error("No OpenRouter key: set OPENROUTER_API_KEY or put it in ~/.config/ostimvn/openrouter.key"); process.exit(2); }

    // what a typical AI app sends: a short system prompt with the server's instructions, then the user's words
    const messages = [
      { role: "system", content: "You are a helpful assistant. You can use the tools of the MCP server osv-studio.\nServer instructions: " + init.result.instructions },
      { role: "user", content: PROMPT },
    ];
    const steps = [];
    let cost = 0, tokensIn = 0, tokensOut = 0, calls = 0, stopped = "the model stopped";
    for (;;) {
      if (cost > BUDGET) { stopped = `budget (US$${BUDGET}) reached`; break; }
      if (calls >= MAX_CALLS) { stopped = `${MAX_CALLS} tool calls reached`; break; }
      const res = await chat(key, messages, tools);
      const u = res.usage || {};
      cost += Number(u.cost || 0); tokensIn += u.prompt_tokens || 0; tokensOut += u.completion_tokens || 0;
      const msg = res.choices[0].message;
      messages.push({ role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls });
      if (msg.content) process.stdout.write(`\n[model] ${msg.content.slice(0, 600)}\n`);
      if (!msg.tool_calls || !msg.tool_calls.length) break;
      for (const tc of msg.tool_calls) {
        calls++;
        let args = {}, text, isError;
        try { args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch (e) { text = "the arguments are not valid JSON: " + e.message; isError = true; }
        if (!isError) {
          const r = await S.rpc("tools/call", { name: tc.function.name, arguments: args });
          isError = !!(r.error || (r.result && r.result.isError));
          text = r.error ? r.error.message : r.result.content.map((c) => c.text).join("\n");
        }
        const step = { n: calls, tool: tc.function.name, args, error: isError, reply: text };
        steps.push(step);
        console.log(`${String(calls).padStart(2)} ${tc.function.name} ${JSON.stringify(args).slice(0, 160)}${isError ? "\n   ERROR " + text.slice(0, 300).replace(/\n/g, " ") : ""}`);
        messages.push({ role: "tool", tool_call_id: tc.id, content: text });
      }
    }

    // the summary
    const used = new Set(steps.map((s) => s.tool));
    const checks = steps.filter((s) => s.tool === "check").map((s) => { try { return JSON.parse(s.reply).ok; } catch (e) { return null; } });
    const plays = steps.filter((s) => s.tool === "would_play").map((s) => { try { return JSON.parse(s.reply).plays; } catch (e) { return null; } });
    const allArgs = steps.map((s) => JSON.stringify(s.args)).join("\n");
    const summary = {
      model: MODEL, prompt: PROMPT, stopped, tool_calls: calls, errors: steps.filter((s) => s.error).length,
      cost_usd: Number(cost.toFixed(5)), tokens_in: tokensIn, tokens_out: tokensOut,
      sequence: steps.map((s) => s.tool + (s.error ? "!" : "")).join(" "),
      check_results: checks, would_play_results: plays,
      recommended_unused: RECOMMENDED.filter((t) => !used.has(t)),
      features_used: Object.keys(FEATURES).filter((f) => FEATURES[f].test(allArgs)),
      final_text: (messages[messages.length - 1].content || "").slice(0, 2000),
    };
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `${new Date().toISOString().replace(/[:.]/g, "-")}-${MODEL.replace(/[^\w.-]+/g, "_")}.json`);
    fs.writeFileSync(file, JSON.stringify({ summary, steps, messages }, null, 1));
    console.log("\n" + JSON.stringify(Object.assign({}, summary, { final_text: undefined }), null, 1));
    console.log("transcript: " + path.relative(ROOT, file));
  } finally { S.stop(); }
}

module.exports = { startServer, chat, apiKey };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
