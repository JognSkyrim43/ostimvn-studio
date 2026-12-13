// The Studio MCP tools: new_story, edit_story, add_beat, edit_beat, add_line, set_choice, write_story.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["edit"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, ReviewKey, UserError, STORY_ID, BEAT_ID, clone, isObj, txt, mainOf, short, j, nextText, need, str, storyOf, sceneId, line, lines, sets, MEMORY_HELP, memoryText, afterSex, jumpNote, key, edit, P, STORY, REQUIRES, NEXT, checkNext, LINES, ALLOW, TEXT, LANGUAGE, PAIRING, SCENE, FALLBACK, SPEED, SETS, BEAT, DRY, tool, character } = ctx;

/** an installed scene to start a template with: fits the pairing, no furniture, not a transition; base OStim first, standing first, then the shortest id */
function defaultStart(S, slots) {
  const cc = D.CheckCore();
  const pref = D.sceneOf(S, "OStim2PStandingApartMF");
  if (pref && (!slots || cc.seatSlots(slots, cc.sceneSlots(pref)))) return pref.id;
  const c = S.list.filter((s) => !s.destination && !s.furniture && s.actors.length && (!slots || cc.seatSlots(slots, cc.sceneSlots(s))));
  const standing = (s) => /Standing/.test(s.id) || (s.actorTags.length > 0 && s.actorTags.every((t) => t.includes("standing")));
  c.sort((x, y) => (S.base.has(y.id) - S.base.has(x.id)) || (standing(y) - standing(x)) || (x.id.length - y.id.length) || (x.id < y.id ? -1 : 1));
  return c.length ? c[0].id : null;
}

/** new_story "swap_to": the player story that goes on after a swap (docs/reference.md section 10, Swap places): the
    watch's cast, its pairing (the player in the leaver's slot, so the same sexes), setup.seat.who = the leaver with
    the watch's seat; optionally links the watch's end beat. The Studio's "Swap places · Create another story…" (build.js swapTo) */
function swapStory(scripts, pack, a, start, sb, ex) {
  const cc = D.CheckCore(), sw = a.swap_to;
  const sex = Object.assign({}, ex, { swap_to: { from: "mymod-watch", role: "farkas", beat: "swap" } });
  delete sex.version_of;
  if (!isObj(sw)) throw new UserError('swap_to must be {"from": "<watch story>", "role": "<cast role>"}', "role: who gets up and takes the player's seat", sex);
  const from = String(sw.from || "").trim(), role = String(sw.role || "").trim();
  if (!isObj(scripts[from])) throw new UserError(`no story '${from}' in ${pack.rel}`, `use one of: ${Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].watch).join(", ") || "(no watch story)"}`, sex);
  const w = cc.effective(scripts, scripts[from]);
  if (!w.watch || !cc.playerSeat(w)) throw new UserError(`'${from}' is not a watch story with a seat for the player`, 'give it one: edit_story {"set": {"setup": {..., "seat": {"who": "player", "furniture": "chair", "scene": {"M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF"}}}}}', sex);
  const roles = cc.castRoles(w);
  if (!roles.includes(role)) throw new UserError(`'${role}' is not a cast role of '${from}'`, `use one of: ${roles.join(", ")}`, sex);
  const main = scripts[from].versionOf || from;
  let id = a.id ? String(a.id).trim() : "";
  if (!id) { id = `${main}-swap`; for (let n = 2; scripts[id]; n++) id = `${main}-swap-${n}`; }
  if (!STORY_ID.test(id)) throw new UserError(`id '${id}' is not a story id`, "lower-case letters, digits and -", sex);
  if (scripts[id]) throw new UserError(`the pack already has '${id}'`, "pick another id, or link it with edit_beat {\"set\": {\"then\": {\"story\": ..., \"swap\": ...}}}", sex);
  const seat = cc.seatOf(w) || {};
  const s = { title: a.title || (txt(w.title, mainOf(pack)) || from) + " · Swap places", trigger: "quest" };
  if (w.cast) s.cast = clone(w.cast);
  if (w.pairing != null) s.pairing = clone(w.pairing);
  s.setup = { seat: { who: role, furniture: cc.seatFurniture(seat) === "bench" ? "bench" : "chair" } };
  if (seat.scene != null) s.setup.seat.scene = clone(seat.scene);
  if (w.setup && w.setup.furniture != null) s.setup.furniture = clone(w.setup.furniture);
  s.start = sb;
  const say = lines(Object.assign({}, scripts, { [id]: s }), id, a.lines, sex);
  if (!say.length) say.push({ who: "narrator", text: "TODO: write the first line after the swap." });
  say.forEach(ReviewKey.assignId);
  s.beats = { [sb]: Object.assign(start ? { scene: start } : {}, { say, end: true }) };
  const changed = { [id]: s }, did = [`made '${id}': the story after ${role} takes the player's seat (the same cast, ${cc.pairingName(s.pairing)} with the player in ${role}'s place; trigger "quest": only the swap starts it)`];
  if (!start) did.push("its first beat has no scene: the scene that plays goes on (give start_scene for a scene of its own; a rebuild opens in it)");
  if (sw.beat != null) {
    const bid = String(sw.beat).trim(), wb = isObj(scripts[from].beats) ? scripts[from].beats[bid] : null;
    if (!isObj(wb)) throw new UserError(`'${from}' has no beat '${bid}'`, `beats: ${Object.keys(scripts[from].beats || {}).join(", ")}`, sex);
    if (wb.next != null) throw new UserError(`'${bid}' goes on to '${nextText(wb.next)}': a swap ends the watch`, "link the watch's last beat, or a beat a choice leads to", sex);
    delete wb.choices; delete wb.prompt; wb.end = true; wb.then = { story: id, swap: role };
    changed[from] = scripts[from];
    did.push(`'${from}' beat '${bid}' now ends with the swap (then: {"story": "${id}", "swap": "${role}"})`);
  } else did.push(`link it: edit_beat {"story": "${from}", "beat": "<end beat>", "set": {"end": true, "then": {"story": "${id}", "swap": "${role}"}}}`);
  return { changed, file: pack.owner[from], did, focus: Object.keys(changed),
    next: `write what happens after the swap: add_beat {"pack": "${pack.rel}", "story": "${id}", "id": "<next>", "after": "${sb}", ...} ("who": "${role}" speaks from the seat; a beat "seat" moves them); then check {"pack": "${pack.rel}", "story": "${from}"}` };
}

