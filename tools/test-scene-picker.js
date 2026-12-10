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
