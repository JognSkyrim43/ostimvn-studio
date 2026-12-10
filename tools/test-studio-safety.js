#!/usr/bin/env node
/* Unit tests of the Studio's data-safety helpers: the three-way merge of a pack file changed in two windows
   (view/dev/studio/js/merge.js) and the names made from a mod's name for folders, plugins and exports
   (view/dev/studio/js/names.js). usage: node tools/test-studio-safety.js (exit code 1 when a check fails) */
"use strict";
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "web/js/merge.js"));
const N = require(path.join(ROOT, "web/js/names.js"));

let passed = 0, failed = 0;
function t(what, fn) {
  try { fn(); passed++; console.log("  ok   " + what); }
  catch (e) { failed++; console.log("  FAIL " + what + ": " + e.message); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));

console.log("merge");
const base = {
  walk: { title: "A walk", start: "a", beats: { a: { scene: "S1", lines: [{ who: "npc", text: "Hi" }] } } },
  talk: { title: "A talk", start: "a", beats: { a: { scene: "S2", lines: [{ who: "npc", text: "Yes?" }] } } },
};
t("different stories edited in two windows: both kept", () => {
  const mine = clone(base), theirs = clone(base);
  mine.walk.title = "An evening walk";
  theirs.talk.beats.a.lines[0].text = "What is it?";
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, []);
  assert.strictEqual(r.value.walk.title, "An evening walk");
  assert.strictEqual(r.value.talk.beats.a.lines[0].text, "What is it?");
});
t("different fields of one story: both kept", () => {
  const mine = clone(base), theirs = clone(base);
  mine.walk.title = "Mine";
  theirs.walk.beats.a.scene = "S9";
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, []);
  assert.strictEqual(r.value.walk.title, "Mine");
  assert.strictEqual(r.value.walk.beats.a.scene, "S9");
});
t("the same line changed differently: a conflict, mine kept for now", () => {
  const mine = clone(base), theirs = clone(base);
  mine.walk.beats.a.lines[0].text = "Hello";
  theirs.walk.beats.a.lines[0].text = "Hey";
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, ["walk/beats/a/lines"]);
  assert.strictEqual(r.value.walk.beats.a.lines[0].text, "Hello");
});
t("the same change on both sides is no conflict", () => {
  const mine = clone(base), theirs = clone(base);
  mine.walk.title = theirs.walk.title = "Same";
  assert.deepStrictEqual(M.merge(base, mine, theirs).conflicts, []);
});
t("a new story in each window: both kept, mine first", () => {
  const mine = clone(base), theirs = clone(base);
  mine.mine = { title: "M" }; theirs.theirs = { title: "T" };
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, []);
  assert.deepStrictEqual(Object.keys(r.value), ["walk", "talk", "mine", "theirs"]);
});
t("deleted in the other window and untouched here: deleted", () => {
  const mine = clone(base), theirs = clone(base);
  delete theirs.talk; mine.walk.title = "x";
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, []);
  assert.ok(!("talk" in r.value));
});
t("deleted here and untouched there: deleted", () => {
  const mine = clone(base), theirs = clone(base);
  delete mine.walk;
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, []);
  assert.ok(!("walk" in r.value));
});
t("deleted there but edited here: a conflict, the edit kept", () => {
  const mine = clone(base), theirs = clone(base);
  delete theirs.walk; mine.walk.title = "Edited";
  const r = M.merge(base, mine, theirs);
  assert.deepStrictEqual(r.conflicts, ["walk"]);
  assert.strictEqual(r.value.walk.title, "Edited");
});
t("no base (a file new on both sides) with different content: a conflict per differing key", () => {
  const r = M.merge(undefined, { a: 1, b: 2 }, { a: 1, b: 3 });
  assert.deepStrictEqual(r.conflicts, ["b"]);
});

console.log("names");
t("accents become their plain letter, not a dash", () => {
  assert.strictEqual(N.slug("Björn's Evening"), "bjorns-evening");
  assert.strictEqual(N.slug("Straße nach Weißlauf"), "strasse-nach-weisslauf");
  assert.strictEqual(N.slug("Ærø Œuvre"), "aero-oeuvre");
});
t("markup in a name is not part of file names", () => {
  assert.strictEqual(N.slug('My Lydia mod <b>Test</b> "quotes"'), "my-lydia-mod-test-quotes");
  assert.strictEqual(N.slug("<img src=x onerror=alert(1)>Mod"), "mod");
  assert.strictEqual(N.pluginBase(N.slug('My Lydia mod <b>Test</b> "quotes"')), "MyLydiaModTestQuotes");
});
t("names with nothing usable give an empty slug (the caller's fallback applies)", () => {
  assert.strictEqual(N.slug("Лидия"), "");
  assert.strictEqual(N.slug("<<>>"), "");
});
t("the export folder keeps what MO2 and the servers accept", () => {
  assert.strictEqual(N.modFolder("Björn's <b>Mod</b> & more"), "Bjorn's Mod & more");
  assert.strictEqual(N.modFolder('a/b\\c:d*e?"f'), "a b c d e f");
  assert.strictEqual(N.modFolder("...dots."), "dots");
  assert.ok(/^[A-Za-z0-9][A-Za-z0-9 ._()&'+-]{0,79}$/.test(N.modFolder("x".repeat(200))));
});
t("a copy is named as a copy, and the name is free", () => {
  const taken = ["Jenassa: a showcase", "Jenassa: a showcase (copy)"];
  assert.strictEqual(N.copyName("Jenassa: a showcase", []), "Jenassa: a showcase (copy)");
  assert.strictEqual(N.copyName("Jenassa: a showcase", taken), "Jenassa: a showcase (copy 2)");
  assert.strictEqual(N.copyName("Jenassa: a showcase (copy)", taken), "Jenassa: a showcase (copy 2)");
  assert.strictEqual(N.unique("Mod", ["mod"]), "Mod (2)");
});

t("Studio text calls cast members actors", () => {
  const fs = require("node:fs");
  const files = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    if (e.name === "vendor" || e.name === "data") return [];
    const file = path.join(dir, e.name);
    return e.isDirectory() ? files(file) : /\.(js|html)$/.test(file) && e.name !== "spec.js" ? [file] : [];
  });
  const hits = files("web").flatMap((file) => fs.readFileSync(path.join(ROOT, file), "utf8").split(/\r?\n/).flatMap((line, i) => {
    if (/^\s*(?:\/\/|\/\*|\*)/.test(line) || /t === "person"|\(\?:person\|actor/.test(line)) return [];
    const quoted = line.match(/"[^"]*"|'[^']*'|`[^`]*`/g) || [];
    return quoted.some((text) => !/^["'](?:qm|add)-person["']$/.test(text) && /\b(?:person|people)\b/i.test(text)) ? [`${file}:${i + 1}`] : [];
  }));
  assert.deepStrictEqual(hits, []);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
