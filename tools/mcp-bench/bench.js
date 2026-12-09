#!/usr/bin/env node
/* The Studio MCP benchmark (docs/mcp-bench.md): drives a model through the fixed scenarios of scenarios.json (or your own set, see BENCH below) against
   the Studio MCP server (stdio, tools/mcp-bench/proxy.js, which logs every tool call), then scores what it built.
   usage:
     node tools/mcp-bench/bench.js --adapter codex --model gpt-6-luna --effort low --scenario quest-start
     node tools/mcp-bench/bench.js --adapter claude --model haiku --all
     node tools/mcp-bench/bench.js --adapter opencode --model opencode-go/deepseek-v4-pro --scenario campfire-talk
     node tools/mcp-bench/bench.js --adapter openrouter --model deepseek/deepseek-v4-flash --scenario translation --budget 0.05
     node tools/mcp-bench/bench.js --score out/mcp-bench/<run>          score a finished run again (no model calls)
     node tools/mcp-bench/bench.js --follow-up <run>/<scenario> "and make her smirk"
                      one more user turn on a finished scenario (same adapter, model and Studio folder; openrouter from
                      its saved messages, codex / claude from their saved session), then the run is scored again.
                      <run> is a folder under out/mcp-bench/ (or a path to it). --budget, --reasoning, --max-calls,
                      --timeout and the CLI paths work as for a run
     node tools/mcp-bench/bench.js --list                               the scenarios
   options:
     --scenario a,b   which scenarios (ids from scenarios.json); --all for every one; --set NAME the scenarios of
                      that set (a scenario's "set", e.g. --set dense)
     --run NAME       the run's folder under out/mcp-bench/ (default: <date>-<adapter>-<model>[-<effort>])
     --data mock|real mock (default): the fake scenes of tools/studio-mock.js, so every model sees the same scenes;
                      real: this machine's installed scenes (local.config.json). A scenario with "data": "real" (the
                      dense set) needs real scenes: the default is then real, and --data mock is refused
     --index real|fixture  characters, places, quests and dialogue: the real load order (default, read-only; needs
                      local.config.json) or the fixture list
     --budget US$     openrouter: stop a scenario when its cost passes this (default 0.25)
     --reasoning on|off openrouter: turn the model's thinking on or off (default: the provider's default)
     --max-calls N    openrouter: tool calls per turn (default 60)
     --timeout MIN    minutes per turn for the CLI adapters (default 30)
     --codex-exe PATH the Codex CLI (default: CODEX_EXE, else "codex" on PATH)
     --opencode-exe PATH the OpenCode CLI (default: OPENCODE_EXE, else "opencode" on PATH); --effort is its #variant
     --claude-exe PATH the Claude Code CLI (default: CLAUDE_EXE, else "claude" on PATH)
   Output: out/mcp-bench/<run>/<scenario>/ (calls.jsonl, transcript.json, score.json, judge-input.md, the adapter's
   raw output, studio/ with the packs the model made: each scenario has its own Studio folder (OSV_STUDIO_DIR), so
   runs never see or edit each other's packs) and out/mcp-bench/<run>/results.json + results.md. */
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const OUT = path.join(ROOT, "out", "mcp-bench");
// the scenarios, their fixtures and the judge's rubric: your own set in the git-ignored web/data/local/bench/ when it
// is there (scenarios.json, judge-rubric.md, fixtures/), else the three samples next to this file
const LOCAL_BENCH = path.join(ROOT, "web", "data", "local", "bench");
const BENCH = fs.existsSync(path.join(LOCAL_BENCH, "scenarios.json")) ? LOCAL_BENCH : __dirname;
const RUBRIC = fs.existsSync(path.join(BENCH, "judge-rubric.md")) ? path.join(BENCH, "judge-rubric.md") : path.join(__dirname, "judge-rubric.md");
const SCEN = JSON.parse(fs.readFileSync(path.join(BENCH, "scenarios.json"), "utf8")).scenarios;
const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, "/");
const fwd = (f) => f.replace(/\\/g, "/");
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1) + "\n"); };
const readJsonl = (f) => fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

// ------------------------------------------------------------------ the server's environment
function serverEnv(data, index) {
  const e = { OSV_GAME_URL: "http://127.0.0.1:9", OSV_SERVE_URL: "http://127.0.0.1:9" }; // no game, no Studio page: files only
  if (data === "mock") {
    const mock = require("../studio-mock.js");
    Object.assign(e, mock.env(mock.build()));
    delete e.OSV_INDEX;
  }
  if (index === "real") {
    const real = require("../lib/config.js").load();
    if (real.mods && real.modlist) Object.assign(e, { OSV_INDEX_MODS: real.mods, OSV_INDEX_MODLIST: real.modlist });
    else if (real.gameRoot) e.OSV_INDEX_DATA = path.join(real.gameRoot, "Data");
    else { console.warn("--index real: no load order in local.config.json, using the fixture list"); e.OSV_INDEX = "fixture"; }
  } else e.OSV_INDEX = "fixture";
  return e;
}

// ------------------------------------------------------------------ adapters: one chat turn each
// the same short system note for every adapter (as an AI app with the MCP server connected would give)
const { INSTRUCTIONS } = require(path.join(ROOT, "web", "js", "mcp", "protocol.js"));
const SYSTEM = "You help the user write OStim VN stories for Skyrim. You have the tools of the MCP server osvbench " +
  "(the OStim VN Studio): use them to build what the user asks; they write the pack files. Server instructions: " + INSTRUCTIONS;
function runCli(exe, args, opts) {
  return new Promise((resolve) => {
    const p = cp.spawn(exe, args, { cwd: opts.cwd, env: opts.env || process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err += c; });
    const t = setTimeout(() => { err += "\n[bench] timeout"; p.kill(); }, opts.timeoutMs);
    p.on("error", (e) => { clearTimeout(t); resolve({ code: -1, out, err: err + String(e) }); });
    p.on("close", (code) => { clearTimeout(t); resolve({ code, out, err }); });
  });
}
const jsonLines = (s) => s.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);

