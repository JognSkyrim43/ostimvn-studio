#!/usr/bin/env node
// Tests the quest model and the plugin writer (docs/quests.md): view/dev/studio/js/quest-core.js and esp.js.
//   - the known-good plugins (examples/jenassa-showcase and tests/fixtures, made with houseCARL, tested in game) parse, pass the lint and serialize back
//     to the same bytes, so the reader and the lint are right about real files;
//   - a quest model's plugin passes the lint (record and group sizes, the record count, masters, the light range, the
//     next object id, subrecord order, the dialogue wiring, aliases) and round-trips byte for byte;
//   - its records have the layout of the known-good ones (DIAL, INFO, DLBR, DLVW, QUST subrecords in the same order);
//   - its conditions, texts, stages and aliases read back as written; form ids stay the same on a second export;
//   - the checks catch broken models; the simulation (start -> story -> stage -> journal) does what the plugin does;
//   - creature actors and Interact starts: the pairings that fit a creature, the version the DLL would pick (type and
//     sex per slot), the prompt's conditions, and the perk / spell / effect records, compared with
//     the hand-made "Greet" perk of spec/fixtures/OSVEx_GreetActivate.esp (layout and bytes);
//   - extending another mod (docs/extend-a-mod.md): the made-up tools/lib/fake-plugin.js reads back with
//     js/plugin-read.js, and a model that hooks into it (extends, startsAfter, when.factions, onEnd.globals) builds a
//     plugin with that mod as a master, faction conditions on its forms, no start-game flag, and simulates the same;
//   - every examples/*/OStimVN/scripts/*/quests.json checks clean, builds to the same plugin twice, and the plugin loads.
//   node tools/test-quests.js        exit 0 when every step passes
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const QC = require(path.join(ROOT, "web/js/quest-core.js"));
const Esp = require(path.join(ROOT, "web/js/esp.js"));

let passed = 0, failed = 0;
function ok(cond, what, extra) {
  if (cond) { passed++; console.log("  ok   " + what); }
  else { failed++; console.log("  FAIL " + what + (extra ? "\n       " + String(extra).slice(0, 2000).replace(/\n/g, "\n       ") : "")); }
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const errs = (l) => l.filter((x) => x.level === "error");
const show = (l) => l.map((x) => `${x.level} ${x.where}: ${x.msg}`).join("\n");

console.log("known-good plugins");
{
  const start = require("../vendor/ostimvn-core/spec/quests.schema.json").$defs.start;
  const conditionalError = (fixture) => start.if.required.every((k) => Object.hasOwn(fixture, k)) &&
    fixture.on === start.if.properties.on.const && start.then.required.some((k) => !Object.hasOwn(fixture, k));
  ok(conditionalError({ id: "missing", on: "script" }) && !conditionalError({ id: "ready", on: "script", event: "retry" }) &&
    !conditionalError({ id: "arrival", on: "arrive" }), "schema requires event only for script starts");
}
for (const f of ["examples/jenassa-showcase/OSVEx_JenassaShowcase.esp", "vendor/ostimvn-core/spec/fixtures/OSVEx_GreetActivate.esp", "vendor/ostimvn-core/data/OStimVN.esp"]) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, f)));
  const p = Esp.parse(bytes);
  ok(!p.errors.length, `${f}: parses`, p.errors.join("\n"));
  const l = errs(Esp.lint(p, { light: true }));
  ok(!l.length, `${f}: passes the lint`, show(l));
  ok(same(Esp.serialize(p), bytes), `${f}: serializes back to the same bytes`);
}
console.log("shared Follow me plugin");
{
  const bytes = fs.readFileSync(path.join(ROOT, "vendor/ostimvn-core/data/OStimVN.esp"));
  const p = Esp.parse(bytes);
  const find = (id) => p.records.find((r) => (r.fid & 0xffffff) === id);
  const str = (s) => Esp.decode(s.data).replace(/\x00$/, "");
  const quest = find(0x801);
  const message = find(0x80b);
  ok(bytes.equals(require("./build-follow-plugin").build(bytes)),
    "Follow me and privacy records regenerate byte for byte");
  const privacyQuest = find(0x80c), privacyPack = find(0x80d);
  const ownPackage = (p.tes4.header.masters.length << 24) + 0x80d;
  const bystanderAliases = privacyQuest.subs.filter((s) => s.type === "ALPC");
  ok(privacyQuest.subs.find((s) => s.type === "DNAM").data[0] === 8 &&
    bystanderAliases.length === 32 && bystanderAliases.every((s) => Buffer.from(s.data).readUInt32LE() === ownPackage),
    "the runtime-only quest owns 32 bystander package aliases");
  ok(privacyPack.type === "PACK" &&
    Buffer.from(privacyPack.subs.find((s) => s.type === "PKCU").data).readUInt32LE(4) === 0x046ba9 &&
    Buffer.from(privacyPack.subs.find((s) => s.type === "PTDA").data).readUInt32LE(4) === 0x14,
    "the bystander package uses Skyrim's KeepDistanceFrom template and targets the player");
  ok(quest && quest.subs.filter((s) => s.type === "ALPC").map((s) => Buffer.from(s.data).readUInt32LE()).join() ===
    [0x04b037, 0x04b037, 0x04b037, 0x04b037].join(), "speaker and three cast aliases get the Skyrim follow package");
  ok(message && message.subs.filter((s) => s.type === "ITXT").map(str).join("|") === "Here|Follow me",
    "location message offers Here and Follow me in callback order");
  for (const [id, label] of [[0x803, "This is the place."], [0x806, "Follow me a bit further."], [0x809, "Never mind."]]) {
    const info = find(id);
    const condition = Esp.ctda(info.subs.find((s) => s.type === "CTDA").data);
    ok(info.subs.some((s) => s.type === "RNAM" && str(s) === label) &&
      info.subs.find((s) => s.type === "ENAM").data[0] === 1 &&
      condition.fnIndex === 566 && condition.value === 1 && condition.p1 === 0,
      label + " ends dialogue and is gated to the speaker alias");
  }
}
const good = Esp.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, "examples/jenassa-showcase/OSVEx_JenassaShowcase.esp"))));
{
  // the hand-made plugin's SEQ holds the quest's FormID as the file has it, so a new master moves it: a stale SEQ
  // leaves the quest dormant on a new game and its topics are never offered
  const seq = fs.readFileSync(path.join(ROOT, "examples/jenassa-showcase/SEQ/OSVEx_JenassaShowcase.seq"));
  const listed = Array.from({ length: seq.length / 4 }, (_, i) => seq.readUInt32LE(i * 4));
  const startGame = good.records.filter((r) => r.type === "QUST" && (r.subs.find((s) => s.type === "DNAM").data[0] & 1)).map((r) => r.fid);
  ok(startGame.length === 1 && same(listed, startGame), "examples/jenassa-showcase: the SEQ lists its start-game quest",
    `SEQ ${listed.map((i) => i.toString(16))}, plugin ${startGame.map((i) => i.toString(16))}`);
}
const goodLayout = {};
for (const r of good.records) if (!goodLayout[r.type]) goodLayout[r.type] = Esp.layout(r).filter((t) => t !== "VMAD");

console.log("a quest model");
const scripts = {
  "demo-evening": { title: "An evening", pairing: "MF", cast: { lydia: { id: "Skyrim.esm|0A2C8E" } }, start: "a", beats: { a: { say: [{ who: "lydia", text: "Hi." }], end: true } } },
  "demo-evening-ff": { versionOf: "demo-evening", pairing: "FF", start: "a", beats: { a: { say: [{ who: "lydia", text: "Hi." }], end: true } } },
};
const model = {
  plugin: "OSVQ_Test.esp",
  npcs: { lydia: { id: "Skyrim.esm|0A2C8E", ref: "Skyrim.esm|0A2C94", name: "Lydia", female: true, unique: true },
    serana: { id: "Dawnguard.esm|002B6C", name: "Serana", female: true, unique: true } },
  quests: {
    evening: {
      title: "An Evening with Lydia",
      stages: [
        { stage: 10, journal: "Lydia wants a word. “Later,” she said.", objectives: [{ text: "Talk to Lydia", target: "lydia" }] },
        { stage: 20, journal: "Lydia asked me to meet her after dark.", objectives: [{ text: "Meet Lydia after dark", target: "lydia" }] },
        { stage: 30, journal: "I spent the evening with Lydia.", complete: true },
      ],
      starts: [
        { id: "ask", npc: "lydia", say: "You wanted a word?", reply: "Later. After dark.", when: { stage: "10" }, onEnd: { stage: 20 } },
        { id: "evening", npc: "lydia", say: "It's dark now.", reply: "Then come.", story: "demo-evening",
          when: { stage: [">=20", "<30"], hour: [18, 4], follower: true, flags: { "demo.met": ">=1" }, pairing: "MF" }, onEnd: { stage: 30, flags: { "demo.done": 1 } } },
        { id: "serana", npc: "serana", say: "Have you seen Lydia?", reply: "She waits in Whiterun.", when: { stage: 20, pairing: "FF" }, onEnd: { flags: { "demo.met": "+1" } } },
      ],
    },
  },
};
let r = QC.check(model, { scripts });
ok(r.errors === 0, "the model checks without errors", show(r.items));

