/* The script checker's scene side (part of CheckCore, check-core.js): how a story reads (scene levels, OStim's own
   moves between scenes, near-repeated lines and the story hints check() gives), the scene asset warnings (prop
   plugins, mesh providers, body equipment) and the furniture rules (OStim's furniture types, a chain to other
   furniture). Warnings only: the format rules (errors) stay in check-core.js. check-core.js calls the factory with
   the helpers it shares (scene lookup, pairings, slots) and re-exports everything, so callers keep using CheckCore. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.OsvCheckScenes = factory;
})(typeof self !== "undefined" ? self : this, function (core) {
  "use strict";
  const { Actions, findScene, dataOf, pairingSlots, pairingName, sceneSlots, slotFits, beatScenes, effective, groups, fits } = core;

  // ---- how a story reads (storyHints in check: warnings only)
  const CHOICE_MAX = 60, LINE_MAX = 240;
  // a memory for SkyrimNet (docs/reference.md "Memory for SkyrimNet"): the DLL sends at most this many characters
  const MEMORY_MAX = 400;
  // words that start a sentence without naming anyone: a memory made only of these and pronouns names no one
  const MEMORY_NOT_NAMES = new Set(("he she they it his her hers their them him we you i its after then later that this there " +
    "the a an at in on by when while before as and but so once").split(" "));
  // how far a scene goes, from its OStim action types: 0 apart or talking, 1 holding, 2 kissing or touching,
  // 3 foreplay, 4 sex. An action type no list knows (a mod's) does not count; a scene with only such: unknown (null)
  const LEVEL_WORDS = ["apart or talking", "holding", "kissing or touching", "foreplay", "sex"];
  const ACT_SEX = new Set(["vaginalsex", "analsex", "vaginaltailsex", "analtailsex", "tribbing", "vaginaltoying", "analtoying", "vaginalfisting", "analfisting",
    "cumonbutt", "cumonchest", "cumonvulva", "facial", "sex", "cumonbelly", "ejaculation_on_face", "ejaculation_on_chest", "internalclimax"]);
  // (base OStim's names, then the ones animation packs use: lickingvagina, deepthroat, rubbingclitoris, ...)
  const ACT_FOREPLAY = new Set(["blowjob", "deepthroating", "handjob", "boobjob", "buttjob", "footjob", "thighjob", "tailjob", "penilelicking", "testicularlicking",
    "vulvaleating", "vulvallicking", "vulvalrubbing", "vaginalfingering", "analfingering", "anallicking", "rimjob", "lickingnipple", "suckingnipple",
    "femalemasturbation", "malemasturbation", "grindingfoot", "grindingobject", "grindingpenis", "grindingthigh", "gropingtesticles", "rubbingpenisagainstface",
    "oraltoying", "breastslapping", "lickingvagina", "deepthroat", "cunnilingus", "anilingus", "rubbingclitoris", "lickingpenis", "lickingtesticles",
    "lickingnipples", "suckingnipples"]);
  const ACT_TOUCH = /^(kissing\w*|frenchkissing|groping\w*|cuddling|cuddle|spooning|massag\w*|breastslid\w*|breastsmothering|boobsmothering|buttsmothering|vampirebit\w*|pullinghair|pullingtail|oralfingering|spanking|lickingear|teasing)$/;
  const ACT_CLOSE = /^(hold\w*|hug|hugging|stroking\w*|pattinghead|choking|leglock\w*|mounting|tickling\w*)$/;
  const ACT_NONE = /^(default|dancing|reading|bathing|washing|spectating|sleeping\w*|\w*breathing|tongueout|undress\w*)$/;
  /** a scene's level 0-4 (LEVEL_WORDS), or null when its actions are not known */
  function sceneLevel(d) {
    if (!d || !Array.isArray(d.actions)) return null;
    let lv = 0, known = !d.actions.length;
    for (const a of d.actions) {
      const t = String(typeof a === "string" ? a : (a && a.type) || "").toLowerCase().replace(/^3pp_/, "");
      const l = ACT_SEX.has(t) ? 4 : ACT_FOREPLAY.has(t) ? 3 : ACT_TOUCH.test(t) ? 2 : ACT_CLOSE.test(t) ? 1 : ACT_NONE.test(t) ? 0 : -1;
      if (l >= 0) { known = true; if (l > lv) lv = l; }
    }
    return known ? lv : null;
  }
  const navsOf = (d) => ((d && d.navigations) || []).map((n) => (typeof n === "string" ? n : n && n.destination)).filter((n) => typeof n === "string" && n);
  /** OStim moves from a scene to another by itself (directly, or through a transition that leads there), either way */
  function moveBetween(sceneData, a, b) {
    const one = (x, y) => navsOf(dataOf(sceneData, x)).some((n) => {
      if (n.toLowerCase() === y.toLowerCase()) return true;
      const t = dataOf(sceneData, n);
      return !!(t && typeof t.destination === "string" && t.destination.toLowerCase() === y.toLowerCase());
    });
    return one(a, b) || one(b, a);
  }
  /** OStim's shortest way from scene a to scene b (its own moves, transitions followed), up to `max` moves: the ids
      after a, ending in b; null when there is none that short */
  function scenePath(sceneData, a, b, max) {
    const A = findScene(sceneData, a), Bk = findScene(sceneData, b);
    if (!A || !Bk) return null;
    const goal = Bk[0].toLowerCase(), prev = new Map([[A[0].toLowerCase(), null]]);
    let front = [A[0]];
    for (let depth = 0; depth < (max || 4) && front.length; depth++) {
      const next = [];
      for (const x of front) for (let n of navsOf(dataOf(sceneData, x))) {
        const t = findScene(sceneData, n);
        if (!t) continue;
        n = t[0];
        if (t[1].destination && findScene(sceneData, t[1].destination)) n = findScene(sceneData, t[1].destination)[0];
        if (prev.has(n.toLowerCase())) continue;
        prev.set(n.toLowerCase(), x);
        if (n.toLowerCase() === goal) {
          const out = [n];
          for (let p = x; p && p.toLowerCase() !== A[0].toLowerCase(); p = prev.get(p.toLowerCase())) out.unshift(p);
          return out;
        }
        next.push(n);
      }
      front = next;
    }
    return null;
  }
  // two lines of a beat that share most of their words (a model repeating itself): [i, j, shared words] or null
  const STOP = new Set(("the and you your yours her hers his she him with that this for are was were but not then only when what have has had into out from " +
    "its they them their there will would can just one more over all who how why our ours too very").split(" "));
  function nearRepeat(texts) {
    const sets = texts.map((t) => new Set((String(t).toLowerCase().match(/[\p{L}']+/gu) || []).filter((w) => w.length >= 3 && !STOP.has(w))));
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
      const a = sets[i], b = sets[j], small = Math.min(a.size, b.size);
      if (small < 4) continue;
      const both = [...a].filter((w) => b.has(w));
      if ((both.length >= 4 && both.length / small >= 0.3) || (both.length >= 3 && both.length / small >= 0.6)) return [i, j, both.slice(0, 5)];
    }
    return null;
  }

  /** check()'s story hints: how the story reads (warnings only, never errors; each has an easy way out): long choices and lines, near
      repeats in a beat, a big jump between two scenes, an intimate scene step told by the narrator alone */
  function storyHints(c, W, s, beats, edges) {
    const { sceneData, all, cur, warn, plain } = c;   // check()'s scene data, scripts, position and warn
    for (const [bid, b] of Object.entries(beats)) {
      if (!b || typeof b !== "object") continue;
      cur.beatId = bid;
      const B = `${W} beat '${bid}'`;
      if (Array.isArray(b.choices)) b.choices.forEach((c, i) => {
        const t = plain(c && c.text).trim();
        if (t.length > CHOICE_MAX) warn(`${B} choice ${i}`, `choice text is ${t.length} characters: keep choices to a few words ("Kiss her", "Take her to the bed"); put the detail in the lines`);
      });
      const say = Array.isArray(b.say) ? b.say : [];
      say.forEach((l, i) => { const t = plain(l && l.text); if (t.length > LINE_MAX) warn(`${B} line ${i}`, `line is ${t.length} characters: the text box reads best with one or two sentences; split it into two lines`); });
      const dup = nearRepeat(say.map((l) => plain(l && l.text)));
      if (dup) warn(B, `lines ${dup[0]} and ${dup[1]} say nearly the same thing (${dup[2].join(", ")}): cut one, or let the second move things on`);
    }
    cur.beatId = "";
    // three or more actors, two or more of one sex: a player of that sex may get any of those slots unless
    // setup.positions (or setup.dominant) names the player, and lines that give the player one place read wrong
    const psl = pairingSlots(s.pairing), pst = s.setup || {};
    const pinned = ["positions", "dominant"].some((k) => Array.isArray(pst[k]) && pst[k].includes("player"));
    if (psl && psl.length >= 3 && !pinned && s.watch !== true) {
      const sx = ["F", "M"].find((x) => psl.filter((y) => y.type === "npc" && y.sex === x).length >= 2);
      if (sx) warn(W + " setup", `${pairingName(s.pairing)}: a ${sx === "F" ? "female" : "male"} player fits ${psl.filter((y) => y.type === "npc" && y.sex === sx).length} slots, and nothing says which one, so OStim may put the player in any of them. ` +
        "Open Cast positions and Lead on the scene step and move the player to the preferred slot.");
    }
    if (!sceneData) return;
    // the scene each beat shows: its own, else the one it was reached in (a beat without a scene keeps it)
    const at = {}, todo = [s.start];
    at[s.start] = beats[s.start] && beats[s.start].scene;
    const seenB = new Set([s.start]);
    while (todo.length) {
      const a = todo.shift();
      for (const n of edges[a] || []) {
        if (seenB.has(n)) continue;
        seenB.add(n); todo.push(n);
        at[n] = (beats[n] && beats[n].scene) || at[a];
      }
    }
    // an intimate scene step told only by the narrator
    for (const [bid, b] of Object.entries(beats)) {
      if (!b || typeof b !== "object" || !at[bid]) continue;
      const say = Array.isArray(b.say) ? b.say : [];
      const lv = sceneLevel(dataOf(sceneData, at[bid]));
      if (lv != null && lv >= 3 && say.length && say.every((l) => l && (l.who || "narrator") === "narrator")) {
        cur.beatId = bid;
        warn(`${W} beat '${bid}'`, `only narrator lines in an intimate scene step (${LEVEL_WORDS[lv]}): a line or two from the actors in it, and a face (expression) or excitement, make it more vivid`);
      }
    }
    // a strap-on put on over a scene where nothing goes in: the toy is only in the text
    const PEN = /^(vaginalsex|analsex|vaginaltoying|analtoying|oraltoying|blowjob|deepthroat\w*|sex)$/;
    for (const [bid, b] of Object.entries(beats)) {
      if (!b || typeof b !== "object" || !b.equip || typeof b.equip !== "object") continue;
      if (!Object.values(b.equip).some((v) => (Array.isArray(v) ? v : [v]).some((x) => String(x).toLowerCase() === "strapon"))) continue;
      const d = at[bid] && dataOf(sceneData, at[bid]);
      if (!d || !Array.isArray(d.actions) || !d.actions.length) continue;
      const pen = d.actions.some((a) => PEN.test(String(typeof a === "string" ? a : (a && a.type) || "").toLowerCase().replace(/^3pp_/, "")));
      if (!pen) { cur.beatId = bid; warn(`${W} beat '${bid}' equip`, `the strap-on goes on over scene '${at[bid]}', where nothing goes in (${LEVEL_WORDS[sceneLevel(d)] || "no sex"}): play a scene whose OStim actions use it (vaginalsex, analsex, or an oral action on the wearer), or the object is only in the lines`); }
    }
    // a big jump: from a scene with little contact straight into foreplay or sex, with no OStim move between them
    const said = new Set(), bigInto = new Set();
    for (const [a, list] of Object.entries(edges)) for (const n of list) {
      const from = at[a], to = beats[n] && beats[n].scene;
      if (!from || !to || from === to || said.has(from + ">" + to)) continue;
      const da = dataOf(sceneData, from), db = dataOf(sceneData, to);
      if (!da || !db || da.destination || db.destination) continue;   // a transition (undressing) is a step between
      const la = sceneLevel(da), lb = sceneLevel(db);
      if (la == null || lb == null || lb < 3 || lb - la < 2 || moveBetween(sceneData, from, to)) continue;
      said.add(from + ">" + to); bigInto.add(n);
      cur.beatId = n;
      warn(`${W} beat '${n}'`, `a big step: scene '${to}' (${LEVEL_WORDS[lb]}) comes right after '${from}' (${LEVEL_WORDS[la]}) in beat '${a}', with nothing between. ` +
        "A beat between (closer, kissing, undressing, foreplay) makes it smoother; keep it if the jump is wanted");
    }
    const lvAt = (bid) => (at[bid] ? sceneLevel(dataOf(sceneData, at[bid])) : null);
    // another story leads into this one ("then"), or this one leads on: the build-up or more of the night is there
    const chainedIn = Object.values(all).some((x) => x && typeof x === "object" && x.beats && typeof x.beats === "object" &&
      Object.values(x.beats).some((b) => b && b.then && typeof b.then === "object" && b.then.story === cur.scriptId));
    const leadsOn = Object.values(beats).some((b) => b && b.then);
    const autoStart = s.trigger === "scene" || s.trigger === "test";
    // an intimate story with nothing before its first sex step (no kiss, touching, undressing or foreplay): a hint
    if (!chainedIn && !autoStart) {
      const isSex = (k) => (lvAt(k) || 0) >= 4;
      const warm = (k) => { const b = beats[k] || {}, d = at[k] && dataOf(sceneData, at[k]); return (lvAt(k) || 0) >= 2 || !!(d && d.destination) || (b.undress != null && b.undress !== false); };
      const seen = new Set([s.start]), q = [s.start];
      let firstSex = null, warmed = false;
      while (q.length) {
        const k = q.shift();
        if (isSex(k)) { if (!firstSex) firstSex = k; continue; }
        if (warm(k)) warmed = true;
        for (const n of edges[k] || []) if (!seen.has(n)) { seen.add(n); q.push(n); }
      }
      if (firstSex && !warmed && !bigInto.has(firstSex)) {
        cur.beatId = firstSex;
        warn(`${W} beat '${firstSex}'`, `no build-up before the first sex step '${firstSex}': a beat or two before it (a kiss, touching, undressing, then foreplay such as hands or oral) makes a fuller night. Keep it if the user wants it sudden`);
      }
    }
    // an effect before the choice that should decide it: clothes off before "stay dressed", sex before "only foreplay"
    for (const [bid, b] of Object.entries(beats)) {
      if (!b || !Array.isArray(b.choices)) continue;
      const lv = lvAt(bid), off = b.undress != null && b.undress !== false && b.undress !== "" && !(Array.isArray(b.undress) && !b.undress.length);
      for (const c of b.choices) {
        const t = c && beats[c.next], ct = plain(c && c.text);
        if (!t || !ct) continue;
        const lt = lvAt(c.next);
        const dressed = off && (/\b(stay|keep|remain)\w*\b.*\b(dressed|clothes on|clothed)\b|\bclothes on\b/i.test(ct));
        const less = lv != null && lv >= 4 && ((lt != null && lt < lv) || /\b(foreplay|just kiss\w*|only kiss\w*|slow down|not yet|wait)\b/i.test(ct));
        if (!dressed && !less) continue;
        cur.beatId = bid;
        warn(`${W} beat '${bid}'`, `${dressed ? "undresses" : `plays ${LEVEL_WORDS[lv]}`} before its choices, but choice "${ct.length > 40 ? ct.slice(0, 39) + "…" : ct}" leads to '${c.next}' with less: ` +
          `put the ${dressed ? "undress" : "scene"} on the branch beats instead, so the choice decides it`);
        break;
      }
    }
    // climax "allow" with no "hold" anywhere in the story: OStim allows climax anyway, so it does nothing
    if (Actions) {
      const vals = (b) => (b && b.climax != null ? Actions.parse("climax", b.climax).entries.map((e) => e.value) : []);
      const hold = Object.values(beats).some((b) => vals(b).includes("hold"));
      const allow = Object.keys(beats).find((k) => vals(beats[k]).includes("allow"));
      if (allow && !hold && !s.watch) { cur.beatId = allow; warn(`${W} beat '${allow}' climax`, `"allow" with no "hold" on an earlier beat does nothing (OStim allows climax by default): hold it earlier ("climax": {"player": "hold"}), or drop it`); }
      // the release on a beat with no sex in its scene (a kiss, sitting, the afterglow): "now" there comes after the
      // sex has stopped; "allow" there, in a story with sex but none after this beat, the same (a story with no sex
      // at all, a quiet night lying together, is left alone)
      const later = (from) => { const seen = new Set([from]), q = [from]; while (q.length) for (const n of edges[q.shift()] || []) if (!seen.has(n)) { seen.add(n); q.push(n); if ((lvAt(n) || 0) >= 3) return true; } return false; };
      const anySex = Object.keys(beats).some((k) => (lvAt(k) || 0) >= 3);
      for (const k of Object.keys(beats)) {
        const v = vals(beats[k]), lv = lvAt(k);
        if (lv == null || lv >= 3) continue;
        const now = v.includes("now"), allow = !now && anySex && v.includes("allow") && !later(k);
        if (!now && !allow) continue;
        cur.beatId = k;
        warn(`${W} beat '${k}' climax`, `"${now ? "now" : "allow"}" on a beat whose scene '${at[k]}' has no sex (${LEVEL_WORDS[lv]}): the climax comes after the sex has stopped. ` +
          `Release on the sex beat (move the climax and the finishing line there), or use onClimax on the sex beat to go to this beat as the afterglow`);
      }
      // the sex is one scene step at the very end: no climax, no afterglow
      const sex = Object.keys(beats).filter((k) => at[k] && (lvAt(k) || 0) >= 4);
      const climaxes = s.onClimax != null || Object.values(beats).some((b) => b && (b.onClimax != null || vals(b).length));
      if (sex.length === 1 && beats[sex[0]].end && !beats[sex[0]].then && !climaxes) {
        cur.beatId = sex[0];
        warn(`${W} beat '${sex[0]}'`, "the sex is a single scene step that ends the story: a few steps (another position, a climax, an afterglow where they talk) read better, e.g. \"climax\": \"hold\" here and an onClimax beat after. Keep it short if the story wants that");
      } else if (sex.length && new Set(sex.map((k) => at[k])).size === 1 && !leadsOn && !chainedIn && !autoStart) {
        cur.beatId = sex[0];
        warn(`${W} beat '${sex[0]}'`, `only one sex position ('${at[sex[0]]}'): two or more, linked with OStim's own moves (next_scenes), make a fuller night. Keep one if the user wants it short`);
      }
      // an ending right after the climax with no afterglow talk: the story ends on the climax beat, or the beat after
      // it has no line from the actors in it (a climax that leads on through onClimax is left alone)
      const climaxTo = (k) => [s.onClimax].concat(Object.values(beats).map((b) => b && b.onClimax)).some((v) => v != null && Actions.parseOnClimax(v).entries.some((e) => e.beat === k));
      const talks = (k) => (beats[k].say || []).some((l) => l && (l.who || "narrator") !== "narrator");
      const releases = (k) => vals(beats[k]).some((x) => x === "now" || x === "allow");
      for (const k of Object.keys(beats)) {
        const b = beats[k];
        if (!b || b.end !== true || b.then || lvAt(k) == null) continue;
        const onSex = lvAt(k) >= 3 && releases(k) && b.onClimax == null && s.onClimax == null;
        const after = lvAt(k) < 3 && !talks(k) && (climaxTo(k) || Object.keys(edges).some((p) => (edges[p] || []).includes(k) && (lvAt(p) || 0) >= 3 && releases(p)));
        if (!onSex && !after) continue;
        cur.beatId = k;
        warn(`${W} beat '${k}'`, onSex ? `the story ends on the climax ('${k}'): an afterglow beat after it (cuddling, lying together) where they talk reads better in a visual novel. Keep it if the user wants it to end there`
          : `the afterglow '${k}' after the climax has no line from the actors in it: a line or two of talk (what they say after) reads better. Keep it if the user wants it quiet`);
      }
    }
    // two actors of the same sex and a scene with a dominant slot: who takes it is open unless setup.dominant pins it.
    // Said only when the lines make someone lead
    const sl = pairingSlots(s.pairing), st = s.setup || {};
    if (sl && sl.length > 1 && sl.every((x) => x.type === sl[0].type && x.sex === sl[0].sex && x.sex !== "*") && !(Array.isArray(st.dominant) && st.dominant.length) && !(Array.isArray(st.positions) && st.positions.length)) {
      const lead = /\b(leads?|leading|takes? (the )?(charge|lead|control)|in control|on top|dominat\w*|commands?|orders? you)\b/i;
      const hit = Object.keys(beats).find((k) => { const d = at[k] && dataOf(sceneData, at[k]); return d && (d.actors || []).some((a) => a && a.dominant) && (beats[k].say || []).some((l) => lead.test(plain(l && l.text))); });
      if (hit) { cur.beatId = hit; warn(`${W} beat '${hit}'`, `scene '${at[hit]}' has a Lead slot and the lines make an actor lead, but with ${pairingName(s.pairing)} either actor may get that slot: choose the Lead actor in Cast positions and Lead`); }
    }
    cur.beatId = "";
  }

  // These plugins ship with their animation pack. A declaration of that pack
  // covers them for matching scenes. Leito's separately enabled prop plugin
  // still needs an explicit declaration.
  const BUNDLED_PROP_PREFIX = { "anubanimobj.esp": "anubs", "slalanimobjbillyy.esp": "billyy" };
  const lowerAssetName = (v) => typeof v === "string" ? v.trim().toLowerCase() : "";
  const BODY_MOD = /\b(?:schlongs?|sos|tng|the ?new ?gentleman|himbo|cbbe|3ba|unp|unp[bh]|bhunp|unified ?unp|vanilla body|strap[ -]?on)\b/i;

  function sceneAssetWarnings(beat, story, sceneData, index, requires, orders) {
    const problems = [], dependencies = new Map();
    const references = new Map();
    for (const id of beatScenes(beat)) if (!references.has(id.toLowerCase())) references.set(id.toLowerCase(), id);
    const primary = (beat.sceneMissing || beat.scene)?.toLowerCase?.();
    const alternatives = [...references.keys()].filter((key) => key !== primary);
    const assets = index?.scenes || {};
    const declared = (name) => requires.some((r) => lowerAssetName(r?.name) === lowerAssetName(name));
    const pluginsOf = (r) => [].concat(r?.detect?.plugin || []).map(lowerAssetName);
    const warn = (assetClass, msg) => problems.push({ assetClass, msg: "Scene assets: " + msg });
    const dependency = (assetClass, name, reference, object) => {
      const key = assetClass + ":" + lowerAssetName(name);
      if (!dependencies.has(key)) dependencies.set(key, { assetClass, assetName: name, references: new Set() });
      dependencies.get(key).references.add(`${reference} (${object})`);
    };
    const pairing = pairingSlots(story.pairing);
    const males = pairing && pairing.every((slot) => slot.sex === "F" || slot.sex === "M") ?
      pairing.filter((slot) => slot.type === "npc" && slot.sex === "M").length : null;
    const needsBody = [];
    let strapOnScene = "";
    for (const [key, sid] of references) {
      const prefix = `${key === primary ? "scene" : "fallback"} '${sid}'`;
      const data = assets[key];
      for (const prop of data?.props || []) {
        const bundled = BUNDLED_PROP_PREFIX[lowerAssetName(prop.plugin)];
        const packDeclared = bundled && key.startsWith(bundled) && requires.some((r) =>
          !pluginsOf(r).some(Boolean) && [].concat(r?.detect?.scene || []).some((value) => lowerAssetName(value) === bundled));
        if (!requires.some((r) => pluginsOf(r).includes(lowerAssetName(prop.plugin))) && !packDeclared)
          dependency("plugin", prop.plugin, prefix, prop.object);
        for (const provider of prop.providers || []) if (!declared(provider))
          dependency("provider", provider, prefix, prop.object);
      }
      const body = new Set(data?.body || []);
      if (body.has("schlong") && males !== null && males < (data.maleSlots || 1)) {
        if (males === 0) body.delete("schlong");
        body.add("strap-on");
      }
      if (body.has("schlong")) needsBody.push(sid);
      if (body.has("strap-on") && !strapOnScene) strapOnScene = prefix;
      for (const kind of body) {
        if (kind !== "schlong" && kind !== "strap-on" && !declared(kind))
          warn("specific body", `${prefix} needs ${kind}. Declare it in pack.json requires or choose another scene.`);
      }
    }
    if (!declared("Strap-On")) {
      const equips = Actions?.equipTypes(beat.equip).includes("strapon");
      if (equips || strapOnScene) {
        const use = equips ? "this beat equips a strap-on" : `${strapOnScene} can need a strap-on`;
        warn("strap-on", `${use}. Declare Strap-On and its matching body meshes in pack.json requires or choose a scene that plays without it.`);
      }
    }
    for (const { assetClass, assetName, references } of dependencies.values()) {
      const fix = assetClass === "plugin" ?
        "Declare the plugin in pack.json requires, give the beat a fallback without it, or choose another scene." :
        "Declare the mesh provider in pack.json requires or choose a scene with its own mesh.";
      problems.push({ assetClass, assetName, fix, scenes: [...references],
        msg: `Scene assets: ${[...references].join(", ")} needs ${assetName}. ${fix}` });
    }

    const want = story.setup?.furniture?.type?.toLowerCase?.();
    const actual = (dataOf(sceneData, beat.scene)?.furniture || assets[primary]?.furniture)?.toLowerCase?.();
    const parents = { ...FURN_SUPER, ...index?.furniture };
    if (want && actual && actual !== want && furnitureChildOf(actual, want, parents)) {
      const compatible = alternatives.map((id) => dataOf(sceneData, id) || assets[id]).filter((d) => {
        if (!d || !("furniture" in d) || d.destination) return false;
        if (!orders || !d.actors) return true;
        const slots = sceneSlots(d);
        return orders.every((seated) => !seated || (slots.length === seated.length && slots.every((slot, i) => slotFits(seated[i], slot))));
      });
      const uncovered = [...new Set([want, ...Object.keys(parents)])].filter((type) => type !== actual &&
        furnitureChildOf(type, want, parents) && !furnitureChildOf(type, actual, parents) &&
        !compatible.some((d) => furnitureChildOf(type, d.furniture, parents)));
      if (uncovered.length)
        warn("furniture", `scene '${beat.scene}' needs ${actual} and has no compatible fallback for ${uncovered.sort().join(", ")}. Pin setup.furniture.type to ${actual}, add compatible fallbacks, or choose a scene for ${want}.`);
    }
    return { problems, needsBody };
  }

  // The editor keeps individual beat markers. Pack and story reports show one
  // dependency warning followed by the affected beats and scene references.
  function groupSceneAssets(items) {
    const groups = new Map(), report = [];
    for (const item of items) {
      if (!item.assetName) { report.push(item); continue; }
      const key = JSON.stringify([item.packId, item.assetClass, lowerAssetName(item.assetName)]);
      let group = groups.get(key);
      if (!group) {
        group = { ...item, scriptId: "", beatId: "", where: item.packId ? `pack '${item.packId}'` : "pack", beats: [] };
        delete group.scenes;
        groups.set(key, group);
        report.push(group);
      }
      group.beats.push({ story: item.scriptId, beat: item.beatId, scenes: item.scenes });
    }
    for (const group of groups.values()) {
      const n = group.beats.length;
      group.msg = `Scene assets: ${group.assetName} is needed by ${n} beat${n === 1 ? "" : "s"}. ${group.fix}`;
    }
    return report;
  }

  // OStim's furniture types (SKSE/Plugins/OStim/furniture types/*.json, "supertype"), as installed in this list: a
  // thread on furniture T can play a scene for S when T is S or a sub-type of S (OStim FurnitureType::isChildOf).
  // "bed" is a child of "none", so standing scenes also play on a bed; a chair has no parent.
  const FURN_SUPER = { bed: "none", bedroll: "bed", singlebed: "bed", doublebed: "bed", bench: "chair",
    alchemytable: "table", enchantingtable: "table", tableleanmarker: "table", tableleanmarkerbbls: "tableleanmarker",
    wardrobe: "wall", wardrobethick: "wardrobe", wardrobethin: "wardrobe" };
  /** OStim's isChildOf: type t (""/null = "none") is `of` or one of its sub-types */
  function furnitureChildOf(t, of, parents = FURN_SUPER) {
    t = String(t || "none").toLowerCase(); of = String(of || "none").toLowerCase();
    for (let i = 0; i < 16 && t; i++) { if (t === of) return true; t = parents[t]; }
    return false;
  }
  // kept for callers: a scene on df counts as "want" furniture (a "doublebed" scene is a "bed" scene)
  function furnitureIs(df, want) { return !!want && furnitureChildOf(df, want); }
  /** a story's setup.furniture against a scene's furniture ("" / null = none): "" when they fit, else why not
      (false = no furniture, { type } = that furniture, unset = OStim decides: always fits) */
  function furnitureMismatch(storyF, sceneF) {
    if (storyF === undefined || storyF === null) return "";
    const df = typeof sceneF === "string" && sceneF ? sceneF.toLowerCase() : "";
    const want = storyF && typeof storyF === "object" && typeof storyF.type === "string" ? storyF.type.toLowerCase() : "";
    if (storyF === false || !want) return df ? `is on a ${df}, but the story uses no furniture` : "";
    if (furnitureChildOf(want, df)) {
      // a standing scene on a bed plays (bed is a child of none); without one near, a non-required story runs without
      return "";
    }
    if (furnitureChildOf(df, want)) return "";   // a "doublebed" scene in a "bed" story: plays when the bed found is one
    if (!df) return `has no furniture, but the story uses a ${want}` + (storyF.required ? "" : " when one is near");
    return `is on a ${df}, but the story uses a ${want}`;
  }
  // ---- "Snap to nearby bed if free" (docs/reference.md section 10): setup.furniture { type: "bed", required: false }.
  // The story starts on a free bed within the radius, else on the floor: its scenes must work on both. Actor tags guide
  // the choice only (OStim places furniture-less scenes on the mattress; actions can't tell a posture).
  const BED_SNAP_RADIUS = 512;
  const BED_LYING = ["lyingback", "lyingfront", "lyingside"], BED_LOW = [...BED_LYING, "kneeling", "allfours"], BED_UPRIGHT = ["standing", "handstanding"];
  /** the story's furniture is the bed snap preset: a bed with "required": false written out. A plain { type: "bed" }
      (a chain's next story, which "then" moves onto the bed, or an older story) is left as it was */
  function isBedSnap(f) {
    return !!f && typeof f === "object" && !Array.isArray(f) && String(f.type || "").toLowerCase() === "bed" && f.required === false;
  }
  /** how a scene sits on a bed or the floor: "lying" (works, an actor lies), "low" (works: kneeling, all fours),
      "upright" (an actor stands), "unknown" (an actor's posture isn't tagged), "furniture" (needs furniture),
      "transition"; null without data. Scene data: { actors, actorTags, furniture, destination } (scene list or
      js/mcp/scenes.js record) */
  function bedPosture(d) {
    if (!d || typeof d !== "object") return null;
    if (d.destination) return "transition";
    if (d.furniture && String(d.furniture).toLowerCase() !== "none") return "furniture";
    const n = sceneSlots(d).length, tags = Array.isArray(d.actorTags) ? d.actorTags : [];
    if (!n) return "unknown";
    const of = (i) => (Array.isArray(tags[i]) ? tags[i] : []).map((t) => String(t).toLowerCase());
    let lying = false;
    for (let i = 0; i < n; i++) if (of(i).some((t) => BED_UPRIGHT.includes(t))) return "upright";
    for (let i = 0; i < n; i++) {
      const t = of(i);
      if (!t.some((x) => BED_LOW.includes(x))) return "unknown";
      if (t.some((x) => BED_LYING.includes(x))) lying = true;
    }
    return lying ? "lying" : "low";
  }
  /** "Works on bed or floor": the picker's filter and find_scenes(bed_safe) */
  const bedSafe = (d) => { const p = bedPosture(d); return p === "lying" || p === "low"; };

  // ---- going somewhere: a chain ("then") to a story on other furniture, the same actors (docs/reference.md, "then")
  /** a scene on that furniture for these slots, in their order (OStim keeps each actor in their slot): not a transition;
      the least intimate first (a start that builds up), then base OStim (isBase), then the shortest id. null when none */
  function furnitureScene(sceneData, furniture, slots, isBase) {
    const want = String(furniture || "").toLowerCase(), base = isBase || ((id) => /^OStim/i.test(id));
    const c = Object.entries(sceneData || {}).filter(([, d]) => d && !d.destination && typeof d.furniture === "string" && d.furniture &&
      furnitureChildOf(d.furniture, want) && (!slots || (sceneSlots(d).length === slots.length && sceneSlots(d).every((x, i) => slotFits(slots[i], x)))));
    // base OStim counts as a step calmer (it needs no fallback): a base sitting scene before a pack's cuddle
    const lv = (x) => { const l = sceneLevel(x[1]); return (l == null ? 2 : l) + (base(x[0]) ? 0 : 1.5); };
    // that very furniture type first: a "doublebed" scene plays only when the bed found is a double one
    const exact = (x) => (String(x[1].furniture).toLowerCase() === want ? 0 : 1);
    c.sort((x, y) => exact(x) - exact(y) || lv(x) - lv(y) || x[0].length - y[0].length || (x[0] < y[0] ? -1 : 1));
    return c.length ? c[0][0] : null;
  }
  /** the next story of a chain: the same actors as story fromId (its pairing, cast and language) on that furniture,
      started only by the chain (trigger "quest": never a Play button). opts: { title, beat, scene, say } */
  function chainStory(scripts, fromId, furniture, opts) {
    opts = opts || {};
    const from = effective(scripts, scripts[fromId]) || {}, cp = (v) => JSON.parse(JSON.stringify(v));
    const words = FURN_WORDS[String(furniture).toLowerCase()] || String(furniture).toLowerCase();
    const title = opts.title != null ? opts.title : typeof from.title === "string" ? `${from.title} (${words})`
      : from.title && typeof from.title === "object" ? Object.fromEntries(Object.entries(from.title).map(([k, v]) => [k, `${v} (${words})`])) : `On the ${words}`;
    const o = { title, trigger: "quest" };
    if (from.pairing != null) o.pairing = cp(from.pairing);
    if (from.cast) o.cast = cp(from.cast);
    if (scripts[fromId] && typeof scripts[fromId].language === "string") o.language = scripts[fromId].language;
    o.setup = { furniture: { type: String(furniture).toLowerCase() } };
    const sb = opts.beat || "start";
    o.start = sb;
    const b = {};
    if (opts.scene) b.scene = opts.scene;
    b.say = opts.say || [];
    b.end = true;
    o.beats = { [sb]: b };
    return o;
  }
  const FURN_WORDS = { bed: "bed", bedroll: "bedroll", singlebed: "bed", doublebed: "bed", chair: "chair", bench: "bench", table: "table", wall: "wall",
    shelf: "shelf", cookingpot: "cooking pot", alchemytable: "alchemy table", enchantingtable: "enchanting table", wardrobe: "wardrobe" };

  return {
    sceneLevel, moveBetween, scenePath, nearRepeat, storyHints, sceneAssetWarnings, groupSceneAssets,
    furnitureChildOf, furnitureIs, furnitureMismatch, furnitureScene, chainStory, CHOICE_MAX, LINE_MAX, MEMORY_MAX,
    MEMORY_NOT_NAMES, LEVEL_WORDS, BODY_MOD, FURN_WORDS, BED_SNAP_RADIUS, isBedSnap, bedPosture, bedSafe
  };
});
