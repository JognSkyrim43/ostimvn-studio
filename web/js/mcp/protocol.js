// The MCP protocol of the OStim VN Studio tools (JSON-RPC 2.0): initialize, tools, resources, prompts. Shared by the
// Node server over stdio (tools/studio-mcp/server.js) and the Studio page, which answers the calls the app's HTTP
// endpoint (/mcp) passes on to it (js/mcp/bridge.js). docs/mcp.md.
// makeProtocol({ TOOLS, UserError, readResource(uri) -> text | null (may be a promise), log }) ->
//   { handle(msg) -> response | null (a promise), callTool(name, args), manifest() }
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OsvMcpProtocol = factory();
})(typeof self !== "undefined" ? self : this, function () {
"use strict";

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INFO = { name: "osv-studio", title: "OStim VN Studio", version: "1.0.0" };
const INSTRUCTIONS = "Write OStim VN stories (visual-novel dialogue over OStim scenes). Start with the guide tool: it has the workflow, every feature with an example, and a checklist. " +
  "Workflow: plan the beats; find a scene per beat with find_scenes (filters, tags, descriptions) and next_scenes (OStim's smooth moves); build with new_story, add_beat, add_line and set_choice (never hand-write the whole JSON); " +
  "consider the extras (clothes, emotions, furniture and chains, versions, creatures, quest starts); finish with check, then would_play. " +
  "Write every text in the pack's main language (list_packs shows it). Replies often end with a next_step, and every error says how to fix it.";

const RESOURCES = [
  { uri: "osv://guide", name: "guide", title: "Writing guide", description: "the steps, the rules, a worked session and an example story", mimeType: "text/markdown" },
  { uri: "osv://schema", name: "script-schema", title: "Script pack JSON schema", description: "spec/script.schema.json", mimeType: "application/schema+json" },
  { uri: "osv://example", name: "example", title: "Example story", description: "a finished story as JSON", mimeType: "text/markdown" },
];
const PROMPTS = [{ name: "write-story", title: "Write a story", description: "Write a new OStim VN story with the tools, step by step",
  arguments: [{ name: "idea", description: "what happens, in a sentence or two", required: true }, { name: "characters", description: 'who is in it, e.g. "the player and Lydia"', required: false }, { name: "pack", description: "the pack to write into", required: false }] }];
function getPrompt(name, args) {
  if (name !== "write-story") return null;
  const t = `Write an OStim VN story: ${args.idea || "(no idea given)"}. Characters: ${args.characters || "the player and any partner"}. Pack: ${args.pack || "my-stories"}.\n` +
    "1. Call guide. 2. Plan the beats: per beat, what the bodies do and who says what. 3. list_characters for named characters. " +
    "4. For each beat, find_scenes (pairing, furniture, text, tags, intent) or next_scenes from the previous beat's scene; scene_info for the whole description. " +
    "5. new_story, then add_beat / add_line / set_choice. 6. Go over guide {\"topic\": \"features\"} and use what fits (clothes, emotions, furniture, chains, versions, quest starts). " +
    "7. check, and fix every error. 8. would_play for the actors. guide {\"topic\": \"checklist\"} has ideas for a last pass.\n" +
    "Keep lines short.";
  return { description: "Write a story", messages: [{ role: "user", content: { type: "text", text: t } }] };
}

/** a quick check of the arguments against a tool's schema: unknown names, wrong basic types */
function argErrors(t, args) {
  const props = t.inputSchema.properties, out = [];
  for (const k of Object.keys(args)) if (!props[k]) out.push(`unknown argument '${k}' (arguments: ${Object.keys(props).join(", ") || "none"})`);
  for (const k of t.inputSchema.required) if (args[k] === undefined || args[k] === null || args[k] === "") out.push(`'${k}' is missing`);
  for (const [k, v] of Object.entries(args)) {
    const p = props[k]; if (!p || !p.type || v == null) continue;
    const ok = p.type === "integer" ? Number.isInteger(v) : p.type === "number" ? typeof v === "number" : p.type === "array" ? Array.isArray(v) : p.type === "object" ? typeof v === "object" && !Array.isArray(v) : typeof v === p.type;
    if (!ok) out.push(`'${k}' must be ${p.type === "array" ? "a list" : p.type === "object" ? "an object" : "a " + p.type}, not ${JSON.stringify(v).slice(0, 40)}`);
  }
  return out;
}

function makeProtocol(o) {
  const { TOOLS, UserError } = o;
  const log = o.log || (() => {});
  const readResource = o.readResource || (() => null);

  function errorText(e) {
    if (e instanceof UserError) return `ERROR: ${e.message}` + (e.fix ? `\nFIX: ${e.fix}` : "") + (e.example ? `\nEXAMPLE: ${JSON.stringify(e.example)}` : "");
    return `ERROR: the server hit a bug: ${e && e.message}\n(${String(e && e.stack || "").split("\n").slice(1, 3).join(" ").trim()})\nFIX: try the call again with simpler arguments, or tell the user.`;
  }

  // the calls run one at a time, in the order they came: an edit reads the story, changes it and writes it back, so two
  // edits at once (an AI app's parallel calls) would each start from the same story and the later write would drop
  // the earlier one; a read waits for the edits before it, so every tool sees the same, current state
  let chain = Promise.resolve();
  function callTool(name, args) {
    const r = chain.then(() => callTool1(name, args));
    chain = r.catch(() => {});
    return r;
  }

  async function callTool1(name, args) {
    const t = TOOLS.find((x) => x.name === name);
    if (!t) return { content: [{ type: "text", text: `ERROR: no tool '${name}'.\nFIX: use one of: ${TOOLS.map((x) => x.name).join(", ")}` }], isError: true };
    args = args && typeof args === "object" ? args : {};
    // a JSON object sent as a string (weak models do this): take it
    for (const [k, v] of Object.entries(args)) {
      const p = t.inputSchema.properties[k];
      if (p && (p.type === "object" || p.type === "array") && typeof v === "string" && /^\s*[[{]/.test(v)) { try { args[k] = JSON.parse(v); } catch (e) { /* reported below */ } }
    }
    const bad = argErrors(t, args);
    if (bad.length) {
      const m = /Example: (\{.*\})/.exec(t.description);
      return { content: [{ type: "text", text: `ERROR: ${bad.join("; ")}\nFIX: call ${name} with the arguments its schema lists.` + (m ? `\nEXAMPLE: ${m[1]}` : "") }], isError: true };
    }
    const extra = [];
    try {
      const context = o.beforeTool && await o.beforeTool();
      if (context?.source) extra.push({ type: "text", text: `Source: ${context.source}` });
      if (context?.warning) extra.push({ type: "text", text: context.warning });
      const r = await t.handler(args);
      return { content: [{ type: "text", text: r.text }, ...extra] };
    } catch (e) {
      if (!(e instanceof UserError)) log("tool", name, "failed:", e && e.stack);
      return { content: [{ type: "text", text: errorText(e) }, ...extra], isError: true };
    }
  }

  const toolList = () => TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  const initResult = (want) => ({ protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: INFO, instructions: INSTRUCTIONS });

  /** one JSON-RPC message -> its response object, or null for a notification */
  async function handle(msg) {
    const { id, method, params } = msg || {};
    const reply = (result) => (id !== undefined ? { jsonrpc: "2.0", id, result } : null);
    const fail = (code, message) => (id !== undefined ? { jsonrpc: "2.0", id, error: { code, message } } : null);
    if (!msg || msg.jsonrpc !== "2.0" || typeof method !== "string") { if (id !== undefined && method === undefined) return null; return fail(-32600, "invalid request"); }
    switch (method) {
      case "initialize": return reply(initResult(params && params.protocolVersion));
      case "notifications/initialized": case "notifications/cancelled": return null;
      case "ping": return reply({});
      case "tools/list": return reply({ tools: toolList() });
      case "tools/call": return reply(await callTool(params && params.name, params && params.arguments));
      case "resources/list": return reply({ resources: RESOURCES });
      case "resources/templates/list": return reply({ resourceTemplates: [] });
      case "resources/read": {
        const text = await readResource(params && params.uri);
        if (text == null) return fail(-32002, `no resource ${params && params.uri}; resources: ${RESOURCES.map((r) => r.uri).join(", ")}`);
        return reply({ contents: [{ uri: params.uri, mimeType: RESOURCES.find((r) => r.uri === params.uri).mimeType, text }] });
      }
      case "prompts/list": return reply({ prompts: PROMPTS });
      case "prompts/get": { const p = getPrompt(params && params.name, (params && params.arguments) || {}); return p ? reply(p) : fail(-32602, "no prompt " + (params && params.name)); }
      default: if (method.startsWith("notifications/")) return null; return fail(-32601, `method not found: ${method}`);
    }
  }

  /** what a server answers without the tools at hand (the app's /mcp while no Studio page is open): js/mcp/manifest.json */
  const manifest = () => ({ serverInfo: INFO, versions: VERSIONS, instructions: INSTRUCTIONS, tools: toolList(), resources: RESOURCES, prompts: PROMPTS });

  return { handle, callTool, manifest, errorText };
}

return { makeProtocol, VERSIONS, INFO, INSTRUCTIONS };
});
