// preview_setup: the console lines that put the game where a story can start (docs/mcp.md, "preview_setup"), the same
// steps OStimVN.dll's `OSVCall setup <story>` runs in game (dll/src/Quests.cpp, Setup): the hour into the gate's range,
// the other quests' stages and the flags it needs, the player to the start's actor, the cast to the player, then the
// story. The gate is the story's requires plus the when of the quest start that plays it.
"use strict";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const CMP = /^\s*(>=|<=|==|!=|>|<)?\s*(-?\d+(?:\.\d+)?)\s*$/;

/** a comparison (">=10", "<320", 100) -> [op, n] or null */
function parseCmp(c) {
  const m = CMP.exec(String(c));
  return m ? [m[1] || "==", Number(m[2])] : null;
}
function passes(v, c) {
  const p = parseCmp(c);
  if (!p) return false;
  const [op, n] = p;
  return op === ">=" ? v >= n : op === "<=" ? v <= n : op === ">" ? v > n : op === "<" ? v < n : op === "!=" ? v !== n : v === n;
}
/** the smallest whole number >= 0 that passes every comparison (one or a list), or null */
function lowestPassing(conds) {
  const list = (Array.isArray(conds) ? conds : [conds]).filter((c) => c != null);
  const cand = new Set([0]);
  for (const c of list) { const p = parseCmp(c); if (!p) return null; cand.add(Math.ceil(p[1])); cand.add(Math.floor(p[1]) + 1); }
  const ok = [...cand].filter((n) => n >= 0 && list.every((c) => passes(n, c))).sort((a, b) => a - b);
  return ok.length ? ok[0] : null;
}
const inHours = (h, r) => (r[0] <= r[1] ? h >= r[0] && h < r[1] : h >= r[0] || h < r[1]);
/** an hour inside every range (each [from, to], wrapping past midnight), or null */
function hourIn(ranges) {
  const rs = ranges.filter((r) => Array.isArray(r) && r.length === 2);
  if (!rs.length) return null;
  for (const r of rs) { const h = (r[0] + 0.5) % 24; if (rs.every((x) => inHours(h, x))) return h; }
  return NaN;
}
/** merge comparisons of the same key from several sources: { key: [cmp, ...] } */
function mergeCmp(...objs) {
  const out = {};
  for (const o of objs) if (isObj(o)) for (const [k, v] of Object.entries(o)) (out[k] = out[k] || []).push(...(Array.isArray(v) ? v : [v]));
  return out;
}

/**
 * The setup of one story.
 * a: { scripts (the pack's), quests (quests.json model or null), story, edidPrefix (quest-core's), camel,
 *      consoleId(formId) -> console hex or null, refs: { baseId: refId } (known placed references) }
 * -> { story, start: { quest, id } | null, lines: [string], problems: [string], notes: [string], gate }
 */
