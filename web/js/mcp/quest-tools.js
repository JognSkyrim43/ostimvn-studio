// The Studio MCP's quest tools (docs/quests.md): list, make and change a pack's quests.json, add starts (a line to
// pick when talking to an actor, or a prompt on the actor; the story it plays; what changes after), preview a quest
// as the game would run it,
// and export the quest plugin. The model, its checks and the simulation are the Studio's (js/quest-core.js); the
// plugin writer is js/esp.js. Installed by tools.js (installQuestTools(tool, helpers, D)), so the CLI
// (tools/osv-studio.js) and the Studio's live MCP have them too. Files go through the host D: loadQuests, saveQuests,
// hasQuests, packMeta, modRoot, writeModFiles.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../quest-core.js"), require("../esp.js"));
  else root.OsvMcpQuestTools = factory(root.QuestCore, root.Esp);
})(typeof self !== "undefined" ? self : this, function (QC, Esp) {
"use strict";
// the host's error class (set by installQuestTools): what is wrong, how to fix it, a corrected call
let UserError = Error;
// the installed OStim actor types in lower case (set by installQuestTools), to guess a found creature's type
let typesOf = async () => [];

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const j = (v) => JSON.stringify(v, null, 1);
const clone = (v) => JSON.parse(JSON.stringify(v));

/** the plugin name a new quests.json gets: the pack id in CamelCase */
function defaultPlugin(pack) {
  const base = QC.camel(String(pack.id).replace(/[^A-Za-z0-9_-]+/g, "-")).replace(/[^A-Za-z0-9]/g, "") || "MyQuests";
  return `OSVQ_${base}`.slice(0, 50) + ".esp";
}
const checkOf = (pack, model) => QC.check(model, { scripts: pack.scripts });
const fmt = (r) => ({ errors: r.errors, warnings: r.warnings, items: r.items.map((i) => ({ level: i.level, where: i.where, msg: i.msg })) });
// warnings every quest has while it is being built (its starts come later): check lists them, the write tools'
// replies only count them
const BUILDING = /nothing moves the quest to this stage|has no starts/;
/** a write tool's check in short: every error, the warnings this call added (not the building ones), a count of the rest */
function brief(before, after) {
  const old = new Set(before.items.map((i) => i.where + "|" + i.msg));
  const errs = after.items.filter((i) => i.level === "error"), warns = after.items.filter((i) => i.level === "warn");
  const shown = warns.filter((i) => !old.has(i.where + "|" + i.msg) && !BUILDING.test(i.msg));
  const rest = warns.length - shown.length;
  return { errors: errs.length, warnings: warns.length, items: errs.concat(shown).map((i) => `${i.level}: ${i.where}: ${i.msg}`),
    note: rest ? `${rest} other warning${rest > 1 ? "s" : ""} (shown before, or normal while building: stages nothing moves to yet, quests without starts): check lists them` : undefined };
}
/** refuses a change that adds check errors (unless allow): the new errors, said in words */
function guard(before, after, allow, example) {
  const old = new Set(before.items.filter((i) => i.level === "error").map((i) => i.where + "|" + i.msg));
  const added = after.items.filter((i) => i.level === "error" && !old.has(i.where + "|" + i.msg));
  if (added.length && !allow) throw new UserError("the change would add check errors, so nothing was written:\n" + added.map((i) => `- ${i.where}: ${i.msg}`).join("\n"),
    'fix the arguments, or pass "allow_errors": true and fix them with a later call', example);
}

const PAIR = { any: "any", anyone: "any", mf: "MF", fm: "MF", ff: "FF", mm: "MM" };
// with a creature actor, Who is the player's sex
const PAIR_CREATURE = { any: "any", anyone: "any", m: "M", man: "M", male: "M", f: "F", woman: "F", female: "F" };
function pairing(v, creature, example) {
  if (v == null || v === "") return undefined;
  const k = String(v).toLowerCase().replace(/[^a-z]/g, "");
  const p = (creature ? PAIR_CREATURE : PAIR)[k];
  if (!p && creature) throw new UserError(`pairing '${v}': the actor is a creature, so the pairing is the player's sex`, '"any", "M" (a male player) or "F" (a female player)', example);
  if (!p) throw new UserError(`pairing '${v}' is not one of any, MF, FF, MM`, '"any" (anyone), "MF" (a man and a woman), "FF" (two women), "MM" (two men); with a creature actor: "M" or "F" (the player)', example);
  return p;
}
function hours(v, example) {
  if (v == null || v === "") return undefined;
  if (typeof v === "string") { const m = /^\s*(\d{1,2})(?::00)?\s*-\s*(\d{1,2})(?::00)?\s*$/.exec(v); if (m) v = [+m[1], +m[2]]; }
  if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === "number" && x >= 0 && x <= 24)) throw new UserError(`hour ${JSON.stringify(v)} is not [from, to]`, 'e.g. [18, 4] (6 pm to 4 am) or "18-4"', example);
  return v;
}

/** the actor a name, key or id means: one of the model's actors, else a character from the game's list (added) */
async function actor(model, q, character, example, nameHint) {
  if (typeof q !== "string" || !q.trim()) throw new UserError("an actor is missing", 'give a name ("Jenassa", "Ember") or a character id ("Skyrim.esm|0B9982")', example);
  const s = q.trim(), low = s.toLowerCase();
  for (const [k, n] of Object.entries(model.npcs)) if (k === low || (n && ((n.name || "").toLowerCase() === low || (n.id || "").toLowerCase() === low))) return k;
  let c;
  try { c = await character(s, example); }
  catch (e) {
    // a name nobody has: say which call comes first (the actor is added once, then its name works everywhere)
    if (e instanceof UserError && !QC.CHAR.test(s)) throw new UserError(e.message, `find the id with list_characters {"query": "${s.split(/\s+/)[0]}"}, then add the actor first: add_actor {"npc": "<plugin>|<6 hex>", "name": "${s}"} (it works before any quest exists); after that "${s}" works in new_quest targets and add_start`, example);
    throw e;
  }
  if (!c || !c.id || !QC.CHAR.test(c.id)) throw new UserError(`'${s}' is not a character`, "search with list_characters and give the id", example);
  // an id the character lists don't know has no name: the journal and the Studio would show the bare id
  const name = nameHint && String(nameHint).trim() ? String(nameHint).trim() : c.name && !QC.CHAR.test(c.name) ? c.name : "";
  if (!name) throw new UserError(`'${s}' is not in the character lists, so its name is unknown (the journal would say "${s} liked that")`, `give the name with it: add_actor {"npc": "${s}", "name": "<the character's name>"}; then use that name or the id`, Object.assign({}, example, { npc: s, name: "<name>" }));
  c = Object.assign({}, c, { name });
  let key = String(c.name || s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!/^[a-z]/.test(key)) key = "npc-" + key;
  key = key.slice(0, 28) || "npc";
  let k = key, n = 2;
  while (model.npcs[k]) k = key + "-" + n++;
  const npc = { id: c.id, name: c.name || s };
  if (c.ref) npc.ref = c.ref;
  if (typeof c.female === "boolean") npc.female = c.female;
  if (typeof c.unique === "boolean") npc.unique = c.unique;
  if (c.creature) { const t = QC.guessType(c.race, await typesOf()); if (t) npc.type = t; }
  model.npcs[k] = npc;
  return k;
}
async function stagesArg(model, list, character, example) {
  if (!Array.isArray(list)) throw new UserError("stages must be a list", '[{"stage": 10, "journal": "...", "objectives": [{"text": "Talk to Jenassa", "target": "Jenassa"}]}]', example);
  const out = [];
  for (const [i, s] of list.entries()) {
    if (!isObj(s)) throw new UserError(`stage ${i} is not an object`, '{"stage": 10, "journal": "..."}', example);
    const st = { stage: s.stage, journal: s.journal == null ? "" : String(s.journal) };
    if (s.complete) st.complete = true;
    st.objectives = [];
    for (const o of s.objectives || []) {
      const ob = typeof o === "string" ? { text: o } : isObj(o) ? { text: o.text } : null;
      if (!ob) throw new UserError(`stage ${s.stage}: an objective is not text or { text, target }`, '{"text": "Talk to Jenassa", "target": "Jenassa"}', example);
      if (isObj(o) && o.target) ob.target = await actor(model, String(o.target), character, example);
      if (isObj(o) && Number.isInteger(o.index)) ob.index = o.index;
      st.objectives.push(ob);
    }
    for (const k of Object.keys(s)) if (!["stage", "journal", "complete", "objectives"].includes(k)) throw new UserError(`stage ${s.stage}: unknown field '${k}'`, "a stage has stage, journal, objectives and complete", example);
    out.push(st);
  }
  return out;
}
/** keeps the form ids and objective indexes a stage list had (same stage number, same objective text) */
function keepIndexes(oldStages, stages) {
  for (const s of stages) {
    const o = (oldStages || []).find((x) => isObj(x) && x.stage === s.stage);
    if (!o) continue;
    for (const ob of s.objectives) {
      if (ob.index != null) continue;
      const same = (o.objectives || []).find((x) => isObj(x) && x.text === ob.text && x.index != null);
      if (same) ob.index = same.index;
    }
  }
  return stages;
}

