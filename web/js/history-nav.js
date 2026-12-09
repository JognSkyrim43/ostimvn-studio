/* The browser's Back and Forward inside the Studio: each step (Home, Quests, Stories, Play) and each mod opened is an
   entry in the page's history (same address), so Back goes to the step before instead of leaving the page. Before
   Back or Forward opens another mod, the open one is saved (js/autosave.js). Back from the first entry leaves the
   page as usual; what is unsaved then is saved on the way out, and the browser asks first if anything still is.
   window.HistoryNav.init(Store). */
(function () {
  "use strict";
  let Store = null, popping = false, timer = 0;
  const here = () => ({ osv: 1, mode: Store.state.mode, dir: Store.state.pack ? Store.state.pack.dir : "" });
  const same = (a, b) => !!a && !!b && a.mode === b.mode && a.dir === b.dir;

  function record() {
    timer = 0;
    if (popping) return;
    const st = here(), cur = history.state;
    if (same(cur, st)) return;
    try {
      if (cur && cur.osv) history.pushState(st, "", location.href);
      else history.replaceState(st, "", location.href);
    } catch (e) { /* history not writable (a sandboxed frame) */ }
  }
  // a mod opened and its first step shown come together: one entry for both
  const soon = () => { if (!timer) timer = setTimeout(record, 0); };

  async function onPop(e) {
    const st = e.state;
    if (!st || !st.osv) return;
    popping = true;
    try {
      const cur = Store.state.pack ? Store.state.pack.dir : "";
      if (st.dir && st.dir !== cur && (Store.state.packs || []).some((p) => p.dir === st.dir)) {
        if (window.Autosave) await Autosave.flush();
        if (!Store.state.dirty) await Store.loadPack(st.dir);
      }
      const mode = Store.state.pack || st.mode === "home" ? st.mode : "home";
      Store.setMode(mode);
    } finally {
      // the mode and pack events above come back through soon(): the entry is already right
      setTimeout(() => { popping = false; const s2 = here(); if (!same(history.state, s2)) try { history.replaceState(s2, "", location.href); } catch (e2) { /* as above */ } }, 0);
    }
  }

  window.HistoryNav = {
    init(store) {
      Store = store;
      Store.on("mode", soon);
      Store.on("pack", soon);
      addEventListener("popstate", onPop);
    },
  };
})();
