/* Build mode: the layout (script list and beat outline on the left, the script document or its map in the middle),
   the checks, and the script and beat operations. window.BuildMode.init(Store, el); BuildMode.refresh() redraws all. */
(function () {
  "use strict";
  const { h, clear, clone } = BuildUtil;

  window.BuildMode = {
    init(Store, root) {
      let view = "story", result = { items: [], errors: 0, warnings: 0 }, timer = 0;

      const listEl = h("div", { class: "bl-scripts" }), outEl = h("nav", { class: "bl-outline", "aria-label": "Scene steps" });
      const side = h("aside", { class: "bl-side" },
        h("div", { class: "bl-sidehead" }, h("h2", { text: "Stories" }), h("button", { class: "add", text: "+ New story", title: "A new story in this mod", onclick: () => newScript() })),
        listEl, outEl);
      const brokenEl = h("div", { class: "bl-broken", hidden: true, role: "alert" });
      const barEl = h("div", { class: "bl-bar" }), whoEl = h("div", { class: "bl-who" }), docEl = h("div", { class: "bl-doc", tabIndex: -1 }), mapEl = h("div", { class: "bl-map", hidden: true });
      const main = h("main", { class: "bl-main" }, brokenEl, barEl, whoEl, docEl, mapEl);
      root.append(h("div", { class: "bl" }, side, main));

      const ctx = {
        positionsChanged() { ctx.changed(); recheck(); },
        changed() { Store.changed(Store.state.scriptId); },
        structural(scrollId, focusKey) { ctx.changed(); doc.render(); recheck(); if (scrollId) { Store.select(Store.state.scriptId, scrollId); doc.scrollTo(scrollId, !focusKey); } if (focusKey) focus(focusKey); },
        rerenderBeat(bid, focusKey, caret) { doc.renderBeat(bid); recheck(); if (focusKey) focus(focusKey, caret); },
        refreshHead() { doc.renderHead(); recheckSoon(); },
        refreshStory() { doc.render(); recheck(); },
        focusKey: (k, caret) => focus(k, caret),
        selectBeat(bid) { if (Store.state.beatId !== bid) Store.select(Store.state.scriptId, bid); },
        titleChanged() { renderList(); },
        newBeat, addAfter, addAtEnd, renameBeat, deleteBeat, renameScript, renameRole, newScript, dupScript, delScript, chainTo, joinTo, swapTo,
        mainOf, members,
        editPairing() { versions.open("edit"); whoEl.scrollIntoView({ block: "nearest" }); },
        canAddActor() { return versions.canAddActor(); },
        addActor() { versions.addActor(); },
      };
      const versions = BuildVersions({ mainOf, members, freeId, scopedId, renameScript: (a, b) => renameScript(a, b), changed: (id) => Store.changed(id), rerender: () => { renderWho(); renderList(); doc.renderHead(); recheckSoon(); },
        refreshStory: ctx.refreshStory,
        probs: (id) => probsOf((i) => i.scriptId === id),
        insertAfterMembers(mainId, id, sc) {
          // in the main script's file, after the story's last member (file order is the order versions are tried in)
          const f = Store.fileOf(mainId), file = Store.state.pack.files[f], after = members(mainId).filter((m) => Store.fileOf(m) === f).pop();
          const ent = Object.entries(file); for (const [k] of ent) delete file[k];
          for (const [k, val] of ent) { file[k] = val; if (k === after) file[id] = sc; }
        } });
      const doc = BuildDoc(docEl, ctx);
      const map = BuildGraph(mapEl, { status: beatStatus, open: (id) => { setView("story"); Store.select(Store.state.scriptId, id); doc.scrollTo(id, true); } });

      function focus(key, caret) {
        const f = docEl.querySelector(`[data-key="${CSS.escape(key)}"]`);
        if (!f) return;
        f.focus({ preventScroll: false });
        if (caret && f.setSelectionRange) { const n = caret === "start" ? 0 : f.value.length; f.setSelectionRange(n, n); }
        f.scrollIntoView({ block: "nearest" });
      }

      // ---------------------------------------------------------------- checks
      function collectChecks(positionStory) {
        const checked = CheckCore.check(Store.scripts(), { positionStory, isBase: BuildUtil.isBase, scenes: Store.state.scenes, typo: BuildUtil.typo, mainOf: BuildUtil.mainLang,
          sceneAssets: Store.state.sceneAssets, openingScenes: true, requiresOf: () => Store.state.pack?.meta?.requires, npcOf: Store.npc });
        const quests = Store.quests(false);
        if (quests) for (const item of QuestCore.check(quests, { scripts: Store.scripts(), npcOf: Store.npc, actorTypes: Store.state.actorTypes, scenes: Store.state.scenes }).items) {
          if (!item.scriptId) continue;
          checked.items.push({ ...item, beatId: "" });
          checked.warnings++;
        }
        // an empty line or choice is work in progress, not a fault: a warning that says what to do (a new story starts with one)
        for (const i of checked.items) if (i.level === "error" && i.msg === "no text" && / (line|choice) \d+$/.test(i.where)) {
          i.level = "warn"; i.msg = / line \d+$/.test(i.where) ? "is empty: type what is said, or remove the line" : "is empty: type what the player picks";
          checked.errors--; checked.warnings++;
        }
        // Missing scene sources and the effective stand-ins appear in Check and the story header.
        if (window.Requirements && Store.state.pack) for (const w of Requirements.sceneWarnings(Store.scripts(), Store.state.pack.meta, Store.state)) { checked.items.push(w); checked.warnings++; }
        // the same id in two files of the pack: the later file wins (edits go there)
        for (const [id, files] of Object.entries(Store.duplicates())) {
          checked.items.push({ level: "warn", where: `script '${id}'`, msg: `is in ${files.join(" and ")}: the game takes the one in ${files[files.length - 1]}, and edits go there. Delete or rename the other one in a text editor.`, scriptId: id, beatId: "" });
          checked.warnings++;
        }
        for (const { scriptId, lang, count } of Store.outdatedTranslations()) {
          checked.items.push({ scriptId, beatId: "", level: "warn", where: `script '${scriptId}'`, translation: lang,
            msg: `${count} ${BuildUtil.langName(lang)} ${count === 1 ? "translation needs" : "translations need"} review. The original text changed.` });
          checked.warnings++;
        }
        return checked;
      }

      function recheck() {
        clearTimeout(timer);
        // scene ids the list doesn't have: ask the server once (base OStim's, or a likely typo); a recheck follows
        const ids = [];
        for (const sc of Object.values(Store.scripts())) for (const b of Object.values((sc && sc.beats) || {})) if (b) ids.push(b.scene, ...[].concat(b.fallback == null ? [] : b.fallback));
        BuildUtil.askScenes(ids);
        result = collectChecks(Store.state.scriptId);
        doc.positions(result.positionPaths);
        renderBroken(); renderList(); renderOutline(); renderBar(); if (!versions.isOpen()) renderWho(); doc.problems(result.items);
        if (view === "map") map.render();
      }
      function recheckSoon() { clearTimeout(timer); timer = setTimeout(recheck, 150); }
      function countsBy(key, filter) {
        const out = {};
        for (const i of result.items) {
          if (filter && !filter(i)) continue;
          const k = i[key]; if (!k) continue;
          const c = (out[k] = out[k] || { error: 0, warn: 0 }); c[i.level === "error" ? "error" : "warn"]++;
        }
        return out;
      }
      function beatStatus() { return countsBy("beatId", (i) => i.scriptId === Store.state.scriptId); }
      // the problems that match, as { error, warn, msgs } for BuildUtil.probIcon (a warning mark with them in its tooltip)
      function probsOf(filter) {
        const c = { error: 0, warn: 0, msgs: [] };
        for (const i of result.items) if (filter(i)) { c[i.level === "error" ? "error" : "warn"]++; c.msgs.push(BuildUtil.words(String(i.where).replace(/^script '[^']*'\s*/, "").replace(/^beat '[^']*'\s*/, "") + (i.where ? ": " : "") + i.msg)); }
        return c;
      }
      const countTag = (c) => BuildUtil.probIcon(c);

      // ---------------------------------------------------------------- broken files (they load as nothing and are never saved)
      function renderBroken() {
        clear(brokenEl);
        const b = Store.broken(), files = Object.keys(b);
        brokenEl.hidden = !files.length;
        if (!files.length) return;
        const many = files.length > 1;
        brokenEl.append(h("strong", { text: many ? `${files.length} files of this mod don't load` : `${files[0]} doesn't load` }),
          h("span", { text: many ? " and are read-only here: the Studio never writes them. Fix them in a text editor, then reload the pack."
            : " and is read-only here: the Studio never writes it. Fix it in a text editor, then reload the pack." }),
          h("ul", {}, files.map((f) => h("li", {}, h("code", { text: f }), ": " + b[f]))));
      }

      // ---------------------------------------------------------------- versions (docs/versions.md section 2)
      // a story is its main script and the scripts with versionOf = its id, in file order
      function mainOf(id) { const s = Store.scripts()[id]; return s && typeof s.versionOf === "string" && Store.scripts()[s.versionOf] ? s.versionOf : id; }
      function members(mainId) { const all = Store.scripts(); return [mainId].concat(Object.keys(all).filter((k) => all[k] && all[k].versionOf === mainId)); }
      function renderWho() { clear(whoEl); const st = versions.strip(); if (st) whoEl.append(st); whoEl.hidden = !st; }

      // ---------------------------------------------------------------- left: scripts
      function renderList() {
        clear(listEl);
        if (!Store.state.pack) { listEl.append(h("p", { class: "dim pad", text: "No mod open." })); return; }
        const scripts = Store.scripts();
        // versions are not listed on their own: they show as tabs of their story; their problems count on the story's row
        const ids = Object.keys(scripts).filter((id) => mainOf(id) === id);
        const cur = mainOf(Store.state.scriptId);
        const label = (id) => {
          const s = CheckCore.effective(scripts, scripts[id]);
          return BuildUtil.castLabel(s, id) || BuildUtil.pairingName(s.pairing);
        };
        ids.forEach((id) => {
          const ms = members(id), c = probsOf((i) => ms.includes(i.scriptId));
          listEl.append(h("button", { class: "it" + (id === cur ? " on" : ""), "aria-current": id === cur ? "true" : null, onclick: () => { versions.close(); Store.select(id); } },
            h("span", { class: "ti", text: BuildUtil.titleOf(scripts[id], Store.state.lang) || "Untitled story" }), countTag(c),
            h("span", { class: "id", text: ms.length > 1 ? `${ms.length} versions: ${ms.map(label).join(", ")}` : label(id) })));
        });
        if (!ids.length) listEl.append(h("p", { class: "dim pad", text: "No stories yet. Start one with + New story." }));
      }

      // ---------------------------------------------------------------- left: outline
      function renderOutline() {
        clear(outEl);
        const s = Store.script(); if (!s || !s.beats) return;
        const so = BuildUtil.storyOrder(s);
        outEl.append(h("h2", { text: "Scene steps", title: "A scene step is one moment of the story: a scene and the lines said in it" }));
        const row = (t, lost) => {
          const b = s.beats[t.id];
          const lbl = t.via && t.via.choice != null ? BuildUtil.textIn(t.via.text, Store.state.lang) || BuildUtil.textIn(t.via.text, BuildUtil.mainLang()) : "";
          const label = BuildUtil.beatLabel(s, t.id, so.order);
          if (t.ref) return h("button", { class: "ol ref", style: `--d:${t.depth}`, title: "Goes to " + label, onclick: () => go(t.id) },
            lbl ? h("span", { class: "via", text: lbl }) : null, h("span", { class: "nm", text: "goes to " + label }));
          return h("button", { class: "ol" + (t.id === Store.state.beatId ? " on" : "") + (lost ? " lost" : ""), style: `--d:${t.depth}`, "data-beat": t.id, onclick: () => go(t.id),
            title: b && b.scene ? BuildUtil.sceneName(b.scene) : "" },
            lbl ? h("span", { class: "via", text: lbl }) : null,
            h("span", { class: "nm", text: label }),
            b && Object.hasOwn(b, "positions") ? h("span", { class: "endm", text: "positions", title: "Positions set here" }) : null,
            b && b.end ? h("span", { class: "endm", title: "The story ends after this scene step", text: "story ends" }) : null,
            countTag(probsOf((i) => i.scriptId === Store.state.scriptId && i.beatId === t.id)));
        };
        so.tree.forEach((t) => outEl.append(row(t)));
        if (so.lost.length) { outEl.append(h("h3", { text: "Not reached" })); so.lost.forEach((id) => outEl.append(row({ id, depth: 0 }, true))); }
        const scriptProbs = result.items.filter((i) => i.scriptId === Store.state.scriptId && !i.beatId);
        if (scriptProbs.length) outEl.append(h("button", { class: "ol olset", title: "Problems in the story's settings: show them", onclick: () => { setView("story"); docEl.scrollTo({ top: 0 }); } },
          h("span", { class: "nm", text: "Story settings" }), countTag(probsOf((i) => i.scriptId === Store.state.scriptId && !i.beatId))));
      }
      function go(id) { setView("story"); Store.select(Store.state.scriptId, id); doc.scrollTo(id, false); }

      // ---------------------------------------------------------------- toolbar over the document
      function renderBar() {
        clear(barEl);
        const s = Store.script();
        if (!s) return;
        const seg = h("div", { class: "seg", role: "tablist" }, [["story", "Story"], ["map", "Map"]].map(([v, t]) =>
          h("button", { role: "tab", "aria-selected": String(view === v), class: view === v ? "on" : "", text: t, onclick: () => setView(v) })));
        barEl.append(seg);
        const mine = CheckCore.groupSceneAssets(result.items.filter((i) =>
          i.scriptId === Store.state.scriptId || i.assetClass === "body setup"));
        const e = mine.filter((i) => i.level === "error").length, w = mine.length - e;
        barEl.append(h("span", { class: "grow" }));
        const n = e + w;
        if (n) barEl.append(h("button", { class: "probs" + (e ? " e" : " w"), title: "Scroll to the first problem in this version",
          onclick: () => {
            setView("story");
            const f = docEl.querySelector(".prob.p-error") || docEl.querySelector(".prob.p-warn") || docEl.querySelector(".empty-lines");
            if (!f) return;
            f.tabIndex = -1;
            f.focus({ preventScroll: true });
            f.scrollIntoView({ block: "center" });
          } },
          BuildUtil.probIcon({ error: e, warn: w }), `Show ${n === 1 ? "the problem" : "the " + n + " problems"}`));
        else barEl.append(h("span", { class: "okmsg", text: "No problems found" }));
        barEl.append(h("button", { class: "primary big", text: "Play from the start", title: "Play this version in Play mode (unsaved edits included)", onclick: () => Store.play(Store.state.scriptId) }));
      }
      function setView(v) {
        if (v === view) return;
        view = v; docEl.hidden = v !== "story"; mapEl.hidden = v !== "map";
        if (v === "map") map.render(); else doc.growAll();
        renderBar();
      }

      // ---------------------------------------------------------------- scripts
      const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
      function storyPrefix() {
        const p = Store.state.pack;
        return StudioNames.storyPrefix(p.meta?.id || p.dir.split("/").pop()) + "-";
      }
      function scopedId(base) {
        const prefix = storyPrefix();
        return base.startsWith(prefix) ? base : prefix + base;
      }
      function freeId(base) {
        base = scopedId(base);
        const all = Store.scripts();
        if (!all[base]) return base;
        let n = 2;
        while (all[base + "-" + n]) n++;
        return base + "-" + n;
      }
      function putScript(id, sc) {
        const p = Store.state.pack; if (!p) return;
        const f = Store.writableFile(Store.fileOf(Store.state.scriptId));
        p.files[f][id] = sc;
        Store.changed(id); Store.select(id);
        all(); setTimeout(() => { const t = docEl.querySelector('[data-key="title"]'); if (t) { t.focus(); t.select(); } }, 0);
      }
      function newScript(trigger = "manual") {
        if (!Store.state.pack) return;
        versions.close();
        const id = freeId(storyPrefix() + "new-story");
        const title = StudioNames.unique("New story", Object.values(Store.scripts()).map((story) => BuildUtil.titleOf(story)));
        putScript(id, { title, trigger, start: "start", beats: { start: { say: [ReviewKey.assignId({ who: "partner", text: "" })], end: true } } });
        return id;
      }
      /** "Move them to a bed": a new story on that furniture with the same actors (CheckCore.chainStory), in this story's
          file, that the end beat leads on to; this story stays open. -> the new id, or "" */
      function chainTo(furniture) {
        const p = Store.state.pack, id = Store.state.scriptId, all = Store.scripts(), s = Store.script();
        if (!p || !s) return "";
        const main = s.versionOf != null ? s.versionOf : id;
        const slots = CheckCore.seatedSlots(all, s, Store.state.scenes);
        const scene = CheckCore.furnitureScene(Store.state.scenes, furniture, slots, BuildUtil.isBase);
        const nid = freeId(main + "-" + String(furniture).toLowerCase());
        const sc = CheckCore.chainStory(all, id, furniture, { scene: scene || undefined, say: [ReviewKey.assignId({ who: "narrator", text: "" })] });
        p.files[Store.writableFile(Store.fileOf(id))][nid] = sc;
        Store.changed(nid);
        renderList();
        return nid;
      }
      /** the watch story's cast for a story that follows it (a join or a swap): summoned roles get their actor's id,
          and the actors' slots. -> { watch, cast, actorSlots, title } */
      function watchCast(sid) {
        const all = Store.scripts(), watch = CheckCore.effective(all, all[sid]);
        const slots = CheckCore.pairingSlots(watch.pairing) || CheckCore.sceneSlots(CheckCore.firstScene(watch, Store.state.scenes)?.[1]);
        const cast = clone(watch.cast || {});
        const actorSlots = slots.length ? slots : CheckCore.castRoles(watch).map((role) =>
          BuildUtil.characterSlot(Store.npc(cast[role]?.id)) || { type: "npc", sex: "*" });
        for (const [role, binding] of Object.entries(cast)) {
          const bases = [...new Set(BuildUtil.questSummons(watch, sid).filter((x) => x.as === role).map((x) => x.base))];
          if (binding && bases.length === 1) {
            const npc = Store.npc(bases[0]);
            cast[role] = { ...binding, id: bases[0], ...(npc?.name ? { name: npc.name } : {}) };
          }
        }
        return { watch, cast, actorSlots, title: BuildUtil.titleOf(watch, BuildUtil.mainLang()) || "Untitled story" };
      }
      /** "Swap places · <role> takes the seat · Create another story…": a player story for the watch's actors with the
          player in <role>'s place (the pairing for a player of that role's sex; the checker asks for a version for the
          other sex), the same cast, and <role> on the seat (setup.seat.who). -> the new id */
      function swapTo(role) {
        const sid = Store.state.scriptId;
        const { watch, cast, actorSlots, title } = watchCast(sid);
        const id = freeId(mainOf(sid) + "-swap");
        const seat = CheckCore.seatOf(watch) || {};
        const sc = { title: title + " · Swap places", trigger: "quest", cast, start: "start",
          beats: { start: { say: [ReviewKey.assignId({ who: "narrator", text: "" })], end: true } } };
        const pairing = BuildUtil.authoredPairing(actorSlots);
        if (pairing != null) sc.pairing = pairing;
        sc.setup = { seat: { who: role, furniture: CheckCore.seatFurniture(seat) === "bench" ? "bench" : "chair" } };
        if (seat.scene != null) sc.setup.seat.scene = clone(seat.scene);
        if (watch.setup?.furniture != null) sc.setup.furniture = clone(watch.setup.furniture);
        Store.state.pack.files[Store.writableFile(Store.fileOf(sid))][id] = sc;
        Store.changed(id);
        renderList();
        return id;
      }
      function joinTo() {
        const sid = Store.state.scriptId;
        const { watch, cast, actorSlots, title } = watchCast(sid);
        const id = freeId(mainOf(sid) + "-join");
        const pairing = BuildUtil.authoredPairing([{ type: "npc", sex: "*" }, ...actorSlots]);
        const sc = { title: title + " · Join in", trigger: "quest", cast, pairing, start: "start",
          beats: { start: { say: [ReviewKey.assignId({ who: "narrator", text: "" })], end: true } } };
        if (watch.setup?.furniture != null) sc.setup = { furniture: clone(watch.setup.furniture) };
        Store.state.pack.files[Store.writableFile(Store.fileOf(sid))][id] = sc;
        Store.changed(id);
        renderList();
        return id;
      }

      function dupScript() {
        const src = Store.script(); if (!src) return;
        const c = clone(src);
        if (c.versionOf != null) { Object.assign(c, CheckCore.effective(Store.scripts(), src)); delete c.versionOf; }   // a copy of a version is a story of its own
        putScript(freeId(Store.state.scriptId + "-copy"), c);
      }
      async function delScript() {
        const id = Store.state.scriptId; if (!id) return;
        const isVersion = mainOf(id) !== id, vs = isVersion ? [] : members(id).slice(1);
        const what = isVersion ? `the ${BuildUtil.pairingName(CheckCore.effective(Store.scripts(), Store.script()).pairing)} version` : `the story '${BuildUtil.titleOf(Store.script(), Store.state.lang) || id}'`;
        const ok = await BuildUtil.confirmBox(`Delete ${what}?`,
          (vs.length ? `Its ${vs.length} other version${vs.length > 1 ? "s stay but lose" : " stays but loses"} the title, cast and settings they take from it. ` : "")
            + "Undo brings it back.", isVersion ? "Delete version" : "Delete story", "Keep it");
        if (!ok) return;
        const back = isVersion ? mainOf(id) : "";
        Store.removeScript(id); if (back) Store.select(back); if (!Store.state.scriptId) Store.emit("script", ""); all();
      }
      /** renames a script; returns "" or why it can't */
      function renameScript(from, to) {
        if (to === from) return "";
        if (!ID_RE.test(to)) return "Use lower-case letters, digits and dashes.";
        if (Store.scripts()[to]) return `A story or version '${to}' exists.`;
        const f = Store.fileOf(from), file = Store.state.pack.files[f], ent = Object.entries(file);
        for (const [k] of ent) delete file[k];
        for (const [k, v] of ent) file[k === from ? to : k] = v;
        const changed = new Set([f]);
        const remap = (obj, k) => {
          if (obj?.[k] !== from) return false;
          obj[k] = to;
          return true;
        };
        for (const [fn, data] of Object.entries(Store.state.pack.files)) for (const v of Object.values(data)) {
          for (const k of ["versionOf", "soloFallback"]) if (remap(v, k)) changed.add(fn);
          for (const b of Object.values(v?.beats || {}))
            for (const k of ["story", "fallback"]) if (remap(b?.then, k)) changed.add(fn);
        }
        let questsChanged = false;
        for (const q of Object.values(Store.quests(false)?.quests || {})) {
          if (!Array.isArray(q?.starts)) continue;
          for (const start of q.starts) {
            if (remap(start, "story")) questsChanged = true;
            if (Array.isArray(start?.stories) && start.stories.includes(from)) {
              start.stories = start.stories.map((id) => id === from ? to : id);
              questsChanged = true;
            }
          }
        }
        // History snapshots these synchronous notifications as one action.
        Store.state.scriptId = to;
        for (const fn of changed) Store.changedFile(fn);
        if (questsChanged) Store.questsChanged({ structural: true });
        Store.emit("script", to);
        return "";
      }

      function renameRole(from, to) {
        const all = Store.scripts(), ids = members(Store.state.scriptId), s = all[ids[0]];
        const before = s.setup;
        const inheritsPlacement = ["positions", "dominant"].some((k) => Array.isArray(before?.[k]) && before[k].includes(from));
        if (inheritsPlacement) for (const id of ids.slice(1)) {
          const version = all[id];
          if (version.cast !== undefined && version.setup === undefined) {
            version.setup = clone(before);
            Store.changed(id);
          }
        }
        for (const id of ids) {
          const story = all[id];
          if (story !== s && story.cast !== undefined) continue;
          const prior = story === s ? "" : JSON.stringify(story);
          BuildUtil.remapRole(story, from, to);
          if (story === s && from === "player") s.cast[to] = { ...s.cast[to], id: "player" };
          if (story === s || prior !== JSON.stringify(story)) Store.changed(id);
        }
        // a swap's target seats the leaver by the same role name: rename it there too (its own cast, lines and seat)
        const targets = new Set(ids.flatMap((id) => Object.values(all[id]?.beats || {}))
          .filter((b) => b?.then?.swap === to && typeof b.then.story === "string").map((b) => mainOf(b.then.story)));
        for (const main of targets) for (const id of members(main)) {
          const story = all[id];
          if (!story || CheckCore.seatRole(CheckCore.effective(all, story)) !== from || Object.hasOwn(story.cast || {}, to)) continue;
          BuildUtil.remapRole(story, from, to);
          Store.changed(id);
        }
        ctx.refreshStory();
      }

      // ---------------------------------------------------------------- beats
      function uniqueId(s, base) { let n = 1; while (s.beats[base + n]) n++; return base + n; }
      function newBeat() {
        const s = Store.script(), id = uniqueId(s, "beat");
        s.beats[id] = { say: [], end: true };
        return id;
      }
      function addAfter(after) {
        const s = Store.script(), b = s.beats[after]; if (!b) return "";
        const id = uniqueId(s, "beat"), nb = { say: [] };
        if (b.end) { delete b.end; b.next = id; nb.end = true; }
        else if (b.next != null) { nb.next = b.next; b.next = id; }
        else if (Array.isArray(b.choices)) { b.choices.push({ text: "", next: id }); nb.end = true; }
        else { b.next = id; nb.end = true; }
        // keep the key order of the file close to the story: insert after `after`
        const ent = Object.entries(s.beats); for (const [k] of ent) delete s.beats[k];
        for (const [k, v] of ent) { s.beats[k] = v; if (k === after) s.beats[id] = nb; }
        return id;
      }
      // "Add a scene step at the end": linked from the last beat (in story order) that ends the story, so the start reaches it
      function addAtEnd() {
        const s = Store.script(), so = BuildUtil.storyOrder(s), reached = so.order.filter((id) => !so.lost.includes(id));
        const last = reached.slice().reverse().find((id) => s.beats[id] && s.beats[id].end);
        return last ? addAfter(last) : newBeat();
      }
      /** renames a beat; returns "" or why it can't */
      function renameBeat(from, to) {
        const s = Store.script();
        if (!to) return "A scene step needs a name.";
        if (to === from) return "";
        if (!/^[\w-]+$/.test(to)) return "Use letters, digits, _ and - (no spaces).";
        if (s.beats[to]) return `A scene step '${to}' exists.`;
        const ent = Object.entries(s.beats); for (const [k] of ent) delete s.beats[k];
        for (const [k, v] of ent) s.beats[k === from ? to : k] = v;
        for (const b of Object.values(s.beats)) { if (b.next === from) b.next = to; if (Array.isArray(b.next)) for (const n of b.next) if (n && n.beat === from) n.beat = to; (Array.isArray(b.choices) ? b.choices : []).forEach((c) => { if (c && c.next === from) c.next = to; }); }
        if (s.start === from) s.start = to;
        if (Store.state.beatId === from) Store.state.beatId = to;
        ctx.structural(null, to + ":id");
        return "";
      }
      async function deleteBeat(id, anchor) {
        const s = Store.script();
        if (Object.keys(s.beats).length < 2) return;
        if (!(await BuildUtil.ask(anchor, { text: `Delete the scene step '${id}'?`, detail: "Direct links follow its next step when available. Routes and choices pointing here are removed.", danger: true, yes: "Delete scene step", no: "Keep it" }))) return;
        const gone = s.beats[id]; delete s.beats[id];
        for (const b of Object.values(s.beats)) {
          if (b.next === id) {
            if (CheckCore.nextTargets(gone.next).some((t) => t !== id && s.beats[t])) b.next = clone(gone.next);
            else { delete b.next; b.end = true; }
          }
          if (Array.isArray(b.next)) {
            b.next = b.next.filter((n) => !n || n.beat !== id);
            if (!b.next.length) { delete b.next; b.end = true; }
          }
          if (Array.isArray(b.choices)) {
            b.choices = b.choices.filter((c) => !c || c.next !== id);
            if (!b.choices.length) { delete b.choices; delete b.prompt; b.end = true; }
          }
        }
        if (s.start === id) s.start = Object.keys(s.beats)[0];
        Store.state.beatId = s.start; ctx.structural();
      }

      // ---------------------------------------------------------------- events
      function all() { renderList(); renderOutline(); renderBar(); renderWho(); doc.render(); if (view === "map") map.render(); recheck(); }
      async function loadNames() {
        const script = Store.script(), stories = Store.scripts();
        const effective = Object.values(stories).map((s) => CheckCore.effective(stories, s));
        const needed = effective.filter((s) => s?.requires?.follower != null);
        needed.push(CheckCore.effective(stories, script));
        if (!(await Store.loadCastNpcs(needed))) return;
        if (Store.script() === script && !versions.isOpen() && !docEl.contains(document.activeElement)) all();
        else recheckSoon();
      }
      BuildMode.refresh = all;
      BuildMode.collectChecks = collectChecks;
      BuildMode.openChecks = (id) => {
        Store.setMode("build");
        Store.select(id);
        recheck();
        barEl.querySelector(".probs")?.click();
      };
      BuildMode.newStory = newScript;
      BuildUtil.onAsked.push(recheckSoon);
      // undo / redo (js/build/history.js): after a restore, show the beat the change was made at
      BuildHistory.init(Store, { reveal(sid, bid, key) {
        if (view !== "story") setView("story");
        if (bid) doc.scrollTo(bid, false);
        if (key && docEl.querySelector(`[data-key="${CSS.escape(key)}"]`)) focus(key, "end");
      } });
      Store.on("actorTypes", () => { if (versions.isOpen()) renderWho(); });
      Store.on("pack", () => { versions.close(); view = "story"; docEl.hidden = false; mapEl.hidden = true; all(); docEl.scrollTop = 0; });
      Store.on("script", () => { all(); docEl.scrollTop = 0; loadNames(); });
      Store.on("beat", (id) => {
        docEl.querySelectorAll("section.beat.sel").forEach((x) => x.classList.remove("sel"));
        const sec = docEl.querySelector(`section.beat[data-beat="${CSS.escape(id || "")}"]`); if (sec) sec.classList.add("sel");
        outEl.querySelectorAll(".ol.on").forEach((x) => x.classList.remove("on"));
        const o = outEl.querySelector(`.ol[data-beat="${CSS.escape(id || "")}"]`); if (o) o.classList.add("on");
        if (view === "map") map.render();
      });
      Store.on("lang", () => all());
      Store.on("scenes", () => { BuildScenePick.close(); doc.render(); recheck(); });
      Store.on("change", recheckSoon);
      Store.on("mode", (m) => { if (m === "build") { all(); loadNames(); } else BuildScenePick.close(); });
      all();
    },
  };
})();
