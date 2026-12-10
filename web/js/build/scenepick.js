/* Build mode: the scene picker popover of a beat (search, reachability from the previous beat, stand-in scenes, speed).
   Each row shows the scene's actor slots; "fits this version" (on by default) keeps only scenes that fit the script's
   pairing (or, without one, the start scene's actor count). Transition scenes (OStim's undressing scenes) are offered
   only after the first scene step: one plays once, then OStim moves on to where it leads and the lines show there.
   BuildScenePick.open(anchor, { script, beatId, beat, changed(), done() }) */
(function () {
  "use strict";
  const { h, clear } = BuildUtil;
  let open = null, query = "", fitOnly = true, mood = "";
  // OStimNet's intents, as the picker names them (js/scene-desc.js)
  const MOODS = { platonic: "Friendly", romantic: "Romantic", lustful: "Lustful", transactional: "Paid", dom: "Dominant", aggressive: "Rough" };
  const SD = () => (window.OsvSceneDesc && Store.state.sceneNotes ? window.OsvSceneDesc : null);
  /** the scene's description in one line, the actors as "the man", "the woman" */
  const descLine = (s) => { const sd = SD(); try { return sd ? sd.short(s, Store.state.sceneNotes, null, 150) : ""; } catch (e) { return ""; } };

  function close() {
    if (!open) return;
    const o = open; open = null;
    o.el.remove(); removeEventListener("pointerdown", o.outside, true); removeEventListener("keydown", o.key, true);
    if (o.dirty) o.opts.done();
    if (o.anchor && o.anchor.isConnected) o.anchor.focus();
  }

  function standIns(beat, opts, mark) {
    const wrap = h("div", { class: "sp-fb" });
    function write(arr) {
      if (!arr.length) delete beat.fallback;
      else if (arr.length === 1 && typeof beat.fallback === "string") beat.fallback = arr[0];
      else beat.fallback = arr;
      opts.changed(); mark();
    }
    function render() {
      clear(wrap);
      const arr = beat.fallback == null ? [] : [].concat(beat.fallback);
      arr.forEach((id, i) => {
        const known = Store.state.scenes[id];
        const inp = h("input", { value: id, list: "bl-scene-ids", "aria-label": "Stand-in scene id", onchange: () => { arr[i] = inp.value.trim(); write(arr.filter(Boolean)); render(); } });
        wrap.append(h("div", { class: "row" }, inp,
          h("span", { class: "tag " + (known ? (BuildUtil.isBase(id) ? "ok" : "") : "bad"), text: known ? (BuildUtil.isBase(id) ? "base OStim" : "pack scene") : "unknown" }),
          h("button", { class: "x", text: "↑", title: "Try this one earlier", "aria-label": "Move up", disabled: i === 0, onclick: () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); write(arr); render(); } }),
          h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove stand-in", onclick: () => { arr.splice(i, 1); write(arr); render(); } })));
      });
      wrap.append(h("button", { class: "add", text: "+ Add stand-in", disabled: !beat.scene, title: beat.scene ? "" : "Pick a scene first", onclick: () => {
        const base = Object.keys(Store.state.scenes).find((id) => BuildUtil.isBase(id) && !arr.includes(id)) || "";
        arr.push(base); write(arr.filter(Boolean)); render();
      } }));
    }
    render();
    return wrap;
  }

  function show(anchor, opts) {
    close();
    const { script, beatId, beat } = opts;
    const prev = BuildUtil.prevScene(script, beatId);
    const st = { el: null, anchor, opts, dirty: false };
    const mark = () => { st.dirty = true; };
    const search = h("input", { type: "search", placeholder: SD() ? "Search what happens, or a name or id" : "Search by name, id or pack", value: opts.layout ? "" : query, "aria-label": "Search scenes" });
    const pairing = BuildUtil.pairingOf(script);
    const startScene = script.beats && script.beats[script.start] && script.beats[script.start].scene;
    const fitLabel = pairing != null ? `Only scenes for ${BuildUtil.pairingName(pairing)}` : startScene && BuildUtil.slots(startScene).length && beatId !== script.start
      ? (BuildUtil.slots(startScene).length === 1 ? "1 actor, like the start scene" : `${BuildUtil.slots(startScene).length} actors, like the start scene`) : "";
    const fitBox = h("input", { type: "checkbox", checked: fitOnly, onchange: () => { fitOnly = fitBox.checked; fill(); } });
    // furniture filter, from the story's place (setup.furniture): no furniture, that type, or any
    const sf = BuildUtil.storyFurniture(script);
    const furnVal = sf === false ? "none" : sf && typeof sf === "object" && sf.type ? String(sf.type).toLowerCase() : "";
    const ftypes = BuildUtil.furnitureTypes(); if (furnVal && furnVal !== "none" && !ftypes.includes(furnVal)) ftypes.push(furnVal);
    const furnSel = h("select", { "aria-label": "Place", onchange: () => fill() },
      h("option", { value: "", text: "Any place" }), h("option", { value: "none", text: "No furniture" }),
      ftypes.map((t) => h("option", { value: t, text: "On a " + BuildUtil.furnitureName(t) })));
    furnSel.value = furnVal;
    const moodSel = h("select", { "aria-label": "Mood", onchange: () => { mood = moodSel.value; fill(); } },
      h("option", { value: "", text: "Any mood" }), Object.entries(MOODS).map(([v, t]) => h("option", { value: v, text: t })));
    moodSel.value = opts.layout ? "" : mood;
    const filters = h("div", { class: "sp-filters" },
      opts.layout ? h("span", { class: "tag slots", text: opts.layout.label }) :
        fitLabel ? h("label", { class: "chk sp-fit", title: "Hide scenes whose actor slots don't fit" }, fitBox, fitLabel) : null,
      h("label", { class: "sp-fit", title: "Defaults to the story's place (Place: in the story card)" }, "Place", furnSel),
      SD() ? h("label", { class: "sp-fit", title: "The mood OStimNet gives the scene. Most scenes have none" }, "Mood", moodSel) : null);
    const list = h("div", { class: "sp-list", role: "listbox" });
    function pick(id) {
      if (opts.layout) { close(); opts.layout.pick(id); return; }
      if (id) beat.scene = id; else { delete beat.scene; }
      opts.changed(); st.dirty = true; close();
    }
    function fill() {
      clear(list);
      const q = search.value.trim().toLowerCase();
      const ds = prev ? BuildUtil.distances(prev.scene) : {};
      const rank = { same: 0, direct: 1, via: 2, jump: 3, none: 3, unknown: 3 };
      let hidden = 0, hiddenF = 0, hiddenM = 0;
      const sd = SD(), N = Store.state.sceneNotes, md = sd ? moodSel.value : "";
      const rows = Object.entries(Store.state.scenes).filter(([id, s]) => !q || (sd ? sd.matches(s, N, q) : (id + " " + (s.name || "") + " " + (s.pack || "")).toLowerCase().includes(q)))
        .filter(([id, s]) => !opts.layout || (!s.destination && opts.layout.fits(BuildUtil.sceneSlots(id))))
        .filter(([id, s]) => { if (!md || id === beat.scene) return true; const ok = !!s.intent && s.intent.split(",").some((x) => x.trim() === md || (md === "dom" && x.trim() === "femdom")); if (!ok) hiddenM++; return ok; })
        .filter(([id, s]) => !s.destination || id === beat.scene || beatId !== script.start)
        .filter(([id]) => { if (opts.layout || !fitLabel || !fitOnly || id === beat.scene) return true; const f = BuildUtil.sceneFits(id, script, beatId); if (f === false) { hidden++; return false; } return true; })
        .filter(([id]) => { const want = furnSel.value; if (!want || id === beat.scene) return true; const df = BuildUtil.sceneFurniture(id);
          const ok = want === "none" ? !df : CheckCore.furnitureIs(df, want); if (!ok) hiddenF++; return ok; })
        .map(([id, s]) => ({ id, s, r: BuildUtil.reach(prev && prev.scene, id) }))
        .sort((a, b) => rank[a.r.kind] - rank[b.r.kind] || (ds[a.id] || 99) - (ds[b.id] || 99) || (a.s.name || a.id).localeCompare(b.s.name || b.id));
      if (!q && !opts.layout) list.append(h("button", { class: "sp-row" + (!beat.scene ? " on" : ""), onclick: () => pick("") },
        h("span", { class: "nm", text: "Keep the current scene" }), h("span", { class: "dim", text: "only dialogue in this scene step" })));
      rows.slice(0, 120).forEach(({ id, s, r }) => list.append(h("button", { class: "sp-row" + (id === beat.scene ? " on" : ""), title: id, onclick: () => pick(id) },
        h("span", { class: "nm", text: s.name || id }),
        BuildUtil.slotTag(id) ? h("span", { class: "tag slots" + (BuildUtil.sceneFits(id, script, beatId) === false ? " bad" : ""), title: "Who the scene is for, slot by slot", text: BuildUtil.slotTag(id) }) : null,
        r.label ? h("span", { class: "tag r-" + r.kind, title: r.tip || "", text: r.label }) : null,
        BuildUtil.sceneFurniture(id) ? h("span", { class: "tag furn", title: "The scene is on furniture", text: "on a " + BuildUtil.furnitureName(BuildUtil.sceneFurniture(id)) }) : null,
        s.destination ? h("span", { class: "tag", title: "Plays once, then OStim moves on to " + BuildUtil.sceneName(s.destination) + ". The lines show there", text: (/undress/i.test(id) ? "undressing, " : "") + "plays once" }) : null,
        s.preview ? null : h("span", { class: "tag", text: "no preview" }),
        descLine(s) ? h("span", { class: "ds", text: descLine(s) }) : null,
        h("span", { class: "id", text: id }), h("span", { class: "pk", text: s.pack || "" }))));
      if (rows.length > 120) list.append(h("div", { class: "dim pad", text: `${rows.length - 120} more. Narrow the search.` }));
      if (hiddenF) list.append(h("div", { class: "dim pad", text: `${hiddenF} scene${hiddenF > 1 ? "s" : ""} hidden by Place (${furnSel.selectedOptions[0].text}). Pick "Any place" to see them.` }));
      if (hiddenM && !rows.length) list.append(h("div", { class: "dim pad", text: `No scene with the mood ${MOODS[md]} matches. Most scenes have no mood: pick "Any mood".` }));
      if (hidden) list.append(h("div", { class: "dim pad", text: `${hidden} scene${hidden > 1 ? "s" : ""} hidden: they don't fit. Untick "${fitLabel}" to see them.` }));
      // an id the list doesn't have (an animation pack's scene, with the game closed): use it as typed
      const typed = search.value.trim();
      if (!opts.layout && typed && /^[\w.-]+$/.test(typed) && !Store.state.scenes[typed])
        list.append(h("button", { class: "sp-row", title: "Not in the scene list: check the id, and add a base OStim stand-in for it", onclick: () => pick(typed) },
          h("span", { class: "nm", text: `Use '${typed}'` }), h("span", { class: "tag bad", text: "not in the scene list" })));
      else if (!rows.length) list.append(Object.keys(Store.state.scenes).length
        ? h("div", { class: "dim pad", text: "No scene matches." })
        : h("div", { class: "dim pad" }, "No scenes. ",
          h("a", { href: "/app/setup.html?settings=1&step=source", text: "Choose a game source in Settings" }), " and scan."));
    }
    search.oninput = () => { if (!opts.layout) query = search.value; fill(); };
    search.onkeydown = (e) => { if (e.key === "ArrowDown") { const f = list.querySelector(".sp-row"); if (f) { e.preventDefault(); f.focus(); } } if (e.key === "Enter") { const f = list.querySelector(".sp-row:not(.on)") || list.querySelector(".sp-row"); if (f) { e.preventDefault(); f.click(); } } };
    list.onkeydown = (e) => {
      const rows = [...list.querySelectorAll(".sp-row")], i = rows.indexOf(document.activeElement);
      if (e.key === "ArrowDown" && i < rows.length - 1) { e.preventDefault(); rows[i + 1].focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); if (i > 0) rows[i - 1].focus(); else search.focus(); }
    };
    fill();
    const speed = h("input", { type: "number", class: "num", min: 0, step: 1, placeholder: "as is", value: beat.speed == null ? "" : beat.speed, "aria-label": "OStim speed at the start of the scene step",
      oninput: () => { if (speed.value === "") delete beat.speed; else beat.speed = Number(speed.value); opts.changed(); mark(); } });
    const fbOpen = beat.fallback != null || (beat.scene && !BuildUtil.isBase(beat.scene));
    const el = st.el = h("div", { class: "sp", role: "dialog", "aria-label": "Scene for scene step " + beatId },
      prev ? h("div", { class: "sp-prev dim", text: "Coming from " + BuildUtil.sceneName(prev.scene) + " (scene step " + prev.beat + ")" }) : null,
      search, filters, list,
      opts.layout ? null : h("details", { class: "sp-more", open: fbOpen },
        h("summary", { text: "Stand-in scenes" + (beat.fallback != null ? " (" + [].concat(beat.fallback).length + ")" : "") }),
        h("p", { class: "help", text: "Played instead of this scene when its animation pack is not installed. The first installed one wins. Use base OStim scenes." }),
        standIns(beat, opts, mark)),
      opts.layout ? null : h("label", { class: "sp-speed" }, "OStim speed at the start", speed));
    if (!document.getElementById("bl-scene-ids")) {
      const d = h("datalist", { id: "bl-scene-ids" }); Object.keys(Store.state.scenes).forEach((id) => d.append(h("option", { value: id }))); document.body.append(d);
    }
    document.body.append(el);
    const r = anchor.getBoundingClientRect(), W = Math.min(560, innerWidth - 24);
    el.style.width = W + "px";
    el.style.left = Math.max(12, Math.min(r.left, innerWidth - W - 12)) + "px";
    const below = innerHeight - r.bottom - 12, above = r.top - 56;
    if (below >= 320 || below >= above) { el.style.top = r.bottom + 4 + "px"; el.style.maxHeight = Math.max(220, below) + "px"; }
    else { el.style.bottom = innerHeight - r.top + 4 + "px"; el.style.maxHeight = above + "px"; }
    st.outside = (e) => { if (!el.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    st.key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("pointerdown", st.outside, true); addEventListener("keydown", st.key, true);
    open = st;
    search.focus();
  }

  window.BuildScenePick = { open: show, close, isOpen: () => !!open };
})();
