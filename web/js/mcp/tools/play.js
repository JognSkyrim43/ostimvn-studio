// The Studio MCP tools: would_play (and the story walk the quest tools use).
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["play"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, UserError, isObj, txt, mainOf, j, packDir, storyOf, lines, sets, P, STORY, CHOICES, tool, character } = ctx;

const REASONS = {
  cast: 'the cast doesn\'t fit the actors: give the right character, mark the role "optional": true, or drop its id',
  actors: "wrong number of actors: add a version for this many actors (new_story with version_of), or change the actors",
  sexes: "no version fits these actors: add a version for them (new_story {\"version_of\": ..., \"pairing\": ...})",
  invalid: "the script is broken (pairing or versionOf): run check",
  scenes: "a scene is not installed or doesn't fit the pairing: run check and find_scenes with fits_story",
  test: "a dev test script (trigger \"test\"): only OSVTest / OSVCall start it; use trigger \"manual\" or \"quest\"",
  flags: "a requires.flags condition fails: pass the flags this story needs in \"flags\"",
  hour: "the hour is outside requires.hour: pass \"hour\"",
};
/** a story walked as a player plays it, with their choices (js/play/effects.js): each beat, what it does in game
    beside its lines (clothes, faces, excitement, climax, objects, moans, sequence, then), the choice taken and the
    flags set. choices: [0, "Kiss her", "beat-id", {"climax": "lydia"}]. Throws a UserError for a choice the beat lacks */
async function walkStory(pack, id, choices, flags, ex, context = {}) {
  const E = D.Effects(), s0 = pack.scripts[id];
  if (!E || !isObj(s0)) return undefined;
  if (choices != null && !Array.isArray(choices)) throw new UserError('"choices" must be a list', '"choices": [0, "Kiss her", {"climax": "lydia"}]', ex);
  for (const [i, c] of (choices || []).entries()) {
    if (!(typeof c === "number" && Number.isInteger(c) && c >= 0) && !(typeof c === "string" && c) && !(isObj(c) && typeof c.climax === "string" && c.climax))
      throw new UserError(`choices[${i}] ${JSON.stringify(c)} is not a choice`, 'a zero-based authored choice index, its text, the beat it goes to, or {"climax": "<who>"}', ex);
  }
  const s = Object.assign({}, D.CheckCore().effective(pack.scripts, s0), { beats: s0.beats });
  const S = await D.scenes(), M = mainOf(pack);
  let r;
  try {
    const W = D.WouldPlay(), roles = context.roles || Object.fromEntries(Object.keys(s.cast || {}).map((role) => [role, true]));
    r = E.walk(s, { requires: (rq, values) => W.requirementsPass(rq, roles, values, context), choices: choices || [], flags: flags || {}, text: (t) => txt(t, M), sceneOf: (x) => D.sceneOf(S, x) });
  } catch (e) {
    if (e && e.code === "choice") throw new UserError(e.message, "pass an available choice by its authored index, text or destination beat", ex);
    throw e;
  }
  return { story: id, path: r.path.join(" -> "), ended: r.ended, then: r.then || undefined,
    steps: r.steps.map((x) => ({ beat: x.beat, lines: x.lines, effects: x.effects, faces: x.faces, climax: x.climax, choice: x.choice, sets: x.sets, note: x.note })),
    flags_set: Object.keys(r.flags).length ? r.flags : undefined, notes: r.notes.length ? r.notes : undefined };
}