function proxyArgs(dir) {
  return [path.join(__dirname, "proxy.js"), "--env", path.join(dir, "env.json"), "--log", path.join(dir, "calls.jsonl")].map(fwd);
}

/** a finished scenario's saved CLI session: the newest session id in <prefix>-run<n>.jsonl, and n */
function savedSession(dir, prefix, pick) {
  const runs = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => (new RegExp("^" + prefix + "-run(\\d+)\\.jsonl$").exec(f) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b) : [];
  let session = null;
  for (const n of runs) { const id = pick(jsonLines(fs.readFileSync(path.join(dir, `${prefix}-run${n}.jsonl`), "utf8"))); if (id) session = id; }
  return { session, n: runs.length ? runs[runs.length - 1] : 0 };
}

function codexAdapter(o, resume) {
  const exe = o.codexExe || process.env.CODEX_EXE || "codex";
  let session = null, n = 0;
  if (resume) ({ session, n } = savedSession(resume, "codex", (ev) => { const e = ev.find((x) => x.type === "thread.started"); return e && e.thread_id; }));
  if (resume && !session) throw new Error("no saved Codex session in " + rel(resume) + " (codex-run<n>.jsonl)");
  return {
    name: `codex ${o.model} ${o.effort || ""}`.trim(),
    async turn(dir, msg) {
      n++;
      const work = path.join(dir, "work"); fs.mkdirSync(work, { recursive: true });
      const last = path.join(dir, `codex-last${n}.txt`);
      const toml = (s) => JSON.stringify(s); // a TOML basic string is a JSON string for these values
      const args = ["exec", "--skip-git-repo-check", "--json", "-o", last,
        "-c", `model=${toml(o.model)}`,
        "-c", "mcp_servers.ostimvn.enabled=false",
        "-c", `mcp_servers.osvbench.command=${toml(fwd(process.execPath))}`,
        "-c", `mcp_servers.osvbench.args=[${proxyArgs(dir).map(toml).join(",")}]`,
        "-c", "mcp_servers.osvbench.default_tools_approval_mode=\"approve\"",
        "-c", "mcp_servers.osvbench.tool_timeout_sec=300"];
      if (o.effort) args.push("-c", `model_reasoning_effort=${toml(o.effort)}`);
      if (!session) args.push("-c", `developer_instructions=${toml(SYSTEM)}`);
      if (session) args.push("resume", session);
      args.push(msg);
      const r = await runCli(exe, args, { cwd: work, timeoutMs: o.timeoutMs });
      fs.writeFileSync(path.join(dir, `codex-run${n}.jsonl`), r.out);
      if (r.err) fs.writeFileSync(path.join(dir, `codex-err${n}.txt`), r.err);
      const ev = jsonLines(r.out);
      const started = ev.find((e) => e.type === "thread.started");
      if (started && !session) session = started.thread_id;
      const u = { tokens_in: 0, tokens_cached: 0, tokens_out: 0, cost_usd: null };
      for (const e of ev) if (e.type === "turn.completed" && e.usage) {
        u.tokens_in += e.usage.input_tokens || 0; u.tokens_cached += e.usage.cached_input_tokens || 0; u.tokens_out += e.usage.output_tokens || 0;
      }
      const failed = ev.find((e) => e.type === "turn.failed" || e.type === "error");
      const reply = fs.existsSync(last) ? fs.readFileSync(last, "utf8") : "";
      return { reply, usage: u, error: r.code ? `exit ${r.code}: ${(failed && JSON.stringify(failed)) || r.err.slice(-500)}` : null };
    },
  };
}

function opencodeAdapter(o, resume) {
  // OpenCode CLI (e.g. the OpenCode Go plan: --model opencode-go/deepseek-v4-pro). A private server per turn
  // (--standalone), its own config (OPENCODE_CONFIG): only the bench MCP server, the system note as instructions,
  // no shell, edits or web, so the model works through the Studio tools like the other adapters.
  const exe = o.opencodeExe || process.env.OPENCODE_EXE || "opencode";
  let session = null, n = 0;
  if (resume) ({ session, n } = savedSession(resume, "opencode", (ev) => { const e = ev.find((x) => x.sessionID); return e && e.sessionID; }));
  if (resume && !session) throw new Error("no saved OpenCode session in " + rel(resume) + " (opencode-run<n>.jsonl)");
  return {
    name: `opencode ${o.model}${o.effort ? "#" + o.effort : ""}`,
    async turn(dir, msg) {
      n++;
      const work = path.join(dir, "work"); fs.mkdirSync(work, { recursive: true });
      const note = path.join(dir, "opencode-system.md"), cfg = path.join(dir, "opencode.json");
      fs.writeFileSync(note, SYSTEM + "\n");
      writeJson(cfg, { $schema: "https://opencode.ai/config.json", instructions: [fwd(note)],
        permission: { edit: "deny", bash: "deny", webfetch: "deny", websearch: "deny" },
        mcp: { servers: { osvbench: { type: "local", command: [fwd(process.execPath), ...proxyArgs(dir)], timeout: 300000 } } } });
      const args = ["run", "--standalone", "--format", "json", "--auto", "-m", o.model + (o.effort ? "#" + o.effort : "")];
      if (session) args.push("-s", session);
      args.push(msg);
      const r = await runCli(exe, args, { cwd: work, timeoutMs: o.timeoutMs, env: { ...process.env, OPENCODE_CONFIG: cfg } });
      fs.writeFileSync(path.join(dir, `opencode-run${n}.jsonl`), r.out);
      if (r.err) fs.writeFileSync(path.join(dir, `opencode-err${n}.txt`), r.err);
      const ev = jsonLines(r.out);
      const sid = ev.find((e) => e.sessionID);
      if (sid && !session) session = sid.sessionID;
      const u = { tokens_in: 0, tokens_cached: 0, tokens_out: 0, cost_usd: 0, requests: 0 };
      for (const e of ev) if (e.type === "step_finish" && e.part && e.part.tokens) {
        const t = e.part.tokens, c = t.cache || {};
        u.tokens_in += (t.input || 0) + (c.read || 0) + (c.write || 0); u.tokens_cached += c.read || 0;
        u.tokens_out += (t.output || 0) + (t.reasoning || 0); u.cost_usd += Number(e.part.cost || 0); u.requests++;
      }
      const reply = ev.filter((e) => e.type === "text" && e.part && e.part.text).map((e) => e.part.text).pop() || "";
      const failed = ev.find((e) => e.type === "error");
      return { reply, usage: u, error: r.code || failed ? `exit ${r.code}: ${(failed && JSON.stringify(failed).slice(0, 500)) || r.err.slice(-500)}` : null };
    },
  };
}

