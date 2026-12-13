// The scene index the MCP tools search (find_scenes, scene_info, the checks), shared by the Node server (scene files
// on disk, tools/studio-mcp/data.js) and the Studio page (its scene list, js/mcp/host.js).
//   record(id, sceneJson, pack, mod) -> a scene record; index(records, baseIds, source) -> S
//   sceneOf(S, id), checkOptions(S, CheckCore), notInstalled(S, scripts)
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OsvMcpScenes = factory();
})(typeof self !== "undefined" ? self : this, function () {
"use strict";

function slotOf(a) {
  const o = { intendedSex: a.intendedSex };
  if (typeof a.type === "string" && a.type) o.type = a.type.toLowerCase();
  if (a.dominant === true || (a.tags || []).some((t) => typeof t === "string" && t.toLowerCase() === "dominant")) o.dominant = true;
  // OStim's actor requirements of the slot (check-core's sceneSlots: req)
  if (Array.isArray(a.requirements) && a.requirements.length) o.requirements = a.requirements.filter((r) => typeof r === "string").map((r) => r.toLowerCase());
  return o;
}
/** a scene record from an OStim scene file's JSON (or a scene list entry in the same shape) */
function record(id, j, pack, mod) {
  const acts = (j.actors || []).filter((a) => a && typeof a === "object");
  const strs = (l) => (l || []).filter((t) => typeof t === "string").map((t) => t.toLowerCase());
  return {
    id, pack, mod, name: typeof j.name === "string" && j.name ? j.name : id,
    actors: acts.map(slotOf),
    navigations: (j.navigations || []).map((n) => (typeof n === "string" ? n : n && n.destination)).filter((n) => typeof n === "string" && n),
    destination: typeof j.destination === "string" && j.destination ? j.destination : null,
    furniture: typeof j.furniture === "string" && j.furniture ? j.furniture : null,
    length: j.length || 0, speeds: Array.isArray(j.speeds) ? j.speeds.length : j.speeds || 0,
    actions: (j.actions || []).filter((a) => a && typeof a.type === "string").map((a) => Object.assign({ type: a.type.toLowerCase(), actor: a.actor, target: a.target }, Number.isInteger(a.performer) ? { performer: a.performer } : {})),
    tags: strs(j.tags),
    noRandomSelection: j.noRandomSelection === true,
    actorTags: Array.isArray(j.actorTags) ? j.actorTags.map(strs) : acts.map((a) => strs(a.tags)),
    // the first speed's animation (a scene without an OStimNet description takes the one of the scene it shares it with)
    anim0: typeof j.anim0 === "string" ? j.anim0.toLowerCase() : Array.isArray(j.speeds) && j.speeds[0] && typeof j.speeds[0].animation === "string" ? j.speeds[0].animation.toLowerCase() : "",
    preview: false,
    noActions: !Array.isArray(j.actions),   // the source had no actions (an animation export, a scene list without them)
  };
}
/** the index over a list of records (the first of an id, in any case, wins): { list, byLower, base, incoming, checkMap, source, ids } */
function index(records, base, source, assets) {
  const byLower = new Map();
  for (const r of records) if (!byLower.has(r.id.toLowerCase())) byLower.set(r.id.toLowerCase(), r);
  const list = [...byLower.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const incoming = new Map();
  for (const s of list) for (const n of s.navigations) { const k = n.toLowerCase(); if (!incoming.has(k)) incoming.set(k, []); incoming.get(k).push(s.id); }
  // the map check-core takes: { id: { actors, destination, furniture, tags, actorTags, navigations, actions } } (actions: their types;
  // none when the scene list had none: then the checker's story hints leave the scene alone)
  const checkMap = {};
  for (const s of list) checkMap[s.id] = { actors: s.actors, destination: s.destination, furniture: s.furniture, tags: s.tags, actorTags: s.actorTags, noRandomSelection: s.noRandomSelection,
    navigations: s.navigations, speeds: s.speeds || undefined, actions: s.noActions ? undefined : s.actions.map((a) => a.type) };
  return { list, byLower, base: base || new Set(), incoming, checkMap, source, assets, ids: list.map((s) => s.id) };
}
const sceneOf = (S, id) => (typeof id === "string" ? S.byLower.get(id.toLowerCase()) || null : null);
/** check-core's scene options for these scenes, shared by the MCP's check and tools/check-scripts.js (the same answers):
    isBase (base OStim's ids in any letter case, as OStim looks them up; no base folder: the prefix "OStim"), typo (an
    "OStim..." id that no installed scene has: the closest base ids) and the scene data */
function checkOptions(S, cc) {
  const baseLower = new Set([...S.base].map((x) => x.toLowerCase()));
  const isBase = (id) => (S.base.size ? baseLower.has(String(id).toLowerCase()) : /^OStim/i.test(id));
  return {
    isBase,
    typo: (id) => (S.base.size && /^OStim/i.test(id) && !isBase(id) && !sceneOf(S, id) ? cc.nearest(id, S.base, 3) : null),
    scenes: S.checkMap, sceneAssets: S.assets,
  };
}
/** warnings only a load order can give: a beat whose scene and fallbacks are none of them installed here. [] when no
    scenes were found (nothing to compare with) */
function notInstalled(S, scripts) {
  const items = [], isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
  if (!S.list.length) return items;
  for (const [id, s] of Object.entries(scripts || {})) {
    if (!isObj(s) || !isObj(s.beats)) continue;
    for (const [bid, b] of Object.entries(s.beats)) {
      if (!isObj(b)) continue;
      const ids = [b.scene].concat(b.fallback == null ? [] : [].concat(b.fallback)).filter((x) => typeof x === "string" && x);
      if (ids.length && !ids.some((x) => sceneOf(S, x)))
        items.push({ level: "warn", where: `script '${id}' beat '${bid}'`, msg: `scene '${b.scene}' is not installed in this load order` + (b.fallback ? " (nor its fallback)" : "") + `. This beat keeps the current scene.`, scriptId: id, beatId: bid, source: "mcp" });
    }
  }
  return items;
}

return { slotOf, record, index, sceneOf, checkOptions, notInstalled };
});
