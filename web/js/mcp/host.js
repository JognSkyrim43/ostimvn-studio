/* The Studio page as the host of the MCP tools (js/mcp/tools.js, the same code as tools/studio-mcp): the scenes come
   from the Studio's scene list, and the open pack is the one in memory, so an AI's edit is an unsaved change like
   yours (Save keeps it) and lands in undo. Other packs are read and written through the server, as the Studio's own
   Save does. window.OsvMcpHost(Store) -> D, plus D.touched() (what the last call changed in memory). */
(function () {
  "use strict";
  window.OsvMcpHost = function makeHost(Store) {
    class UserError extends Error {
      /** an error the caller can fix: what is wrong, how to fix it, and a corrected call when there is one */
      constructor(message, fix, example) { super(message); this.fix = fix; this.example = example; }
    }
    const SC = window.OsvMcpScenes;
    const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
    const open = () => Store.state.pack;
    const isOpen = (dir) => !!open() && open().dir === dir;
    const packsRoot = () => (Store.app && Store.app.packs) || "out/studio";
    const modsRoot = () => (Store.app && Store.app.mods) || "out/studio-mods";
    const base = (dir) => String(dir).split("/").pop();
    let touched = null;
    const touch = (what) => { touched = touched || { scripts: new Set(), quests: false, files: new Set() }; what(touched); };

    // ---------------------------------------------------------------- scenes
    let sceneCache = null, sceneFor = null;
    async function scenes() {
      if (sceneFor === Store.state.scenes && sceneCache) return sceneCache;
      const recs = [], baseIds = new Set();
      for (const [id, s] of Object.entries(Store.state.scenes || {})) {
        if (!s) continue;
        const r = Store.state.snapshot ? { ...s } : SC.record(id, s, s.pack || "", s.pack || "");
        r.preview = !!s.preview;
        recs.push(r);
        if (Store.state.snapshot ? s.base : /^OStim Standalone$/i.test(s.pack || "")) baseIds.add(id);
      }
      sceneFor = Store.state.scenes;
      const source = Store.state.snapshot?.source || ("the Studio's scene list" + (recs.some((r) => r.actions.length) ? "" : " (no actions or tags)"));
      sceneCache = SC.index(recs, baseIds, source, Store.state.sceneAssets);
      // descriptions, intents, positions (js/scene-desc.js; the notes Store.describeScenes loaded)
      if (window.OsvSceneDesc && Store.state.sceneNotes) { sceneCache.notes = Store.state.sceneNotes; window.OsvSceneDesc.annotate(sceneCache.list, sceneCache.notes); }
      return sceneCache;
    }

    // ---------------------------------------------------------------- packs
    async function packList() { return (await Store.api("/api/studio/packs")) || []; }
    const remote = {};   // dir -> the server's answer (for packs that are not open)
    async function fetchPack(dir) {
      try { remote[dir] = await Store.api("/api/studio/pack?dir=" + encodeURIComponent(dir)); }
      catch (e) { throw new UserError(`no pack '${dir}'`, "list_packs shows the packs"); }
      return remote[dir];
    }
    function shape(dir, src, live) {
      const files = {}, scripts = {}, owner = {};
      for (const [f, data] of Object.entries(src.files || {})) {
        files[f] = { text: null, data };
        for (const [id, s] of Object.entries(data || {})) { scripts[id] = s; owner[id] = f; }
      }
      const meta = src.meta || {};
      return { dir, rel: dir, id: String(meta.id || base(dir)), meta, files, broken: Object.assign({}, src.errors || {}), scripts, owner, live };
    }

    const D = {
      UserError,
      SnapshotError: UserError,
      ROOT: "",
      CheckCore: () => window.CheckCore,
      ScriptText: () => window.ScriptText,
      TranslateCore: () => window.TranslateCore,
      /** pack.json written whole (the main language, the translation record) */
      async saveMeta(dir, meta) {
        if (!(await D.writable(dir))) throw new UserError(`the pack '${dir}' is read-only (an example)`, "make a copy first");
        if (isOpen(dir)) {
          const p = open(), was = window.TranslateCore ? TranslateCore.mainOf(p.meta) : "en";
          let r;
          try { r = await Store.saveJson("pack.json", meta); }
          catch (e) { throw new UserError(`could not write ${dir}/pack.json: ${e.message}`, "try again"); }
          if (r && r.skipped) throw new UserError(`${dir}/pack.json changed on disk`, "repeat the call");
          p.meta = JSON.parse(JSON.stringify(meta));
          const now = window.TranslateCore ? TranslateCore.mainOf(p.meta) : "en";
          if (now !== was && window.TranslateUI) TranslateUI.setMain(now);
          Store.emit("change", { meta: true });
          return;
        }
        const src = remote[dir] || (await fetchPack(dir));
        const stamp = src.stamps && src.stamps["pack.json"];
        try { await Store.api("/api/studio/save", { dir, file: "pack.json", content: meta, base: stamp ? stamp.hash : null }); }
        catch (e) { throw new UserError(e.status === 409 ? `${dir}/pack.json changed on disk while this edit ran` : `could not write ${dir}/pack.json: ${e.message}`, "repeat the call"); }
        delete remote[dir];
        touched = touched || { scripts: new Set(), quests: false, files: new Set() };
        touched.disk = dir;
      },
      Effects: () => window.OsvEffects,
      /** would_play sets its own game state; the Play toolbar's stays as it is */
      WouldPlay() {
        const W = window.WouldPlay;
        let game = null;
        return { set game(g) { game = g; }, get game() { return game || W.game; },
          check(o) { const keep = W.game; if (game) W.game = game; try { return W.check(o); } finally { W.game = keep; } },
          requirementsPass(...a) { const keep = W.game; if (game) W.game = game; try { return W.requirementsPass(...a); } finally { W.game = keep; } } };
      },
      scenes,
      SceneDesc: window.OsvSceneDesc,
      sceneOf: SC.sceneOf,
      checkOptions: (S) => SC.checkOptions(S, window.CheckCore),
      notInstalled: SC.notInstalled,
      actorTypes: () => Object.assign({ npc: "npc" }, Store.state.typeSpelling || {}),
      /** the load order's characters ("npc"), places, quests or dialogue, read offline by the server (its plugins) */
      async gameIndex(kind, a) {
        a = a || {};
        const qs = new URLSearchParams({ kind, q: a.query || "", limit: String(a.limit || 30) });
        for (const k of ["npc", "quest", "first"]) if (a[k]) qs.set(k, a[k]);
        try { return await Store.api("/api/studio/gamedata?" + qs); }
        catch (e) { throw new UserError(e.message); }
      },
      relOf: (dir) => dir,
      newPackDir: (p) => (p.includes("/") ? p : packsRoot() + "/" + p),
      async listPacks() { return (await packList()).map((p) => p.dir); },
      async findPack(arg) {
        if (typeof arg !== "string" || !arg.trim()) return null;
        const a = arg.trim().replace(/\\/g, "/").replace(/\/+$/, "");
        const list = await packList();
        if (a.includes("/")) { const hit = list.find((p) => p.dir === a); return hit ? hit.dir : null; }
        const hit = list.find((p) => base(p.dir) === a || p.id === a);
        return hit ? hit.dir : null;
      },
      async writable(dir) {
        if (isOpen(dir)) return open().editable !== false;
        const hit = (await packList()).find((p) => p.dir === dir);
        return !!hit && hit.editable !== false;
      },
      async loadPack(dir) {
        if (isOpen(dir)) {
          const p = open(), out = shape(dir, { files: p.files, meta: Store.translationMeta(), errors: p.errors }, true);
          out.owner = {}; for (const id of Object.keys(out.scripts)) out.owner[id] = Store.fileOf(id);
          return out;
        }
        return shape(dir, await fetchPack(dir), false);
      },
      async createPack(dir, name, author) {
        const root = packsRoot() + "/";
        if (!dir.startsWith(root) || dir.slice(root.length).includes("/"))
          throw new UserError(`can't make a pack at '${dir}': new packs go into ${root}<name>`, `use a plain id like "my-story" (made in ${root}my-story)`);
        const id = dir.slice(root.length);
        if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new UserError(`'${id}' is not a pack name`, 'use lower-case letters, digits, . _ - (e.g. "my-stories")');
        let made;
        try { made = (await Store.api("/api/studio/new", { dir: id, name: String(name || id).slice(0, 120), author: author || "" })).dir; }
        catch (e) { if (e.status === 409 && (await packList()).some((p) => p.dir === dir)) return dir; throw new UserError(`could not make the pack: ${e.message}`, "pick another pack name"); }
        await Store.loadPacks();
        // the AI works where you can see it: the new mod opens, unless yours has unsaved changes
        if (!Store.state.dirty && window.OsvMcpBridge) await OsvMcpBridge.openPack(made, "made");
        return made;
      },
      async savePack(pack, changed, newFile) {
        if (!(await D.writable(pack.dir))) throw new UserError(`the pack '${pack.rel}' is read-only (an example)`, "make a copy first: the Studio's home page, Start from an example; or ask the user to copy it");
        const byFile = {};
        for (const [id, v] of Object.entries(changed)) {
          const f = pack.owner[id] || newFile;
          if (!f) throw new UserError(`no file for the new script '${id}'`, "give a file name (\"file\": \"my-story.json\")");
          if (!/^.+\.json$/u.test(f) || /[\\/:<>"|?*\p{Cc}]/u.test(f) ||
              /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(f) || /^(?:pack|quests)\.json$/i.test(f))
            throw new UserError(`'${f}' is not a pack file name`, 'use a file name like "my-story.json"');
          if (pack.broken[f]) throw new UserError(`${f} does not load (${pack.broken[f]}), so it is never written`, "fix the file by hand, or write the story into another file (\"file\": \"new.json\")");
          (byFile[f] = byFile[f] || {})[id] = v;
        }
        const written = [];
        if (pack.live && isOpen(pack.dir)) {
          const p = open();
          for (const [f, ch] of Object.entries(byFile)) {
            const data = p.files[f] || (p.files[f] = {});
            for (const [id, v] of Object.entries(ch)) { if (v === null) delete data[id]; else data[id] = v; touch((t) => t.scripts.add(id)); }
            touch((t) => t.files.add(f));
            written.push(f);
          }
          return written;
        }
        const src = remote[pack.dir] || (await fetchPack(pack.dir));
        let meta = D.TranslateCore().baseline(src.meta, pack.scripts);
        // the API the written stories need (3 for a watch story, 5 for a seat, focus or swap), as Store.save sets it
        const need = Math.max(0, ...Object.values(byFile).flatMap((ch) => Object.values(ch)).map((v) => window.CheckCore.storyApi(v)));
        if (need && !(meta?.api >= need)) meta = { ...meta, api: need };
        if (Object.keys(byFile).length && meta !== src.meta && !pack.broken["pack.json"]) await D.saveMeta(pack.dir, meta);
        for (const [f, ch] of Object.entries(byFile)) {
          const data = Object.assign({}, (src.files || {})[f] || {});
          for (const [id, v] of Object.entries(ch)) { if (v === null) delete data[id]; else data[id] = v; }
          const stamp = src.stamps && src.stamps[f];
          try { await Store.api("/api/studio/save", { dir: pack.dir, file: f, content: data, base: stamp ? stamp.hash : null }); }
          catch (e) {
            if (e.status === 409) throw new UserError(`${pack.rel}/${f} changed on disk while this edit ran`, "repeat the call: it reads the file again");
            throw new UserError(`could not write ${pack.rel}/${f}: ${e.message}`, "try again");
          }
          written.push(f);
        }
        delete remote[pack.dir];
        touched = touched || { scripts: new Set(), quests: false, files: new Set() };
        touched.disk = pack.dir;
        return written;
      },
      async hasQuests(dir) { return isOpen(dir) ? !!open().quests : !!(await fetchPack(dir)).quests; },
      async packMeta(dir) {
        if (!isOpen(dir)) return (await fetchPack(dir)).meta || {};
        // Store.save updates the API with changed quests. Reflect that version during the edit.
        const meta = Object.assign({}, open().meta || {});
        const api = window.QuestCore.summonBases(open().quests).length ? 4 : 2;
        if (Store.questsDirty() && !(meta.api >= api)) meta.api = api;
        return meta;
      },
      async loadQuests(dir) {
        if (isOpen(dir)) {
          const broken = Store.questsBroken();
          if (broken) throw new UserError(`${dir}/quests.json does not load: ${broken}`, "fix it in a text editor (the tools never overwrite a file that doesn't load)");
          const m = Store.quests(false);
          return m ? JSON.parse(JSON.stringify(m)) : null;
        }
        const src = await fetchPack(dir);
        if (src.errors && src.errors["quests.json"]) throw new UserError(`${dir}/quests.json does not load: ${src.errors["quests.json"]}`, "fix it in a text editor (the tools never overwrite a file that doesn't load)");
        return src.quests || null;
      },
      async saveQuests(dir, model) {
        if (isOpen(dir)) {
          open().quests = JSON.parse(JSON.stringify(model));
          Store.quests(false);
          touch((t) => { t.quests = true; });
          return;
        }
        const src = remote[dir] || (await fetchPack(dir));
        const put = async (f, content) => {
          const stamp = src.stamps && src.stamps[f];
          try { await Store.api("/api/studio/save", { dir, file: f, content, base: stamp ? stamp.hash : null }); }
          catch (e) { throw new UserError(e.status === 409 ? `${dir}/${f} changed on disk while this edit ran` : `could not write ${dir}/${f}: ${e.message}`, "repeat the call"); }
        };
        await put("quests.json", model);
        const meta = src.meta || { id: base(dir), name: base(dir) };
        const api = window.QuestCore.summonBases(model).length ? 4 : 2;
        if (!(Number.isInteger(meta.api) && meta.api >= api)) await put("pack.json", Object.assign({}, meta, { api }));
        delete remote[dir];
        touched = touched || { scripts: new Set(), quests: false, files: new Set() };
        touched.disk = dir;
      },
      modRoot: (dir, pack) => modsRoot() + "/" + pack.id,
      async publishQuestExport(dir, pack, files, model) {
        await D.saveQuests(dir, model);
        if (isOpen(dir)) {
          Store.questsChanged({ structural: true, label: "Quest export assigned plugin IDs" });
          if (touched) touched.quests = false;
          const results = await Store.save({ auto: true });
          if (results.some((r) => r.skipped)) throw new UserError("a pack file changed on disk during export", "reload the mod and export again");
        }
        const saved = await fetchPack(dir);
        if (JSON.stringify(saved.quests) !== JSON.stringify(model)) {
          throw new UserError("the saved quests changed during export", "reload the mod and export again");
        }
        const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
        const questFiles = files.map((f) => ({ path: f.path, base64: b64(f.bytes) }));
        try { await Store.api("/api/studio/export", { dir, name: pack.id, questFiles, questStamp: saved.stamps["quests.json"].hash }); }
        catch (e) { throw new UserError(`could not export ${pack.rel}: ${e.message}`, "try again"); }
      },
      /** what the last call changed: { scripts: Set, quests, files: Set, disk? } or null; reading it clears it */
      touched() { const t = touched; touched = null; return t; },
      isObj,
    };
    return D;
  };
})();
