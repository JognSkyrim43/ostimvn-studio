/* The Translate screen (Mod menu > Translate…; docs/archive/2026-12-04-studio-plan.md, "Translate"). A mod is written in one main language
   (pack.json "language", picked when the mod is made; Mod settings changes it). Translation is a later, optional step:
   this screen lists every text of the mod's stories with its main-language text next to a field for the chosen
   language, and marks what has no translation yet and what is outdated (its main text changed after it was
   translated: pack.json "translatedFrom", js/translate-core.js). Only the words of the translation change here; scene
   steps, lines and choices are edited in Stories. Export for an AI / Import from an AI open the script text windows
   (js/build/textio.js, docs/script-text.md) in this language.
   Also keeps Store.state.lang on the open mod's main language (every editor edits in it).
   window.TranslateUI: init(Store, el), render(), confirm(lang, keys), metaChanged(), setMain(code), and for the main
   language in Create a mod / Mod settings: languageSelect(code), writeLanguage(code), languageField(readOnly) */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const TC = () => window.TranslateCore;
  let Store, root = null, target = "", filter = "todo", pending = false, selfEdit = false;
  let fillSum = () => {};   // the progress in the bar, filled again after an edit on the screen

  const main = () => U().mainLang();
  const meta = () => Store.translationMeta() || {};
  const name = (l) => U().langName(l);
  const QUEST_LANGUAGE = "Quest titles, journal entries, objectives and dialogue come from Quests. Studio writes them as one set of strings in the exported plugin. To ship a translated quest, localize the exported .esp with a Skyrim plugin localization tool after your final export.";

  /** the record (pack.json "translatedFrom") changed: written with the next save */
  function metaChanged() { pending = true; }
  /** keys translated or checked just now in `lang`: they count as made from today's main text */
  function confirm(lang, keys) {
    if (!Store.state.pack || !lang || lang === main()) return;
    const p = Store.state.pack;
    p.meta = { ...p.meta, translatedFrom: TC().record(meta(), Store.scripts(), { main: main(), lang, confirm: keys }) };
    metaChanged();
  }
  async function writeMeta() {
    const p = Store.state.pack;
    if (!pending || !p || p.editable === false || (Store.broken && Store.broken()["pack.json"])) return;
    pending = false;
    try { const r = await Store.saveJson("pack.json", p.meta || {}); if (r && r.skipped) pending = true; }
    catch (e) { pending = true; console.warn("pack.json:", e.message); }
  }
  /** a new main language (Mod settings): every editor shows it */
  function setMain(code) {
    Store.state.lang = code;
    Store.emit("lang", code);
  }

  // ---------------------------------------------------------------- the main language (Create a mod, Mod settings)
  /** a <select> of the languages, `value` picked */
  function languageSelect(value) {
    const { h } = U();
    return h("select", { "aria-label": "Main language" },
      Object.entries(U().LANGS).map(([l, n]) => h("option", { value: l, text: `${n} (${l})`, selected: l === value })));
  }
  /** the open (new) mod's pack.json gets "language" */
  async function writeLanguage(code) {
    const p = Store.state.pack; if (!p) return;
    const m2 = Object.assign({}, p.meta || {}, { language: code });
    const r = await Store.saveJson("pack.json", m2);
    if (r && r.skipped) return;
    p.meta = m2;
    if (code !== Store.state.lang) setMain(code);
  }
  /** Mod settings' main language field: { el, apply(meta) -> Promise<bool>, done() }. Changing it asks how: the stories
      are already in the new language (only the label was wrong), or the new language takes over and the old one
      becomes a translation (each plain text keeps its words as a translation) */
  function languageField(ro) {
    const { h } = U();
    const old = main(), sel = languageSelect(old);
    sel.disabled = ro;
    let how = "relabel";
    const box = h("div", { class: "md-col lang-change", hidden: true });
    // the texts that have no `to` yet (they would miss their main text after a switch)
    const counts = (to) => ({ lack: TC().entries(Store.scripts(), { main: old, lang: to }).filter((e) => e.status === "missing").length });
    function show() {
      const to = sel.value;
      box.hidden = to === old;
      U().clear(box);
      if (to === old) return;
      const c = counts(to);
      const opt = (v, title, text) => h("label", { class: "lang-opt" }, h("input", { type: "radio", name: "langHow", value: v, checked: how === v, onchange: () => { how = v; } }),
        h("span", {}, h("b", { text: title }), h("br"), h("span", { class: "dim", text })));
      box.append(
        h("p", { class: "wn", text: `Changing the main language translates nothing. Every story is edited in the main language, and it shows in game when a player's language has no translation.` }),
        opt("relabel", `The stories are written in ${name(to)}`, `${name(old)} was picked by mistake. Nothing in the stories changes: their texts count as ${name(to)}.`),
        opt("switch", `Make ${name(to)} the main language`, `The ${name(old)} texts stay and become a translation. ` +
          (c.lack ? `${c.lack} text${c.lack === 1 ? " has" : "s have"} no ${name(to)} yet: write ${c.lack === 1 ? "it" : "them"} in Stories (the checks list them until then).` : `Every text has ${name(to)} already.`)));
    }
    sel.onchange = show;
    const el = h("div", { class: "md-field" }, h("label", { class: "md-field" }, h("span", { text: "Main language: the language the stories are written in" }), sel), box,
      h("span", { text: "Translate stories into other languages from Mod menu > Translate." }),
      h("span", { class: "dim", text: QUEST_LANGUAGE }));
    return {
      el,
      /** puts the choice into the new pack.json (and, for "switch", into the stories: saved at once) -> false to stop */
      async apply(m2) {
        const to = sel.value;
        if (to === old) return true;
        if (how === "switch") {
          const touched = TC().rebase(Store.scripts(), old, to);
          for (const id of touched) Store.changed(id);
          if (Store.state.dirty) {
            const r = await Store.save();
            if (r.some((x) => x.skipped)) return false;
          }
        }
        m2.language = to;
        delete m2.translatedFrom;
        return true;
      },
      done() { if (sel.value !== old) { setMain(sel.value); target = ""; } },
    };
  }

  // ---------------------------------------------------------------- the screen
  const KIND = { title: "Title", prompt: "Question", line: "Line", choice: "Choice" };
  function label(e) {
    if (e.kind === "line" || e.kind === "name") {
      const all = Store.scripts(), script = CheckCore.effective(all, all[e.scriptId]);
      const who = U().roleName(script, e.who, e.scriptId);
      return e.kind === "line" ? `Line ${e.index + 1} · ${who}` : `Name · ${who}`;
    }
    if (e.kind === "choice") return `Choice ${e.index + 1}`;
    return KIND[e.kind] || e.kind;
  }
  const statusLabel = (status, original) => ({ missing: "Not translated", outdated: `${name(original)} changed`, done: "Translated" })[status] || "";

  function pickTarget() {
    const have = TC().languages(Store.scripts(), main());
    if (target && target !== main()) return target;
    return have[0] || "";
  }

  function render() {
    if (!root) return;
    const { h, clear } = U();
    clear(root);
    const p = Store.state.pack;
    if (!p) { root.append(h("div", { class: "tr-empty" }, h("p", { text: "Open a mod first." }))); return; }
    const M = main(), scripts = Store.scripts();
    target = pickTarget();
    const have = TC().languages(scripts, M);
    const ro = p.editable === false || (Store.state.packs || []).some((x) => x.dir === p.dir && x.editable === false);

    // language picker: the mod's translations first, then the other languages
    const sel = h("select", { "aria-label": "Translate into", "aria-describedby": "tr-quest-language" });
    if (!target) sel.append(h("option", { value: "", text: "Pick a language…", selected: true }));
    const other = Object.keys(U().LANGS).filter((l) => l !== M && !have.includes(l));
    const og1 = h("optgroup", { label: "In this mod" }), og2 = h("optgroup", { label: have.length ? "Add a language" : "Languages" });
    for (const l of have) {
      const s = TC().summary(TC().entries(scripts, { main: M, lang: l, meta: meta() }));
      og1.append(h("option", { value: l, text: `${name(l)} (${s.done} of ${s.total})`, selected: l === target }));
    }
    for (const l of other) og2.append(h("option", { value: l, text: name(l), selected: l === target }));
    if (have.length) sel.append(og1);
    sel.append(og2);
    sel.onchange = () => { target = sel.value; render(); };

    const list = target ? TC().entries(scripts, { main: M, lang: target, meta: meta() }) : [];
    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Show" },
      [["todo", "To do"], ["all", "All texts"]].map(([v, t]) => h("button", { role: "radio", "aria-checked": String(filter === v), class: filter === v ? "on" : "", text: t, disabled: !target,
        onclick: () => { filter = v; render(); } })));
    const exp = h("button", { text: "Export for an AI…", disabled: !target, title: "The text with the main language as comments, and a prompt for an AI chat to translate it",
      onclick: () => BuildText.openExport({ lang: target }) });
    const imp = h("button", { text: "Import from an AI…", disabled: !target || ro, title: "Paste the translated text back: only the words of this language change",
      onclick: () => BuildText.openImport({ lang: target }) });
    const back = h("button", { text: "Back to Stories", onclick: () => Store.setMode("build") });
    const progress = h("span", { class: "tr-sum" });
    fillSum = () => {
      U().clear(progress);
      if (!target) return;
      const s = TC().summary(TC().entries(Store.scripts(), { main: M, lang: target, meta: meta() }));
      const option = og1.querySelector(`option[value="${target}"]`);
      if (option) option.textContent = `${name(target)} (${s.done} of ${s.total})`;
      progress.append(h("b", { text: `${s.done} of ${s.total}` }), " translated",
        s.missing ? h("span", { class: "tr-n missing", text: ` · ${s.missing} not translated` }) : "",
        s.outdated ? h("span", { class: "tr-n outdated", text: ` · ${s.outdated} with a changed original` }) : "");
    };
    fillSum();

    const bar = h("div", { class: "tr-bar" },
      h("h1", { text: "Translate" }),
      h("span", { class: "tr-main", title: "Every story is written in this language. Change it in Mod menu > Mod settings." }, "Written in ", h("b", { text: name(M) })),
      h("label", { class: "tr-to" }, h("span", { text: "Translate into" }), sel),
      progress, h("span", { class: "grow" }), seg, exp, imp, back);
    root.append(bar);

    const body = h("div", { class: "tr-body" });
    root.append(body);
    body.append(h("p", { id: "tr-quest-language", class: "tr-note" }, QUEST_LANGUAGE, " ",
      Store.quests(false) ? h("button", { class: "link", text: "Open Quests", onclick: () => Store.setMode("quest") }) : null));
    body.append(h("p", { class: "tr-intro" },
      `Your stories are written in ${name(M)}. A translation is optional: a text without one shows in ${name(M)} in game. ` +
      "Here only the words of the translation change; scene steps, lines and choices are edited in Stories. To let an AI chat translate everything at once, use Export for an AI, then Import from an AI."));
    if (ro) body.append(h("p", { class: "wn", text: "This mod is read-only (an example). Copy it to your mods (Mod menu) to translate it." }));
    if (!Object.keys(scripts).length) { body.append(h("p", { class: "tr-empty", text: "This mod has no stories yet. Write one in Stories first." })); return; }
    if (!target) { body.append(h("p", { class: "tr-empty", text: "Pick the language to translate into, at the top." })); return; }

    // per story: its title, then a row per text
    const byScript = new Map();
    for (const e of list) { if (!byScript.has(e.scriptId)) byScript.set(e.scriptId, []); byScript.get(e.scriptId).push(e); }
    let shown = 0;
    for (const [id, es] of byScript) {
      const rows = es.filter((e) => e.status !== "nomain" && (filter === "all" || e.status !== "done"));
      if (!rows.length) continue;
      const s = scripts[id] || {};
      const title = U().titleOf(s, M) || id;
      const ver = typeof s.versionOf === "string" ? ` (a version of ${U().titleOf(scripts[s.versionOf], M) || s.versionOf})` : "";
      const count = h("span", { class: "dim" });
      const updateCount = () => {
        const todo = es.filter((e) => e.status === "missing" || e.status === "outdated").length;
        count.textContent = todo ? `${todo} to do` : "All translated";
      };
      updateCount();
      const sec = h("section", { class: "tr-story" },
        h("h2", {}, h("span", { text: title + ver }), count,
          h("button", { class: "link", text: "Open in Stories", onclick: () => { Store.select(id); Store.setMode("build"); } })));
      rows.forEach((e) => sec.append(row(e, ro, updateCount)));
      body.append(sec);
      shown += rows.length;
    }
    if (!shown) body.append(h("p", { class: "tr-empty okc", text: filter === "todo" ? `Everything is translated into ${name(target)}.` : "No texts." }));
  }

  function row(e, ro, updateCount) {
    const { h } = U(), M = main(), L = target;
    const chip = h("span", { class: "tr-st " + e.status, text: statusLabel(e.status, M) });
    const ta = h("textarea", { class: "tr-in", rows: 1, value: e.text, lang: L, spellcheck: true, disabled: ro, placeholder: `${name(L)}…`,
      "aria-label": `${label(e)}, ${name(L)}` });
    const ok = e.status === "outdated" && !ro ? h("button", { class: "tr-ok", text: "Still correct", title: `The ${name(L)} text fits the changed ${name(M)} text: mark it translated`,
      onclick: () => { confirm(L, [e.key]); writeMeta(); setStatus("done"); } }) : null;
    const before = e.status === "outdated" && e.previousSource != null ? h("div", { class: "tr-before" },
      h("div", { class: "dim tr-src-label", text: `Previous ${name(M)}` }),
      h("div", { dir: "auto", text: e.previousSource })) : null;
    const currentLabel = before && h("div", { class: "dim tr-src-label", text: `Current ${name(M)}` });
    function setStatus(st) {
      e.status = st;
      chip.className = "tr-st " + st;
      chip.textContent = statusLabel(st, M);
      r.classList.toggle("todo", st !== "done");
      before?.remove(); currentLabel?.remove(); ok?.remove();
      fillSum(); updateCount();
    }
    const grow = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; };
    ta.addEventListener("input", () => {
      const v = ta.value.replace(/\r\n?/g, "\n");
      const scripts = Store.scripts();
      if (!TC().put(scripts, e.key, L, v.trim() ? v : "", M)) return;
      if (e.kind === "line") ReviewKey.assignId(scripts[e.scriptId]?.beats?.[e.beatId]?.say?.[e.index]);
      if (v.trim()) confirm(L, [e.key]);
      selfEdit = true;
      try { Store.changed(e.scriptId); } finally { selfEdit = false; }
      setStatus(v.trim() ? "done" : "missing");
      grow();
    });
    const r = h("div", { class: "tr-row" + (e.status !== "done" ? " todo" : "") },
      h("div", { class: "tr-what", text: label(e) }),
      h("div", { class: "tr-src", lang: M }, currentLabel, h("div", { dir: "auto", text: e.source }), before),
      h("div", { class: "tr-dst" }, ta),
      h("div", { class: "tr-state" }, chip, ok));
    requestAnimationFrame(grow);
    return r;
  }

  window.TranslateUI = {
    init(S, el) {
      Store = S; root = el;
      el.classList.add("tr");
      Store.on("mode", (m) => { if (m === "translate") render(); });
      Store.on("change", () => { if (!selfEdit && Store.state.mode === "translate") render(); });
      Store.on("saved", () => { writeMeta(); });
    },
    render, confirm, metaChanged, setMain, languageSelect, languageField, writeLanguage,
    get target() { return target; },
    set target(l) { target = l || ""; },
  };

  // every editor edits in the open mod's main language. Registered when this file loads, before the modes' own
  // handlers, so they render in it
  if (window.Store) {
    window.Store.on("pack", (p) => {
      Store = Store || window.Store;
      Store.state.lang = TranslateCore.mainOf(p && p.meta);
      target = ""; pending = false;
    });
  }
})();
