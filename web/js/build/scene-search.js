// Scene picker ranking and compatible base OStim stand-ins.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../check-core"), require("../scene-desc"));
  else root.BuildSceneSearch = factory(root.CheckCore, root.OsvSceneDesc);
})(typeof self !== "undefined" ? self : this, function (CheckCore, SceneDesc) {
  "use strict";

  const words = (text) => String(text || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const furniture = (scene) => String(scene.furniture || "none").toLowerCase();
  const intentIs = (scene, mood) => (scene.intent || "").split(",").some((x) => x.trim() === mood || (mood === "dom" && x.trim() === "femdom"));

  // Groups use OStim action IDs and aliases, including action tags on older scenes.
  const GROUPS = {
    vaginal: ["Vaginal", /^vaginal(?:sex|tailsex)$/],
    oral: ["Oral", /blowjob|fellatio|deepthroat|vulvaleating|vulvallicking|cunnilingus|lickingvagina|anallicking|anilingus|rimjob|penilelicking|lickingpenis|testicularlicking|lickingtesticles/],
    hands: ["Hands", /^handjob$|fingering|fisting|malemasturbation|femalemasturbation|fingerinmouthmasturbation|groping|vulvalrubbing|rubbingclitoris/],
    anal: ["Anal", /^(?:analsex|analtailsex)$/],
    contact: ["Body contact", /^tribbing$|grinding|footjob|boobjob|thighjob|buttjob|tailjob|breastslapping|lickingnipple|suckingnipple/],
    toys: ["Toys", /toying/],
  };
  const LABELS = { affection: "Affection", ...Object.fromEntries(Object.entries(GROUPS).map(([id, [label]]) => [id, label])) };

  function catalog(scenes, notes, isBase) {
    const table = notes?.actions || {};
    const aliases = new Map();
    for (const [type, [names]] of Object.entries(table)) for (const name of [type, ...names]) aliases.set(name, type);
    const canonical = (word) => aliases.get(word) || word;
    const typesOf = (type) => [type, ...(table[type]?.[0] || [])];
    const sexualActions = new Set(SceneDesc.SEXUAL_ACTIONS.map(canonical));
    const activities = {
      hug: ["hugging"],
      kiss: [...new Set(["kissing", ...Object.keys(table).filter((t) => t.includes("kissing"))])],
      cuddle: ["cuddling"],
    };
    const entries = Object.entries(scenes).map(([id, scene]) => {
      const slots = CheckCore.sceneSlots(scene);
      const name = words(scene.name), idWords = words(id);
      const actions = new Set((scene.actions || []).map((a) => canonical(a.type || a)));
      const tags = new Set([...(scene.tags || []), ...(scene.actorTags || []).flat()]);
      const sexual = [...actions, ...tags].some((a) => sexualActions.has(canonical(a)) || table[canonical(a)]?.[1].includes("sexual")) ||
        tags.has("sexual") || tags.has("intercourse");
      const has = (type) => actions.has(type) || typesOf(type).some((t) => tags.has(t));
      const named = new Set(Object.entries(activities).filter(([, types]) => types.some((type) =>
        typesOf(type).some((t) => name.includes(t) || idWords.includes(t)))).map(([k]) => k));
      const kinds = new Set([...named, ...Object.keys(activities).filter((k) => activities[k].some(has))]);
      if (sexual) kinds.add("sex");
      const groups = new Set();
      if (!sexual && kinds.size) groups.add("affection");
      const terms = [...actions, ...[...tags].map(canonical)];
      for (const [id, [, matches]] of Object.entries(GROUPS)) if (terms.some((word) => matches.test(word))) groups.add(id);
      return { id, scene, slots, base: isBase(id), name, idWords, actions, tags, sexual, kinds, groups, named,
        allHuman: slots.length > 0 && slots.every((s) => s.type === "npc") };
    });
    const activityCounts = Object.entries(LABELS).map(([id, label]) => ({
      id, label, count: entries.filter((r) => r.groups.has(id)).length,
    }));
    const affectionate = (id) => id === "affection" || Object.hasOwn(activities, id);
    const creatureWords = new Set(entries.flatMap((r) => r.slots.filter((s) => s.type !== "npc").flatMap((s) => words(s.type))));
    function relevance(row, query, terms) {
      if (!query) return 0;
      if (row.id.toLowerCase() === query) return 6;
      if ((row.scene.name || "").toLowerCase() === query) return 5;
      if (!terms.length) return 0;
      const action = (t) => row.actions.has(canonical(t)) || row.tags.has(t);
      const named = (t) => row.name.some((w) => canonical(w) === canonical(t));
      const identified = (t) => row.idWords.some((w) => canonical(w) === canonical(t));
      const other = (t) => notes ? SceneDesc.matches(row.scene, notes, t)
        : [row.id, row.scene.name, row.scene.pack].some((s) => String(s || "").toLowerCase().includes(t));
      if (terms.every(named)) return 5;
      if (terms.every((t) => action(t) || named(t) || identified(t))) return 4;
      if (terms.every((t) => action(t) || named(t) || identified(t) || other(t))) return 2;
      return -1;
    }
    function search({ query = "", activity = "", count = 0, mix = "", layout, lead = "", mood = "", fit, place, transition, byReach }) {
      const q = query.trim().toLowerCase();
      const terms = words(q);
      const preferHumans = !terms.some((t) => creatureWords.has(t));
      const typedMix = /^[mf]{2,}$/.test(q) ? q.toUpperCase() : "";
      const gentle = affectionate(activity) || terms.some((t) => Object.values(activities).some((types) => types.includes(canonical(t))));
      const preferredCount = +count || layout?.length || mix.length || typedMix.length || 2;
      const rows = [];
      for (const row of entries) {
        if (count && row.slots.length !== +count || mix && !CheckCore.fitsAnyOrder(mix, row.slots) ||
            typedMix && !CheckCore.fitsAnyOrder(typedMix, row.slots)) continue;
        if (layout && (layout.length !== row.slots.length || !row.slots.every((slot, i) => CheckCore.actorFits(slot, layout[i])))) continue;
        if (lead.startsWith("=")) {
          if (row.slots.flatMap((slot, i) => slot.dom ? [i + 1] : []).join(",") !== lead.slice(1)) continue;
        } else if (lead && !row.slots.some((s, i) => s.dom && (String(i + 1) === lead || s.sex === lead))) continue;
        if (activity && (!(row.groups.has(activity) || row.kinds.has(activity)) || affectionate(activity) && row.sexual)) continue;
        if (mood && !intentIs(row.scene, mood)) continue;
        if (row.scene.destination && !transition?.(row.id) || fit && !fit(row.id) || place && !place(row.id)) continue;
        const score = typedMix ? 0 : relevance(row, q, terms);
        if (score >= 0) rows.push({ ...row, score });
      }
      return rows.sort((a, b) => (b.score === 6) - (a.score === 6) ||
        (preferHumans ? b.allHuman - a.allHuman : 0) ||
        (gentle || !q && !activity && !mood ? a.sexual - b.sexual : 0) ||
        b.score - a.score ||
        Number(b.allHuman && b.slots.length === preferredCount) - Number(a.allHuman && a.slots.length === preferredCount) ||
        (!q && !activity && !mood ? Number(b.kinds.size > 0) - Number(a.kinds.size > 0) : 0) ||
        (byReach ? byReach(a.id, b.id) : 0) || b.base - a.base ||
        (gentle ? a.name.length - b.name.length : 0) ||
        (a.scene.name || a.id).localeCompare(b.scene.name || b.id) || a.id.localeCompare(b.id));
    }
    return { entries, search, activityCounts };
  }

  // Keep each actor in their slot. A stand-in must take every actor the primary scene allows there,
  // accounting for a concrete story pairing when one is set.
  function compatible(primary, fallback, seated) {
    if (!primary || !fallback || fallback.destination || primary === fallback ||
        primary.id && primary.id.toLowerCase() === fallback.id?.toLowerCase()) return false;
    const source = CheckCore.sceneSlots(primary), target = CheckCore.sceneSlots(fallback);
    if (!source.length || source.length !== target.length) return false;
    return CheckCore.furnitureIs(furniture(primary), furniture(fallback)) && source.every((slot, i) => {
      const sex = slot.sex === "*" ? seated?.[i]?.sex || "*" : slot.sex;
      const next = target[i];
      return slot.type === next.type && (next.sex === "*" || sex === next.sex) && (next.req || []).every((req) => slot.req?.includes(req));
    });
  }

  function closestBase(rows, primary, seated, exclude) {
    if (!primary) return null;
    const overlap = (a, b) => [...a].filter((x) => b.has(x)).length;
    const positions = new Set(primary.scene.positions || []);
    return rows.filter((r) => r.base && !exclude.has(r.id.toLowerCase()) && compatible(primary.scene, r.scene, seated) &&
      (primary.sexual || !r.sexual)).map((r) => ({ r, named: overlap(r.kinds, primary.named), activity: overlap(r.kinds, primary.kinds),
        actions: overlap(r.actions, primary.actions), tags: overlap(r.tags, primary.tags),
        furniture: Number(furniture(r.scene) === furniture(primary.scene)),
        positions: (r.scene.positions || []).filter((p) => positions.has(p)).length,
        mood: Number(!!primary.scene.intent && r.scene.intent === primary.scene.intent),
        lead: Number(r.slots.every((s, i) => s.dom === primary.slots[i].dom)) }))
      .sort((a, b) => b.named - a.named || b.activity - a.activity || b.furniture - a.furniture || b.actions - a.actions || b.positions - a.positions ||
        b.tags - a.tags || b.mood - a.mood || b.lead - a.lead || a.r.name.length - b.r.name.length || a.r.id.localeCompare(b.r.id))[0]?.r || null;
  }

  return { catalog, compatible, closestBase };
});
