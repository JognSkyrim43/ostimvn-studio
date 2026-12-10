#!/usr/bin/env node
// Every example is a test (docs/archive/2026-12-04-examples-plan.md). Runs on any machine, no game:
//   - each example has a README.md and a TEST.md (the in-game steps), and a pack.json the home page can show:
//     category, summary, order, and a "requires" list (name, link, detect) that the README names too;
//   - each pack's stories pass the checker (the Studio MCP's check tool);
//   - each quest example is walked through the Studio's quest preview (preview_quest, the same simulation as Play
//     mode's) and the versions that play and the end effects are asserted, among them Farkas's transform changing
//     which version of the next story plays, and Ember's menu start;
//   - the exported plugins carry the spells (lesser powers) and the conditions of "anyone of a kind";
//   - Lydia: a night at the inn walks its event starts (arriving at an inn, waking up) with the place set, and its
//     plugin carries them as hidden effects with place conditions;
//   - the requirement words are the same everywhere ("Needs OCreatures (not detected)").
// Usage: node tools/test-examples.js
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const { callTool } = require("./studio-mcp/server.js");
const Esp = require(path.join(ROOT, "web/js/esp.js"));
const Req = require(path.join(ROOT, "web/js/requirements.js"));

let passed = 0, failed = 0;
function ok(cond, what, detail) {
  if (cond) { passed++; console.log("  ok   " + what); }
  else { failed++; console.log("  FAIL " + what + (detail ? "\n       " + String(detail).split("\n").join("\n       ") : "")); }
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const json = (f) => JSON.parse(read(f));
async function tool(name, args) {
  const r = await callTool(name, args);
  const t = r.content.map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${t}`);
  return JSON.parse(t);
}

const CATEGORIES = ["Showcase", "Tutorials", "Recipes", "Examples", "For modders"];
// the set of docs/archive/2026-12-04-examples-plan.md, by folder
const SET = ["tutorial-first-story", "jenassa-showcase", "farkas-blood-of-the-wolf", "ember-flame-atronach", "lydia-summon-watch", "lydia-chapters", "lydia-aela-campfire",
  "lydia-inn-night", "amorous-adventures-extension", "evening-chain",
  "custom-follower", "open-animations-walk", "recipe-two-person", "recipe-versions", "recipe-branching", "recipe-flags", "recipe-translation", "recipe-quest-start"];
const OCR_WORDS = "Requires OCreatures";

function packsOf(ex) {
  const d = path.join(ROOT, "examples", ex, "OStimVN", "scripts");
  return fs.existsSync(d) ? fs.readdirSync(d).map((p) => `examples/${ex}/OStimVN/scripts/${p}`) : [];
}
/** a preview walk: the step after each talk */
async function walk(pack, opts, talks) {
  const r = await tool("preview_quest", Object.assign({ pack, talk: talks }, opts));
  return r.steps;
}
const line = (step, start) => step.lines.find((l) => l.start === start);

(async () => {
  console.log("the set");
  const have = fs.readdirSync(path.join(ROOT, "examples")).filter((x) => fs.statSync(path.join(ROOT, "examples", x)).isDirectory()).sort();
  ok(JSON.stringify(have) === JSON.stringify(SET.slice().sort()), "examples/ is exactly the plan's set", have.join(", "));

  console.log("files and pack.json");
  for (const ex of SET) {
    ok(fs.existsSync(path.join(ROOT, "examples", ex, "README.md")), `${ex}: README.md`);
    ok(fs.existsSync(path.join(ROOT, "examples", ex, "TEST.md")), `${ex}: TEST.md`);
    const packs = packsOf(ex);
    ok(packs.length === 1, `${ex}: one story pack`, packs.join(", "));
    if (!packs.length) continue;
    const meta = json(packs[0] + "/pack.json");
    ok(CATEGORIES.includes(meta.category) && typeof meta.summary === "string" && meta.summary && Number.isInteger(meta.order), `${ex}: category, summary, order`, JSON.stringify(meta));
    ok(Array.isArray(meta.requires) && meta.requires.every((r) => r && r.name && (r.link === null || /^https:\/\//.test(r.link)) && r.detect && (r.detect.plugin || r.detect.type || r.detect.scene)),
      `${ex}: requires is a list of { name, link, detect }`, JSON.stringify(meta.requires));
    const readme = fs.existsSync(path.join(ROOT, "examples", ex, "README.md")) ? read(`examples/${ex}/README.md`) : "";
    for (const r of meta.requires || []) ok(readme.includes(r.name), `${ex}: the README names ${r.name}`);
    const creature = (meta.requires || []).some((r) => r.name === Req.OCREATURES);
    if (creature) {
      ok(meta.summary.includes(OCR_WORDS), `${ex}: the summary says "${OCR_WORDS}"`);
      ok(readme.includes(OCR_WORDS) && read(`examples/${ex}/TEST.md`).includes(OCR_WORDS), `${ex}: README and TEST.md say "${OCR_WORDS}"`);
    }
    const chk = await tool("check", { pack: packs[0] });
    ok(chk.errors === 0, `${ex}: the stories check clean`, JSON.stringify(chk.items.filter((i) => i.level === "error")));
  }

  console.log("requirements: the same words everywhere");
  const ocr = { name: "OCreatures", detect: { plugin: "OCreatures.esp", type: "atronachflame", scene: "OCr" } };
  ok(Req.label({ scenes: { OStim2PStandingApartMF: { actors: [{}, {}] } } }, ocr) === "Needs OCreatures (not detected)", "a scan without creature scenes: Needs OCreatures (not detected)");
  ok(Req.label({ scenes: { OCrAtronachFlameIdleMX: { actors: [{ type: "npc" }, { type: "AtronachFlame" }] } } }, ocr) === "Needs OCreatures (installed)", "with OCreatures' scenes: installed");
  ok(Req.label({}, ocr) === "Needs OCreatures", "no scan: no claim either way");
  ok(Req.creatureNote({ scenes: { OStim2PStandingApartMF: { actors: [{}, {}] } } }, "werewolf") === "OCreatures not detected: creature stories won't play", "a creature actor without the creature type: OCreatures not detected: creature stories won't play");
  const emberMeta = json(packsOf("ember-flame-atronach")[0] + "/pack.json");
  const warn = Req.sceneWarnings(json(packsOf("ember-flame-atronach")[0] + "/ember.json"), emberMeta,
    { scenes: { OStim1PStandingF: { actors: [{}] }, OStim1PStandingM: { actors: [{}] } } });
  ok(warn.length && warn.every((w) => w.level === "warn" && /unavailable animations from OCreatures/.test(w.msg)), "the checker names the unavailable animation pack", JSON.stringify(warn));
  const partial = Req.sceneWarnings({ t: { beats: { a: { scene: "custom_scene", fallback: "BASE" }, b: { scene: "Custom_other" } } } },
    { requires: [{ name: "Custom Pack", detect: { scene: "Custom_" } }] }, { scenes: { Custom_installed: {}, base: {} } });
  ok(partial.length === 1 && partial[0].scriptId === "t" && /Custom Pack/.test(partial[0].msg)
    && /'BASE'/.test(partial[0].msg) && /keeps the current scene/.test(partial[0].msg),
  "the checker groups missing scenes by story, even when another scene from the pack is installed", JSON.stringify(partial));

  console.log("Ember: a flame atronach");
  const ember = packsOf("ember-flame-atronach")[0];
  let s = await walk(ember, { player_sex: "M" }, [{ quest: "warm-hands", start: "warm-ember", choose: "ember-warm" }]);
  const pm = line(s[0], "warm-ember");
  ok(pm.how === "spell" && pm.spell === "Warm your hands" && pm.shown, "Warm your hands is a spell, cast at Ember at stage 10", JSON.stringify(pm));
  ok(JSON.stringify(pm.menu) === JSON.stringify(["Warm hands (ember-warm)", "Watching the sparks (ember-sparks-m)"]), "a man gets the menu: warm hands, the sparks (his version)", JSON.stringify(pm.menu));
  ok(s[1].plays === "ember-warm" && s[1].log.includes("the player picks 'ember-warm' from the menu"), "picking warm hands plays it", JSON.stringify(s[1]));
  ok(s[1].log.includes("flag ember.warmed = 1") && s[1].journal[0].stage === 20 && s[1].journal[0].completed, "then stage 20, the quest completes, ember.warmed = 1", JSON.stringify(s[1].log));
  s = await walk(ember, { player_sex: "F" }, [{ quest: "warm-hands", start: "warm-ember" }, { quest: "warm-hands", start: "greet-atronach" }]);
  ok(!line(s[0], "warm-ember").menu && line(s[0], "warm-ember").plays === "ember-sparks", "a woman: only the sparks fit, so it plays without a menu", JSON.stringify(line(s[0], "warm-ember")));
  ok(line(s[0], "greet-atronach").how === "spell" && line(s[0], "greet-atronach").spell === "Greet an atronach" && line(s[0], "greet-atronach").actor === "Any flame atronach", "Greet an atronach works on any flame atronach (anyone of a kind)");
  ok(s[2].plays === "fire-alone" && s[2].log.includes("flag ember.others = 1"), "a woman and an atronach: no story for them, so the player alone, ember.others = 1", JSON.stringify(s[2]));
  const mp = Esp.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, "examples/ember-flame-atronach/OSVEx_Ember.esp"))));
  const spells = mp.records.filter((r) => r.type === "SPEL");
  ok(spells.length === 2 && Esp.describe(mp).filter((x) => x.type === "SPEL").map((x) => x.name).join("|") === "Warm your hands|Greet an atronach", "the plugin has two spells: Warm your hands, Greet an atronach");
  ok(spells.every((r) => r.subs.find((x) => x.type === "SPIT").data[8] === 3), "both are lesser powers (SPIT type 3)");
  const anyC = spells[1].subs.filter((x) => x.type === "CTDA").map((x) => Esp.ctda(x.data));
  const races = anyC.filter((c) => c.fn === "GetIsRace");
  ok(races.length === 1 && races[0].p1 === 0x0131f5 && !races[0].or, "any flame atronach: the one race, no dangling OR", anyC.map((c) => c.fn).join(" "));
  ok(anyC.some((c) => c.fn === "GetIsID" && c.p1 === 0x0204c0 && c.value === 0) && anyC.some((c) => c.fn === "GetPlayerTeammate" && c.value === 0), "not Ember (it has its own power), not a follower");
  ok(JSON.stringify(mp.tes4.header.masters) === JSON.stringify(["Skyrim.esm"]), "masters: Skyrim only (no hard OCreatures master)", mp.tes4.header.masters.join(", "));
  ok(!Esp.lint(mp, { light: true }).length, "the plugin lints clean");

  console.log("An evening in three stories (then)");
  const eve = packsOf("evening-chain")[0], evs = json(eve + "/evening.json");
  ok(evs["evening-chain"].beats.sit.then.story === "evening-chain-chair" && evs["evening-chain"].beats.sit.then.furniture === "chair" && evs["evening-chain"].beats.sit.then.fallback === "evening-chain-stay",
    "the talk's end leads to the chair story, with a standing fallback");
  ok(evs["evening-chain-chair"].beats.bed.then.story === "evening-chain-bed" && evs["evening-chain-bed"].setup.furniture.type === "bed" && !!evs["evening-chain-bed"].beats.sit.undress,
    "the chair story leads to the bed story, which takes clothes off on a beat");
  // clothes (docs/reference.md section 9c): no story turns OStim's undressing off, the beats name who and what
  const Clothes = require("../vendor/ostimvn-core/overlay/js/clothes.js");
  ok(Object.values(evs).every((x) => !x.setup || x.setup.undress == null), "no setup.undress: OStim's own settings, so a beat's undress works");
  ok(evs["evening-chain"].beats.gloves.scene === "OStim2PUndressGloves1MF" && evs["evening-chain"].beats.close.choices[0].next === "gloves", "an animated undressing scene as a beat's scene (she takes her gloves off)");
  const actors = [{ formId: 20, player: true }, { formId: 0x1234 }];
  const talk = Clothes.ops(evs["evening-chain-chair"].beats.talk, actors, (w) => w);
  ok(talk.length === 1 && talk[0].formId === 0x1234 && !talk[0].dress && talk[0].mask === 0x80, "the chair: the partner's boots come off (slot 37)", JSON.stringify(talk));
  const stay = Clothes.ops(evs["evening-chain-chair"].beats.stay, actors, (w) => w);
  ok(stay.length === 1 && stay[0].dress && stay[0].mask === 0x80, "no bed: her boots go back on", JSON.stringify(stay));
  const sit = Clothes.ops(evs["evening-chain-bed"].beats.sit, actors, (w) => w), lie = Clothes.ops(evs["evening-chain-bed"].beats.lie, actors, (w) => w);
  ok(sit.length === 2 && sit.every((x) => x.mask === (Clothes.PARTS.hands | Clothes.PARTS.feet)) && lie.length === 0,
    "the bed: both take off gloves and boots, nothing more", JSON.stringify(sit.concat(lie)));
  ok(Clothes.parse({ lydia: ["top", 52] }).entries[0].mask === (Clothes.partMask("top") | (1 << 22)) && Clothes.parse(["shirt"]).errors.length === 1 && Clothes.parse({}).errors.length === 1,
    "parts and slot numbers parse; an unknown part or nobody is an error");
  ok((Clothes.partMask("top") & Clothes.PARTS.head) === Clothes.PARTS.head && (Clothes.partMask("top") & (1 << 13)) && !(Clothes.PARTS.top & Clothes.PARTS.head) && Clothes.partMask(32) === 4, "top also takes the head slots (30, 31, 42, 43); a slot number stays just that slot");
  const roleOps = Clothes.ops({ dress: "all", undress: { lydia: ["head"] } }, actors, (w) => (w === "lydia" ? "partner" : w));
  {
    const CC = require("../web/js/check-core.js");
    const sc = { A: { actors: [{ intendedSex: "male" }, { intendedSex: "female" }] }, U: { actors: [{ intendedSex: "male" }, { intendedSex: "female" }], destination: "A" } };
    const story = (setup, first) => ({ t: { title: "T", pairing: "MF", setup, start: "a", beats: { a: { scene: first, say: [{ who: "player", text: "x" }], next: "b" },
      b: { scene: "U", undress: { partner: ["top"], nobody: "all" }, dress: ["shirt"], say: [{ who: "player", text: "y" }], end: true } } } });
    const msgs = (r) => r.items.map((i) => i.level + ": " + i.msg).join(" | ");
    const r1 = CC.check(story({ undress: false }, "A"), { scenes: sc, isBase: () => true }), m1 = msgs(r1);
    ok(!/is a transition/.test(m1) && /'nobody' is not player/.test(m1) && /'shirt' is not a part/.test(m1) && /blocks all undressing/.test(m1),
      "checker: a transition may be a later beat's scene; bad who / part are errors; setup.undress false warns", m1);
    const m2 = msgs(CC.check(story({}, "U"), { scenes: sc, isBase: () => true }));
    ok(/scene 'U' is a transition.*can't be the first scene/.test(m2) && !/blocks all undressing/.test(m2), "checker: not as the first scene", m2);
  }
  // faces, climax, excitement, objects, moans, onClimax (docs/reference.md section 9d)
  {
    const Act = require("../vendor/ostimvn-core/overlay/js/actions.js"), bed = evs["evening-chain-bed"], acts = (b) => Act.ops(b, actors, (w) => w).map((o) => o.act + (o.value != null ? ":" + o.value : "")).join(",");
    ok(acts(bed.beats.sit) === "equip:light" && Act.lineOps(bed.beats.sit.say[1], actors, (w) => w)[0].value === "kiss", "the bed: she wears a light, and her line plays a kiss face", acts(bed.beats.sit));
    ok(acts(bed.beats.lie) === "excitement:40,excitement:30,stall" && acts(bed.beats.slow) === "permit,expression:kiss", "the bed: excitement set, the player's climax held, then allowed with a kiss face", acts(bed.beats.lie) + " / " + acts(bed.beats.slow));
    ok(Act.climaxTarget(bed.onClimax, 20, actors, (w) => w) === "after" && acts(bed.beats.after) === "mute,unequip:light", "the bed: a climax goes to 'after', where she is quiet and the light comes off");
    const r = await tool("check", { pack: eve, story: "evening-chain-bed" });
    ok(r.errors === 0 && !r.items.some((i) => /never reached/.test(i.msg)), "the checker: 'after' is reached through onClimax", JSON.stringify(r.items));
  }
  ok(roleOps.length === 3 && roleOps[0].dress && roleOps[2].formId === 0x1234 && roleOps[2].mask === Clothes.PARTS.head, "a cast role finds its actor; dress runs before undress", JSON.stringify(roleOps));
  const wp = await tool("would_play", { pack: eve, story: "evening-chain", player_sex: "M", actors: [{ name: "Someone", sex: "F" }] });
  ok(wp.plays && wp.then && wp.then[0].plays && wp.then[0].fallback.plays, "a man and a woman: the talk plays, and so do the chair story and the fallback", JSON.stringify(wp.then));
  const wc = await tool("would_play", { pack: eve, story: "evening-chain-chair", player_sex: "M", actors: [{ name: "Someone", sex: "F" }] });
  ok(wc.then && wc.then[0].story === "evening-chain-bed" && wc.then[0].plays, "the chair story's then: the bed story plays", JSON.stringify(wc.then));

  console.log("Farkas: Blood of the Wolf");
  const farkas = packsOf("farkas-blood-of-the-wolf")[0];
  const DONE = { "Skyrim.esm|06E803": 200 }, BLOOD = { "Skyrim.esm|04B2D9:CompanionsHousekeepingScript.FarkasHasBeastBlood": true };
  const all = [{ quest: "blood", start: "meet" }, { quest: "blood", start: "show" }, { quest: "blood", start: "wolf" }];
  s = await walk(farkas, { player_sex: "F", hour: 22 }, []);
  ok(!line(s[0], "meet").shown && line(s[0], "meet").why_not.some((w) => /06E803/.test(w)), "before Proving Honor is done, Farkas has no line", JSON.stringify(line(s[0], "meet").why_not));
  s = await walk(farkas, { player_sex: "F", hour: 22, game: Object.assign({}, DONE, BLOOD) }, all);
  ok(s[1].plays === "farkas-meet" && s[2].plays === "farkas-show", "a woman: farkas-meet, then at night farkas-show");
  ok(s[2].log.some((l) => /Farkas turns into a werewolf/.test(l)) && line(s[2], "wolf").form === "werewolf", "at the end of farkas-show he turns into a werewolf", JSON.stringify(s[2].log));
  ok(line(s[2], "wolf").how === "spell" && line(s[2], "wolf").spell === "Call the wolf" && line(s[2], "wolf").plays === "farkas-wolf", "Call the wolf is a spell and now plays the werewolf version (farkas-wolf)", JSON.stringify(line(s[2], "wolf")));
  ok(!line(s[2], "show").shown, "the talk starts are for his human form only (a werewolf can't talk)");
  ok(s[3].log.some((l) => /Farkas turns back/.test(l)) && s[3].journal[0].completed, "after the werewolf story he turns back, and the quest completes", JSON.stringify(s[3].log));
  s = await walk(farkas, { player_sex: "F", hour: 22, game: DONE }, all);
  ok(s[2].log.some((l) => /Farkas doesn't turn: .*FarkasHasBeastBlood/.test(l)) && !s[2].lines.find((l) => l.start === "wolf").form, "without beast blood (cured) he doesn't turn", JSON.stringify(s[2].log));
  ok(s[3].plays === "farkas-wolf-human", "so the same start plays the human version (farkas-wolf-human): the transform picked the version", s[3].plays);
  s = await walk(farkas, { player_sex: "M", hour: 22, game: Object.assign({}, DONE, BLOOD) }, all);
  ok(s[1].plays === "farkas-meet-mm" && s[3].plays === "farkas-watch", "a man: the MM versions, and with the werewolf the solo fallback farkas-watch", `${s[1].plays} ${s[3].plays}`);
  s = await walk(farkas, { player_sex: "F", hour: 12, game: Object.assign({}, DONE, BLOOD) }, [all[0]]);
  ok(!line(s[1], "show").shown && line(s[1], "show").why_not.some((w) => /20:00|hour|time/i.test(w)), "stage 20 only at night", JSON.stringify(line(s[1], "show").why_not));
  const fq = json(farkas + "/quests.json").quests.blood.starts.find((x) => x.id === "show").onEnd.transform;
  ok(fq.back === true && fq.requires.quests["Skyrim.esm|06E803"] === ">=200" && fq.requires.property.name === "FarkasHasBeastBlood", "the transform turns back after the story and is gated on Proving Honor and his beast blood");
  const fp = Esp.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, "examples/farkas-blood-of-the-wolf/OSVEx_Farkas.esp"))));
  const dialC = fp.records.filter((r) => r.type === "INFO").flatMap((r) => r.subs.filter((x) => x.type === "CTDA").map((x) => Esp.ctda(x.data)));
  ok(dialC.some((c) => c.fn === "GetIsRace" && c.p1 === 0x0cdd84 && c.value === 0), "the talk lines carry \"not a werewolf\" (GetIsRace WerewolfBeastRace == 0)");
  ok(dialC.some((c) => c.fn === "GetStage" && c.p1 === 0x06e803 && c.value === 200), "and Proving Honor at stage 200 or more");
  ok(!Esp.lint(fp, { light: true }).length, "the plugin lints clean");

  console.log("Lydia: chapters");
  const lydia = packsOf("lydia-chapters")[0];
  s = await walk(lydia, { player_sex: "M", hour: 20, followers: ["Lydia"] }, [{ quest: "trust", start: "word" }, { quest: "trust", start: "evening" }, { quest: "trust", start: "rest" }]);
  ok(s[1].plays === "lydia-word" && s[2].plays === "lydia-evening" && s[3].plays === "lydia-rest", "three chapters in order", s.map((x) => x.plays).join(" "));
  ok(s[1].log.includes("flag lydia.talks = 1") && s[3].journal[0].completed, "chapter 1 sets lydia.talks; the last completes the quest");
  s = await walk(lydia, { player_sex: "F", hour: 12, followers: ["Lydia"] }, [{ quest: "trust", start: "word" }]);
  ok(s[1].plays === "lydia-word-ff" && !line(s[1], "evening").shown, "a woman: the FF version; the evening chapter waits for the evening", JSON.stringify(line(s[1], "evening")));
  const rest = json(lydia + "/chapters.json")["lydia-rest"];
  ok(rest.setup.furniture.type === "bed" && rest.setup.furniture.required, "the rest chapter needs a bed");
  const more = json(lydia + "/lydia-more.json");
  ok(Object.values(more).every((x) => x.trigger === "manual"), "the Play-button stories need no plugin (trigger manual)");

  console.log("Lydia and Aela: campfire");
  const fire = packsOf("lydia-aela-campfire")[0];
  s = await walk(fire, { player_sex: "M", hour: 21 }, [{ quest: "campfire", start: "fire" }]);
  ok(s[1].plays === "lydia-aela-campfire" && s[1].journal[0].completed, "an evening talk with Lydia plays the three-person story and completes the quest");
  // the line's hours: the quest's when.hour is what README.md and TEST.md say (18:00 to 04:00)
  const fireQ = json(fire + "/quests.json"), fireStart = fireQ.quests.campfire.starts.find((x) => x.id === "fire");
  ok(JSON.stringify(fireStart.when.hour) === "[18,4]" && /18:00 to 04:00/.test(read("examples/lydia-aela-campfire/TEST.md")) && /18:00-04:00/.test(read("examples/lydia-aela-campfire/README.md")),
    "the evening is 18:00 to 04:00 in quests.json, README.md and TEST.md");
  s = await walk(fire, { player_sex: "M", hour: 17 }, []);
  ok(!line(s[0], "fire").shown, "at 17:00 the line doesn't show");
  s = await walk(fire, { player_sex: "M", hour: 18 }, []);
  ok(line(s[0], "fire").shown, "at 18:00 it does");
  // once a day, and affection
  const C = (start) => ({ quest: "campfire", start });
  s = await walk(fire, { player_sex: "M", hour: 21 }, [C("fire"), C("again"), { wait: 12 }, { wait: 12 }, C("again"), { wait: 24 }, C("again"), C("close")]);
  ok(s[1].log.some((l) => /affection: 0 -> 1 \(notice: "Lydia liked that\."\)/.test(l)) && s[1].log.some((l) => /a friend now/.test(l)), "the first evening raises Lydia's affection to 1 (a notice) and makes her a friend");
  ok(line(s[1], "again").shown && !line(s[2], "again").shown, "\"Another night by the fire?\" shows, then rests after its story");
  ok(!line(s[3], "again").shown && line(s[4], "again").shown, "it is back after 24 hours, not after 12", JSON.stringify(line(s[3], "again")));
  ok(!line(s[4], "close").shown && line(s[6], "close").shown, "\"You seem happier these days.\" needs affection 3");
  ok(!line(s[8], "close").shown && s[8].log.some((l) => /only once/.test(l)), "and shows only once");
  const fireEsp = Esp.describe(Esp.parse(fs.readFileSync(path.join(ROOT, "examples/lydia-aela-campfire/OSVEx_Campfire.esp"))));
  const again = fireEsp.find((r) => r.type === "INFO" && /AgainTopic/.test(r.edid)), close = fireEsp.find((r) => r.type === "INFO" && /CloseTopic/.test(r.edid));
  ok(again && again.conditions.some((c) => /^GetGlobalValue\(\w+\) <= global 00000039$/.test(c)), "the plugin: the cooldown compares its global with GameDaysPassed", again && again.conditions.join("; "));
  ok(close && close.conditions.some((c) => /^GetFactionRank\(\w+\) >= 3$/.test(c)) && fireEsp.some((r) => r.type === "FACT" && /LydiaAffection/.test(r.edid)), "the plugin: Lydia's affection is a faction rank", close && close.conditions.join("; "));
  const trio = json(fire + "/campfire.json")["lydia-aela-campfire"];
  ok(trio.pairing === "MFF" && trio.requires.nearby.aela === 2000 && Object.values(trio.beats).some((b) => /^OA3PP_/.test(b.scene) && b.fallback), "three actors, Aela must be near, an animation-pack scene with a base fallback");

  console.log("Lydia: a night at the inn");
  const inn = packsOf("lydia-inn-night")[0];
  s = await walk(inn, { player_sex: "M", where: { place: "inn", indoors: true } }, [{ quest: "inn", start: "arrive" }, { quest: "inn", start: "drink" }, { quest: "inn", start: "morning" }]);
  ok(line(s[0], "arrive").shown && !line(s[0], "drink").shown, "stage 10 at an inn: the arrival happens; the drink line waits for stage 20");
  ok(s[1].plays === "osvex-inn-arrive" && s[2].plays === "osvex-inn-drink" && s[3].plays === "osvex-inn-morning" && s[3].journal[0].completed, "arrive, a drink, the morning: the quest completes", s.map((x) => x.plays).join(" "));
  s = await walk(inn, { player_sex: "M", where: { place: "town" } }, []);
  ok(!line(s[0], "arrive").shown && line(s[0], "arrive").why_not.some((w) => /inn/.test(w)), "arriving in a town: nothing", JSON.stringify(line(s[0], "arrive").why_not));
  s = await walk(inn, { player_sex: "M", where: { place: "inn", indoors: true, sneaking: true } }, []);
  ok(!line(s[0], "arrive").shown && line(s[0], "arrive").why_not.some((w) => /not sneaking/.test(w)), "sneaking in: no arrival");
  const ip = Esp.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, "examples/lydia-inn-night/OSVEx_InnNight.esp"))));
  const eff = ip.records.filter((r) => r.type === "MGEF");
  ok(eff.length === 2 && eff.every((r) => r.subs.some((x) => x.type === "CTDA" && Esp.ctda(x.data).fn === "LocationHasKeyword" && Esp.ctda(x.data).p1 === 0x01cb87)), "two event effects, each checks LocationHasKeyword LocTypeInn");
  ok(!Esp.lint(ip, { light: true }).length, "the plugin lints clean");

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack)); process.exit(1); });
