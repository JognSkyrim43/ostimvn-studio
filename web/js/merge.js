/* Three-way merge of a pack file (a script file, quests.json) when it changed in two places: here (unsaved) and on
   disk (another Studio window, a text editor, the MCP tools). base is the file as this window last loaded or saved
   it. Objects merge key by key, so two windows that edit different stories, or different fields of one story, both
   keep their work; a value changed differently on both sides (or changed on one side and deleted on the other) is a
   conflict and is left for the person to decide. Arrays and plain values are compared whole.
   StudioMerge.merge(base, mine, theirs) -> { value, conflicts: ["path/to/key", ...] } (value takes "mine" where they
   conflict). Plain script in the page, a CommonJS module in node (tools/test-studio-safety.js). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StudioMerge = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);

  function merge(base, mine, theirs) {
    const conflicts = [];
    const value = walk(base, mine, theirs, "", conflicts);
    return { value, conflicts };
  }
  function walk(base, mine, theirs, at, conflicts) {
    if (same(mine, theirs)) return mine;
    if (same(base, mine)) return theirs;
    if (same(base, theirs)) return mine;
    if (!(isObj(mine) && isObj(theirs))) { conflicts.push(at || "(whole file)"); return mine; }
    const b = isObj(base) ? base : {}, out = {};
    // mine's key order first (in a script file the order is the order versions are tried in), then keys new on disk
    const keys = Object.keys(mine).concat(Object.keys(theirs).filter((k) => !has(mine, k)));
    for (const k of keys) {
      const path = at ? at + "/" + k : k;
      const inB = has(b, k), inM = has(mine, k), inT = has(theirs, k);
      if (inM && inT) { out[k] = walk(inB ? b[k] : undefined, mine[k], theirs[k], path, conflicts); continue; }
      if (inM) {
        // gone on disk: deleted there, unless it is new here
        if (!inB) out[k] = mine[k];
        else if (!same(b[k], mine[k])) { conflicts.push(path); out[k] = mine[k]; }
        continue;
      }
      // only on disk: new there, or deleted here
      if (!inB) out[k] = theirs[k];
      else if (!same(b[k], theirs[k])) { conflicts.push(path); out[k] = theirs[k]; }
    }
    return out;
  }
  return { merge, same };
});
