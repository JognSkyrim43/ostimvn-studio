// Review a pack's prose without replacing its script structure.
"use strict";
const { execFileSync } = require("child_process");
const ST = require("../../web/js/script-text.js");
const TC = require("../../web/js/translate-core.js");

const HEADER = "# OStim VN prose diff v1 | language: ";
const LANG = /^[a-z]{2}$/;
const MARK = /^<!-- osv-review (.+) -->$/;
const SPEAKER = /^([\w.-]+)(?: \(([\w-]+)\))?: (.*)$/;
const encode = (s) => s.replace(/\\/g, "\\\\").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
const decode = (s) => s.replace(/\\(\\|r|n)/g, (_, c) => ({ "\\": "\\", r: "\r", n: "\n" })[c]);
const own = (obj, key) => obj != null && Object.hasOwn(obj, key) ? obj[key] : undefined;
const json = (s) => JSON.parse(s.replace(/^\uFEFF/, ""));

function git(dir, args) {
  try {
    return execFileSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    throw new Error((e.stderr || e.message).trim() + " (check the Git revision and pack directory, or use --base-dir)");
  }
}

function gitBase(dir, rev) {
  const tree = git(dir, ["rev-parse", "--verify", "--end-of-options", rev + "^{tree}"]).trim();
  const prefix = git(dir, ["rev-parse", "--show-prefix"]).replace(/\r?\n$/, "");
  const files = git(dir, ["ls-tree", "-rz", "--name-only", "--full-tree", tree, "--", ...(prefix ? [":(top,literal)" + prefix] : [])])
    .split("\0").filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/") && f.endsWith(".json")).sort();
  const scripts = Object.create(null);
  let meta = {};
  for (const f of files) {
    const name = f.slice(prefix.length);
    if (name === "quests.json") continue;
    try {
      const data = json(git(dir, ["show", tree + ":" + f]));
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("expected a JSON object");
      if (name === "pack.json") meta = data;
      else Object.assign(scripts, data);
    } catch (e) {
      throw new Error(rev + ":" + f + ": " + e.message + " (fix the base or choose another)");
    }
  }
  return { scripts, meta };
}

function packErrors(pack) {
  return Object.entries(pack.broken || {}).map(([f, msg]) => ({
    where: f, msg: "does not load: " + msg, fix: "fix the JSON and regenerate the diff",
  }));
}

function snapshot(kind, value, lang, main) {
  if (value == null) return null;
  if (kind === "line") return { who: value.who || "narrator", emotion: value.emotion || "", text: ST.textIn(value.text, lang, main) };
  return { text: ST.textIn(kind === "choice" ? value.text : value, lang, main) };
}

function side(kind, value) {
  if (value === null) return "";
  const text = encode(value.text);
  if (kind === "line") return value.who + (value.emotion ? " (" + value.emotion + ")" : "") + ": " + text;
  return ({ choice: "*", prompt: "@prompt", title: "@title" })[kind] + " " + text;
}

