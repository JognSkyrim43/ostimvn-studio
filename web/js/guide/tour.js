/* The tutorial: coach marks over the real Studio ("Step 3 of 9", Next, Skip step, Resume later, Exit tutorial). A step
   finishes when the thing it asks for is really there; then the card says so and moves on (or Next does). The steps
   are data, one file per path (js/guide/steps-hand.js, js/guide/steps-ai.js: window.OsvTourSteps[path]); this file
   only runs them.
   A step: { id, title (string | (ctx) -> string), text (string | (ctx) -> string), body?(ctx) -> Node, wide?,
             target? (css | () -> Element), stay?(ctx) (you are in the right place with nothing to ring: no "Show me"),
             avoid?(ctx) -> [Element | { left, top, right, bottom }] (what the card must leave visible
             besides the target), mode? (the Studio mode or modes the step works in: there "Show me" has nowhere to go), go?(ctx) (takes you to the place), goLabel?, start?(ctx), done(ctx) -> bool, onDone?(ctx),
             action?: { label, run(ctx) }, once? (its result is an event: kept in data.did once seen),
             kept?(ctx) (is its result still there; default: done, or data.did for a once step), required? (no Skip),
             noMod? (runs without the tutorial's mod open), story? (works on the tutorial's story), final? }
   ctx: { Store, data (kept with the progress: pack, story, did, skipped), base (set at the step's start),
          events: { name: count since start } }.
   The tutorial survives a careless user: it reopens its mod after a reload, steps back to the first step whose result
   is gone (a reload before saving, Undo, a deleted story), says when you are in another mod or story, never scrolls
   the page (only the panel the target is in), never covers its target or the fields a step asks you to fill (it
   moves beside them, or shrinks to a small pill; Escape shrinks it too), and ignores the second click of a double
   click on its buttons.
   Progress is kept in Prefs "tour": { path, step, data }, so Resume later and the next launch continue there.
   window.Tour: start(path), resume(), exit(), later(), active(), saved(), switchTo(path), recover(), onChange(fn). */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  const EVENTS = ["pack", "change", "quests", "mode", "play", "script", "beat", "saved", "exported", "installed", "ai-call", "quest-preview", "mod-created", "follow-ai", "packs"];
  let Store, cur = null, ring = null, card = null, pill = null, timer = 0, doneTimer = 0, glideTimer = 0, checkQueued = false;
  const listeners = [];

  const steps = (path) => (window.OsvTourSteps && OsvTourSteps[path]) || [];
  const save = () => Prefs.set({ tour: cur ? { path: cur.path, step: cur.i, data: cur.ctx.data } : null });
  const changed = () => listeners.forEach((fn) => { try { fn(cur); } catch (e) { console.error(e); } });
  const val = (v, ctx) => (typeof v === "function" ? v(ctx) : v);
  const lib = () => (window.OsvTourSteps && OsvTourSteps.lib) || {};
  const now = () => performance.now();
  const GONE = "What this step made isn't there any more (not saved, or undone), so the guide is back here.";

  function fresh(data) {
    const d = Object.assign({}, data || {});
    d.did = Object.assign({}, d.did); d.skipped = Object.assign({}, d.skipped);
    return d;
  }

  function target(step) {
    let t = null;
    try { t = typeof step.target === "function" ? step.target(cur.ctx) : step.target ? document.querySelector(step.target) : null; } catch (e) { t = null; }
    if (!visible(t)) return null;
    // off the side of the window (a narrow screen): scroll its panel across, or it is not something to point at
    const r = t.getBoundingClientRect(), off = () => { const b = t.getBoundingClientRect(); return b.left + b.width / 2 < 0 || b.left + b.width / 2 > innerWidth; };
    if (r.left + r.width / 2 < 0 || r.left + r.width / 2 > innerWidth) { scrollPanel(t, 0); guardPage(); if (off()) return null; }
    return t;
  }
  function visible(t) {
    if (!t || !t.isConnected) return false;
    const r = t.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    for (let el = t; el; el = el.parentElement) if (el.hidden) return false;
    return true;
  }
  /** the Studio is already in the step's mode: "Show me" would go nowhere */
  function inMode(step) { return !!step.mode && [].concat(step.mode).includes(Store.state.mode); }
  function staying(step) { try { return !!(step.stay && step.stay(cur.ctx)); } catch (e) { return false; } }
  function safeDone(step) { try { return !!step.done(cur.ctx); } catch (e) { return false; } }
  /** the step's result is still there (or the step was skipped) */
  function kept(step) {
    const d = cur.ctx.data;
    if (step.final || d.skipped[step.id]) return true;
    try { return step.kept ? !!step.kept(cur.ctx) : step.once ? !!d.did[step.id] : safeDone(step); } catch (e) { return false; }
  }
  /** the first step before `upto` whose result is missing, or -1 */
  function firstMissing(upto, skipsToo) {
    const list = steps(cur.path);
    for (let j = 0; j < Math.min(upto, list.length); j++) {
      if (list[j].final) continue;
      if (skipsToo && cur.ctx.data.skipped[list[j].id]) { delete cur.ctx.data.skipped[list[j].id]; if (!kept(list[j])) return j; continue; }
      if (!kept(list[j])) return j;
    }
    return -1;
  }

  // ---------------------------------------------------------------- the tutorial's mod and story
  const packKnown = (dir) => (Store.state.packs || []).some((p) => p.dir === dir);
  async function openMod(dir) {
    if (Store.state.pack && Store.state.pack.dir === dir) return true;
    if (Store.state.dirty && !(await U().confirmBox("Unsaved changes", "The open mod has unsaved changes. Open the tutorial's mod and lose them?", "Lose them and continue", "Keep editing"))) return false;
    await Store.loadPack(dir);
    return true;
  }
  /** a reason the step can't run where you are, with the way back: { text, label, run } or null */
  function away(step) {
    const d = cur.ctx.data;
    if (step.noMod || !d.pack) return null;
    if (!packKnown(d.pack)) return null;
    const p = Store.state.pack;
    if (!p || p.dir !== d.pack) {
      const name = lib().modName ? lib().modName(d.pack) : d.pack;
      return { text: `The tutorial builds in your mod "${name}", and ${p ? "another mod" : "no mod"} is open.`, label: `Open "${name}"`,
        run: async () => { if (await openMod(d.pack)) { try { if (step.go) step.go(cur.ctx); } catch (e) { console.error(e); } } } };
    }
    if (step.story && Store.state.mode === "build" && d.story && lib().stories) {
      const all = lib().stories();
      if (all[d.story] && Store.state.scriptId !== d.story && all[Store.state.scriptId]) {
        const title = lib().title ? lib().title(all[d.story], d.story) : d.story;
        return { text: `This step works on your story "${title}".`, label: "Open it", run: () => Store.select(d.story) };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- moving between steps
  function enter(i, note) {
    clearTimeout(doneTimer);
    const list = steps(cur.path);
    if (i >= list.length) { finish(); return; }
    cur.i = i; cur.note = note || ""; cur.collapsed = false; cur.forced = false; cur.miss = -1; cur.entered = now(); cur.shown = null; cur.spot = null;
    const step = list[i];
    cur.ctx.base = {}; cur.ctx.events = {}; cur.ctx.justDone = false;
    try { if (step.start) step.start(cur.ctx); } catch (e) { console.error(e); }
    cur.already = !step.final && !away(step) && safeDone(step);
    if (cur.already) markDone(step);
    save(); render(); changed();
    if (!cur.already && step.go && !target(step) && !staying(step) && !away(step)) { try { step.go(cur.ctx); } catch (e) { console.error(e); } }
  }
  function markDone(step) {
    cur.ctx.data.did[step.id] = true;
    delete cur.ctx.data.skipped[step.id];
    try { if (step.onDone) step.onDone(cur.ctx); } catch (e) { console.error(e); }
  }
  /** a button's click, once: the second click of a double click lands on the next card's buttons, so it is dropped */
  const act = (fn) => (e) => { if (!cur || now() - cur.entered < 450) return; fn(e); };
  /** the step after `at` that still has something to do (after a step back, the later steps may be done already) */
  function nextOpen(at) {
    const list = steps(cur.path);
    const d = cur.ctx.data;
    // done as the step itself sees it (kept is looser: "Any pair" keeps a story's pairing step, but the step still asks)
    const done = (st) => !!d.skipped[st.id] || (st.once ? !!d.did[st.id] && kept(st) : safeDone(st));
    for (let j = at + 1; j < list.length; j++) if (list[j].final || !done(list[j])) return j;
    return list.length;
  }
  function next() { if (cur) enter(cur.i + 1); }
  function skip() {
    if (!cur) return;
    const step = steps(cur.path)[cur.i];
    if (step && !kept(step)) cur.ctx.data.skipped[step.id] = true;
    enter(cur.i + 1);
  }

  function check() {
    if (!cur || cur.hidden) return;
    guardPage();
    const list = steps(cur.path), step = list[cur.i];
    if (!step) return;
    const a = away(step);
    if (!a && !cur.ctx.justDone) {
      // a result an earlier step made is gone: back to that step (seen twice in a row, so a reload in progress
      // or a mod being opened doesn't count)
      const d = cur.ctx.data;
      if (d.pack && !packKnown(d.pack) && Store.state.packs && Store.state.packs.length) { d.pack = null; save(); }
      const j = firstMissing(cur.i);
      if (j >= 0 && (!list[j].noMod || !d.pack)) {
        if (cur.miss === j) { enter(j, GONE); return; }
        cur.miss = j;
      } else cur.miss = -1;
    }
    if (!a && !cur.already && !cur.ctx.justDone && !step.final && safeDone(step)) {
      cur.ctx.justDone = true;
      markDone(step); save();
      render();
      const at = cur.i;
      doneTimer = setTimeout(() => { if (cur && cur.i === at) enter(nextOpen(at)); }, 1100);
      return;
    }
    // a step's words, its target and its "Show me" depend on where you are: redraw the card when they change
    if (sig(step) !== cur.sig) render(); else place();
  }
  function sig(step) {
    try { const a = away(step); return [a ? a.text : "", val(step.title, cur.ctx), val(step.text, cur.ctx) || "", !!target(step), !!step.action, step.action ? step.action.label : ""].join("|"); } catch (e) { return ""; }
  }

  function finish() {
    const path = cur.path;
    cur = null; save(); hide(); changed();
    Prefs.set({ tourDone: Object.assign({}, Prefs.get("tourDone", {}), { [path]: true }) });
  }

  // ---------------------------------------------------------------- the page never scrolls, only its panels
  /** the page itself has no scroll bar (html and body hide their overflow), but scrollIntoView and focus() can still
      move it and push the top bar off screen: put it back */
  function guardPage() {
    const top = document.getElementById("top");
    if (!top || top.getBoundingClientRect().top >= 0) return;
    const hidden = (el) => el && getComputedStyle(el).overflowY === "hidden";
    if (!hidden(document.documentElement) && !hidden(document.body)) return;
    document.documentElement.scrollTop = 0; document.body.scrollTop = 0;
  }
  /** brings t into view by scrolling the panels it is in (down and across), never the page */
  function scrollPanel(t, minY) {
    let moved = false;
    const scrolls = (v) => v === "auto" || v === "scroll";
    for (let el = t.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el), er = el.getBoundingClientRect(), tr = t.getBoundingClientRect();
      if (scrolls(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && (tr.top < Math.max(er.top, minY) || tr.bottom > Math.min(er.bottom, innerHeight))) {
        el.scrollTop += tr.top + tr.height / 2 - (er.top + er.height / 2); moved = true;
      }
      if (scrolls(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && (tr.left < Math.max(er.left, 0) || tr.right > Math.min(er.right, innerWidth))) {
        el.scrollLeft += tr.left - er.left - 12; moved = true;
      }
    }
    return moved;
  }

  // ---------------------------------------------------------------- the coach mark, its card and the pill
  function hide() { for (const el of [ring, card, pill]) if (el) el.hidden = true; }
  function render() {
    if (!cur || cur.hidden) { hide(); return; }
    const list = steps(cur.path), step = list[cur.i], ctx = cur.ctx;
    cur.sig = sig(step);
    if (!ring) { ring = h("div", { class: "tour-ring", "aria-hidden": "true" }); document.body.append(ring); }
    if (!card) { card = h("section", { class: "tour-card", role: "dialog", "aria-live": "polite", "aria-label": "Guide" }); document.body.append(card); }
    if (!pill) { pill = h("button", { class: "tour-pill", title: "Show the guide" }); pill.onclick = () => { if (cur) { cur.collapsed = false; cur.forced = true; render(); } }; document.body.append(pill); }
    U().clear(card);
    const a = away(step);
    const total = list.filter((s) => !s.final).length;
    // the last card offers a way on when the mod isn't finished: then it isn't "All done"
    const n = step.final ? (step.action ? "End of the guide" : "All done") : `Step ${cur.i + 1} of ${total}`, title = val(step.title, ctx);
    const text = a ? a.text : val(step.text, ctx);
    const done = ctx.justDone || cur.already;
    const state = done ? h("p", { class: "tour-ok", text: ctx.justDone ? "✓ Done" : "✓ Already done" }) : null;
    const foot = h("div", { class: "tour-foot" });
    if (a) foot.append(h("button", { class: "primary", text: a.label, onclick: act(() => Promise.resolve(a.run()).then(check)) }));
    else if (!step.final) {
      if (done) foot.append(h("button", { class: "primary", "data-tour": "next", text: "Next", onclick: act(next) }));
      else {
        const action = step.action;
        if (action) foot.append(h("button", { class: "primary", "data-tour": "action", text: action.label, onclick: act(() => { action.run(ctx); check(); }) }));
        if (step.go && !target(step) && !staying(step) && !inMode(step)) foot.append(h("button", { text: step.goLabel || "Show me", title: "Take me to the place", onclick: act(() => { step.go(ctx); setTimeout(check, 60); }) }));
      }
    } else {
      const action = step.action;
      if (action) foot.append(h("button", { class: "primary", text: action.label, onclick: act(() => action.run(ctx)) }));
      foot.append(h("span", { class: "grow" }), h("button", { class: action ? "" : "primary", "data-tour": "finish", text: "Finish", onclick: act(() => finish()) }));
    }
    if (!step.final) {
      foot.append(h("span", { class: "tour-break" }));
      if (!step.required && !done) foot.append(h("button", { class: "quiet", "data-tour": "skip", text: "Skip step", onclick: act(skip) }));
      foot.append(h("button", { class: "quiet", text: "Resume later", title: "Hide the guide; Guide in the top bar or the home page brings it back here", onclick: act(later) }),
        h("button", { class: "quiet", text: "Exit tutorial", onclick: act(exit) }));
    }
    const small = h("button", { class: "tour-min", title: "Make the guide small (Esc)", "aria-label": "Make the guide small", text: "–", onclick: () => collapse() });
    card.append(...[
      h("div", { class: "tour-head" }, h("span", { class: "tour-n", text: n }), h("span", { class: "tour-path", text: cur.path === "ai" ? "With an AI assistant" : "By hand" }), small),
      h("h3", { text: title }),
      cur.note && !a ? h("p", { class: "tour-note-back", text: cur.note }) : null,
      text ? h("p", { class: "tour-text", text }) : null,
      !a && step.body ? step.body(ctx) : null,
      state, foot].filter(Boolean));
    pill.textContent = "";
    pill.append(h("span", { class: "tour-n", text: step.final ? "Guide" : `${cur.i + 1}/${total}` }), " " + title, h("span", { class: "tour-open", "aria-hidden": "true", text: " ▴" }));
    place();
    // again once the page has laid out what the step's action just drew
    requestAnimationFrame(place);
  }

  const box = (r, pad) => ({ l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad });
  const area = (a, b) => { const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), hh = Math.min(a.b, b.b) - Math.max(a.t, b.t); return w > 0 && hh > 0 ? w * hh : 0; };
  /** what the card must leave visible: the target, the fields the step asks for, what you are typing in, an open
      window or menu, and the top bar */
  function keepClear(step, t) {
    const out = [];
    const add = (el, pad) => {
      if (el && typeof el.getBoundingClientRect === "function") { if (visible(el)) out.push(box(el.getBoundingClientRect(), pad)); }
      else if (el && isFinite(el.left) && isFinite(el.top)) out.push(box(el, pad));   // a part of the screen
    };
    if (t) add(t, 10);
    try { for (const el of (step.avoid && step.avoid(cur.ctx)) || []) add(el, 6); } catch (e) { /* the step's page is gone */ }
    const f = document.activeElement;
    if (f && f !== document.body && !card.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) add(f, 6);
    for (const el of document.querySelectorAll(".md-back .md, details[open] > .tmenu-list, .sp")) add(el, 6);
    return out;
  }
  function place() {
    if (!cur || cur.hidden || !card) return;
    guardPage();
    const step = steps(cur.path)[cur.i];
    if (!step) return;
    const a = away(step), t = a ? null : target(step);
    // a new target off screen (far down a long panel) is brought into view once; after that the user scrolls freely
    if (t && t !== cur.shown) {
      cur.shown = t;
      const b = t.getBoundingClientRect(), topBar = document.getElementById("top");
      const minY = topBar ? topBar.getBoundingClientRect().bottom : 0;
      if ((b.top < minY + 4 || b.bottom > innerHeight - 10 || b.left < 0 || b.right > innerWidth) && scrollPanel(t, minY)) { guardPage(); requestAnimationFrame(place); return; }
    }
    if (t) {
      const r = t.getBoundingClientRect(), pad = 6;
      // glide only from one target to the next; scrolling, typing and resizing follow at once, with no lag
      if (t !== cur.ringEl && cur.ringEl && !ring.hidden) {
        ring.classList.add("glide"); clearTimeout(glideTimer);
        glideTimer = setTimeout(() => ring && ring.classList.remove("glide"), 220);
      }
      cur.ringEl = t;
      ring.hidden = false;
      Object.assign(ring.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
      cur.ringRect = [r.left, r.top, r.width, r.height].join();
    } else { ring.hidden = true; cur.ringEl = null; }

    // the room: under the top bar, left of the AI panel when it is open
    const topBar = document.getElementById("top"), panel = document.getElementById("aiPanel");
    const room = { l: 8, t: Math.max(8, (topBar && visible(topBar) ? topBar.getBoundingClientRect().bottom : 0) + 8), r: (panel && !panel.hidden && visible(panel) ? panel.getBoundingClientRect().left : innerWidth) - 8, b: innerHeight - 8 };
    const clear = keepClear(step, t);
    const fits = (x, y, w, hh) => { const r = { l: x, t: y, r: x + w, b: y + hh }; return clear.reduce((s, c) => s + area(r, c), 0); };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

    if (cur.collapsed && !cur.forced) return showPill(room, clear, fits);
    const cw = Math.min(step.wide ? 560 : 400, room.r - room.l);
    card.style.width = cw + "px";
    card.hidden = false;
    card.style.maxHeight = room.b - room.t + "px";
    const ch = Math.min(card.offsetHeight, room.b - room.t);
    const spots = [];
    const around = (r) => {
      const xl = clamp(r.l, room.l, room.r - cw), xr = clamp(r.r - cw, room.l, room.r - cw), yt = clamp(r.t, room.t, room.b - ch);
      spots.push([xl, r.b + 14], [xr, r.b + 14], [xl, r.t - 14 - ch], [xr, r.t - 14 - ch], [r.r + 14, yt], [r.l - 14 - cw, yt]);
    };
    if (t) around(box(t.getBoundingClientRect(), 0));
    // beside each thing to keep clear, then beside all of them
    for (const c of clear) around(c);
    if (clear.length > 1) around(clear.reduce((u, c) => ({ l: Math.min(u.l, c.l), t: Math.min(u.t, c.t), r: Math.max(u.r, c.r), b: Math.max(u.b, c.b) })));
    spots.push([room.r - cw, room.b - ch], [room.l, room.b - ch], [room.r - cw, room.t], [room.l, room.t]);
    const ok = ([x, y]) => x >= room.l && y >= room.t && x + cw <= room.r + 0.5 && y + ch <= room.b + 0.5;
    // where it was stays, while it still fits: the card doesn't jump around as you type
    let spot = cur.spot && cur.spot.w === cw && ok([cur.spot.x, cur.spot.y]) && !fits(cur.spot.x, cur.spot.y, cw, ch) ? [cur.spot.x, cur.spot.y] : null;
    if (!spot) spot = spots.filter(ok).find(([x, y]) => !fits(x, y, cw, ch)) || null;
    if (!spot && !cur.forced) return showPill(room, clear, fits);
    if (!spot) spot = spots.filter(ok).map((s) => [s, fits(s[0], s[1], cw, ch)]).sort((x, y) => x[1] - y[1]).map((x) => x[0])[0] || [room.r - cw, room.b - ch];
    cur.spot = { x: spot[0], y: spot[1], w: cw };
    pill.hidden = true;
    card.style.left = spot[0] + "px"; card.style.top = spot[1] + "px";
    card.classList.toggle("tour-near", !!t);
  }
  /** the card shrunk to a pill in a corner that covers nothing it must not */
  function showPill(room, clear, fits) {
    card.hidden = true;
    pill.hidden = false;
    const pw = pill.offsetWidth, ph = pill.offsetHeight;
    const spots = [[room.r - pw, room.b - ph], [room.l, room.b - ph], [room.r - pw, room.t], [room.l, room.t]];
    const s = spots.find(([x, y]) => !fits(x, y, pw, ph)) || spots[0];
    pill.style.left = s[0] + "px"; pill.style.top = s[1] + "px";
    pill.classList.toggle("tour-auto", !cur.collapsed);
  }
  function collapse() { if (!cur || cur.hidden) return; cur.collapsed = true; cur.forced = false; place(); }

  // ---------------------------------------------------------------- start, stop
  function start(path, at, data) {
    if (!steps(path).length) return;
    cur = { path, i: 0, hidden: false, ctx: { Store, data: fresh(data), base: {}, events: {} } };
    enter(at || 0);
  }
  function later() { if (!cur) return; cur.hidden = true; save(); hide(); changed(); }
  function exit() { cur = null; save(); hide(); changed(); }
  /** back on the tutorial: its mod open again, at the first step whose result is missing */
  async function resume() {
    if (cur) { cur.hidden = false; render(); changed(); return true; }
    const t = Prefs.get("tour");
    if (!t || !steps(t.path).length) return false;
    const data = fresh(t.data);
    if (data.pack && !packKnown(data.pack)) data.pack = null;
    else if (data.pack && !(Store.state.pack && Store.state.pack.dir === data.pack) && !Store.state.dirty) {
      try { await Store.loadPack(data.pack); } catch (e) { console.error(e); }
    }
    const at = Math.min(t.step || 0, steps(t.path).length - 1);
    cur = { path: t.path, i: at, hidden: false, ctx: { Store, data, base: {}, events: {} } };
    const j = firstMissing(at);
    enter(j >= 0 ? j : at, j >= 0 && j < at ? GONE : "");
    // and to the step's place in the Studio
    const st = cur && steps(cur.path)[cur.i];
    if (st && st.go && !cur.already && !staying(st) && !away(st)) { try { st.go(cur.ctx); } catch (e) { console.error(e); } }
    return true;
  }
  /** the other path, with what was made so far (the AI path's "I don't have an AI app") */
  function switchTo(path) {
    const data = cur ? cur.ctx.data : {};
    data.skipped = {};
    cur = { path, i: 0, hidden: false, ctx: { Store, data: fresh(data), base: {}, events: {} } };
    const list = steps(path), j = firstMissing(list.length);
    enter(j >= 0 ? j : list.length - 1);
  }
  /** to the first step whose result is missing, skipped ones too */
  function recover() {
    if (!cur) return;
    const j = firstMissing(steps(cur.path).length, true);
    if (j >= 0) enter(j);
  }

  window.Tour = {
    init(store) {
      Store = store;
      for (const ev of EVENTS) Store.on(ev, (d) => {
        if (!cur) return;
        cur.ctx.events[ev] = (cur.ctx.events[ev] || 0) + 1;
        if (ev === "mod-created" && d && d.dir) { cur.ctx.data.pack = d.dir; save(); }
        if (ev === "installed") { cur.ctx.data.did.installed = true; save(); }
        setTimeout(check, 0);
      });
      // a new window size can push the target off screen: bring it into view again, like a new target
      addEventListener("resize", () => { if (cur) cur.shown = null; place(); });
      // a click or a menu opening can change what the step points at: look again right away, not on the next tick
      const soon = () => { if (cur && !cur.hidden) setTimeout(check, 40); };
      document.addEventListener("click", soon, true);
      document.addEventListener("toggle", soon, true);
      document.addEventListener("scroll", () => { if (cur && !cur.hidden) place(); }, true);
      // Escape shrinks the card; a window or a menu that is open takes Escape first
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !cur || cur.hidden || (card && card.hidden)) return;
        if (document.querySelector(".md-back, details[open]") || e.defaultPrevented) return;
        collapse();
      }, true);
      timer = setInterval(check, 700);
      // the ring follows its target every frame (a panel growing as you type, a list opening): only reads, and
      // places again only when the target moved
      const follow = () => {
        if (cur && !cur.hidden && ring && !ring.hidden && cur.ringEl) {
          if (!cur.ringEl.isConnected) queueCheck();
          else { const r = cur.ringEl.getBoundingClientRect(); if ([r.left, r.top, r.width, r.height].join() !== cur.ringRect) place(); }
        }
        requestAnimationFrame(follow);
      };
      requestAnimationFrame(follow);
      // the page changed (a step's action drew something, a field appeared): look again on the next frame, not
      // on the next 0.7 s tick, so the ring moves to the new target right away
      const queueCheck = () => { if (checkQueued) return; checkQueued = true; requestAnimationFrame(() => { checkQueued = false; check(); }); };
      new MutationObserver((recs) => {
        if (!cur || cur.hidden) return;
        if (recs.some((m) => !(card && card.contains(m.target)) && !(pill && pill.contains(m.target)) && m.target !== ring)) queueCheck();
      }).observe(document.body, { childList: true, subtree: true });
      document.addEventListener("input", () => { if (cur && !cur.hidden) queueCheck(); }, true);
    },
    start, resume, later, exit, switchTo, recover,
    active: () => cur,
    /** the saved place, when the tutorial was left with Resume later or the app was closed: { path, step, total } */
    saved() { const t = Prefs.get("tour"); return t && steps(t.path).length ? { path: t.path, step: t.step || 0, total: steps(t.path).filter((s) => !s.final).length } : null; },
    onChange(fn) { listeners.push(fn); },
    refresh: () => { if (cur) render(); },
  };
})();
