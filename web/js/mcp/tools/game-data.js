// The Studio MCP tools: list_characters, find_places, find_quests, find_dialogue, list_actor_types.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["game-data"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, UserError, short, j, need, line, lines, tool, indexed, character } = ctx;

tool("list_characters", "Find characters and their ids for a story's cast or a quest actor (\"<plugin>|<6 hex>\"): the running game's list when it is up (else the preview's mock), and every character of the load order's plugins, read offline (vanilla and mods). Names match loosely (\"camilla\" finds Camilla Valerius).\n" +
  'Example: {"query": "camilla"}. The player is "player". find_places and find_quests find locations and quests the same way; find_dialogue shows what a character already says.',
  { query: { type: "string", description: 'part of a name or editor id, e.g. "camilla"' }, limit: { type: "integer", description: "default 30" } }, [],
  async (a) => {
    const limit = Math.min(200, a.limit || 30);
    const r = await D.characters(a.query || "", limit);
    const basic = (c) => ({ id: c.id, name: c.name, female: c.female, race: c.race });
    const indexedRow = (c) => ({ ...basic(c), editor_id: c.edid || undefined, unique: c.unique,
      from: c.by && c.by !== c.plugin ? `${c.plugin}, changed by ${c.by}` : c.plugin });
    const out = r.list.map((c) => c.edid === undefined ? basic(c) : indexedRow(c));
    const seen = new Set(out.map((c) => String(c.id).toLowerCase()));
    const x = await indexed(a.query || "", limit);
    for (const c of x.list) {
      if (seen.has(c.id.toLowerCase()) || out.length >= limit) continue;
      seen.add(c.id.toLowerCase());
      out.push(indexedRow(c));
    }
    const note = "an id names the base NPC record; the player is \"player\"" + (out.length ? "" : '. Nothing matched: try part of the name ("camilla"), or the editor id');
    return { text: j({ source: [...new Set([r.source, x.source].filter(Boolean))].join("; then "), characters: out, note }, null, 1) };
  });

tool("find_places", "Find locations (LCTN) of the load order by name, read offline from the plugins: their ids for a quest start's when.where.places (\"<plugin>|<6 hex>\"), or to see where a character lives. Names match loosely.\n" +
  'Example: {"query": "jorrvaskr"} -> Jorrvaskr, Skyrim.esm|01F877. Kinds of place ("inn", "home", "city"...) need no id: guide {"topic": "quests"}.',
  { query: { type: "string", description: 'part of a name or editor id, e.g. "jorrvaskr", "sleeping giant"' }, limit: { type: "integer", description: "default 30" } }, ["query"],
  async (a) => {
    const r = await D.gameIndex("place", { query: String(a.query || ""), limit: Math.min(200, a.limit || 30) });
    const list = (r.list || []).map((p) => ({ id: p.id, name: p.name, editor_id: p.edid || undefined }));
    return { text: j({ source: r.source, places: list, note: list.length ? 'a start at that place: add_start "when": {"where": {"places": ["<id>"]}}' : "nothing matched: try another part of the name" }, null, 1) };
  });