tool("would_play", "Would a story play for these actors? The same checks the game runs (and the Studio's Play mode): the cast, the version picked for the actors, scenes, flags, hour. Game state the tool can't see (quests, followers, items...) passes unless \"fail\" names it.\n" +
  'The reply\'s plays / version / reason / detail are one route\'s verdict, named in "route" (the first route that plays, else the one that got furthest). "routes" has every route; with versions, each route lists every version and its first failing check.\n' +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "player_sex": "M", "actors": [{"name": "Lydia", "sex": "F"}]}\n' +
  'To use the summoned cast of a quest start, pass "quest" and "start" with its "story" and omit "actors".\n' +
  'actors: the others in the scene (not the player): {"name"} or {"id"}, "sex" "M"/"F" (taken from the character list when left out), "type" for creatures ("troll"). Optional: "flags" {"mymod.trust": 2}, "hour" 0-23, "busy": true, "fail": ["quest|MyMod.esp|000D62"] (keys listed in the reply\'s toggles).\n' +
  '"choices": [1, "Kiss her", {"climax": "lydia"}] plays the story through with those choices (zero-based authored index from read_story, the text, or the beat it goes to; {"climax": who} = that actor climaxes at the beat reached, following onClimax unless the story holds it): the reply\'s "walk" lists each beat, what it does in game (clothes, faces, excitement, climax, objects, moans, sequence, then), the choice taken and the flags set. "walk": true walks with the first available choices.',
  { pack: P, story: STORY, quest: { type: "string" }, start: { type: "string" }, actors: { type: "array", items: { type: "object" }, description: 'the others in the scene: [{"name": "Lydia", "sex": "F"}] or [{"type": "troll"}]' }, player_sex: { type: "string", enum: ["M", "F"] }, player_type: { type: "string", description: "the player's actor type (default npc, a human)" },
    flags: { type: "object", description: 'flags as they would be, e.g. {"mymod.trust": 2}' }, hour: { type: "number", description: "game hour 0-23 (default 12)" }, busy: { type: "boolean" }, fail: { type: "array", items: { type: "string" }, description: "game checks to fail (keys from the reply's toggles)" },
    choices: CHOICES, walk: { type: "boolean", description: "walk the story (with the first choices, or \"choices\") and list what each beat does in game" } },
  ["pack", "story"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", player_sex: "M", actors: [{ name: "Lydia", sex: "F" }] };
    const S = await D.scenes(), W = D.WouldPlay();
    const dir = await packDir(a, ex), pack = await D.loadPack(dir), id = storyOf(pack, a, ex);
    const preview = a.quest != null || a.start != null;
    if (preview && (!a.quest || !a.start || a.actors != null))
      throw new UserError("pass quest and start together without actors", '{"quest":"lantern","start":"summon-and-watch"}', ex);
    const cast = preview && await ctx.quest.summonPreview(dir, pack, a.quest, a.start, id, a, S, ex);
    if (cast && !cast.id) return { text: j({ plays: false, reason: cast.why, detail: "No version can start with this quest’s summoned cast. Check the actor bases, pairing and scenes." }) };
    const actors = cast ? cast.actors.filter((x) => !x.player) : [];
    for (const [i, x] of (a.actors || []).entries()) {
      if (!isObj(x)) throw new UserError(`actor ${i} must be an object`, '{"name": "Lydia", "sex": "F"}', ex);
      let c = { id: x.id || "", name: x.name || "" };
      if (x.name || x.id) { try { const f = await character(String(x.id || x.name), ex); c = { id: f.id, name: f.name || x.name, female: f.female }; } catch (e) { if (!x.id && !x.sex) throw e; } }
      const sex = x.sex ? String(x.sex).toUpperCase() : c.female === true ? "F" : c.female === false ? "M" : "";
      if (sex && !["M", "F"].includes(sex)) throw new UserError(`actor ${i}: sex '${x.sex}' is not M or F`, 'use "M" or "F"', ex);
      actors.push({ role: x.role || "", name: c.name, id: c.id, sex, type: x.type ? String(x.type).toLowerCase() : "npc" });
    }
    const pass = {};
    for (const k of a.fail || []) pass[k] = false;
    const game = { hour: a.hour == null ? 12 : a.hour, busy: !!a.busy, pass };
    W.game = game;
    const r = W.check({ scripts: pack.scripts, pack: pack.meta, storyId: id, actors, playerSex: a.player_sex || "M", playerType: (a.player_type || "npc").toLowerCase(), flags: a.flags || {},
      onlyVersion: cast?.id, scenes: S.checkMap, spelled: D.actorTypes(), known: (x) => !!D.sceneOf(S, x), sceneNote: () => "is not installed" });
    const vlist = (x) => (x.versions && x.versions.length > 1 ? x.versions.map((v) => ({ version: v.id, plays: !v.why, reason: v.why || undefined, detail: v.detail || undefined })) : undefined);
    // the top-level verdict is one route's: "route" names it (the same text as that route's "how")
    const out = { plays: r.ok, version: r.version || undefined, route: r.routeLabel || r.route || undefined, reason: r.reason || undefined, detail: r.detail || undefined, fix: r.ok ? undefined : REASONS[r.reason] || (/^no-/.test(r.reason) ? `no ${r.reason.slice(3)} near: the story needs that furniture` : undefined),
      actors: actors.map((x) => `${x.name || x.id || "someone"} (${x.type !== "npc" ? x.type + " " : ""}${x.sex || "any sex"})`),
      routes: r.routes.filter((x) => x.on).map((x) => ({ how: x.label, plays: x.ok, reason: x.reason || undefined, detail: x.detail || undefined, version: x.version || undefined, versions: vlist(x) })),
      missing_animations: r.missingAnimations, toggles: r.toggles };
    // "Snap to nearby bed if free": where it plays depends on a free bed in game, so both outcomes
    const cc = D.CheckCore(), ve = pack.scripts[r.version || id] ? cc.effective(pack.scripts, pack.scripts[r.version || id]) : null, vf = ve?.setup?.furniture;
    if (cc.isBedSnap(vf)) {
      const radius = typeof vf.radius === "number" ? vf.radius : 1500, open = cc.startScene(ve, S.checkMap), d = open ? S.checkMap[open] : null, p = cc.bedPosture(d);
      out.placement = { snap_to_bed: true, radius,
        free_bed: `starts on the nearest free bed or bedroll within ${radius} units on the same floor; OStim places ${open || "the opening"} on the mattress` + (p === "upright" ? " (a standing actor stands on the mattress)" : ""),
        no_bed: p === "furniture" ? `${open} needs a ${d.furniture}: on the floor the story starts in an OStim intro scene instead, and beats on a bed can't play` : `the same opening${open ? " (" + open + ")" : ""} plays on the floor where they stand`,
        in_game: "OStimVN.log has one line per start: 'furniture bed, radius ...: on <bed type> <ref>' or 'on the floor: no free bed ...'" };
    }
    // a seated watch (API 5): the player's seat depends on a free chair or bench in game, so both outcomes
    const seat = ve && ve.watch ? cc.playerSeat(ve) : null;
    if (seat) {
      const sex = a.player_sex || "M", furn = cc.seatFurniture(seat), sc = cc.seatSceneFor(seat.scene, sex);
      out.seat = furn === "none" ? { furniture: "none", plays: "the player watches standing (no seat)" } : {
        furniture: furn === "bench" ? "bench" : "chair, else a bench",
        radius: typeof seat.radius === "number" ? seat.radius : 1500,
        scene: sc || undefined,
        free_seat: `the player sits in ${sc || "(no seat scene for this sex)"} and the story opens on the actors (focus "main"); beats with "focus": "seat" show the player`,
        no_seat: seat.summon === true ? "a chair is conjured near the actors and the player sits on it (it fades when the seat ends)" : seat.required ? "the story ends with a message (required)" : "the player stays standing and the story plays as a plain watch (seat and focus beats are skipped)",
        in_game: "a chair or bench is game state: fail [\"seat\"] checks the no-seat outcome" };
      if (pass.seat === false) out.seat.now = seat.summon === true ? "no free seat: a chair is conjured" : seat.required ? "no free seat: the story ends" : "no free seat: the player stands";
    }
    // the ends that swap places: would the next story take the actors with the player in the leaver's place?
    const sv = pack.scripts[r.version || id], swaps = seat && sv && isObj(sv.beats) ? Object.entries(sv.beats).filter(([, b]) => isObj(b) && b.end && isObj(b.then) && b.then.swap) : [];
    if (swaps.length) {
      const watchSlots = cc.pairingSlots(ve.pairing) || cc.sceneSlots(cc.firstScene(ve, S.checkMap)?.[1]);
      out.swap = swaps.map(([bid, b]) => {
        const role = b.then.swap, who = r.roles && r.roles[role], target = b.then.story;
        const leaverSex = who && who.sex ? who.sex : "";
        const row = { beat: bid, swap: role, leaver: who ? `${who.name || who.id || role} (${leaverSex || "any sex"})` : role, story: target };
        if (!pack.scripts[target]) return Object.assign(row, { plays: undefined, detail: "not in this pack: checked in game" });
        const main = pack.scripts[target].versionOf || target;
        const ids = [main].concat(Object.keys(pack.scripts).filter((k) => isObj(pack.scripts[k]) && pack.scripts[k].versionOf === main));
        const fits = (ps) => {
          const cands = cc.swapActors(watchSlots, leaverSex, ps);
          for (const v of ids) {
            const e = cc.effective(pack.scripts, pack.scripts[v]);
            if (!e || e.watch) continue;
            const next = cc.pairingSlots(e.pairing) || cc.sceneSlots(cc.firstScene(e, S.checkMap)?.[1]);
            if (cands.some((x) => !next.length || cc.fitsAnyOrder(x, next))) return v;
          }
          return null;
        };
        const sex = a.player_sex || "M", v = fits(sex), other = fits(sex === "M" ? "F" : "M");
        const t = cc.effective(pack.scripts, pack.scripts[v || main]), ts = cc.seatOf(t) || {};
        return Object.assign(row, { plays: !!v, version: v || undefined,
          detail: v ? `${role} takes the player's seat (${cc.seatSceneFor(ts.scene, leaverSex || "F") || "no seat scene: they stand aside"}); the player takes ${role}'s place in the scene` : `no version of '${target}' is for a ${sex === "M" ? "male" : "female"} player in ${role}'s place: the swap is refused and the beat stays`,
          other_sex: other ? `a ${sex === "M" ? "female" : "male"} player: plays (${other})` : `a ${sex === "M" ? "female" : "male"} player: refused (add a version for that pairing)` });
      });
    }
    if (r.ok) out.next_step =`it plays. Other actors: would_play again with them, or a version (new_story {"version_of": "${id}", "pairing": ...}). Ideas for a last pass: guide {"topic": "checklist"}`;
    // the story's ends that lead on (beat.then): would the next story (and its fallback) play for the same actors?
    const vs = pack.scripts[r.version || id], ends = vs && isObj(vs.beats) ? Object.entries(vs.beats).filter(([, b]) => isObj(b) && b.end && isObj(b.then) && b.then.story && !b.then.swap) : [];
    if (ends.length) {
      const next = (sid) => {
        if (!pack.scripts[sid]) return { story: sid, plays: undefined, detail: "not in this pack: checked in game" };
        const x = W.check({ scripts: pack.scripts, storyId: sid, actors, playerSex: a.player_sex || "M", playerType: (a.player_type || "npc").toLowerCase(), flags: a.flags || {},
          scenes: S.checkMap, spelled: D.actorTypes(), known: (y) => !!D.sceneOf(S, y), sceneNote: () => "is not installed" });
        return { story: sid, plays: x.ok, version: x.version || undefined, reason: x.reason || undefined, detail: x.detail || undefined };
      };
      out.then = ends.map(([bid, b]) => Object.assign({ beat: bid, furniture: b.then.furniture || "the next story's own" }, next(b.then.story),
        b.then.fallback ? { fallback: next(b.then.fallback) } : {}));
    }
    if (a.choices != null || a.walk) out.walk = await walkStory(pack, r.version || id, a.choices, a.flags, ex, { game, roles: r.roles });
    return { text: j(out, null, 1) };
  });

return { walkStory };
});
