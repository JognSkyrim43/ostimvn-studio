/* What a story does in game beside its lines, in short words: clothes, undressing scenes, faces, excitement, climax,
   equip objects, moans, sequences, onClimax and `then` (docs/reference.md sections 9c, 9d; docs/api.md section 5).
   Shared by Play mode (js/play/play.js shows them under the scene) and the MCP tools (would_play and preview_quest
   walk a story with "choices" and report them). Browser: window.OsvEffects; node: require.

   words(beat, opts) -> ["Ysolda: takes off top, hands", "Face: kiss", "Excitement: Ysolda 40, Player 30", ...]
   storyWords(script, opts) -> the story's own (mute, onClimax)
   lineWords(line, opts) -> a line's face ("Face (Ysolda): kiss") or ""
   walk(script, opts) -> the beats a player passes with the given choices, each with its words and the flags it sets.
   opts: nameOf(who) -> a display name (player, partner, a cast role, everyone); sceneOf(id) -> scene info
   ({ name, destination }) for undressing (transition) scenes; text(t) -> a text's words. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../../../vendor/ostimvn-core/overlay/js/clothes.js"), require("../../../vendor/ostimvn-core/overlay/js/actions.js"));
  else root.OsvEffects = factory(root.OsvClothes, root.OsvActions);
})(typeof self !== "undefined" ? self : this, function (Clothes, Actions) {
  "use strict";
  const EVERYONE = "everyone";
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const defName = (who) => (who === EVERYONE ? "everyone" : who === "player" ? "Player" : cap(who));
  const nameFn = (opts) => (who) => (who === EVERYONE ? "everyone" : (opts && opts.nameOf && opts.nameOf(who)) || defName(who));
  const textFn = (opts) => (t) => (opts && opts.text ? opts.text(t) : typeof t === "string" ? t : isObj(t) ? t.en || Object.values(t)[0] || "" : "");
  const article = (w) => (/^[aeiou]/i.test(w) ? "an " : "a ") + w;
  const list = (xs) => xs.join(", ");

  /** one beat's undress / dress */
  function clothes(field, v, name) {
    if (v == null || !Clothes) return [];
    const p = Clothes.parse(v);
    if (p.errors.length) return [];
    const raw = isObj(v) ? v : { [EVERYONE]: v };
    return Object.keys(raw).map((who) => {
      const all = raw[who] === "all" || raw[who] === true, parts = all ? "" : list([].concat(raw[who]).map(String));
      const n = who === EVERYONE ? "Everyone" : name(who);
      if (field === "undress") return all ? `${n}: undresses` : `${n}: takes off ${parts}`;
      return all ? `${n}: dresses again` : `${n}: puts ${parts} back on`;
    });
  }
  /** one actions field (js/actions.js) in words */
  function action(field, v, name) {
    if (v == null || !Actions) return [];
    const p = Actions.parse(field, v);
    if (p.errors.length || !p.entries.length) return [];
    const all = (e) => e.who === EVERYONE;
    switch (field) {
      case "expression":
        return p.entries.map((e) => (all(e) ? "Face: " : `Face (${name(e.who)}): `) + (e.value === "none" ? "OStim's own again" : e.value));
      case "excitement":
        return ["Excitement: " + p.entries.map((e) => `${name(e.who)} ${e.value}`).join(", ")];
      case "climax":
        return p.entries.map((e) => {
          const n = all(e) ? "everyone" : name(e.who);
          return e.value === "hold" ? `Climax held for ${n}` : e.value === "allow" ? `Climax allowed again for ${n}` : `${cap(n)} ${all(e) ? "climax" : "climaxes"} now`;
        });
      case "equip":
        return p.entries.map((e) => (all(e) ? "Equips " : `${name(e.who)} equips `) + list(e.value.map(article)));
      case "unequip":
        return p.entries.map((e) => (all(e) ? "Unequips " : `${name(e.who)} unequips `) + list(e.value.map((x) => "the " + x)));
      case "mute":
        return p.entries.map((e) => (e.value ? "Moans muted" : "Moans back on") + (all(e) ? "" : ` (${name(e.who)})`));
    }
    return [];
  }
  function onClimax(v, name, suffix) {
    if (v == null || !Actions) return [];
    const p = Actions.parseOnClimax(v);
    return p.errors.length ? [] : p.entries.map((e) => `When ${e.who === EVERYONE ? "anyone" : name(e.who)} climaxes: goes to ${e.beat}${suffix || ""}`);
  }
  function thenWords(t) {
    if (!isObj(t) || !t.story) return [];
    return [(t.furniture ? `Moves to ${article(t.furniture)} (story ${t.story})` : `Goes on to the story ${t.story} here`) + (t.fallback ? `; else ${t.fallback}` : "")];
  }

  /** a beat's effects in words, in the order the game does them */
  function words(beat, opts) {
    if (!isObj(beat)) return [];
    const name = nameFn(opts), out = [];
    const sc = beat.scene && opts && opts.sceneOf ? opts.sceneOf(beat.scene) : null;
    if (sc && sc.destination) {
      const d = opts.sceneOf(sc.destination);
      out.push(`Undressing scene: plays once, then ${(d && d.name) || sc.destination}`);
    }
    out.push(...clothes("dress", beat.dress, name), ...clothes("undress", beat.undress, name));
    ["mute", "unequip", "equip", "excitement"].forEach((f) => out.push(...action(f, beat[f], name)));
    const climax = action("climax", beat.climax, name);
    out.push(...climax.filter((w) => !/ now$/.test(w)));
    out.push(...action("expression", beat.expression, name));
    out.push(...climax.filter((w) => / now$/.test(w)));
    out.push(...onClimax(beat.onClimax, name));
    if (beat.sequence) out.push(`Plays the sequence ${beat.sequence} (continues by itself)`);
    if (beat.noBack === true) out.push("Back stops here");
    if (beat.end) out.push(...thenWords(beat.then));
    return out;
  }
  /** the story's own: moans for the whole story, onClimax on every beat */
  function storyWords(script, opts) {
    if (!isObj(script)) return [];
    const name = nameFn(opts);
    return [...action("mute", script.mute, name).map((w) => w + " (whole story)"), ...onClimax(script.onClimax, name, " (any scene step)")];
  }
  /** a line's face, when the line shows */
  function lineWords(line, opts) {
    if (!isObj(line) || typeof line.expression !== "string" || !line.expression || !line.who || line.who === "narrator") return "";
    return `Face (${nameFn(opts)(line.who)}): ${line.expression === "none" ? "OStim's own again" : line.expression.toLowerCase()}`;
  }
  /** does the story use a climax field or onClimax anywhere? (Play mode shows the Climax buttons) */
  function usesClimax(script) {
    if (!isObj(script)) return false;
    if (script.onClimax != null) return true;
    return Object.values(script.beats || {}).some((b) => isObj(b) && (b.onClimax != null || b.climax != null));
  }

  /** who (a role, player, partner) an onClimax / climax entry covers */
  function covers(entryWho, who) { return entryWho === EVERYONE || entryWho === who; }

  /** walk a story as a player would: from its start (or opts.start), taking opts.choices in order at each beat with
      choices. An item is a choice: its authored index (starting at 0), its text, or the beat it goes to; or a climax:
      { "climax": "<who>" } (that person climaxes at the beat the walk is on: the beat's onClimax, then the story's,
      unless the story holds their climax; "at": "<beat>" waits for that beat). With no item left at a choice, the walk takes the first available choice and says so.
      -> { steps: [{ beat, scene, effects, faces, sets, choice, climax, note }], path, ended, then, flags, notes } */
  function walk(script, opts) {
    opts = opts || {};
    const name = nameFn(opts), text = textFn(opts), beats = (script && script.beats) || {};
    const items = (opts.choices || []).slice(), steps = [], path = [], notes = [], flags = {};
    const held = {};   // who -> true while the story holds their climax
    const apply = (sets, into) => {
      if (!isObj(sets)) return;
      for (const [k, v] of Object.entries(sets)) {
        const m = typeof v === "string" && /^([+-])(\d+(?:\.\d+)?)$/.exec(v);
        const base = k in flags ? flags[k] : opts.flags && k in opts.flags ? +opts.flags[k] || 0 : 0;
        flags[k] = m ? (+base || 0) + (m[1] === "-" ? -1 : 1) * +m[2] : v;
        into[k] = flags[k];
      }
    };
    const story = storyWords(script, opts);
    let id = opts.start && beats[opts.start] ? opts.start : script && script.start, ended = false, then = null, guard = 0;
    const seen = {};
    while (id && guard++ < 300) {
      const b = beats[id];
      if (!isObj(b)) { notes.push(`no beat '${id}': the story stops here`); break; }
      seen[id] = (seen[id] || 0) + 1;
      if (seen[id] > 3 && !b.choices) { notes.push(`'${id}' comes round again and again (a loop with no choice): the walk stops`); break; }
      path.push(id);
      const step = { beat: id };
      const passes = (x) => x && (x.requires === undefined || (opts.requires && opts.requires(x.requires, { ...opts.flags, ...flags })));
      if (b.scene) step.scene = b.scene;
      const set = {}; apply(b.sets, set);
      const lines = (b.say || []).filter(passes);
      const eff = (steps.length ? [] : story).concat(words(b, opts));
      if (eff.length) step.effects = eff;
      const faces = lines.map((l) => lineWords(l, opts)).filter(Boolean);
      if (faces.length) step.faces = faces;
      // the story holds or allows a climax
      if (Actions && b.climax != null) Actions.parse("climax", b.climax).entries.forEach((e) => { if (e.value === "hold") held[e.who] = true; else if (e.value === "allow") { if (e.who === EVERYONE) Object.keys(held).forEach((k) => delete held[k]); else delete held[e.who]; } });
      step.lines = lines.map((l) => ({ who: l.who, text: text(l.text) }));
      steps.push(step);
      // climaxes at this beat: the beat's climax "now" (forced, as OStim's Climax), then the items for it (items
      // first in the list, or naming this beat in "at")
      let jumped = "";
      const now = Actions && b.climax != null ? Actions.parse("climax", b.climax).entries.filter((e) => e.value === "now").map((e) => ({ climax: e.who, forced: true })) : [];
      items.unshift(...now);
      while (items.length && isObj(items[0]) && items[0].climax != null && (items[0].forced || items[0].at == null || items[0].at === id)) {
        const it = items.shift(), who = String(it.climax);
        const isHeld = !it.forced && !!(held[who] || held[EVERYONE]);
        if (isHeld) { (step.climax = step.climax || []).push(`${name(who)}: climax held (the story holds it): nothing happens`); continue; }
        const maps = [b.onClimax, script.onClimax].filter((m) => m != null);
        let target = "";
        for (const m of maps) {
          const p = Actions ? Actions.parseOnClimax(m) : { entries: [] };
          const hit = p.entries.find((e) => e.who !== EVERYONE && e.who === who) || p.entries.find((e) => e.who === EVERYONE);
          if (hit) { target = hit.beat; break; }
        }
        (step.climax = step.climax || []).push(target && target !== id ? `${name(who)} climaxes: goes to ${target}` : `${name(who)} climaxes: the story goes on as before`);
        if (target && target !== id) { jumped = target; break; }
      }
      if (Object.keys(set).length) step.sets = set;
      if (jumped) { id = jumped; continue; }
      if (b.sequence) step.note = `the sequence ${b.sequence} plays; the story goes on when it ends`;
      if (Array.isArray(b.choices) && b.choices.length) {
        const authored = b.choices.map((choice, index) => ({ choice, index })).filter((c) => isObj(c.choice));
        const available = authored.filter((c) => passes(c.choice));
        let picked = available[0], how = "";
        const ci = items.findIndex((x) => !isObj(x));   // a climax waiting for a later beat ("at") stays in the list
        if (ci >= 0) {
          const want = items.splice(ci, 1)[0];
          const word = String(want).trim().toLowerCase();
          const match = (choices) => typeof want === "number" ? choices.find((c) => c.index === want) :
            choices.find((c) => text(c.choice.text).trim().toLowerCase() === word) ||
            choices.find((c) => c.choice.next === want) ||
            choices.find((c) => text(c.choice.text).toLowerCase().includes(word));
          picked = match(available);
          if (!picked) {
            const hidden = match(authored);
            const reason = hidden ? `choice ${hidden.index} "${text(hidden.choice.text)}" is hidden because its requirements fail` : `no choice ${JSON.stringify(want)}`;
            const uses = available.map(({ choice, index }) => `${index} "${text(choice.text)}" (-> ${choice.next})`).join(", ");
            const err = new Error(`'${id}': ${reason}. Available choices: ${uses || "none"}`);
            err.code = "choice"; throw err;
          }
        } else if (picked) {
          how = " (the first available: no choice was given for this beat)";
          notes.push(`took the first choice available at '${id}': pass "choices" to pick another`);
        }
        if (!picked) { notes.push(`'${id}': no choice requirements passed`); break; }
        const { choice: c, index } = picked;
        step.choice = `${index} "${text(c.text)}" -> ${c.next}${how}`;
        const cs = {}; apply(c.sets, cs);
        if (Object.keys(cs).length) step.sets = Object.assign(step.sets || {}, cs);
        id = c.next;
        continue;
      }
      if (b.end) {
        ended = true;
        const ss = {}; apply(script.sets, ss);
        if (Object.keys(ss).length) step.sets = Object.assign(step.sets || {}, ss);
        if (isObj(b.then) && b.then.story) then = Object.assign({}, b.then);
        break;
      }
      if (!b.next) { notes.push(`'${id}' has no next, no choices and no end: in game the story is stuck there`); break; }
      if (Array.isArray(b.next)) {
        const route = b.next.find(passes);
        if (!route) { notes.push(`'${id}': no next requirement passed`); break; }
        id = route.beat;
      } else id = b.next;
    }
    if (items.length) notes.push(`not used: ${JSON.stringify(items)} (the walk never reached a beat for them)`);
    return { steps, path, ended, then, flags, notes };
  }

  return { words, storyWords, lineWords, usesClimax, covers, walk };
});
