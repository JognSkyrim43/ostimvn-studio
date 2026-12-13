"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Search = require("../web/js/build/scene-search");
const CheckCore = require("../web/js/check-core");
const SceneDesc = require("../web/js/scene-desc");
const actionData = require("../web/data/ostim-actions.json");

const man = { intendedSex: "male" };
const woman = { intendedSex: "female" };
const any = { intendedSex: "any" };
const scene = (id, name, actors, props = {}) => ({ id, name, actors, ...props });
const build = (scenes, installed) => {
  const notes = SceneDesc.notes(null, installed, actionData);
  SceneDesc.annotate(scenes, notes);
  const map = Object.fromEntries(scenes.map((s) => [s.id, s]));
  return Search.catalog(map, notes, (id) => !!map[id].base);
};
const ids = (rows) => rows.map((r) => r.id);

test("a middle position belongs to the slot named as the subject of the description", () => {
  const trio = (desc) => scene("trio", "Three friends", [any, any, any], { desc });
  assert.equal(SceneDesc.middleSlot(trio("{{scenedata.actors.1}} stands between {{scenedata.actors.0}} and {{scenedata.actors.2}}.")), 1);
  assert.equal(SceneDesc.middleSlot(trio("The third person sits in the middle.")), 2);
  assert.equal(SceneDesc.middleSlot(trio("The first person leaves room in the middle.")), -1);
});

test("gentle queries rank names and OStim action aliases ahead of passing mentions and mixed activities", () => {
  const { search } = build([
    scene("A", "Approach", [man, woman]),
    scene("B", "Kiss", [man, woman], { actions: [{ type: "kissing" }, { type: "vaginalsex" }] }),
    scene("C", "Meeting", [man, woman], { actions: [{ type: "hug" }] }),
    scene("D", "Farewell hug", [man, woman]),
    scene("E", "Greeting", [man, woman], { tags: ["cuddling"], actions: [{ type: "kissing" }] }),
  ], { descriptions: { A: "They talk about a hug and a kiss." }, meta: { a: ["romantic", []], b: ["romantic", []], e: ["romantic", []] } });
  assert.deepEqual(ids(search({ query: "hug" })), ["D", "C", "A"]);
  assert.deepEqual(ids(search({ query: "kiss", mood: "romantic" })), ["E", "A", "B"]);
  assert.deepEqual(ids(search({ activity: "kiss" })), ["E"]);
  assert.deepEqual(ids(search({ activity: "cuddle" })), ["E"]);
  assert.deepEqual(ids(search({ activity: "sex" })), ["B"]);
});

test("activity chips count matching scenes once and keep overlapping activity groups", () => {
  const { activityCounts, search } = build([
    scene("Friendly", "Hug", [man, woman], { actions: [{ type: "kissing" }] }),
    scene("Mixed", "A scene", [man, woman], { tags: ["deepthroating", "handjob"], actions: [{ type: "vaginalsex" }] }),
    scene("Hands", "A second scene", [man, woman], { actions: [{ type: "handjob" }, { type: "handjob" }] }),
  ]);
  const counts = Object.fromEntries(activityCounts.map(({ id, count }) => [id, count]));
  assert.equal(counts.affection, 1);
  assert.equal(counts.oral, 1);
  assert.equal(counts.vaginal, 1);
  assert.equal(counts.hands, 2);
  assert.deepEqual(ids(search({ activity: "affection" })), ["Friendly"]);
  assert.deepEqual(ids(search({ activity: "oral" })), ["Mixed"]);
});

test("three-actor searches prefer humans and gender mix keeps authored slot order", () => {
  const { search } = build([
    scene("CreatureGroup", "Troll group", [{ type: "troll" }, woman, woman]),
    scene("HumanGroup", "Three friends", [woman, { ...man, dominant: true }, woman]),
    scene("Four", "Four", [man, woman, woman, woman]),
    scene("Pair", "Pair", [man, woman]),
  ], { descriptions: { HumanGroup: "The group meets." } });
  assert.equal(search({ query: "group" })[0].id, "HumanGroup");
  const filtered = search({ query: "group", count: 3, mix: "MFF", lead: "2" });
  assert.deepEqual(ids(filtered), ["HumanGroup"]);
  assert.deepEqual(filtered[0].slots.map((s) => s.sex), ["F", "M", "F"]);
  assert.deepEqual(ids(search({ query: "MFF" })), ["HumanGroup"]);
  assert.deepEqual(ids(search({ fit: (id) => id === "Pair" })), ["Pair"]);
});

