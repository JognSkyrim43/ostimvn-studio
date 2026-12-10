/* Studio shell: the top bar (Home, the open mod and its menu, the steps 1 Quests > 2 Stories > 3 Play, undo, AI, Guide,
   Save). The modes register themselves as window.Home, window.BuildMode, window.PlayMode, window.QuestMode and
   window.TranslateUI with init(Store, element); mode "build" is the Stories step, mode "translate" the Translate screen
   (Mod menu). Every editor edits in the mod's main language (pack.json "language"). On screen a "pack" is a "mod" (the
   folders and the JSON keep the word). Other mods are opened from the home page. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const MODES = ["home", "build", "play", "quest", "translate"];
  const SETTINGS_RETURN = "osv.studio.settings-return";

  function showMode(m) {
    document.querySelectorAll("[data-mode]").forEach((b) => { b.classList.toggle("on", b.dataset.mode === m); if (b.getAttribute("role") === "tab") b.setAttribute("aria-selected", String(b.dataset.mode === m)); });
    document.querySelectorAll("[data-only]").forEach((x) => { x.hidden = !x.dataset.only.split(" ").includes(m); });
    for (const id of MODES) $(id).hidden = m !== id;
  }
  /** the top bar for the open mod (or none): its name, and the steps only when a mod is open */
  function showMod(p) {
    const name = p ? (p.meta && p.meta.name) || String(p.dir).split("/").pop() : "";
    const ro = p && (Store.state.packs || []).some((x) => x.dir === p.dir && x.editable === false);
    $("modName").textContent = p ? name + (ro ? " (read-only)" : "") : "No mod open";
    $("packMenu").querySelector("summary").title = p ? `${name}: ${p.dir}` : "Open or create a mod on the home page";
    // with no mod open there is nothing to step through or save: Home has the rest
    $("steps").hidden = $("packMenu").hidden = $("save").hidden = !p;
    for (const id of ["modSettings", "translateMod", "importText", "exportText", "exportMod"]) $(id).disabled = !p;
    $("copyPack").hidden = !ro;
  }

  // where new mods go: out/studio/ (dev), my-packs/ (the desktop app)
  const packsRoot = () => (Store.app && Store.app.packs) || "out/studio";
  // Copy to my mods: an editable copy of a read-only mod (an example bundled with the app) (POST /api/studio/copy)
  async function copyPack() {
    const p = Store.state.pack; if (!p) return;
    const { h } = BuildUtil;
    const base = StudioNames.slug((p.meta && p.meta.id) || p.dir.split("/").pop(), 56) || "my-mod";
    const id = h("input", { value: base + "-copy", "aria-label": "Folder name" });
    const copyName = StudioNames.copyName((p.meta && p.meta.name) || base, (Store.state.packs || []).map((x) => x.name || x.id || ""));
    const err = h("p", { class: "bad", role: "alert" });
    const go = h("button", { class: "primary", text: "Copy" });
    const d = BuildUtil.dialog("Copy to my mods", h("div", { class: "md-col" },
      h("p", { text: `An editable copy of "${(p.meta && p.meta.name) || p.dir}" in your mods (${packsRoot()}/). The original stays as it is.` }),
      p.meta?.storiesOnly ? h("p", { class: "dim", text: "Stories only. The example's quest plugin and scripts stay with the example." }) : null,
      h("label", { class: "md-field" }, h("span", { text: "Folder" }), id), err),
      [h("span", { class: "grow" }), go, h("button", { text: "Cancel", onclick: () => d.close() })]);
    go.onclick = async () => {
      err.textContent = ""; go.disabled = true;
      try {
        const r = await Store.api("/api/studio/copy", { dir: p.dir, to: id.value.trim(), name: copyName });
        d.close();
        await Store.loadPacks();
        await Store.loadPack(r.dir);
        Store.emit("mod-created", { dir: r.dir, example: p.dir });
        $("status").textContent = `Made "${copyName}".`;
      } catch (e) { go.disabled = false; err.textContent = e.status === 409 ? "That mod ID is already in use. Pick another folder name." : e.message; }
    };
    id.focus(); id.select();
  }

  // the Save button: "Save" (accent) with unsaved changes, "Saved" with a tick when there are none
  function saveState(clean) { if (window.Autosave) return Autosave.paint(); $("save").disabled = clean; $("save").textContent = clean ? "Saved" : "Save"; $("save").title = clean ? "Everything is saved" : "Save the mod (Ctrl+S)"; }

  async function start() {
    document.querySelectorAll("[data-mode]").forEach((b) => { b.onclick = () => Store.setMode(b.dataset.mode); });
    $("save").onclick = () => Autosave.flush();
    $("exportText").onclick = () => window.BuildText && BuildText.openExport();
    $("importText").onclick = () => window.BuildText && BuildText.openImport();
    // the Mod menu closes after a pick, on Esc and on a click elsewhere
    const menu = $("packMenu");
    menu.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      menu.open = false;
      menu.querySelector("summary").focus();
    }, true));
    const closeMenuOutside = (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; };
    addEventListener("pointerdown", closeMenuOutside, true);
    addEventListener("click", closeMenuOutside, true);
    addEventListener("focusin", closeMenuOutside);
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); } });
    $("newPack").onclick = () => Home.createMod();
    $("modSettings").onclick = () => Home.modSettings();
    $("translateMod").onclick = () => Store.setMode("translate");
    $("otherMod").onclick = () => Home.show();
    $("copyPack").onclick = copyPack;
    await Store.loadApp();
    Prefs.init();
    if (Store.app) {
      // the desktop app: its settings page, its own folders in the labels
      $("newPack").title = `A new, empty mod in ${packsRoot()}/`;
      $("exportMod").title = `The saved mod as a Mod Organizer 2 mod folder in ${Store.app.mods}/`;
      const st = BuildUtil.h("a", { class: "button", href: "/app/setup.html?settings=1", title: "Game data, scan, folders, how you work", text: "Settings" });
      st.addEventListener("click", async (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const saved = await Autosave.flush();
        const { pack, mode, scriptId, beatId } = Store.state;
        try {
          sessionStorage.removeItem(SETTINGS_RETURN);
          if (saved && pack) sessionStorage.setItem(SETTINGS_RETURN, JSON.stringify({ dir: pack.dir, mode, scriptId, beatId, history: BuildHistory.snapshot() }));
        } catch (e) { /* the browser can limit session storage */ }
        location.href = st.href;
      });
      $("save").before(st);
    }
    $("exportMod").onclick = () => window.BuildText && BuildText.openExportMod();
    // undo / redo (js/build/history.js)
    const say = (t) => { $("status").textContent = t; };
    $("undo").onclick = () => { const r = BuildHistory.undo(); if (r) say(r.label ? `Undone: ${r.label}.` : "Undone."); };
    $("redo").onclick = () => { const r = BuildHistory.redo(); if (r) say(r.label ? `Redone: ${r.label}.` : "Redone."); };
    $("undo").disabled = $("redo").disabled = true;
    Store.on("mode", showMode);
    // the Save button tells whether the disk has it (js/autosave.js); the status line is for what just happened
    Store.on("change", () => saveState(!Store.state.dirty));
    Store.on("quests", () => saveState(!Store.state.dirty));
    Store.on("saved", () => { saveState(!Store.state.dirty); showMod(Store.state.pack); });
    Store.on("pack", (p) => { saveState(!Store.state.dirty); showMod(p); });
    Store.on("packs", () => showMod(Store.state.pack));
    // files of the open mod changed on disk (another window, a text editor, tools/studio-mcp): js/autosave.js loads
    // them, merges them with unsaved changes here, or asks
    Autosave.init(Store);
    HistoryNav.init(Store);
    setInterval(() => { if (!document.hidden) Store.watch(); }, 2500);
    addEventListener("beforeunload", (e) => { if (Store.state.dirty) { e.preventDefault(); e.returnValue = ""; } });
    addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); Autosave.flush(); } });

    if (window.BuildMode) BuildMode.init(Store, $("build"));
    if (window.BuildHistory) BuildHistory.onState((st) => {
      $("undo").disabled = !st.undo; $("redo").disabled = !st.redo;
      $("undo").title = st.undo && st.undoLabel ? `Undo: ${st.undoLabel} (Ctrl+Z)` : "Undo (Ctrl+Z)";
      $("redo").title = st.redo && st.redoLabel ? `Redo: ${st.redoLabel} (Ctrl+Shift+Z)` : "Redo (Ctrl+Shift+Z)";
    });
    if (window.PlayMode) PlayMode.init(Store, $("play"));
    if (window.QuestMode) QuestMode.init(Store, $("quest"));
    if (window.TranslateUI) TranslateUI.init(Store, $("translate"));
    Home.init(Store, $("home"));
    Tour.init(Store);
    OsvMcpBridge.init(Store);
    $("aiBtn").onclick = () => OsvMcpBridge.panel();
    $("guideBtn").onclick = () => Home.openGuide();
    showMode(Store.state.mode);
    showMod(null);
    saveState(true);

    await Store.loadScenes();
    await Store.loadActorTypes();
    const packs = await Store.loadPacks();
    const q = new URLSearchParams(location.search);
    // a link may open any pack (?pack=); otherwise only one of your own mods (the last one open) is opened. The
    // built-in pack, the dev tests and the examples are never opened for editing by default: Home offers the rest
    const known = (d) => (d && packs.some((p) => p.dir === d) ? d : "");
    // the list as it is now: a mod made or copied in this session is remembered too
    const mine = (d) => (d && (Store.state.packs || packs).some((p) => p.dir === d && p.editable !== false && p.dir.startsWith(packsRoot() + "/")) ? d : "");
    let returning = null;
    if (q.has("fromSettings")) {
      try {
        returning = JSON.parse(sessionStorage.getItem(SETTINGS_RETURN) || "null");
        sessionStorage.removeItem(SETTINGS_RETURN);
      } catch (e) { /* no stored editor session */ }
    }
    const dir = known(q.get("pack")) || known(returning?.dir) || mine(Prefs.get("lastMod"));
    if (dir) await Store.loadPack(dir);
    Store.on("pack", (p) => { if (p && mine(p.dir) && p.dir !== Prefs.get("lastMod")) Prefs.set({ lastMod: p.dir }); });
    if (returning?.dir === dir) {
      Store.select(returning.scriptId, returning.beatId);
      BuildHistory.resume(returning.history);
    } else if (q.get("script")) Store.select(q.get("script"), q.get("beat") || undefined);
    // the home page on every launch, unless a link asks for a mode
    Store.setMode(Store.state.pack && (q.get("mode") || (returning?.dir === dir && returning.mode)) || "home");
    if (Store.state.mode === "home") Home.render();
    if (q.get("guide") === "ai" || q.get("guide") === "hand") {
      const guide = q.get("guide");
      q.delete("guide");
      const rest = q.toString();
      history.replaceState(history.state, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
      Prefs.set({ guide });
      Tour.start(guide);
    }
    else {
      const tour = Tour.saved();
      if (tour && !q.get("mode") && (!returning || !tour.data?.pack || tour.data.pack === dir)) Tour.resume();
    }
    window.StudioReady = true;   // for tools/studio-e2e.js
  }
  addEventListener("load", () => start().catch((e) => { $("status").textContent = "Start failed: " + e.message; console.error(e); }));
})();
