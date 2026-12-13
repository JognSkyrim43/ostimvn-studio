/* Build mode: the scene picker popover of a beat (search, reachability from the previous beat, stand-in scenes, speed).
   Each row shows the scene's actor slots; "fits this version" (on by default) keeps only scenes that fit the script's
   pairing (or, without one, the start scene's actor count). Transition scenes (OStim's undressing scenes) are offered
   only after the first scene step: one plays once, then OStim moves on to where it leads and the lines show there.
   BuildScenePick.open(anchor, { script, beatId, beat, changed(), done() })
   Seat mode (a seated watch's seat scene, setup.seat or a beat's seat): opts.seat = { sex: "M" | "F" | "", furniture,
   value, same (offer "Same as before"), pick(id) }: "Seat scene" keeps one-actor scenes on the seat's furniture for
   that sex (CheckCore.seatSceneProblem); no stand-ins or speed. */
(function () {
  "use strict";
  const { h, clear } = BuildUtil;
  let open = null, query = "", mood = "";
  // OStimNet's intents, as the picker names them (js/scene-desc.js)
  const MOODS = { platonic: "Friendly", romantic: "Romantic", lustful: "Lustful", transactional: "Paid", dom: "Dominant", aggressive: "Rough" };
  const SD = () => (window.OsvSceneDesc && Store.state.sceneNotes ? window.OsvSceneDesc : null);
  /** the scene's description in one line, the actors as "the man", "the woman" */
  const descLine = (s) => { const sd = SD(); try { return sd ? sd.short(s, Store.state.sceneNotes, null, 150) : ""; } catch (e) { return ""; } };
  const catalog = () => BuildSceneSearch.catalog(Store.state.scenes, Store.state.sceneNotes, BuildUtil.isBase);
  const standInList = (beat) => beat.fallback == null ? [] : [].concat(beat.fallback);
  const seated = (script, beatId) => CheckCore.seatedSlots(Store.scripts(), script, Store.state.scenes, beatId);
  const sceneOf = (id) => CheckCore.findScene(Store.state.scenes, id)?.[1];

  function standInButton(script, beatId, beat, changed, entries) {
    if (!beat.scene || BuildUtil.isBase(beat.scene)) return null;
    const current = standInList(beat);
    const known = sceneOf(beat.scene);
    const slots = seated(script);
    const compatible = (id) => BuildSceneSearch.compatible(known, sceneOf(id), slots);
    if (current.some((id) => BuildUtil.isBase(id) && compatible(id) &&
        BuildUtil.sceneFits(id, script, beatId) !== false)) return null;
    const rows = entries || BuildSceneSearch.catalog(Object.fromEntries(Object.entries(Store.state.scenes)
      .filter(([id, scene]) => scene === known || BuildUtil.isBase(id))), Store.state.sceneNotes, BuildUtil.isBase).entries;
    const primary = rows.find((r) => r.scene === known);
    const next = BuildSceneSearch.closestBase(rows.filter((r) => r.base && BuildUtil.sceneFits(r.id, script, beatId) !== false),
      primary, slots, new Set(current.map((id) => String(id).toLowerCase())));
    if (!next) {
      const flexible = primary?.slots.some((s, i) => s.sex === "*" && (!slots?.[i] || slots[i].sex === "*"));
      return h("span", { class: "dim", text: flexible
        ? "Set a story pairing to match these flexible slots to a base OStim stand-in."
        : "No matching base OStim stand-in found." });
    }
    return h("button", { class: "add", text: "Make this work without the pack", title: "Use " + BuildUtil.sceneName(next.id) + " as a stand-in", onclick: () => {
      beat.fallback = [...standInList(beat).filter((id) => !sceneOf(id) || compatible(id)), next.id];
      changed();
    } });
  }

  function close() {
    if (!open) return;
    const o = open; open = null;
    o.el.remove(); removeEventListener("pointerdown", o.outside, true); removeEventListener("keydown", o.key, true);
    if (o.dirty) o.opts.done(o.scenePicked);
    if (o.anchor && o.anchor.isConnected) o.anchor.focus();
  }

  function standIns(beat, opts, mark, entries) {
    const wrap = h("div", { class: "sp-fb" });
    const baseRows = entries.filter((r) => r.base);
    const primary = sceneOf(beat.scene);
    const slots = seated(opts.script);
    const baseChoices = baseRows.filter((r) => BuildSceneSearch.compatible(primary, r.scene, slots) &&
      BuildUtil.sceneFits(r.id, opts.script, opts.beatId) !== false);
    function write(arr) {
      if (!arr.length) delete beat.fallback;
      else if (arr.length === 1 && typeof beat.fallback === "string") beat.fallback = arr[0];
      else beat.fallback = arr;
      opts.changed(); mark();
    }
    function render() {
      clear(wrap);
      const arr = standInList(beat);
      const suggest = standInButton(opts.script, opts.beatId, beat, () => { opts.changed(); mark(); render(); }, entries);
      if (suggest) wrap.append(suggest);
      arr.forEach((id, i) => {
        const known = Store.state.scenes[id];
        const inp = h("input", { value: id, list: "sp-stand-in-ids", "aria-label": "Stand-in scene id", onchange: () => { arr[i] = inp.value.trim(); write(arr.filter(Boolean)); render(); } });
        wrap.append(h("div", { class: "row" }, inp,
          h("span", { class: "tag " + (known ? (BuildUtil.isBase(id) ? "ok" : "") : "bad"), text: known ? (BuildUtil.isBase(id) ? "base OStim" : "pack scene") : "unknown" }),
          h("button", { class: "x", text: "↑", title: "Try this one earlier", "aria-label": "Move up", disabled: i === 0, onclick: () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); write(arr); render(); } }),
          h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove stand-in", onclick: () => { arr.splice(i, 1); write(arr); render(); } })));
      });
      const unused = baseChoices.filter((r) => !arr.some((id) => String(id).toLowerCase() === r.id.toLowerCase()));
      const next = BuildSceneSearch.closestBase(unused, entries.find((r) => r.scene === primary), slots, new Set());
      if (!suggest && next) wrap.append(h("button", { class: "add", text: "+ Add stand-in", onclick: () => {
        write([...arr, next.id]); render();
      } }));
      if (beat.scene) wrap.append(h("button", { class: "add", text: "Enter stand-in ID", onclick: () => {
        const input = h("input", { list: "sp-stand-in-ids", placeholder: "Stand-in scene ID", "aria-label": "New stand-in scene ID",
          onchange: () => { if (input.value.trim()) { write([...arr, input.value.trim()]); render(); } } });
        wrap.append(input);
        input.focus();
      } }));
      wrap.append(h("datalist", { id: "sp-stand-in-ids" }, (primary ? baseChoices : baseRows).map((r) => h("option", { value: r.id }))));
    }
    render();
    return wrap;
  }

  function show(anchor, opts) {
    close();
    const { script, beatId, layout, seat } = opts;
    const beat = seat ? { scene: seat.value || undefined } : opts.beat;
    const { entries, search: searchCatalog, activityCounts } = catalog();
    const prev = seat ? null : BuildUtil.prevScene(script, beatId);
    const st = { el: null, anchor, opts, dirty: false };
    const mark = () => { st.dirty = true; };
    const search = h("input", { type: "search", placeholder: SD() ? "Search what happens, or a name or id" : "Search by name, id or pack", value: layout ? "" : query, "aria-label": "Search scenes" });
    const pairing = BuildUtil.pairingOf(script);
    const effective = CheckCore.effective(Store.scripts(), script);
    const startScene = CheckCore.startScene(effective, Store.state.scenes);
    const startCount = beatId !== effective.start ? BuildUtil.slots(startScene).length : 0;
    const castCount = CheckCore.castRoles(effective).length;
    const listedCount = castCount ? castCount + Number(!effective.watch)
      : !effective.watch && BuildUtil.questSpeaker(effective, Store.state.scriptId)?.id ? 2 : 0;
    const actorCount = listedCount || startCount;
    const pairingCount = CheckCore.pairingSlots(pairing)?.length;
    const fitCount = pairingCount || actorCount;
    const fitLabel = seat ? "Seat scene" : fitCount ? "Story cast" : "";
    const filterNote = h("div", { class: "dim" });
    const fitBox = h("input", { type: "checkbox", checked: !layout, onchange: () => fill() });
    const fits = (id) => seat ? !CheckCore.seatSceneProblem(sceneOf(id), seat.furniture, seat.sex)
      : pairing != null ? BuildUtil.sceneFits(id, script, beatId) !== false
      : !actorCount || BuildUtil.slots(id).length === actorCount;
    // furniture filter, from the story's place (setup.furniture): no furniture, that type, or any
    const sf = BuildUtil.storyFurniture(script);
    // a story with Snap to nearby bed plays on a bed or the floor: its scenes must work on both
    const furnVal = CheckCore.isBedSnap(sf) ? "bedsafe" : sf === false ? "none" : sf && typeof sf === "object" && sf.type ? String(sf.type).toLowerCase() : "";
    const ftypes = BuildUtil.furnitureTypes(); if (furnVal && furnVal !== "none" && !ftypes.includes(furnVal)) ftypes.push(furnVal);
    const furnSel = h("select", { "aria-label": "Place", onchange: () => fill() },
      h("option", { value: "", text: "Any place" }), h("option", { value: "none", text: "No furniture" }),
      h("option", { value: "bedsafe", text: "Works on bed or floor", title: "No furniture, every actor lying, kneeling or on all fours" }),
      ftypes.map((t) => h("option", { value: t, text: "On a " + BuildUtil.furnitureName(t) })));
    furnSel.value = seat ? "" : furnVal;
    const moodSel = h("select", { "aria-label": "Mood", onchange: () => { mood = moodSel.value; fill(); } },
      h("option", { value: "", text: "Any mood" }), Object.entries(MOODS).map(([v, t]) => h("option", { value: v, text: t })));
    moodSel.value = layout ? "" : mood;
    const counts = [...new Set(entries.map((r) => r.slots.length).filter(Boolean))].sort((a, b) => a - b);
    function select(label, any, options) {
      return h("select", { "aria-label": label, onchange: () => fill() },
        h("option", { value: "", text: any }), options.map(([value, text]) => h("option", { value, text })));
    }
    const countSel = select("Actor count", "Any count", counts.map((n) => [n, String(n)]));
    const mixes = counts.flatMap((n) => Array.from({ length: n + 1 }, (_, f) => "M".repeat(n - f) + "F".repeat(f)));
    const mixOptions = mixes.map((m) => [m, m]);
    const leadOptions = [["M", "Man"], ["F", "Woman"], ...Array.from({ length: counts.at(-1) || 0 }, (_, i) => [i + 1, `Slot ${i + 1}`])];
    if (layout) mixOptions.unshift(["ordered", layout.slots.map((slot) => CheckCore.slotName(slot, Store.state.typeSpelling)).join(" + ") + " in order"]);
    const exactLead = layout?.lead.length ? "=" + layout.lead.join(",") : "";
    if (exactLead) leadOptions.unshift([exactLead, `Only slot${layout.lead.length > 1 ? "s" : ""} ${layout.lead.join(", ")}`]);
    const mixSel = select("Gender mix", "Any mix", mixOptions);
    const leadSel = select("Lead", "Any lead", leadOptions);
    if (layout) {
      countSel.value = String(layout.slots.length);
      mixSel.value = "ordered";
      leadSel.value = exactLead;
    }
    let activity = "";
    const quick = h("div", { class: "sp-quick", role: "group", "aria-label": "Scene activities" });
    for (const { id, label, count } of activityCounts.filter((group) => group.count)) {
      quick.append(h("button", { type: "button", text: `${label} ${count.toLocaleString()}`,
        title: `${count.toLocaleString()} scenes in the scan. Search and other filters still apply.`,
        "aria-pressed": "false", onclick: (event) => {
        activity = activity === id ? "" : id;
        for (const btn of quick.children) btn.setAttribute("aria-pressed", String(btn === event.currentTarget && !!activity));
        fill();
      } }));
    }
    quick.hidden = !quick.childElementCount;
    const filters = h("div", { class: "sp-filters" },
      fitLabel ? h("label", { class: "chk sp-fit sp-story-fit", title: "Hide scenes whose actor slots don't fit the story" }, fitBox, fitLabel) : null,
      h("label", { class: "sp-fit" }, "Actors", countSel),
      h("label", { class: "sp-fit", title: "M = man, F = woman. Matches any compatible slot order." }, "Gender mix", mixSel),
      h("label", { class: "sp-fit", title: "The slot that leads the scene. Defaults to the first slot when none is marked." }, "Lead", leadSel),
      h("label", { class: "sp-fit", title: "Defaults to the story's place (Place: in the story card)" }, "Place", furnSel),
      SD() ? h("label", { class: "sp-fit", title: "The mood OStimNet gives the scene. Most scenes have none" }, "Mood", moodSel) : null);
    const filterSummary = h("summary");
    const active = h("div", { class: "sp-quick", "aria-label": "Active scene filters" });
    const list = h("div", { class: "sp-list", role: "listbox" });
    const anyPreview = entries.some(({ scene }) => scene.preview);
    const ds = prev ? BuildUtil.distances(prev.scene) : {};
    const rank = { same: 0, direct: 1, via: 2, jump: 3, none: 3, unknown: 3 };
    const reach = new Map();
    const reachOf = (id) => {
      if (!reach.has(id)) reach.set(id, BuildUtil.reach(prev?.scene, id));
      return reach.get(id);
    };
    function pick(id) {
      st.scenePicked = true;
      if (seat) { seat.pick(id); opts.changed(); st.dirty = true; close(); return; }
      if (id) beat.scene = id; else { delete beat.scene; }
      if (!id) delete beat.fallback;
      else if (id !== originalScene && beat.fallback != null && sceneOf(id)) {
        const remaining = standInList(beat).filter((f) => !sceneOf(f) || BuildSceneSearch.compatible(sceneOf(id), sceneOf(f), seated(script)));
        if (!remaining.length) delete beat.fallback;
        else if (Array.isArray(beat.fallback)) beat.fallback = remaining;
      }
      opts.changed(); st.dirty = true; close();
    }
    const originalScene = beat.scene;
    const byName = new Map();
    for (const { id, scene } of entries) {
      if (!scene.name) continue;
      if (!byName.has(scene.name)) byName.set(scene.name, []);
      byName.get(scene.name).push({ id, scene });
    }
    const disambiguate = (id, scene) => {
      const matches = byName.get(scene.name);
      if (!matches || matches.length < 2) return "";
      if (scene.pack && matches.filter((row) => row.scene.pack === scene.pack).length === 1) return scene.pack;
      return id.replace(/^ostim\d+p/i, "").replace(/[MF]{1,4}$/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2") || id;
    };
    function fill() {
      clear(list);
      const q = search.value.trim();
      list.scrollTop = 0;
      const want = furnSel.value;
      const ordered = mixSel.value === "ordered";
      const enabled = [];
      const addFilter = (label, settings, reset) => enabled.push({ label, settings, reset });
      const addSelect = (key, sel, settings = { [key]: sel.value }) => {
        if (sel.value) addFilter(`${sel.getAttribute("aria-label")}: ${sel.selectedOptions[0].text}`, settings, () => {
          sel.value = ""; sel.dispatchEvent(new Event("change"));
        });
      };
      if (activity) addFilter("Activity: " + activityCounts.find((group) => group.id === activity).label, { activity }, () => quick.querySelector('[aria-pressed="true"]').click());
      if (fitLabel && fitBox.checked) addFilter(fitLabel.replace(" · ", ": "), { fit: fits }, () => { fitBox.checked = false; fill(); });
      addSelect("count", countSel);
      addSelect("mix", mixSel, ordered ? { layout: layout.slots } : { mix: mixSel.value });
      addSelect("lead", leadSel);
      if (SD()) addSelect("mood", moodSel);
      const sceneData = (id) => Store.state.scenes[id];
      addSelect("place", furnSel, { place: (id) => want === "bedsafe" ? CheckCore.bedSafe(sceneData(id))
        : want === "none" ? !BuildUtil.sceneFurniture(id) : CheckCore.furnitureIs(BuildUtil.sceneFurniture(id), want) });
      const options = { query: q, transition: (id) => !seat && !layout && (id === beat.scene || beatId !== effective.start) };
      const filtered = (chosen, byReach) => searchCatalog(Object.assign({}, options, ...chosen.map((f) => f.settings), { byReach }));
      const rows = filtered(enabled, prev ? (a, b) => rank[reachOf(a).kind] - rank[reachOf(b).kind] || (ds[a] ?? 99) - (ds[b] ?? 99) : null);
      // works on bed or floor: scenes where an actor lies first (find_scenes bed_safe ranks the same way)
      if (want === "bedsafe") rows.sort((a, b) => (b.score === 6) - (a.score === 6) || Number(CheckCore.bedPosture(b.scene) === "lying") - Number(CheckCore.bedPosture(a.scene) === "lying"));
      filterSummary.textContent = `Filters (${enabled.length})`;
      clear(active);
      const fitted = fitLabel && fitBox.checked;
      filterNote.hidden = !fitted;
      filterNote.textContent = fitted && seat ? `One actor on a ${seat.furniture === "bench" ? "bench" : "chair or bench"}${seat.sex ? (seat.sex === "M" ? ", for a man" : ", for a woman") : ""}. Clear Seat scene to see every scene.`
        : fitted
        ? `Clear Story cast to see scenes beyond the ${fitCount}-actor cast${pairingCount ? " (" + BuildUtil.pairingName(pairing) + ")" : ""} shown here.`
        : "";
      for (const f of enabled) {
        active.append(h("button", { text: f.label + " ×", title: "Clear " + f.label, onclick: () => { f.reset(); search.focus(); } }));
      }
      active.hidden = !enabled.length;
      if (seat && seat.same && !q && !activity) {
        list.append(h("button", { class: "sp-row" + (!beat.scene ? " on" : ""), onclick: () => pick("") },
          h("span", { class: "nm", text: "Same as before" }),
          h("span", { class: "dim", text: "The seat keeps the scene it has" })));
      } else if (!seat && !layout && beatId !== script.start && !q && !activity) {
        list.append(h("button", { class: "sp-row" + (!beat.scene ? " on" : ""), onclick: () => { if (beat.scene) pick(""); else close(); } },
          h("span", { class: "nm", text: beat.scene ? "Use the previous step's scene" : "Keep current scene" }),
          h("span", { class: "dim", text: "Continue dialogue in the scene already playing" })));
      }
      rows.slice(0, 120).forEach(({ id, scene: s, base }) => {
        const r = reachOf(id), desc = descLine(s), slots = BuildUtil.slotTag(id), furniture = BuildUtil.sceneFurniture(id);
        list.append(h("button", { class: "sp-row" + (id === beat.scene ? " on" : ""), title: id, onclick: () => pick(id) },
        h("span", { class: "nm", text: [s.name || id, disambiguate(id, s)].filter(Boolean).join(" · ") }),
        slots ? h("span", { class: "tag slots" + (!layout && !fits(id) ? " bad" : ""), title: "Who the scene is for, in slot order", text: slots }) : null,
        h("span", { class: "tag" + (base ? " ok" : ""), title: s.pack || "", text: base ? "Base OStim" : "Animation pack" }),
        r.label ? h("span", { class: "tag r-" + r.kind, title: r.tip || "", text: r.label }) : null,
        furniture ? h("span", { class: "tag furn", title: "The scene is on furniture", text: "on a " + BuildUtil.furnitureName(furniture) }) : null,
        s.destination ? h("span", { class: "tag", title: "Plays once, then OStim moves on to " + BuildUtil.sceneName(s.destination) + ". The lines show there", text: (/undress/i.test(id) ? "undressing, " : "") + "plays once" }) : null,
        s.preview ? h("span", { class: "tag", text: "3D preview" }) : anyPreview ? h("span", { class: "tag", title: "No usable clips for this scene in the current preview scan.", text: "Preview unavailable" }) : null,
        desc ? h("span", { class: "ds", text: desc }) : null,
        h("span", { class: "pk", text: s.pack || "" })));
      });
      if (rows.length > 120) list.append(h("div", { class: "dim pad", text: `${rows.length - 120} more. Narrow the search.` }));
      if (!rows.length && entries.length) list.append(h("div", { class: "dim pad", text: enabled.length ? "No scenes match. Clear a filter or change the search." : "No scenes match this search." }));
      // an id the list doesn't have (an animation pack's scene, with the game closed): use it as typed
      if (!layout && q && !rows.length && /^[\w.-]+$/.test(q) && !sceneOf(q))
        list.append(h("button", { class: "sp-row", title: "Not in the scene list: check the id, and add a base OStim stand-in for it", onclick: () => pick(q) },
          h("span", { class: "nm", text: `Use '${q}'` }), h("span", { class: "tag bad", text: "not in the scene list" })));
      else if (!entries.length) list.append(h("div", { class: "dim pad" }, "No scenes. ",
          h("a", { href: "/app/setup.html?settings=1&step=source", text: "Choose a game source in Settings" }), " and scan."));
    }
    search.oninput = () => { if (!layout) query = search.value; fill(); };
    search.onkeydown = (e) => { if (e.key === "ArrowDown") { const f = list.querySelector(".sp-row"); if (f) { e.preventDefault(); f.focus(); } } if (e.key === "Enter") { const f = list.querySelector(".sp-row:not(.on)") || list.querySelector(".sp-row"); if (f) { e.preventDefault(); f.click(); } } };
    list.onkeydown = (e) => {
      const rows = [...list.querySelectorAll(".sp-row")], i = rows.indexOf(document.activeElement);
      if (e.key === "ArrowDown" && i < rows.length - 1) { e.preventDefault(); rows[i + 1].focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); if (i > 0) rows[i - 1].focus(); else search.focus(); }
    };
    fill();
    const speed = h("input", { type: "number", class: "num", min: 0, step: 1, placeholder: "as is", value: beat.speed == null ? "" : beat.speed, "aria-label": "OStim speed at the start of the scene step",
      oninput: () => { if (speed.value === "") delete beat.speed; else beat.speed = Number(speed.value); opts.changed(); mark(); } });
    const fallback = standInList(beat).map((id) => BuildUtil.sceneName(id)).join(", ");
    const fallbackSummary = h("summary", { text: "Stand-in scenes" + (fallback ? " · " + fallback : "") });
    const speedSummary = h("summary", { text: "Starting speed" });
    speed.addEventListener("input", summarizeSpeed);
    function summarizeSpeed() {
      speedSummary.textContent = "Starting speed" + (beat.speed == null ? "" : " · " + beat.speed);
    }
    summarizeSpeed();
    const el = st.el = h("div", { class: "sp", role: "dialog", "aria-label": seat ? "Seat scene" + (seat.sex ? (seat.sex === "M" ? " for a man" : " for a woman") : "") : "Scene for " + BuildUtil.beatLabel(script, beatId) },
      prev ? h("div", { class: "sp-prev dim", text: "Coming from " + BuildUtil.sceneName(prev.scene) + " (" + BuildUtil.beatLabel(script, prev.beat) + ")" }) : null,
      search, quick, h("details", { class: "sp-more" }, filterSummary, filters), filterNote, active,
      entries.length && !anyPreview ? h("div", { class: "dim", text: "No 3D previews loaded. Scan animations in Settings to generate previews." }) : null,
      list,
      seat ? null : h("details", { class: "sp-more" },
        fallbackSummary,
        h("p", { class: "help", text: "Used when the animation pack is missing. Automatic suggestions and scene changes replace incompatible stand-ins." }),
        standIns(beat, opts, () => {
          mark();
          const names = standInList(beat).map((id) => BuildUtil.sceneName(id));
          fallbackSummary.textContent = "Stand-in scenes" + (names.length ? " · " + names.join(", ") : "");
        }, entries)),
      seat ? null : h("details", { class: "sp-more" }, speedSummary,
        h("label", { class: "sp-speed" }, "OStim speed at the start", speed)));
    document.body.append(el);
    const r = anchor.getBoundingClientRect(), W = Math.min(560, innerWidth - 24);
    el.style.width = W + "px";
    el.style.left = Math.max(12, Math.min(r.left, innerWidth - W - 12)) + "px";
    const dock = parseFloat(getComputedStyle(document.body).getPropertyValue("--tour-height")) || 0;
    const limit = innerHeight - dock - 8;
    const aboveEdge = Math.min(r.top - 4, limit), belowEdge = r.bottom + 4;
    const below = limit - belowEdge, above = aboveEdge - 52;
    if (below >= 320 || below >= above) { el.style.top = belowEdge + "px"; el.style.maxHeight = Math.max(0, below) + "px"; }
    else { el.style.bottom = innerHeight - aboveEdge + "px"; el.style.maxHeight = Math.max(0, above) + "px"; }
    st.outside = (e) => { if (!el.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    st.key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("pointerdown", st.outside, true); addEventListener("keydown", st.key, true);
    open = st;
    search.focus();
  }

  window.BuildScenePick = { open: show, close, standInButton, isOpen: () => !!open };
})();
