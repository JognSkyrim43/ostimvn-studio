/* "Connect your AI": the ready-made settings for OpenCode, Claude Desktop, Claude Code, Cursor and any other MCP app.
   The link is plain MCP: the Studio's local address (/mcp, streamable HTTP), or for apps that only start a command,
   OStimVNStudio.exe --mcp (the desktop app). window.OsvConnect.render() -> element; open() shows it in a window. */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  const url = () => location.origin + "/mcp";
  const exe = () => (window.Store && Store.app && Store.app.exe) || "";
  const psPath = (path) => path.replace(/[`"$]/g, (c) => "`" + c);
  const json = (v) => JSON.stringify(v, null, 2);

  function copyBtn(get) {
    const b = h("button", { text: "Copy" });
    b.onclick = async () => {
      const t = get();
      try { await navigator.clipboard.writeText(t); }
      catch (e) { const ta = h("textarea", { value: t }); document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
      b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1400);
    };
    return b;
  }
  const code = (text) => h("div", { class: "cn-code" }, h("pre", { text }), copyBtn(() => text));
  const p = (t) => h("p", {}, t);
  const dim = (t) => h("p", { class: "dim" }, t);
  // the desktop app opens http(s) links in the system browser when the page navigates to them; a browser tab opens
  // a new tab, so the Studio stays where it is
  const link = (href, text) => h("a", Object.assign({ href, text, rel: "noopener" }, window.Store && Store.app ? {} : { target: "_blank" }));
  const get = (href, text) => h("p", { class: "cn-get" }, "Don't have it? ", link(href, text));

  const CLIENTS = [
    { id: "opencode", name: "OpenCode", tag: "recommended", body() {
      const e = exe();
      const remote = { $schema: "https://opencode.ai/config.json", mcp: { ostimvn: { type: "remote", url: url(), enabled: true, oauth: false } } };
      const local = { $schema: "https://opencode.ai/config.json", mcp: { ostimvn: { type: "local", command: [e || "<folder>/OStimVNStudio.exe", "--mcp"], enabled: true } } };
      return [
        get("https://opencode.ai/download", "Get OpenCode"),
        p("Put this in opencode.json in the folder you start OpenCode in (or in ~/.config/opencode/opencode.json for every folder), then start OpenCode there:"),
        code(json(remote)),
        e ? dim("Or let OpenCode start the link itself (it passes the calls on to this window):") : null,
        e ? code(json(local)) : null,
        dim("Models: Claude Opus 5.5 writes; content filters differ per provider, so if a model refuses a scene you asked for, try another. Add an Anthropic, xAI or OpenRouter key with /connect, then pick the model with /models."),
      ];
    } },
    { id: "claude-desktop", name: "Claude Desktop", body() {
      const e = exe();
      const cfg = { mcpServers: { ostimvn: e ? { command: e, args: ["--mcp"] } : { command: "npx", args: ["-y", "mcp-remote", url()] } } };
      return [
        get("https://claude.ai/download", "Get Claude Desktop"),
        p("In Claude Desktop: Settings > Developer > Edit Config. Add this to claude_desktop_config.json, save, and restart Claude Desktop:"),
        code(json(cfg)),
        e ? null : h("p", { class: "dim" }, "This needs Node.js: ", link("https://nodejs.org/en/download", "get Node.js"), ". The Studio app needs nothing else."),
      ];
    } },
    { id: "claude-code", name: "Claude Code", body() {
      return [
        get("https://docs.claude.com/en/docs/claude-code/setup", "Install Claude Code"),
        p("Run this once in a terminal:"),
        code(`claude mcp add --scope user --transport http ostimvn ${url()}`),
        dim("Then start claude in any folder and ask for your story. /mcp shows the link."),
      ];
    } },
    { id: "cursor", name: "Cursor", body() {
      return [
        get("https://cursor.com/downloads", "Get Cursor"),
        p("Cursor Settings > MCP > Add new MCP server, or put this in ~/.cursor/mcp.json:"),
        code(json({ mcpServers: { ostimvn: { url: url() } } })),
      ];
    } },
    { id: "other", name: "Other", body() {
      const e = exe();
      return [
        p("Any app that speaks MCP works. The address (streamable HTTP):"),
        code(url()),
        e ? p("Or use this stdio command in PowerShell:") : null,
        e ? code(`& "${psPath(e)}" --mcp`) : dim("Apps that can only start a command: use the desktop app's OStimVNStudio.exe --mcp."),
        dim("The Studio must stay open while the AI works: its changes show up here as it makes them."),
      ];
    } },
  ];

  function render(opts) {
    opts = opts || {};
    let cur = opts.client || (window.Prefs && Prefs.get("aiClient")) || "opencode";
    const body = h("div", { class: "cn-body" });
    const tabs = h("div", { class: "cn-tabs", role: "tablist" });
    const status = h("p", { class: "ai-status" });
    const show = () => {
      U().clear(tabs); U().clear(body);
      for (const c of CLIENTS) tabs.append(h("button", { role: "tab", "aria-selected": String(c.id === cur), class: c.id === cur ? "on" : "", "data-client": c.id,
        onclick: () => {
          cur = c.id;
          if (window.Prefs) Prefs.set({ aiClient: cur });
          show();
          tabs.querySelector('[aria-selected="true"]').focus();
        } }, c.name, c.tag ? h("span", { class: "cn-tag", text: c.tag }) : null));
      body.append(...CLIENTS.find((c) => c.id === cur).body().filter(Boolean));
    };
    const upd = () => { if (!window.OsvMcpBridge) return; const w = OsvMcpBridge.words(); status.className = "ai-status " + w.cls; status.textContent = w.text + (w.cls === "on" ? "." : ": the dot turns green when your AI makes its first call."); };
    show(); upd();
    // the guide redraws its card often: a status line no longer on the page stops listening
    if (window.OsvMcpBridge) { const off = OsvMcpBridge.onStatus(() => { if (status.isConnected) upd(); else off(); }); }
    // which model: said where the AI app is picked
    const note = h("p", { class: "cn-note" }, link("https://github.com/JognSkyrim43/ostimvn-studio/blob/main/docs/make-a-mod-with-an-agent.md", "Make a story mod with an AI agent"));
    return h("div", { class: "cn" }, note, tabs, body, status);
  }

  function open(opts) {
    const d = U().dialog("Connect your AI", render(opts), [h("span", { class: "grow" }), h("button", { class: "primary", text: "Done", onclick: () => d.close() })]);
    d.box.classList.add("md-connect");
    return d;
  }

  window.OsvConnect = { render, open, url };
})();
