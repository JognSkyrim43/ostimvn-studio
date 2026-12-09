/* The Studio's own choices that outlive a session: how you work ("guide": "ai" | "hand" | "skip"), where the tutorial
   was left ("tour"), the author of your mods, Follow AI. In the desktop app they live in its settings
   (POST /api/app/prefs); without the app's server (a page opened another way), in this browser's localStorage. */
(function () {
  "use strict";
  const KEY = "osv.studio.prefs";
  let cache = null;
  const local = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
  window.Prefs = {
    /** call after Store.loadApp() */
    init() { cache = Object.assign({}, local(), (window.Store && Store.app && Store.app.prefs) || {}); return cache; },
    get(k, dflt) { if (!cache) Prefs.init(); return k in cache ? cache[k] : dflt; },
    /** sets one or more keys (null removes one) */
    async set(obj) {
      if (!cache) Prefs.init();
      for (const [k, v] of Object.entries(obj)) { if (v == null) delete cache[k]; else cache[k] = v; }
      if (window.Store && Store.app) {
        try { await Store.api("/api/app/prefs", obj); return; } catch (e) { console.warn("prefs not saved in the app:", e.message); }
      }
      try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) { /* private window: kept for this session */ }
    },
  };
})();
