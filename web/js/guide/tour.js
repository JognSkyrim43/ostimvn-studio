/* The tutorial: a panel and highlights in the Studio ("Step 3 of 9", Next, Skip step, Resume later, Exit tutorial). A step
   finishes when the thing it asks for is really there; then the card says so and moves on (or Next does). The steps
   are data, one file per path (js/guide/steps-hand.js, js/guide/steps-ai.js: window.OsvTourSteps[path]); this file
   only runs them.
   A step: { id, title (string | (ctx) -> string), text (string | (ctx) -> string), body?(ctx) -> Node,
             target? (css | () -> Element), stay?(ctx) (you are in the right place with nothing to ring: no "Show me"),
             mode? (the Studio mode or modes the step works in: there "Show me" has nowhere to go), go?(ctx) (takes you to the place), goLabel?, start?(ctx), done(ctx) -> bool, onDone?(ctx),
             action?: { label, run(ctx) }, once? (its result is an event: kept in data.did once seen),
             kept?(ctx) (is its result still there; default: done, or data.did for a once step), required? (no Skip),
             noMod? (runs without the tutorial's mod open), story? (works on the tutorial's story), final? }
   ctx: { Store, data (kept with the progress: pack, story, did, skipped, backFrom), base (set at the step's start),
          events: { name: count since start } }.
   The guide uses a dock below the editor, with a highlight on the current control. It reopens its mod on resume
   and offers to recover missing work. Escape minimizes the guide.
   Progress is kept in Prefs "tour": { path, step, data }, so Resume later and the next launch continue there.
   window.Tour: start(path), resume(), exit(), later(), active(), saved(), switchTo(path), recover(), onChange(fn). */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  const EVENTS = ["pack", "change", "quests", "mode", "play", "script", "beat", "saved", "exported", "installed", "ai-call", "quest-preview", "mod-created", "follow-ai", "packs"];
  let Store, cur = null, ring = null, card = null, pill = null, doneTimer = 0, checkQueued = false;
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
    const modal = [...document.querySelectorAll(".md-back .md, .sp")].filter(visible).at(-1);
    if (!t || (modal && !modal.contains(t))) return null;
    const folded = t.closest("details:not([open])");
    return visible(t) || folded && visible(folded) ? t : null;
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
    cur.i = i; cur.note = note || ""; cur.collapsed = false; cur.miss = -1; cur.entered = now(); cur.shown = null;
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
  /** the guide goes back from step `from` because what an earlier one made is gone: remember where you were */
  function wentBack(from) { cur.ctx.data.backFrom = Math.max(from, cur.ctx.data.backFrom || 0); }
  /** the step after this one. On the way back to where you were, the steps you already passed whose results are
      still there are not shown a second time */
  function onward() {
    const d = cur.ctx.data, list = steps(cur.path);
    let i = cur.i + 1;
    while (i < d.backFrom && kept(list[i])) i++;
    if (i >= d.backFrom) delete d.backFrom;
    enter(i);
  }
  function next() { if (cur) onward(); }
  function advanceAfter(delay) {
    const active = cur, at = cur.i;
    doneTimer = setTimeout(() => {
      if (cur === active && !cur.hidden && cur.i === at) next();
    }, delay);
  }
  function skip() {
    if (!cur) return;
    const step = steps(cur.path)[cur.i];
    if (step && !safeDone(step)) cur.ctx.data.skipped[step.id] = true;
    onward();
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
      const j = firstMissing(cur.i);
      if (j >= 0 && (!list[j].noMod || !d.pack || !packKnown(d.pack))) {
        if (cur.miss === j) { wentBack(cur.i); enter(j, GONE); return; }
        cur.miss = j;
      } else cur.miss = -1;
    }
    if (!a && !cur.already && !cur.ctx.justDone && !step.final && safeDone(step)) {
      cur.ctx.justDone = true;
      markDone(step); save();
      render();
      advanceAfter(850);
      return;
    }
    // a step's words, its target and its "Show me" depend on where you are: redraw the card when they change
    if (sig(step) !== cur.sig) render(); else place();
  }
  function sig(step) {
    try { const a = away(step); return [a ? a.text : "", val(step.title, cur.ctx), val(step.text, cur.ctx) || "", !!target(step), step.action?.label || ""].join("|"); } catch (e) { return ""; }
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
  function hide() {
    for (const el of [ring, card, pill]) if (el) el.hidden = true;
    document.body.style.removeProperty("--tour-height");
  }
  function render() {
    if (!cur || cur.hidden) { hide(); return; }
    const list = steps(cur.path), step = list[cur.i], ctx = cur.ctx;
    cur.sig = sig(step);
    if (!ring) { ring = h("div", { class: "tour-ring", "aria-hidden": "true" }); document.body.append(ring); }
    if (!card) {
      card = h("section", { class: "tour-card", "aria-live": "polite", "aria-label": "Guide" });
      document.body.append(card);
      new ResizeObserver(place).observe(card);
    }
    if (!pill) { pill = h("button", { class: "tour-pill", title: "Show the guide" }); pill.onclick = () => { if (cur) { cur.collapsed = false; render(); } }; document.body.append(pill); }
    U().clear(card);
    const a = away(step);
    const total = list.filter((s) => !s.final).length;
    // the last card offers a way on when the mod isn't finished: then it isn't "All done"
    const n = step.final ? (step.action ? "End of the guide" : "All done") : `Step ${cur.i + 1} of ${total}`, title = val(step.title, ctx);
    const done = ctx.justDone || cur.already;
    const text = a ? a.text : done ? "" : val(step.text, ctx);
    const state = done ? h("p", { class: "tour-ok", text: ctx.justDone ? "✓ Done" : step.alreadyText || "✓ Already done" }) : null;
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
    const small = h("button", { class: "tour-min", title: "Minimize the guide (Esc)", text: "Minimize", onclick: collapse });
    card.append(...[
      h("div", { class: "tour-head" }, h("span", { class: "tour-n", text: n }), h("span", { class: "tour-path", text: cur.path === "ai" ? "With an AI assistant" : "By hand" }), small),
      h("h3", { text: title }),
      cur.note && !a ? h("p", { class: "tour-note-back", text: cur.note }) : null,
      text ? h("p", { class: "tour-text", text }) : null,
      !a && !ctx.justDone && step.body ? step.body(ctx) : null,
      state, foot].filter(Boolean));
    pill.textContent = "";
    pill.append(h("span", { class: "tour-n", text: step.final ? "Guide" : `${cur.i + 1}/${total}` }), " " + title, h("span", { class: "tour-open", "aria-hidden": "true", text: " ▴" }));
    place();
    // again once the page has laid out what the step's action just drew
    requestAnimationFrame(place);
  }

  function place() {
    if (!cur || cur.hidden || !card) return;
    card.hidden = cur.collapsed;
    pill.hidden = !cur.collapsed;
    const edge = cur.collapsed ? pill : card;
    document.body.style.setProperty("--tour-height", edge.offsetHeight + "px");
    const step = steps(cur.path)[cur.i];
    const t = !away(step) && !cur.ctx.justDone && !cur.already && target(step);
    if (!t) { ring.hidden = true; cur.ringEl = null; return; }
    if (t !== cur.shown) {
      cur.shown = t;
      const folded = t.closest("details:not([open])");
      if (folded && !folded.querySelector("summary")?.contains(t)) U().reveal(t);
      const minY = document.getElementById("top").offsetHeight;
      if (!document.querySelector(".md-back .md, .sp") && inMode(step)) {
        for (const field of step.avoid?.(cur.ctx) || []) {
          if (field.nodeType === 1 && !field.contains(t)) scrollPanel(field, minY);
        }
      }
      scrollPanel(t, minY);
      guardPage();
    }
    const r = t.getBoundingClientRect();
    cur.ringEl = t;
    cur.ringRect = [r.left, r.top, r.width, r.height].join();
    // A scrolled-out control must not leave a ring on top of another control.
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    ring.hidden = !hit || !t.contains(hit);
    if (!ring.hidden) Object.assign(ring.style, { left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px" });
  }
  function collapse() { if (!cur || cur.hidden) return; cur.collapsed = true; place(); }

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
    if (j >= 0) wentBack(at);
    enter(j >= 0 ? j : at, j >= 0 ? GONE : "");
    // and to the step's place in the Studio
    const st = cur && steps(cur.path)[cur.i];
    if (st && st.go && !cur.already && !staying(st) && !away(st)) { try { st.go(cur.ctx); } catch (e) { console.error(e); } }
    return true;
  }
  /** the other path, with what was made so far (the AI path's "I don't have an AI app") */
  function switchTo(path) {
    const data = cur ? cur.ctx.data : {};
    data.skipped = {};
    delete data.backFrom;   // the other path counts its own steps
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
        if (ev === "mod-created" && d?.dir && steps(cur.path)[cur.i].id === "mod") { cur.ctx.data.pack = d.dir; save(); }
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
        if (document.querySelector(".md-back, .sp, .tmenu[open], .bmenu[open], .pl-more[open]") || e.defaultPrevented) return;
        collapse();
      }, true);
      setInterval(check, 700);
      // the ring follows its target every frame (a panel growing as you type, a list opening): only reads, and
      // places again only when the target moved
      const follow = () => {
        if (cur && !cur.hidden && cur.ringEl) {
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
      document.addEventListener("focusin", soon);
      document.addEventListener("focusout", soon);
    },
    start, resume, later, exit, switchTo, recover,
    active: () => cur,
    /** the saved place, when the tutorial was left with Resume later or the app was closed: { path, step, total } */
    saved() { const t = Prefs.get("tour"); return t && steps(t.path).length ? { path: t.path, step: t.step || 0, total: steps(t.path).filter((s) => !s.final).length } : null; },
    onChange(fn) { listeners.push(fn); },
    refresh: () => { if (cur) render(); },
  };
})();
