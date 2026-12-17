/* The OStim VN script checker, shared by tools/check-scripts.js (node: require) and the Studio (browser: CheckCore).
   This file has the format rules (the errors) and the shared helpers (pairings, seating, scene lookup); the scene side
   (scene levels and moves, story hints, scene asset warnings, furniture) is check-scenes.js, re-exported here.
   CheckCore.check(scripts, { isBase(sceneId) -> bool, lines, scenes, packOf(scriptId) -> pack, mainOf(scriptId) -> code }) ->
   `mainOf` (optional): the main language of the script's pack (pack.json "language"); default the script's own
   `language` (the DLL adds it), else "en". A text with nothing in its main language is an error; missing translations
   are not problems (the Studio's Translate screen lists them). texts[].main is the text's main language.
   `positionStory` (optional): return positionPaths for this story, with its slot count and incoming orders by beat.
   Each order (null for the opening seating) maps to the scenes that can be active on that path.
   `scenes` (optional): { sceneId: { actors: [{ intendedSex }], destination } } (Store.state.scenes, or base OStim's scene
   files in check-scripts.js). With it, the actor count and slot sexes of every beat's scene are checked against the
   script's `pairing` (docs/versions.md section 2). A transition scene (an undressing scene) may be a beat's scene: the
   beat shows where it leads; it can't be the first scene or a fallback.
     { items: [{ level: "error"|"warn", where, msg, scriptId, beatId }], errors, warnings, texts: [{ where, t, main }], langs: Set }
   `scripts` is { scriptId: script }; `lines` is the trigger lines object (window.OSV_LINES), optional.
   `typo(sceneId)` (optional): for an id that looks like base OStim's ("OStim...") but is not a base scene, the closest
   base ids (an array, maybe empty); null when the id is fine or unknown. Such a beat scene or fallback gets a "typo?"
   warning instead of "from an animation pack". */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CheckCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // a beat's undress / dress (view/js/clothes.js): the browser has it as OsvClothes, node requires it
  const Clothes = typeof module === "object" && module.exports ? require("../../vendor/ostimvn-core/overlay/js/clothes.js") : self.OsvClothes;
  // faces, excitement, climax, equip objects, moans, onClimax (view/js/actions.js), the same way
  const Actions = typeof module === "object" && module.exports ? require("../../vendor/ostimvn-core/overlay/js/actions.js") : self.OsvActions;
  // the spec data (spec/: the inherited fields...): node reads spec/, the browser its generated copy js/spec.js
  const Spec = typeof module === "object" && module.exports ? require("./spec.js") : self.OsvSpec;
  const WHO = /^(player|partner\d*|narrator)$/;
  const PORTRAIT_ACTOR = /^(player|partner(?:0*[1-9]\d*)?)$/;
  const PORTRAIT_EMOTION = /^[a-z0-9_-]{1,32}$/;

  function portraitEmotionErrors(emotions, roles) {
    if (!emotions || typeof emotions !== "object" || Array.isArray(emotions)) return ["emotions must be { actor: emotion }"];
    const errors = [];
    for (const [actor, value] of Object.entries(emotions)) {
      if (actor === "narrator" || !(PORTRAIT_ACTOR.test(actor) || roles.has(actor))) errors.push(`emotions: unknown portrait actor '${actor}' (use player, partner, partner2..., or a cast role)`);
      // Portrait packs can supply custom emotions. Check the filename format without assuming which pack is active.
      if (typeof value !== "string" || !PORTRAIT_EMOTION.test(value)) errors.push(`emotions '${actor}': use a portrait emotion name (1–32 characters: a-z, 0-9, _ or -)`);
    }
    return errors;
  }
  const ROLE = /^[A-Za-z][\w-]*$/, CHAR_ID = /^(player|[^|]+\.(esm|esp|esl)\|[0-9A-Fa-f]{6})$/i, FORM = /^[^|]+\.(esm|esp|esl)\|[0-9A-Fa-f]{6}$/i;
  const SCRIPT_KEYS = ["title", "start", "beats", "trigger", "priority", "cast", "setup", "requires", "sets", "pack", "language", "pairing", "versionOf", "soloFallback", "mute", "onClimax", "public", "watch", "memory", "memoryInterrupted"];
  // what a version takes from its main script unless it sets it itself (spec/script.schema.json x-inherited, as the DLL)
  const INHERITED = Spec.inherited;
  const TRIGGERS = ["scene", "manual", "quest", "test"];
  // the packs of OStim VN's own dev tests: the only ones whose script ids may start with "osvdev-"
  const DEV_PACKS = ["ostimvn", "ostimvn-dev"];
  const PAIRING = /^[MF*]+$/;
  const nextTargets = (next) => Array.isArray(next) ? next.map((n) => n && n.beat).filter((n) => typeof n === "string") : typeof next === "string" ? [next] : [];
  const BEAT_KEYS = ["scene", "positions", "fallback", "speed", "say", "next", "choices", "prompt", "end", "then", "sets", "test", "hold", "undress", "dress",
    "expression", "excitement", "climax", "equip", "unequip", "mute", "onClimax", "sequence", "noBack", "leave", "memory", "seat", "focus"];
  const THEN_KEYS = ["story", "furniture", "ref", "radius", "fallback", "join", "swap"];
  const REQUIRE_KEYS = ["quest", "global", "follower", "rank", "item", "hour", "flags", "condition", "nearby", "furniture", "where"];
  // requires.where: the kinds of place (each a Skyrim.esm location keyword, LocType*: spec/places.json, the DLL's list),
  // the weathers, and the player's situation
  const WHERE_PLACES = Object.keys(Spec.places);
  const WHERE_WEATHERS = ["clear", "cloudy", "rain", "snow"];
  const CMP = /^(>=|<=|==|!=|>|<)?\s*-?\d+$/;
  const KNOWN = /^(player|partners|partner\d*)$/;
  const TRIGGER_KINDS = ["start", "node", "faster", "slower", "auto", "climax", "end"];

  // ---- pairings (docs/versions.md sections 2 and 3): "MF" (npc slots, one letter each) or [{ type?, sex? }, ...]
  const SEXES = ["M", "F", "*"];
  const TYPE_RE = /^[a-z0-9_ -]{1,64}$/;
  /** a pairing as slots [{ type, sex }] (type lower case, default "npc"; sex M, F or *), or null when it is not valid.
      undefined / null -> null too: use pairingError() to tell "none" from "broken" */
  function pairingSlots(p) {
    if (typeof p === "string") return PAIRING.test(p) && p.length <= 8 ? [...p].map((c) => ({ type: "npc", sex: c })) : null;
    if (!Array.isArray(p) || !p.length || p.length > 8) return null;   // OStim threads take 8 actors at most (the DLL's limit)
    const out = [];
    for (const x of p) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      const type = x.type == null ? "npc" : typeof x.type === "string" ? x.type.toLowerCase() : null;
      if (!type || !TYPE_RE.test(type)) return null;
      const sex = x.sex == null ? (type === "npc" ? null : "*") : SEXES.includes(x.sex) ? x.sex : null;
      if (!sex) return null;
      out.push({ type, sex });
    }
    return out;
  }
  /** why a pairing is not valid, or "" (also "" when there is none) */
  function pairingError(p) {
    if (p == null || pairingSlots(p)) return "";
    if ((typeof p === "string" || Array.isArray(p)) && p.length > 8) return `has ${p.length} slots; OStim VN takes 1 to 8 (in game the script is off: "invalid")`;
    if (typeof p === "string") return `'${p}' is not a pairing: one letter per OStim slot, M, F or * (e.g. "MF", "FF", "MFF"), or a list of slots`;
    if (!Array.isArray(p) || !p.length) return "must be letters like \"MF\" or a list of slots [{ \"sex\": \"F\" }, { \"type\": \"troll\" }]";
    for (const [i, x] of p.entries()) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return `slot ${i} must be { type, sex }`;
      if (x.type != null && !(typeof x.type === "string" && TYPE_RE.test(x.type.toLowerCase()))) return `slot ${i}: type ${JSON.stringify(x.type)} is not an OStim actor type name`;
      if (x.sex != null && !SEXES.includes(x.sex)) return `slot ${i}: sex ${JSON.stringify(x.sex)} is not "M", "F" or "*"`;
      if (x.sex == null && (x.type == null || String(x.type).toLowerCase() === "npc")) return `slot ${i}: a human slot needs "sex" ("M", "F" or "*")`;
    }
    return "not a pairing";
  }
  /** the pairing to store for these slots: letters when every slot is a human, else the list form */
  function pairingValue(slots) {
    if (!slots || !slots.length) return undefined;
    if (slots.every((x) => (x.type || "npc") === "npc")) return slots.map((x) => x.sex || "*").join("");
    return slots.map((x) => { const t = (x.type || "npc").toLowerCase(), o = {}; if (t !== "npc") o.type = t; if (t === "npc" || (x.sex && x.sex !== "*")) o.sex = x.sex || "*"; return o; });
  }
  /** one key per distinct pairing ("" for none), to compare two versions */
  const pairingKey = (p) => { const sl = pairingSlots(p); return sl ? sl.map((x) => x.type + ":" + x.sex).join(",") : p == null ? "" : "?" + JSON.stringify(p); };
  /** a scene's slots: [{ type, sex, dom, req }] from its actors (type default "npc"; intendedSex male/female, else "*";
      dom: a dominant slot, tagged "dominant", else slot 1; req: the slot's OStim actor requirements from the scene file,
      lower case, when the scene data has them) */
  function sceneSlots(sc) {
    const acts = (sc && sc.actors) || [], tagged = acts.some((a) => a && a.dominant);
    return acts.map((a, i) => {
      const x = String((a && a.intendedSex) || "").toLowerCase();
      const o = { type: a && typeof a.type === "string" && a.type ? a.type.toLowerCase() : "npc", sex: x === "male" ? "M" : x === "female" ? "F" : "*",
        dom: tagged ? !!(a && a.dominant) : i === 0 };
      if (a && Array.isArray(a.requirements) && a.requirements.length) o.req = a.requirements.filter((r) => typeof r === "string").map((r) => r.toLowerCase());
      return o;
    });
  }
  /** a scene in scene data by id, as OStim looks ids up: the exact id, else any letter case. -> [the data's own id, data]
      or null. (OStim finds "ostim2pstandingapartmf" but reports its own spelling; the page compares ids exactly.) */
  const lowIndex = typeof WeakMap === "function" ? new WeakMap() : null;
  function findScene(sceneData, id) {
    if (!sceneData || typeof id !== "string" || !id) return null;
    if (Object.prototype.hasOwnProperty.call(sceneData, id)) return [id, sceneData[id]];
    const keys = Object.keys(sceneData);
    let ix = lowIndex && lowIndex.get(sceneData);
    if (!ix || ix.n !== keys.length) {
      ix = { n: keys.length, map: new Map() };
      for (const k of keys) if (!ix.map.has(k.toLowerCase())) ix.map.set(k.toLowerCase(), k);
      if (lowIndex) lowIndex.set(sceneData, ix);
    }
    const k = ix.map.get(id.toLowerCase());
    return k ? [k, sceneData[k]] : null;
  }
  const dataOf = (sceneData, id) => { const f = findScene(sceneData, id); return f ? f[1] : null; };

  // ---- actor order (the DLL's Choose / Evaluate, dll/src/Seating.cpp): one rule for every new thread
  /** permutations of 0..n-1 in lexicographic order, the identity first; n > 8: the identity only (the DLL's cap) */
  function* indexPerms(n) {
    const a = Array.from({ length: n }, (_, i) => i);
    yield a.slice();
    if (n > 8) return;
    for (;;) {
      let i = n - 2;
      while (i >= 0 && a[i] >= a[i + 1]) i--;
      if (i < 0) return;
      let j = n - 1;
      while (a[j] <= a[i]) j--;
      [a[i], a[j]] = [a[j], a[i]];
      for (let l = i + 1, r = n - 1; l < r; l++, r--) [a[l], a[r]] = [a[r], a[l]];
      yield a.slice();
    }
  }
  const castOf = (s) => (s && s.cast && typeof s.cast === "object" && !Array.isArray(s.cast) ? s.cast : {});
  const seatingFields = { positions: "Actor positions", dominant: "Lead actors" };
  /** setup.seat (API 5, docs/api.md section 12 "Seat and focus"): the object, or null */
  const seatOf = (s) => { const v = s && s.setup && typeof s.setup === "object" ? s.setup.seat : null; return v && typeof v === "object" && !Array.isArray(v) ? v : null; };
  /** the cast role who sits in a swap target's seat (setup.seat.who in a player story), or "": that actor is bound by
      FormID from the swap and is not in the main scene (plan B5) */
  const seatRole = (s) => { const v = seatOf(s); return v && !(s && s.watch === true) && typeof v.who === "string" && v.who && v.who !== "player" ? v.who : ""; };
  /** the cast roles of a script that are not the player (nor a swap target's seat role), in cast (file) order */
  const castRoles = (s) => { const c = castOf(s), seat = seatRole(s); return Object.keys(c).filter((r) => r !== "player" && !(c[r] && c[r].id === "player") && r !== seat); };
  /** the actors in the order a mod passes them (StartScript: the player first, then the others): the player, then the
      cast roles in cast order. Role names. */
  const givenRoles = (s) => s?.watch ? castRoles(s) : ["player"].concat(castRoles(s));
  /** the actors of a script in slot order before any pairing or dom seating, as the Studio shows them (setup.positions'
      roles first: the player or cast roles, each once; then the given order's others). Role names; one per actor. */
  function positionedRoles(s) {
    const given = givenRoles(s), pos = [];
    const p = s && s.setup && Array.isArray(s.setup.positions) ? s.setup.positions : [];
    for (const r of p) if (typeof r === "string" && given.includes(r) && !pos.includes(r)) pos.push(r);
    return pos.concat(given.filter((r) => !pos.includes(r)));
  }
  /** the cast bound to actors, as the DLL's Bind does it, once, on the order the actors are given in (so `positions`
      and `dominant` name actors, whatever slot they end up in): "player" (or id "player") is the player; a role with a
      character id takes the first actor with that id; the other roles, in cast order, take the actors left that are
      not the player, in the given order. actors: [{ player, id }]. -> { ok, roles: { role: actor index, -1 when the
      player is not among them }, detail } */
  function bindCast(s, actors) {
    const cast = castOf(s), roles = {}, used = new Set(), seat = seatRole(s), keys = Object.keys(cast).filter((r) => r !== seat);
    const pi = actors.findIndex((a) => a && a.player);
    const idOf = (c) => (c && typeof c === "object" && typeof c.id === "string" ? c.id : "");
    for (const r of keys) if (r === "player" || idOf(cast[r]) === "player") roles[r] = pi;
    for (const r of keys) {
      if (r in roles) continue;
      const id = idOf(cast[r]);
      const i = actors.findIndex((a, k) => a?.summonRole === r && !used.has(k) &&
        (!id || a.id?.toLowerCase() === id.toLowerCase()));
      if (i >= 0) { used.add(i); roles[r] = i; }
    }
    for (const r of keys) {
      const c = cast[r], id = idOf(c);
      if (r in roles || !id) continue;
      const i = actors.findIndex((a, k) => a && !a.player && !used.has(k) && typeof a.id === "string" && a.id.toLowerCase() === id.toLowerCase());   // any letter case, as the DLL
      if (i < 0) { if (c && c.optional) continue; return { ok: false, roles, detail: `role '${r}' is the character ${id}, and no actor in the scene is` }; }
      used.add(i); roles[r] = i;
    }
    for (const r of keys) {
      const c = cast[r];
      if (r in roles || idOf(c)) continue;
      const i = actors.findIndex((a, k) => a && !a.player && !used.has(k));
      if (i < 0) { if (c && typeof c === "object" && c.optional) continue; return { ok: false, roles, detail: `role '${r}' needs one more actor in the scene` }; }
      used.add(i); roles[r] = i;
    }
    return { ok: true, roles, detail: "" };
  }
  /** does an actor { type, sex } take a slot { type, sex }, as the DLL's Fits: the same type; then the sex: "*" (or an
      unknown actor sex) fits both; "B" (a female OStim lets take male slots, futa) fits M and F when `loose`, else F */
  function actorFits(slot, a, loose) {
    if (((slot && slot.type) || "npc") !== ((a && a.type) || "npc")) return false;
    const p = (slot && slot.sex) || "*", x = (a && a.sex) || "*";
    if (p === "*" || x === "*") return true;
    return x === "B" ? !!loose || p === "F" : p === x;
  }
  /** OStim VN's actor order for a new thread (dll/src/Seating.cpp Arrange), shared by the Studio's play mode and
      tests/test-seating.js. Of the orders of `actors` (permutations of the given order; more than 8 actors keep it),
      the ones that fit the pairing (seated: CheckCore.seatedSlots) and the start scene's slots (type, and sex while
      OStim's "intended sex only" is on; off, a sex fit is only preferred; a running scene: its count only), the first by:
        1. setup.dominant's actors on the start scene's dominant slots (and the others off them): most matches,
        2. setup.positions kept: most of its actors in their slot,
        3. the given order (the first permutation).
      The cast is bound once, on the given order (bindCast); the roles stay with their actors.
      actors: [{ player, id, type, sex }] in the given order (sex "M", "F", "B" or "*"/"" for unknown).
      o: { pairing: slots or null, start: the start scene's slots ([{ type, sex, dom }]) or null, newThread (default
      true; false: the order as given, as in a running scene), loose, sexOnly (default true) }.
      -> { order: [actor index per slot], roles: { role: actor index }, dom, kept } or { why, detail } (why: "cast",
      "actors", "sexes") */
  function seatOrder(s, actors, o) {
    o = o || {};
    const n = actors.length, p = o.pairing || null, st = o.start && o.start.length ? o.start : null;
    const sexOnly = o.sexOnly !== false, newThread = o.newThread !== false;
    const b = bindCast(s, actors);
    if (!b.ok) return { why: "cast", detail: b.detail };
    if (p && p.length !== n) return { why: "actors", detail: `the pairing has ${p.length} slots; there are ${n} actors` };
    if (!p && st && st.length !== n) return { why: "actors", detail: `the start scene is for ${st.length} actor${st.length > 1 ? "s" : ""}; there are ${n}` };
    const setup = (s && s.setup) || {};
    const idx = (r) => (r === "player" ? actors.findIndex((a) => a && a.player) : r in b.roles ? b.roles[r] : -1);
    const doms = new Set((Array.isArray(setup.dominant) ? setup.dominant : []).map(idx).filter((i) => i >= 0));
    const pinned = [];
    for (const r of Array.isArray(setup.positions) ? setup.positions : []) { const i = idx(r); if (i >= 0 && !pinned.includes(i)) pinned.push(i); }
    const ds = doms.size && st && st.length === n ? st.map((x) => !!x.dom) : null;
    let best = null;
    const perms = newThread ? indexPerms(n) : [actors.map((_, i) => i)];
    let rank = 0;
    for (const ord of perms) {
      const r = rank++;
      if (p && !ord.every((ai, k) => actorFits(p[k], actors[ai], o.loose))) continue;
      let sexFit = 1;
      if (st && st.length === n && newThread) {
        if (!ord.every((ai, k) => ((st[k] && st[k].type) || "npc") === ((actors[ai] && actors[ai].type) || "npc"))) continue;
        sexFit = ord.every((ai, k) => actorFits(st[k], actors[ai], o.loose)) ? 1 : 0;
        if (!sexFit && sexOnly) continue;
      }
      const dom = ds ? ord.reduce((c, ai, k) => c + (doms.has(ai) === ds[k] ? 1 : 0), 0) : 0;
      const kept = pinned.reduce((c, ai, k) => c + (ord[k] === ai ? 1 : 0), 0);
      const key = [sexFit, dom, kept, -r];
      const better = () => { for (let i = 0; i < key.length; i++) if (key[i] !== best.key[i]) return key[i] > best.key[i]; return false; };
      if (!best || better()) best = { key, ord, dom, kept };
    }
    if (!best) return { why: "sexes", detail: "no order of the actors fits " + (p ? "the pairing" + (st ? " and the start scene's slots" : "") : "the start scene's slots") };
    return { order: best.ord, roles: b.roles, dom: best.dom, kept: best.kept };
  }
  const sexFits = (a, b) => a === "*" || b === "*" || !a || !b || a === b;
  /** does slot `want` (a pairing's) take slot / actor `have` ({ type, sex }): same type, sexes fit ("*" fits both) */
  const slotFits = (want, have) => (want.type || "npc") === ((have && have.type) || "npc") && sexFits(want.sex, have && have.sex);
  /** does a pairing (any form) fit slots or actors [{ type, sex }] slot by slot */
  function fitsSlots(p, have) { const sl = pairingSlots(p); return !!sl && sl.length === have.length && sl.every((x, i) => slotFits(x, have[i])); }
  /** do the slots `want` (a pairing's, or a scene's) go into a scene's slots `have` in some order, each taking every
      actor `want` allows: the same type, and the scene's sex is "*" or the same ("*" in `want` needs "*" there) */
  function strictFitAnyOrder(want, have) {
    if (!want || !have || want.length !== have.length) return false;
    const fits = (w, h) => (w.type || "npc") === ((h && h.type) || "npc") && (((h && h.sex) || "*") === "*" || h.sex === (w.sex || "*"));
    for (const ix of indexPerms(want.length)) if (ix.every((wi, k) => fits(want[wi], have[k]))) return true;
    return false;
  }
  const permute = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => permute(a.slice(0, i).concat(a.slice(i + 1))).map((r) => [x].concat(r))));
  /** a pairing says who is in the story, in any order. OStim fills a scene's slots in order and keeps each actor in
      its slot, so the DLL seats the pairing in the slot order of a scene: the pairing's slots in the order that fits
      `have` slot by slot (as is when it already fits), or null when no order does */
  /** `beats` (optional): the story's beats, each a list of its scenes' slots (scene and fallbacks with data). Of the
      orders that fit `have`, the one that fits every beat is taken, else the one that fits the most (a beat fits when
      all its scenes do); a tie keeps the pairing's own order, then the first permutation. As the DLL's Seat. */
  function seatSlots(p, have, beats) {
    const sl = pairingSlots(p);
    if (!sl || !have || sl.length !== have.length) return null;
    const fit = (o, h) => o.length === h.length && o.every((x, i) => slotFits(x, h[i]));
    let best = null, bs = -1;
    for (const ix of indexPerms(sl.length)) {
      const o = ix.map((i) => sl[i]);
      if (!fit(o, have)) continue;
      const k = Array.isArray(beats) ? beats.filter((b) => (b || []).every((h) => fit(o, h))).length : 0;
      if (k > bs) { best = o; bs = k; }
      if (!Array.isArray(beats) || bs === beats.length) break;
    }
    return best;
  }
  /** OStim's default actor properties give every human the requirements (penis, mouth, hand, ...) except these two,
      which only a female has (OStimFemale). A male in a slot that needs one never starts. What a list's own actor
      properties or SoS/TNG change is not known here, so nothing else is judged. */
  const FEMALE_ONLY_REQ = ["vagina", "breast"];
  /** the pairing `p` against a scene's slots `have` (with `req`): null when some order of the pairing takes every slot by
      type, sex and the requirements a male lacks, or when no order fits by type and sex (the sex checks say that);
      else { slot (from 1), need } for the slot that fails in the first order that fits by type and sex */
  function startSlotMisfit(p, have) {
    const sl = pairingSlots(p);
    if (!sl || !have || sl.length !== have.length) return null;
    let first = null;
    for (const ix of indexPerms(sl.length)) {
      const o = ix.map((i) => sl[i]);
      if (!o.every((x, i) => slotFits(x, have[i]))) continue;
      const bad = o.findIndex((x, i) => x.type === "npc" && x.sex === "M" && (have[i].req || []).some((r) => FEMALE_ONLY_REQ.includes(r)));
      if (bad < 0) return null;
      if (!first) first = { slot: bad + 1, need: have[bad].req.find((r) => FEMALE_ONLY_REQ.includes(r)) };
    }
    return first;
  }
  /** does a pairing fit a scene's slots in some order (the same actors) */
  const fitsAnyOrder = (p, have) => !!seatSlots(p, have);
  /** a beat's scenes, as the DLL's beatScenes: the one it misses (`sceneMissing`, set where a stand-in plays) or its
      scene, then its fallbacks */
  const beatScenes = (b) => (b && typeof b === "object" ? [b.sceneMissing != null ? b.sceneMissing : b.scene].concat(b.fallback == null ? [] : [].concat(b.fallback)).filter((x) => typeof x === "string" && x) : []);
  /** The resolved opening used for both seating and starting (PackLoader.cpp PairLocked).
      `skipBeat` leaves out the beat being edited. -> [id, data, beat id] or null.
      (File order: the Studio sees beats in object order, where whole-number ids come first; the checker warns.) */
  function firstScene(s, sceneData, skipBeat, known = (id) => !!findScene(sceneData, id)) {
    const beats = (s && s.beats) || {};
    const pairing = pairingSlots(s && s.pairing);
    const opening = beats[s && s.start];
    const missing = opening && (opening.sceneMissing || (opening.scene && !known(opening.scene)));
    const castSize = missing && !pairing ? (s.watch ? 0 : 1) + castRoles(s).filter((role) => s.cast[role]?.optional !== true).length : 1;
    const look = (bid) => {
      const b = beats[bid];
      if (bid === skipBeat || !b || !b.scene) return null;
      const id = known(b.scene) ? b.scene : [].concat(b.fallback || []).find((x) => typeof x === "string" && x && known(x));
      const hit = findScene(sceneData, id);
      if (!hit || !hit[1] || hit[1].destination) return null;
      const d = hit[1], slots = sceneSlots(d);
      if (missing && bid !== s.start && !openingTag(d, "intro") && !openingTag(d, "idle")) return null;
      const furniture = s.setup?.furniture;
      const type = typeof furniture === "string" ? furniture : furniture?.type;
      if (!furnitureChildOf(type, d.furniture) && (!type || !furnitureChildOf(d.furniture, type))) return null;
      if (slots.length < castSize || (pairing && !fitsAnyOrder(pairing, slots))) return null;
      return [hit[0], d, bid];
    };
    return look(s && s.start) || Object.keys(beats).reduce((hit, bid) => hit || look(bid), null);
  }
  const startScene = (s, sceneData, known) => firstScene(s, sceneData, undefined, known)?.[0] || "";
  const openingTag = (d, tag) => Array.isArray(d.tags) && d.tags.some((t) => typeof t === "string" && t.toLowerCase() === tag);
  /** Preview equivalent of OLibrary's intro, then idle lookup, with the actors already in slot order. */
  function fallbackOpening(sceneData, slots, furniture) {
    if (!slots.length) return "";
    const candidates = Object.entries(sceneData || {}).filter(([, d]) => d && !d.destination && !d.noRandomSelection &&
      furnitureChildOf(furniture, d.furniture) && fitsSlots(slots, sceneSlots(d)));
    return (candidates.find(([, d]) => openingTag(d, "intro")) || candidates.find(([, d]) => openingTag(d, "idle")))?.[0] || "";
  }
  /** every beat's scenes' slots (scenes with data), for seatSlots; `skipBeat` left out */
  function beatSlots(s, sceneData, skipBeat, known = () => true) {
    // As in core's ReorderedBeats, scenes after a swap do not score the opening order.
    const beats = s?.beats || {}, changed = new Set();
    const todo = Object.keys(beats).filter((id) => beats[id]?.positions);
    if (todo.length) todo.push(...Object.values(s.onClimax || {}));
    while (todo.length) {
      const id = todo.pop(), b = beats[id];
      if (!b || changed.has(id)) continue;
      changed.add(id);
      todo.push(...nextTargets(b.next), ...Object.values(b.onClimax || {}));
      if (Array.isArray(b.choices)) for (const c of b.choices) todo.push(c?.next);
    }
    return Object.keys(beats).filter((b) => b !== skipBeat && !changed.has(b))
      .map((b) => {
        const beat = s.beats[b];
        return [beat?.scene].concat(beat?.fallback || []).filter((x) => typeof x === "string" && x && known(x))
          .map((x) => sceneSlots(dataOf(sceneData, x))).filter((h) => h.length);
      });
  }
  /** a script's pairing (its own or its main script's) seated in its first scene's slot order, as the DLL does at load
      (of the orders that fit the first scene, the one that fits every beat, else the most): slots, or the pairing as
      written when no scene is known or none fits; null without a pairing */
  function seatedSlots(all, s0, sceneData, skipBeat, known) {
    const s = effective(all, s0), sl = pairingSlots(s && s.pairing);
    if (!sl) return null;
    const f = firstScene(s, sceneData, skipBeat, known);
    return (f && seatSlots(sl, sceneSlots(f[1]), beatSlots(s, sceneData, skipBeat, known))) || sl;
  }
  /** does pairing a take every actor set that b takes (so b never plays after a). a == null takes all */
  function coversP(a, b) {
    if (a == null) return true;
    const A = pairingSlots(a), B = pairingSlots(b);
    // a pairing is who, in any order (the DLL seats it per scene): some order of a takes b slot by slot
    const takes = (o) => o.every((x, i) => x.type === B[i].type && (x.sex === "*" || x.sex === B[i].sex));
    return !!A && !!B && A.length === B.length && (A.length > 6 ? takes(A) : permute(A).some(takes));
  }

  // ---- pairings in words ("Man + Woman", "Woman + Troll", "Any pair"), for the Studio
  const TYPE_WORDS = { atronachflame: "Flame atronach", atronachfrost: "Frost atronach", atronachstorm: "Storm atronach", dragonpriest: "Dragon priest",
    icewraith: "Ice wraith", wispmother: "Wispmother", sabrecat: "Sabre cat", slaughterfish: "Slaughterfish" };
  /** a readable name for an OStim actor type: "npc" -> "Human"; "SpiderGiant" -> "Spider (giant)" (the first word is
      a type of its own), "VampireLord" -> "Vampire lord". `spelled` (optional): { lower: "FileSpelling" } from
      /api/actor-types, so a lower-case type gets its words back */
  function typeName(t, spelled) {
    const low = String(t || "npc").toLowerCase();
    if (low === "npc") return "Human";
    if (TYPE_WORDS[low]) return TYPE_WORDS[low];
    const raw = (spelled && spelled[low]) || String(t);
    const words = raw.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().split(/\s+/);
    if (words.length > 1 && spelled && spelled[words[0].toLowerCase()]) return words[0] + " (" + words.slice(1).join(" ").toLowerCase() + ")";
    return words.map((w, i) => (i ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(" ");
  }
  /** one slot in words: "Man", "Woman", "Anyone", "Troll", "Troll, female" */
  function slotName(x, spelled) {
    const t = (x && x.type) || "npc", sx = (x && x.sex) || "*";
    if (t === "npc") return sx === "M" ? "Man" : sx === "F" ? "Woman" : "Anyone";
    return typeName(t, spelled) + (sx === "M" ? ", male" : sx === "F" ? ", female" : "");
  }
  const COUNT_WORDS = ["", "Alone (any sex)", "Any pair", "Any three", "Any four", "Any five"];
  /** a pairing in words: none -> "Any pair"; "**" -> "Any pair"; "MF" -> "Man + Woman"; [{sex:F},{type:troll}] -> "Woman + Troll";
      one slot (a solo story: the player alone) -> "Man alone", "Woman alone", "Alone (any sex)" */
  function pairingName(p, spelled) {
    if (p == null) return "Any pair";
    const sl = pairingSlots(p);
    if (!sl) return "Broken pairing";
    if (sl.every((x) => x.type === "npc" && x.sex === "*")) return COUNT_WORDS[sl.length] || `Any ${sl.length} actors`;
    // "Man" alone reads like one slot of a pair; "alone" says the story has one actor
    if (sl.length === 1) return slotName(sl[0], spelled) + " alone";
    return sl.map((x) => slotName(x, spelled)).join(" + ");
  }

  /** the slots of a scene as pairing letters: "M", "F" or "*" (any / unknown) */
  function slotsOf(sc) { return ((sc && sc.actors) || []).map((a) => { const x = String((a && a.intendedSex) || "").toLowerCase(); return x === "male" ? "M" : x === "female" ? "F" : "*"; }); }
  /** does a pairing fit the actors' sexes slot by slot ("*" fits both) */
  const fits = (pairing, sexes) => pairing.length === sexes.length && [...pairing].every((c, i) => c === "*" || sexes[i] === "*" || c === sexes[i]);
  /** does pairing a take every actor set that b takes (so b never plays after a) */
  const covers = (a, b) => a == null || (a.length === b.length && [...a].every((c, i) => c === "*" || c === b[i]));
  /** edit distance (Levenshtein), case-insensitive; stops early past `max` */
  function distance(a, b, max) {
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i]; let lo = i;
      for (let j = 1; j <= b.length; j++) { row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (row[j] < lo) lo = row[j]; }
      if (lo > max) return max + 1;
      prev = row;
    }
    return prev[b.length];
  }
  /** the ids of `known` closest to `id`: at most n, within an edit distance that grows with the id's length, and no more
      than one edit worse than the best */
  function nearest(id, known, n) {
    const max = Math.max(3, Math.floor(String(id).length / 5)), out = [];
    for (const k of known) { const d = distance(id, k, max); if (d <= max) out.push([d, k]); }
    out.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : 1));
    return out.filter((x) => x[0] <= out[0][0] + 1).slice(0, n || 3).map((x) => x[1]);   // the best, and one edit worse
  }
  /** a version with the main script's fields filled in (docs/versions.md) */
  function effective(scripts, s) {
    const main = s && typeof s.versionOf === "string" ? scripts[s.versionOf] : null;
    if (!main || typeof main !== "object") return s;
    const out = Object.assign({}, s);
    for (const k of INHERITED) if (out[k] === undefined && main[k] !== undefined) out[k] = main[k];
    return out;
  }
  /** the story groups: main id -> [main id, version ids...] in file (object) order */
  function groups(scripts) {
    const g = {};
    for (const [id, s] of Object.entries(scripts)) if (s && typeof s === "object" && s.versionOf == null) g[id] = [id];
    for (const [id, s] of Object.entries(scripts)) if (s && typeof s === "object" && typeof s.versionOf === "string" && g[s.versionOf]) g[s.versionOf].push(id);
    return g;
  }

  function unrecruitableFollowers(story, npcOf) {
    if (!npcOf) return [];
    const npcs = new Map();
    for (const role of [].concat(story.requires?.follower ?? [])) {
      const id = story.cast?.[role]?.id;
      if (typeof id !== "string" || !CHAR_ID.test(id)) continue;
      const npc = npcOf(id);
      if (npc?.follower === false) npcs.set(id.toLowerCase(), npc.name || role);
    }
    return [...npcs];
  }

  // the scene side of the checker (check-scenes.js): scene levels and moves, story hints, scene asset warnings and
  // furniture; it gets the helpers above, its names are this module's too
  const Scenes = (typeof module === "object" && module.exports ? require("./check-scenes.js") : self.OsvCheckScenes)({
    Actions, findScene, dataOf, pairingSlots, pairingName, sceneSlots, slotFits, beatScenes, effective, groups, fits
  });
  const {
    sceneLevel, moveBetween, scenePath, nearRepeat, storyHints, sceneAssetWarnings, groupSceneAssets,
    furnitureChildOf, furnitureIs, furnitureMismatch, furnitureScene, chainStory, CHOICE_MAX, LINE_MAX, MEMORY_MAX,
    MEMORY_NOT_NAMES, LEVEL_WORDS, BODY_MOD, FURN_WORDS, BED_SNAP_RADIUS, isBedSnap, bedPosture, bedSafe
  } = Scenes;

  // ---------------------------------------------------------------- seat and swap (API 5: docs/api.md section 12,
  // "Seat and focus"; the swap: core's watch-chair plan, section 4)
  const SEAT_KEYS = ["who", "furniture", "ref", "radius", "scene", "undress", "required", "summon"];
  const SEAT_BEAT_KEYS = ["scene", "speed", "climax", "undress", "dress"];
  const SEAT_FURNITURE = ["chair", "bench", "none"];
  /** a seat's furniture: chair (a bench when no chair is free; the default), bench, or none (no seat: standing) */
  const seatFurniture = (seat) => (seat && typeof seat.furniture === "string" ? seat.furniture : "chair");
  /** the story has a seat thread: setup.seat with furniture other than none */
  const hasSeat = (s) => { const v = seatOf(s); return !!v && seatFurniture(v) !== "none"; };
  /** a watch story that seats the player */
  const playerSeat = (s) => !!(s && s.watch === true && hasSeat(s) && (seatOf(s).who == null || seatOf(s).who === "player"));
  /** a beat's seat as an object ({ scene } for the short form, a string), or null */
  const beatSeat = (b) => (b && typeof b.seat === "string" ? { scene: b.seat } : b && b.seat && typeof b.seat === "object" && !Array.isArray(b.seat) ? b.seat : null);
  /** a seat scene (an id, or { M, F }) for an actor's sex; the other sex's when that one is missing (the overlay's
      Director.seatScene does the same) */
  function seatSceneFor(scene, sex) {
    if (typeof scene === "string") return scene;
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) return "";
    return scene[sex] || scene[sex === "F" ? "M" : "F"] || "";
  }
  /** a seat scene as [sex, id] entries; sex "" for a plain id (it serves both) */
  const seatSceneEntries = (scene) => (typeof scene === "string" && scene ? [["", scene]]
    : scene && typeof scene === "object" && !Array.isArray(scene) ? Object.entries(scene).filter(([k, v]) => (k === "M" || k === "F") && typeof v === "string" && v) : []);
  /** "" when a seat scene value has the right shape, else why */
  function seatSceneError(scene) {
    if (typeof scene === "string") return scene ? "" : "scene is empty: choose a scene";
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) return 'scene must be a scene id or one per sex: { "M": "<id>", "F": "<id>" }';
    const keys = Object.keys(scene);
    if (!keys.length) return 'scene is empty: give { "M": "<id>", "F": "<id>" }';
    const bad = keys.find((k) => k !== "M" && k !== "F");
    if (bad) return `scene: '${bad}' is not M or F (one scene per sex: { "M": "<id>", "F": "<id>" })`;
    if (keys.some((k) => typeof scene[k] !== "string" || !scene[k])) return "scene: each entry must be a scene id";
    return "";
  }
  /** why scene data d can't play as a seat on `furniture` (chair: a chair, or a bench when no chair is free; bench) for
      an actor of `sex` ("M", "F", or "" for either): { kind: "actors" | "furniture" | "sex" | "transition", msg }, or
      null (it can, or d is unknown). Chair scenes play on benches too (bench is a chair subtype) */
  function seatSceneProblem(d, furniture, sex) {
    if (!d) return null;
    if (d.destination) return { kind: "transition", msg: "is a transition (OStim moves on by itself): use the scene it leads to" };
    const sl = sceneSlots(d);
    if (sl.length && sl.length !== 1) return { kind: "actors", msg: `has ${sl.length} actors: a seat scene is for one actor` };
    if (sl.length === 1 && (sl[0].type || "npc") !== "npc") return { kind: "actors", msg: `is for a ${sl[0].type}: a seat scene is for a human actor` };
    const f = typeof d.furniture === "string" ? d.furniture.toLowerCase() : "";
    const want = furniture === "bench" ? "bench" : "chair";
    if (!f || f === "none") return { kind: "furniture", msg: `has no furniture: a seat scene plays on a ${want}` };
    if (!furnitureChildOf(want, f))
      return { kind: "furniture", msg: want === "chair" && furnitureChildOf(f, "chair")
        ? `is on a ${f}: the seat looks for a chair first, where a ${f} scene can't play. Use a chair scene (they play on benches too), or set the seat's furniture to bench`
        : `is on a ${f}: the seat is a ${want}` };
    if (sex && sl.length === 1 && sl[0].sex !== "*" && sl[0].sex !== sex) return { kind: "sex", msg: `is for ${sl[0].sex === "M" ? "a man" : "a woman"}` };
    return null;
  }
  /** the actors after a swap: the watch's slots with the leaver's slot taken by a player of `playerSex`. leaverSex
      "M" / "F", or "" when unknown (then any human slot may be the leaver). -> candidate slot lists, one per distinct
      outcome ([] when no slot can be the leaver) */
  function swapActors(watchSlots, leaverSex, playerSex) {
    const out = [], seen = new Set();
    (watchSlots || []).forEach((x, i) => {
      if ((x.type || "npc") !== "npc") return;
      if (leaverSex && x.sex && x.sex !== "*" && x.sex !== leaverSex) return;
      const rest = watchSlots.filter((_, k) => k !== i).map((y) => ({ type: y.type || "npc", sex: y.sex || "*" }));
      rest.push({ type: "npc", sex: playerSex || "*" });
      const key = rest.map((y) => y.type + ":" + y.sex).sort().join();
      if (!seen.has(key)) { seen.add(key); out.push(rest); }
    });
    return out;
  }
  /** does a version of story `target` take a swap's actors for a player of `playerSex` (the target's pairing, any
      order, as the DLL's ArrangeSwap + CheckJoinVersion)? true / false, or null when it can't be told */
  function swapFits(all, target, watchSlots, leaverSex, playerSex, sceneData) {
    const candidates = swapActors(watchSlots, leaverSex, playerSex);
    if (!candidates.length || !all[target]) return null;
    const main = typeof all[target].versionOf === "string" ? all[target].versionOf : target;
    const ids = [main].concat(Object.keys(all).filter((k) => all[k] && all[k].versionOf === main));
    return candidates.some((actors) => ids.some((v) => {
      const e = all[v] && typeof all[v] === "object" ? effective(all, all[v]) : null;
      if (!e || e.watch === true) return false;
      const next = pairingSlots(e.pairing) || sceneSlots(firstScene(e, sceneData)?.[1]);
      return !next.length || fitsAnyOrder(actors, next);
    }));
  }
  /** the OStim VN API a story needs in pack.json: 5 for a seat, focus or swap, 3 for a watch story, else 0 */
  function storyApi(s) {
    if (!s || typeof s !== "object") return 0;
    const beats = s.beats && typeof s.beats === "object" ? Object.values(s.beats) : [];
    if ((s.setup && typeof s.setup === "object" && s.setup.seat !== undefined) || beats.some((b) => b && typeof b === "object" &&
      (b.seat !== undefined || b.focus !== undefined || (b.then && typeof b.then === "object" && b.then.swap !== undefined)))) return 5;
    return s.watch === true ? 3 : 0;
  }

  function check(scripts, opts) {
    opts = opts || {};
    const isBase = opts.isBase || ((id) => /^OStim/i.test(id));
    const sceneData = opts.scenes || null;
    const packOf = opts.packOf || (() => "");
    const all = scripts;
    const mainOf = opts.mainOf || ((id) => (all[id] && typeof all[id].language === "string" && all[id].language) || "en");
    // the trigger lines (data/lines.js) are English
    const mainHere = () => (cur.scriptId ? mainOf(cur.scriptId) || "en" : "en");
    let positionPaths; // Only the open story needs its slot orders and active scenes for the editor.
    const items = [], langs = new Set(["en"]), texts = [], bodyPacks = new Map();
    let errors = 0, warnings = 0, roleNames = new Set(), cur = { scriptId: "", beatId: "" };
    let watchNow = false;   // the script being checked is a watch story: the thread holds only NPCs (docs/api.md section 12)
    // how many actors besides the player the script's scenes have (its pairing, else its start scene); null = unknown
    // (trigger lines, no scene data). A solo story (the player alone) has 0: no partner speaks or is named in it
    let others = null;
    const err = (where, msg) => { errors++; items.push({ level: "error", where, msg, scriptId: cur.scriptId, beatId: cur.beatId }); };
    const warn = (where, msg, fields) => { warnings++; items.push({ level: "warn", where, msg, scriptId: cur.scriptId, beatId: cur.beatId, ...fields }); };
    const isKnown = (n) => KNOWN.test(n) || roleNames.has(n);
    // the seat (API 5): a role's sex from its character ("" when unknown), a seat's clothes value, its scenes
    const sexOfRole = (story, role) => {
      const id = castOf(story)[role]?.id, npc = typeof id === "string" && id !== "player" && opts.npcOf ? opts.npcOf(id) : null;
      return npc && npc.female != null ? (npc.female ? "F" : "M") : "";
    };
    function seatClothes(where, v) {
      if (v == null || typeof v === "boolean") return;
      if (typeof v === "object" && !Array.isArray(v)) return err(where, 'is for the seated actor alone: true, "all", "top", "bottom" or a list of parts');
      if (Clothes) Clothes.parse(v).errors.forEach((e) => err(where, e));
    }
    function seatScenesFit(where, scene, furniture, sex) {
      for (const [k, id] of seatSceneEntries(scene)) {
        const hit = findScene(sceneData, id), d = hit && hit[1];
        const label = k ? `the ${k === "M" ? "man's" : "woman's"} scene '${id}'` : `scene '${id}'`;
        if (!d) { if (sceneData && Object.keys(sceneData).length) warn(where, `${label} is not in the scene list: without it the seat doesn't start and the player stands`); continue; }
        if (hit[0] !== id) warn(where, `scene id case: use '${hit[0]}' (${label})`);
        const p = seatSceneProblem(d, furniture, k || sex);
        if (p) { err(where, `${label} ${p.msg}` + (p.kind === "sex" && k ? `: put it under ${k === "M" ? "F" : "M"}, or choose a scene for ${k === "M" ? "a man" : "a woman"}` : "")); continue; }
        const one = sceneSlots(d)[0];
        if (!k && !sex && one && one.sex !== "*")
          warn(where, `${label} is for ${one.sex === "M" ? "a man" : "a woman"}: a ${one.sex === "M" ? "female" : "male"} player doesn't sit down (OStim keeps intended sexes). Give one scene per sex: { "M": "<id>", "F": "<id>" }`);
      }
    }
    const stageSaid = new Set();   // a stage-like flag is named once per script
    // a text's words in the main language (for the hints on length and repeats)
    const plain = (t) => (typeof t === "string" ? t : t && typeof t === "object" && !Array.isArray(t) ? String(t[mainHere()] || t.en || Object.values(t)[0] || "") : "");

    // base OStim's scenes' slots (no transitions), once per check: for "could a base fallback fit this version at all?"
    let baseList = null;
    const baseSlots = () => baseList || (baseList = Object.keys(sceneData || {}).filter((k) => isBase(k) && !sceneData[k].destination)
      .map((k) => sceneSlots(sceneData[k])).filter((sl) => sl.length));

    // partner, partner2...: the 1st, 2nd... actor that is not the player; partners: all of them. 0 for none
    const partnerIndex = (n) => { const m = /^partner(\d*)$/.exec(n || ""); return m ? (m[1] ? +m[1] : 1) : n === "partners" ? 1 : 0; };
    const nobody = () => (watchNow ? `the story has ${others} actor${others > 1 ? "s" : ""} (the watcher is not one of them)` :
      others === 0 ? "the story is for the player alone" : `the story has ${others} actor${others > 1 ? "s" : ""} besides the player`);
    function checkPlaceholders(where, s) {
      for (const m of String(s).matchAll(/\{([^}]*)\}/g)) {
        if (!isKnown(m[1])) err(where, `unknown placeholder {${m[1]}}`);
        else if (others != null && partnerIndex(m[1]) > others) warn(where, `{${m[1]}}: ${nobody()}, so it reads "them"`);
      }
    }
    function checkText(where, t, required) {
      if (t == null || t === "") { if (required) err(where, "no text"); return; }
      const main = mainHere();
      if (typeof t === "object") {
        if (Array.isArray(t)) return err(where, "text is a list; use a string or { en: ..., de: ... }");
        if (t[main] == null || t[main] === "") err(where, `no text in the main language (${main}): it is what shows when a language has no translation`);
        Object.keys(t).forEach((c) => { if (!/^[a-z]{2}$/.test(c)) warn(where, `language code '${c}' is not two lower-case letters`); langs.add(c); });
        Object.values(t).forEach((v) => checkPlaceholders(where, v));
      } else checkPlaceholders(where, t);
      texts.push({ where, t, main });
    }
    /** a memory for SkyrimNet: a text (string or { en, ... }), plain sentences that name the actors (docs/reference.md) */
    function checkMemory(where, t) {
      if (t == null) return;
      if (typeof t !== "string" && (typeof t !== "object" || Array.isArray(t))) return err(where, 'must be a text: "{player} and {lydia} ..." or { "en": "..." }');
      const vals = typeof t === "string" ? [t] : Object.values(t);
      if (vals.some((v) => typeof v !== "string")) return err(where, "every language's text must be a string");
      if (typeof t === "object" && !Object.keys(t).length) return err(where, 'is empty: leave the field out, or write one or two sentences');
      Object.keys(typeof t === "object" ? t : {}).forEach((c) => { if (!/^[a-z]{2}$/.test(c)) warn(where, `language code '${c}' is not two lower-case letters`); });
      vals.forEach((v) => checkPlaceholders(where, v));
      // SkyrimNet gets English when there is English (its model reads it), else the main language
      const sent = typeof t === "string" ? t : t.en || t[mainHere()] || vals.find((v) => v) || "";
      const plainText = sent.replace(/<[^>]{0,32}>/g, "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
      if (!plainText) return warn(where, "is empty: SkyrimNet gets nothing (or the auto summary). Write one or two sentences, or leave the field out");
      // names are filled in: count a placeholder as about 10 characters
      const est = plainText.replace(/\{[^}]*\}/g, "Xxxxxxxxxx").length;
      if (est > MEMORY_MAX) warn(where, `is about ${est} characters: SkyrimNet gets the first ${MEMORY_MAX} (cut at a word). Keep it to one or two sentences: who, what, where, how it ended`);
      // a name: a placeholder, or a capitalised word that is not a pronoun or a sentence opener ("She", "After")
      const names = /\{[^}]+\}/.test(plainText) || plainText.split(/\s+/).some((w) => {
        const word = w.replace(/^[^\p{L}]+|[^\p{L}']+$/gu, "");
        return /^\p{Lu}/u.test(word) && !MEMORY_NOT_NAMES.has(word.toLowerCase());
      });
      if (!names) warn(where, "names no one (only he / she / they): the NPC who remembers it can't tell who it was about. Use {player} and the cast roles, e.g. \"{lydia} kissed {player} by the fire.\"");
    }
    function checkLine(where, l) {
      if (!l || typeof l !== "object") return err(where, "a line must be { who, text }");
      if (!WHO.test(l.who || "") && !roleNames.has(l.who)) err(where, `who '${l.who}' is not player, partner, partner2..., narrator, or a cast role`);
      else if (others != null && partnerIndex(l.who) > others) err(where, `who '${l.who}': ${nobody()}: the line would show with no name. Give it to ${others ? "someone in the scene" : "the player or the narrator"}`);
      if (l.emotion != null && typeof l.emotion !== "string") err(where, "emotion must be a string");
      if (l.emotions !== undefined) {
        portraitEmotionErrors(l.emotions, roleNames).forEach((message) => err(where, message));
        if (l.emotions && typeof l.emotions === "object" && !Array.isArray(l.emotions) && others != null) {
          for (const actor of Object.keys(l.emotions)) {
            if (!roleNames.has(actor) && partnerIndex(actor) > others) err(where, `emotions '${actor}': ${nobody()}`);
          }
        }
      }
      if (l.expression != null) {
        if (typeof l.expression !== "string" || !(Actions ? Actions.NAME : /./).test(l.expression)) err(where, `expression: use an OStim expression event (${Actions ? Actions.EXPRESSIONS.join(", ") : "kiss, moan"}, or one a mod adds)`);
        else if ((l.who || "narrator") === "narrator") warn(where, "expression on a narrator line: the narrator has no face; give the line to someone, or set the face on the scene step");
      }
      checkText(where, l.text, true);
    }
    function checkSets(where, sets) {
      if (sets == null) return;
      if (typeof sets !== "object" || Array.isArray(sets)) return err(where, "sets must be { flag: value }");
      for (const [k, v] of Object.entries(sets)) {
        if (!(Number.isInteger(v) || /^[+-]\d+$/.test(String(v)))) err(where, `sets '${k}': ${JSON.stringify(v)} is not a whole number or "+1" / "-1"`);
        // a flag that plays a quest stage: it moves no quest and shows no journal
        else if (/(^|[._-])(stage|quest_?stage)$/i.test(k) && !stageSaid.has(cur.scriptId + "|" + k) && stageSaid.add(cur.scriptId + "|" + k)) warn(where, `flag '${k}' is named like a quest stage, but a flag moves no quest and shows no journal: a quest start's "endings" (a stage per end beat) or "on_end" set stages`);
      }
    }
    function checkRequirements(W, rq, st) {
      if (rq === undefined) return;
      if (!rq || typeof rq !== "object" || Array.isArray(rq)) return err(W + " requires", "requires must be an object");
      for (const k of ["quest", "global", "rank", "item", "nearby", "flags"])
        if (Object.hasOwn(rq, k) && (!rq[k] || typeof rq[k] !== "object" || Array.isArray(rq[k]))) {
          err(W + " requires." + k, "must be an object");
          rq = { ...rq, [k]: {} };
        }
      for (const k of Object.keys(rq)) if (!REQUIRE_KEYS.includes(k)) err(W + " requires", `unknown requirement '${k}' (${REQUIRE_KEYS.join(", ")})`);
      for (const k of ["quest", "global"]) for (const [f, c] of Object.entries(rq[k] || {})) {
        if (!FORM.test(f)) err(W + " requires." + k, `'${f}' is not "<plugin>|<6 hex>"`);
        if (!((typeof c === "string" || typeof c === "number") && CMP.test(String(c)))) err(W + " requires." + k, `'${c}' is not a comparison like ">=20"`);
      }
      for (const [r, c] of Object.entries(rq.rank || {})) { if (!roleNames.has(r)) err(W + " requires.rank", `'${r}' is not a cast role`); if (!((typeof c === "string" || typeof c === "number") && CMP.test(String(c)))) err(W + " requires.rank", `'${c}' is not a comparison`); }
      for (const [f, n] of Object.entries(rq.item || {})) { if (!FORM.test(f)) err(W + " requires.item", `'${f}' is not "<plugin>|<6 hex>"`); if (!Number.isInteger(n) || n < 1) err(W + " requires.item", "the count must be a positive whole number"); }
      for (const [r, d] of Object.entries(rq.nearby || {})) { if (!roleNames.has(r)) err(W + " requires.nearby", `'${r}' is not a cast role`); if (typeof d !== "number" || d <= 0) err(W + " requires.nearby", "the radius must be positive"); }
      if (Object.hasOwn(rq, "follower") && ![].concat(rq.follower).every((r) => roleNames.has(r))) err(W + " requires.follower", "names a role that is not in the cast");
      if (Object.hasOwn(rq, "hour") && !(Array.isArray(rq.hour) && rq.hour.length === 2 && rq.hour.every((x) => typeof x === "number" && x >= 0 && x <= 24))) err(W + " requires.hour", "use two numbers 0-24 [from, to], e.g. [18, 4]");
      for (const [k, c] of Object.entries(rq.flags || {})) if (!((typeof c === "string" || typeof c === "number") && CMP.test(String(c)))) err(W + " requires.flags", `'${k}': '${c}' is not a comparison`);
      if (Object.hasOwn(rq, "condition") && (typeof rq.condition !== "string" || !FORM.test(rq.condition))) err(W + " requires.condition", "use \"<plugin>|<6 hex>\" of a perk with conditions");
      if (Object.hasOwn(rq, "furniture")) {
        if (!st) err(W + " requires.furniture", "furniture only applies to story starts");
        else if (typeof rq.furniture !== "string") err(W + " requires.furniture", "must be a furniture type");
        else if (!(st.furniture && st.furniture.type === rq.furniture)) warn(W + " requires.furniture", "also set setup.furniture to that type");
      }
      if (Object.hasOwn(rq, "where")) {
        const w = rq.where;
        if (w === null || typeof w !== "object" || Array.isArray(w)) err(W + " requires.where", 'use { "places": ["inn"], "indoors": true, "sneaking": false, "weather": "rain" }');
        else {
          for (const k of Object.keys(w)) if (!["places", "indoors", "sneaking", "riding", "fighting", "weather"].includes(k)) err(W + " requires.where", `unknown field '${k}' (places, indoors, sneaking, riding, fighting, weather; for a distance use requires.nearby)`);
          if (w.places != null && !(Array.isArray(w.places) && w.places.every((p) => WHERE_PLACES.includes(p) || FORM.test(p)))) err(W + " requires.where", `places is a list of kinds of place (${WHERE_PLACES.join(", ")}) or location ids "<plugin>|<6 hex>"`);
          for (const k of ["indoors", "sneaking", "riding", "fighting"]) if (w[k] != null && typeof w[k] !== "boolean") err(W + " requires.where", `${k} is not true or false`);
          if (w.weather != null && !WHERE_WEATHERS.includes(w.weather)) err(W + " requires.where", `weather '${w.weather}' is not one of ${WHERE_WEATHERS.join(", ")}`);
        }
      }
    }
    function checkScriptFields(W, s) {
      roleNames = new Set(Object.keys(castOf(s)));
      for (const [r, c] of Object.entries(s.cast || {})) {
        if (!ROLE.test(r) || WHO.test(r) && r !== "player") err(W + " cast", `role '${r}': use a name like "lydia" (not partner, narrator)`);
        if (c && c.id != null && !CHAR_ID.test(c.id)) err(W + " cast", `role '${r}': id '${c.id}' is not "player" or "<plugin>|<6 hex>"`);
        // the speaker tab's name (as the DLL's PackLoad.cpp: a string or a language map of strings)
        if (c && c.name != null) {
          const n = c.name;
          if (typeof n === "string" || (n && typeof n === "object" && !Array.isArray(n) && Object.keys(n).length && Object.values(n).every((v) => typeof v === "string"))) checkText(`${W} cast ${r} name`, n, false);
          else err(W + " cast", `role '${r}': name is not a text ("Colette" or { "en": "Colette", "ru": "Колетта" })`);
        }
      }
      const st = s.setup || {};
      for (const [key, label] of Object.entries(seatingFields)) {
        const value = st[key];
        if (value === undefined) continue;
        if (!Array.isArray(value)) { err(W + " " + label, "expected a list of role names. Open Cast positions and Lead to reset it."); continue; }
        const seen = new Set();
        for (const role of value) {
          if (typeof role !== "string") err(W + " " + label, "every entry must be a role name");
          else if (role !== "player" && !roleNames.has(role))
            err(W + " " + label, `'${role}' has no cast role to place. Choose the player or add a cast role.`);
          else {
            const actor = castOf(s)[role]?.id === "player" ? "player" : role;
            if (seen.has(actor)) warn(W + " " + label, `'${role}' refers to an actor already in the list`);
            seen.add(actor);
          }
        }
      }
      if (st.furniture != null && st.furniture !== false && !(typeof st.furniture === "object" && typeof st.furniture.type === "string"))
        err(W + " setup", `furniture must be false or { type: "bed", radius, required }`);
      checkRequirements(W, s.requires, st);
      const tr = [].concat(s.trigger == null ? ["manual"] : s.trigger);
      tr.forEach((t) => { if (!TRIGGERS.includes(t)) err(W + " trigger", `'${t}' is not ${TRIGGERS.join(", ")}`); });
      if (s.priority != null && typeof s.priority !== "number") err(W, "priority must be a number");
      checkSets(W + " sets", s.sets);
      return tr;
    }

    const starts = {}, firstByCase = new Map(), ambiguous = new Set();
    for (const [id, s0] of Object.entries(scripts)) {
      cur = { scriptId: id, beatId: "" };
      others = null;
      const W = `script '${id}'`;
      if (!s0 || typeof s0 !== "object" || Array.isArray(s0)) { err(W, "is not an object { title, start, beats }"); continue; }
      const folded = id.replace(/[A-Z]/g, (c) => c.toLowerCase());
      if (!firstByCase.has(folded)) firstByCase.set(folded, id);
      else if (!ambiguous.has(folded)) {
        ambiguous.add(folded);
        warn(W, `id differs from '${firstByCase.get(folded)}' only by case. Give the scripts distinct ids so they can always be selected unambiguously`);
      }
      for (const k of Object.keys(s0)) if (!SCRIPT_KEYS.includes(k)) warn(W, `unknown field '${k}' (a typo? ${SCRIPT_KEYS.join(", ")})`);
      // "osvdev-" ids belong to OStim VN's own dev tests (tests/packs/ostimvn, tests/packs/ostimvn-dev); a story mod's id
      // there could clash with them. Pack unknown (the Studio in a browser): only a script that is not test-only
      if (/^osvdev-/i.test(id)) {
        const pk = packOf(id), testOnly = [].concat(s0.trigger == null ? ["manual"] : s0.trigger).every((t) => t === "test");
        if (pk ? !DEV_PACKS.includes(pk) : !testOnly) err(W, `ids that start with 'osvdev-' are reserved for OStim VN's dev tests: rename it with your mod's own prefix, e.g. 'mymod-${id.slice(7)}'`);
      }
      if (s0.public !== undefined && typeof s0.public !== "boolean") err(W + " public", "must be true or false");
      // versions (docs/versions.md section 2)
      if (s0.soloFallback !== undefined) {
        const target = typeof s0.soloFallback === "string" && all[s0.soloFallback];
        const pair = pairingSlots(s0.pairing), solo = pairingSlots(target?.pairing);
        if (pair?.length !== 2 || pair.filter((x) => x.type === "npc").length !== 1 ||
            !target || target.versionOf !== (s0.versionOf || id) || packOf(s0.soloFallback) !== packOf(id) ||
            solo?.length !== 1 || solo[0].type !== "npc")
          err(W + " soloFallback", "needs a human and creature pairing and the id of a solo human version of this story");
      }
      const isVersion = s0.versionOf != null;
      if (isVersion) {
        const m = all[s0.versionOf];
        if (typeof s0.versionOf !== "string") err(W + " versionOf", "must be the id of the main script");
        else if (s0.versionOf === id) err(W + " versionOf", "names the script itself");
        else if (!m || typeof m !== "object") err(W + " versionOf", `'${s0.versionOf}' is not a script`);
        else {
          if (m.versionOf != null) err(W + " versionOf", `'${s0.versionOf}' is itself a version of '${m.versionOf}': name the main script`);
          if (packOf(id) !== packOf(s0.versionOf)) err(W + " versionOf", `'${s0.versionOf}' is in another pack (${packOf(s0.versionOf)}): versions live in the main script's pack`);
        }
      }
      const pairError = pairingError(s0.pairing);
      if (pairError) err(W + " pairing", pairError);
      else pairingSlots(s0.pairing)?.forEach(({ type, sex }, i) => {
        if (type !== "npc" && sex !== "*")
          warn(W + " pairing", `Slot ${i + 1} (${type}): creature sex depends on the load order. Leave it out unless the scene needs it.`);
      });
      const s = effective(all, s0);
      const beats = s.beats || {};
      const watch = s.watch === true;
      watchNow = watch;
      if (s0.watch !== undefined && typeof s0.watch !== "boolean") err(W + " watch", "must be true or false");
      if (isVersion && s0.watch !== undefined && all[s0.versionOf] && typeof all[s0.versionOf] === "object" && s0.watch !== (all[s0.versionOf].watch === true))
        err(W + " watch", "a version can't change watch: it is the main script's (a watch story and a player story are separate stories)");
      const triggers = checkScriptFields(W, s);
      if (watch) {
        // a watch story's thread holds only the cast: the player watches from outside (docs/api.md section 12)
        Object.entries(s.cast || {}).forEach(([r, c]) => { if (r === "player" || (c && c.id === "player")) err(W + " cast", `role '${r}': a watch story has no player in the scene: the player watches. Their lines use who "player" (a thought)`); });
        const pst = (s.setup && typeof s.setup === "object") ? s.setup : {};
        for (const [key, label] of Object.entries(seatingFields))
          if (Array.isArray(pst[key]) && pst[key].includes("player")) err(W + " " + label, "the player watches from outside the scene. Choose a cast role.");
        if (triggers.includes("scene")) warn(W, 'trigger "scene" starts a story in the player scene: a watch story never matches one. Start it from a quest, a talk or OStimVN.StartWatch');
        const sb = (s.beats || {})[s.start];
        if (sb && Array.isArray(sb.say) && sb.say.length && !sb.say.some((l) => l && (l.who || "narrator") === "narrator")) warn(W + ` beat '${s.start}'`, "the first beat has no narrator line: the player appears in the scene from nowhere. Open with the narrator saying where the watcher stands and what they hear or see");
      }
      // the seat (API 5, docs/api.md section 12 "Seat and focus"): the player's in a watch story; in a player story the
      // seat of the NPC who left the scene in a swap
      const seat = seatOf(s), seatWho = seatRole(s);
      if (s.setup && typeof s.setup === "object" && s.setup.seat !== undefined && (!isVersion || (s0.setup && typeof s0.setup === "object" && s0.setup.seat !== undefined))) {
        const SW = W + " Seat", v = s.setup.seat;
        if (!seat) err(SW, 'must be { "who": "player", "furniture": "chair", "scene": { "M": "<id>", "F": "<id>" } }');
        else {
          for (const k of Object.keys(v)) if (!SEAT_KEYS.includes(k)) err(SW, `unknown field '${k}' (${SEAT_KEYS.join(", ")}): OStim VN turns the story off`);
          const f = seatFurniture(v);
          if (!SEAT_FURNITURE.includes(f)) err(SW, `furniture '${v.furniture}' is not chair, bench or none`);
          if (watch) { if (v.who != null && v.who !== "player") err(SW, `who '${v.who}': in a watch story the seat is the player's ("who": "player")`); }
          else if (v.who == null || v.who === "player") err(SW, "the player sits only in a watch story. In a player story the seat is for the actor who leaves the scene in a swap: set who to that cast role");
          else if (!Object.hasOwn(castOf(s), v.who)) err(SW, `who '${v.who}' is not a cast role: add the actor who takes the seat to the cast`);
          if (v.ref != null && !(typeof v.ref === "string" && FORM.test(v.ref))) err(SW, `ref '${v.ref}' is not "<plugin>|<6 hex>" (a placed chair or bench)`);
          if (v.radius != null && !(typeof v.radius === "number" && v.radius > 0)) err(SW, "radius must be a number above 0 (game units)");
          if (v.required != null && typeof v.required !== "boolean") err(SW, "required must be true or false");
          if (v.summon != null && typeof v.summon !== "boolean") err(SW, "summon must be true or false");
          else if (v.summon === true && !watch) err(SW, "summon conjures a chair for the player in a watch story; the seat after a swap is the player's old one");
          else if (v.summon === true && f === "none") warn(SW, 'summon does nothing with furniture "none" (the player stands)');
          seatClothes(SW + " undress", v.undress);
          if (SEAT_FURNITURE.includes(f) && f !== "none") {
            if (v.scene == null) err(SW, "Choose the seat's opening scene" + (watch ? " (one for a male and one for a female player)" : ""));
            else { const se = seatSceneError(v.scene); if (se) err(SW, se); else seatScenesFit(SW, v.scene, f, watch ? "" : sexOfRole(s, v.who)); }
          }
          const mainId = (x) => (all[x] && typeof all[x].versionOf === "string" ? all[x].versionOf : x);
          if (seatWho && !isVersion && !Object.values(all).some((x) => x && typeof x === "object" && x.beats && typeof x.beats === "object" &&
              Object.values(x.beats).some((b) => b && b.then && typeof b.then === "object" && b.then.swap != null && typeof b.then.story === "string" && mainId(b.then.story) === id)))
            warn(SW, `only a swap seats ${seatWho}: no watch story's ending swaps into this story ("then": {"story": "${id}", "swap": "<role>"}), so the seat stays empty`);
        }
      }
      if (opts.apiOf && storyApi(s) >= 5) {
        const api = opts.apiOf(id);
        if (api != null && !(api >= 5)) err(W, `a seat, focus or swap needs "api": 5 in pack.json (it says ${api || "nothing"}): an older OStim VN turns the story off`);
      }
      // the story's moans and onClimax (view/js/actions.js)
      const whoOk = (where, who) => { if (who !== "everyone" && !roleNames.has(who) && !/^(player|partner\d*)$/.test(who)) err(where, `'${who}' is not player, partner, partner2..., a cast role or everyone`); };
      const onClimax = (where, v) => {
        if (v == null || !Actions) return;
        const p = Actions.parseOnClimax(v);
        p.errors.forEach((e) => err(where, e));
        p.entries.forEach((e) => { whoOk(where, e.who); if (!beats[e.beat]) err(where, `${e.who}: beat '${e.beat}' does not exist`); });
      };
      if (s0.mute != null && Actions) { const p = Actions.parse("mute", s0.mute); p.errors.forEach((e) => err(W + " mute", e)); p.entries.forEach((e) => whoOk(W + " mute", e.who)); }
      onClimax(W + " onClimax", s0.onClimax);
      if (!s.title) warn(W, "no title");
      else if (!isVersion || s0.title != null) {
        checkText(W + " title", s.title, false);
        if (/^New story(?: \(\d+\))?$/.test(plain(s.title).trim()) && Object.values(beats).some((b) => Array.isArray(b?.say) && b.say.some((l) => plain(l?.text).trim())))
          warn(W + " title", 'the default story title appears in game. Enter the title players should see.');
      }
      for (const [, name] of unrecruitableFollowers(s, opts.npcOf)) {
        warn(W + " Only if", `“Following you” requires ${name} to follow the player. The current load order doesn’t list ${name} as a follower or someone you can recruit. Clear the follower rule in Conditions or choose another actor.`);
      }
      if (!beats[s.start]) { err(W, `start beat '${s.start}' does not exist`); continue; }
      const sc = beats[s.start].scene;
      if (triggers.includes("scene") && !sc) err(W, `trigger "scene" needs a scene on the start beat '${s.start}': it is how the script is matched`);
      else if (!sc && (watch || opts.openingScenes))
        warn(W + ` beat '${s.start}'`, "Choose an opening scene. Without one, this step relies on a scene already playing.");
      if (triggers.includes("scene") && sc && !isVersion) (starts[sc] = starts[sc] || []).push({ id, gated: !!s.requires || Object.values(s.cast || {}).some((c) => c && c.id), priority: s.priority || 0 });
      // the pairing as the DLL seats it: in the slot order of the story's first scene (any order fits that one)
      const pslots = seatedSlots(all, s0, sceneData), pairing = pslots ? pairingName(s.pairing) : null;
      const first = pslots ? firstScene(s, sceneData) : null;
      if (first) {
        const miss = startSlotMisfit(s.pairing, sceneSlots(first[1]));
        if (miss) warn(W + " pairing", `start scene '${first[0]}': slot ${miss.slot} needs a ${miss.need}, but with the pairing '${pairing}' the actor there is male and has none, so the game refuses the start ("Not now (requirements)"). Start on a scene without that requirement and move to this one from there, or change the pairing.`);
      }
      if (pslots) {
        const roles = castRoles(s).map((r) => [r, castOf(s)[r]]);
        const need = (watch ? 0 : 1) + roles.filter(([, c]) => !(c && c.optional)).length;
        if (need > pslots.length) err(W + " pairing", `the cast needs ${need} actors. The pairing '${pairing}' has ${pslots.length}. Remove an actor from Who or make them optional, or pick a pairing and scene with ${need} actors.` + (watch ? " For a watch story, count only the actors in the scene." : ""));
        else if (watch && roles.length < pslots.length) err(W + " pairing", `the pairing '${pairing}' has ${pslots.length} slots but the cast names ${roles.length} role${roles.length === 1 ? "" : "s"}: a watch story has no slot for the player, so every actor needs a cast role`);
      }
      // the scenes against the pairing, or (no pairing) against the start scene's actor count
      // the scene the thread starts in (the start beat's; without one, the first scene: B)
      const startId = startScene(s, sceneData), startData = startId ? dataOf(sceneData, startId) : null;
      const slots = pslots || (startData && sceneSlots(startData));
      if (!watch && slots?.length && !slots.some((slot) => slot.type === "npc"))
        err(W + " pairing", "The player needs a human slot. Choose a pairing and opening scene with room for the player, or make this a watch story.");
      const count = pslots ? pslots.length : startData && (startData.actors || []).length ? startData.actors.length : 0;
      others = count ? (watch ? count : count - 1) : null;
      const cast = castOf(s);
      const pos = Array.isArray(s.setup?.positions) ? s.setup.positions : [];
      if (count && pos.length > count && pos.every((r) => typeof r === "string"))
        err(W + " Actor positions", `the scene has ${count} slots. Check the extra assignments for ${pos.slice(count).join(", ")}.`);
      const clothesTarget = (who) => {
        if (cast[who]?.id === "player") return "player";
        if (who === "partner1" || (count === 2 && Object.hasOwn(cast, who) && who !== "player" && !cast[who]?.optional)) return "partner";
        return who;
      };
      const bodyUndressed = new Set();
      if (Clothes) {
        if (s.setup?.undress === true) bodyUndressed.add(Clothes.EVERYONE);
        for (const beat of Object.values(beats)) {
          for (const { who, mask } of Clothes.parse(beat?.undress).entries) {
            if (mask === 0 || (mask & Clothes.partMask(32))) bodyUndressed.add(clothesTarget(who));
          }
        }
      }
      const allBodiesUndressed = Clothes && (bodyUndressed.has(Clothes.EVERYONE) ||
        (count > 0 && bodyUndressed.has("player") && Array.from({ length: count - 1 }, (_, i) => i ? `partner${i + 1}` : "partner")
          .every((who) => bodyUndressed.has(who))));
      // no pairing: the start scene says how many actors a thread takes (the DLL refuses others: "actors"); a cast
      // bigger than that never binds (a solo scene with a cast role, say)
      if (!pslots && count) {
        const need = (watch ? 0 : 1) + castRoles(s).filter((r) => !(castOf(s)[r] && castOf(s)[r].optional)).length;
        if (need > count) err(W + " cast", `the cast needs ${need} actors. The opening scene '${startData?.name || startId}' has ${count}. Remove an actor from Who or make them optional, or pick a scene with ${need} actors.`);
      }
      // (a manual story with no character in the cast is offered with any partner: that is a story for any partner, not
      // a fault, so the checker says nothing about it)
      // can a base OStim scene take exactly the actors of this version (its pairing, or its start scene's slots), in any
      // order? When none can (a flame atronach, "a woman and anyone"), "add a base OStim fallback" can't be followed: not said
      const want = pslots || (startData ? sceneSlots(startData) : null);
      const baseCanFit = !want || !sceneData || baseSlots().some((sl) => strictFitAnyOrder(want, sl));
      // the scene's furniture against the story's (setup.furniture); unknown scene data is not checked
      const sfur = s.setup ? s.setup.furniture : undefined;
      // setup.dominant: the DLL seats those actors on the first scene's dominant slots; a scene whose dominant slots are
      // other ones (72 installed scenes tag two or more) makes someone else dominant there (P)
      const domValues = Array.isArray(s.setup?.dominant) ? s.setup.dominant : [];
      const domRoles = [...new Set(domValues.filter((r) => typeof r === "string" && (r === "player" || roleNames.has(r)))
        .map((r) => cast[r]?.id === "player" ? "player" : r).filter((r) => !watch || r !== "player"))];
      const domFirst = domRoles.length ? firstScene(s, sceneData) : null;
      const domAt = (sl) => sl.map((x, i) => (x.dom ? i : -1)).filter((i) => i >= 0);
      const slotList = (ix) => { const w = ix.map((i) => String(i + 1)); return w.length > 1 ? w.slice(0, -1).join(", ") + " and " + w[w.length - 1] : w[0] || "none"; };
      if (domFirst) {
        const slots = domAt(sceneSlots(domFirst[1]));
        const required = domRoles.filter((r) => r === "player" || cast[r]?.optional !== true).length;
        if (slots.length < required || slots.length > domRoles.length)
          warn(W + " Lead actors", `${domRoles.join(", ")} cannot match the opening scene '${domFirst[0]}'. Its Lead ${slots.length === 1 ? "slot is" : "slots are"} ${slotList(slots)}. Change the Lead selections or the opening scene.`);
      }
      const canonical = (r) => cast[r]?.id === "player" ? "player" : r;
      const opening = positionedRoles({ ...s, setup: { positions: pos.map(canonical) } });
      // Lead takes priority over setup.positions. Keep the other roles in their preferred order.
      if (domFirst && opening.length === count) {
        const lead = domAt(sceneSlots(domFirst[1]));
        if (lead.length === domRoles.length) {
          const groups = [opening.filter((r) => !domRoles.includes(r)), opening.filter((r) => domRoles.includes(r))];
          for (let i = 0; i < count; i++) opening[i] = groups[Number(lead.includes(i))].shift();
        }
      }
      const changes = new Map(), incoming = new Map(), uniqueOrders = new Map();
      function checkPositions(B, value) {
        if (!Array.isArray(value)) return err(B, "positions must be a list of role names");
        const order = value.map(canonical);
        const expected = count || opening.length;
        if (order.length !== expected) err(B, "positions needs all " + expected + " actors in slot order");
        const missing = castRoles(s).filter((role) => !cast[role]?.optional && !order.includes(role));
        for (const role of missing) err(B, "positions must include required actor '" + role + "'");
        const unknown = value.filter((r) => typeof r !== "string" || (r !== "player" && !roleNames.has(r)));
        if (unknown.length) err(B, "positions: '" + unknown[0] + "' is not a cast role");
        const duplicate = new Set(order).size !== order.length;
        if (duplicate) err(B, "positions must list each actor only once");
        if (order.includes("player") === watch) return err(B, watch ? "positions: the player watches from outside the scene" : "positions must include the player");
        if (!duplicate && !unknown.length && !missing.length && order.length === expected) {
          const key = order.join();
          if (!uniqueOrders.has(key)) uniqueOrders.set(key, order);
          changes.set(cur.beatId, uniqueOrders.get(key));
        }
      }
      const ordersAt = (bid) => incoming.get(bid)?.keys() || [changes.get(bid) || null];
      const seatsFor = (order) => {
        if (!order || !slots) return pslots;
        const present = opening.filter((r) => order.includes(r));
        return present.length === slots.length ? order.map((r) => slots[present.indexOf(r)]) : pslots;
      };
      function domDrift(B, sid, sl, order) {
        if (!domFirst) return;
        const f = sceneSlots(domFirst[1]);
        if (f.length !== sl.length) return;
        const a = domAt(f), b = domAt(sl);
        if (order) {
          const gained = b.map((i) => order[i]).filter((r) => !domRoles.includes(r));
          const lost = domRoles.filter((r) => !b.some((i) => order[i] === r));
          for (const r of gained.length ? gained : lost)
            warn(B, "scene '" + sid + "': " + r + (gained.length ? " takes" : " leaves") + " the Lead here");
          return;
        }
        if (a.join() === b.join()) return;
        const subs = ["player"].concat(Object.keys(s.cast || {}).filter((r) => r !== "player" && !(s.cast[r] && s.cast[r].id === "player"))).filter((r) => !domRoles.includes(r));
        const gained = b.filter((i) => !a.includes(i)), lost = a.filter((i) => !b.includes(i));
        const who = gained.length ? (subs.length === 1 && gained.length === 1 ? subs[0] : gained.map((i) => "the actor in slot " + (i + 1)).join(" and ")) + " takes the Lead here"
          : (domRoles.length === 1 && lost.length === 1 ? domRoles[0] : lost.map((i) => "the actor in slot " + (i + 1)).join(" and ")) + " leaves the Lead here";
        warn(B, `scene '${sid}''s Lead slot${b.length === 1 ? " is" : "s are"} ${slotList(b)}; the first scene's ${a.length === 1 ? "is" : "are"} ${slotList(a)}: ${who}`);
      }
      // one story plays on one furniture (docs/reference.md section 10: unset is false, no furniture): a scene on
      // furniture needs setup.furniture of that type; standing scenes play on it too; another furniture is the next
      // story's, reached with "then" on an end beat
      const furnSeen = [];   // [type, scene id, beat id] of the beats' scenes on furniture
      const storyType = sfur && typeof sfur === "object" && typeof sfur.type === "string" && sfur.type ? sfur.type.toLowerCase() : "";
      // "Snap to nearby bed if free": every beat plays on a free bed or, without one, on the floor
      function bedSnapFit(B, sid, d) {
        const p = bedPosture(d);
        if (p === "upright") warn(B, `scene '${sid}' has a standing actor: with Snap to nearby bed on, it plays standing on the mattress when a bed is free. Choose a scene that works on bed or floor (actors lying, kneeling or on all fours)`);
        else if (p === "unknown" && Array.isArray(d.actorTags)) warn(B, `scene '${sid}' doesn't tag every actor's posture: with Snap to nearby bed on, check it on a bed in game, or choose a scene that works on bed or floor`);
        else if (p === "furniture" && furnitureChildOf(d.furniture, "bed")) warn(B, `scene '${sid}' needs a ${String(d.furniture).toLowerCase()}: with Snap to nearby bed on, the story plays on the floor when no bed is free, and this scene can't play there. Choose a scene that works on bed or floor, or move to a bed from an end beat ("then") with a fallback story`);
      }
      function furnitureFit(B, sid, what) {
        const d = dataOf(sceneData, sid);
        if (d && what === "scene" && isBedSnap(sfur)) bedSnapFit(B, sid, d);
        if (!d || !("furniture" in d)) return;
        const df = typeof d.furniture === "string" && d.furniture ? d.furniture.toLowerCase() : "";
        if (df && what === "scene") furnSeen.push([df, sid, cur.beatId]);
        const m = furnitureMismatch(sfur == null ? false : sfur, d.furniture);
        if (!m) return;
        // a fallback on other furniture still plays (a base stand-in): a warning; the beat's own scene can't
        if (df && what === "scene" && !storyType) err(B, `scene '${sid}' is on a ${df}, but the story has no furniture (setup.furniture is ${sfur === false ? "false" : "not set"}): OStim can't move to it`);
        else if (df && what === "scene") err(B, `scene '${sid}' is on a ${df}, but the story uses a ${storyType}: one story plays on one furniture`);
        else warn(B, `${what} '${sid}' ${m}`);
      }
      // `then` on an end beat: the same scene moves on to another story, on other furniture (docs/api.md section 5, "Then")
      const sortedKey = (p) => { const sl = pairingSlots(p); return sl ? sl.map((x) => x.type + ":" + x.sex).sort().join(",") : ""; };
      const mainOf2 = (x) => (all[x] && typeof all[x].versionOf === "string" ? all[x].versionOf : x);
      function checkThen(B, b) {
        const t = b.then, T = B + " then";
        if (!t || typeof t !== "object" || Array.isArray(t)) return err(T, "must be { story, furniture, fallback }");
        if (!b.end) err(T, "only an end beat leads on: add \"end\": true");
        if (t.join != null && typeof t.join !== "boolean") err(T, "join must be true or false");
        if (t.join === true) {
          if (!watch) err(T, "join adds the player to a watch story's thread: it belongs in a story with \"watch\": true");
          if (b.leave) err(T, "a beat can't both join and leave");
          const tgt = all[t.story] && typeof all[t.story] === "object" ? all[t.story] : null;
          if (tgt) {
            const e = effective(all, tgt);
            if (e.watch === true) err(T, `join: '${t.story}' is a watch story; the next story has the player in it (a normal story)`);
          }
        }
        const swaps = t.swap !== undefined;
        if (swaps) {
          if (typeof t.swap !== "string" || !t.swap) err(T, 'swap: the cast role who leaves the scene for the seat, e.g. "swap": "farkas"');
          else if (!watch) err(T, "swap is for a watch story's end beat: the player takes that actor's place in the scene");
          else {
            if (!playerSeat(s)) err(T, "swap needs the player in a seat: set Seat in Story settings (setup.seat)");
            if (!castRoles(s).includes(t.swap)) err(T, `swap: '${t.swap}' is not a cast role in the scene`);
          }
          if (t.join === true) err(T, "a beat can't both join and swap");
          if (t.furniture != null) err(T, "swap keeps the scene where it is: remove furniture");
          if (b.leave) err(T, "a beat can't both leave and swap");
        }
        for (const k of Object.keys(t)) if (!THEN_KEYS.includes(k)) warn(T, `unknown field '${k}' (${THEN_KEYS.join(", ")})`);
        if (typeof t.story !== "string" || !t.story) return err(T, "story: the id of the story that plays next");
        if (t.furniture != null && (typeof t.furniture !== "string" || !t.furniture)) err(T, "furniture must be an OStim furniture type (bed, chair, table...)");
        if (t.ref != null && !(typeof t.ref === "string" && FORM.test(t.ref))) err(T, `ref '${t.ref}' is not "<plugin>|<6 hex>" (a placed reference)`);
        if (t.radius != null && !(typeof t.radius === "number" && t.radius > 0)) err(T, "radius must be a number above 0 (game units)");
        if (t.fallback != null && (typeof t.fallback !== "string" || !t.fallback)) err(T, "fallback must be a story id");
        if (mainOf2(t.story) === mainOf2(cur.scriptId)) err(T, `story '${t.story}' is this story: it can't lead to itself`);
        const source = pairingSlots(s.pairing) || (startData ? sceneSlots(startData) : null);
        const here = pairingSlots(s.pairing) ? sortedKey(s.pairing) : "";
        const joins = t.join === true && watch;
        const ids = (x) => { const m = mainOf2(x); return [m].concat(Object.keys(all).filter((k) => all[k] && all[k].versionOf === m)); };
        const named = (story) => castRoles(story).map((role) => story.cast[role])
          .filter((c) => typeof c?.id === "string" && c.id && !c.optional).map((c) => c.id);
        const watchNames = new Set(castRoles(s).map((r) => s.cast[r]?.id).filter((id) => typeof id === "string").map((id) => id.toLowerCase()));
        const unknownWatchSlots = Math.max(0, (source?.length || castRoles(s).length) - named(s).length);
        const missingJoin = (story) => named(story).filter((id) => !watchNames.has(id.toLowerCase()));
        // does some version of story x take these actors (the same pairing, any order)? null when it can't be told
        const takes = (x) => {
          if (joins) {
            if (!source?.length) return null;
            const actors = [...source, { type: "npc", sex: "*" }];
            return ids(x).some((v) => {
              const e = effective(all, all[v]);
              if (e.watch === true) return false;
              const next = pairingSlots(e.pairing) || sceneSlots(firstScene(e, sceneData)?.[1]);
              return !next.length || fitsAnyOrder(actors, next);
            });
          }
          if (!here) return null;
          return ids(x).some((v) => { const e = effective(all, all[v]); return e.pairing == null || sortedKey(e.pairing) === here; });
        };
        const castWords = joins ? "the watch cast plus the player" : pairingName(s.pairing);
        const furnOf = (x) => { const st = effective(all, all[x]).setup; return st && st.furniture && typeof st.furniture === "object" ? st.furniture.type : ""; };
        const sceneOn = (x, f, what) => {
          // the next story's first scene against the furniture it will play on
          const e = effective(all, all[x]), sid = startScene(e, sceneData), d = sid ? dataOf(sceneData, sid) : null;
          if (!d || !("furniture" in d)) return;
          const m = furnitureMismatch(f ? { type: f } : sfur, d.furniture);
          if (m) warn(T, `${what} '${x}' starts in '${sid}', which ${m}`);
        };
        if (!all[t.story]) warn(T, `story '${t.story}' is not in this mod: it plays only when its pack is installed (else the fallback, else the scene ends)`);
        else if (swaps && watch && typeof t.swap === "string" && t.swap) {
          // the swap's target: a player story whose seat (setup.seat.who) is the leaver, with a version for the new
          // pairing per player sex (plan section 4: ArrangeSwap + CheckJoinVersion)
          const leaver = t.swap, leaverId = castOf(s)[leaver]?.id;
          const seatFor = (v) => {
            const e = effective(all, all[v]), who = seatRole(e);
            if (e.watch === true || !who || !hasSeat(e)) return false;
            const theirs = castOf(e)[who]?.id;
            return typeof leaverId === "string" && typeof theirs === "string" ? leaverId.toLowerCase() === theirs.toLowerCase() : who === leaver;
          };
          if (effective(all, all[t.story]).watch === true) err(T, `swap: '${t.story}' is a watch story; after a swap the player is in the scene (a player story)`);
          else if (!ids(t.story).some(seatFor)) err(T, `swap: '${t.story}' has no seat for ${leaver}: set its Seat to ${leaver} (setup.seat "who": "${leaver}")`);
          const npcSlots = (source || []).filter((x) => (x.type || "npc") === "npc"), one = new Set(npcSlots.map((x) => x.sex));
          // the leaver's sex: their character, else the slot the story's positions put them in, else all slots alike
          const at = positionedRoles(s).indexOf(leaver), bySlot = startData ? sceneSlots(startData) : source;   // positions follow the scene's slots
          const slotSex = at >= 0 && bySlot && bySlot[at] && bySlot[at].sex !== "*" ? bySlot[at].sex : "";
          const leaverSex = sexOfRole(s, leaver) || slotSex || (one.size === 1 && !one.has("*") ? [...one][0] : "");
          const fit = { M: swapFits(all, t.story, source, leaverSex, "M", sceneData), F: swapFits(all, t.story, source, leaverSex, "F", sceneData) };
          const words = (sex) => { const c = swapActors(source, leaverSex, sex)[0]; return c ? pairingName(pairingValue(c)) : ""; };
          if (fit.M === false && fit.F === false) err(T, `swap: no version of '${t.story}' is for the player with the actors who stay (${words("M")} for a male player, ${words("F")} for a female one): add a version for the new pairing`);
          else for (const sex of ["M", "F"]) if (fit[sex] === false)
            warn(T, `swap: no version of '${t.story}' is for a ${sex === "M" ? "male" : "female"} player in ${leaver}'s place (${words(sex)}): for them the swap is refused and the beat stays. Add a version for that pairing`);
        } else {
          if (joins) {
            const missing = ids(t.story).map((v) => missingJoin(effective(all, all[v])))
              .reduce((best, names) => names.length < best.length ? names : best);
            if (missing.length > unknownWatchSlots)
              (t.fallback ? warn : err)(T, `join: '${t.story}' requires ${missing.join(", ")}, outside the watch cast. Use the same actors in both stories.`);
          }
          if (takes(t.story) === false) (joins && !t.fallback ? err : warn)(T, `no version of '${t.story}' is for ${castWords}: in game the fallback plays, else the scene ends`);
          const f = typeof t.furniture === "string" ? t.furniture : furnOf(t.story);
          if (t.furniture && furnOf(t.story) && furnOf(t.story) !== t.furniture) warn(T, `furniture '${t.furniture}', but '${t.story}' is set up for a ${furnOf(t.story)}`);
          sceneOn(t.story, f, "story");
          if (f && furnitureChildOf(f, "bed") && !t.fallback) warn(T, `no fallback: when no free ${f} is near, the scene ends. Add a fallback story that plays where they are`);
          const need = Object.entries(effective(all, all[t.story]).cast || {}).filter(([, c]) => c && c.id && c.id !== "player" && !c.optional).map(([, c]) => c.id);
          const have = new Set(Object.values(s.cast || {}).map((c) => c && c.id).filter(Boolean));
          if (!joins) need.filter((x) => !have.has(x)).forEach((x) => warn(T, `'${t.story}' needs the character ${x}, who is not in this story's cast: the same actors play on`));
        }
        if (t.fallback != null && typeof t.fallback === "string" && t.fallback) {
          if (!all[t.fallback]) warn(T, `fallback '${t.fallback}' is not in this mod`);
          else {
            if (takes(t.fallback) === false) warn(T, `no version of fallback '${t.fallback}' is for ${castWords}`);
            sceneOn(t.fallback, "", "fallback");   // it plays where they are: on this story's furniture
          }
        }
      }
      function sceneFit(B, sid, what) {
        furnitureFit(B, sid, what);
        const hit = findScene(sceneData, sid), d = hit && hit[1];
        if (!d) return;
        // OStim finds an id in any letter case but reports its own spelling: the page would wait for the other one
        if (hit[0] !== sid) warn(B, `scene id case: use '${hit[0]}' (${what} '${sid}')`);
        // a transition (OStim's undressing scenes) plays once and OStim moves on to where it leads: fine for a beat's
        // scene (its lines show there), not as the first scene or a stand-in
        if (d.destination && (what !== "scene" || cur.beatId === s.start)) err(B, `${what} '${sid}' is a transition (OStim moves on by itself${typeof d.destination === "string" && !/^\(/.test(d.destination) ? " to " + d.destination : ""}): ${what === "scene" ? "it can't be the first scene; " : ""}use the scene it leads to`);
        const sl = sceneSlots(d);
        if (!sl.length) return;
        if (count && sl.length !== count) {
          err(B, `${what} '${d.name || sid}' has ${sl.length} actor${sl.length === 1 ? "" : "s"}. ` + (pslots ? `The pairing '${pairing}' needs ${count}` : `The opening scene has ${count}`) + `. Pick a scene with ${count} actors, or make a ${sl.length}-actor version for this scene.`);
          return;
        }
        for (const order of ordersAt(cur.beatId)) checkOrder(B, sid, what, sl, order);
      }
      function checkOrder(B, sid, what, sl, order) {
        const seats = seatsFor(order);
        domDrift(B, sid, sl, order);
        if (!seats) return;
        const bad = sl.map((x, i) => (slotFits(seats[i], x) ? -1 : i)).filter((i) => i >= 0);
        if (order && bad.length && bad.every((i) => seats[i].type === sl[i].type)) {
          if (opts.sexOnly !== false && opts.intendedSexOnly !== false)
            warn(B, what + " '" + sid + "': with intended sex only, " + bad.map((i) => order[i] + " is in a slot for the other sex (slot " + (i + 1) + ")").join(", "));
        } else if (bad.length && seatSlots(seats, sl) && first) err(B, `${what} '${sid}' puts the actors in other slots than the story's first scene '${first[0]}' (this one has ${sl.map((x) => slotName(x)).join(" + ")} in its slots, that one ${seats.map((x) => slotName(x)).join(" + ")}). Pick a scene with the same slot order or set positions on this beat`);
        else if (bad.length) err(B, `${what} '${sid}' is for ${sl.map((x) => slotName(x)).join(" + ")}; the pairing '${pairing}' is for ${seats.map((x) => slotName(x)).join(" + ")}`);
        const loose = sl.map((x, i) => (x.sex !== "*" && seats[i].sex === "*" && slotFits(seats[i], x) ? i : -1)).filter((i) => i >= 0);
        if (loose.length) warn(B, `${what} '${sid}' wants ${loose.map((i) => (sl[i].sex === "M" ? "a male" : "a female") + " actor in slot " + (i + 1)).join(", ")}; the pairing allows any sex there`);
      }
      if (!isVersion || s0.memory !== undefined) checkMemory(W + " memory", s.memory);
      if (!isVersion || s0.memoryInterrupted !== undefined) checkMemory(W + " memoryInterrupted", s.memoryInterrupted);
      const edges = {};
      for (const [bid, b] of Object.entries(beats)) {
        cur.beatId = bid;
        const B = `${W} beat '${bid}'`;
        // JavaScript lists whole-number keys first, so the Studio's "first beat" and beat order differ from the file's (M)
        if (/^(0|[1-9]\d{0,8})$/.test(bid)) warn(B, `beat id '${bid}' is a whole number: the Studio lists such ids first, the game keeps the file order, so they can disagree on the first beat. Use a name like 'b${bid}'`);
        // a beat without a scene leaves the OStim scene where it is (dialogue only)
        const kinds = ["next", "choices", "end"].filter((k) => b[k] != null && b[k] !== false);
        if (kinds.length !== 1) err(B, kinds.length ? `has ${kinds.join(" and ")}; use exactly one of next / choices / end` : "has none of next / choices / end: it would stall");
        edges[bid] = [];
        if (Object.hasOwn(b, "positions")) checkPositions(B, b.positions);
        for (const k of Object.keys(b)) if (!BEAT_KEYS.includes(k)) warn(B, `unknown field '${k}' (a typo? ${BEAT_KEYS.join(", ")})`);
        if ("noBack" in b && typeof b.noBack !== "boolean") err(B, "noBack must be true or false");
        if (b.prompt != null) checkText(`${B} prompt`, b.prompt, true);
        if (b.then != null) checkThen(B, b);
        if (b.memory !== undefined) {
          checkMemory(B + " memory", b.memory);
          if (b.end !== true) warn(B + " memory", "only an end beat's memory is sent (when the story ends there): move it to the end beat, or to the story's memory");
        }
        // an id that looks like base OStim's but is not one of its scenes: most likely a typo (C2)
        const typoOf = (sid) => (typeof sid === "string" && sid && opts.typo ? opts.typo(sid) : null);
        const typoMsg = (what, sid, near) => `${what} '${sid}' looks like a base OStim id but base OStim has no such scene: a typo?` +
          (near.length ? ` Closest: ${near.join(", ")}.` : "");
        const sceneTypo = b.scene ? typoOf(b.scene) : null;
        if (sceneTypo) warn(B, typoMsg("scene", b.scene, sceneTypo));
        if (b.fallback != null) {
          const fb = [].concat(b.fallback);
          if (!b.scene) err(B, "has a fallback but no scene");
          if (!fb.length || fb.some((x) => typeof x !== "string" || !x)) err(B, "fallback must be a scene id or a list of scene ids");
          else {
            const typos = fb.map((x) => [x, typoOf(x)]).filter(([, t]) => t);
            typos.forEach(([x, t]) => warn(B, typoMsg("fallback", x, t)));
            if (!typos.length && !fb.some(isBase) && baseCanFit) warn(B, `no fallback is a base OStim scene (${fb.join(", ")}): without those packs this beat keeps the current scene`);
          }
        } else if (b.scene && !sceneTypo && !isBase(b.scene) && baseCanFit) {
          warn(B, `scene '${b.scene}' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack`);
        }
        // a speed above the scene's top one plays as the top one (OStim's speeds count from 0; the DLL clamps)
        if (typeof b.speed === "number" && b.scene && sceneData) {
          const sp = (dataOf(sceneData, b.scene) || {}).speeds, n = Array.isArray(sp) ? sp.length : sp;   // a count, or the scene file's list
          if (typeof n === "number" && n > 0 && b.speed > n - 1) warn(B, `speed ${b.speed}: scene '${b.scene}' has ${n === 1 ? "one speed (0)" : `${n} speeds (0 to ${n - 1})`}, so it plays at ${n - 1}${n === 1 ? " and the speed does nothing" : ""}. Use ${n - 1 ? `0 to ${n - 1}` : "0"}, or drop the speed`);
        }
        const edge = (where, target) => {
          if (typeof target !== "string" || !Object.hasOwn(beats, target)) err(where, `next '${target}' does not exist`);
          else return target;
        };
        if (Array.isArray(b.next)) {
          const unconditional = (n) => n && (n.requires === undefined ||
            (n.requires && typeof n.requires === "object" && !Array.isArray(n.requires) && !Object.keys(n.requires).length));
          if (!b.next.length) err(B, "next must be a non-empty list");
          else if (!b.next.some(unconditional)) warn(B, "conditional next needs a fallback entry without requires");
          let covered = false;
          b.next.forEach((n, i) => {
            const where = `${B} next ${i}`;
            if (!n || typeof n !== "object" || Array.isArray(n)) return err(where, "use { beat, requires? }");
            for (const k of Object.keys(n)) if (k !== "beat" && k !== "requires") err(where, `unknown field '${k}'`);
            checkRequirements(where, n.requires);
            const target = edge(where, n.beat);
            if (covered) warn(where, "never selected after an unconditional entry");
            else if (target !== undefined) edges[bid].push(target);
            covered ||= unconditional(n);
          });
        } else if (Object.hasOwn(b, "next")) {
          const target = edge(B, b.next);
          if (target !== undefined) edges[bid].push(target);
        }
        if (b.choices != null) {
          if (!Array.isArray(b.choices) || !b.choices.length) err(B, "choices must be a non-empty list");
          else b.choices.forEach((c, i) => {
            if (!c || typeof c !== "object" || Array.isArray(c)) return err(`${B} choice ${i}`, "use { text, next, requires? }");
            checkRequirements(`${B} choice ${i}`, c.requires);
            checkText(`${B} choice ${i}`, c.text, true);
            checkSets(`${B} choice ${i} sets`, c.sets);
            if (!beats[c.next]) err(`${B} choice ${i}`, `next '${c.next}' does not exist`); else edges[bid].push(c.next);
          });
          if (Array.isArray(b.choices) && b.choices.length && b.choices.every((c) => c && c.requires && Object.keys(c.requires).length))
            warn(B, "every choice has requirements: give the player an unconditional choice if none can pass");
          if (b.choices.length > 6) warn(B, `${b.choices.length} choices; more than about six is hard to read`);
          if (b.test != null && !(b.test >= 0 && b.test < b.choices.length)) err(B, `test ${b.test} is not a choice index`);
        }
        const lineIds = new Set();
        (b.say || []).forEach((l, i) => {
          const where = `${B} line ${i}`;
          if (l?.id !== undefined) {
            if (typeof l.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(l.id)) err(where, "invalid line id");
            else if (lineIds.has(l.id)) err(where, `duplicate line id '${l.id}' in this beat`);
            lineIds.add(l.id);
          }
          checkLine(where, l);
          if (l) checkRequirements(where, l.requires);
        });
        // every line by an optional role: with nobody in that role the beat shows no line (the page leaves them out)
        const opt = (w) => !!(w && s.cast && s.cast[w] && typeof s.cast[w] === "object" && s.cast[w].optional);
        if (Array.isArray(b.say) && b.say.length && b.say.every((l) => l && opt(l.who)))
          warn(B, `every line is by an optional role (${[...new Set(b.say.map((l) => l.who))].join(", ")}): without that actor the beat shows no line`);
        checkSets(`${B} sets`, b.sets);
        // the seat's beat fields (API 5): seat (scene, speed, climax, undress, dress) and focus (main / seat)
        if (b.focus !== undefined && b.focus !== "main" && b.focus !== "seat") err(`${B} focus`, 'focus is "main" (the camera shows the scene) or "seat" (it shows the seat)');
        if (b.seat !== undefined) {
          const bs = beatSeat(b);
          if (!bs) err(`${B} seat`, 'use a seat scene, or { "scene", "speed", "climax": "now", "undress", "dress" }');
          else {
            if (typeof b.seat === "object") for (const k of Object.keys(b.seat)) if (!SEAT_BEAT_KEYS.includes(k)) err(`${B} seat`, `unknown field '${k}' (${SEAT_BEAT_KEYS.join(", ")})`);
            if (bs.scene != null) {
              const se = seatSceneError(bs.scene);
              if (se) err(`${B} seat`, se);
              else if (hasSeat(s)) seatScenesFit(`${B} seat`, bs.scene, seatFurniture(seat), watch ? "" : sexOfRole(s, seatWho));
            }
            if (bs.speed != null && !(Number.isInteger(bs.speed) && bs.speed >= 0)) err(`${B} seat`, "speed must be a whole number from 0");
            if (bs.climax != null && bs.climax !== "now") err(`${B} seat`, 'climax: only "now" (the seated actor climaxes and the seat goes on)');
            seatClothes(`${B} seat undress`, bs.undress);
            seatClothes(`${B} seat dress`, bs.dress);
          }
        }
        if ((b.seat !== undefined || b.focus !== undefined) && !hasSeat(s))
          warn(B, `${b.seat !== undefined ? "seat" : "focus"} needs a seat (Seat in Story settings, setup.seat): without one OStim VN skips it`);
        if (watch) {
          // with the player seated, the beat's own fields reach them for a face, a climax, undress and moans
          const seated = playerSeat(s), SEATED = ["expression", "climax", "undress", "mute"];
          const naming = (k, entries) => entries.forEach((e) => {
            if (e.who !== "player" || (seated && SEATED.includes(k))) return;
            err(`${B} ${k}`, seated ? `'player' sits in the seat: ${k} doesn't reach them. Use the scene step's Seat row, or name a cast role`
              : "'player' is not in a watch scene (no body to undress, dress, move or climax): name a cast role, or seat the player (Seat in Story settings)");
          });
          ["undress", "dress"].forEach((k) => { if (b[k] != null && Clothes) naming(k, Clothes.parse(b[k]).entries); });
          if (Actions) Actions.FIELDS.forEach((k) => { if (b[k] != null) naming(k, Actions.parse(k, b[k]).entries); });
          if (b.climax != null && Actions) {
            const vals = Actions.parse("climax", b.climax).entries.map((e) => e.value);
            if (vals.includes("allow")) warn(`${B} climax`, '"allow" on a watch beat lets OStim decide when the NPCs climax. Use "now" on the sex beat to choose the moment');
          }
          if (b.leave !== undefined && !b.end) err(`${B} leave`, "leave belongs on an end beat: it says the NPCs carry on after the story");
        } else if (b.leave !== undefined) {
          err(`${B} leave`, 'leave is for watch stories ("watch": true): in a player story the scene ends or goes on with then');
        }
        ["undress", "dress"].forEach((k) => {
          if (b[k] == null || !Clothes) return;
          const p = Clothes.parse(b[k]);
          p.errors.forEach((e) => err(`${B} ${k}`, e));
          p.entries.forEach((e) => { if (e.who !== Clothes.EVERYONE && !roleNames.has(e.who) && !/^(player|partner\d*)$/.test(e.who)) err(`${B} ${k}`, `'${e.who}' is not player, partner, partner2..., a cast role or everyone`); });
          if (k === "undress" && p.entries.length && effective(all, s).setup && effective(all, s).setup.undress === false)
            warn(`${B} undress`, "the story's Clothes at the start is \"keep them on\" (setup.undress false): OStim then blocks all undressing, this too. Leave it as OStim's setting instead");
          if (k === "undress" && !allBodiesUndressed) {
            const bottom = Clothes.PARTS.bottom;
            for (const { who, mask } of p.entries) {
              if ((mask & bottom) === bottom && !bodyUndressed.has(clothesTarget(who)))
                warn(`${B} undress (${who})`, "In Skyrim the body slot (32, in top) is the whole outfit; bottom alone takes only slots 49/52–54. Use top or all.");
            }
          }
        });
        if (Actions) {
          Actions.FIELDS.forEach((k) => {
            if (b[k] == null) return;
            const p = Actions.parse(k, b[k]);
            p.errors.forEach((e) => err(`${B} ${k}`, e));
            p.entries.forEach((e) => whoOk(`${B} ${k}`, e.who));
          });
          onClimax(`${B} onClimax`, b.onClimax);
          if (b.onClimax != null && Actions.parseOnClimax(b.onClimax).entries.some((e) => e.beat === bid)) warn(`${B} onClimax`, "names this same scene step: nothing happens");
          if (b.sequence != null) {
            if (typeof b.sequence !== "string" || !Actions.NAME.test(b.sequence)) err(`${B} sequence`, "use an OStim sequence id (a file name in SKSE/Plugins/OStim/sequences, without .json)");
            if (b.scene) err(B, "has a scene and a sequence: the sequence moves the scene itself; drop the scene (or put the scene on the step before)");
            if (b.choices) err(B, "has a sequence and choices: when the sequence ends the story goes on by itself; use next or end");
          }
        }
        if (!(b.say || []).length) warn(B, "no lines");
      }
      cur.beatId = "";
      // onClimax reaches beats too (a beat's to its targets, the story's from every beat); it is no way to an end: a
      // climax may never come
      const reach = {};
      for (const k of Object.keys(edges)) reach[k] = edges[k].slice();
      if (Actions) {
        const to = (v) => Actions.parseOnClimax(v).entries.map((e) => e.beat).filter((x) => beats[x]);
        const storyTo = to(s0.onClimax);
        for (const [bid, b] of Object.entries(beats)) if (reach[bid] && b && typeof b === "object") reach[bid].push(...to(b.onClimax), ...storyTo.filter((x) => x !== bid));
      }
      // A merge can inherit several orders. Visit each (beat, order) once, including cycles and climax jumps.
      if (changes.size || opts.positionStory === id) {
        const todo = [[s.start, null, startId]];
        while (todo.length) {
          const [bid, previous, last] = todo.pop(), order = changes.get(bid) || previous;
          const scene = beats[bid]?.scene || last;
          if (!incoming.has(bid)) incoming.set(bid, new Map());
          const orders = incoming.get(bid);
          if (!orders.has(order)) orders.set(order, new Set());
          const scenes = orders.get(order);
          if (scenes.has(scene)) continue;
          scenes.add(scene);
          for (const n of reach[bid] || []) todo.push([n, order, scene]);
        }
      }
      if (opts.positionStory === id) positionPaths = { incoming, count };
      for (const [bid, b] of Object.entries(beats)) {
        if (!b || typeof b !== "object") continue;
        cur.beatId = bid;
        const B = W + " beat '" + bid + "'";
        if (b.scene) sceneFit(B, b.scene, "scene");
        else if (changes.has(bid)) {
          for (const sid of incoming.get(bid)?.get(changes.get(bid)) || []) {
            const sl = sceneSlots(dataOf(sceneData, sid));
            if (sl.length && sl.length === count) checkOrder(B, sid, "current scene", sl, changes.get(bid));
          }
        }
        if (b.fallback != null) [].concat(b.fallback).forEach((x) => typeof x === "string" && x && sceneFit(B, x, "fallback"));
        const packId = packOf(id);
        const manifestRequires = opts.requiresOf?.(id);
        const requires = Array.isArray(manifestRequires) ? manifestRequires : [];
        const sceneAssets = sceneAssetWarnings(b, s, sceneData, opts.sceneAssets, requires, [...ordersAt(bid)].map(seatsFor));
        for (const problem of sceneAssets.problems) warn(B, problem.msg, { ...problem, packId });
        if (sceneAssets.needsBody.length && !requires.some((r) => r?.kind === "body" ||
          BODY_MOD.test(r?.name || "") || BODY_MOD.test(r?.detect?.plugin || ""))) {
          if (!bodyPacks.has(packId)) bodyPacks.set(packId, new Set());
          for (const scene of sceneAssets.needsBody) bodyPacks.get(packId).add(scene);
        }
      }
      cur.beatId = "";
      // the beats' scenes on two kinds of furniture (neither a kind of the other): one story can't play on both
      const kinds = [];
      for (const [t, sid, bid] of furnSeen) {
        const k = kinds.find((x) => furnitureChildOf(x.type, t) || furnitureChildOf(t, x.type));
        if (k) k.beats.push(bid); else kinds.push({ type: t, sid, beats: [bid] });
      }
      if (kinds.length > 1) err(W, `mixes furniture: ${kinds.map((k) => `${k.type} (beat${k.beats.length > 1 ? "s" : ""} ${[...new Set(k.beats)].join(", ")})`).join(", ")}. One story plays on one furniture: split it into one story per furniture, each end leading on with "then"`);
      // reachable from the start
      const seen = new Set([s.start]), todo = [s.start];
      while (todo.length) for (const n of reach[todo.pop()] || []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
      if (beats[s.start].noBack === true && ![...seen].some((bid) => (edges[bid] || []).includes(s.start))) {
        cur.beatId = s.start;
        warn(`${W} beat '${s.start}'`, "noBack has no effect on the start beat because there is no earlier history");
      }
      Object.keys(beats).filter((b) => !seen.has(b)).forEach((b) => { cur.beatId = b; warn(W, `beat '${b}' is never reached from the start`); });
      cur.beatId = "";
      // every beat can reach an end
      const ends = new Set(Object.keys(beats).filter((b) => beats[b].end));
      let grew = true;
      while (grew) { grew = false; for (const b of Object.keys(beats)) if (!ends.has(b) && (edges[b] || []).some((n) => ends.has(n))) { ends.add(b); grew = true; } }
      Object.keys(beats).filter((b) => seen.has(b) && !ends.has(b)).forEach((b) => {
        cur.beatId = b;
        err(W, `from beat '${b}' no path reaches an end`);
        if (watch && Actions && beats[b].climax != null && Actions.parse("climax", beats[b].climax).entries.some((e) => e.value === "now"))
          warn(`${W} beat '${b}' climax`, 'no path reaches an end after "now". Link the climax to an afterglow or another beat that leads to an end');
      });
      storyHints({ sceneData, all, cur, warn, plain }, W, s, beats, edges);
    }
    // version groups: no two members with the same pairing; a member that takes every pairing a later one takes hides it
    for (const [main, ids] of Object.entries(groups(scripts))) {
      if (ids.length < 2) continue;
      for (let i = 1; i < ids.length; i++) {
        cur = { scriptId: ids[i], beatId: "" };
        const pi = effective(all, scripts[ids[i]]).pairing;
        for (let j = 0; j < i; j++) {
          const pj = effective(all, scripts[ids[j]]).pairing;
          if (pairingKey(pi) === pairingKey(pj)) { err(`script '${ids[i]}' pairing`, `'${ids[j]}' of the same story is for the same actors (${pairingName(pi)})`); break; }
          if (pairingSlots(pi) && coversP(pj, pi)) { warn(`script '${ids[i]}' pairing`, `never plays: '${ids[j]}' comes first in the story '${main}' and takes ${pj != null ? "every '" + pairingName(pi) + "' it takes" : "any actors (it is for any pair)"}`); break; }
        }
        // a version written from the main story (it shares beat ids with it) that leaves out beats or choices: the
        // players of that pairing miss those branches. A version written on its own (other beat ids) is not compared
        const mb = (scripts[main] && scripts[main].beats) || {}, vb = (scripts[ids[i]] && scripts[ids[i]].beats) || {};
        if (typeof mb !== "object" || typeof vb !== "object") continue;
        const shared = Object.keys(mb).filter((k) => k in vb);
        if (shared.length < 2) continue;
        const missing = Object.keys(mb).filter((k) => !(k in vb));
        const fewer = shared.filter((k) => mb[k] && vb[k] && Array.isArray(mb[k].choices) && (Array.isArray(vb[k].choices) ? vb[k].choices.length : 0) < mb[k].choices.length);
        if (missing.length || fewer.length)
          warn(`script '${ids[i]}'`, `this version has ${[missing.length ? `no beat${missing.length > 1 ? "s" : ""} ${missing.map((k) => `'${k}'`).join(", ")}` : "", fewer.length ? `fewer choices in ${fewer.map((k) => `'${k}'`).join(", ")}` : ""].filter(Boolean).join(" and ")} that the main story '${main}' has: players of this pairing miss ${missing.length + fewer.length > 1 ? "those branches" : "that branch"}. Copy ${missing.length + fewer.length > 1 ? "them" : "it"} over, or keep it shorter on purpose`);
      }
    }
    // two stories with the same actors on other furniture that look like one night (one id is the other's plus
    // "-<word>", as move_to names them, and the second has no conditions of its own) but no "then" joins them: a hint
    {
      const mains = Object.keys(scripts).filter((k) => scripts[k] && typeof scripts[k] === "object" && typeof scripts[k].versionOf !== "string");
      const furnOf = (x) => { const st = effective(all, all[x]).setup; return st && st.furniture && typeof st.furniture === "object" && typeof st.furniture.type === "string" ? st.furniture.type.toLowerCase() : "none"; };
      const castKey = (x) => { const e = effective(all, all[x]); return pairingKey(e.pairing) + "|" + Object.values(castOf(e)).map((c) => c && c.id).filter(Boolean).sort().join(","); };
      const adj = {};
      const link = (a, b) => { if (typeof b !== "string" || !b) return; (adj[a] = adj[a] || new Set()).add(b); (adj[b] = adj[b] || new Set()).add(a); };
      for (const k of Object.keys(scripts)) {
        const bs = scripts[k] && scripts[k].beats;
        if (bs && typeof bs === "object") for (const b of Object.values(bs)) if (b && b.then && typeof b.then === "object") { link(k, b.then.story); link(k, b.then.fallback); }
      }
      const joined = (a, b) => { const seen = new Set([a]), q = [a]; while (q.length) for (const n of adj[q.shift()] || []) { if (n === b) return true; if (!seen.has(n)) { seen.add(n); q.push(n); } } return false; };
      for (const b of mains) for (const a of mains) {
        if (a === b || !b.startsWith(a + "-")) continue;
        const fa = furnOf(a), fb = furnOf(b);
        const rq = effective(all, all[b]).requires;   // conditions of its own: a meeting of its own
        if (fa === fb || castKey(a) !== castKey(b) || joined(a, b) || (rq && typeof rq === "object" && Object.keys(rq).length)) continue;
        const lab = (f) => (f === "none" ? "standing" : "on a " + f);
        cur = { scriptId: b, beatId: "" };
        warn(`script '${b}'`, `same actors as '${a}' (${lab(fa)}), here ${lab(fb)}, but no "then" joins them: if they are one night, end '${a}' with "then": {"story": "${b}", "furniture": "${fb}"}. Keep them apart if they are separate meetings`);
        break;
      }
    }
    // scripts that start by scene: two in the same scene need a cast, requires or priority to tell them apart
    cur = { scriptId: "", beatId: "" };
    for (const [scene, list] of Object.entries(starts)) if (list.length > 1 && list.filter((x) => !x.gated).length > 1) {
      cur.scriptId = list[0].id;
      warn(`start scene ${scene}`, `shared by ${list.map((x) => x.id).join(", ")} with no cast or requires: the one with the highest priority plays`);
    }
    cur = { scriptId: "", beatId: "" };
    roleNames = new Set(); others = null;
    for (const [kind, beats] of Object.entries((opts.lines && opts.lines.triggers) || {})) {
      if (!TRIGGER_KINDS.includes(kind)) warn(`lines '${kind}'`, `not a trigger kind (${TRIGGER_KINDS.join(", ")})`);
      (beats || []).forEach((b, i) => (Array.isArray(b) ? b : [b]).forEach((l, j) => checkLine(`lines '${kind}' beat ${i} line ${j}`, l)));
    }
    cur = { scriptId: "", beatId: "" };
    for (const [packId, scenes] of bodyPacks)
      warn(packId ? `pack '${packId}'` : "pack",
        `Scene assets: ${[...scenes].map((id) => dataOf(sceneData, id)?.name || id).join(", ")} ${scenes.size === 1 ? "uses" : "use"} a male body animation. Use a compatible male body setup or choose another scene. Declare it in pack.json requires.`,
        { assetClass: "body setup", packId });
    return { items, errors, warnings, texts, langs, positionPaths };
  }

  return { Clothes, Actions, WHERE_PLACES, WHERE_WEATHERS, sceneLevel, scenePath, moveBetween, nearRepeat, furnitureScene, chainStory, LEVEL_WORDS, CHOICE_MAX, LINE_MAX, furnitureIs, furnitureChildOf, furnitureMismatch, BED_SNAP_RADIUS, isBedSnap, bedPosture, bedSafe, check, groupSceneAssets, effective, groups, slotsOf, fits, covers, pairingSlots, pairingError, pairingValue, pairingKey, sceneSlots, slotFits, fitsSlots, seatSlots, fitsAnyOrder, startSlotMisfit, firstScene, seatedSlots, coversP,
    findScene, startScene, fallbackOpening, beatScenes, beatSlots, indexPerms, castRoles, givenRoles, positionedRoles, bindCast, actorFits, seatOrder, unrecruitableFollowers,
    typeName, slotName, pairingName, distance, nearest, WHO, ROLE, CHAR_ID, FORM, CMP, SCRIPT_KEYS, BEAT_KEYS, nextTargets, REQUIRE_KEYS, INHERITED, TRIGGERS, PAIRING, portraitEmotionErrors,
    SEAT_KEYS, SEAT_BEAT_KEYS, SEAT_FURNITURE, seatOf, seatRole, seatFurniture, hasSeat, playerSeat, beatSeat, seatSceneFor, seatSceneEntries, seatSceneError, seatSceneProblem, swapActors, swapFits, storyApi };
});