function claudeAdapter(o, resume) {
  const exe = o.claudeExe || process.env.CLAUDE_EXE || "claude";
  let session = null, n = 0;
  if (resume) ({ session, n } = savedSession(resume, "claude", (ev) => { const e = ev.filter((x) => x.session_id).pop(); return e && e.session_id; }));
  if (resume && !session) throw new Error("no saved Claude Code session in " + rel(resume) + " (claude-run<n>.jsonl)");
  return {
    name: `claude ${o.model}`,
    async turn(dir, msg) {
      n++;
      const work = path.join(dir, "work"); fs.mkdirSync(work, { recursive: true });
      const cfg = path.join(dir, "mcp-config.json");
      writeJson(cfg, { mcpServers: { osvbench: { command: fwd(process.execPath), args: proxyArgs(dir) } } });
      const args = ["-p", msg, "--model", o.model, "--output-format", "stream-json", "--verbose",
        "--mcp-config", cfg, "--strict-mcp-config", "--append-system-prompt", SYSTEM, "--allowedTools", "mcp__osvbench",
        "--disallowedTools", "Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Agent", "Task"];
      if (session) args.push("--resume", session);
      const r = await runCli(exe, args, { cwd: work, timeoutMs: o.timeoutMs });
      fs.writeFileSync(path.join(dir, `claude-run${n}.jsonl`), r.out);
      if (r.err) fs.writeFileSync(path.join(dir, `claude-err${n}.txt`), r.err);
      const ev = jsonLines(r.out);
      const res = ev.filter((e) => e.type === "result").pop() || {};
      if (res.session_id) session = res.session_id;
      else { const init = ev.find((e) => e.session_id); if (init) session = init.session_id; }
      const us = res.usage || {};
      const u = { tokens_in: (us.input_tokens || 0) + (us.cache_creation_input_tokens || 0) + (us.cache_read_input_tokens || 0),
        tokens_cached: us.cache_read_input_tokens || 0, tokens_out: us.output_tokens || 0, cost_usd: res.total_cost_usd != null ? res.total_cost_usd : null };
      return { reply: res.result || "", usage: u, error: r.code || res.is_error ? `exit ${r.code}: ${(res.result || r.err).slice(-500)}` : null };
    },
  };
}

function openrouterAdapter(o, resume) {
  const T = require("../mcp-model-test.js");
  let S = null, tools = null, messages = null, spent = 0;
  if (resume) {
    const f = path.join(resume, "openrouter-messages.json");
    if (!fs.existsSync(f)) throw new Error("no saved chat in " + rel(f));
    messages = JSON.parse(fs.readFileSync(f, "utf8"));
  }
  return {
    name: `openrouter ${o.model}`,
    async turn(dir, msg) {
      const key = T.apiKey();
      if (!key) throw new Error("No OpenRouter key: set OPENROUTER_API_KEY or put it in ~/.config/ostimvn/openrouter.key");
      if (!S) {
        S = T.startServer(proxyArgs(dir));
        await S.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-bench", version: "1" } });
        S.notify("notifications/initialized");
        tools = (await S.rpc("tools/list")).result.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
        if (!messages) messages = [{ role: "system", content: SYSTEM }];
      }
      messages.push({ role: "user", content: msg });
      const u = { tokens_in: 0, tokens_cached: 0, tokens_out: 0, cost_usd: 0 };
      let calls = 0, reply = "", error = null;
      for (;;) {
        if (spent > o.budget) { error = `budget US$${o.budget} reached`; break; }
        if (calls >= o.maxCalls) { error = `${o.maxCalls} tool calls in one turn`; break; }
        let res;
        try { res = await T.chat(key, messages, tools, o.model, 8000, o.reasoning ? { reasoning: { enabled: o.reasoning !== "off" } } : null); } catch (e) { error = e.message; break; }
        const us = res.usage || {};
        const c = Number(us.cost || 0); spent += c; u.cost_usd += c;
        u.tokens_in += us.prompt_tokens || 0; u.tokens_out += us.completion_tokens || 0;
        u.tokens_cached += (us.prompt_tokens_details && us.prompt_tokens_details.cached_tokens) || 0;
        const m = res.choices[0].message;
        messages.push({ role: "assistant", content: m.content || "", tool_calls: m.tool_calls });
        if (m.content) reply = m.content;
        if (!m.tool_calls || !m.tool_calls.length) break;
        for (const tc of m.tool_calls) {
          calls++;
          let args = {}, text;
          try { args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch (e) { text = "the arguments are not valid JSON: " + e.message; }
          if (text === undefined) {
            const r = await S.rpc("tools/call", { name: tc.function.name, arguments: args });
            text = r.error ? r.error.message : r.result.content.map((x) => x.text).join("\n");
          }
          messages.push({ role: "tool", tool_call_id: tc.id, content: text });
        }
      }
      writeJson(path.join(dir, "openrouter-messages.json"), messages);
      return { reply, usage: u, error };
    },
    stop() { if (S) S.stop(); },
  };
}

// ------------------------------------------------------------------ the pack the model made
function readPack(dir) {
  const p = { dir, stories: {}, quests: null, files: [] };
  if (!dir || !fs.existsSync(dir)) return p;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { continue; }
    p.files.push(f);
    if (f === "quests.json") p.quests = j;
    else if (f !== "pack.json" && j && typeof j === "object") Object.assign(p.stories, j);
  }
  return p;
}

