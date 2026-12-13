/* Play mode's stand-in for OStimVN.dll (docs/archive/2026-12-04-studio-plan.md, "Play mode: page <-> studio bridge").
   The overlay page runs in an iframe (/index.html?studio=1); its view/js/bridge.js posts every call here as
   { osv: "call", id, op, args } and takes { osv: "reply", id, ok, data | error } and { osv: "event", type, data }.
   This file owns the scene state the DLL would report (dll/src/Scene.cpp State()), answers the ops the page uses
   (the same set as the app's mock of the DLL, app/src-tauri/src/mock.rs), drives the 3D stage, and pushes start / node / state /
   end events. navigate plays the route (transition scenes once, then their destination); jump cross-fades.
   Scripts come from the Store (unsaved edits included), cloned per call. Plain script; window.PlayHost.

   The pairing switch (docs/versions.md sections 2 and 3): H.sexes is a list of slots [{ type, sex }] in actor order
   (H.order): type is OStim's actor type in lower case ("npc" for people, e.g. "troll" for a creature), sex "M", "F" or
   "*" (any). null (or "" / []) = as the scene says. A letter string ("MF", people only) is taken too; H.toSlots()
   turns either into the list. H.pickVersion(scriptId, slots) compares type and sex per slot (CheckCore.fitsSlots /
   slotFits). An actor in a non-npc slot gets a `type` field and is named after its type ("Troll"); the stage draws it
   as a labelled placeholder mannequin (stage.setSlots). */