tool("find_quests", "Find quests (QUST) of the load order by name, read offline from the plugins: the id, the stages with their journal text, and the objectives. Use it to hook a start into a vanilla or mod quest (add_start \"when\": {\"quests\": {\"<id>\": \">=100\"}}) or to see what happened in it.\n" +
  'Example: {"query": "golden claw"} -> The Golden Claw, Skyrim.esm|039645. {"id": "Skyrim.esm|039645"} gives one quest with every stage.',
  { query: { type: "string", description: 'part of the name or editor id, e.g. "golden claw"' }, id: { type: "string", description: 'one quest by id ("Skyrim.esm|039645"): every stage in full' }, limit: { type: "integer", description: "default 10" } }, [],
  async (a) => {
    const ex = { query: "golden claw" };
    if (!a.query && !a.id) throw new UserError('give "query" (part of the name) or "id"', '{"query": "golden claw"}', ex);
    const r = await D.gameIndex("quest", { query: String(a.id || a.query), limit: a.id ? 1 : Math.min(50, a.limit || 10) });
    let list = r.list || [];
    if (a.id) list = list.filter((q) => q.id.toLowerCase() === String(a.id).trim().toLowerCase());
    const full = !!a.id || list.length === 1;
    const out = list.map((q) => ({ id: q.id, name: q.name, editor_id: q.edid || undefined, from: q.by && q.by !== q.plugin ? `${q.plugin}, changed by ${q.by}` : q.plugin,
      stages: q.stages.filter((s) => full || s.journal.length).map((s) => (s.journal.length ? { stage: s.stage, journal: full ? s.journal.join(" / ") : short(s.journal[0], 140) } : { stage: s.stage })),
      objectives: q.objectives.length ? q.objectives.map((o) => `${o.index}: ${o.text}`) : undefined }));
    const note = !out.length ? "nothing matched: try another part of the name, or the editor id"
      : full ? 'a start after a stage: add_start "when": {"quests": {"<id>": ">=<stage>"}}; find_dialogue {"quest": "<id>"} has its lines'
      : 'only stages with journal text are listed; "id" gives one quest with every stage';
    return { text: j({ source: r.source, quests: out, note }, null, 1) };
  });

tool("find_dialogue", "What a character (or a quest) already says in the load order, read offline from the plugins' dialogue: each line, the player's prompt, its quest and stage. Read it before writing lines for an existing character or extending a mod, so the voice, the names and the events match.\n" +
  'Example: {"npc": "Camilla Valerius"}; {"quest": "Skyrim.esm|039645"}; {"npc": "Aela", "query": "hunt", "first": "AmorousAdventures.esp"} (the lines of the mod you extend first).',
  { npc: { type: "string", description: "a character's name or id (who says it)" }, quest: { type: "string", description: 'a quest id ("<plugin>|<6 hex>", from find_quests)' },
    query: { type: "string", description: "words the lines contain" }, first: { type: "string", description: 'a plugin whose lines come first: the mod you extend ("AmorousAdventures.esp")' }, limit: { type: "integer", description: "default 40" } }, [],
  async (a) => {
    const ex = { npc: "Camilla Valerius" };
    if (!a.npc && !a.quest && !a.query) throw new UserError('give "npc", "quest" or "query"', '{"npc": "Camilla Valerius"}', ex);
    let npc = "", who = "";
    if (a.npc) { const c = await character(String(a.npc).trim(), ex); npc = c.id; who = c.name || c.id; }
    const r = await D.gameIndex("dialogue", { npc, quest: a.quest ? String(a.quest).trim() : "", query: a.query ? String(a.query) : "", first: a.first ? String(a.first).trim() : "", limit: Math.min(200, a.limit || 40) });
    const lines = (r.lines || []).map((l) => ({ text: l.text, prompt: l.prompt || undefined, quest: l.quest || undefined, stage: l.stages ? l.stages.map((x) => `${x.op} ${x.value}`).join(", ") : undefined, topic: l.topic || l.topicEdid || undefined, plugin: l.plugin }));
    const more = (r.total || 0) - lines.length;
    return { text: j({ source: r.source, speaker: who ? `${who} (${npc})` : undefined, total: r.total || 0, lines, note: more > 0 ? `${more} more: narrow it with "query" or "quest", or raise "limit"` : lines.length ? undefined : "no lines found" }, null, 1) };
  });

tool("list_actor_types", "OStim's actor types for creature pairings (from the installed \"actor properties\" files): use them as pairing slot types, e.g. [{\"sex\": \"F\"}, {\"type\": \"wolf\"}]. \"npc\" is a human.\nExample: {}",
  {}, [],
  async () => { await D.scenes(); const t = D.actorTypes(); return { text: j(Object.keys(t).sort().map((k) => ({ type: k, words: D.CheckCore().typeName(k, t) }))) }; });

return {};
});