function summary(pack, model) {
  const m = QC.normalize(model);
  const folder = pack.rel.split("/").at(-1);
  return {
    pack: pack.rel, plugin: m.plugin,
    actors: Object.entries(m.npcs).map(([k, n]) => ({ key: k, name: n.name, id: n.id, ref: n.ref, nearby_key: n.id && !n.match ? `${folder}:${k}` : undefined, female: n.female, kind: QC.isCreature(n) ? QC.actorType(n) : "human", match: n.match })),
    quests: Object.entries(m.quests).map(([qk, q]) => ({
      quest: qk, title: q.title, type: q.type || "side", starts_with_game: q.startsWithGame !== false,
      stages: QC.stagesOf(q).map((s) => ({ stage: s.stage, journal: s.journal, complete: s.complete || undefined, objectives: s.objectives.length ? s.objectives.map((o) => o.text + (o.target ? ` (${QC.npcName(m, o.target)})` : "")) : undefined })),
      starts: q.starts.map((st) => {
        const ss = QC.storiesOf(st), story = ss.length > 1 ? { stories: ss, pick: QC.pickOf(st) } : { story: ss[0] };
        if (QC.isEvent(st)) return Object.assign({ id: st.id, in_words: QC.describe(m, qk, st), how: "event", on: st.on, at: st.at, event: st.event }, story);
        if (QC.isInteract(st)) return Object.assign({ id: st.id, in_words: QC.describe(m, qk, st), how: "interact", prompt: st.interact }, story);
        if (QC.isSpell(st)) return Object.assign({ id: st.id, in_words: QC.describe(m, qk, st), how: "spell", spell: st.spell }, story);
        return Object.assign({ id: st.id, in_words: QC.describe(m, qk, st), how: "talk", say: st.say, reply: st.reply }, story);
      }),
    })),
    check: fmt(checkOf(pack, model)),
  };
}