tool("new_story", "Make a new story (or a version of one for other actors) from a template: one start beat that ends, already valid. The pack is made when it doesn't exist (a plain name goes to out/studio/<name>).\n" +
  'Example: {"pack": "my-stories", "id": "mymod-evening-walk", "title": "An evening walk", "pairing": "MF", "partner": "Lydia", "start_scene": "OStim2PStandingApartMF", "start_beat": "meet", "lines": [{"who": "lydia", "text": "You\'re quiet tonight, {player}."}]}\n' +
  'partner: a character name or id ("Lydia", "Skyrim.esm|0A2C8E"); she becomes a cast role (role: "lydia") that lines can use as "who". Leave it out for a story with any partner (lines then use "partner").\n' +
  'For a watch story, set "watch": true and name every cast role in "cast", for example {"lydia": {"id": "Skyrim.esm|0A2C8E"}, "flame": {}}. The pairing counts only the actors in the scene.\n' +
  'Version: {"pack": "my-stories", "version_of": "mymod-evening-walk", "pairing": "FF", "start_scene": "<a scene for two women>"} copies the main story\'s beats when start_scene is left out.\n' +
  "Without start_scene a scene that fits the pairing is picked (no furniture, base OStim and standing first); without pairing it is taken from the start scene's slots.\n" +
  `Swap places (a seated watch, API 5): {"pack": "my-stories", "swap_to": {"from": "mymod-watch", "role": "farkas", "beat": "swap"}} makes the story that goes on after farkas takes the player's seat: the same cast, the pairing of the watch (the player in farkas's place), "setup.seat.who": "farkas" with the watch's seat scene, and links the watch's end beat "beat" to it ("then": {"story", "swap"}). Without start_scene its first beat keeps the scene that plays. A player of the other sex needs a version (check says which).`,
  { pack: P, id: { type: "string", description: 'new story id, lower-case kebab-case, prefixed with your mod: "mymod-evening-walk"' }, title: TEXT, pairing: PAIRING,
    partner: { type: "string", description: 'a character name or id for the cast ("Lydia"); list_characters finds them. Leave out for any partner' }, role: { type: "string", description: "the cast role name for partner (default: the name's first word, lower case)" },
    start_scene: { type: "string", description: "the first beat's OStim scene id (find_scenes); not a transition. Left out: a standing scene that fits is picked" }, start_beat: { type: "string", description: 'the first beat\'s id, default "start"' }, lines: LINES,
    trigger: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: 'manual (default), quest, scene, test' },
    public: { type: "boolean", description: "true when nearby witnesses should stay. Versions inherit it by default." },
    watch: { type: "boolean", description: "true for a story the player watches. Versions inherit it." },
    cast: { type: "object", description: 'cast roles, each with an optional character id, e.g. {"lydia":{"id":"Skyrim.esm|0A2C8E"},"flame":{}}' },
    version_of: { type: "string", description: "make a version of this story for another pairing" },
    swap_to: { type: "object", description: 'make the next story of a swap: {"from": "<watch story>", "role": "<the cast role who takes the seat>", "beat": "<the end beat of the watch to link>" (optional)}',
      properties: { from: { type: "string" }, role: { type: "string" }, beat: { type: "string" } } }, file: { type: "string", description: 'pack file, default "<id>.json" (a version goes into its main story\'s file)' },
    pack_name: { type: "string", description: "display name of a new pack" }, author: { type: "string", description: "the author of a new pack" }, language: LANGUAGE, allow_errors: ALLOW },
  ["pack"],
  async (a) => {
    const ex = { pack: "my-stories", id: "mymod-evening-walk", title: "An evening walk", pairing: "MF", partner: "Lydia", start_scene: "OStim2PStandingApartMF", lines: [{ who: "lydia", text: "You're quiet tonight, {player}." }] };
    const cc = D.CheckCore(), S = await D.scenes();
    if (a.public !== undefined && typeof a.public !== "boolean") throw new UserError("public must be true or false", 'use "public": true for nearby witnesses', ex);
    if (a.watch !== undefined && typeof a.watch !== "boolean") throw new UserError("watch must be true or false", 'use "watch": true for a watch story', ex);
    if (a.cast !== undefined && !isObj(a.cast)) throw new UserError("cast must be an object", 'use "cast": {"guide": {}, "scout": {}}', ex);
    let slots = null;
    if (a.pairing != null) { const e = cc.pairingError(a.pairing); if (e) throw new UserError("pairing: " + e, 'use "MF", "FF", "MM", "M" (the player alone), "MFF", or [{"sex":"F"},{"type":"troll"}]', ex); slots = cc.pairingSlots(a.pairing); }
    const start = a.start_scene ? sceneId(S, a.start_scene, "start_scene", ex) : null;
    let ch = null;
    if (a.partner) ch = await character(String(a.partner).trim(), ex);
    const sb = a.start_beat ? String(a.start_beat).trim() : "start";
    if (!BEAT_ID.test(sb)) throw new UserError(`start_beat '${sb}' is not a beat id`, 'use letters, digits, _ and - (e.g. "meet")', ex);
    return edit(a, ex, (scripts, pack) => {
      const did = [];
      if (a.swap_to != null) return swapStory(scripts, pack, a, start, sb, ex);
      if (a.version_of) {
        const main = String(a.version_of).trim();
        if (!isObj(scripts[main])) throw new UserError(`no story '${main}' in ${pack.rel}`, `use one of: ${Object.keys(scripts).join(", ") || "(none)"}`, { pack: pack.rel, version_of: "mymod-evening-walk", pairing: "FF" });
        if (scripts[main].versionOf) throw new UserError(`'${main}' is itself a version of '${scripts[main].versionOf}'`, `use "version_of": "${scripts[main].versionOf}"`, ex);
        if (!slots) throw new UserError("a version needs a pairing", 'add "pairing": "FF" (the actors this version is for)', { pack: pack.rel, version_of: main, pairing: "FF" });
        const id = a.id ? String(a.id).trim() : main + "-" + cc.pairingKey(a.pairing).replace(/npc:/g, "").replace(/\*/g, "any").replace(/[^a-z0-9]+/gi, "").toLowerCase();
        if (!STORY_ID.test(id)) throw new UserError(`id '${id}' is not a story id`, "lower-case letters, digits and -", ex);
        if (scripts[id]) throw new UserError(`the pack already has '${id}'`, "pick another id", ex);
        const v = { versionOf: main, pairing: a.pairing };
        if (a.public !== undefined) v.public = a.public;
        if (a.watch !== undefined) v.watch = a.watch;
        if (a.cast !== undefined) v.cast = a.cast;
        if (start) {
          v.start = sb; v.beats = { [sb]: { scene: start, say: lines(Object.assign({}, scripts, { [id]: v }), id, a.lines, ex), end: true } };
          if (!v.beats[sb].say.length) v.beats[sb].say = [{ who: "narrator", text: "TODO: write the opening line." }];
          v.beats[sb].say.forEach(ReviewKey.assignId);
        } else { v.start = scripts[main].start; v.beats = clone(scripts[main].beats); did.push("copied the main story's beats: change each beat's scene to one for these actors (find_scenes with fits_story)"); }
        did.push(`made the version '${id}' of '${main}' for ${cc.pairingName(a.pairing)}`);
        return { changed: { [id]: v }, file: pack.owner[main], did, focus: [id], next: `check {"pack": "${pack.rel}", "story": "${id}"}` };
      }
      const id = str(a, "id", ex, "the new story id");
      if (!STORY_ID.test(id)) throw new UserError(`id '${id}' is not a story id`, 'lower-case letters, digits and -, e.g. "mymod-evening-walk"', ex);
      if (scripts[id]) throw new UserError(`the pack already has a story '${id}'`, "pick another id, or change it with edit_story / add_beat", ex);
      const title = a.title || need(a, "title", ex);
      const scene = start || defaultStart(S, slots);
      if (!scene) throw new UserError(`no installed scene without furniture fits the pairing ${cc.pairingName(a.pairing)}`, "give start_scene (find_scenes {\"pairing\": ...})", ex);
      if (!start) did.push(`start scene: ${scene} (picked: give start_scene to choose)`);
      const s = { title };
      if (a.public !== undefined) s.public = a.public;
      if (a.watch !== undefined) s.watch = a.watch;
      if (a.cast !== undefined) s.cast = a.cast;
      let p = a.pairing;
      if (p == null) { p = cc.pairingValue(cc.sceneSlots(S.checkMap[scene]).map((x) => ({ type: x.type, sex: x.sex }))); if (p != null) did.push(`pairing ${j(p)} (${cc.pairingName(p)}), from the start scene's slots`); }
      if (p != null) s.pairing = p;
      if (a.trigger != null) s.trigger = a.trigger;
      if (ch) {
        let role = a.role ? String(a.role).trim() : String(ch.name || "partner").split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9_-]/g, "");
        if (!/^[a-z][a-z0-9_-]*$/.test(role) || cc.WHO.test(role)) role = "companion";
        s.cast = { ...s.cast, [role]: { id: ch.id } };
        did.push(`cast: '${role}' is ${ch.name || ch.id} (${ch.id}); lines use "who": "${role}" and {${role}}`);
      }
      // a start scene on furniture: the story plays there (one story, one furniture; docs/reference.md section 10)
      const sf = S.checkMap[scene] && S.checkMap[scene].furniture;
      if (sf) { s.setup = { furniture: { type: String(sf).toLowerCase() } }; did.push(`setup.furniture: ${String(sf).toLowerCase()} (the start scene is on one; every beat plays there, standing scenes too; other furniture is another story, reached with "then")`); }
      s.start = sb;
      const tmp = Object.assign({}, scripts, { [id]: s });
      const say = lines(tmp, id, a.lines, ex);
      if (!say.length) { say.push({ who: "narrator", text: "TODO: write the opening line." }); did.push("added a TODO line: replace it with add_line {\"replace\": 0}"); }
      say.forEach(ReviewKey.assignId);
      s.beats = { [sb]: { scene, say, end: true } };
      did.push(`made '${id}' in ${pack.rel} with the beat '${sb}' (ends the story)`);
      return { changed: { [id]: s }, file: a.file || id + ".json", did, focus: [id], next: `pick the next beat's scene with next_scenes {"scene": "${scene}", "fits_story": {"pack": "${pack.rel}", "story": "${id}"}} or find_scenes {"fits_story": {"pack": "${pack.rel}", "story": "${id}"}, "text": "..."}, then add_beat {"pack": "${pack.rel}", "story": "${id}", "id": "<next beat>", "after": "${sb}", "scene": "<id>", "lines": [...]}` };
    }, { create: true });
  });

