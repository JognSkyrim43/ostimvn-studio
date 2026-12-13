/* Studio state, events and server calls (docs/archive/2026-12-04-studio-plan.md, "Store"). Plain script, no build step. */
(function () {
  "use strict";
  const handlers = {};
  const changedFiles = new Set();
  let savedJson = {};   // file -> its JSON as loaded or last saved: what undo compares against to know what is dirty
  // the pack's quests (quests.json, docs/quests.md), edited in Quest mode: their own dirty flag, and their JSON as
  // loaded or last saved (undo snapshots hold the quests too)
  let questDirty = false, savedQuests = "null";
  // the pack's files as the server last gave them ({ file: hash }), so the disk watcher (watch) sees outside changes
  let saving = 0, queue = Promise.resolve(), lastConflicts = [];
  const normalized = new WeakSet();
  const npcIndex = new Map(), npcLookups = new Map();
  const placeNames = new Map(), placeLookups = new Map();
  const S = window.Store = {
    state: { packs: [], pack: null, scriptId: "", beatId: "", lang: "en", mode: "home", dirty: false, scenes: {}, actorTypes: [], typeSpelling: {} },
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit(ev, data) { (handlers[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(ev, e); } }); },

    scripts() {
      const out = {}, p = S.state.pack;
      if (p) for (const f of Object.keys(p.files)) Object.assign(out, p.files[f]);
      return out;
    },
    // Legacy translations use the last saved English (or other main language), even before an autosave runs.
    translationMeta() {
      const p = S.state.pack;
      return p && TranslateCore.baseline(p.meta, Object.assign({}, ...Object.values(savedJson).map((f) => JSON.parse(f))));
    },
    outdatedTranslations() {
      const scripts = S.scripts(), meta = S.translationMeta();
      const main = TranslateCore.mainOf(meta);
      return TranslateCore.languages(scripts, main).flatMap((lang) => {
        const counts = new Map();
        for (const entry of TranslateCore.entries(scripts, { main, lang, meta })) {
          if (entry.status === "outdated") counts.set(entry.scriptId, (counts.get(entry.scriptId) || 0) + 1);
        }
        return [...counts].map(([scriptId, count]) => ({ scriptId, lang, count }));
      });
    },
    script() { return S.scripts()[S.state.scriptId] || null; },
    // the file that holds a script. When two files of the pack have the same id, the later one wins (as in scripts()
    // and in game), so that is the one edits go to; duplicates() lists them for the checks.
    fileOf(id) {
      const p = S.state.pack; if (!p) return "";
      return Object.keys(p.files).filter((f) => p.files[f][id]).pop() || "";
    },
    duplicates() {
      const p = S.state.pack, out = {}; if (!p) return out;
      for (const f of Object.keys(p.files)) for (const id of Object.keys(p.files[f])) (out[id] = out[id] || []).push(f);
      for (const id of Object.keys(out)) if (out[id].length < 2) delete out[id];
      return out;
    },
    /** files of the open pack that don't load: { file: error }. They are not in pack.files and are never written. */
    broken() { return (S.state.pack && S.state.pack.errors) || {}; },
    /** a file new scripts can go into: `prefer` if it loads, else the first file that loads, else a new file name */
    writableFile(prefer) {
      const p = S.state.pack; if (!p) return "";
      if (prefer && p.files[prefer]) return prefer;
      const f = Object.keys(p.files)[0];
      if (f) return f;
      let name = "scripts.json", n = 2;
      while (S.broken()[name]) name = "scripts-" + n++ + ".json";
      p.files[name] = {};
      return name;
    },
    changed(id) {
      const f = S.fileOf(id); if (f) changedFiles.add(f);
      S.state.dirty = changedFiles.size > 0 || questDirty;
      S.emit("change", { scriptId: id });
    },
    /** the pack's files and quests as JSON text (an undo snapshot) */
    snapshot() { const p = S.state.pack; return p ? JSON.stringify({ files: p.files, quests: p.quests || null }) : "{}"; },
    /** puts a snapshot back (undo / redo): the files (and quests) that differ from the saved ones are dirty again */
    restoreFiles(json) {
      const p = S.state.pack; if (!p) return;
      const snap = JSON.parse(json);
      p.files = snap.files || {};
      const q = JSON.stringify(snap.quests || null);
      if (q !== JSON.stringify(p.quests || null)) p.quests = snap.quests || null;
      questDirty = JSON.stringify(p.quests || null) !== savedQuests;
      changedFiles.clear();
      for (const f of Object.keys(p.files)) if (savedJson[f] !== JSON.stringify(p.files[f])) changedFiles.add(f);
      S.state.dirty = changedFiles.size > 0 || questDirty;
      S.emit("change", { restore: true });
    },
    /** label: what the change was, for the undo history ("AI: added the beat 'talk'") */
    changedFile(f, label) { if (f) changedFiles.add(f); S.state.dirty = changedFiles.size > 0 || questDirty; S.emit("change", { file: f, label }); },
    /** the open pack's files with unsaved changes */
    unsavedFiles() { return [...changedFiles].concat(questDirty ? ["quests.json"] : []); },
    removeScript(id) {
      const f = S.fileOf(id); if (!f) return false;
      delete S.state.pack.files[f][id]; S.changedFile(f);
      if (S.state.scriptId === id) S.select(Object.keys(S.scripts())[0] || "");
      return true;
    },
    select(scriptId, beatId) {
      if (scriptId !== S.state.scriptId) {
        S.state.scriptId = scriptId; S.state.beatId = "";
        S.emit("script", scriptId);
        const sc = S.scripts()[scriptId];
        if (beatId == null && sc && sc.start) beatId = sc.start;
      }
      if (beatId != null && beatId !== S.state.beatId) { S.state.beatId = beatId; S.emit("beat", beatId); }
    },
    /** the open pack's quests.json model, or null when it has none (quests() with make: an empty one is made) */
    quests(make) {
      const p = S.state.pack; if (!p) return null;
      if (!p.quests && make && window.QuestCore) {
        const id = String((p.meta && p.meta.id) || String(p.dir).split("/").pop());
        const base = QuestCore.camel(id.replace(/[^A-Za-z0-9_-]+/g, "-")).replace(/[^A-Za-z0-9]/g, "") || "MyQuests";
        p.quests = QuestCore.empty(`OSVQ_${base}`.slice(0, 50) + ".esp");
      }
      if (!p.quests) return null;
      // normalized once: Quest mode's editors hold on to this object, so later calls must return the same one
      if (!normalized.has(p.quests)) { p.quests = QuestCore.normalize(p.quests); normalized.add(p.quests); }
      return p.quests;
    },
    /** quests.json doesn't load: Quest mode shows it read-only and never writes it */
    questsBroken() { return S.broken()["quests.json"] || ""; },
    questsChanged(what) { questDirty = true; S.state.dirty = true; S.emit("quests", what || {}); },
    questsDirty: () => questDirty,
    setMode(m) { if (m === S.state.mode) return; S.state.mode = m; S.emit("mode", m); },
    setLang(l) { if (l === S.state.lang) return; S.state.lang = l; S.emit("lang", l); },
    play(scriptId, beatId) { S.select(scriptId || S.state.scriptId, beatId); S.setMode("play"); S.emit("play", { scriptId: S.state.scriptId, beatId: beatId || "" }); },

    async api(path, body) {
      const init = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
      // Let a save already in flight finish when the page reloads or closes.
      if ((path === "/api/studio/save" || S.leaving) && init.body && new TextEncoder().encode(init.body).length < 60000) init.keepalive = true;
      const r = await fetch(path, init);
      const text = await r.text();
      let data; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
      if (!r.ok) { const e = new Error((data && (data.detail || data.error)) || r.status + " " + r.statusText); e.status = r.status; e.data = data; throw e; }
      return data;
    },
    async findNpcs(query, limit = 40) {
      const data = await S.api("/api/studio/gamedata?" + new URLSearchParams({ kind: "npc", q: query, limit }));
      for (const npc of data.list) if (npc.id) npcIndex.set(npc.id.toLowerCase(), npc);
      return data;
    },
    npc(id) {
      if (typeof id !== "string") return null;
      const key = id.toLowerCase();
      const actor = Object.values(S.quests(false)?.npcs || {}).find((n) => typeof n?.id === "string" && n.id.toLowerCase() === key);
      const indexed = npcIndex.get(key);
      return indexed && actor ? { ...indexed, ...actor } : indexed || actor || null;
    },
    missingNpc: (id) => npcIndex.get(id.toLowerCase()) === null,
    async loadCastNpcs(stories, actors = []) {
      const ids = stories.flatMap((s) => Object.values(s?.cast || {})).concat(actors)
        .map((c) => c?.id).filter((id) => typeof id === "string" && window.CheckCore.CHAR_ID.test(id));
      const results = await Promise.allSettled([...new Set(ids.map((id) => id.toLowerCase()))].map((id) => {
        if (npcIndex.has(id)) return false;
        if (!npcLookups.has(id)) {
          const lookup = S.findNpcs(id, 1).then((data) => {
            if (npcIndex.get(id)) return true;
            const missing = !/^Demo data/i.test(data.source);
            npcIndex.set(id, missing ? null : undefined);
            return missing;
          }).finally(() => npcLookups.delete(id));
          npcLookups.set(id, lookup);
        }
        return npcLookups.get(id);
      }));
      return results.some((r) => r.status === "fulfilled" && r.value);
    },
    async findPlaces(query, limit = 30) {
      const data = await S.api("/api/studio/gamedata?" + new URLSearchParams({ kind: "place", q: query, limit }));
      for (const p of data.list) placeNames.set(p.id.toLowerCase(), p.name || p.edid || p.id);
      return data.list;
    },
    placeName(id) { return placeNames.get(String(id).toLowerCase()) || QuestCore.placeWords(id); },
    async resolvePlaceName(id) {
      id = String(id);
      if (!QuestCore.CHAR.test(id)) return S.placeName(id);
      const key = id.toLowerCase();
      if (!placeNames.has(key)) {
        if (!placeLookups.has(key)) {
          placeLookups.set(key, S.findPlaces(id, 1).catch(() => {}).finally(() => placeLookups.delete(key)));
        }
        await placeLookups.get(key);
      }
      return S.placeName(id);
    },
    // asked when a file changed on disk since it was loaded: resolve true to overwrite it (an in-page window, js/build/util.js)
    confirmOverwrite: async (file, detail) => window.BuildUtil ? BuildUtil.confirmBox("File changed on disk", `${detail}. Overwrite it with the Studio's version? Keep the file on disk to reload the pack and see it.`, "Overwrite", "Keep the file on disk") : false,
    /** the OStim actor types for version slots: GET /api/actor-types (the enabled mods' "actor properties" files), plus
        the slot types in the scene list. state.actorTypes: [spelling], state.typeSpelling: { lower: spelling } */
    async loadActorTypes() {
      let list = [];
      try { list = await S.api("/api/actor-types"); } catch (e) { if (e.data?.snapshot) throw e; console.warn("no actor type list:", e.message); }
      const sp = {};
      for (const t of Array.isArray(list) ? list : []) if (typeof t === "string" && t) sp[t.toLowerCase()] = sp[t.toLowerCase()] || t;
      for (const sc of Object.values(S.state.scenes)) for (const a of (sc && sc.actors) || []) if (a && typeof a.type === "string" && a.type) sp[a.type.toLowerCase()] = sp[a.type.toLowerCase()] || a.type;
      sp.npc = "npc";
      S.state.typeSpelling = sp;
      S.state.actorTypes = Object.keys(sp).filter((k) => k !== "npc").sort();
      S.emit("actorTypes", S.state.actorTypes);
      return S.state.actorTypes;
    },
    /** the desktop app's facts (GET /api/app/info: folders, MO2), or null without the app's server */
    app: null,
    async loadApp() { try { S.app = await S.api("/api/app/info"); } catch (e) { S.app = null; } return S.app; },
    async snapshotContext() {
      if (S.app) return null;
      try { return await S.api("/api/studio/snapshot"); }
      catch (e) { if (e.status !== 404) throw e; return null; }
    },
    async loadPacks() { S.state.packs = await S.api("/api/studio/packs"); S.emit("packs", S.state.packs); return S.state.packs; },
    async loadPack(dir) {
      S.state.pack = await S.api("/api/studio/pack?dir=" + encodeURIComponent(dir));
      changedFiles.clear(); questDirty = false; S.state.dirty = false;
      lastConflicts = [];
      savedJson = {}; for (const f of Object.keys(S.state.pack.files)) savedJson[f] = JSON.stringify(S.state.pack.files[f]);
      if (S.state.pack.quests && window.QuestCore) S.quests(false);
      savedQuests = JSON.stringify(S.state.pack.quests || null);
      const first = Object.keys(S.scripts())[0] || "";
      S.state.scriptId = ""; S.state.beatId = "";
      S.emit("pack", S.state.pack);
      if (first) S.select(first);
      return S.state.pack;
    },
    /** writes every file with unsaved changes. opts.auto (js/autosave.js): a file changed on disk that doesn't merge
        is not overwritten and nobody is asked; it is reported in "disk" { conflicts } instead. Saves run one at a time. */
    save(opts) {
      const run = async () => { saving++; try { return await saveAll(opts || {}); } finally { saving--; } };
      const next = queue.then(run, run);
      queue = next.catch(() => {});
      return next;
    },
    isSaving: () => saving > 0,
    /** the pack's files on disk changed by something else (a text editor, tools/studio-mcp): files nobody edited here
        are taken over (one undo step), and files with unsaved changes here are named in "disk" { conflicts } */
    async watch() {
      const p = S.state.pack;
      if (!p || saving || S.watching === false) return;
      let now;
      try { now = await S.api("/api/studio/pack?dir=" + encodeURIComponent(p.dir)); } catch (e) { return; }
      if (S.state.pack !== p || saving) return;
      const stamps = p.stamps || (p.stamps = {}), names = new Set(Object.keys(now.stamps || {}).concat(Object.keys(stamps)));
      const taken = [], conflicts = [];
      for (const f of names) {
        const a = stamps[f] && stamps[f].hash, b = now.stamps && now.stamps[f] && now.stamps[f].hash;
        if (a === b) continue;
        const mine = f === "quests.json" ? questDirty : f === "pack.json" ? false : changedFiles.has(f);
        if (mine) {
          if (mergeDisk(p, f, now)) taken.push(f); else conflicts.push(f);
          continue;
        }
        if (f === "pack.json") p.meta = now.meta;
        else if (f === "quests.json") { p.quests = now.quests || null; if (p.quests) S.quests(false); savedQuests = JSON.stringify(p.quests || null); }
        else {
          if (now.files[f]) { p.files[f] = now.files[f]; savedJson[f] = JSON.stringify(now.files[f]); }
          else { delete p.files[f]; delete savedJson[f]; }
          p.errors = p.errors || {};
          if (now.errors && now.errors[f]) p.errors[f] = now.errors[f]; else delete p.errors[f];
        }
        if (now.stamps && now.stamps[f]) stamps[f] = now.stamps[f]; else delete stamps[f];
        taken.push(f);
      }
      if (taken.length) {
        S.state.dirty = changedFiles.size > 0 || questDirty;
        loaded(taken);
      }
      lastConflicts = conflicts;
      S.emit("disk", { taken, conflicts });
    },
    /** takes the disk's version of a file that has unsaved changes here (the changes in it are dropped) */
    async takeDisk(f) {
      const p = S.state.pack; if (!p) return;
      if (f === "quests.json") questDirty = false; else changedFiles.delete(f);
      if (p.stamps) p.stamps[f] = { hash: "\u0000" };
      await S.watch();
    },
    /** the files with changes both here and on disk that don't merge (from the last watch or save) */
    conflicts: () => lastConflicts.slice(),
  };
  /** files taken or merged from disk. The views hold the objects they draw: "reload" (js/autosave.js) draws them again
      from the new ones, or typing would go into objects that are no longer in the pack. */
  function loaded(files) {
    S.emit("reload", { files });
    S.emit("change", { disk: files, label: "Changed on disk: " + files.join(", ") });
  }
  /** f changed on disk (now: the pack as the server has it) while it has unsaved changes here: both sides go into one
      (js/merge.js). -> true when merged (the file's base is now the disk's version), false when they conflict */
  function mergeDisk(p, f, now) {
    if (!window.StudioMerge || f === "pack.json") return false;
    const q = f === "quests.json";
    let theirs = q ? now.quests : now.files && now.files[f];
    if (!theirs || (now.errors && now.errors[f])) return false;
    if (q && window.QuestCore) theirs = QuestCore.normalize(JSON.parse(JSON.stringify(theirs)));
    const base = JSON.parse(q ? savedQuests : savedJson[f] || "{}") || {};
    const r = StudioMerge.merge(base, q ? p.quests : p.files[f], theirs);
    if (r.conflicts.length) return false;
    const disk = JSON.stringify(theirs);
    if (q) { p.quests = r.value; S.quests(false); savedQuests = disk; questDirty = JSON.stringify(p.quests) !== disk; }
    else { p.files[f] = r.value; savedJson[f] = disk; if (JSON.stringify(r.value) === disk) changedFiles.delete(f); }
    p.stamps = p.stamps || {};
    if (now.stamps && now.stamps[f]) p.stamps[f] = now.stamps[f]; else delete p.stamps[f];
    return true;
  }
  /** one file to the server with the hash it was based on. On "changed on disk": merge with the disk's version and
      try again; when they conflict, ask (a save by hand) or leave it (autosave). -> { r: the reply or { file,
      skipped }, sent: the JSON written } */
  async function put(p, f, content, auto) {
    p.stamps = p.stamps || {};
    for (let round = 0; ; round++) {
      const body = { dir: p.dir, file: f, content: JSON.parse(JSON.stringify(content())), base: p.stamps[f] ? p.stamps[f].hash : null };
      try { return { r: await S.api("/api/studio/save", body), sent: JSON.stringify(body.content) }; }
      catch (e) {
        if (!(e.status === 409 && e.data && e.data.error === "changed")) throw e;
        if (round === 0) {
          let now = null;
          try { now = await S.api("/api/studio/pack?dir=" + encodeURIComponent(p.dir)); } catch (e2) { /* asked below */ }
          if (now && S.state.pack === p && mergeDisk(p, f, now)) { S.state.dirty = changedFiles.size > 0 || questDirty; loaded([f]); continue; }
        }
        if (auto) return { r: { file: f, skipped: true, conflict: true } };
        if (!(await S.confirmOverwrite(f, e.message))) return { r: { file: f, skipped: true } };
        body.force = true;
        return { r: await S.api("/api/studio/save", body), sent: JSON.stringify(body.content) };
      }
    }
  }
  async function saveAll(opts) {
      const p = S.state.pack; if (!p) return [];
      const results = [], conflicts = [];
      p.stamps = p.stamps || {};
    if (changedFiles.size && !S.broken()["pack.json"]) {
      const original = p.meta;
      let meta = S.translationMeta();
      // the API the stories need: 3 for a watch story, 5 for a seat, focus or swap (CheckCore.storyApi)
      const need = Math.max(0, ...Object.values(S.scripts()).map((story) => window.CheckCore.storyApi(story)));
      if (need && !(meta?.api >= need)) meta = { ...meta, api: need };
      if (meta !== original) {
        // Keep the old source on disk before replacing it in a story file.
        const { r } = await put(p, "pack.json", () => meta, opts.auto);
        if (r.skipped) {
          if (r.conflict) {
            lastConflicts = ["pack.json"];
            S.emit("disk", { taken: [], conflicts: lastConflicts });
          }
          return [r];
        }
        p.stamps["pack.json"] = r.stamp;
        if (p.meta === original) p.meta = meta;
      }
    }
      for (const f of [...changedFiles]) {
        if (S.broken()[f] || !p.files[f]) { changedFiles.delete(f); continue; }
        const { r, sent } = await put(p, f, () => p.files[f], opts.auto);
        results.push(r);
        if (r.skipped) { if (r.conflict) conflicts.push(f); continue; }
        p.stamps[f] = r.stamp; savedJson[f] = sent;
        // typing that came in while the file was on its way stays unsaved
        if (p.files[f] && JSON.stringify(p.files[f]) === sent) changedFiles.delete(f);
      }
      // Save quests.json and the minimum API needed by its quest effects.
      if (questDirty && p.quests && !S.questsBroken()) {
        const { r, sent } = await put(p, "quests.json", () => p.quests, opts.auto);
        results.push(r);
        if (r.conflict) conflicts.push("quests.json");
        if (!r.skipped) {
          p.stamps["quests.json"] = r.stamp;
          savedQuests = sent; questDirty = JSON.stringify(p.quests || null) !== sent;
          const meta = p.meta || {};
          const api = window.QuestCore.summonBases(p.quests).length ? 4 : 2;
          if (!(Number.isInteger(meta.api) && meta.api >= api) && !S.broken()["pack.json"]) {
            const m2 = Object.assign({}, meta, { api });
            const r2 = await S.saveJson("pack.json", m2);
            results.push(r2);
            if (!r2.skipped) p.meta = m2;
          }
        }
      }
      S.state.dirty = changedFiles.size > 0 || questDirty;
      if (conflicts.length || lastConflicts.length) {
        lastConflicts = conflicts;
        S.emit("disk", { taken: [], conflicts });
      }
      S.emit("saved", results);
      return results;
  }
  Object.assign(S, {
    /** one pack file written whole (quests.json, pack.json), with the changed-on-disk question. -> the save reply, or { file, skipped } */
    async saveJson(f, content) {
      const p = S.state.pack;
      p.stamps = p.stamps || {};
      const body = { dir: p.dir, file: f, content: JSON.parse(JSON.stringify(content)), base: p.stamps[f] ? p.stamps[f].hash : null };
      let r;
      try { r = await S.api("/api/studio/save", body); }
      catch (e) {
        if (!(e.status === 409 && e.data && e.data.error === "changed")) throw e;
        if (!(await S.confirmOverwrite(f, e.message))) return { file: f, skipped: true };
        r = await S.api("/api/studio/save", Object.assign(body, { force: true }));
      }
      p.stamps[f] = r.stamp;
      return r;
    },
    /** what each scene shows (js/scene-desc.js): OStimNet's descriptions, intents and positions (the local copy
        data/local/, made by tools/ostimnet-data.js and not in git, then the installed OStimNet's from GET /api/ostimnet over it) and OStim Navigator's auto-description for
        the rest. Sets id, intent, positions, desc (built when first asked for) on each scene; S.state.sceneNotes */
    async describeScenes(scenes) {
      const SD = window.OsvSceneDesc;
      if (!SD) return;
      const get = (p) => S.api(p).catch((e) => { if (e.data?.snapshot) throw e; console.warn("no " + p + ":", e.message); return null; });
      // data/local/ is optional (git-ignored): a 404 just means no local copy
      const opt = (p) => S.api(p).catch((e) => { if (e.data?.snapshot) throw e; return null; });
      const [bundled, installed, actions, tables] = await Promise.all([opt("data/local/ostimnet-scenes.json"), get("/api/ostimnet"), get("data/ostim-actions.json"), opt("data/local/scene-tables.json")]);
      const N = SD.notes(bundled, installed, actions, tables);
      for (const [id, s] of Object.entries(scenes)) { s.id = id; if (typeof s.anim0 !== "string") s.anim0 = ""; else s.anim0 = s.anim0.toLowerCase(); }
      SD.annotate(Object.values(scenes), N);
      S.state.sceneNotes = N;
    },
    async loadScenes() {
      const snapshot = await S.snapshotContext();
      S.state.snapshot = snapshot;
      const scenes = {};
      let animations = {};
      try {
        const idx = await S.api("/anim/index.json");
        animations = idx.scenes || {};
      } catch (e) {
        if (e.status !== 404) console.warn("Could not read 3D previews. Check the game source and scan in Settings.", e.message);
      }
      try {
        for (const s of await S.api("/api/scenes")) {
          const anim = animations[s.id];
          const preview = (anim?.speeds || []).some((sp) => (sp.clips || []).some(Boolean));
          const name = typeof s.name === "string" && s.name.startsWith("$") && anim?.name ? anim.name : s.name;
          scenes[s.id] = Object.assign({}, s, { name, preview });
        }
      } catch (e) { if (e.data?.snapshot) throw e; console.warn("Could not read the scene list. Check the game source and scan in Settings.", e.message); }
      S.state.sceneAssets = await S.api("../../data/scene-assets.json").catch((e) => {
        // generated per machine, never shipped: without it the checker skips the prop and furniture warnings
        console.warn("no scene asset index (scene-assets.json in the installed OStim VN mod or the core checkout): prop and furniture warnings are off.", e.message);
        return null;
      });
      await S.describeScenes(scenes);
      S.state.scenes = scenes; S.emit("scenes", scenes);
      return scenes;
    },
  });
})();
