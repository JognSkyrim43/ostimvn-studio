// Watch stories (docs/api.md section 12 in core): the Studio checker's rules for them, the checker's version
// inheritance of watch and public (spec/ x-inherited), and the API version gate of the command-line checker and the
// mock. No game needed. (The DLL and Papyrus wiring: ostimvn-core's tools/test-watch.js.)
// usage: node tools/test-watch-checker.js   (exit code 1 on a failure)
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");
const root = path.join(__dirname, "..");
const CheckCore = require("../web/js/check-core.js");

let failed = 0, passed = 0;
function ok(name, cond) { if (cond) { passed++; return; } failed++; console.log(`FAIL ${name}`); }

const L = (who, text) => ({ who, text: { en: text } });
const base = () => ({
  title: { en: "T" }, trigger: "test", watch: true, pairing: "FF",
  cast: { a: { id: "Skyrim.esm|0A2C8E" }, b: { id: "Skyrim.esm|01A696" } },
  setup: { positions: ["a", "b"] },
  start: "s",
  beats: {
    s: { scene: "OStim2PStandingCloseFF", say: [L("narrator", "n"), L("a", "x"), L("player", "thought")], choices: [{ text: { en: "Go" }, next: "e" }, { text: { en: "Leave" }, next: "l" }] },
    e: { say: [L("a", "end")], end: true },
    l: { say: [L("player", "bye")], end: true, leave: true },
  },
});
function run(mutate) {
  const s = base();
  if (mutate) mutate(s);
  const r = CheckCore.check({ w: s }, {});
  const items = r.items || [];
  return { errors: items.filter((i) => i.level === "error" || i.type === "error").map((i) => i.msg || i.message || JSON.stringify(i)), all: items };
}
const has = (list, re) => list.some((m) => re.test(m));
const flat = (r) => (r.all || []).map((i) => (i.msg || i.message || "") + " " + (i.where || ""));

{
  const r = run();
  ok("a plain watch story has no errors", r.errors.length === 0 || console.log(r.errors) );
  ok("preview seating excludes the watcher", JSON.stringify(CheckCore.positionedRoles(base())) === '["a","b"]');
}
{
  const r = run((s) => { s.cast.player = {}; });
  ok("a player role in a watch cast is an error", has(flat(r), /no player in the scene/));
}
{
  const r = run((s) => { s.setup.positions = ["a", "b", "player"]; });
  ok("placing the player in a watch scene reports an Actor positions error",
    r.all.some((i) => i.level === "error" && i.where.endsWith("Actor positions") && i.msg.includes("the player watches")));
}
{
  const r = run((s) => { s.beats.s.undress = { player: "all" }; });
  ok("undress naming the player is an error", has(flat(r), /not in a watch scene/));
}
{
  const r = run((s) => { s.beats.s.leave = true; });
  ok("leave on a non-end beat is an error", has(flat(r), /leave belongs on an end beat/));
}
{
  const r = run((s) => { delete s.watch; s.beats.l.leave = true; s.pairing = "MF"; s.setup.positions = ["player", "a"]; delete s.cast.b; });
  ok("leave in a player story is an error", has(flat(r), /leave is for watch stories/));
}
{
  const r = run((s) => { s.beats.s.say = [L("a", "x")]; });
  ok("a first beat without a narrator line is a warning", has(flat(r), /no narrator line/));
}
{
  const r = run((s) => { s.watch = "yes"; });
  ok("watch must be a boolean", has(flat(r), /must be true or false/));
}
{
  const r = run((s) => { s.beats.e.then = { story: "w2", join: true }; });
  ok("join to an unknown story is an error", has(flat(r), /w2|join/));
}

{
  const warning = /creature sex depends on the load order/;
  const pairing = (slot) => run((s) => { s.pairing = [{ sex: "F" }, slot]; });
  for (const sex of ["M", "F"]) {
    const r = pairing({ type: "atronachflame", sex });
    ok(`a creature slot pinned to ${sex} warns without an error`,
      !r.errors.length && r.all.some((item) => item.level === "warn" && warning.test(item.msg)));
  }
  ok("a type-only creature slot accepts either sex", CheckCore.pairingSlots([{ type: "atronachflame" }])?.[0]?.sex === "*");
  for (const slot of [{ type: "atronachflame" }, { type: "atronachflame", sex: "*" }, { sex: "F" }])
    ok(`no creature sex warning for ${JSON.stringify(slot)}`, !has(flat(pairing(slot)), warning));
}

