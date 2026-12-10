/* Play mode's quest preview (docs/quests.md, "Try it"): the pack's quests as a new game would have them. The panel
   lists the lines the player could pick now, the spells they could cast and the prompts on actors, and why the others
   don't show; plays a start's story in the play host when its line, spell or prompt is picked, with the version that
   fits the player and the actor now (a creature, or someone a Transform turned, in its type's slot; a menu start
   lists the stories that fit and the player picks), and when the story reaches its end applies the start's "after
   the story" (stage, completion, flags, a transform) and shows the journal. The base game's values a start or a
   transform reads (a quest's stage, a global, a script's property) are set under "The game". The rules are js/quest-core.js's, which the plugin's conditions and
   OStimVN.dll follow. Flags are the play session's (the Flags panel), so a story's `sets` count too. */
(function () {
  "use strict";
  const QC = window.QuestCore;
  let Store, H, ui, state = null, pending = null, opts = { playerSex: "M", hour: 20, followers: {}, gameAtStart: {}, where: {} };
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const h = (...a) => BuildUtil.h(...a);
  const model = () => Store.quests(false);
  const context = () => ({ scripts: Store.scripts(), scenes: Store.state.scenes, npcOf: Store.npc,
    missingNpc: Store.missingNpc, actorTypes: Store.state.actorTypes });
  const titleOf = (id) => {
    const scripts = Store.scripts(), story = scripts[id];
    return (story && BuildUtil.titleOf(CheckCore.effective(scripts, story), Store.state.lang)) || id;
  };

  function fresh() {
    const m = model();
    state = m ? QC.initial(m, { playerSex: opts.playerSex, hour: opts.hour, flags: Object.assign({}, H.flags), followers: opts.followers, external: opts.gameAtStart }) : null;
    if (state) state.where = Object.assign({}, opts.where);
    pending = null;
  }
  /** the session's flags are the quest state's flags */
  function syncIn() { if (state) { state.flags = Object.assign({}, H.flags); state.playerSex = opts.playerSex; state.hour = opts.hour; state.followers = Object.assign({}, opts.followers); state.where = Object.assign({}, opts.where); } }
  function syncOut() { if (state) { H.flags = Object.assign({}, state.flags); if (ui.flagsChanged) ui.flagsChanged(); } }

  /** choice: one of a.choices (a menu start's pick); otherwise the first story that fits */
  function talk(a, choice) {
    const m = model();
    syncIn();
    if (a.event) {
      const { stages, next } = QC.eventStarts(m, state, a.event, a.at, { ...context(), name: a.scriptEvent, busy: !!pending });
      for (const s of stages) state = QC.talk(m, state, s.quest, s.start, "end");
      syncOut();
      if (!next) { render(); return; }
      if (next.quest !== a.quest || next.start !== a.start) choice = undefined;
      a = next;
    }
    const st = m.quests[a.quest]?.starts.find((x) => x.id === a.start);
    if (!st) return;
    if (!QC.storiesOf(st).length) { state = QC.talk(m, state, a.quest, a.start, "end", undefined, undefined, undefined, context()); syncOut(); render(); return; }
    const c = choice || (a.choices && a.choices[0]);
    if (!c || !c.id) { state = QC.talk(m, state, a.quest, a.start, "refused"); render(); return; }
    // The quest speaker and the other required named actors enter together.
    const npc = m.npcs[st.npc] || {};
    const story = CheckCore.effective(Store.scripts(), Store.scripts()[c.id]);
    const order = H.order(story);
    const cast = c.actors || [{ player: true, type: "npc", sex: opts.playerSex }, {
      ...BuildUtil.characterSlot(npc), id: npc.id, name: npc.name, type: a.npcType || QC.actorType(npc),
    }];
    for (const role of c.actors ? [] : CheckCore.castRoles(story)) {
      const binding = story.cast[role];
      if (!binding?.id || binding.optional || cast.length >= 5 || cast.some((x) => x.id?.toLowerCase() === binding.id.toLowerCase())) continue;
      const actor = Store.npc(binding.id);
      cast.push({ ...BuildUtil.characterSlot(actor), id: binding.id, name: actor?.name });
    }
    const bound = CheckCore.bindCast(story, cast);
    const unmatched = cast.map((_, i) => i).filter((i) => !cast[i].player && !Object.values(bound.roles).includes(i));
    pending = { quest: a.quest, start: a.start, story: c.id, picked: c.story, actors: c.actors };
    const pairing = CheckCore.pairingSlots(story.pairing);
    H.names = {};
    H.sexes = c.solo ? [cast[0]] : order.map((role, i) => {
      const actor = cast[role === "player" ? cast.findIndex((x) => x.player) : bound.roles[role] ?? unmatched.shift()];
      if (actor?.name && !story.cast?.[role]?.id) H.names[role] = actor.name;
      return { type: actor?.type || pairing?.[i]?.type || "npc", sex: actor?.sex || pairing?.[i]?.sex || "*",
        ...(c.actors && actor ? { id: actor.id, name: actor.name } : {}) };
    });
    H.pairingFor = c.id;   // the play page keeps this pick (it sets its own only for a story it is not set for)
    render();
    Store.play(c.id, "");
  }
  /** the story on screen ended: completed (its end beat) or not (the scene ended first) */
  function ended(completed, beat) {
    if (!pending || !state) return;
    const m = model(), p = pending;
    pending = null;
    syncIn();
    state = QC.talk(m, state, p.quest, p.start, completed ? "end" : "stopped", p.picked, beat,
      () => titleOf(p.story), context(), p.actors);
    syncOut();
    const story = Store.scripts()[p.picked] || Store.scripts()[p.story];
    const ending = beat && story ? "ended at " + BuildUtil.beatLabel(story, beat) : "reached its end";
    ui.log(`Quest preview · ${titleOf(p.story)} ${completed ? ending : "stopped early"}`, "event");
    open();
  }

  function render() {
    const body = ui.body;
    BuildUtil.clear(body);
    const m = model();
    if (!m || !Object.keys(m.quests).length) {
      body.append(h("p", { text: "This mod has no quests yet. Make one in Quests." }), h("button", { text: "Open Quests", onclick: () => Store.setMode("quest") }));
      return;
    }
    if (!state) fresh();
    const sexSel = h("select", { "aria-label": "Player" }, new Option("Man", "M"), new Option("Woman", "F"));
    sexSel.value = opts.playerSex;
    sexSel.onchange = () => { opts.playerSex = sexSel.value; render(); };
    const hour = h("input", { type: "number", class: "num", min: 0, max: 23, value: opts.hour, "aria-label": "Hour" });
    hour.onchange = () => { const v = Math.max(0, Math.min(23, parseInt(hour.value, 10) || 0)); opts.hour = v; render(); };
    const fol = Object.entries(m.npcs).map(([k, n]) => {
      const cb = h("input", { type: "checkbox", checked: !!opts.followers[k] });
      cb.onchange = () => { if (cb.checked) opts.followers[k] = true; else delete opts.followers[k]; render(); };
      return h("label", { class: "row" }, cb, ` ${n.name || k} follows the player`);
    });
    const restart = h("button", { text: "New game", title: "Reset quests and restore your starting game values. Reset flags separately in the Flags panel." });
    restart.onclick = () => { fresh(); render(); };
    // time passes: a start's "Again" (cooldown) runs out
    const hrs = h("input", { type: "number", class: "num", min: 1, value: 24, "aria-label": "Hours to wait" });
    const waitB = h("button", { text: "Wait", title: "Let game hours pass (a start that rests until later shows again)", disabled: !!pending });
    waitB.onclick = () => { syncIn(); state = QC.wait(state, Math.max(1, parseInt(hrs.value, 10) || 1)); opts.hour = Math.floor(state.hour); render(); };
    body.append(h("div", { class: "row" }, "Player ", sexSel, " Hour ", hour, h("span", { class: "dim", text: "(0-23)" }), restart),
      h("div", { class: "row" }, waitB, hrs, h("span", { class: "dim", text: `hours (day ${(state.day || 0) + 1})` })), ...fol);
    const wh = whereInputs(m);
    if (wh) body.append(wh);
    const game = gameInputs(m);
    if (game) body.append(game);
    const forms = Object.entries(state.forms || {}).filter(([k, t]) => m.npcs[k] && t !== QC.actorType(m.npcs[k]));
    if (forms.length) body.append(h("p", { class: "dim", text: forms.map(([k, t]) => `${QC.npcName(m, k)} is a ${QC.formWords(t).toLowerCase()} now${state.turnBack && state.turnBack[k] ? " (turns back after the next story)" : ""}`).join(". ") }));
    syncIn();
    if (pending) {
      // the story's end is seen from the page (its end event, or the scene ending first): nothing to report by hand
      const title = titleOf(pending.story);
      body.append(h("div", { class: "pl-qwait", role: "status" }, h("p", {}, h("b", { text: "Playing " }), h("span", { text: `"${title}"` })),
        h("p", { class: "dim", text: "When it ends, the quest moves on here. If the scene ends first, nothing changes." })));
    }
    body.append(h("h4", { text: "Lines to pick, spells to cast, prompts on actors, and events" }));
    const av = QC.available(m, state, context());
    const eventBatches = new Map();
    for (const a of av) {
      const eventKey = a.event && `${a.event}:${a.at}:${a.scriptEvent}`;
      if (eventKey && !eventBatches.has(eventKey))
        eventBatches.set(eventKey, QC.eventStarts(m, state, a.event, a.at, { ...context(), name: a.scriptEvent }));
      const { next, why } = eventBatches.get(eventKey) || {};
      const prompt = a.how !== "talk", menu = a.pick === "menu" && a.stories.length > 1;
      const say = a.how === "event" ? `when ${a.say}` : a.how === "spell" ? `cast ${a.say || "…"} (a spell at ${a.npcName})` : a.how === "interact" ? `[${a.say || "…"}] (a prompt on ${a.npcName})` : `"${a.say || "…"}"`;
      const plays = !a.stories.length ? (prompt ? "no story: only the end applies" : "no story: the reply is all")
        : !a.choices.length ? `no story has a version for them now: ${prompt ? "a notice says no" : "they refuse"}`
        : menu ? `a menu lists ${a.choices.map((c) => titleOf(c.id || c.story)).join(", ")}` : `plays ${titleOf(a.choices[0].id)}`;
      const hiddenBecause = a.blocked ? `Doesn't show because ${a.blocked}.` : "Doesn't show. Unmet requirements: " + a.why.join(" · ");
      const box = h("div", { class: "pl-qline " + (a.shown ? "on" : "off") + (ui.focus && ui.focus.quest === a.quest && ui.focus.start === a.start ? " sel" : "") },
        h("div", {}, a.how === "event" && !a.npc ? null : h("b", { text: (a.how === "talk" ? "Player to " : "") + a.npcName + (a.how === "event" ? " near, " : ": ") }), h("span", { class: "say", text: say })),
        h("div", { class: "why", text: a.shown ? why || plays : hiddenBecause }));
      const canFire = !why && (!next || (next.quest === a.quest && next.start === a.start));
      if (a.shown && canFire) {
        const label = a.scriptEvent ? "Fire event" : a.how === "talk" ? "Talk" : a.how === "event" ? "It happens" : a.say || "Interact";
        const tip = a.how === "event" ? `In game it starts by itself ${a.say.replace(/^it is/, "at")}` : a.how === "spell" ? `Cast ${a.say} at ${a.npcName}` : a.how === "interact" ? `Look at ${a.npcName} and press the prompt` : `Talk to ${a.npcName} and pick the line`;
        if (menu && a.choices.length > 1) {
          // the overlay's menu: "Which story do you want to play?"
          const row = h("div", { class: "row pl-qmenu" }, h("span", { class: "dim", text: `${label}: which story do you want to play?` }));
          for (const c of a.choices) row.append(h("button", { class: "primary", text: titleOf(c.id || c.story), disabled: !!pending, title: `${tip}, then pick ${titleOf(c.id || c.story)}`, onclick: () => talk(a, c) }));
          box.append(row);
        } else box.append(h("button", { class: "primary", text: label, disabled: !!pending, title: tip, onclick: () => talk(a) }));
      }
      body.append(box);
    }
    body.append(h("h4", { text: "Journal" }));
    const j = QC.journal(m, state);
    if (!j.length) body.append(h("p", { class: "dim", text: "No quest has started." }));
    for (const q of j) {
      body.append(h("div", { class: "pl-qj" },
        h("div", { class: "t" + (q.completed ? " done" : ""), text: `${q.title} (stage ${q.stage}${q.completed ? ", completed" : ""})` }),
        ...q.entries.map((e) => h("div", { class: "e", text: e.text })),
        ...q.objectives.map((o) => h("div", { class: "o " + o.state, text: (o.state === "done" ? "✓ " : "• ") + o.text + (o.target ? ` (marker: ${o.target})` : "") }))));
    }
    const aff = Object.entries(state.affection || {});
    if (aff.length) body.append(h("h4", { text: "Affection" }), h("p", { class: "dim", text: aff.map(([k, v]) => `${QC.npcName(m, k)}: ${v}` + (state.ranks && state.ranks[k] ? ` (${QC.RANK_WORDS[state.ranks[k]]})` : "")).join(", ") }));
    const fl = Object.entries(state.flags);
    if (fl.length) body.append(h("h4", { text: "Flags" }), h("p", { class: "dim", text: fl.map(([k, v]) => `${k} = ${v}`).join(", ") }));
    body.append(h("h4", { text: "What happened" }), h("div", { class: "pl-qlog" }, ...state.log.slice(-40).map((l) => h("div", { text: l }))));
  }

  /** where the player is (when.where): shown only when a start asks about the place or the situation */
  function whereInputs(m) {
    const starts = Object.values(m.quests).flatMap((q) => q.starts || []).filter(isObj);
    const used = starts.some((st) => QC.isEvent(st) || isObj(st.when?.where));
    if (!used) return null;
    const w = opts.where, set = (k, v) => { if (v === "" || v === false || v == null) delete w[k]; else w[k] = v; render(); };
    const sel = (aria, list, value, on) => { const e = h("select", { "aria-label": aria }, ...list.map(([v, t]) => new Option(t, v))); e.value = value; e.onchange = () => on(e.value); return e; };
    const places = new Set([...starts.flatMap((st) => st.when?.where?.places || []).filter((p) => QC.CHAR.test(p)), ...Object.keys(QC.PLACES)]);
    const place = sel("Place", [["", "Somewhere else"], ...Array.from(places, (p) => [p, Store.placeName(p)])], w.place || "", (v) => set("place", v));
    for (const option of place.options) {
      if (QC.CHAR.test(option.value)) Store.resolvePlaceName(option.value).then((name) => { option.textContent = name; });
    }
    const cb = (k, t) => { const c = h("input", { type: "checkbox", checked: !!w[k] }); c.onchange = () => set(k, c.checked); return h("label", { class: "row" }, c, " " + t); };
    const weather = sel("Weather", Object.keys(QC.WEATHERS).map((k) => [k, QC.WEATHERS[k][1]]), w.weather || "clear", (v) => set("weather", v === "clear" ? "" : v));
    const dist = sel("Distance", [["", "Actors are near (300 units)"], ["1000", "Actors are 1000 units away"], ["3000", "Actors are far (3000 units)"]], w.distance == null ? "" : String(w.distance), (v) => set("distance", v ? +v : ""));
    return h("details", { class: "pl-qgame", open: true }, h("summary", { text: "Where the player is" }),
      h("div", { class: "row" }, "At ", place, weather), cb("indoors", "Indoors"), cb("sneaking", "Sneaking"), cb("riding", "On a horse"), cb("fighting", "In a fight"), dist);
  }
  /** the base game's values the quests read: another quest's stage, a global, a script's property (a transform's
      "only if"). Unset, a stage or a global is 0 and a property fails. */
  function gameInputs(m) {
    const keys = new Map();
    for (const [qk, q] of Object.entries(m.quests)) for (const st of q.starts || []) {
      if (!isObj(st)) continue;
      const w = st.when || {}, t = st.onEnd && isObj(st.onEnd.transform) ? st.onEnd.transform : null, rq = t && isObj(t.requires) ? t.requires : {};
      for (const k of Object.keys(w.quests || {}).concat(Object.keys(rq.quests || {}))) if (!m.quests[k]) keys.set(k, { label: `${k}: stage`, stage: true });
      for (const k of Object.keys(w.globals || {}).concat(Object.keys(rq.globals || {}))) keys.set(k, { label: `${k}: global` });
      if (isObj(rq.property)) keys.set(`${rq.property.quest}:${rq.property.script}.${rq.property.name}`, { label: `${rq.property.script}.${rq.property.name}`, prop: true });
    }
    if (!keys.size) return null;
    const rows = [...keys].map(([k, { label, stage, prop }]) => {
      const liveKey = stage ? QC.externalKey(state.external, k) : k;
      const value = state.external[liveKey];
      const inp = prop ? h("input", { type: "checkbox", checked: !!value }) : h("input", { type: "number", class: "num", value: value ?? 0, "aria-label": label });
      inp.onchange = () => {
        const startKey = stage ? QC.externalKey(opts.gameAtStart, k) : k;
        opts.gameAtStart[startKey] = state.external[liveKey] = prop ? inp.checked : +inp.value || 0;
        render();
      };
      return h("label", { class: "row" }, inp, " " + label + (prop ? " is true" : ""));
    });
    return h("details", { class: "pl-qgame", open: true }, h("summary", { text: "The game (other quests, globals, script values)" }), ...rows);
  }

  function open(quest, start) {
    const m = model();
    if (m) Store.loadCastNpcs([], QC.summonBases(m).map((id) => ({ id }))).then((updated) => {
      if (updated && model() === m && state) render();
    });
    if (quest) ui.focus = { quest, start };
    ui.panel.hidden = false; ui.button.setAttribute("aria-pressed", "true");
    if (ui.others) ui.others();
    render();
    Store.emit("quest-preview", { quest: quest || "", start: start || "" });
  }

  window.PlayQuest = {
    /** u: { button, panel, body, close, log, flagsChanged, others } from play.js */
    init(store, host, u) {
      Store = store; H = host; ui = u;
      ui.button.onclick = () => { if (ui.panel.hidden) open(); else { ui.panel.hidden = true; ui.button.setAttribute("aria-pressed", "false"); } };
      ui.close.onclick = () => { ui.panel.hidden = true; ui.button.setAttribute("aria-pressed", "false"); };
      Store.on("pack", () => { state = null; pending = null; opts.followers = {}; opts.gameAtStart = {}; opts.where = {}; if (!ui.panel.hidden) render(); });
      Store.on("quests", () => { state = null; pending = null; });
    },
    open,
    /** the play host's events (play.js hooks.onEvent): the story's end */
    onEvent(a) { if (pending && a && a.kind === "end") ended(!!a.completed, a.beat); },
    /** the scene ended from outside before the story's end */
    onEnded() { if (pending) ended(false); },
    state: () => state,
  };
})();
