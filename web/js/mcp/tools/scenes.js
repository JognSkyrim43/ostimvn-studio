// The Studio MCP tools: find_scenes, scene_info, next_scenes, scene_words.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["scenes"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, UserError, isObj, short, j, jl, packDir, storyOf, sceneId, lines, sets, sceneShort, noDescNote, SD, lowList, storyFilter, movesOf, PAIRING, STORYREF, tool, furnitureFor, furnKey } = ctx;

tool("find_scenes", "Find installed OStim scenes for a beat (every installed scene; nothing is hidden). Returns ids with slots, furniture, action types, mood (intent), positions, a short description and the roles (who sits, lies or kneels, who is on whom, who sets the pace; actor 0 is the first slot), and the total count. Asset requirements list known prop plugins, mesh providers, and body equipment. " +
  "scene_words lists the real action, tag and position names; scene_info has a scene's whole description; next_scenes lists OStim's smooth moves from a scene.\n" +
  'Example: {"pairing": "MF", "furniture": "none", "intent": "romantic", "text": "kiss neck", "limit": 20}\n' +
  'text: every word must be in the description, id or pack ("embrace bed", "lifts her"). intent (mood, any of): platonic, romantic, lustful, transactional, dom, aggressive (OStimNet\'s; most scenes have none). ' +
  'positions (any of): missionary, cowgirl, doggystyle, standing, spooning, ... (scene_words lists them, with the real tag and action names). desc: "short" (default), "full" or "none".\n' +
  'Filters (all optional, combined): actors (count), pairing (fits in any order, as the game seats it; "in_order": true for exact slot order), types (["troll"]), furniture ("none", "bed", "chair", ...; subtypes count), ' +
  'actions (scene has all), actions_any, actions_within (every action of the scene is in the list; idle scenes too), tags, pack ("base" = base OStim), connects_from / connects_to (OStim moves), ' +
  'fits_story ({"pack", "story"}: fits that story\'s actors and furniture), seat (true, "M" or "F": one-actor scenes for the seat of a seated watch, on a chair, or a bench with furniture "bench"), bed_safe (works on bed or floor: no furniture, every actor lying, kneeling or on all fours; lying first; for a story with Snap to nearby bed), previewed (has a 3D preview), include_transitions. Slots read "M + F"; a creature slot "troll" or "troll:F". Descriptions name the actors "the man", "the woman" in slot order.',
  { actors: { type: "integer", description: "number of actors" }, pairing: PAIRING, in_order: { type: "boolean", description: "true: the pairing in exact slot order" }, types: { type: "array", items: { type: "string" }, description: 'creature types the scene has, e.g. ["troll"] (list_actor_types)' },
    furniture: { type: "string", description: '"none", "bed", "chair", "bench", "table", ... (subtypes count)' },
    seat: { anyOf: [{ type: "boolean" }, { type: "string", enum: ["M", "F"] }], description: 'scenes for the seat of a seated watch (setup.seat, or a beat "seat"): one actor on a chair (furniture "bench" for bench-only); "M" / "F" for that sex' },
    actions: { type: "array", items: { type: "string" }, description: 'the scene has all of these action types, e.g. ["kissing"] (scene_words lists them)' }, actions_any: { type: "array", items: { type: "string" }, description: "the scene has at least one of these action types" },
    actions_within: { type: "array", items: { type: "string" }, description: "every action of the scene is in this list (idle scenes too)" },
    tags: { type: "array", items: { type: "string" }, description: 'scene or actor tags it has, e.g. ["undressing"] (scene_words lists them)' }, pack: { type: "string", description: '"base" = base OStim, or part of an animation pack\'s name' },
    text: { type: "string", description: 'words that must all be in the description, id or pack: "embrace bed"' }, connects_from: { type: "string", description: "scenes OStim moves to from this scene" }, connects_to: { type: "string", description: "scenes OStim moves from to this scene" },
    fits_story: STORYREF, bed_safe: { type: "boolean", description: "true: works on bed or floor (the Studio picker's filter): no furniture, every actor lying, kneeling or on all fours; lying first" }, previewed: { type: "boolean", description: "has a 3D preview" }, include_transitions: { type: "boolean", description: "list transitions too (undressing scenes)" }, limit: { type: "integer", description: "default 50" }, offset: { type: "integer", description: "skip this many results (the next page: offset 50)" },
    intent: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "mood, any of: platonic, romantic, lustful, transactional, dom, aggressive (most scenes have none)" },
    positions: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "any of: missionary, cowgirl, doggystyle, standing, spooning, ... (scene_words lists them)" },
    desc: { type: "string", enum: ["short", "full", "none"], description: 'description length: "short" (default), "full", "none"' } }, [],
  async (a) => {
    const ex = { pairing: "MF", furniture: "none", actions_within: ["hug", "holdinghand"], limit: 20 };
    const cc = D.CheckCore(), S = await D.scenes();
    const low = (l) => (l || []).map((x) => String(x).toLowerCase());
    const fs_ = [], names = [];
    const add = (name, f) => { fs_.push(f); names.push(name); };
    if (!a.include_transitions && !a.connects_from) add("include_transitions", (s) => !s.destination);
    if (a.actors != null) add("actors", (s) => s.actors.length === a.actors);
    if (a.pairing != null) {
      const e = cc.pairingError(a.pairing); if (e) throw new UserError("pairing: " + e, 'use "MF", "FF", "M", or [{"sex":"F"},{"type":"troll"}]', ex);
      add("pairing", (s) => (a.in_order ? cc.fitsSlots(a.pairing, cc.sceneSlots(s)) : !!cc.seatSlots(a.pairing, cc.sceneSlots(s))));
    }
    if (a.types) { const t = low(a.types); add("types", (s) => t.every((x) => s.actors.some((y) => (y.type || "npc") === x))); }
    if (a.furniture && !a.seat) { const f = String(a.furniture).toLowerCase(); add("furniture", (s) => (f === "none" ? !s.furniture : !!s.furniture && cc.furnitureChildOf(s.furniture, f))); }
    if (a.actions) { const t = low(a.actions); add("actions", (s) => t.every((x) => s.actions.some((y) => y.type === x))); }
    if (a.actions_any) { const t = low(a.actions_any); add("actions_any", (s) => s.actions.some((y) => t.includes(y.type))); }
    if (a.actions_within) { const t = low(a.actions_within); add("actions_within", (s) => s.actions.every((y) => t.includes(y.type))); }
    if (a.tags) { const t = low(a.tags); add("tags", (s) => t.every((x) => s.tags.includes(x) || s.actorTags.some((l) => l.includes(x)))); }
    if (a.pack) { const p = String(a.pack).toLowerCase(); add("pack", (s) => (p === "base" ? S.base.has(s.id) : String(s.pack).toLowerCase().includes(p) || String(s.mod).toLowerCase().includes(p))); }
    if (a.text) add("text", (s) => SD().matches(s, S.notes, a.text));
    if (a.intent != null) {
      const want = lowList(a.intent), known = SD().INTENTS.concat("femdom");
      const bad = want.filter((x) => !known.includes(x));
      if (bad.length) throw new UserError(`intent '${bad.join(", ")}' is not one of ${known.join(", ")}`, "use one of them (most scenes have no intent: leave it out to see all)", ex);
      add("intent", (s) => !!s.intent && s.intent.split(",").some((x) => want.includes(x.trim())));
    }
    if (a.positions != null) {
      const al = SD().POSITION_ALIASES, want = lowList(a.positions).map((x) => al[x] || x.replace(/[\s-]+/g, ""));
      const bad = want.filter((x) => !SD().POSITIONS.includes(x));
      if (bad.length) throw new UserError(`position '${bad.join(", ")}' is not known`, `use one of: ${SD().POSITIONS.join(", ")}`, ex);
      add("positions", (s) => (s.positions || []).some((x) => want.includes(x)));
    }
    if (a.bed_safe) add("bed_safe", (s) => cc.bedSafe(s));
    if (a.seat) { const sx = a.seat === "M" || a.seat === "F" ? a.seat : "", sf = a.furniture && String(a.furniture).toLowerCase() === "bench" ? "bench" : "chair"; add("seat", (s) => !cc.seatSceneProblem(s, sf, sx)); }
    if (a.previewed != null) add("previewed", (s) => s.preview === !!a.previewed);
    if (a.connects_from) { const f = D.sceneOf(S, sceneId(S, a.connects_from, "connects_from", ex)); const set = new Set(movesOf(S, f).map((m) => m.id)); add("connects_from", (s) => set.has(s.id)); }
    if (a.connects_to) { const t = sceneId(S, a.connects_to, "connects_to", ex); add("connects_to", (s) => movesOf(S, s).some((m) => m.id === t)); }
    if (a.fits_story) {
      const r = a.fits_story; if (!isObj(r)) throw new UserError('fits_story must be {"pack": "...", "story": "..."}', "name the story", ex);
      const pack = await D.loadPack(await packDir(r, ex)); const id = storyOf(pack, r, ex);
      add("fits_story", storyFilter(S, pack.scripts, id, r.beat));
    }
    const hits = S.list.filter((s) => fs_.every((f) => f(s)));
    let elsewhere = null;
    if (a.fits_story) {
      // scenes that fit everything but the story's furniture: reached with a move (move_to on add_beat / set_choice)
      const r = a.fits_story, pack = await D.loadPack(await packDir(r, ex)), id = storyOf(pack, r, ex), i = names.indexOf("fits_story");
      const loose = storyFilter(S, pack.scripts, id, r.beat, true), kinds = {};
      for (const s of S.list) if (s.furniture && fs_.every((f, k) => k === i || f(s)) && loose(s) && !fs_[i](s)) { const k = furnKey(s.furniture); kinds[k] = (kinds[k] || 0) + 1; }
      const first = Object.keys(kinds).sort((x, y) => kinds[y] - kinds[x])[0];
      if (first) elsewhere = { other_furniture: kinds, move: `more scenes like these are on other furniture: a beat can take them there and go on in a new story with the same actors: add_beat {"pack": "${pack.rel}", "story": "${id}", "id": "to-${first}", "after": "<beat>", "lines": [...], "move_to": {"furniture": "${first}"}} (or set_choice with "move_to")` };
    }
    const lying = (s) => (a.bed_safe && cc.bedPosture(s) === "lying" ? 1 : 0);
    hits.sort((x, y) => (lying(y) - lying(x)) || (S.base.has(y.id) - S.base.has(x.id)) || (x.id < y.id ? -1 : 1));
    const limit = Math.max(1, Math.min(500, a.limit || 50)), off = Math.max(0, a.offset || 0);
    const byPack = {};
    hits.forEach((s) => { byPack[s.pack] = (byPack[s.pack] || 0) + 1; });
    const top = Object.entries(byPack).sort((x, y) => y[1] - x[1]).slice(0, 12);
    const dl = a.desc === "none" ? 0 : a.desc === "full" ? 100000 : 120;
    const out = { total: hits.length, shown: Math.max(0, Math.min(limit, hits.length - off)), offset: off, installed: S.list.length, by_pack: Object.fromEntries(top), scenes: hits.slice(off, off + limit).map((s) => sceneShort(S, s, dl)) };
    if (a.text || a.intent != null || a.positions != null) { const nn = noDescNote(S); if (nn) out.note = nn; }
    if (hits.length > off + limit) out.more = `${hits.length - off - limit} more: repeat with "offset": ${off + limit}`;
    if (hits.length) out.tip = `scene_info {"scene": "<id>"} for the whole description; next_scenes {"scene": "<id>"} for OStim's smooth moves from it`;
    if (elsewhere) Object.assign(out, elsewhere);
    if (!hits.length) {
      out.hint = "nothing fits: drop a filter (furniture, actions, intent, text) or check the pairing; connects_from only lists OStim's own moves, while the story may jump to any scene with the same actors and furniture. \"without\": how many scenes fit with only that filter left out";
      // which single filter to drop: how many scenes fit without each one, and the furniture there is for the rest
      const without = {};
      names.forEach((n, i) => { if (n === "include_transitions") return; const c = S.list.filter((s) => fs_.every((f, j) => j === i || f(s))).length; if (c) without[n] = c; });
      if (Object.keys(without).length) out.without = without;
      if (a.furniture) {
        const i = names.indexOf("furniture"), kinds = {};
        S.list.filter((s) => fs_.every((f, j) => j === i || f(s))).forEach((s) => { const k = s.furniture || "none"; kinds[k] = (kinds[k] || 0) + 1; });
        if (Object.keys(kinds).length) out.furniture_here = kinds;
      }
    }
    return { text: jl(out) };
  });

