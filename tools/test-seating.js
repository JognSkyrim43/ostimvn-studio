// Unit tests for the shared actor ordering, pairing seating and version choice (view/dev/studio/js/check-core.js), as
// the Studio's play mode (play/host.js H.pickVersion) and its "would it play?" check (play/wouldplay.js) use them. They
// mirror dll/src/Seating.cpp (Seat, Arrange, Choose): keep the two in step.
// usage: node tools/test-seating.js   (exit code 1 on a failure)
// Scene ids here are made up for the tests (no game data is read).
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const { execFileSync } = require("child_process");
const CC = require("../web/js/check-core.js");
const root = path.join(__dirname, "..");

let failed = 0, passed = 0;
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${g}\n  want ${w}`);
}

{
  const story = { start: "done", beats: { done: { end: true } } };
  const cases = CC.check({ "quest-storm": story, "QUEST-STORM": story, "Quest-Storm": story, "quest-clear": story }).items
    .filter((item) => item.msg.includes("only by case"));
  eq("case-only script ids warn once per group", cases.map((item) => [item.level, item.scriptId]), [["warn", "QUEST-STORM"]]);
}

// browser scripts (window.*) in a sandbox with CheckCore and a fake Store
function loadBrowser(file, extra, source = (filename) => fs.readFileSync(path.join(root, filename), "utf8")) {
  const standIns = require("../vendor/ostimvn-core/overlay/js/stand-ins.js");
  const window = Object.assign({ CheckCore: CC, OsvStandIns: standIns, OsvSpec: require("../web/js/spec.js"), OsvCheckScenes: require("../web/js/check-scenes.js"), addEventListener() {} }, extra || {});
  const ctx = vm.createContext({ window, self: window, CheckCore: window.CheckCore, Store: window.Store, OsvStandIns: standIns,
    ScriptText: require("../web/js/script-text.js"),
    location: { origin: "http://x", search: "" }, console, setTimeout, clearTimeout, setInterval, clearInterval });
  vm.runInContext(source("web/js/build/util.js"), ctx);
  ctx.BuildUtil = window.BuildUtil;
  vm.runInContext(source(file), ctx);
  return window;
}
function studio(scripts, scenes) {
  const Store = previewStore(scripts, scenes);
  const w = loadBrowser("web/js/play/host.js", { Store });
  w.PlayHost.init(Store, null);
  const wp = loadBrowser("web/js/play/wouldplay.js").WouldPlay;
  return { H: w.PlayHost, W: wp };
}
function previewStore(scripts, scenes) {
  return { state: { scenes, pack: null }, scripts: () => scripts, quests: () => null, npc: () => null, loadCastNpcs: async () => {} };
}
const slot = (sex, extra) => Object.assign({ intendedSex: sex === "M" ? "male" : sex === "F" ? "female" : null }, extra || {});
// the role names in slot order of a host pick
const rolesOfPick = (pk) => (pk.order ? pk.order.map((i) => pk.base[i]) : null);
// the role names in slot order of a wouldplay pick (its actors: { role })
const rolesOfWould = (c) => (c.order ? c.order.map((a) => a.role) : null);

const LYDIA = "Skyrim.esm|0A2C8E", AELA = "Skyrim.esm|01A696";
const beat = (scene, extra) => Object.assign({ scene, say: [{ who: "narrator", text: "..." }], end: true }, extra || {});

{
  const scenes = { TestOpening: { actors: [slot("M"), slot("F"), slot("M", { dominant: true })] } };
  const story = { title: "Three travelers", cast: { guide: {}, scout: {}, hero: { id: "player" } },
    start: "a", beats: { a: beat("TestOpening") } };
  const check = (setup) => CC.check({ travelers: { ...story, setup } }, { scenes }).items;
  const seatingErrors = (setup) => check(setup).filter((i) => i.level === "error" && /Actor positions|Lead actors/.test(i.where));
  eq("invalid seating lists report both fields", seatingErrors({ positions: "player", dominant: "guide" }).map((i) => i.where),
    ["script 'travelers' Actor positions", "script 'travelers' Lead actors"]);
  eq("seating lists require strings", seatingErrors({ positions: [false], dominant: [42] }).length, 2);
  eq("seating rejects unbound speech aliases", seatingErrors({ positions: ["partner"], dominant: ["narrator", "partner2"] })
    .map((i) => i.msg.match(/'([^']+)'/)[1]), ["partner", "narrator", "partner2"]);
  eq("seating takes the player and named cast roles", seatingErrors({ positions: ["hero", "guide", "scout"], dominant: ["player"] }), []);
  const fitWarnings = (dominant) => check({ dominant }).filter((i) => i.level === "warn" && i.msg.includes("cannot match the opening scene"));
  eq("two distinct Lead actors cannot fill one dominant slot", fitWarnings(["guide", "scout"]).length, 1);
  eq("two names for the player count as one Lead actor", fitWarnings(["hero", "player"]).length, 0);
}

// the seat in words (the seat section's summary, the head button): a conjured seat is always a chair
{
  const { seatPlace } = loadBrowser("web/js/build/util.js").BuildUtil;
  eq("a bench seat with summon says a chair is conjured", seatPlace({ furniture: "bench", summon: true }), "a bench (a chair is conjured if none is free)");
  eq("a standing seat never says conjured", seatPlace({ furniture: "none", summon: true }), "standing");
}

// ---------------------------------------------------------------- 1. FF with dom, the player as sub
{
  const scenes = { TestStandFF: { actors: [slot("F"), slot("F")] } };
  const scripts = { ff: { title: "t", pairing: "FF", cast: { lydia: { id: LYDIA } }, setup: { dominant: ["lydia"] }, start: "a", beats: { a: beat("TestStandFF") } } };
  const { H, W } = studio(scripts, scenes);
  const pk = H.pickVersion("ff", [{ type: "npc", sex: "F" }, { type: "npc", sex: "F" }]);
  eq("FF dom: host order", rolesOfPick(pk), ["lydia", "player"]);
  const c = W.choose(scripts, "ff", { actors: [{ role: "lydia", id: LYDIA, sex: "F", type: "npc" }], playerSex: "F", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" }, true);
  eq("FF dom: wouldplay order", rolesOfWould(c), ["lydia", "player"]);
  eq("FF dom: the roles stay with their actors", Object.keys(c.roles).map((r) => r + ":" + (c.roles[r].role || "")), ["lydia:lydia"]);
}

// ---------------------------------------------------------------- 2. "**" with dom (and a tagged dominant slot 2)
{
  const scenes = { TestAny: { actors: [slot(null), slot(null)] }, TestAnyDom2: { actors: [slot(null), slot(null, { dominant: true })] } };
  const mk = (scene) => ({ s: { title: "t", pairing: "**", cast: { lydia: { id: LYDIA } }, setup: { dominant: ["lydia"], positions: ["player", "lydia"] }, start: "a", beats: { a: beat(scene) } } });
  for (const [scene, want] of [["TestAny", ["lydia", "player"]], ["TestAnyDom2", ["player", "lydia"]]]) {
    const scripts = mk(scene);
    const { H } = studio(scripts, scenes);
    eq(`** dom on ${scene} (dom before positions)`, rolesOfPick(H.pickVersion("s", "**")), want);
  }
  // no pairing at all: the start scene's slots seat the dom the same way (A: every story)
  const scripts = { s: { title: "t", cast: { lydia: { id: LYDIA } }, setup: { dominant: ["lydia"] }, start: "a", beats: { a: beat("TestAny") } } };
  const { H } = studio(scripts, scenes);
  eq("no pairing, dom", rolesOfPick(H.pickVersion("s", "**")), ["lydia", "player"]);
  // the player as dom: the given order already fits and stays
  scripts.s.setup.dominant = ["player"];
  eq("no pairing, player dom", rolesOfPick(H.pickVersion("s", "**")), ["player", "lydia"]);
}

// ---------------------------------------------------------------- 3. MMF with positions
{
  const scenes = { TestMMF: { actors: [slot("M"), slot("M"), slot("F")] } };
  const scripts = { s: { title: "t", pairing: "MMF", cast: { a: {}, b: {} }, setup: { positions: ["a", "player", "b"] }, start: "x", beats: { x: beat("TestMMF") } } };
  const { H } = studio(scripts, scenes);
  const sx = (pl, a, b) => H.order(scripts.s).map((r) => ({ type: "npc", sex: { player: pl, a, b }[r] }));
  eq("MMF positions kept", rolesOfPick(H.pickVersion("s", sx("M", "M", "F"))), ["a", "player", "b"]);
  // positions can't be kept in full (b is a woman, slot 1 is a man's): the most of it, then the given order
  scripts.s.setup.positions = ["b", "player", "a"];
  eq("MMF positions partly kept", rolesOfPick(H.pickVersion("s", sx("M", "M", "F"))), ["a", "player", "b"]);
  eq("H.order lists each actor once", H.order(scripts.s), ["b", "player", "a"]);
}


{
  const actors = [{ id: AELA, sex: "F" }, { id: LYDIA, sex: "F" }, { id: "player", player: true, sex: "M" }];
  const cast = { aela: { id: AELA }, lydia: { id: LYDIA } };
  const versions = [
    { id: "join", pairing: "FFM", cast, setup: { positions: ["aela", "lydia", "player"] } },
    { id: "join-mff", versionOf: "join", pairing: "MFF", cast, setup: { positions: ["player", "lydia", "aela"] } },
  ];
  // For this cast OStim's migration sort moves the player first and keeps the NPCs' relative order.
  const predictSort = (input) => input.slice().sort((a, b) => Number(!!b.player) - Number(!!a.player));
  const plans = versions.map((version) => {
    const seats = CC.seatOrder(version, actors, { pairing: CC.pairingSlots(version.pairing) });
    const input = seats.order.map((i) => actors[i]);
    const sorted = predictSort(input);
    return { version, seats, input, sorted, fits: CC.fitsSlots(version.pairing, sorted) };
  });
  eq("versioned watch join: the FFM input sorts into MFF with Aela first",
    [plans[0].sorted.map((a) => a.id), plans[0].fits], [["player", AELA, LYDIA], false]);
  const accepted = plans.find((plan) => plan.fits);
  eq("versioned watch join: use the MFF version's own input after FFM fails",
    [accepted?.version.id, accepted?.input.map((a) => a.id), accepted?.sorted.map((a) => a.id)],
    ["join-mff", ["player", LYDIA, AELA], ["player", LYDIA, AELA]]);
  eq("versioned watch join: role names retain the original actors",
    [actors[accepted?.seats.roles.lydia]?.id, actors[accepted?.seats.roles.aela]?.id], [LYDIA, AELA]);
}

// ---------------------------------------------------------------- 4. a creature-first scene
{
  const scenes = { TestTroll: { actors: [{ intendedSex: null, type: "troll" }, slot("F")] } };
  const scripts = { s: { title: "t", pairing: [{ sex: "F" }, { type: "troll" }], start: "a", beats: { a: beat("TestTroll") } } };
  eq("creature-first: seated pairing", CC.seatedSlots(scripts, scripts.s, scenes), [{ type: "troll", sex: "*" }, { type: "npc", sex: "F" }]);
  const { H, W } = studio(scripts, scenes);
  eq("creature-first: host order", rolesOfPick(H.pickVersion("s", [{ type: "npc", sex: "F" }, { type: "troll", sex: "*" }])), ["partner", "player"]);
  const c = W.choose(scripts, "s", { actors: [{ role: "partner", id: "x", sex: "", type: "troll" }], playerSex: "F", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" }, true);
  eq("creature-first: wouldplay order", rolesOfWould(c), ["partner", "player"]);
}

// ---------------------------------------------------------------- 5. an unsexed first scene with a later MF beat (C)
{
  const scenes = { TestAny: { actors: [slot(null), slot(null)] }, TestMF: { actors: [slot("M"), slot("F")] } };
  const scripts = { s: { title: "t", pairing: "FM", start: "a", beats: { a: beat("TestAny", { end: undefined, next: "b" }), b: beat("TestMF") } } };
  eq("unsexed first scene: seated for every beat", CC.seatedSlots(scripts, scripts.s, scenes).map((x) => x.sex).join(""), "MF");
  const res = CC.check(scripts, { scenes, isBase: () => true });
  eq("unsexed first scene: no slot error", res.items.filter((i) => i.level === "error").map((i) => i.msg), []);
}

// ---------------------------------------------------------------- 6. versions in file order regardless of the input order (D)
{
  const scenes = { TestFM: { actors: [slot("F"), slot("M")] }, TestAny: { actors: [slot(null), slot(null)] } };
  // the main story needs the actors reordered (F slot first); a later version takes them as given: the main one plays
  const scripts = {
    s: { title: "t", pairing: "MF", cast: { lydia: { id: LYDIA } }, start: "a", beats: { a: beat("TestFM") } },
    "s-any": { versionOf: "s", pairing: "**", start: "a", beats: { a: beat("TestAny") } },
  };
  const { H, W } = studio(scripts, scenes);
  const pk = H.pickVersion("s", [{ type: "npc", sex: "M" }, { type: "npc", sex: "F" }]);
  eq("file order: host picks the main story", [pk.id, rolesOfPick(pk)], ["s", ["lydia", "player"]]);
  const c = W.choose(scripts, "s", { actors: [{ role: "lydia", id: LYDIA, sex: "F", type: "npc" }], playerSex: "M", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" }, true);
  eq("file order: wouldplay picks the main story", [c.id, rolesOfWould(c)], ["s", ["lydia", "player"]]);
  // a running scene keeps OStim's order: the main story doesn't fit it, the version does
  const r = W.choose(scripts, "s", { actors: [{ role: "lydia", id: LYDIA, sex: "F", type: "npc" }], playerSex: "M", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" }, false);
  eq("running scene: the version that fits as is", r.id, "s-any");
}

// ---------------------------------------------------------------- 7. positions without the player (I)
{
  const scenes = { TestAny: { actors: [slot(null), slot(null)] } };
  const scripts = { s: { title: "t", cast: { lydia: { id: LYDIA } }, setup: { positions: ["lydia"] }, start: "a", beats: { a: beat("TestAny") } } };
  const { H } = studio(scripts, scenes);
  eq("positions without the player: H.order", H.order(scripts.s), ["lydia", "player"]);
  eq("positions without the player: positionedRoles", CC.positionedRoles(scripts.s), ["lydia", "player"]);
  eq("positions without the player: seated", rolesOfPick(H.pickVersion("s", "**")), ["lydia", "player"]);
}

// ---------------------------------------------------------------- 8. solo
{
  const scenes = { TestSoloM: { actors: [slot("M")] } };
  const scripts = { s: { title: "t", pairing: "M", start: "a", beats: { a: beat("TestSoloM") } }, n: { title: "t", start: "a", beats: { a: beat("TestSoloM") } } };
  const { H, W } = studio(scripts, scenes);
  eq("solo: host", rolesOfPick(H.pickVersion("s", "M")), ["player"]);
  const o = { actors: [], playerSex: "M", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" };
  eq("solo: wouldplay", rolesOfWould(W.choose(scripts, "s", o, true)), ["player"]);
  eq("solo without a pairing", rolesOfWould(W.choose(scripts, "n", o, true)), ["player"]);
  eq("solo with a partner: actors", W.choose(scripts, "n", Object.assign({}, o, { actors: [{ role: "x", id: "y", sex: "F", type: "npc" }] }), true).why, "actors");
}

// ---------------------------------------------------------------- the pieces
{
  // seatOrder: sex filter, intended sex only off, the cap, roles bound on the given order
  const st = [{ type: "npc", sex: "M", dom: true }, { type: "npc", sex: "F", dom: false }];
  const s = { cast: { x: {}, y: {} }, setup: { dominant: ["y"] } };
  const actors = [{ player: true, sex: "M" }, { id: "a", sex: "F" }, { id: "b", sex: "M" }];
  const st3 = [{ type: "npc", sex: "M", dom: true }, { type: "npc", sex: "M", dom: false }, { type: "npc", sex: "F", dom: false }];
  const r = CC.seatOrder(s, actors, { start: st3 });
  eq("seatOrder: y (the 2nd actor given) is dom in slot 1", [r.order, r.roles], [[2, 0, 1], { x: 1, y: 2 }]);
  eq("seatOrder: FF on an MF scene", CC.seatOrder({}, [{ player: true, sex: "F" }, { sex: "F" }], { start: st }).why, "sexes");
  eq("seatOrder: intended sex only off: a sex fit is preferred, not needed", CC.seatOrder({}, [{ player: true, sex: "F" }, { sex: "F" }], { start: st, sexOnly: false }).order, [0, 1]);
  eq("seatOrder: futa (B) takes a male slot only loose", [CC.seatOrder({}, [{ player: true, sex: "B" }, { sex: "B" }], { start: [{ sex: "M" }, { sex: "M" }] }).why, CC.seatOrder({}, [{ player: true, sex: "B" }, { sex: "B" }], { start: [{ sex: "M" }, { sex: "M" }], loose: true }).order], ["sexes", [0, 1]]);
  eq("indexPerms: identity first", [...CC.indexPerms(3)].slice(0, 3), [[0, 1, 2], [0, 2, 1], [1, 0, 2]]);
  eq("indexPerms: 9 actors keep the given order", [...CC.indexPerms(9)].length, 1);
  eq("bindCast: id first, then the rest in cast order", CC.bindCast({ cast: { x: {}, l: { id: LYDIA }, p: { id: "player" } } }, [{ player: true }, { id: AELA }, { id: LYDIA }]).roles, { p: 0, l: 2, x: 1 });
  // startScene (B): a start beat without a scene starts in the first scene that has data
  const scenes = { TestA: { actors: [slot("M"), slot("F")] }, X: { actors: [slot("M"), slot("F")] } };
  eq("startScene: start beat's", CC.startScene({ start: "a", beats: { a: beat("X"), b: beat("TestA") } }, scenes), "X");
  eq("startScene: no scene on the start beat", CC.startScene({ start: "a", beats: { a: { say: [], next: "b" }, b: beat("TestA") } }, scenes), "TestA");
  // findScene (F): any letter case, the data's own spelling
  eq("findScene: any case", CC.findScene(scenes, "testa")[0], "TestA");
  eq("firstScene: use the effective stand-in", CC.firstScene({ start: "a", beats: { a: { scene: "TestB", sceneMissing: "TestA", fallback: "TestB" } } }, Object.assign({ TestB: { actors: [slot("F")] } }, scenes))[0], "TestB");
}

// ---------------------------------------------------------------- the checker: case, whole-number beat ids, dom drift (F, M, P)
{
  const scenes = { TestMF: { actors: [slot("M"), slot("F")] }, TestMFTwoDom: { actors: [slot("M", { dominant: true }), slot("F", { dominant: true })] } };
  const scripts = {
    s: { title: "t", pairing: "MF", cast: { lydia: { id: LYDIA } }, setup: { dominant: ["player"] }, start: "a",
      beats: { a: beat("testmf", { end: undefined, next: "2" }), 2: beat("TestMFTwoDom") } },
  };
  const msgs = CC.check(scripts, { scenes, isBase: () => true }).items.map((i) => i.msg);
  eq("check: scene id case", msgs.some((m) => /scene id case: use 'TestMF'/.test(m)), true);
  eq("check: whole-number beat id", msgs.some((m) => /beat id '2' is a whole number/.test(m)), true);
  eq("check: dom drift", msgs.find((m) => /Lead slots are 1 and 2/.test(m)), "scene 'TestMFTwoDom''s Lead slots are 1 and 2; the first scene's is 1: lydia takes the Lead here");
}

// One branch swaps, the other keeps the opening order. Both reach the same scene.
{
  const scenes = { MF: { actors: [slot("M"), slot("F")] }, FM: { actors: [slot("F"), slot("M")] } };
  const swap = ["lydia", "player"];
  const s = { title: "Walk", pairing: "MF", cast: { lydia: { id: LYDIA } }, setup: { dominant: ["player"] }, start: "a",
    beats: {
      a: beat("MF", { end: undefined, choices: [{ text: "Trade", next: "trade" }, { text: "Stay", next: "stay" }] }),
      trade: beat("FM", { positions: swap, end: undefined, next: "later" }),
      stay: beat("MF", { end: undefined, next: "merge" }),
      later: beat("FM", { end: undefined, next: "merge" }),
      merge: beat("MF", { end: undefined, next: "reset" }),
      reset: beat("MF", { positions: ["player", "lydia"] }),
    } };
  const check = (sexOnly = true) => CC.check({ s }, { scenes, sexOnly, isBase: () => true }).items;
  const items = check();
  eq("swapped Lead follows its own path", items.filter((i) => /lydia takes the Lead/.test(i.msg)).map((i) => i.beatId), ["trade", "later", "merge"]);
  eq("only the swapped path conflicts at the merge", items.filter((i) => /other sex/.test(i.msg)).map((i) => i.beatId), ["merge"]);
  eq("reversed scene fits after a swap", items.filter((i) => i.level === "error"), []);
  eq("unrestricted sex skips the order warning", check(false).some((i) => /other sex/.test(i.msg)), false);
  const { H } = studio({ s }, scenes);
  H.scriptId = "s";
  H.startBeat = "later";
  eq("Play from here inherits the swap", H.scripts().s.beats.later.positions, swap);
  eq("preview leaves the inherited step unchanged", s.beats.later.positions, undefined);
  H.startBeat = "merge";
  eq("a merge does not silently take one branch's swap", H.scripts().s.beats.merge.positions, undefined);
  delete s.beats.trade.scene;
  eq("dialogue-only swap checks the scene still playing", check().some((i) => i.beatId === "trade" && /other sex/.test(i.msg)), true);
  s.beats.trade.positions = ["player", "missing"];
  eq("unknown role", check().some((i) => i.level === "error" && /missing.*cast role/.test(i.msg)), true);
  s.beats.trade.positions = ["player"];
  eq("partial swap", check().some((i) => i.level === "error" && /positions needs all 2/.test(i.msg)), true);
}

// ---------------------------------------------------------------- the dev test osvdev-dom (tests/packs/ostimvn-dev): no pairing, Lydia dom
{
  const scripts = JSON.parse(fs.readFileSync(path.join(root, "vendor/ostimvn-core/tests/packs/ostimvn-dev/osvdev-dom.json"), "utf8"));
  // the OARE scenes as /api/scenes gives them: two "any" slots, none tagged (slot 1 is the dominant one)
  const any = { actors: [{ intendedSex: "any", type: "npc" }, { intendedSex: "any", type: "npc" }] };
  const scenes = { OARE_StandingHandHolding: any, OARE_StandingTwoHandsHolding: any, OStim2PStandingHandHoldingLowMF: { actors: [slot("M"), slot("F")] } };
  const { H, W } = studio(scripts, scenes);
  eq("osvdev-dom: host order (male player, Lydia)", rolesOfPick(H.pickVersion("osvdev-dom", "MF")), ["lydia", "player"]);
  const c = W.choose(scripts, "osvdev-dom", { actors: [{ role: "lydia", id: LYDIA, sex: "F", type: "npc" }], playerSex: "M", playerType: "npc", scenes, flags: {}, known: () => true, sceneNote: () => "" }, true);
  eq("osvdev-dom: wouldplay order", rolesOfWould(c), ["lydia", "player"]);
}

// ---------------------------------------------------------------- would it play: the reason when a flag is unmet
{
  // the main story is for two women; the version fits a man and a woman (F slot first) but needs a flag. The Play list
  // keeps the given order (player first), so there the version fits only in another order; a new thread reseats them
  const scenes = { TestFF: { actors: [slot("F"), slot("F")] }, TestFM: { actors: [slot("F"), slot("M")] } };
  const scripts = {
    s: { title: "t", pairing: "FF", trigger: ["manual", "quest"], cast: { lydia: { id: LYDIA } }, start: "a", beats: { a: beat("TestFF") } },
    "s-mf": { versionOf: "s", pairing: "MF", requires: { flags: { "test.met": 1 } }, start: "a", beats: { a: beat("TestFM") } },
  };
  const { W } = studio(scripts, scenes);
  const o = { scripts, storyId: "s", actors: [{ role: "lydia", id: LYDIA, sex: "F", type: "npc" }], playerSex: "M", playerType: "npc", scenes, known: () => true, sceneNote: () => "" };
  const v = W.check(Object.assign({ flags: {} }, o));
  eq("flags unmet: the verdict is flags, on the version that fits", [v.ok, v.reason, v.version, v.route], [false, "flags", "s-mf", "quest"]);
  const q = v.routes.find((r) => r.key === "quest");
  eq("flags unmet: each version's first failing check", q.versions.map((x) => [x.id, x.why]), [["s", "sexes"], ["s-mf", "flags"]]);
  const m = v.routes.find((r) => r.key === "manual");
  eq("Play list: the version fits only in another order (not 'in any order')", [m.reason, m.version, /only in another slot order/.test(m.detail)], ["sexes", "s-mf", true]);
  eq("flags met: plays", W.check(Object.assign({ flags: { "test.met": 1 } }, o)).ok, true);
}

// Preview state fitting shares the verdict checks without touching live state during planning.
{
  const scenes = { TestStandMF: { actors: [slot("M"), slot("F")] } };
  const scripts = { s: { title: "t", trigger: "test", pairing: "MF", cast: { lydia: { id: LYDIA } },
    requires: { flags: { route: "!=0", keep: 4 }, quest: { Q: ">=10" }, global: { G: 2 }, follower: "lydia",
      rank: { lydia: ">=1" }, item: { I: 2 }, nearby: { lydia: 256 }, where: { indoors: true, weather: "rain" }, hour: [22, 5] },
    start: "a", beats: { a: beat("TestStandMF") } } };
  const { W } = studio(scripts, scenes);
  const keys = ["quest|Q", "global|G", "follower|lydia", "rank|lydia", "item|I", "nearby|lydia", "where"];
  const game = { hour: 12, pass: Object.fromEntries(keys.concat("unused").map((key) => [key, false])) };
  const flags = { keep: 4, untouched: 9 };
  const o = { scripts, storyId: "s", actors: [{ role: "lydia", id: LYDIA, sex: "F" }], playerSex: "M", scenes, game, flags };
  const v = W.preview(o);
  eq("fit plan leaves the state untouched", [flags, game.hour, Object.values(game.pass).every((x) => !x)], [{ keep: 4, untouched: 9 }, 12, true]);
  eq("fit changes only failing simulated checks", v.changes.map((x) => x.key).sort(),
    [...keys.map((key) => "pass|" + key), "flag|route", "hour"].sort());
  W.applyChanges(v.changes, flags, game);
  eq("fit plan passes and preserves unrelated state", [W.preview(o).ok, Math.abs(flags.route), flags.untouched, game.pass.unused], [true, 1, 9, false]);

  scripts.s.beats.jump = { say: [
    { text: "First", requires: { flags: { route: 0 } } },
    { text: "Second", requires: { flags: { route: "<1" } } },
  ], next: [{ beat: "a", requires: { flags: { route: ">=-2" } } }] };
  flags.route = 3;
  const jump = { ...o, beatId: "jump" };
  eq("Start at keeps passing story requirements and chooses a compatible line and route", W.preview(jump).changes,
    [{ key: "flag|route", value: -1 }]);
  scripts.s.beats.jump.sets = { route: 3 };
  eq("Start at cannot change a flag overwritten on entry", W.preview(jump).changes, null);
  scripts.s.beats.jump.sets = {};
  scripts.s.requires.follower = "missing";
  eq("a missing actor cannot be set by preview", [W.preview(jump).reason, W.preview(jump).changes], ["not-follower", null]);
}

// ---------------------------------------------------------------- a scene trigger searches all eligible versions
{
  const scenes = { Opening: { actors: [slot("M"), slot("F")] } };
  const scripts = {
    s: { title: "t", trigger: "scene", pairing: "MF", start: "a", beats: { a: beat("Missing") } },
    manual: { versionOf: "s", trigger: "manual", start: "a", beats: { a: beat("Opening") } },
    alternate: { versionOf: "s", start: "a", beats: { a: beat("Opening") } },
  };
  const { W } = studio(scripts, scenes);
  const result = W.check({ scripts, storyId: "s", playerSex: "M", actors: [{ sex: "F" }], scenes, known: (id) => !!scenes[id] });
  eq("scene trigger: skip versions with a missing opening or a different trigger", [result.ok, result.route, result.version, result.routeLabel],
    [true, "scene", "alternate", "Starts by itself in Opening"]);
}

{
  const scenes = { Solo: { actors: [slot("M")] }, CreatureOpen: { actors: [slot("M"), slot(null, { type: "troll" })] } };
  const scripts = {
    main: { title: "Creature story", trigger: "quest", pairing: [{ sex: "M" }, { type: "troll" }],
      cast: { creature: { id: "Test.esp|000800" } }, start: "a", soloFallback: "solo",
      requires: { hour: [20, 6] }, beats: { a: beat("CreatureOpen", { fallback: "BackupOpen" }) } },
    solo: { versionOf: "main", pairing: "M", cast: {}, start: "a", beats: { a: beat("Solo") } },
  };
  const { H, W } = studio(scripts, scenes);
  const player = { sex: "M", type: "npc" }, creature = { type: "troll", id: "Test.esp|000800" };
  const args = { scripts, storyId: "main", scenes, playerSex: "M", actors: [creature],
    game: { hour: 23, pass: {} }, known: (id) => !!scenes[id],
    pack: { requires: [{ detect: { scene: "Creature" }, name: "Creature Animations" }] } };
  eq("installed creature scenes keep both actors", W.check(args).version, "main");
  scenes.BackupOpen = scenes.CreatureOpen;
  delete scenes.CreatureOpen;
  eq("an installed same-cast stand-in takes precedence", W.check(args).version, "main");
  delete scenes.BackupOpen;
  const result = W.check(args);
  eq("missing creature scenes select solo and name the source", [result.ok, result.version, result.missingAnimations],
    [true, "solo", ["Creature Animations"]]);
  eq("the Studio player uses the solo order", rolesOfPick(H.pickVersion("main", [player, creature])), ["player"]);
  eq("the fallback respects the source's hour gate", W.check({ ...args, game: { hour: 12, pass: {} } }).reason, "hour");
  eq("the fallback cannot replace a running cast", W.choose(scripts, "main", { ...args, flags: {}, playerType: "npc" }, false).id, "main");
  eq("the fallback respects the named cast", W.check({ ...args, actors: [{ ...creature, id: "Test.esp|000801" }] }).ok, false);
  eq("a named creature can lose its installed actor type", W.check({ ...args, actors: [{ id: creature.id }] }).version, "solo");
  delete scenes.Solo;
  eq("the fallback must have an installed opening", W.check(args).ok, false);
}

async function testPreviewOpenings() {
  const seats = [slot("F"), slot("M")];
  const scenes = {
    Undress: { actors: seats, destination: "Seated", furniture: "chair", tags: ["intro"] },
    Seated: { actors: seats, furniture: "chair", tags: ["idle"] },
    WrongSlots: { actors: [slot("M"), slot("F"), slot("F")], furniture: "chair", tags: ["intro"] },
    OStim2PStandingApartMF: { actors: [slot("M"), slot("F")], tags: ["intro"] },
  };
  const scripts = { s: { title: "t", pairing: "MF", start: "a", setup: { furniture: { type: "chair", required: true } },
    beats: { a: beat("OARE_Missing", { end: undefined, next: "b" }), b: beat("Undress", { end: undefined, next: "c" }), c: beat("Seated") } } };
  const { H } = studio(scripts, scenes);
  H.sexes = "MF";
  try {
    eq("missing opening: start uses the stable destination, never the transition", CC.startScene(scripts.s, scenes), "Seated");
    eq("missing opening: seating uses the same opening", CC.seatedSlots(scripts, scripts.s, scenes).map((s) => s.sex), ["F", "M"]);
    eq("missing opening: preview starts in the stable destination", (await H.start("s"))?.sceneId, "Seated");

    scripts.s.beats = { a: beat("OARE_Missing") };
    scenes.ChairIdle = { actors: [slot("M"), slot("F")], furniture: "chair", tags: ["idle"] };
    eq("all story scenes missing: preview looks up an idle for the ordered actors and furniture", (await H.start("s"))?.sceneId, "ChairIdle");
    delete scenes.ChairIdle;
    eq("empty opening lookup for fixed cast and required chair stops preview", await H.start("s"), null);
    eq("empty opening lookup names the missing source", [H.version.reason, H.version.detail.includes("Open Animations RE")],
      ["opening-unavailable", true]);
  } finally {
    H.drop();
  }
}

async function testNamedSeats() {
  const scenes = { Opening: { actors: [slot("F", { dominant: true }), slot("M"), slot("F")] } };
  const scripts = { s: { title: "At the table", start: "a", beats: { a: beat("Opening") },
    cast: { first: { id: AELA }, second: { id: LYDIA } }, setup: { positions: ["first", "player", "second"], dominant: ["first"] } } };
  const Store = previewStore(scripts, scenes);
  Store.npc = (id) => ({ name: id === AELA ? "Aela" : "Lydia" });
  const { PlayHost: host } = loadBrowser("web/js/play/host.js", { Store });
  host.init(Store, null);
  try {
    const state = await host.start("s", "", false, undefined, [{ sex: "F" }, { sex: "M" }, { sex: "F" }]);
    eq("the preview keeps bound names and roles after seating", state?.actors.map((a) => a.name), ["Aela", "Player", "Lydia"]);
    eq("the overlay receives the named role bindings", state?.roles, { first: state?.actors[0].formId, second: state?.actors[2].formId });
  } finally {
    host.drop();
  }
}

async function testOrdinaryStarts() {
  const compareAt = process.argv.indexOf("--compare-start-base");
  const base = process.argv[compareAt + 1];
  if (compareAt >= 0 && !base) throw new Error("--compare-start-base needs a Git ref");
  const source = compareAt < 0 ? undefined :
    (filename) => execFileSync("git", ["show", base + ":" + filename], { cwd: root, encoding: "utf8" });
  const baseline = source && loadBrowser("web/js/check-core.js", {}, source).CheckCore;
  const scenes = {};
  for (const pairing of ["MF", "FM"]) {
    const actors = Array.from(pairing, (sex) => slot(sex));
    scenes["Stand" + pairing] = { actors, furniture: null };
    scenes["Chair" + pairing] = { actors, furniture: "chair" };
    scenes["Bench" + pairing] = { actors, furniture: "bench" };
  }

  async function previewStory(script, core, read) {
    const Store = previewStore({ start: script }, scenes);
    const { PlayHost: host } = loadBrowser("web/js/play/host.js", { CheckCore: core, Store }, read);
    host.init(Store, null);
    host.sexes = "MF";  // the male player is supplied first, paired with a woman
    try {
      const start = await host.start("start");
      return [start.sceneId, start.actors.map((a) => a.player ? "player" : a.role), start.furniture];
    } finally {
      host.drop();
    }
  }

  for (const pairing of ["MF", "FM"]) {
    for (const furniture of ["", "chair"]) {
      for (const withFallback of [false, true]) {
        const primary = (furniture ? "Chair" : "Stand") + pairing;
        const fallback = furniture ? "Bench" + pairing : "Chair" + pairing;
        const scene = withFallback ? beat(primary, { fallback: [fallback] }) : beat(primary);
        const script = { title: "Ordinary opening", pairing, cast: { lydia: { id: LYDIA } }, start: "a",
          setup: { furniture: furniture ? { type: furniture, required: false } : false }, beats: { a: scene } };
        const name = pairing + " on " + (furniture ? "an optional chair" : "the floor") + (withFallback ? " with fallback" : " without fallback");
        const actual = await previewStory(script, CC);
        eq("ordinary start: " + name, actual, [primary, pairing === "MF" ? ["player", "lydia"] : ["lydia", "player"], furniture]);
        if (baseline) eq(name + " matches " + base, actual, await previewStory(script, baseline, source));
      }
    }
  }
}

// the first scene needs a vagina in slot 1 (its sex is not tagged): MM can't fill it in any order, MF can (OStim's default
// actor properties give a vagina to females only; every human has a penis, so that is never warned)
{
  const scenes = { Bed: { name: "Bed", actors: [{ requirements: ["Vagina"] }, { intendedSex: "male" }] } };
  const run = (pairing) => CC.check({ s: { pairing, start: "a", beats: { a: { scene: "Bed", end: true } } } }, { scenes }).items
    .filter((i) => i.level === "warn" && i.msg.includes("start scene")).map((i) => i.msg.slice(0, 54));
  eq("start slot needing a vagina: MM warns for slot 1", run("MM"), ["start scene 'Bed': slot 1 needs a vagina, but with the"]);
  eq("start slot needing a vagina: MF is fine", run("MF"), []);
}

testPreviewOpenings().then(testOrdinaryStarts).then(testNamedSeats).then(() => {
  console.log(failed ? `${failed} failed, ${passed} passed` : `OK (${passed} passed)`);
  process.exitCode = failed ? 1 : 0;
}).catch((error) => { console.error(error); process.exitCode = 1; });
