/* Keeping the work: autosave, the Save button's state, other windows, and leaving the page.
   - Every change is written to disk a moment after the typing stops (and at the latest a few seconds into a long run
     of typing), a new mod right away, and everything before the page closes, hides, or opens another mod.
   - The Save button shows autosave progress and failures. Interrupted requests are retried automatically.
   - Another Studio window that saves the same mod tells this one (BroadcastChannel), which loads the change right
     away (Store.watch: files nobody edited here are taken, files edited in both are merged, js/merge.js). The views
     draw again from what was loaded ("reload"), keeping the field being typed in. Edits to the same thing in both
     windows are a conflict: a note under the top bar offers "Keep mine" or "Take theirs".
   - The status line belongs to the open mod: it is cleared when another mod opens.
   window.Autosave: init(Store), flush() -> Promise (true when everything is on disk), paint(), state(). */
(function () {
  "use strict";
  const QUIET_MS = 350, MAX_MS = 2500, RETRY_MS = 2000;
  let Store = null, timer = 0, first = 0, failed = "", retrying = false, active = null, channel = null;
  const $ = (id) => document.getElementById(id);
  const editable = () => { const p = Store.state.pack; return !!p && p.editable !== false && !(Store.state.packs || []).some((x) => x.dir === p.dir && x.editable === false); };

  function state() {
    if (!Store || !Store.state.pack) return "saved";
    if (active || Store.isSaving()) return "saving";
    if (Store.conflicts().length && Store.state.dirty) return "conflict";
    if (failed && Store.state.dirty) return "failed";
    return Store.state.dirty ? "unsaved" : "saved";
  }
  /** the Save button from state() */
  function paint() {
    const b = $("save"); if (!b) return;
    const st = state();
    const words = { saved: ["Saved", "Everything is saved"], saving: ["Saving…", "Writing your changes to disk"],
      unsaved: ["Autosave pending", "Your changes will save automatically. Click to save now."],
      conflict: ["Resolve save conflict", "Choose which version to keep in the notice below."],
      failed: [retrying ? "Save interrupted · retrying" : "Save failed · retry", failed] }[st];
    b.textContent = words[0]; b.title = words[1];
    b.disabled = st === "saved" || st === "saving" || st === "conflict";
    b.dataset.state = st;
  }
  function soon() {
    if (!Store.state.pack || !editable()) { paint(); return; }
    const now = Date.now();
    if (!first) first = now;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(QUIET_MS, first + MAX_MS - now)));
    paint();
  }
  function run() {
    if (active) return active;
    active = write().finally(() => { active = null; paint(); });
    paint();
    return active;
  }
  async function write() {
    clearTimeout(timer); timer = 0; first = 0;
    const p = Store.state.pack;
    if (!p || !Store.state.dirty || !editable()) { paint(); return !Store.state.dirty; }
    try {
      const r = await Store.save({ auto: true });
      failed = ""; retrying = false;
      if (r.some((x) => !x.skipped) && channel) channel.postMessage({ dir: p.dir, saved: r.filter((x) => !x.skipped).map((x) => x.file) });
    } catch (e) {
      failed = e.message || String(e);
      retrying = e instanceof TypeError || e.status >= 500;
    }
    // changes made while it was saving get their own save
    if (Store.state.pack === p && Store.state.dirty && !Store.conflicts().length) {
      if (retrying) { clearTimeout(timer); timer = setTimeout(run, RETRY_MS); }
      else if (!failed) soon();
    }
    return !Store.state.dirty;
  }
  /** saves now; -> true when nothing is left unsaved */
  async function flush() {
    if (!Store || !Store.state.pack) return true;
    if (window.BuildHistory) BuildHistory.flush();
    if (active) await active;
    if (!Store.state.dirty) return true;
    if (!editable()) return false;
    return run();
  }
  const say = (t) => { const s = $("status"); if (s) s.textContent = t; };

  // ---------------------------------------------------------------- loaded from disk: draw again, keep the field
  /** where the focused field is: its data-key, or its place among the fields of the visible mode */
  function focusSpot() {
    const a = document.activeElement;
    if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return null;
    const root = a.closest("#build, #quest, #play"); if (!root) return null;
    const all = [...root.querySelectorAll("input, textarea, select")];
    return { root: root.id, key: a.dataset.key || "", i: all.indexOf(a), tag: a.tagName, start: a.selectionStart, end: a.selectionEnd };
  }
  function refocus(s) {
    if (!s) return;
    const root = $(s.root); if (!root) return;
    let el = s.key ? root.querySelector(`[data-key="${CSS.escape(s.key)}"]`) : null;
    if (!el) { const all = [...root.querySelectorAll("input, textarea, select")]; el = all[s.i] && all[s.i].tagName === s.tag ? all[s.i] : null; }
    if (!el) return;
    el.focus({ preventScroll: true });
    if (s.start != null && el.setSelectionRange) try { el.setSelectionRange(s.start, s.end); } catch (e) { /* not a text field */ }
  }
  function redraw() {
    const spot = focusSpot();
    const doc = document.querySelector(".bl-doc"), top = doc ? doc.scrollTop : 0;
    const all = Store.scripts(), sid = all[Store.state.scriptId] ? Store.state.scriptId : Object.keys(all)[0] || "";
    const s = all[sid], bid = s && s.beats && s.beats[Store.state.beatId] ? Store.state.beatId : (s && s.start) || "";
    // select again so every view draws from the loaded objects (as undo does, js/build/history.js)
    Store.state.scriptId = "\u0000"; Store.state.beatId = "";
    Store.select(sid, bid);
    if (doc) doc.scrollTop = top;
    // Quest mode draws again on the "change" that follows
    setTimeout(() => refocus(spot), 0);
  }

  // ---------------------------------------------------------------- changed on disk and here
  function showConflicts(list) {
    const old = $("diskNote");
    if (old && old.dataset.files === list.join("|")) return;
    if (old) old.remove();
    if (!list.length) return;
    const { h, confirmBox } = BuildUtil;
    const keep = h("button", { text: "Keep mine", title: "Write this window's version over the other one", onclick: async () => {
      const ask = Store.confirmOverwrite;
      Store.confirmOverwrite = async () => true;
      try { await Store.save(); showConflicts([]); } catch (e) { say("Not saved: " + e.message); } finally { Store.confirmOverwrite = ask; }
      paint();
    } });
    const take = h("button", { text: "Take theirs", title: "Load the other window's version and drop the changes made here", onclick: async () => {
      if (!(await confirmBox("Take theirs", `${list.join(", ")} was changed in another window or program too. Take that version and drop the changes made here?`, "Take theirs", "Cancel"))) return;
      for (const f of list) await Store.takeDisk(f);
      paint();
    } });
    // under the top bar, not in it: the bar has no room left for it at common widths
    document.body.append(h("div", { id: "diskNote", class: "disk-note", role: "alert", "data-files": list.join("|"),
      style: "position:fixed;top:52px;right:12px;z-index:60;background:var(--panel2);border:1px solid var(--acc);border-radius:6px;padding:6px 10px;box-shadow:0 8px 24px rgba(0,0,0,.45)" },
      `Another window changed the same text (${list.join(", ")}). Which one stays? `, keep, " ", take));
  }

  window.Autosave = {
    init(store) {
      Store = store;
      let hadConflicts = false;
      Store.on("change", soon);
      Store.on("quests", soon);
      Store.on("saved", paint);
      Store.on("pack", () => { failed = ""; retrying = false; hadConflicts = false; clearTimeout(timer); first = 0; say(""); showConflicts([]); paint(); });
      // a new mod is written as soon as it is made (its first story and quest are made in memory)
      Store.on("mod-created", () => { setTimeout(flush, 0); });
      Store.on("reload", redraw);
      Store.on("disk", (d) => {
        if (d.taken.length) say("Loaded changes made in another window.");
        const conflicts = d.conflicts || [];
        showConflicts(conflicts);
        if (hadConflicts && !conflicts.length && Store.state.dirty) soon();
        hadConflicts = !!conflicts.length;
        paint();
      });
      if (typeof BroadcastChannel === "function") {
        channel = new BroadcastChannel("osv-studio");
        channel.onmessage = (e) => { const d = e.data || {}; if (Store.state.pack && d.dir === Store.state.pack.dir) Store.watch(); };
      }
      addEventListener("online", () => { if (retrying) run(); });
      addEventListener("focus", () => {
        if (retrying) run();
        else if (Store.state.pack) Store.watch();
      });
      // the page is going away or out of sight: write what is left
      addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
      addEventListener("beforeunload", () => {
        if (Store.state.dirty) {
          Store.leaving = true;
          flush();
          setTimeout(() => { Store.leaving = false; }, 0);
        }
      });
      addEventListener("pagehide", () => { Store.leaving = true; flush(); });
      addEventListener("pageshow", () => { Store.leaving = false; });
      paint();
    },
    flush, paint, state,
  };
})();