tool("scene_info", "Everything about one or more scenes: what it shows (description), each actor's role in plain words (roles: who sits, lies or kneels, who is on whose lap or on top, who sets the pace; read it before you write who does what), mood (intent), positions, slots (sex, type, dominant), furniture, known asset requirements, actions (type, actor, target), tags, OStim's moves out and in, transition target, base OStim or not, 3D preview.\n" +
  'Example: {"scenes": ["OStim2PStandingHugMF"]} (or "scene": "OStim2PStandingHugMF"). "names": ["Lydia", "the player"] names the actors in slot order in the description (default "the man", "the woman"). ' +
  'description_from: "ostimnet" (written for the scene), "inherited" (from a scene with the same animation) or "auto" (built from its actions and tags).',
  { scene: { type: "string", description: "one scene id" }, scenes: { type: "array", items: { type: "string" }, description: "several scene ids (up to 20)" }, names: { type: "array", items: { type: "string" }, description: 'the actors\' names in slot order for the description, e.g. ["the player", "Lydia"]' } }, [],
  async (a) => {
    const ex = { scenes: ["OStim2PStandingHugMF"] };
    const S = await D.scenes(), cc = D.CheckCore();
    const ids = [].concat(a.scenes || [], a.scene || []);
    if (!ids.length) throw new UserError("no scene given", 'add "scene": "<id>" (find_scenes lists ids)', ex);
    const out = ids.slice(0, 20).map((x) => {
      const s = D.sceneOf(S, sceneId(S, x, "scene", ex));
      const desc = S.notes ? SD().fill(SD().descOf(s, S.notes), Array.isArray(a.names) && a.names.length ? Object.assign(SD().namesFor(s), a.names.map(String)) : SD().namesFor(s)) : undefined;
      return { id: s.id, pack: s.pack, mod: s.mod, base: S.base.has(s.id), description: desc, description_from: S.notes ? s.descFrom : undefined, intent: s.intent || undefined,
        positions: s.positions && s.positions.length ? s.positions : undefined, slots: cc.sceneSlots(s).map((y, i) => ({ slot: i + 1, sex: y.sex, type: y.type, dominant: y.dom })), slots_in_words: cc.pairingName(cc.pairingValue(cc.sceneSlots(s))),
        furniture: s.furniture || "none", asset_requirements: S.assets?.scenes?.[s.id.toLowerCase()],
        actions: s.actions, tags: s.tags, actor_tags: s.actorTags, moves_to: movesOf(S, s), moves_from: (S.incoming.get(s.id.toLowerCase()) || []).slice(0, 40),
        roles: SD() && SD().roles(s, true).length ? SD().roles(s, true) : undefined,
        transition_to: s.destination || undefined, length: s.length, speeds: s.speeds, preview: s.preview };
    });
    return { text: j(out.length === 1 ? out[0] : out, null, 1) };
  });

