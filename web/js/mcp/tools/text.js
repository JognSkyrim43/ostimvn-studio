// The Studio MCP tools: export_text, import_text, list_translations, set_translations.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["text"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, UserError, clone, isObj, LANG, mainOf, j, str, packDir, storyOf, line, lines, key, groupIds, withFix, checkChange, edit, P, ALLOW, DRY, tool } = ctx;

tool("export_text", "A pack's stories as plain text with markers (docs/script-text.md), for rewriting or translating. Import it back with import_text.\n" +
  'Example: {"pack": "my-stories", "stories": ["mymod-evening-walk"]} (the main language) or {"pack": "my-stories", "lang": "de"} (a translation export: each text shows its main-language source as a # comment; "# changed" marks a translation whose source changed since).',
  { pack: P, stories: { type: "array", items: { type: "string" } }, lang: { type: "string" }, source: { type: "string" } }, ["pack"],
  async (a) => {
    const ex = { pack: "my-stories", stories: ["mymod-evening-walk"] };
    const requested = str(a, "pack", ex);
    const alias = requested.replace(/\\/g, "/").match(/^out\/studio\/([^/]+)\/?$/);
    const dir = await D.findPack(requested) || (alias && await D.findPack(alias[1])) || await packDir(a, ex);
    const pack = await D.loadPack(dir);
    let ids;
    if (a.stories) ids = [...new Set(a.stories.flatMap((s) => { storyOf(pack, { story: s }, ex); return groupIds(pack.scripts, s); }))];
    if (a.lang && !LANG.test(a.lang)) throw new UserError(`lang '${a.lang}' is not a two-letter code`, 'e.g. "de", "ru"', ex);
    const M = mainOf(pack), L = a.lang || M;
    const outdated = L !== M ? new Set(D.TranslateCore().entries(pack.scripts, { main: M, lang: L, meta: pack.meta }).filter((e) => e.status === "outdated").map((e) => e.key)) : null;
    return { text: D.ScriptText().toText(pack.scripts, { lang: L, main: M, source: a.source, ids, outdated }) };
  });

tool("import_text", "Merge a script text (from export_text, rewritten or translated) back into a pack. Refused with a report when the text is broken or the result has new check errors. \"dry_run\": true only reports.\n" +
  'Example: {"pack": "my-stories", "text": "# OStim VN script text v1 | language: en\\n== script mymod-evening-walk\\n...", "dry_run": true}\n' +
  "In the pack's main language the text is the whole structure (beats, lines, choices). In another language it is a translation: only that language's words change and the structure must match exactly.",
  { pack: P, text: { type: "string" }, lang: { type: "string" }, file: { type: "string", description: "file for new scripts" }, dry_run: DRY, allow_errors: ALLOW }, ["pack", "text"],
  async (a) => {
    const ex = { pack: "my-stories", text: "# OStim VN script text v1 | language: en\n== script mymod-evening-walk\n...", dry_run: true };
    const text = str(a, "text", ex);
    const pack = await D.loadPack(await packDir(a, ex));
    const M = mainOf(pack);
    const r = D.ScriptText().fromText(text, pack.scripts, { lang: a.lang, main: M });
    const bad = r.report.filter((x) => x.level === "error");
    if (bad.length) throw new UserError(`the text has ${bad.length} error${bad.length > 1 ? "s" : ""} (nothing was written):\n` + bad.map((x) => `- ${x.where}: ${x.msg}`).join("\n"),
      r.lang && r.lang !== M ? "a translation must keep the structure exactly: export again and change only the words" : "keep the markers (==, --, @, *) in shape and every -> target a beat that exists");
    const changed = {};
    for (const [id, s] of Object.entries(r.scripts)) if (j(s) !== j(pack.scripts[id])) changed[id] = s;
    if (!Object.keys(changed).length) return { text: j({ ok: true, did: ["nothing changed"], report: r.report }) };
    const res = await edit(a, ex, () => ({ changed, file: a.file || Object.values(pack.owner)[0] || Object.keys(changed)[0] + ".json", did: [`imported ${Object.keys(changed).join(", ")} (language ${r.lang}${r.lang !== M ? ", a translation" : ""})`].concat(r.report.map((x) => `${x.level}: ${x.where}: ${x.msg}`)), focus: Object.keys(changed) }));
    if (r.lang !== M && !a.dry_run) await recordTranslations(pack.dir, r.lang, r.translated || []);
    return res;
  });

