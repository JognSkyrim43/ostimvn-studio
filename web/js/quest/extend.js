/* Extend a mod (docs/extend-a-mod.md): a pack's quests hook into another installed mod's quests, characters, globals,
   factions and dialogue without copying them. The other mod's plugin is read from the enabled mods
   (GET /api/studio/plugins, /api/studio/plugin) with js/plugin-read.js; what the author uses goes into quests.json as
   form ids ("<plugin>|<6 hex>"): when.quests / when.globals / when.factions on a start, a quest's startsAfter, a
   start's onEnd.globals, actors. The export makes that plugin a master of the pack's plugin (js/esp.js).
   A stage whose script starts the mod's own sex scene (its fragment, followed through the mod's loose scripts by
   js/pex-read.js, GET /api/studio/script) gets a suggestion: let the player choose "Play the original scene (<mod>)"
   or "Play the new scene (OStim VN)", and a button that hands the start's ending "original" over to that stage.
   Plain script; quest.js calls window.QuestExtend. */
(function () {
  "use strict";
  const QC = window.QuestCore;
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  const cache = new Map();   // plugin name (lower case) -> Promise<index>
  let forms = new Map();     // "<plugin>|<id>" (lower case) -> { kind, label } of the loaded plugins
  const scripts = new Map(); // the .pex reads (js/pex-read.js findScene's cache), shared by every plugin
  const scenes = new Map();  // "<quest id>|<stage>" -> Promise<{ kind, via, strings } | null>

  /** does this stage start the mod's own scene? (its fragment, through the mod's loose scripts) */
  function sceneAt(it, s) {
    if (!s.fragment || !window.PexRead) return Promise.resolve(null);
    const k = it.id + "|" + s.stage;
    if (!scenes.has(k)) {
      const get = async (name) => {
        const r = await fetch("/api/studio/script?name=" + encodeURIComponent(name));
        return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
      };
      scenes.set(k, window.PexRead.findScene(get, s.fragment.script, s.fragment.fn, { cache: scripts }).catch(() => null));
    }
    return scenes.get(k);
  }
  /** the mod's name for the choice's wording: "Amorous Adventures" */
  function modName(x) {
    return String(x.name || x.plugin || "the mod").replace(/\.(esp|esm|esl)$/i, "");
  }

  /** a plugin's index (read once per page) */
  function load(Store, name) {
    const k = String(name).toLowerCase();
    if (!cache.has(k)) {
      const p = (async () => {
        const r = await fetch("/api/studio/plugin?name=" + encodeURIComponent(name));
        if (!r.ok) { let msg = r.status + " " + r.statusText; try { msg = (await r.json()).error || msg; } catch (e) { /* not json */ } throw new Error(msg); }
        const bytes = new Uint8Array(await r.arrayBuffer());
        const index = await window.PluginRead.read(bytes, { name, inflate: typeof DecompressionStream === "function" ? window.PluginRead.browserInflate : null });
        for (const [id, f] of window.PluginRead.forms(index)) forms.set(id, f);
        return index;
      })();
      p.catch(() => cache.delete(k));
      cache.set(k, p);
    }
    return cache.get(k);
  }
  /** "Hunting The Huntress (quest)" for a form id of a loaded plugin, else "" */
  function label(id) {
    const f = forms.get(String(id).toLowerCase());
    return f ? f.label : "";
  }

  /** the left column's part: which mod this pack extends, and the buttons */
  function side(ctx) {
    const { m, changed } = ctx;
    const box = h("div", { class: "qm-ext" });
    const unavailable = ctx.Store.state.snapshot?.pluginBrowserUnavailable;
    if (isObj(m.extends) && m.extends.plugin) {
      const x = m.extends;
      const rm = h("button", { class: "x", text: "×", title: "Stop extending it (the hooks you made stay)", "aria-label": "Stop extending " + x.plugin });
      rm.onclick = () => { delete m.extends; changed(true); };
      box.append(h("div", { class: "qm-person" }, h("span", { class: "ti", text: x.name || x.plugin, title: x.plugin }), rm),
        h("p", { class: "qm-help pad", text: `Its plugin ${x.plugin} is a master of yours: players need that mod, and your mod ships none of its files.` }),
        h("button", { class: "add qm-ext-browse", text: "Browse its quests, people, globals…", disabled: !!unavailable, onclick: () => browse(ctx) }));
    } else {
      box.append(h("p", { class: "qm-help pad", text: "Add your stories to another mod's quests and people (an extension of it). Your mod ships none of its files." }),
        h("button", { class: "add qm-ext-pick", text: "+ Extend a mod", disabled: !!unavailable, onclick: () => pickPlugin(ctx) }));
    }
    if (unavailable) box.append(h("p", { class: "qm-help pad", text: unavailable }));
    return box;
  }

  /** the installed plugins to pick from */
  function pickPlugin(ctx) {
    const { m, changed, Store } = ctx;
    const q = h("input", { placeholder: "Filter, e.g. Amorous", "aria-label": "Filter plugins" });
    const list = h("div", { class: "qm-found", role: "list" }), note = h("p", { class: "dim", text: "Reading the enabled mods…" });
    const d = U().dialog("Extend a mod", h("div", { class: "md-col" }, h("p", { class: "qm-help", text: "Pick the plugin of the mod you want to add stories to. The Studio reads it (it never changes it)." }), q, note, list),
      [h("span", { class: "grow" }), h("button", { text: "Cancel", onclick: () => d.close() })]);
    let all = [];
    const fill = () => {
      U().clear(list);
      const f = q.value.trim().toLowerCase();
      const shown = all.filter((p) => !f || p.name.toLowerCase().includes(f) || String(p.mod).toLowerCase().includes(f)).slice(0, 200);
      note.textContent = all.length ? `${shown.length} of ${all.length} plugins.` : "No plugins in the enabled mods (Settings: the game's Data folder or MO2 profile).";
      for (const p of shown) {
        const b = h("button", { class: "qm-pick", role: "listitem" }, h("b", { text: p.name }), h("span", { class: "dim", text: ` ${p.mod}, ${Math.max(1, Math.round(p.size / 1024))} KB` }));
        b.onclick = () => {
          if (p.name.toLowerCase() === String(m.plugin).toLowerCase()) { note.textContent = "That is your own plugin."; return; }
          m.extends = { plugin: p.name, name: p.mod };
          d.close(); changed(true); browse(ctx);
        };
        list.append(b);
      }
    };
    q.oninput = fill;
    (async () => {
      try { all = await Store.api("/api/studio/plugins"); } catch (e) { note.textContent = "No plugin list: " + e.message; return; }
      all = Array.isArray(all) ? all : [];
      fill();
    })();
    q.focus();
  }

  const TABS = [["quests", "Quests"], ["npcs", "People"], ["globals", "Globals"], ["factions", "Factions"], ["topics", "Dialogue"]];

  /** the other mod's forms, each with what it can do for the open quest and start */
  async function browse(ctx) {
    const { m, Store } = ctx;
    const x = m.extends;
    if (!isObj(x) || !x.plugin) return;
    const body = h("div", { class: "md-col qm-extbody" });
    const note = h("p", { class: "dim", text: `Reading ${x.plugin}…` });
    body.append(note);
    const d = U().dialog(`Extend ${x.name || x.plugin}`, body, [h("span", { class: "grow" }), h("button", { text: "Done", onclick: () => d.close() })]);
    d.box.classList.remove("md-small");
    let index;
    try { index = await load(Store, x.plugin); } catch (e) { note.textContent = `${x.plugin} doesn't read: ${e.message}`; return; }
    let tab = "quests";
    const filter = h("input", { placeholder: "Filter", "aria-label": "Filter" });
    const tabs = h("div", { class: "qm-seg", role: "tablist", "aria-label": "What to browse" });
    const list = h("div", { class: "qm-extlist" });
    const target = h("p", { class: "qm-help" });
    U().clear(body);
    body.append(h("p", { class: "qm-help", text: `${x.plugin}: ${index.quests.length} quests, ${index.npcs.length} people, ${index.globals.length} globals, ${index.factions.length} factions, ${index.topics.length} dialogue topics. Masters: ${index.masters.join(", ") || "none"}.` }),
      target, h("div", { class: "qm-row" }, tabs, filter), list);
    const draw = () => {
      const ctxNow = ctx.current();
      target.textContent = ctxNow.q ? `Hooks go into the quest "${ctxNow.q.title || ctxNow.qk}"` + (ctxNow.st ? ` and its start "${QC.wordOf(ctxNow.st) || ctxNow.st.id}".` : ". Pick a start in the quest to hook its line too.") : "Make a quest first: the hooks go into it.";
      U().clear(tabs);
      for (const [k, t] of TABS) {
        const b = h("button", { class: k === tab ? "on" : "", role: "tab", "aria-selected": String(k === tab), text: `${t} (${index[k].length})` });
        b.onclick = () => { tab = k; draw(); };
        tabs.append(b);
      }
      U().clear(list);
      const f = filter.value.trim().toLowerCase();
      const hit = (...s) => !f || s.some((v) => String(v || "").toLowerCase().includes(f));
      const rows = index[tab].filter((it) => hit(it.edid, it.title, it.name, it.text, it.id, ...(it.stages || []).map((s) => (s.journal || []).join(" ")))).slice(0, 150);
      if (!rows.length) list.append(h("p", { class: "dim pad", text: "Nothing here." }));
      for (const it of rows) list.append(row(ctx, tab, it, index, draw));
    };
    filter.oninput = draw;
    draw();
    filter.focus();
  }

  /** a button that applies a hook and says so */
  function act(text, title, fn, disabled) {
    const b = h("button", { class: "qm-extact", text, title: title || "", disabled: !!disabled });
    b.onclick = () => { fn(); b.textContent = "✓ " + text; b.disabled = true; };
    return b;
  }

  function row(ctx, tab, it, index, redraw) {
    const { m, changed } = ctx;
    const cur = ctx.current(), q = cur.q, st = cur.st;
    const noQ = !q ? "Make a quest first" : "", noSt = !st ? "Pick a start in the quest first (its card)" : "";
    const id = it.id;
    const head = (a, b) => h("div", { class: "qm-extrow-head" }, h("b", { text: a }), h("span", { class: "dim", text: " " + b }));
    if (tab === "quests") {
      const box = h("div", { class: "qm-extrow" }, head(it.title || it.edid, `${it.edid} · ${id}`));
      for (const s of it.stages) {
        const j = s.journal.join(" ");
        const theirs = h("div", { class: "qm-help qm-exttheirs", hidden: true });
        sceneAt(it, s).then((sc) => {
          if (!sc) return;
          const name = modName(m.extends || {}), tags = [...new Set(sc.strings.filter((t) => /^[A-Za-z0-9]+_[A-Za-z0-9_]+$/.test(t)))].slice(0, 3);
          const orig = `Play the original scene (${name})`, mine = "Play the new scene (OStim VN)";
          theirs.hidden = false;
          theirs.append(h("b", { text: `Stage ${s.stage} plays ${name}'s own sex scene` }),
            h("span", { text: ` (${sc.kind}: ${sc.via.slice(1).join(" → ")}${tags.length ? "; " + tags.join(", ") : ""}). If your story plays at this point too, a suggestion: let the player choose between "${orig}" and "${mine}", so neither replaces the other. "Original" ends your story on a beat "original"; the button below makes that ending set their quest to stage ${s.stage} once your scene is over, so their own scene plays.` }),
            act("Hand \"original\" over to this stage", `endings.original: when the start's story ends on its beat "original", OStimVN.dll sets ${it.edid} to stage ${s.stage} after your scene. Then add to your story the choices "${orig}" (to an end beat "original") and "${mine}"`, () => {
              st.endings = Object.assign({}, isObj(st.endings) ? st.endings : {});
              st.endings.original = Object.assign({}, isObj(st.endings.original) ? st.endings.original : {});
              st.endings.original.quests = Object.assign({}, isObj(st.endings.original.quests) ? st.endings.original.quests : {}, { [id]: s.stage });
              changed(true);
            }, noSt));
        });
        box.append(h("div", { class: "qm-extstage" }, h("span", { class: "qm-tag", text: "stage " + s.stage }), h("span", { class: "qm-extj", text: j || "(no journal text)" }),
          act("Start my quest at this stage", "Your quest starts (its first stage) once theirs reaches this stage", () => {
            q.startsAfter = Object.assign({}, isObj(q.startsAfter) ? q.startsAfter : {}, { [id]: ">=" + s.stage });
            q.startsWithGame = false; changed(true);
          }, noQ),
          act("Line shows from this stage", "The start's line (or prompt) shows only while their quest is at this stage or later", () => {
            st.when.quests = Object.assign({}, isObj(st.when.quests) ? st.when.quests : {}, { [id]: ">=" + s.stage }); changed(true);
          }, noSt)));
        box.append(theirs);
      }
      return box;
    }
    if (tab === "npcs") {
      const have = Object.keys(m.npcs).find((k) => String(m.npcs[k].id || "").toLowerCase() === id.toLowerCase());
      return h("div", { class: "qm-extrow" }, head(it.name || it.edid, `${it.edid} · ${id}${it.female === true ? " · woman" : it.female === false ? " · man" : ""}`),
        act(have ? "An actor already" : "Add as an actor", "Your quests can talk to them and mark them on the map", () => { addActor(m, it); changed(true); }, have ? "already" : ""));
    }
    if (tab === "globals") {
      const val = h("input", { type: "number", class: "num", value: 1, "aria-label": "Value" });
      return h("div", { class: "qm-extrow" }, head(it.edid, `${id} · now ${it.value}`),
        h("div", { class: "qm-row" }, h("span", { class: "dim", text: "Value" }), val,
          act("Line shows only if at least", "when.globals: the line shows while the global is at least this value", () => { st.when.globals = Object.assign({}, st.when.globals || {}, { [id]: ">=" + (+val.value || 0) }); changed(true); }, noSt),
          act("After the story, set it to", "onEnd.globals: OStimVN.dll sets their global when the story reaches its end", () => { st.onEnd.globals = Object.assign({}, st.onEnd.globals || {}, { [id]: +val.value || 0 }); changed(true); }, noSt),
          act("After the story, days passed + value", "onEnd.globals \"days+N\": a cooldown their mod checks against GameDaysPassed", () => { st.onEnd.globals = Object.assign({}, st.onEnd.globals || {}, { [id]: "days+" + Math.abs(+val.value || 0) }); changed(true); }, noSt)));
    }
    if (tab === "factions") {
      return h("div", { class: "qm-extrow" }, head(it.name || it.edid, `${it.edid} · ${id}`),
        act("Line shows only if the actor is in it", "when.factions >=0: the actor's rank in it (-1 is not in it)", () => { st.when.factions = Object.assign({}, st.when.factions || {}, { [id]: ">=0" }); changed(true); }, noSt),
        act("…and not if in it", "when.factions <0", () => { st.when.factions = Object.assign({}, st.when.factions || {}, { [id]: "<0" }); changed(true); }, noSt));
    }
    // dialogue topics: who says it, when; a new line for that person with the same stage conditions
    const who = it.speakers.map((s) => label(s) || s);
    const when = it.stages.map((s) => `${label(s.quest) || s.quest} ${s.op} ${s.value}`);
    const box = h("div", { class: "qm-extrow" }, head(it.text ? `"${it.text}"` : "(no player line)", `${it.edid}${it.speakers.length ? " · said to " + who.join(", ") : ""}${when.length ? " · when " + when.join(", ") : ""}`));
    for (const sp of it.speakers.slice(0, 3)) {
      const name = label(sp) || sp;
      box.append(act(`New line for ${name}`, "A new start in your quest: a line to pick when talking to them, with this topic's stage conditions (their topic is left as it is)", () => {
        const k = addActor(m, (index.npcs.find((n) => n.id.toLowerCase() === sp.toLowerCase())) || { id: sp, name: name });
        let sid = "talk", n = 2; while (q.starts.some((x) => x.id === sid)) sid = "talk-" + n++;
        const nst = { id: sid, npc: k, say: "", reply: "", when: {}, onEnd: {} };
        const first = QC.firstStage(q); if (first != null) nst.when.stage = first;
        for (const c of it.stages) if (c.op && Number.isFinite(c.value)) nst.when.quests = Object.assign({}, nst.when.quests || {}, { [c.quest]: (c.op === "==" ? "" : c.op) + c.value });
        q.starts.push(nst); ctx.select(nst.id); changed(true); redraw();
      }, noQ));
    }
    return box;
  }

  /** the actor key of a character (added when new) */
  function addActor(m, n) {
    const have = Object.keys(m.npcs).find((k) => String(m.npcs[k].id || "").toLowerCase() === n.id.toLowerCase());
    if (have) return have;
    let base = String(n.name || n.edid || "npc").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
    if (!/^[a-z]/.test(base)) base = "npc" + (base ? "-" + base : "");
    let k = base, i = 2; while (m.npcs[k]) k = base + "-" + i++;
    const a = { id: n.id, name: n.name || n.edid || n.id, unique: true };
    if (typeof n.female === "boolean") a.female = n.female;
    m.npcs[k] = a;
    return k;
  }

  window.QuestExtend = { side, browse, load, label, pickPlugin };
})();
