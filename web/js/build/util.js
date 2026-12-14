/* Build mode helpers: DOM builder, translatable text, story order, scene reachability, map editors. */
(function () {
  "use strict";
  const U = window.BuildUtil = {};
  // the languages the Studio offers (a new mod's main language, the Translate screen's languages)
  U.LANGS = { en: "English", ru: "Russian", de: "German", fr: "French", es: "Spanish", it: "Italian", pt: "Portuguese", pl: "Polish",
    cs: "Czech", uk: "Ukrainian", tr: "Turkish", ja: "Japanese", ko: "Korean", zh: "Chinese" };
  U.langName = (l) => U.LANGS[l] || l;
  // the open mod's main language (pack.json "language"; packs without one are English): every text is written in it
  U.mainLang = () => (window.TranslateCore ? TranslateCore.mainOf(Store.state.pack && Store.state.pack.meta) : "en");

  // ---- furniture (setup.furniture: false = no furniture, { type, radius, required } = that furniture, unset = OStim decides)
  const FURN_WORDS = { singlebed: "single bed", doublebed: "double bed", cookingpot: "cooking pot", craftingtable: "crafting table" };
  U.furnitureName = (t) => FURN_WORDS[String(t).toLowerCase()] || String(t).toLowerCase();
  // the furniture types to offer: those the scene list has (with "bed" for its sub-types), else base OStim's
  U.furnitureTypes = () => {
    const set = new Set();
    for (const sc of Object.values(Store.state.scenes || {})) if (sc && typeof sc.furniture === "string" && sc.furniture) set.add(sc.furniture.toLowerCase());
    if ([...set].some((t) => /bed$/.test(t))) set.add("bed");
    const list = set.size ? [...set] : ["bed", "chair", "bench", "table", "shelf", "wall", "cookingpot"];
    return list.sort((a, b) => (a === "bed" ? -1 : b === "bed" ? 1 : a.localeCompare(b)));
  };
  U.storyFurniture = (s) => { const e = CheckCore.effective(Store.scripts(), s) || s; return e && e.setup ? e.setup.furniture : undefined; };
  U.placeName = (f) => (f === false ? "No furniture" : CheckCore.isBedSnap(f) ? "Bed if free, else the floor" : f && typeof f === "object" && f.type ? `A ${U.furnitureName(f.type)} nearby` + (f.required ? " (required)" : "") : "OStim decides");
  /** "Snap to nearby bed if free" (docs/reference.md section 10): a checkbox and its radius. f: the story's own
      setup.furniture; put(v): writes setup.furniture (undefined removes it). Off for other furniture or a required bed:
      the author chose those. -> [label, radius input or null] */
  U.bedSnapControl = (f, put) => {
    const on = CheckCore.isBedSnap(f);
    const other = !on && f && typeof f === "object";
    const box = h("input", { type: "checkbox", checked: on, disabled: !!other, onchange: () => {
      put(box.checked ? { type: "bed", radius: CheckCore.BED_SNAP_RADIUS, required: false } : undefined);
    } });
    const label = h("label", { class: "chk bed-snap", title: other
      ? "The story already uses " + (f.required ? "a required " : "a ") + U.furnitureName(f.type || "furniture") + ". Choose OStim decides or No furniture first."
      : "Starts on the nearest free bed or bedroll within the radius, on the same floor; with none free, the same scene plays on the floor where the actors stand." },
      box, "Snap to nearby bed if free");
    if (!on) return [label, null];
    const radius = h("input", { type: "number", class: "num", min: 1, step: 64, value: f.radius == null ? "" : f.radius, placeholder: "1500",
      "aria-label": "Bed search radius in game units", title: "How far to look for a free bed, in game units (512 is about one room)",
      onchange: () => { const v = Number(radius.value); put(Object.assign({}, f, radius.value === "" ? { radius: undefined } : v > 0 ? { radius: v } : {})); } });
    return [label, h("label", { class: "bed-snap-radius" }, "within", radius, "units")];
  };
  U.sceneFurniture = (id) => { const sc = Store.state.scenes[id]; return sc && typeof sc.furniture === "string" ? sc.furniture.toLowerCase() : ""; };

  // The DLL ignores unknown names and counts aliases of the player as one actor.
  U.positionRoles = (s, includeUnassigned = false) => {
    const roles = (s.watch ? [] : ["player"]).concat(CheckCore.castRoles(s));
    const positions = Array.isArray(s.setup?.positions) ? s.setup.positions : [];
    const order = new Map();
    for (const role of positions) {
      const actor = s.cast?.[role]?.id === "player" ? "player" : role;
      if (roles.includes(actor) && !order.has(actor)) order.set(actor, role);
    }
    if (includeUnassigned) for (const role of roles) if (!order.has(role)) order.set(role, role);
    return [...order.values()];
  };

  U.npcDetails = (npc) => {
    const [plugin] = String(npc.id || "").split("|");
    const official = /^(Skyrim|Update|Dawnguard|HearthFires|Dragonborn)\.esm$/i.test(plugin);
    const winner = npc.by || npc.overrides?.at(-1);
    return [official ? `Base game · ${plugin}` : plugin && "Record from " + plugin,
      winner && winner.toLowerCase() !== plugin.toLowerCase() ? "Winning override · " + winner : "",
      npc.follower ? "Potential follower" : "",
      typeof npc.location === "string" ? npc.location : ""].filter(Boolean).join(" · ");
  };
  U.npcTechnicalDetails = (npc) => {
    const [plugin] = String(npc.id || "").split("|");
    const overrides = npc.overrides || (npc.by && npc.by.toLowerCase() !== plugin.toLowerCase() ? [npc.by] : []);
    return [npc.id, overrides.length ? "Changed by " + overrides.slice().reverse().join(", ") : ""].filter(Boolean).join(" · ");
  };
  U.characterType = (npc) => npc?.type?.toLowerCase() || QuestCore.guessType(npc?.raceEditorId || npc?.race, Store.state.actorTypes) || "npc";
  U.questStartsFor = (story, sid) => {
    const id = sid || Object.entries(Store.scripts()).find(([, entry]) => entry === story)?.[0];
    if (!id) return [];
    const main = story?.versionOf || id;
    return Object.values(Store.quests(false)?.quests || {}).flatMap((quest) => (quest.starts || [])
      .filter((start) => QuestCore.storiesOf(start).some((key) => key === id || key === main)));
  };
  U.questSpeaker = (story, sid) => {
    const actors = new Set(U.questStartsFor(story, sid).map((start) => start.npc));
    return actors.size === 1 ? Store.quests(false)?.npcs[[...actors][0]] : null;
  };
  U.questSummons = (story, sid) => {
    const results = new Map();
    for (const start of U.questStartsFor(story, sid))
      for (const summon of QuestCore.summonList(start.summon))
        if (typeof summon?.as === "string" && CheckCore.ROLE.test(summon.as) && QuestCore.CHAR.test(summon.base))
          results.set(JSON.stringify([summon.as, summon.base.toLowerCase()]), summon);
    return [...results.values()];
  };
  const roleLabels = { player: "Player", partner: "Partner", partner2: "Partner 2", partner3: "Partner 3", narrator: "Narrator" };
  U.partnerRole = (story, role) => {
    if (!story || Object.hasOwn(story.cast || {}, role) || !/^partner[2-9]?$/.test(role)) return null;
    const order = U.positionRoles(story, true);
    const slots = CheckCore.sceneSlots(CheckCore.firstScene(story, Store.state.scenes)?.[1]);
    const seating = order.length === slots.length && order.length ? U.castSeating(story, order, slots).order : null;
    const others = (seating ? seating.map((i) => order[i]) : order)
      .filter((r) => r !== "player" && story.cast?.[r]?.id !== "player");
    return others[(Number(role.slice(7)) || 1) - 1] || null;
  };
  U.roleName = (story, role, sid) => {
    const c = story?.cast?.[role];
    if (role === "player" || c?.id === "player") return "Player";
    const npc = Store.npc(c?.id);
    if (c) return (c.name && U.textIn(c.name, Store.state.lang || U.mainLang())) || npc?.name || (/^actor\d+$/.test(role) ? "Actor " + role.slice(5) : roleLabels[role] || role);
    if (role === "partner" && !CheckCore.castRoles(story).length) return U.questSpeaker(story, sid)?.name || "Partner";
    const bound = U.partnerRole(story, role);
    if (story?.cast?.[bound]?.id) return U.roleName(story, bound, sid);
    return roleLabels[role] || (/^actor\d+$/.test(role) ? "Actor " + role.slice(5) : role);
  };
  U.newCastRole = (cast, actor) => {
    const base = StudioNames.slug(actor?.name, 42).replace(/^[^a-z]+/, "") || "actor";
    let role = base, i = base === "actor" ? 0 : 1;
    while (role === "actor" || CheckCore.WHO.test(role) || Object.hasOwn(cast, role)) role = base + ++i;
    return role;
  };
  U.characterSlot = (npc) => {
    if (!npc) return null;
    const type = U.characterType(npc);
    return { type, sex: type !== "npc" || npc.female == null ? "*" : npc.female ? "F" : "M" };
  };
  U.authoredPairing = (slots) => CheckCore.pairingValue(slots.map((slot) =>
    slot.type === "npc" ? slot : { type: slot.type }));
  U.castSeating = (s, roles, slots, speaker) => {
    const pairing = CheckCore.seatedSlots(Store.scripts(), s, Store.state.scenes);
    const template = slots.length === roles.length ? slots : pairing || [];
    const actors = roles.map((role, i) => {
      const id = s.cast?.[role]?.id;
      const npc = id ? Store.npc(id) : role === "partner" ? speaker : null;
      const player = role === "player" || id === "player";
      const type = player && template.some((slot) => slot.type === "npc") ? "npc" : template[i]?.type || "npc";
      return { player, id: id || npc?.id || "", ...(U.characterSlot(npc) || { type, sex: "*" }) };
    });
    const seated = CheckCore.seatOrder(s, actors, { pairing, start: slots });
    const byPairing = !seated.order && pairing ? CheckCore.seatOrder(s, actors, { pairing }).order : null;
    return { ...seated, slots: actors.map((a, i) => {
      const slot = (seated.order || byPairing)?.indexOf(i) ?? i;
      const hint = (byPairing ? pairing : template)[slot];
      const sex = hint?.type === a.type && hint.sex !== "*" ? hint.sex : pairing?.[slot]?.type === a.type ? pairing[slot].sex : "*";
      return { type: a.type, sex: a.sex !== "*" ? a.sex : sex || "*" };
    }) };
  };
  U.castLabel = (s, id) => {
    const bound = CheckCore.castRoles(s).filter((r) => s.cast[r]?.id);
    if (bound.length) return (s.watch ? [] : ["Player"]).concat(bound.map((r) => U.roleName(s, r, id))).join(" + ");
    const npc = !s.watch && !CheckCore.castRoles(s).length && U.questSpeaker(s, id);
    return npc?.name ? "Player + " + npc.name : "";
  };

  // h("div", { class: "x", onclick: fn, title: "t" }, child, ...) ; children: node | string | array | null
  U.h = function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "text") el.textContent = v;
      else if (k in el && k !== "list") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c.nodeType ? c : document.createTextNode(String(c))); };
    kids.forEach(add);
    return el;
  };
  const h = U.h;
  U.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  U.clone = (o) => JSON.parse(JSON.stringify(o));

  /** A cast role can appear in dialogue, positioning, conditions and actor-keyed beat settings. */
  U.remapRole = function (s, from, to) {
    const role = (r) => r === from ? to : r;
    const keys = (owner, k) => {
      if (U.isObj(owner?.[k]) && Object.hasOwn(owner[k], from)) {
        owner[k] = Object.fromEntries(Object.entries(owner[k]).map(([r, v]) => [role(r), v]));
      }
    };
    const text = (owner, k) => {
      const replace = (v) => typeof v === "string" ? v.replaceAll(`{${from}}`, `{${to}}`) : v;
      if (typeof owner[k] === "string") owner[k] = replace(owner[k]);
      else if (U.isObj(owner[k])) for (const lang of Object.keys(owner[k])) owner[k][lang] = replace(owner[k][lang]);
    };
    const conditions = (owner) => {
      const r = owner?.requires;
      if (!U.isObj(r)) return;
      if (Array.isArray(r.follower)) r.follower = r.follower.map(role);
      else if (r.follower === from) r.follower = to;
      for (const k of ["nearby", "rank"]) keys(r, k);
    };
    keys(s, "cast");
    keys(s, "onClimax");
    conditions(s);
    for (const k of ["title", "memory", "memoryInterrupted"]) text(s, k);
    for (const c of Object.values(s.cast || {})) if (U.isObj(c)) text(c, "name");
    for (const k of ["positions", "dominant"]) if (Array.isArray(s.setup?.[k])) s.setup[k] = s.setup[k].map(role);
    if (U.isObj(s.setup?.seat) && s.setup.seat.who === from) s.setup.seat.who = to;   // a swap target's seat role
    for (const b of Object.values(s.beats || {})) {
      if (!U.isObj(b)) continue;
      if (Array.isArray(b.positions)) b.positions = b.positions.map(role);
      if (U.isObj(b.then) && b.then.swap === from) b.then.swap = to;
      for (const k of ["prompt", "memory"]) text(b, k);
      for (const k of ["undress", "dress", "expression", "excitement", "climax", "equip", "unequip", "mute", "onClimax"]) keys(b, k);
      for (const p of [].concat(b.say || [], b.choices || [], Array.isArray(b.next) ? b.next : [])) {
        if (!U.isObj(p)) continue;
        text(p, "text");
        keys(p, "emotions");
        if (p.who === from) p.who = to;
        conditions(p);
      }
    }
  };

  // Translatable text: a string (in the mod's main language) or { en, de, ... } (docs/reference.md, "Text and
  // translations"). Reads and writes go through ScriptText (js/script-text.js), so a plain string stays a string until
  // a translation is added.
  U.isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  U.textIn = (v, lang) => ScriptText.textIn(v, lang, U.mainLang());
  // writes one language of owner[key]. An empty value clears that language (ScriptText.setText keeps the old text on
  // "", which suits import but not an editor). opts.optional: drop the key when no text is left.
  U.putText = function (owner, key, lang, s, opts) {
    const v = owner[key];
    if (s === "") {
      const main = U.mainLang();
      if (U.isObj(v)) { if (lang === main) v[main] = ""; else delete v[lang]; }
      else if (lang === main) owner[key] = "";
      const left = owner[key];
      if (opts && opts.optional && (left === "" || (U.isObj(left) && !Object.values(left).some((x) => x)))) delete owner[key];
      return;
    }
    owner[key] = ScriptText.setText(v, lang, s, U.mainLang());
  };
  // every translatable text of a script: [{ v, kind, beatId, index }] (title, prompts, lines, choices)
  U.textsOf = function (s) {
    const out = [];
    if (s.title != null) out.push({ v: s.title, kind: "title" });
    for (const [bid, b] of Object.entries(s.beats || {})) {
      if (!b) continue;
      (Array.isArray(b.say) ? b.say : []).forEach((l, i) => l && out.push({ v: l.text, kind: "line", beatId: bid, index: i }));
      if (b.prompt != null) out.push({ v: b.prompt, kind: "prompt", beatId: bid });
      (Array.isArray(b.choices) ? b.choices : []).forEach((c, i) => c && out.push({ v: c.text, kind: "choice", beatId: bid, index: i }));
    }
    return out;
  };
  U.titleOf = (s, lang) => (s ? U.textIn(s.title, lang) || U.textIn(s.title, U.mainLang()) || U.textIn(s.title, "en") || (U.isObj(s.title) ? Object.values(s.title)[0] || "" : "") : "");

  U.beatLabel = (s, id, order) => {
    const b = s?.beats?.[id];
    const line = (Array.isArray(b?.say) ? b.say : []).map((l) => U.textIn(l?.text, Store.state.lang) || U.textIn(l?.text, U.mainLang()))
      .find((t) => t.trim());
    const label = (line?.replace(/\s+/g, " ").trim() || (b?.scene && U.sceneName(b.scene)))?.replace(
      /\{([a-z][\w-]*)\}/gi, (_, role) => U.roleName(CheckCore.effective(Store.scripts(), s), role));
    const index = (order || U.storyOrder(s).order).indexOf(id);
    if (index < 0) return "Missing step";
    const short = label && (label.length > 54 ? label.slice(0, 53) + "…" : label);
    return "Step " + (index + 1) + (short ? " · " + short : "");
  };

  // Story order: the start beat, then depth first along next and the choices; beats not reached from the start last.
  // -> { order: [id], tree: [{ id, depth, via: "next"|"choice", choice: n, ref: bool }], lost: [id] }
  U.targets = (b) => { if (!b) return []; const o = CheckCore.nextTargets(b.next); (Array.isArray(b.choices) ? b.choices : []).forEach((c) => c && o.push(c.next)); return o; };
  U.storyOrder = function (s) {
    const beats = (s && s.beats) || {}, seen = new Set(), order = [], tree = [];
    function walk(id, depth, via) {
      if (!beats[id]) return;
      if (seen.has(id)) { tree.push({ id, depth, via, ref: true }); return; }
      seen.add(id); order.push(id); tree.push({ id, depth, via });
      const b = beats[id];
      const ch = Array.isArray(b.choices) ? b.choices.filter(Boolean) : [];
      if (ch.length) ch.forEach((c, i) => walk(c.next, depth + 1, { choice: i, text: c.text }));
      else CheckCore.nextTargets(b.next).forEach((target) => walk(target, depth, null));
    }
    walk(s && s.start, 0, null);
    // the scene steps a climax leads to (onClimax: the beats', then the story's) are reached too
    const climaxTo = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.values(v) : []);
    const more = (t) => { if (!seen.has(t)) walk(t, 0, null); };
    [...order].forEach((id) => climaxTo(beats[id] && beats[id].onClimax).forEach(more));
    climaxTo(s && s.onClimax).forEach(more);
    const lost = Object.keys(beats).filter((id) => !seen.has(id));
    lost.forEach((id) => order.push(id));
    return { order, tree, lost };
  };

  // Scenes
  // any letter case, as OStim looks ids up (the checker says which spelling to use)
  U.isBase = (id) => { const f = CheckCore.findScene(Store.state.scenes, id), s = f && f[1]; return s ? (s.base ?? /^OStim Standalone$/i.test(s.pack || "")) : /^OStim/i.test(id); };
  // Scene ids the scene list doesn't have, asked of the server (GET /api/studio/scene-ids): id -> { base, near, scene }.
  // A base OStim scene joins Store.state.scenes (so the checks and play mode know it); an "OStim..." id that base OStim
  // doesn't have gets its closest base ids (a likely typo, C2). The functions in U.onAsked run when answers arrive.
  const asked = {};
  let askQ = new Set(), askT = 0;
  U.onAsked = [];
  U.askScenes = function (ids) {
    ids.forEach((id) => { if (typeof id === "string" && id && !Store.state.scenes[id] && asked[id] === undefined) { asked[id] = "pending"; askQ.add(id); } });
    if (!askQ.size || askT) return;
    askT = setTimeout(async () => {
      const list = [...askQ]; askQ = new Set(); askT = 0;
      try {
        const r = await Store.api("/api/studio/scene-ids?ids=" + encodeURIComponent(list.join(",")));
        for (const id of list) {
          const a = asked[id] = (r && r[id]) || { base: false, near: null };
          if (a.base && a.scene && !Store.state.scenes[id]) Store.state.scenes[id] = Object.assign({ preview: false }, a.scene, { navigations: a.scene.navigations || [] });
        }
      } catch (e) { list.forEach((id) => { asked[id] = { base: false, near: null }; }); }
      U.onAsked.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    }, 60);
  };
  /** for CheckCore's typo option: the closest base ids of an "OStim..." id base OStim doesn't have, else null */
  U.typo = function (id) {
    if (!/^OStim/i.test(id) || Store.state.scenes[id]) return null;
    const a = asked[id];
    if (a === undefined) { U.askScenes([id]); return null; }
    return a && a !== "pending" && !a.base && Array.isArray(a.near) ? a.near : null;
  };
  /** what the Studio knows of a scene id: "known" (in the scene list), "missing" (the server says base OStim has no
      such id), or "unknown" (not in the list; an animation pack's, or not asked yet) */
  U.sceneState = function (id) {
    if (Store.state.scenes[id]) return "known";
    const a = asked[id];
    return a && a !== "pending" && /^OStim/i.test(id) && !a.base && Array.isArray(a.near) ? "missing" : "unknown";
  };
  U.sceneName = (id) => { const s = Store.state.scenes[id]; return s && s.name ? s.name : id; };
  // ---------------------------------------------------------------- the seat (a seated watch, API 5)
  /** the base OStim seat scenes a new seat starts with (docs: ostimvn-core resources.md, "Seat scenes") */
  U.SEAT_SCENES = { M: "OStimChair1PSittingM", F: "OStimChair1PSittingF" };
  /** a seat's furniture in words (summon conjures a chair, also for a bench seat) */
  U.seatPlace = (seat) => {
    const f = CheckCore.seatFurniture(seat), summon = !!seat && seat.summon === true;
    if (f === "none") return "standing";
    if (f === "bench") return "a bench" + (summon ? " (a chair is conjured if none is free)" : "");
    return "a chair" + (summon ? " (conjured if none is free)" : "");
  };
  /** one sex's seat scene as a chip: opens the scene picker in seat mode. o: { script, beatId, label, sex, furniture,
      value (the id or ""), same (offer "Same as before"), pick(id), changed(), done() } */
  U.seatSceneButton = (o) => {
    const known = o.value ? CheckCore.findScene(Store.state.scenes, o.value) : null;
    const problem = known ? CheckCore.seatSceneProblem(known[1], o.furniture, o.sex) : null;
    const btn = h("button", { class: "chip seat-chip" + (o.value ? "" : " none"), "aria-haspopup": "dialog", title: (o.value || "No scene of its own") + "\nClick to pick the seat's scene" },
      h("span", { class: "chip-k", text: o.label }),
      h("span", { class: "chip-n", text: o.value ? U.sceneName(o.value) : o.same ? "Same as before" : "Not set" }),
      o.value && !known && Object.keys(Store.state.scenes || {}).length ? h("span", { class: "tag bad", text: "not in the scene list" }) : null,
      problem ? h("span", { class: "tag bad", title: "This scene " + problem.msg, text: problem.kind === "sex" ? "other sex" : problem.kind === "furniture" ? "wrong furniture" : "not a seat scene" }) : null,
      h("span", { class: "chip-act", text: o.value ? "Change" : "Pick" }));
    btn.onclick = () => BuildScenePick.open(btn, { script: o.script, beatId: o.beatId, seat: { sex: o.sex, furniture: o.furniture, value: o.value, same: o.same, pick: o.pick },
      changed: o.changed, done: o.done || (() => {}) });
    return btn;
  };
  // a scene's actor slots, in words: "Man + Woman", "Woman + Troll", "3 actors: Man + Woman + Anyone"
  U.slots = (id) => CheckCore.slotsOf(Store.state.scenes[id]);
  U.sceneSlots = (id) => CheckCore.sceneSlots(Store.state.scenes[id]);
  U.slotTag = function (id) {
    const sl = U.sceneSlots(id); if (!sl.length) return "";
    // a slot's OStim actor requirements (the scene file's), when the scene data has them: "Man (needs mouth)"
    const words = sl.map((x) => CheckCore.slotName(x, Store.state.typeSpelling) + (x.req && x.req.length ? ` (needs ${x.req.join(", ")})` : "")).join(" + ");
    return sl.length > 2 ? `${sl.length} actors: ${words}` : words;
  };
  U.isTransition = (id) => !!(Store.state.scenes[id] && Store.state.scenes[id].destination);
  // the pairing of a script, a version's own or its main script's: the raw value when valid, else null
  U.pairingOf = (s) => { const p = s && CheckCore.effective(Store.scripts(), s).pairing; return p != null && CheckCore.pairingSlots(p) ? p : null; };
  /** a pairing in words ("Any pair", "Man + Woman", "Woman + Troll") */
  U.pairingName = (p) => CheckCore.pairingName(p, Store.state.typeSpelling);
  /** a human or creature type in words ("Human", "Troll", "Spider (giant)") */
  U.typeName = (t) => CheckCore.typeName(t, Store.state.typeSpelling);
  // does a scene fit the script: its pairing slot by slot, or (no pairing) the start scene's actor count.
  // true / false, or null when it can't tell (no scene data, no pairing and no start scene)
  // A pairing is who is in the story, in any order: the story's first scene (other than `beatId`, the beat being
  // edited) fixes the slot order, as the DLL seats it; with none yet, any order fits.
  U.sceneFits = function (id, s, beatId) {
    const sl = U.sceneSlots(id); if (!sl.length) return null;
    const p = U.pairingOf(s);
    if (p != null) {
      const f = CheckCore.firstScene(CheckCore.effective(Store.scripts(), s), Store.state.scenes, beatId);
      const seat = f && CheckCore.seatSlots(p, CheckCore.sceneSlots(f[1]), CheckCore.beatSlots(CheckCore.effective(Store.scripts(), s), Store.state.scenes, beatId));
      return seat?.length === CheckCore.pairingSlots(p)?.length ? CheckCore.fitsSlots(seat, sl) : CheckCore.fitsAnyOrder(p, sl);
    }
    const st = s ? CheckCore.startScene(s, Store.state.scenes) : "", n = st ? U.slots(st).length : 0;
    return n ? n === sl.length : null;
  };

  // ---------------------------------------------------------------- in-page dialogs (no window.prompt / confirm / alert)
  // a warning / error mark with the problems in its tooltip: c = { error, warn, msgs: [text] }
  U.probIcon = function (c) {
    if (!c || (!c.error && !c.warn)) return null;
    const n = c.error + c.warn, kind = c.error ? "error" : "warning";
    const head = [c.error ? c.error + " error" + (c.error > 1 ? "s" : "") : "", c.warn ? c.warn + " warning" + (c.warn > 1 ? "s" : "") : ""].filter(Boolean).join(", ");
    const tip = head + (c.msgs && c.msgs.length ? ":\n" + c.msgs.slice(0, 6).join("\n") + (c.msgs.length > 6 ? "\n..." : "") : "");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = c.error ? '<circle cx="8" cy="8" r="7" fill="currentColor"/><rect x="7" y="3.6" width="2" height="5.6" rx="1" fill="#16181d"/><circle cx="8" cy="11.6" r="1.15" fill="#16181d"/>'
      : '<path d="M8 1.3 15.2 14H.8Z" fill="currentColor"/><rect x="7.1" y="5.4" width="1.8" height="4.8" rx=".9" fill="#16181d"/><circle cx="8" cy="12.1" r="1.05" fill="#16181d"/>';
    return h("span", { class: "pi " + (c.error ? "e" : "w"), title: tip, role: "img", "aria-label": n + " " + kind + (n > 1 ? "s" : "") }, svg);
  };

  // a small popover under `anchor` asking yes / no. -> Promise<boolean>
  let askEl = null;
  U.closeAsk = () => { if (askEl) { askEl.remove(); askEl = null; } };
  U.ask = function (anchor, o) {
    U.closeAsk();
    return new Promise((resolve) => {
      let done = false;
      const end = (v) => { if (done) return; done = true; U.closeAsk(); removeEventListener("keydown", key, true); removeEventListener("pointerdown", away, true); if (anchor && anchor.isConnected && !v) anchor.focus(); resolve(v); };
      const yes = h("button", { class: o.danger ? "danger-solid" : "primary", text: o.yes || "Yes", onclick: () => end(true) });
      const box = askEl = h("div", { class: "ask", role: "alertdialog", "aria-label": o.text },
        h("p", { text: o.text }), o.detail ? h("p", { class: "dim", text: o.detail }) : null,
        h("div", { class: "ask-row" }, yes, h("button", { text: o.no || "Cancel", onclick: () => end(false) })));
      document.body.append(box);
      const r = anchor.getBoundingClientRect(), w = Math.min(360, innerWidth - 24);
      box.style.width = w + "px";
      box.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.right - w)) + "px";
      const below = r.bottom + 6, hgt = box.offsetHeight;
      box.style.top = (below + hgt > innerHeight - 8 ? Math.max(8, r.top - hgt - 6) : below) + "px";
      const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); } };
      const away = (e) => { if (!box.contains(e.target) && e.target !== anchor) end(false); };
      addEventListener("keydown", key, true); addEventListener("pointerdown", away, true);
      yes.focus();
    });
  };
  // an error shown under a field until it changes; null msg clears it
  U.fieldError = function (input, msg) {
    const next = input.nextElementSibling;
    if (next && next.classList && next.classList.contains("ferr")) next.remove();
    input.classList.toggle("invalid", !!msg);
    if (!msg) return;
    const e = h("span", { class: "ferr", role: "alert", text: msg });
    input.after(e);
    const clearIt = () => { U.fieldError(input, null); input.removeEventListener("input", clearIt); };
    input.addEventListener("input", clearIt);
  };
  // the screen's words for the files' terms: a beat is a "scene step" (checks, reports)
  U.words = (t) => String(t == null ? "" : t)
    .replace("Declare it in pack.json requires.", "Use the scene picker to choose scenes that play without it.")
    .replace(/Declare ([^.]+?) in pack\.json requires/g, "List $1 as a mod requirement")
    .replace("give the beat a fallback without it", "pick a stand-in without it")
    .replace(/\bbeats\b/g, "scene steps").replace(/\bbeat\b/g, "scene step").replace(/\bBeats\b/g, "Scene steps").replace(/\bBeat\b/g, "Scene step");
  const foldState = new WeakMap();
  U.fold = (owner, key, attrs, ...kids) => {
    if (!foldState.has(owner)) foldState.set(owner, new Map());
    const states = foldState.get(owner);
    let previous = states.get(key) ?? !!attrs.open;
    const details = h("details", { ...attrs, open: previous }, kids);
    details.querySelector(":scope > summary")?.addEventListener("click", (event) => {
      if (!event.defaultPrevented) states.set(key, !details.open);
    });
    details.ontoggle = () => {
      if (details.open !== previous) states.set(key, details.open);
      previous = details.open;
    };
    return details;
  };
  U.reveal = (target, focus = true) => {
    if (!target) return;
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === "DETAILS") parent.open = true;
    }
    target.scrollIntoView({ block: "nearest" });
    if (focus) target.focus({ preventScroll: true });
  };
  U.recordName = (id, kind) => {
    if (!QuestCore.CHAR.test(String(id))) return kind + " " + id;
    return window.QuestExtend?.label(id) || kind + " from " + id.split("|")[0];
  };
  U.readable = (message, story, id) => {
    const s = CheckCore.effective(Store.scripts(), story);
    const all = Store.scripts();
    return U.words(message)
      .replace(/'([^']+)'/g, (quoted, value) => {
        if (s?.beats?.[value]) return "“" + U.beatLabel(s, value) + "”";
        if (all[value]) return "“" + (U.titleOf(all[value], Store.state.lang) || "Untitled story") + "”";
        return quoted;
      })
      .replace(/\b(?:when\.|requires\.)?where\.places\b/g, "Place conditions")
      .replace(/\bactor(\d+)\b/g, (_, n) => U.roleName(s, "actor" + n, id))
      .replace(/[\w.-]+\.(?:esm|esl|esp)\|[0-9a-f]{6}/gi, (record) => {
        const key = record.trim();
        return " " + (Store.npc(key)?.name || (QuestCore.CHAR.test(Store.placeName(key)) ? "game record" : Store.placeName(key)));
      }).trim();
  };
  U.requirementWords = (s, id) => QuestCore.storyConditions(s, (r) => U.roleName(s, r, id), U.recordName);
  U.hours = (value, change) => {
    const on = Array.isArray(value);
    const cb = h("input", { type: "checkbox", checked: on });
    const selector = (name, picked) => {
      const hours = Array.from({ length: 24 }, (_, hour) => hour);
      if (Number.isFinite(picked) && picked >= 0 && picked <= 24 && !hours.includes(picked)) hours.push(picked);
      hours.sort((a, b) => a - b);
      return h("select", { "aria-label": name, disabled: !on },
        hours.map((hour) => new Option(QuestCore.hourWords(hour), hour, false, Number(picked) === hour)));
    };
    const from = selector("From", value?.[0] ?? 18), to = selector("To", value?.[1] ?? 4);
    const range = h("div", { class: "qm-row", hidden: !on }, from, " to ", to);
    const save = () => {
      range.hidden = from.disabled = to.disabled = !cb.checked;
      change(cb.checked ? [+from.value, +to.value] : undefined);
    };
    cb.onchange = from.onchange = to.onchange = save;
    return h("div", { class: "qm-field" }, h("label", { class: "qm-check" }, cb, " Only at certain hours"), range);
  };
  // an in-page window (the .md styles of studio.css): U.dialog(title, body, foot) -> { box, close }; Esc closes
  const dialogs = [];
  U.dialog = function (title, body, foot, onClose) {
    const last = document.activeElement;
    const close = () => {
      const i = dialogs.indexOf(box);
      if (i === -1) return;
      const top = i === dialogs.length - 1;
      dialogs.splice(i, 1);
      back.remove();
      removeEventListener("keydown", key, true);
      if (top) {
        const parent = dialogs.at(-1);
        if (last?.isConnected && (!parent || parent.contains(last))) last.focus();
        else parent?.focus();
      }
      if (onClose) onClose();
    };
    const key = (e) => {
      if (dialogs.at(-1) !== box) return;
      if (e.key === "Escape" && !askEl) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      if (e.key !== "Tab") return;
      const scope = askEl || box;
      const tabbable = [...scope.querySelectorAll("a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]")]
        .filter((node) => node.tabIndex >= 0 && !node.matches(":disabled") && node.getClientRects().length && getComputedStyle(node).visibility === "visible");
      const target = e.shiftKey ? tabbable.at(-1) : tabbable[0];
      const edge = e.shiftKey ? tabbable[0] : tabbable.at(-1);
      if (document.activeElement === edge || !tabbable.includes(document.activeElement)) {
        e.preventDefault();
        (target || box).focus();
      }
    };
    const box = h("div", { class: "md md-small", role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" },
      h("div", { class: "md-head" }, h("h2", { text: title }), h("button", { class: "x", text: "×", title: "Close (Esc)", "aria-label": "Close", onclick: () => close() })),
      h("div", { class: "md-body" }, body), h("div", { class: "md-foot" }, foot));
    const back = h("div", { class: "md-back" }, box);
    document.body.append(back);
    dialogs.push(box);
    addEventListener("keydown", key, true);
    box.querySelector("[autofocus], .x").focus();
    return { box, close };
  };
  // yes / no in an in-page window (for the top bar: switching packs with unsaved changes) -> Promise<boolean>
  U.confirmBox = function (title, text, yes, no) {
    return new Promise((resolve) => {
      let v = false;
      const y = h("button", { class: "primary", text: yes || "Yes", onclick: () => { v = true; d.close(); } });
      const d = U.dialog(title, h("div", { class: "md-col" }, h("p", { text })), [h("span", { class: "grow" }), y, h("button", { text: no || "Cancel", onclick: () => d.close() })], () => resolve(v));
      y.focus();
    });
  };

  // distance (in OStim moves) from one scene to every other, breadth first
  const distCache = new Map(); let distFor = null;
  U.distances = function (from) {
    if (distFor !== Store.state.scenes) { distCache.clear(); distFor = Store.state.scenes; }
    if (distCache.has(from)) return distCache.get(from);
    const d = { [from]: 0 }, q = [from];
    while (q.length) {
      const a = q.shift(), sc = Store.state.scenes[a];
      for (const n of (sc && sc.navigations) || []) if (!(n in d)) { d[n] = d[a] + 1; q.push(n); }
    }
    distCache.set(from, d); return d;
  };
  // how a beat's scene is reached from the previous scene: same | direct | via | jump | unknown
  U.reach = function (from, to) {
    if (!from) return { kind: "none", label: "" };
    if (from === to) return { kind: "same", label: "same scene" };
    if (!Store.state.scenes[from]) return { kind: "unknown", label: "" };
    const n = U.distances(from)[to];
    if (n === 1) return { kind: "direct", label: "moves there", tip: "OStim has a move from the previous scene to this one" };
    if (n > 1) return { kind: "via", label: `moves there via ${n - 1} transition${n > 2 ? "s" : ""}`, tip: "OStim moves through other scenes on the way" };
    return { kind: "jump", label: "jumps", tip: "No OStim move leads here from the previous scene: the scene cuts to it" };
  };

  // the scene in effect at a beat: its own, else the nearest earlier beat's (a beat without a scene leaves it where it is)
  U.preds = function (script, id) {
    const out = [];
    for (const [bid, b] of Object.entries(script.beats || {})) {
      if (CheckCore.nextTargets(b.next).includes(id) || (Array.isArray(b.choices) && b.choices.some((c) => c && c.next === id))) out.push(bid);
    }
    return out;
  };
  U.prevScene = function (script, id) {
    // first predecessor (breadth first) that has a scene
    const seen = new Set([id]); let layer = [id];
    while (layer.length) {
      const nxt = [];
      for (const b of layer) for (const p of U.preds(script, b)) {
        if (seen.has(p)) continue; seen.add(p);
        if (script.beats[p].scene) return { beat: p, scene: script.beats[p].scene };
        nxt.push(p);
      }
      layer = nxt;
    }
    return null;
  };

  // an editor for { key: value } objects, edited in place. opts: { get() -> object|undefined, make() -> object (create),
  // drop() (called when it becomes empty), isNum, keyList (datalist id), keyPh, valPh, fresh() -> [key, value], onChange }
  U.mapEditor = function (opts) {
    const wrap = h("div", { class: "map" });
    function obj() { return opts.get(); }
    function render() {
      U.clear(wrap);
      const o = obj() || {};
      Object.entries(o).forEach(([k, v]) => {
        const keys = opts.keys?.();
          const ki = keys ? h("select", { "aria-label": opts.keyPh || "Actor" },
            [...keys, ...(keys.some(([value]) => value === k) ? [] : [[k, opts.keyName(k)]])]
              .map(([value, text]) => h("option", { value, text, selected: value === k })))
            : h("input", { class: "k", value: k, placeholder: opts.keyPh || "", list: opts.keyList });
        const vi = h("input", { class: "v", value: v == null ? "" : String(v), placeholder: opts.valPh || "" });
        ki.onchange = () => {
          const cur = obj(), ent = Object.entries(cur), nk = ki.value;
          if (nk in cur && nk !== k) { ki.value = k; return; }
          for (const e of ent) delete cur[e[0]];
          for (const [a, b] of ent) cur[a === k ? nk : a] = b;
          k = nk; opts.onChange();
        };
        vi.oninput = () => {
          const raw = vi.value.trim(); let val = vi.value;
          if (opts.isNum) val = raw === "" || isNaN(Number(raw)) ? val : Number(raw);
          else if (opts.sets) val = /^-?\d+$/.test(raw) ? Number(raw) : vi.value;
          obj()[k] = val; opts.onChange();
        };
        const del = h("button", { class: "x", title: "Remove", "aria-label": "Remove", text: "×", onclick: () => {
          const cur = obj(); delete cur[k];
          if (!Object.keys(cur).length && opts.drop) opts.drop();
          opts.onChange(); render();
        } });
        wrap.append(h("div", { class: "row" }, ki, vi, del));
      });
      wrap.append(h("button", { class: "add", text: "+ " + (opts.addLabel || "add"), onclick: () => {
        let cur = obj(); if (!cur) cur = opts.make();
        const [k, v] = opts.fresh(cur);
        cur[k] = v; opts.onChange(); render();
      } }));
    }
    render();
    return wrap;
  };
})();