tool("edit_story", "Change a story's own fields: title, trigger, public (true when nearby witnesses should stay), priority, cast, setup, requires, sets, start, pairing, mute (moans for the whole story: true, or {\"lydia\": true}), onClimax ({\"<who>\": \"<beat>\"}, on every beat, after the beat's own), watch (true: the player watches an NPC-only scene, API 3), memory / memoryInterrupted (what SkyrimNet NPCs remember after the story; optional). Or delete the story.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "set": {"trigger": ["manual", "quest"], "cast": {"lydia": {"id": "Skyrim.esm|0A2C8E"}}, "setup": {"furniture": false}}}\n' +
  'cast: {"<role>": {"id": "<plugin>|<6 hex>", "optional": true, "name": "Lydia"}}; name (optional, a text) is what the speaker tab and {<role>} show instead of the actor\'s game name; translate it with set_translations like other texts.\n' +
  'setup: {"furniture": {"type": "bed"}} (the story plays on a bed: every beat\'s scene must fit it), {"furniture": {"type": "bed", "radius": 512, "required": false}} (Snap to nearby bed if free: a free bed within the radius, else the floor where they stand; every scene must work on both: find_scenes "bed_safe": true), {"undress": true} (start undressed; leave out to start dressed), "auto": false (OStim\'s auto mode off). ' +
  'requires (the story is offered only when all pass): {"hour": [18, 4]}, {"follower": "lydia"}, {"flags": {"mymod.trust": ">=2"}}, {"where": {"places": ["inn"], "indoors": true}}, {"nearby": {"lydia": 2000}}, {"quest": {"<plugin>|<6 hex>": ">=20"}}. ' +
  'trigger: "manual" (default: the Play button), "scene" (starts by itself in its start scene), "quest" (a quest start begins it).\n' +
  'soloFallback: on a human + creature version, the id of its solo human version for a new start when all creature scenes and stand-ins are missing.\n' +
  'memory: with SkyrimNet installed, each NPC of the cast remembers this when the story reaches an end (an end beat\'s own memory wins: edit_beat). ' + MEMORY_HELP + '. memoryInterrupted: the same when the story is cut short (without it nothing is sent then). Without memory a generic line is sent (the player can turn it off).\n' +
  'Remove fields: {"remove": ["priority"]}. Delete: {"delete": true} (delete its versions first). On a version, a field it sets overrides the main story\'s; remove it to inherit again.',
  { pack: P, story: STORY, set: { type: "object", description: "fields to set (whole values): title, trigger, public, priority, cast, setup, requires, sets, start, pairing, mute, onClimax, language, versionOf, soloFallback, watch, memory, memoryInterrupted" }, remove: { type: "array", items: { type: "string" }, description: 'field names to remove, e.g. ["priority"]' }, delete: { type: "boolean", description: "delete the story (its versions first)" }, allow_errors: ALLOW, dry_run: DRY },
  ["pack", "story"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", set: { title: "An evening walk" } };
    const cc = D.CheckCore(), S = await D.scenes();
    return edit(a, ex, (scripts, pack) => {
      const id = storyOf(pack, a, ex), s = scripts[id], did = [];
      if (a.delete) {
        const vs = Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].versionOf === id);
        if (vs.length) throw new UserError(`'${id}' has versions: ${vs.join(", ")}`, "delete the versions first (edit_story {\"delete\": true} on each)", ex);
        return { changed: { [id]: null }, did: [`deleted '${id}'`], focus: [] };
      }
      const allowed = cc.SCRIPT_KEYS.filter((k) => k !== "beats" && k !== "pack");
      for (const [k, v] of Object.entries(a.set || {})) {
        if (!allowed.includes(k)) throw new UserError(`'${k}' is not a story field you set here`, k === "beats" ? "change beats with add_beat / edit_beat, or replace the whole story with write_story" : `fields: ${allowed.join(", ")}`, ex);
        if (k === "pairing" && cc.pairingError(v)) throw new UserError("pairing: " + cc.pairingError(v), 'use "MF", "FF", "M", or [{"sex":"F"},{"type":"troll"}]', ex);
        if (k === "start" && !(s.beats || {})[v]) throw new UserError(`start '${v}' is not a beat of '${id}'`, `use one of: ${Object.keys(s.beats || {}).join(", ")}`, ex);
        if (k === "public" && typeof v !== "boolean") throw new UserError("public must be true or false", 'use "public": true for nearby witnesses', ex);
        if (k === "sets") sets(v, ex);
        if (k === "mute") actions(v, k, ex);
        if (k === "onClimax") onClimax(v, s.beats || {}, ex);
        if (k === "memory" || k === "memoryInterrupted") memoryText(v, k, Object.assign({}, ex, { set: { [k]: "{lydia} and {player} watched the stars from the roof of Breezehome." } }));
        if (k === "cast" && isObj(v)) for (const [r, c] of Object.entries(v)) {
          if (!cc.ROLE.test(r) || (cc.WHO.test(r) && r !== "player")) throw new UserError(`cast role '${r}' is not a name`, 'use a name like "lydia" (not partner or narrator)', ex);
          if (c != null && !isObj(c)) throw new UserError(`cast '${r}' must be { "id": "<plugin>|<6 hex>" } or {}`, "list_characters gives ids", ex);
        }
        s[k] = v; did.push(`set ${k}`);
      }
      for (const k of a.remove || []) { if (k === "beats" || k === "start") throw new UserError(`'${k}' can't be removed`, "a story needs start and beats", ex); if (s[k] !== undefined) { delete s[k]; did.push(`removed ${k}`); } }
      if (!did.length) throw new UserError("nothing to change", 'give "set": {...}, "remove": [...] or "delete": true', ex);
      return { changed: { [id]: s }, did, focus: [id] };
    });
  });

// a beat's undress / dress (view/js/clothes.js)
const CLOTHES = { anyOf: [{ type: "string" }, { type: "array", items: { anyOf: [{ type: "string" }, { type: "integer" }] } }, { type: "object" }],
  description: '"all", a list of parts (head, top, bottom, hands, feet, or a slot number 30-61), or per actor {"lydia": "all", "player": ["top"], "everyone": ["feet"]}' };
// the optional beat fields in one line each; guide {"topic": "features"} has the details and examples
const POSITIONS = { type: "array", items: { type: "string" }, description: "All cast roles in slot order from this beat onward. Include player except in watch stories." };
const BEAT_EXTRAS = 'Optional extras, only if the story wants them (each runs when the beat shows; a bare value for everyone or per actor {"lydia": ..., "player": ...}; guide {"topic": "features"} has examples):\n' +
  '- undress / dress: clothes off / back on: "all", ["top", "bottom"], or {"lydia": ["top"]}\n' +
  '- expression: a face (kiss, moan...); excitement: 0-100; climax: "hold", "allow" or "now"\n' +
  '- equip / unequip: an OStim object (strapon, light, book...); mute: true / false\n' +
  '- onClimax: {"<who>": "<beat>"} goes to that beat when they climax and cuts Back history; sequence: an OStim sequence id instead of a scene\n' +
  '- noBack: true makes this beat the earliest one Back can reach\n' +
  '- seat / focus (a seated watch, API 5): the seat scene, speed, climax "now", undress / dress; focus "main" (the actors, default) or "seat" (the player)';
const NO_BACK = { type: "boolean", description: "true: this beat becomes the earliest beat Back can reach" };
// a seated watch (API 5, docs/reference.md section 10): the seat thread's beat fields and the camera's focus
const SEAT_BEAT = { anyOf: [{ type: "string" }, { type: "object" }],
  description: 'a seated watch (setup.seat): the scene and actions of the seat from this beat on: {"scene": "<one-actor scene>" or {"M": "<id>", "F": "<id>"}, "speed": 1, "climax": "now", "undress": "all", "dress": "all"}; a string is short for {"scene": ...}. In the next story of a swap it is the actor who took the seat' };