{
  const watch = base();
  watch.pairing = [{ type: "atronachflame" }, { sex: "F" }];
  watch.beats.e.then = { story: "joined", join: true };
  const joined = { ...base(), watch: false, pairing: [{ type: "atronachflame" }, { sex: "F" }, { sex: "M" }],
    beats: { s: { say: [L("narrator", "They step closer.")], end: true } } };
  const checks = () => CheckCore.check({ watch, joined }, {}).items.filter((i) => i.where.includes("then"));
  ok("join includes the player and allows a creature of any sex", checks().length === 0);
  joined.pairing = "MFF";
  ok("join catches a pairing that drops the creature", checks().some((i) => i.level === "error" && i.msg.includes("watch cast plus the player")));
  joined.pairing = [{ type: "atronachflame" }, { sex: "F" }, { sex: "M" }];
  joined.cast = { a: watch.cast.b, b: watch.cast.a };
  ok("join allows the same actors with swapped role names", checks().length === 0);
  joined.cast = { a: watch.cast.a, newcomer: { id: "Skyrim.esm|000001" } };
  ok("join catches a required new actor even with a new role key", checks().some((i) => i.level === "error" && i.msg.includes("Skyrim.esm|000001")));
}

{
  const QuestCore = require("../web/js/quest-core.js");
  const w = base(), speaker = w.cast.a.id, summoned = "Skyrim.esm|0204C0";
  w.trigger = "quest";
  delete w.pairing;
  w.cast.b.id = summoned;
  w.beats.s.scene = "WatchFixture";
  const model = QuestCore.normalize({ plugin: "WatchFixture.esp",
    npcs: { speaker: { id: speaker, name: "Lydia", female: true } },
    quests: { q: { title: "Watch fixture", stages: [{ stage: 10, journal: "Visit Lydia." }],
      starts: [{ id: "talk", npc: "speaker", say: "May I watch?", reply: "Yes.", story: "w",
        summon: { base: summoned, as: "b" }, when: {}, onEnd: { stage: 10 } }] } },
  });
  const ctx = { scripts: { w }, scenes: { WatchFixture: { actors: [
    { intendedSex: "female" }, { type: "AtronachFlame", intendedSex: "male" },
  ] } }, npcOf: (id) => id.toLowerCase() === summoned.toLowerCase()
    ? { id: summoned, name: "Flame atronach", raceEditorId: "AtronachFlameRace", female: true } : null };
  const warnings = () => QuestCore.check(model, ctx).items.filter((item) => /No scene fits/.test(item.msg));
  ok("a linked summon and its quest speaker fit a watch scene without a pairing even with a different record sex", warnings().length === 0);
  ctx.scenes.WatchFixture.actors[1].type = "werewolf";
  ok("a genuinely incompatible creature scene still warns", warnings().length === 1);
}

// a seated watch (API 5): the player is in a scene of their own, so beat actions may name them only then
const SEAT = { who: "player", furniture: "chair", scene: { M: "OStimChair1PSittingM", F: "OStimChair1PSittingF" } };
{
  const face = (seat) => run((s) => { if (seat) s.setup.seat = SEAT; s.beats.s.expression = { player: "moan" }; s.beats.s.climax = { player: "now" }; });
  ok("expression / climax for the player without a seat is an error", has(face(false).errors, /not in a watch scene/));
  ok("expression / climax for the player with a player seat is allowed", !face(true).errors.length || console.log(face(true).errors));
  // setup.seat.summon (a conjured chair when none is free): a watch's player seat only, true / false
  const summon = (v, furniture) => run((s) => { s.setup.seat = { ...SEAT, summon: v, ...(furniture ? { furniture } : {}) }; });
  ok("seat.summon true is allowed", !summon(true).errors.length || console.log(summon(true).errors));
  ok("seat.summon must be a boolean", has(summon("yes").errors, /summon must be true or false/));
  ok("seat.summon with furniture none warns", has(flat(summon(true, "none")), /summon does nothing/));
}