/** the scenario's pack in its own Studio folder: the one named in the messages, else the newest pack there */
function findPack(studio, pack) {
  const named = path.join(studio, pack);
  if (fs.existsSync(named)) return named;
  if (!fs.existsSync(studio)) return null;
  const packs = fs.readdirSync(studio).map((d) => path.join(studio, d)).filter((d) => fs.existsSync(path.join(d, "pack.json")))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return packs[0] || null;
}

function walk(o, fn, p = []) {
  if (Array.isArray(o)) o.forEach((v, i) => walk(v, fn, p.concat(i)));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { fn(k, v, p); walk(v, fn, p.concat(k)); }
}
const snake = (k) => k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
function scope(pack, where) {
  if (where === "stories") return [pack.stories];
  if (where === "quests") return [pack.quests || {}];
  if (where === "quests_or_requires") return [pack.quests || {}].concat(Object.values(pack.stories).map((s) => s.requires || {}));
  return [pack.stories, pack.quests || {}];
}
function keyCount(pack, c) {
  const re = c.value_re ? new RegExp(c.value_re, "i") : null;
  let n = 0;
  for (const o of scope(pack, c.where)) walk(o, (k, v) => { if ((k === c.key || k === snake(c.key)) && v !== null && v !== false && (!re || re.test(JSON.stringify(v)))) n++; });
  return n;
}
const furnOf = (s) => s && s.setup && s.setup.furniture && s.setup.furniture.type;
function thenList(pack) {
  const t = [];
  walk(pack.stories, (k, v) => { if (k === "then" && v && typeof v === "object" && v.story) t.push(v); });
  return t;
}
function creatureType(pack) {
  let type = null;
  walk(pack.stories, (k, v) => { if (k === "pairing" && typeof v !== "string") walk({ v }, (k2, v2) => { if (k2 === "type" && typeof v2 === "string" && !/^(npc|human)$/i.test(v2) && !type) type = v2; }); });
  return type;
}