// Preserve exact rows as anchors so inserting a row doesn't turn every later row into an edit.
function align(oldRows, newRows, kind, before, after) {
  const signature = (row, read) => kind === "line" && row.id != null
    ? JSON.stringify(["id", row.id])
    : JSON.stringify([read(row), kind === "choice" ? row.next : null]);
  const oldKeys = oldRows.map((row) => signature(row, before));
  const newKeys = newRows.map((row) => signature(row, after));
  const m = oldKeys.length, n = newKeys.length;
  const lengths = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lengths[i][j] = oldKeys[i] === newKeys[j] ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const anchors = [];
  for (let i = 0, j = 0; i < m && j < n;) {
    if (oldKeys[i] === newKeys[j]) anchors.push([i++, j++]);
    else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
    else j++;
  }

  const oldUsed = new Set(anchors.map(([i]) => i));
  const newUsed = new Set(anchors.map(([, j]) => j));
  const pairs = anchors.map(([i, j]) => [i, j, false]);
  function moves(oldIds, newIds) {
    for (let j = 0; j < n; j++) {
      if (newUsed.has(j) || newIds[j] == null) continue;
      const i = oldIds.findIndex((id, k) => !oldUsed.has(k) && id === newIds[j]);
      if (i === -1) continue;
      pairs.push([i, j, true]);
      oldUsed.add(i);
      newUsed.add(j);
    }
  }
  moves(oldKeys, newKeys);

  let fromOld = 0, fromNew = 0;
  for (const [i, j] of [...anchors, [m, n]]) {
    const oldGap = [], newGap = [];
    for (let k = fromOld; k < i; k++) if (!oldUsed.has(k)) oldGap.push(k);
    for (let k = fromNew; k < j; k++) if (!newUsed.has(k)) newGap.push(k);
    for (let k = 0; k < Math.max(oldGap.length, newGap.length); k++) pairs.push([oldGap[k], newGap[k], false]);
    fromOld = i + 1;
    fromNew = j + 1;
  }
  return pairs.sort(([a, b], [c, d]) => (b ?? a) - (d ?? c));
}

function diff(working, base, options = {}) {
  const problems = [...packErrors(working), ...packErrors(base)];
  if (problems.length) throw new Error(problems.map(({ where, msg, fix }) => where + ": " + msg + " (fix: " + fix + ")").join("\n"));
  const main = TC.mainOf(working.meta), baseMain = TC.mainOf(base.meta);
  const lang = options.lang || main;
  if (!LANG.test(lang)) throw new Error("use a two-letter language code, for example --lang de");
  const ids = options.ids || [...new Set([...Object.keys(working.scripts), ...Object.keys(base.scripts)])];
  const entries = [], counts = [];
  for (const id of new Set(ids)) {
    const start = entries.length;
    const oldScript = own(base.scripts, id), newScript = own(working.scripts, id);
    if (!oldScript && !newScript) throw new Error("unknown script '" + id + "' (use a script ID from either pack)");
    const add = (bid, kind, i, j, oldSide, newSide, moved) => {
      if (!moved && oldSide === newSide) return;
      const status = oldSide === null ? "ADDED" : newSide === null ? "REMOVED" : moved ? "MOVED" : "";
      const key = JSON.stringify([id, bid, kind, j ?? i ?? null, newSide === null]).replace(/--/g, "\\u002d\\u002d");
      const label = bid == null ? "@title" : bid;
      entries.push("### " + (entries.length + 1) + ". " + id + " / " + label + (status ? " (" + status + ")" : "")
        + "\n<!-- osv-review " + key + " -->\n\nOLD: " + (oldSide ?? "") + "\n\nNEW: " + (newSide ?? "") + "\n");
    };
    const single = (bid, kind, a, b) => {
      const old = snapshot(kind, a, lang, baseMain), next = snapshot(kind, b, lang, main);
      add(bid, kind, null, null, old && side(kind, old), next && side(kind, next), false);
    };
    single(null, "title", oldScript?.title, newScript?.title);
    const oldBeats = oldScript?.beats || {}, newBeats = newScript?.beats || {};
    for (const bid of new Set([...Object.keys(newBeats), ...Object.keys(oldBeats)])) {
      const a = own(oldBeats, bid), b = own(newBeats, bid);
      for (const kind of ["line", "prompt", "choice"]) {
        if (kind === "prompt") { single(bid, kind, a?.prompt, b?.prompt); continue; }
        const field = kind === "line" ? "say" : "choices";
        const oldRows = a?.[field] || [], newRows = b?.[field] || [];
        const before = (v) => snapshot(kind, v, lang, baseMain), after = (v) => snapshot(kind, v, lang, main);
        for (const [i, j, moved] of align(oldRows, newRows, kind, before, after)) {
          add(bid, kind, i, j, i == null ? null : side(kind, before(oldRows[i])), j == null ? null : side(kind, after(newRows[j])), moved);
        }
      }
    }
    if (entries.length !== start) counts.push(id + " (" + (entries.length - start) + ")");
  }
  return HEADER + lang + "\n\nChanges: " + entries.length + (counts.length ? " | " + counts.join(", ") : "") + "\n\n" + entries.join("\n");
}

