/* Export text / Import text (docs/script-text.md): a window with the script text to copy, or to paste back.
   BuildText.openExport({ lang }), BuildText.openImport({ lang }): the main language by default (the stories themselves);
   the Translate screen opens them with its language (a translation: the main text shows as # comments). Import checks first and shows what Apply would change (scripts and
   beats added, removed, changed; texts changed); Apply puts each script back into the file that holds it (new ones
   into the selected script's file) and leaves saving to Save. Undo (js/build/history.js) takes an import back.
   BuildText.openExportMod(): the saved pack as an MO2 mod folder (POST /api/studio/export). */
(function () {
  "use strict";
  const { h, clear } = BuildUtil;
  const PROMPT_REWRITE = "Rewrite the dialogue in this OStim VN script text. Keep every line that starts with ==, --, @ or * in the same shape, " +
    "keep the beat ids and the -> beat targets, keep speaker: at the start of each line. You may change the words, add or remove dialogue lines, " +
    "and change the choice texts.";
  const PROMPT_TRANSLATE = (l, from) => `Translate this OStim VN script text into ${BuildUtil.langName(l)} (language code "${l}"). Each text's ${BuildUtil.langName(from)} ` +
    `original is the "# ${from}:" comment above it. Write the translation after speaker: and after @title, @prompt and * (before the ->); where a translation ` +
    "is already there, keep it unless a \"# changed\" comment says the original changed. Keep every line that starts with ==, --, @ or * in the same shape, keep the beat ids, " +
    "the -> beat targets and the speakers. Keep {player}, {partner} and the other {names} as they are. Lines starting with # are comments.";

  let modal = null;
  function close() {
    if (!modal) return;
    modal.remove(); modal = null; removeEventListener("keydown", onKey, true);
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }
  let lastFocus = null;
  function onKey(e) { if (e.key === "Escape" && modal) { e.preventDefault(); e.stopPropagation(); close(); } }
  function open(title, body, foot) {
    close();
    lastFocus = document.activeElement;
    const box = h("div", { class: "md", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "md-head" }, h("h2", { text: title }), h("button", { class: "x", text: "×", title: "Close (Esc)", "aria-label": "Close", onclick: close })),
      h("div", { class: "md-body" }, body), h("div", { class: "md-foot" }, foot));
    modal = h("div", { class: "md-back", onpointerdown: (e) => { if (e.target === modal) close(); } }, box);
    document.body.append(modal);
    addEventListener("keydown", onKey, true);
    return box;
  }
  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const t = h("textarea", { value: text }); document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
    const was = btn.textContent; btn.textContent = "Copied"; setTimeout(() => { btn.textContent = was; }, 1400);
  }
  const lines = (s) => (s.match(/\n/g) || []).length;

  // ---------------------------------------------------------------- export
  function openExport(opt) {
    if (!Store.state.pack) return;
    const main = BuildUtil.mainLang(), L = (opt && opt.lang) || main, tr = L !== main;
    let scope = Store.script() && !tr ? "script" : "pack";
    const ta = h("textarea", { class: "md-text", spellcheck: false, "aria-label": "Story text" });
    const info = h("span", { class: "dim" });
    function fill() {
      const ids = scope === "script" ? [Store.state.scriptId] : Object.keys(Store.scripts());
      const outdated = tr && window.TranslateCore ? new Set(TranslateCore.entries(Store.scripts(), { main, lang: L, meta: Store.translationMeta() }).filter((e) => e.status === "outdated").map((e) => e.key)) : null;
      ta.value = ScriptText.toText(Store.scripts(), { lang: L, ids, main, outdated }); ta.scrollTop = 0;
      info.textContent = `${ids.length} script${ids.length > 1 ? "s" : ""}, ${lines(ta.value)} lines, in ${BuildUtil.langName(L)}` + (tr ? ` with the ${BuildUtil.langName(main)} as # ${main}: comments` : "");
      seg.querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.v === scope); b.setAttribute("aria-checked", String(b.dataset.v === scope)); });
    }
    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "What to export" },
      [["script", "This story"], ["pack", "Whole mod"]].map(([v, t]) => h("button", { "data-v": v, role: "radio", text: t, disabled: v === "script" && !Store.script(), onclick: () => { scope = v; fill(); } })));
    const prompt = tr ? PROMPT_TRANSLATE(L, main) : PROMPT_REWRITE;
    const pBtn = h("button", { text: "Copy prompt" }); pBtn.onclick = () => copy(prompt, pBtn);
    const cBtn = h("button", { class: "primary", text: "Copy text" }); cBtn.onclick = () => copy(ta.value, cBtn);
    const body = h("div", { class: "md-col" },
      h("div", { class: "md-row" }, seg, info),
      ta,
      h("details", { class: "md-prompt", open: tr }, h("summary", { text: tr ? "Prompt for an AI chat (translate)" : "Prompt for an AI chat (rewrite)" }),
        h("p", { class: "quote", text: prompt }), h("div", { class: "md-row" }, pBtn, h("span", { class: "dim", text: `Paste the prompt and the text into the chat, then bring the answer back with ${tr ? "Import translation" : "Import text"}.` }))));
    open(tr ? `Export for translation into ${BuildUtil.langName(L)}` : "Export text", body, [h("span", { class: "dim", text: "Edits here are not applied. Use Import text for that." }), h("span", { class: "grow" }), cBtn, h("button", { text: "Close", onclick: close })]);
    fill();
    ta.focus(); ta.setSelectionRange(0, 0);
  }

  // ---------------------------------------------------------------- import
  function openImport(opt) {
    if (!Store.state.pack) return;
    const main = BuildUtil.mainLang(), want = (opt && opt.lang) || main;
    let res = null;
    const ta = h("textarea", { class: "md-text", spellcheck: false, "aria-label": "Script text to import",
      placeholder: "Paste story text here, as Export text gives it, edited by hand or by an AI chat." });
    const rep = h("div", { class: "md-report", "aria-live": "polite" });
    const checkBtn = h("button", { text: "Check" }), applyBtn = h("button", { class: "primary", text: "Apply", disabled: true });
    ta.oninput = () => { res = null; applyBtn.disabled = true; clear(rep); };
    function run() {
      clear(rep); res = null; applyBtn.disabled = true;
      const text = ta.value;
      if (!text.trim()) { rep.append(h("p", { class: "bad", text: "Paste the text first." })); return; }
      const hasLang = /^# OStim VN script text v1 \| language: \S+/m.test(text);
      let r;
      try { r = ScriptText.fromText(text, Store.scripts(), hasLang ? { main } : { main, lang: want }); }
      catch (e) { rep.append(h("p", { class: "bad", text: "The text could not be read: " + e.message })); return; }
      const items = r.report.slice();
      // the checker's errors on the result, as warnings: they don't stop Apply (the Store can hold a broken script)
      const merged = Object.assign({}, Store.scripts(), r.scripts);
      const chk = CheckCore.check(merged, { isBase: BuildUtil.isBase, scenes: Store.state.scenes, typo: BuildUtil.typo, mainOf: BuildUtil.mainLang });
      chk.items.filter((i) => r.scripts[i.scriptId] && i.level === "error").forEach((i) => items.push({ level: "warn", where: i.where, msg: i.msg + " (after import)" }));
      const errs = items.filter((i) => i.level === "error"), warns = items.filter((i) => i.level === "warn"), infos = items.filter((i) => i.level === "info");
      const ids = Object.keys(r.scripts), fresh = ids.filter((id) => !Store.scripts()[id]);
      rep.append(h("p", { class: errs.length ? "bad" : "okc", text: errs.length
        ? `${errs.length} error${errs.length > 1 ? "s" : ""}. Fix the text and check again.`
        : `Ready: ${ids.length} script${ids.length > 1 ? "s" : ""} in ${BuildUtil.langName(r.lang)}` + (fresh.length ? `, ${fresh.length} new` : "") + (warns.length ? `, ${warns.length} warning${warns.length > 1 ? "s" : ""}` : "") + "." }));
      if (r.lang !== main) rep.append(h("p", { class: "dim", text: `A translation: only the ${BuildUtil.langName(r.lang)} words change. Scene steps, lines, speakers, choices and @fields must match the stories; the ${BuildUtil.langName(main)} text is never changed.` }));
      if (r.lang !== want) rep.append(h("p", { class: "wn", text: r.lang === main ? `The text is in the main language (${BuildUtil.langName(main)}): it changes the stories themselves, not a translation.` : `The text is in ${BuildUtil.langName(r.lang)}, not ${BuildUtil.langName(want)}. It goes into ${BuildUtil.langName(r.lang)}.` }));
      const ul = h("ul");
      const newIn = (i) => fresh.some((id) => i.where.startsWith(`script ${id},`));   // "new beat" in a new script says nothing
      errs.concat(warns, infos.filter((i) => !(i.msg === "new beat" && newIn(i)))).forEach((i) => {
        const at = /^line \d+$/.test(i.where) ? Number(i.where.slice(5)) : 0;
        ul.append(h("li", { class: (i.level === "error" ? "bad" : i.level === "warn" ? "wn" : "dim") + (at ? " go" : ""), title: at ? "Show the line" : null, onclick: at ? () => showLine(at) : null },
          h("span", { class: "lv", text: i.level === "error" ? "Error" : i.level === "warn" ? "Warning" : "Info" }), BuildUtil.words(`${i.where}: ${i.msg}`)));
      });
      if (ul.children.length) rep.append(ul);
      if (!errs.length) rep.append(diffView(diff(r.scripts)));
      const first = errs.find((i) => /^line \d+$/.test(i.where));
      if (first) showLine(Number(first.where.slice(5)));
      if (!errs.length) { res = r; applyBtn.disabled = false; }
    }
    function apply() {
      if (!res) return;
      const p = Store.state.pack;
      const home = Store.writableFile(Store.fileOf(Store.state.scriptId));
      const touched = new Set();
      for (const [id, sc] of Object.entries(res.scripts)) {
        const f = Store.fileOf(id) || home;
        p.files[f][id] = sc; touched.add(f);
      }
      // a translation: the texts it filled count as translated from today's main text (the Translate screen)
      if (res.lang !== main && window.TranslateUI) TranslateUI.confirm(res.lang, res.translated || []);
      touched.forEach((f) => Store.changedFile(f));
      const ids = Object.keys(res.scripts);
      const keep = Store.scripts()[Store.state.scriptId] ? Store.state.scriptId : ids[0];
      Store.state.scriptId = "";
      Store.select(keep);
      if (window.BuildMode && BuildMode.refresh) BuildMode.refresh();
      close();
      const st = document.getElementById("status");
      if (st) st.textContent = `Imported ${ids.length} script${ids.length > 1 ? "s" : ""} into ${[...touched].join(", ")}. Save to keep it, or Undo (Ctrl+Z) to take it back.`;
    }
    function showLine(n) {
      const all = ta.value.split("\n"), at = all.slice(0, n - 1).join("\n").length + (n > 1 ? 1 : 0);
      ta.focus(); ta.setSelectionRange(at, at + (all[n - 1] || "").length);
      ta.scrollTop = Math.max(0, (n - 4) * (parseFloat(getComputedStyle(ta).lineHeight) || 19));
    }
    checkBtn.onclick = run; applyBtn.onclick = apply;
    ta.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (res) apply(); else run(); } };
    if (want !== main) ta.placeholder = `Paste the ${BuildUtil.langName(want)} text here, as the AI chat gave it back.`;
    open(want !== main ? `Import translation (${BuildUtil.langName(want)})` : "Import text", h("div", { class: "md-col" }, ta, rep),
      [h("span", { class: "dim", text: "Replaces the stories named in the text. Other stories stay as they are." }), h("span", { class: "grow" }), checkBtn, applyBtn, h("button", { text: "Cancel", onclick: close })]);
    ta.focus();
  }

  // ---------------------------------------------------------------- what an import changes
  /** { added: [{ id, beats, texts }], changed: [{ id, added, removed, changed, fields, texts }], same: [id], texts } */
  // JSON with sorted keys: an import that only reorders fields changes nothing
  const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, key) => { o[key] = x[key]; return o; }, {}) : x));
  function diff(incoming) {
    const cur = Store.scripts(), out = { added: [], changed: [], same: [], texts: 0 };
    const key = (t) => t.kind + "|" + (t.beatId || "") + "|" + (t.index == null ? "" : t.index);
    const textMap = (sc) => new Map(BuildUtil.textsOf(sc).map((t) => [key(t), canon(t.v)]));
    for (const [id, sc] of Object.entries(incoming)) {
      const old = cur[id];
      if (!old) { const n = BuildUtil.textsOf(sc).length; out.added.push({ id, beats: Object.keys(sc.beats || {}).length, texts: n }); out.texts += n; continue; }
      if (canon(old) === canon(sc)) { out.same.push(id); continue; }
      const ob = old.beats || {}, nb = sc.beats || {};
      const fields = [...new Set(Object.keys(old).concat(Object.keys(sc)))].filter((k) => k !== "beats" && k !== "title" && canon(old[k]) !== canon(sc[k]));
      const om = textMap(old), nm = textMap(sc);
      let texts = 0;
      for (const [k, v] of nm) if (om.get(k) !== v) texts++;
      for (const k of om.keys()) if (!nm.has(k)) texts++;
      out.changed.push({ id, fields, texts,
        added: Object.keys(nb).filter((b) => !ob[b]), removed: Object.keys(ob).filter((b) => !nb[b]),
        changed: Object.keys(nb).filter((b) => ob[b] && canon(ob[b]) !== canon(nb[b])) });
      out.texts += texts;
    }
    return out;
  }
  function diffView(d) {
    const box = h("div", { class: "md-diff" });
    const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    if (!d.added.length && !d.changed.length) { box.append(h("p", { class: "dim", text: "Apply changes nothing: the text matches the stories." })); return box; }
    box.append(h("p", { text: `Apply changes: ${[d.changed.length ? n(d.changed.length, "script") + " changed" : "", d.added.length ? n(d.added.length, "new script") : "",
      n(d.texts, "text") + " changed"].filter(Boolean).join(", ")}. No script is removed.` }));
    const ul = h("ul");
    const list = (label, ids, cls) => ids.length ? h("span", { class: cls }, `${label} ${ids.join(", ")}`) : null;
    d.changed.forEach((c) => ul.append(h("li", {}, h("span", { class: "lv", text: "Changed" }),
      h("span", {}, h("code", { text: c.id }), ": ",
        [list("+ scene step" + (c.added.length > 1 ? "s" : ""), c.added, "add"), list("− scene step" + (c.removed.length > 1 ? "s" : ""), c.removed, "del"),
          c.changed.length ? h("span", {}, `${n(c.changed.length, "scene step")} edited`) : null,
          c.fields.length ? h("span", {}, "@" + c.fields.join(", @")) : null,
          h("span", { class: "dim" }, n(c.texts, "text") + " changed")].filter(Boolean).reduce((a, x, i) => (i ? a.concat("; ", x) : [x]), [])))));
    d.added.forEach((a) => ul.append(h("li", {}, h("span", { class: "lv", text: "New" }), h("span", {}, h("code", { text: a.id }), `: ${n(a.beats, "beat")}, ${n(a.texts, "text")}`))));
    if (d.same.length) ul.append(h("li", { class: "dim" }, h("span", { class: "lv", text: "Same" }), d.same.join(", ")));
    box.append(ul);
    return box;
  }

  // ---------------------------------------------------------------- export as an MO2 mod
  function displayPath(path) {
    return /^([a-z]:|\\\\)/i.test(path) ? path.replaceAll("/", "\\") : path;
  }

  function childPath(root, name) {
    const base = displayPath(root);
    const slash = base.includes("\\") ? "\\" : "/";
    return base.replace(/[\\/]+$/, "") + slash + name;
  }

  async function openExportMod() {
    const p = Store.state.pack; if (!p) return;
    await Store.loadApp();
    if (p !== Store.state.pack) return;
    const meta = p.meta || {}, packId = meta.id || String(p.dir).split("/").pop();
    const displayName = meta.name || packId;
    const guess = StudioNames.modFolder(displayName) || StudioNames.modFolder(packId) || "My story";
    const name = h("input", { class: "md-name", value: guess, "aria-label": "Mod folder name", maxLength: 80 });
    const where = h("code"), out = h("div", { class: "md-report md-mod", "aria-live": "polite" });
    const modsRoot = Store.app?.modsPath || Store.app?.mods || "out/studio-mods";
    const installRoot = Store.app?.mo2Mods;
    const nameNote = h("p", { class: "dim", "aria-live": "polite" });
    const fill = () => {
      const raw = name.value.trim(), safe = StudioNames.modFolder(raw);
      where.textContent = childPath(modsRoot, safe || "…");
      options.textContent = "Export options · " + (safe || "Unnamed folder");
      nameNote.textContent = safe !== raw ? (safe ? `Adjusted for the folder name: "${safe}".` : "Use at least one letter or digit in the folder name.")
        : raw === guess && guess !== displayName ? `Adjusted the mod name "${displayName}" to use it as a folder name.` : "";
    };
    const options = h("summary");
    fill();
    const broken = Object.keys(Store.broken());
    const checked = BuildMode.collectChecks();
    const go = h("button", { class: "primary", text: Store.state.dirty ? "Save and export" : "Export", disabled: !!broken.length });
    name.oninput = () => { fill(); go.classList.add("primary"); go.textContent = "Export"; clear(out); };
    const stories = Store.scripts();
    const storyNotes = [...new Set(checked.items.map((item) => item.scriptId))].filter((id) => stories[id]).map((id) => {
      const story = stories[id], effective = CheckCore.effective(stories, story);
      const title = BuildUtil.titleOf(effective) || "Untitled story";
      const label = story.versionOf ? title + " · " + BuildUtil.pairingName(effective.pairing) + " version" : title;
      const issues = checked.items.filter((item) => item.scriptId === id);
      return h("li", {}, h("button", { class: "link", text: label, onclick: () => { close(); BuildMode.openChecks(id); } }),
        " · " + (issues.some((item) => item.translation) ? "translations need review" : issues.some((item) => item.level === "error") ? "errors in Checks" : "warnings in Checks"));
    });
    // Build the quest files in memory so they can be published with the saved stories.
    const qm = window.QuestCore && window.Esp ? Store.quests(false) : null;
    const hasQuests = !!(qm && Object.keys(qm.quests).length);
    const qchk = hasQuests ? QuestCore.check(qm, { scripts: Store.scripts(), npcOf: Store.npc, actorTypes: Store.state.actorTypes, scenes: Store.state.scenes }) : null;
    const body = h("div", { class: "md-col" },
      h("p", { text: "Exports the saved mod to a folder you can share. You can choose a mods folder and install a copy after export." }),
      h("p", {}, "Mod folder ", where),
      h("details", {}, options, h("label", { class: "md-row" }, h("span", { text: "Mod folder name" }), name), nameNote),
      broken.length ? h("p", { class: "bad", text: `${broken.join(", ")} ${broken.length > 1 ? "don't" : "doesn't"} load. Fix ${broken.length > 1 ? "them" : "it"} in a text editor, reload the mod, then export.` }) : null,
      Store.state.dirty ? h("p", { class: "wn unsaved", text: "This mod has unsaved changes: Export saves them first." }) : null,
      window.OsvStuck ? OsvStuck.warning() : null,
      storyNotes.length ? h("div", { class: "wn" }, "Stories to review in Checks", h("ul", {}, storyNotes)) : null,
      qchk?.items.some((item) => !item.scriptId && item.level !== "error") ? h("p", { class: "wn" },
        h("button", { class: "link", text: "Review warnings in Quests", onclick: () => { close(); Store.setMode("quest"); } })) : null,
      hasQuests ? (qchk.errors ? h("p", { class: "wn", text: `The quests have ${qchk.errors} error${qchk.errors > 1 ? "s" : ""} (Quest mode lists them): export includes stories only (no plugin or SEQ).` })
        : h("p", { text: `With the quests: ${qm.plugin} (a light plugin) and SEQ/${qm.plugin.replace(/\.[^.]+$/, ".seq")}. Enable the plugin in MO2's right pane.` })) : h("p", { text: "Stories only · no quest plugin or SEQ." }),
      out);
    go.onclick = async () => {
      clear(out);
      const nm = StudioNames.modFolder(name.value);
      if (!nm) { out.append(h("p", { class: "bad", text: "Name the mod folder." })); return; }
      go.disabled = name.disabled = true;
      try {
        // the plugin's form ids are given once and kept in quests.json (saves keep pointing at the same records)
        let built = null;
        if (hasQuests && !qchk.errors) {
          try {
            built = Esp.build(Store.quests(false), Esp.packOptions(p.meta));
          } catch (e) {
            out.append(h("p", { class: "wn", text: "The quest plugin could not be built. Exporting stories only. " + e.message }));
          }
          if (built && JSON.stringify(built.model) !== JSON.stringify(Store.quests(false))) {
            // the exported quests.json must carry the plugin's ids (OStimVN.dll finds the lines by them), so they are saved first
            if (p.editable === false) { out.append(h("p", { class: "bad", text: "The quests need new plugin ids, and this mod is read-only. Mod menu > Copy to my mods, then export the copy." })); return; }
            p.quests = built.model; Store.questsChanged({});
          }
        }
        if (Store.state.dirty) {
          const r = await Store.save();
          if (r.some((x) => x.skipped)) { out.append(h("p", { class: "bad", text: "Not exported: a file changed on disk and was not saved. Reload the mod, then export." })); return; }
          go.textContent = "Export";
          const u = body.querySelector(".unsaved"); if (u) u.remove();
        }
        const questFiles = [];
        if (built) {
          const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
          questFiles.push({ path: built.plugin, base64: b64(built.bytes) });
          if (built.seq.length) {
            const seq = "SEQ/" + built.plugin.replace(/\.[^.]+$/, ".seq");
            questFiles.push({ path: seq, base64: b64(built.seq) });
          }
        }
        const questStamp = built ? p.stamps?.["quests.json"]?.hash : undefined;
        const r = await Store.api("/api/studio/export", { dir: p.dir, name: nm, questFiles, questStamp });
        const cp = h("button", { text: "Copy path" }); cp.onclick = () => copy(displayPath(r.path), cp);
        const extra = [];
        if (Store.app) {
          const of = h("button", { text: "Open folder" });
          of.onclick = () => Store.api("/api/app/open", { what: "export", name: nm }).catch((e) => { of.textContent = "Can't open: " + e.message; });
          extra.push(of);
        }
        out.append(h("p", { class: "okc", text: "Exported." }), h("div", { class: "md-row" }, h("code", { class: "md-path", text: displayPath(r.path) }), cp, extra),
          h("details", {}, h("summary", { text: `Files · ${r.files.length}, ${r.plugin ? r.plugin + " included" : "stories only"}` }),
            h("ul", {}, r.files.map((file) => h("li", { text: file })))),
          h("details", {}, h("summary", { text: "Install a copy…" }), Store.app ? installBox(nm, installRoot, r.plugin) : null),
          h("details", {}, h("summary", { text: "Copy it manually in Mod Organizer 2" }),
          h("ol", { class: "md-steps" },
            h("li", { text: "In MO2, open the mods folder (the folder button over the mod list, then Open Mods folder)." }),
            h("li", { text: `Copy the folder "${nm}" from the path above into it.` }),
            h("li", { text: r.plugin ? `Press F5 in MO2, then tick "${nm}" in the left pane and ${r.plugin} in the right pane (Plugins). It is a light plugin: it takes no load order slot. OStim VN must be installed and enabled too.`
              : `Press F5 in MO2, then tick "${nm}" in the left pane. It has no plugin, so its place in the order doesn't matter. OStim VN must be installed and enabled too.` }),
            h("li", { text: "Start the game: OStimVN.log (Documents/My Games/Skyrim Special Edition/SKSE) lists the scripts it loaded." }))));
        const st = document.getElementById("status"); if (st) st.textContent = "Exported to " + displayPath(r.path) + ".";
        go.classList.remove("primary");
        go.textContent = "Export again";
        Store.emit("exported", { name: nm, path: r.path, plugin: r.plugin });
      } catch (e) {
        out.append(h("p", { class: "bad", text: "Export failed: " + e.message }));
      } finally { name.disabled = false; go.disabled = !!broken.length; }
    };
    open("Export as mod", body, [h("span", { class: "grow" }), go, h("button", { text: "Close", onclick: close })]);
    go.focus();
  }

  function installBox(nm, mods, plugin) {
    const box = h("div", { class: "md-col" }), msg = h("div", { role: "status" });
    const pathKey = (path) => displayPath(path).replace(/[\\/]+$/, "").toLowerCase();
    const isMo2 = (path) => !!mods && pathKey(path) === pathKey(mods);
    const folder = h("input", { placeholder: "Full path to an existing folder", "aria-label": "Install destination" });
    const go = h("button");
    const chooseMo2 = mods ? h("button", { text: "Use the Mod Organizer 2 mods folder", onclick: () => {
      folder.value = displayPath(mods);
      folder.oninput();
      folder.focus();
    } }) : null;
    const sync = () => {
      const destination = folder.value.trim();
      go.disabled = !destination;
      go.textContent = destination ? "Install copy to " + childPath(destination, nm) : "Install copy";
    };
    const status = (message, cls = "") => {
      msg.className = cls;
      msg.textContent = message;
    };
    folder.oninput = () => { sync(); status(""); };
    sync();
    const run = async (body, destination, confirmMods) => {
      go.disabled = folder.disabled = true;
      if (chooseMo2) chooseMo2.disabled = true;
      status("Copying to " + childPath(destination, body.as || nm) + "…");
      try {
        const r = await Store.api("/api/app/install-mod", { ...body, destination, confirmMods });
        const enable = plugin ? ` and ${plugin} in Plugins` : "";
        const mo2Help = isMo2(destination) || confirmMods ? ` In Mod Organizer 2, press F5, then enable "${r.name}" in the mod list${enable}.` : "";
        status(`${r.updated ? "Updated" : "Installed"} the copy at ${displayPath(r.path)}.${mo2Help}`, "okc");
        Store.emit("installed", r);
      } catch (e) {
        const d = e.data || {};
        if (d.error === "confirm-mo2") {
          status("This is your Mod Organizer 2 mods folder. Confirm to copy the mod there.");
          msg.append(" ", h("button", { text: "Confirm install to " + childPath(destination, body.as || nm),
            onclick: () => run(body, destination, d.mods) }));
        } else {
          status(e.message, "bad");
          if (d.error === "installed")
            msg.append(" ", h("button", { text: "Update " + childPath(destination, body.as || nm),
              onclick: () => run({ ...body, update: true }, destination, confirmMods) }));
          if ((d.error === "exists" || d.error === "installed") && d.suggest)
            msg.append(" ", h("button", { text: "Install copy to " + childPath(destination, d.suggest),
              onclick: () => run({ name: nm, as: d.suggest }, destination, confirmMods) }));
        }
      } finally {
        folder.disabled = false;
        if (chooseMo2) chooseMo2.disabled = false;
        sync();
        msg.scrollIntoView({ block: "nearest" });
      }
    };
    go.onclick = () => run({ name: nm }, folder.value.trim());
    box.append(h("label", { class: "md-field" }, h("span", { text: "Destination folder" }), folder),
      h("div", { class: "md-row" }, chooseMo2, go), msg);
    return box;
  }

  window.BuildText = { openExport, openImport, openExportMod, close, diff };
})();