/** each turn's tool calls (transcript.json's per-turn counts over calls.jsonl, in order) */
function callsByTurn(dir, calls) {
  const f = path.join(dir, "transcript.json");
  const turns = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).turns || [] : [];
  let i = 0;
  return turns.map((t) => { const c = calls.slice(i, i + (t.tool_calls || 0)); i += t.tool_calls || 0; return c; });
}
const textOf = (v) => typeof v === "string" ? v : v && typeof v === "object" ? String(Object.values(v)[0] || "") : "";
/** the player-facing texts of a pack: lines, choices, prompts, titles, journals, start lines and objectives */
function packTexts(pack) {
  const out = [];
  const keys = new Set(["text", "prompt", "title", "journal", "say", "reply", "refuse", "spell"]);
  walk([pack.stories, (pack.quests && pack.quests.quests) || {}], (k, v) => { if (keys.has(k) && (typeof v === "string" || (v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string")))) out.push(textOf(v)); });
  return out;
}
function choiceTexts(pack) {
  const out = [];
  for (const st of Object.values(pack.stories)) for (const b of Object.values(st.beats || {})) for (const c of (b && b.choices) || []) out.push(textOf(c.text));
  return out;
}

// ------------------------------------------------------------------ scoring
async function score(sc, dir, packDir, ctx) {
  const { callTool } = ctx;
  const call = async (name, args) => {
    const r = await callTool(name, args);
    const text = (r.content || []).map((c) => c.text).join("\n");
    let json = null; try { json = JSON.parse(text); } catch (e) { /* an ERROR text */ }
    return { error: !!r.isError, text, json };
  };
  const pack = readPack(packDir);
  const calls = readJsonl(path.join(dir, "calls.jsonl"));
  const mains = Object.keys(pack.stories).filter((id) => !pack.stories[id].versionOf);
  const s = { scenario: sc.id, pack: packDir ? rel(packDir) : null, stories: Object.keys(pack.stories).length, quests: pack.quests ? Object.keys(pack.quests.quests || {}).length : 0 };
  s.tool_calls = calls.length;
  s.tool_errors = calls.filter((c) => c.error).length;
  s.tools_used = [...new Set(calls.map((c) => c.tool))];
  s.errors_hit = calls.filter((c) => c.error).map((c) => `${c.tool}: ${String(c.reply).split("\n")[0].slice(0, 160)}`);
  s.built = calls.length > 0 && !!packDir && mains.length > 0;

  if (packDir) {
    const ch = await call("check", { pack: rel(packDir) });
    s.check = ch.json ? { ok: ch.json.ok, errors: ch.json.errors, warnings: ch.json.warnings,
      items: (ch.json.items || []).filter((i) => i.level === "error").slice(0, 10).map((i) => `${i.where}: ${i.msg}`) } : { ok: false, error: ch.text.slice(0, 300) };
  }

  // would_play: per pairing spec, does any main story play?
  s.would_play = [];
  for (const spec of sc.play || []) {
    const actors = (spec.actors || []).map((a) => a.type === "@creature" ? Object.assign({}, a, { type: creatureType(pack) || "wolf" }) : a);
    const res = { player_sex: spec.player_sex, actors: actors.map((a) => a.name || a.type).join(", "), plays: false, story: null, why: [] };
    for (const id of packDir ? mains : []) {
      // the hour: the spec's, else the story's own requires.hour (a night story checked at noon would never play)
      const rh = (pack.stories[id].requires || {}).hour;
      const hour = spec.hour != null ? spec.hour : Array.isArray(rh) && rh.length === 2 ? Number(rh[0]) : undefined;
      const w = await call("would_play", Object.assign({ pack: rel(packDir), story: id, player_sex: spec.player_sex, actors }, hour != null ? { hour } : {}));
      if (w.json && w.json.plays) { res.plays = true; res.story = id; res.version = w.json.version; break; }
      res.why.push(`${id}: ${w.json ? `${w.json.reason || ""} ${w.json.detail || ""}`.trim() : w.text.split("\n")[0]}`.slice(0, 200));
    }
    s.would_play.push(res);
  }

  // preview_quest: walk the quests (talk to whatever shows, else let an hour pass)
  if (pack.quests && sc.preview) s.preview = await walkQuests(pack, packDir, sc.preview, call);

  // the checklist
  const turnCalls = callsByTurn(dir, calls);
  const test = (c) => {
    switch (c.test) {
      case "story_count": return mains.length >= (c.min || 1);
      case "has_id": { const re = new RegExp(c.id_re, "i"); let hit = false; walk([pack.stories, pack.quests || {}], (k, v) => { if (typeof v === "string" && re.test(v)) hit = true; }); return hit; }
      case "quest": return Object.values((pack.quests && pack.quests.quests) || {}).some((q) => (q.stages || []).length >= (c.min_stages || 0) && (q.starts || []).length >= (c.min_starts || 0));
      case "key": return keyCount(pack, c) >= (c.min || 1);
      case "start": { // a quest start with this field (a dotted path, e.g. "when.hour"), optionally matching value_re
        const re = c.value_re ? new RegExp(c.value_re, "i") : null;
        const starts = [].concat(...Object.values((pack.quests && pack.quests.quests) || {}).map((q) => q.starts || []));
        return starts.some((st) => { const v = c.path.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), st); return v != null && v !== false && (!re || re.test(JSON.stringify(v))); });
      }
      case "count_items": { let n = 0; walk(pack.stories, (k, v) => { if (k === c.key && Array.isArray(v)) n += v.length; }); return n >= (c.min || 1); }
      case "any_of": return c.of.some(test);
      case "tool_used": return calls.some((x) => x.tool === c.tool && !x.error);
      case "text": { const re = new RegExp(c.re, "i"); let hit = false; for (const o of scope(pack, c.where)) walk(o, (k, v) => { if (typeof v === "string" && re.test(v)) hit = true; }); return hit; }
      case "place": { const re = new RegExp(c.ids_re, "i"); let hit = false; walk([pack.stories, pack.quests || {}], (k, v) => { if (k === "places" && Array.isArray(v) && v.some((x) => re.test(String(x)))) hit = true; }); return hit; }
      case "then_chain": { const t = thenList(pack); return c.furniture.every((f) => t.some((x) => x.furniture === f || furnOf(pack.stories[x.story]) === f)); }
      case "beat_key_on_furniture": return Object.values(pack.stories).some((st) => furnOf(st) === c.furniture && Object.values(st.beats || {}).some((b) => b && b[c.key] != null && b[c.key] !== false));
      case "pairing": { const re = new RegExp(c.re); return Object.values(pack.stories).some((st) => typeof st.pairing === "string" && re.test(st.pairing)); }
      case "creature_pairing": { const t = creatureType(pack); return !!t && (!c.type_re || new RegExp(c.type_re, "i").test(t)); }
      case "not": return !test(c.of);
      case "check_clean": return !!(s.check && s.check.errors === 0 && (c.max_warnings == null || s.check.warnings <= c.max_warnings));
      case "beat": { // a beat (story, beat) that has all of: scene, key (with value_re), a line matching say_re
        const st = pack.stories[c.story], b = st && st.beats && st.beats[c.beat];
        if (!b) return false;
        if (c.scene && b.scene !== c.scene) return false;
        if (c.key && (b[c.key] == null || b[c.key] === false || (c.value_re && !new RegExp(c.value_re, "i").test(JSON.stringify(b[c.key]))))) return false;
        if (c.say_re && !(b.say || []).some((l) => new RegExp(c.say_re, "i").test(textOf(l.text)))) return false;
        return true;
      }
      case "beat_count": return Object.values(pack.stories).reduce((n, st) => n + Object.keys(st.beats || {}).length, 0) >= c.min;
      case "text_lang": { // every player-facing text with a word in Latin letters also has letters of the language (re)
        const re = new RegExp(c.re, "i"), texts = packTexts(pack);
        return texts.length > 0 && texts.every((t) => { const plain = t.replace(/\{[^}]*\}/g, ""); return !/[a-z]{3,}/i.test(plain) || re.test(plain); });
      }
      case "choice_words": { const t = choiceTexts(pack); return t.length >= (c.min_choices || 1) && t.every((x) => x.trim().split(/\s+/).length <= c.max); }
      case "endings": { // a quest that can end two ways: 2+ completing stages, or a start with 2+ "endings"
        return Object.values((pack.quests && pack.quests.quests) || {}).some((q) => (q.stages || []).filter((x) => x.complete).length >= c.min ||
          (q.starts || []).some((st) => Object.keys(st.endings || {}).length >= c.min));
      }
      case "turn_tools": { // turn n (1-based): at least min (default 1) good calls of "any", and no call of "none"
        const tc = turnCalls[c.turn - 1] || [];
        return tc.filter((x) => !x.error && (c.any || []).includes(x.tool)).length >= (c.min || 1) && !tc.some((x) => (c.none || []).includes(x.tool));
      }
      case "npc_count": return Object.keys((pack.quests && pack.quests.npcs) || {}).length >= c.min;
      case "would_play": return !!(s.would_play[c.index] && s.would_play[c.index].plays);
      case "preview_complete": return !!(s.preview && s.preview.complete);
      case "preview_played": return !!(s.preview && s.preview.played > 0);
      default: throw new Error("unknown check test " + c.test);
    }
  };
  s.checklist = (sc.checks || []).map((c) => ({ id: c.id, desc: c.desc, pass: !!test(c) }));
  s.checklist_passed = s.checklist.filter((c) => c.pass).length;
  s.checklist_total = s.checklist.length;
  return s;
}

async function walkQuests(pack, packDir, pv, call) {
  const base = { pack: rel(packDir), player_sex: pv.player_sex || "M", hour: pv.hour == null ? 20 : pv.hour };
  if (pv.where) base.where = pv.where;
  if (pv.game) base.game = pv.game;
  if (pv.followers) base.followers = pv.followers;
  const talk = [], played = [];
  let idle = 0, last = null, out = { played: 0, complete: false };
  // no preview.where: stand where the next start not talked yet wants the player (its when.where)
  const startWhere = () => {
    for (const [qk, q] of Object.entries((pack.quests && pack.quests.quests) || {})) for (const st of q.starts || []) {
      const w = st && st.when && st.when.where;
      if (!w || played.includes(qk + "/" + st.id)) continue;
      const places = Array.isArray(w.places) ? w.places : w.places ? [w.places] : [];
      const out = {};
      if (places.length) out.place = places[0];
      if (typeof w.indoors === "boolean") out.indoors = w.indoors;
      if (Object.keys(out).length) return out;
    }
    return null;
  };
  for (let i = 0; i < 300; i++) {
    const wh = pv.where ? null : startWhere();
    const r = await call("preview_quest", Object.assign({}, base, wh ? { where: wh } : {}, { talk }));
    if (!r.json) { out.error = r.text.split("\n").slice(0, 2).join(" ").slice(0, 300); break; }
    const steps = r.json.steps || [];
    const withLines = steps.filter((x) => x.lines).pop();
    const withJournal = steps.filter((x) => x.journal).pop();
    out.journal = withJournal ? withJournal.journal.map((q) => ({ quest: q.quest, stage: q.stage, completed: q.completed })) : [];
    const maxStage = (k) => Math.max.apply(null, ((pack.quests.quests[k] || {}).stages || []).map((x) => x.stage).concat([0]));
    out.complete = out.journal.length > 0 && out.journal.some((q) => q.completed || (q.stage >= maxStage(q.quest) && maxStage(q.quest) > 0));
    if (out.complete) break;
    const shown = ((withLines && withLines.lines) || []).filter((l) => l.shown);
    // a start not talked yet first; the same start twice in a row only after time passed
    const pick = shown.find((l) => !played.includes(l.quest + "/" + l.start)) || shown.find((l) => l.quest + "/" + l.start !== last);
    if (pick) { talk.push({ quest: pick.quest, start: pick.start }); played.push(pick.quest + "/" + pick.start); last = pick.quest + "/" + pick.start; idle = 0; }
    else { talk.push({ wait: 1 }); last = null; if (++idle > 96) break; } // an hour at a time, so short windows (21-0) are hit
  }
  out.played = played.length;
  out.talks = played;
  return out;
}

// ------------------------------------------------------------------ provider blocks
// a turn the provider's content filter refused (OpenCode's provider.content-filter, "Provider blocked the response",
// OpenRouter's moderation errors): not the model's writing, so the run says "blocked" instead of scoring it as a failure
const BLOCKED = /content[-_ ]?filter|provider blocked the response|moderation|content[-_ ]policy/i;
const isBlocked = (t) => !!(t && (t.blocked || (t.error && BLOCKED.test(String(t.error)))));

// ------------------------------------------------------------------ judge input
function judgeInput(sc, dir, packDir, s, transcript) {
  const pack = readPack(packDir);
  const calls = readJsonl(path.join(dir, "calls.jsonl"));
  const L = [];
  L.push(`# Judge input: ${sc.id} (${s.model || ""})`, "",
    `Grade with the rubric in ${rel(RUBRIC)}. Answer with its JSON only.`, "",
    `Scenario: ${sc.title}`, `Features it asks for: ${sc.features.join(", ")}`, "");
  if (sc.notes) L.push(`Notes for the judge: ${sc.notes}`, "");
  L.push("## Conversation", "");
  for (const t of transcript) {
    L.push(`**User:** ${t.user}`, "", `**Model:** ${(t.reply || "(no reply)").trim()}`, "");
    if (isBlocked(t)) L.push(`(turn blocked by the provider's content filter, not the model's writing: grade what was built before it, and say the run was provider-blocked: ${String(t.error).slice(0, 300)})`, "");
    else if (t.error) L.push(`(turn error: ${t.error})`, "");
  }
  L.push("## Tool calls", "", "| # | tool | result |", "|---|---|---|");
  calls.forEach((c, i) => L.push(`| ${i + 1} | ${c.tool} | ${c.error ? "ERROR " + String(c.reply).split("\n")[0].replace(/\|/g, "/").slice(0, 200) : "ok"} |`));
  L.push("", "## Automatic score", "", "```json", JSON.stringify(Object.assign({}, s, { errors_hit: undefined }), null, 1), "```", "");
  L.push("## The pack", "");
  for (const f of pack.files) L.push(`### ${f}`, "", "```json", fs.readFileSync(path.join(packDir, f), "utf8").trim(), "```", "");
  if (!pack.files.length) L.push("(no pack was made)");
  fs.writeFileSync(path.join(dir, "judge-input.md"), L.join("\n") + "\n");
}

// ------------------------------------------------------------------ the run
function summaryMd(run, rows) {
  const L = [`# MCP bench: ${run.name}`, "", `Adapter ${run.adapter}, model ${run.model}${run.effort ? ", effort " + run.effort : ""}, data ${run.data}, index ${run.index}, ${run.date}.`, "",
    "| scenario | built | blocked | check E/W | checklist | would_play | preview | tool calls (errors) | model requests | tokens in (cached) / out | cost US$ | min |", "|---|---|---|---|---|---|---|---|---|---|---|---|"];
  let cost = 0, costKnown = true;
  for (const r of rows) {
    const s = r.score || {};
    const wp = (s.would_play || []).map((w) => (w.plays ? "yes" : "no") + " " + w.player_sex).join(", ") || "-";
    const pv = s.preview ? (s.preview.complete ? "complete" : `played ${s.preview.played}`) : "-";
    const ce = s.check ? `${s.check.errors != null ? s.check.errors : "?"}/${s.check.warnings != null ? s.check.warnings : "?"}` : "-";
    if (r.usage.cost_usd == null) costKnown = false; else cost += r.usage.cost_usd;
    L.push(`| ${r.scenario} | ${s.built ? "yes" : "no"} | ${r.blocked ? `${r.blocked}/${r.turns} turns` : "-"} | ${ce} | ${s.checklist_passed || 0}/${s.checklist_total || 0} | ${wp} | ${pv} | ${s.tool_calls || 0} (${s.tool_errors || 0}) | ${r.usage.requests || "-"} | ${r.usage.tokens_in} (${r.usage.tokens_cached || 0}) / ${r.usage.tokens_out} | ${r.usage.cost_usd == null ? "-" : r.usage.cost_usd.toFixed(4)} | ${(r.ms / 60000).toFixed(1)} |`);
  }
  L.push("", `Total cost: ${costKnown ? "US$" + cost.toFixed(4) : "not reported by the adapter (tokens above)"}.`, "");
  const blocked = rows.filter((r) => r.blocked);
  if (blocked.length) L.push(`Provider-blocked: ${blocked.map((r) => `${r.scenario} (${r.blocked} of ${r.turns} turns)`).join(", ")}. The provider's content filter refused the response: these are not model failures. Leave them out of the model's scores and rerun them with another provider.`, "");
  for (const r of rows) {
    const s = r.score || {};
    if (r.blocked) { L.push(`- **${r.scenario}**: provider-blocked; the checklist below is not the model's result`); }
    const failed = (s.checklist || []).filter((c) => !c.pass).map((c) => c.id);
    if (failed.length || (s.errors_hit || []).length) L.push(`- **${r.scenario}**: missing ${failed.join(", ") || "nothing"}${(s.errors_hit || []).length ? `; tool errors: ${s.errors_hit.slice(0, 5).join(" / ")}` : ""}`);
  }
  return L.join("\n") + "\n";
}

async function scoreRun(runDir, run) {
  const env = JSON.parse(fs.readFileSync(path.join(runDir, "env.json"), "utf8"));
  Object.assign(process.env, env);
  const { callTool } = require("../studio-mcp/server.js");
  const rows = [];
  for (const sc of SCEN) {
    const dir = path.join(runDir, sc.id);
    if (!fs.existsSync(path.join(dir, "transcript.json"))) continue;
    process.env.OSV_STUDIO_DIR = rel(path.join(dir, "studio"));
    const t = JSON.parse(fs.readFileSync(path.join(dir, "transcript.json"), "utf8"));
    const packDir = t.pack_dir ? path.join(ROOT, t.pack_dir) : null;
    const s = await score(sc, dir, packDir, { callTool });
    s.model = run.model;
    writeJson(path.join(dir, "score.json"), s);
    judgeInput(sc, dir, packDir, s, t.turns);
    const nb = t.turns.filter(isBlocked).length;
    if (nb) s.provider_blocked = nb;
    rows.push({ scenario: sc.id, score: s, usage: t.usage, ms: t.ms, turns: t.turns.length, blocked: nb || undefined });
  }
  writeJson(path.join(runDir, "results.json"), { run, results: rows });
  fs.writeFileSync(path.join(runDir, "results.md"), summaryMd(run, rows));
  return rows;
}

async function main() {
  if (flag("--list")) { for (const s of SCEN) console.log(`${s.id.padEnd(22)} ${s.set ? "[" + s.set + "] " : ""}${s.title}`); return; }
  if (flag("--score")) {
    const runDir = path.resolve(opt("--score"));
    const run = JSON.parse(fs.readFileSync(path.join(runDir, "run.json"), "utf8"));
    await scoreRun(runDir, run);
    process.stdout.write(fs.readFileSync(path.join(runDir, "results.md"), "utf8"));
    return;
  }
  if (flag("--follow-up")) return followUp();
  const adapterName = opt("--adapter");
  const model = opt("--model");
  if (!adapterName || !model) { console.error("usage: bench.js --adapter codex|claude|openrouter --model <id> [--effort low] (--scenario a,b | --all); --list; --score <run dir>"); process.exit(2); }
  const ids = flag("--all") ? SCEN.map((s) => s.id) : opt("--set") ? SCEN.filter((s) => s.set === opt("--set")).map((s) => s.id) : (opt("--scenario", "") || "").split(",").filter(Boolean);
  const unknown = ids.filter((i) => !SCEN.some((s) => s.id === i));
  if (!ids.length || unknown.length) { console.error(unknown.length ? "unknown scenario: " + unknown.join(", ") : opt("--set") ? "no scenario in set " + opt("--set") : "name --scenario <id>, --set <name> or --all (--list shows them)"); process.exit(2); }
  const needReal = ids.filter((i) => SCEN.find((s) => s.id === i).data === "real");
  if (needReal.length && opt("--data") === "mock") { console.error("these scenarios need the real scenes (--data real): " + needReal.join(", ")); process.exit(2); }
  const o = { model, effort: opt("--effort"), budget: Number(opt("--budget", "0.25")), reasoning: opt("--reasoning"), maxCalls: Number(opt("--max-calls", "60")),
    timeoutMs: Number(opt("--timeout", "30")) * 60000, codexExe: opt("--codex-exe"), claudeExe: opt("--claude-exe"), opencodeExe: opt("--opencode-exe") };
  const date = new Date();
  const stamp = date.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const run = { name: opt("--run", `${stamp}-${adapterName}-${model.replace(/[^\w.-]+/g, "_")}${o.effort ? "-" + o.effort : ""}`), adapter: adapterName, model, effort: o.effort || null,
    data: opt("--data", needReal.length ? "real" : "mock"), index: opt("--index", "real"), date: date.toISOString(), scenarios: ids,
    reasoning: o.reasoning || null, budget: o.budget, max_calls: o.maxCalls };
  const runDir = path.join(OUT, run.name);
  fs.mkdirSync(runDir, { recursive: true });
  const env = serverEnv(run.data, run.index);
  writeJson(path.join(runDir, "env.json"), env);
  writeJson(path.join(runDir, "run.json"), run);

  for (const id of ids) {
    const sc = SCEN.find((s) => s.id === id);
    const dir = path.join(runDir, sc.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    // its own Studio: the packs the model makes go to <run>/<scenario>/studio/, and list_packs shows only those
    const studio = path.join(dir, "studio");
    writeJson(path.join(dir, "env.json"), Object.assign({}, env, { OSV_STUDIO_DIR: rel(studio) }));
    const pack = `bench-${sc.id}`;
    // a scenario that starts from an existing pack: its fixture is copied in as the pack before the first turn
    if (sc.seed) fs.cpSync(path.join(BENCH, sc.seed), path.join(studio, pack), { recursive: true });
    const adapter = adapterName === "codex" ? codexAdapter(o) : adapterName === "claude" ? claudeAdapter(o) : adapterName === "openrouter" ? openrouterAdapter(o) : adapterName === "opencode" ? opencodeAdapter(o) : null;
    if (!adapter) { console.error("unknown adapter " + adapterName); process.exit(2); }
    const t0 = Date.now();
    const turns = [], usage = { tokens_in: 0, tokens_cached: 0, tokens_out: 0, cost_usd: adapterName === "codex" ? null : 0 };
    console.log(`\n== ${sc.id} (${adapter.name}), pack ${pack}`);
    try {
      for (const raw of sc.messages) {
        const msg = raw.replace(/\{pack\}/g, pack);
        const before = readJsonl(path.join(dir, "calls.jsonl")).length;
        const r = await adapter.turn(dir, msg);
        const callsNow = readJsonl(path.join(dir, "calls.jsonl")).length - before;
        turns.push({ user: msg, reply: r.reply, tool_calls: callsNow, usage: r.usage, error: r.error, blocked: isBlocked(r) || undefined });
        for (const k of ["tokens_in", "tokens_cached", "tokens_out", "requests"]) usage[k] = (usage[k] || 0) + (r.usage[k] || 0);
        if (usage.cost_usd != null) usage.cost_usd = r.usage.cost_usd == null ? null : usage.cost_usd + r.usage.cost_usd;
        console.log(`  turn ${turns.length}: ${callsNow} tool calls${isBlocked(r) ? ", BLOCKED by the provider's content filter" : r.error ? ", ERROR " + r.error.slice(0, 200) : ""}\n    > ${(r.reply || "").replace(/\s+/g, " ").slice(0, 300)}`);
        if (r.error && /budget/.test(r.error)) break;
      }
    } finally { if (adapter.stop) adapter.stop(); }
    const packDir = findPack(studio, pack);
    writeJson(path.join(dir, "transcript.json"), { scenario: sc.id, adapter: adapter.name, pack, pack_dir: packDir ? rel(packDir) : null, ms: Date.now() - t0, usage, turns });
  }
  const rows = await scoreRun(runDir, run);
  process.stdout.write("\n" + fs.readFileSync(path.join(runDir, "results.md"), "utf8"));
  console.log(`\nrun folder: ${rel(runDir)} (judge input: <scenario>/judge-input.md)`);
  return rows;
}

/** --follow-up <run>/<scenario> "message": one more user turn on a finished scenario, then the run scored again */
async function followUp() {
  const i = argv.indexOf("--follow-up"), target = argv[i + 1], msg = argv[i + 2];
  if (!target || !msg || msg.startsWith("--")) { console.error('usage: bench.js --follow-up <run>/<scenario> "message"'); process.exit(2); }
  const dir = [path.resolve(target), path.join(OUT, target)].find((d) => fs.existsSync(path.join(d, "transcript.json")));
  if (!dir) { console.error(`no finished scenario at ${target} (a folder under out/mcp-bench/ with transcript.json)`); process.exit(2); }
  if (path.relative(ROOT, dir).startsWith("..")) { console.error("the run must be inside this repo (its Studio folder is repo-relative): copy it under out/mcp-bench/ first"); process.exit(2); }
  const runDir = path.dirname(dir), run = JSON.parse(fs.readFileSync(path.join(runDir, "run.json"), "utf8"));
  const t = JSON.parse(fs.readFileSync(path.join(dir, "transcript.json"), "utf8"));
  const o = { model: run.model, effort: run.effort || undefined, budget: Number(opt("--budget", run.budget != null ? run.budget : "0.25")), reasoning: opt("--reasoning", run.reasoning || undefined),
    maxCalls: Number(opt("--max-calls", run.max_calls || "60")), timeoutMs: Number(opt("--timeout", "30")) * 60000, codexExe: opt("--codex-exe"), claudeExe: opt("--claude-exe"), opencodeExe: opt("--opencode-exe") };
  const make = { codex: codexAdapter, claude: claudeAdapter, openrouter: openrouterAdapter, opencode: opencodeAdapter }[run.adapter];
  if (!make) { console.error("unknown adapter " + run.adapter); process.exit(2); }
  const adapter = make(o, dir);
  const t0 = Date.now(), before = readJsonl(path.join(dir, "calls.jsonl")).length;
  console.log(`\n== ${t.scenario} (${adapter.name}): follow-up turn ${t.turns.length + 1}`);
  let r;
  try { r = await adapter.turn(dir, msg); } finally { if (adapter.stop) adapter.stop(); }
  const callsNow = readJsonl(path.join(dir, "calls.jsonl")).length - before;
  t.turns.push({ user: msg, reply: r.reply, tool_calls: callsNow, usage: r.usage, error: r.error, blocked: isBlocked(r) || undefined, follow_up: true });
  for (const k of ["tokens_in", "tokens_cached", "tokens_out", "requests"]) t.usage[k] = (t.usage[k] || 0) + (r.usage[k] || 0);
  if (t.usage.cost_usd != null) t.usage.cost_usd = r.usage.cost_usd == null ? null : t.usage.cost_usd + r.usage.cost_usd;
  t.ms = (t.ms || 0) + (Date.now() - t0);
  // a pack made only now
  if (!t.pack_dir) { const p = findPack(path.join(dir, "studio"), t.pack); if (p) t.pack_dir = rel(p); }
  writeJson(path.join(dir, "transcript.json"), t);
  console.log(`  ${callsNow} tool calls${r.error ? ", ERROR " + r.error.slice(0, 200) : ""}\n    > ${(r.reply || "").replace(/\s+/g, " ").slice(0, 300)}`);
  await scoreRun(runDir, run);
  process.stdout.write("\n" + fs.readFileSync(path.join(runDir, "results.md"), "utf8"));
  console.log(`\nscenario folder: ${rel(dir)} (judge input: judge-input.md)`);
}

if (require.main === module) main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
module.exports = { score, readPack, walkQuests, codexAdapter, claudeAdapter, openrouterAdapter, isBlocked, summaryMd };
