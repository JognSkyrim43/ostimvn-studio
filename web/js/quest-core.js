/* Quests without code (docs/quests.md): the model of a pack's quests.json, its checks, the dialogue conditions a start
   gets in the plugin, and a simulation of the quest for the previews. Shared by the Studio (browser: window.QuestCore),
   tools/check-scripts.js, the Studio MCP and js/esp.js (node: require), like check-core.js.

   quests.json (spec/quests.schema.json):
   { plugin: "MyStory.esp", nextFormId: "000808",
     npcs: { jenassa: { id: "Skyrim.esm|0B9982", ref: "Skyrim.esm|0E1BA9", name: "Jenassa", female: true, unique: true },
             ember: { id: "Skyrim.esm|0204C0", name: "Ember", female: false, type: "atronachflame" } },
     quests: { coin: { title, type: "side"|"misc", startsWithGame: true,
       stages: [{ stage: 10, journal: "...", objectives: [{ text, target: "jenassa", index }], complete: false }],
       starts: [{ id, npc, say, reply, story, refuse,
                  when: { stage: ">=20" | [">=20", "<40"], quests: { other: ">=10" }, hour: [18, 4], follower: true,
                          flags: { "x.y": ">=1" }, pairing: "any"|"MF"|"FF"|"MM" (a human actor) | "M"|"F" (a creature) },
                  onEnd: { stage: 20, complete: true, quests: { other: 10 }, flags: { "x.y": "+1" } },
                  fids: { topic, info, branch, gate } },
                { id, npc: "ember", interact: "Warm", story, ..., fids: { effect, spell, gate } },
                { id, npc: "atronach", spell: "Warm your hands", stories: ["a", "b"], pick: "first" | "menu", ..., fids: { effect, spell } }],
       fids: { quest, view, perk }, aliases: { jenassa: 0 } } } }

   The npcs are the quests' actors (the key stays "npcs"). An actor is a human unless it has `type`: OStim's actor type
   in lower case ("atronachflame", "werewolf"), the type it has in the scene (Farkas is a human with "werewolf" when the
   quest is about his beast form). A start is "Talk to" (say + reply: a dialogue line) or "Interact" (`interact`: the
   word of an activate prompt on the actor, like "Pet"; a perk entry in the plugin). Creatures have no dialogue menu,
   so a creature's starts are Interact.
   A third kind is "Cast a spell" (`spell`: the spell's name, like "Pet"): the player gets a lesser power while the quest
   runs and casts it at the actor; the start's conditions sit on the spell's effect. It can't clash with other mods'
   activate prompts the way an Interact start can.

   An actor with `match` is anyone of a kind instead of one character: { races: [ids], keywords: [ids], except:
   [actor keys], followers: false } ("Warm your hands" on any flame atronach that isn't a follower). It has no `id` and no map marker.
   A start plays `story`, or one of `stories`: `pick` "first" (default: the first that can play now, in order, so the
   last one is the fallback) or "menu" (the player picks from those that can play now; the overlay shows the list).
   when.form: the actor's current form ("human", or a creature type such as "werewolf": GetIsRace on the form's race).
   when.globals: { "<plugin>|<id>": ">=1" } (a global of the game or another mod).
   cooldown (on a start): "once" or a number of hours: after the story reaches its end the start doesn't show again
     (once) or not until that many game hours have passed. A float global per start ("ready at", in game days)
     that OStimVN.dll sets at the end; the start's conditions compare it with GameDaysPassed (as Amorous Adventures).
   Affection: a per-actor value the stories raise or lower (onEnd.affection: { "<actor key>": "+1" | "-1" | 3 }) and
     a start tests (when.affection: ">=3", on the start's actor). The plugin has a hidden faction per such actor; the
     value is the actor's rank in it (0 to 100, not in it = 0), so conditions read it with GetFactionRank and no
     script. npcs[k].affection: { ranks: { friend: 3, confidant: 6, ally: 8, lover: 10 } (vanilla relationship ranks,
     SetRelationshipRank, so other mods see it; only raised unless lower: true), quiet: true (no notices) }.
   when.factions: { "<plugin>|<id>": ">=0" } (the actor's rank in a faction of the game or another mod; -1 is "not in
     it", so ">=0" is "in the faction").
   onEnd.globals: { "<plugin>|<id>": 5 | "+1" | "-1" | "days+3" } (set, add to, or set to the game's days passed plus N,
     a cooldown another mod reads); OStimVN.dll writes it.
   A quest's startsAfter: { "<plugin>|<quest id>": ">=50" }: the quest starts (at its first stage) once another mod's
     quest is at that stage, instead of with the game. Top level `extends`: { plugin, name } names the mod a pack
     extends (docs/extend-a-mod.md): its plugin is always a master of the pack's plugin.
   onEnd.transform: { npc, into: "werewolf" | "<plugin>|<race id>", back: true (turn back after their next story),
     requires: { quests: {id: cmp}, globals: {id: cmp}, property: { quest, script, name, value } } }; onEnd.turnBack:
   an actor key. OStimVN.dll does the change (dll/src/Transform.cpp); the plugin needs no record for it.

   The `fids` (local form ids in the plugin, 6 hex digits), the objectives' `index` and the quests' `aliases` are given
   once by assignIds (the plugin export) and kept, so a save keeps pointing at the same records after a re-export.

   A fourth kind is an event start (`on`): no player action; OStimVN.dll fires it when the player arrives somewhere
   ("arrive": a change of location), wakes up ("wake") or the clock reaches an hour ("hour", `at`: 0-23). Its actor
   (`npc`, optional: one character) must be near; without one only a story for the player alone can play. Its
   conditions sit on a hidden magic effect in the plugin (fids.effect), which the DLL evaluates when the event comes.
   when.where: the place and the situation: { places: ["inn", "home", ..., "<plugin>|<location id>"] (any one),
     indoors: true|false, sneaking, riding, fighting: true|false (the player), near: units (the actor to the player),
     weather: "clear"|"cloudy"|"rain"|"snow" }. Plain CTDAs in the plugin (LocationHasKeyword, IsInInterior, ...).

   QuestCore.check(model, { scripts, CheckCore }) -> { items: [{ level, where, msg, quest, start }], errors, warnings }
   QuestCore.conditionsOf(model, questKey, start) -> [{ fn, param, op, value, or, run, label }] (js/esp.js writes them)
   QuestCore.initial / available / talk / journal: the simulation (Play mode's quest panel, the MCP's preview_quest). */