function parseDiff(markdown, error) {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  const lang = lines[0].startsWith(HEADER) ? lines[0].slice(HEADER.length) : "";
  if (!LANG.test(lang)) error("diff", "missing or invalid language header", "use the original generated diff");
  const entries = new Map(), keys = new Map();
  const body = lines.slice(4).filter((s) => s !== "");
  for (let i = 0; i < body.length; i += 4) {
    const heading = body[i].match(/^### ([1-9]\d*)\. /);
    const marker = body[i + 1]?.match(MARK);
    const old = body[i + 2]?.match(/^OLD: ?(.*)$/);
    const next = body[i + 3]?.match(/^NEW: ?(.*)$/);
    const where = heading ? "#" + heading[1] : "diff";
    try {
      if (!heading || !marker || !old || !next) throw new Error("expected a numbered heading, review key, OLD and NEW");
      const [id, bid, kind, index, removed] = JSON.parse(marker[1]);
      const indexed = kind === "line" || kind === "choice";
      if (typeof id !== "string" || (kind === "title" ? bid !== null : typeof bid !== "string")
        || !["line", "choice", "title", "prompt"].includes(kind) || (indexed ? !Number.isSafeInteger(index) || index < 0 : index !== null)
        || typeof removed !== "boolean" || removed !== (next[1] === "") || (!old[1] && removed)) throw new Error("invalid review key or sides");
      const key = JSON.stringify([id, bid, kind, index, removed]);
      const number = heading[1];
      if (entries.has(number) || keys.has(key)) throw new Error("duplicate entry number or review key");
      const entry = { id, bid, kind, index, removed, old: old[1], next: next[1], number, key };
      entries.set(number, entry);
      keys.set(key, entry);
    } catch (e) { error(where, e.message, "use the original generated diff"); }
  }
  if (Number((lines[2]?.match(/^Changes: (\d+)/) || [])[1]) !== entries.size) {
    error("diff", "entry count differs from the header", "use the complete generated diff");
  }
  return { lang, entries, keys };
}

function parseVerdicts(markdown, error) {
  const verdicts = [];
  let verdict;
  for (const [i, raw] of markdown.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = raw.trim(), where = "verdict line " + (i + 1);
    if (!line) continue;
    const heading = line.match(/^### ([1-9]\d*)$/);
    if (heading) {
      verdict = { number: heading[1], where };
      verdicts.push(verdict);
      continue;
    }
    const marker = line.match(MARK);
    const action = line.match(/^(KEEP|REVERT)$|^(TWEAK):\s*(.*)$/);
    if (marker && verdict && !verdict.key && !verdict.action) {
      try { verdict.key = JSON.stringify(JSON.parse(marker[1])); }
      catch { error(where, "invalid review key", "copy the complete HTML comment from the diff"); }
    } else if (action && verdict && !verdict.action) {
      verdict.action = action[1] || action[2];
      verdict.text = action[3];
    } else {
      error(where, "unexpected content", "use ### N followed by one KEEP, REVERT, or TWEAK: text");
    }
  }
  for (const v of verdicts) if (!v.action) error(v.where, "missing verdict for #" + v.number, "add KEEP, REVERT, or TWEAK: text");
  return verdicts;
}

function place(scripts, entry) {
  const { id, bid, kind, index } = entry;
  const script = own(scripts, id), beat = own(script?.beats, bid);
  if (kind === "title") return [script, "title"];
  if (kind === "prompt") return [beat, "prompt"];
  const row = (kind === "line" ? beat?.say : beat?.choices)?.[index];
  return [row, "text"];
}

function prose(kind, display) {
  if (kind === "line") return SPEAKER.exec(display)?.[3];
  const prefix = ({ choice: "* ", title: "@title ", prompt: "@prompt " })[kind];
  return display.startsWith(prefix) ? display.slice(prefix.length) : undefined;
}

function apply(working, markdown, verdictMarkdown) {
  const errors = packErrors(working), changes = [], scripts = Object.create(null);
  const error = (where, msg, fix) => errors.push({ where, msg, fix });
  const { lang, entries, keys } = parseDiff(markdown, error);
  const verdicts = parseVerdicts(verdictMarkdown, error);
  const main = TC.mainOf(working.meta), seen = new Set(), stale = new Set();
  for (const entry of entries.values()) {
    if (entry.removed) continue;
    const [owner, field] = place(working.scripts, entry);
    const val = entry.kind === "line" || entry.kind === "choice" ? owner : owner?.[field];
    const now = snapshot(entry.kind, val, lang, main);
    if (side(entry.kind, now) !== entry.next) {
      stale.add(entry.key);
      error("#" + entry.number, "stale diff: current text or speaker does not match NEW", "regenerate the diff and review the new entries");
    }
  }
  for (const v of verdicts) {
    const entry = v.key ? keys.get(v.key) : entries.get(v.number);
    const where = "#" + v.number;
    if (!entry) { error(where, "entry is absent from the diff", "use a number or key from the supplied diff"); continue; }
    if (seen.has(entry.key)) { error(where, "duplicate verdict", "keep one verdict for the entry"); continue; }
    seen.add(entry.key);
    if (!v.action || v.action === "KEEP" || stale.has(entry.key)) continue;
    if (entry.removed || (v.action === "REVERT" && !entry.old)) {
      error(where, "that verdict would change structure", "KEEP a removal, or use TWEAK on an added entry");
      continue;
    }
    let words = v.text;
    if (v.action === "REVERT") words = prose(entry.kind, entry.old);
    else if (entry.kind === "line") {
      const supplied = SPEAKER.exec(words), expected = SPEAKER.exec(entry.next);
      if (supplied && (!expected || supplied[1] !== expected[1] || (supplied[2] && supplied[2] !== expected[2]))) {
        error(where, "TWEAK would change the speaker or emotion", "use the speaker shown in NEW, or supply just the prose");
        continue;
      }
      if (supplied) words = supplied[3];
    }
    if (words == null || (v.action === "TWEAK" && !words.trim())) {
      error(where, "missing replacement text", "supply text after TWEAK: or regenerate the diff");
      continue;
    }
    const text = decode(words);
    if (text === decode(prose(entry.kind, entry.next))) continue;
    const { id } = entry;
    scripts[id] ??= structuredClone(working.scripts[id]);
    const [owner, field] = place(scripts, entry);
    // An empty translation restores the fallback. Other languages stay intact.
    if (text === "" && lang !== main) {
      if (owner[field] && typeof owner[field] === "object") delete owner[field][lang];
    } else if (text === "") {
      if (typeof owner[field] === "object" && owner[field] !== null) owner[field][lang] = text;
      else owner[field] = text;
    } else {
      owner[field] = ST.setText(owner[field], lang, text, main);
    }
    changes.push({ number: entry.number, key: entry.key, action: v.action, text });
  }

  // Run the importer's checks on the proposed stories and keep the text-only changes above.
  if (Object.keys(scripts).length) {
    const report = ST.fromText(ST.toText(scripts, { lang, main }), scripts, { lang, main }).report;
    for (const it of report.filter((it) => it.level === "error")) error(it.where, it.msg, "fix the script or verdict and run the preview again");
  }
  return { lang, errors, changes, scripts };
}


// MCP writes to an explicitly named external source pack only when Git tracks the files.
function tracks(dir, files) {
  try {
    git(dir, ["--literal-pathspecs", "ls-files", "--error-unmatch", "--", ...files]);
    return true;
  } catch { return false; }
}

module.exports = { gitBase, diff, apply, tracks };