test("the positions panel filters the same catalog by ordered slots and the requested leaders", () => {
  const { search } = build([
    scene("Match", "Three friends", [woman, man, woman]),
    scene("Flexible", "Campfire", [any, any, any]),
    scene("DifferentOrder", "On the road", [man, woman, woman]),
    scene("DifferentLead", "At the table", [woman, { ...man, dominant: true }, woman]),
    scene("TwoLeads", "In the courtyard", [{ ...woman, dominant: true }, man, { ...woman, dominant: true }]),
  ]);
  const layout = CheckCore.pairingSlots("FMF");
  assert.deepEqual(ids(search({ count: 3, layout, lead: "=1" })).sort(), ["Flexible", "Match"]);
  assert.deepEqual(ids(search({ count: 3, layout, lead: "=1,3" })), ["TwoLeads"]);
  assert.deepEqual(ids(search({ count: 3, mix: "MFF", lead: "1" })).sort(), ["DifferentOrder", "Flexible", "Match", "TwoLeads"]);
});

test("a stand-in preserves actor count, type, order and place and favors the scene's main action", () => {
  const primary = scene("CouplePack", "Kiss goodbye", [man, woman], { actions: [{ type: "kissing" }, { type: "cuddling" }] });
  const base = { base: true };
  const compatibleKiss = scene("BaseKiss", "Kiss", [man, woman], { ...base, actions: [{ type: "kissing" }] });
  const { entries } = build([
    primary, compatibleKiss,
    scene("Cuddle", "Cuddle", [man, woman], base),
    scene("SoloKiss", "Kiss", [woman], base),
    scene("OtherOrder", "Kiss", [woman, man], base),
    scene("OtherType", "Kiss", [{ type: "troll" }, woman], base),
    scene("Furniture", "Kiss", [man, woman], { ...base, furniture: "bed" }),
    scene("Transition", "Kiss", [man, woman], { ...base, destination: "BaseKiss" }),
  ]);
  assert.deepEqual(ids(entries.filter((r) => Search.compatible(primary, r.scene))), ["BaseKiss", "Cuddle"]);
  assert.equal(Search.closestBase(entries, entries[0], null, new Set()).id, "BaseKiss");
  assert.equal(Search.closestBase(entries, entries[0], null, new Set(["basekiss"])).id, "Cuddle");
  const flexible = scene("Flexible", "Kiss", [any, any]);
  assert.equal(Search.compatible(flexible, compatibleKiss), false);
  assert.equal(Search.compatible(flexible, compatibleKiss, CheckCore.pairingSlots("MF")), true);
});

// "Snap to nearby bed if free": the picker's "Works on bed or floor" and find_scenes(bed_safe) must list the same
// scenes, from the Studio's scene list and from the MCP's scene records (js/mcp/scenes.js), lying first
const bedFiles = {
  LieTogether: { actors: [{ intendedSex: "male", tags: ["lyingback"] }, { intendedSex: "female", tags: ["LyingSide"] }] },
  KneelBoth: { actors: [{ intendedSex: "male", tags: ["kneeling"] }, { intendedSex: "female", tags: ["allfours"] }] },
  StandOne: { actors: [{ intendedSex: "male", tags: ["standing"] }, { intendedSex: "female", tags: ["lyingback"] }] },
  HandstandOne: { actors: [{ intendedSex: "male", tags: ["kneeling"] }, { intendedSex: "female", tags: ["handstanding"] }] },
  Untagged: { actors: [{ intendedSex: "male", tags: ["lyingback"] }, { intendedSex: "female" }] },
  OnBed: { furniture: "doublebed", actors: [{ intendedSex: "male", tags: ["lyingback"] }, { intendedSex: "female", tags: ["lyingback"] }] },
  LieUndress: { destination: "LieTogether", actors: [{ intendedSex: "male", tags: ["lyingback"] }, { intendedSex: "female", tags: ["lyingback"] }] },
};

