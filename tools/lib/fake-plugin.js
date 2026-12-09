/* A made-up plugin for tests and the mock game (tools/studio-mock.js): "Mock Romance.esp", a small romance mod with
   a quest (stages with journal text, an objective), a character, a global (a cooldown), two factions and a dialogue
   topic said to that character at a stage. Everything here is invented; no game file is read. Built with js/esp.js's
   writer (Esp.serialize of records made here), so "Extend a mod" can be tried and tested without Skyrim.
   Its quest's stage 50 runs a script fragment (VMAD) whose made-up scripts start an OStim scene: fakeScripts() gives
   them as compiled .pex bytes (js/pex-read.js; "Their scene or yours" in docs/extend-a-mod.md).
   fakePlugin() -> Uint8Array; fakeScripts() -> { name: Uint8Array }; FAKE: the form ids, "<plugin>|<6 hex>" */
"use strict";
const path = require("path");
const Esp = require(path.join(__dirname, "..", "..", "web", "js", "esp.js"));

const NAME = "Mock Romance.esp";
const FAKE = {
  plugin: NAME,
  quest: `${NAME}|000D62`,
  npc: `${NAME}|000D63`,
  global: `${NAME}|000D64`,
  lover: `${NAME}|000D65`,
  rival: `${NAME}|000D66`,
  topic: `${NAME}|000D67`,
};