const b = Esp.build(model, { description: "test" });
const p = Esp.parse(b.bytes);
ok(!p.errors.length, "its plugin parses", p.errors.join("\n"));
const lint = Esp.lint(p, { light: true });
ok(!errs(lint).length, "its plugin passes the lint", show(lint));
ok(!lint.length, "and has no lint warnings", show(lint));
ok(same(Esp.serialize(p), b.bytes), "its plugin serializes back to the same bytes");
ok(p.tes4.header.light && same(p.tes4.header.masters, ["Skyrim.esm", "Dawnguard.esm"]), "ESL flag and masters (Skyrim.esm, Dawnguard.esm)", JSON.stringify(p.tes4.header));
ok(Math.abs(p.tes4.header.version - 1.71) < 1e-6, "HEDR 1.71");
const own = p.tes4.header.masters.length;
ok(p.records.slice(1).every((x) => x.fid >>> 24 === own && (x.fid & 0xffffff) >= 0x800 && (x.fid & 0xffffff) <= 0xfff), "every form id in this file's light range");
ok(p.tes4.header.nextObjectId === parseInt(b.model.nextFormId, 16) && p.tes4.header.nextObjectId > Math.max(...p.records.slice(1).map((x) => x.fid & 0xffffff)), "next object id above the last record, = nextFormId");
ok(b.seq.length === 4 && new DataView(b.seq.buffer).getUint32(0, true) === ((own << 24) | parseInt(b.model.quests.evening.fids.quest, 16)) >>> 0, "SEQ lists the quest");
for (const t of ["DIAL", "INFO", "DLBR", "DLVW"]) {
  const mine = p.records.find((x) => x.type === t);
  ok(mine && JSON.stringify(Esp.layout(mine)) === JSON.stringify(goodLayout[t]), `${t} has the layout of the known-good plugin`, mine && `${Esp.layout(mine)} vs ${goodLayout[t]}`);
}
{
  // QUST: the known-good one plus QSDT before each journal entry (the Creation Kit's own layout) and ALUA for an alias
  // without a placed reference
  const q = p.records.find((x) => x.type === "QUST");
  const lay = Esp.layout(q).filter((t) => t !== "QSDT").join(" ");
  ok(/^EDID FULL DNAM NEXT (INDX CNAM )+(QOBJ FNAM NNAM QSTA )+ANAM (ALST ALID FNAM (ALFR|ALUA) VTCK ALED ?)+$/.test(lay), "QUST: header, stages, objectives, aliases in order (each alias with a null VTCK, as the Creation Kit writes)", lay);
}
const dialPriorities = (plugin) => plugin.records.filter((rec) => rec.type === "DIAL").map((rec) => {
  const { data } = rec.subs.find((sub) => sub.type === "PNAM");
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getFloat32(0, true);
});
ok(same(dialPriorities(p), [50, 60, 50]), "DIAL priorities raise an untagged story start above ordinary dialogue");
{
  const m = JSON.parse(JSON.stringify(model));
  const [ask, evening, serana] = m.quests.evening.starts;
  ask.say = "[VN] Ask about booking.";
  evening.topicPriority = 0;
  serana.topicPriority = 75.5;
  const plugin = Esp.parse(Esp.build(m).bytes);
  ok(same(dialPriorities(plugin), [60, 0, 75.5]), "tagged booking default and explicit DIAL priority overrides");
  const branches = plugin.records.filter((rec) => rec.type === "DLBR");
  ok(branches.length === 3 && branches.every((rec) => same(rec.subs.find((sub) => sub.type === "DNAM").data, [1, 0, 0, 0])),
    "priority leaves all branches top-level");
  evening.topicPriority = "75";
  serana.topicPriority = 101;
  ask.spell = "Ask";
  ask.topicPriority = 60;
  const issues = QC.check(m, { scripts }).items.filter((i) => i.level === "error" && i.msg.startsWith("topicPriority"));
  ok(same(issues.map((i) => i.start), ["ask", "evening", "serana"]), "priority rejects non-dialogue starts, strings and out-of-range values", show(issues));
}
const words = Esp.describe(p);
const info = (id) => words.find((x) => x.type === "INFO" && x.formId.endsWith(b.model.quests.evening.starts.find((s) => s.id === id).fids.info));
const ev = info("evening");
ok(ev && ev.goodbye && ev.reply === "Then come.", "the story's reply ends the dialogue (Goodbye)");
ok(info("ask") && !info("ask").goodbye, "a talk without a story does not");
ok(ev && JSON.stringify(ev.conditions.map((c) => c.replace(/\(.*?\)/, "()"))) === JSON.stringify([
  "GetIsID() == 1", "GetPCIsSex() == 1 OR", "GetIsSex() == 1", "GetPCIsSex() == 1 OR", "GetIsSex() == 1", "GetStage() >= 20", "GetStage() < 30",
  "GetCurrentTime() >= 18 OR", "GetCurrentTime() < 4", "GetPlayerTeammate() == 1 OR", "GetFactionRank() >= 0", "GetGlobalValue() == 1"]), "the evening's conditions", ev && ev.conditions.join("\n"));
{
  const c = p.records.find((x) => x.type === "INFO" && x.fid === ((own << 24) | parseInt(b.model.quests.evening.starts[1].fids.info, 16)) >>> 0).subs.filter((s) => s.type === "CTDA").map((s) => Esp.ctda(s.data));
  ok(c[0].p1 === 0x000a2c8e && c[1].p1 === 0 && c[3].p1 === 1, "GetIsID names Lydia (Skyrim.esm 0A2C8E); MF reads male, then female");
  ok(c[10].p1 === 0x0005c84e, "GetFactionRank names CurrentFollowerFaction");
  ok((c[11].p1 >>> 24) === own && p.records.find((x) => x.fid === c[11].p1).type === "GLOB", "GetGlobalValue names the start's gate");
  ok((c[5].p1 >>> 24) === own && p.records.find((x) => x.fid === c[5].p1).type === "QUST", "GetStage names the quest");
}
const qw = words.find((x) => x.type === "QUST");
ok(qw && same(qw.stages, [10, 20, 30]) && qw.journal[0] === "Lydia wants a word. “Later,” she said." && same(qw.objectives, ["Talk to Lydia", "Meet Lydia after dark"]) && same(qw.aliases, ["Lydia"]), "the quest's stages, journal (Windows-1252 quotes), objectives and alias", JSON.stringify(qw));
{
  const q = p.records.find((x) => x.type === "QUST");
  const ix = q.subs.filter((s) => s.type === "INDX").map((s) => s.data[2]);
  ok(same(ix, [2, 0, 0]), "the first stage runs on start");
  const qs = q.subs.filter((s) => s.type === "QSDT").map((s) => s.data[0]);
  ok(same(qs, [0, 0, 1]), "the last stage completes the quest");
  const alfr = q.subs.find((s) => s.type === "ALFR");
  ok(alfr && new DataView(alfr.data.buffer, alfr.data.byteOffset).getUint32(0, true) === 0x000a2c94, "Lydia's alias is forced to her placed reference (Skyrim.esm 0A2C94)");
  const dn = q.subs.find((s) => s.type === "DNAM").data;
  ok(dn[0] === 1 && dn[2] === 50 && dn[8] === 8, "start game enabled, priority 50, side quest");
}
ok(Esp.decode(Esp.encode("“Later,” – é")) === "“Later,” – é", "Windows-1252 round trip");

console.log("form ids are kept");
{
  const again = Esp.build(b.model, { description: "test" });
  ok(same(again.bytes, b.bytes), "a second export of the saved model gives the same plugin");
  const grown = JSON.parse(JSON.stringify(b.model));
  grown.quests.evening.starts.splice(0, 0, { id: "hello", npc: "lydia", say: "Hello.", reply: "Hello." });
  const g = Esp.build(grown);
  const fidsBefore = b.model.quests.evening.starts.map((s) => s.fids.info);
  ok(same(g.model.quests.evening.starts.slice(1).map((s) => s.fids.info), fidsBefore) && g.model.quests.evening.fids.quest === b.model.quests.evening.fids.quest, "a new start gets new ids; the old ones stay");
  ok(parseInt(g.model.nextFormId, 16) > parseInt(b.model.nextFormId, 16), "nextFormId grows");
  ok(!errs(Esp.lint(Esp.parse(g.bytes))).length, "the grown plugin passes the lint");
}

console.log("the lint catches broken files");
{
  const bad = Esp.parse(b.bytes);
  bad.tes4.subs.find((s) => s.type === "HEDR").data[4] ^= 1;
  bad.tes4.header.numRecords ^= 1;
  ok(Esp.lint(bad).some((x) => /HEDR says/.test(x.msg)), "a wrong record count");
  const b2 = Esp.parse(b.bytes);
  const d = b2.records.find((x) => x.type === "DIAL");
  d.subs.reverse();
  ok(Esp.lint(b2).some((x) => /subrecord order/.test(x.msg)), "subrecords out of order");
  const b3 = Esp.parse(b.bytes);
  b3.records.find((x) => x.type === "QUST").fid = (b3.records.find((x) => x.type === "QUST").fid & 0xff000000) | 0x700;
  ok(Esp.lint(b3).some((x) => /light plugin range/.test(x.msg)), "a form id below 000800");
  const b4 = Esp.parse(b.bytes);
  const qn = b4.records.find((x) => x.type === "DLBR").subs.find((s) => s.type === "QNAM").data;
  qn[3] = 9;
  ok(Esp.lint(b4).some((x) => /points at master 9/.test(x.msg)), "a form id into a master the file doesn't have");
  const cut = b.bytes.slice(0, b.bytes.length - 3);
  ok(Esp.parse(cut).errors.length > 0, "a cut file");
}

console.log("the checks");
{
  const m2 = JSON.parse(JSON.stringify(model));
  m2.plugin = "skyrim.esp";
  m2.quests.evening.starts[1].onEnd.stage = 99;
  m2.quests.evening.starts[1].story = "nope";
  m2.quests.evening.starts[0].npc = "bob";
  m2.quests.evening.stages[0].objectives[0].target = "bob";
  const c = QC.check(m2, { scripts });
  const has = (re) => c.items.some((i) => i.level === "error" && re.test(i.msg));
  ok(has(/another plugin/) && has(/onEnd.stage 99/) && has(/story 'nope'/) && has(/actor 'bob'/) && has(/target 'bob'/), "a bad plugin name, stage, story and actor", show(c.items));
  const m3 = JSON.parse(JSON.stringify(model));
  m3.quests.evening.starts[1].when.pairing = "MM";
  const c3 = QC.check(m3, { scripts });
  ok(c3.items.some((i) => /is a woman, so "Two men" never happens/.test(i.msg)), "a pairing that can't happen with this actor", show(c3.items));
  const m4 = JSON.parse(JSON.stringify(model));
  m4.npcs.aela = { id: "Skyrim.esm|01A696", name: "Aela", female: true };
  m4.quests.evening.starts[1].npc = "aela";
  ok(QC.check(m4, { scripts }).items.some((i) => i.level === "error" && /written for Lydia.*uses Aela/.test(i.msg)), "a cast mismatch names both characters");
  const m5 = JSON.parse(JSON.stringify(model));
  delete m5.quests.evening.starts[0].onEnd;
  ok(QC.check(m5, { scripts }).items.some((i) => /nothing moves the quest to this stage/.test(i.msg) && /stage 20/.test(i.where)), "a stage nothing reaches");
}

{
  const m = JSON.parse(JSON.stringify(model));
  const [first, second] = m.quests.evening.starts;
  first.when.follower = true;
  delete second.when.follower;
  const stories = JSON.parse(JSON.stringify(scripts));
  const story = stories[second.story];
  story.requires = { ...story.requires, follower: "lydia" };
  const id = m.npcs.lydia.id.toLowerCase();
  const check = (follower) => QC.check(m, { scripts: stories, npcOf: (key) => key.toLowerCase() === id ? { name: "Lydia", follower } : null }).items
    .filter((i) => /someone you can recruit/.test(i.msg));
  const warnings = check(false);
  ok(warnings.some((i) => i.level === "warn" && i.start === first.id && /The actor follows the player.*Lydia/.test(i.msg)), "start follower conditions name the actor", show(warnings));
  ok(warnings.some((i) => i.level === "warn" && i.start === second.id && /Following you.*Lydia/.test(i.msg)), "story follower conditions name the actor and the start", show(warnings));
  ok(check(true).length === 0 && check(undefined).length === 0, "recruitable actors and actors with unknown follower status pass");
}

console.log("the simulation");
{
  let s = QC.initial(model, { playerSex: "F" });
  ok(s.quests.evening.stage === 10, "the quest starts at stage 10");
  let a = QC.available(model, s, { scripts });
  const shown = (id) => a.find((x) => x.start === id).shown;
  ok(shown("ask") && !shown("evening") && !shown("serana"), "at stage 10 only 'ask' shows", JSON.stringify(a.map((x) => [x.start, x.shown, x.why])));
  s = QC.talk(model, s, "evening", "ask", "end");
  ok(s.quests.evening.stage === 20, "'ask' moves it to 20");
  let j = QC.journal(model, s)[0];
  ok(j.objectives.length === 2 && j.objectives[0].state === "done" && j.objectives[1].state === "shown", "objective 10 done, 20 shown", JSON.stringify(j));
  s.hour = 20; s.followers = { lydia: true };
  a = QC.available(model, s, { scripts });
  ok(!shown("evening") && a.find((x) => x.start === "evening").why.some((w) => /flags/.test(w)), "the evening waits for the flag", JSON.stringify(a.find((x) => x.start === "evening")));
  ok(shown("serana"), "Serana's line shows for a woman at stage 20");
  s = QC.talk(model, s, "evening", "serana", "end");
  ok(s.flags["demo.met"] === 1, "Serana's start sets the flag");
  a = QC.available(model, s, { scripts });
  ok(!shown("evening"), "the evening is for a man and a woman: not for a female player");
  s.playerSex = "M";
  a = QC.available(model, s, { scripts });
  const e = a.find((x) => x.start === "evening");
  ok(e.shown && e.version && e.version.id === "demo-evening", "a male player at 20:00 with Lydia following: the evening shows, version demo-evening", JSON.stringify(e));
  s.hour = 12;
  ok(!QC.available(model, s, { scripts }).find((x) => x.start === "evening").shown, "not at noon");
  s.hour = 2;
  ok(QC.available(model, s, { scripts }).find((x) => x.start === "evening").shown, "at 02:00 (the hours wrap past midnight)");
  const stopped = QC.talk(model, s, "evening", "evening", "stopped");
  ok(stopped.quests.evening.stage === 20, "a story that stops early changes nothing");
  s = QC.talk(model, s, "evening", "evening", "end");
  j = QC.journal(model, s)[0];
  ok(s.quests.evening.stage === 30 && j.completed && s.flags["demo.done"] === 1, "the story's end: stage 30, completed, flag set");
  ok(j.entries.length === 3 && j.objectives.every((o) => o.state === "done"), "the journal has three entries, every objective done", JSON.stringify(j));
  // the plugin's conditions and the simulation's agree: the same list drives both
  ok(QC.conditionsOf(QC.normalize(model), "evening", model.quests.evening.starts[1]).length === 12, "one list of conditions for the plugin and the simulation");
}