const FOCUS = { type: "string", enum: ["main", "seat"], description: 'a seated watch: what the camera shows from this beat on: "main" (the scene of the actors, the default) or "seat" (the player on the seat)' };
// faces, excitement, climax, equip objects, moans, onClimax, sequence (view/js/actions.js, docs/reference.md 9d)
const ACT_EX = { expression: { lydia: "kiss" }, excitement: { lydia: 60 }, climax: { player: "hold" }, equip: { lydia: "strapon" }, unequip: { lydia: "strapon" }, mute: { lydia: true } };
const PER_ACTOR = (what) => ({ description: what + '; a bare value for everyone, or per actor {"lydia": ..., "player": ..., "everyone": ...}' });
const ACT_SCHEMA = {
  expression: PER_ACTOR('face: an OStim expression event: kiss, moan, spank, climax (mods add more), or "none"'),
  excitement: PER_ACTOR("OStim excitement 0-100 (Back restores it)"),
  climax: PER_ACTOR('"hold" (not yet), "allow" (again) or "now"'),
  equip: PER_ACTOR('an equip object type or a list: strapon, light, tongue, tail, book (mods add more)'),
  unequip: PER_ACTOR("the same, taken off"),
  mute: PER_ACTOR("true: no moans or talk; false: back on"),
  onClimax: { type: "object", description: '{"<who>": "<beat>"}: when that actor climaxes, go to that beat (who: player, partner, a cast role, everyone = anyone)' },
  sequence: { type: "string", description: "an OStim sequence id (SKSE/Plugins/OStim/sequences): plays when the beat shows; when it ends the story goes on. Not with scene or choices" },
};
function actions(v, field, ex) {
  const p = D.CheckCore().Actions.parse(field, v);
  if (p.errors.length) throw new UserError(`${field}: ${p.errors[0]}`, ACT_SCHEMA[field].description, Object.assign({}, ex, { set: { [field]: ACT_EX[field] } }));
  return v;
}
function onClimax(v, beats, ex) {
  const p = D.CheckCore().Actions.parseOnClimax(v);
  const e = p.errors[0] || (p.entries.find((x) => !beats[x.beat]) ? `beat '${p.entries.find((x) => !beats[x.beat]).beat}' does not exist` : "");
  if (e) throw new UserError(`onClimax: ${e}`, `${ACT_SCHEMA.onClimax.description}; beats: ${Object.keys(beats).join(", ")}`, Object.assign({}, ex, { set: { onClimax: { lydia: "<beat>" } } }));
  return v;
}
function sequenceId(v, ex) {
  if (typeof v !== "string" || !D.CheckCore().Actions.NAME.test(v)) throw new UserError("sequence must be an OStim sequence id", ACT_SCHEMA.sequence.description, Object.assign({}, ex, { set: { sequence: "OCR_FM_CaressHug" } }));
  return v;
}

function seatBeat(v, ex) {
  const cc = D.CheckCore(), sx = Object.assign({}, ex, { seat: { scene: { M: "OStimChair1PSittingM", F: "OStimChair1PSittingF" }, speed: 1 } });
  if (typeof v === "string") return v;
  if (!isObj(v)) throw new UserError("seat must be a scene id or an object", SEAT_BEAT.description, sx);
  for (const k of Object.keys(v)) if (!cc.SEAT_BEAT_KEYS.includes(k)) throw new UserError(`seat: '${k}' is not a seat field`, `fields: ${cc.SEAT_BEAT_KEYS.join(", ")}`, sx);
  if (v.climax != null && v.climax !== "now") throw new UserError('seat.climax must be "now"', "the player (or the actor on the seat) climaxes when the beat shows", sx);
  for (const k of ["undress", "dress"]) if (v[k] != null) clothes(v[k], "seat." + k, ex);
  return v;
}
function focusOf(v, ex) {
  if (v !== "main" && v !== "seat") throw new UserError('focus must be "main" or "seat"', FOCUS.description, Object.assign({}, ex, { focus: "seat" }));
  return v;
}

function clothes(v, field, ex) {
  const p = D.CheckCore().Clothes.parse(v);
  if (p.errors.length) throw new UserError(`${field}: ${p.errors[0]}`, CLOTHES.description, Object.assign({}, ex, { set: { [field]: { lydia: ["top", "bottom"] } } }));
  return v;
}

// ---------------------------------------------------------------- going somewhere (a chain to other furniture)

const MOVE = { type: "object", description: 'another place (when the user names one): this beat ends the story here and the same actors go on in a new story on that furniture ' +
  '(a chain, "then"; one OStim scene, OStim walks them there). {"furniture": "bed"} (or chair, bench, table, wall...). Optional: "story" (the new story\'s id, ' +
  'default "<story>-<furniture>"; a story that exists is linked, not made), "scene" (its first scene; default a calm one on that furniture), "lines" ' +
  '(its first lines), "title", "fallback" (a story that plays where they are when no such furniture is near)',
  properties: { furniture: { type: "string" }, story: { type: "string" }, scene: { type: "string" }, lines: LINES, title: TEXT, fallback: { type: "string" } } };
/** the furniture key a scene list groups by: a bed's sub-types count as "bed" */
const furnKey = (f) => { const cc = D.CheckCore(), x = String(f || "").toLowerCase(); return !x ? "none" : cc.furnitureChildOf(x, "bed") ? "bed" : x; };
/** the furniture kinds that scenes for these slots (in this order) are on: [{ furniture, scenes, first }], most first */
function furnitureFor(S, slots, except) {
  const cc = D.CheckCore(), n = {};
  for (const s of S.list) {
    if (s.destination || !s.furniture) continue;
    const sl = cc.sceneSlots(s);
    if (slots && !(sl.length === slots.length && sl.every((x, i) => cc.slotFits(slots[i], x)))) continue;
    const k = furnKey(s.furniture);
    if (k === except) continue;
    n[k] = (n[k] || 0) + 1;
  }
  return Object.entries(n).sort((x, y) => y[1] - x[1]).map(([k, c]) => ({ furniture: k, scenes: c, first: cc.furnitureScene(S.checkMap, k, slots, (id) => S.base.has(id)) || undefined }));
}
/** a beat `b` (beat id bid of story id) that moves on to other furniture: it ends the story, and its `then` leads to a
    story on that furniture (made here unless mv.story exists). -> { changed, did, next, newId } */
function moveTo(scripts, pack, S, id, bid, b, mv, ex) {
  const cc = D.CheckCore();
  const mex = Object.assign({}, ex, { move_to: { furniture: "bed" } });
  if (!isObj(mv)) throw new UserError('move_to must be {"furniture": "bed", ...}', MOVE.description, mex);
  const f = String(mv.furniture || "").trim().toLowerCase();
  const s = cc.effective(scripts, scripts[id]) || {};
  const here = s.setup && isObj(s.setup.furniture) && typeof s.setup.furniture.type === "string" ? s.setup.furniture.type.toLowerCase() : "";
  if (!f) throw new UserError("move_to needs a furniture", 'bed, chair, bench, table, wall... (find_scenes {"furniture": "<type>"} shows what there is)', mex);
  if (["none", "standing", "stand", "floor"].includes(f)) {
    throw new UserError("standing up is no move", here && cc.furnitureChildOf(here, "none")
      ? `on a ${here} standing scenes play in this same story: add_beat with a standing scene (find_scenes {"fits_story": {"pack": "${pack.rel}", "story": "${id}"}, "furniture": "none"})`
      : here ? `OStim can't leave a ${here} during a scene: end the story there, or let the next story start where they are ("then" without furniture)` : "the story plays standing already: add_beat with a standing scene", mex);
  }
  const kinds = new Set(S.list.filter((x) => x.furniture).map((x) => String(x.furniture).toLowerCase()));
  if (!kinds.has(f) && ![...kinds].some((k) => cc.furnitureChildOf(k, f))) throw new UserError(`no installed scene is on a '${f}'`, `use one of: ${[...new Set([...kinds].map(furnKey))].sort().join(", ")}`, mex);
  if (here && cc.furnitureChildOf(f, here)) throw new UserError(`the story plays on a ${here} already`, `use scenes for it in this story (find_scenes {"fits_story": {"pack": "${pack.rel}", "story": "${id}"}})`, mex);
  const main = scripts[id] && scripts[id].versionOf ? scripts[id].versionOf : id, did = [], changed = {};
  let nid = mv.story ? String(mv.story).trim() : "";
  if (nid && !STORY_ID.test(nid)) throw new UserError(`move_to.story '${nid}' is not a story id`, "lower-case letters, digits and -", mex);
  if (!nid) { nid = `${main}-${f}`; for (let n = 2; scripts[nid]; n++) nid = `${main}-${f}-${n}`; }
  if (nid === main || nid === id) throw new UserError("move_to.story is this story", "give the id of another story (or leave it out: a new one is made)", mex);
  let firstScene = scripts[nid] ? cc.startScene(cc.effective(scripts, scripts[nid]), S.checkMap) : null;
  if (scripts[nid]) did.push(`'${bid}' leads on to the story '${nid}' (it exists: not changed)`);
  else {
    const slots = cc.seatedSlots(scripts, scripts[id], S.checkMap);
    let scene = null;
    if (mv.scene) {
      scene = sceneId(S, mv.scene, "move_to.scene", mex);
      const sf = S.checkMap[scene] && S.checkMap[scene].furniture;
      if (!sf || !cc.furnitureChildOf(String(sf).toLowerCase(), f)) throw new UserError(`move_to.scene '${scene}' is ${sf ? "on a " + sf : "not on furniture"}, not on a ${f}`, `pick one with find_scenes {"furniture": "${f}", "pairing": ...}, or leave it out`, mex);
    } else {
      scene = cc.furnitureScene(S.checkMap, f, slots, (x) => S.base.has(x));
      if (!scene) throw new UserError(`no scene on a ${f} fits these actors (in their slot order)`, `find_scenes {"furniture": "${f}", "pairing": "${cc.pairingName(s.pairing)}"}; or another furniture`, mex);
      did.push(`the new story starts in ${scene} (picked: give move_to.scene to choose)`);
    }
    const tmp = Object.assign({}, scripts, { [nid]: { cast: s.cast } });
    const say = lines(tmp, nid, mv.lines, mex);
    if (!say.length) say.push({ who: "narrator", text: "TODO: write the first line there." });
    say.forEach(ReviewKey.assignId);
    changed[nid] = cc.chainStory(scripts, id, f, { scene, say, title: mv.title });
    firstScene = scene;
    did.push(`made the story '${nid}' on a ${f} (the same actors; trigger "quest": only this move starts it, never a Play button)`);
  }
  delete b.next; delete b.choices; delete b.prompt;
  b.end = true;
  b.then = { story: nid, furniture: f };
  if (mv.fallback) b.then.fallback = String(mv.fallback).trim();
  did.push(`'${bid}' ends this story and they move to a ${f}: '${nid}' goes on there` + (mv.fallback ? "" : ' (no such furniture near: the scene ends; "fallback" names a story for that)'));
  const vs = Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].versionOf === main);
  const next = `go on there: add_beat {"pack": "${pack.rel}", "story": "${nid}", "id": "<next>", "after": "${(changed[nid] || cc.effective(scripts, scripts[nid]) || {}).start || "start"}", ...} (next_scenes {"scene": "${firstScene || "<its scene>"}", "fits_story": {"pack": "${pack.rel}", "story": "${nid}"}})` +
    (vs.length ? `; the versions (${vs.join(", ")}) need the same move: add_beat {"story": "<version>", ..., "move_to": {"furniture": "${f}", "story": "${nid}"}} and a version of '${nid}' for their pairing (new_story {"version_of": "${nid}", ...})` : "");
  return { changed, did, next, newId: nid };
}

