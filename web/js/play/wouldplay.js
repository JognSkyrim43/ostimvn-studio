/* Play mode: "would it play?". The checks the DLL runs before a script plays
   (dll/src/PackLoad.cpp: the load-time "off" marks; dll/src/Seating.cpp: Evaluate and Choose; dll/papyrus/OStimVN.psc CheckScript), run
   where the Studio can: the cast bound to the actors typed in the play toolbar, the version picked for the pairing
   switch's sexes, the scenes the Studio's scene list has, and `requires` against the session's flags and a few game
   state toggles (WouldPlay.game). Requirements the Studio can't see (quest stages, globals, ranks, items, distance,
   perk conditions, furniture) are toggles that pass by default.
   WouldPlay.check({ scripts, storyId, actors: [{ role, name, id, sex, type }], playerSex, playerType, flags, known(sceneId) -> bool,
                     scenes, spelled })
     An actor's `type` is OStim's actor type in lower case (default "npc"); `sex` is "M", "F" or "" (unknown, fits both).
     Pairings (docs/versions.md sections 2 and 3) are compared slot by slot on type and sex (CheckCore.slotFits); details
     name them in words ("Woman + Troll"). `spelled` (optional): lower-case type -> file spelling, for those words.
     -> { ok, reason, detail, version, route, routeLabel, routes: [{ key, label, on, ok, reason, detail, version, stage,
          versions: [{ id, why, detail }] }], toggles: [...] }
     The top-level verdict is one route's (`route`, `routeLabel`): the first that plays, else the one that got furthest.
   `reason` is the key the game gives (CheckScript, OStimVN.log): cast, actors, sexes, invalid, scenes, busy, quest,
   global, not-follower, rank, item, hour, flags, nearby, where, condition, no-<furniture>, test. Plain script. */