(function () {
  "use strict";
  const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const H = window.PlayHost = {
    st: null,              // the state the page sees
    flags: {},             // what `sets` wrote; kept across plays in this session (resetFlags() clears them)
    sexes: null,           // the play toolbar's pairing switch: slots [{ type, sex }] in actor order; null = as the scene says
    pairingFor: "",        // the story the pairing switch was last set for (play.js sets a default for a new one)
    version: null,         // the last version pick: { id, asked, order, reason, note }
    scriptId: "", startBeat: "",
    closingLines: true,    // whether Play shows the overlay’s built-in closing lines
    standIns: true,        // a beat whose scene is unknown plays its `fallback`, as the DLL does for a missing pack
    names: {},             // role -> display name (the play toolbar edits these)
  };
  let Store = null, stage = null, frame = null, ui = null;
  let session = 0, moveTok = 0, tickT = 0, autoT = 0;
  const typedIds = new Map();     // name or id entered in the Play toolbar -> NPC id

  H.init = function (store, hooks) { Store = store; ui = hooks; };
  H.loadCharNames = loadCharNames;
  /** The character id of a name typed in the Play toolbar, or "". */
  H.idOfName = function (name) {
    const n = String(name || "").trim().toLowerCase();
    return typedIds.get(n) || "";
  };
  H.findTypedNpc = async function (name) {
    const q = name.trim(), lower = q.toLowerCase();
    if (!q) return;
    try {
      const { list } = await Store.findNpcs(q);
      const exact = list.filter((c) => c.name.toLowerCase() === lower || c.id.toLowerCase() === lower);
      if (exact.length === 1) typedIds.set(lower, exact[0].id);
      else typedIds.delete(lower);
    } catch (e) { typedIds.delete(lower); }
  };
  H.setStage = function (s) { stage = s; };
  const log = (msg, level) => ui && ui.log(msg, level);
  /** lower-case actor type -> its file spelling (/api/actor-types, put on the Store by build mode), or undefined */
  H.spelled = () => (Store && Store.state && Store.state.typeSpelling) || undefined;
  /** the pairing switch's value as slots [{ type, sex }], or null: takes a slot list or pairing letters */
  H.toSlots = function (x) {
    if (typeof x === "string") return x ? (window.CheckCore && CheckCore.pairingSlots(x)) || null : null;
    if (!Array.isArray(x) || !x.length) return null;
    return x.map((y) => ({ type: String((y && y.type) || "npc").toLowerCase(), sex: (y && y.sex) || "*" }));
  };
  /** slots in words ("Man + Woman", "Woman + Troll"); "" for none */
  H.slotsName = function (x) { const sl = H.toSlots(x); return sl && window.CheckCore ? CheckCore.pairingName(sl, H.spelled()) : ""; };
  const changed = () => ui && ui.changed();

  // ---------------------------------------------------------------- scenes
  const info = (id) => CheckCore.findScene(Store.state.scenes, id)?.[1] || null;
  const known = (id) => !!info(id) || !!(stage && stage.has(id));
  function speedsOf(id) {
    const d = stage && stage.data && stage.data.scenes[id];
    if (d) return Math.max(1, d.speeds.length);
    const s = info(id);
    return Math.max(1, (s && +s.speeds) || 1);
  }
  const nameOf = (id) => (info(id) && info(id).name) || (stage && stage.data && stage.data.scenes[id] && stage.data.scenes[id].name) || id;
  const destOf = (id) => (info(id) && info(id).destination) || null;
  function edges(id) {
    const s = info(id), out = [];
    if (!s) return out;
    (s.navigations || []).forEach((n) => { if (known(n)) out.push(n); });
    if (s.destination && known(s.destination)) out.push(s.destination);
    return out;
  }
  function findRoute(from, to) {
    const prev = new Map([[from, null]]), q = [from];
    while (q.length) {
      const c = q.shift();
      if (c === to) { const r = []; for (let x = to; x !== null; x = prev.get(x)) r.unshift(x); return r; }
      for (const n of edges(c)) if (!prev.has(n)) { prev.set(n, c); q.push(n); }
    }
    return null;
  }
  H.findRoute = findRoute;
  /** OStim's navigation options of a scene, as the DLL lists them: a transition is labelled by where it lands */
  function options(id) {
    const s = info(id);
    return ((s && s.navigations) || []).filter(known).map((n) => {
      let dest = n, guard = 0;
      while (destOf(dest) && guard++ < 8) dest = destOf(dest);
      return { sceneId: n, dest, label: nameOf(dest), transition: !!destOf(n) };
    });
  }

  // ---------------------------------------------------------------- scripts and cast
  function packId() {
    const p = Store.state.pack; if (!p) return "";
    return (p.meta && p.meta.id) || String(p.dir || "").split("/").pop();
  }
  /** what the DLL's "scripts" op returns: every script of the open pack, versions with their main script's fields filled
      in (docs/versions.md), the fallbacks resolved */
  function scripts(previewBeat = true) {
    const src = Store.scripts(), all = clone(src) || {}, pid = packId(), language = BuildUtil.mainLang();
    const meta = (Store.state.pack && Store.state.pack.meta) || {};
    const portraitPacks = Array.isArray(meta.portraits) ? meta.portraits.filter((id) => typeof id === "string" && /^[a-z0-9_-]{1,64}$/.test(id)) : [];
    for (const [id, s] of Object.entries(all)) {
      if (!s || typeof s !== "object") continue;
      if (s.versionOf != null && window.CheckCore) all[id] = Object.assign(s, CheckCore.effective(src, s), { beats: s.beats });
      s.pack = pid; s.language = language;
      s.portraitPacks = portraitPacks;
      s.portraitStory = typeof meta.name === "string" && meta.name ? meta.name : pid;
      if (!H.standIns) continue;
      OsvStandIns.resolve(s, meta, known);
    }
    if (H.standIns) for (const [id, s] of Object.entries(src)) {
      const solo = OsvStandIns.soloVersion(src, id, known, CheckCore.pairingSlots);
      if (solo) all[solo].missingAnimationPacks = [...new Set([
        ...(all[solo].missingAnimationPacks || []), ...(all[id].missingAnimationPacks || []),
      ])].sort();
    }
    const s = all[H.scriptId];
    const picked = previewBeat && H.startBeat && s?.beats?.[H.startBeat];
    if (picked && H.startBeat !== s.start) {
      // Play from here skips earlier swaps. Apply an unambiguous inherited order to the preview copy only.
      if (!Object.hasOwn(picked, "positions") && Object.values(s.beats).some((b) => b?.positions)) {
        const paths = CheckCore.check(src, { scenes: Store.state.scenes, positionStory: H.scriptId }).positionPaths;
        const orders = paths?.incoming.get(H.startBeat);
        const order = orders?.size === 1 && orders.keys().next().value;
        if (order) picked.positions = order;
      }
      s.start = H.startBeat;
    }
    return all;
  }
  H.scripts = scripts;

  async function loadCharNames(scriptId) {
    if (!scriptId) return;
    const all = Store.scripts(), main = all[scriptId]?.versionOf || scriptId;
    await Store.loadCastNpcs(Object.entries(all).filter(([id, script]) => id === main || script?.versionOf === main).map(([, s]) => s));
  }
  /** the cast roles (not the player) of a script, in OStim's slot order (setup.positions) */
  H.roles = function (script) {
    const cast = (script && script.cast) || {};
    const roles = Object.keys(cast).filter((r) => r !== "player" && !(cast[r] && cast[r].id === "player"));
    const pos = Array.isArray(script?.setup?.positions) ? script.setup.positions : [];
    return pos.filter((r) => roles.includes(r)).concat(roles.filter((r) => !pos.includes(r)));
  };
  H.defaultName = (script, role, id) => BuildUtil.roleName(script, role, id || H.scriptId);
  /** the actors of a script before the DLL orders them, as role names, one per actor: setup.positions' roles first (the
      player or cast roles), then the player and the other cast roles (CheckCore.positionedRoles, the DLL's order before
      its seating); "partner" for a script with no cast. How many: the pairing's slots, else (no pairing) its first
      scene's, else two. One is the player alone (a solo story) */
  H.order = function (script) {
    const CC = window.CheckCore, roles = H.roles(script);
    const sl = script && script.pairing != null && CC ? CC.pairingSlots(script.pairing) : null;
    const f = !sl && script && CC && Store ? CC.firstScene(script, Store.state.scenes) : null;
    const p = sl ? sl.length : f ? CC.sceneSlots(f[1]).length : 2;
    const order = roles.length || script?.watch ? CC.positionedRoles(script) : ["player"];
    const n = Math.max(0, p - order.length);
    return order.concat(Array.from({ length: n }, (_, i) => i ? "partner" + (i + 1) : "partner").filter((r) => !order.includes(r)));
  };
  /** which version of a story plays for these actors, and in which order, as the DLL picks it (docs/versions.md sections
      2 and 3; dll/src/Scripts.cpp Choose): the main script and its versions in file order (a version id: only it), each
      tried in full before the next. For one, CheckCore.seatOrder: of the actor orders that fit its pairing (seated in its
      first scene's slot order) and its start scene's slots, the one with setup.dominant on the dominant slots, then
      setup.positions kept, then the given order (the player first, then the cast).
      `slots`: [{ type, sex }] per actor of H.order (or letters).
      -> { id, base: H.order of that version, order: [index into base per slot], reason } */
  H.pickVersion = function (scriptId, slots) {
    const all = Store.scripts(), CC = window.CheckCore, scenes = Store.state.scenes || {};
    const available = H.standIns ? known : () => true;
    const s0 = all[scriptId]; if (!s0) return { id: scriptId, order: null, reason: "" };
    const mainId = typeof s0.versionOf === "string" && all[s0.versionOf] ? s0.versionOf : scriptId;
    const sx = H.toSlots(slots);
    if (!sx) return { id: scriptId, order: null, reason: "" };
    // the members for this many actors: a story may have a solo version (the player alone) and one for a pair; a
    // member for another count can't take them (the DLL's "actors")
    const n = sx.length, effOf = (id) => CC.effective(all, all[id]);
    const members = s0.versionOf != null && mainId !== scriptId ? [scriptId] : [mainId].concat(Object.keys(all).filter((k) => all[k] && all[k].versionOf === mainId));
    const group = members.filter((id) => H.order(effOf(id)).length === n);
    if (!group.length) return { id: "", order: null, reason: "actors" };
    let why = "";
    const solos = new Set();
    for (const id of group) {
      const s = effOf(id);
      if (s.pairing != null && !CC.pairingSlots(s.pairing)) { why = why || "invalid"; continue; }   // a broken pairing never fits
      const base = H.order(s);
      // the actors as a mod passes them (the player first, then the cast), each with its switch slot (by role)
      const given = CC.castRoles(s).length ? CC.givenRoles(s).concat(base.filter((r) => r !== "player" && !Object.hasOwn(s.cast, r))) : base;
      const actors = given.map((r) => { const x = sx[base.indexOf(r)] || { type: "npc", sex: "*" }; return { player: r === "player", id: (s.cast && s.cast[r] && s.cast[r].id) || "", type: x.type || "npc", sex: x.sex || "*" }; });
      const pairing = s.pairing == null ? null : CC.seatedSlots(all, all[id], scenes, undefined, available);
      const sd = CC.firstScene(s, scenes, undefined, available);
      const r = CC.seatOrder(s, actors, { pairing, start: sd ? CC.sceneSlots(sd[1]) : null });
      if (r.order) {
        const solo = H.standIns && OsvStandIns.soloVersion(all, id, known, CC.pairingSlots);
        if (!solo) return { id, base, order: r.order.map((i) => base.indexOf(given[i])), reason: "" };
        const player = actors.find((a) => a.player);
        const scene = CC.startScene(effOf(solo), scenes, known);
        if (player && scene && CC.seatOrder(effOf(solo), [player], {
          pairing: CC.pairingSlots(all[solo].pairing), start: CC.sceneSlots(CC.findScene(scenes, scene)?.[1]),
        }).order) solos.add(solo);
        why ||= "scenes";
        continue;
      }
      if (!why || why === "actors" || why === "invalid") why = r.why;
    }
    const [solo] = solos;
    if (solo) return { id: solo, base: ["player"], order: [0], reason: "" };
    return { id: "", order: null, reason: why || "sexes" };
  };
  /** the actors the page sees, in slot order; their slots ({ type, sex }) go to stageSlots for the stage */
  let stageSlots = [];
  function buildActors(script, sceneId, slots, order) {
    const cast = (script && script.cast) || {}, CC = window.CheckCore;
    const base = H.order(script);
    const ord = order && order.length === base.length ? order.map((i) => base[i]) : base;
    const given = H.toSlots(slots);
    const sx = given && given.length === base.length ? (order && order.length === base.length ? order.map((i) => given[i]) : given) : null;
    const sl = sx || (CC && (sceneId ? CC.sceneSlots(info(sceneId)) : CC.pairingSlots(script?.pairing))) || [];
    stageSlots = ord.map((_, i) => sl[i] || { type: "npc", sex: "*" });
    return ord.map((r, i) => {
      const x = stageSlots[i], creature = x.type !== "npc";
      const typeName = creature && CC ? CC.typeName(x.type, H.spelled()) : "";
      if (r === "player") {
        const a = { formId: 20, id: "player", name: H.names.player || "Player", female: x.sex === "F", excitement: 10, climaxes: 0, player: true };
        if (creature) a.type = x.type;
        return a;
      }
      const preview = Array.isArray(H.sexes) && H.sexes[base.indexOf(r)];
      const id = preview?.id || cast[r]?.id || (r === "partner" && BuildUtil.questSpeaker(script, H.scriptId)?.id) || "studio:" + (creature ? x.type : r);
      const name = H.names[r] || preview?.name || (creature && !cast[r]?.id ? typeName : H.defaultName(script, r));
      const a = { formId: 100 + i, id, name, female: creature ? x.sex === "F" : x.sex !== "M", excitement: 25, climaxes: 0, player: false, role: r };
      if (creature) a.type = x.type;
      return a;
    });
  }
  /** role -> formId of the actors the page sees (each Studio actor stands for its role; "player" is the player) */
  function rolesOf(script, actors) {
    const cast = (script && script.cast) || {}, out = {};
    for (const r of Object.keys(cast)) {
      const a = r === "player" || (cast[r] && cast[r].id === "player") ? actors.find((x) => x.player) : actors.find((x) => !x.player && x.role === r);
      if (a) out[r] = a.formId;
    }
    return out;
  }
  /** the slot ({ type, sex }) the pairing switch gives a role of a story, or null (in actor order, before any reorder) */
  H.slotOf = function (script, role) {
    const sl = H.toSlots(H.sexes), order = H.order(script);
    return sl && sl.length === order.length && order.includes(role) ? sl[order.indexOf(role)] : null;
  };
  function setStageActors(actors) {
    if (stage?.setSlots) {
      stage.setSlots(actors.map((a, i) => {
        const x = stageSlots[i] || { type: "npc", sex: "*" };
        return { type: x.type, sex: x.type === "npc" ? (a.female ? "F" : "M") : x.sex, label: a.name };
      }));
    } else if (stage?.setSexes) stage.setSexes(actors.map((a) => a.female ? "F" : "M"));
  }

  function joinWatch(t, all) {
    const st = H.st, scenes = Store.state.scenes || {};
    const source = Store.scripts(), target = source[t.story];
    const members = [t.story, ...Object.keys(source).filter((id) => source[id]?.versionOf === t.story)];
    const player = { formId: 20, id: "player", name: st.player?.name || "Player",
      sex: window.PlayQuest?.state()?.playerSex || "*", type: "npc", player: true, excitement: 10, climaxes: 0 };
    const actors = [player, ...st.actors.map((a, i) => ({
      ...a, sex: stageSlots[i]?.sex === "*" ? "*" : a.female ? "F" : "M", type: a.type || "npc",
    }))];
    let failure = "no version fits the player and these actors";
    for (const id of target ? members : []) {
      const next = all[id];
      if (!next || next.watch || H.order(next).length !== actors.length) continue;
      const pairing = CheckCore.seatedSlots(source, source[id], scenes);
      const scene = CheckCore.startScene(next, scenes, H.standIns ? known : () => true)
        || CheckCore.fallbackOpening(scenes, actors, st.furniture);
      const opening = info(scene);
      if (!opening || !CheckCore.furnitureChildOf(st.furniture, opening.furniture)) {
        failure = "the next story needs an opening scene for this place";
        continue;
      }
      const slots = CheckCore.sceneSlots(opening);
      const fit = CheckCore.seatOrder(next, actors, { pairing, start: slots });
      if (!fit.order || slots.length !== actors.length) continue;
      const my = ++moveTok;
      st.script = "";
      push("state");
      setTimeout(async () => {
        if (my !== moveTok || !st.active) return;
        st.actors = fit.order.map((index, i) => {
          const a = actors[index];
          return { ...a, female: a.sex === "*" ? slots[i].sex === "F" : a.sex === "F" };
        });
        stageSlots = slots;
        setStageActors(st.actors);
        st.speed = 0;
        await show(scene, { speedIdx: 0 });
        if (my !== moveTok || !st.active) return;
        setScene(scene, false);
        st.script = id; st.watch = false; st.offers = []; st.completed = false;
        st.roles = Object.fromEntries(Object.entries(fit.roles).filter(([, index]) => index >= 0)
          .map(([role, index]) => [role, actors[index].formId]));
        log("The player joins the scene.", "event");
        push("node");
      }, 400);
      return {};
    }
    return failJoin("The player couldn’t join: " + failure + ".");
  }
  // ---------------------------------------------------------------- the seat and the swap (API 5: ostimvn-core
  // docs/api.md section 12 "Seat and focus"; the swap: core's watch-chair plan, section 4). The Studio has no chairs:
  // Play's "a free chair or bench is near" (WouldPlay.game.pass.seat) says whether one is
  const playerSex = () => { const x = window.PlayQuest?.state()?.playerSex; return x === "F" ? "F" : "M"; };
  /** a watch story with a seat: the player sits (state.seat) or stands; -> false when the story can't start */
  function sitDown(script) {
    const st = H.st, seat = CheckCore.seatOf(script);
    delete st.seat;
    if (!script?.watch || !CheckCore.hasSeat(script)) return true;
    if (window.WouldPlay?.game?.pass?.seat === false) {
      if (seat.required === true) { log("seat: no free chair or bench near, and the story needs one (Only start if a seat is free): in game it ends with a message", "error"); return false; }
      log("seat: no free chair or bench near: “You stay standing.” The story plays as a plain watch; seat and camera steps are skipped", "event");
      return true;
    }
    const sex = playerSex(), scene = CheckCore.seatSceneFor(seat.scene, sex);
    st.seat = { bound: true, who: "player", sex, scene, focus: "main", excitement: 0, climaxes: 0 };
    log(`seat: the player sits on ${CheckCore.seatFurniture(seat) === "bench" ? "a bench" : "a chair"} (${scene ? nameOf(scene) : "no scene for a " + (sex === "F" ? "woman" : "man")}); the camera shows the scene`, "event");
    return true;
  }
  function swapRefusal(t, all) {
    const st = H.st, source = all[st.script];
    if (!st.watch || !source || source.watch !== true) return "this ending swaps places in a watch story";
    if (!st.seat?.bound) return "the player isn't seated";
    const leaver = st.actors.find((a) => a.formId === st.roles?.[t.swap]);
    if (!leaver) return `'${t.swap}' is not in the scene`;
    if (!all[t.story]) return `'${t.story}' is not in this mod`;
    return "";
  }
  /** the swap: the leaver takes the player's seat, the player their place, and the target story plays (same scene
      when the player fits the slot, else a rebuild in game; here the stage shows the target's opening) */
  function swapWatch(t, all) {
    const why = swapRefusal(t, all);
    if (why) return failJoin("Swap refused: " + why + ".");
    const st = H.st, scenes = Store.state.scenes || {}, source = Store.scripts();
    const leaver = st.actors.find((a) => a.formId === st.roles[t.swap]);
    const sex = playerSex();
    const player = { formId: 20, id: "player", name: st.player?.name || "Player", sex, female: sex === "F", type: "npc", player: true, excitement: st.seat.excitement || 10, climaxes: st.seat.climaxes || 0 };
    const actors = st.actors.map((a) => a === leaver ? player : { ...a, sex: a.female ? "F" : "M", type: a.type || "npc" });
    const members = [t.story, ...Object.keys(source).filter((id) => source[id]?.versionOf === t.story)];
    let failure = "no version fits the player and the actors who stay";
    for (const id of members) {
      const next = all[id];
      if (!next || next.watch || H.order(next).length !== actors.length) continue;
      const pairing = CheckCore.seatedSlots(source, source[id], scenes);
      const scene = CheckCore.startScene(next, scenes, H.standIns ? known : () => true) || st.sceneId;
      const opening = info(scene);
      if (!opening) { failure = "the next story needs an opening scene"; continue; }
      const slots = CheckCore.sceneSlots(opening);
      const fit = CheckCore.seatOrder(next, actors, { pairing, start: slots });
      if (!fit.order || slots.length !== actors.length) continue;
      const here = CheckCore.sceneSlots(info(st.sceneId)), at = st.actors.indexOf(leaver);
      const mode = here[at] && CheckCore.slotFits(here[at], { type: "npc", sex }) ? "same" : "rebuild";
      const seatRole = CheckCore.seatRole(CheckCore.effective(source, next)), seat = CheckCore.seatOf(CheckCore.effective(source, next));
      const my = ++moveTok;
      st.script = "";
      push("state");
      setTimeout(async () => {
        if (my !== moveTok || !st.active) return;
        st.actors = fit.order.map((index, i) => ({ ...actors[index], female: actors[index].sex === "*" ? slots[i].sex === "F" : actors[index].sex === "F" }));
        stageSlots = slots;
        setStageActors(st.actors);
        if (scene !== st.sceneId) { await show(scene, { speedIdx: 0 }); if (my !== moveTok || !st.active) return; setScene(scene, false); }
        const leaverSex = leaver.female ? "F" : "M";
        st.seat = seatRole && seat && CheckCore.hasSeat(CheckCore.effective(source, next))
          ? { bound: true, who: seatRole, formId: leaver.formId, name: leaver.name, sex: leaverSex, scene: CheckCore.seatSceneFor(seat.scene, leaverSex), focus: "main", excitement: leaver.excitement || 0, climaxes: leaver.climaxes || 0 }
          : undefined;
        // the one on the seat is an actor of the story but not of the scene: last, marked seat (as the DLL's state)
        if (st.seat) st.actors.push({ ...leaver, seat: true });
        st.script = id; st.watch = false; st.offers = []; st.completed = false;
        st.roles = Object.fromEntries(Object.entries(fit.roles).filter(([, index]) => index >= 0).map(([role, index]) => [role, actors[index].formId]));
        if (seatRole) st.roles[seatRole] = leaver.formId;
        log(`swap: ${leaver.name} takes the seat${st.seat ? " (" + nameOf(st.seat.scene) + ")" : ""} and the player takes their place (${mode === "same" ? "the same scene" : "in game the scene is rebuilt for the player"}); the camera shows the scene`, "event");
        if (!st.seat) log(`swap: '${id}' has no seat for ${leaver.name}: in game “${leaver.name} stands aside.”`, "error");
        push("node");
      }, 400);
      return {};
    }
    return failJoin("Swap refused: " + failure + ".");
  }
  function failJoin(message) {
    stop("join failed", message);
    throw new Error(message);
  }
  /** a cast name typed in the toolbar: the page shows it at once */
  H.rename = function (role, name) {
    H.names[role] = name;
    if (!H.st || !H.st.actors) return;
    H.st.actors.forEach((a) => { if ((a.player && role === "player") || a.role === role || (!a.role && !a.player && role === "partner")) a.name = name; });
    push("state");
  };

  // ---------------------------------------------------------------- state and events
  function setScene(id, transition) {
    const st = H.st;
    st.sceneId = id; st.name = nameOf(id); st.transition = !!transition;
    st.maxSpeed = speedsOf(id) - 1;
    if (st.speed > st.maxSpeed) st.speed = st.maxSpeed;
    st.options = options(id);
    st.preview = !!(stage && stage.has(id));
  }
  function post(msg) { if (frame && frame.contentWindow) frame.contentWindow.postMessage(msg, location.origin); }
  function push(type) { if (H.st) post({ osv: "event", type, data: clone(H.st) }); changed(); }
  H.push = push;
  H.event = function (type, data) { post({ osv: "event", type, data }); };
  H.setLang = function (lang) { post({ osv: "lang", lang }); };

  function show(id, o) {
    if (!stage) return Promise.resolve({ dur: 0, preview: false });
    return stage.show(id, Object.assign({ label: nameOf(id), speedIdx: H.st ? H.st.speed | 0 : 0 }, o || {}));
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** plays a route of scenes (the first one is entered at once): transition scenes once, then on */
  async function playRoute(route, my) {
    for (let i = 0; i < route.length; i++) {
      const id = route[i], last = i === route.length - 1;
      if (my !== moveTok || !H.st || !H.st.active) return;
      const r = await show(id, { speedIdx: 0 });
      if (my !== moveTok || !H.st.active) return;
      setScene(id, !last || !!destOf(id));   // the state moves once the stage shows the scene
      push("node");
      if (last) break;
      // a transition plays once; a looping scene in the middle of a route plays one cycle
      const secs = r.dur || (info(id) && +info(id).length) || 2;
      await wait(Math.max(300, secs * 1000));
    }
  }

  // ---------------------------------------------------------------- ops
  const OPS = {
    ready: () => clone(H.st),
    async replay(a) {
      const st = H.st, script = scripts(false)[a.script];
      if (!st?.active || st.replaying || st.script !== a.script || !st.completed || !script) throw new Error("unavailable");
      const scenes = Store.state.scenes || {}, opening = CheckCore.startScene(script, scenes, H.standIns ? known : () => true);
      const have = st.furniture, want = info(opening)?.furniture;
      const setup = script.setup?.furniture;
      const required = script.requires?.furniture ?? (setup?.required === true ? setup.type : "");
      if ((want && !CheckCore.furnitureChildOf(have, want)) ||
          (required && !CheckCore.furnitureChildOf(have, required)) ||
          (setup === false && have && have !== "none")) throw new Error("furniture");
      if (opening && opening !== st.sceneId) {
        const my = ++moveTok;
        await show(opening, { speedIdx: 0 });
        if (my !== moveTok || st !== H.st || !st.active) throw new Error("unavailable");
        st.speed = 0;
        setScene(opening, false);
      }
      st.replaying = true;
      st.opening = opening;
      st.startBeat = script.start;
      log("replay: " + a.script, "event");
      return clone(st);
    },
    state: () => clone(H.st),
    scripts: () => scripts(),
    play(a) { H.st.script = a.script || ""; H.st.watch = scripts()[H.st.script]?.watch === true; H.st.offers = []; H.st.roles = rolesOf(scripts()[H.st.script], H.st.actors); sitDown(scripts()[H.st.script]); setTimeout(() => push("state"), 50); log("play " + H.st.script); return {}; },
    leave() { stop("the watcher leaves"); return {}; },
    // the seat (a seated watch): its scene, speed, climax and clothes; the camera's focus
    seat(a) {
      const seat = H.st?.seat;
      if (!seat?.bound) throw new Error("no seat");
      const who = seat.who === "player" ? "the player" : seat.name || seat.who;
      if (a.scene && a.scene !== seat.scene) { seat.scene = a.scene; log(`seat: ${nameOf(a.scene)}`); }
      if (a.speed != null) log(`seat: speed ${a.speed}`);
      if (a.undress != null && a.undress !== false) effect(`Seat: ${who} takes off ${a.undress === true || a.undress === "all" ? "everything" : [].concat(a.undress).join(", ")}`, { key: "seat-undress" });
      if (a.dress != null && a.dress !== false) effect(`Seat: ${who} puts back on ${a.dress === true || a.dress === "all" ? "everything" : [].concat(a.dress).join(", ")}`, { key: "seat-dress" });
      if (a.climax === "now") { seat.climaxes = (seat.climaxes | 0) + 1; seat.excitement = 0; log(`seat: ${who} climaxes; the seat goes on`, "event"); }
      push("state");
      return {};
    },
    focus(a) {
      const seat = H.st?.seat;
      if (!seat?.bound || (a.to !== "main" && a.to !== "seat")) throw new Error("no seat");
      if (seat.focus !== a.to) log(`camera: focus ${a.to} (${a.by === "player" ? "by the player" : "by the story"})`, "event");
      seat.focus = a.to;
      push("state");
      return {};
    },
    // the swap's preflight (before the story completes: a refusal keeps the beat) and the swap itself
    swap_check(a) {
      const all = scripts(), t = all[a.script]?.beats?.[a.beat]?.then;
      const why = !t || t.swap == null ? "this ending doesn't swap places" : swapRefusal(t, all);
      if (why) { log("swap: refused: " + why, "error"); throw new Error(why); }
      return { ok: true };
    },
    swap(a) {
      const all = scripts(), t = all[a.script]?.beats?.[a.beat]?.then;
      if (!t || t.swap == null) return failJoin("This ending needs a story to swap into.");
      return swapWatch(t, all);
    },
    join(a) {
      const all = scripts(), watch = all[a.script], target = watch?.beats?.[a.beat]?.then;
      if (watch?.watch !== true || target?.join !== true || !target.story)
        return failJoin("This ending needs a story for the player to join.");
      return joinWatch(target, all);
    },
    // a story's end with `then` (the DLL's Scene::Chain): the same scene moves to the furniture and plays the next story.
    // The Studio has no furniture to find: it moves on as if one were near
    chain(a) {
      const all = scripts(), sc = all[a.script], t = sc && sc.beats && sc.beats[a.beat] && sc.beats[a.beat].then;
      if (!t || !t.story) throw new Error("This ending needs a destination.");
      if (t.join === true && sc.watch === true) return joinWatch(t, all);
      if (t.swap != null && sc.watch === true) return swapWatch(t, all);
      H.st.script = ""; push("state");
      const pickOf = (id) => (!all[id] ? { id: "", reason: "not in this mod" } : H.toSlots(H.sexes) ? H.pickVersion(id, H.sexes) : { id, reason: "" });
      let pick = pickOf(t.story), how = t.furniture ? "moves to a " + t.furniture + " (in game OStim fades out and in)" : "stays where they are";
      const usingFallback = !!(pick.reason && t.fallback);
      if (usingFallback) { log(`then: '${t.story}' can't play (${pick.reason}): the fallback '${t.fallback}'`, "error"); pick = pickOf(t.fallback); how = "stays where they are"; }
      if (pick.reason || !pick.id) { log(`then: '${t.story}' can't play here (${pick.reason}): in game the scene ends`, "error"); stop("then: nothing to play"); return {}; }
      const next = all[pick.id], scene = next && window.CheckCore ? CheckCore.startScene(next, Store.state.scenes || {}) : "";
      const furniture = usingFallback ? "" : t.furniture || next?.setup?.furniture?.type;
      log(`then: ${a.script} → ${pick.id}: ${how}`, "event");
      const my = ++moveTok, st = H.st;
      setTimeout(async () => {
        if (scene && known(scene)) await show(scene, { speedIdx: 0 });
        if (my !== moveTok || !st.active) return;
        if (scene) setScene(scene, false);
        if (furniture) st.furniture = furniture;
        st.script = pick.id; st.watch = next?.watch === true; st.offers = []; st.roles = rolesOf(next, st.actors); st.completed = false;
        push("node");
      }, 400);
      return {};
    },
    event(a) {
      if (a.kind === "end" && a.completed) H.st.completed = true;
      const what = a.kind === "choice" ? `choice ${a.choice} at ${a.beat}` : a.kind === "end" ? `end at ${a.beat}${a.completed ? " (completed)" : " (not completed)"}` : `${a.kind} ${a.beat || ""}`;
      log("event: " + what, "event");
      if (ui && ui.onEvent) ui.onEvent(a);
      return {};
    },
    requirements(a) {
      if (a.script !== H.st.script) throw new Error("requirements need the active story");
      return a.list.map((rq) => WouldPlay.requirementsPass(rq, H.st.roles || {}, H.flags));
    },
    sets(a) {
      const s = a.sets || {};
      const before = WouldPlay.applySets(H.flags, s);
      log("sets: " + Object.keys(before).map((k) => `${k}=${JSON.stringify(s[k])} → ${H.flags[k]}`).join(", "), "event");
      return { before };
    },
    log(a) { log("page: " + a.msg, a.level === "error" ? "error" : "page"); return {}; },
    navigate(a) {
      const st = H.st, target = a.sceneId;
      if (!known(target)) throw new Error("OStim has no scene '" + target + "'");
      let route = findRoute(st.sceneId, target);
      if (!route) throw new Error("OStim refused the scene change");
      route = route.slice(1);
      // a transition goes on to its destination
      let x = target, guard = 0;
      while (destOf(x) && guard++ < 8 && !route.includes(destOf(x))) { x = destOf(x); route.push(x); }
      if (!route.length) return {};
      log(`navigate ${st.sceneId} → ${route.join(" → ")}`);
      st.speed = 0;
      const my = ++moveTok;
      setTimeout(() => playRoute(route, my), 0);
      return {};
    },
    jump(a) {
      const id = a.sceneId;
      // as the DLL (Scene.cpp Jump): never across furniture types (OStim's isChildOf either way, scene data known)
      const cur = info(H.st.sceneId), nxt = info(id);
      if (cur && nxt && window.CheckCore && !CheckCore.furnitureChildOf(cur.furniture, nxt.furniture) && !CheckCore.furnitureChildOf(nxt.furniture, cur.furniture)) {
        const err = "scene " + id + (nxt.furniture ? " is for a " + nxt.furniture : " is for no furniture") + ", the running scene " + (cur.furniture ? "is on a " + cur.furniture : "has no furniture");
        log("jump refused: " + err, "error");
        throw new Error(err);
      }
      if (!known(id)) log(`jump: '${id}' is not in the scene list (no game, or its pack is missing); it plays as a placeholder`, "error");
      else log("jump → " + id);
      const st = H.st, my = ++moveTok;
      st.speed = 0;
      if (destOf(id)) {   // a transition (an undressing scene): it plays once, then OStim goes on to where it leads
        const route = [id];
        let x = id, guard = 0;
        while (destOf(x) && guard++ < 8 && !route.includes(destOf(x))) { x = destOf(x); route.push(x); }
        setTimeout(() => playRoute(route, my), 0);
        return {};
      }
      setTimeout(() => {
        if (my !== moveTok || !st.active) return;
        show(id, { speedIdx: 0 }).then(() => { if (my === moveTok && st.active) { setScene(id, false); push("node"); } });
      }, 100);
      return {};
    },
    positions({ ids }) {
      // the scene's actors only: one on a seat (after a swap) stays last
      const st = H.st, inScene = st.actors.filter((a) => !a.seat), seated = st.actors.filter((a) => a.seat);
      const indices = ids.map((id) => inScene.findIndex((actor) => actor.formId === id));
      if (ids.length !== inScene.length || indices.includes(-1) || new Set(ids).size !== ids.length) return { ok: false };
      st.actors = indices.map((i) => inScene[i]).concat(seated);
      stageSlots = indices.map((i) => stageSlots[i]);
      setStageActors(st.actors.filter((a) => !a.seat));
      push("state");
      return { ok: true };
    },
    speed(a) {
      const st = H.st;
      st.speed = Math.max(0, Math.min(st.maxSpeed, a.value | 0));
      if (stage) stage.setSpeedIdx(st.speed);
      setTimeout(() => push("state"), 50);
      return {};
    },
    // a beat's undress / dress (the DLL calls OStim's OActor functions): the preview has no clothes, so it only logs
    clothes(a) {
      const name = (fid) => { const x = (H.st.actors || []).find((y) => y.formId === fid); return x ? x.name || (x.player ? "player" : "partner") : String(fid); };
      const part = (m) => !m ? "everything" : (window.OsvClothes ? Object.keys(OsvClothes.PARTS).filter((k) => (OsvClothes.PARTS[k] & m) === OsvClothes.PARTS[k]) : []).join(", ") || "slots 0x" + (m >>> 0).toString(16);
      (a.list || []).forEach((e) => log(`${e.dress ? "dress" : "undress"} ${name(e.formId)}: ${part(e.mask)} (in game OStim does it; the preview shows no clothes)`, "event"));
      return {};
    },
    // faces, excitement, climax, equip objects, moans (view/js/actions.js): excitement and climaxes change the preview's
    // numbers (a held climax waits at 100), the rest only logs. why "line": a line's face; "back": Back restores the
    // excitement of the beat it returns to (Play mode shows both under the scene; a beat's own effects it reads itself)
    actors(a) {
      const st = H.st, name = (x) => x.name || (x.player ? "player" : "partner");
      if (a.why === "line") (a.list || []).forEach((e) => { const x = (st.actors || []).find((y) => y.formId === e.formId); if (x && e.act === "expression") effect(`Face (${name(x)}): ${e.value === "none" ? "OStim's own again" : e.value}`, { key: "face:" + x.formId, beat: a.beat || "" }); });
      if (a.why === "back") {
        const vals = (a.list || []).filter((e) => e.act === "excitement").map((e) => { const x = (st.actors || []).find((y) => y.formId === e.formId); return x ? `${name(x)} ${Math.round(+e.value || 0)}` : ""; }).filter(Boolean);
        if (vals.length) effect("Back: excitement as it was, " + vals.join(", "), { key: "back" });
      }
      (a.list || []).forEach((e) => {
        const x = (st.actors || []).find((y) => y.formId === e.formId);
        if (!x) return log(`actors: ${e.formId} is not in the scene`, "error");
        if (e.act === "excitement") x.excitement = Math.max(0, Math.min(100, Math.round(+e.value || 0)));
        else if (e.act === "stall") x.stalled = true;
        else if (e.act === "permit") x.stalled = false;
        else if (e.act === "climax") { x.climaxes++; x.excitement = 0; x.stalled = false; }
        else if (e.act === "mute" || e.act === "unmute") x.muted = e.act === "mute";
        log(`${name(x)}: ${e.act}${e.value != null ? " " + e.value : ""}${/^(expression|equip|unequip|mute|unmute)$/.test(e.act) ? " (in game OStim does it; the preview doesn't show it)" : ""}`, "event");
      });
      setTimeout(() => push("state"), 50);
      return {};
    },
    // a beat's sequence: the preview has no sequences; it runs until the author ends it (H.endSequence, Play mode's
    // "Sequence ends"), then the story goes on by itself as in game
    sequence(a) {
      const st = H.st;
      st.sequence = true; H.sequenceId = a.id || ""; log(`sequence ${a.id} (in game OStim plays its scenes, then the story goes on; here "Sequence ends" ends it)`, "event");
      setTimeout(() => push("state"), 50);
      return {};
    },
    stopSequence() {
      H.st.sequence = false; H.sequenceId = "";
      push("state");
      return {};
    },
    auto(a) { setAuto(!!a.on); setTimeout(() => push("state"), 50); return {}; },
    stop() { stop("the page"); return {}; },
    cursor(a) { setCursor(!!a.on); return { on: H.st.cursor }; },
    ostimui(a) { log("OStim UI " + (a.on ? "on: the overlay hides (its OStim VN button brings it back)" : "off")); return {}; },
    "open-characters"() { window.open("/characters.html", "_blank"); return {}; },
  };

  async function handle(m) {
    const fn = OPS[m.op];
    let reply;
    try {
      if (!H.st) throw new Error("no scene");
      if (!fn) log("unhandled op '" + m.op + "' " + JSON.stringify(m.args || {}), "error");
      const data = fn ? await fn(m.args || {}) : {};
      reply = { osv: "reply", id: m.id, ok: true, data: data === undefined ? {} : data };
    } catch (e) {
      log(m.op + " failed: " + e.message, "error");
      reply = { osv: "reply", id: m.id, ok: false, error: e.message };
    }
    post(reply);
  }
  window.addEventListener("message", (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.osv === "call") handle(m);
  });

  /** a line for Play mode's effects row: text, { key (replaces the one with this key), keep (survives the next beat) } */
  function effect(text, o) { if (ui && ui.effect) ui.effect(text, o || {}); }
  /** an actor climaxes now (Play mode's "Climax" buttons, or the excitement tick at 100): unless the story holds their
      climax, the count goes up and the page's Director follows onClimax */
  H.climax = function (formId) {
    const st = H.st, x = st && st.active && (st.actors || []).find((y) => y.formId === formId);
    if (!x) return false;
    const n = x.name || (x.player ? "Player" : "Partner");
    if (x.stalled) { x.excitement = 100; log(`${n}: climax held (the story holds it)`, "event"); effect(`Climax held for ${n}: nothing happens`, { key: "climax:" + formId }); push("state"); return false; }
    x.climaxes++; x.excitement = 0;
    log(`${n} climaxes (${x.climaxes})`, "event");
    effect(`${n} climaxes`, { key: "climax:" + formId, keep: 1 });
    push("state");
    return true;
  };
  /** the sequence that plays ends: the story goes on (the page's Director sees state.sequence go false) */
  H.endSequence = function () {
    const st = H.st;
    if (!st || !st.sequence) return false;
    st.sequence = false; log("sequence ended", "event"); push("state");
    return true;
  };

  // ---------------------------------------------------------------- OStim's auto mode, excitement, cursor
  function setAuto(on) {
    H.st.auto = on; clearInterval(autoT); autoT = 0;
    if (!on) return;
    const my = session;
    autoT = setInterval(() => {
      const st = H.st;
      if (my !== session || !st || !st.active || st.transition) return;
      if (st.speed < st.maxSpeed && Math.random() < 0.5) { st.speed++; if (stage) stage.setSpeedIdx(st.speed); push("state"); return; }
      const opts = st.options.filter((o) => !o.transition);
      const pool = opts.length ? opts : st.options;
      if (pool.length) { const o = pool[Math.floor(Math.random() * pool.length)]; try { OPS.navigate({ sceneId: o.sceneId }); } catch (e) { log("auto: " + e.message, "error"); } }
    }, 6000);
  }
  function setCursor(on) {
    H.st.cursor = on;
    if (ui && ui.cursor) ui.cursor(on);
    setTimeout(() => H.event("cursor", { on }), 30);
  }
  H.setCursor = (on) => { if (H.st) setCursor(on); };

  // ---------------------------------------------------------------- a session: start, stop
  /** starts a script as the DLL does when its thread starts: state first, then the page loads and asks "ready".
      force: play even when no version fits the sexes ("Play anyway"): the asked script plays */
  H.start = async function (scriptId, beatId, force, version, inferredSlots) {
    H.stopTimers();
    session++; moveTok++;
    const my = session;
    await loadCharNames(scriptId);
    if (my !== session) return null;
    // the version that plays for the pairing switch's sexes, as in game
    const selected = version || scriptId;
    let pick = { id: selected || "", order: null, reason: "" };
    const pairWords = H.slotsName(H.sexes) || "these actors";
    const slots = H.toSlots(H.sexes) || inferredSlots;
    if (scriptId && slots) pick = H.pickVersion(selected, slots);
    else if (scriptId) {
      // "as the scene's slots say": actors of any sex, still seated as in game (setup.dominant on the dominant slots,
      // then positions); when even that doesn't fit, the given order plays as before
      const s0 = scripts()[selected], n = s0 ? H.order(s0).length : 0;
      const p = n ? H.pickVersion(selected, "*".repeat(n)) : null;
      if (p && !p.reason) pick = p;
    }
    if (pick.reason && force) { log(`no version of '${scriptId}' fits ${pairWords} ("${pick.reason}"): playing '${scriptId}' anyway`, "error"); pick = { id: scriptId, order: null, reason: "" }; }
    H.version = Object.assign({ asked: scriptId || "" }, pick);
    if (pick.reason) {
      log(`no version of '${scriptId}' fits ${pairWords} (in game CheckScript says "${pick.reason}"): nothing plays`, "error");
      H.scriptId = scriptId; H.st = null; changed();
      return null;
    }
    if (pick.id !== scriptId) log(`${pairWords}: in game '${pick.id}' plays (asked for '${scriptId}')`);
    H.scriptId = pick.id; H.startBeat = beatId || "";
    if (H.startBeat && !(Store.scripts()[pick.id] && Store.scripts()[pick.id].beats && Store.scripts()[pick.id].beats[H.startBeat])) {
      log(`'${pick.id}' has no beat '${H.startBeat}': it plays from its start`); H.startBeat = "";
    }
    const script = scripts(false)[H.scriptId] || null, scenes = Store.state.scenes || {};
    let scene = CheckCore.startScene(script, scenes, H.standIns ? known : () => true);
    const actors = buildActors(script, scene, slots, pick.order);
    if (!scene) {
      const slots = actors.map((a) => ({ type: a.type || "npc", sex: a.female ? "F" : "M" }));
      const setup = script?.setup?.furniture;
      const furniture = typeof setup === "string" ? setup : setup?.type;
      scene = CheckCore.fallbackOpening(scenes, slots, furniture);
      if (!scene) {
        const missing = script?.missingAnimationPacks || [];
        const detail = "No intro or idle fits the preview actors on " + (furniture ? "the " + furniture : "the floor") + "." +
          (missing.length ? " Check " + missing.join(", ") + "." : "");
        H.version = { ...H.version, reason: "opening-unavailable", detail };
        H.st = null;
        log(detail, "error");
        changed();
        return null;
      }
    }
    H.st = {
      active: true, cursor: true, ostim: true, canAuto: true, thread: 0,
      test: "", script: script ? H.scriptId : "", watch: script?.watch === true, offers: [],
      player: { name: H.names.player || "Player", race: "Nord" },
      sceneId: "", furniture: info(scene)?.furniture || "", name: "", speed: 0, maxSpeed: 0, auto: false, transition: false, sequence: false, locked: false,
      actors, options: [],
    };
    // the cast bound to the actors, as the DLL sends it (state.roles: role -> formId): bound once on the given order,
    // so each role keeps its actor whatever slot the seating gave it (the page's bindCast takes it as is)
    H.st.roles = rolesOf(script, H.st.actors);
    if (!sitDown(script)) setTimeout(() => stop("no free seat", "No free chair or bench is near, and the story needs one."), 800);
    setStageActors(H.st.actors);
    setScene(scene, false);
    if (ui && ui.cursor) ui.cursor(true);
    await show(scene, { speedIdx: 0, fade: false });
    if (my !== session) return null;
    frame = null;   // play.js attaches the new page next; it loads and asks "ready": the thread is running
    tickT = setInterval(() => {
      const st = H.st;
      if (my !== session || !st || !st.active) return;
      const level = CheckCore.sceneLevel(info(st.sceneId));
      if (!level) return;
      // OStim caps stimulation from actions such as kissing below full excitement.
      const cap = level <= 2 ? 50 : 100;
      let climaxed = false;
      for (const a of st.actors) {
        if (a.excitement < cap) a.excitement = Math.min(cap, a.excitement + 1 + st.speed);
        if (cap === 100 && a.excitement >= 100 && !a.stalled) { H.climax(a.formId); climaxed = true; }
      }
      if (st.seat?.bound && st.seat.excitement < 95) st.seat.excitement = Math.min(95, st.seat.excitement + 1);
      if (!climaxed) push("state");
    }, 1000);
    log(`start: ${H.scriptId || "(no script)"}${H.startBeat ? " from " + H.startBeat : ""} in ${scene}`);
    changed();
    return H.st;
  };
  H.resetFlags = function () { H.flags = {}; log("flags reset"); changed(); };
  H.stopTimers = function () { clearInterval(tickT); clearInterval(autoT); tickT = autoT = 0; moveTok++; };
  const builtinEnd = new WeakMap();
  H.setClosingLines = function (show) {
    H.closingLines = show;
    const triggers = frame?.contentWindow?.OSV_LINES?.triggers;
    if (!triggers) return;
    if (!builtinEnd.has(triggers)) builtinEnd.set(triggers, triggers.end);
    const partners = H.st?.actors.filter((actor) => !actor.player) || [];
    const canSpeak = (line) => {
      const who = line?.who || "narrator";
      if (who === "narrator" || who === "player") return true;
      const alias = /^partner(\d*)$/.exec(who);
      const actor = alias ? partners[(Number(alias[1]) || 1) - 1] : partners.find((actor) => actor.role === who);
      return !!actor && (!actor.type || actor.type === "npc");
    };
    triggers.end = show ? (builtinEnd.get(triggers) || []).filter((beat) => [].concat(beat).every(canSpeak)) : [];
  };
  function stop(why, detail = "") {
    if (!H.st || !H.st.active) return;
    H.setClosingLines(H.closingLines);
    H.st.active = false;
    H.stopTimers();
    log("stop (" + why + ")");
    const my = session;
    setTimeout(() => { if (my === session) { push("end"); if (ui && ui.ended) ui.ended(detail); } }, 200);
  }
  H.stop = stop;
  /** a new pack or a restart: the old page is dropped without events */
  H.drop = function () { H.stopTimers(); session++; frame = null; H.st = null; changed(); };
  H.attach = function (f) { frame = f; };
  H.frame = () => frame;
})();