tool("next_scenes", "Where OStim can move from a scene by itself, each with a short description (its own moves; a transition is followed to where it leads). Use it to pick the next beat's scene: following OStim's moves gives smooth transitions. A story may also jump to any other scene with the same actors and furniture.\n" +
  '"to": a scene you want to reach: OStim\'s shortest way there, each step a possible beat between (a hug, a kiss, undressing, foreplay before sex). "other_furniture": the furniture these actors have scenes on; a beat can move them there (add_beat "move_to").\n' +
  'Example: {"scene": "OStim2PStandingHoldingMF"} or {"scene": "OStim2PStandingHoldingMF", "to": "OStim2PStandingKissMF", "fits_story": {"pack": "my-stories", "story": "mymod-evening-walk"}}',
  { scene: { type: "string", description: "the scene to move from (usually the previous beat's scene)" }, to: { type: "string", description: "a scene to reach: the steps between, by OStim's moves" }, fits_story: STORYREF }, ["scene"],
  async (a) => {
    const ex = { scene: "OStim2PStandingHoldingMF" };
    const S = await D.scenes();
    const s = D.sceneOf(S, sceneId(S, a.scene, "scene", ex));
    let ok = () => true;
    if (a.fits_story) { const pack = await D.loadPack(await packDir(a.fits_story, ex)); ok = storyFilter(S, pack.scripts, storyOf(pack, a.fits_story, ex), a.fits_story.beat); }
    const moves = movesOf(S, s).map((m) => Object.assign(D.sceneOf(S, m.id) ? sceneShort(S, D.sceneOf(S, m.id), 90) : { id: m.id, pack: "?", slots: "", furniture: "none", actions: [], moves: 0 }, m.via ? { via: m.via } : {})).filter((m) => ok(D.sceneOf(S, m.id) || { actors: [] }));
    const back = (S.incoming.get(s.id.toLowerCase()) || []).map((x) => D.sceneOf(S, x)).filter((x) => x && ok(x)).map((x) => x.id);
    const out = { scene: s.id, moves_to: moves, moves_from: back };
    const cc = D.CheckCore(), lvOf = (x) => { const l = cc.sceneLevel(S.checkMap[x]); return l == null ? undefined : cc.LEVEL_WORDS[l]; };
    if (a.to) {
      const to = sceneId(S, a.to, "to", ex), p = cc.scenePath(S.checkMap, s.id, to, 6);
      out.path_to = p ? { to, steps: p.map((x) => ({ id: x, level: lvOf(x) })), note: p.length > 1 ? "each step before the last can be a beat between" : "OStim moves there directly" }
        : { to, steps: null, note: 'OStim has no short way between them: pick a step yourself (find_scenes with fits_story and "actions_any": ["kissing"], or an undressing scene: "tags": ["undressing"], "include_transitions": true), or keep the jump' };
    }
    // other furniture for these actors (in this scene's slot order): a move there is a chain (add_beat "move_to")
    const of = furnitureFor(S, cc.sceneSlots(s), furnKey(s.furniture)).slice(0, 6);
    if (of.length) { out.other_furniture = of; out.move = 'a beat can move them to one of these and go on in a new story there: add_beat {..., "move_to": {"furniture": "<furniture>"}} (or set_choice with "move_to")'; }
    return { text: jl(out) };
  });

