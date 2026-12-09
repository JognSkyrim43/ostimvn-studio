/* The live MCP link: the app's /mcp endpoint (app/src-tauri/src/mcp.rs, also in a browser on tools/ui-serve.ps1) passes each
   call of your AI app to this page, which runs it with the same tool code as tools/studio-mcp (js/mcp/tools.js)
   against the mod open here (js/mcp/host.js) and sends the answer back. Each AI edit is one undo step
   ("AI: added the scene step 'talk'"), is highlighted, and shows in the AI panel's activity list; Follow AI moves the
   view to what it changed. window.OsvMcpBridge.init(Store); status(); openPack(dir); panel(open). */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  let Store, D, P, feed = [], st = { client: null, calls: 0, page: true }, panelEl = null, listEl = null, statusEl = null, running = false;
  const listeners = [];

  // the tools that change a mod (the rest only read)
  const WRITES = new Set(["new_story", "edit_story", "add_beat", "edit_beat", "add_line", "set_choice", "write_story", "import_text", "new_quest", "edit_quest", "add_start", "export_esp"]);
  const QUEST_TOOLS = new Set(["list_quests", "new_quest", "edit_quest", "add_start", "preview_quest", "export_esp"]);
  const READ_WORDS = { guide: "read the writing guide", list_packs: "looked at the mods", read_story: "read a story", find_scenes: "searched the scenes",
    scene_info: "looked at a scene", next_scenes: "looked at where a scene can go", list_characters: "looked up characters", list_actor_types: "looked up creature types",
    check: "ran the checks", would_play: "asked whether a story would play", export_text: "read the stories as text", list_quests: "looked at the quests",
    preview_quest: "previewed the quests" };
  // the interface says "scene step" for what the files call a beat
  const words = (t) => String(t || "").replace(/\bbeats\b/g, "scene steps").replace(/\bbeat\b/g, "scene step");

  // this page's id on the poll and the status request: the server gives a call that a closed or reloaded page took to
  // the page open now
  const PAGE = Math.random().toString(36).slice(2, 10);
  // the version of the Studio's code this page runs (the server's /api/mcp/code when the page loaded): a page whose
  // code is older than the files the server has is told to reload, and gets no calls (old code would answer them)
  let CODE = "";
  const q = () => "page=" + PAGE + (CODE ? "&v=" + encodeURIComponent(CODE) : "");
  async function loadCode() {
    try { const r = await fetch("/api/mcp/code", { cache: "no-store" }); if (r.ok) CODE = String((await r.json()).code || ""); } catch (e) { /* an older server: no version */ }
  }
  /** the server has newer code than this page: reload now, or (unsaved changes) say so */
  function stale() {
    if (st.stale) return;
    st = Object.assign({}, st, { stale: true }); emit();
    if (!(Store && Store.state && Store.state.dirty)) { location.reload(); return; }
    const el = document.getElementById("status"); if (el) el.textContent = "The Studio was updated: save, then reload this tab (F5) so the AI can work here.";
  }
  function emit() { listeners.slice().forEach((fn) => { try { fn(st); } catch (e) { console.error(e); } }); }

  /** the text of a tool reply, parsed when it is JSON */
  function replyOf(resp) {
    const r = resp && resp.result, text = r && r.content && r.content[0] ? r.content[0].text : "";
    let j = null; try { j = JSON.parse(text); } catch (e) { /* plain text */ }
    return { error: !!(r && r.isError) || !!(resp && resp.error), text, j };
  }
  function summary(name, args, rep) {
    if (rep.error) return "tried " + name + ": " + words(String(rep.text || (rep.j && rep.j.error) || "").split("\n")[0].replace(/^ERROR:\s*/, ""));
    const j = rep.j || {};
    if (Array.isArray(j.did) && j.did.length) return words(j.did.slice(0, 2).join("; ") + (j.did.length > 2 ? ` (+${j.did.length - 2} more)` : ""));
    if (name === "new_quest") return `made the quest '${j.made || args.quest}'`;
    if (name === "add_start") return `added the start '${j.start || args.id}' (${j.how === "interact" ? "interact with" : "talk to"} ${(j.actor && j.actor.name) || args.npc})`;
    if (name === "export_esp") return args.dry_run ? "built the quest plugin (a test)" : `exported the quest plugin ${j.plugin || ""}`;
    return READ_WORDS[name] || "called " + name;
  }

  /** the beats of the touched scripts that differ: [{ story, beat }] (new or changed), for the highlight */
  function changedBeats(before, ids) {
    const out = [], all = Store.scripts();
    for (const id of ids) {
      const now = all[id]; if (!now || !now.beats) continue;
      const old = before[id] && before[id].beats ? before[id].beats : {};
      for (const [bid, b] of Object.entries(now.beats)) if (JSON.stringify(b) !== JSON.stringify(old[bid])) out.push({ story: id, beat: bid });
    }
    return out;
  }

  async function openPack(dir, why) {
    if (!dir || (Store.state.pack && Store.state.pack.dir === dir)) return;
    await Store.loadPack(dir);
    const sel = document.getElementById("packSel"); if (sel) sel.value = dir;
    if (why) add({ text: `${why === "made" ? "made and opened" : "opened"} the mod '${(Store.state.pack.meta && Store.state.pack.meta.name) || dir}'`, ok: true, read: false });
  }

  function flash(sel) {
    requestAnimationFrame(() => document.querySelectorAll(sel).forEach((el) => { el.classList.remove("ai-flash"); void el.offsetWidth; el.classList.add("ai-flash"); }));
  }

  /** one message from the endpoint -> its response; one at a time, in the order they came (each call reads the state
      the one before it left) */
  let chain = Promise.resolve();
  function run(msg) {
    const r = chain.then(() => run1(msg));
    chain = r.catch(() => {});
    return r;
  }
  async function run1(msg) {
    if (!msg || msg.method !== "tools/call") return P.handle(msg);
    const name = msg.params && msg.params.name, args = (msg.params && msg.params.arguments) || {};
    const writes = WRITES.has(name) && !args.dry_run;
    // an edit of another mod opens that mod first, when yours has no unsaved changes (else it is written to disk)
    if (writes && typeof args.pack === "string") {
      try { const dir = await D.findPack(args.pack); if (dir && !(Store.state.pack && Store.state.pack.dir === dir) && !Store.state.dirty) await openPack(dir, "opened"); } catch (e) { /* the tool says what is wrong */ }
    }
    const before = JSON.parse(JSON.stringify(Store.scripts()));
    D.touched();
    let resp;
    try { resp = await P.handle(msg); }
    catch (e) { resp = { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "ERROR: the Studio hit a bug: " + e.message }], isError: true } }; }
    const t = D.touched(), rep = replyOf(resp), text = summary(name, args, rep), label = "AI: " + text;
    const entry = { text, ok: !rep.error, read: !writes, tool: name, when: Date.now() };
    if (t && (t.files.size || t.quests)) {
      // the tool changed the open mod in memory: one undo step, the views redrawn, the change shown
      for (const f of t.files) Store.changedFile(f, label);
      if (t.quests) Store.questsChanged({ structural: true, label });
      const beats = changedBeats(before, [...t.scripts]);
      const story = beats.length ? beats[beats.length - 1].story : [...t.scripts].pop();
      entry.target = { pack: Store.state.pack.dir, story, beat: beats.length ? beats[beats.length - 1].beat : "", quest: t.quests ? args.quest || "" : "", start: t.quests ? args.id || "" : "" };
      entry.undo = true;
      if (follow()) go(entry.target, QUEST_TOOLS.has(name));
      else if (window.BuildMode && BuildMode.refresh) BuildMode.refresh();
      if (Store.state.mode === "quest") Store.emit("change", { ai: true });
      for (const b of beats) if (b.story === Store.state.scriptId) flash(`section.beat[data-beat="${CSS.escape(b.beat)}"], .ol[data-beat="${CSS.escape(b.beat)}"]`);
      if (t.quests) flash(entry.target.start ? `#qm-start-${CSS.escape(entry.target.start)}` : ".qm-card");
      const s = document.getElementById("status"); if (s) s.textContent = label + ".";
    } else if (t && t.disk) {
      entry.text += ` (saved to '${t.disk}', which is not open: your open mod has unsaved changes)`;
    }
    add(entry);
    Store.emit("ai-call", entry);
    return resp;
  }

  function go(target, quest) {
    if (!target) return;
    const p = Store.state.pack; if (!p || (target.pack && target.pack !== p.dir)) return;
    if (quest) { Store.setMode("quest"); return; }
    if (Store.state.mode !== "build") Store.setMode("build");
    if (target.story) {
      Store.state.scriptId = "\u0000"; Store.select(target.story, target.beat || undefined);
      setTimeout(() => { const sec = document.querySelector(`section.beat[data-beat="${CSS.escape(target.beat || "")}"]`); if (sec) sec.scrollIntoView({ block: "center", behavior: "smooth" }); }, 30);
    } else if (window.BuildMode && BuildMode.refresh) BuildMode.refresh();
  }

  const follow = () => window.Prefs ? Prefs.get("followAi", true) !== false : true;

  // ---------------------------------------------------------------- the poll loop
  async function loop() {
    if (running) return; running = true;
    await loadCode();
    let wait = 0;
    for (;;) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      let r;
      try {
        const res = await fetch("/api/mcp/poll?" + q(), { cache: "no-store" });
        if (res.status === 404) { st = Object.assign({}, st, { none: true }); emit(); return; }   // an older server: no live MCP
        r = await res.json();
      } catch (e) { wait = 3000; continue; }
      wait = 0;
      if (r.reload) { stale(); wait = 5000; continue; }
      if (r.status) { st = Object.assign({}, st, r.status); emit(); }
      for (const c of r.calls || []) {
        let resp;
        try { resp = await run(c.msg); } catch (e) { console.error(e); resp = { jsonrpc: "2.0", id: c.msg && c.msg.id, error: { code: -32603, message: "the Studio failed: " + e.message } }; }
        try { await Store.api("/api/mcp/reply", { id: c.id, response: resp }); } catch (e) { console.warn("mcp reply:", e.message); }
      }
    }
  }
  async function poll() {
    try { const r = await Store.api("/api/mcp/status?" + q()); if (r && r.reload) return stale(); st = Object.assign({}, st, r); emit(); } catch (e) { /* the server has no live MCP */ }
  }

  // ---------------------------------------------------------------- the AI panel (activity, Follow AI)
  function add(e) {
    e.when = e.when || Date.now();
    feed.unshift(e); if (feed.length > 200) feed.length = 200;
    renderList();
  }
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago"; };
  function renderList() {
    if (!listEl) return;
    U().clear(listEl);
    const shown = feed.filter((e) => !e.read || showReads.checked);
    if (!shown.length) listEl.append(h("p", { class: "dim ai-empty", text: st.calls ? "No changes yet. What the AI reads and changes shows here." : "Nothing yet. When your AI app works on your mod, each change shows here, and Undo takes it back." }));
    for (const e of shown) {
      const row = h(e.target ? "button" : "div", { class: "ai-row" + (e.ok ? "" : " bad") + (e.read ? " read" : ""), title: e.target ? "Show it" : "" },
        h("span", { class: "ai-t", text: ago(e.when) }), h("span", { class: "ai-x", text: (e.read ? "" : "AI ") + e.text }));
      if (e.target) row.onclick = () => go(e.target, QUEST_TOOLS.has(e.tool));
      listEl.append(row);
    }
  }
  let showReads = null;
  function clientName() { const c = st.client; return c ? String(c.title || c.name || "an AI app").replace(/^opencode$/i, "OpenCode") : ""; }
  /** the status in words: { cls: "on" | "wait" | "off", text } */
  function words2() {
    if (st.none) return { cls: "off", text: "No live AI link on this server" };
    if (st.stale) return { cls: "off", text: "The Studio was updated: save, then reload this tab (F5) so the AI can work here" };
    // the server gives the calls to one Studio page only (each has its own copy of the mod in memory)
    if (st.here === false) return { cls: "off", text: "The AI link is in another Studio tab or window (close that one to work here)" };
    if (st.calls > 0) return { cls: "on", text: `AI assistant connected (${clientName() || "MCP"})` };
    if (st.client) return { cls: "wait", text: `${clientName()} is connected and has not called a tool yet` };
    return { cls: "off", text: "No AI assistant connected" };
  }
  function renderStatus() {
    const w = words2();
    if (statusEl) { statusEl.className = "ai-status " + w.cls; statusEl.textContent = w.text; }
    const b = document.getElementById("aiBtn");
    if (b) { b.className = "ai-btn " + w.cls; b.title = w.text + ". Click for the AI panel."; }
  }
  function panel(open) {
    if (!panelEl) build();
    panelEl.hidden = open === undefined ? !panelEl.hidden : !open;
    document.body.classList.toggle("ai-open", !panelEl.hidden);
    const b = document.getElementById("aiBtn"); if (b) b.setAttribute("aria-pressed", String(!panelEl.hidden));
    renderList(); renderStatus();
  }
  function build() {
    statusEl = h("p", { class: "ai-status" });
    listEl = h("div", { class: "ai-list", "aria-live": "polite" });
    const fol = h("input", { type: "checkbox", checked: follow() });
    fol.onchange = () => { Prefs.set({ followAi: fol.checked }); Store.emit("follow-ai", fol.checked); };
    showReads = h("input", { type: "checkbox", checked: false, onchange: renderList });
    panelEl = h("aside", { id: "aiPanel", class: "ai-panel", hidden: true, "aria-label": "AI assistant" },
      h("div", { class: "ai-head" }, h("h2", { text: "AI assistant" }), h("button", { class: "x", text: "×", title: "Close", "aria-label": "Close the AI panel", onclick: () => panel(false) })),
      statusEl,
      h("div", { class: "ai-tools" },
        h("button", { text: "Connect your AI…", onclick: () => window.OsvConnect && OsvConnect.open() }),
        h("label", { class: "ai-follow", title: "Move the view to what the AI is editing" }, fol, " Follow AI")),
      h("p", { class: "dim ai-note", text: "Every AI change is one step in Undo. Nothing is saved until you press Save." }),
      h("div", { class: "ai-listhead" }, h("h3", { text: "Activity" }), h("label", { class: "dim" }, showReads, " Show what it read")),
      listEl);
    document.body.append(panelEl);
  }

  window.OsvMcpBridge = {
    init(store) {
      Store = store;
      D = window.OsvMcpHost(Store);
      const { guideText, setStyle } = window.OsvMcpGuide;
      // the user's own style notes (git-ignored data/local/style.md, served in dev mode): appended to the guide
      fetch("data/local/style.md").then((r) => (r.ok ? r.text() : "")).then(setStyle, () => {});
      const tools = window.OsvMcpTools(D, { guideText, installQuestTools: window.OsvMcpQuestTools, ReviewKey: window.ReviewKey });
      P = window.OsvMcpProtocol.makeProtocol({ TOOLS: tools.TOOLS, UserError: D.UserError, log: (...a) => console.warn("[mcp]", ...a),
        async beforeTool() {
          try { return await Store.snapshotContext(); }
          catch (e) { if (e.data?.snapshot) throw new D.UserError(e.message); throw e; }
        },
        readResource: (uri) => (uri === "osv://guide" ? guideText("all") : uri === "osv://example" ? guideText("example") : uri === "osv://schema" ? "The script pack schema is spec/script.schema.json in the OStim VN download; the guide tool has the rules and a finished example." : null) });
      listeners.push(renderStatus);
      loop();
      // also while the window is hidden: it is the heartbeat that says this page is still there
      loadCode().then(poll); setInterval(poll, 4000);
      // closing or reloading: another open Studio page takes the calls at once (not after the grace time)
      window.addEventListener("pagehide", () => { try { navigator.sendBeacon("/api/mcp/bye?page=" + PAGE); } catch (e) { /* the server notices later */ } });
      setInterval(renderList, 30000);
    },
    status: () => st,
    words: words2,
    /** -> a function that stops the calls */
    onStatus(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    openPack,
    panel,
    feed: () => feed.slice(),
    /** runs one JSON-RPC message as the endpoint would (the tests' and the tutorial's way in) */
    run,
  };
})();
