/* OStim VN script text: a script pack as plain text with markers, for rewriting or translating with AI or by hand,
   and back. docs/script-text.md describes the format. UMD: the global ScriptText in the browser, require() in node
   (tools/script-text.js).

   toText(scripts, { lang, source, ids, main, outdated })  -> string   scripts: { id: script } (as in a pack file)
   fromText(text, scripts, { lang, main })  -> { scripts, lang, report: [{ level, where, msg }], translated: [key] }
     Returns new script objects: the text's structure and words, merged into the given scripts so that
     other languages, unknown fields and anything the text does not mention are kept.
     `main` is the pack's main language (pack.json "language", default "en"): a plain string text is in it. A text in
     the main language is the story itself; a text in another language is a translation: only the words of that
     language change. Any structural difference from the existing script (beats, @fields, lines, speakers, choices,
     targets) is an error, and the main language is never touched. `translated` lists the keys (keyOf) of the texts a
     translation filled in.
   keyOf(scriptId, beatId, kind, index): a text's place, "id/title", "id/beat/line/2", "id/beat/prompt", "id/beat/choice/0".
   In a text, a newline inside a line is written \n and a backslash \\ (escape / unescape). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../../vendor/ostimvn-core/overlay/js/review-key.js"));
  else root.ScriptText = factory(root.ReviewKey);
})(typeof self !== "undefined" ? self : this, function (ReviewKey) {
  "use strict";

  const SCRIPT_KEYS_TEXT = ["title"];
  const SCRIPT_KEYS_SIMPLE = ["versionOf", "pairing", "trigger", "priority", "start"];
  // fields whose value is a word (a scene or script id, a pairing): read as JSON only when written as JSON ("..." or [...])
  const WORD_FIELDS = ["scene", "fallback", "start", "versionOf", "pairing", "trigger"];
  const BEAT_KEYS_DONE = ["scene", "fallback", "speed", "say", "next", "choices", "prompt", "end"];

  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  // one text on one line: newlines as \n, backslashes doubled; unescape() reverses it
  const oneLine = (s) => String(s).replace(/\r\n?/g, "\n").trim().replace(/\\/g, "\\\\").replace(/\n/g, "\\n");
  const unescape = (s) => String(s).replace(/\\(\\|n)/g, (_, c) => (c === "n" ? "\n" : "\\"));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** a text value (a string in the main language, or { lang: text }) in one language; "" when missing */
  function textIn(v, lang, main) {
    if (v == null) return "";
    if (typeof v === "string") return lang === (main || "en") ? v : "";
    return isObj(v) && typeof v[lang] === "string" ? v[lang] : "";
  }
  /** set one language of a text value; keeps a plain string plain while only the main language is set. In a new map the
      main language comes first */
  function setText(v, lang, s, main) {
    main = main || "en";
    if (s === "" && v != null) return v;   // an untranslated (empty) text keeps what was there
    if (lang === main && (v == null || typeof v === "string")) return s;
    const m = isObj(v) ? Object.assign({}, v) : typeof v === "string" ? { [main]: v } : {};
    m[lang] = s;
    return m;
  }
  const keyOf = (id, beat, kind, i) => [id].concat(beat == null ? [kind] : i == null ? [beat, kind] : [beat, kind, i]).join("/");
  const json = (v) => JSON.stringify(v);
  const nextText = (next) => Array.isArray(next) ? json(next) : next || "none";

  // ---------------------------------------------------------------- export

  function toText(scripts, opt) {
    opt = opt || {};
    const main = opt.main || "en";
    const lang = opt.lang || main;
    const source = opt.source || (lang === main ? "" : main);
    const outdated = opt.outdated || null;   // a Set of keys whose main text changed after the translation
    const ids = opt.ids || Object.keys(scripts);
    const tIn = (v, l) => textIn(v, l, main);
    const out = [];
    out.push(`# OStim VN script text v1 | language: ${lang}`);
    out.push("# Rewrite the words freely. Keep the markers: lines starting with ==, --, @ and * keep their shape.");
    out.push("#   speaker (emotion): text     a line; the speaker is a cast role, player, partner or narrator");
    out.push("#   * choice text -> beat       a choice; @prompt is the question over the choices");
    out.push("#   @next beat / @end           where the beat goes after its lines");
    out.push("# Lines starting with # are comments and are ignored." + (source ? ` "# ${source}:" shows the ${source} text to translate from.` : ""));
    for (const id of ids) {
      const sc = scripts[id];
      if (!isObj(sc)) continue;
      out.push("", `== script ${id}`);
      const src = (v, key) => {
        if (outdated && outdated.has(key)) out.push(`# changed: the ${source || main} text below changed after this was translated`);
        if (source) { const s = tIn(v, source); if (s) out.push(`# ${source}: ${oneLine(s)}`); }
      };
      if (sc.title != null) { src(sc.title, keyOf(id, null, "title")); out.push(`@title ${oneLine(tIn(sc.title, lang))}`); }
      for (const k of SCRIPT_KEYS_SIMPLE) if (sc[k] != null) out.push(`@${k} ${typeof sc[k] === "string" ? sc[k] : json(sc[k])}`);
      for (const k of Object.keys(sc)) {
        if (k === "beats" || SCRIPT_KEYS_TEXT.includes(k) || SCRIPT_KEYS_SIMPLE.includes(k)) continue;
        out.push(`@${k} ${json(sc[k])}`);
      }
      const beats = isObj(sc.beats) ? sc.beats : {};
      for (const bid of Object.keys(beats)) {
        const b = beats[bid] || {};
        out.push("", `-- beat ${bid}`);
        if (b.scene != null) out.push(`@scene ${b.scene}`);
        if (b.fallback != null) out.push(`@fallback ${typeof b.fallback === "string" ? b.fallback : json(b.fallback)}`);
        if (b.speed != null) out.push(`@speed ${b.speed}`);
        for (const k of Object.keys(b)) if (!BEAT_KEYS_DONE.includes(k)) out.push(`@${k} ${json(b[k])}`);
        (Array.isArray(b.say) ? b.say : []).forEach((l, i) => {
          src(l.text, keyOf(id, bid, "line", i));
          out.push(`${l.who || "narrator"}${l.emotion ? ` (${l.emotion})` : ""}: ${oneLine(tIn(l.text, lang))}`);
          const extra = Object.keys(l).filter((k) => !["who", "text", "emotion"].includes(k));
          if (extra.length) out.push(`@line ${json(Object.fromEntries(extra.map((k) => [k, l[k]])))}`);
        });
        if (b.prompt != null) { src(b.prompt, keyOf(id, bid, "prompt")); out.push(`@prompt ${oneLine(tIn(b.prompt, lang))}`); }
        (Array.isArray(b.choices) ? b.choices : []).forEach((c, i) => {
          src(c.text, keyOf(id, bid, "choice", i));
          const extra = Object.keys(c).filter((k) => !["text", "next"].includes(k));
          out.push(`* ${oneLine(tIn(c.text, lang))} -> ${c.next || ""}${extra.length ? " " + json(Object.fromEntries(extra.map((k) => [k, c[k]]))) : ""}`);
        });
        if (b.next != null) out.push(`@next ${nextText(b.next)}`);
        if (b.end) out.push("@end");
      }
    }
    return out.join("\n") + "\n";
  }

  // ---------------------------------------------------------------- parse

  /** text -> [{ id, fields: {k: raw}, beats: [{ id, fields, lines: [{who, emotion, text, extra}], prompt, choices, next, end }] }] */
  function parse(text, report) {
    const scripts = [];
    let sc = null, beat = null;
    const lines = String(text).replace(/^﻿/, "").split(/\r?\n/);
    lines.forEach((raw, i) => {
      const n = i + 1, line = raw.trim();
      const bad = (msg) => report.push({ level: "error", where: `line ${n}`, msg });
      if (!line || line.startsWith("#")) return;
      let m;
      if ((m = line.match(/^==\s*script\s+(\S+)\s*$/))) { sc = { id: m[1], fields: {}, beats: [] }; scripts.push(sc); beat = null; return; }
      if (!sc) return bad(`text before the first "== script <id>": ${line.slice(0, 60)}`);
      if ((m = line.match(/^--\s*beat\s+(\S+)\s*$/))) {
        if (sc.beats.some((b) => b.id === m[1])) bad(`beat '${m[1]}' twice in script '${sc.id}'`);
        beat = { id: m[1], fields: {}, lines: [], prompt: undefined, choices: [], next: undefined, end: false, line: n };
        sc.beats.push(beat); return;
      }
      if ((m = line.match(/^@(\w+)(?:\s+(.*))?$/))) {
        const k = m[1], v = (m[2] || "").trim();
        if (!beat) { sc.fields[k] = k === "title" ? unescape(v) : v; return; }
        if (k === "end") beat.end = true;
        else if (k === "next") beat.next = v.startsWith("[") ? parseValue(k, v, `line ${n}`, report) : v;
        else if (k === "prompt") beat.prompt = unescape(v);
        else if (k === "line") {
          const last = beat.lines[beat.lines.length - 1];
          if (!last) return bad("@line before any line");
          try { last.extra = JSON.parse(v); } catch (e) { bad(`@line: not JSON: ${v}`); }
        } else beat.fields[k] = v;
        return;
      }
      if (!beat) return bad(`a line outside a beat: ${line.slice(0, 60)}`);
      if ((m = line.match(/^\*\s*(.*?)\s*->\s*([^\s{]*)\s*(\{.*\})?\s*$/))) {
        let extra;
        if (m[3]) { try { extra = JSON.parse(m[3]); } catch (e) { bad(`choice: not JSON: ${m[3]}`); } }
        beat.choices.push({ text: unescape(m[1]), next: m[2], extra }); return;
      }
      if (line.startsWith("*")) return bad(`a choice needs "-> <beat>": ${line.slice(0, 60)}`);
      if ((m = line.match(/^([\w.-]+)\s*(?:\(\s*([\w-]*)\s*\))?\s*:\s?(.*)$/))) {
        beat.lines.push({ who: m[1], emotion: m[2] || undefined, text: unescape(m[3].trim()) }); return;
      }
      bad(`not understood: ${line.slice(0, 60)}`);
    });
    return scripts;
  }

  function parseValue(k, v, where, report) {
    if (v === "") return undefined;
    const typed = WORD_FIELDS.includes(k) ? /^[["]/.test(v) : /^[[{"]/.test(v) || /^-?\d+(\.\d+)?$/.test(v) || v === "true" || v === "false" || v === "null";
    if (typed) {
      try { return JSON.parse(v); } catch (e) { report.push({ level: "error", where, msg: `@${k}: not JSON: ${v.slice(0, 60)}` }); return undefined; }
    }
    return v;
  }

  function lineIndices(lines, getId, bad) {
    const indices = new Map();
    for (const [i, line] of lines.entries()) {
      const id = getId(line);
      if (id === undefined) continue;
      if (!ReviewKey.validId(id)) bad(`line ${i + 1}: invalid @line id`);
      else if (indices.has(id)) {
        indices.set(id, undefined);
        bad(`line ${i + 1}: duplicate @line id '${id}'; remove the copied id before importing`);
      }
      else indices.set(id, i);
    }
    return indices;
  }

  // ---------------------------------------------------------------- import (merge)

  const IMPORTANT = ["cast", "requires", "setup", "pairing", "versionOf", "trigger"];
  const SCRIPT_ORDER = ["title", "versionOf", "pairing", "trigger", "priority", "cast", "setup", "requires", "start"];

  /** a translation: the existing script with only the words of `lang` replaced. Every structural difference between
      the text and the script is an error (nothing is applied from a text with errors). */
  function translate(p, old, lang, main, report, filled) {
    const where = `script ${p.id}`;
    const bad = (w, msg) => report.push({ level: "error", where: w, msg: msg + ` (a translation changes only the words; import the main language (${main}) to change the story)` });
    // one text of the translation: set when it is not empty (an empty one keeps what was there)
    const put = (v, s, key) => { if (s !== "") filled.push(key); return setText(v, lang, s, main); };
    if (!old) { bad(where, `there is no script '${p.id}' to translate`); return null; }
    const sc = clone(old);
    // script fields: the same set and values (title is words)
    const oldKeys = Object.keys(old).filter((k) => k !== "beats" && k !== "title");
    const txtKeys = Object.keys(p.fields).filter((k) => k !== "title");
    for (const k of txtKeys) {
      if (!oldKeys.includes(k)) { bad(where, `@${k} is new`); continue; }
      const sub = []; const v = parseValue(k, p.fields[k], where, sub);
      if (sub.length || !same(v, old[k])) bad(where, `@${k} differs from the script`);
    }
    for (const k of oldKeys) if (!txtKeys.includes(k)) bad(where, `@${k} is missing`);
    if (p.fields.title != null) { if (old.title == null) bad(where, "@title is new"); else sc.title = put(sc.title, p.fields.title, keyOf(p.id, null, "title")); }
    const oldBeats = isObj(old.beats) ? old.beats : {};
    const ids = p.beats.map((b) => b.id), oldIds = Object.keys(oldBeats);
    ids.filter((id) => !oldBeats[id]).forEach((id) => bad(`${where}, beat ${id}`, "is a new beat"));
    oldIds.filter((id) => !ids.includes(id)).forEach((id) => bad(where, `beat '${id}' is missing`));
    for (const pb of p.beats) {
      const ob = oldBeats[pb.id]; if (!isObj(ob)) continue;
      const bw = `${where}, beat ${pb.id}`, b = sc.beats[pb.id];
      const fkeys = Object.keys(pb.fields), okeys = Object.keys(ob).filter((k) => !["say", "next", "choices", "prompt", "end"].includes(k));
      for (const k of fkeys) {
        if (!okeys.includes(k)) { bad(bw, `@${k} is new`); continue; }
        const sub = []; const v = parseValue(k, pb.fields[k], bw, sub);
        if (sub.length || !same(v, ob[k])) bad(bw, `@${k} differs from the script`);
      }
      for (const k of okeys) if (!fkeys.includes(k)) bad(bw, `@${k} is missing`);
      if (!same(pb.next || undefined, ob.next == null ? undefined : ob.next)) bad(bw, `@next differs (${nextText(pb.next)} here, ${nextText(ob.next)} in the script)`);
      if (!!pb.end !== !!ob.end) bad(bw, pb.end ? "@end is new" : "@end is missing");
      const say = Array.isArray(ob.say) ? ob.say : [];
      if (say.length !== pb.lines.length) bad(bw, `has ${pb.lines.length} line${pb.lines.length === 1 ? "" : "s"}; the script has ${say.length}`);
      else {
        const authored = lineIndices(say, (l) => l?.id, (msg) => bad(bw, msg));
        lineIndices(pb.lines, (l) => l.extra?.id, (msg) => bad(bw, msg));
        pb.lines.forEach((l, i) => {
          const index = l.extra?.id === undefined ? i : authored.get(l.extra.id);
          if (index === undefined) return bad(bw, `line ${i + 1}: unknown @line id '${l.extra.id}'`);
          const o = say[index] || {};
          const oextra = Object.fromEntries(Object.keys(o).filter((k) => !["who", "text", "emotion"].includes(k)).map((k) => [k, o[k]]));
          if (l.who !== o.who) bad(bw, `line ${i + 1}: speaker '${l.who}'; the script has '${o.who}'`);
          else if ((l.emotion || undefined) !== (o.emotion || undefined)) bad(bw, `line ${i + 1}: emotion '${l.emotion || ""}'; the script has '${o.emotion || ""}'`);
          else if (!same(l.extra || {}, oextra)) bad(bw, `line ${i + 1}: @line differs from the script`);
          else b.say[index].text = put(o.text, l.text, keyOf(p.id, pb.id, "line", index));
        });
      }
      if ((pb.prompt !== undefined) !== (ob.prompt != null)) bad(bw, pb.prompt !== undefined ? "@prompt is new" : "@prompt is missing");
      else if (pb.prompt !== undefined) b.prompt = put(ob.prompt, pb.prompt, keyOf(p.id, pb.id, "prompt"));
      const ch = Array.isArray(ob.choices) ? ob.choices : [];
      if (ch.length !== pb.choices.length) bad(bw, `has ${pb.choices.length} choice${pb.choices.length === 1 ? "" : "s"}; the script has ${ch.length}`);
      else pb.choices.forEach((c, i) => {
        const o = ch[i] || {};
        const oextra = Object.fromEntries(Object.keys(o).filter((k) => !["text", "next"].includes(k)).map((k) => [k, o[k]]));
        if (c.next !== o.next) bad(bw, `choice ${i + 1} goes to '${c.next}'; the script has '${o.next}'`);
        else if (!same(c.extra || {}, oextra)) bad(bw, `choice ${i + 1}: its {json} differs from the script`);
        else b.choices[i].text = put(o.text, c.text, keyOf(p.id, pb.id, "choice", i));
      });
    }
    return sc;
  }

  function fromText(text, scripts, opt) {
    opt = opt || {};
    const main = opt.main || "en";
    const lang = opt.lang || (String(text).match(/^# OStim VN script text v1 \| language: (\S+)/m) || [])[1] || main;
    const setText = (v, l, s) => setTextIn(v, l, s, main);
    const report = [], filled = [];
    const parsed = parse(text, report);
    const out = {};
    for (const p of parsed) {
      const old = isObj(scripts && scripts[p.id]) ? scripts[p.id] : null;
      const where = `script ${p.id}`;
      if (lang !== main) { const t = translate(p, old, lang, main, report, filled); if (t) out[p.id] = t; continue; }
      if (!old) report.push({ level: "info", where, msg: "new script" });
      const sc = old ? clone(old) : {};
      // script fields: the text lists them all, so a field missing from the text is removed (except title in another language)
      const keep = new Set(["beats"]);
      for (const [k, raw] of Object.entries(p.fields)) {
        keep.add(k);
        if (k === "title") sc.title = setText(sc.title, lang, raw);
        else { const v = parseValue(k, raw, where, report); if (v !== undefined) sc[k] = v; }
      }
      for (const k of Object.keys(sc)) if (!keep.has(k)) { delete sc[k]; report.push({ level: IMPORTANT.includes(k) ? "warn" : "info", where, msg: `@${k} removed` }); }
      const oldBeats = isObj(sc.beats) ? sc.beats : {};
      const beats = {};
      for (const pb of p.beats) {
        const bw = `${where}, beat ${pb.id}`;
        const ob = oldBeats[pb.id];
        if (!ob) report.push({ level: "info", where: bw, msg: "new beat" });
        const b = {};
        for (const [k, raw] of Object.entries(pb.fields)) { const v = parseValue(k, raw, bw, report); if (v !== undefined) b[k] = v; }
        if (pb.next) b.next = pb.next;
        if (pb.end) b.end = true;
        if (ob) for (const k of ["scene", "fallback", "speed", "sets", "test", "hold"]) if (ob[k] !== undefined && b[k] === undefined) report.push({ level: "warn", where: bw, msg: `@${k} removed` });
        if (pb.prompt !== undefined) b.prompt = setText(ob && ob.prompt, lang, pb.prompt);
        const oldSay = ob && Array.isArray(ob.say) ? ob.say : [];
        const oldIds = lineIndices(oldSay, (l) => l?.id, (msg) => report.push({ level: "warn", where: bw, msg: "existing " + msg }));
        lineIndices(pb.lines, (l) => l.extra?.id, (msg) => report.push({ level: "error", where: bw, msg }));
        const reused = new Set(pb.lines.map((l) => oldIds.get(l.extra?.id)).filter((i) => i !== undefined));
        const lineKey = (who, text) => json([who || "narrator", oneLine(text)]);
        const byText = new Map();
        // Reserve ID matches before letting legacy lines claim the remaining rows by source text.
        oldSay.forEach((l, i) => {
          if (reused.has(i)) return;
          const key = lineKey(l.who, textIn(l.text, main, main));
          if (!byText.has(key)) byText.set(key, []);
          byText.get(key).push(i);
        });
        if (pb.lines.length) b.say = pb.lines.map((l, i) => {
          const id = l.extra?.id;
          const index = id !== undefined ? oldIds.get(id) : byText.get(lineKey(l.who, l.text))?.shift();
          const o = oldSay[index];
          if (o) reused.add(index);
          const line = Object.assign({}, l.extra || {}, { who: l.who, text: setText(o?.text, lang, l.text) });
          if (l.emotion) line.emotion = l.emotion;
          if (!l.text) report.push({ level: "warn", where: bw, msg: `line ${i + 1} has no ${lang} text` });
          return line;
        });
        const lost = oldSay.some((l, i) => !reused.has(i) && isObj(l.text) && Object.keys(l.text).some((k) => k !== lang));
        if (ob && (oldSay.length !== pb.lines.length || lost)) {
          report.push({ level: lost ? "warn" : "info", where: bw, msg: `lines ${oldSay.length} -> ${pb.lines.length}` +
            (lost ? ": translations of unmatched lines are dropped (translate them again)" : "") });
        }
        ReviewKey.reconcileLines(b.say, oldSay, main, (i) =>
          report.push({ level: "warn", where: bw, msg: `line ${i + 1}: uncertain replacement; any notes on the previous line need manual review` }));
        const oldCh = ob && Array.isArray(ob.choices) ? ob.choices : [];
        if (ob && pb.choices.length && oldCh.length && oldCh.length !== pb.choices.length)
          report.push({ level: "warn", where: bw, msg: `choices ${oldCh.length} -> ${pb.choices.length}: other languages of the choices are matched by position` });
        if (pb.choices.length) b.choices = pb.choices.map((c, i) => {
          const o = oldCh.length === pb.choices.length ? oldCh[i] : null;
          return Object.assign({ text: setText(o ? o.text : undefined, lang, c.text), next: c.next }, c.extra || {});
        });
        const exits = (b.next ? 1 : 0) + (b.choices ? 1 : 0) + (b.end ? 1 : 0);
        if (exits !== 1) report.push({ level: "error", where: bw, msg: "needs exactly one of @next, choices (*) or @end" });
        // key order like the hand-written packs: scene, fallback, speed, ..., prompt, say, choices / next / end
        const ordered = {};
        for (const k of ["scene", "fallback", "speed"]) if (b[k] !== undefined) ordered[k] = b[k];
        for (const k of Object.keys(b)) if (!["scene", "fallback", "speed", "next", "end", "prompt", "say", "choices"].includes(k)) ordered[k] = b[k];
        for (const k of ["next", "end", "prompt", "say", "choices"]) if (b[k] !== undefined) ordered[k] = b[k];
        beats[pb.id] = ordered;
      }
      for (const id of Object.keys(oldBeats)) if (!beats[id]) report.push({ level: "warn", where, msg: `beat '${id}' removed` });
      const ids = new Set(Object.keys(beats));
      for (const [bid, b] of Object.entries(beats)) {
        const targets = Array.isArray(b.next) ? b.next.map((n) => n && n.beat) : [b.next];
        for (const t of targets.concat((b.choices || []).map((c) => c.next)))
          if (t && !ids.has(t)) report.push({ level: "error", where: `${where}, beat ${bid}`, msg: `goes to '${t}', which is not a beat` });
      }
      if (sc.start && !ids.has(sc.start)) report.push({ level: "error", where, msg: `@start '${sc.start}' is not a beat` });
      if (!sc.start && p.beats.length) { sc.start = p.beats[0].id; report.push({ level: "info", where, msg: `no @start: starts at '${sc.start}'` }); }
      // script key order: title, trigger, priority, cast, setup, requires, start, beats, then the rest
      const res = {};
      for (const k of SCRIPT_ORDER) if (sc[k] !== undefined) res[k] = sc[k];
      res.beats = beats;
      for (const k of Object.keys(sc)) if (!(k in res)) res[k] = sc[k];
      out[p.id] = res;
    }
    if (!parsed.length) report.push({ level: "error", where: "text", msg: 'no "== script <id>" found' });
    return { scripts: out, lang, report, translated: filled };
  }
  const setTextIn = setText;

  return { toText, fromText, textIn, setText, keyOf };
});