test("bed or floor: the picker and find_scenes(bed_safe) list the same scenes, lying first", async () => {
  const McpScenes = require("../web/js/mcp/scenes");
  const records = Object.entries(bedFiles).map(([id, j]) => McpScenes.record(id, j, "fixture", "fixture"));
  const S = McpScenes.index(records, new Set(), "fixture");
  const D = { CheckCore: () => CheckCore, scenes: async () => S, SceneDesc };
  const { TOOLS } = require("../web/js/mcp/tools.js")(D, { guideText: () => "", installQuestTools: require("../web/js/mcp/quest-tools.js"),
    ReviewKey: require("../vendor/ostimvn-core/overlay/js/review-key.js") });
  const find = TOOLS.find((t) => t.name === "find_scenes");
  const mcp = JSON.parse((await find.handler({ bed_safe: true, desc: "none" })).text).scenes.map((s) => s.id);

  // the Studio's scene list has the shape of app/src-tauri/src/gamedata.rs: actorTags per slot, lower case
  const list = Object.entries(bedFiles).map(([id, j]) => scene(id, id, j.actors.map((a) => ({ intendedSex: a.intendedSex })), {
    furniture: j.furniture || null, destination: j.destination || null, actorTags: j.actors.map((a) => (a.tags || []).map((t) => t.toLowerCase())) }));
  const map = Object.fromEntries(list.map((s) => [s.id, s]));
  const rows = build(list).search({ place: (id) => CheckCore.bedSafe(map[id]), transition: () => true });
  const picker = rows.sort((a, b) => Number(CheckCore.bedPosture(b.scene) === "lying") - Number(CheckCore.bedPosture(a.scene) === "lying")).map((r) => r.id);

  assert.deepEqual(mcp, ["LieTogether", "KneelBoth"]);
  assert.deepEqual(picker, mcp);
});

test("a story with Snap to nearby bed: warnings for standing, untagged and bed-only scenes, and a bed move without fallback", () => {
  const map = Object.fromEntries(Object.entries(bedFiles).map(([id, j]) => [id, { actors: j.actors.map((a) => ({ intendedSex: a.intendedSex })),
    furniture: j.furniture || null, destination: j.destination || null, actorTags: j.actors.map((a) => (a.tags || []).map((t) => t.toLowerCase())) }]));
  const L = (text) => [{ who: "partner", text: { en: text } }];
  const story = (furniture, then) => ({ title: { en: "T" }, pairing: "MF", setup: { furniture }, start: "a", beats: {
    a: { scene: "LieTogether", say: L("one"), next: "b" }, b: { scene: "StandOne", say: L("two"), next: "c" },
    c: { scene: "Untagged", say: L("three"), next: "d" }, d: { scene: "OnBed", say: L("four"), next: "e" },
    e: { scene: "KneelBoth", say: L("five"), end: true, then } } });
  const run = (scripts) => CheckCore.check(scripts, { scenes: map }).items.map((i) => `${i.where}: ${i.msg}`);
  const snap = { type: "bed", radius: 512, required: false };
  const next = { title: { en: "N" }, pairing: "MF", trigger: "quest", setup: { furniture: { type: "bed" } }, start: "s", beats: { s: { scene: "OnBed", say: L("six"), end: true } } };
  const items = run({ "t-snap": story(snap, { story: "t-bed", furniture: "bed" }), "t-bed": next });
  const at = (beat, re) => items.some((m) => m.includes(`beat '${beat}'`) && re.test(m));
  assert.ok(at("b", /standing actor/), items.join("\n"));
  assert.ok(at("c", /posture/));
  assert.ok(at("d", /needs a doublebed.*floor/));
  assert.ok(!at("a", /Snap to nearby bed/) && !at("e", /Snap to nearby bed/));
  assert.ok(at("e", /no fallback: when no free bed is near/));
  // a required bed is the author's choice: no bed-or-floor warnings; a fallback story silences the move warning
  const required = run({ "t-snap": story({ type: "bed", required: true }, { story: "t-bed", furniture: "bed", fallback: "t-snap" }), "t-bed": next });
  assert.ok(!required.some((m) => /Snap to nearby bed|no fallback: when no free/.test(m)), required.join("\n"));
});