tool("add_beat", "Add a beat (a step: one OStim scene and its lines) to a story. With \"after\": the new beat comes right after that beat and takes over how it went on (its next or its end), so the story stays valid. Without next/end the new beat ends the story. " +
  "Pick the scene first: next_scenes {\"scene\": \"<the previous beat's scene>\"} lists OStim's smooth moves from it, find_scenes {\"fits_story\": {...}, \"text\": \"...\"} searches by what it shows.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "id": "talk", "after": "meet", "scene": "OStim2PStandingHoldingMF", "lines": [{"who": "player", "text": "Just thinking."}]}\n' +
  'Optional: "fallback" (a base OStim scene for an animation pack\'s scene), "next" (a beat id or ordered routes with requires), "end": true, "speed", "prompt", "sets", "hold". Leave out "scene" to keep the scene as it is (dialogue only). After a beat with choices, use set_choice instead.\n' +
  'Another place (when the user names one): "move_to": {"furniture": "bed"} makes this beat end the story with a move to a bed, and a new story there with the same actors (lines: "Take her to the bed"). Also chair, bench...\n' +
  BEAT_EXTRAS,
  { pack: P, story: STORY, id: { type: "string", description: 'new beat id, e.g. "talk"' }, after: { type: "string", description: "the beat it follows (it takes over that beat's next or end)" }, scene: SCENE,
    fallback: FALLBACK, lines: LINES, next: NEXT, end: { type: "boolean", description: "true: this beat ends the story" },
    positions: POSITIONS, speed: SPEED, prompt: TEXT, sets: SETS, hold: { type: "number", description: "dev tests only: seconds to wait after the last line" }, undress: CLOTHES, dress: CLOTHES, ...ACT_SCHEMA, noBack: NO_BACK, seat: SEAT_BEAT, focus: FOCUS, move_to: MOVE, allow_errors: ALLOW, dry_run: DRY },
  ["pack", "story", "id"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", id: "talk", after: "meet", scene: "OStim2PStandingHoldingMF", lines: [{ who: "player", text: "Just thinking." }] };
    const S = await D.scenes();
    return edit(a, ex, (scripts, pack) => {
      const id = storyOf(pack, a, ex), s = scripts[id], beats = s.beats = s.beats || {}, did = [];
      const bid = str(a, "id", ex, "the new beat id");
      if (!BEAT_ID.test(bid)) throw new UserError(`'${bid}' is not a beat id`, 'letters, digits, _ and -, e.g. "talk"', ex);
      if (beats[bid]) throw new UserError(`'${id}' already has a beat '${bid}'`, `pick another id, or change it with edit_beat {"beat": "${bid}"}`, ex);
      const b = {};
      if (a.scene) b.scene = sceneId(S, a.scene, "scene", ex);
      if (a.fallback != null) b.fallback = Array.isArray(a.fallback) ? a.fallback.map((x) => sceneId(S, x, "fallback", ex)) : sceneId(S, a.fallback, "fallback", ex);
      if (a.speed != null) b.speed = a.speed;
      b.say = lines(scripts, id, a.lines, ex).map(ReviewKey.assignId);
      if (a.prompt != null) b.prompt = a.prompt;
      if (a.sets != null) b.sets = sets(a.sets, ex);
      if (a.hold != null) b.hold = a.hold;
      if (a.noBack != null) {
        if (typeof a.noBack !== "boolean") throw new UserError("noBack must be true or false", NO_BACK.description, Object.assign({}, ex, { noBack: true }));
        b.noBack = a.noBack;
      }
      if (a.positions !== undefined) b.positions = a.positions;
      if (a.seat != null) b.seat = seatBeat(a.seat, ex);
      if (a.focus != null) b.focus = focusOf(a.focus, ex);
      if (a.undress != null) b.undress = clothes(a.undress, "undress", ex);
      if (a.dress != null) b.dress = clothes(a.dress, "dress", ex);
      for (const k of ["expression", "excitement", "climax", "equip", "unequip", "mute"]) if (a[k] != null) b[k] = actions(a[k], k, ex);
      if (a.onClimax != null) b.onClimax = onClimax(a.onClimax, Object.assign({ [bid]: b }, beats), ex);
      if (a.sequence != null) { if (a.scene != null) throw new UserError("give scene or sequence, not both", "the sequence moves the scene itself", ex); b.sequence = sequenceId(a.sequence, ex); }
      if (a.next != null && a.end) throw new UserError("give next or end, not both", 'drop one: "next": "<beat>" or "end": true', ex);
      if (a.move_to != null && a.next != null) throw new UserError("give next or move_to, not both", "a move ends this story here and goes on in the story on the new furniture", ex);
      if (a.move_to != null && a.after != null && isObj(beats[a.after]) && beats[a.after].next)
        throw new UserError(`'${a.after}' goes on to '${nextText(beats[a.after].next)}': a move after it would cut that off`, `add the move after the story's last beat, or as a choice: set_choice {"beat": "...", "text": "Take her to the bed", "next": "<new beat>", "move_to": {"furniture": "bed"}}`, ex);
      if (a.next != null) { checkNext(a.next, beats, ex, bid); b.next = a.next; }
      if (a.after != null) {
        const p = beats[a.after];
        if (!isObj(p)) throw new UserError(`after '${a.after}' is not a beat of '${id}'`, `use one of: ${Object.keys(beats).join(", ")}`, ex);
        if (p.choices) throw new UserError(`'${a.after}' ends in choices, so nothing comes "after" it`, `point a choice here: set_choice {"beat": "${a.after}", "text": "...", "next": "${bid}"} (add this beat first without "after", or let set_choice make it with "new_beat")`, ex);
        if (b.next == null && !a.end) { if (p.next) b.next = p.next; else b.end = true; }
        did.push(`'${a.after}' now goes on to '${bid}'` + (p.next ? ` (it went to '${nextText(p.next)}', which now follows '${bid}')` : p.end ? " (it ended the story; now this beat does)" : ""));
        // an end beat's SkyrimNet memory belongs to the ending: it moves with it
        if (p.memory !== undefined) {
          if (b.end) { b.memory = p.memory; did.push(`'${a.after}''s memory moved to '${bid}' with the ending`); }
          else did.push(`removed '${a.after}''s memory: it no longer ends the story (set one on the new end beat with edit_beat)`);
          delete p.memory;
        }
        delete p.end; delete p.choices; p.next = bid;
      } else {
        if (b.next == null) b.end = true;
        did.push(`nothing leads to '${bid}' yet: link it with set_choice {"next": "${bid}"} or edit_beat {"set": {"next": "${bid}"}}`);
      }
      if (a.end) b.end = true;
      beats[bid] = b;
      let mv = null;
      if (a.move_to != null) mv = moveTo(scripts, pack, S, id, bid, b, a.move_to, ex);
      if (!b.say.length) did.push(`'${bid}' has no lines: add_line {"beat": "${bid}"}`);
      const jn = a.after != null && b.scene ? jumpNote(S, pack, id, a.after, beats[a.after].scene, b.scene) : null;
      if (jn) did.push(jn);
      did.unshift(`added the beat '${bid}'`);
      const shows = [b.scene].concat(mv ? Object.values(mv.changed).map((x) => x.beats && x.beats[x.start] && x.beats[x.start].scene) : []);
      if (mv) return { changed: Object.assign({ [id]: s }, mv.changed), did: did.concat(mv.did), focus: [id].concat(Object.keys(mv.changed)), file: pack.owner[id], next: mv.next, beats: [bid], shows };
      const sc = b.scene || (a.after && beats[a.after] && beats[a.after].scene);
      const nx = !b.end ? null : afterSex(S, s, id, pack) || `another beat: ${sc ? `next_scenes {"scene": "${sc}", "fits_story": {"pack": "${pack.rel}", "story": "${id}"}}, then ` : ""}add_beat {"after": "${bid}", ...}; a branch: set_choice {"beat": "${bid}", ...}; when done: check {"pack": "${pack.rel}", "story": "${id}"}`;
      return { changed: { [id]: s }, did, focus: [id], next: nx, shows };
    });
  });

