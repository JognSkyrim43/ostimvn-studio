/* Translations of a script pack (docs/reference.md, "Text and translations"). A pack has one main language
   (pack.json "language", default "en"): every text is written in it. A translation is that text in another language,
   in the same { lang: text } map. UMD: the global TranslateCore in the browser, require() in node (the MCP tools).

   mainOf(meta)                          -> the pack's main language ("en" when pack.json has none)
   entries(scripts, { main, lang, meta }) -> [{ key, scriptId, beatId, kind, index, who, source, text, status }]
     every text of the pack (titles, cast role names, lines, prompts, choices) in story order, with its main-language text (source),
     its text in `lang` and its status: "missing" (no translation), "outdated" (the main text changed after it was
     translated), "done"; "nomain" when the main text itself is empty (nothing to translate yet).
   summary(list)                          -> { total, done, missing, outdated }
   languages(scripts, main)               -> the languages the texts have besides the main one, sorted
   record(meta, scripts, { main, lang, confirm }) -> the new pack.json "translatedFrom"
     pack.json "translatedFrom": { lang: [hash of a main text, ...] }: the main texts the translations were made from. A
     translation whose main text's hash is not in its language's list is outdated. A language without a list (packs
     from before) counts every translation as done. `confirm`: keys translated or checked just now; every other
     translation keeps its status, so the list only holds the texts in use.
   put(scripts, key, lang, text, main)    -> true when the key names a text (sets or, with "", removes that translation)
   rebase(scripts, from, to)              -> a new main language takes over: plain texts become { from: text }
   hash(s)                                -> a short hash of a text (FNV-1a, 8 hex digits) */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TranslateCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const keyOf = (id, beat, kind, i) => [id].concat(beat == null ? [kind] : i == null ? [beat, kind] : [beat, kind, i]).join("/");
  const CODE = /^[a-z]{2}$/;

  function mainOf(meta) { const l = meta && meta.language; return typeof l === "string" && CODE.test(l) ? l : "en"; }

  function textIn(v, lang, main) {
    if (v == null) return "";
    if (typeof v === "string") return lang === main ? v : "";
    return isObj(v) && typeof v[lang] === "string" ? v[lang] : "";
  }

  function hash(s) {
    let h = 0x811c9dc5;
    const t = String(s);
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  /** the texts of one script in story order: the title, the cast roles' names, then each beat's lines, prompt and
      choices (file order). A role's name has the key <id>/cast/<role>/name */
  function textsOf(id, s) {
    const out = [];
    if (!isObj(s)) return out;
    if (s.title != null) out.push({ key: keyOf(id, null, "title"), scriptId: id, kind: "title", v: s.title, owner: s, field: "title" });
    for (const [r, c] of Object.entries(isObj(s.cast) ? s.cast : {}))
      if (isObj(c) && c.name != null) out.push({ key: [id, "cast", r, "name"].join("/"), scriptId: id, kind: "name", who: r, v: c.name, owner: c, field: "name" });
    for (const [bid, b] of Object.entries(isObj(s.beats) ? s.beats : {})) {
      if (!isObj(b)) continue;
      (Array.isArray(b.say) ? b.say : []).forEach((l, i) => { if (isObj(l)) out.push({ key: keyOf(id, bid, "line", i), scriptId: id, beatId: bid, kind: "line", index: i, who: l.who || "narrator", v: l.text, owner: l, field: "text" }); });
      if (b.prompt != null) out.push({ key: keyOf(id, bid, "prompt"), scriptId: id, beatId: bid, kind: "prompt", v: b.prompt, owner: b, field: "prompt" });
      (Array.isArray(b.choices) ? b.choices : []).forEach((c, i) => { if (isObj(c)) out.push({ key: keyOf(id, bid, "choice", i), scriptId: id, beatId: bid, kind: "choice", index: i, v: c.text, owner: c, field: "text" }); });
    }
    return out;
  }
  function all(scripts) { return Object.entries(scripts || {}).flatMap(([id, s]) => textsOf(id, s)); }

  function entries(scripts, opt) {
    const main = opt.main || "en", lang = opt.lang;
    const list = opt.meta && isObj(opt.meta.translatedFrom) && Array.isArray(opt.meta.translatedFrom[lang]) ? new Set(opt.meta.translatedFrom[lang]) : null;
    return all(scripts).map((t) => {
      const source = textIn(t.v, main, main), text = textIn(t.v, lang, main);
      const status = !source.trim() ? "nomain" : !text.trim() ? "missing" : list && !list.has(hash(source)) ? "outdated" : "done";
      return { key: t.key, scriptId: t.scriptId, beatId: t.beatId, kind: t.kind, index: t.index, who: t.who, source, text, status };
    });
  }

  function summary(list) {
    const r = { total: 0, done: 0, missing: 0, outdated: 0 };
    for (const e of list) { if (e.status === "nomain") continue; r.total++; r[e.status]++; }
    return r;
  }

  function languages(scripts, main) {
    const set = new Set();
    for (const t of all(scripts)) if (isObj(t.v)) for (const [k, x] of Object.entries(t.v)) if (k !== main && CODE.test(k) && typeof x === "string" && x.trim()) set.add(k);
    return [...set].sort();
  }

  function record(meta, scripts, opt) {
    const main = opt.main || "en", lang = opt.lang, confirm = new Set(opt.confirm || []);
    const before = new Map(entries(scripts, { main, lang, meta }).map((e) => [e.key, e]));
    const keep = new Set();
    for (const e of before.values()) if (e.status === "done" || (e.status === "outdated" && confirm.has(e.key))) keep.add(hash(e.source));
    const out = Object.assign({}, isObj(meta && meta.translatedFrom) ? meta.translatedFrom : {});
    out[lang] = [...keep].sort();
    return out;
  }

  function put(scripts, key, lang, text, main) {
    const t = all(scripts).find((x) => x.key === key);
    if (!t) return false;
    const v = t.owner[t.field];
    if (lang === main) return false;
    if (text === "") {
      if (isObj(v)) { delete v[lang]; const left = Object.keys(v); if (left.length === 1 && left[0] === main) t.owner[t.field] = v[main]; }
      return true;
    }
    if (isObj(v)) v[lang] = text;
    else t.owner[t.field] = { [main]: typeof v === "string" ? v : "", [lang]: text };
    return true;
  }

  /** a new main language that takes over: each plain text (in `from`) becomes { from: text }, so its words stay as a
      translation. -> the ids of the scripts that changed */
  function rebase(scripts, from, to) {
    const touched = new Set();
    if (from === to) return [];
    for (const t of all(scripts)) {
      if (typeof t.owner[t.field] !== "string") continue;
      t.owner[t.field] = { [from]: t.owner[t.field] };
      touched.add(t.scriptId);
    }
    return [...touched];
  }

  return { mainOf, entries, summary, languages, record, put, rebase, hash, keyOf, textIn };
});