function plan(a) {
  const s = a.scripts[a.story];
  if (!isObj(s)) return { problems: [`the pack has no story '${a.story}'`], lines: [], notes: [] };
  const main = typeof s.versionOf === "string" && isObj(a.scripts[s.versionOf]) ? a.scripts[s.versionOf] : s;
  const rq = isObj(s.requires) ? s.requires : isObj(main.requires) ? main.requires : {};
  const cast = isObj(s.cast) ? s.cast : isObj(main.cast) ? main.cast : {};
  // the quest start that plays it (the first)
  let start = null, quest = null, qk = null;
  const m = isObj(a.quests) && isObj(a.quests.quests) ? a.quests : null;
  if (m) for (const [k, q] of Object.entries(m.quests)) for (const st of (q && q.starts) || []) {
    const ids = Array.isArray(st.stories) ? st.stories : st.story ? [st.story] : [];
    if (!start && (ids.includes(a.story) || (s.versionOf && ids.includes(s.versionOf)))) { start = st; quest = q; qk = k; }
  }
  const when = start && isObj(start.when) ? start.when : {};
  const lines = [], problems = [], notes = [];
  const cid = (id) => (a.consoleId ? a.consoleId(id) : null);

  // the hour
  const h = hourIn([rq.hour, when.hour]);
  if (Number.isNaN(h)) problems.push(`the hours don't overlap: the story wants ${JSON.stringify(rq.hour)}, the start ${JSON.stringify(when.hour)}`);
  else if (h != null) lines.push(`set gamehour to ${h}    ; hours ${JSON.stringify(rq.hour || when.hour)}`);

  // the other quests' stages (raised only: setstage can't go back)
  for (const [id, conds] of Object.entries(mergeCmp(rq.quest, when.quests))) {
    const n = lowestPassing(conds), c = cid(id);
    if (n == null) { problems.push(`no stage passes ${JSON.stringify(conds)} for the quest ${id}`); continue; }
    if (!c) { problems.push(`the quest ${id} is not in the load order (is its plugin enabled?)`); continue; }
    lines.push(`setstage ${c} ${n}    ; ${id} ${conds.join(" ")} (only when getstage ${c} is below ${n}: a stage never goes back)`);
  }
  // the start's own quest
  if (start && when.stage != null) {
    const n = lowestPassing(when.stage);
    const first = (quest.stages || []).map((x) => x && x.stage).filter(Number.isInteger).sort((x, y) => x - y)[0];
    if (n == null) problems.push(`no stage of '${qk}' passes ${JSON.stringify(when.stage)}`);
    else if (!(quest.startsWithGame !== false && n === first)) lines.push(`setstage ${a.edidPrefix(m.plugin)}_${a.camel(qk)} ${n}    ; the quest '${qk}' at stage ${n}`);
  }
  // flags
  for (const [k, conds] of Object.entries(mergeCmp(rq.flags, when.flags))) {
    const n = lowestPassing(conds);
    if (n == null) problems.push(`no value passes ${JSON.stringify(conds)} for the flag ${k}`);
    else lines.push(`OSVCall flag ${k} ${n}`);
  }
  if (isObj(rq.global)) notes.push(`globals ${Object.keys(rq.global).join(", ")}: set them by hand (OSVCall setup sets them)`);

  // the player's sex
  const npcKey = start && start.npc, npc = npcKey && m.npcs ? m.npcs[npcKey] : null;
  if (when.pairing && npc && typeof npc.female === "boolean" && when.pairing.length === 2) {
    const other = npc.female ? "F" : "M", rest = when.pairing.replace(other, "");
    if (rest.length === 1) notes.push(`the player must be ${rest === "F" ? "female" : "male"} (pairing ${when.pairing}): use such a save`);
  }

  // who: the start's actor first, then the rest of the cast; each needs a placed reference for the console
  const people = [];
  if (npc && npc.id) people.push({ who: npc.name || npcKey, id: npc.id, ref: npc.ref || (a.refs || {})[npc.id] });
  for (const [role, c] of Object.entries(cast)) {
    if (!isObj(c) || typeof c.id !== "string" || people.some((p) => p.id.toLowerCase() === c.id.toLowerCase())) continue;
    const known = m && m.npcs ? Object.values(m.npcs).find((n) => n && n.id && n.id.toLowerCase() === c.id.toLowerCase()) : null;
    people.push({ who: role, id: c.id, ref: (known && known.ref) || (a.refs || {})[c.id] });
  }
  if (!people.length) problems.push(`no one to move: the story has no cast with a character id${start ? "" : " and no quest start plays it"} (start it by hand next to the partner)`);
  for (const p of people) {
    if (!p.ref) { problems.push(`${p.who} (${p.id}): no placed reference known, so the console can't move them (OSVCall setup finds it in game; or add it: add_actor {"npc": "${p.id}", "ref": "<plugin>|<ref id>"})`); continue; }
    p.console = cid(p.ref);
    if (!p.console) problems.push(`${p.who}: the reference ${p.ref} is not in the load order`);
  }
  // the place: to the start's actor (they are where the story plays at that hour), the cast to the player
  const where = isObj(rq.where) ? rq.where : isObj(when.where) ? when.where : null;
  const lead = people[0];
  if (lead && lead.console) {
    lines.push(`player.moveto ${lead.console}    ; to ${lead.who}`);
    if (where && Array.isArray(where.places) && where.places.length) notes.push(`the story wants the place ${where.places.join(" or ")}${where.indoors ? " (indoors)" : ""}: ${lead.who} should be there at that hour; if not, coc there first and run the moveto lines for the cast`);
  }
  for (const p of people.slice(1)) if (p.console) lines.push(`prid ${p.console}`, `moveto player    ; ${p.who}`);
  if (lead && lead.console) lines.push(`prid ${lead.console}`);
  lines.push(`OSVCall start ${a.story}    ; ${start ? `plays the story without the quest line (OSVCall setup ${a.story} starts it through the start '${start.id}', so its end effects run)` : "with the selected actor"}`);
  return { story: a.story, start: start ? { quest: qk, id: start.id } : null, lines, problems, notes };
}

module.exports = { plan, lowestPassing, hourIn, parseCmp };