tool("edit_beat", "Change, rename or delete one beat.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "beat": "talk", "set": {"scene": "OStim2PStandingHugMF", "speed": 1}}\n' +
  'Fields for "set": scene, positions, fallback, speed, say (all lines), next, end, then, choices, prompt, sets, test, hold, undress, dress, expression, excitement, climax, equip, unequip, mute, onClimax, sequence, noBack, leave, memory, seat, focus. Setting next, end or choices drops the other two.\n' +
  'then (on an end beat): the same actors go on to another story, on other furniture: {"story": "mymod-by-the-fire", "furniture": "chair", "fallback": "mymod-standing-end"} (guide {"topic": "features"}, Furniture and chains).\n' +
  'leave: true on a watch story\'s end beat lets the NPCs carry on after the player leaves.\n' +
  'Swap places (a seated watch, API 5): {"end": true, "then": {"story": "<next story>", "swap": "<cast role>"}}: that actor takes the seat of the player and the player takes their place; the next story has "setup.seat.who": that role (new_story "swap_to" makes it).\n' +
  'memory (on an end beat): what SkyrimNet NPCs remember when the story ends here, instead of the story\'s memory, so each route reports its own outcome: {"memory": "{lydia} turned {player} down at the Bannered Mare."}\n' +
  '"remove": ["fallback"]. "rename": "new-id" (links follow). "delete": true (only when no beat links to it).\n' +
  BEAT_EXTRAS,
  { pack: P, story: STORY, beat: BEAT, set: { type: "object", properties: { positions: POSITIONS, noBack: NO_BACK, say: LINES }, description: 'beat fields to set, e.g. {"scene": "<id>", "undress": {"lydia": ["top"]}, "speed": 1} or {"end": true, "then": {"story": "<next story>", "furniture": "bed"}}' },
    remove: { type: "array", items: { type: "string" }, description: 'beat fields to remove, e.g. ["fallback"]' }, rename: { type: "string", description: "a new id for the beat (links follow)" }, delete: { type: "boolean", description: "delete the beat (only when no beat links to it)" }, allow_errors: ALLOW, dry_run: DRY },
  ["pack", "story", "beat"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", beat: "talk", set: { scene: "OStim2PStandingHugMF" } };
    const cc = D.CheckCore(), S = await D.scenes();
    return edit(a, ex, (scripts, pack) => {
      const id = storyOf(pack, a, ex), s = scripts[id], beats = s.beats || {}, did = [];
      const bid = str(a, "beat", ex);
      const b = beats[bid];
      if (!isObj(b)) throw new UserError(`'${id}' has no beat '${bid}'`, `beats: ${Object.keys(beats).join(", ")}`, ex);
      const climaxTo = (x) => isObj(x) && isObj(x.onClimax) && Object.values(x.onClimax).includes(bid);
      const refs = Object.entries(beats).filter(([k, x]) => k !== bid && isObj(x) && (cc.nextTargets(x.next).includes(bid) || climaxTo(x) || (Array.isArray(x.choices) && x.choices.some((c) => c && c.next === bid)))).map(([k]) => k)
        .concat(climaxTo(s) ? ["the story's onClimax"] : []);
      if (a.delete) {
        if (s.start === bid) throw new UserError(`'${bid}' is the start beat`, `set another start first: edit_story {"set": {"start": "<beat>"}}`, ex);
        if (refs.length) throw new UserError(`beats link to '${bid}': ${refs.join(", ")}`, "point them elsewhere first (edit_beat set next / set_choice), then delete", ex);
        delete beats[bid];
        return { changed: { [id]: s }, did: [`deleted the beat '${bid}'`], focus: [id] };
      }
      for (const [k, v] of Object.entries(a.set || {})) {
        if (!cc.BEAT_KEYS.includes(k)) throw new UserError(`'${k}' is not a beat field`, `fields: ${cc.BEAT_KEYS.join(", ")}` + (k === "lines" ? ' (lines are "say")' : ""), ex);
        let val = v;
        if (k === "scene") val = sceneId(S, v, "scene", ex);
        if (k === "fallback") val = Array.isArray(v) ? v.map((x) => sceneId(S, x, "fallback", ex)) : sceneId(S, v, "fallback", ex);
        if (k === "say") val = ReviewKey.reconcileLines(lines(scripts, id, v, ex), b.say, mainOf(pack),
          (i) => did.push(`line ${i} of '${bid}': uncertain replacement; review notes using the previous line ID need manual review`));
        if (k === "sets") sets(v, ex);
        if (k === "noBack" && typeof v !== "boolean") throw new UserError("noBack must be true or false", NO_BACK.description, Object.assign({}, ex, { set: { noBack: true } }));
        if (["expression", "excitement", "climax", "equip", "unequip", "mute"].includes(k)) actions(v, k, ex);
        if (k === "seat") seatBeat(v, ex);
        if (k === "focus") focusOf(v, ex);
        if (k === "onClimax") onClimax(v, beats, ex);
        if (k === "sequence") { sequenceId(v, ex); if (b.scene != null && !(a.remove || []).includes("scene")) did.push('note: the beat has a scene too; a sequence beat has none: "remove": ["scene"]'); }
        if (k === "next") { checkNext(v, beats, ex); delete b.end; delete b.choices; delete b.prompt; }
        if (k === "end") { if (v !== true) throw new UserError('end must be true', 'to stop ending here, set "next" or "choices" instead', ex); delete b.next; delete b.choices; delete b.prompt; }
        if (k === "next" || k === "choices") {
          delete b.then;
          if (b.memory !== undefined && a.set.memory === undefined) { delete b.memory; did.push("removed memory (only an end beat's memory is sent)"); }
        }
        if (k === "memory") {
          const mex = Object.assign({}, ex, { set: { memory: "{lydia} turned {player} down at the Bannered Mare." } });
          memoryText(v, "memory", mex);
          if (!b.end && a.set.end !== true) throw new UserError(`'${bid}' is not an end beat: only an end beat's memory is sent`, 'set it on the beat that ends the story, or on the story (edit_story {"set": {"memory": "..."}})', mex);
        }
        if (k === "then") {
          const tex = { story: "mymod-by-the-fire", furniture: "chair", fallback: "mymod-standing-end" };
          if (!isObj(v) || typeof v.story !== "string" || !v.story) throw new UserError('then needs {"story": "<story id>"}', "furniture (an OStim type: bed, chair, table...) and fallback (a story) are optional", Object.assign({}, ex, { set: { end: true, then: tex } }));
          if (!b.end && a.set.end !== true) throw new UserError(`'${bid}' is not an end beat: only a story's end leads on`, 'set "end": true with it', Object.assign({}, ex, { set: { end: true, then: tex } }));
          if (!scripts[v.story]) did.push(`note: '${v.story}' is not in this pack; it plays only when its pack is installed`);
          if (v.swap != null) {
            const sw = Object.assign({}, ex, { set: { end: true, then: { story: "mymod-watch-swap", swap: "farkas" } } });
            if (v.join != null || v.furniture != null) throw new UserError("then.swap goes with neither join nor furniture", 'use {"story": "<next story>", "swap": "<role>"}', sw);
            const es = cc.effective(scripts, s);
            if (!es.watch || !cc.playerSeat(es)) throw new UserError("only a watch story with a seat for the player can swap places", 'give the story a seat first: edit_story {"set": {"setup": {..., "seat": {"who": "player", "furniture": "chair", "scene": {"M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF"}}}}}', sw);
            if (!scripts[v.story]) did.push(`make the next story with new_story {"swap_to": {"from": "${id}", "role": "${v.swap}"}, "id": "${v.story}"}`);
          }
        }
        if (k === "choices") {
          if (!Array.isArray(v) || !v.length) throw new UserError("choices must be a non-empty list", '[{"text": "Hug her", "next": "hug"}]; or use set_choice for one choice', ex);
          v.forEach((c, i) => { if (!isObj(c) || !c.text || !c.next) throw new UserError(`choice ${i} needs text and next`, '{"text": "...", "next": "<beat>"}', ex); if (!beats[c.next]) throw new UserError(`choice ${i}: next '${c.next}' is not a beat`, "add it first, or use set_choice with new_beat", ex); sets(c.sets, ex); });
          delete b.next; delete b.end;
        }
        b[k] = val; did.push(`set ${k}`);
      }
      for (const k of a.remove || []) { if (b[k] !== undefined) { delete b[k]; did.push(`removed ${k}`); } }
      if (a.rename != null) {
        const nb = String(a.rename).trim();
        if (!BEAT_ID.test(nb) || beats[nb]) throw new UserError(`can't rename to '${nb}'`, beats[nb] ? "that beat exists" : "letters, digits, _ and -", ex);
        const nbeats = {};
        for (const [k, x] of Object.entries(beats)) {
          if (isObj(x)) { if (x.next === bid) x.next = nb; if (Array.isArray(x.next)) for (const n of x.next) if (n && n.beat === bid) n.beat = nb; (Array.isArray(x.choices) ? x.choices : []).forEach((c) => { if (c && c.next === bid) c.next = nb; }); }
          if (isObj(x) && isObj(x.onClimax)) for (const w of Object.keys(x.onClimax)) if (x.onClimax[w] === bid) x.onClimax[w] = nb;
          nbeats[k === bid ? nb : k] = x;
        }
        s.beats = nbeats;
        if (s.start === bid) s.start = nb;
        if (isObj(s.onClimax)) for (const w of Object.keys(s.onClimax)) if (s.onClimax[w] === bid) s.onClimax[w] = nb;
        did.push(`renamed '${bid}' to '${nb}'` + (refs.length ? ` (links from ${refs.join(", ")} follow)` : ""));
      }
      if (!did.length) throw new UserError("nothing to change", 'give "set", "remove", "rename" or "delete"', ex);
      // a new scene that OStim can't reach from any beat before it: a note (said once, for the first such beat)
      if (a.set && a.set.scene && b.scene) {
        const from = Object.entries(s.beats || {}).filter(([k, x]) => isObj(x) && x.scene && (cc.nextTargets(x.next).includes(a.rename || bid) || (Array.isArray(x.choices) && x.choices.some((c) => c && c.next === (a.rename || bid)))));
        const notes = from.map(([k, x]) => jumpNote(S, pack, id, k, x.scene, b.scene));
        if (from.length && notes.every(Boolean)) did.push(notes[0]);
      }
      const nx = a.set && (a.set.scene || a.set.end) ? afterSex(S, scripts[id], id, pack) : null;
      return { changed: { [id]: s }, did, focus: [id], shows: a.set && a.set.scene ? [b.scene] : [], next: nx || undefined };
    });
  });