console.log("creature actors and Interact starts");
const cScripts = {
  "ember-warm": { title: "Warm hands", pairing: [{ sex: "F" }, { type: "atronachflame", sex: "M" }], cast: { ember: { id: "Skyrim.esm|0204C0" } }, start: "a", beats: { a: { say: [{ who: "ember", text: "Crackle." }], end: true } } },
  "farkas-beast": { title: "The beast", pairing: [{ sex: "F" }, { type: "werewolf", sex: "M" }], cast: { farkas: { id: "Skyrim.esm|01A692" } }, start: "a", beats: { a: { say: [{ who: "farkas", text: "..." }], end: true } } },
  "farkas-beast-m": { versionOf: "farkas-beast", pairing: [{ type: "werewolf" }, { sex: "M" }], start: "a", beats: { a: { say: [{ who: "farkas", text: "..." }], end: true } } },
  "lydia-walk": { title: "A walk", pairing: "MF", cast: { lydia: { id: "Skyrim.esm|0A2C8E" } }, start: "a", beats: { a: { say: [{ who: "lydia", text: "Hi." }], end: true } } },
};
const cModel = {
  plugin: "OSVQ_Creatures.esp",
  npcs: { ember: { id: "Skyrim.esm|0204C0", name: "Ember", female: false, unique: true, type: "atronachflame" },
    farkas: { id: "Skyrim.esm|01A692", name: "Farkas", female: false, unique: true, type: "werewolf" },
    lydia: { id: "Skyrim.esm|0A2C8E", ref: "Skyrim.esm|0A2C94", name: "Lydia", female: true, unique: true } },
  quests: {
    friends: {
      title: "Old Friends",
      stages: [
        { stage: 10, journal: "Ember waits by the fire.", objectives: [{ text: "Warm your hands at Ember", target: "ember" }] },
        { stage: 20, journal: "Farkas has a secret.", objectives: [{ text: "Find Farkas after dark", target: "farkas" }] },
        { stage: 30, journal: "I know his secret now.", complete: true },
      ],
      starts: [
        { id: "warm", npc: "ember", interact: "Warm", story: "ember-warm", refuse: "Ember drifts away.", when: { stage: 10, pairing: "F" }, onEnd: { stage: 20, flags: { "cr.warmed": "+1" } } },
        { id: "beast", npc: "farkas", interact: "Approach", story: "farkas-beast", when: { stage: 20, hour: [20, 4], flags: { "cr.warmed": ">=1" } }, onEnd: { stage: 30 } },
        { id: "walk", npc: "lydia", say: "Walk with me?", reply: "Lead on.", story: "lydia-walk", when: { stage: 30, pairing: "MF" } },
      ],
    },
  },
};
{
  const c = QC.check(cModel, { scripts: cScripts });
  ok(c.errors === 0 && !c.items.some((i) => /friends start '(warm|beast)'/.test(i.where)), "a flame atronach and a werewolf with Interact starts check clean", show(c.items));
  const bad = (f) => { const m = JSON.parse(JSON.stringify(cModel)); f(m); return QC.check(m, { scripts: cScripts }).items; };
  const talkFire = bad((m) => { const st = m.quests.friends.starts[0]; delete st.interact; st.say = "Hello?"; st.reply = "Crackle."; });
  ok(talkFire.some((i) => i.level === "error" && /Ember \(flame atronach\) is a creature: creatures have no dialogue menu/.test(i.msg)), "Talk to a creature is an error", show(talkFire));
  ok(bad((m) => { m.quests.friends.starts[0].when.pairing = "MF"; }).some((i) => i.level === "error" && /is a creature, so Who is the player's sex/.test(i.msg)), "a human pairing with a creature is an error");
  ok(bad((m) => { m.quests.friends.starts[2].when.pairing = "F"; }).some((i) => i.level === "error" && /is a human, so Who is one of/.test(i.msg)), "a creature pairing with a human is an error");
  ok(bad((m) => { m.quests.friends.starts[0].when.pairing = "M"; }).some((i) => i.level === "warn" && /no version for a male player with Ember/.test(i.msg)), "a flame atronach story with no version for a male player: a warning");
  ok(bad((m) => { m.quests.friends.starts[0].when.pairing = "M"; }).every((i) => i.level !== "error"), "and no error: it is the story's versions, not the start");
  ok(bad((m) => { delete m.npcs.farkas.type; }).some((i) => i.level === "warn" && /version that fits Farkas/.test(i.msg)), "an actor without a fitting story version gets a warning");
  ok(bad((m) => { m.quests.friends.starts[0].interact = ""; }).some((i) => i.level === "error" && /no word for the prompt/.test(i.msg)), "an Interact start needs its word");
  ok(bad((m) => { m.npcs.ember.type = 3; }).some((i) => i.level === "error" && /not an OStim actor type name/.test(i.msg)), "a bad actor type");
  ok(bad((m) => { m.quests.friends.starts[0].say = "x"; }).some((i) => i.level === "warn" && /line and reply are not used/.test(i.msg)), "an Interact start with a line: a note");

  // the versions the DLL would pick (docs/versions.md: type and sex per slot, any order)
  ok(QC.versionFor(cScripts, "ember-warm", "F", "M", "atronachflame").id === "ember-warm", "versionFor: a woman with the atronach plays ember-warm");
  ok(QC.versionFor(cScripts, "ember-warm", "M", "M", "atronachflame").id === "", "versionFor: a man with the atronach: none");
  ok(QC.versionFor(cScripts, "ember-warm", "F", "M", "npc").id === "", "versionFor: an atronach story with a human: none (the slot is atronachflame)");
  ok(QC.versionFor(cScripts, "farkas-beast", "M", "M", "werewolf").id === "farkas-beast-m", "versionFor: a man with the werewolf plays the version (slots in any order)");
  ok(QC.versionFor(cScripts, "farkas-beast", "F", "M", "werewolf").id === "farkas-beast", "versionFor: a woman with the werewolf plays the main story");
  ok(QC.versionFor(cScripts, "lydia-walk", "M", "F", "atronachflame").id === "", "versionFor: a human story with a creature: none");

  const n = QC.normalize(cModel);
  const conds = (id) => QC.conditionsOf(n, "friends", n.quests.friends.starts.find((s) => s.id === id)).map((c) => `${c.fn}${c.or ? " OR" : ""} ${c.op} ${c.value}`);
  ok(JSON.stringify(conds("warm")) === JSON.stringify(["GetQuestRunning == 1", "GetIsID == 1", "GetDead == 0", "IsInCombat == 0", "GetPCIsSex == 1", "GetStage == 10"]), "Ember's prompt: quest running, Ember, alive, not fighting, a female player, stage 10", conds("warm").join("\n"));
  ok(!QC.conditionsOf(n, "friends", n.quests.friends.starts[1]).some((c) => c.fn === "GetIsSex" || c.fn === "GetPCIsSex"), "Who anyone with a creature: no sex condition");
  ok(/^Interact with Ember \(flame atronach\): Warm \(stage 10, a female player\): story ember-warm, then stage 20/.test(QC.describe(cModel, "friends", cModel.quests.friends.starts[0])), "describe an Interact start", QC.describe(cModel, "friends", cModel.quests.friends.starts[0]));

  // the simulation: the prompt, the version, the end
  let s = QC.initial(cModel, { playerSex: "F", hour: 22 });
  let a = QC.available(cModel, s, { scripts: cScripts });
  const warm = a.find((x) => x.start === "warm");
  ok(warm.shown && warm.how === "interact" && warm.say === "Warm" && warm.npcType === "atronachflame" && warm.version.id === "ember-warm", "a woman sees the Warm prompt on Ember; it plays ember-warm", JSON.stringify(warm));
  ok(!QC.available(cModel, Object.assign({}, s, { playerSex: "M" }), { scripts: cScripts }).find((x) => x.start === "warm").shown, "a man doesn't (Who: a woman)");
  s = QC.talk(cModel, s, "friends", "warm", "end");
  ok(s.quests.friends.stage === 20 && s.flags["cr.warmed"] === 1 && s.log.includes("player: Warm (Ember)"), "pressing it: the story ends, stage 20, the flag", JSON.stringify(s.log));
  a = QC.available(cModel, s, { scripts: cScripts });
  ok(a.find((x) => x.start === "beast").shown && a.find((x) => x.start === "beast").version.id === "farkas-beast", "at 22:00 the Approach prompt shows on Farkas (werewolf) and plays farkas-beast");
  s.playerSex = "M";
  ok(QC.available(cModel, s, { scripts: cScripts }).find((x) => x.start === "beast").version.id === "farkas-beast-m", "for a male player it plays farkas-beast-m");
  const refused = QC.talk(cModel, s, "friends", "warm", "refused");
  ok(refused.log.some((l) => /Ember drifts away/.test(l)), "a refusal says the start's line");

  // the plugin: a perk with an Activate entry per prompt, a spell and an effect each (the layout of spec/fixtures/OSVEx_GreetActivate.esp)
  const cb = Esp.build(cModel, { description: "creatures" });
  const cp = Esp.parse(cb.bytes);
  const cl = Esp.lint(cp, { light: true });
  ok(!cp.errors.length && !cl.length, "the creature plugin parses and lints clean, no warnings", show(cl));
  ok(same(Esp.serialize(cp), cb.bytes), "and serializes back to the same bytes");
  ok(JSON.stringify(cp.top.map((g) => g.label)) === JSON.stringify(["GLOB", "MGEF", "SPEL", "DIAL", "QUST", "PERK", "DLBR", "DLVW"]), "top groups in the game's order", cp.top.map((g) => g.label).join(" "));
  const greet = Esp.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, "vendor/ostimvn-core/spec/fixtures/OSVEx_GreetActivate.esp"))));
  const greetOf = (t) => greet.records.find((x) => x.type === t), mineOf = (t) => cp.records.find((x) => x.type === t);
  for (const t of ["PERK", "SPEL", "MGEF"]) {
    const want = Esp.layout(greetOf(t)).filter((x) => x !== "VMAD").join(" "), have = Esp.layout(mineOf(t)).join(" ");
    // the creature plugin's perk has two entries: its layout is the fixture's entry twice
    const want2 = t === "PERK" ? want.replace(/(PRKE.*PRKF)/, "$1 $1") : want;
    ok(have === want2, `${t} has the layout of spec/fixtures/OSVEx_GreetActivate.esp (without its script)`, `${have}\nvs ${want2}`);
  }
  const subOf = (r, t) => r.subs.find((x) => x.type === t).data;
  ok(same(subOf(mineOf("MGEF"), "DATA"), subOf(greetOf("MGEF"), "DATA")), "the effect's DATA is the fixture's byte for byte (script archetype, fire and forget, target actor, hidden)");
  ok(same(subOf(mineOf("SPEL"), "SPIT"), subOf(greetOf("SPEL"), "SPIT")) && same(subOf(mineOf("SPEL"), "EFIT"), subOf(greetOf("SPEL"), "EFIT")), "the spell's SPIT and EFIT are the fixture's");
  ok(same(subOf(mineOf("PERK"), "DATA"), subOf(greetOf("PERK"), "DATA")), "the perk's header DATA is the fixture's (hidden, one rank)");
  const entry = (r) => { const i = r.subs.findIndex((x) => x.type === "PRKE"); return r.subs.slice(i, i + 3).map((x) => [...x.data]); };
  ok(JSON.stringify(entry(mineOf("PERK"))) === JSON.stringify(entry(greetOf("PERK"))), "the entry: PRKE, DATA (Activate, Add Activate Choice, 2 condition tabs), PRKC 1 as the fixture's", JSON.stringify(entry(mineOf("PERK"))));
  for (const t of ["EPFT", "EPF3"]) ok(same(subOf(mineOf("PERK"), t), subOf(greetOf("PERK"), t)), `the entry's ${t} is the fixture's (a spell; Run Immediately + Replace Default)`);
  const pw = Esp.describe(cp).find((x) => x.type === "PERK");
  const spells = cp.records.filter((x) => x.type === "SPEL"), effects = cp.records.filter((x) => x.type === "MGEF");
  ok(pw.entries.length === 2 && pw.entries[0].word === "Warm" && pw.entries[1].word === "Approach", "one entry per prompt, with its word", JSON.stringify(pw));
  ok(pw.entries.every((e, i) => parseInt(e.spell, 16) === spells[i].fid && Esp.describe(cp).find((x) => x.formId === e.spell).effects[0] === effects[i].fid.toString(16).toUpperCase().padStart(8, "0")), "each entry casts its own spell, each spell carries its own effect");
  ok(pw.entries[0].conditions.every((c) => /^tab 1: /.test(c)) && pw.entries[0].conditions.length === 6, "the conditions are on the target (tab 1)", pw.entries[0].conditions.join("\n"));
  const ctdas = mineOf("PERK").subs.filter((x) => x.type === "CTDA").map((x) => Esp.ctda(x.data));
  const own2 = cp.tes4.header.masters.length, questFid = ((own2 << 24) | parseInt(cb.model.quests.friends.fids.quest, 16)) >>> 0;
  ok(ctdas[0].fn === "GetQuestRunning" && ctdas[0].p1 === questFid && ctdas[1].fn === "GetIsID" && ctdas[1].p1 === 0x0204c0 && ctdas[2].fn === "GetDead" && ctdas[2].value === 0 && ctdas[3].fn === "IsInCombat", "GetQuestRunning names the quest, GetIsID Ember (Skyrim.esm 0204C0)");
  ok(ctdas.some((c) => c.fn === "GetGlobalValue" && cp.records.find((x) => x.fid === c.p1).type === "GLOB"), "the werewolf's flag gate is a global");
  ok(cb.model.quests.friends.fids.perk && cb.model.quests.friends.starts[0].fids.effect && cb.model.quests.friends.starts[0].fids.spell && !cb.model.quests.friends.starts[0].fids.info, "an Interact start gets effect and spell ids (no dialogue ids), the quest a perk id");
  ok(Esp.describe(cp).filter((x) => x.type === "DIAL").length === 1, "only the Talk to start has a dialogue topic");
  ok(same(Esp.build(cb.model, { description: "creatures" }).bytes, cb.bytes), "a second export gives the same bytes");
  // a start that changes kind keeps its old ids (unused) and gets the new ones
  const flip = JSON.parse(JSON.stringify(cb.model));
  const w = flip.quests.friends.starts[2];
  delete w.say; delete w.reply; w.interact = "Wave";
  const fb = Esp.build(flip);
  ok(fb.model.quests.friends.starts[2].fids.info === cb.model.quests.friends.starts[2].fids.info && fb.model.quests.friends.starts[2].fids.effect, "a Talk to start made Interact keeps its dialogue ids and gets an effect and spell");
  ok(!errs(Esp.lint(Esp.parse(fb.bytes))).length && Esp.describe(Esp.parse(fb.bytes)).find((x) => x.type === "PERK").entries.length === 3, "and the plugin has three entries, linted clean");
  // the lint knows the rule of AGENTS.md: an Activate entry takes 2 condition tabs
  const three = Esp.parse(cb.bytes);
  three.records.find((x) => x.type === "PERK").subs.filter((x) => x.type === "DATA")[1].data[2] = 3;
  ok(Esp.lint(three).some((x) => /Activate entry has 3 condition tabs/.test(x.msg)), "the lint catches an Activate entry with 3 condition tabs");
  const noSpell = Esp.parse(cb.bytes);
  new DataView(noSpell.records.find((x) => x.type === "PERK").subs.find((x) => x.type === "EPFD").data.buffer).setUint32(noSpell.records.find((x) => x.type === "PERK").subs.find((x) => x.type === "EPFD").data.byteOffset, questFid, true);
  ok(Esp.lint(noSpell).some((x) => /EPFD .* is a QUST, not a SPEL/.test(x.msg)), "and an entry whose spell is not a spell");
}

