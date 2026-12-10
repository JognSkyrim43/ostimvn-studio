/* The quest plugin (docs/quests.md, "The plugin"): a light (ESL-flagged) .esp made from a pack's quests.json, plus a
   reader and xEdit-like checks to test it. Plain JS with no dependencies: the Studio (browser: window.Esp) and node
   (require: tools/test-quests.js, the Studio MCP) share it, like check-core.js.

   Esp.build(model, { author, description }) -> { bytes: Uint8Array, seq: Uint8Array, model, masters, records }
     model: quests.json (js/quest-core.js); the form ids are given first (QuestCore.assignIds), and the returned
     model has them: save it back, so a later export keeps them. seq: SEQ/<plugin>.seq (the start-game-enabled quests,
     which the game needs for their dialogue on a new game).
   Esp.parse(bytes) -> { tes4, top: [record | group], records: [every record, flat], errors }
   Esp.serialize(parsed) -> bytes (parse -> serialize gives the same bytes)
   Esp.lint(parsed, { light: true }) -> [{ level, where, msg }]: record and group sizes, the record count, masters and
     the form ids that point into them, the light range, the next object id, editor ids, subrecord order per type,
     the dialogue wiring (topic, branch, quest, info group) and quest aliases.

   Records (what the game reads; docs/quests.md lists them per quest):
     QUST  the quest: title, start-game-enabled, stages with journal entries (the first one runs on start, a
           "complete" stage completes it), objectives with targets, one optional reference alias per actor an
           objective points at (forced to the placed reference when known, else the unique actor)
     DIAL  one top-level player topic per Talk to start (the line the player picks), in its own branch (DLBR)
     INFO  the reply, Goodbye when a story follows, with the conditions of QuestCore.conditionsOf
     GLOB  a gate per start with flag conditions: OStimVN.dll sets it to 1 while the flags pass; and per start with a
           cooldown the day it is ready again (a float its conditions compare with GameDaysPassed, "use global")
     FACT  per actor with an affection value: a hidden faction, the value is the actor's rank in it (GetFactionRank)
     DLVW  a dialogue view per quest (for the Creation Kit only)
     PERK  per quest with Interact starts: a hidden perk with one Activate entry per start (the prompt's word, Run
           Immediately + Replace Default, condition tab 1 = the actor with QuestCore.conditionsOf); OStimVN.dll gives
           it to the player. The layout is spec/fixtures/OSVEx_GreetActivate.esp's (the layout of a houseCARL-made perk that was tested in game)
     SPEL  per Interact start: the spell its entry casts on the actor (fire and forget, target actor, no cost)
     MGEF  per Interact start: that spell's effect (script archetype with no script, hidden): OStimVN.dll sees it
           applied (TESMagicEffectApplyEvent) and starts the story with the actor. Per event start: a hidden effect
           that only carries the start's conditions (never cast): OStimVN.dll evaluates them when the event comes */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./quest-core.js"));
  else root.Esp = factory(root.QuestCore);
})(typeof self !== "undefined" ? self : this, function (QC) {
  "use strict";
  const VERSION = 44;              // the form version Skyrim SE's records carry
  const HEDR_VERSION = 1.71;
  const FLAG_ESL = 0x200;
  const OFFICIAL = ["Skyrim.esm", "Update.esm", "Dawnguard.esm", "HearthFires.esm", "Dragonborn.esm"];
  // condition functions (CommonLibSSE-NG RE::FUNCTION_DATA::FunctionID) and what their first parameter is
  const FN = { GetCurrentTime: [18, null], GetDead: [46, null], GetQuestRunning: [56, "form"], GetStage: [58, "form"], GetIsRace: [69, "form"], GetIsSex: [70, "int"],
    GetIsID: [72, "form"], GetFactionRank: [73, "form"], GetGlobalValue: [74, "form"], GetPCIsSex: [131, "int"], IsInCombat: [289, null], GetPlayerTeammate: [453, null],
    HasKeyword: [560, "form"],
    // when.where (the place and the situation): CommonLibSSE-NG FunctionID, layouts as in Inigo.esp's lines
    GetDistance: [1, "form"], IsRaining: [62, null], IsSnowing: [75, null], IsPleasant: [266, null], IsCloudy: [267, null], IsSneaking: [286, null],
    IsInInterior: [300, null], IsRidingMount: [327, null], GetInCurrentLoc: [359, "form"], LocationHasKeyword: [562, "form"] };
  const FN_NAME = Object.fromEntries(Object.entries(FN).map(([k, v]) => [v[0], k]));
  const OPS = { "==": 0x00, "!=": 0x20, ">": 0x40, ">=": 0x60, "<": 0x80, "<=": 0xa0 };
  const OP_NAME = Object.fromEntries(Object.entries(OPS).map(([k, v]) => [v, k]));
  const RUN_ON = { subject: 0, target: 1, reference: 2, player: 2 };
  // CTDA flag: the comparison value is a global's form id
  const CTDA_USE_GLOBAL = 0x04;
  // FACT DATA flag: hidden from the player (an affection faction)
  const FACT_HIDDEN = 0x1;
  // alias flags: Optional (the quest starts even when it can't fill) and Allow Reserved (another quest may hold the person)
  const ALIAS_FLAGS = 0x2 | 0x200;
  // perk entries (xEdit's PRKE / DATA): an entry point entry, the Activate entry point, "Add Activate Choice", and the
  // two condition tabs Activate takes (perk owner, target; with 3 the choice never shows)
  const PERK_ENTRY_POINT = 2, EP_ACTIVATE = 0x0e, EPF_ADD_ACTIVATE_CHOICE = 9, ACTIVATE_TABS = 2;
  const EPFT_SPELL = 4;
  // EPF3: Run Immediately (the spell runs on the press, no menu) + Replace Default (the prompt takes the place of Talk)
  const EPF3_FLAGS = 0x1 | 0x2;
  // the magic effect of OSVEx_GreetEffect in spec/fixtures/OSVEx_GreetActivate.esp (DATA, 152 bytes): script archetype, fire and
  // forget, target actor, hidden in the UI, no magnitude, area or duration; it names no other form
  const MGEF_DATA = (() => {
    const d = new Uint8Array(152), v = new DataView(d.buffer);
    v.setUint32(0, 0x04008e10, true);
    v.setInt32(12, -1, true); v.setInt32(16, -1, true);
    v.setUint32(64, 1, true); v.setInt32(68, -1, true);
    v.setUint32(80, 1, true); v.setUint32(84, 3, true); v.setInt32(88, -1, true);
    return d;
  })();
  // SPIT of the spell in spec/fixtures/OSVEx_GreetActivate.esp: no cost (manual cost), a spell, fire and forget, target actor
  const SPIT = Uint8Array.from([0, 0, 0, 0, 0x01, 0x00, 0x20, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0x01, 0, 0, 0, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  // SPIT of a Cast a spell start: a lesser power (type 3), no cost, fire and forget, target actor (the actor the
  // player aims at). The player gets it from OStimVN.dll while the quest runs
  const SPIT_POWER = (() => { const d = SPIT.slice(); d[8] = 3; return d; })();
  // the spell start's effect: as MGEF_DATA, but the magic menu may show it (not hidden in the UI)
  const MGEF_DATA_POWER = (() => { const d = MGEF_DATA.slice(); new DataView(d.buffer).setUint32(0, 0x04008e10 & ~0x8000, true); return d; })();
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

  // ---------------------------------------------------------------- bytes
  // Windows-1252, the code page of Skyrim's plugin strings (not localized)
  const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89,
    0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96,
    0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
  const CP1252_BACK = Object.fromEntries(Object.entries(CP1252).map(([u, b]) => [b, +u]));
  function encode(s) {
    const out = [];
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c);
      else if (CP1252[c] != null) out.push(CP1252[c]);
      else out.push(0x3f);
    }
    return out;
  }
  function decode(bytes) { let s = ""; for (const b of bytes) s += String.fromCodePoint(CP1252_BACK[b] != null ? CP1252_BACK[b] : b); return s; }
  /** a string with its terminating NUL */
  const zstring = (s) => Uint8Array.from(encode(s).concat([0]));
  const u8 = (n) => Uint8Array.of(n & 0xff);
  function u16(n) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; }
  function u32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b; }
  function i32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, n, true); return b; }
  function f32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, n, true); return b; }
  function concat(parts) {
    let n = 0; for (const p of parts) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const ascii4 = (t) => Uint8Array.from([...t].map((c) => c.charCodeAt(0)));

  function sub(type, data) {
    if (data.length > 0xffff) throw new Error(`${type}: ${data.length} bytes is more than a subrecord holds (65535)`);
    return concat([ascii4(type), u16(data.length), data]);
  }
  function record(type, fid, subs, flags) {
    const data = concat(subs);
    return concat([ascii4(type), u32(data.length), u32(flags || 0), u32(fid), u32(0), u16(VERSION), u16(0), data]);
  }
  function group(label, type, children) {
    const body = concat(children);
    const lab = typeof label === "string" ? ascii4(label) : u32(label);
    return concat([ascii4("GRUP"), u32(body.length + 24), lab, i32(type), u32(0), u32(0), body]);
  }

  // ---------------------------------------------------------------- build
  function build(model0, opts) {
    opts = opts || {};
    const { model } = QC.assignIds(model0);
    const m = QC.normalize(model);
    const plugin = m.plugin;
    // masters: Skyrim.esm always (the follower faction, the player), the others an id points into
    const masters = ["Skyrim.esm"];
    const want = (form) => { const p = String(form).split("|")[0]; if (!masters.some((x) => x.toLowerCase() === p.toLowerCase())) masters.push(p); };
    for (const n of Object.values(m.npcs)) { if (n && n.id) want(n.id); if (n && n.ref) want(n.ref); }
    // the mod this pack extends (docs/extend-a-mod.md): its plugin is a master even when no record points into it yet,
    // so the game won't load the extension without it
    if (isObj(m.extends) && typeof m.extends.plugin === "string" && m.extends.plugin) want(m.extends.plugin);
    const playerRef = () => formOf(QC.PLAYER_REF);
    for (const q of Object.values(m.quests)) for (const st of q.starts) for (const [k] of Object.entries((st.when && st.when.quests) || {})) if (!m.quests[k]) want(k);
    // forms the conditions name (races, keywords, globals of the game or other mods)
    for (const [qk, q] of Object.entries(m.quests)) for (const st of q.starts) for (const c of QC.conditionsOf(m, qk, st)) if (typeof c.param === "string" && QC.CHAR.test(c.param)) want(c.param);
    masters.sort((a, b) => {
      const ia = OFFICIAL.findIndex((x) => x.toLowerCase() === a.toLowerCase()), ib = OFFICIAL.findIndex((x) => x.toLowerCase() === b.toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    if (masters.some((x) => x.toLowerCase() === plugin.toLowerCase())) throw new Error(`the plugin '${plugin}' can't be its own master: an id points into it`);
    const own = masters.length;
    const mine = (hex) => ((own << 24) | parseInt(hex, 16)) >>> 0;
    const formOf = (form) => {
      const [p, hex] = String(form).split("|");
      const i = masters.findIndex((x) => x.toLowerCase() === p.toLowerCase());
      if (i < 0) throw new Error(`no master for ${form}`);
      return ((i << 24) | (parseInt(hex, 16) & 0xffffff)) >>> 0;
    };
    const prefix = QC.edidPrefix(plugin);
    const edids = new Set();
    const edid = (s) => { let e = s.slice(0, 200), n = 2; while (edids.has(e.toLowerCase())) e = s.slice(0, 196) + n++; edids.add(e.toLowerCase()); return e; };

    const globs = [], dials = [], qusts = [], branches = [], views = [], effects = [], spells = [], perks = [], summary = [];
    let maxId = 0;
    const note = (type, hex, ed, what) => { maxId = Math.max(maxId, parseInt(hex, 16)); summary.push({ type, formId: hex, edid: ed, what }); };

    for (const [qk, q] of Object.entries(m.quests)) {
      const qid = mine(q.fids.quest), qed = edid(`${prefix}_${QC.camel(qk)}`);
      note("QUST", q.fids.quest, qed, `quest "${q.title}"`);
      const branchIds = [], entries = [];
      for (const st of q.starts) {
        const base = `${prefix}_${QC.camel(qk)}_${QC.camel(st.id)}`;
        const gated = isObj(st.when.flags) && Object.keys(st.when.flags).length > 0 && st.fids.gate;
        const gateEd = gated ? edid(base + "Gate") : "";
        if (gated) {
          globs.push(record("GLOB", mine(st.fids.gate), [sub("EDID", zstring(gateEd)), sub("FNAM", u8(0x73)), sub("FLTV", f32(0))]));
          note("GLOB", st.fids.gate, gateEd, `gate of start '${st.id}' (OStimVN.dll sets it from the flags)`);
        }
        if (QC.cooldownOf(st) && st.fids.cooldown) {
          // the day the start is ready again (a float): OStimVN.dll sets it when the story reaches its end
          const cdEd = edid(base + "Cooldown");
          globs.push(record("GLOB", mine(st.fids.cooldown), [sub("EDID", zstring(cdEd)), sub("FNAM", u8(0x66)), sub("FLTV", f32(0))]));
          note("GLOB", st.fids.cooldown, cdEd, `cooldown of start '${st.id}' (${QC.cooldownWords(st)}; OStimVN.dll sets it at the story's end)`);
        }
        for (const [key] of QC.meetingBounds(st)) {
          const ed = edid(base + QC.camel(key));
          const id = st.fids[key];
          globs.push(record("GLOB", mine(id), [sub("EDID", zstring(ed)), sub("FNAM", u8(0x66)), sub("FLTV", f32(key === "meetingFrom" ? 1e9 : 0))]));
          note("GLOB", id, ed, `meeting window for '${st.id}'`);
        }
        // the conditions of the reply (Talk to) or of the perk entry's actor tab (Interact)
        const ctda = QC.conditionsOf(m, qk, st).map((c) => {
          const [fn, ptype] = FN[c.fn];
          let p1 = 0;
          if (ptype === "int") p1 = c.param | 0;
          else if (ptype === "form") {
            if (isObj(c.param) && c.param.quest) p1 = mine(m.quests[c.param.quest].fids.quest);
            else if (isObj(c.param) && c.param.gate) p1 = mine(st.fids.gate);
            else if (isObj(c.param) && c.param.meeting) p1 = mine(st.fids[c.param.meeting]);
            else if (isObj(c.param) && c.param.cooldown) p1 = mine(st.fids.cooldown);
            else if (isObj(c.param) && c.param.affection) p1 = mine(m.npcs[c.param.affection].fids.affection);
            else p1 = formOf(c.param);
          }
          // run "player": on the reference PlayerRef (the player's place and situation)
          const ref = c.run === "player" ? playerRef() : 0;
          // "use global": the comparison value is a global's form id (a cooldown against GameDaysPassed)
          const value = c.valueGlobal ? u32(formOf(c.valueGlobal)) : f32(c.value);
          return sub("CTDA", concat([u8(OPS[c.op] | (c.or ? 1 : 0) | (c.valueGlobal ? CTDA_USE_GLOBAL : 0)), new Uint8Array(3), value, u16(fn), u16(0), u32(p1), u32(0), u32(RUN_ON[c.run] || 0), u32(ref), i32(-1)]));
        });
        if (QC.isEvent(st)) {
          // an event start: a hidden effect that holds the conditions; nothing casts it
          const effEd = edid(base + "When");
          effects.push(record("MGEF", mine(st.fids.effect), [sub("EDID", zstring(effEd)), sub("FULL", zstring(String(q.title || qk).slice(0, 60))), sub("DATA", MGEF_DATA), ...ctda]));
          note("MGEF", st.fids.effect, effEd, `the conditions of '${st.id}' (OStimVN.dll checks them when ${QC.eventWords(st)})`);
          continue;
        }
        if (QC.isSpell(st)) {
          // Cast a spell: a lesser power the player casts at the actor; its effect carries the conditions
          const word = String(st.spell || "");
          const effEd = edid(base + "Effect"), spellEd = edid(base + "Spell");
          effects.push(record("MGEF", mine(st.fids.effect), [sub("EDID", zstring(effEd)), sub("FULL", zstring(word)), sub("DATA", MGEF_DATA_POWER)]));
          note("MGEF", st.fids.effect, effEd, `effect of the spell '${st.id}' (OStimVN.dll starts the story when it lands on the actor)`);
          spells.push(record("SPEL", mine(st.fids.spell), [sub("EDID", zstring(spellEd)), sub("OBND", new Uint8Array(12)), sub("FULL", zstring(word)), sub("DESC", zstring("")),
            sub("SPIT", SPIT_POWER), sub("EFID", u32(mine(st.fids.effect))), sub("EFIT", new Uint8Array(12)), ...ctda]));
          note("SPEL", st.fids.spell, spellEd, `the power "${word}" (OStimVN.dll gives it to the player while the quest runs)`);
          continue;
        }
        if (QC.isInteract(st)) {
          // Interact: an effect and the spell that carries it; the quest's perk gets an Activate entry casting it
          const word = String(st.interact || "");
          const effEd = edid(base + "Effect"), spellEd = edid(base + "Spell");
          effects.push(record("MGEF", mine(st.fids.effect), [sub("EDID", zstring(effEd)), sub("FULL", zstring(word)), sub("DATA", MGEF_DATA)]));
          note("MGEF", st.fids.effect, effEd, `effect of '${st.id}' (OStimVN.dll starts the story when it lands on the actor)`);
          spells.push(record("SPEL", mine(st.fids.spell), [sub("EDID", zstring(spellEd)), sub("OBND", new Uint8Array(12)), sub("FULL", zstring(word)), sub("DESC", zstring("")),
            sub("SPIT", SPIT), sub("EFID", u32(mine(st.fids.effect))), sub("EFIT", new Uint8Array(12))]));
          note("SPEL", st.fids.spell, spellEd, `spell of '${st.id}' (its perk entry casts it on the actor)`);
          entries.push(sub("PRKE", Uint8Array.of(PERK_ENTRY_POINT, 0, 0)), sub("DATA", Uint8Array.of(EP_ACTIVATE, EPF_ADD_ACTIVATE_CHOICE, ACTIVATE_TABS)),
            sub("PRKC", u8(1)), ...ctda, sub("EPFT", u8(EPFT_SPELL)), sub("EPF2", zstring(word)), sub("EPF3", u32(EPF3_FLAGS)), sub("EPFD", u32(mine(st.fids.spell))), sub("PRKF", new Uint8Array(0)));
          continue;
        }
        const infoEd = edid(base + "Topic_L1"), topicEd = edid(base + "Topic"), branchEd = edid(base + "Branch");
        const goodbye = QC.storiesOf(st).length ? 1 : 0;
        const trdt = concat([u32(0), u32(50), u32(0), u8(1), new Uint8Array(3), u32(0), u8(0), new Uint8Array(3)]);
        const info = record("INFO", mine(st.fids.info), [sub("EDID", zstring(infoEd)), sub("ENAM", concat([u16(goodbye), u16(0)])), sub("CNAM", u8(0)), sub("TRDT", trdt),
          sub("NAM1", zstring(st.reply)), sub("NAM2", zstring("")), sub("NAM3", zstring("")), ...ctda, sub("RNAM", zstring(st.say))]);
        const dial = record("DIAL", mine(st.fids.topic), [sub("EDID", zstring(topicEd)), sub("FULL", zstring(st.say)), sub("PNAM", f32(QC.topicPriorityOf(st))), sub("BNAM", u32(mine(st.fids.branch))),
          sub("QNAM", u32(qid)), sub("DATA", concat([u8(0), u8(0), u16(0)])), sub("SNAM", ascii4("CUST")), sub("TIFC", u32(1))]);
        dials.push(dial, group(mine(st.fids.topic), 7, [info]));
        note("DIAL", st.fids.topic, topicEd, `topic "${st.say}"`);
        note("INFO", st.fids.info, infoEd, `reply of '${st.id}'` + (QC.storiesOf(st).length ? `, then story ${QC.storiesOf(st).join(" / ")}` : ""));
        branches.push(record("DLBR", mine(st.fids.branch), [sub("EDID", zstring(branchEd)), sub("QNAM", u32(qid)), sub("TNAM", u32(0)), sub("DNAM", u32(1)), sub("SNAM", u32(mine(st.fids.topic)))]));
        note("DLBR", st.fids.branch, branchEd, `top-level branch of '${st.id}'`);
        branchIds.push(mine(st.fids.branch));
      }
      // the quest
      const subs = [sub("EDID", zstring(qed)), sub("FULL", zstring(q.title))];
      // a quest that waits for another mod's quest (startsAfter) is started by OStimVN.dll, not with the game
      const sge = QC.startsWithGame(q);
      const flags = sge ? 0x0001 : 0;
      subs.push(sub("DNAM", concat([u16(flags), u8(50), u8(0xff), u32(0), u32(QC.TYPES[q.type || "side"])])), sub("NEXT", new Uint8Array(0)));
      const stages = QC.stagesOf(q), first = stages.length ? stages[0].stage : null;
      for (const s of stages) {
        subs.push(sub("INDX", concat([u16(s.stage), u8(sge && s.stage === first ? 0x02 : 0), u8(0)])));
        if ((typeof s.journal === "string" && s.journal) || s.complete) {
          subs.push(sub("QSDT", u8(s.complete ? 0x01 : 0)));
          if (typeof s.journal === "string" && s.journal) subs.push(sub("CNAM", zstring(s.journal)));
        }
      }
      const objs = [];
      for (const s of stages) for (const o of s.objectives) objs.push(o);
      objs.sort((a, b) => a.index - b.index);
      for (const o of objs) {
        subs.push(sub("QOBJ", u16(o.index)), sub("FNAM", u32(0)), sub("NNAM", zstring(o.text)));
        if (o.target && Number.isInteger(q.aliases[o.target])) subs.push(sub("QSTA", concat([i32(q.aliases[o.target]), u8(0), new Uint8Array(3)])));
      }
      const aliasList = Object.entries(q.aliases).filter(([k]) => m.npcs[k]).sort((a, b) => a[1] - b[1]);
      subs.push(sub("ANAM", u32(aliasList.length ? Math.max(...aliasList.map((x) => x[1])) + 1 : 0)));
      for (const [k, id] of aliasList) {
        const n = m.npcs[k];
        subs.push(sub("ALST", u32(id)), sub("ALID", zstring(QC.camel(k))), sub("FNAM", u32(ALIAS_FLAGS)));
        subs.push(n.ref ? sub("ALFR", u32(formOf(n.ref))) : sub("ALUA", u32(formOf(n.id))));
        // VTCK: no voice types (a null link), as every reference alias the Creation Kit writes has
        subs.push(sub("VTCK", u32(0)), sub("ALED", new Uint8Array(0)));
      }
      qusts.push(record("QUST", qid, subs));
      if (entries.length && q.fids.perk) {
        const perkEd = edid(`${prefix}_${QC.camel(qk)}Perk`);
        // hidden, one rank, not playable (it never shows in the skill trees)
        perks.push(record("PERK", mine(q.fids.perk), [sub("EDID", zstring(perkEd)), sub("FULL", zstring(q.title)), sub("DESC", zstring("")),
          sub("DATA", Uint8Array.of(0, 0, 1, 0, 1)), ...entries]));
        note("PERK", q.fids.perk, perkEd, `the prompts of quest "${q.title}" (OStimVN.dll gives it to the player)`);
      }
      const viewEd = edid(`${prefix}_${QC.camel(qk)}View`);
      views.push(record("DLVW", mine(q.fids.view), [sub("EDID", zstring(viewEd)), sub("QNAM", u32(qid)), ...branchIds.map((b) => sub("BNAM", u32(b))), sub("ENAM", u32(0)), sub("DNAM", u8(0))]));
      note("DLVW", q.fids.view, viewEd, "dialogue view (Creation Kit)");
    }

    // affection: a hidden faction per actor with a value; the value is the actor's rank in it (OStimVN.dll sets it)
    const facts = [];
    for (const k of QC.affectionActors(m)) {
      const n = m.npcs[k], hex = n.fids && n.fids.affection;
      if (!hex) continue;
      const fed = edid(`${prefix}_${QC.camel(k)}Affection`);
      facts.push(record("FACT", mine(hex), [sub("EDID", zstring(fed)), sub("FULL", zstring(`${QC.npcName(m, k)}: affection`)), sub("DATA", u32(FACT_HIDDEN)), sub("CRVA", new Uint8Array(20))]));
      note("FACT", hex, fed, `${QC.npcName(m, k)}'s affection (the rank; OStimVN.dll sets it)`);
    }

    const groups = [];
    let count = 0;
    const top = (label, recs) => { if (!recs.length) return; groups.push(group(label, 0, recs)); };
    // the game's order of top groups (GLOB, FACT, MGEF, SPEL, DIAL, QUST, PERK, DLBR, DLVW)
    top("GLOB", globs); top("FACT", facts); top("MGEF", effects); top("SPEL", spells); top("DIAL", dials); top("QUST", qusts); top("PERK", perks); top("DLBR", branches); top("DLVW", views);
    // HEDR's count: every record and group after the header
    count = summary.length + groups.length + dials.length / 2;
    const next = Math.max(parseInt(m.nextFormId, 16), maxId + 1);
    const hsubs = [sub("HEDR", concat([f32(HEDR_VERSION), u32(count), u32(next)]))];
    hsubs.push(sub("CNAM", zstring(opts.author || "OStim VN Studio")));
    if (opts.description) hsubs.push(sub("SNAM", zstring(String(opts.description).slice(0, 500))));
    for (const ms of masters) hsubs.push(sub("MAST", zstring(ms)), sub("DATA", new Uint8Array(8)));
    const tes4 = record("TES4", 0, hsubs, FLAG_ESL);
    const bytes = concat([tes4, ...groups]);
    const seqIds = Object.values(m.quests).filter((q) => QC.startsWithGame(q)).map((q) => mine(q.fids.quest));
    const seq = concat(seqIds.map(u32));
    return { bytes, seq, model, masters, records: summary, plugin, count };
  }

  // ---------------------------------------------------------------- read
  function parse(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const str4 = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const errors = [], records = [];
    function subs(o, end, where) {
      const out = [];
      while (o < end) {
        if (o + 6 > end) { errors.push(`${where}: a subrecord header runs past the record end`); break; }
        const type = str4(o), size = dv.getUint16(o + 4, true);
        if (o + 6 + size > end) { errors.push(`${where}: ${type} (${size} bytes) runs past the record end`); break; }
        out.push({ type, data: b.slice(o + 6, o + 6 + size) });
        o += 6 + size;
      }
      return out;
    }
    function rec(o) {
      const type = str4(o), size = dv.getUint32(o + 4, true), flags = dv.getUint32(o + 8, true), fid = dv.getUint32(o + 12, true);
      const r = { kind: "record", type, size, flags, fid, vc: dv.getUint32(o + 16, true), version: dv.getUint16(o + 20, true), unknown: dv.getUint16(o + 22, true), offset: o };
      if (o + 24 + size > b.length) { errors.push(`${type} ${hex8(fid)}: ${size} bytes run past the file end`); r.subs = []; return [r, b.length]; }
      if (flags & 0x40000) { r.compressed = b.slice(o + 24, o + 24 + size); r.subs = []; }
      else r.subs = subs(o + 24, o + 24 + size, `${type} ${hex8(fid)}`);
      records.push(r);
      return [r, o + 24 + size];
    }
    function grp(o) {
      const size = dv.getUint32(o + 4, true), gtype = dv.getInt32(o + 12, true);
      const g = { kind: "group", size, gtype, label: gtype === 0 ? str4(o + 8) : dv.getUint32(o + 8, true), stamp: dv.getUint32(o + 16, true), unknown: dv.getUint32(o + 20, true), children: [], offset: o };
      const end = o + size;
      if (size < 24 || end > b.length) { errors.push(`GRUP at ${o}: size ${size} runs past the file end`); return [g, b.length]; }
      let p = o + 24;
      while (p < end) { const [c, n] = item(p); g.children.push(c); if (n > end) errors.push(`GRUP ${g.gtype === 0 ? g.label : hex8(g.label)}: a child runs past the group end`); p = n; }
      return [g, end];
    }
    const item = (o) => (str4(o) === "GRUP" ? grp(o) : rec(o));
    if (b.length < 24 || str4(0) !== "TES4") return { tes4: null, top: [], records, errors: ["the file does not start with a TES4 record"] };
    const [tes4, start] = rec(0);
    const top = [];
    let o = start;
    while (o < b.length) { if (o + 24 > b.length) { errors.push("trailing bytes after the last group"); break; } const [c, n] = item(o); top.push(c); o = n; }
    const h = tes4.subs.find((s) => s.type === "HEDR");
    const hd = h && h.data.length === 12 ? new DataView(h.data.buffer, h.data.byteOffset, 12) : null;
    tes4.header = { version: hd ? hd.getFloat32(0, true) : null, numRecords: hd ? hd.getUint32(4, true) : null, nextObjectId: hd ? hd.getUint32(8, true) : null,
      masters: tes4.subs.filter((s) => s.type === "MAST").map((s) => zstr(s.data)), light: !!(tes4.flags & FLAG_ESL),
      author: (tes4.subs.find((s) => s.type === "CNAM") || {}).data ? zstr(tes4.subs.find((s) => s.type === "CNAM").data) : "" };
    return { tes4, top, records, errors };
  }
  const hex8 = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, "0");
  const zstr = (d) => decode(d[d.length - 1] === 0 ? d.slice(0, -1) : d);
  const rdU32 = (d, o) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(o || 0, true);
  const rdI32 = (d, o) => new DataView(d.buffer, d.byteOffset, d.byteLength).getInt32(o || 0, true);
  const rdU16 = (d, o) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint16(o || 0, true);
  const rdF32 = (d, o) => new DataView(d.buffer, d.byteOffset, d.byteLength).getFloat32(o || 0, true);

  /** a parsed file back to bytes (the round trip of tools/test-quests.js) */
  function serialize(p) {
    const out = [];
    const rec = (r) => {
      const data = r.compressed || concat(r.subs.map((s) => concat([ascii4(s.type), u16(s.data.length), s.data])));
      return concat([ascii4(r.type), u32(data.length), u32(r.flags), u32(r.fid), u32(r.vc), u16(r.version), u16(r.unknown), data]);
    };
    const grp = (g) => {
      const body = concat(g.children.map((c) => (c.kind === "group" ? grp(c) : rec(c))));
      return concat([ascii4("GRUP"), u32(body.length + 24), g.gtype === 0 ? ascii4(g.label) : u32(g.label), i32(g.gtype), u32(g.stamp), u32(g.unknown), body]);
    };
    out.push(rec(p.tes4));
    for (const c of p.top) out.push(c.kind === "group" ? grp(c) : rec(c));
    return concat(out);
  }

  /** a CTDA in words: { fn, op, value, or, p1, run } */
  function ctda(d) {
    return { op: OP_NAME[d[0] & 0xe0], or: !!(d[0] & 1), useGlobal: !!(d[0] & CTDA_USE_GLOBAL), value: d[0] & CTDA_USE_GLOBAL ? rdU32(d, 4) : rdF32(d, 4), fn: FN_NAME[rdU16(d, 8)] || "function " + rdU16(d, 8), fnIndex: rdU16(d, 8), p1: rdU32(d, 12), p2: rdU32(d, 16), run: rdU32(d, 20), ref: rdU32(d, 24), p3: rdI32(d, 28) };
  }

  // ---------------------------------------------------------------- checks (xEdit-like)
  // the subrecords a record type may have, in the order the game and xEdit expect them. A "(" ... ")" run may repeat
  const ORDER = {
    TES4: ["HEDR", "CNAM", "SNAM", "(", "MAST", "DATA", ")", "ONAM", "INTV", "INCC"],
    GLOB: ["EDID", "FNAM", "FLTV"],
    FACT: ["EDID", "FULL", "XNAM", "DATA", "JAIL", "WAIT", "STOL", "PLCN", "CRGR", "JOUT", "CRVA", "RNAM", "MNAM", "FNAM", "VEND", "VENC", "VENV", "PLVD", "CITC", "CTDA"],
    DIAL: ["EDID", "FULL", "PNAM", "BNAM", "QNAM", "DATA", "SNAM", "TIFC"],
    INFO: ["EDID", "VMAD", "DATA", "ENAM", "TPIC", "PNAM", "CNAM", "TCLT", "DNAM", "(", "TRDT", "NAM1", "NAM2", "NAM3", "SNAM", "LNAM", ")", "CTDA", "CIS1", "CIS2", "RNAM", "ANAM", "TWAT", "ONAM"],
    DLBR: ["EDID", "QNAM", "TNAM", "DNAM", "SNAM"],
    DLVW: ["EDID", "QNAM", "BNAM", "TNAM", "ENAM", "DNAM"],
    MGEF: ["EDID", "VMAD", "OBND", "FULL", "MDOB", "KSIZ", "KWDA", "DATA", "SNDD", "DNAM", "CTDA"],
    SPEL: ["EDID", "OBND", "FULL", "MDOB", "ETYP", "DESC", "SPIT", "(", "EFID", "EFIT", "CTDA", ")"],
  };
  // a perk: its header, then entries PRKE DATA (PRKC CTDA*)* EPFT EPF2 EPF3 EPFD PRKF
  function perkProblem(subs) {
    const HEAD = ["EDID", "VMAD", "FULL", "DESC", "ICON", "MICO", "CTDA", "DATA", "NNAM"];
    const ENTRY = ["PRKE", "DATA", "PRKC", "CTDA", "EPFT", "EPF2", "EPF3", "EPFD", "PRKF"];
    let i = 0, last = -1;
    for (; i < subs.length && subs[i].type !== "PRKE"; i++) {
      const p = HEAD.indexOf(subs[i].type);
      if (p < 0) return `${subs[i].type} is not a PERK header subrecord`;
      if (p < last) return `${subs[i].type} comes after ${HEAD[last]}`;
      last = p;
    }
    let inEntry = false;
    for (; i < subs.length; i++) {
      const t = subs[i].type;
      if (!inEntry) { if (t !== "PRKE") return `${t} outside an entry (PRKE ... PRKF)`; inEntry = true; last = 0; continue; }
      if (t === "PRKF") { inEntry = false; continue; }
      const p = ENTRY.indexOf(t);
      if (p < 1) return `${t} is not a perk entry subrecord`;
      // a new condition tab (PRKC) may follow the CTDAs of the one before
      if (p < last && !(t === "PRKC" && last === 3)) return `${t} comes after ${ENTRY[last]} in an entry`;
      last = p;
    }
    return inEntry ? "the last entry has no PRKF" : "";
  }
  function orderProblem(type, subs) {
    const ord = ORDER[type];
    if (!ord) return "";
    const pos = (t) => ord.indexOf(t);
    let last = -1, loopStart = ord.indexOf("("), loopEnd = ord.indexOf(")");
    for (const s of subs) {
      const p = pos(s.type);
      if (p < 0) return `${s.type} is not a ${type} subrecord`;
      const inLoop = loopStart >= 0 && p > loopStart && p < loopEnd;
      if (p < last && !(inLoop && last > loopStart && last < loopEnd)) return `${s.type} comes after ${ord[last]}`;
      last = p;
    }
    return "";
  }
  // a quest's subrecords in sections: header, stages, objectives, aliases
  function questProblem(subs) {
    const sec = (t) => (["EDID", "VMAD", "FULL", "DNAM", "ENAM", "QTGL", "FLTR"].includes(t) ? 0 : ["NEXT"].includes(t) ? 1 : ["INDX", "QSDT", "CNAM", "NAM0", "SCHR", "SCDA", "SCTX", "QNAM", "SCRO"].includes(t) ? 2
      : ["QOBJ", "NNAM", "QSTA"].includes(t) ? 3 : t === "ANAM" ? 4 : ["ALST", "ALLS", "ALID", "ALFI", "ALFR", "ALUA", "ALFA", "ALRT", "ALFL", "ALFE", "ALFD", "ALCO", "ALCA", "ALCL", "ALNA", "ALNT",
        "ALEQ", "ALEA", "KNAM", "COCT", "CNTO", "SPOR", "OCOR", "GWOR", "ECOR", "ALDN", "ALSP", "ALFC", "ALPC", "VTCK", "ALED", "KSIZ", "KWDA"].includes(t) ? 5 : t === "FNAM" ? -1 : t === "CTDA" ? -2 : 99);
    let cur = 0;
    for (const [i, s] of subs.entries()) {
      let k = sec(s.type);
      if (k === 99) return `${s.type} is not a QUST subrecord`;
      if (k === -1) k = cur >= 5 ? 5 : 3;    // FNAM: an objective's or an alias's flags
      if (k === -2) k = cur;                  // CTDA: belongs to the section it is in
      if (k < cur) return `${s.type} (subrecord ${i}) comes after a later section`;
      cur = k;
    }
    return "";
  }

  function lint(p, opts) {
    opts = Object.assign({ light: true }, opts || {});
    const out = [];
    const bad = (where, msg) => out.push({ level: "error", where, msg });
    const warn = (where, msg) => out.push({ level: "warn", where, msg });
    for (const e of p.errors) bad("file", e);
    if (!p.tes4) return out;
    const h = p.tes4.header;
    if (!h || h.version == null) bad("TES4", "no HEDR (12 bytes)");
    else {
      if (Math.abs(h.version - 1.7) > 0.02) bad("TES4", `HEDR version ${h.version.toFixed(2)}: Skyrim SE plugins have 1.70 or 1.71`);
      let n = 0;
      const walk = (c) => { n++; if (c.kind === "group") c.children.forEach(walk); };
      p.top.forEach(walk);
      if (h.numRecords !== n) bad("TES4", `HEDR says ${h.numRecords} records and groups, the file has ${n}`);
    }
    const ord = orderProblem("TES4", p.tes4.subs);
    if (ord) bad("TES4", ord);
    for (const s of p.tes4.subs.filter((x) => x.type === "MAST")) if (s.data[s.data.length - 1] !== 0) bad("TES4", "a MAST name has no terminating NUL");
    const masters = h ? h.masters : [];
    const own = masters.length;
    if (opts.light && !h.light) bad("TES4", "not ESL-flagged (record flag 0x200)");
    if (p.top.some((c) => c.kind !== "group")) bad("file", "a record outside a group");
    // groups: top groups name their record type; a topic's children group follows its DIAL and holds INFOs only
    const byFid = new Map();
    for (const r of p.records) if (r !== p.tes4) { if (byFid.has(r.fid)) bad(`${r.type} ${hex8(r.fid)}`, "the form id is used twice"); byFid.set(r.fid, r); }
    for (const g of p.top) {
      if (g.kind !== "group") continue;
      if (g.gtype !== 0) bad(`GRUP ${hex8(g.label)}`, `top-level group of type ${g.gtype}`);
      let prev = null;
      for (const c of g.children) {
        if (c.kind === "record" && c.type !== g.label) bad(`GRUP ${g.label}`, `holds a ${c.type} record`);
        if (c.kind === "group") {
          if (g.label !== "DIAL" || c.gtype !== 7) bad(`GRUP ${g.label}`, `holds a group of type ${c.gtype}`);
          else if (!prev || prev.type !== "DIAL" || prev.fid !== c.label) bad(`GRUP ${g.label}`, `the info group ${hex8(c.label)} does not follow its topic`);
          for (const r of c.children) if (r.kind !== "record" || r.type !== "INFO") bad(`GRUP ${hex8(c.label)}`, "holds something other than INFO records");
          if (prev && prev.type === "DIAL") {
            const tifc = prev.subs.find((s) => s.type === "TIFC");
            if (tifc && rdU32(tifc.data) !== c.children.length) bad(`DIAL ${hex8(prev.fid)}`, `TIFC says ${rdU32(tifc.data)} infos, the group has ${c.children.length}`);
          }
        }
        prev = c.kind === "record" ? c : null;
      }
    }
    // records: versions, editor ids, light range, form ids into masters, order
    const edids = new Map();
    let maxLocal = 0;
    const formRef = (r, what, id, want) => {
      if (id === 0) return;
      const mi = id >>> 24;
      if (mi > own) bad(`${r.type} ${hex8(r.fid)}`, `${what} ${hex8(id)} points at master ${mi}; the file has ${own} master${own === 1 ? "" : "s"}`);
      else if (mi === own) {
        const t = byFid.get(id);
        if (!t) bad(`${r.type} ${hex8(r.fid)}`, `${what} ${hex8(id)} is not a record of this file`);
        else if (want && !want.includes(t.type)) bad(`${r.type} ${hex8(r.fid)}`, `${what} ${hex8(id)} is a ${t.type}, not a ${want.join(" / ")}`);
      }
    };
    for (const r of p.records) {
      if (r === p.tes4) continue;
      const where = `${r.type} ${hex8(r.fid)}`;
      if (r.version !== VERSION) warn(where, `form version ${r.version} (Skyrim SE writes ${VERSION})`);
      if (r.fid >>> 24 !== own) bad(where, `the form id's master index ${r.fid >>> 24} is not this file's (${own})`);
      const local = r.fid & 0xffffff;
      maxLocal = Math.max(maxLocal, local);
      if (opts.light && (local < 0x800 || local > 0xfff)) bad(where, "outside the light plugin range 000800-000FFF");
      for (const s of r.subs) if (["EDID", "FULL", "NAM1", "NAM2", "NAM3", "RNAM", "CNAM", "NNAM", "ALID", "MAST"].includes(s.type) && !((r.type === "INFO" || r.type === "PACK") && s.type === "CNAM") && !(r.type === "DIAL" && s.type === "SNAM")
        && s.data[s.data.length - 1] !== 0) bad(where, `${s.type} has no terminating NUL`);
      const ed = r.subs.find((s) => s.type === "EDID");
      if (!ed && r.type !== "INFO") bad(where, "no editor id");
      if (ed) { const e = zstr(ed.data).toLowerCase(); if (edids.has(e)) bad(where, `editor id ${zstr(ed.data)} is also on ${edids.get(e)}`); edids.set(e, where); }
      const op = r.type === "QUST" ? questProblem(r.subs) : r.type === "PERK" ? perkProblem(r.subs) : orderProblem(r.type, r.subs);
      if (op) bad(where, "subrecord order: " + op);
      const get = (t) => r.subs.find((s) => s.type === t);
      if (r.type === "DIAL") {
        for (const [t, n] of [["PNAM", 4], ["BNAM", 4], ["QNAM", 4], ["DATA", 4], ["SNAM", 4], ["TIFC", 4]]) { const s = get(t); if (!s) bad(where, `no ${t}`); else if (s.data.length !== n) bad(where, `${t} is ${s.data.length} bytes, not ${n}`); }
        if (get("QNAM")) formRef(r, "QNAM", rdU32(get("QNAM").data), ["QUST"]);
        if (get("BNAM")) formRef(r, "BNAM", rdU32(get("BNAM").data), ["DLBR"]);
      }
      if (r.type === "INFO") {
        const t = get("TRDT"); if (!t || t.data.length !== 24) bad(where, "TRDT is not 24 bytes");
        const en = get("ENAM"); if (!en || en.data.length !== 4) bad(where, "ENAM is not 4 bytes");
        if (!get("NAM1")) bad(where, "no response text (NAM1)");
      }
      if (r.type === "PERK") {
        const dt = get("DATA"); if (!dt || dt.data.length !== 5) bad(where, "the header DATA is not 5 bytes");
        let ep = null;
        for (const s of r.subs) {
          if (s.type === "PRKE") { ep = { prke: s.data, data: null, tabs: [] }; if (s.data.length !== 3) bad(where, "a PRKE is not 3 bytes"); }
          else if (ep && s.type === "DATA" && !ep.data) {
            ep.data = s.data;
            if (ep.prke[0] === PERK_ENTRY_POINT) {
              if (s.data.length !== 3) bad(where, "an entry point's DATA is not 3 bytes");
              else if (s.data[0] === EP_ACTIVATE && s.data[2] !== ACTIVATE_TABS) bad(where, `an Activate entry has ${s.data[2]} condition tabs: it takes ${ACTIVATE_TABS} (perk owner, target); with 3 the choice never shows`);
            }
          } else if (ep && s.type === "PRKC") { if (s.data.length !== 1 || (ep.data && s.data[0] >= ep.data[2])) bad(where, "a PRKC names a condition tab the entry doesn't have"); }
          else if (ep && s.type === "EPFT") ep.epft = s.data[0];
          else if (ep && s.type === "EPFD" && ep.epft === EPFT_SPELL) { if (s.data.length !== 4) bad(where, "an EPFD (spell) is not 4 bytes"); else formRef(r, "EPFD", rdU32(s.data), ["SPEL"]); }
          else if (s.type === "PRKF") ep = null;
        }
      }
      if (r.type === "SPEL") {
        const sp = get("SPIT"); if (!sp || sp.data.length !== 36) bad(where, "SPIT is not 36 bytes");
        const efs = r.subs.filter((x) => x.type === "EFID");
        if (!efs.length) bad(where, "no effect (EFID)");
        for (const s of efs) formRef(r, "EFID", rdU32(s.data), ["MGEF"]);
        if (r.subs.filter((x) => x.type === "EFIT").length !== efs.length) bad(where, "each EFID needs its EFIT");
      }
      if (r.type === "FACT") { const dt = get("DATA"); if (!dt || dt.data.length !== 4) bad(where, "DATA is not 4 bytes"); const cr = get("CRVA"); if (cr && ![12, 16, 20].includes(cr.data.length)) bad(where, "CRVA is not 12, 16 or 20 bytes"); }
      if (r.type === "MGEF") { const dt = get("DATA"); if (!dt || dt.data.length !== 152) bad(where, "DATA is not 152 bytes"); }
      if (r.type === "INFO" || r.type === "PERK" || r.type === "MGEF" || r.type === "SPEL") {
        for (const s of r.subs.filter((x) => x.type === "CTDA")) {
          if (s.data.length !== 32) { bad(where, `a CTDA is ${s.data.length} bytes, not 32`); continue; }
          const c = ctda(s.data);
          if (!(c.fnIndex in FN_NAME)) warn(where, `condition function ${c.fnIndex} (not one the Studio writes)`);
          if (OP_NAME[s.data[0] & 0xe0] == null) bad(where, "a CTDA has an unknown comparison");
          const def = FN[c.fn];
          if (def && def[1] === "form") formRef(r, `${c.fn}'s parameter`, c.p1, c.fn === "GetStage" || c.fn === "GetQuestRunning" ? ["QUST"] : c.fn === "GetGlobalValue" ? ["GLOB"] : null);
          if (c.p3 !== -1) warn(where, `a CTDA's third parameter is ${c.p3}, not -1`);
          if (c.useGlobal) formRef(r, `${c.fn}'s comparison value (a global)`, c.value, ["GLOB"]);
          if (c.run === 2) formRef(r, `${c.fn}'s reference`, c.ref, null);
          else if (c.ref) warn(where, `${c.fn} names a reference but doesn't run on it`);
        }
      }
      if (r.type === "DLBR") {
        if (get("QNAM")) formRef(r, "QNAM", rdU32(get("QNAM").data), ["QUST"]); else bad(where, "no QNAM");
        if (get("SNAM")) formRef(r, "SNAM", rdU32(get("SNAM").data), ["DIAL"]); else bad(where, "no starting topic (SNAM)");
      }
      if (r.type === "DLVW") {
        if (get("QNAM")) formRef(r, "QNAM", rdU32(get("QNAM").data), ["QUST"]);
        for (const s of r.subs.filter((x) => x.type === "BNAM")) formRef(r, "BNAM", rdU32(s.data), ["DLBR"]);
      }
      if (r.type === "GLOB") {
        const f = get("FNAM"); if (!f || f.data.length !== 1 || ![0x73, 0x6c, 0x66].includes(f.data[0])) bad(where, "FNAM is not 's', 'l' or 'f'");
        if (!get("FLTV") || get("FLTV").data.length !== 4) bad(where, "FLTV is not 4 bytes");
      }
      if (r.type === "QUST") {
        const dn = get("DNAM"); if (!dn || dn.data.length !== 12) bad(where, "DNAM is not 12 bytes");
        if (!get("NEXT")) warn(where, "no NEXT marker");
        const aliases = new Set();
        let cur = null;
        for (const s of r.subs) {
          if (s.type === "ALST") { cur = rdU32(s.data); if (aliases.has(cur)) bad(where, `alias ${cur} twice`); aliases.add(cur); }
          if (s.type === "ALFR" || s.type === "ALUA") formRef(r, s.type, rdU32(s.data), null);
          if (s.type === "INDX" && s.data.length !== 4) bad(where, "an INDX is not 4 bytes");
          if (s.type === "QSDT" && s.data.length !== 1) bad(where, "a QSDT is not 1 byte");
          if (s.type === "QOBJ" && s.data.length !== 2) bad(where, "a QOBJ is not 2 bytes");
        }
        const anam = get("ANAM");
        const next = anam ? rdU32(anam.data) : 0;
        for (const a of aliases) if (a >= next) bad(where, `alias ${a} is not below ANAM (next alias id ${next})`);
        for (const s of r.subs.filter((x) => x.type === "QSTA")) { const a = rdI32(s.data); if (!aliases.has(a)) bad(where, `an objective targets alias ${a}, which the quest doesn't have`); }
        const stages = r.subs.filter((x) => x.type === "INDX").map((x) => rdU16(x.data));
        if (stages.some((x, i) => i && x <= stages[i - 1])) bad(where, "the stages are not in ascending order");
        const objs = r.subs.filter((x) => x.type === "QOBJ").map((x) => rdU16(x.data));
        if (new Set(objs).size !== objs.length) bad(where, "an objective index is there twice");
      }
    }
    if (h && h.nextObjectId != null && maxLocal && h.nextObjectId <= maxLocal) bad("TES4", `HEDR's next object id ${hex8(h.nextObjectId)} is not above the highest form id ${hex8(maxLocal)}`);
    if (opts.light && p.records.length - 1 > 2048) bad("file", "more than 2048 records in a light plugin");
    // the topics: every DIAL in a branch whose starting topic it is, and in a quest
    const dlbr = p.records.filter((r) => r.type === "DLBR");
    for (const r of p.records.filter((x) => x.type === "DIAL")) {
      const b = r.subs.find((s) => s.type === "BNAM");
      const br = b && byFid.get(rdU32(b.data));
      if (br && rdU32(br.subs.find((s) => s.type === "SNAM").data) !== r.fid) warn(`DIAL ${hex8(r.fid)}`, "its branch starts with another topic");
      if (!b) warn(`DIAL ${hex8(r.fid)}`, "in no branch");
    }
    if (dlbr.length && !p.records.some((r) => r.type === "QUST")) warn("file", "branches but no quest");
    return out;
  }

  /** a record's subrecord types, with a run of the same type written once ("CTDA*"): for comparing layouts */
  function layout(r) {
    const out = [];
    for (const s of r.subs) { if (out.length && out[out.length - 1].replace(/\*$/, "") === s.type) out[out.length - 1] = s.type + "*"; else out.push(s.type); }
    return out;
  }
  /** a parsed plugin in words, for tests and the MCP: the quests, topics and conditions */
  function describe(p) {
    const out = [];
    const ed = (r) => { const e = r && r.subs.find((s) => s.type === "EDID"); return e ? zstr(e.data) : ""; };
    for (const r of p.records) {
      if (r === p.tes4) continue;
      const line = { type: r.type, formId: hex8(r.fid), edid: ed(r) };
      const get = (t) => r.subs.find((s) => s.type === t);
      if (r.type === "DIAL") line.text = zstr(get("FULL").data);
      const cond = (s) => { const c = ctda(s.data); return `${c.fn}(${c.p1 ? hex8(c.p1) : ""}) ${c.op} ${c.useGlobal ? "global " + hex8(c.value) : c.value}${c.or ? " OR" : ""}`; };
      if (r.type === "INFO") { line.reply = zstr(get("NAM1").data); line.goodbye = !!(rdU16(get("ENAM").data) & 1); line.conditions = r.subs.filter((s) => s.type === "CTDA").map(cond); }
      if (r.type === "PERK") {
        // each entry: its prompt word, its spell and its conditions per tab
        line.entries = [];
        let e = null, tab = 0;
        for (const s of r.subs) {
          if (s.type === "PRKE") { e = { conditions: [] }; tab = 0; line.entries.push(e); }
          else if (!e) continue;
          else if (s.type === "DATA" && e.entryPoint == null) { e.entryPoint = s.data[0]; e.function = s.data[1]; e.tabs = s.data[2]; }
          else if (s.type === "PRKC") tab = s.data[0];
          else if (s.type === "CTDA") e.conditions.push(`tab ${tab}: ${cond(s)}`);
          else if (s.type === "EPF2") e.word = zstr(s.data);
          else if (s.type === "EPF3") e.flags = rdU32(s.data);
          else if (s.type === "EPFD") e.spell = hex8(rdU32(s.data));
          else if (s.type === "PRKF") e = null;
        }
      }
      if (r.type === "SPEL") line.effects = r.subs.filter((s) => s.type === "EFID").map((s) => hex8(rdU32(s.data)));
      if (r.type === "MGEF" || r.type === "SPEL") line.name = get("FULL") ? zstr(get("FULL").data) : "";

      if (r.type === "QUST") {
        line.title = get("FULL") ? zstr(get("FULL").data) : "";
        line.stages = r.subs.filter((s) => s.type === "INDX").map((s) => rdU16(s.data));
        line.journal = r.subs.filter((s) => s.type === "CNAM").map((s) => zstr(s.data));
        line.objectives = r.subs.filter((s) => s.type === "NNAM").map((s) => zstr(s.data));
        line.aliases = r.subs.filter((s) => s.type === "ALID").map((s) => zstr(s.data));
      }
      out.push(line);
    }
    return out;
  }

  /** the header's author and description from a pack's pack.json: every exporter (the Studio, the MCP, the tests)
      uses these, so the same quests.json always gives the same bytes */
  function packOptions(meta) {
    meta = isObj(meta) ? meta : {};
    const name = typeof meta.name === "string" ? meta.name : typeof meta.id === "string" ? meta.id : "";
    return { author: typeof meta.author === "string" && meta.author ? meta.author.slice(0, 120) : "", description: name ? `${name.slice(0, 200)}: quests made with the OStim VN Studio` : "" };
  }

  return { build, parse, serialize, lint, layout, describe, ctda, encode, decode, packOptions, FN, OPS, VERSION };
});