tool("add_line", "Add dialogue to a beat, or replace / remove one line.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "beat": "talk", "who": "lydia", "text": "About what?", "emotion": "shy"}\n' +
  'Several at once: {"lines": [{"who": "player", "text": "..."}, "narrator: ..."]}. "at": 0 inserts at that index (default: at the end). "replace": 1 replaces line 1. "remove": 1 removes line 1.\n' +
  "who: player, partner, partner2, narrator, or a cast role. Placeholders: {player}, {partner}, {<role>}. One or two sentences per line. " +
  "emotion (optional) changes the speaker's portrait from this line on: happy, sad, angry, shy, surprised, aroused, pleasure, default (packs may add smug, laugh, flustered...). expression (optional): a face on the speaker in game when the line shows: kiss, moan, spank, climax, none (mods add more). No exact match for an ask (a smirk): the closest one (smug), and say it in the line. Lines that match what the scene shows read best (scene_info has its description).",
  { pack: P, story: STORY, beat: BEAT, who: { type: "string", description: "player, partner, partner2, narrator, or a cast role" }, text: TEXT,
    emotion: { type: "string", description: "happy, sad, angry, shy, surprised or default (optional)" },
    emotions: { type: "object", additionalProperties: { type: "string" }, description: 'Portrait emotions by actor key, e.g. {"partner":"happy"}. The speaker’s emotion takes precedence.' },
    expression: { type: "string", description: "the speaker's face in game when the line shows: kiss, moan, spank, climax (mods add more)" }, requires: REQUIRES, lines: LINES,
    at: { type: "integer", description: "insert at this index (default: at the end)" }, replace: { type: "integer", description: "replace the line with this index" }, remove: { type: "integer", description: "remove the line with this index" }, allow_errors: ALLOW, dry_run: DRY },
  ["pack", "story", "beat"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", beat: "talk", who: "lydia", text: "About what?" };
    return edit(a, ex, (scripts, pack) => {
      const id = storyOf(pack, a, ex), s = scripts[id], bid = str(a, "beat", ex), b = (s.beats || {})[bid];
      if (!isObj(b)) throw new UserError(`'${id}' has no beat '${bid}'`, `beats: ${Object.keys(s.beats || {}).join(", ")}`, ex);
      const say = b.say = Array.isArray(b.say) ? b.say : [];
      const inRange = (i, k) => { if (!Number.isInteger(i) || i < 0 || i >= say.length) throw new UserError(`${k} ${i} is not a line of '${bid}' (it has ${say.length}: 0 to ${say.length - 1})`, "read_story shows the lines with their numbers", ex); };
      if (a.remove != null) { inRange(a.remove, "remove"); say.splice(a.remove, 1); return { changed: { [id]: s }, did: [`removed line ${a.remove} of '${bid}'`], focus: [id] }; }
      const add = a.lines != null ? lines(scripts, id, a.lines, ex) : [line(scripts, id, { who: a.who, text: a.text, emotion: a.emotion, emotions: a.emotions, expression: a.expression, requires: a.requires }, 0, ex)];
      if (a.replace != null) {
        inRange(a.replace, "replace");
        if (add[0] && add[0].id === undefined && say[a.replace]?.id) add[0].id = say[a.replace].id;
        say.splice(a.replace, 1, ...add.map(ReviewKey.assignId));
        return { changed: { [id]: s }, did: [`replaced line ${a.replace} of '${bid}'`], focus: [id] };
      }
      const at = a.at == null ? say.length : Math.max(0, Math.min(say.length, a.at));
      say.splice(at, 0, ...add.map(ReviewKey.assignId));
      return { changed: { [id]: s }, did: [`added ${add.length} line${add.length > 1 ? "s" : ""} to '${bid}' at ${at}`], focus: [id] };
    });
  });

