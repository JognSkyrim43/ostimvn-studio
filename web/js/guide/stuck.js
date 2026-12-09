/* Stories that can get stuck in game: a scene step the player can reach that shows nothing to click. The overlay's
   Next button shows only with a line on screen, so a step with no line and no choices never moves on, even when it is
   the story's end (view/js/director.js). Also a step that goes nowhere, or to a step that doesn't exist.
   Used by the tutorial (a step finishes only on a story that can't get stuck) and by Export as mod (a warning).
   window.OsvStuck: story(script) -> [{ beat, why }], all() -> [{ id, title, beat, why }], warning() -> Node | null. */
(function () {
  "use strict";
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  /** some text in any language: the game falls back to another language when the player's is missing */
  const anyText = (v) => (typeof v === "string" ? v.trim() !== "" : isObj(v) && Object.values(v).some((x) => typeof x === "string" && x.trim()));

  function story(s) {
    const out = [];
    if (!isObj(s) || !isObj(s.beats)) return out;
    const beats = s.beats, start = s.start && beats[s.start] ? s.start : Object.keys(beats)[0];
    if (!start) return out;
    const seen = new Set([start]), todo = [start];
    while (todo.length) {
      const id = todo.shift(), b = beats[id];
      if (!isObj(b)) { out.push({ beat: id, why: "is empty" }); continue; }
      const lines = Array.isArray(b.say) && b.say.some((l) => l && anyText(l.text));
      const choices = Array.isArray(b.choices) ? b.choices.filter(Boolean) : [];
      const next = [];
      if (choices.length) {
        choices.forEach((c) => { if (!c.next || !beats[c.next]) out.push({ beat: id, why: "has a choice that goes nowhere" }); else next.push(c.next); });
        if (!choices.some((c) => anyText(c.text))) out.push({ beat: id, why: "has choices with no words" });
      } else {
        if (!lines) out.push({ beat: id, why: "has no lines, so the game shows nothing to click" });
        for (const target of CheckCore.nextTargets(b.next)) { if (beats[target]) next.push(target); else out.push({ beat: id, why: "goes on to a scene step that doesn't exist" }); }
        if (!next.length && b.next == null && !b.end) out.push({ beat: id, why: "doesn't go on and doesn't end" });
      }
      for (const n of next) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    }
    return out;
  }

  function all() {
    const S = window.Store, list = [];
    if (!S || !S.state.pack) return list;
    const scripts = S.scripts();
    for (const [id, s0] of Object.entries(scripts)) {
      // a version can leave out what it shares with its story: check what plays
      const s = window.CheckCore && CheckCore.effective && isObj(s0) ? CheckCore.effective(scripts, s0) : s0;
      const t = s && s.title, title = typeof t === "string" ? t : isObj(t) ? Object.values(t).find(Boolean) || id : id;
      for (const p of story(s)) list.push(Object.assign({ id, title }, p));
    }
    return list;
  }

  /** the Export window's warning: the first stuck place, and how many more */
  function warning() {
    const l = all();
    if (!l.length || !window.BuildUtil) return null;
    const f = l[0], more = l.length - 1;
    return BuildUtil.h("p", { class: "wn osv-stuck", text: `"${f.title}" can get stuck in game: its scene step "${f.beat}" ${f.why}. Fix it in Stories before you share the mod.` + (more ? ` (${more} more place${more > 1 ? "s" : ""} like it.)` : "") });
  }

  window.OsvStuck = { story, all, warning };
})();