const enc = (s) => Uint8Array.from(Esp.encode(s).concat([0]));
const u16 = (n) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b; };
const f32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, n, true); return b; };
const cat = (...p) => { const n = p.reduce((a, x) => a + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const sub = (type, data) => ({ type, data });
const rec = (type, fid, subs) => ({ kind: "record", type, flags: 0, fid, vc: 0, version: 44, unknown: 0, subs });
const grp = (label, children, gtype) => ({ kind: "group", gtype: gtype || 0, label, stamp: 0, unknown: 0, children });
// a CTDA: comparison, value, function, first parameter (run on the subject)
const ctda = (op, value, fn, p1) => sub("CTDA", cat(Uint8Array.of(op, 0, 0, 0), f32(value), u16(fn), u16(0), u32(p1), u32(0), u32(0), u32(0), Uint8Array.from([0xff, 0xff, 0xff, 0xff])));

const wz = (t) => cat(u16(Esp.encode(t).length), Uint8Array.from(Esp.encode(t)));
/** the quest's VMAD: no scripts of its own, one fragment file, stage 50 -> MockRomanceQuestFragments.Fragment_2 */
function vmad() {
  return cat(u16(5), u16(2), u16(0), Uint8Array.of(2), u16(1), wz("MockRomanceQuestFragments"),
    u16(50), u16(0), u32(0), Uint8Array.of(1), wz("MockRomanceQuestFragments"), wz("Fragment_2"));
}

/** two compiled scripts (Skyrim .pex, big-endian): the stage's fragment calls MockRomanceUtil.LoveScene on a local of
    that type, which calls OThread.QuickStart with a sequence tag */
function fakeScripts() {
  const be16 = (n) => Uint8Array.of((n >> 8) & 255, n & 255);
  const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  const ws = (t) => cat(be16(t.length), Uint8Array.from(Array.from(t, (c) => c.charCodeAt(0))));
  const pex = (name, parent, fns) => {
    const strs = [];
    const S = (t) => { let i = strs.indexOf(t); if (i < 0) { i = strs.length; strs.push(t); } return be16(i); };
    const ident = (t) => cat(Uint8Array.of(1), S(t)), str = (t) => cat(Uint8Array.of(2), S(t)), int = (n) => cat(Uint8Array.of(3), be32(n));
    const body = fns.map((f) => {
      const ins = f.calls.map((c) => c.cls
        ? cat(Uint8Array.of(25), ident(c.cls), ident(c.name), ident("::NoneVar"), int(c.args.length), ...c.args.map(str))
        : cat(Uint8Array.of(23), ident(c.name), ident(c.obj), ident("::NoneVar"), int(0)));
      return cat(S(f.name), S("None"), S(""), be32(0), Uint8Array.of(0), be16(0), be16(f.locals.length), ...f.locals.map(([a, t]) => cat(S(a), S(t))), be16(ins.length), ...ins);
    });
    const obj = cat(S(parent), S(""), be32(0), S(""), be16(0), be16(0), be16(1), S(""), be16(fns.length), ...body);
    const objs = cat(be16(1), S(name), be32(obj.length + 4), obj);
    return cat(be32(0xfa57c0de), Uint8Array.of(3, 2), be16(1), new Uint8Array(8), ws(name + ".psc"), ws("tests"), ws("tests"),
      be16(strs.length), ...strs.map(ws), Uint8Array.of(0), be16(0), objs);
  };
  return {
    MockRomanceQuestFragments: pex("MockRomanceQuestFragments", "Quest", [
      { name: "Fragment_1", locals: [], calls: [] },
      { name: "Fragment_2", locals: [["kmyQuest", "MockRomanceUtil"]], calls: [{ name: "LoveScene", obj: "kmyQuest" }] }]),
    MockRomanceUtil: pex("MockRomanceUtil", "Quest", [
      { name: "LoveScene", locals: [], calls: [{ cls: "OThread", name: "QuickStart", args: ["mock_mira_river_regular"] }] }]),
  };
}

function fakePlugin() {
  const own = 1 << 24;   // one master (Skyrim.esm): this plugin's forms have index 1
  const id = (k) => own | parseInt(FAKE[k].split("|")[1], 16);
  const quest = rec("QUST", id("quest"), [
    sub("EDID", enc("MockRomanceQuest")), sub("VMAD", vmad()), sub("FULL", enc("A Mock Courtship")),
    sub("DNAM", cat(u16(0), Uint8Array.of(50, 0xff), u32(0), u32(8))), sub("NEXT", new Uint8Array(0)),
    sub("INDX", cat(u16(10), Uint8Array.of(2, 0))), sub("QSDT", Uint8Array.of(0)), sub("CNAM", enc("I met Mira, a bard with a sharp tongue.")),
    sub("INDX", cat(u16(30), Uint8Array.of(0, 0))), sub("QSDT", Uint8Array.of(0)), sub("CNAM", enc("Mira agreed to a walk by the river.")),
    sub("INDX", cat(u16(50), Uint8Array.of(0, 0))), sub("QSDT", Uint8Array.of(1)), sub("CNAM", enc("Mira and I are lovers now.")),
    sub("QOBJ", u16(10)), sub("FNAM", u32(0)), sub("NNAM", enc("Talk to Mira")),
    sub("ANAM", u32(0)),
  ]);
  const npc = rec("NPC_", id("npc"), [sub("EDID", enc("MockMira")), sub("ACBS", cat(u32(1), new Uint8Array(20))), sub("FULL", enc("Mira"))]);
  const glob = rec("GLOB", id("global"), [sub("EDID", enc("MockMiraCooldown")), sub("FNAM", Uint8Array.of(0x66)), sub("FLTV", f32(0))]);
  const lover = rec("FACT", id("lover"), [sub("EDID", enc("MockLoverFaction")), sub("FULL", enc("Mock Lovers"))]);
  const rival = rec("FACT", id("rival"), [sub("EDID", enc("MockRivalFaction")), sub("FULL", enc("Mock Rivals"))]);
  const dial = rec("DIAL", id("topic"), [sub("EDID", enc("MockMiraWalkTopic")), sub("FULL", enc("Shall we walk by the river?")), sub("PNAM", f32(50)), sub("BNAM", u32(0)), sub("QNAM", u32(id("quest"))),
    sub("DATA", Uint8Array.of(0, 0, 0, 0)), sub("SNAM", Uint8Array.from([0x43, 0x55, 0x53, 0x54])), sub("TIFC", u32(1))]);
  // the topic's line: said to Mira (GetIsID == 1) while the quest is at stage 30 or later (GetStage >= 30)
  const info = rec("INFO", own | 0xd68, [sub("ENAM", u32(0)), sub("CNAM", Uint8Array.of(0)), sub("TRDT", new Uint8Array(24)), sub("NAM1", enc("Gladly.")), sub("NAM2", enc("")), sub("NAM3", enc("")),
    ctda(0x00, 1, 72, id("npc")), ctda(0x60, 30, 58, id("quest"))]);
  const place = rec("LCTN", 0xd69, [sub("EDID", enc("MockRiverBank")), sub("FULL", enc("Mock River Bank"))]);
  const top = [grp("GLOB", [glob]), grp("FACT", [lover, rival]), grp("NPC_", [npc]), grp("LCTN", [place]), grp("DIAL", [dial, grp(id("topic"), [info], 7)]), grp("QUST", [quest])];
  let n = 0;
  const walk = (c) => { n++; if (c.kind === "group") c.children.forEach(walk); };
  top.forEach(walk);
  const tes4 = rec("TES4", 0, [sub("HEDR", cat(f32(1.71), u32(n), u32(0xd69))), sub("CNAM", enc("OStim VN tests")), sub("MAST", enc("Skyrim.esm")), sub("DATA", new Uint8Array(8))]);
  return Esp.serialize({ tes4, top });
}

module.exports = { fakePlugin, fakeScripts, FAKE, NAME };