// swap places: the next story's pairing is the actors who stay plus the player in the leaver's slot, per player sex
{
  const swapCheck = (watchPairing, castIds, leaver, nextPairing) => {
    const w = base();
    w.pairing = watchPairing; w.cast = castIds; w.setup = { positions: Object.keys(castIds), seat: SEAT };
    w.beats.e.then = { story: "after", swap: leaver };
    const after = { title: { en: "After" }, trigger: "quest", pairing: nextPairing, cast: { ...castIds },
      setup: { seat: { who: leaver, furniture: "chair", scene: SEAT.scene } }, start: "s",
      beats: { s: { say: [L("narrator", "They trade places.")], end: true } } };
    return CheckCore.check({ w, after }, {}).items.filter((i) => / then/.test(i.where) && /swap/.test(i.msg));
  };
  const mf = { farkas: { id: "Skyrim.esm|01A692" }, lydia: { id: "Skyrim.esm|0A2C8E" } };
  const ff = { aela: { id: "Skyrim.esm|01A696" }, lydia: { id: "Skyrim.esm|0A2C8E" } };
  let r = swapCheck("MF", mf, "farkas", "MF");
  ok("MF watch, the man leaves, MF next: a male player fits, a female player is warned",
    !r.some((i) => i.level === "error") && r.some((i) => i.level === "warn" && /female player in farkas's place/.test(i.msg)) && !r.some((i) => /a male player/.test(i.msg)));
  r = swapCheck("MF", mf, "farkas", "FF");
  ok("MF watch, the man leaves, FF next: only a female player fits",
    !r.some((i) => i.level === "error") && r.some((i) => i.level === "warn" && /male player in farkas's place/.test(i.msg)) && !r.some((i) => /female player/.test(i.msg)));
  r = swapCheck("FF", ff, "aela", "MF");
  ok("FF watch, a woman leaves, MF next (a rebuild): a male player fits", !r.some((i) => i.level === "error") && r.some((i) => /female player in aela's place/.test(i.msg)));
  r = swapCheck("MF", mf, "farkas", "MM");
  ok("a next story no player can complete is an error", r.some((i) => i.level === "error" && /no version of 'after'/.test(i.msg)));
  r = swapCheck("MF", mf, "farkas", "MF");
  const w2 = base(); w2.pairing = "MF"; w2.cast = mf; w2.setup = { positions: ["farkas", "lydia"] };
  w2.beats.e.then = { story: "after", swap: "farkas" };
  ok("swap without a player seat is an error", CheckCore.check({ w: w2 }, {}).items.some((i) => i.level === "error" && /swap needs the player in a seat/.test(i.msg)));
}

// versions take watch and public from their main story (spec/script.schema.json x-inherited, as the DLL)
{
  const version = CheckCore.effective({ main: { watch: true, public: true } }, { versionOf: "main" });
  ok("versions inherit the main story's watch and public markers", version.watch === true && version.public === true);
}

// The command-line checker loads packs up to the spec API version.
{
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "osv-watch-api-"));
  const api = require("../vendor/ostimvn-core/spec/api-version.json").api;
  const apis = [...new Set([2, 3, api, api + 1])];
  const packDir = (api) => path.join(fixture, "api-" + api);
  try {
    for (const api of apis) {
      const dir = packDir(api);
      fs.mkdirSync(dir);
      const id = "fixture-api-" + api;
      const story = api === 3 ? base() : {
        title: "Fixture", start: "end", beats: { end: { say: [L("narrator", "Done.")], end: true } },
      };
      fs.writeFileSync(path.join(dir, "pack.json"), JSON.stringify({ id, name: id, api }));
      fs.writeFileSync(path.join(dir, "story.json"), JSON.stringify({ [id]: story }));
    }
    const check = spawnSync(process.execPath, [path.join(root, "tools/check-scripts.js"), fixture], { encoding: "utf8" });
    ok("checker loads supported pack APIs and skips the next API",
      check.status === 0 && new RegExp(`^${apis.length - 1} scripts,`, "m").test(check.stdout) && check.stdout.includes(`needs API ${api + 1}; this OStim VN has API ${api}`));
    // the app's server loads packs by the same rule: app/src-tauri/src/studio.rs packs_up_to_the_spec_api_version_load
  } finally {
    for (const api of apis) {
      const dir = packDir(api);
      fs.rmSync(path.join(dir, "story.json"), { force: true });
      fs.rmSync(path.join(dir, "pack.json"), { force: true });
      if (fs.existsSync(dir)) fs.rmdirSync(dir);
    }
    fs.rmdirSync(fixture);
  }
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