(function (root, factory) {
  // spec: spec/ (node) or its generated copy js/spec.js (the browser's OsvSpec): the kinds of place
  if (typeof module === "object" && module.exports) module.exports = factory(() => require("./check-core.js"), require("./spec.js"));
  else root.QuestCore = factory(() => root.CheckCore, root.OsvSpec);
})(typeof self !== "undefined" ? self : this, function (checkCore, Spec) {
  "use strict";
  // who a start is for: with a human actor the pair's sexes, with a creature the player's sex (the creature is itself)
  const PAIRINGS = ["any", "MF", "FF", "MM"];
  const CREATURE_PAIRINGS = ["any", "M", "F"];
  const PAIRING_WORDS = { any: "Anyone", MF: "A man and a woman", FF: "Two women", MM: "Two men", M: "A man", F: "A woman" };
  const TYPES = { side: 8, misc: 6 };
  const KEY = /^[a-z][a-z0-9_-]{0,31}$/;
  const CHAR = /^[^|]+\.(esm|esp|esl)\|[0-9A-Fa-f]{6}$/i;
  const CMP = /^\s*(>=|<=|==|!=|>|<)?\s*-?\d+\s*$/;
  const SETS = /^[+-]\d+$/;
  const FID = /^[0-9A-Fa-f]{6}$/;
  const PLUGIN = /^[A-Za-z0-9][A-Za-z0-9 _.'()&+-]{0,58}\.(esp|esl)$/i;
  // Skyrim.esm's CurrentFollowerFaction (as dll/src/Gates.cpp IsFollower)
  const FOLLOWER_FACTION = "Skyrim.esm|05C84E";
  // the ESL range of local form ids: 0x800 to 0xFFF
  const FIRST_ID = 0x800, LAST_ID = 0xfff;
  // the race of a form an actor can take (Transform, when.form); confirmed in Skyrim.esm (EDID WerewolfBeastRace)
  const FORM_RACES = { werewolf: "Skyrim.esm|0CDD84" };
  const FORM_WORDS = { human: "Human" };
  // GameDaysPassed (Skyrim.esm, a float global): what a cooldown's "ready at" global is compared with
  const GAME_DAYS = "Skyrim.esm|000039";
  // a "once" cooldown's ready-at day: never
  const NEVER = 1e9;
  // affection is a faction rank: 0 to 100 (not in the faction reads -1 in the game, and counts as 0)
  const AFFECTION_MAX = 100;
  // the vanilla relationship ranks an affection value can raise the actor to (Actor.SetRelationshipRank)
  const RELATIONSHIP_RANKS = { friend: 1, confidant: 2, ally: 3, lover: 4 };
  const RANK_WORDS = { 0: "an acquaintance", 1: "a friend", 2: "a confidant", 3: "an ally", 4: "a lover" };
  // ---- event starts and places (when.where) ----
  const EVENTS = ["arrive", "wake", "hour", "script"];
  const PLAYER_REF = "Skyrim.esm|000014";
  // a place kind -> the location keyword the game puts on such places (Skyrim.esm, LocType*), and its words
  // (spec/places.json, the DLL's list)
  const PLACES = Object.fromEntries(Object.entries(Spec.places).map(([k, p]) => [k, [p.keyword, p.words]]));
  const WEATHERS = { clear: ["IsPleasant", "in clear weather"], cloudy: ["IsCloudy", "under clouds"], rain: ["IsRaining", "in the rain"], snow: ["IsSnowing", "in the snow"] };
  const WHERE_KEYS = ["places", "indoors", "sneaking", "riding", "fighting", "near", "weather"];

  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const MEETING_GLOBALS = { meetingFrom: "days+1", meetingUntil: "days+2" };
  const hex6 = (n) => n.toString(16).toUpperCase().padStart(6, "0");
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const txt = (t) => (typeof t === "string" ? t : isObj(t) ? t.en || Object.values(t)[0] || "" : "");
  const foldBeatId = (id) => id.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const endEffects = (st) => [st.onEnd].concat(isObj(st.endings) ? Object.values(st.endings) : []).filter(isObj);

  function empty(plugin) { return { plugin: plugin || "MyQuests.esp", npcs: {}, quests: {} }; }
  /** a model with every list and map in place (missing ones made empty); the input is not changed */
  function normalize(m) {
    const out = isObj(m) ? clone(m) : empty();
    if (!isObj(out.npcs)) out.npcs = {};
    if (!isObj(out.quests)) out.quests = {};
    for (const q of Object.values(out.quests)) {
      if (!isObj(q)) continue;
      if (!Array.isArray(q.stages)) q.stages = [];
      if (!Array.isArray(q.starts)) q.starts = [];
      for (const s of q.stages) if (isObj(s) && !Array.isArray(s.objectives)) s.objectives = [];
      for (const st of q.starts) if (isObj(st)) { if (!isObj(st.when)) st.when = {}; if (!isObj(st.onEnd)) st.onEnd = {}; }
    }
    return out;
  }
  const stagesOf = (q) => (q && Array.isArray(q.stages) ? q.stages.filter(isObj).slice().sort((a, b) => a.stage - b.stage) : []);
  const firstStage = (q) => { const s = stagesOf(q); return s.length ? s[0].stage : null; };
  const stageOf = (q, n) => stagesOf(q).find((s) => s.stage === n) || null;
  const npcName = (m, k) => (m.npcs[k] && (m.npcs[k].name || m.npcs[k].id)) || k;
  /** an actor's OStim type: "npc" for a human, else the creature type in lower case */
  const actorType = (n) => (isObj(n) && typeof n.type === "string" && n.type.trim() ? n.type.trim().toLowerCase() : "npc");
  const isCreature = (n) => actorType(n) !== "npc";
  /** an Interact start (an activate prompt on the actor) rather than a Talk to start (a dialogue line) */
  const isInteract = (st) => isObj(st) && st.interact != null;
  /** a Cast a spell start (the player casts a lesser power at the actor) */
  const isSpell = (st) => isObj(st) && st.spell != null && st.interact == null;
  /** "talk" | "interact" | "spell" | "event" */
  const kindOf = (st) => (isInteract(st) ? "interact" : isSpell(st) ? "spell" : isEvent(st) ? "event" : "talk");
  /** an event start: no player action, the DLL fires it (`on`: "arrive" | "wake" | "hour") */
  const isEvent = (st) => isObj(st) && st.on != null && st.interact == null && st.spell == null;
  /** a start with no dialogue line: a prompt (Interact) or a spell */
  const isPrompt = (st) => isInteract(st) || isSpell(st);
  /** the word the player sees: the line, the prompt's word or the spell's name */
  const wordOf = (st) => (isInteract(st) ? st.interact : isSpell(st) ? st.spell : isEvent(st) ? eventWords(st) : st.say);
  /** an event in words: "the player arrives at an inn", "the player wakes up", "it is 20:00" */
  function eventWords(st) {
    const w = isObj(st.when) && isObj(st.when.where) ? st.when.where : {};
    const at = list(w.places).length ? " at " + list(w.places).map(placeWords).join(" or ") : " somewhere";
    if (st.on === "arrive") return "the player arrives" + at;
    if (st.on === "wake") return "the player wakes up";
    if (st.on === "hour") return `it is ${hourWords(+st.at || 0)}`;
    if (st.on === "script") return `Papyrus fires '${st.event || "(name needed)"}'`;
    return `event '${st.on}'`;
  }
  /** a place in words: "an inn", or the location's id */
  const placeWords = (p) => (PLACES[p] ? PLACES[p][1] : String(p));
  /** when.where in words, a list: ["at an inn", "indoors", "not sneaking", "Lydia is within 500 units", "in the rain"] */
  function whereWords(m, st) {
    const w = isObj(st.when) && isObj(st.when.where) ? st.when.where : null, out = [];
    if (!w) return out;
    if (list(w.places).length && st.on !== "arrive") out.push("at " + list(w.places).map(placeWords).join(" or "));
    if (w.indoors === true) out.push("indoors"); else if (w.indoors === false) out.push("outdoors");
    for (const [k, yes, no] of [["sneaking", "sneaking", "not sneaking"], ["riding", "on a horse", "not on a horse"], ["fighting", "in a fight", "not in a fight"]])
      if (w[k] === true) out.push(yes); else if (w[k] === false) out.push(no);
    if (typeof w.near === "number") out.push(`${st.npc ? npcName(m, st.npc) : "the actor"} is within ${w.near} units`);
    if (WEATHERS[w.weather]) out.push(WEATHERS[w.weather][1]);
    return out;
  }
  /** the stories a start can play, in order */
  const storiesOf = (st) => (!isObj(st) ? [] : Array.isArray(st.stories) ? st.stories.filter((x) => typeof x === "string" && x) : typeof st.story === "string" && st.story ? [st.story] : []);
  const pickOf = (st) => (isObj(st) && st.pick === "menu" ? "menu" : "first");
  /** an actor that is anyone of a kind (races, keywords), not one character */
  const isGroup = (n) => isObj(n) && isObj(n.match);
  // Top-level topics sort by DIAL priority. Keep ordinary dialogue at the vanilla default.
  function topicPriorityOf(st) {
    if (st.topicPriority != null) return st.topicPriority;
    return storiesOf(st).length || /^\s*\[VN\]/i.test(st.say || "") ? 60 : 50;
  }

  /** a start's cooldown: { once: true } | { hours: n } | null */
  function cooldownOf(st) {
    const c = isObj(st) ? st.cooldown : null;
    if (c === "once") return { once: true };
    if (typeof c === "number" && c > 0) return { hours: c };
    return null;
  }
  /** "only once", "once a day", "again after 3 days", "again after 6 hours" */
  function cooldownWords(st) {
    const c = cooldownOf(st);
    if (!c) return "";
    if (c.once) return "only once";
    if (c.hours === 24) return "once a day";
    if (c.hours % 24 === 0) return `again after ${c.hours / 24} days`;
    return `again after ${c.hours} hour${c.hours === 1 ? "" : "s"}`;
  }
  /** the actors with an affection value (a faction in the plugin): those a start tests or changes, or set up */
  function affectionActors(m) {
    const out = new Set();
    for (const [k, n] of Object.entries(m.npcs || {})) if (isObj(n) && isObj(n.affection)) out.add(k);
    for (const q of Object.values(m.quests || {})) for (const st of (isObj(q) && q.starts) || []) {
      if (!isObj(st)) continue;
      if (isObj(st.when) && st.when.affection != null && st.npc) out.add(st.npc);
      for (const e of endEffects(st)) if (isObj(e.affection)) for (const k of Object.keys(e.affection)) out.add(k);
    }
    return [...out].filter((k) => m.npcs && m.npcs[k]);
  }
  /** the vanilla relationship rank an affection value gives with these thresholds (0: acquaintance) */
  function rankFor(ranks, v) {
    let r = 0;
    for (const [name, n] of Object.entries(isObj(ranks) ? ranks : {})) if (RELATIONSHIP_RANKS[name] && Number.isInteger(n) && v >= n) r = Math.max(r, RELATIONSHIP_RANKS[name]);
    return r;
  }
  const clampAffection = (v) => Math.max(0, Math.min(AFFECTION_MAX, v | 0));
  /** the race id of a form ("werewolf" or a race id), or "" */
  const formRace = (f) => (typeof f === "string" && CHAR.test(f) ? f : FORM_RACES[String(f || "").toLowerCase()] || "");
  /** the OStim type an actor counts as in a form: "human" -> "npc", a race id -> "npc" unless known */
  const formType = (f) => { const t = String(f || "").toLowerCase(); return !t || t === "human" || t === "npc" ? "npc" : CHAR.test(f) ? (Object.keys(FORM_RACES).find((k) => FORM_RACES[k].toLowerCase() === t) || "npc") : t; };
  /** the pairings a start with this actor can have (st: the start, whose when.form may make the actor a creature) */
  const pairingsFor = (n, st) => (startCreature(n, st) ? CREATURE_PAIRINGS : PAIRINGS);
  /** the OStim type the actor has at this start: the form the start asks for, else the actor's kind */
  const startType = (n, st) => { const f = isObj(st) && isObj(st.when) ? st.when.form : null; return f != null && f !== "" ? formType(f) : actorType(n); };
  const startCreature = (n, st) => startType(n, st) !== "npc";
  // in the Studio, the installed spelling ("MockWolf" -> "Mock wolf") when the page knows it
  const spelled = () => (typeof Store !== "undefined" && Store.state && Store.state.typeSpelling) || undefined;
  const typeWords = (t) => { try { return checkCore().typeName(t, spelled()); } catch (e) { return t; } };
  /** the OStim type a found character likely has, from its race name and the installed types (lower case): a type
      the race names ("Werewolf" -> "werewolf"), or "canine" for a canine race; "" when nothing matches */
  function guessType(race, types) {
    const r = String(race || "").toLowerCase(), squash = (s) => String(s).toLowerCase().replace(/[^a-z]/g, "");
    const list = (types || []).map((t) => String(t).toLowerCase()).filter((t) => t !== "npc");
    if (!r) return "";
    const atronach = r.match(/atronach([a-z]+)race$/)?.[1];
    if (atronach) {
      const kind = "atronach" + atronach;
      return list.find((t) => squash(t) === kind) || kind;
    }
    const named = list.find((t) => squash(t).length > 2 && squash(r).includes(squash(t)));
    if (named) return named;
    if (/\b(dog|husky|hound|wolf)\b/.test(r) && list.includes("canine")) return "canine";
    return "";
  }
  /** "Ember" or "Farkas (werewolf)": a creature form says its type when the name doesn't */
  function actorLabel(m, k) {
    const n = m.npcs[k], name = npcName(m, k);
    if (!isCreature(n)) return name;
    const t = typeWords(actorType(n));
    return name.toLowerCase().includes(t.toLowerCase()) ? name : `${name} (${t.toLowerCase()})`;
  }
  /** a form in words: "Human", "Werewolf", or a race id */
  function formWords(f) { const t = formType(f); return t === "npc" ? (CHAR.test(String(f)) ? String(f) : "Human") : typeWords(t); }
  /** the comparisons of a `when.stage` / `when.quests` value: a string, a number or a list of them */
  const cmpList = (v) => list(v).map((x) => String(x).replace(/\s+/g, ""));
  function parseCmp(c) {
    let s = String(c).replace(/\s+/g, ""), op = "==";
    for (const o of [">=", "<=", "==", "!=", ">", "<"]) if (s.startsWith(o)) { op = o; s = s.slice(o.length); break; }
    return { op, value: parseInt(s, 10) };
  }
  function compare(v, op, n) {
    return op === ">=" ? v >= n : op === "<=" ? v <= n : op === ">" ? v > n : op === "<" ? v < n : op === "!=" ? v !== n : v === n;
  }
  const OP_WORDS = { ">=": "at least", "<=": "at most", "==": "", "!=": "not", ">": "past", "<": "before" };
  function stageWords(c) { const { op, value } = parseCmp(c); return (OP_WORDS[op] ? OP_WORDS[op] + " " : "") + value; }
  const hourWords = (h) => {
    const minutes = Math.floor(Number(h) * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };

  // ---------------------------------------------------------------- dialogue conditions
  /** the conditions a start's dialogue line gets in the plugin (INFO CTDA), in order. `or`: OR with the next one
      (Skyrim joins OR-ed neighbours first, then ANDs the groups). param: a form ("Plugin.esp|0A2C8E"), { quest: key },
      { gate: true } (this start's global), or a number. run: "subject" (the speaker). label: in plain words. */
  function conditionsOf(m, qk, st) {
    const out = [], w = (st && st.when) || {};
    const add = (c) => out.push(Object.assign({ op: "==", value: 1, or: false, run: "subject" }, c));
    const npc = m.npcs[st.npc];
    // event starts are like prompts: no dialogue, so the quest must run, and their actor must be alive and calm
    const interact = isPrompt(st) || isEvent(st);
    // a perk entry or a spell works whatever its quest does; a dialogue line only while its quest runs
    if (interact) add({ fn: "GetQuestRunning", param: { quest: qk }, label: "the quest is running" });
    if (npc && npc.id) add({ fn: "GetIsID", param: npc.id, label: `${interact ? "the actor" : "the speaker"} is ${npcName(m, st.npc)}` });
    if (isGroup(npc)) {
      // anyone of a kind: one of the races or keywords (an OR group), not the excepted actors, not a follower
      const kinds = list(npc.match.races).filter((x) => CHAR.test(x)).map((r) => ({ fn: "GetIsRace", param: r, label: `of race ${r}` }))
        .concat(list(npc.match.keywords).filter((x) => CHAR.test(x)).map((k) => ({ fn: "HasKeyword", param: k, label: `with keyword ${k}` })));
      kinds.forEach((c, i) => add(Object.assign(c, { or: i < kinds.length - 1, label: (i ? "or " : `${npcName(m, st.npc)}: `) + c.label })));
      for (const k of list(npc.match.except)) if (m.npcs[k] && m.npcs[k].id) add({ fn: "GetIsID", param: m.npcs[k].id, value: 0, label: `not ${npcName(m, k)}` });
      if (npc.match.followers !== true) add({ fn: "GetPlayerTeammate", value: 0, label: "not the player's follower" });
    }
    if (interact && (st.npc || !isEvent(st))) {
      add({ fn: "GetDead", value: 0, label: `${npcName(m, st.npc)} is alive` });
      add({ fn: "IsInCombat", value: 0, label: `${npcName(m, st.npc)} is not fighting` });
    }
    const p = w.pairing || "any";
    if (startCreature(npc, st)) {
      // the creature is itself: only the player's sex is a condition (the story's version checks the creature's)
      if (p === "M" || p === "F") add({ fn: "GetPCIsSex", param: p === "F" ? 1 : 0, label: `the player is ${p === "F" ? "female" : "male"}` });
    } else if (p === "FF" || p === "MM") {
      const sex = p === "FF" ? 1 : 0, word = p === "FF" ? "female" : "male";
      add({ fn: "GetPCIsSex", param: sex, label: `the player is ${word}` });
      add({ fn: "GetIsSex", param: sex, label: `${npcName(m, st.npc)} is ${word}` });
    } else if (p === "MF") {
      // one man and one woman: (player male OR npc male) AND (player female OR npc female)
      add({ fn: "GetPCIsSex", param: 0, or: true, label: "the player is male" });
      add({ fn: "GetIsSex", param: 0, label: `or ${npcName(m, st.npc)} is male` });
      add({ fn: "GetPCIsSex", param: 1, or: true, label: "the player is female" });
      add({ fn: "GetIsSex", param: 1, label: `or ${npcName(m, st.npc)} is female` });
    }
    for (const c of cmpList(w.stage)) { const x = parseCmp(c); add({ fn: "GetStage", param: { quest: qk }, op: x.op, value: x.value, label: `this quest's stage is ${stageWords(c)}` }); }
    for (const [k, v] of Object.entries(isObj(w.quests) ? w.quests : {}))
      for (const c of cmpList(v)) { const x = parseCmp(c); add({ fn: "GetStage", param: m.quests[k] ? { quest: k } : k, op: x.op, value: x.value, label: `quest ${m.quests[k] ? txt(m.quests[k].title) || k : k} is at stage ${stageWords(c)}` }); }
    if (Array.isArray(w.hour) && w.hour.length === 2) {
      const [a, b] = w.hour.map(Number);
      if (a < b) {
        add({ fn: "GetCurrentTime", op: ">=", value: a, label: `it is ${hourWords(a)} or later` });
        add({ fn: "GetCurrentTime", op: "<", value: b, label: `it is before ${hourWords(b)}` });
      } else if (a > b && b === 0) {
        add({ fn: "GetCurrentTime", op: ">=", value: a, label: `it is between ${hourWords(a)} and midnight` });
      } else if (a > b) {
        add({ fn: "GetCurrentTime", op: ">=", value: a, or: true, label: `it is ${hourWords(a)} or later` });
        add({ fn: "GetCurrentTime", op: "<", value: b, label: `or before ${hourWords(b)}` });
      }
    }
    if (w.follower === true) {
      add({ fn: "GetPlayerTeammate", or: true, label: `${npcName(m, st.npc)} follows the player` });
      add({ fn: "GetFactionRank", param: FOLLOWER_FACTION, op: ">=", value: 0, label: "or is in the follower faction" });
    }
    if (w.form != null && w.form !== "") {
      const t = formType(w.form), race = formRace(t === "npc" ? "" : w.form);
      if (t === "npc") for (const r of Object.values(FORM_RACES)) add({ fn: "GetIsRace", param: r, value: 0, label: `${npcName(m, st.npc)} is in human form` });
      else if (race) add({ fn: "GetIsRace", param: race, label: `${npcName(m, st.npc)} is a ${formWords(w.form).toLowerCase()} now` });
    }
    for (const [g, v] of Object.entries(isObj(w.globals) ? w.globals : {}))
      for (const c of cmpList(v)) { const x = parseCmp(c); add({ fn: "GetGlobalValue", param: g, op: x.op, value: x.value, label: `global ${g} is ${stageWords(c)}` }); }
    for (const [f, v] of Object.entries(isObj(w.factions) ? w.factions : {}))
      for (const c of cmpList(v)) { const x = parseCmp(c); add({ fn: "GetFactionRank", param: f, op: x.op, value: x.value, label: factionWords(m, st, f, c) }); }
    whereConditions(m, st, add);
    if (isObj(w.flags) && Object.keys(w.flags).length)
      add({ fn: "GetGlobalValue", param: { gate: true }, label: "the flags pass: " + Object.entries(w.flags).map(([k, v]) => `${k} ${String(v).match(/^[<>=!]/) ? v : "== " + v}`).join(", ") });
    affectionConditions(m, st, add);
    cooldownConditions(st, add);
    for (const [key, op, label] of meetingBounds(st))
      add({ fn: "GetGlobalValue", param: { meeting: key }, op, value: 0, valueGlobal: GAME_DAYS, label });
    return out;
  }
  /** when.affection: GetFactionRank on the actor's affection faction. The game reads -1 for an actor not in it yet
      (affection 0): a comparison 0 passes gets "OR rank < 0", one -1 would pass but 0 doesn't gets "AND rank >= 0" */
  function affectionConditions(m, st, add) {
    const w = (st && st.when) || {};
    if (w.affection == null || !st.npc) return;
    const who = npcName(m, st.npc);
    for (const c of cmpList(w.affection)) {
      const x = parseCmp(c), zero = compare(0, x.op, x.value), minus = compare(-1, x.op, x.value);
      add({ fn: "GetFactionRank", param: { affection: st.npc }, op: x.op, value: x.value, or: zero, label: `${who}'s affection is ${affectionWords(c)}` });
      if (zero) add({ fn: "GetFactionRank", param: { affection: st.npc }, op: "<", value: 0, label: "(or still 0)" });
      else if (minus) add({ fn: "GetFactionRank", param: { affection: st.npc }, op: ">=", value: 0, label: `${who} has an affection value` });
    }
  }
  const affectionWords = (c) => { const { op, value } = parseCmp(c); return ({ ">=": "at least ", "<=": "at most ", "!=": "not ", ">": "above ", "<": "below " }[op] || "") + value; };
  // The meeting dialogue compares persistent globals written by the planning conversation.
  function meetingBounds(st) {
    if (!isObj(st.meeting) || typeof st.meeting.after !== "string") return [];
    return [
      ["meetingFrom", "<=", "at least 24 game hours have passed since making plans"],
      ...(st.meeting.only ? [["meetingUntil", ">", "fewer than 48 game hours have passed since making plans"]] : []),
    ];
  }

  /** cooldown: the start's "ready at" global (game days) is at most GameDaysPassed (the comparison value is a global) */
  function cooldownConditions(st, add) {
    const c = cooldownOf(st);
    if (!c) return;
    add({ fn: "GetGlobalValue", param: { cooldown: true }, op: "<=", value: 0, valueGlobal: GAME_DAYS, label: c.once ? "it hasn't happened yet (only once)" : `the last time was long enough ago (${cooldownWords(st)})` });
  }
  function factionWords(m, st, f, c) {
    const { op, value } = parseCmp(c), who = npcName(m, st.npc);
    if ((op === ">=" && value === 0) || (op === ">" && value === -1)) return `${who} is in faction ${f}`;
    if ((op === "<" && value === 0) || (op === "==" && value === -1)) return `${who} is not in faction ${f}`;
    return `${who}'s rank in faction ${f} is ${stageWords(c)}`;
  }
  /** an onEnd.globals value: a number (set), "+N" / "-N" (add), "days+N" (the game's days passed plus N) */
  const GLOBAL_SET = /^(days)?[+-]\d+(\.\d+)?$/;
  const globalSetOk = (v) => (typeof v === "number" && isFinite(v)) || (typeof v === "string" && GLOBAL_SET.test(v.replace(/\s+/g, "")));
  function globalSetWords(g, v) {
    const s = String(v).replace(/\s+/g, "");
    if (/^days/.test(s)) return `global ${g} = days passed ${s.slice(4)}`;
    if (/^[+-]/.test(s)) return `global ${g} ${s[0] === "+" ? "+" : "-"}${s.slice(1)}`;
    return `global ${g} = ${s}`;
  }
  /** when.where as conditions: the place and the player's situation run on the player (run "player": PlayerRef), the
      distance on the actor */
  function whereConditions(m, st, add) {
    const w = isObj(st.when) && isObj(st.when.where) ? st.when.where : null;
    if (!w) return;
    const places = list(w.places).filter((p) => PLACES[p] || CHAR.test(String(p)));
    places.forEach((p, i) => add(PLACES[p]
      ? { fn: "LocationHasKeyword", param: PLACES[p][0], run: "player", or: i < places.length - 1, label: (i ? "or " : "the player is at ") + placeWords(p) }
      : { fn: "GetInCurrentLoc", param: p, run: "player", or: i < places.length - 1, label: (i ? "or " : "the player is at ") + p }));
    if (typeof w.indoors === "boolean") add({ fn: "IsInInterior", run: "player", value: w.indoors ? 1 : 0, label: w.indoors ? "the player is indoors" : "the player is outdoors" });
    for (const [k, fn, word] of [["sneaking", "IsSneaking", "sneaking"], ["riding", "IsRidingMount", "on a horse"], ["fighting", "IsInCombat", "in a fight"]])
      if (typeof w[k] === "boolean") add({ fn, run: "player", value: w[k] ? 1 : 0, label: `the player is ${w[k] ? "" : "not "}${word}` });
    if (typeof w.near === "number" && w.near > 0 && npc0(m, st)) add({ fn: "GetDistance", param: PLAYER_REF, op: "<", value: w.near, label: `${npcName(m, st.npc)} is within ${w.near} units of the player` });
    if (WEATHERS[w.weather]) add({ fn: WEATHERS[w.weather][0], label: `the weather: ${WEATHERS[w.weather][1]}` });
  }
  const npc0 = (m, st) => !!(st.npc && m.npcs[st.npc]);
  /** Skyrim's order of evaluation: OR-ed neighbours form a group, the groups are ANDed. -> { ok, failed: [labels] } */
  function evalConditions(conds, value, rhs) {
    let ok = true, group = [], groupOk = false;
    const failed = [];
    for (const c of conds) {
      const pass = compare(value(c), c.op, c.valueGlobal && rhs ? rhs(c) : c.value);
      group.push(c); groupOk = groupOk || pass;
      if (c.or) continue;
      if (!groupOk) { ok = false; failed.push(group.map((x) => x.label).join(" ")); }
      group = []; groupOk = false;
    }
    if (group.length && !groupOk) { ok = false; failed.push(group.map((x) => x.label).join(" ")); }
    return { ok, failed };
  }
  /** the gate of a start with flag conditions: 1 when every flag compares true (the DLL keeps the global in step) */
  function gateValue(st, flags) {
    const f = (st.when && st.when.flags) || {};
    return Object.entries(f).every(([k, c]) => { const x = parseCmp(c); return compare(+(flags || {})[k] || 0, x.op, x.value); }) ? 1 : 0;
  }

  // ---------------------------------------------------------------- versions of a story for the pairing
  /** the sexes a human pairing names: [player, actor] in either order for "MF" / "FF" / "MM", or null for "any" */
  const pairSexes = (p) => (p === "MF" ? ["M", "F"] : p === "FF" ? ["F", "F"] : p === "MM" ? ["M", "M"] : null);
  /** the version of a story that fits the player and the actor (type and sex per slot, any order), as the DLL picks
      it: main script first, then its versions in file order. npcType: the actor's OStim type ("npc", "atronachflame", ...).
      -> { id, why } (id "" when none fits) */
  function versionFor(scripts, storyId, playerSex, npcSex, npcType) {
    const cc = checkCore();
    const s = scripts && scripts[storyId];
    if (!isObj(s)) return { id: "", why: "unknown-script" };
    const main = typeof s.versionOf === "string" && scripts[s.versionOf] ? s.versionOf : storyId;
    const ids = main !== storyId ? [storyId] : [main].concat(Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].versionOf === main));
    const have = [{ type: "npc", sex: playerSex || "*" }, { type: String(npcType || "npc").toLowerCase(), sex: npcSex || "*" }];
    for (const id of ids) {
      const e = cc.effective(scripts, scripts[id]);
      if (e.pairing == null || e.pairing === "") return { id, why: "" };
      const sl = cc.pairingSlots(e.pairing);
      if (!sl || sl.length < 2) continue;
      // a slot takes an actor of its type; "*" fits either sex (docs/versions.md, sections 2 and 3)
      const fit = (a, b) => a.type === b.type && (a.sex === "*" || b.sex === "*" || a.sex === b.sex);
      // three or more: the player and the actor take two of the slots, the story's other cast (requires.nearby)
      // the rest, which the game checks when it starts the story
      for (let i = 0; i < sl.length; i++) for (let j = 0; j < sl.length; j++) if (i !== j && fit(sl[i], have[0]) && fit(sl[j], have[1])) return { id, why: "" };
    }
    return { id: "", why: "sexes" };
  }

  /** can this story play now for the player and the actor (the simulation of OStimVN.CheckScript): a version that
      fits their types and sexes, the cast (a role with an id binds only that character), the story's flag
      requirements. A story for the player alone (one slot) plays without the actor. -> { id, why, solo } */
  function storyFits(scripts, storyId, ctx) {
    if (ctx.summoned?.length || Object.keys(ctx.keptSummons || {}).length || checkCore().effective(scripts, scripts?.[storyId])?.watch)
      return summonStoryFits(scripts, storyId, ctx);
    const cc = checkCore();
    const s = scripts && scripts[storyId];
    if (!isObj(s)) return { id: "", why: "unknown-script" };
    const e = cc.effective(scripts, s);
    const flags = (ctx && ctx.flags) || {};
    for (const [k, c] of Object.entries(ctx && ctx.anyFlags ? {} : (isObj(e.requires) && isObj(e.requires.flags) && e.requires.flags) || {})) {
      const x = parseCmp(c);
      if (!compare(+flags[k] || 0, x.op, x.value)) return { id: "", why: "flags" };
    }
    if (isObj(e.requires) && isObj(e.requires.where) && !ctx.anyWhere && !whereFits(e.requires.where, ctx.where)) return { id: "", why: "where" };
    const cast = isObj(e.cast) ? e.cast : {};
    const ids = Object.values(cast).filter((r) => isObj(r) && typeof r.id === "string" && r.id !== "player" && !r.optional).map((r) => r.id.toLowerCase());
    const sl = cc.pairingSlots(e.pairing);
    if (sl && sl.length === 1) {
      // the player alone: the actor stays out of the scene
      const v = versionFor1(scripts, storyId, ctx.playerSex);
      return v ? { id: v, why: "", solo: true } : { id: "", why: "sexes" };
    }
    if (ids.length && !(ctx.npcId && ids.includes(String(ctx.npcId).toLowerCase()))) return { id: "", why: "cast" };
    return versionFor(scripts, storyId, ctx.playerSex, ctx.npcSex, ctx.npcType);
  }
  /** a story's requires.where against where the player is (the simulation's state.where; unset: somewhere else,
      outdoors, clear, not sneaking, riding or fighting) */
  function whereFits(rw, w) {
    w = isObj(w) ? w : {};
    if (Array.isArray(rw.places) && rw.places.length && !rw.places.some((p) => String(p).toLowerCase() === String(w.place || "").toLowerCase())) return false;
    for (const k of ["indoors", "sneaking", "riding", "fighting"]) if (typeof rw[k] === "boolean" && rw[k] !== !!w[k]) return false;
    if (rw.weather && rw.weather !== (w.weather || "clear")) return false;
    return true;
  }
  /** the version of a story for the player alone */
  function versionFor1(scripts, storyId, playerSex) {
    const cc = checkCore();
    const s = scripts[storyId], main = typeof s.versionOf === "string" && scripts[s.versionOf] ? s.versionOf : storyId;
    const ids = main !== storyId ? [storyId] : [main].concat(Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].versionOf === main));
    for (const id of ids) {
      const sl = cc.pairingSlots(cc.effective(scripts, scripts[id]).pairing);
      if (sl && sl.length === 1 && sl[0].type === "npc" && (sl[0].sex === "*" || sl[0].sex === playerSex)) return id;
    }
    return "";
  }
  /** a start's stories that can play now, in order: { list: [{ story, id (the version), title, solo }], why (the
      first story's reason when none can) } */
  function storiesNow(scripts, st, ctx) {
    const out = [];
    let why = "";
    for (const sid of storiesOf(st)) {
      const r = storyFits(scripts, sid, ctx);
      if (r.id) out.push({ story: sid, id: r.id, solo: !!r.solo, actors: r.actors, roles: r.roles, title: txt(scripts[sid] && scripts[sid].title) || sid });
      else if (!why) why = r.why;
    }
    return { list: out, why };
  }

  // ---------------------------------------------------------------- checks
  function check(model, ctx) {
    ctx = ctx || {};
    const items = [], m = normalize(model), scripts = ctx.scripts || {};
    const cc = (() => { try { return checkCore(); } catch (e) { return null; } })();
    const groups = cc ? cc.groups(scripts) : {};
    const names = new Map(Object.values(m.npcs).filter((n) => typeof n?.id === "string" && n.name).map((n) => [n.id.toLowerCase(), n.name]));
    const actorName = (id) => names.get(id.toLowerCase()) || ctx.npcOf?.(id)?.name || "an actor missing from the character list";
    const storyName = (id) => `story '${txt(scripts[id]?.title) || id}'`;
    const cannotFollow = "The current load order doesn’t list them as a follower or someone you can recruit.";
    const add = (level, where, msg, quest, start, todo, scriptId) => items.push({
      level, where, msg, quest: quest || "", start: start || "", ...(todo ? { todo: true } : {}), ...(scriptId ? { scriptId } : {}),
    });
    if (!isObj(model)) { add("error", "quests.json", "is not a JSON object"); return done(items); }
    if (model.dialogueRefusals != null && typeof model.dialogueRefusals !== "boolean")
      add("error", "quests.json", "dialogueRefusals must be true or false");
    for (const k of Object.keys(model)) if (!["plugin", "nextFormId", "npcs", "quests", "description", "$schema", "extends", "dialogueRefusals"].includes(k)) add("warn", "quests.json", `unknown field '${k}'`);
    if (typeof m.plugin !== "string" || !PLUGIN.test(m.plugin)) add("error", "quests.json", `plugin '${m.plugin == null ? "" : m.plugin}' is not a plugin file name: letters, digits, spaces and . _ ' ( ) & + -, ending in .esp`);
    else if (/^(skyrim|update|dawnguard|hearthfires|dragonborn|ostimvn)\.es[pml]$/i.test(m.plugin)) add("error", "quests.json", `plugin '${m.plugin}' is the name of another plugin: pick your own`);
    if (m.extends != null) {
      const x = m.extends;
      if (!isObj(x) || typeof x.plugin !== "string" || !/^[^|\\/:*?"<>]+\.(esm|esp|esl)$/i.test(x.plugin)) add("error", "quests.json", 'extends is not { "plugin": "TheirMod.esp", "name": "Their mod" }');
      else {
        if (typeof m.plugin === "string" && x.plugin.toLowerCase() === m.plugin.toLowerCase()) add("error", "quests.json", `extends: '${x.plugin}' is this pack's own plugin: pick the other mod's`);
        for (const k of Object.keys(x)) if (!["plugin", "name", "url"].includes(k)) add("warn", "quests.json", `extends: unknown field '${k}'`);
        if (!JSON.stringify({ n: m.npcs, q: m.quests }).toLowerCase().includes(`"${x.plugin.toLowerCase()}|`)) add("warn", "quests.json", `extends ${x.plugin}, but nothing here uses its forms yet (its quests, characters, globals or factions)`);
      }
    }
    if (m.nextFormId != null && !(typeof m.nextFormId === "string" && FID.test(m.nextFormId))) add("error", "quests.json", "nextFormId is not 6 hex digits (the export writes it: delete it to start again)");

    for (const [k, n] of Object.entries(m.npcs)) {
      const w = `actor '${k}'`;
      if (!KEY.test(k)) add("error", w, "the name is not a short key: lower-case letters, digits, - and _, starting with a letter");
      if (!isObj(n)) { add("error", w, "is not an object { id, name }"); continue; }
      if (isGroup(n)) {
        const mt = n.match, races = list(mt.races), kws = list(mt.keywords);
        if (n.id != null) add("warn", w, "is anyone of a kind (match): its id is not used");
        if (!races.length && !kws.length) add("error", w, "match has no races and no keywords: give at least one (e.g. the flame atronach race)");
        for (const x of races.concat(kws)) if (!(typeof x === "string" && CHAR.test(x))) add("error", w, `match: '${x}' is not a form id "<plugin>|<6 hex digits>"`);
        for (const k of list(mt.except)) if (!m.npcs[k] || isGroup(m.npcs[k])) add("error", w, `match.except: '${k}' is not one of the actors (one character)`);
        if (mt.followers != null && typeof mt.followers !== "boolean") add("error", w, "match.followers is not true or false");
        for (const k of Object.keys(mt)) if (!["races", "keywords", "except", "followers"].includes(k)) add("warn", w, `match: unknown field '${k}'`);
      } else if (typeof n.id !== "string" || !CHAR.test(n.id)) add("error", w, `id '${n.id == null ? "" : n.id}' is not a character id "<plugin>|<6 hex digits>" (pick the actor from the list)`);
      if (n.ref != null && !(typeof n.ref === "string" && CHAR.test(n.ref))) add("error", w, `ref '${n.ref}' is not a placed reference "<plugin>|<6 hex digits>"`);
      if (!isGroup(n) && n.ref == null && n.unique === false) add("warn", w, "is not a unique character and has no placed reference: the map marker can't find them. Pick a named, unique character");
      if (n.type != null && !(typeof n.type === "string" && /^[a-z0-9_ -]{1,64}$/i.test(n.type))) add("error", w, `type ${JSON.stringify(n.type)} is not an OStim actor type name (leave it out for a human, or e.g. "atronachflame", "werewolf")`);
      checkAffectionSetup(n, w, add);
    }
    const usedNpcs = new Set();
    const qkeys = Object.keys(m.quests);
    let formCount = 0;
    for (const [qk, q] of Object.entries(m.quests)) {
      const wq = `quest '${qk}'`;
      if (!KEY.test(qk)) add("error", wq, "the quest key is not a short key: lower-case letters, digits, - and _, starting with a letter", qk);
      if (!isObj(q)) { add("error", wq, "is not an object", qk); continue; }
      formCount += 2;
      if (!txt(q.title).trim()) add("error", wq, "has no title (the journal shows it)", qk);
      if (q.type != null && !TYPES[q.type]) add("error", wq, `type '${q.type}' is not "side" or "misc"`, qk);
      if (q.startsWithGame != null && typeof q.startsWithGame !== "boolean") add("error", wq, "startsWithGame is not true or false", qk);
      if (q.startsAfter != null) {
        if (!isObj(q.startsAfter) || !Object.keys(q.startsAfter).length) add("error", wq, 'startsAfter is not { "<plugin>|<6 hex>": ">=50" } (another mod\'s quest and its stage)', qk);
        else for (const [k, v] of Object.entries(q.startsAfter)) {
          if (!CHAR.test(k)) add("error", wq, `startsAfter: '${k}' is not a quest's form id "<plugin>|<6 hex>"`, qk);
          for (const c of list(v)) if (!CMP.test(String(c))) add("error", wq, `startsAfter '${k}': '${c}' is not a comparison like ">=50"`, qk);
        }
        if (q.startsWithGame === true) add("warn", wq, "has startsAfter and startsWithGame: it starts when the other quest reaches the stage, not with the game", qk);
      }
      const stages = q.stages;
      if (!stages.length) add("error", wq, "has no stages: add one (its journal text is what the player reads first)", qk);
      const seen = new Set(), idx = new Set();
      for (const [i, s] of stages.entries()) {
        const ws = `${wq} stage ${isObj(s) && s.stage != null ? s.stage : "#" + i}`;
        if (!isObj(s)) { add("error", ws, "is not an object { stage, journal }", qk); continue; }
        if (!Number.isInteger(s.stage) || s.stage < 0 || s.stage > 65535) add("error", ws, "the stage number is not a whole number from 0 to 65535", qk);
        else if (s.stage === 0) add("error", ws, "stage 0 is the quest before it starts: use 10, 20, ...", qk);
        else if (seen.has(s.stage)) add("error", ws, "is there twice", qk);
        seen.add(s.stage);
        if (s.journal != null && typeof s.journal !== "string") add("error", ws, "journal is not text", qk);
        if (typeof s.journal === "string" && s.journal.length > 2000) add("error", ws, "the journal text is longer than 2000 characters", qk);
        if (!(typeof s.journal === "string" && s.journal.trim()) && !s.complete && i === 0) add("warn", ws, "has no journal text: the journal shows the quest with no entry", qk);
        if (s.complete != null && typeof s.complete !== "boolean") add("error", ws, "complete is not true or false", qk);
        for (const [j, o] of s.objectives.entries()) {
          const wo = `${ws} objective ${j + 1}`;
          if (!isObj(o)) { add("error", wo, "is not an object { text, target }", qk); continue; }
          formCount += 0;
          if (!(typeof o.text === "string" && o.text.trim())) add("error", wo, "has no text (what the player should do)", qk);
          if (o.target != null && isGroup(m.npcs[o.target])) add("error", wo, `target '${o.target}' is anyone of a kind, not one character: a map marker needs one character`, qk);
          if (o.target != null && !m.npcs[o.target]) add("error", wo, `target '${o.target}' is not one of the actors (${Object.keys(m.npcs).join(", ") || "none yet"})`, qk);
          if (o.target == null) add("warn", wo, "has no target: the compass and map show no marker for it", qk);
          if (o.target) usedNpcs.add(o.target);
          if (o.index != null) {
            if (!Number.isInteger(o.index) || o.index < 0 || o.index > 65535) add("error", wo, "index is not a whole number from 0 to 65535", qk);
            else if (idx.has(o.index)) add("error", wo, `index ${o.index} is used twice in this quest`, qk);
            idx.add(o.index);
          }
        }
      }
      if (stages.length > 1 && stages.some((s, i) => i && isObj(s) && isObj(stages[i - 1]) && s.stage < stages[i - 1].stage)) add("warn", wq, "the stages are not in order (the journal sorts them by number)", qk);
      const setBy = new Set([firstStage(q)]);
      const sids = new Set();
      for (const [i, st] of q.starts.entries()) {
        const wst = `${wq} start '${isObj(st) && st.id ? st.id : "#" + i}'`;
        if (!isObj(st)) { add("error", wst, "is not an object", qk); continue; }
        formCount += meetingBounds(st).length;
        if (st.meeting != null && (!meetingBounds(st).length || typeof st.meeting.only !== "boolean" ||
            !q.starts.some((plan) => plan !== st && plan?.id === st.meeting.after)))
          add("error", wst, "The meeting day needs a planning start in this quest.", qk, st.id);
        formCount += (isEvent(st) ? 1 : isPrompt(st) ? 2 : 3) + (isObj(st.when) && isObj(st.when.flags) && Object.keys(st.when.flags).length ? 1 : 0) + (cooldownOf(st) ? 1 : 0);
        if (typeof st.id !== "string" || !KEY.test(st.id)) add("error", wst, "has no id (a short key: lower-case letters, digits, - and _)", qk, st.id);
        else if (sids.has(st.id)) add("error", wst, "the id is used twice in this quest", qk, st.id);
        sids.add(st.id);
        const interact = isPrompt(st), actor = isObj(m.npcs[st.npc]) ? m.npcs[st.npc] : null;
        const type = startType(actor, st), creature = type !== "npc";
        if (isInteract(st) && st.spell != null) add("warn", wst, "has both a prompt (interact) and a spell: the prompt is used", qk, st.id);
        if (!st.npc) { if (!isEvent(st)) add("error", wst, interact ? "has no actor to interact with" : "has no actor to talk to", qk, st.id, true); }
        else if (!m.npcs[st.npc]) add("error", wst, `actor '${st.npc}' is not one of the actors (${Object.keys(m.npcs).join(", ") || "none yet"})`, qk, st.id);
        else usedNpcs.add(st.npc);
        if (Object.hasOwn(st, "topicPriority")) {
          if (kindOf(st) !== "talk") add("error", wst, "topicPriority is only for Talk to starts", qk, st.id);
          else if (!Number.isFinite(st.topicPriority) || st.topicPriority < 0 || st.topicPriority > 100)
            add("error", wst, "topicPriority must be a number from 0 to 100", qk, st.id);
        }
        if (isInteract(st)) {
          if (!(typeof st.interact === "string" && st.interact.trim())) add("error", wst, 'has no word for the prompt (what the player presses, e.g. "Pet")', qk, st.id);
          else if (st.interact.length > 40) add("warn", wst, "the prompt's word is long: the activate prompt shows a word or two", qk, st.id);
          if (st.say != null || st.reply != null) add("warn", wst, "an Interact start has no dialogue: its line and reply are not used", qk, st.id);
        } else if (isSpell(st)) {
          if (!(typeof st.spell === "string" && st.spell.trim())) add("error", wst, 'has no name for the spell (what the player casts, e.g. "Pet")', qk, st.id);
          else if (st.spell.length > 40) add("warn", wst, "the spell's name is long: the magic menu shows a few words", qk, st.id);
          if (st.say != null || st.reply != null) add("warn", wst, "a spell start has no dialogue: its line and reply are not used", qk, st.id);
        } else if (isEvent(st)) {
          checkEvent(m, st, actor, scripts, cc, (level, msg) => add(level, wst, msg, qk, st.id));
        } else {
          if (actor && isCreature(actor)) add("error", wst, `${actorLabel(m, st.npc)} is a creature: creatures have no dialogue menu in Skyrim, so the line never shows. Make it a spell or an Interact start`, qk, st.id);
          else if (actor && creature) add("error", wst, `${npcName(m, st.npc)} as a ${formWords(st.when.form).toLowerCase()} has no dialogue menu, so the line never shows. Make it a spell or an Interact start`, qk, st.id);
          if (!(typeof st.say === "string" && st.say.trim())) add("error", wst, "has no line for the player to pick", qk, st.id, true);
          else if (st.say.length > 80) add("warn", wst, "the player's line is long: the dialogue menu shows about 80 characters", qk, st.id);
          if (!(typeof st.reply === "string" && st.reply.trim())) add("error", wst, "has no reply (what the actor answers)", qk, st.id, true);
          else if (st.reply.length > 1000) add("error", wst, "the reply is longer than 1000 characters", qk, st.id);
        }
        const w = st.when || {};
        if (w.form != null) {
          if (typeof w.form !== "string" || !w.form.trim()) add("error", wst, 'when.form is not a form: "human", a creature type such as "werewolf", or a race id', qk, st.id);
          else if (formType(w.form) !== "npc" && !formRace(w.form)) add("error", wst, `when.form '${w.form}': the Studio doesn't know the race of that form (it knows ${Object.keys(FORM_RACES).join(", ")}): give the race id "<plugin>|<6 hex>"`, qk, st.id);
          else if (actor && formType(w.form) !== actorType(actor) && !Object.values(m.quests).some((q2) => isObj(q2) && (q2.starts || []).some((s2) => isObj(s2) && isObj(s2.onEnd) && isObj(s2.onEnd.transform) && s2.onEnd.transform.npc === st.npc)))
            add("warn", wst, `nothing in this mod turns ${npcName(m, st.npc)} into a ${formWords(w.form).toLowerCase()} (a start's "Then ... turns into"): unless the game or another mod does, it never shows`, qk, st.id);
        }
        if (w.globals != null) {
          if (!isObj(w.globals)) add("error", wst, 'when.globals is not { "<plugin>|<6 hex>": ">=1" }', qk, st.id);
          else for (const [k, v] of Object.entries(w.globals)) {
            if (!CHAR.test(k)) add("error", wst, `when.globals: '${k}' is not a form id "<plugin>|<6 hex>"`, qk, st.id);
            for (const c of list(v)) if (!CMP.test(String(c))) add("error", wst, `when.globals '${k}': '${c}' is not a comparison`, qk, st.id);
          }
        }
        if (w.factions != null) {
          if (!isObj(w.factions)) add("error", wst, 'when.factions is not { "<plugin>|<6 hex>": ">=0" }', qk, st.id);
          else for (const [k, v] of Object.entries(w.factions)) {
            if (!CHAR.test(k)) add("error", wst, `when.factions: '${k}' is not a form id "<plugin>|<6 hex>"`, qk, st.id);
            for (const c of list(v)) if (!CMP.test(String(c))) add("error", wst, `when.factions '${k}': '${c}' is not a comparison (">=0" is "in the faction")`, qk, st.id);
          }
          if (isGroup(actor)) add("warn", wst, "when.factions on anyone of a kind: only those in the faction count", qk, st.id);
        }
        if (w.where != null) checkWhere(m, st, (level, msg) => add(level, wst, msg, qk, st.id));
        for (const k of Object.keys(w)) if (!["stage", "quests", "hour", "follower", "flags", "pairing", "form", "globals", "affection", "factions", "where"].includes(k)) add("error", wst, `when: unknown field '${k}'`, qk, st.id);
        for (const c of list(w.stage)) {
          if (!CMP.test(String(c))) add("error", wst, `when.stage '${c}' is not a comparison like ">=20", "<40" or 10`, qk, st.id);
          else { const x = parseCmp(c); if (x.op === "==" && !seen.has(x.value)) add("warn", wst, `when.stage ${x.value}: the quest has no stage ${x.value}, so the line never shows`, qk, st.id); }
        }
        if (w.quests != null) {
          if (!isObj(w.quests)) add("error", wst, 'when.quests is not { "<quest>": ">=10" }', qk, st.id);
          else for (const [k, v] of Object.entries(w.quests)) {
            if (!m.quests[k] && !CHAR.test(k)) add("error", wst, `when.quests: '${k}' is not a quest of this pack (${qkeys.join(", ")}) or a form id "<plugin>|<6 hex>"`, qk, st.id);
            for (const c of list(v)) if (!CMP.test(String(c))) add("error", wst, `when.quests '${k}': '${c}' is not a comparison`, qk, st.id);
          }
        }
        if (w.hour != null) {
          const h = w.hour;
          if (!Array.isArray(h) || h.length !== 2 || !h.every((x) => typeof x === "number" && x >= 0 && x <= 24)) add("error", wst, "when.hour is not [from, to] with hours from 0 to 24", qk, st.id);
          else if (h[0] === h[1]) add("error", wst, "when.hour: from and to are the same hour, so the line never shows", qk, st.id);
        }
        if (w.follower != null && typeof w.follower !== "boolean") add("error", wst, "when.follower is not true or false", qk, st.id);
        const startFollower = w.follower === true && typeof actor?.id === "string" && ctx.npcOf?.(actor.id)?.follower === false;
        if (startFollower) add("warn", wst, `“The actor follows the player” requires ${npcName(m, st.npc)} to follow. ${cannotFollow} Clear that condition or choose another actor.`, qk, st.id);
        if (w.flags != null) {
          if (!isObj(w.flags)) add("error", wst, 'when.flags is not { "<flag>": ">=1" }', qk, st.id);
          else for (const [k, v] of Object.entries(w.flags)) if (!CMP.test(String(v))) add("error", wst, `when.flags '${k}': '${v}' is not a comparison like ">=1" or 1`, qk, st.id);
        }
        const pairs = pairingsFor(actor, st);
        if (w.pairing != null && !pairs.includes(w.pairing))
          add("error", wst, actor && creature ? `when.pairing '${w.pairing}': ${actorLabel(m, st.npc)} is a creature, so Who is the player's sex: any, M or F`
            : CREATURE_PAIRINGS.includes(w.pairing) ? `when.pairing '${w.pairing}': ${actor ? npcName(m, st.npc) : "the actor"} is a human, so Who is one of ${PAIRINGS.join(", ")}`
            : `when.pairing '${w.pairing}' is not one of ${pairs.join(", ")}`, qk, st.id);
        else if (w.pairing && w.pairing !== "any" && !creature && !isGroup(actor) && isObj(m.npcs[st.npc]) && typeof m.npcs[st.npc].female === "boolean" && !pairSexes(w.pairing).includes(m.npcs[st.npc].female ? "F" : "M"))
          add("error", wst, `${npcName(m, st.npc)} is ${m.npcs[st.npc].female ? "a woman" : "a man"}, so "${PAIRING_WORDS[w.pairing]}" never happens with them: the line never shows`, qk, st.id);
        // the stories, their versions and the pairing
        if (st.stories != null && st.story != null) add("error", wst, 'has both "story" and "stories": keep one (a list in "stories")', qk, st.id);
        if (st.stories != null && !(Array.isArray(st.stories) && st.stories.every((x) => typeof x === "string" && x))) add("error", wst, "stories is not a list of story ids", qk, st.id);
        if (Array.isArray(st.stories) && !st.stories.length) add("warn", wst, "stories is an empty list: no story plays", qk, st.id);
        if (Array.isArray(st.stories) && new Set(st.stories).size !== st.stories.length) add("warn", wst, "a story is in the list twice", qk, st.id);
        if (st.pick != null && !["first", "menu"].includes(st.pick)) add("error", wst, `pick '${st.pick}' is not "first" (the first that can play) or "menu" (the player picks)`, qk, st.id);
        if (st.pick === "menu" && storiesOf(st).length < 2) add("warn", wst, "a menu with one story: the story plays without one", qk, st.id);
        const plays = storiesOf(st);
        const summons = checkSummon(st.summon, (msg) => add("error", wst, msg, qk, st.id), m, ctx);
        const earlier = Object.values(m.quests).filter(isObj).flatMap((quest) => quest.starts).filter((other) => isObj(other) && other !== st).flatMap((other) =>
          [summonList(other.summon).filter((x) => !storiesOf(other).length || x?.dismiss === "never"),
            ...endEffects(other).map((e) => summonList(e.summon))]);
        const matchesBase = (x, id) => typeof x?.base === "string" && x.base.toLowerCase() === id.toLowerCase();
        const matchesRole = (x, role, id) => x?.as === role && (typeof id !== "string" || matchesBase(x, id));
        const expected = plays.flatMap((id) => (groups[id] || [id]).flatMap((v) =>
          Object.entries(cc?.effective(scripts, scripts[v])?.cast || {})));
        const earlierBatches = earlier.filter((batch) => batch.some((x) => expected.some(([role, c]) => matchesRole(x, role, c?.id))));
        const hasSummons = summons.length > 0 || earlierBatches.length > 0;
        const summoned = (role, id) => summons.some((x) => matchesBase(x, id)) ||
          earlierBatches.some((batch) => batch.some((x) => matchesRole(x, role, id)));
        for (const sid of plays) {
          const s = scripts[sid];
          if (!isObj(s)) { add("error", wst, `story '${sid}' is not in this pack` + (Object.keys(scripts).length ? ` (${Object.keys(scripts).slice(0, 12).join(", ")})` : ""), qk, st.id); continue; }
          if (!cc) continue;
          const e = cc.effective(scripts, s);
          const trig = e.trigger == null ? ["manual"] : list(e.trigger);
          if (trig.length && trig.every((t) => t === "test")) add("error", wst, `story '${sid}' is a dev test (trigger "test"): a quest can't start it`, qk, st.id);
          // a story a quest starts that is also "manual" shows as a Play button too: often not meant
          if (trig.includes("manual") && !trig.includes("quest")) add("warn", wst, `story '${sid}' also appears in the panel. For quest-only playback, open the story's Settings and select only “When a quest or mod starts it”`, qk, st.id);
          const cast = isObj(e.cast) ? e.cast : {};
          const ids = Object.values(cast).filter((r) => isObj(r) && typeof r.id === "string" && r.id !== "player" && !r.optional).map((r) => r.id.toLowerCase());
          const solo = (() => { const sl = cc.pairingSlots(e.pairing); return !!sl && sl.length === 1; })();
          if (!hasSummons && !solo && actor && ids.length && !(actor.id && ids.includes(actor.id.toLowerCase()))) {
            add(plays.length === 1 ? "error" : "warn", wst, `${storyName(sid)} is written for ${ids.map(actorName).join(", ")}. This start uses ${npcName(m, st.npc)}. Change the start’s Actor or the story’s cast.`, qk, st.id);
          }
          const versions = s.versionOf ? [sid] : groups[sid] || [sid];
          if (summons.length) {
            for (const x of summons) {
              const base = cast[x.as]?.id;
              if (typeof base === "string" && base.toLowerCase() !== x.base.toLowerCase())
                add("error", wst, `Summon casts ${x.as} as ${x.base}, but ${storyName(sid)} names ${base}. Make the actor bases match or leave the role unnamed.`, qk, st.id);
            }
          }
          const followers = new Map(versions.flatMap((id) => cc.unrecruitableFollowers(cc.effective(scripts, scripts[id]), ctx.npcOf)));
          if (startFollower) followers.delete(actor.id.toLowerCase());
          for (const [, name] of followers) {
            const whose = versions.length > 1 ? `a version of ${storyName(sid)}` : storyName(sid);
            add("warn", wst, `“Following you” in ${whose} requires ${name} to follow. ${cannotFollow} Clear the follower rule in Conditions or choose another actor.`, qk, st.id);
          }
          // the rest of the cast comes along when it is near the player (OStimVN.dll looks for it); without
          // requires.nearby the story can't say how near, and the player isn't told why it doesn't play
          const near = isObj(e.requires) && isObj(e.requires.nearby) ? e.requires.nearby : {};
          const loose = Object.entries(cast).filter(([r, x]) => isObj(x) && typeof x.id === "string" && x.id !== "player" && !x.optional && !(actor && actor.id && x.id.toLowerCase() === actor.id.toLowerCase()) && !(r in near) && !summoned(r, x.id.toLowerCase())).map(([, x]) => actorName(x.id));
          if (ids.length > 1 && loose.length) add("warn", wst, `${storyName(sid)} also needs ${loose.join(", ")}. The start brings ${npcName(m, st.npc)}, and the others must be near the player. Add them under “Must be near the player” in Conditions so the player knows who needs to be there.`, qk, st.id, false, sid);
        }
        if (hasSummons && cc && plays.some((id) => isObj(scripts[id]))) {
          const spawned = summons.map((x) => summonActor(m, x, ctx));
          const possibleKept = [[], ...earlierBatches].map((batch) => Object.fromEntries(batch
            .filter((x) => typeof x?.base === "string" && CHAR.test(x.base))
            .map((x) => [x.as, summonActor(m, x, ctx)])));
          const npcSex = actor?.female === true ? "F" : actor?.female === false ? "M" : "*";
          const gated = pairSexes(w.pairing);
          const playerSexes = ["M", "F"].filter((sex) => {
            if (["M", "F"].includes(w.pairing)) return sex === w.pairing;
            if (!gated) return true;
            const other = gated.findIndex((s) => s === sex);
            return other >= 0 && (npcSex === "*" || gated[1 - other] === npcSex);
          });
          const failed = playerSexes.filter((playerSex) => !possibleKept.some((keptSummons) => {
            if (!spawned.length && !Object.keys(keptSummons).length) return false;
            return plays.some((id) => storyFits(scripts, id, { ...ctx, summoned: spawned, keptSummons, playerSex,
              npcType: type, npcId: actor?.id, npcSex, anyFlags: true, anyWhere: true }).id);
          }));
          if (failed.length && failed.length === playerSexes.length) {
            const actors = spawned.concat(possibleKept.flatMap(Object.values));
            const names = [...new Set(actors.map((a) => a.type && a.type !== "npc" ? typeWords(a.type).toLowerCase() : a.name))].join(", ");
            const knownScenes = Object.keys(ctx.scenes || {}).length > 0;
            add("warn", wst, `No ${knownScenes ? "scene" : "version"} fits ${names} and the rest of this cast. Choose a compatible scene or add a fallback.`, qk, st.id);
          } else if (failed.length) {
            const story = plays.length === 1 ? `${storyName(plays[0])} has no version` : "none of the stories has a version";
            add("warn", wst, `${story} for a ${failed[0] === "F" ? "female" : "male"} player with this cast. Change Who or add a version.`, qk, st.id);
          }
        }
        if (!hasSummons && cc && plays.length && plays.every((x) => isObj(scripts[x])) && actor) {
          // each player the start shows for should find a story with a version for them and this actor (its form here)
          const npcSex = actor.female === true ? "F" : actor.female === false ? "M" : "";
          const sexWord = (x) => (x === "M" ? "male" : "female");
          const fits = (ps, ns) => plays.some((sid) => storyFits(scripts, sid, { playerSex: ps, npcSex: ns || "*", npcType: type, npcId: actor.id, anyFlags: true, anyWhere: true }).id);
          const one = plays.length === 1 ? `${storyName(plays[0])} has no` : "none of the stories has a";
          if (creature) {
            const tw = typeWords(type).toLowerCase(), label = isCreature(actor) ? actorLabel(m, st.npc) : `${npcName(m, st.npc)} as a ${tw}`;
            const ps = w.pairing === "M" || w.pairing === "F" ? [w.pairing] : ["M", "F"];
            const miss = ps.filter((x) => !fits(x, npcSex));
            if (miss.length === ps.length) add("warn", wst, `${one} version for ${ps.length === 1 ? `a ${sexWord(ps[0])} player` : "a player"} with ${label} (a ${npcSex ? sexWord(npcSex) + " " : ""}${tw}): it would not play. Add a version (Stories, Who: Human + ${typeWords(type)}) or change Who`, qk, st.id);
            else if (miss.length === 1) add("warn", wst, `${one} version for a ${sexWord(miss[0])} player with ${label}: the ${interact ? (isSpell(st) ? "spell works" : "prompt shows") : "line shows"} for them, but no story would play. Set Who, or add a version`, qk, st.id);
          } else {
            const sexes = pairSexes(w.pairing || "any");
            if (sexes) {
              const player = sexes.length === 2 && npcSex ? (sexes[0] === npcSex ? sexes[1] : sexes[1] === npcSex ? sexes[0] : null) : sexes[0];
              if (!(npcSex && player == null)) {
                const tries = player ? [[player, npcSex]] : [[sexes[0], sexes[1]], [sexes[1], sexes[0]]];
                if (!tries.some(([a, b]) => fits(a, b))) add("warn", wst, `${one} version for ${PAIRING_WORDS[w.pairing].toLowerCase()}: it would not play. Add a version (Stories, Who) or change Who`, qk, st.id);
              }
            } else {
              const miss = ["M", "F"].filter((ps) => !fits(ps, npcSex));
              if (miss.length === 1) add("warn", wst, `${one} version for a ${sexWord(miss[0])} player with ${npcName(m, st.npc)}: the ${interact ? (isSpell(st) ? "spell works" : "prompt shows") : "line shows"} for them, but no story would play. Set Who, or add a version`, qk, st.id);
              else if (miss.length === 2) add("warn", wst, `${one} version that fits ${npcName(m, st.npc)}. Check the story’s cast and pairing, or add a version for this actor.`, qk, st.id);
            }
          }
        }
        checkCooldownAffection(m, st, wst, add, qk);
        checkEnd(m, st.onEnd || {}, "onEnd", wst, add, qk, st.id, seen, setBy, ctx);
        if (st.endings != null) {
          if (!isObj(st.endings)) add("error", wst, 'endings is not { "<end beat>": { ...end effects } }', qk, st.id);
          else {
            const endIds = new Set();
            for (const sid of plays) {
              const parent = scripts[sid]?.versionOf;
              const members = groups[typeof parent === "string" ? parent : sid];
              for (const id of Array.isArray(members) ? members : [sid]) {
                const beats = scripts[id]?.beats;
                for (const [bid, b] of Object.entries(isObj(beats) ? beats : {})) if (isObj(b) && b.end === true) endIds.add(foldBeatId(bid));
              }
            }
            for (const [beat, en] of Object.entries(st.endings)) {
              if (!isObj(en)) { add("error", wst, `endings.${beat} is not an object of end effects (like onEnd)`, qk, st.id); continue; }
              checkEnd(m, en, `endings.${beat}`, wst, add, qk, st.id, seen, setBy, ctx);
              if (!endIds.has(foldBeatId(beat))) add("warn", wst, `endings.${beat}: no end beat '${beat}' in the start's stories or their versions`, qk, st.id);
            }
          }
        }
        const e = st.onEnd || {};
        if (!plays.length && endEffects(st).some((e) => e.resultFlags != null))
          add("error", wst, "resultFlags needs a story that can reach a completed ending", qk, st.id);
        if (!plays.length && e.stage == null && !e.complete && !e.quests && !e.flags && !st.summon && !e.summon && !e.transform && e.turnBack == null && !e.affection && !e.globals) add("warn", wst, isEvent(st) ? "has no story and changes nothing: the event does nothing" : interact ? "has no story and changes nothing: the prompt does nothing" : "has no story and changes nothing: the actor only answers", qk, st.id);
        if (Object.hasOwn(st, "follow") && typeof st.follow !== "boolean") add("error", wst, "follow must be true or false", qk, st.id);
        if (st.refuse != null && typeof st.refuse !== "string") add("error", wst, "refuse is not text", qk, st.id);
        if (st.parallelStages != null && (typeof st.parallelStages !== "boolean" || (st.parallelStages && !isStageOnlyEvent(st))))
          add("error", wst, "parallelStages needs an event with no story and only stage or quests end effects", qk, st.id);
        if (Object.hasOwn(st, "holdCast") && typeof st.holdCast !== "boolean") add("error", wst, "holdCast must be true or false", qk, st.id);
        for (const k of Object.keys(st)) if (!["id", "npc", "say", "reply", "topicPriority", "interact", "spell", "on", "at", "event", "parallelStages", "story", "stories", "pick", "refuse", "follow", "holdCast", "when", "onEnd", "endings", "fids", "cooldown", "meeting", "summon"].includes(k)) add("warn", wst, `unknown field '${k}'`, qk, st.id);
      }
      // other quests' starts may move this one on too
      for (const q2 of Object.values(m.quests)) for (const st of (isObj(q2) && q2.starts) || []) if (isObj(st)) for (const en of [st.onEnd].concat(isObj(st.endings) ? Object.values(st.endings) : [])) if (isObj(en) && isObj(en.quests) && en.quests[qk] != null) setBy.add(en.quests[qk]);
      for (const s of stagesOf(q)) if (!setBy.has(s.stage)) add("warn", `${wq} stage ${s.stage}`, "nothing moves the quest to this stage: give a start's \"After the story\" this stage", qk);
      if (q.startsWithGame === false && !isObj(q.startsAfter) && ![...Object.values(m.quests)].some((q2) => isObj(q2) && (q2.starts || []).some((st) => isObj(st) && isObj(st.onEnd) && isObj(st.onEnd.quests) && st.onEnd.quests[qk] != null)))
        add("warn", wq, "doesn't start with the game and no start of another quest sets its stage: it never starts", qk);
      if (q.starts.some(isInteract)) formCount += 1;
      if (!q.starts.length) add("warn", wq, "has no starts: nothing in game leads the player to it", qk);
    }
    const idKey = (id) => typeof id === "string" ? id.toLowerCase() : "";
    const castIds = new Set(Object.values(scripts).flatMap((s) => Object.values(s?.cast || {}).map((c) => idKey(c?.id))));
    for (const [k, npc] of Object.entries(m.npcs)) {
      if (!usedNpcs.has(k) && !(npc?.id && castIds.has(idKey(npc.id))))
        add("warn", `actor '${k}'`, "is not used by a quest start, objective, or story cast", "", "");
    }
    questHints(m, scripts, cc, add);
    formCount += affectionActors(m).length;
    if (formCount > LAST_ID - FIRST_ID + 1) add("error", "quests.json", `needs ${formCount} records; a light plugin holds ${LAST_ID - FIRST_ID + 1}`);
    return done(items);
  }
  // words in a story's opening that name a time of day or a place (questHints); kept narrow, so they rarely misfire
  const TIME_WORDS = /\b(good morning|this morning|morning|dawn|sunrise|breakfast|good evening|this evening|evening|dusk|sunset|tonight|midnight)\b/i;
  const PLACE_WORDS = /\b((?:her|his|the|my|your) stall|the market|the marketplace|the inn|the tavern)\b/i;
  /** how the quests play (warnings only, each with a way out): affection that nothing reads, two meetings that can
      play back to back, and opening lines that name a time or a place the start doesn't check */
  function questHints(m, scripts, cc, add) {
    const starts = [];
    for (const [qk, q] of Object.entries(m.quests)) if (isObj(q)) for (const st of q.starts || []) if (isObj(st) && typeof st.id === "string") starts.push([qk, st]);
    // affection that goes up or down but that no start reads and no rank turns into anything
    const read = new Set(starts.filter(([, st]) => isObj(st.when) && st.when.affection != null).map(([, st]) => st.npc));
    const said = new Set();
    for (const [qk, st] of starts) for (const e of endEffects(st)) for (const k of isObj(e.affection) ? Object.keys(e.affection) : []) {
      const n = m.npcs[k];
      if (!isObj(n) || read.has(k) || said.has(k) || (isObj(n.affection) && isObj(n.affection.ranks) && Object.keys(n.affection.ranks).length)) continue;
      said.add(k);
      add("warn", `quest '${qk}' start '${st.id}'`, `changes ${npcName(m, k)}'s affection, but no start checks it (when.affection) and the actor has no affection ranks: the player sees "${npcName(m, k)} liked that." and nothing else changes. Gate a later meeting or the warm ending on it (when.affection ">=3"), or give the actor ranks`, qk, st.id);
    }
    // three talk meetings with one actor in a row, each one's end setting the stage the next needs, and nothing waiting
    // between (no day count, hour, flag or place): the whole relationship can happen in a minute. Two in a row is
    // often one visit (a walk, then the night), so it is left alone
    const meeting = (st) => !isEvent(st) && !isPrompt(st) && !!st.npc && storiesOf(st).length > 0;
    const before = (qk, b) => {
      const w = isObj(b.when) ? b.when : {}, stg = list(w.stage).map(String);
      if (!meeting(b) || !stg.length || !stg.every((c) => CMP.test(c)) || w.flags != null || w.hour != null || w.globals != null || w.quests != null || w.factions != null || w.affection != null || (isObj(w.where) && w.where.places != null)) return null;
      const a = starts.find(([qa, x]) => qa === qk && x !== b && meeting(x) && x.npc === b.npc &&
        endEffects(x).some((e) => Number.isInteger(e.stage) && stg.every((c) => { const p = parseCmp(c); return compare(e.stage, p.op, p.value); })));
      return a ? a[1] : null;
    };
    for (const [qk, c] of starts) {
      const b = before(qk, c), a = b && before(qk, b);
      if (a && a !== c) add("warn", `quest '${qk}' start '${c.id}'`, `'${a.id}', '${b.id}' and '${c.id}' can play one right after the other: the same actor, each one's end sets the stage the next needs, and nothing waits between. For meetings on other days: the "N days between two starts" recipe (an hour event that counts mornings; when.flags on the later start), or when.hour. Keep it if they are one visit`, qk, c.id);
    }
    // the opening names a time of day or a place that the start doesn't check: the narrator's lines in the first beat
    // ("A quiet morning at her stall"), and a greeting anywhere in it or in the actor's reply. What people say about
    // later ("come find me tonight") is left alone
    const text = (t) => (typeof t === "string" ? t : isObj(t) ? String(t.en || Object.values(t)[0] || "") : "");
    const GREETING = /\b(good morning|good evening)\b/i;
    for (const [qk, st] of starts) {
      const plays = storiesOf(st).map((sid) => (isObj(scripts[sid]) && cc ? cc.effective(scripts, scripts[sid]) : scripts[sid])).filter(isObj);
      if (!plays.length) continue;
      const first = [].concat(...plays.map((s) => (isObj(s.beats) && isObj(s.beats[s.start]) && Array.isArray(s.beats[s.start].say) ? s.beats[s.start].say.filter(isObj) : [])));
      const told = first.filter((l) => (l.who || "narrator") === "narrator").map((l) => text(l.text)).join("\n");
      const greet = GREETING.exec([text(st.reply)].concat(first.map((l) => text(l.text))).join("\n"));
      const w = isObj(st.when) ? st.when : {}, rq = (s) => (isObj(s.requires) ? s.requires : {});
      const tm = TIME_WORDS.exec(told) || greet, pl = PLACE_WORDS.exec(told);
      if (tm && w.hour == null && !(isEvent(st) && (st.on === "hour" || st.on === "wake")) && !plays.every((s) => rq(s).hour != null))
        add("warn", `quest '${qk}' start '${st.id}'`, `the opening says "${tm[1]}". This start can play at any time of day. Set “Only at certain hours” under More conditions or revise the opening so it fits any time.`, qk, st.id);
      if (pl && !(isObj(w.where) && (w.where.places != null || w.where.indoors != null)) && !(isEvent(st) && st.on === "arrive") && !plays.every((s) => isObj(rq(s).where)))
        add("warn", `quest '${qk}' start '${st.id}'`, `the opening says "${pl[1]}". This start can play anywhere the player meets the actor. Choose a place under Where or revise the opening so it fits anywhere.`, qk, st.id);
    }
  }
  const summonList = (value) => value === undefined ? [] : Array.isArray(value) ? value : [value];
  function summonBases(model) {
    const starts = Object.values(model?.quests || {}).flatMap((q) => q?.starts || []).filter(isObj);
    return [...new Set(starts.flatMap((st) => [st, ...endEffects(st)]).flatMap((e) => summonList(e?.summon))
      .map((item) => item?.base).filter((base) => typeof base === "string" && CHAR.test(base)))];
  }
  function summonWords(m, value, labelOf) {
    return summonList(value).map((s) => {
      const label = (labelOf?.(s?.base) || s?.as?.replace(/[-_]/g, " ") || "creature").toLowerCase();
      const at = s?.at;
      const anchor = at && at !== "player" ? m.npcs[at]?.name || at : "the player";
      return `Then ${/^[aeiou]/.test(label) ? "an" : "a"} ${label} appears near ${anchor}`;
    }).join(", ");
  }

  function summonActor(m, item, ctx) {
    const npc = ctx.npcOf?.(item.base) || Object.values(m.npcs).find((n) => n?.id?.toLowerCase() === item.base.toLowerCase());
    const type = npc ? String(npc.type || guessType(npc.raceEditorId, ctx.actorTypes) || guessType(npc.race, ctx.actorTypes) || "npc").toLowerCase() : "";
    return { id: item.base, summonRole: item.as, name: npc?.name || item.as, type,
      sex: type !== "npc" || npc?.female == null ? "*" : npc.female ? "F" : "M", dismiss: item.dismiss || "end" };
  }

  // Choose the version and the actors it actually uses before applying the quest's end effects.
  function summonStoryFits(scripts, storyId, ctx) {
    const cc = checkCore(), raw = scripts[storyId];
    if (!isObj(raw)) return { id: "", why: "unknown-script" };
    const ids = raw.versionOf ? [storyId] : cc.groups(scripts)[storyId] || [storyId];
    const candidates = ids.concat(ids.map((id) => scripts[id]?.soloFallback).filter((id) => scripts[id]?.versionOf === (raw.versionOf || storyId)));
    const knownScenes = Object.keys(ctx.scenes || {}).length > 0;
    let why = "cast";
    for (const id of new Set(candidates)) {
      const s = cc.effective(scripts, scripts[id]);
      if (!ctx.anyFlags && Object.entries(s.requires?.flags || {}).some(([k, c]) => {
        const x = parseCmp(c);
        return !compare(+ctx.flags?.[k] || 0, x.op, x.value);
      })) { why = "flags"; continue; }
      if (!ctx.anyWhere && s.requires?.where && !whereFits(s.requires.where, ctx.where)) { why = "where"; continue; }
      const player = { player: true, id: "player", type: "npc", sex: ctx.playerSex || "*" };
      const actors = [];
      const pairing = cc.pairingSlots(s.pairing);
      const opening = cc.firstScene(s, ctx.scenes);
      const slots = opening ? cc.sceneSlots(opening[1]) : null;
      const count = pairing?.length || slots?.length || Math.max(1, Number(!s.watch) + cc.castRoles(s).length);
      const pool = (ctx.summoned || []).concat(ctx.npcId ? [{ id: ctx.npcId, name: ctx.npcName, type: ctx.npcType, sex: ctx.npcSex }] : []);
      const remaining = (pairing || slots || []).slice();
      const add = (actor, role) => {
        if (!actor) return;
        // With no actor index, the authored slots can identify an otherwise unknown actor.
        const position = s.setup?.positions?.indexOf(role);
        const types = new Set(remaining.map((sl) => sl.type));
        const type = actor.type || (slots || pairing)?.[position]?.type || (types.size === 1 ? remaining[0].type : "npc");
        const bound = { ...actor, type, sex: type === "npc" ? actor.sex : "*" };
        actors.push(bound);
        const i = remaining.findIndex((sl) => cc.actorFits(sl, bound));
        if (i >= 0) remaining.splice(i, 1);
      };
      if (!s.watch) add(player, "player");
      const take = (test) => {
        const i = pool.findIndex(test);
        return i >= 0 ? pool.splice(i, 1)[0] : null;
      };
      const kept = ctx.keptSummons || {};
      const takeNamed = (role, base) => {
        const spawned = pool.find((a) => a.summonRole === role);
        const named = spawned || (Object.hasOwn(kept, role) ? kept[role] : null);
        if (!named || (base && named.id.toLowerCase() !== base)) return null;
        return spawned ? take((a) => a === spawned) : { ...named, kept: true };
      };
      if (count > actors.length) {
        const roles = cc.castRoles(s);
        for (const role of roles.filter((r) => s.cast[r]?.id)) {
          const base = s.cast[role].id.toLowerCase();
          const actor = takeNamed(role, base) || take((a) => a.id.toLowerCase() === base);
          const npc = ctx.npcOf?.(base);
          add(actor || (!s.cast[role].optional && npc ? { id: base, name: npc.name, type: npc.type || guessType(npc.raceEditorId || npc.race, ctx.actorTypes) || "npc",
            sex: npc.female === true ? "F" : npc.female === false ? "M" : "*" } : null), role);
        }
        const unnamed = roles.filter((r) => !s.cast[r]?.id);
        for (const role of unnamed) add(takeNamed(role) ||
          take((a) => !unnamed.includes(a.summonRole) && remaining.some((sl) => !a.type || cc.actorFits(sl, a))) ||
          take((a) => !unnamed.includes(a.summonRole)), role);
        while (actors.length < count && pool.length) add(take((a) => remaining.some((sl) => !a.type || cc.actorFits(sl, a))) || pool.shift());
      }
      const seat = cc.seatOrder(s, actors, { pairing: cc.seatedSlots(scripts, scripts[id], ctx.scenes), start: slots });
      if (seat.why) { why = seat.why; continue; }
      if (knownScenes && !opening) {
        const furniture = s.setup?.furniture;
        const type = typeof furniture === "string" ? furniture : furniture?.type;
        const fits = [...cc.indexPerms(actors.length)].some((order) => cc.fallbackOpening(ctx.scenes, order.map((i) => actors[i]), type));
        if (!fits) { why = "scenes"; continue; }
      }
      return { id, why: "", solo: !s.watch && actors.length === 1, actors, roles: seat.roles };
    }
    return { id: "", why };
  }

  function summonRoleIssue(role, used) {
    if (role == null || role === "") return "Enter a cast role, such as flame.";
    if (typeof role !== "string" || !KEY.test(role))
      return "Start the cast role with a lowercase letter. Use up to 32 lowercase letters, digits, hyphens or underscores.";
    if (role === "player") return "Choose a cast role other than player.";
    if (used) return "This cast role is already used in this summon list.";
    return "";
  }

  // Validate the batch in order because each placement can use an earlier one as its anchor.
  function checkSummon(value, error, m, ctx = {}) {
    if (value === undefined) return [];
    const entries = summonList(value);
    if (entries.length < 1 || entries.length > 4) {
      error("summon must be an object or an array of 1 to 4 summons");
      return [];
    }
    const seen = new Set();
    const anchors = new Set(["player", ...Object.keys(m.npcs)]);
    return entries.filter((item, index) => {
      const where = Array.isArray(value) ? `summon[${index}]` : "summon";
      if (!isObj(item)) { error(`${where} must be an object`); return false; }
      const { base, as, at, fx, dismiss } = item;
      const extra = Object.keys(item).filter((k) => !["base", "as", "at", "fx", "dismiss"].includes(k));
      if (extra.length) error(`${where} has unknown fields: ${extra.join(", ")}`);
      if (typeof base !== "string" || !CHAR.test(base)) {
        error(`${where}: choose an actor base from an enabled plugin (plugin|6 hex digits).`);
        return false;
      }
      if (ctx.missingNpc?.(base)) { error(`${where}: ${base} is not an actor base in this load order. Choose the creature again or enable its plugin.`); return false; }
      const roleIssue = summonRoleIssue(as, seen.has(as));
      if (roleIssue) {
        error(`${where}: ${roleIssue}`);
        return false;
      }
      if (at !== undefined && !anchors.has(at))
        error(`${where}: ${at} is unavailable here. Choose the player, a quest actor or an earlier summon.`);
      if (fx !== undefined && !["conjure", "none"].includes(fx)) error(`${where}.fx must be conjure or none`);
      if (dismiss !== undefined && !["end", "never"].includes(dismiss)) error(`${where}.dismiss must be end or never`);
      seen.add(as);
      anchors.add(as);
      return true;
    });
  }

  /** a start's end effects (onEnd, or one of its endings): their form ids, stages and fields */
  const resultFlagOk = (value) => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
  function checkEnd(m, e, where, wst, add, qk, sid, seen, setBy, ctx) {
    checkSummon(e.summon, (msg) => add("error", wst, `${where}: ${msg}`, qk, sid), m, ctx);
    if (e.globals != null) {
      if (!isObj(e.globals)) add("error", wst, where + '.globals is not { "<plugin>|<6 hex>": 1 | "+1" | "days+3" }', qk, sid);
      else for (const [k, v] of Object.entries(e.globals)) {
        if (!CHAR.test(k)) add("error", wst, `${where}.globals: '${k}' is not a global's form id "<plugin>|<6 hex>"`, qk, sid);
        if (!globalSetOk(v)) add("error", wst, `${where}.globals '${k}': ${JSON.stringify(v)} is not a number, "+1" / "-1", or "days+3" (the days passed plus 3)`, qk, sid);
      }
    }
    for (const k of Object.keys(e)) if (!["stage", "complete", "quests", "flags", "resultFlags", "transform", "turnBack", "affection", "globals", "summon"].includes(k)) add("error", wst, `${where}: unknown field '${k}'`, qk, sid);
    if (e.transform != null) {
      const t = e.transform;
      if (!isObj(t)) add("error", wst, where + '.transform is not { "npc": "<actor>", "into": "werewolf" }', qk, sid);
      else {
        if (!m.npcs[t.npc]) add("error", wst, `${where}.transform: '${t.npc}' is not one of the actors`, qk, sid);
        else if (isGroup(m.npcs[t.npc])) add("error", wst, `${where}.transform: '${t.npc}' is anyone of a kind: only one character can turn`, qk, sid);
        else if (isCreature(m.npcs[t.npc])) add("error", wst, `${where}.transform: ${actorLabel(m, t.npc)} is a creature already: give the actor the kind Human, and the start that needs the beast form "Only as a ${typeWords(actorType(m.npcs[t.npc])).toLowerCase()}"`, qk, sid);
        if (typeof t.into !== "string" || !t.into || formType(t.into) === "npc" && !CHAR.test(t.into)) add("error", wst, `${where}.transform.into '${t.into == null ? "" : t.into}' is not a form: ${Object.keys(FORM_RACES).join(", ")} or a race id "<plugin>|<6 hex>"`, qk, sid);
        else if (!formRace(t.into)) add("error", wst, `${where}.transform.into '${t.into}': the Studio doesn't know its race (it knows ${Object.keys(FORM_RACES).join(", ")}): give the race id`, qk, sid);
        if (t.back != null && typeof t.back !== "boolean") add("error", wst, where + ".transform.back is not true or false", qk, sid);
        if (t.as != null && !(typeof t.as === "string" && /^[a-z0-9_ -]{1,64}$/i.test(t.as))) add("error", wst, where + ".transform.as is not an OStim actor type", qk, sid);
        const rq = t.requires;
        if (rq != null) {
          if (!isObj(rq)) add("error", wst, where + ".transform.requires is not { quests, globals, property }", qk, sid);
          else {
            for (const k of Object.keys(rq)) if (!["quests", "globals", "property"].includes(k)) add("error", wst, `${where}.transform.requires: unknown field '${k}'`, qk, sid);
            for (const part of ["quests", "globals"]) for (const [k, v] of Object.entries(isObj(rq[part]) ? rq[part] : {})) {
              if (!CHAR.test(k) && !(part === "quests" && m.quests[k])) add("error", wst, `${where}.transform.requires.${part}: '${k}' is not a form id "<plugin>|<6 hex>"`, qk, sid);
              for (const c of list(v)) if (!CMP.test(String(c))) add("error", wst, `${where}.transform.requires.${part} '${k}': '${c}' is not a comparison`, qk, sid);
            }
            const pr = rq.property;
            if (pr != null && !(isObj(pr) && CHAR.test(String(pr.quest)) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(pr.script)) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(pr.name)) && ["boolean", "number"].includes(typeof (pr.value === undefined ? true : pr.value))))
              add("error", wst, where + '.transform.requires.property is not { "quest": "<plugin>|<6 hex>", "script": "ScriptName", "name": "Property", "value": true }', qk, sid);
          }
        }
      }
    }
    for (const k of list(e.turnBack)) if (!m.npcs[k]) add("error", wst, `${where}.turnBack: '${k}' is not one of the actors`, qk, sid);
    if (e.stage != null) {
      if (!Number.isInteger(e.stage) || !seen.has(e.stage)) add("error", wst, `${where}.stage ${e.stage} is not a stage of this quest (${[...seen].join(", ")})`, qk, sid);
      else setBy.add(e.stage);
    }
    if (e.complete != null && typeof e.complete !== "boolean") add("error", wst, where + ".complete is not true or false", qk, sid);
    if (e.quests != null) {
      if (!isObj(e.quests)) add("error", wst, where + '.quests is not { "<quest>": <stage> }', qk, sid);
      else for (const [k, v] of Object.entries(e.quests)) {
        if (CHAR.test(k)) { if (!Number.isInteger(v) || v < 0 || v > 65535) add("error", wst, `${where}.quests '${k}': ${JSON.stringify(v)} is not a stage number`, qk, sid); }
        else if (!m.quests[k]) add("error", wst, `${where}.quests: '${k}' is not a quest of this pack, nor another mod's quest "<plugin>|<6 hex>"`, qk, sid);
        else if (!Number.isInteger(v) || !stageOf(m.quests[k], v)) add("error", wst, `${where}.quests: quest '${k}' has no stage ${v}`, qk, sid);
      }
    }
    if (e.flags != null) {
      if (!isObj(e.flags)) add("error", wst, where + '.flags is not { "<flag>": 1 | "+1" | "-1" }', qk, sid);
      else for (const [k, v] of Object.entries(e.flags)) if (!(Number.isInteger(v) || SETS.test(String(v)))) add("error", wst, `${where}.flags '${k}': ${JSON.stringify(v)} is not a whole number or "+1" / "-1"`, qk, sid);
    }
    if ("resultFlags" in e) {
      if (!isObj(e.resultFlags)) add("error", wst, where + '.resultFlags must be an object of integer values', qk, sid);
      else for (const [key, value] of Object.entries(e.resultFlags))
        if (!key || key !== foldBeatId(key) || !resultFlagOk(value))
          add("error", wst, `${where}.resultFlags: '${key}' needs a nonempty name without ASCII uppercase letters and a signed 32-bit integer value`, qk, sid);
    }
  }
  /** a start's cooldown, when.affection and onEnd.affection */
  function checkCooldownAffection(m, st, wst, add, qk) {
    if (st.cooldown != null && !cooldownOf(st)) add("error", wst, `cooldown ${JSON.stringify(st.cooldown)} is not "once" or a number of hours above 0 (24: once a day)`, qk, st.id);
    else if (typeof st.cooldown === "number" && st.cooldown > 24 * 365) add("warn", wst, `cooldown ${st.cooldown} hours is more than a game year: use "once"`, qk, st.id);
    const w = st.when || {}, e = st.onEnd || {};
    if (w.affection != null) {
      const bad = cmpList(w.affection).filter((c) => !CMP.test(c));
      if (bad.length) add("error", wst, `when.affection '${bad[0]}' is not a comparison like ">=3"`, qk, st.id);
      else if (!st.npc || !m.npcs[st.npc]) { /* the actor check says it */ }
      else {
        const raised = Object.values(m.quests).some((q2) => isObj(q2) && (q2.starts || []).some((s2) => isObj(s2) && endEffects(s2).some((e) => isObj(e.affection) && e.affection[st.npc] != null)));
        const needs = cmpList(w.affection).some((c) => { const x = parseCmp(c); return !compare(0, x.op, x.value); });
        if (needs && !raised) add("warn", wst, `nothing in this mod changes ${npcName(m, st.npc)}'s affection (a start's "When the story reaches its end": affection), so it stays 0 and the ${isPrompt(st) ? "start" : "line"} never shows`, qk, st.id);
      }
    }
    if (e.affection != null) {
      if (!isObj(e.affection)) add("error", wst, 'onEnd.affection is not { "<actor>": "+1" }', qk, st.id);
      else for (const [k, v] of Object.entries(e.affection)) {
        if (!m.npcs[k]) add("error", wst, `onEnd.affection: '${k}' is not one of the actors`, qk, st.id);
        else if (isGroup(m.npcs[k]) && k !== st.npc) add("error", wst, `onEnd.affection: '${k}' is anyone of a kind: only the start's own actor (the one the player met) can be changed`, qk, st.id);
        if (!(Number.isInteger(v) || SETS.test(String(v)))) add("error", wst, `onEnd.affection '${k}': ${JSON.stringify(v)} is not a whole number or "+1" / "-1"`, qk, st.id);
        else if (Number.isInteger(v) && (v < 0 || v > AFFECTION_MAX)) add("error", wst, `onEnd.affection '${k}': ${v} is outside 0 to ${AFFECTION_MAX}`, qk, st.id);
      }
    }
  }
  /** npcs[k].affection: { ranks: { friend, confidant, ally, lover }, lower, quiet } */
  function checkAffectionSetup(n, w, add) {
    if (n.affection == null) return;
    const a = n.affection;
    if (!isObj(a)) { add("error", w, 'affection is not { "ranks": { "friend": 3 }, "lower": false, "quiet": false }'); return; }
    for (const k of Object.keys(a)) if (!["ranks", "lower", "quiet"].includes(k)) add("warn", w, `affection: unknown field '${k}'`);
    for (const k of ["lower", "quiet"]) if (a[k] != null && typeof a[k] !== "boolean") add("error", w, `affection.${k} is not true or false`);
    if (a.ranks != null) {
      if (!isObj(a.ranks)) { add("error", w, 'affection.ranks is not { "friend": 3, "confidant": 6, "lover": 10 }'); return; }
      let last = 0, lastName = "";
      for (const [name, v] of Object.entries(a.ranks).sort((x, y) => (RELATIONSHIP_RANKS[x[0]] || 9) - (RELATIONSHIP_RANKS[y[0]] || 9))) {
        if (!RELATIONSHIP_RANKS[name]) { add("error", w, `affection.ranks: '${name}' is not friend, confidant, ally or lover`); continue; }
        if (!Number.isInteger(v) || v < 1 || v > AFFECTION_MAX) { add("error", w, `affection.ranks.${name} is not a whole number from 1 to ${AFFECTION_MAX}`); continue; }
        if (v <= last) add("warn", w, `affection.ranks: ${name} (${v}) is not above ${lastName} (${last}): ${name} comes at once with it`);
        last = v; lastName = name;
      }
    }
  }
  /** an event start's own checks (the kind, the hour, its actor, the stories it can play, that it doesn't repeat) */
  function checkEvent(m, st, actor, scripts, cc, add) {
    if (!EVENTS.includes(st.on)) { add("error", `on '${st.on}' is not an event: use arrive, wake, hour or script`); return; }
    if (st.on === "script" && !(typeof st.event === "string" && KEY.test(st.event)))
      add("error", 'a "script" start needs an event name, for example "forge-retry"');
    if (st.on !== "script" && st.event != null) add("warn", 'event is used only with on: "script"');
    if (st.on === "hour" && !(Number.isInteger(st.at) && st.at >= 0 && st.at <= 23)) add("error", "at is not an hour from 0 to 23 (when the clock reaches it)");
    if (st.on !== "hour" && st.at != null) add("warn", "at is only for an \"hour\" event: it is not used");
    if (st.say != null || st.reply != null) add("warn", "an event start has no dialogue: its line and reply are not used");
    if (actor && isGroup(actor)) add("error", `${npcName(m, st.npc)} is anyone of a kind: an event start needs one character (or none)`);
    const plays = storiesOf(st);
    if (!st.npc && cc) for (const sid of plays) {
      const s = scripts[sid];
      if (!isObj(s)) continue;
      const story = cc.effective(scripts, s);
      if (story.watch === true) continue;
      const sl = cc.pairingSlots(story.pairing);
      if (!(sl && sl.length === 1)) add("error", `story '${sid}' needs a partner, and the start has no actor: pick the actor (they must be near when it happens), or play a story for the player alone`);
    }
    if (plays.length && st.npc && !(isObj(st.when.where) && typeof st.when.where.near === "number"))
      add("warn", `the story plays only when ${npcName(m, st.npc)} is near the player: say how near (Where: "${npcName(m, st.npc)} is within ... units")`);
    const e = st.onEnd || {}, w = st.when || {};
    // the start's own condition may stop it: a flag (global, affection) its "when" checks that its end changes
    const own = (part) => (isObj(w[part]) && isObj(e[part]) ? Object.keys(w[part]).filter((k) => k in e[part]) : []);
    const selfStop = own("flags").concat(own("globals"), own("affection"));
    const watched = [].concat(isObj(w.flags) ? Object.keys(w.flags) : [], isObj(w.globals) ? Object.keys(w.globals) : []);
    if (e.stage == null && !e.complete && !isObj(e.quests) && w.cooldown == null && e.cooldown == null && st.cooldown == null && !selfStop.length) {
      const every = eventWords(st).replace(/^it is/, "the clock reaches");
      if (watched.length) add("warn", `nothing here changes ${watched.join(", ")} (its condition) or the quest after it: it happens again every time ${every} while ${watched.length > 1 ? "they stay" : "it stays"} as it is. Fine when another start or story changes ${watched.length > 1 ? "them" : "it"}; else change it after the story (on_end) or move the quest to another stage`);
      else add("warn", `nothing changes the quest after it, so it happens again every time ${every}: move the quest to another stage after the story, give it a cooldown, or a flag condition its end changes`);
    }
    if (st.on === "hour" && Array.isArray(w.hour)) add("warn", "an hour event with \"only at certain hours\" too: the event's own hour is enough");
  }
  /** when.where's checks */
  function checkWhere(m, st, add) {
    const w = st.when.where;
    if (!isObj(w)) { add("error", 'when.where is not { places, indoors, sneaking, riding, fighting, near, weather }'); return; }
    for (const k of Object.keys(w)) if (!WHERE_KEYS.includes(k)) add("error", `when.where: unknown field '${k}' (${WHERE_KEYS.join(", ")})`);
    if (w.places != null) {
      if (!Array.isArray(w.places)) add("error", 'Place conditions must be a list (["inn", "home"])');
      else for (const p of w.places) if (!PLACES[p] && !CHAR.test(String(p))) add("error", `Place condition: '${p}' is not a kind of place (${Object.keys(PLACES).join(", ")}) or a location's id "<plugin>|<6 hex>"`);
    }
    for (const k of ["indoors", "sneaking", "riding", "fighting"]) if (w[k] != null && typeof w[k] !== "boolean") add("error", `when.where.${k} is not true or false`);
    if (w.near != null) {
      if (typeof w.near !== "number" || !(w.near > 0)) add("error", "when.where.near is not a distance in units (a number above 0; 500 is a room, 2000 a street)");
      else if (!st.npc) add("warn", "when.where.near: the start has no actor, so the distance is not checked");
    }
    if (w.weather != null && !WEATHERS[w.weather]) add("error", `when.where.weather '${w.weather}' is not one of ${Object.keys(WEATHERS).join(", ")}`);
    if (w.indoors === true && WEATHERS[w.weather] && w.weather !== "clear") add("warn", "indoors and a weather: the game keeps the weather outside, so it can be true indoors too");
  }
  function done(items) {
    const errors = items.filter((i) => i.level === "error").length;
    return { items, errors, warnings: items.length - errors };
  }

  // ---------------------------------------------------------------- form ids
  /** gives every record a local form id (kept once given), every objective an index and every target an alias id.
      -> { model, changed } (a new model; the input is not changed). Throws when the light plugin's range is full. */
  function assignIds(model) {
    const m = normalize(model);
    const used = new Set();
    const take = (v) => { if (typeof v === "string" && FID.test(v)) used.add(parseInt(v, 16)); };
    for (const q of Object.values(m.quests)) {
      if (!isObj(q)) continue;
      if (isObj(q.fids)) Object.values(q.fids).forEach(take);
      for (const st of q.starts) if (isObj(st) && isObj(st.fids)) Object.values(st.fids).forEach(take);
    }
    for (const n of Object.values(m.npcs)) if (isObj(n) && isObj(n.fids)) Object.values(n.fids).forEach(take);
    let next = typeof m.nextFormId === "string" && FID.test(m.nextFormId) ? parseInt(m.nextFormId, 16) : FIRST_ID;
    if (next < FIRST_ID) next = FIRST_ID;
    let changed = false;
    const alloc = () => {
      while (used.has(next)) next++;
      if (next > LAST_ID) throw new Error("the light plugin's form ids (000800 to 000FFF) are all used");
      used.add(next); changed = true;
      return hex6(next++);
    };
    for (const q of Object.values(m.quests)) {
      if (!isObj(q)) continue;
      q.fids = isObj(q.fids) ? q.fids : {};
      for (const k of ["quest", "view"]) if (!(typeof q.fids[k] === "string" && FID.test(q.fids[k]))) q.fids[k] = alloc();
      // one perk per quest holds the entries of its Interact starts
      if (q.starts.some(isInteract) && !(typeof q.fids.perk === "string" && FID.test(q.fids.perk))) q.fids.perk = alloc();
      for (const st of q.starts) {
        if (!isObj(st)) continue;
        st.fids = isObj(st.fids) ? st.fids : {};
        // a start that changed kind keeps the ids it had (unused), so a save never sees them on other records
        for (const k of isEvent(st) ? ["effect"] : isPrompt(st) ? ["effect", "spell"] : ["topic", "info", "branch"]) if (!(typeof st.fids[k] === "string" && FID.test(st.fids[k]))) st.fids[k] = alloc();
        const gated = isObj(st.when.flags) && Object.keys(st.when.flags).length;
        if (gated && !(typeof st.fids.gate === "string" && FID.test(st.fids.gate))) st.fids.gate = alloc();
        if (cooldownOf(st) && !(typeof st.fids.cooldown === "string" && FID.test(st.fids.cooldown))) st.fids.cooldown = alloc();
        for (const [key] of meetingBounds(st)) if (!FID.test(st.fids[key] || "")) st.fids[key] = alloc();
      }
      for (const st of q.starts) {
        const plan = q.starts.find((s) => s?.id === st?.meeting?.after && s !== st);
        if (!plan) continue;
        plan.onEnd.globals ||= {};
        for (const [key] of meetingBounds(st)) {
          const form = `${m.plugin}|${st.fids[key]}`;
          if (plan.onEnd.globals[form] !== MEETING_GLOBALS[key]) {
            plan.onEnd.globals[form] = MEETING_GLOBALS[key];
            changed = true;
          }
        }
      }
      // objectives: the index is kept; a new one takes the first free number from its stage on
      const idx = new Set();
      for (const s of q.stages) for (const o of (isObj(s) && s.objectives) || []) if (isObj(o) && Number.isInteger(o.index)) idx.add(o.index);
      for (const s of stagesOf(q)) for (const o of s.objectives) if (isObj(o) && !Number.isInteger(o.index)) {
        let n = s.stage; while (idx.has(n)) n++;
        o.index = n; idx.add(n); changed = true;
      }
      // aliases: one per actor an objective points at
      q.aliases = isObj(q.aliases) ? q.aliases : {};
      const ids = new Set(Object.values(q.aliases).filter(Number.isInteger));
      let na = 0;
      for (const s of stagesOf(q)) for (const o of s.objectives) if (isObj(o) && o.target && m.npcs[o.target] && !Number.isInteger(q.aliases[o.target])) {
        while (ids.has(na)) na++;
        q.aliases[o.target] = na; ids.add(na); changed = true;
      }
    }
    // affection: a faction per actor that has a value (kept on the actor)
    for (const k of affectionActors(m)) {
      const n = m.npcs[k];
      n.fids = isObj(n.fids) ? n.fids : {};
      if (!(typeof n.fids.affection === "string" && FID.test(n.fids.affection))) n.fids.affection = alloc();
    }
    const nf = hex6(Math.max(next, ...[...used].map((x) => x + 1), FIRST_ID));
    if (m.nextFormId !== nf) { m.nextFormId = nf; changed = true; }
    return { model: m, changed };
  }

  // ---------------------------------------------------------------- the simulation
  /** a fresh game: quests that start with the game are at their first stage (the plugin's start-up stage) */
  function initial(model, opts) {
    const m = normalize(model);
    opts = opts || {};
    const state = { quests: {}, flags: clone(opts.flags || {}), hour: opts.hour == null ? 12 : opts.hour, playerSex: opts.playerSex || "M", followers: clone(opts.followers || {}),
      external: clone(opts.external || {}), forms: {}, turnBack: {}, log: [], day: opts.day || 0, cooldowns: {}, meetings: {}, affection: clone(opts.affection || {}) };
    for (const [k, n] of Object.entries(m.npcs)) state.forms[k] = actorType(n);
    for (const [qk, q] of Object.entries(m.quests)) {
      state.quests[qk] = { running: false, stage: 0, done: [], completed: false };
      if (startsWithGame(q) && firstStage(q) != null) setStage(m, state, qk, firstStage(q), "the quest starts with the game");
    }
    startAfter(m, state);
    return state;
  }
  /** a quest starts with the game unless it is off or waits for another mod's quest (startsAfter) */
  const startsWithGame = (q) => isObj(q) && q.startsWithGame !== false && !isObj(q.startsAfter);
  /** the quests with startsAfter whose other quests are at their stages now start (as OStimVN.dll does on a stage
      change of the other quest, and on load) */
  function startAfter(m, state) {
    for (const [qk, q] of Object.entries(m.quests)) {
      if (!isObj(q.startsAfter) || firstStage(q) == null) continue;
      const qs = state.quests[qk];
      if (qs && (qs.running || qs.completed || qs.done.length)) continue;
      const ext = state.external || {};
      const pass = Object.entries(q.startsAfter).every(([k, v]) => cmpList(v).every((c) => { const x = parseCmp(c); return compare(+ext[externalKey(ext, k)] || 0, x.op, x.value); }));
      if (pass) setStage(m, state, qk, firstStage(q), "after " + Object.entries(q.startsAfter).map(([k, v]) => `${k} reached stage ${cmpList(v).map(stageWords).join(" and ")}`).join(", "));
    }
  }
  function setStage(m, state, qk, n, why) {
    const q = m.quests[qk], qs = state.quests[qk] || (state.quests[qk] = { running: false, stage: 0, done: [], completed: false });
    qs.running = true; qs.stage = n;
    if (!qs.done.includes(n)) qs.done.push(n);
    const s = stageOf(q, n);
    state.log.push(`${txt(q.title) || qk}: stage ${n}` + (why ? ` (${why})` : "") + (s && s.journal ? `: journal "${s.journal}"` : ""));
    if (s && s.complete && !qs.completed) { qs.completed = true; state.log.push(`${txt(q.title) || qk}: completed`); }
  }
  /** the OStim type an actor has now: its kind, or the form a Transform gave it */
  function formOf(state, k, m) { return state.forms && state.forms[k] ? state.forms[k] : actorType(m && m.npcs[k]); }
  const propertyKey = (p) => `${p.quest}:${p.script}.${p.name}`;
  /** a transform's requirements (a quest's stage, a global, a script property) against the game in the simulation
      (state.external: { "<plugin>|<id>": value, "<quest id>:<Script>.<property>": value }) -> [what failed] */
  function requiresFailed(req, state) {
    const failed = [], ext = (state && state.external) || {};
    if (!isObj(req)) return failed;
    for (const [k, v] of Object.entries(isObj(req.quests) ? req.quests : {})) for (const c of cmpList(v)) {
      const x = parseCmp(c), qs = state.quests[k], have = qs ? qs.stage : +ext[k] || 0;
      if (!compare(have, x.op, x.value)) failed.push(`needs quest ${k} at stage ${stageWords(c)}`);
    }
    for (const [k, v] of Object.entries(isObj(req.globals) ? req.globals : {})) for (const c of cmpList(v)) {
      const x = parseCmp(c);
      if (!compare(+ext[k] || 0, x.op, x.value)) failed.push(`needs global ${k} ${stageWords(c)}`);
    }
    if (isObj(req.property)) {
      const p = req.property, want = p.value === undefined ? true : p.value, have = ext[propertyKey(p)];
      const ok = have !== undefined && (typeof want === "boolean" ? !!have === want : +have === +want);
      if (!ok) failed.push(`needs ${p.script}.${p.name} to be ${JSON.stringify(want)}`);
    }
    return failed;
  }
  /** where the player is in the simulation: { place: "inn" | "<location id>" | "", indoors, sneaking, riding, fighting,
      distance (the actor to the player; 300 when unset), weather: "clear" | "cloudy" | "rain" | "snow" } */
  const whereState = (state) => (state && isObj(state.where) ? state.where : {});
  /** the value a condition reads in the simulation */
  function condValue(m, state, qk, st, c) {
    const npc = m.npcs[st.npc] || {};
    const npcSex = state.npcSex && state.npcSex[st.npc] ? state.npcSex[st.npc] : npc.female === true ? "F" : npc.female === false ? "M" : "F";
    switch (c.fn) {
      case "GetIsID": return npc.id && String(c.param).toLowerCase() === String(npc.id).toLowerCase() ? 1 : isGroup(npc) ? 0 : 1;
      case "GetIsRace": {
        // anyone of a kind is whichever of its races the player meets; one actor's race follows its form
        if (isGroup(npc) && list(npc.match.races).includes(c.param)) return 1;
        const now = formOf(state, st.npc, m), race = formRace(now === "npc" ? "" : now);
        return race && race.toLowerCase() === String(c.param).toLowerCase() ? 1 : 0;
      }
      case "HasKeyword": return isGroup(npc) && list(npc.match.keywords).includes(c.param) ? 1 : 0;
      case "GetQuestRunning": { const k = isObj(c.param) ? c.param.quest : c.param; return state.quests[k] && state.quests[k].running ? 1 : 0; }
      case "GetDead": return 0;
      case "IsInCombat": return c.run === "player" ? (whereState(state).fighting ? 1 : 0) : 0;
      case "LocationHasKeyword": { const p = whereState(state).place; return p && PLACES[p] && PLACES[p][0].toLowerCase() === String(c.param).toLowerCase() ? 1 : 0; }
      case "GetInCurrentLoc": return String(whereState(state).place || "").toLowerCase() === String(c.param).toLowerCase() ? 1 : 0;
      case "IsInInterior": return whereState(state).indoors ? 1 : 0;
      case "IsSneaking": return whereState(state).sneaking ? 1 : 0;
      case "IsRidingMount": return whereState(state).riding ? 1 : 0;
      case "GetDistance": { const d = whereState(state).distance; return d == null ? 300 : +d; }
      case "IsPleasant": case "IsCloudy": case "IsRaining": case "IsSnowing": { const k = Object.keys(WEATHERS).find((x) => WEATHERS[x][0] === c.fn); return (whereState(state).weather || "clear") === k ? 1 : 0; }
      case "GetPCIsSex": return (state.playerSex === "F" ? 1 : 0) === c.param ? 1 : 0;
      case "GetIsSex": return (npcSex === "F" ? 1 : 0) === c.param ? 1 : 0;
      case "GetStage": { const k = isObj(c.param) ? c.param.quest : c.param; return state.quests[k]?.stage ?? (+state.external?.[externalKey(state.external, k)] || 0); }
      case "GetCurrentTime": return +state.hour || 0;
      case "GetPlayerTeammate": return state.followers && state.followers[st.npc] ? 1 : 0;
      case "GetFactionRank":
        if (isObj(c.param) && c.param.affection) { const a = state.affection && state.affection[c.param.affection]; return a == null ? -1 : a; }
        if (String(c.param).toLowerCase() !== FOLLOWER_FACTION.toLowerCase()) return isObj(state.external) && state.external[c.param] != null ? +state.external[c.param] : -1;
        return state.followers && state.followers[st.npc] ? 0 : -1;
      case "GetGlobalValue":
        if (isObj(c.param) && c.param.meeting) return state.meetings?.[qk]?.[st.id]?.[c.param.meeting] ?? (c.param.meeting === "meetingFrom" ? Infinity : 0);
        if (isObj(c.param) && c.param.cooldown) return (state.cooldowns && state.cooldowns[`${qk}|${st.id}`]) || 0;
        return isObj(c.param) && c.param.gate ? gateValue(st, state.flags) : isObj(state.external) && state.external[c.param] != null ? +state.external[c.param] : 0;
      default: return 0;
    }
  }
  /** GameDaysPassed in the simulation: day 1 at a new game, plus the hour */
  const gameDays = (state) => 1 + (+state.day || 0) + (+state.hour || 0) / 24;
  /** time passes in the simulation: the hour moves on, past midnight the day too */
  function wait(state0, hours) {
    const state = clone(state0), t = (+state.hour || 0) + Math.max(0, +hours || 0);
    state.day = (+state.day || 0) + Math.floor(t / 24);
    state.hour = t % 24;
    state.log.push(`${hours} hour${hours === 1 ? "" : "s"} pass: day ${state.day + 1}, ${hourWords(Math.floor(state.hour))}`);
    return state;
  }
  /** every start of every quest: shown (its line is in the dialogue menu, or its prompt on the actor) or why not, and
      the version it would play. A quest that is not running shows neither. how: "talk" | "interact"; say: the line or
      the prompt's word */
  function available(model, state, ctx) {
    const m = normalize(model), out = [];
    ctx = ctx || {};
    for (const [qk, q] of Object.entries(m.quests)) {
      for (const st of q.starts) {
        if (!isObj(st)) continue;
        const qs = state.quests[qk];
        const blocked = isEvent(st) && state.where?.fighting === true ? "the player is in combat"
          : qs?.running ? "" : "the quest is not running";
        const r = blocked ? { ok: false, failed: [blocked] }
          : evalConditions(conditionsOf(m, qk, st), (c) => condValue(m, state, qk, st, c), () => gameDays(state));
        const npc = m.npcs[st.npc] || {};
        const type = formOf(state, st.npc, m);
        const npcSex = npc.female === true ? "F" : npc.female === false ? "M" : type === "npc" ? "F" : "*";
        const stories = storiesOf(st);
        let version = null, choices = [];
        if (stories.length && ctx.scripts) {
          const spawned = checkSummon(st.summon, () => {}, m, ctx).map((x) => summonActor(m, x, ctx));
          const now = storiesNow(ctx.scripts, st, { ...ctx, summoned: spawned, keptSummons: state.summons,
            playerSex: state.playerSex, npcSex, npcType: type, npcId: npc.id,
            npcName: npc.name, flags: state.flags, where: state.where });
          choices = now.list;
          version = now.list.length ? { id: now.list[0].id, story: now.list[0].story, solo: now.list[0].solo } : { id: "", why: now.why };
        }
        const kind = kindOf(st);
        out.push({ quest: qk, start: st.id, how: kind, npc: st.npc, npcName: npcName(m, st.npc), npcType: type, npcSex,
          event: kind === "event" ? st.on : undefined, at: st.on === "hour" ? st.at : undefined,
          scriptEvent: kind === "event" && st.on === "script" ? st.event : undefined,
          say: wordOf(st), reply: kind === "talk" ? st.reply : "", story: stories[0] || "", stories, pick: pickOf(st), choices, shown: r.ok, why: r.failed,
          ...(blocked ? { blocked } : {}), version });
      }
    }
    return out;
  }
  const externalKey = (external, key) => Object.hasOwn(external || {}, key) ? key :
    (Object.keys(external || {}).find((k) => foldBeatId(k) === foldBeatId(key)) || key);
  function isStageOnlyEvent(st) {
    if (!isEvent(st) || st.summon !== undefined) return false;
    const e = st.onEnd || {};
    return !storiesOf(st).length && (Number.isInteger(e.stage) || (isObj(e.quests) && Object.keys(e.quests).length)) &&
      Object.keys(e).every((k) => k === "stage" || k === "quests");
  }
  /** Pick a dispatch batch using the conditions before any stage changes, in effect form ID order. */
  function eventStarts(model, state, event, at, ctx) {
    if (ctx?.busy || state.where?.fighting === true) return { stages: [] };
    let m;
    try {
      // Use the same allocated copy as ESP export, including IDs for starts the author just added.
      m = assignIds(model).model;
    } catch (e) {
      return { stages: [], why: e.message };
    }
    const matching = available(m, state, ctx).filter((a) => a.event === event && (event !== "hour" || a.at === at));
    const startOf = (a) => m.quests[a.quest].starts.find((st) => st.id === a.start);
    const order = (a) => parseInt(startOf(a).fids.effect, 16);
    matching.sort((a, b) => order(a) - order(b));
    const names = event === "script" ? matching.map((a) => a.scriptEvent).filter(Boolean) : [];
    const name = names.includes(ctx?.name) ? ctx.name : names.find((n) => foldBeatId(n) === foldBeatId(ctx?.name || ""));
    const stages = [];
    let next;
    for (const a of matching) {
      if (!a.shown || (event === "script" && (!name || a.scriptEvent !== name))) continue;
      const st = startOf(a);
      if (st.parallelStages === true && isStageOnlyEvent(st)) stages.push(a);
      else next ??= a;
    }
    return { stages, next };
  }
  /** the player picks a start's line (or its prompt). result: "end" (the story reached its end), "stopped" (the scene
      ended first), "refused" (the story can't play: the actor says `refuse`). A start without a story applies its end
      at once.
      -> the new state (a copy); state.log gets what happened */
  function talk(model, state0, qk, startId, result, story, endBeat, titleOfStory, ctx = {}, used = []) {
    const m = normalize(model), state = clone(state0);
    delete state.resultFlags;
    if (!isObj(state.forms)) state.forms = {};
    if (!isObj(state.turnBack)) state.turnBack = {};
    const q = m.quests[qk];
    const st = q && q.starts.find((x) => isObj(x) && x.id === startId);
    if (!st) throw new Error(`no start '${startId}' in quest '${qk}'`);
    if (isInteract(st)) state.log.push(`player: ${st.interact} (${npcName(m, st.npc)})`);
    else if (isSpell(st)) state.log.push(`player casts ${st.spell} at ${npcName(m, st.npc)}`);
    else if (isEvent(st)) state.log.push(eventWords(st).replace(/^./, (c) => c.toUpperCase()) + (st.npc ? ` (${npcName(m, st.npc)} is near)` : ""));
    else state.log.push(`player: "${st.say}"`, `${npcName(m, st.npc)}: "${st.reply}"`);
    if (result !== "refused") {
      const spawned = checkSummon(st.summon, () => {}, m, ctx);
      if (spawned.length) state.log.push(summonWords(m, spawned, (base) => ctx.npcOf?.(base)?.name));
      if (storiesOf(st).length) {
        for (const x of used) {
          if (x.kept && x.dismiss !== "never" && state.summons?.[x.summonRole]?.id === x.id)
            delete state.summons[x.summonRole];
        }
      }
      rememberSummons(m, state, storiesOf(st).length
        ? spawned.filter((x) => result === "end" && x.dismiss === "never") : spawned, ctx);
    }
    if (isEvent(st) && result === "refused") { state.log.push("no story can play now: nothing happens (an event says nothing)"); return state; }
    const stories = storiesOf(st);
    if (stories.length) {
      const id = story && stories.includes(story) ? story : stories[0];
      const sid = titleOfStory?.(id) || id;
      if (result === "refused") { state.log.push(`${npcName(m, st.npc)}: "${st.refuse || "Not now."}" (no story can play now; nothing changes)`); return state; }
      if (pickOf(st) === "menu") state.log.push(`the player picks '${sid}' from the menu`);
      if (result === "stopped") { state.log.push(`the story '${sid}' stopped before its end: nothing changes, the ${isPrompt(st) ? (isSpell(st) ? "spell works" : "prompt shows") : "line shows"} again`); turnBackAfter(m, state, st.npc); return state; }
      state.log.push(`the story '${sid}' plays to its end`);
      turnBackAfter(m, state, st.npc);
    }
    applyEnd(m, state, qk, st, stories.length ? endBeat : undefined, ctx);
    return state;
  }
  /** a story with this actor is over: an actor that was to turn back after it does */
  function turnBackAfter(m, state, k) {
    if (!state.turnBack[k]) return;
    delete state.turnBack[k];
    state.forms[k] = actorType(m.npcs[k]);
    state.log.push(`${npcName(m, k)} turns back (${formWords(state.forms[k]).toLowerCase()})`);
  }
  function rememberSummons(m, state, entries, ctx) {
    if (!entries.length) return;
    const known = state.summons ||= {};
    for (const item of entries) known[item.as] = summonActor(m, item, ctx);
  }
  function applyEnd(m, state, qk, st, endBeat, ctx = {}) {
    const e = { ...st.onEnd };
    if (endBeat && isObj(st.endings)) {
      // The DLL loads ending keys in JSON object sort order; exact spelling still wins.
      const keys = Object.keys(st.endings).sort();
      const id = keys.includes(endBeat) ? endBeat : keys.find((k) => foldBeatId(k) === foldBeatId(endBeat));
      if (id !== undefined && isObj(st.endings[id])) {
        for (const [k, v] of Object.entries(st.endings[id])) e[k] = k !== "summon" && isObj(v) && isObj(e[k]) ? { ...e[k], ...v } : v;
      }
    }
    if (!isObj(state.forms)) state.forms = {};
    if (!isObj(state.turnBack)) state.turnBack = {};
    if (isObj(e.transform) && m.npcs[e.transform.npc]) {
      const t = e.transform, failed = requiresFailed(t.requires, state);
      if (failed.length) state.log.push(`${npcName(m, t.npc)} doesn't turn: ${failed.join("; ")}`);
      else {
        state.forms[t.npc] = t.as ? String(t.as).toLowerCase() : formType(t.into);
        if (t.back) state.turnBack[t.npc] = true; else delete state.turnBack[t.npc];
        state.log.push(`${npcName(m, t.npc)} turns into a ${formWords(t.into).toLowerCase()}` + (t.back ? " (turns back after the next story with them)" : ""));
      }
    }
    for (const k of list(e.turnBack)) if (m.npcs[k] && state.forms[k] !== actorType(m.npcs[k])) {
      state.forms[k] = actorType(m.npcs[k]); delete state.turnBack[k];
      state.log.push(`${npcName(m, k)} turns back (${formWords(state.forms[k]).toLowerCase()})`);
    }
    if (isObj(e.flags)) for (const [k, v] of Object.entries(e.flags)) {
      const mm = typeof v === "string" && /^([+-])(\d+)$/.exec(v);
      state.flags[k] = mm ? (+state.flags[k] || 0) + (mm[1] === "-" ? -1 : 1) * +mm[2] : v;
      state.log.push(`flag ${k} = ${state.flags[k]}`);
    }
    const spawned = checkSummon(e.summon, () => {}, m, ctx);
    rememberSummons(m, state, spawned, ctx);
    if (spawned.length) state.log.push(summonWords(m, spawned, (base) => ctx.npcOf?.(base)?.name));
    applyAffection(m, state, e.affection);
    const cd = cooldownOf(st);
    if (cd) {
      if (!isObj(state.cooldowns)) state.cooldowns = {};
      state.cooldowns[`${qk}|${st.id}`] = cd.once ? NEVER : gameDays(state) + cd.hours / 24;
      state.log.push(cd.once ? `'${st.id}' won't show again (only once)` : `'${st.id}' rests: ${cooldownWords(st)}`);
    }
    for (const meet of m.quests[qk].starts) {
      if (meet.meeting?.after !== st.id) continue;
      const dates = ((state.meetings ||= {})[qk] ||= {});
      dates[meet.id] = { meetingFrom: gameDays(state) + 1, meetingUntil: gameDays(state) + 2 };
    }
    if (isObj(e.globals)) {
      if (!isObj(state.external)) state.external = {};
      for (const [g, v] of Object.entries(e.globals)) {
        const s = String(v).replace(/\s+/g, "");
        const mm = /^(days)?([+-]\d+(?:\.\d+)?)$/.exec(s);
        state.external[g] = mm ? (mm[1] ? gameDays(state) : +state.external[g] || 0) + +mm[2] : +v;
        state.log.push(`${globalSetWords(g, v)} (now ${state.external[g]})`);
      }
      startAfter(m, state);
    }
    if (e.stage != null) setStage(m, state, qk, e.stage, `after '${st.id}'`);
    if (isObj(e.quests)) for (const [k, n] of Object.entries(e.quests)) {
      if (m.quests[k]) setStage(m, state, k, n, `after '${st.id}'`);
      else if (CHAR.test(k) && Number.isInteger(n)) {
        state.external ||= {};
        state.external[externalKey(state.external, k)] = n;
        state.log.push(`${k}: stage ${n} (after '${st.id}')`);
      }
    }
    if (isObj(e.quests)) startAfter(m, state);
    if (e.complete) { const qs = state.quests[qk]; if (!qs.completed) { qs.completed = true; state.log.push(`${txt(m.quests[qk].title) || qk}: completed`); } }
    if (endBeat && isObj(e.resultFlags)) {
      const flags = new Map(), seen = new Set();
      for (const [key, v] of Object.entries(e.resultFlags)) {
        const k = foldBeatId(key);
        if (seen.has(k)) flags.delete(k);
        else if (k && resultFlagOk(v)) flags.set(k, v);
        seen.add(k);
      }
      if (flags.size) {
        state.resultFlags = Object.fromEntries(flags);
        state.log.push("OSV_ScriptResult " + JSON.stringify(state.resultFlags));
      }
    }
  }
  /** onEnd.affection: the value changes (0 to 100), the player gets a notice, a relationship rank may rise (as the DLL) */
  function applyAffection(m, state, affection) {
    if (!isObj(affection)) return;
    if (!isObj(state.affection)) state.affection = {};
    if (!isObj(state.ranks)) state.ranks = {};
    for (const [k, v] of Object.entries(affection)) {
      if (!m.npcs[k]) continue;
      const n = m.npcs[k], cfg = isObj(n.affection) ? n.affection : {}, was = +state.affection[k] || 0;
      const mm = typeof v === "string" && /^([+-])(\d+)$/.exec(v);
      const now = clampAffection(mm ? was + (mm[1] === "-" ? -1 : 1) * +mm[2] : v);
      state.affection[k] = now;
      state.log.push(`${npcName(m, k)}'s affection: ${was} -> ${now}` + (cfg.quiet || now === was ? "" : ` (notice: "${affectionNotice(npcName(m, k), was, now)}")`));
      if (isObj(cfg.ranks)) {
        const want = rankFor(cfg.ranks, now), cur = state.ranks[k] || 0;
        if (want > cur || (cfg.lower === true && want !== cur)) {
          state.ranks[k] = want;
          state.log.push(`${npcName(m, k)} is ${RANK_WORDS[want]} now (relationship rank ${want})`);
        }
      }
    }
  }
  /** what the player reads when an actor's affection changes */
  const affectionNotice = (name, was, now) => (now > was ? `${name} liked that.` : `${name} didn't like that.`);
  /** an objective's state at a quest stage, the rule the DLL follows: shown from its stage on, done once the quest
      moves to any later stage (or completes). -> "hidden" | "shown" | "done" */
  function objectiveState(q, stageNo, objStage, completed) {
    const later = stagesOf(q).map((s) => s.stage).filter((n) => n > objStage);
    if (stageNo < objStage) return "hidden";
    if (completed || (later.length && stageNo >= later[0])) return "done";
    return "shown";
  }
  /** the journal: each quest the player has, its entries (newest last), its objectives */
  function journal(model, state) {
    const m = normalize(model), out = [];
    for (const [qk, q] of Object.entries(m.quests)) {
      const qs = state.quests[qk];
      if (!qs || !qs.running) continue;
      const entries = stagesOf(q).filter((s) => qs.done.includes(s.stage) && s.journal).map((s) => ({ stage: s.stage, text: s.journal }));
      const objectives = [];
      for (const s of stagesOf(q)) for (const o of s.objectives) {
        if (!isObj(o)) continue;
        const was = qs.done.includes(s.stage);
        const now = objectiveState(q, qs.stage, s.stage, qs.completed);
        if (!was || now === "hidden") continue;
        objectives.push({ text: o.text, target: o.target ? npcName(m, o.target) : "", state: now });
      }
      out.push({ quest: qk, title: txt(q.title), stage: qs.stage, completed: qs.completed, entries, objectives });
    }
    return out;
  }
  /** a start in plain words: "Talk to Jenassa (stage 10, 18:00-04:00, two women): story x, then stage 20",
      "Interact with Ember: Warm (stage 10, a female player): story y" */
  function startConditions(m, st, nameRecord = (_, kind) => kind, namePlace = (p) => CHAR.test(p) ? "named location" : placeWords(p)) {
    const w = st.when || {}, who = npcName(m, st.npc) || "The actor", parts = [];
    const compares = (value, words = stageWords) => cmpList(value).map(words).join(" and ");
    if (w.stage != null) parts.push("Quest stage " + compares(w.stage));
    if (Array.isArray(w.hour)) parts.push(w.hour[0] === w.hour[1]
      ? "Equal start and end hours" : hourWords(w.hour[0]) + "–" + hourWords(w.hour[1]));
    if (st.on === "hour") parts.push(hourWords(st.at ?? 0));
    if (w.follower) parts.push(who + " follows the player");
    if (w.form) parts.push(who + " in " + formWords(w.form).toLowerCase() + " form");
    if (w.pairing && w.pairing !== "any") parts.push(PAIRING_WORDS[w.pairing] || w.pairing);
    if (w.affection != null) parts.push(who + "’s affection " + compares(w.affection, affectionWords));
    const places = list(w.where?.places);
    if (places.length) parts.push(places.map(namePlace).join(" or "));
    const at = { ...st, when: { ...w, where: { ...w.where, places: [] } } };
    parts.push(...whereWords(m, at));
    for (const [key, kind] of [["flags", "Flag"], ["quests", "Quest"], ["globals", "Global"], ["factions", "Faction"]]) {
      for (const [id, val] of Object.entries(w[key] || {})) {
        const label = key === "flags" ? "Flag " + id : key === "quests" && m.quests[id]
          ? txt(m.quests[id].title) || "Other quest" : nameRecord(id, kind);
        parts.push(label + (key === "quests" ? " stage " : " ") + compares(val));
      }
    }
    parts.push(...meetingBounds(st).map(([, , label]) => label));
    return parts;
  }

  function storyConditions(s, nameActor = (role) => s.cast?.[role]?.name || "Cast actor", nameRecord = (_, kind) => kind) {
    const r = s.requires || {}, parts = [];
    if (Array.isArray(r.hour) && r.hour[0] !== r.hour[1]) parts.push(hourWords(r.hour[0]) + "–" + hourWords(r.hour[1]));
    for (const role of list(r.follower)) parts.push(nameActor(role) + " follows the player");
    const where = r.where || {};
    if (list(where.places).length) parts.push(list(where.places).map(placeWords).join(" or "));
    for (const [key, yes, no] of [["indoors", "Indoors", "Outdoors"], ["sneaking", "While sneaking", "While not sneaking"]]) {
      if (where[key] != null) parts.push(where[key] ? yes : no);
    }
    for (const [key, kind] of [["quest", "Quest"], ["global", "Global"], ["flags", "Flag"], ["rank", "Relationship"],
      ["item", "Item"], ["nearby", "Nearby"]]) {
      for (const [id, val] of Object.entries(r[key] || {})) {
        if (key === "nearby") parts.push(`${nameActor(id)} within ${val} units of the player`);
        else if (key === "rank") parts.push(`${nameActor(id)}’s relationship rank ${stageWords(val)}`);
        else if (key === "flags") parts.push(`Flag ${id} ${stageWords(val)}`);
        else parts.push(`${nameRecord(id, kind)} ${key === "quest" ? "stage " : ""}${stageWords(val)}`);
      }
    }
    if (r.condition) parts.push(nameRecord(r.condition, "Perk condition"));
    if (r.furniture) parts.push(r.furniture + " nearby");
    return parts;
  }

  function describe(model, qk, st) {
    const m = normalize(model), w = st.when || {}, e = st.onEnd || {}, bits = [];
    if (w.stage != null) bits.push("stage " + cmpList(w.stage).map(stageWords).join(" and "));
    if (Array.isArray(w.hour)) bits.push(`${hourWords(w.hour[0])}-${hourWords(w.hour[1])}`);
    if (w.follower) bits.push("as a follower");
    if (w.pairing === "M" || w.pairing === "F") bits.push(`a ${w.pairing === "F" ? "female" : "male"} player`);
    else if (w.pairing && w.pairing !== "any") bits.push(String(PAIRING_WORDS[w.pairing] || w.pairing).toLowerCase());
    if (isObj(w.flags) && Object.keys(w.flags).length) bits.push("flags " + Object.entries(w.flags).map(([k, v]) => `${k} ${v}`).join(", "));
    const then = [];
    if (e.stage != null) then.push("stage " + e.stage);
    if (e.complete) then.push("the quest completes");
    if (isObj(e.quests)) for (const [k, n] of Object.entries(e.quests)) then.push(`${k} stage ${n}`);
    if (isObj(e.flags)) then.push("flags " + Object.entries(e.flags).map(([k, v]) => `${k} ${v}`).join(", "));
    if (isObj(e.transform)) then.push(transformWords(m, e.transform));
    for (const k of list(e.turnBack)) then.push(`${npcName(m, k)} turns back`);
    if (w.form) bits.push(formType(w.form) === "npc" ? "in human form" : `as a ${formWords(w.form).toLowerCase()}`);
    bits.push(...whereWords(m, st));
    if (isObj(w.globals) && Object.keys(w.globals).length) bits.push("globals " + Object.entries(w.globals).map(([k, v]) => `${k} ${v}`).join(", "));
    if (w.affection != null) bits.push("affection " + cmpList(w.affection).map(affectionWords).join(" and "));
    if (cooldownOf(st)) bits.push(cooldownWords(st));
    if (isObj(e.affection)) for (const [k, v] of Object.entries(e.affection)) then.push(`${npcName(m, k)}'s affection ${/^[+-]/.test(String(v)) ? String(v) : "= " + v}`);
    if (isObj(w.factions) && Object.keys(w.factions).length) bits.push("factions " + Object.entries(w.factions).map(([k, v]) => `${k} ${v}`).join(", "));
    if (isObj(e.globals)) for (const [g, v] of Object.entries(e.globals)) then.push(globalSetWords(g, v));
    const head = isEvent(st) ? "When " + eventWords(st) + (st.npc ? `, with ${npcName(m, st.npc)} near` : "") : isInteract(st) ? `Interact with ${actorLabel(m, st.npc)}: ${st.interact || "(no word yet)"}` : isSpell(st) ? `Cast ${st.spell || "(no name yet)"} at ${actorLabel(m, st.npc)}` : `Talk to ${npcName(m, st.npc)}`;
    const ss = storiesOf(st);
    const story = !ss.length ? "" : ss.length === 1 ? `: story ${ss[0]}` : pickOf(st) === "menu" ? `: the player picks ${ss.join(", ")}` : `: the first that can play of ${ss.join(", ")}`;
    const before = st.summon ? ", then " + summonWords(m, st.summon).replace(/^Then /, "") : "";
    if (e.summon) then.push(summonWords(m, e.summon).replace(/^Then /, ""));
    return head + (bits.length ? ` (${bits.join(", ")})` : "") + before + story + (then.length ? `, then ${then.join(", ")}` : "");
  }
  /** "Farkas turns into a werewolf (and turns back after the story)" */
  function transformWords(m, t) {
    return `${npcName(m, t.npc)} turns into a ${formWords(t.into).toLowerCase()}` + (t.back ? " and turns back after the story" : "");
  }
  /** the editor ids a plugin gets: a prefix from the plugin's name (letters and digits) */
  function edidPrefix(plugin) {
    const base = String(plugin || "MyQuests.esp").replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9]+/g, "");
    return (/^[A-Za-z]/.test(base) ? base : "Q" + base).slice(0, 40) || "OSVQuests";
  }
  const camel = (k) => String(k).split(/[-_]+/).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("");

  return { EVENTS, PLACES, WEATHERS, WHERE_KEYS, PLAYER_REF, isEvent, eventWords, placeWords, whereWords, whereFits, PAIRINGS, CREATURE_PAIRINGS, PAIRING_WORDS, TYPES, FORM_RACES, actorType, isCreature, isInteract, isSpell, isPrompt, kindOf, wordOf, storiesOf, pickOf, topicPriorityOf, isGroup,
    summonList, summonBases, summonWords, summonRoleIssue,
    formRace, formType, formWords, formOf, transformWords, cooldownOf, cooldownWords, meetingBounds, affectionActors, rankFor, affectionNotice, gameDays, wait,
    GAME_DAYS, NEVER, AFFECTION_MAX, RELATIONSHIP_RANKS, RANK_WORDS, requiresFailed, propertyKey, storyFits, storiesNow, pairingsFor, actorLabel, guessType,
 KEY, CHAR, CMP, FID, PLUGIN, FOLLOWER_FACTION, FIRST_ID, LAST_ID,
    empty, normalize, stagesOf, firstStage, stageOf, parseCmp, compare, conditionsOf, evalConditions, gateValue, versionFor, pairSexes,
    check, assignIds, initial, startAfter, startsWithGame, globalSetOk, GLOBAL_SET, available, eventStarts, isStageOnlyEvent, externalKey,
    talk, setStage, applyEnd, objectiveState, journal, hourWords, startConditions, storyConditions, describe, edidPrefix, camel, npcName, hex6 };
});
