/* What a mod needs besides OStim VN (pack.json "requires", docs/reference.md section 2) and whether this load order has
   it, from what the Studio already scans: the installed scenes (their ids and packs), the actor types those scenes
   use, and the plugins when the scan lists them. Shared by the Studio (window.Requirements: the home page's examples,
   the quest editor's creature actors, the story checker) and node (tools/test-examples.js).

   requires: [{ name: "OCreatures", link: "https://...", detect: { plugin: "OCreatures.esp", type: "atronachflame",
                scene: "OCr" }, for: "the creature scenes" }]
   detect: any one that is found counts (a plugin in the scan, an actor type of the installed scenes, an installed scene
   id starting with the prefix). The same words everywhere: "Needs OCreatures (not detected)". */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../../vendor/ostimvn-core/overlay/js/stand-ins.js"));
  else root.Requirements = factory(root.OsvStandIns);
})(typeof self !== "undefined" ? self : this, function (StandIns) {
  "use strict";
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const OCREATURES = "OCreatures";
  const OCREATURES_LINK = "https://www.loverslab.com/files/file/49059-ocreatures/";

  /** the pack.json list, cleaned: [{ name, link, detect, for }] */
  function list(pack) {
    const r = pack && Array.isArray(pack.requires) ? pack.requires : [];
    return r.filter((x) => isObj(x) && typeof x.name === "string" && x.name);
  }
  /** what was scanned: { scenes: {id: scene}, types: [lower-case actor types], plugins: [lower-case names] | null } */
  function scanOf(state) {
    state = state || {};
    const scenes = isObj(state.scenes) ? state.scenes : {};
    const types = new Set((state.actorTypes || []).map((t) => String(t).toLowerCase()));
    for (const s of Object.values(scenes)) for (const a of (s && s.actors) || []) if (a && typeof a.type === "string" && a.type) types.add(a.type.toLowerCase());
    types.delete("npc");
    const plugins = Array.isArray(state.plugins) ? state.plugins.map((p) => String(p).toLowerCase()) : null;
    return { scenes, types, plugins, any: Object.keys(scenes).length > 0 || types.size > 0 || !!plugins };
  }
  /** true (found), false (looked, not found), null (nothing was scanned) */
  function detected(state, req) {
    const s = scanOf(state), d = isObj(req && req.detect) ? req.detect : {};
    if (!s.any) return null;
    const plugins = [].concat(d.plugin || []), types = [].concat(d.type || []), scenes = [].concat(d.scene || []);
    if (s.plugins && plugins.some((p) => s.plugins.includes(String(p).toLowerCase()))) return true;
    if (types.some((t) => s.types.has(String(t).toLowerCase()))) return true;
    const ids = Object.keys(s.scenes);
    if (scenes.some((p) => ids.some((id) => id.toLowerCase().startsWith(String(p).toLowerCase())))) return true;
    return false;
  }
  /** "Needs OCreatures (not detected)", "Needs OCreatures (installed)", "Needs OCreatures" (no scan); an optional one
      (a fallback plays without it): "Uses Open Animations RE if installed (not detected)" */
  function label(state, req) {
    const d = detected(state, req);
    return (req.optional ? `Uses ${req.name} if installed` : `Needs ${req.name}`) + (d === true ? " (installed)" : d === false ? " (not detected)" : "");
  }
  /** on a creature actor or a creature version: the words when no installed scene has its actor type */
  function creatureNote(state, type) {
    type = String(type || "").toLowerCase();
    if (!type || type === "npc" || type === "human") return "";
    const s = scanOf(state);
    return s.types.has(type) ? "" : `${OCREATURES} not detected: creature stories won't play`;
  }
  /** Check individual scenes even when another scene or plugin from the same pack is installed. */
  function sceneWarnings(scripts, pack, state) {
    const out = [];
    const ids = new Set(Object.keys(state.scenes || {}).map((id) => id.toLowerCase()));
    if (!ids.size) return out;
    for (const [id, sc] of Object.entries(scripts || {})) {
      if (!isObj(sc)) continue;
      const missing = StandIns.missing(sc, pack, (scene) => ids.has(scene.toLowerCase()));
      if (!missing.length) continue;
      const names = [...new Set(missing.map((b) => b.source))].join(", ");
      const detail = missing.map((b) => `'${b.scene}' → ${b.fallback ? `'${b.fallback}'` : "keeps the current scene"}`).join("; ");
      out.push({ level: "warn", where: `script '${id}'`, msg: `unavailable animations from ${names} in this scene list. ${detail}.`, scriptId: id, beatId: "" });
    }
    return out;
  }
  return { OCREATURES, OCREATURES_LINK, list, detected, label, creatureNote, sceneWarnings };
});