tool("set_choice", "Add, change or remove a choice on a beat (the beat then ends in choices instead of next / end): a branch. When \"next\" names a beat that doesn't exist, it is made (an ending beat), from \"new_beat\" if given. Branches may join again later (both go on to the same beat) or end differently.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "beat": "talk", "text": "Hug her", "next": "hug", "new_beat": {"scene": "OStim2PStandingHugMF", "lines": [{"who": "player", "text": "About this."}]}}\n' +
  '"index": 1 changes choice 1; "remove": 1 removes it (the beat ends when no choice is left). "prompt" sets the question over the choices. "sets": {"mymod.hugged": 1} sets a flag when picked.\n' +
  'Keep the choice text to a few words ("Kiss her", "Take her to the bed"); the lines carry the detail. Another place (when the user names one): "move_to": {"furniture": "bed"} with a new beat makes that beat move them to a bed and go on in a new story there.',
  { pack: P, story: STORY, beat: BEAT, text: TEXT, next: { type: "string", description: "the beat the choice goes to (made when missing)" }, sets: SETS, requires: { anyOf: [REQUIRES, { type: "null" }], description: "pass null to clear an existing condition" },
    index: { type: "integer", description: "change the choice with this index" }, remove: { type: "integer", description: "remove the choice with this index" }, prompt: TEXT,
    new_beat: { type: "object", description: '{ "scene", "fallback", "lines", "next" } for a beat made for "next"' }, move_to: MOVE, allow_errors: ALLOW, dry_run: DRY },
  ["pack", "story", "beat"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", beat: "talk", text: "Hug her", next: "hug", new_beat: { scene: "OStim2PStandingHugMF", lines: [{ who: "player", text: "About this." }] } };
    const S = await D.scenes();
    return edit(a, ex, (scripts, pack) => {
      const id = storyOf(pack, a, ex), s = scripts[id], beats = s.beats || {}, bid = str(a, "beat", ex), b = beats[bid], did = [], res = {};
      if (!isObj(b)) throw new UserError(`'${id}' has no beat '${bid}'`, `beats: ${Object.keys(beats).join(", ")}`, ex);
      const ch = Array.isArray(b.choices) ? b.choices : [];
      if (a.prompt != null) { b.prompt = a.prompt; did.push("set the prompt"); }
      if (a.remove != null) {
        if (!(a.remove >= 0 && a.remove < ch.length)) throw new UserError(`'${bid}' has no choice ${a.remove} (it has ${ch.length})`, "read_story shows the choices", ex);
        ch.splice(a.remove, 1); did.push(`removed choice ${a.remove}`);
        if (!ch.length) { delete b.choices; delete b.prompt; delete b.test; b.end = true; did.push(`'${bid}' has no choices left, so it now ends the story`); }
        return { changed: { [id]: s }, did, focus: [id] };
      }
      if (a.text == null && a.next == null && a.requires === undefined && a.sets === undefined) { if (did.length) return { changed: { [id]: s }, did, focus: [id] }; need(a, "text", ex); }
      const cur = a.index != null ? ch[a.index] : null;
      if (a.index != null && !cur) throw new UserError(`'${bid}' has no choice ${a.index} (it has ${ch.length})`, "leave index out to add a choice", ex);
      const c = cur ? Object.assign({}, cur) : {};
      if (a.text != null) c.text = a.text; else if (!cur) need(a, "text", ex, "the choice text (a few words)");
      if (a.next != null) c.next = String(a.next).trim(); else if (!cur) need(a, "next", ex, "the beat the choice goes to");
      if (a.sets != null) c.sets = sets(a.sets, ex);
      if (a.requires === null) delete c.requires;
      else if (a.requires !== undefined) c.requires = a.requires;
      if (!BEAT_ID.test(c.next)) throw new UserError(`next '${c.next}' is not a beat id`, "letters, digits, _ and -", ex);
      if (!beats[c.next]) {
        const nb = a.new_beat || {};
        if (!isObj(nb)) throw new UserError("new_beat must be an object", '{"scene": "...", "lines": [...]}', ex);
        for (const k of Object.keys(nb)) if (!["scene", "fallback", "lines", "next"].includes(k))
          throw new UserError(`new_beat has no field '${k}'`, `new_beat takes scene, fallback, lines and next` + (k === "say" ? ' (lines are "lines" here)' : `; set ${k} afterwards with edit_beat {"beat": "${a.next}", "set": {"${k}": ...}}`), ex);
        const x = {};
        if (nb.scene) x.scene = sceneId(S, nb.scene, "new_beat.scene", ex);
        if (nb.fallback) x.fallback = Array.isArray(nb.fallback) ? nb.fallback.map((y) => sceneId(S, y, "new_beat.fallback", ex)) : sceneId(S, nb.fallback, "new_beat.fallback", ex);
        x.say = lines(scripts, id, nb.lines, ex).map(ReviewKey.assignId);
        if (nb.next != null) { if (a.move_to != null) throw new UserError("give new_beat.next or move_to, not both", "a move ends the story in that beat", ex); checkNext(nb.next, beats, ex, c.next); x.next = nb.next; } else x.end = true;
        beats[c.next] = x;
        if (a.move_to != null) res.move = moveTo(scripts, pack, S, id, c.next, x, a.move_to, ex);
        did.push(`made the beat '${c.next}' (${x.end ? "ends the story" : "goes on to " + nextText(x.next)})` + (x.say.length ? "" : `: add its lines with add_line {"beat": "${c.next}"}`));
        if (x.end) res.next = `continue this branch: add_beat {"after": "${c.next}", ...}; or add another choice: set_choice {"beat": "${bid}", ...}`;
      } else if (a.new_beat) did.push(`'${c.next}' exists, so new_beat was not used`);
      if (a.move_to != null && !res.move) {
        const t = beats[c.next];
        if (!isObj(t) || !t.end) throw new UserError(`'${c.next}' exists and ${isObj(t) && t.next ? "goes on to '" + nextText(t.next) + "'" : "does not end the story"}: only an end beat moves on`, `give the choice a new beat ("next": "<new id>") for the move`, ex);
        res.move = moveTo(scripts, pack, S, id, c.next, t, a.move_to, ex);
      }
      if (b.next || b.end) did.push(`'${bid}' now ends in choices (it had ${b.next ? "next '" + nextText(b.next) + "'" : "end"})`);
      delete b.next; delete b.end;
      if (cur) ch[a.index] = c; else ch.push(c);
      b.choices = ch;
      did.unshift(cur ? `changed choice ${a.index} of '${bid}'` : `added choice ${ch.length - 1} to '${bid}': "${short(txt(c.text), 40)}" -> ${c.next}`);
      const long = txt(c.text, mainOf(pack)).trim().length;
      if (long > D.CheckCore().CHOICE_MAX) did.push(`note: the choice text is ${long} characters; a few words read best ("Take her to the bed"), the lines carry the detail`);
      const shows = [beats[c.next] && a.new_beat && a.new_beat.scene ? beats[c.next].scene : null].concat(res.move ? Object.values(res.move.changed).map((x) => x.beats && x.beats[x.start] && x.beats[x.start].scene) : []);
      if (res.move) return { changed: Object.assign({ [id]: s }, res.move.changed), did: did.concat(res.move.did), focus: [id].concat(Object.keys(res.move.changed)), file: pack.owner[id], next: res.move.next, shows };
      return { changed: { [id]: s }, did, focus: [id], next: res.next, shows };
    });
  });

tool("write_story", "Write whole scripts at once (a story and its versions as JSON). Checked first: refused with the errors and their fixes when any is invalid; nothing is half-written (each file is replaced in one step, other scripts in the file keep their text). Prefer the small edit tools; use this to paste a finished story.\n" +
  'Example: {"pack": "my-stories", "scripts": {"mymod-short": {"title": "A short talk", "pairing": "MF", "start": "a", "beats": {"a": {"scene": "OStim2PStandingApartMF", "say": [{"who": "partner", "text": "Hello, {player}."}], "end": true}}}}}\n' +
  "A script id that exists is replaced in its own file; a new one goes into \"file\" (default \"<first id>.json\"). guide {\"topic\": \"example\"} shows a full story.",
  { pack: P, scripts: { type: "object", description: '{ "<story id>": script, ... }' }, file: { type: "string", description: 'the file for new scripts (default "<first id>.json")' }, dry_run: DRY, pack_name: { type: "string", description: "display name of a new pack" }, author: { type: "string", description: "the author of a new pack" }, language: LANGUAGE },
  ["pack", "scripts"],
  async (a) => {
    const ex = { pack: "my-stories", scripts: { "mymod-short": { title: "A short talk", pairing: "MF", start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hello, {player}." }], end: true } } } } };
    let sc = a.scripts;
    if (typeof sc === "string") { try { sc = JSON.parse(sc); } catch (e) { throw new UserError("scripts is a string that is not JSON: " + e.message, "send the scripts as a JSON object", ex); } }
    if (!isObj(sc) || !Object.keys(sc).length) throw new UserError('scripts must be { "<story id>": script }', "wrap the script in an object keyed by its id", ex);
    if (isObj(sc) && ("beats" in sc || "start" in sc)) throw new UserError("scripts looks like one script, not { id: script }", 'wrap it: {"scripts": {"mymod-story": {...}}}', ex);
    for (const [id, s] of Object.entries(sc)) {
      if (!STORY_ID.test(id)) throw new UserError(`'${id}' is not a story id`, "lower-case letters, digits and -", ex);
      if (!isObj(s)) throw new UserError(`'${id}' is not an object`, "a script is { title, start, beats }", ex);
    }
    a.allow_errors = false;
    return edit(a, ex, (scripts, pack) => {
      const changed = clone(sc), did = [`wrote ${Object.keys(sc).join(", ")}`];
      for (const [id, script] of Object.entries(changed)) {
        for (const [bid, beat] of Object.entries(script.beats || {})) {
          ReviewKey.reconcileLines(beat?.say, scripts[id]?.beats?.[bid]?.say, mainOf(pack),
            (i) => did.push(`line ${i} of '${id}' beat '${bid}': uncertain replacement; review notes using the previous line ID need manual review`));
        }
      }
      return { changed, file: a.file || Object.keys(sc)[0] + ".json", did, focus: Object.keys(sc) };
    }, { create: true, whole: true });
  });

return { furnitureFor, furnKey };
});