tool("scene_words", "The words the installed scenes use, with how many scenes use each: action types, scene tags, actor tags, positions and moods (intents). Use the real names in find_scenes filters.\n" +
  'Example: {"kind": "actions"} or {"kind": "all", "pairing": "MF", "min": 5}. kind: "actions", "tags", "actor_tags", "positions", "intents", "all" (default). pairing / furniture count only the scenes that fit.',
  { kind: { type: "string", enum: ["all", "actions", "tags", "actor_tags", "positions", "intents"] }, pairing: PAIRING, furniture: { type: "string" }, min: { type: "integer" } }, [],
  async (a) => {
    const ex = { kind: "actions", pairing: "MF" };
    const cc = D.CheckCore(), S = await D.scenes();
    let list = S.list.filter((s) => !s.destination);
    if (a.pairing != null) { const e = cc.pairingError(a.pairing); if (e) throw new UserError("pairing: " + e, 'use "MF", "FF", "M", or [{"sex":"F"},{"type":"troll"}]', ex); list = list.filter((s) => !!cc.seatSlots(a.pairing, cc.sceneSlots(s))); }
    if (a.furniture) { const f = String(a.furniture).toLowerCase(); list = list.filter((s) => (f === "none" ? !s.furniture : !!s.furniture && cc.furnitureChildOf(s.furniture, f))); }
    const min = Math.max(1, a.min || 1), kind = a.kind || "all";
    const count = (get) => {
      const c = {};
      for (const s of list) for (const w of new Set(get(s))) if (w) c[w] = (c[w] || 0) + 1;
      return Object.fromEntries(Object.entries(c).filter((e) => e[1] >= min).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)));
    };
    const getters = { actions: (s) => s.actions.map((x) => x.type), tags: (s) => s.tags, actor_tags: (s) => s.actorTags.flat(), positions: (s) => s.positions || [],
      intents: (s) => (s.intent ? s.intent.split(",").map((x) => x.trim()) : []) };
    const out = { scenes: list.length };
    for (const k of Object.keys(getters)) if (kind === "all" || kind === k) out[k] = count(getters[k]);
    if (kind === "all" || kind === "intents") out.intents_known = SD().INTENTS;
    const nn = noDescNote(S); if (nn) out.note = nn;
    return { text: j(out) };
  });

return {};
});
