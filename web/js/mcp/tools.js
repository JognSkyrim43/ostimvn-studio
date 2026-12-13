// The OStim VN Studio MCP tools: definitions (name, description, JSON schema) and handlers, shared by the Node MCP
// server (tools/studio-mcp, files on disk) and the Studio page (js/mcp/host.js, the packs it has open). Every handler
// returns { text } or throws a UserError (what is wrong, how to fix it, a corrected call).
// makeTools(D, { guideText, installQuestTools, ReviewKey }) -> { TOOLS, outline, runCheck, questItems }. The tools are
// in families (js/mcp/tools/*.js, installed at the end in order). D is the host: the scene
// data, the packs and how they are read and written (tools/studio-mcp/data.js in Node, js/mcp/host.js in the Studio).
// Every pack call on D is awaited, so a host may answer it with a promise.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.OsvMcpTools = factory;
})(typeof self !== "undefined" ? self : this, function makeTools(D, deps) {
"use strict";
const { guideText, installQuestTools, ReviewKey } = deps;
const TOPICS = ["all", "workflow", "features", "quests", "checklist", "critic", "rules", "session", "example"];
// each pack's contents at its last check (the check tool says when nothing changed since)
const lastCheck = new Map();
/** the checklist in short, for a passing check's reply */
const CHECKLIST_SHORT = [
  "Must: list each ask of the user's latest message and the call that built it; anything without one is not done (choices when asked, the tone they asked for)",
  "Must: do the lines match each beat's scene (scene_info), and each start's conditions its text (indoors, time, place)?",
  "Must: undress and sex scenes come after the choice that leads to them; climax \"allow\" only after a \"hold\"",
  "Must: can every branch, gated start and ending happen? Walk them with would_play \"choices\" / preview_quest",
  "Then consider (optional): a fuller night (build-up, foreplay, 2+ positions, climax, an afterglow with talk), choices, emotions, next_scenes order, base fallbacks, other pairings, how it starts (guide {\"topic\": \"checklist\"})",
];

const { UserError } = D;

const STORY_ID = /^[a-z0-9][a-z0-9-]*$/, BEAT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/, PACK_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
// a text's words: a plain string, else (a map) the main language, English, or the first language it has
const txt = (t, main) => (typeof t === "string" ? t : isObj(t) ? (main && t[main]) || t.en || Object.values(t)[0] || "" : "");
const LANG = /^[a-z]{2}$/;
const mainOf = (pack) => D.TranslateCore().mainOf(pack && pack.meta);
const short = (s, n) => { s = String(s).replace(/\s+/g, " "); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const j = (v, r, n) => JSON.stringify(v, r, n);
const nextText = (next) => Array.isArray(next) ? j(next) : next;
/** JSON with one line per top-level key and per object in a top-level list (scene lists: compact, still readable) */
const NL = String.fromCharCode(10);
const jl = (o) => "{" + NL + Object.entries(o).filter((e) => e[1] !== undefined).map(([k, v]) => " " + JSON.stringify(k) + ": " +
  (Array.isArray(v) && v.length && isObj(v[0]) ? "[" + NL + v.map((x) => "  " + JSON.stringify(x)).join("," + NL) + NL + " ]" : JSON.stringify(v))).join("," + NL) + NL + "}";

// ---------------------------------------------------------------- arguments

function need(args, key, example, what) {
  const v = args[key];
  if (v === undefined || v === null || v === "") throw new UserError(`'${key}' is missing${what ? ": " + what : ""}`, `add "${key}" to the call`, example);
  return v;
}
function str(args, key, example, what) {
  const v = need(args, key, example, what);
  if (typeof v !== "string") throw new UserError(`'${key}' must be a string, not ${j(v)}`, `write it in quotes`, example);
  return v.trim();
}

/** a pack argument -> absolute folder. create: make it when missing (a plain name goes to out/studio/<name>) */
async function packDir(args, example, create) {
  const a = str(args, "pack", example, 'a pack folder like "out/studio/my-stories" or a pack id like "my-stories" (list_packs shows them)');
  const found = await D.findPack(a);
  if (found) return found;
  if (!create) {
    const ids = (await D.listPacks()).map((d) => D.relOf(d));
    throw new UserError(`no pack '${a}'`, `use an explicit pack path or one of: ${ids.join(", ")}. new_story makes a new pack`, example);
  }
  const p = a.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!p.includes("/") && !PACK_NAME.test(p)) throw new UserError(`'${a}' is not a pack name`, 'use lower-case letters, digits, . _ - (e.g. "my-stories")', example);
  if (args.language != null && !(typeof args.language === "string" && LANG.test(args.language))) throw new UserError(`language '${args.language}' is not a two-letter code`, '"en" (default), "de", "ru", ...', example);
  const made = await D.createPack(D.newPackDir(p), args.pack_name || p.split("/").pop(), args.author);
  // the new pack's main language: every text is written in it
  if (args.language) { const pk = await D.loadPack(made); await D.saveMeta(made, Object.assign({}, pk.meta, { language: args.language })); }
  return made;
}

function storyOf(pack, args, example) {
  const id = str(args, "story", example, "the story (script) id");
  if (!pack.scripts[id] || typeof pack.scripts[id] !== "object") {
    const ids = Object.keys(pack.scripts);
    const near = ids.length ? D.CheckCore().nearest(id, ids, 3) : [];
    throw new UserError(`the pack '${pack.rel}' has no story '${id}'`, ids.length ? `use one of: ${ids.join(", ")}${near.length ? ` (closest: ${near.join(", ")})` : ""}` : "make one with new_story", example);
  }
  return id;
}

/** a scene id -> the installed id (any case). Unknown -> UserError with the closest ids */
function sceneId(S, id, what, example) {
  if (typeof id !== "string" || !id.trim()) throw new UserError(`${what} must be a scene id string`, "find one with find_scenes", example);
  const s = D.sceneOf(S, id.trim());
  if (s) return s.id;
  const near = D.CheckCore().nearest(id.trim(), S.ids, 5);
  throw new UserError(`${what} '${id}' is not an installed OStim scene (${S.list.length} scenes are installed)`,
    near.length ? `did you mean ${near.join(", ")}? Or search with find_scenes` : "search with find_scenes (filters: pairing, furniture, actions)", example);
}

/** speakers a story knows: player, partner, partnerN, narrator, and its cast roles */
function speakers(scripts, id) {
  const s = D.CheckCore().effective(scripts, scripts[id]) || {};
  return ["player", "partner", "partner2", "narrator"].concat(Object.keys(s.cast || {}).filter((r) => r !== "player"));
}
/** a line from an object or "who (emotion): text" */
function line(scripts, id, l, i, example) {
  if (typeof l === "string") {
    const m = /^\s*([A-Za-z][\w-]*)\s*(?:\(([^)]*)\))?\s*:\s*([\s\S]+)$/.exec(l);
    if (!m) throw new UserError(`line ${i}: "${short(l, 60)}" has no speaker`, 'write it as { "who": "player", "text": "..." } or "player: ..."', example);
    l = { who: m[1], text: m[3].trim() }; if (m[2]) l.emotion = m[2].trim();
  }
  if (!isObj(l)) throw new UserError(`line ${i} must be { "who": "...", "text": "..." }`, "give each line a who and a text", example);
  const known = speakers(scripts, id);
  let who = typeof l.who === "string" ? l.who.trim() : "";
  const low = who.toLowerCase();
  if (!who) throw new UserError(`line ${i} has no 'who'`, `use one of: ${known.join(", ")}`, example);
  if (!D.CheckCore().WHO.test(who) && !known.includes(who)) {
    const hit = known.find((k) => k.toLowerCase() === low) || (D.CheckCore().WHO.test(low) ? low : null);
    if (hit) who = hit;
    else throw new UserError(`line ${i}: who '${l.who}' is not a speaker of this story`,
      `use one of: ${known.join(", ")}. To add a named character, add a cast role: edit_story {"set": {"cast": {"${low.replace(/[^a-z0-9_-]/g, "") || "role"}": {"id": "<plugin>|<6 hex>"}}}} (list_characters gives the id)`, example);
  }
  const text = l.text;
  if (!(typeof text === "string" && text.trim()) && !(isObj(text) && Object.values(text).every((x) => typeof x === "string"))) throw new UserError(`line ${i} has no text`, 'add "text": "..." (English), or { "en": "...", "de": "..." }', example);
  const out = { who, text: typeof text === "string" ? text.trim() : text };
  if (l.emotion != null && l.emotion !== "") { if (typeof l.emotion !== "string") throw new UserError(`line ${i}: emotion must be a word`, "happy, sad, angry, shy, surprised or default", example); out.emotion = l.emotion.trim(); }
  if (l.emotions !== undefined) {
    const story = D.CheckCore().effective(scripts, scripts[id]) || {};
    const errors = D.CheckCore().portraitEmotionErrors(l.emotions, new Set(Object.keys(story.cast || {})));
    if (errors.length) throw new UserError(`line ${i}: ${errors.join("; ")}`, 'use "emotions": {"partner": "happy"}', example);
    out.emotions = l.emotions;
  }
  if (l.expression != null && l.expression !== "") {
    const A = D.CheckCore().Actions;
    if (typeof l.expression !== "string" || (A && !A.NAME.test(l.expression))) throw new UserError(`line ${i}: expression must be an OStim expression event`, "kiss, moan, spank, climax (mods add more), or none", example);
    out.expression = l.expression.trim();
  }
  if (l.requires !== undefined) out.requires = l.requires;
  if (l.id !== undefined) {
    if (!ReviewKey.validId(l.id)) throw new UserError(`line ${i}: invalid id`, "keep the authored line ID", example);
    out.id = l.id;
  }
  for (const k of Object.keys(l)) if (!["id", "who", "text", "emotion", "emotions", "expression", "requires"].includes(k)) throw new UserError(`line ${i}: unknown field '${k}'`, "a line has id, who, text, emotion, emotions, expression and requires", example);
  return out;
}
function lines(scripts, id, list, example) {
  if (list == null) return [];
  if (!Array.isArray(list)) list = [list];
  return list.map((l, i) => line(scripts, id, l, i, example));
}
function sets(v, example) {
  if (v == null) return undefined;
  if (!isObj(v)) throw new UserError(`sets must be { "flag": value }`, 'e.g. { "mymod.kissed": 1 } or { "mymod.trust": "+1" }', example);
  for (const [k, x] of Object.entries(v)) if (!(Number.isInteger(x) || /^[+-]\d+$/.test(String(x)))) throw new UserError(`sets '${k}': ${j(x)} is not a whole number or "+1" / "-1"`, `write { "${k}": 1 } or { "${k}": "+1" }`, example);
  return v;
}

/** a memory for SkyrimNet (docs/reference.md "Memory for SkyrimNet"): a string, or { "en": ..., ... } with strings */
const MEMORY_HELP = 'one or two plain sentences, from an outside narrator, past tense, naming actors with {player} and the cast roles: "{lydia} and {player} watched the stars from the roof of Breezehome." English is best (SkyrimNet\'s model reads it); no translation needed';
function memoryText(v, field, example) {
  const okText = typeof v === "string" ? v.trim() !== "" : isObj(v) && Object.keys(v).length > 0 && Object.values(v).every((x) => typeof x === "string" && x.trim() !== "");
  if (!okText) throw new UserError(`${field} must be a non-empty text`, MEMORY_HELP + '. To drop it: "remove": ["' + field + '"]', example);
  return v;
}

// ---------------------------------------------------------------- check

function checkOpts(S, pack) {
  // the same scene options as tools/check-scripts.js (data.js checkOptions)
  return Object.assign(D.checkOptions(S), { packOf: () => pack.id, mainOf: () => mainOf(pack), requiresOf: () => pack.meta?.requires });
}

/** a fix for a checker message: the call or snippet that fixes it */
function fixFor(it) {
  if (it.msg.startsWith("Scene assets:")) return it.fix;
  const m = it.msg, b = it.beatId, pk = it.pack || "<pack>", ref = `"pack": "${pk}", "story": "${it.scriptId}"`;
  if (/^quests\.json/.test(it.where || "") && /version for/.test(m)) return `add a version of the story for them: new_story {"pack": "${pk}", "version_of": "<the start's story>", "pairing": "<e.g. FF>", "start_scene": "<a scene for them>"}; or narrow the start's Who: add_start {"quest": "${it.quest}", "id": "${it.start}", "when": {"pairing": "MF"}, ..., "replace": true}`;
  if (/^quests\.json/.test(it.where || "")) return it.start ? `change the start: add_start {"quest": "${it.quest}", "id": "${it.start}", ..., "replace": true}` : `change the quest: edit_quest {"quest": "${it.quest || "<quest>"}", ...} (list_quests shows it)`;
  if (/"api": 2/.test(m)) return `export_esp or any quest tool sets it; or add "api": 2 to pack.json`;
  if (/a cast role or everyone/.test(m) && !/\b(undress|dress)$/.test(it.where || "")) return `who: player, partner, partner2, a cast role (edit_story {${ref}, "set": {"cast": ...}}), or everyone`;
  const ci = (/choice (\d+)$/.exec(it.where || "") || [])[1], li = (/line (\d+)$/.exec(it.where || "") || [])[1];
  const R = [
    // how the story reads (warnings: each optional)
    [/^choice text is/, () => `set_choice {${ref}, "beat": "${b}", "index": ${ci || 0}, "text": "<a few words, e.g. Take her to the bed>"}; move the detail into a line: add_line {${ref}, "beat": "<the beat it leads to>", "at": 0, ...}`],
    [/^line is \d+ characters/, () => `split it: add_line {${ref}, "beat": "${b}", "replace": ${li || 0}, "lines": ["<who>: <first sentence>", "<who>: <the rest>"]}`],
    [/say nearly the same thing/, () => `drop the repeat: add_line {${ref}, "beat": "${b}", "remove": ${(/and (\d+) say/.exec(m) || [])[1] || 1}}, or replace it with a line that moves things on ("replace" instead of "remove")`],
    [/^only narrator lines/, () => `add a line from someone in the scene: add_line {${ref}, "beat": "${b}", "who": "<partner or a cast role>", "text": "...", "expression": "moan"}; optional extras: edit_beat {${ref}, "beat": "${b}", "set": {"excitement": {"<role>": 60}, "undress": "all"}}`],
    [/^"allow" on a watch beat|^no path reaches an end after "now"/, () => `Use "climax": "now" on the sex beat and link it to an afterglow with dialogue, then an end beat. Watch stories can do this with the next OStim VN core on OStim 7.5.2a. Other OStim builds may end the scene right after the climax.`],
    [/^"(now|allow)" on a beat whose scene .* has no sex/, (x) => `keep any "hold" on the earlier beats (the user may want it held till the end). Move the release to the sex beat: edit_beat {${ref}, "beat": "<the sex beat>", "set": {"climax": {"<cast role>": "${x[1]}"}}} and edit_beat {${ref}, "beat": "${b}", "remove": ["climax"]} (move the finishing line too: add_line); or go here when it happens: edit_beat {${ref}, "beat": "<the sex beat>", "set": {"onClimax": {"<cast role>": "${b}"}}}`],
    [/^a big step: scene '(.*?)' .* after '(.*?)' .*in beat '(.*?)'/, (x) => `steps between: next_scenes {"scene": "${x[2]}", "to": "${x[1]}", "fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}; add one: add_beat {${ref}, "id": "closer", "after": "${x[3]}", "scene": "<a step>", "lines": [...]} (kissing, undressing ("undress": "all", or find_scenes {"tags": ["undressing"], "include_transitions": true}), foreplay). Or keep it: the jump may be wanted`],
    [/^no build-up before the first sex step '(.*?)'/, (x) => `a step before it: next_scenes {"scene": "<a calmer scene>", "to": "<the sex scene>", "fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}} or find_scenes {"fits_story": {...}, "actions_any": ["kissing", "hugging", "holdinghand", "massaging"]}; add it with add_beat {${ref}, "id": "foreplay", "after": "<the beat before '${x[1]}'>", "scene": "<id>", "lines": [...]} (when '${x[1]}' is the start beat: add_beat without "after" and "next": "${x[1]}", then edit_story {"set": {"start": "<the new beat>"}}). Or keep it: a sudden start may be wanted`],
    [/^the sex is a single scene step|^only one sex position \('(.*?)'\)/, (x) => `another position: next_scenes {"scene": "${x[1] || "<the sex scene>"}", "fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}, then add_beat {${ref}, "after": "${b}", "id": "more", "scene": "<id>", "lines": [...]}; then a climax ("climax": "now", or onClimax to an afterglow beat) and an afterglow where they talk. Or keep it short when the user wants that`],
    [/^same actors as '(.*?)' .*"then": \{"story": "(.*?)", "furniture": "(.*?)"\}/, (x) => `join them: edit_beat {"pack": "${pk}", "story": "${x[1]}", "beat": "<its last beat>", "set": {"end": true, "then": {"story": "${x[2]}", "furniture": "${x[3]}"}}}. Or keep them apart (separate meetings)`],
    [/^this version has/, () => `read_story {"pack": "${pk}", "story": "${it.scriptId}"} shows both; copy the missing beats into the version with add_beat / set_choice {"pack": "${pk}", "story": "${it.scriptId}", ...} (scenes for its actors: find_scenes {"fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}), or keep the version shorter on purpose`],
    // a seated watch and swap places (API 5)
    [/^swap: no version of '(.*?)' is for (a (male|female) player|the player)/, (x) => `add a version of '${x[1]}' for that pairing: new_story {"pack": "${pk}", "version_of": "${x[1]}", "pairing": "<the actors who stay + the player>", "start_scene": "<a scene for them>"}; would_play on '${it.scriptId}' with "player_sex" shows "swap"`],
    [/^swap: '(.*?)' has no seat for (\S+)/, (x) => `edit_story {"pack": "${pk}", "story": "${x[1]}", "set": {"setup": {..., "seat": {"who": "${x[2]}", "furniture": "chair", "scene": {"M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF"}}}}}; or make the story with new_story {"pack": "${pk}", "swap_to": {"from": "${it.scriptId}", "role": "${x[2]}", "beat": "${b}"}}`],
    [/^swap needs the player in a seat|^the player sits only in a watch story/, () => `edit_story {${ref}, "set": {"setup": {..., "seat": {"who": "player", "furniture": "chair", "scene": {"M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF"}}}}} (find_scenes {"seat": "M"} for other seat scenes)`],
    [/^only a swap seats/, () => `link it from a watch story's end beat: edit_beat {"pack": "${pk}", "story": "<watch story>", "beat": "<end beat>", "set": {"end": true, "then": {"story": "${it.scriptId}", "swap": "<role>"}}}; or remove setup.seat`],
    [/^Choose the seat's opening scene|a seat scene is for one actor|a seat scene plays on a/, () => `find_scenes {"seat": "M"} and {"seat": "F"}; then edit_story {${ref}, "set": {"setup": {..., "seat": {..., "scene": {"M": "<id>", "F": "<id>"}}}}}`],
    [/needs a seat \(Seat in Story settings/, () => `give the story a seat (edit_story {${ref}, "set": {"setup": {..., "seat": {"who": "player", ...}}}}), or drop the field: edit_beat {${ref}, "beat": "${b}", "remove": ["seat", "focus"]}`],
    [/^a seat, focus or swap needs "api": 5/, () => `save the pack with any Studio tool (it raises "api" for you), or set "api": 5 in pack.json`],
    [/start beat '(.*)' does not exist/,(x) => `set "start" to a beat that exists: edit_story {${ref}, "set": {"start": "<beat id>"}}, or add_beat {"id": "${x[1]}"}`],
    [/has none of next \/ choices \/ end/, () => `give it an ending: edit_beat {${ref}, "beat": "${b}", "set": {"end": true}} or {"set": {"next": "<beat>"}}`],
    [/use exactly one of next \/ choices \/ end/, () => `keep one: edit_beat {${ref}, "beat": "${b}", "remove": ["end"]} (or "next" / "choices")`],
    [/conditional next needs a fallback/, () => `add {"beat":"<fallback>"} last in the next list with edit_beat on '${b}'`],
    [/never selected after an unconditional entry/, () => `put the conditional entries before the fallback with edit_beat on '${b}'`],
    [/next '(.*)' does not exist/, (x) => `add the beat: add_beat {${ref}, "id": "${x[1]}", "lines": [...]}, or point at a beat that exists`],
    [/who '(.*)' is not player/, () => `use player, partner, partner2, narrator or a cast role; or add the role: edit_story {${ref}, "set": {"cast": {...}}}`],
    [/who '(.*)':.*no name/, () => `give the line to someone in the scene (player, partner, narrator)`],
    [/unknown placeholder \{(.*)\}/, () => `use {player}, {partner}, {partner2}, {partners} or {<cast role>}`],
    [/no path reaches an end/, (x) => `end it: edit_beat {${ref}, "beat": "${(/beat '(.*)'/.exec(m) || [])[1] || b}", "set": {"end": true}}, or point its next at a beat that ends`],
    [/never reached from the start/, (x) => `link it: set_choice {"beat": "<earlier beat>", "next": "${(/beat '(.*)'/.exec(m) || [])[1]}"} or edit_beat {"set": {"next": ...}}; or delete it: edit_beat {"delete": true}`],
    [/is a transition/, () => `use the scene it leads to (scene_info shows "transition_to"); a transition (an undressing scene) may be the scene of a later beat, not the first one or a fallback`],
    [/blocks all undressing/, () => `drop "undress" from the story's setup: edit_story {${ref}, "set": {"setup": {<the setup without "undress">}}}`],
    [/OStim expression event|from 0 to 100|"hold" \(not yet\)|equip object type|true \(muted\)/, () => `edit_beat {${ref}, "beat": "${b}", "set": {"expression": {"lydia": "kiss"}, "excitement": {"lydia": 60}, "climax": {"player": "hold"}, "equip": {"lydia": "strapon"}, "mute": true}}; each field also takes a bare value for everyone`],
    [/onClimax|use \{ "<who>": "<beat>" \}/, () => `edit_beat {${ref}, "beat": "${b}", "set": {"onClimax": {"lydia": "<a beat that exists>"}}} (who: player, partner, a cast role, everyone); for the whole story edit_story {${ref}, "set": {"onClimax": {...}}}`],
    [/has a scene and a sequence/, () => `edit_beat {${ref}, "beat": "${b}", "remove": ["scene"]}`],
    [/has a sequence and choices|OStim sequence id/, () => `a sequence beat goes on by itself: edit_beat {${ref}, "beat": "${b}", "set": {"next": "<beat>"}}; the id is a file name in SKSE/Plugins/OStim/sequences without .json`],
    [/is not a part|a list of parts|names nobody|a cast role or everyone/, () => `edit_beat {${ref}, "beat": "${b}", "set": {"undress": "all"}} or {"undress": {"lydia": ["top", "bottom"]}}; parts: head, top, bottom, hands, feet, or a slot number 30-61; who: player, partner, partner2, a cast role, everyone`],
    [/puts the actors in other slots|is for .*; the pairing|has \d+ actors?; /, () => `pick a scene that fits: find_scenes {"fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}, then edit_beat {${ref}, "beat": "${b}", "set": {"scene": "<id>"}}`],
    [/from an animation pack|no fallback is a base OStim scene/, () => `add a base OStim stand-in: find_scenes {"pack": "base", "fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}, then edit_beat {${ref}, "beat": "${b}", "set": {"fallback": "<base scene id>"}}. When that finds none (base OStim has no scene for this furniture), a base scene with the same actors standing or on other furniture works too (find_scenes {"pack": "base", "fits_story": ..., "furniture": "none"}; check then warns about its furniture), or keep this warning: players without the pack don't get the story`],
    [/wants a (male|female) actor in slot/, () => `fine when the actors fit; for other players add a version: new_story {"pack": "${pk}", "version_of": "${it.scriptId}", "pairing": "<e.g. FF>", "start_scene": "<a scene for them>"}`],
    [/looks like a base OStim id/, () => `use one of the closest ids it names: edit_beat {"beat": "${b}", "set": {"scene": "<id>"}}`],
    [/^no lines$/, () => `add_line {${ref}, "beat": "${b}", "who": "player", "text": "..."}`],
    [/with Snap to nearby bed on/, () => `pick a scene that works on bed or floor: find_scenes {"bed_safe": true, "fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}, then edit_beat {${ref}, "beat": "${b}", "set": {"scene": "<id>"}}. Or turn the snap off: edit_story {${ref}, "set": {"setup": {"furniture": false}}}`],
    [/^no fallback: when no free/, () => `give the beat's then a "fallback" story that plays where they are: edit_beat {${ref}, "beat": "${b}", "set": {"then": {"story": "<next story>", "furniture": "bed", "fallback": "<story id>"}}}`],
    [/^mixes furniture/, () => `one story per furniture, chained with "then": keep the beats of one furniture here and end the last of them with edit_beat {${ref}, "beat": "<its last beat>", "set": {"end": true, "then": {"story": "<next story id>", "furniture": "bench"}}}; make the next story with new_story {"pack": "${pk}", "id": "<next story id>", "start_scene": "<a bench scene>", ...} and give it edit_story {"set": {"setup": {"furniture": {"type": "bench"}}}}; chain on to a bed story the same way (standing -> bench -> bed is three stories). guide {"topic": "features"}, "Furniture and chains"`],
    [/but the story has no furniture/, () => `when the whole story plays there: edit_story {${ref}, "set": {"setup": {"furniture": {"type": "<that furniture>"}}}} (standing scenes play on it too). Else move this beat into its own story on that furniture and lead to it with "then" from an end beat: edit_beat {"beat": "<the end beat before>", "set": {"end": true, "then": {"story": "<the furniture story>", "furniture": "<type>"}}}`],
    [/one story plays on one furniture$/, () => `use a scene for the story's furniture (find_scenes {"fits_story": {"pack": "${pk}", "story": "${it.scriptId}"}}), or move this beat into a story on its own furniture, led to with "then" (edit_beat {"set": {"end": true, "then": {"story": "...", "furniture": "..."}}})`],
    [/is on a|has no furniture, but/, () => `use scenes for the story's furniture (find_scenes {"fits_story": ...}), or change it: edit_story {"set": {"setup": {"furniture": {"type": "bed"}}}} / {"furniture": false}`],
    [/^no title$/, () => `edit_story {${ref}, "set": {"title": "..."}}`],
    [/the cast needs/, () => `make the cast smaller (edit_story "remove"/"set" cast), mark a role "optional": true, or use a pairing with more actors`],
    [/is not a pairing|pairing/, () => `use letters like "MF", "FF", "M", or [{"sex": "F"}, {"type": "troll"}]`],
    [/same actors/, () => `give this version another pairing (edit_story "set": {"pairing": ...}) or delete it`],
    [/never plays/, () => `give the earlier version a narrower pairing, or move this one before it`],
    [/not installed in this load order/, () => `pick an installed scene with find_scenes, or add an installed "fallback"`],
    [/placeholder text/, () => `replace it: add_line {"beat": "${b}", "replace": <index>, "who": ..., "text": "..."}`],
    [/unknown field '(.*)'/, (x) => `remove it: edit_beat / edit_story {"remove": ["${x[1]}"]}`],
  ];
  for (const [re, f] of R) { const x = re.exec(m); if (x) return f(x); }
  return "see guide {\"topic\": \"rules\"}";
}

/** the story's one sex step when it ends the story (no "then"): what could follow it, as a next_step; else null */
function afterSex(S, s, id, pack) {
  const cc = D.CheckCore(), beats = (s && s.beats) || {};
  const lv = (k) => { const sc = isObj(beats[k]) && beats[k].scene; return sc ? cc.sceneLevel(S.checkMap[sc]) : null; };
  const sex = Object.keys(beats).filter((k) => (lv(k) || 0) >= 4);
  if (sex.length !== 1 || !beats[sex[0]].end || beats[sex[0]].then) return null;
  const k = sex[0];
  return `'${k}' (sex) ends the story. What can follow (unless the user wants it short): another position (next_scenes {"scene": "${beats[k].scene}", "fits_story": {"pack": "${pack.rel}", "story": "${id}"}}, then add_beat {"after": "${k}", ...}), a climax ("climax": "now" on the last sex beat, or onClimax to the next beat), an afterglow where they talk (add_beat with a cuddling or lying scene and lines from both). When done: check {"pack": "${pack.rel}", "story": "${id}"}`;
}

/** a note when OStim has no move between the beat before and this beat's scene (the scene jumps): where to look for
    steps between. null when there is a move, a scene is unknown or a transition, or the scene stays */
function jumpNote(S, pack, id, fromBeat, from, to) {
  if (typeof from !== "string" || typeof to !== "string" || !from || !to || from.toLowerCase() === to.toLowerCase()) return null;
  const cc = D.CheckCore(), a = cc.findScene(S.checkMap, from), b = cc.findScene(S.checkMap, to);
  if (!a || !b || a[1].destination || b[1].destination || !(a[1].navigations || []).length || cc.moveBetween(S.checkMap, from, to)) return null;
  return `note: OStim has no move from '${a[0]}' (beat '${fromBeat}') to '${b[0]}', so the scene jumps. Smoother: next_scenes {"scene": "${a[0]}", "to": "${b[0]}", "fits_story": {"pack": "${pack.rel}", "story": "${id}"}} (each step can be a beat), or a scene from next_scenes {"scene": "${a[0]}"}. Keep the jump if it is wanted`;
}

/** check-core over a pack's scripts, plus two hints only this server gives (warnings: not installed here, TODO text) */
function runCheck(S, pack, scripts) {
  const cc = D.CheckCore();
  let r;
  try { r = cc.check(scripts, checkOpts(S, pack)); }
  catch (e) { return { items: [{ level: "error", where: "checker", msg: "stopped on an unexpected value: " + e.message, scriptId: "", beatId: "" }] }; }
  const items = r.items.slice();
  const tag = () => items.forEach((it) => { it.pack = pack.rel; });
  items.push(...D.notInstalled(S, scripts));   // tools/check-scripts.js gives these too
  for (const [id, s] of Object.entries(scripts)) {
    if (!isObj(s) || !isObj(s.beats)) continue;
    for (const [bid, b] of Object.entries(s.beats)) {
      if (!isObj(b)) continue;
      (b.say || []).forEach((l, i) => { if (l && /\bTODO\b/.test(txt(l.text))) items.push({ level: "warn", where: `script '${id}' beat '${bid}' line ${i}`, msg: "placeholder text (TODO): write the line", scriptId: id, beatId: bid, source: "mcp" }); });
    }
  }
  tag();
  return { items };
}
const key = (it) => it.where + "|" + it.msg;
const groupIds = (scripts, id) => { const s = scripts[id]; const main = s && typeof s.versionOf === "string" && scripts[s.versionOf] ? s.versionOf : id; return [main].concat(Object.keys(scripts).filter((k) => isObj(scripts[k]) && scripts[k].versionOf === main)); };
const mine = (items, ids) => items.filter((it) => !it.scriptId || ids.includes(it.scriptId));
const withFix = (it) => Object.assign({ level: it.level, story: it.scriptId || undefined, beat: it.beatId || undefined, where: it.where, msg: it.msg, fix: fixFor(it) }, it.source ? { source: it.source } : {}, it.beats ? { beats: it.beats } : {});
function errText(items) { return items.map((it) => `- ${it.where}: ${it.msg}\n  FIX: ${fixFor(it)}`).join("\n"); }

// ---------------------------------------------------------------- outline

function outline(scripts, id) {
  const cc = D.CheckCore(), s0 = scripts[id], s = cc.effective(scripts, s0) || {};
  const out = [];
  const cast = Object.entries(s.cast || {}).map(([r, c]) => r + (c && c.id ? "=" + c.id : "") + (c && c.optional ? " (optional)" : "")).join(", ");
  out.push(`story '${id}'${s0.versionOf ? ` (version of '${s0.versionOf}')` : ""}: "${txt(s.title)}", for ${cc.pairingName(s.pairing)}` +
    `, trigger ${j(s.trigger == null ? "manual" : s.trigger)}${cast ? ", cast: " + cast : ""}${s.setup && s.setup.furniture ? ", furniture: " + (cc.isBedSnap(s.setup.furniture) ? `bed if free within ${s.setup.furniture.radius || 1500}, else the floor (Snap to nearby bed)` : s.setup.furniture.type || "none") : ""}`);
  out.push(`start: ${s.start}`);
  if (s.memory != null) out.push(`memory (SkyrimNet): ${short(txt(s.memory), 120)}`);
  if (s.memoryInterrupted != null) out.push(`memoryInterrupted (SkyrimNet): ${short(txt(s.memoryInterrupted), 120)}`);
  for (const [bid, b] of Object.entries(s.beats || {})) {
    if (!isObj(b)) { out.push(`[${bid}] (not an object)`); continue; }
    out.push(`[${bid}] scene ${b.scene || "(stays as it is)"}${b.fallback ? " (fallback " + [].concat(b.fallback).join(", ") + ")" : ""}${b.speed != null ? ", speed " + b.speed : ""}` +
      (b.dress != null ? ", dress " + j(b.dress) : "") + (b.undress != null ? ", undress " + j(b.undress) : "") +
      ["expression", "excitement", "climax", "equip", "unequip", "mute", "onClimax", "sequence", "noBack"].map((k) => (b[k] != null ? `, ${k} ${j(b[k])}` : "")).join(""));
    (b.say || []).forEach((l, i) => out.push(`   ${i}. ${l && l.who}${l && l.emotion ? " (" + l.emotion + ")" : ""}${l && l.expression ? " [face " + l.expression + "]" : ""}${l && l.emotions ? " [portraits " + j(l.emotions) + "]" : ""}: ${short(txt(l && l.text), 90)}`));
    if (b.prompt) out.push(`   prompt: ${short(txt(b.prompt), 80)}`);
    if (Array.isArray(b.choices)) b.choices.forEach((c, i) => out.push(`   choice ${i}: "${short(txt(c && c.text), 60)}" -> ${c && c.next}${c && c.sets ? " sets " + j(c.sets) : ""}`));
    else if (b.next) out.push(`   -> ${nextText(b.next)}`);
    else if (b.end) out.push("   -> END" + (b.then && b.then.story ? `, then ${b.then.story}${b.then.furniture ? " on a " + b.then.furniture : ""}${b.then.fallback ? " (none near: " + b.then.fallback + ")" : ""}` : ""));
    if (b.memory != null) out.push(`   memory (SkyrimNet): ${short(txt(b.memory), 120)}`);
  }
  return out;
}

// ---------------------------------------------------------------- the edit pipeline

function checkChange(S, pack, scripts, ids, whole) {
  const before = new Set(runCheck(S, pack, pack.scripts).items.filter((x) => x.level === "error").map(key));
  const after = runCheck(S, pack, scripts).items;
  const group = [...new Set(ids.flatMap((id) => scripts[id] ? groupIds(scripts, id) : []))];
  const fresh = after.filter((x) => x.level === "error" && !before.has(key(x)) && (whole || !x.scriptId || group.includes(x.scriptId) || ids.includes(x.scriptId)));
  return { after, group, fresh };
}

/** load a pack, run fn(scripts) on a copy, refuse when the edit adds check errors, save, reply with the outline */
async function edit(args, example, fn, opt) {
  opt = opt || {};
  const S = await D.scenes();
  const dir = await packDir(args, example, opt.create);
  const pack = await D.loadPack(dir);
  const scripts = clone(pack.scripts);
  const res = fn(scripts, pack, S) || {};
  const changed = res.changed || {};
  const ids = res.focus || Object.keys(changed).filter((k) => changed[k] !== null);
  if (!Object.keys(changed).length) throw new UserError("nothing to change", "say what to change", example);
  for (const [k, v] of Object.entries(changed)) {
    if (v === null) delete scripts[k];
    else scripts[k] = v;
  }
  const { after, group, fresh } = checkChange(S, pack, scripts, ids, opt.whole);
  const strict = opt.whole ? mine(after, group).filter((x) => x.level === "error") : fresh;
  if (strict.length && !args.allow_errors)
    throw new UserError(`refused: this would ${opt.whole ? "leave" : "add"} ${strict.length} check error${strict.length > 1 ? "s" : ""} (nothing was written):\n${errText(strict)}`,
      opt.whole ? "fix the errors and send it again" : `fix the call; or, only if a later call fixes it, repeat it with "allow_errors": true`);
  if (args.dry_run) return { text: j({ ok: true, dry_run: true, would_write: Object.keys(changed), story: ids[0] ? outline(scripts, ids[0]) : [] }) };
  const written = await D.savePack(pack, changed, res.file);
  const its = mine(after, group);
  const errs = its.filter((x) => x.level === "error"), warns = its.filter((x) => x.level === "warn");
  const reply = {
    ok: true, did: res.did || [], pack: pack.rel, files: written.map((f) => pack.rel + "/" + f),
    story: ids[0] && scripts[ids[0]] ? outline(scripts, ids[0]) : undefined,
    check: { errors: errs.length, warnings: warns.length, items: errs.map(withFix).concat(warns.slice(0, 8).map(withFix)) },
  };
  if (warns.length > 8) reply.check.more = `${warns.length - 8} more warnings: run check`;
  // an animation-pack scene without a base stand-in: said at once, not only at check
  const touchedBeats = new Set(res.beats || []);
  const fb = warns.filter((x) => /from an animation pack|no fallback is a base OStim scene/.test(x.msg) && (!touchedBeats.size || touchedBeats.has(x.beatId)));
  if (fb.length) reply.fallback = { note: "players without the animation pack get no story unless a base OStim scene stands in", beats: fb.map((x) => `${x.story || x.scriptId}/${x.beatId}: ${x.msg}`), fix: fixFor(fb[0]) };
  // what the scenes this edit set show: write the lines to it (a kiss in the text needs a kiss in the scene)
  const shows = [...new Set((res.shows || []).filter(Boolean))].map((x) => D.sceneOf(S, x)).filter(Boolean);
  if (shows.length && S.notes && SD()) reply.scene_shows = Object.fromEntries(shows.map((x) => { const r = SD().roles(x); return [x.id, SD().short(x, S.notes, null, 200) + (r.length ? " Roles: " + r.join("; ") : "")]; }));
  if (res.next) reply.next_step = res.next;
  return { text: j(reply, null, 1) };
}

// ---------------------------------------------------------------- scenes in short

function slotStr(sc) {
  return D.CheckCore().sceneSlots(sc).map((x) => (x.type === "npc" ? x.sex : x.type + (x.sex !== "*" ? ":" + x.sex : ""))).join(" + ");
}
function sceneShort(S, s, descLen) {
  const o = { id: s.id, pack: s.pack, slots: slotStr(s), furniture: s.furniture || "none", actions: [...new Set(s.actions.map((a) => a.type))], moves: s.navigations.length };
  const assets = S.assets?.scenes?.[s.id.toLowerCase()];
  if (assets) o.asset_requirements = assets;
  if (s.destination) o.transition_to = s.destination;
  if (S.base.has(s.id)) o.base = true;
  if (s.intent) o.intent = s.intent;
  if (s.positions && s.positions.length) o.positions = s.positions;
  if (descLen !== 0 && S.notes) o.desc = SD().short(s, S.notes, null, descLen || 120);
  // who sits, lies or kneels, who is on whom, who sets the pace: write the lines to it
  const r = SD() ? SD().roles(s) : [];
  if (r.length) o.roles = r.join("; ");
  return o;
}
/** why scene descriptions, intents and positions may be missing (they are not shipped: tetherball88's OStimNet, read live
    from the install or from the local copy tools/ostimnet-data.js makes), or null */
function noDescNote(S) {
  const N = S.notes;
  if (!N) return null;
  const miss = [];
  if (!N.desc || !N.desc.size) miss.push("no OStimNet descriptions, intents or positions: install OStimNet (the Studio reads SKSE/Plugins/OStimNet of the enabled mods) or run `node tools/ostimnet-data.js` in the repo");
  if (!N.hasTables) miss.push("scenes without one get a plain line of OStim's action ids: `node tools/ostimnet-data.js` in the repo downloads the wording of OStim Navigator's descriptions");
  return miss.length ? miss.join("; ") : null;
}
/** js/scene-desc.js: OStimNet's descriptions, intents and positions, and OStim Navigator's auto-description */
const SD = () => D.SceneDesc || (typeof self !== "undefined" && self.OsvSceneDesc);
const lowList = (v) => [].concat(v == null ? [] : v).map((x) => String(x).toLowerCase().trim()).filter(Boolean);
/** what a story needs of a scene: its seated pairing (or start scene's count) and its furniture */
function storyFilter(S, scripts, id, beat, anyFurniture) {
  const cc = D.CheckCore(), s0 = scripts[id], s = cc.effective(scripts, s0);
  const ps = cc.seatedSlots(scripts, s0, S.checkMap, beat);
  let count = ps ? ps.length : 0;
  if (!ps) { const st = s.beats && s.beats[s.start] && D.sceneOf(S, s.beats[s.start].scene); count = st ? st.actors.length : 0; }
  // unset is no furniture, as the checker reads it (a scene on furniture there is an error)
  const fur = s.setup && s.setup.furniture != null ? s.setup.furniture : false;
  return (sc) => {
    if (sc.destination) return false;
    const sl = cc.sceneSlots(sc);
    if (ps) { if (sl.length !== ps.length || !ps.every((w, i) => cc.slotFits(w, sl[i]))) return false; }
    else if (count && sl.length !== count) return false;
    return anyFurniture || cc.furnitureMismatch(fur, sc.furniture) === "";
  };
}
/** a scene's moves, a transition followed to where it leads: [{ id, via? }] */
function movesOf(S, s) {
  const out = [], seen = new Set();
  for (const n of s.navigations) {
    const d = D.sceneOf(S, n);
    const hit = d && d.destination && D.sceneOf(S, d.destination) ? { id: D.sceneOf(S, d.destination).id, via: d.id } : { id: d ? d.id : n };
    if (!seen.has(hit.id)) { seen.add(hit.id); out.push(hit); }
  }
  return out;
}

// ---------------------------------------------------------------- tools

const P = { type: "string", description: 'the pack: a repo folder ("out/studio/my-stories", "tests/packs/ostimvn") or a pack id ("my-stories"); list_packs shows them' };
const STORY = { type: "string", description: 'the story (script) id, e.g. "mymod-evening-walk"' };
const REQUIRES = { type: "object", description: 'show only when these story requirements pass, e.g. {"flags":{"mymod.trust":">=2"}}' };
const NEXT = { anyOf: [{ type: "string" }, { type: "array", items: {
  type: "object", required: ["beat"], properties: { beat: { type: "string" }, requires: REQUIRES }, additionalProperties: false,
} }], description: 'a beat id or ordered routes [{requires, beat}, {beat}]; the first passing route wins' };
function checkNext(value, beats, ex, own) {
  const example = 'use a beat id or [{"requires":{"flags":{"mymod.trust":">=2"}},"beat":"remember"},{"beat":"meet"}]';
  if (typeof value !== "string" && !(Array.isArray(value) && value.length && value.every((n) => isObj(n) && typeof n.beat === "string" && n.beat)))
    throw new UserError("next needs a beat id or a non-empty list of {beat, requires?}", example, ex);
  for (const target of D.CheckCore().nextTargets(value))
    if (target !== own && !Object.hasOwn(beats, target)) throw new UserError(`next '${target}' is not a beat`, `use one of: ${Object.keys(beats).join(", ")}, or add it with add_beat`, ex);
}
const LINES = { type: "array", description: 'lines, in order: [{ "who": "player"|"partner"|"narrator"|<cast role>, "text": "...", "emotion": "shy", "emotions": {"partner": "happy"} }] or ["lydia (shy): Hello."]. One or two sentences each. emotion sets the speaker’s portrait and takes precedence over emotions, which sets portraits by actor key. Use default to reset a portrait. expression (optional, a face in game): kiss, moan, spank, climax, none; no exact match: the closest one. Each line can have requires', items: { anyOf: [{ type: "object" }, { type: "string" }] } };
const ALLOW = { type: "boolean", description: "keep an edit that adds check errors (a later call fixes them). Default false: such edits are refused" };
const TEXT = { anyOf: [{ type: "string" }, { type: "object" }], description: 'text in the pack\'s main language (list_packs shows it; English by default). Translations: list_translations / set_translations' };
const LANGUAGE = { type: "string", description: 'main language of a new pack (two-letter code, default "en"): every text is written in it' };
const PAIRING = { anyOf: [{ type: "string" }, { type: "array", items: { type: "object" } }], description: 'who the story is for, one letter per actor incl. the player, any order: "MF", "FF", "M" (alone), "MFF"; creatures: [{"sex":"F"},{"type":"troll"}]' };
const STORYREF = { type: "object", description: 'only scenes that fit this story (its actors and furniture): { "pack": "...", "story": "...", "beat": "<beat being changed, optional>" }', properties: { pack: { type: "string" }, story: { type: "string" }, beat: { type: "string" } } };

const SCENE = { type: "string", description: 'an installed OStim scene id (from find_scenes or next_scenes), e.g. "OStim2PStandingHugMF". Leave out to keep the scene as it is' };
const FALLBACK = { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "a base OStim scene (or a list) to play when the scene's animation pack is not installed. find_scenes {\"pack\": \"base\"} finds one" };
const SPEED = { type: "integer", description: "OStim's speed when the beat shows (0, 1, 2...)" };
const CHOICES = { type: "array", items: { anyOf: [{ type: "integer" }, { type: "string" }, { type: "object" }] }, description: 'the story\'s choices in order: an authored index (zero-based, as listed by read_story), the choice\'s text, or the beat it goes to; {"climax": "<who>"} makes that actor climax at the beat reached (onClimax)' };
const SETS = { type: "object", description: 'flags to set, e.g. {"mymod.kissed": 1} or {"mymod.trust": "+1"}. Another story can require them (requires.flags)' };
const BEAT = { type: "string", description: 'a beat id of the story, e.g. "talk" (read_story lists them)' };
const DRY = { type: "boolean", description: "true: show the result without writing anything" };
const TOOLS = [];
function tool(name, description, properties, required, handler) {
  TOOLS.push({ name, description, inputSchema: { type: "object", properties, required: required || [], additionalProperties: false }, handler });
}

/** the offline index's characters for a name or id (the load order's plugins; [] when the host has none) */
async function indexed(q, limit) {
  if (!D.gameIndex) return { source: "", list: [] };
  try { const r = await D.gameIndex("npc", { query: q, limit: limit || 30 }); return { source: r.source || "", list: Array.isArray(r.list) ? r.list : [] }; }
  catch (e) { if (D.SnapshotError && e instanceof D.SnapshotError) throw new UserError(e.message); throw e; }
}
/** Resolve a name or id using the host's character list, when available, and the offline index. */
async function character(q, example) {
  const cc = D.CheckCore();
  if (cc.CHAR_ID.test(q)) {
    if (D.characters) {
      const r = await D.characters(q, 30);
      const hit = r.list.find((c) => c.id.toLowerCase() === q.toLowerCase());
      if (hit) return hit;
    }
    const x = (await indexed(q, 1)).list.find((c) => c.id.toLowerCase() === q.toLowerCase());
    return x ? { id: x.id, name: x.name, female: x.female, unique: x.unique, race: x.race } : { id: q, name: q };
  }
  let r = D.characters ? await D.characters(q, 50) : await indexed(q, 50);
  if (D.characters && !r.list.length) r = await indexed(q, 50);
  const exact = r.list.filter((c) => c.name.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const u = exact.filter((c) => c.unique); if (u.length === 1) return u[0];
    // the same name in a mod and in the game's own masters: the game's character (a mod's copy is named by its id)
    const base = (u.length ? u : exact).filter((c) => /^(skyrim|update|dawnguard|hearthfires|dragonborn)\.esm\|/i.test(c.id)); if (base.length === 1) return base[0];
  }
  const hits = exact.length ? exact : r.list;
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new UserError(`no character named '${q}' (from ${r.source})`, 'give the id instead ("<plugin>|<6 hex>", e.g. "Skyrim.esm|0A2C8E" for Lydia), or search with list_characters', example);
  throw new UserError(`'${q}' matches ${hits.length} characters: ${hits.slice(0, 8).map((c) => `${c.name} (${c.id})`).join(", ")}`, "give the id of the one you mean", example);
}

// ---------------------------------------------------------------- the tool families (js/mcp/tools/*.js)

// installed in this order (it is tools/list's); each gets ctx: D, the helpers and schemas above, and what the families
// before it return (edit: furnitureFor, furnKey; play: walkStory). The browser has them as OsvMcpToolFamilies
const FAMILY = (name) => (typeof module === "object" && module.exports ? require("./tools/" + name + ".js") : self.OsvMcpToolFamilies[name]);
const ctx = {
  D, guideText, installQuestTools, ReviewKey, TOPICS, lastCheck, CHECKLIST_SHORT, UserError, STORY_ID, BEAT_ID,
  PACK_NAME, clone, isObj, txt, LANG, mainOf, short, j, nextText, NL, jl, need, str, packDir, storyOf, sceneId,
  speakers, line, lines, sets, MEMORY_HELP, memoryText, checkOpts, fixFor, afterSex, jumpNote, runCheck, key,
  groupIds, mine, withFix, errText, outline, checkChange, edit, slotStr, sceneShort, noDescNote, SD, lowList,
  storyFilter, movesOf, P, STORY, REQUIRES, NEXT, checkNext, LINES, ALLOW, TEXT, LANGUAGE, PAIRING, STORYREF, SCENE,
  FALLBACK, SPEED, CHOICES, SETS, BEAT, DRY, TOOLS, tool, indexed, character
};
for (const name of ["read", "edit", "check", "scenes", "game-data", "play", "text"]) Object.assign(ctx, FAMILY(name)(ctx));

// quests (docs/quests.md): list_quests, new_quest, edit_quest, add_start, preview_quest, export_esp
const quest = ctx.quest = installQuestTools(tool, { P, packDir, character, walkStory: ctx.walkStory, CHOICES }, D);
Object.assign(ctx, FAMILY("oneoff")(ctx));

return { TOOLS, outline, runCheck, questItems: quest.questItems };
});