(function () {
  "use strict";
  const W = window.WouldPlay = {
    // the Studio's stand-in for the game: hour of day, busy actors, and requirements it can't evaluate (key -> passes)
    game: { hour: 12, busy: false, pass: {} },
  };
  const CC = () => window.CheckCore;
  // slots in words: "Man + Woman", "Woman + Troll" (a scene's or the actors' slots: "Anyone" for an unknown sex)
  let spelledNow;
  const words = (slots) => slots.map((x) => CC().slotName({ type: (x && x.type) || "npc", sex: (x && x.sex) || "*" }, spelledNow)).join(" + ");
  const pairWords = (p) => CC().pairingName(p, spelledNow);

  /** the DLL's Compare: "[op]number", a bare number is == */
  function comparison(cond) {
    let s = typeof cond === "string" ? cond : JSON.stringify(cond);
    s = String(s).replace(/\s+/g, "");
    let op = "==";
    for (const o of [">=", "<=", "==", "!=", ">", "<"]) if (s.startsWith(o)) { op = o; s = s.slice(o.length); break; }
    return { op, n: parseFloat(s) };
  }
  function compare(v, cond) {
    const { op, n } = comparison(cond);
    if (!Number.isFinite(n)) return false;
    return op === ">=" ? v >= n : op === "<=" ? v <= n : op === ">" ? v > n : op === "<" ? v < n : op === "!=" ? v !== n : v === n;
  }
  W.compare = compare;
  const triggersOf = (s) => (s.trigger == null ? ["manual"] : [].concat(s.trigger).filter((t) => typeof t === "string"));
  W.triggersOf = triggersOf;

  W.requirementsOf = function (s) {
    const out = s && s.requires ? [s.requires] : [];
    for (const b of Object.values((s && s.beats) || {})) {
      if (!b) continue;
      for (const list of [b.say, b.choices, b.next]) {
        if (Array.isArray(list)) for (const x of list) if (x && x.requires) out.push(x.requires);
      }
    }
    return out;
  };
  /** every requirement of a script the Studio can't evaluate, as toggles: [{ key, label }] (WouldPlay.game.pass[key]) */
  W.toggles = function (s) {
    const rq = (s && s.requires) || {}, out = [];
    for (const [f, c] of Object.entries(rq.quest || {})) out.push({ key: "quest|" + f, label: `quest ${f} stage ${c}` });
    for (const [f, c] of Object.entries(rq.global || {})) out.push({ key: "global|" + f, label: `global ${f} ${c}` });
    if (rq.follower != null) [].concat(rq.follower).forEach((r) => out.push({ key: "follower|" + r, label: `${r} is a follower` }));
    for (const [r, c] of Object.entries(rq.rank || {})) out.push({ key: "rank|" + r, label: `${r}'s relationship rank ${c}` });
    for (const [f, n] of Object.entries(rq.item || {})) out.push({ key: "item|" + f, label: `the player carries ${n} × ${f}` });
    for (const [r, d] of Object.entries(rq.nearby || {})) out.push({ key: "nearby|" + r, label: `${r} is within ${d} units` });
    if (rq.where != null && typeof rq.where === "object") out.push({ key: "where", label: `the player is ${whereLabel(rq.where)}` });
    if (rq.condition != null) out.push({ key: "condition|" + rq.condition, label: `the conditions of perk ${rq.condition} pass` });
    const fur = furnitureOf(s);
    if (fur) out.push({ key: "furniture|" + fur, label: `a ${fur} is near (OStim's furniture search)` });
    // a seated watch (API 5): the seat search finds a free chair or bench, or the player stands
    if (s && s.watch === true && CC().hasSeat(s)) out.push({ key: "seat", label: "a free chair or bench is near (the player's seat)" });
    return out;
  };
  /** requires.where in words: "at an inn or a city, indoors, not sneaking" */
  function whereLabel(w) {
    const out = [];
    if (Array.isArray(w.places) && w.places.length) out.push("at " + w.places.join(" or "));
    if (w.indoors != null) out.push(w.indoors ? "indoors" : "outdoors");
    for (const k of ["sneaking", "riding", "fighting"]) if (w[k] != null) out.push((w[k] ? "" : "not ") + k);
    if (w.weather) out.push("in " + w.weather + " weather");
    return out.join(", ") || "anywhere";
  }
  function furnitureOf(s) {
    const rq = (s && s.requires) || {}, f = s && s.setup && s.setup.furniture;
    if (typeof rq.furniture === "string" && rq.furniture) return rq.furniture;
    return f && typeof f === "object" && f.required && typeof f.type === "string" ? f.type : "";
  }

  function effective(scripts, id) {
    const s = scripts[id];
    if (!s || typeof s !== "object") return null;
    const main = typeof s.versionOf === "string" ? scripts[s.versionOf] : null;
    const out = Object.assign({}, s);
    // the fields a version takes from its main script: the DLL's list (spec/script.schema.json x-inherited), via CheckCore
    if (main && typeof main === "object") for (const k of CC().INHERITED) if (out[k] === undefined && main[k] !== undefined) out[k] = main[k];
    return out;
  }

  /** The load-time "off" mark of a script, as in the DLL: invalid pairing/versionOf, or incompatible installed scenes. */
  function offOf(scripts, id, o) {
    const s = scripts[id];
    const perr = CC().pairingError(s.pairing);
    if (perr) return { why: "invalid", detail: `pairing ${JSON.stringify(s.pairing)}: ${perr}` };
    if (s.versionOf != null) {
      const m = scripts[s.versionOf];
      const bad = typeof s.versionOf !== "string" || !m ? "names no script" : s.versionOf === id ? "names itself" : m.versionOf != null ? "names a version, not a main script" : "";
      if (bad) return { why: "invalid", detail: `versionOf '${s.versionOf}' ${bad}` };
    }
    // the pairing seated in the first scene's slot order (any order fits that one), as the DLL does at load
    const e = effective(scripts, id), p = e.pairing == null ? null : CC().seatedSlots(scripts, scripts[id], o.scenes, undefined, o.known);
    if (!p) return null;
    for (const [bid, b] of Object.entries(e.beats || {})) {
      if (!b || typeof b !== "object" || !b.scene) continue;
      const alts = b.fallback == null ? [] : [].concat(b.fallback).filter((x) => typeof x === "string");
      for (const x of [b.scene].concat(alts).filter(o.known)) {
        const hit = CC().findScene(o.scenes, x);
        const sl = CC().sceneSlots(hit && hit[1]);
        if (!sl.length) continue;
        if (sl.length !== p.length) return { why: "scenes", detail: `beat '${bid}': scene '${x}' has ${sl.length} actors; this version is for ${pairWords(p)}` };
        if (!p.every((w, i) => CC().slotFits(w, sl[i]))) return { why: "scenes", detail: `beat '${bid}': scene '${x}' takes ${words(sl)}; this version is for ${pairWords(p)}` };
      }
    }
    return null;
  }

  const passes = (game, key) => game.pass[key] !== false;
  const inHours = (h, from, to) => from <= to ? h >= from && h < to : h >= from || h < to;

  function requirementChecks(rq, roles, o, inline = false) {
    if (rq === undefined) return [];
    const checks = [];
    const add = (ok, why, detail, key, accepts, values) => checks.push({ ok, why, detail, key, accepts, values });
    if (!rq || typeof rq !== "object" || Array.isArray(rq)) {
      add(false, "invalid", "requires must be an object");
      return checks;
    }
    const game = o.game || W.game;
    const toggle = (key, why, detail) => add(passes(game, key), why, detail, "pass|" + key, (v) => v === true, [true]);
    for (const [f, c] of Object.entries(rq.quest || {})) toggle("quest|" + f, "quest", `quest ${f}: its stage is not ${c} (game state)`);
    for (const [f, c] of Object.entries(rq.global || {})) toggle("global|" + f, "global", `global ${f} is not ${c} (game state)`);
    for (const r of [].concat(rq.follower ?? [])) {
      if (roles[r]) toggle("follower|" + r, "not-follower", `${r} is not a follower (game state)`);
      else add(false, "not-follower", `'${r}' is not in the scene`);
    }
    for (const [r, c] of Object.entries(rq.rank || {})) {
      if (roles[r]) toggle("rank|" + r, "rank", `${r}'s relationship rank is not ${c} (game state)`);
      else add(false, "rank", `'${r}' is not in the scene`);
    }
    for (const [f, n] of Object.entries(rq.item || {})) toggle("item|" + f, "item", `the player doesn't carry ${n} × ${f} (game state)`);
    if (Array.isArray(rq.hour) && rq.hour.length === 2 && rq.hour.every((x) => typeof x === "number")) {
      const [from, to] = rq.hour, h = +game.hour;
      const accepts = (v) => inHours(v, from, to);
      add(accepts(h), "hour", `the hour is ${h}; the script wants [${from}, ${to})`, "hour", accepts, [from, 0]);
    }
    for (const [k, c] of Object.entries(rq.flags || {})) {
      const map = (v) => o.flagAfter ? o.flagAfter(k, v) : v;
      const v = map(+(o.flags[k] || 0)), accepts = (n) => compare(map(n), c);
      const { n } = comparison(c);
      const values = [Math.floor(n), Math.ceil(n), Math.floor(n) - 1, Math.ceil(n) + 1, -2147483648, 2147483647]
        .filter((x) => Number.isInteger(x) && x >= -2147483648 && x <= 2147483647)
        .map((x) => o.flagBefore ? o.flagBefore(k, x) : x);
      add(accepts(+(o.flags[k] || 0)), "flags", `flag '${k}' is ${v}; the script wants ${typeof c === "string" ? c : "== " + c}`, "flag|" + k, accepts, values);
    }
    for (const r of Object.keys(rq.nearby || {})) toggle("nearby|" + r, "nearby", `${r} is not near (game state)`);
    if (rq.where != null && typeof rq.where === "object") {
      const detail = `the player is not ${whereLabel(rq.where)} (game state)`;
      if (o.whereFits) add(o.whereFits(rq.where), "where", detail);
      else toggle("where", "where", detail);
    }
    if (rq.condition != null) toggle("condition|" + rq.condition, "condition", `the conditions of perk ${rq.condition} fail (game state)`);
    if (inline && Object.hasOwn(rq, "furniture")) add(false, "no-" + rq.furniture, "furniture is only checked when the story starts");
    return checks;
  }

  const firstFailure = (checks) => checks.find((c) => !c.ok);
  W.requirementsPass = (requires, roles, flags, context) =>
    !firstFailure(requirementChecks(requires, roles, { ...context, flags }, true));

  // ApplySets parses strings with std::stoi and adds when the string starts with a sign.
  function flagWrite(v) {
    const m = typeof v === "string" && /^\s*[+-]?\d+/.exec(v);
    const value = m ? Number(m[0]) : v;
    if (!Number.isInteger(value) || (m && (value < -2147483648 || value > 2147483647))) return null;
    return { value, add: m && /^[+-]/.test(v) };
  }
  W.applySets = function (flags, sets) {
    const before = Object.create(null);
    for (const [k, v] of Object.entries(sets || {})) {
      const write = flagWrite(v);
      if (!write) continue;
      before[k] = flags[k] | 0;
      flags[k] = (write.value + (write.add ? before[k] : 0)) | 0;
    }
    return before;
  };

  /** one version against the actors (the DLL's Evaluate): { why, stage, detail, order, roles }. The actors are the player
      and o.actors, in that order (as a mod passes them); for a new thread CheckCore.seatOrder seats them as the DLL does
      (pairing, start scene slots, setup.dominant, setup.positions, the given order), and the cast is bound once on that
      given order (the roles keep their actors in any slot) */
  function evaluate(scripts, id, o, newThread) {
    if (!scripts[id]) return { why: "unknown-script", stage: 0, detail: `no script '${id}'` };
    const s = effective(scripts, id), off = offOf(scripts, id, o);
    if (off && off.why === "invalid") return Object.assign({ stage: 3 }, off);
    // a watch story (watch: true; a version has its main script's): the thread holds only the NPCs and the player
    // watches. As in the DLL (Evaluate, OStimVN.StartWatch): a new thread leaves the player out, and in the player's
    // own scene the story doesn't play (the player is among the actors: "cast")
    const watch = s.watch === true;
    if (watch && !newThread) return { why: "cast", stage: 0, detail: "a watch story plays in a scene of NPCs only (the player watches), not in the player's scene" };
    const all = (watch ? [] : [{ player: true, role: "player", id: "player", sex: o.playerSex, type: o.playerType }]).concat(o.actors);
    const p = s.pairing == null ? null : CC().seatedSlots(scripts, scripts[id], o.scenes, undefined, o.known);
    const st = CC().startScene(s, o.scenes, o.known), sd = st ? CC().findScene(o.scenes, st) : null, sl = sd ? CC().sceneSlots(sd[1]) : [];
    const r = CC().seatOrder(s, all, { pairing: p, start: sl.length ? sl : null, newThread });
    if (r.why === "cast") return { why: "cast", stage: 0, detail: r.detail };
    if (r.why === "actors") return { why: "actors", stage: 1, detail: p ? `${pairWords(p)} needs ${p.length} actors; the scene has ${all.length}` : `the start scene '${st}' is for ${sl.length} actor${sl.length > 1 ? "s" : ""}; there are ${all.length}` };
    if (r.why) {
      const them = `the actors (${words(all)})`, it = `this version (${p ? pairWords(p) : "its start scene '" + st + "', " + words(sl)})`;
      // a running scene (the Play list) keeps its slots: the Studio takes the player first, then the actors as listed.
      // When another order fits, the game's answer depends on the running scene's slots: rank it above a plain mismatch
      if (!newThread && !CC().seatOrder(s, all, { pairing: p, start: sl.length ? sl : null, newThread: true }).why)
        return { why: "sexes", stage: 2.5, detail: `${them} fit ${it} only in another slot order; the Play list keeps the running scene's slots (checked here: the player first, then the actors as listed)` };
      return { why: "sexes", stage: 2, detail: `${them} don't fit ${it} in any order` };
    }
    const roles = {};
    for (const [k, i] of Object.entries(r.roles)) roles[k] = i >= 0 ? all[i] : { player: true };
    if (off) return Object.assign({ stage: 3 }, off);
    if (newThread && (o.game || W.game).busy) return { why: "busy", stage: 3, detail: "an actor is already in an OStim scene (game state)" };
    const rq = !o.skipRequires && firstFailure(requirementChecks(s.requires, roles, o));
    if (rq) return { stage: 3, why: rq.why, detail: rq.detail };
    return { why: "", stage: 4, detail: "", order: r.order.map((i) => all[i]), roles };
  }
  /** a story or one version (the DLL's Choose): the first version, in file order, that passes (each tried in full before
      the next), leaving out `except` (versions whose furniture is missing); else the reason of the one that got furthest
      (the first of those in file order): a version that fits the actors but fails a requirement (flags, hour...) beats
      one whose actors don't fit. `versions`: each version tried, with its first failing check ({ id, why, detail }) */
  function choose(scripts, id, o, newThread, except, eligible = () => true) {
    if (!scripts[id]) return { id: "", why: "unknown-script", detail: `no script '${id}'`, stage: 0, versions: [] };
    const cands = (scripts[id].versionOf != null ? [id] : [id].concat(Object.keys(scripts).filter((k) => scripts[k] && scripts[k].versionOf === id))).filter((c) => (!o.onlyVersion || c === o.onlyVersion) && !(except && except.has(c)));
    let best = { stage: -1 };
    const versions = [], solos = new Map();
    for (const c of cands) {
      if (!eligible(c)) continue;
      const solo = newThread && o.actors.length === 1 &&
        window.OsvStandIns?.soloVersion(scripts, c, o.known, CC().pairingSlots);
      let source = o;
      if (solo && !o.actors[0].type) {
        const s = effective(scripts, c), actor = o.actors[0];
        if (actor.id && Object.values(s.cast || {}).some((x) => x?.id?.toLowerCase() === actor.id.toLowerCase())) {
          const type = CC().pairingSlots(s.pairing).find((x) => x.type !== "npc").type;
          source = { ...o, actors: [{ ...actor, type }] };
        }
      }
      let e = evaluate(scripts, c, source, newThread);
      if (solo && !e.why) {
        if (!except?.has(solo) && CC().startScene(effective(scripts, solo), o.scenes, o.known)) {
          const missing = window.OsvStandIns.missing(scripts[c], o.pack, o.known);
          solos.set(solo, [...new Set([...(solos.get(solo) || []), ...missing.map((b) => b.source)])].sort());
        }
        e = { why: "scenes", stage: 3, detail: "all of this version's animations are missing" };
      }
      versions.push({ id: c, why: e.why, detail: e.detail });
      if (!e.why) return { id: c, why: "", detail: "", stage: 4, order: e.order, roles: e.roles, versions };
      if (e.stage > best.stage) best = Object.assign({ id: c }, e);
    }
    for (const [solo, missingAnimations] of solos) {
      const e = evaluate(scripts, solo, { ...o, actors: [] }, true);
      if (!e.why) return { id: solo, ...e, versions, missingAnimations };
    }
    return { id: "", why: best.why || "unknown-script", detail: best.detail || "", stage: Math.max(0, best.stage), version: best.id, versions };
  }
  /** the toggles of a story and its versions' own required furniture, once each */
  function togglesOf(scripts, id) {
    const out = [], keys = new Set();
    for (const v of [id].concat(Object.keys(scripts).filter((k) => scripts[k] && scripts[k].versionOf === id))) {
      const s = effective(scripts, v);
      const toggles = W.toggles(s);
      for (const requires of W.requirementsOf(s)) toggles.push(...W.toggles({ requires }));
      for (const t of toggles) if (!keys.has(t.key)) { keys.add(t.key); out.push(t); }
    }
    return out;
  }
  W.evaluate = evaluate;
  W.choose = choose;

  W.check = function (o) {
    o = Object.assign({ flags: {}, actors: [], scenes: {}, playerType: "npc", known: () => true }, o);
    spelledNow = o.spelled;
    const scripts = o.scripts, id = o.storyId;
    const main = id;   // a story id tries its versions; a version id only that version (as in game)
    const s = effective(scripts, main);
    if (!s) return { ok: false, reason: "unknown-script", detail: `no script '${id}'`, routes: [], version: "" };
    const tr = triggersOf(s), testOnly = tr.length > 0 && tr.every((t) => t === "test");
    const route = (key, label, on, newThread, extra, furniture, eligible) => {
      // a version whose required furniture is not near: the next one that plays is tried (OStimVN.psc FurnishedVersion)
      const except = new Set();
      let c = choose(scripts, main, o, newThread, except, eligible), miss = null;
      if (eligible && !c.versions.length) c = { ...c, why: "scenes", detail: "trigger \"scene\" needs an available scene to match", stage: 3 };
      while (furniture && !c.why && (miss = furnitureCheck(c.id))) { except.add(c.id); const n = choose(scripts, main, o, newThread, except); if (n.why) break; c = n; miss = null; }
      // version: the one that plays, else the one the reason is about; versions: each version's first failing check
      const version = c.id || c.version || "";
      let r = { key, label: typeof label === "function" ? label(version) : label, on, roles: c.roles, ok: !c.why, reason: c.why, detail: c.detail, version, missingAnimations: c.missingAnimations, stage: c.stage, versions: c.versions || [] };
      if (r.ok && extra) { const x = extra(c.id); if (x) r = Object.assign(r, { ok: false, reason: x.why, detail: x.detail, stage: 3 }); }
      if (r.ok && miss) r = Object.assign(r, { ok: false, reason: miss.why, detail: miss.detail, stage: 3 });
      return r;
    };
    // the version's own required furniture (requires.furniture, or setup.furniture with required)
    const furnitureCheck = (vid) => { const f = furnitureOf(effective(scripts, vid)); return f && !passes(o.game || W.game, "furniture|" + f) ? { why: "no-" + f, detail: `no ${f} near (game state)` } : null; };
    const startOf = (id) => CC().startScene(effective(scripts, id), o.scenes, o.known);
    const sceneTrigger = (id) => triggersOf(effective(scripts, id)).includes("scene");
    const versions = [main, ...Object.keys(scripts).filter((id) => scripts[id]?.versionOf === main)];
    const routes = [
      route("manual", "Play list (the overlay's Play button)", tr.includes("manual"), false),
      route("scene", (id) => id ? `Starts by itself in ${startOf(id)}` : "Starts by itself (needs a start scene)",
        versions.some(sceneTrigger), false, null, false, (id) => sceneTrigger(id) && !!startOf(id)),
      route("quest", "A mod starts it (StartScript / CheckScript)", true, true,
        () => (testOnly ? { why: "test", detail: "a dev test script: only OSVTest / OSVCall start it" } : null), true),
      route("test", "Dev test (OSVTest / OSVCall)", tr.includes("test"), true, null, true),
    ];
    // the verdict: the first route the script has that plays, else the route that got furthest (the first of those):
    // "flags" on one route says more than "sexes" on another. `route` / `routeLabel` name the route the verdict is from
    const mine = routes.filter((r) => r.on);
    const pick = mine.find((r) => r.ok) || mine.reduce((a, r) => (!a || r.stage > a.stage ? r : a), null) ||
      { key: "", label: "", ok: false, reason: "trigger", detail: `trigger ${JSON.stringify(s.trigger)}: no known trigger`, version: "" };
    return { ok: pick.ok, reason: pick.reason, detail: pick.detail, route: pick.key, routeLabel: pick.label, version: pick.version, missingAnimations: pick.missingAnimations, roles: pick.roles, routes, triggers: tr, toggles: togglesOf(scripts, main) };
  };
  // A direct jump should show at least one authored line and leave an available choice or next route.
  // Alternatives within each group are intentional. Normal playback keeps filtering them in the overlay.
  function beatChecks(s, beatId, roles, o) {
    const b = beatId && s.beats && s.beats[beatId];
    if (!b) return [];
    const writes = Object.fromEntries(Object.entries(b.sets || {}).map(([k, v]) => [k, flagWrite(v)]));
    const after = {
      ...o,
      flagAfter(k, v) {
        const w = Object.hasOwn(writes, k) && writes[k];
        return w ? (w.value + (w.add ? v : 0)) | 0 : v;
      },
      flagBefore(k, v) {
        const w = Object.hasOwn(writes, k) && writes[k];
        return w && w.add ? (v - w.value) | 0 : v;
      },
    };
    const lines = (Array.isArray(b.say) ? b.say : []).filter((l) => l && l.text != null &&
      [].concat(typeof l.text === "object" ? Object.values(l.text) : l.text).some((v) => String(v ?? "").trim()));
    const exits = Array.isArray(b.choices) ? b.choices : !b.end && Array.isArray(b.next) ? b.next : [];
    return [lines, exits.filter(Boolean)].filter((list) => list.length).map((list) =>
      list.map((entry) => requirementChecks(entry.requires, roles, after, true)));
  }

  function previewVerdict(o) {
    const v = W.check(o);
    if (!v.ok || !o.beatId) return v;
    for (const group of beatChecks(effective(o.scripts, v.version), o.beatId, v.roles, o)) {
      if (group.some((checks) => !firstFailure(checks))) continue;
      const c = firstFailure(group[0]);
      return { ...v, ok: false, reason: c.why, detail: `Start at '${o.beatId}': ${c.detail}` };
    }
    return v;
  }

  function changesFor(checks, o) {
    if (checks.some((c) => !c.ok && !c.key)) return null;
    const fields = new Map();
    for (const c of checks) {
      if (!c.key) continue;
      if (!fields.has(c.key)) fields.set(c.key, []);
      fields.get(c.key).push(c);
    }
    const changes = [];
    for (const [key, tests] of fields) {
      if (!firstFailure(tests)) continue;
      const candidates = tests.flatMap((t) => t.values);
      if (key.startsWith("flag|")) {
        const prev = +(o.flags[key.slice(5)] || 0);
        candidates.sort((a, b) => Math.abs(a - prev) - Math.abs(b - prev) || b - a);   // a tie (e.g. "!=0" from 0): the positive value
      }
      const value = candidates.find((v) => (key !== "hour" || (v >= 0 && v < 24)) && tests.every((t) => t.accepts(v)));
      if (value === undefined) return null;
      changes.push({ key, value });
    }
    return changes;
  }

  W.applyChanges = function (changes, flags, game) {
    for (const { key, value } of changes) {
      if (key === "hour") game.hour = value;
      else if (key.startsWith("flag|")) Object.defineProperty(flags, key.slice(5), { value, writable: true, configurable: true, enumerable: true });
      else game.pass[key.slice(5)] = value;
    }
  };

  W.preview = function (o) {
    o = { flags: {}, game: W.game, ...o };
    const v = previewVerdict(o);
    if (v.ok) return v;
    let best = null, obstacle;
    const versions = [o.storyId, ...Object.keys(o.scripts).filter((id) => o.scripts[id]?.versionOf === o.storyId)];
    for (const id of versions) {
      const seated = W.check({ ...o, onlyVersion: id, skipRequires: true });
      if (!seated.ok) {
        if (id === v.version && seated.reason !== v.reason) obstacle = seated.detail;
        continue;
      }
      const s = effective(o.scripts, id), reqs = requirementChecks(s.requires, seated.roles, o);
      const [first = [[]], second = [[]]] = beatChecks(s, o.beatId, seated.roles, o);
      for (const a of first) for (const b of second) {
        const changes = changesFor(reqs.concat(a, b), o);
        if (!changes || !changes.length || (best && changes.length >= best.length)) continue;
        const flags = { ...o.flags }, game = { ...o.game, pass: { ...o.game.pass } };
        W.applyChanges(changes, flags, game);
        const fitted = previewVerdict({ ...o, flags, game });
        if (!fitted.ok || (o.beatId && s.beats?.[o.beatId] && !effective(o.scripts, fitted.version).beats?.[o.beatId])) continue;
        const played = effective(o.scripts, fitted.version);
        const labels = new Map(W.requirementsOf(played).flatMap((requires) => W.toggles({ requires }).map((t) => [t.key, t.label])));
        best = changes.map((c) => c.key.startsWith("pass|") ? { ...c, label: labels.get(c.key.slice(5)) || c.key.slice(5) } : c);
      }
    }
    const detail = !best && obstacle ? v.detail + ". " + obstacle : v.detail;
    return { ...v, detail, changes: best };
  };
})();
