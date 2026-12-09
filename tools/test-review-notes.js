#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { choiceKey, select, anchor, locate, assignId, reconcileLines } = require("../vendor/ostimvn-core/overlay/js/review-key");
const ScriptText = require("../web/js/script-text");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "osv-review-"));
const pack = path.join(tmp, "sample"), notes = path.join(tmp, "notes");
const coverage = path.join(notes, "coverage"), file = path.join(notes, "sample.jsonl");
const report = path.join(__dirname, "notes-report.js");
const run = (...args) => execFileSync(process.execPath, [report, "--notes", notes, "--packs", pack, ...args], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
});
const say = [{ who: "partner", text: { en: "Wait here.", ru: "Подожди здесь." } }];
const choices = [{ text: "Stay", next: "stay" }, { text: "Leave", next: "leave" }];
const record = {
  id: "note-1", revision: "first", timestamp: "2026-01-01T00:00:00.000Z", pack: "sample", story: "walk",
  version: "walk", beat: "meet", run: "one", status: "open", kind: "change-to", targetType: "line", lineIndex: 0,
  lineKey: JSON.stringify(["line", anchor("line", say, 0, "en")]), speaker: "Lydia", sourceText: say[0].text.en, sourceLanguage: "en",
  anchor: anchor("line", say, 0, "en"), shownLine: say[0].text.ru, language: "ru", text: "Останься, пожалуйста.",
};
const encode = (...rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

try {
  fs.mkdirSync(pack);
  fs.mkdirSync(coverage, { recursive: true });
  fs.writeFileSync(path.join(pack, "pack.json"), "{}");
  fs.writeFileSync(path.join(pack, "walk.json"), JSON.stringify({
    walk: { start: "meet", beats: { meet: { say, choices }, stay: { end: true }, leave: { end: true } } },
  }));
  fs.writeFileSync(file, encode(record, { ...record, id: "note-2", text: "hidden old text" },
    { ...record, id: "note-2", status: "deleted" },
    { ...record, status: "resolved", previousRevision: "stale" }) + '{"id":');
  const visit = { pack: "sample", story: "walk", version: "walk", run: "one" };
  fs.writeFileSync(path.join(coverage, "sample.jsonl"), encode(
    { ...visit, beat: "meet", choiceIndex: 0, choiceKey: choiceKey(choices, 0, "en"), nextBeat: "stay" },
    { ...visit, beat: "stay", choiceIndex: -1 },
  ));

  const markdown = run();
  assert.match(markdown, /Подожди здесь/);
  assert.match(markdown, /Wait here/);
  assert.match(markdown, /Останься, пожалуйста/);
  assert.match(markdown, /Choice 2 in meet.*Leave/);
  assert.match(markdown, /Beat leave/);
  assert.doesNotMatch(markdown, /Choice 1 in meet|Beat stay|hidden old text|Ambiguous, needs review/);
  const storyFile = path.join(pack, "walk.json");
  const stories = JSON.parse(fs.readFileSync(storyFile, "utf8"));
  stories.walk.beats.meet.choices[0].next = "leave";
  fs.writeFileSync(storyFile, JSON.stringify(stories));
  assert.match(run(), /Choice 1 in meet.*Stay.*leave/);
  stories.walk.beats.meet.say = [{ who: "partner", text: "We leave now." }];
  fs.writeFileSync(storyFile, JSON.stringify(stories));
  assert.match(run(), /Ambiguous, needs review/);
  assert.match(run("--resolve", "note-1"), /Resolved note-1/);
  const persisted = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.deepEqual(JSON.parse(persisted[0]), record);
  const last = JSON.parse(persisted.at(-1));
  assert.equal(last.status, "resolved");
  assert.equal(last.previousRevision, "first");
  assert.match(last.timestamp, /Z$/);
  assert.doesNotMatch(run(), /Останься, пожалуйста/);
  assert.throws(() => run("--resolve", "note-1"), /expected one open note/);

  const sameEnglish = [
    { who: "partner", text: { en: "Wait here.", ru: "First translation." } },
    { who: "partner", text: { ru: "Second translation.", en: "Wait here." } },
  ];
  const translatedAnchor = anchor("line", sameEnglish, 0, "en");
  assert.equal(locate("line", sameEnglish, translatedAnchor, "en"), 0);
  assert.equal(locate("line", sameEnglish.slice().reverse(), translatedAnchor, "en"), -1);
  assert.equal(locate("line", sameEnglish, { ...translatedAnchor, version: undefined }, "en"), -1);
  stories.walk.beats.meet.say = sameEnglish.slice().reverse();
  fs.writeFileSync(storyFile, JSON.stringify(stories));
  fs.appendFileSync(file, encode({ ...record, id: "swapped-note", anchor: translatedAnchor }));
  assert.match(run(), /Ambiguous, needs review/);

  const repeated = Array.from({ length: 3 }, () => ({ ...say[0] }));
  const fallback = anchor("line", repeated, 1, "en");
  assert.equal(locate("line", repeated, fallback, "en"), -1);
  repeated[0].text = "A different opening.";
  assert.equal(locate("line", repeated, fallback, "en"), -1);
  assert.equal(locate("line", repeated, undefined, "en"), -1);

  repeated.forEach(assignId);
  assert.equal(new Set(repeated.map((l) => l.id)).size, 3);
  const middle = repeated[1];
  const stable = anchor("line", repeated, 1, "en");
  repeated.splice(1, 1);
  middle.text = "A rewritten line.";
  repeated.push(middle);
  assert.equal(locate("line", repeated, stable, "en"), 2);
  assert.equal(locate("line", [middle, middle], stable, "en"), -1);

  const prior = [{ id: "keep", who: "partner", text: "Same." }, { id: "old", who: "player", text: "Before." },
    { who: "narrator", text: "Legacy." }];
  const incoming = prior.map(({ id, ...l }) => ({ ...l }));
  incoming[1].text = "After.";
  const uncertain = [];
  reconcileLines(incoming, prior, "en", (i) => uncertain.push(i));
  assert.equal(incoming[0].id, "keep");
  assert.notEqual(incoming[1].id, "old");
  assert.ok(incoming[1].id);
  assert.equal(incoming[2].id, undefined);
  assert.deepEqual(uncertain, [1]);

  const localizedIds = sameEnglish.map((line, i) => ({ ...line, id: "localized-" + i }));
  const localizedSwap = sameEnglish.slice().reverse().map((line) => ({ ...line }));
  reconcileLines(localizedSwap, localizedIds, "en");
  assert.deepEqual(localizedSwap.map((l) => l.id), ["localized-1", "localized-0"]);

  const wait = { who: "partner", text: { en: "Wait.", ru: "Wait in Russian." } };
  const emotional = [{ ...wait, emotion: "happy", id: "happy-id" }, { ...wait, emotion: "sad", id: "sad-id" }];
  const reverse = emotional.slice().reverse().map(({ id, ...line }) => line);
  const reverseWarnings = [];
  reconcileLines(reverse, emotional, "en", (i) => reverseWarnings.push(i));
  assert.deepEqual(reverse.map((l) => l.id), ["sad-id", "happy-id"]);
  assert.equal(locate("line", reverse, { id: "happy-id" }, "en"), 1);
  assert.deepEqual(reverseWarnings, []);

  for (const field of ["requires", "expression", "custom"]) {
    const before = [{ ...wait, [field]: { b: 2, a: 1 }, id: "one" }, { ...wait, [field]: { a: 2 }, id: "two" }];
    const after = [{ ...wait, [field]: { a: 2 } }, { ...wait, [field]: { a: 1, b: 2 } }];
    reconcileLines(after, before, "en");
    assert.deepEqual(after.map((l) => l.id), ["two", "one"]);
  }

  const identical = [{ ...wait, id: "old-first" }, { ...wait, id: "old-second" }];
  const replacement = [{ ...wait }, { ...wait }], identicalWarnings = [];
  reconcileLines(replacement, identical, "en", (i) => identicalWarnings.push(i));
  assert.ok(replacement.every((l) => l.id && !identical.some((oldLine) => oldLine.id === l.id)));
  assert.equal(new Set(replacement.map((l) => l.id)).size, 2);
  assert.deepEqual(identicalWarnings, [0, 1]);
  stories.walk.beats.meet.say = replacement;
  fs.writeFileSync(storyFile, JSON.stringify(stories));
  fs.appendFileSync(file, encode({ ...record, id: "repeated-authored-note", shownLine: "Wait twice.", anchor: { id: "old-first" } }));
  assert.match(run(), /Wait twice\.[^\n]*\n  - \*\*Ambiguous, needs review/);

  const legacyCopies = [{ ...wait }, { ...wait }];
  reconcileLines(legacyCopies, legacyCopies.map((l) => ({ ...l })), "en");
  assert.ok(legacyCopies.every((l) => l.id === undefined));

  const authored = { walk: { start: "a", beats: { a: { end: true, say: [
    { id: "first", who: "partner", text: { en: "First.", ru: "One." } },
    { id: "second", who: "partner", text: { en: "Second.", ru: "Two." } },
  ] } } } };
  const source = ScriptText.toText(authored, { lang: "en" });
  const duplicate = source.replace('@line {"id":"first"}', '@line {"id":"first"}\npartner: A copy.\n@line {"id":"first"}');
  assert.ok(ScriptText.fromText(duplicate, authored).report.some((r) => r.level === "error" && /duplicate @line id/.test(r.msg)));
  const noCopiedId = duplicate.replace('A copy.\n@line {"id":"first"}', 'A copy.');
  const inserted = ScriptText.fromText(noCopiedId, authored);
  assert.ok(!inserted.report.some((r) => r.level === "error"));
  const insertedLines = inserted.scripts.walk.beats.a.say;
  assert.equal(insertedLines[0].id, "first");
  assert.ok(insertedLines[1].id && insertedLines[1].id !== "first");
  assert.deepEqual(insertedLines[2].text, { en: "Second.", ru: "Two." });
  const legacy = { walk: { start: "a", beats: { a: { end: true, say: [
    { who: "partner", text: { en: "First.", ru: "One.", de: "Eins." } },
    { who: "partner", text: { en: "Delete me.", ru: "Delete." } },
    { who: "partner", text: { en: "Second.", ru: "Two." } },
    { who: "narrator", text: { en: "Second.", ru: "Narration." } },
    { who: "partner", text: { en: "Last.", ru: "Last." } },
  ] } } } };
  const legacySource = ScriptText.toText(legacy);
  const originalTexts = legacy.walk.beats.a.say.map((l) => l.text);
  for (const [edited, expected] of [
    [legacySource.replace("partner: Delete me.", "partner: Inserted.\npartner: Delete me."),
      [originalTexts[0], "Inserted.", ...originalTexts.slice(1)]],
    [legacySource.replace("partner: Delete me.\n", ""),
      [originalTexts[0], ...originalTexts.slice(2)]],
    [legacySource.replace("partner: First.\n", "").replace("partner: Last.", "partner: Last.\npartner: First."),
      [...originalTexts.slice(1), originalTexts[0]]],
    [legacySource.replace("partner: First.", "partner: Rewritten."),
      ["Rewritten.", ...originalTexts.slice(1)]],
  ]) {
    const result = ScriptText.fromText(edited, legacy);
    assert.ok(!result.report.some((r) => r.level === "error"));
    assert.deepEqual(result.scripts.walk.beats.a.say.map((l) => l.text), expected);
  }
  const translation = ScriptText.toText(authored, { lang: "ru" }).replace(
    'partner: One.\n@line {"id":"first"}\n# en: Second.\npartner: Two.\n@line {"id":"second"}',
    'partner: New two.\n@line {"id":"second"}\npartner: New one.\n@line {"id":"first"}',
  );
  const localized = ScriptText.fromText(translation, authored);
  assert.ok(!localized.report.some((r) => r.level === "error"));
  assert.deepEqual(localized.scripts.walk.beats.a.say.map((l) => l.text.ru), ["New one.", "New two."]);
  assert.deepEqual(select({ en: "Stay" }, "ru", "en"), { text: "Stay", language: "en" });
  console.log("Review notes JSONL, tombstones, resolution, source keys and route coverage passed.");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