// Git and external source packs are handled by the stdio host.
if (D.Review) {
  tool("diff_text", "Compare prose in a pack to Git HEAD, another revision or a base pack directory. Returns review Markdown for apply_review. Use an absolute path for an external pack.\n" +
    'Example: {"pack": "my-stories", "base": "HEAD", "stories": ["mymod-evening-walk"]}',
    { pack: P, base: { type: "string", description: "Git revision (default HEAD)" },
      base_dir: { type: "string", description: "base pack path instead of a Git revision" },
      stories: { type: "array", items: { type: "string" }, description: "exact script IDs from either pack" }, lang: { type: "string", description: "two-letter language code (defaults to the main language)" } },
    ["pack"], async (a) => {
      const ex = { pack: "my-stories", base: "HEAD" };
      if (a.base != null && a.base_dir != null) throw new UserError("base and base_dir were both given", "give only one", ex);
      const pack = await D.loadPack(await packDir(a, ex));
      let base, text;
      try {
        if (a.base_dir != null) {
          const other = await D.findPack(str(a, "base_dir", ex));
          if (!other) throw new Error("base pack directory was not found");
          base = await D.loadPack(other);
        } else base = D.Review.gitBase(pack.dir, a.base == null ? "HEAD" : str(a, "base", ex));
        text = D.Review.diff(pack, base, { lang: a.lang, ids: a.stories });
      } catch (e) { throw new UserError(e.message, "check the pack, base and script IDs", ex); }
      return { text };
    });

  tool("apply_review", "Apply numbered KEEP, REVERT or TWEAK verdicts to the Markdown from diff_text. Pass dry_run to list proposed changes without saving. Use an absolute path for an external Git-tracked source pack.\n" +
    'Example: {"pack": "my-stories", "diff": "<complete diff_text reply>", "verdicts": "### 1\\nREVERT", "dry_run": true}',
    { pack: P, diff: { type: "string", description: "complete Markdown from diff_text" },
      verdicts: { type: "string", description: "Markdown with ### N on one line and KEEP, REVERT or TWEAK: text on the next" }, dry_run: DRY },
    ["pack", "diff", "verdicts"], async (a) => {
      const ex = { pack: "my-stories", diff: "<diff Markdown>", verdicts: "### 1\nREVERT", dry_run: true };
      const pack = await D.loadPack(await packDir(a, ex));
      const r = D.Review.apply(pack, a.diff, a.verdicts);
      const ids = Object.keys(r.scripts);
      const check = ids.length ? checkChange(await D.scenes(), pack, { ...pack.scripts, ...r.scripts }, ids, false).fresh : [];
      const report = { changes: r.changes, errors: r.errors.concat(check.map(withFix)) };
      if (report.errors.length) throw new UserError("review refused (nothing was written):\n" + j(report, null, 2), "resolve the listed errors and preview again");
      if (a.dry_run) return { text: j({ ok: true, dry_run: true, ...report }, null, 2) };
      const files = ids.length ? await D.saveReview(pack, r.scripts, a.pack.trim()) : [];
      return { text: j({ ok: true, files, ...report }, null, 2) };
    });
}

// ---------------------------------------------------------------- translations (docs/reference.md, "Text and translations")

/** pack.json "translatedFrom": the keys just translated (or confirmed) count as made from today's main text */
async function recordTranslations(dir, lang, keys) {
  const pack = await D.loadPack(dir), TC = D.TranslateCore();
  const meta = Object.assign({}, pack.meta, { translatedFrom: TC.record(pack.meta, pack.scripts, { main: mainOf(pack), lang, confirm: keys }) });
  if (j(meta.translatedFrom) !== j(pack.meta.translatedFrom)) await D.saveMeta(dir, meta);
}
const whereOf = (e) => `${e.scriptId}${e.beatId ? " beat " + e.beatId : ""} ${e.kind}${e.index != null ? " " + e.index : ""}${e.who ? " (" + e.who + ")" : ""}`;

tool("list_translations", "A pack's texts for translating into one language: each text's key, its main-language source, the translation and its status: \"missing\" (no translation; the game shows the main language), \"outdated\" (the source changed after it was translated), \"done\". Missing translations are not check problems.\n" +
  'Example: {"pack": "my-stories", "lang": "de"} (what needs work) or {"pack": "my-stories", "lang": "de", "status": "all", "story": "mymod-evening-walk"}. Fill them with set_translations.',
  { pack: P, lang: { type: "string", description: "the language to translate into (two-letter code)" }, status: { type: "string", enum: ["todo", "all"], description: 'todo (default): missing and outdated; all: every text' },
    story: { type: "string", description: "only this story and its versions" } }, ["pack", "lang"],
  async (a) => {
    const ex = { pack: "my-stories", lang: "de" };
    const pack = await D.loadPack(await packDir(a, ex)), M = mainOf(pack), TC = D.TranslateCore();
    const L = str(a, "lang", ex, "a two-letter language code");
    if (!LANG.test(L)) throw new UserError(`lang '${L}' is not a two-letter code`, 'e.g. "de", "ru"', ex);
    if (L === M) throw new UserError(`'${L}' is the pack's main language: its texts are the stories themselves`, "edit them with edit_beat / add_line / import_text; translate into another language", ex);
    let list = TC.entries(pack.scripts, { main: M, lang: L, meta: pack.meta });
    if (a.story) { const id = storyOf(pack, { story: a.story }, ex), ids = groupIds(pack.scripts, id); list = list.filter((e) => ids.includes(e.scriptId)); }
    const sum = TC.summary(list);
    const show = list.filter((e) => e.status !== "nomain" && (a.status === "all" || e.status !== "done"));
    const MAX = 300;
    const out = { pack: pack.rel, main_language: M, lang: L, total: sum.total, done: sum.done, missing: sum.missing, outdated: sum.outdated, other_languages: TC.languages(pack.scripts, M).filter((x) => x !== L),
      texts: show.slice(0, MAX).map((e) => ({ key: e.key, where: whereOf(e), source: e.source, previous_source: e.previousSource ?? undefined, text: e.text || undefined, status: e.status })) };
    if (show.length > MAX) out.more = `${show.length - MAX} more: ask per story ("story") or fill these first`;
    if (!show.length) out.note = a.status === "all" ? "no texts" : `everything is translated into ${L}`;
    return { text: j(out, null, 1) };
  });

