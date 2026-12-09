"use strict";
const assert = require("node:assert/strict");
const { spawnSync, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { callTool } = require("./studio-mcp/server.js");

const cli = path.join(__dirname, "script-text.js");
const story = "review-story";
const meta = { id: "review-pack", language: "en" };
const line = (text, extra) => ({ who: "player", text, ...extra });
const base = {
  [story]: {
    title: "The road",
    trigger: "manual",
    start: "talk",
    beats: {
      talk: {
        say: [
          line("The old words.", { emotion: "happy", text: { en: "The old words.", de: "Die alten Worte." } }),
          line("An anchor."), line("Move this.", { id: "move" }), line("A second anchor."), line("A third anchor."),
        ],
        prompt: "Which way?", choices: [{ text: "Go north", next: "finish" }, { text: "Go south", next: "finish" }],
      },
      removed: { say: [line("This beat is gone.")], end: true },
      finish: { say: [line("The last line."), line("This line is gone.")], end: true },
    },
  },
};
const working = structuredClone(base);
const { talk, finish } = working[story].beats;
working[story].beats = { finish, talk, added: { say: [line("New beat.")], end: true } };
const moved = talk.say.splice(2, 1)[0];
moved.text = "Moved and edited.";
talk.say.push(moved);
talk.say.splice(2, 0, line("Inserted."));
talk.say[0].text.en = "The new words.";
talk.prompt = "Which road?";
talk.choices[0].text = "Take the north road";
finish.say.pop();

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "osv-review-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const before = path.join(root, "base pack");
  const after = path.join(root, "pack");
  const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value) + "\n");
  for (const [dir, data] of [[before, base], [after, working]]) {
    fs.mkdirSync(dir);
    write(path.join(dir, "pack.json"), meta);
    write(path.join(dir, "story.json"), data);
  }
  const diff = path.join(root, "changes.md");
  const verdicts = path.join(root, "verdicts.md");
  const run = (...argv) => spawnSync(process.execPath, [cli, ...argv], { cwd: root, encoding: "utf8" });
  return { root, before, after, diff, verdicts, write, run, file: path.join(after, "story.json") };
}

