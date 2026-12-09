#!/usr/bin/env node
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, load } = require("./lib/config");
const { choiceKey, select, locate } = require("../vendor/ostimvn-core/overlay/js/review-key");

const kinds = { note: "Note", "delete-line": "Delete this line", "add-after": "Add a line after this", "change-to": "Change to" };
const md = (s) => String(s ?? "").replace(/\r?\n/g, " ↵ ").replace(/[\\`*_{}\[\]()<>#+!|~-]/g, "\\$&");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const files = (dir, suffix) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith(suffix)).map((d) => path.join(dir, d.name)).sort() : [];

function readRecords(file, warn = console.error) {
  const records = [];
  fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const value = JSON.parse(line);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("expected an object");
      records.push(value);
    } catch (_) {
      warn(file + ":" + (i + 1) + " — skipped invalid JSONL record");
    }
  });
  return records;
}

function latest(records) {
  const notes = new Map();
  for (const r of records) {
    if (typeof r.id !== "string") continue;
    if (r.status === "resolved" && notes.get(r.id)?.revision !== r.previousRevision) continue;
    notes.set(r.id, r);
  }
  return notes;
}

function catalog(roots) {
  const packs = new Map();
  for (const root of roots) {
    const dirs = fs.existsSync(path.join(root, "pack.json")) ? [root] : fs.readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, "pack.json"))).map((d) => path.join(root, d.name));
    for (const dir of dirs) {
      const language = readJson(path.join(dir, "pack.json")).language || "en";
      const scripts = new Map();
      for (const file of files(dir, ".json")) {
        if (["pack.json", "quests.json"].includes(path.basename(file))) continue;
        for (const [version, script] of Object.entries(readJson(file))) {
          if (script?.beats) scripts.set(version, { ...script, language });
        }
      }
      packs.set(path.basename(dir), scripts);
    }
  }
  return packs;
}

function coverageStatus(script, rows) {
  const beatVisits = new Set(rows.map((r) => r.beat));
  const choices = new Set(rows.filter((r) => r.choiceKey).map((r) => JSON.stringify([r.beat, r.choiceKey, r.nextBeat])));
  const edges = new Set(rows.filter((r) => r.nextBeat && r.choiceIndex === -1).map((r) => JSON.stringify([r.beat, r.nextBeat])));
  const missing = [];
  for (const [id, beat] of Object.entries(script.beats)) {
    if (!beatVisits.has(id)) missing.push("Beat " + md(id));
    (beat.choices || []).forEach((option, i, all) => {
      const authoredKey = choiceKey(all, i, script.language);
      if (!choices.has(JSON.stringify([id, authoredKey, option.next]))) {
        missing.push("Choice " + (i + 1) + " in " + md(id) + " — “" + md(select(option.text, script.language, script.language).text) +
          "” → " + md(option.next));
      }
    });
    if (Array.isArray(beat.next)) for (const next of new Set(beat.next.map((r) => r.beat))) {
      if (!edges.has(JSON.stringify([id, next]))) missing.push("Conditional transition " + md(id) + " → " + md(next));
    }
  }
  return missing;
}

function noteLocation(note, script) {
  const beat = script?.beats[note.beat];
  if (!beat) return -1;
  if (note.targetType === "line") return locate("line", beat.say || [], note.anchor, script.language);
  if (note.targetType === "choice") return locate("choice", beat.choices || [], note.anchor, script.language);
  if (note.targetType === "prompt") {
    return locate("prompt", [{ text: beat.prompt ?? "What do you do?" }], note.anchor, beat.prompt == null ? "en" : script.language);
  }
  return -1;
}

function builtInCatalog() {
  const ctx = { window: {} };
  const file = path.join(ROOT, "vendor", "ostimvn-core", "overlay", "data", "lines.js");
  require("node:vm").runInNewContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
  const beats = Object.fromEntries(Object.entries(ctx.window.OSV_LINES.triggers).map(([id, list]) => [id, { say: list.flat() }]));
  return new Map([["@triggers", { language: "en", beats }]]);
}

function render(data, packs) {
  const out = ["# OStim VN review", ""];
  const packNames = new Set([...packs.keys(), ...data.flatMap((d) => d.pack ? [d.pack] : [])]);
  if (!packNames.size) out.push("No review data found.");
  for (const pack of Array.from(packNames).sort()) {
    out.push("## " + md(pack === "@triggers" ? "Built-in trigger lines" : pack), "");
    const scripts = pack === "@triggers" ? builtInCatalog() : packs.get(pack) || new Map();
    const visits = data.filter((row) => row.pack === pack && row.run && !row.id);
    const notes = data.filter((row) => row.pack === pack && row.status === "open");
    const stories = new Map();
    function version(story, id) {
      if (!stories.has(story)) stories.set(story, new Set());
      stories.get(story).add(id);
    }
    for (const [id, script] of scripts) version(script.versionOf || id, id);
    for (const r of [...notes, ...visits]) version(r.story, r.version);
    for (const [story, ids] of stories) {
      out.push("### " + md(story), "");
      for (const id of ids) {
        out.push("#### " + md(id), "");
        const beats = new Map();
        for (const n of notes.filter((r) => r.version === id)) {
          if (!beats.has(n.beat)) beats.set(n.beat, []);
          beats.get(n.beat).push(n);
        }
        if (!beats.size) out.push("No open notes.", "");
        for (const [beat, list] of beats) {
          out.push("##### " + md(beat), "");
          for (const n of list) {
            const current = noteLocation(n, scripts.get(id));
            const index = current >= 0 ? current : (n.targetType === "choice" ? n.choiceIndex : n.lineIndex);
            const kind = n.targetType === "choice" ? "Choice" : n.targetType === "prompt" ? "Prompt" : "Line";
            const where = (current < 0 ? "Recorded " : "") + kind + (kind === "Prompt" ? "" : " " + (index + 1));
            out.push("- **" + where + "**" + (n.speaker ? " · " + md(n.speaker) : "") + " · " + md(n.language) + " · “" +
              md(n.shownLine) + "”");
            if (current < 0) out.push("  - **Ambiguous, needs review.** Verify the target in the authored beat before applying the note.");
            if (n.sourceText !== n.shownLine || n.sourceLanguage !== n.language) {
              out.push("  - Source (" + md(n.sourceLanguage) + ") — “" + md(n.sourceText) + "”");
            }
            if (current < 0 && n.anchor?.text) {
              for (const [label, adjacent] of [["Previous source", n.anchor.before], ["Next source", n.anchor.after]]) {
                if (adjacent) out.push("  - " + label + " — “" + md(select(adjacent[1], n.sourceLanguage, n.sourceLanguage).text) + "”");
              }
            }
            out.push("  - " + md(kinds[n.kind] || n.kind) + (n.text ? " — " + md(n.text) : "") + " · ID " + md(n.id));
          }
          out.push("");
        }
        if (pack === "@triggers") continue;
        const script = scripts.get(id);
        const rows = visits.filter((r) => r.version === id);
        if (!script) {
          out.push("Coverage cannot be compared without the authored pack. Pass its folder with `--packs`.", "");
          continue;
        }
        const missing = coverageStatus(script, rows);
        out.push("**Unvisited routes**", "", ...(missing.length ? missing.map((branch) => "- " + branch) : ["All authored beats, choices and conditional transitions were visited."]), "");
      }
    }
  }
  return out.join("\n").trimEnd() + "\n";
}

function main(args) {
  let notesDir = path.join(path.dirname(load().logDir), "OStimVN", "notes");
  const roots = [], resolve = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help") {
      console.log("node tools/notes-report.js [--notes <notes-folder>] [--packs <pack-or-scripts-folder>] [--resolve <id>]");
      return;
    }
    const value = args[++i];
    if (!value || value.startsWith("--")) throw new Error("expected a value for " + arg);
    if (arg === "--notes") notesDir = value;
    else if (arg === "--packs") roots.push(value);
    else if (arg === "--resolve") resolve.push(value);
    else throw new Error("unknown option " + arg);
  }
  const noteFiles = files(notesDir, ".jsonl").concat(files(path.join(notesDir, "built-in"), ".jsonl"));
  const notes = new Map(noteFiles.map((file) => [file, latest(readRecords(file))]));
  if (resolve.length) {
    const changes = [];
    for (const id of new Set(resolve)) {
      const found = Array.from(notes).filter(([, records]) => records.get(id)?.status === "open");
      if (found.length !== 1) throw new Error("expected one open note with ID " + id);
      changes.push([found[0][0], found[0][1].get(id)]);
    }
    for (const [file, note] of changes) {
      const fd = fs.openSync(file, "r");
      const tail = Buffer.alloc(1);
      try { fs.readSync(fd, tail, 0, 1, fs.fstatSync(fd).size - 1); } finally { fs.closeSync(fd); }
      const record = { ...note, previousRevision: note.revision, revision: crypto.randomUUID(), status: "resolved", timestamp: new Date().toISOString() };
      fs.appendFileSync(file, (tail[0] === 10 ? "" : "\n") + JSON.stringify(record) + "\n");
      console.log("Resolved " + note.id);
    }
    return;
  }
  const coverage = files(path.join(notesDir, "coverage"), ".jsonl").flatMap((file) => readRecords(file));
  const open = Array.from(notes.values()).flatMap((map) => Array.from(map.values()).filter((r) => r.status === "open"));
  process.stdout.write(render(open.concat(coverage), catalog(roots.length ? roots : [path.join(ROOT, "scripts"), path.join(ROOT, "vendor", "ostimvn-core", "tests", "packs", "ostimvn")])));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