return function installQuestTools(tool, h, D) {
  UserError = D.UserError;
  typesOf = async () => { try { if (D.scenes) await D.scenes(); return Object.keys((D.actorTypes && D.actorTypes()) || {}); } catch (e) { return []; } };
  const { P, packDir, character, walkStory, CHOICES } = h;
  const SUMMON = { anyOf: [{ type: "object" }, { type: "array", items: { type: "object" } }, { type: "null" }],
    description: 'API 4. {"base":"Skyrim.esm|0204C0","as":"flame","at":"lydia","fx":"conjure","dismiss":"end"} or a list of up to four. Pass null to remove it.' };
  const setSummon = (owner, value) => { if (value === null) delete owner.summon; else if (value !== undefined) owner.summon = value; };
  const mustWrite = async (dir) => {
    if (!(await D.writable(dir))) throw new UserError(`the pack '${D.relOf(dir)}' is not writable by the tools`, "copy it to out/studio/<name> first, or work in a pack under scripts/, out/ or examples/");
  };
  /** the quest items for the check tool (an empty list when the pack has no quests.json) */
  async function questItems(dir, pack) {
    let model;
    try { model = await D.loadQuests(dir); } catch (e) { return [{ level: "error", where: `${pack.rel}/quests.json`, msg: e.message, scriptId: "", beatId: "" }]; }
    if (!model) return [];
    const ctx = QC.summonBases(model).length ? await summonContext(model, await D.scenes()) : {};
    const out = QC.check(model, { scripts: pack.scripts, ...ctx }).items.map((i) => ({ level: i.level, where: `quests.json: ${i.where}`, msg: i.msg, scriptId: "", beatId: "", quest: i.quest || undefined, start: i.start || undefined }));
    const meta = (await D.packMeta(dir)) || {};
    const api = QC.summonBases(model).length ? 4 : 2;
    if (!(Number.isInteger(meta.api) && meta.api >= api)) out.push({ level: "error", where: `${pack.rel}/pack.json`, msg: `set "api": ${api} for this pack's quest effects (export_esp and the quest tools set it)`, scriptId: "", beatId: "" });
    return out;
  }
  async function summonContext(model, S) {
    const bases = QC.summonBases(model), records = new Map(), missing = new Set();
    await Promise.all(bases.map(async (base) => {
      const { list, source } = await D.gameIndex("npc", { query: base, limit: 1 });
      const npc = list.find((n) => n.id.toLowerCase() === base.toLowerCase());
      if (npc) records.set(base.toLowerCase(), npc);
      else if (!/demo|fixture/i.test(source)) missing.add(base.toLowerCase());
    }));
    return { npcOf: (base) => records.get(base.toLowerCase()), missingNpc: (base) => missing.has(base.toLowerCase()),
      scenes: S.checkMap, actorTypes: Object.keys(D.actorTypes()) };
  }
  const loadQuests = (dir) => D.loadQuests(dir);
  const saveQuests = async (dir, model) => { await mustWrite(dir); await D.saveQuests(dir, model); };
  const questFile = (dir) => D.relOf(dir) + "/quests.json";

  /** the stories a start plays whose trigger is unset get "quest" (else they also show as Play buttons): the pack's
      scripts in memory too, so the check after sees it. -> what it did, for the reply */
  async function questTrigger(pack, ids) {
    const changed = {};
    for (const sid of ids) {
      const s = pack.scripts[sid];
      if (!isObj(s)) continue;
      const main = typeof s.versionOf === "string" && isObj(pack.scripts[s.versionOf]) ? s.versionOf : sid;
      const m = pack.scripts[main];
      if (m.trigger != null || changed[main]) continue;
      const out = {};
      for (const [k, v] of Object.entries(m)) { out[k] = v; if (k === "title") out.trigger = "quest"; }
      if (!out.trigger) out.trigger = "quest";
      changed[main] = out;
    }
    const ids2 = Object.keys(changed);
    if (!ids2.length) return [];
    await D.savePack(pack, changed);
    Object.assign(pack.scripts, changed);
    return ids2.map((x) => `set story '${x}' to trigger "quest" (a quest start plays it, so it is no Play button; edit_story {"set": {"trigger": ["manual", "quest"]}} keeps both)`);
  }

  const QUEST = { type: "string", description: 'the quest key: short, lower-case, e.g. "coin"' };
  const ALLOW = { type: "boolean", description: "keep a change that adds check errors (a later call fixes them). Default false: such changes are refused" };

  tool("list_quests", "List a pack's quests (its quests.json, docs/quests.md): the actors (human, or a creature type), each quest's stages with journal text and objectives, its starts in plain words, and the check result.\n" +
    'Example: {"pack": "my-stories"}. Leave out "pack" to list every pack that has quests.',
    { pack: P }, [],
    async (a) => {
      const dirs = [];
      if (a.pack) dirs.push(await packDir(a, { pack: "my-stories" }));
      else for (const d of await D.listPacks()) if (await D.hasQuests(d)) dirs.push(d);
      const out = [];
      for (const d of dirs) { const pack = await D.loadPack(d), m = await loadQuests(d); out.push(m ? summary(pack, m) : { pack: pack.rel, quests: [], note: "no quests yet: new_quest makes the first" }); }
      return { text: j(out) };
    });

  tool("new_quest", "Make a quest in a pack: a title for the journal and its stages (each with journal text and objectives that point at an actor). quests.json is made when the pack has none, and pack.json gets \"api\": 2.\n" +
    'Example: {"pack": "my-stories", "quest": "coin", "title": "A Coin for Jenassa", "stages": [{"stage": 10, "journal": "Jenassa wants to talk.", "objectives": [{"text": "Talk to Jenassa", "target": "Jenassa"}]}, {"stage": 20, "journal": "We talked.", "complete": true}]}\n' +
    'Optional: "type" "side" (default) or "misc", "starts_with_game" (default true: the quest runs from a new game or the next load, at its first stage), "plugin" (the .esp name, for the first quest of a pack). Then add starts with add_start.',
    { pack: P, quest: QUEST, title: { type: "string" }, type: { type: "string", enum: ["side", "misc"] }, starts_with_game: { type: "boolean" },
      stages: { type: "array", items: { type: "object" }, description: '[{"stage": 10, "journal": "...", "objectives": [{"text": "...", "target": "<actor>"}], "complete": false}]' },
      plugin: { type: "string", description: 'the plugin file, e.g. "MyStories_Quests.esp"' }, allow_errors: ALLOW },
    ["pack", "quest", "title"],
    async (a) => {
      const ex = { pack: "my-stories", quest: "coin", title: "A Coin for Jenassa", stages: [{ stage: 10, journal: "Jenassa wants to talk.", objectives: [{ text: "Talk to Jenassa", target: "Jenassa" }] }] };
      const dir = await packDir(a, ex, true), pack = await D.loadPack(dir);
      await mustWrite(dir);
      const model = QC.normalize((await loadQuests(dir)) || QC.empty(a.plugin || defaultPlugin(pack)));
      const before = checkOf(pack, model);
      if (a.plugin) model.plugin = a.plugin;
      const qk = String(a.quest).trim();
      if (!QC.KEY.test(qk)) throw new UserError(`'${a.quest}' is not a quest key`, 'lower-case letters, digits, - and _, starting with a letter: "coin"', ex);
      if (model.quests[qk]) throw new UserError(`the pack already has a quest '${qk}'`, "change it with edit_quest, or pick another key", ex);
      const stages = a.stages ? await stagesArg(model, a.stages, character, ex) : [{ stage: 10, journal: "", objectives: [] }];
      const q = { title: String(a.title).trim(), type: a.type || "side", startsWithGame: a.starts_with_game !== false, stages, starts: [] };
      model.quests[qk] = q;
      const after = checkOf(pack, model);
      guard(before, after, a.allow_errors, ex);
      await saveQuests(dir, model);
      return { text: j(Object.assign({ ok: true, made: qk, file: questFile(dir), next: `add_start {"pack": "${pack.rel}", "quest": "${qk}", "id": "...", "npc": "<actor>", "say": "...", "reply": "...", "story": "<story id>"}` }, summary(pack, model), { check: brief(before, after) })) };
    });

  tool("edit_quest", "Change a quest: its title, type, whether it starts with the game, its stages (the whole list, or add / remove one), remove a start; or delete the quest. Also renames the plugin.\n" +
    'Example: {"pack": "my-stories", "quest": "coin", "set": {"title": "Jenassa\'s Coin"}, "add_stage": {"stage": 30, "journal": "Done.", "complete": true}}\n' +
    'Set a start’s summon with {"start":"evening","summon":{...}}; use on_end.summon or endings.<beat>.summon for end effects. Null removes the summon.\n' +
    'Other forms: {"stages": [...]} replaces every stage (objectives keep their numbers when their text stays), {"remove_stage": 20}, {"remove_start": "evening"}, {"delete": true}, {"plugin": "New.esp"}. In quests.json, affection uses actor keys (add_actor\'s "key"), not names.',
    { pack: P, quest: QUEST, set: { type: "object", description: '{"title", "type": "side"|"misc", "starts_with_game": true|false}' },
      stages: { type: "array", items: { type: "object" } }, add_stage: { type: "object" }, remove_stage: { type: "integer" }, remove_start: { type: "string" },
      start: { type: "string", description: "Start id to edit" }, summon: SUMMON,
      on_end: { type: "object", description: "Patch the selected start’s on_end.summon" },
      endings: { type: "object", description: "Patch summon in each selected end beat" },
      delete: { type: "boolean" }, plugin: { type: "string" }, allow_errors: ALLOW },
    ["pack", "quest"],
    async (a) => {
      const ex = { pack: "my-stories", quest: "coin", set: { title: "Jenassa's Coin" } };
      const dir = await packDir(a, ex), pack = await D.loadPack(dir);
      const raw = await loadQuests(dir);
      if (!raw) throw new UserError(`the pack '${pack.rel}' has no quests`, "make one with new_quest", ex);
      const model = QC.normalize(raw), before = checkOf(pack, model);
      const qk = String(a.quest).trim(), q = model.quests[qk];
      if (!q) throw new UserError(`the pack has no quest '${qk}'`, `use one of: ${Object.keys(model.quests).join(", ") || "none (new_quest)"}`, ex);
      const did = [];
      if (a.delete) {
        delete model.quests[qk]; did.push("deleted the quest");
      } else {
        if (a.set != null) {
          if (!isObj(a.set)) throw new UserError("set must be an object", '{"title": "..."}', ex);
          for (const [k, v] of Object.entries(a.set)) {
            if (k === "title") q.title = String(v).trim();
            else if (k === "type") { if (!QC.TYPES[v]) throw new UserError(`type '${v}' is not side or misc`, '"side" or "misc"', ex); q.type = v; }
            else if (k === "starts_with_game" || k === "startsWithGame") q.startsWithGame = !!v;
            else throw new UserError(`set: unknown field '${k}'`, "title, type, starts_with_game", ex);
            did.push(`set ${k}`);
          }
        }
        if (a.stages) { q.stages = keepIndexes(q.stages, await stagesArg(model, a.stages, character, ex)); did.push("replaced the stages"); }
        if (a.add_stage) {
          const [s] = await stagesArg(model, [a.add_stage], character, ex);
          if (q.stages.some((x) => x.stage === s.stage)) throw new UserError(`the quest has a stage ${s.stage} already`, `pick another number, or replace the list with "stages"`, ex);
          q.stages.push(s); q.stages.sort((x, y) => x.stage - y.stage); did.push(`added stage ${s.stage}`);
        }
        if (a.remove_stage != null) {
          const i = q.stages.findIndex((x) => x.stage === a.remove_stage);
          if (i < 0) throw new UserError(`the quest has no stage ${a.remove_stage}`, `stages: ${q.stages.map((x) => x.stage).join(", ")}`, ex);
          q.stages.splice(i, 1); did.push(`removed stage ${a.remove_stage}`);
        }
        if (a.start != null || a.summon !== undefined || a.on_end != null || a.endings != null) {
          const st = q.starts.find((x) => x.id === a.start);
          if (!st) throw new UserError("choose an existing start with start", q.starts.map((x) => x.id).join(", "), ex);
          setSummon(st, a.summon);
          const patch = (e, x) => {
            if (!isObj(x) || !Object.hasOwn(x, "summon") || Object.keys(x).length !== 1)
              throw new UserError("this edit expects a summon field", '{"summon":{"base":"Skyrim.esm|0204C0","as":"flame"}}', ex);
            setSummon(e, x.summon);
          };
          if (a.on_end != null) patch(st.onEnd ||= {}, a.on_end);
          if (a.endings != null) {
            if (!isObj(a.endings)) throw new UserError("endings must name end beats", '{"end":{"summon":null}}', ex);
            for (const [beat, x] of Object.entries(a.endings)) {
              const e = { ...st.endings?.[beat] };
              patch(e, x);
              if (Object.keys(e).length) (st.endings ||= {})[beat] = e;
              else if (st.endings) delete st.endings[beat];
            }
          }
          did.push(`edited ${a.start}`);
        }
        if (a.remove_start) {
          const i = q.starts.findIndex((x) => x.id === a.remove_start);
          if (i < 0) throw new UserError(`the quest has no start '${a.remove_start}'`, `starts: ${q.starts.map((x) => x.id).join(", ") || "none"}`, ex);
          q.starts.splice(i, 1); did.push(`removed start ${a.remove_start}`);
        }
      }
      if (a.plugin) { model.plugin = String(a.plugin).trim(); did.push("renamed the plugin"); }
      if (!did.length) throw new UserError("nothing to change", 'give "set", "stages", "add_stage", "remove_stage", "remove_start", "plugin" or "delete"', ex);
      const after = checkOf(pack, model);
      guard(before, after, a.allow_errors, ex);
      await saveQuests(dir, model);
      return { text: j(Object.assign({ ok: true, did }, summary(pack, model), { check: brief(before, after) })) };
    });

  tool("add_actor", "Add (or change) a quest actor: one character (a name or id, with \"actor_type\" for a creature), or anyone of a kind: \"match\" with races and/or keywords (\"Warm your hands\" on any flame atronach), the actors it leaves out (\"except\") and whether followers count. An actor of a kind has no map marker.\n" +
    'Example: {"pack": "my-stories", "key": "atronach", "name": "Any flame atronach", "actor_type": "atronachflame", "match": {"races": ["Skyrim.esm|0131F5"], "keywords": [], "except": ["ember"], "followers": false}}\n' +
    'One character: {"pack": "my-stories", "npc": "Ember", "actor_type": "atronachflame"}. Affection as a vanilla relationship: {"pack": "my-stories", "npc": "Lydia", "affection": {"ranks": {"friend": 3, "confidant": 6, "lover": 10}}}.',
    { pack: P, key: { type: "string", description: "the actor's key (for match actors; a character gets one from its name)" }, npc: { type: "string", description: "one character: a name or id" },
      name: { type: "string", description: "the name the Studio shows" }, ref: { type: "string", description: 'one character: its placed reference "<plugin>|<6 hex>" (for the map marker and preview_setup)' }, actor_type: { type: "string", description: 'OStim actor type ("atronachflame", "werewolf") or "human"' },
      female: { type: "boolean", description: "the actor is female (taken from the character list when left out)" }, match: { type: "object", description: '{"races": ["<plugin>|<6 hex>"], "keywords": [...], "except": ["<actor key>"], "followers": false}' },
      affection: { type: "object", description: 'how the actor\'s affection (raised by on_end.affection) shows: {"ranks": {"friend": 3, "confidant": 6, "lover": 10}} also raises the vanilla relationship rank (other mods see it), "lower": true lets it fall again, "quiet": true hides the notices. {} removes it' }, allow_errors: ALLOW },
    ["pack"],
    async (a) => {
      const ex = { pack: "my-stories", key: "atronach", name: "Any flame atronach", actor_type: "atronachflame", match: { races: ["Skyrim.esm|0131F5"], except: ["ember"] } };
      const dir = await packDir(a, ex), pack = await D.loadPack(dir);
      await mustWrite(dir);
      // works before any quest: quests.json is made with the actor (new_quest then adds the quests)
      const raw = await loadQuests(dir);
      const model = QC.normalize(raw || QC.empty(defaultPlugin(pack))), before = checkOf(pack, model);
      let k;
      if (a.match != null) {
        if (!isObj(a.match)) throw new UserError("match must be an object", '{"races": ["Skyrim.esm|0131EE"]}', ex);
        k = String(a.key || "").trim();
        if (!QC.KEY.test(k)) throw new UserError(`'${a.key == null ? "" : a.key}' is not an actor key`, 'lower-case letters, digits, - and _: "atronach"', ex);
        const mt = {};
        for (const [f, v] of Object.entries(a.match)) {
          if (f === "races" || f === "keywords") mt[f] = (Array.isArray(v) ? v : [v]).map(String);
          else if (f === "except") { mt.except = []; for (const x of Array.isArray(v) ? v : [v]) mt.except.push(await actor(model, String(x), character, ex)); }
          else if (f === "followers") mt.followers = !!v;
          else throw new UserError(`match: unknown field '${f}'`, "races, keywords, except, followers", ex);
        }
        model.npcs[k] = Object.assign(isObj(model.npcs[k]) && !model.npcs[k].id ? model.npcs[k] : {}, { name: String(a.name || k), match: mt });
      } else {
        if (!a.npc) throw new UserError('give "npc" (one character) or "match" (anyone of a kind)', "", ex);
        k = await actor(model, String(a.npc), character, ex, a.name);
        if (a.name) model.npcs[k].name = String(a.name);
        if (a.ref != null && a.ref !== "") {
          if (!QC.CHAR.test(String(a.ref))) throw new UserError(`ref '${a.ref}' is not a form id`, '"<plugin>|<6 hex>", e.g. "Skyrim.esm|013489"', ex);
          model.npcs[k].ref = String(a.ref);
        }
      }
      if (typeof a.female === "boolean") model.npcs[k].female = a.female;
      if (a.actor_type != null && a.actor_type !== "") {
        const t = String(a.actor_type).trim().toLowerCase();
        if (t === "human" || t === "npc" || t === "person") delete model.npcs[k].type;
        else if (!/^[a-z0-9_ -]{1,64}$/.test(t)) throw new UserError(`actor_type '${a.actor_type}' is not an OStim actor type name`, 'e.g. "atronachflame", "werewolf", or "human"', ex);
        else model.npcs[k].type = t;
      }
      if (a.affection != null) {
        if (!isObj(a.affection)) throw new UserError("affection must be an object", '{"ranks": {"friend": 3, "lover": 10}}', ex);
        if (Object.keys(a.affection).length) model.npcs[k].affection = clone(a.affection); else delete model.npcs[k].affection;
      }
      const after = checkOf(pack, model);
      guard(before, after, a.allow_errors, ex);
      await saveQuests(dir, model);
      return { text: j({ ok: true, actor: Object.assign({ key: k }, model.npcs[k]), file: raw ? undefined : questFile(dir) + " (made: new_quest adds the quests)", check: brief(before, after) }) };
    });

  tool("add_start", "Add (or replace) a start: how the player begins a story with an actor while a quest runs. \"how\": \"talk\" (default for a human: a dialogue line \"say\", the actor's \"reply\", then the story), \"spell\" (a lesser power \"spell\" the player casts at the actor; best for creatures), \"interact\" (the activate prompt shows \"prompt\") or \"event\" (\"on\" \"arrive\", \"wake\", \"hour\" with \"at\", or \"script\" with an \"event\" name).\n" +
      'Example: {"pack": "my-stories", "quest": "coin", "id": "evening", "npc": "Jenassa", "say": "Got a moment?", "reply": "For you, always.", "story": "osvex-coin-evening", "when": {"stage": 10, "hour": [18, 4], "pairing": "MF"}, "on_end": {"stage": 20}}\n' +
      '"topic_priority": Talk to only. Higher topics appear first. Defaults to 60 for story starts and lines beginning with [VN], or 50 for other dialogue.\n' +
      'A creature: {"pack": "my-stories", "quest": "warmth", "id": "warm", "npc": "Ember", "actor_type": "atronachflame", "how": "spell", "spell": "Warm your hands", "story": "osvex-ember", "when": {"stage": 10, "pairing": "F"}, "on_end": {"stage": 20}}\n' +
      '"story" (one) or "stories" [ids] with "pick" "first" / "menu". "when": the conditions (stage, hour, follower, flags, pairing, affection, where, other quests). "on_end": what the story\'s end does (stage, complete, flags, affection, transform); "endings": more per end beat ({"warm": {"stage": 40}}). "cooldown": "once" or game hours. "refuse": what the actor says when no story can play. on_end runs when the story ends (with a "then" chain: at the handoff). Several starts in a row, N days apart, the player picking between two characters: guide {"topic": "quests"}, Recipes.\n' +
      'Use "resultFlags": {"mymod.command":300} in on_end or an ending to deliver integer values through the completed run\'s OSV_ScriptResult event. preview_quest reports them as result_flags.\n' +
      'guide {"topic": "quests"} has every option, with examples (events, creatures, transforms, extending another mod).',
    { pack: P, quest: QUEST, id: { type: "string", description: 'the start\'s key, e.g. "evening"' }, npc: { type: "string", description: "the actor: a name, a key from list_quests, or a character id" },
      actor_type: { type: "string", description: 'the actor\'s OStim actor type when it is a creature or in a creature form (e.g. "atronachflame", "werewolf"; list_actor_types), or "human". Leave it out to keep the actor as it is' },
      how: { type: "string", enum: ["talk", "spell", "interact", "event"], description: '"talk" (a dialogue line; default for a human), "spell" (Cast a spell: a lesser power the player casts at the actor; default for a creature), "interact" (a prompt on the actor) or "event" (no click: "on" happens)' },
      on: { type: "string", enum: QC.EVENTS, description: 'Event kind. "script" is fired by OStimVN.FireQuestEvent and takes an "event" name.' },
      event: { type: "string", description: 'With on: "script", the name passed to FireQuestEvent, for example "forge-retry".' },
      at: { type: "integer", description: 'an "hour" event: the hour, 0-23' },
      parallel_stages: { type: "boolean", description: "opt in to dispatching this stage-only event alongside the first other passing start" },
      say: { type: "string", description: "talk: the player's line in the dialogue menu (short)" }, reply: { type: "string", description: "talk: what the actor answers" },
      topic_priority: { anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }], description: "Talk to: dialogue menu priority. Replace keeps the override when omitted. Pass null for automatic." },
      prompt: { type: "string", description: 'interact: the word the activate prompt shows, e.g. "Pet"' }, spell: { type: "string", description: 'spell: the lesser power\'s name, e.g. "Pet"' },
      story: { type: "string", description: "a story id of this pack (optional)" }, stories: { type: "array", items: { type: "string" }, description: "several stories, tried in order or offered in a menu (pick)" },
      pick: { type: "string", enum: ["first", "menu"], description: '"first" (default) or "menu"' },
      summon: SUMMON,
      follow: { type: "boolean", description: "Offer Follow me before a Talk to story. Defaults to false for new starts. Replace keeps the previous behavior when omitted." },
      refuse: { type: "string", description: "what the actor says (a notice for a prompt or a spell) when no story can play now" }, cooldown: { type: "string", description: '"once" (never again after its end), or game hours until it shows again ("24": once a day). "" removes it' }, when: { type: "object", description: '{"stage": ">=10", "hour": [18, 4], "follower": true, "flags": {...}, "pairing": "MF", "affection": ">=3", "form": "human", "quests": {...}, "globals": {...}, "where": {"places": ["inn"], "indoors": true, "near": 500, "weather": "rain"}} (all optional; guide {"topic": "quests"})' }, on_end: { type: "object", description: '{"stage": 20, "complete": true, "quests": {"<other quest>": 10}, "flags": {"mymod.trust": "+1"}, "affection": {"Lydia": "+1"}, "transform": {...}, "turn_back": "Farkas"} (guide {"topic": "quests"})' }, endings: { type: "object", description: 'more end effects per end beat of the story, on top of on_end: {"warm": {"stage": 40, "affection": {"Ysolda": "+1"}}, "cold": {"stage": 50}} (a stage and journal per ending). Kept when "replace" leaves it out; {} removes it' }, replace: { anyOf: [{ type: "boolean" }, { type: "string" }], description: 'true: replace the start with the same id; "<old id>": replace that start (the new one takes its place under "id")' }, allow_errors: ALLOW },
    ["pack", "quest", "id"],
    async (a) => {
      const ex = { pack: "my-stories", quest: "coin", id: "evening", npc: "Jenassa", say: "Got a moment?", reply: "For you, always.", story: "osvex-coin-evening", when: { stage: 10, pairing: "MF" }, on_end: { stage: 20 } };
      const exI = { pack: "my-stories", quest: "warmth", id: "warm", npc: "Ember", actor_type: "atronachflame", how: "interact", prompt: "Warm", story: "osvex-ember", when: { stage: 10, pairing: "F" }, on_end: { stage: 20 } };
      const dir = await packDir(a, ex), pack = await D.loadPack(dir);
      await mustWrite(dir);
      const raw = await loadQuests(dir);
      if (!raw) throw new UserError(`the pack '${pack.rel}' has no quests`, "make one with new_quest first", ex);
      const model = QC.normalize(raw), before = checkOf(pack, model);
      const qk = String(a.quest).trim(), q = model.quests[qk];
      if (!q) throw new UserError(`the pack has no quest '${qk}'`, `use one of: ${Object.keys(model.quests).join(", ") || "none (new_quest)"}`, ex);
      const id = String(a.id).trim();
      if (!QC.KEY.test(id)) throw new UserError(`'${a.id}' is not a start id`, 'lower-case letters, digits, - and _, starting with a letter: "evening"', ex);
      let at = q.starts.findIndex((s) => s.id === id), replaced = "";
      const ids = q.starts.map((s) => s.id).join(", ") || "none";
      if (typeof a.replace === "string" && a.replace.trim() && a.replace.trim() !== id) {
        // "replace": "<old id>": the new start takes the old one's place (and its form ids) under a new id
        const old = q.starts.findIndex((s) => s.id === a.replace.trim());
        if (old < 0) throw new UserError(`"replace": the quest has no start '${a.replace}' (starts: ${ids})`, 'name a start that exists, or "replace": true with the same id', ex);
        if (at >= 0) throw new UserError(`the quest has a start '${id}' already, and "replace" names another one ('${a.replace}')`, `replace '${id}' itself ("replace": true), or remove one first: edit_quest {"remove_start": "${a.replace}"}`, ex);
        at = old; replaced = a.replace.trim();
      } else if (a.replace && at < 0) {
        throw new UserError(`"replace": the quest has no start '${id}' to replace (starts: ${ids})`, `give the id of the start to replace ("id": "<its id>", "replace": true), or "replace": "<old id>" to replace it under the new id '${id}'; leave "replace" out to add a new start`, ex);
      }
      if (at >= 0 && !a.replace) throw new UserError(`the quest has a start '${id}' already`, 'pass "replace": true to replace it, or pick another id', ex);
      if (a.story && !pack.scripts[a.story]) throw new UserError(`the pack has no story '${a.story}'`, `use one of: ${Object.keys(pack.scripts).join(", ") || "none (new_story makes one)"}`, ex);
      const event = String(a.how || "").toLowerCase() === "event" || (a.on != null && !a.how);
      if (!event && !a.npc) throw new UserError('a talk, spell or interact start needs "npc": the actor', '"npc": "Jenassa"', ex);
      if (event) {
        if (a.topic_priority != null) throw new UserError("topic_priority is only for Talk to starts", 'use "how": "talk" or omit topic_priority', ex);
        return addEvent(a, model, q, qk, id, at, pack, dir, before, ex, replaced);
      }
      const npc = await actor(model, String(a.npc), character, ex);
      if (a.actor_type != null && a.actor_type !== "") {
        const t = String(a.actor_type).trim().toLowerCase();
        if (t === "human" || t === "npc" || t === "person") delete model.npcs[npc].type;
        else if (!/^[a-z0-9_ -]{1,64}$/.test(t)) throw new UserError(`actor_type '${a.actor_type}' is not an OStim actor type name`, 'one of list_actor_types, e.g. "atronachflame" or "werewolf", or "human"', exI);
        else model.npcs[npc].type = t;
      }
      const creature = QC.isCreature(model.npcs[npc]);
      const how = a.how == null || a.how === "" ? (a.spell ? "spell" : a.prompt && !a.say ? "interact" : creature ? "spell" : "talk") : String(a.how).toLowerCase();
      if (!["talk", "interact", "spell"].includes(how)) throw new UserError(`how '${a.how}' is not talk, spell or interact`, '"talk" (a dialogue line), "spell" (the player casts a power at the actor) or "interact" (a prompt on the actor)', ex);
      if (how !== "talk" && a.topic_priority != null) throw new UserError("topic_priority is only for Talk to starts", 'use "how": "talk" or omit topic_priority', ex);
      if (how === "talk" && creature) throw new UserError(`${QC.actorLabel(model, npc)} is a creature: creatures have no dialogue menu in Skyrim, so a creature can't be talked to`, 'use "how": "spell" with a "spell" such as "Pet"', exI);
      if (how === "spell" && !a.spell) throw new UserError('a spell start needs "spell": the name of the power the player casts', '"spell": "Pet"', exI);
      if (how === "talk" && !(a.say && a.reply)) throw new UserError('a talk start needs "say" (the player\'s line) and "reply" (the actor\'s answer)', 'give both, or use "how": "interact" with a "prompt"', ex);
      if (a.stories != null && !(Array.isArray(a.stories) && a.stories.length)) throw new UserError("stories must be a list of story ids", '["mymod-a", "mymod-b"]', ex);
      for (const sid of a.stories || []) if (!pack.scripts[sid]) throw new UserError(`the pack has no story '${sid}'`, `use one of: ${Object.keys(pack.scripts).join(", ")}`, ex);
      if (a.story && a.stories) throw new UserError('give "story" or "stories", not both', '"stories": ["a", "b"]', ex);
      if (how === "interact" && !a.prompt) throw new UserError('an interact start needs "prompt": the word the activate prompt shows', '"prompt": "Pet"', exI);
      const w = isObj(a.when) ? clone(a.when) : {}, e = isObj(a.on_end) ? clone(a.on_end) : {};
      if (a.when != null && !isObj(a.when)) throw new UserError("when must be an object", '{"stage": 10, "pairing": "MF"}', ex);
      if (a.on_end != null && !isObj(a.on_end)) throw new UserError("on_end must be an object", '{"stage": 20}', ex);
      const when = {};
      for (const [k, v] of Object.entries(w)) {
        if (k === "pairing") { const p = pairing(v, creature || (w.form && QC.formType(w.form) !== "npc"), creature ? exI : ex); if (p && p !== "any") when.pairing = p; }
        else if (k === "form") { const f = String(v).trim().toLowerCase(); if (f && f !== "human" && f !== "npc") when.form = QC.CHAR.test(String(v)) ? String(v) : f; else if (f === "human") when.form = "human"; }
        else if (k === "globals") when.globals = v;
        else if (k === "hour") when.hour = hours(v, ex);
        else if (k === "follower") { if (v) when.follower = true; }
        else if (k === "stage" || k === "quests" || k === "flags" || k === "affection" || k === "where") when[k] = v;
        else throw new UserError(`when: unknown field '${k}'`, "stage, quests, globals, hour, follower, flags, form, pairing, affection, where", ex);
      }
      const endOf = async (e, what) => {
      const onEnd = {};
      for (const [k, v] of Object.entries(e)) {
        if (k === "complete") { if (v) onEnd.complete = true; }
        else if (["stage", "quests", "flags", "resultFlags"].includes(k)) onEnd[k] = v;
        else if (k === "summon") setSummon(onEnd, v);
        else if (k === "transform") {
          if (!isObj(v)) throw new UserError("on_end.transform must be an object", '{"npc": "Farkas", "into": "werewolf", "back": true}', ex);
          const t = { npc: await actor(model, String(v.npc || a.npc), character, ex), into: QC.CHAR.test(String(v.into)) ? String(v.into) : String(v.into || "").toLowerCase() };
          if (v.back) t.back = true;
          if (v.as) t.as = String(v.as).toLowerCase();
          if (v.requires != null) t.requires = v.requires;
          onEnd.transform = t;
        } else if (k === "turn_back" || k === "turnBack") { if (v) onEnd.turnBack = await actor(model, String(v), character, ex); }
        else if (k === "affection") {
          if (!isObj(v)) throw new UserError("on_end.affection must be an object", '{"Lydia": "+1"}', ex);
          onEnd.affection = {};
          for (const [who, n] of Object.entries(v)) onEnd.affection[await actor(model, String(who), character, ex)] = n;
        }
        else throw new UserError(`${what}: unknown field '${k}'`, "stage, complete, quests, flags, resultFlags, transform, turn_back, affection, summon", ex);
      }
      return onEnd;
      };
      const onEnd = await endOf(e, "on_end");
      const st = how === "interact" ? { id, npc, interact: String(a.prompt).trim() } : how === "spell" ? { id, npc, spell: String(a.spell).trim() } : { id, npc, say: String(a.say).trim(), reply: String(a.reply).trim() };
      if (a.story) st.story = a.story;
      if (a.stories) { st.stories = a.stories.slice(); if (a.pick === "menu") st.pick = "menu"; }
      const follow = a.follow === undefined ? (at >= 0 ? q.starts[at].follow : false) : a.follow;
      if (how === "talk" && follow !== undefined) st.follow = follow;
      const topicPriority = a.topic_priority === undefined && at >= 0 ? q.starts[at].topicPriority : a.topic_priority;
      if (how === "talk" && topicPriority != null) st.topicPriority = topicPriority;
      if (a.refuse) st.refuse = String(a.refuse);
      if (a.cooldown != null && a.cooldown !== "") st.cooldown = String(a.cooldown).trim().toLowerCase() === "once" ? "once" : Number(a.cooldown);
      st.when = when; st.onEnd = onEnd;
      keepSummons(st, a, q.starts[at]);
      await setEndings(a, st, at >= 0 ? q.starts[at] : null, endOf, ex);
      // a replaced start keeps its form ids: the save's dialogue stays the same records
      if (at >= 0) { if (q.starts[at].fids) st.fids = q.starts[at].fids; q.starts[at] = st; } else q.starts.push(st);
      guard(before, checkOf(pack, model), a.allow_errors, ex);
      const did = await questTrigger(pack, QC.storiesOf(st));
      const after = checkOf(pack, model);
      await saveQuests(dir, model);
      const mine = after.items.filter((i) => i.quest === qk && i.start === id);
      return { text: j({ ok: true, start: id, how, replaced: replaced || (at >= 0 ? id : undefined), did: did.length ? did : undefined, in_words: QC.describe(model, qk, st), actor: Object.assign({ key: npc }, model.npcs[npc]),
        conditions: QC.conditionsOf(model, qk, st).map((c) => c.label), check: { errors: mine.filter((i) => i.level === "error").length, items: mine.filter((i) => !BUILDING.test(i.msg)).map((i) => `${i.level}: ${i.msg}`) },
        next: `preview_quest {"pack": "${pack.rel}", "talk": [{"quest": "${qk}", "start": "${id}"}]}` }) };
    });

  function keepSummons(st, args, old) {
    setSummon(st, args.summon === undefined ? old?.summon : args.summon);
    setSummon(st.onEnd, Object.hasOwn(args.on_end || {}, "summon") ? args.on_end.summon : old?.onEnd?.summon);
  }

  /** a start's "endings" ({ "<end beat>": { on_end fields } }: more end effects when the story ends on that beat): from
      the call, else kept from the start it replaces ({} removes them) */
  async function setEndings(a, st, old, endOf, ex) {
    if (a.endings == null) { if (old && isObj(old.endings)) st.endings = old.endings; return; }
    if (!isObj(a.endings)) throw new UserError('endings must be { "<end beat>": { on_end fields } }', '{"warm": {"stage": 40, "affection": {"Ysolda": "+1"}}, "cold": {"stage": 50}}', ex);
    const out = {};
    for (const [beat, x] of Object.entries(a.endings)) {
      if (!isObj(x)) throw new UserError(`endings.${beat} must be an object of on_end fields`, '{"stage": 40}', ex);
      out[beat] = await endOf(clone(x), `endings.${beat}`);
      setSummon(out[beat], Object.hasOwn(x, "summon") ? x.summon : old?.endings?.[beat]?.summon);
    }
    if (Object.keys(out).length) st.endings = out;
  }

  /** add_start with "how": "event": no say/reply/prompt; the actor is optional */
  async function addEvent(a, model, q, qk, id, at, pack, dir, before, ex0, replaced) {
    const ex = { pack: "my-stories", quest: "coin", id: "inn", how: "event", on: "arrive", npc: "Jenassa", story: "osvex-coin-inn", when: { stage: 20, where: { places: ["inn"], near: 1500 } }, on_end: { stage: 30 } };
    const on = String(a.on || "").toLowerCase();
    if (!QC.EVENTS.includes(on)) throw new UserError(`on '${a.on == null ? "" : a.on}' is not an event`, 'use "arrive", "wake", "hour" (with "at") or "script" (with "event")', ex);
    if (on === "hour" && !(Number.isInteger(a.at) && a.at >= 0 && a.at <= 23)) throw new UserError('an "hour" event needs "at": the hour, 0-23', '"at": 20', ex);
    if (on === "script" && !(typeof a.event === "string" && QC.KEY.test(a.event)))
      throw new UserError('a "script" start needs an event name', '"event": "forge-retry"', ex);
    if (a.say || a.reply || a.prompt || a.spell) throw new UserError("an event start has no line, prompt or spell", 'leave out "say", "reply", "prompt" and "spell"', ex);
    if (a.story && !pack.scripts[a.story]) throw new UserError(`the pack has no story '${a.story}'`, `use one of: ${Object.keys(pack.scripts).join(", ")}`, ex);
    for (const sid of a.stories || []) if (!pack.scripts[sid]) throw new UserError(`the pack has no story '${sid}'`, `use one of: ${Object.keys(pack.scripts).join(", ")}`, ex);
    if (a.when != null && !isObj(a.when)) throw new UserError("when must be an object", '{"stage": 20, "where": {"places": ["inn"]}}', ex);
    if (a.on_end != null && !isObj(a.on_end)) throw new UserError("on_end must be an object", '{"stage": 30}', ex);
    const st = { id, on };
    if (a.parallel_stages === true) st.parallelStages = true;
    if (a.npc) st.npc = await actor(model, String(a.npc), character, ex);
    if (on === "hour") st.at = a.at;
    if (on === "script") st.event = a.event;
    if (a.story) st.story = a.story;
    if (a.stories) { st.stories = a.stories.slice(); if (a.pick === "menu") st.pick = "menu"; }
    if (a.cooldown != null && a.cooldown !== "") st.cooldown = String(a.cooldown).trim().toLowerCase() === "once" ? "once" : Number(a.cooldown);
    const w = isObj(a.when) ? clone(a.when) : {};
    if (w.hour != null) w.hour = hours(w.hour, ex);
    if (w.follower === false) delete w.follower;
    st.when = w;
    const e = isObj(a.on_end) ? clone(a.on_end) : {};
    if (e.turn_back) { e.turnBack = await actor(model, String(e.turn_back), character, ex); delete e.turn_back; }
    if (isObj(e.transform)) e.transform.npc = await actor(model, String(e.transform.npc || a.npc), character, ex);
    st.onEnd = e;
    keepSummons(st, a, q.starts[at]);
    await setEndings(a, st, at >= 0 ? q.starts[at] : null, async (x) => {
      const y = clone(x);
      if (y.turn_back) { y.turnBack = await actor(model, String(y.turn_back), character, ex); delete y.turn_back; }
      if (isObj(y.transform)) y.transform.npc = await actor(model, String(y.transform.npc || a.npc), character, ex);
      if (isObj(y.affection)) { const af = {}; for (const [who, n] of Object.entries(y.affection)) af[await actor(model, String(who), character, ex)] = n; y.affection = af; }
      return y;
    }, ex);
    if (at >= 0) { if (q.starts[at].fids) st.fids = q.starts[at].fids; q.starts[at] = st; } else q.starts.push(st);
    guard(before, checkOf(pack, model), a.allow_errors, ex);
    const did = await questTrigger(pack, QC.storiesOf(st));
    const after = checkOf(pack, model);
    await saveQuests(dir, model);
    const mine = after.items.filter((i) => i.quest === qk && i.start === id);
    return { text: j({ ok: true, start: id, how: "event", replaced: replaced || (at >= 0 ? id : undefined), did: did.length ? did : undefined, in_words: QC.describe(model, qk, st), conditions: QC.conditionsOf(model, qk, st).map((c) => c.label),
      check: { errors: mine.filter((i) => i.level === "error").length, items: mine.filter((i) => !BUILDING.test(i.msg)).map((i) => `${i.level}: ${i.msg}`) },
      next: `preview_quest {"pack": "${pack.rel}", "where": {"place": "inn"}, "talk": [{"quest": "${qk}", "start": "${id}"}]}` }) };
  }

  tool("preview_quest", "Play a pack's quests through without the game: the state of a new game (quests that start with the game at their first stage), then each talk in turn (the player picks a start's line, or presses an Interact start's prompt; the story ends, stops early or can't play). After each: the lines and prompts that show and why the others don't, what changed, and the journal.\n" +
    'Example: {"pack": "my-stories", "player_sex": "M", "hour": 20, "talk": [{"quest": "coin", "start": "evening"}]}\n' +
    'talk items: {"quest", "start", "result": "end" (default) | "stopped" | "refused", "choose": "<story id>" (a menu start: the story the player picks; default the first that can play), "choices": [1, "Kiss her", {"climax": "lydia"}] (the story\'s choices in order: zero-based authored index from read_story, text, or the beat it goes to; default the first available choice)}, or {"wait": 24} (game hours pass: a cooldown runs out). Optional: "flags" {"mymod.trust": 2}, "followers" ["Jenassa"], "hour" 0-23, "player_sex" M/F, "game" {"Skyrim.esm|06E803": 200}, "where" {"place": "inn" (a kind of place or a location id), "indoors": true, "sneaking", "riding", "fighting": true, "distance": 300 (the actors to the player), "weather": "rain"}. An event start is "talked" the same way: it happens.',
    { pack: P, player_sex: { type: "string", enum: ["M", "F"] }, hour: { type: "number" }, flags: { type: "object" }, followers: { type: "array", items: { type: "string" } },
      game: { type: "object", description: 'the game outside the mod: {"Skyrim.esm|06E803": 200} (another quest\'s stage, a global), {"Skyrim.esm|04B2D9:CompanionsHousekeepingScript.FarkasHasBeastBlood": true} (a script property)' },
      where: { type: "object", description: 'where the player is: {"place": "inn", "indoors": true, "weather": "rain", "distance": 300}' },
      talk: { type: "array", description: 'A quest/start pair, {"event":"arrive"}, {"event":"wake"}, {"event":"hour","at":20} or {"script_event":"forge-retry"}.', items: { type: "object", properties: { quest: { type: "string" }, start: { type: "string" }, event: { type: "string", enum: ["arrive", "wake", "hour"] }, script_event: { type: "string" }, at: { type: "integer", minimum: 0, maximum: 23 }, result: { type: "string", enum: ["end", "stopped", "refused"] }, choose: { type: "string" }, choices: CHOICES, wait: { type: "number" } } } } },
    ["pack"],
    async (a) => {
      const ex = { pack: "my-stories", player_sex: "M", hour: 20, talk: [{ quest: "coin", start: "evening" }] };
      const dir = await packDir(a, ex), pack = await D.loadPack(dir);
      const raw = await loadQuests(dir);
      if (!raw) throw new UserError(`the pack '${pack.rel}' has no quests`, "make one with new_quest", ex);
      const model = QC.normalize(raw);
      const ctx = { scripts: pack.scripts, ...(QC.summonBases(model).length ? await summonContext(model, await D.scenes()) : {}) };
      const followers = {};
      for (const f of a.followers || []) {
        const low = String(f).toLowerCase();
        const k = Object.keys(model.npcs).find((x) => x === low || (model.npcs[x].name || "").toLowerCase() === low);
        if (!k) throw new UserError(`'${f}' is not one of the quest actors`, `actors: ${Object.keys(model.npcs).join(", ")}`, ex);
        followers[k] = true;
      }
      let state = QC.initial(model, { playerSex: a.player_sex || "M", hour: a.hour == null ? 12 : a.hour, flags: a.flags || {}, followers, external: isObj(a.game) ? a.game : {} });
      if (isObj(a.where)) state.where = clone(a.where);
      const lines = (s) => QC.available(model, s, ctx).map((x) => ({ quest: x.quest, start: x.start, how: x.how, actor: x.npcName, form: x.npcType !== "npc" ? x.npcType : undefined,
        [x.how === "interact" ? "prompt" : x.how === "spell" ? "spell" : x.how === "event" ? "when" : "say"]: x.say, shown: x.shown, why_not: x.shown ? undefined : x.why,
        plays: x.story ? (x.version && x.version.id ? x.version.id : `no story can play (${(x.version && x.version.why) || "unknown story"})`) : undefined,
        menu: x.pick === "menu" && x.choices.length > 1 ? x.choices.map((c) => `${c.title} (${c.id})`) : undefined }));
      const steps = [{ step: "new game", log: state.log.slice(), lines: lines(state), journal: QC.journal(model, state) }];
      for (const [i, item] of (a.talk || []).entries()) {
        let t = item, av;
        const n = state.log.length;
        if (isObj(t) && t.wait != null) {
          const hrs = Number(t.wait);
          if (!(hrs > 0)) throw new UserError(`talk ${i}: wait ${JSON.stringify(t.wait)} is not a number of hours above 0`, '{"wait": 24}', ex);
          state = QC.wait(state, hrs);
          if (!t.quest && !t.event && t.script_event == null) { steps.push({ step: `talk ${i + 1}: wait ${hrs} hours`, log: state.log.slice(n), lines: lines(state) }); continue; }
        }
        if (t?.event || t?.script_event != null) {
          const named = t.script_event != null;
          if (named && (typeof t.script_event !== "string" || !QC.KEY.test(t.script_event.toLowerCase()) || t.event))
            throw new UserError(`talk ${i}: invalid or mixed script event`, '{"script_event":"forge-retry"}', ex);
          if (!named && (!["arrive", "wake", "hour"].includes(t.event) || (t.event === "hour" && !(Number.isInteger(t.at) && t.at >= 0 && t.at <= 23))))
            throw new UserError(`talk ${i}: invalid event or missing hour`, '{"event":"hour","at":20}', ex);
          const { stages, next, why } = QC.eventStarts(model, state, named ? "script" : t.event, t.at, { ...ctx, name: t.script_event });
          for (const s of stages) state = QC.talk(model, state, s.quest, s.start, "end");
          if (!next) {
            steps.push({ step: `talk ${i + 1}: ${t.script_event ?? t.event}`, shown: stages.length > 0, note: why, log: state.log.slice(n), lines: lines(state), journal: QC.journal(model, state) });
            continue;
          }
          av = next;
          t = { ...t, quest: next.quest, start: next.start };
        }
        if (!isObj(t) || !t.quest || !t.start) throw new UserError(`talk ${i} needs "quest" and "start"`, '{"quest": "coin", "start": "evening"}', ex);
        av ??= QC.available(model, state, ctx).find((x) => x.quest === t.quest && x.start === t.start);
        if (!av) throw new UserError(`talk ${i}: no start '${t.start}' in quest '${t.quest}'`, "list_quests shows the starts", ex);
        const result = t.result || "end";
        if (!["end", "stopped", "refused"].includes(result)) throw new UserError(`talk ${i}: result '${result}' is not end, stopped or refused`, '"end"', ex);
        if (!av.shown) { steps.push({ step: `talk ${i + 1}: ${t.quest}/${t.start}`, shown: false, why_not: av.why, note: "the line doesn't show now, so the player can't pick it; nothing changes" }); continue; }
        let r = av.story && !(av.version && av.version.id) && result === "end" ? "refused" : result;
        if (t.choose && !av.choices.some((c) => c.story === t.choose)) throw new UserError(`talk ${i}: '${t.choose}' can't play now (the menu has: ${av.choices.map((c) => c.story).join(", ") || "nothing"})`, "pick one the menu lists", ex);
        const chosen = t.choose || (av.choices[0] && av.choices[0].story);
        const ch = av.choices.find((c) => c.story === chosen);
        // the story plays as the player picks its choices: its beats, choices and end set flags before the quest's onEnd
        let walk;
        if (r === "end" && ch && ch.id && walkStory) {
          walk = await walkStory(pack, ch.id, t.choices, state.flags, ex, {
            game: { hour: state.hour, pass: {} },
            roles: ch.roles && Object.fromEntries(Object.entries(ch.roles).map(([key, i]) => [key, ch.actors[i]])),
            whereFits: (where) => QC.whereFits(where, state.where),
          });
          if (walk && !walk.ended) r = "stopped";
          if (walk && walk.flags_set) state = Object.assign({}, state, { flags: Object.assign({}, state.flags, walk.flags_set) });
        } else if (t.choices != null && r !== "end") throw new UserError(`talk ${i}: "choices" needs a story that plays to its end (result "end")`, "leave choices out", ex);
        state = QC.talk(model, state, t.quest, t.start, r, chosen, walk?.steps.at(-1)?.beat, undefined, ctx, ch?.actors);
        steps.push({ step: `talk ${i + 1}: ${t.quest}/${t.start}` + (r === "refused" && r !== result ? " (no story can play for these actors now)" : ""),
          note: walk && !walk.ended ? `The story stopped at '${walk.steps.at(-1)?.beat || "start"}'.` : undefined, plays: r === "refused" ? undefined : ch ? ch.id : undefined,
          menu: av.pick === "menu" && av.choices.length > 1 ? av.choices.map((c) => c.story) : undefined, story: walk, result_flags: state.resultFlags, log: state.log.slice(n), lines: lines(state), forms: Object.fromEntries(Object.entries(state.forms).filter(([k, v]) => v !== QC.actorType(model.npcs[k]))), journal: QC.journal(model, state) });
      }
      return { text: j({ pack: pack.rel, player_sex: state.playerSex, hour: state.hour, steps, flags: state.flags, affection: Object.keys(state.affection || {}).length ? state.affection : undefined, note: "a simulation of the plugin's conditions and OStimVN.dll's quest rules; the game itself is not involved" }) };
    });

  tool("export_esp", "Export a pack's quests as a light (ESL-flagged) plugin: the quests, their journal and objectives, the dialogue lines with their conditions, the prompts of Interact starts (a perk OStimVN.dll gives the player, with a spell and effect per prompt), plus the SEQ file the quests need on a new game. The form ids it gives are saved back to quests.json, so a later export keeps them (saves stay valid). Refused while the quests have check errors.\n" +
    'Spell starts become a lesser power (SPEL + MGEF, the conditions on the effect) OStimVN.dll gives the player while the quest runs. Transform effects need no record: OStimVN.dll does them.\n' +
    'Example: {"pack": "my-stories"}. The files go to the pack\'s mod folder (<mod>/<plugin>.esp and <mod>/SEQ/<plugin>.seq, when the pack is <mod>/OStimVN/scripts/<pack>), else to out/studio-mods/<pack id>/. "dry_run": true only builds and checks.',
    { pack: P, dry_run: { type: "boolean", description: "true: only build and check, write nothing" } }, ["pack"],
    async (a) => {
      const ex = { pack: "my-stories" };
      const dir = await packDir(a, ex), pack = await D.loadPack(dir);
      const raw = await loadQuests(dir);
      if (!raw) throw new UserError(`the pack '${pack.rel}' has no quests`, "make one with new_quest", ex);
      const c = checkOf(pack, raw);
      if (c.errors) throw new UserError("the quests have check errors, so no plugin was written:\n" + c.items.filter((i) => i.level === "error").map((i) => `- ${i.where}: ${i.msg}`).join("\n"), "fix them (list_quests shows the quests, check the whole pack)", ex);
      const b = Esp.build(raw, Esp.packOptions(pack.meta));
      const parsed = Esp.parse(b.bytes), lint = Esp.lint(parsed, { light: true });
      const bad = lint.filter((l) => l.level === "error");
      if (bad.length) throw new UserError("the plugin writer made a file that fails its own checks (a bug):\n" + bad.map((l) => `- ${l.where}: ${l.msg}`).join("\n"), "report it with the quests.json");
      const root = await D.modRoot(dir, pack);
      const seqName = b.plugin.replace(/\.[^.]+$/, ".seq");
      const out = [{ path: b.plugin, bytes: b.bytes }].concat(b.seq.length ? [{ path: "SEQ/" + seqName, bytes: b.seq }] : []);
      const files = out.map((f) => root + "/" + f.path);
      if (!a.dry_run) {
        await mustWrite(dir);
        if (D.publishQuestExport) {
          await D.publishQuestExport(dir, pack, out, b.model);
        } else {
          await D.writeModFiles(dir, pack, out, ex);
          await saveQuests(dir, b.model);
        }
      }
      return { text: j({ ok: true, dry_run: !!a.dry_run || undefined, plugin: b.plugin, files, masters: b.masters, records: b.records.length, light: true,
        lint: lint.length ? lint : "clean", contents: b.records.map((r) => `${r.type} ${r.formId} ${r.edid}: ${r.what}`),
        install: "put the .esp and SEQ next to the pack's OStimVN folder in one mod, enable the plugin in MO2's right pane (it is light: it takes no load order slot)" }) };
    });

  async function summonPreview(dir, pack, quest, start, story, args, scenes, ex) {
    const raw = await loadQuests(dir);
    const model = QC.normalize(raw || {});
    const st = model.quests[quest]?.starts.find((x) => x.id === start);
    if (!st || !QC.storiesOf(st).includes(story) || !st.summon)
      throw new UserError("choose a quest start that summons a creature and plays this story", "list_quests shows the starts", ex);
    const ctx = await summonContext(model, scenes);
    const state = QC.initial(model, { playerSex: args.player_sex, hour: args.hour, flags: args.flags });
    const match = QC.available(model, state, { ...ctx, scripts: pack.scripts }).find((x) => x.quest === quest && x.start === start);
    return match.choices.find((x) => x.story === story) || { why: match.version?.why || "cast" };
  }
  return { questItems, summonPreview };
};
});