function entries(text) {
  return [...text.matchAll(/^### (\d+)\. (.+)\n(<!-- osv-review .+ -->)\n\nOLD: (.*)\n\nNEW: (.*)$/gm)]
    .map(([, number, heading, key, old, next]) => ({ number, heading, key, old, next }));
}

test("CLI review round trip preserves structure, emotions and other languages", (t) => {
  const f = fixture(t);
  const generated = f.run("diff", f.after, "--base-dir", f.before, "--script", story, "--out", f.diff);
  assert.equal(generated.status, 0, generated.stderr);
  const md = fs.readFileSync(f.diff, "utf8"), rows = entries(md);
  assert.match(md, /Changes: 8 \| review-story \(8\)/);
  assert.equal(rows.length, 8);
  assert.ok(rows.some((r) => r.heading.endsWith("(MOVED)") && r.next === "player: Moved and edited."));
  assert.ok(rows.some((r) => r.heading.includes("/ added (ADDED)") && r.old === ""));
  assert.ok(rows.some((r) => r.heading.includes("/ removed (REMOVED)") && r.next === ""));
  assert.ok(rows.some((r) => r.heading.includes("/ talk (ADDED)") && r.next === "player: Inserted."));
  assert.ok(rows.some((r) => r.heading.includes("/ finish (REMOVED)") && r.old === "player: This line is gone."));
  assert.ok(!rows.some((r) => r.next.includes("anchor") || r.next.includes("last line")));
  const edit = rows.find((r) => r.next === "player (happy): The new words.");
  const prompt = rows.find((r) => r.next === "@prompt Which road?");
  const choice = rows.find((r) => r.next === "* Take the north road");
  const insertion = rows.find((r) => r.next === "player: Inserted.");
  fs.writeFileSync(f.verdicts, [
    "### 999", edit.key, "REVERT", "",
    "### " + prompt.number, "TWEAK: North or south?", "",
    "### " + choice.number, "KEEP", "",
    "### " + insertion.number, "TWEAK: player: Added here.\\nSecond sentence. \\\\ literal.",
  ].join("\r\n"));
  const apply = (...flags) => f.run("apply-review", f.after, f.verdicts, "--diff", f.diff, ...flags);
  const initial = fs.readFileSync(f.file, "utf8");
  const preview = apply("--dry");
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /REVERT: "The old words\."/);
  assert.match(preview.stdout, /TWEAK: "North or south\?"/);
  assert.equal(fs.readFileSync(f.file, "utf8"), initial);
  const result = apply();
  assert.equal(result.status, 0, result.stderr);
  const expected = structuredClone(working);
  expected[story].beats.talk.say[0].text.en = "The old words.";
  expected[story].beats.talk.say[2].text = "Added here.\nSecond sentence. \\ literal.";
  expected[story].beats.talk.prompt = "North or south?";
  assert.deepEqual(JSON.parse(fs.readFileSync(f.file, "utf8")), expected);
  assert.match(apply("--dry").stderr, /stale diff/);
});

test("review refuses the entire verdict file and reports each fix", (t) => {
  const f = fixture(t);
  const md = f.run("diff", f.after, "--base-dir", f.before).stdout, rows = entries(md);
  const edit = rows.find((r) => r.next.startsWith("player (happy)"));
  const prompt = rows.find((r) => r.next.startsWith("@prompt"));
  const removed = rows.find((r) => r.next === "");
  const choice = rows.find((r) => r.next.startsWith("*"));
  fs.writeFileSync(f.diff, md);
  fs.writeFileSync(f.verdicts, [
    "### " + edit.number, "TWEAK: narrator: Changed speaker.",
    "### " + removed.number, "REVERT",
    "### " + choice.number, "REVERT",
    "### 999", "KEEP",
  ].join("\n"));
  const stale = structuredClone(working);
  stale[story].beats.talk.prompt = "A later change";
  f.write(f.file, stale);
  const initial = fs.readFileSync(f.file, "utf8");
  for (const flags of [[], ["--dry"]]) {
    const result = f.run("apply-review", f.after, f.verdicts, "--diff", f.diff, ...flags);
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp("#" + prompt.number + ": stale diff"));
    assert.match(result.stderr, /change the speaker or emotion/);
    assert.match(result.stderr, /would change structure/);
    assert.match(result.stderr, /absent from the diff/);
    assert.equal((result.stderr.match(/FIX:/g) || []).length, 4);
    assert.match(result.stdout, /REVERT: "Go north"/);
    assert.equal(fs.readFileSync(f.file, "utf8"), initial);
  }
  stale[story].beats.talk.prompt = working[story].beats.talk.prompt;
  stale[story].beats.talk.choices[0].next = "missing-beat";
  f.write(f.file, stale);
  fs.writeFileSync(f.verdicts, "### " + choice.number + "\nREVERT\n");
  assert.match(f.run("apply-review", f.after, f.verdicts, "--diff", f.diff).stderr, /not a beat/);
});

test("external Git pack works in the CLI and Studio MCP", async (t) => {
  const f = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: f.root, stdio: "pipe" });
  git("init", "-q");
  f.write(f.file, base);
  git("add", "--", "pack");
  git("-c", "user.name=Review Test", "-c", "user.email=review@example.org", "commit", "-qm", "base");
  f.write(f.file, working);
  const fromGit = f.run("diff", f.after);
  assert.equal(fromGit.status, 0, fromGit.stderr);
  assert.equal(fromGit.stdout, f.run("diff", f.after, "--base-dir", f.before).stdout);
  assert.notEqual(f.run("diff", f.after, "--base", "missing-ref").status, 0);
  assert.equal(f.run("diff", f.after, "--lang", "de", "--base", "HEAD").status, 0);
  const reply = await callTool("diff_text", { pack: f.after });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  assert.equal(reply.content[0].text, fromGit.stdout);
  const ed = entries(fromGit.stdout).find((r) => r.next === "player (happy): The new words.");
  const args = { pack: f.after, diff: fromGit.stdout, verdicts: "### " + ed.number + "\nREVERT" };
  const exported = await callTool("export_text", { pack: f.after, stories: [story] });
  assert.match(exported.content[0].text, /The new words/);
  const initial = fs.readFileSync(f.file, "utf8");
  const dry = await callTool("apply_review", { ...args, dry_run: true });
  assert.equal(dry.isError, undefined, dry.content[0].text);
  assert.equal(JSON.parse(dry.content[0].text).changes[0].text, "The old words.");
  assert.equal(fs.readFileSync(f.file, "utf8"), initial);
  const applied = await callTool("apply_review", args);
  assert.equal(applied.isError, undefined, applied.content[0].text);
  assert.equal(JSON.parse(fs.readFileSync(f.file, "utf8"))[story].beats.talk.say[0].text.en, "The old words.");
});

test("export_text resolves a known pack without its out/studio alias", async () => {
  const reply = await callTool("export_text", { pack: "out/studio/ostimvn" });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  assert.match(reply.content[0].text, /^# OStim VN script text v1/);
});
