/* Undo and redo in Stories and Quests (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, and the Undo / Redo buttons in the top bar).
   Snapshot based: after every change (Store "change" and "quests"; one entry for all the changes of one action), the
   pack's files and quests as JSON (Store.snapshot). Typing into one field merges into one entry while the keys come
   less than a second apart. A change can carry a label ("AI: added the beat 'talk'"; the live MCP, a reload from
   disk): the buttons' tooltips and the status line name it.
   Undo puts the previous snapshot back (Store.restoreFiles: the files that differ from the saved ones are dirty again)
   and selects the script and beat the undone change was made at; redo selects where it left off.
   BuildHistory.init(Store, { reveal(scriptId, beatId, focusKey) }); undo(), redo(), canUndo(), canRedo(),
   onState(fn: { undo, redo, undoLabel, redoLabel }), reset(), flush(), labels(), labelTop(label). */
(function () {
  "use strict";
  const CAP = 200, MERGE_MS = 1000;
  let Store = null, hooks = {}, stack = [], at = -1, pending = null, restoring = false, lastSel = null;
  const listeners = [];
  const sel = () => ({ scriptId: Store.state.scriptId, beatId: Store.state.beatId });
  const labels = () => ({ undoLabel: pending ? pending.label || "" : at > 0 ? stack[at].label || "" : "", redoLabel: !pending && at < stack.length - 1 ? stack[at + 1].label || "" : "" });
  const emit = () => listeners.forEach((fn) => { try { fn(Object.assign({ undo: canUndo(), redo: canRedo() }, labels())); } catch (e) { console.error(e); } });
  const canUndo = () => !!pending || at > 0;
  const canRedo = () => !pending && at < stack.length - 1;

  function reset() {
    pending = null;
    stack = Store.state.pack ? [{ files: Store.snapshot(), before: sel(), after: sel(), typing: null, t: 0 }] : [];
    at = stack.length - 1; lastSel = sel(); emit();
  }
  // a change: one entry per action (the changes of one event come together); typing into the same field within a
  // second of the last key goes into the same entry
  function onChange(data) {
    if (restoring || !Store.state.pack || (data && data.restore)) return;
    const ev = window.event, t = ev && ev.target;
    const label = data && data.label;
    const typing = !label && ev && ev.type === "input" && t && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(checkbox|radio)$/.test(t.type))) ? t : null;
    if (!pending) { pending = { before: lastSel || sel(), typing, label }; setTimeout(commit, 0); emit(); }
    else { if (pending.typing !== typing) pending.typing = null; if (label) pending.label = label; }
  }
  function commit() {
    const p = pending; pending = null;
    if (!p || !Store.state.pack) return;
    const files = Store.snapshot(), now = Date.now(), top = stack[at];
    if (top && files === top.files) { lastSel = sel(); emit(); return; }
    stack.length = at + 1;   // a new change drops what could be redone
    if (p.typing && at > 0 && top.typing === p.typing && p.typing.isConnected && now - top.t < MERGE_MS) Object.assign(top, { files, after: sel(), t: now });
    else {
      stack.push({ files, before: p.before, after: sel(), typing: p.typing, t: now, label: p.label || "" });
      if (stack.length > CAP) stack.splice(0, stack.length - CAP);
      at = stack.length - 1;
    }
    lastSel = sel(); emit();
  }
  function flush() {
    if (window.BuildScenePick && BuildScenePick.isOpen()) BuildScenePick.close();   // its last edits become an entry
    if (pending) commit();
  }

  function snapshot() {
    flush();
    return { at, stack: stack.map((entry) => ({ ...entry, typing: null })) };
  }

  function resume(saved) {
    // A settings trip can outlast an edit from another Studio window or tool.
    if (!saved?.stack?.[saved.at] || saved.stack[saved.at].files !== Store.snapshot()) return;
    ({ stack, at } = saved);
    lastSel = sel();
    emit();
  }
  function apply(files, want) {
    const ae = document.activeElement, key = ae && ae.dataset ? ae.dataset.key || "" : "";
    restoring = true;
    try {
      Store.restoreFiles(files);
      const all = Store.scripts();
      const sid = want && all[want.scriptId] ? want.scriptId : all[Store.state.scriptId] ? Store.state.scriptId : Object.keys(all)[0] || "";
      const s = all[sid];
      const bid = s && s.beats && want && s.beats[want.beatId] ? want.beatId : (s && s.start) || "";
      // select again so every view redraws from the restored objects
      Store.state.scriptId = "\u0000"; Store.state.beatId = "";
      Store.select(sid, bid);
      if (hooks.reveal) hooks.reveal(sid, bid, key);
    } finally { restoring = false; }
    lastSel = sel(); emit();
  }
  // -> false, or the entry undone / redone ({ label })
  function undo() {
    flush();
    if (at <= 0) return false;
    const undone = stack[at--];
    apply(stack[at].files, undone.before);
    return { label: undone.label || "" };
  }
  function redo() {
    flush();
    if (at >= stack.length - 1) return false;
    const e = stack[++at];
    apply(e.files, e.after);
    return { label: e.label || "" };
  }

  function onKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k !== "z" && k !== "y") return;
    // build mode only; the text windows and the scene picker keep the fields' own undo
    if ((Store.state.mode !== "build" && Store.state.mode !== "quest") || document.querySelector(".md-back") || (e.target && e.target.closest && e.target.closest(".sp"))) return;
    e.preventDefault();
    const done = k === "y" || e.shiftKey ? redo() : undo();
    const st = document.getElementById("status");
    if (st) st.textContent = done ? (k === "y" || e.shiftKey ? "Redone" : "Undone") + (done.label ? ": " + done.label + "." : ".") : k === "y" || e.shiftKey ? "Nothing to redo." : "Nothing to undo.";
  }

  window.BuildHistory = {
    init(store, h) {
      Store = store; hooks = h || {};
      Store.on("pack", reset);
      Store.on("change", onChange);
      Store.on("quests", onChange);
      Store.on("script", () => { if (!pending && !restoring) lastSel = sel(); });
      Store.on("beat", () => { if (!pending && !restoring) lastSel = sel(); });
      addEventListener("keydown", onKey);
      reset();
    },
    undo, redo, canUndo, canRedo, reset, flush, labels, snapshot, resume,
    /** names the newest entry (the live MCP: one entry per AI action) */
    labelTop(label) { flush(); if (at > 0) { stack[at].label = label; emit(); } },
    onState(fn) { listeners.push(fn); },
    size: () => ({ at, length: stack.length }),
  };
})();