tool("set_translations", "Fill or change translations of a pack's texts in one language, by the keys list_translations gives. Only the words of that language change (never the main language or the story's structure). An empty text removes that translation. \"confirm\": keys of outdated translations that still fit the changed source.\n" +
  'Example: {"pack": "my-stories", "lang": "de", "texts": {"mymod-walk/title": "Ein Abendspaziergang", "mymod-walk/start/line/0": "Du bist still heute, {player}."}}\n' +
  "Keep {player}, {partner} and the other {names} as they are.",
  { pack: P, lang: { type: "string" }, texts: { type: "object", description: '{ "<key>": "<translation>" }' }, confirm: { type: "array", items: { type: "string" } }, dry_run: DRY }, ["pack", "lang"],
  async (a) => {
    const ex = { pack: "my-stories", lang: "de", texts: { "mymod-walk/title": "Ein Abendspaziergang" } };
    const dir = await packDir(a, ex), pack = await D.loadPack(dir), M = mainOf(pack), TC = D.TranslateCore();
    const L = str(a, "lang", ex, "a two-letter language code");
    if (!LANG.test(L)) throw new UserError(`lang '${L}' is not a two-letter code`, 'e.g. "de", "ru"', ex);
    if (L === M) throw new UserError(`'${L}' is the pack's main language`, "the main text is the story: change it with edit_beat / add_line / set_choice / edit_story", ex);
    const texts = a.texts == null ? {} : a.texts;
    if (!isObj(texts)) throw new UserError('"texts" must be { "<key>": "<translation>" }', "list_translations gives the keys", ex);
    const confirm = a.confirm == null ? [] : a.confirm;
    if (!Array.isArray(confirm)) throw new UserError('"confirm" must be a list of keys', "list_translations gives the keys", ex);
    if (!Object.keys(texts).length && !confirm.length) throw new UserError("nothing to change", 'give "texts" (and / or "confirm")', ex);
    const known = new Map(TC.entries(pack.scripts, { main: M, lang: L, meta: pack.meta }).map((e) => [e.key, e]));
    const unknown = Object.keys(texts).concat(confirm).filter((k) => !known.has(k));
    if (unknown.length) throw new UserError(`no text with the key${unknown.length > 1 ? "s" : ""} ${unknown.slice(0, 6).join(", ")}`, `list_translations {"pack": "${pack.rel}", "lang": "${L}"} gives the keys`, ex);
    for (const [k, v] of Object.entries(texts)) {
      if (typeof v !== "string") throw new UserError(`'${k}': the translation must be a string`, "write it in quotes", ex);
      if (known.get(k).status === "nomain" && v.trim()) throw new UserError(`'${k}' has no main-language text yet`, "write the main text first (add_line / edit_beat), then translate it", ex);
      const src = known.get(k).source, ph = (s) => (String(s).match(/\{[^}]*\}/g) || []).sort().join(" ");
      if (v.trim() && ph(v) !== ph(src)) throw new UserError(`'${k}': the placeholders differ from the source (${ph(src) || "none"} there, ${ph(v) || "none"} here)`, "keep {player}, {partner} and the other {names} exactly as in the source", ex);
    }
    const scripts = clone(pack.scripts), changedIds = new Set();
    for (const [k, v] of Object.entries(texts)) { TC.put(scripts, k, L, v.trim() ? v.replace(/\r\n?/g, "\n") : "", M); changedIds.add(known.get(k).scriptId); }
    const changed = {};
    for (const id of changedIds) if (j(scripts[id]) !== j(pack.scripts[id])) changed[id] = scripts[id];
    const filled = Object.keys(texts).filter((k) => texts[k].trim()).concat(confirm);
    if (a.dry_run) return { text: j({ ok: true, dry_run: true, would_change: Object.keys(changed), texts: Object.keys(texts).length, confirmed: confirm.length }) };
    if (Object.keys(changed).length) await D.savePack(pack, changed);
    await recordTranslations(dir, L, filled);
    const now = await D.loadPack(dir), after = TC.summary(TC.entries(now.scripts, { main: M, lang: L, meta: now.meta }));
    return { text: j({ ok: true, did: [`${Object.keys(texts).length} ${L} text${Object.keys(texts).length === 1 ? "" : "s"} set` + (confirm.length ? `, ${confirm.length} confirmed` : "")],
      files: [...new Set(Object.keys(changed).map((id) => pack.owner[id]))].map((f) => pack.rel + "/" + f), lang: L, total: after.total, done: after.done, missing: after.missing, outdated: after.outdated }, null, 1) };
  });

return {};
});