console.log("cooldowns and affection");
{
  const base = () => ({ plugin: "CdTest.esp", npcs: { lydia: { id: "Skyrim.esm|0A2C8E", name: "Lydia", female: true, affection: { ranks: { friend: 2, lover: 5 } } },
      atronach: { name: "Any flame atronach", type: "atronachflame", match: { races: ["Skyrim.esm|0131F5"] } } },
    quests: { q: { title: "Q", stages: [{ stage: 10, journal: "x", objectives: [] }], starts: [
      { id: "daily", npc: "lydia", say: "Again?", reply: "Yes.", cooldown: 24, onEnd: { affection: { lydia: "+1" } } },
      { id: "once", npc: "lydia", say: "Once?", reply: "Once.", cooldown: "once", when: { affection: ">=2" }, onEnd: { affection: { lydia: 0 } } },
      { id: "low", npc: "lydia", say: "Low?", reply: "Low.", when: { affection: "<2" }, onEnd: { flags: { "t.x": 1 } } },
      { id: "warm", npc: "atronach", spell: "Warm", cooldown: 6, when: { affection: ">=1" }, onEnd: { affection: { atronach: "+1" } } }] } } });
  const m = base();
  ok(QC.check(m, {}).errors === 0, "a model with cooldowns and affection checks clean", show(QC.check(m, {}).items));
  // conditions: the cooldown compares its global with GameDaysPassed; affection reads the faction rank, 0 counts
  const cd = QC.conditionsOf(m, "q", m.quests.q.starts[0]).find((c) => isObjC(c.param) && c.param.cooldown);
  ok(cd && cd.op === "<=" && cd.valueGlobal === QC.GAME_DAYS, "a cooldown: GetGlobalValue(its global) <= GameDaysPassed");
  const low = QC.conditionsOf(m, "q", m.quests.q.starts[2]).filter((c) => c.fn === "GetFactionRank");
  ok(low.length === 2 && low[0].or && low[1].op === "<" && low[1].value === 0, "\"below 2\" passes an actor not yet in the faction (rank -1): OR rank < 0");
  const b = Esp.build(m), p = Esp.parse(b.bytes), d = Esp.describe(p);
  ok(!errs(Esp.lint(p)).length, "the plugin lints clean", show(errs(Esp.lint(p))));
  ok(same(Esp.serialize(p), b.bytes), "and round-trips");
  const facts = d.filter((x) => x.type === "FACT"), globs = p.records.filter((r) => r.type === "GLOB");
  ok(facts.length === 2 && facts.every((x) => /Affection$/.test(x.edid)), "a faction per actor with affection (Lydia, any flame atronach)", JSON.stringify(facts));
  ok(globs.length === 3 && globs.every((r) => r.subs.find((s) => s.type === "FNAM").data[0] === 0x66), "a float global per start with a cooldown");
  const fact = p.records.find((r) => r.type === "FACT");
  ok(same(Esp.layout(fact), ["EDID", "FULL", "DATA", "CRVA"]) && fact.subs.find((s) => s.type === "DATA").data[0] === 1, "the faction: EDID FULL DATA (hidden) CRVA");
  const daily = d.find((x) => x.type === "INFO" && /DailyTopic/.test(x.edid));
  ok(daily && daily.conditions.some((c) => /^GetGlobalValue\(\w+\) <= global 00000039$/.test(c)), "the INFO's condition uses the global GameDaysPassed as its value", daily && daily.conditions.join("; "));
  const raw = p.records.find((r) => r.type === "INFO" && r.subs.some((s) => s.type === "CTDA" && Esp.ctda(s.data).useGlobal)).subs.find((s) => s.type === "CTDA" && Esp.ctda(s.data).useGlobal).data;
  ok((raw[0] & 0x04) && new DataView(raw.buffer, raw.byteOffset).getUint32(4, true) === 0x39 && (raw[0] & 0xe0) === Esp.OPS["<="], "CTDA bytes: flag 0x04 (use global), value = 00000039, <=");
  const spel = Esp.describe(p).find((x) => x.type === "SPEL");
  ok(p.records.find((r) => r.type === "SPEL").subs.filter((s) => s.type === "CTDA").length >= 4 && spel, "a spell start carries the cooldown and affection conditions on its effect");
  const b2 = Esp.build(b.model);
  ok(same(b2.bytes, b.bytes) && b2.model.npcs.lydia.fids.affection === b.model.npcs.lydia.fids.affection, "form ids (cooldown globals, factions) stay on a second export");
  // the lint catches a use-global condition whose value is not a global
  const bad = Esp.parse(b.bytes);
  const info = bad.records.find((r) => r.type === "INFO" && r.subs.some((s) => s.type === "CTDA" && Esp.ctda(s.data).useGlobal));
  const ct = info.subs.find((s) => s.type === "CTDA" && Esp.ctda(s.data).useGlobal);
  new DataView(ct.data.buffer, ct.data.byteOffset).setUint32(4, p.records.find((r) => r.type === "QUST").fid, true);
  ok(Esp.lint(bad).some((x) => /comparison value .* is a QUST, not a GLOB/.test(x.msg)), "the lint catches a use-global value that is not a global");
  // checks
  const c1 = base(); c1.quests.q.starts[0].cooldown = 0; c1.quests.q.starts[1].cooldown = "twice";
  ok(QC.check(c1, {}).items.filter((i) => /cooldown .* is not "once"/.test(i.msg)).length === 2, "a cooldown of 0 or a word other than once is an error");
  const c2 = base(); c2.quests.q.starts[0].onEnd = {}; c2.quests.q.starts[1].onEnd = {};
  ok(QC.check(c2, {}).items.some((i) => /nothing in this mod changes Lydia's affection/.test(i.msg)), "\"affection at least 2\" with nothing raising it: a warning");
  const c3 = base(); c3.quests.q.starts[0].onEnd.affection = { atronach: "+1", nobody: 2, lydia: 300 };
  const i3 = QC.check(c3, {}).items.map((i) => i.msg).join("\n");
  ok(/'atronach' is anyone of a kind/.test(i3) && /'nobody' is not one of the actors/.test(i3) && /300 is outside 0 to 100/.test(i3), "onEnd.affection: a group other than the start's actor, an unknown actor, out of range", i3);
  const c4 = base(); c4.npcs.lydia.affection = { ranks: { friend: 5, lover: 3, bestie: 2 }, lower: "yes" };
  const i4 = QC.check(c4, {}).items.map((i) => i.msg).join("\n");
  ok(/'bestie' is not friend/.test(i4) && /lover \(3\) is not above friend \(5\)/.test(i4) && /affection.lower is not true or false/.test(i4), "npcs.affection: unknown rank, out of order, a bad flag", i4);
  // the simulation: rests, comes back, affection and ranks
  let s = QC.initial(m, { hour: 20 });
  const shown = (st, id) => QC.available(m, st).find((x) => x.start === id).shown;
  s = QC.talk(m, s, "q", "daily", "end");
  ok(!shown(s, "daily") && s.affection.lydia === 1, "after its story the daily start rests; affection 1");
  s = QC.wait(s, 23);
  ok(!shown(s, "daily"), "still resting after 23 hours");
  s = QC.wait(s, 1);
  ok(shown(s, "daily") && s.day === 1 && s.hour === 20, "back after 24 hours (the next day, same hour)");
  s = QC.talk(m, s, "q", "daily", "end");
  ok(s.affection.lydia === 2 && s.ranks.lydia === 1 && shown(s, "once") && !shown(s, "low"), "affection 2: a friend; \"at least 2\" shows, \"below 2\" doesn't");
  s = QC.talk(m, s, "q", "once", "end");
  ok(s.affection.lydia === 0 && s.ranks.lydia === 1 && !shown(s, "once") && shown(s, "low"), "set to 0: the rank is not lowered (lower is off); the once start is gone");
  const ml = base(); ml.npcs.lydia.affection.lower = true;
  let sl = QC.talk(ml, QC.talk(ml, QC.initial(ml, {}), "q", "daily", "end"), "q", "daily", "end");
  sl = QC.talk(ml, sl, "q", "once", "end");
  ok(sl.ranks.lydia === 0, "with lower: true the rank falls back to acquaintance");
  const ms = base(); ms.quests.q.starts[0].story = "some-story";
  const stopped = QC.talk(ms, QC.initial(ms, {}), "q", "daily", "stopped");
  ok(stopped.affection.lydia == null && !Object.keys(stopped.cooldowns).length, "a story that stops early changes no affection and starts no cooldown");
  ok(/once a day/.test(QC.describe(m, "q", m.quests.q.starts[0])) && /affection at least 2, only once/.test(QC.describe(m, "q", m.quests.q.starts[1])), "in plain words: once a day, affection at least 2, only once", QC.describe(m, "q", m.quests.q.starts[1]));
}
function isObjC(v) { return v != null && typeof v === "object" && !Array.isArray(v); }
async function extendTests() {
  console.log("extending another mod");
  const PR = require(path.join(ROOT, "web/js/plugin-read.js"));
  const { fakePlugin, fakeScripts, FAKE } = require("./lib/fake-plugin.js");
  const zlib = require("zlib");
  const theirs = await PR.read(fakePlugin(), { name: FAKE.plugin, inflate: (b) => new Uint8Array(zlib.inflateSync(b)) });
  ok(theirs.plugin === FAKE.plugin && theirs.quests.length === 1 && theirs.npcs.length === 1 && theirs.globals.length === 1 && theirs.factions.length === 2 && theirs.topics.length === 1,
    "plugin-read: the fake mod's quest, person, global, two factions and topic", JSON.stringify(theirs.counts));
  const tq = theirs.quests[0];
  ok(tq.id === FAKE.quest && tq.title === "A Mock Courtship" && tq.stages.map((x) => x.stage).join() === "10,30,50" && tq.stages[2].journal[0] === "Mira and I are lovers now." && tq.objectives[0].text === "Talk to Mira",
    "plugin-read: the quest's stages, journal text and objective", JSON.stringify(tq));
  ok(theirs.npcs[0].id === FAKE.npc && theirs.npcs[0].name === "Mira" && theirs.npcs[0].female === true, "plugin-read: the person (female)", JSON.stringify(theirs.npcs[0]));
  const tt = theirs.topics[0];
  ok(tt.text === "Shall we walk by the river?" && tt.speakers[0] === FAKE.npc && tt.stages[0].quest === FAKE.quest && tt.stages[0].op === ">=" && tt.stages[0].value === 30,
    "plugin-read: the topic, who it is said to and from which stage", JSON.stringify(tt));
  ok(PR.forms(theirs).get(FAKE.lover.toLowerCase()).label.includes("Mock Lovers"), "plugin-read: the forms map names a faction");
  ok(tq.stages[2].fragment && tq.stages[2].fragment.script === "MockRomanceQuestFragments" && tq.stages[2].fragment.fn === "Fragment_2" && !tq.stages[0].fragment,
    "plugin-read: the quest's VMAD: stage 50 runs a script fragment", JSON.stringify(tq.stages));
  const Esp = require(path.join(ROOT, "web/js/esp.js"));
  const localized = Esp.parse(fakePlugin());
  localized.tes4.flags |= 0x80;
  let stringId = 0;
  const tables = [{}, {}, {}];
  for (const rec of localized.records) {
    for (const field of rec.subs.filter((s) => ["FULL", "NNAM", "CNAM"].includes(s.type))) {
      tables[field.type === "CNAM" ? 1 : 0][++stringId] = Esp.decode(field.data).replace(/\0+$/, "");
      field.data = Uint8Array.of(stringId, 0, 0, 0);
    }
  }
  const translated = await PR.read(Esp.serialize(localized), { name: FAKE.plugin, strings: tables });
  ok(translated.localized && JSON.stringify(translated.quests) === JSON.stringify(theirs.quests)
    && JSON.stringify(translated.npcs) === JSON.stringify(theirs.npcs)
    && JSON.stringify(translated.factions) === JSON.stringify(theirs.factions)
    && JSON.stringify(translated.topics) === JSON.stringify(theirs.topics),
    "plugin-read: localized names, journal entries, objectives and topics use the right string table");
  // their scene at that stage: the fragment's calls, followed through their scripts (js/pex-read.js)
  const Pex = require(path.join(ROOT, "vendor/ostimvn-core/lib/pex-read.js"));
  const pexes = fakeScripts();
  const getScript = async (n) => pexes[n] || null;
  const parsed = Pex.parse(pexes.MockRomanceQuestFragments);
  ok(parsed.name === "MockRomanceQuestFragments" && parsed.functions.fragment_2.types.kmyquest === "MockRomanceUtil" && parsed.functions.fragment_2.calls[0].name === "LoveScene",
    "pex-read: a script's functions, locals and calls", JSON.stringify(parsed.functions));
  const sc = await Pex.findScene(getScript, "MockRomanceQuestFragments", "Fragment_2");
  ok(sc && sc.kind === "OStim" && sc.via.join(">") === "MockRomanceQuestFragments.Fragment_2>MockRomanceUtil.LoveScene>OThread.QuickStart" && sc.strings.includes("mock_mira_river_regular"),
    "pex-read: stage 50's fragment starts an OStim scene (OThread.QuickStart, through their util script)", JSON.stringify(sc));
  ok(await Pex.findScene(getScript, "MockRomanceQuestFragments", "Fragment_1") === null && await Pex.findScene(async () => null, "Nope", "Fragment_2") === null,
    "pex-read: a fragment without a scene, or a script that isn't there: none");
  let threw = false; try { Pex.parse(Uint8Array.of(1, 2, 3, 4, 5)); } catch (e) { threw = true; }
  ok(threw && Pex.starts("SexLabFramework", "StartSex") === "SexLab" && Pex.starts("OThreadBuilder", "Start") === "OStim" && !Pex.starts("Debug", "Notification"), "pex-read: not a .pex throws; which calls start a scene");

  const ext = {
    plugin: "OSVQ_Ext.esp",
    extends: { plugin: FAKE.plugin, name: "Mock Romance" },
    npcs: { mira: { id: FAKE.npc, name: "Mira", female: true, unique: true } },
    quests: {
      walk: {
        title: "A Walk with Mira",
        startsAfter: { [FAKE.quest]: ">=50" },
        stages: [{ stage: 10, journal: "Mira wants to walk by the river again.", objectives: [{ text: "Talk to Mira", target: "mira" }] }, { stage: 20, journal: "We walked by the river.", complete: true }],
        starts: [{ id: "walk", npc: "mira", say: "The river?", reply: "Lead on.", when: { stage: 10, quests: { [FAKE.quest]: ">=30" }, factions: { [FAKE.lover]: ">=0" } },
          onEnd: { stage: 20, globals: { [FAKE.global]: "days+3" } } }],
      },
    },
  };
  const c = QC.check(ext, {});
  ok(c.errors === 0, "a model that extends another mod checks", show(c.items));
  const eb = Esp.build(ext, {});
  const ep = Esp.parse(eb.bytes);
  ok(!errs(Esp.lint(ep, { light: true })).length, "its plugin passes the lint", show(Esp.lint(ep, { light: true })));
  const mi = ep.tes4.header.masters.indexOf(FAKE.plugin);
  ok(mi >= 0 && ep.tes4.header.masters.includes("Skyrim.esm"), "the extended mod is a master", ep.tes4.header.masters.join());
  const eq = ep.records.find((x) => x.type === "QUST");
  const dnam = eq.subs.find((x) => x.type === "DNAM").data;
  ok((dnam[0] & 1) === 0 && !eb.seq.length, "startsAfter: no start-game flag and no SEQ entry (OStimVN.dll starts it)");
  const ei = ep.records.find((x) => x.type === "INFO");
  const ec = ei.subs.filter((x) => x.type === "CTDA").map((x) => Esp.ctda(x.data));
  const fr = ec.find((x) => x.fnIndex === 73);
  ok(fr && fr.p1 === ((mi << 24) | 0xd65) >>> 0 && fr.op === ">=" && fr.value === 0, "when.factions: GetFactionRank >= 0 on their faction (their plugin's master index)", JSON.stringify(ec));
  const gs = ec.find((x) => x.fnIndex === 58 && (x.p1 >>> 24) === mi);
  ok(gs && gs.p1 === ((mi << 24) | 0xd62) >>> 0 && gs.value === 30, "when.quests: GetStage >= 30 on their quest", JSON.stringify(ec));

  const bad = JSON.parse(JSON.stringify(ext));
  bad.extends.plugin = "OSVQ_Ext.esp";
  bad.quests.walk.starts[0].onEnd.globals[FAKE.global] = "days*3";
  bad.quests.walk.starts[0].when.factions[FAKE.lover] = "lover";
  const bc = QC.check(bad, {}).items.filter((x) => x.level === "error").map((x) => x.msg).join(" | ");
  ok(/extends/.test(bc) && /days\*3/.test(bc) && /lover/.test(bc), "the checks catch extending itself, a bad global value and a bad faction rank", bc);
  // their scene or yours: a start's ending hands over to their quest's stage
  const two = JSON.parse(JSON.stringify(ext));
  const tst = two.quests.walk.starts[0];
  tst.story = "mira-walk";
  tst.endings = { original: { quests: { [FAKE.quest]: 50 } } };
  const twoScripts = { "mira-walk": { title: "A walk", pairing: "MF", start: "a", beats: { a: { say: [], choices: [{ text: "Play the new scene (OStim VN)", next: "mine" }, { text: "Play the original scene (Mock Romance)", next: "original" }] }, mine: { say: [], end: true }, original: { say: [], end: true } } } };
  const tc = QC.check(two, { scripts: twoScripts });
  ok(tc.errors === 0, "endings.original with another mod's quest stage checks", show(tc.items));
  tst.endings = { orignal: { quests: { [FAKE.quest]: "fifty", walk: 99 }, colour: 1 } };
  const problems = QC.check(two, { scripts: twoScripts }).items;
  const tb = show(errs(problems));
  ok(/"fifty" is not a stage number/.test(tb) && /quest 'walk' has no stage 99/.test(tb) && /unknown field 'colour'/.test(tb), "ending effects still reject a bad stage and an unknown field", tb);
  ok(problems.some((i) => i.level === "warn" && /no end beat 'orignal'/.test(i.msg)), "a missing ending beat warns", show(problems));
  tst.endings = "x"; tst.onEnd.quests = { "Nope.esp|ZZ": 5 };
  const tb2 = QC.check(two, { scripts: twoScripts }).items.filter((x) => x.level === "error").map((x) => x.msg).join(" | ");
  ok(/endings is not/.test(tb2) && /onEnd.quests: 'Nope.esp\|ZZ' is not a quest of this pack, nor another mod's quest/.test(tb2), "the checks catch endings that are no object and a bad quest id", tb2);
  ok(QC.globalSetOk(5) && QC.globalSetOk("+1") && QC.globalSetOk("days+2.5") && !QC.globalSetOk("days") && !QC.globalSetOk("x"), "global values: a number, +N / -N, days+N");

  twoScripts["mira-walk-ff"] = { versionOf: "mira-walk", pairing: "FF", start: "a",
    beats: { a: { next: "book-group" }, "book-group": { end: true } } };
  twoScripts.unrelated = { start: "other", beats: { other: { end: true } } };
  delete tst.onEnd.quests;
  tst.onEnd.flags = { "walk.common": 1, "walk.branch": 0 };
  tst.endings = { original: { stage: 10 }, "BOOK-GROUP": { stage: 20, flags: { "walk.branch": 1 }, affection: { mira: "+1" } }, a: {}, other: {} };
  const versionCheck = QC.check(two, { scripts: twoScripts });
  const endingWarnings = versionCheck.items.filter((i) => i.level === "warn" && i.msg.startsWith("endings.")).map((i) => i.msg.split(":")[0]);
  ok(versionCheck.errors === 0 && same(endingWarnings, ["endings.a", "endings.other"]), "main and version end beats check regardless of case, while nonterminal and unrelated beats warn", show(versionCheck.items));
  const versionPlugin = Esp.build(two, {});
  ok(versionPlugin.model.npcs.mira.fids.affection && versionPlugin.model.quests.walk.starts[0].endings["BOOK-GROUP"].stage === 20 &&
    Esp.parse(versionPlugin.bytes).records.some((r) => r.type === "FACT"), "export preserves the version ending and writes its affection faction");
  const fresh = QC.initial(two, { external: { [FAKE.quest]: 50 } });
  const versionEnd = QC.talk(two, fresh, "walk", "walk", "end", "mira-walk", "book-group");
  ok(versionEnd.quests.walk.stage === 20 && versionEnd.flags["walk.common"] === 1 && versionEnd.flags["walk.branch"] === 1 && versionEnd.affection.mira === 1,
    "preview applies the played version's ending over onEnd");
  const mainEnd = QC.talk(two, fresh, "walk", "walk", "end", "mira-walk", "original");
  const stopped = QC.talk(two, fresh, "walk", "walk", "stopped", "mira-walk", "book-group");
  ok(mainEnd.quests.walk.stage === 10 && mainEnd.flags["walk.branch"] === 0 && stopped.quests.walk.stage === 10 && !stopped.flags["walk.common"],
    "the main story keeps its own ending and a stopped story applies no effects");

  let s = QC.initial(ext, { external: { [FAKE.quest]: 30 } });
  ok(!s.quests.walk.running, "simulation: before their quest reaches 50, mine waits");
  s = QC.initial(ext, { external: { [FAKE.quest]: 50, [FAKE.lover]: 1 }, day: 7 });
  ok(s.quests.walk.running && s.quests.walk.stage === 10, "simulation: at 50 mine starts at its first stage");
  const a = QC.available(ext, s, {}).find((x) => x.start === "walk");
  ok(a && a.shown, "simulation: the line shows in their faction at their stage", JSON.stringify(a));
  const s2 = QC.initial(ext, { external: { [FAKE.quest]: 50 } });
  ok(!QC.available(ext, s2, {}).find((x) => x.start === "walk").shown, "simulation: not in their faction, no line");
  s = QC.talk(ext, s, "walk", "walk", "end");
  ok(s.quests.walk.completed && s.external[FAKE.global] === QC.gameDays(s) + 3, "simulation: the end sets their global to days passed + 3", JSON.stringify(s.external));
}

console.log("event starts and places (when.where)");
{
  const sc = {
    "inn-talk": { title: "At the inn", pairing: "MF", start: "a", beats: { a: { say: [{ who: "partner", text: "Here?" }], end: true } } },
    "dream": { title: "A dream", pairing: "M", start: "a", beats: { a: { say: [{ who: "player", text: "A dream." }], end: true } } },
  };
  const em = {
    plugin: "OSVQ_Places.esp",
    npcs: { lydia: { id: "Skyrim.esm|0A2C8E", ref: "Skyrim.esm|0A2C94", name: "Lydia", female: true, unique: true } },
    quests: { inn: { title: "A Night at the Inn", stages: [{ stage: 10, journal: "Lydia wants to rest." }, { stage: 20, journal: "We rested at the inn." }, { stage: 30, journal: "A dream.", complete: true }],
      starts: [
        { id: "arrive-inn", on: "arrive", npc: "lydia", story: "inn-talk", when: { stage: 10, where: { places: ["inn", "home"], near: 1500, sneaking: false, riding: false, fighting: false } }, onEnd: { stage: 20 } },
        { id: "wake", on: "wake", story: "dream", when: { stage: 20, where: { indoors: true } }, onEnd: { stage: 30 } },
        { id: "evening", on: "hour", at: 20, when: { stage: 20 }, onEnd: { flags: { "places.evenings": "+1" }, stage: 20 } },
        { id: "talk-rain", npc: "lydia", say: "Some rain.", reply: "Mm.", when: { stage: 10, where: { weather: "rain", indoors: false } }, onEnd: {} },
      ] } },
  };
  const c = QC.check(em, { scripts: sc });
  ok(c.errors === 0, "a quest with event starts and places checks clean", show(c.items));
  const st0 = em.quests.inn.starts[0];
  const conds = QC.conditionsOf(QC.normalize(em), "inn", st0);
  const fns = conds.map((x) => x.fn);
  ok(fns[0] === "GetQuestRunning" && fns.includes("GetIsID") && fns.includes("GetDead"), "an event start needs its quest running and its actor alive (like a prompt)", fns.join(" "));
  const loc = conds.filter((x) => x.fn === "LocationHasKeyword");
  ok(loc.length === 2 && loc[0].or && !loc[1].or && loc.every((x) => x.run === "player") && loc[0].param === "Skyrim.esm|01CB87" && loc[1].param === "Skyrim.esm|0FC1A3", "places: LocationHasKeyword LocTypeInn OR LocTypePlayerHouse, on the player");
  ok(["IsSneaking", "IsRidingMount", "IsInCombat"].every((f) => conds.some((x) => x.fn === f && x.run === "player" && x.value === 0)), "not sneaking, not riding, not fighting: on the player, == 0");
  const gd = conds.find((x) => x.fn === "GetDistance");
  ok(gd && gd.op === "<" && gd.value === 1500 && gd.param === "Skyrim.esm|000014" && gd.run === "subject", "near: GetDistance(PlayerRef) < 1500 on the actor");
  const w0 = QC.conditionsOf(QC.normalize(em), "inn", em.quests.inn.starts[1]).map((x) => x.fn);
  ok(!w0.includes("GetIsID") && !w0.includes("GetDead") && w0.includes("IsInInterior"), "an event without an actor: no actor conditions; indoors is IsInInterior", w0.join(" "));
  const rain = QC.conditionsOf(QC.normalize(em), "inn", em.quests.inn.starts[3]);
  ok(rain.some((x) => x.fn === "IsRaining" && x.value === 1) && rain.some((x) => x.fn === "IsInInterior" && x.value === 0) && !rain.some((x) => x.fn === "GetQuestRunning"), "a Talk line can ask for rain and outdoors");

  const eb = Esp.build(em, { description: "places" });
  const ep = Esp.parse(eb.bytes);
  const el = errs(Esp.lint(ep, { light: true }));
  ok(!el.length && !ep.errors.length, "the plugin with event starts passes the lint", show(el) + ep.errors.join("\n"));
  ok(same(Esp.serialize(ep), eb.bytes), "and round-trips");
  const effOf = (id) => ep.records.find((r) => r.type === "MGEF" && (r.fid & 0xffffff) === parseInt(eb.model.quests.inn.starts.find((s) => s.id === id).fids.effect, 16));
  const me = effOf("arrive-inn");
  ok(me && /^EDID FULL DATA CTDA\*?$/.test(Esp.layout(me).join(" ").replace(/( CTDA)+$/, " CTDA*")), "an event start is one hidden MGEF that carries its conditions", me && Esp.layout(me).join(" "));
  ok(eb.model.quests.inn.starts.every((s) => s.on == null || (s.fids.effect && !s.fids.spell && !s.fids.info)), "an event start gets only an effect id");
  ok(!ep.records.some((r) => r.type === "SPEL" || r.type === "PERK"), "no spell and no perk for event starts");
  const cts = me.subs.filter((x) => x.type === "CTDA").map((x) => new DataView(x.data.buffer, x.data.byteOffset, 32));
  const sneak = cts.find((d) => d.getUint16(8, true) === 286);
  ok(sneak && sneak.getUint32(20, true) === 2 && sneak.getUint32(24, true) === 0x14, "IsSneaking runs on the reference PlayerRef (Skyrim.esm 000014), as in Inigo.esp");
  const lhk = cts.find((d) => d.getUint16(8, true) === 562);
  ok(lhk && lhk.getUint32(12, true) === 0x01cb87, "LocationHasKeyword (562) names LocTypeInn (Skyrim.esm 01CB87)");
  const dist = cts.find((d) => d.getUint16(8, true) === 1);
  ok(dist && dist.getUint32(12, true) === 0x14 && dist.getUint32(20, true) === 0 && (dist.getUint8(0) & 0xe0) === 0x80, "GetDistance (1) to PlayerRef, on the subject, <");
  const info = ep.records.find((r) => r.type === "INFO");
  const icts = info.subs.filter((x) => x.type === "CTDA").map((x) => new DataView(x.data.buffer, x.data.byteOffset, 32).getUint16(8, true));
  ok(icts.includes(62) && icts.includes(300), "the Talk line's INFO has IsRaining (62) and IsInInterior (300)");
  ok(same(Esp.build(eb.model, { description: "places" }).bytes, eb.bytes), "a second export keeps the same plugin");

  // the simulation: where the player is
  let s = QC.initial(em, { playerSex: "M" });
  const av = (st) => QC.available(em, st, { scripts: sc });
  const arrive = (st) => av(st).find((x) => x.start === "arrive-inn");
  ok(!arrive(s).shown && arrive(s).how === "event", "arriving somewhere else: the inn event doesn't happen", arrive(s).why.join("; "));
  s.where = { place: "inn" };
  ok(arrive(s).shown && arrive(s).version.id === "inn-talk", "arriving at an inn with Lydia near: it happens and plays the story", arrive(s).why.join("; "));
  s.where = { place: "inn", sneaking: true };
  ok(!arrive(s).shown, "not while sneaking");
  s.where = { place: "home", distance: 3000 };
  ok(!arrive(s).shown && arrive(s).why.some((x) => /within 1500/.test(x)), "not when Lydia is far", arrive(s).why.join("; "));
  s.where = { place: "home" };
  s = QC.talk(em, s, "inn", "arrive-inn", "end");
  ok(s.quests.inn.stage === 20 && s.log.some((l) => /arrives at an inn or the player's home/.test(l)), "after the story: stage 20", s.log.join("\n"));
  const wake = (st) => av(st).find((x) => x.start === "wake");
  ok(!wake(s).shown && wake(s).why.some((x) => /indoors/.test(x)), "waking up outdoors: nothing", wake(s).why.join("; "));
  s.where = { indoors: true };
  ok(wake(s).shown && wake(s).version.solo, "waking up indoors: the player's dream plays (a story for the player alone)");
  const rainLine = (st) => av(st).find((x) => x.start === "talk-rain");
  const s2 = QC.initial(em, { playerSex: "M" });
  s2.where = { weather: "rain" };
  ok(rainLine(s2).shown, "the rain line shows outdoors in the rain");
  s2.where = { weather: "snow" };
  ok(!rainLine(s2).shown, "and not in the snow");
  ok(/^When the player arrives at an inn or the player's home, with Lydia near \(stage 10, not sneaking, not on a horse, not in a fight, Lydia is within 1500 units\)/.test(QC.describe(em, "inn", st0)), "describe: in plain words", QC.describe(em, "inn", st0));

  // the checks
  const bad = (patch, re, what) => {
    const x = JSON.parse(JSON.stringify(em));
    patch(x.quests.inn.starts);
    const r = QC.check(x, { scripts: sc });
    ok(r.items.some((i) => re.test(i.msg)), what, show(r.items));
  };
  bad((ss) => { ss[0].on = "dance"; }, /is not an event/, "an unknown event");
  bad((ss) => { ss[2].at = 25; }, /at is not an hour/, "an hour event without a good hour");
  bad((ss) => { ss[0].when.where.places = ["pub"]; }, /not a kind of place/, "an unknown place");
  bad((ss) => { ss[0].when.where.weather = "fog"; }, /weather 'fog'/, "an unknown weather");
  bad((ss) => { ss[0].when.where.sneaky = true; }, /unknown field 'sneaky'/, "an unknown where field");
  bad((ss) => { ss[0].when.where.near = -1; }, /not a distance/, "a bad distance");
  bad((ss) => { delete ss[0].npc; }, /needs a partner, and the start has no actor/, "an event without an actor can only play a story for the player alone");
  bad((ss) => { ss[0].onEnd = {}; }, /happens again every time/, "an event that changes nothing repeats: a warning");
  bad((ss) => { delete ss[0].when.where.near; }, /only when Lydia is near/, "an event with an actor and a story but no distance: a warning");
}

console.log("a story's requires.where (the first that can play, by place)");
{
  const CC = require(path.join(ROOT, "web/js/check-core.js"));
  const places = require(path.join(ROOT, "vendor/ostimvn-core/spec/places.json")).places;
  ok(JSON.stringify(CC.WHERE_PLACES) === JSON.stringify(Object.keys(places)) &&
    JSON.stringify(Object.keys(QC.PLACES)) === JSON.stringify(Object.keys(places)) &&
    Object.entries(places).every(([k, p]) => JSON.stringify(QC.PLACES[k]) === JSON.stringify([p.keyword, p.words])),
  "check-core and quest-core know the kinds of place of spec/places.json, with its keywords");
  // the DLL's own table is compared with spec/places.json in core (tools/test-watch.js); here: every keyword has the
  // one form that table and the exported plugin's LocationHasKeyword both take (a Skyrim.esm form ID)
  ok(Object.values(places).every((p) => /^Skyrim\.esm\|[0-9A-F]{6}$/.test(p.keyword)), "every kind of place is a Skyrim.esm keyword (Skyrim.esm|XXXXXX)");
  const sc = {
    "w-inn": { title: "At the inn", pairing: "MF", requires: { where: { places: ["inn"], indoors: true } }, start: "a", beats: { a: { say: [{ who: "partner", text: "Here." }], end: true } } },
    "w-any": { title: "Anywhere", pairing: "MF", start: "a", beats: { a: { say: [{ who: "partner", text: "Here." }], end: true } } },
  };
  const m = { plugin: "OSVQ_W.esp", npcs: { lydia: { id: "Skyrim.esm|0A2C8E", name: "Lydia", female: true } },
    quests: { w: { title: "W", stages: [{ stage: 10 }], starts: [{ id: "t", npc: "lydia", say: "Hm?", reply: "Hm.", stories: ["w-inn", "w-any"], when: { stage: 10 }, onEnd: {} }] } } };
  ok(QC.check(m, { scripts: sc }).errors === 0, "a start whose first story needs an inn checks clean");
  let s = QC.initial(m, { playerSex: "M" });
  ok(QC.available(m, s, { scripts: sc })[0].version.story === "w-any", "outside: the second story plays");
  s.where = { place: "inn", indoors: true };
  ok(QC.available(m, s, { scripts: sc })[0].version.story === "w-inn", "inside an inn: the first plays");
  const bad = JSON.parse(JSON.stringify(sc["w-inn"])); bad.requires.where = { places: ["pub"], near: 3 };
  const r = CC.check({ "w-bad": bad }, {});
  ok(r.items.some((i) => /places is a list/.test(i.msg)) && r.items.some((i) => /unknown field 'near'/.test(i.msg)), "the checker catches a bad requires.where", r.items.map((i) => i.msg).join("\n"));
}

console.log("how quests play (hints)");
{
  // a slow romance done in a rush: three talk meetings back to back, affection nobody reads, an opening that names the
  // morning and her stall with no hour or place
  const st = (id, stage, next, extra) => Object.assign({ id, npc: "ysolda", say: "Hello.", reply: "Hi.", story: "hq-" + id, when: { stage }, onEnd: { stage: next } }, extra || {});
  const m = { plugin: "HintTest.esp", npcs: { ysolda: { id: "Skyrim.esm|013BAB", name: "Ysolda", female: true, unique: true } },
    quests: { q: { title: "Q", startsWithGame: true, stages: [{ stage: 10, journal: "a" }, { stage: 20, journal: "b" }, { stage: 30, journal: "c" }, { stage: 40, journal: "d", complete: true }],
      starts: [st("first", 10, 20, { onEnd: { stage: 20, affection: { ysolda: "+1" } } }), st("second", 20, 30), st("third", 30, 40)] } } };
  const story = (id, lines) => ({ ["hq-" + id]: { title: id, trigger: "quest", pairing: "MF", cast: { ysolda: { id: "Skyrim.esm|013BAB" } }, start: "a", beats: { a: { say: lines, end: true } } } });
  const sc = Object.assign(story("first", [{ who: "narrator", text: "A quiet morning at her stall." }]), story("second", [{ who: "ysolda", text: "Come find me tonight." }]), story("third", [{ who: "ysolda", text: "Good evening." }]));
  const hints = (mm) => QC.check(mm, { scripts: sc }).items.filter((i) => /affection, but no start checks it|one right after the other|the opening says/.test(i.msg));
  const h = hints(m), has = (re, start) => h.find((i) => re.test(i.msg) && (!start || i.start === start));
  ok(h.every((i) => i.level === "warn") && has(/Ysolda's affection, but no start checks it/, "first"), "quests: affection that no start reads is a hint", show(h));
  ok(has(/'first', 'second' and 'third' can play one right after the other/, "third") && !has(/one right after/, "second"), "quests: three meetings back to back is a hint (two are left alone)", show(h));
  ok(has(/the opening says "morning"/, "first") && has(/the opening says "her stall"/, "first") && has(/the opening says "Good evening"/, "third") && !has(/the opening says/, "second"), "quests: an opening that names a time or place the start doesn't check (narrator lines, greetings; not a later 'tonight')", show(h));
  const m2 = JSON.parse(JSON.stringify(m)), [a2, b2, c2] = m2.quests.q.starts;
  a2.when.hour = [6, 11]; a2.when.where = { places: ["store"] }; b2.when.flags = { "hq.days": ">=1" }; c2.when.affection = ">=1"; c2.when.hour = [18, 23];
  ok(!hints(m2).length, "quests: none of these hints once the starts check the hour, the place, the days and the affection", show(hints(m2)));
}

console.log("example packs");
// their plugins are built, not committed (tools/build-examples.js): the build is deterministic and the result loads
{
  const BE = require("./build-examples.js");
  for (const p of BE.questPacks()) {
    const m = p.mod, qm = p.quests;
    const sc = {};
    for (const f of fs.readdirSync(p.dir).filter((n) => n.endsWith(".json") && n !== "pack.json" && n !== "quests.json")) Object.assign(sc, JSON.parse(fs.readFileSync(path.join(p.dir, f), "utf8")));
    const c = QC.check(qm, { scripts: sc });
    ok(c.errors === 0, `examples/${m}: quests.json checks`, show(c.items));
    const meta = JSON.parse(fs.readFileSync(path.join(p.dir, "pack.json"), "utf8"));
    const one = BE.build(p), two = BE.build(p);
    ok(JSON.stringify(one.model) === JSON.stringify(QC.normalize(qm)), `examples/${m}: quests.json has its form ids (exported)`);
    ok(one.esp.equals(two.esp) && one.seq.equals(two.seq), `examples/${m}: ${qm.plugin} builds to the same bytes twice`);
    const parsed = Esp.parse(new Uint8Array(one.esp));
    const lint = errs(Esp.lint(parsed, { light: true }));
    ok(!parsed.errors.length && !lint.length && same(Esp.serialize(parsed), new Uint8Array(one.esp)),
      `examples/${m}: ${qm.plugin} loads (parses, passes the lint, serializes back)`, parsed.errors.concat(show(lint)).join("\n"));
    ok(meta.api >= 2, `examples/${m}: pack.json "api" is 2 or more (quests need OStim VN API 2)`);
  }
}

{
  const m = { quests: { journal: { stages: [{ stage: 10 }, { stage: 20 }, { stage: 30 }], starts: [
    { id: "story", on: "arrive", story: "demo-evening", when: { stage: 10 }, fids: { effect: "000804" } },
    { id: "later-story", on: "arrive", story: "demo-evening", fids: { effect: "000806" } },
    { id: "open-one", on: "arrive", onEnd: { stage: 20 }, fids: { effect: "000805" } },
    { id: "open-two", on: "arrive", when: { stage: 10 }, onEnd: { quests: { journal: 30 } }, fids: { effect: "000807" } },
    { id: "closed", on: "arrive", when: { stage: 20 }, onEnd: { stage: 30 } },
    { id: "wake", on: "wake", onEnd: { stage: 30 } },
    { id: "side-effect", on: "arrive", onEnd: { flags: { "demo.flag": 1 }, stage: 30 }, fids: { effect: "000808" } },
  ] } } };
  // This old pack's first winner is a stage change. A later story and another pack's legacy effect stay idle.
  m.quests.journal.starts[2].fids.effect = "000803";
  m.quests.other = { stages: [{ stage: 10 }, { stage: 20 }], starts: [
    { id: "other-journal", on: "arrive", onEnd: { stage: 20 }, fids: { effect: "010800" } },
  ] };
  const legacy = QC.eventStarts(m, QC.initial(m), "arrive");
  ok(!legacy.stages.length && legacy.next?.start === "open-one", "unchanged old packs retain the first passing stage-only winner");
  m.quests.journal.starts[2].parallelStages = true;
  m.quests.journal.starts[3].parallelStages = true;
  const batch = QC.eventStarts(m, QC.initial(m), "arrive");
  ok(same(batch.stages.map((s) => s.start), ["open-one", "open-two"]) && batch.next?.start === "story",
    "an arrival dispatches all stage-only starts with the original conditions and one other start");
  const wake = QC.eventStarts(m, QC.initial(m), "wake");
  ok(!wake.stages.length && wake.next?.start === "wake", "a legacy stage-only event needs no story");
  m.quests.journal.starts.push(
    { id: "external", on: "wake", parallelStages: true, onEnd: { quests: { "Other.esp|00A001": 30 } } },
    { id: "follow-up", on: "hour", at: 6, when: { quests: { "other.esp|00a001": 30 } }, onEnd: { stage: 30 } },
  );
  const initial = QC.initial(m);
  ok(!QC.eventStarts(m, initial, "hour", 6).next, "the external quest stage gates a later event");
  const first = QC.eventStarts(m, initial, "wake").stages[0];
  const nextState = QC.talk(m, initial, first.quest, first.start, "end");
  ok(QC.eventStarts(m, nextState, "hour", 6).next?.start === "follow-up", "a second event sees the updated external quest stage, including another ID spelling");
}

{
  const m = { nextFormId: "000810", quests: { journal: { stages: [{ stage: 10 }], starts: [
    { id: "old", on: "arrive", onEnd: { stage: 10 }, fids: { effect: "000805" } },
    { id: "new", on: "arrive", onEnd: { stage: 10 } },
    { id: "batch", on: "arrive", parallelStages: true, onEnd: { stage: 10 } },
  ] } } };
  const state = QC.initial(m), exported = QC.assignIds(m).model;
  const before = QC.eventStarts(m, state, "arrive"), after = QC.eventStarts(exported, state, "arrive");
  ok(before.next?.start === "old" && after.next?.start === before.next.start && !m.quests.journal.starts[1].fids,
    "an appended start has the same priority before and after export without mutating the draft");
  state.where = { fighting: true };
  const combat = QC.eventStarts(m, state, "arrive");
  ok(!combat.next && !combat.stages.length && QC.available(m, state).every((a) => !a.shown),
    "combat blocks the default winner and opted-in stage effects in both event and individual-start previews");
}

{
  const m = {
    plugin: "Meeting.esp",
    npcs: { lydia: { id: "Skyrim.esm|0A2C8E" } },
    quests: { visit: {
      stages: [{ stage: 10 }, { stage: 20 }, { stage: 30, complete: true }],
      starts: [
        { id: "plan", npc: "lydia", say: "Can we meet?", reply: "Tomorrow.", when: { stage: 10 }, onEnd: { stage: 20 } },
        { id: "meet", npc: "lydia", say: "Hello.", reply: "Welcome.", story: "noon", when: { stage: 20, hour: [12, 13], where: { indoors: false } },
          meeting: { after: "plan", only: true }, onEnd: { stage: 30 } },
      ],
    } },
  };
  const built = Esp.build(m), [plan, meet] = built.model.quests.visit.starts;
  ok(plan.onEnd.globals[`Meeting.esp|${meet.fids.meetingFrom}`] === "days+1" &&
    plan.onEnd.globals[`Meeting.esp|${meet.fids.meetingUntil}`] === "days+2" &&
    built.records.filter((r) => r.type === "GLOB").length === 2 &&
    !built.masters.includes("Meeting.esp"), "meeting starts write two local day globals without creating a self master");
  const planned = QC.talk(m, QC.initial(m, { hour: 12 }), "visit", "plan", "end");
  const shown = (state) => QC.available(m, state).find((start) => start.start === "meet")?.shown;
  const tomorrow = QC.wait(planned, 24);
  const inside = { ...tomorrow, where: { indoors: true } };
  ok(!shown(planned) && shown(tomorrow) && !shown(inside) && !shown(QC.wait(planned, 48)),
    "an outdoor meeting opens after the delay and closes at the end of the meeting day");
}

{
  const m = {
    npcs: { lydia: { name: "Lydia" } },
    quests: { errands: { title: "Village errands" } },
  };
  const st = { npc: "lydia", when: { stage: [">=10", "<30"], hour: [20, 4], follower: true,
    where: { places: ["inn", "Skyrim.esm|123456"], indoors: false, near: 600 },
    quests: { errands: ">=20" }, globals: { "Example.esp|123456": 1 }, flags: { trust: ">=2" } } };
  const story = { requires: { hour: [22, 5], follower: ["guide"], nearby: { scout: 600 }, rank: { guide: ">=1" }, furniture: "chair" } };
  const before = JSON.stringify([m, st, story]);
  const start = QC.startConditions(m, st, (_, kind) => kind + " Example", (p) => p === "inn" ? "An inn" : "Riverwood").join("; ");
  for (const label of ["Quest stage at least 10 and before 30", "20:00–04:00", "Lydia follows the player", "An inn or Riverwood",
    "outdoors", "600", "Village errands stage at least 20", "Global Example 1", "Flag trust at least 2"]) {
    ok(start.toLowerCase().includes(label.toLowerCase()), "start summary names " + label);
  }
  const gates = QC.storyConditions(story, (role) => ({ guide: "Lydia", scout: "Gerdur" })[role]).join("; ");
  for (const label of ["22:00–05:00", "Lydia follows the player", "Gerdur within 600 units of the player", "Lydia’s relationship rank", "chair nearby"]) {
    ok(gates.includes(label), "story summary names " + label);
  }
  ok(JSON.stringify([m, st, story]) === before, "reading condition summaries preserves authored JSON");
}

{
  const dir = "examples/lydia-summon-watch/OStimVN/scripts/osvex-lydia-summon";
  const m = QC.normalize(require("../" + dir + "/quests.json"));
  const scripts = require("../" + dir + "/watch.json");
  const quest = "lantern", start = "summon-and-watch", st = m.quests[quest].starts[0];
  const base = st.summon.base;
  const scenes = { OCrAtronachFlameIdleFX: { actors: [{ type: "atronachflame" }, { type: "npc", intendedSex: "F" }] } };
  const ctx = { scripts, scenes, npcOf: (id) => id === base ? { name: "Flame atronach", type: "atronachflame", female: true } : null };
  const nearbyWarning = (model) => QC.check(model, ctx).items.find((item) => item.msg.includes("also needs Flame atronach"));
  ok(!nearbyWarning(m), "the actor summoned by the start does not need a nearby condition");
  const event = QC.normalize(m);
  event.quests[quest].starts[0] = { id: start, on: "arrive", story: st.story, summon: { ...st.summon, at: "player" } };
  const eventCheck = (watch) => QC.check(event, { ...ctx, scripts: { ...scripts, [st.story]: { ...scripts[st.story], watch } } });
  ok(eventCheck(true).errors === 0 && eventCheck(false).items.some((item) => item.level === "error" && item.msg.includes("the start has no actor")),
    "a summoned watch cast can start without a quest speaker while a regular paired story still needs one");
  const withoutSummon = QC.normalize(m);
  delete withoutSummon.quests[quest].starts[0].summon;
  ok(nearbyWarning(withoutSummon)?.scriptId === st.story, "the nearby warning identifies the story when the start does not summon the actor");
  st.onEnd = { summon: { base, as: "common", fx: "none" } };
  st.endings = { end: { summon: [{ base, as: "branch" }, { base, as: "second", at: "branch", dismiss: "never" }] } };
  const assigned = QC.assignIds(QC.normalize(JSON.parse(JSON.stringify(m)))).model.quests[quest].starts[0];
  ok(["summon", "onEnd", "endings"].every((k) => JSON.stringify(assigned[k]) === JSON.stringify(st[k])),
    "start, common and beat summons round-trip through normalization and plugin record allocation");
  const fresh = QC.initial(m, { followers: { lydia: true } });
  const line = QC.available(m, fresh, ctx).find((x) => x.start === start);
  const choice = line.choices[0];
  ok(choice?.actors.length === 2 && choice.actors[choice.roles.flame].id === base &&
    !choice.actors.some((a) => a.player), "a summoned actor fills the watch cast without seating the player");
  const done = QC.talk(m, fresh, quest, start, "end", undefined, "end", undefined, ctx, choice?.actors);
  ok(Object.keys(done.summons || {}).join(",") === "branch,second", "the beat summons replace common summons and the start summon leaves");
  st.endings.end = { summon: { base, as: "branch" } };
  const single = QC.talk(m, fresh, quest, start, "end", undefined, "end", undefined, ctx, choice?.actors);
  ok(single.summons.branch.dismiss === "end", "a beat's summon replaces all common summon fields");
  ok(QC.check(m, { ...ctx, missingNpc: () => true }).items.some((x) => x.level === "error" && x.msg.includes("not an actor base")),
    "resolved non-actor or missing summon base gets a plain-language error");
  const noSceneWarning = (sceneMap) => QC.check(m, { ...ctx, scenes: sceneMap }).items.some((x) => x.msg.includes("No scene fits flame atronach"));
  ok(!noSceneWarning({}) && QC.available(m, fresh, { ...ctx, scenes: {} }).find((x) => x.start === start).version.id === st.story,
    "an empty scene map leaves summon playback and scene warnings unverified");
  ok(noSceneWarning({ unrelated: { actors: [{ intendedSex: "female" }] } }), "a loaded index without a compatible scene is reported");
  const human = { ...scripts[st.story], watch: false, pairing: "MF", cast: { lydia: { id: m.npcs.lydia.id } }, setup: {} };
  ok(QC.check(m, { ...ctx, scenes: undefined, scripts: { [st.story]: human } }).items.some((x) => x.msg.includes("no version for a female player")),
    "a summon start still warns if only a male player can use its story");
  const followup = { ...st, id: "followup", summon: undefined, onEnd: {}, endings: {} };
  const nextQuest = "trail";
  m.quests[nextQuest] = { ...m.quests[quest], fids: {}, starts: [followup] };
  st.endings.end.summon.as = "flame";
  const parked = QC.talk(m, QC.initial(m, { followers: { lydia: true } }), quest, start,
    "end", undefined, "end", undefined, ctx, choice.actors);
  const later = (state, questKey, sc) => QC.available(m, state, { ...ctx, scripts: sc }).find((x) => x.quest === questKey && x.start === "followup");
  const acrossQuests = later(parked, nextQuest, scripts);
  ok(acrossQuests.shown && acrossQuests.version.id === st.story, "a later quest in the same pack can claim a summon by its cast role");
  const after = QC.talk(m, parked, nextQuest, "followup", "end", undefined, "end", undefined, ctx, acrossQuests.choices[0]?.actors);
  ok(!after.summons.flame, "the parked summon is dismissed after the other quest uses it");
  m.quests[quest].starts.push(followup);
  const watch = scripts[st.story];
  const renamed = { ...watch, cast: { lydia: watch.cast.lydia, creature: {} }, setup: { ...watch.setup, positions: ["creature", "lydia"] } };
  ok(!later(parked, quest, { [st.story]: renamed }).version.id, "a parked summon cannot fill a differently named role");
  st.summon.at = "missing";
  ok(QC.check(m, ctx).items.some((x) => x.level === "error" && x.msg.includes("missing is unavailable")),
    "an unavailable summon anchor is rejected");
}

extendTests().catch((e) => ok(false, "extending another mod: " + e.stack)).then(() => {
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
