#!/usr/bin/env node
// Drives the osv-studio MCP server over stdio: initialize, tools/list, a story in a temp pack under out/ (new_story,
// add_beat, set_choice, add_line), check, refusals, find_scenes, scene_info, next_scenes, would_play, export/import
// text, write_story, read_story, list_packs, resources, prompts; then tools/check-scripts.js on the pack (the same
// verdict). The temp pack is removed at the end. Test scenes are base OStim ones from docs/resources.md.
// Every ok() is one node:test case, in order (the cases share the server and the packs, so they run as one sequence).
//   node --test tools/studio-mcp/test.js      (or plain node) exit 0 when every case passes
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const { spawn, spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const PACK = `out/mcp-test-${process.pid}`;
const PACK_ABS = path.join(ROOT, PACK);
const ASSET_PACK = `out/mcp-asset-test-${process.pid}`;
const ASSET_PACK_ABS = path.join(ROOT, ASSET_PACK);
const TEST_ACTIONS = ["hug", "holdinghand", "kissing", "cuddling", "holdinghead", "pattinghead", "holdingbody"];
const STORY = "osvtest-walk";
// the quest steps' pack (a story written as a file: they need no installed scenes) and the mod folder export_esp makes
const QPACK_ID = `mcp-quest-${process.pid}`, QPACK = `out/${QPACK_ID}`;
const QPACK_ABS = path.join(ROOT, QPACK), QMOD_ABS = path.join(ROOT, "out", "studio-mods", QPACK_ID);
// the translation steps' pack: written in German (pack.json "language": "de"), translated into English and French
const TPACK = `out/mcp-lang-${process.pid}`, TPACK_ABS = path.join(ROOT, TPACK);

// characters always from the mock's fixture list: a running game (or a mod adding a second "Lydia") must not change the result
// packs outside the repo (open_pack): a temp folder, and a temp list so the machine's own list stays as it is
const os = require("os");
const EXT_TMP = fs.mkdtempSync(path.join(os.tmpdir(), "osv-ext-"));
const env = Object.assign({}, process.env, { OSV_GAME_URL: "http://127.0.0.1:9", OSV_SERVE_URL: "http://127.0.0.1:9", OSV_INDEX: "fixture",
  OSV_SCENE_ASSETS: path.join(__dirname, "fixtures", "scene-assets.json"),
  OSV_EXTERNAL_PACKS: path.join(EXT_TMP, "open.json") });
const srv = spawn(process.execPath, [path.join(__dirname, "server.js")], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
let buf = "", nextId = 1, stderr = "";
const waiting = new Map();
srv.stdout.setEncoding("utf8");
srv.stdout.on("data", (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    const w = waiting.get(m.id);
    if (w) { waiting.delete(m.id); w(m); }
  }
});
srv.stderr.on("data", (c) => (stderr += c));
function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout: ${method}`)), 60000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
const notify = (method, params) => srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
async function call(name, args) {
  const m = await rpc("tools/call", { name, arguments: args });
  if (m.error) throw new Error(`${name}: rpc error ${m.error.message}`);
  const text = m.result.content[0].text;
  let json = null; try { json = JSON.parse(text); } catch (e) { /* text reply */ }
  return { isError: !!m.result.isError, text, json };
}

let anyFailed = false;
function ok(cond, what, extra) {
  if (!cond) anyFailed = true;
  test(what, () => assert.ok(cond, extra ? String(extra).slice(0, 1500) : "failed"));
}
const good = (r) => !r.isError;

async function sceneAssetChecks() {
  const checker = require("../../web/js/check-core.js");
  const assets = require("./fixtures/scene-assets.json");   // hand-made: the real index is generated per machine
  const story = require("../../vendor/ostimvn-core/spec/fixtures/scene-assets-story.json");
  const warnings = (scripts, opts = {}) => checker.check(scripts, { sceneAssets: assets, ...opts }).items
    .filter((item) => item.msg.startsWith("Scene assets:"));
  const items = warnings(story);
  ok(items.some((i) => i.level === "warn" && i.beatId === "toy" &&
    i.msg.includes("LeitoLesbianDildo2-1") && i.msg.includes("SLAL_AnimationsByLeito.esp") && i.msg.includes("fallback")),
  "scene assets: Leito prop warns with a fix without an installed scene list");
  ok(items.some((i) => i.beatId === "toy" && i.msg.includes("fallback 'BillyyLesmdil3-1'") &&
    i.msg.includes("OCreatures - Billyy (fork)")), "scene assets: a fallback can need a fork's mesh");
  ok(items.some((i) => i.beatId === "equip" && i.msg.includes("equips a strap-on")),
    "scene assets: an explicit beat equip warns without a scene");
  ok(!warnings(story, { requiresOf: () => [{ detect: { plugin: "slal_animationsbyleito.esp" } }] })
    .some((i) => i.msg.includes("SLAL_AnimationsByLeito.esp")), "scene assets: declaring the plugin addresses its warning");

  const leitoPlugin = "SLAL_AnimationsByLeito.esp";
  ok(!warnings(story, { requiresOf: () => [{ name: "Leito's props", detect: { plugin: [leitoPlugin] } }] })
    .some((i) => i.assetName === leitoPlugin), "scene assets: a one-element detect.plugin list covers the declared prop plugin");
  ok(warnings(story, { requiresOf: () => [{ name: leitoPlugin, detect: { plugin: "Other.esp" } }] })
    .some((i) => i.assetName === leitoPlugin), "scene assets: a display name cannot declare a different prop plugin");
  for (const equip of [["book", "strapon"], { player: ["book", "StrapOn"] }]) {
    const fixture = structuredClone(story);
    Object.values(fixture)[0].beats.equip.equip = equip;
    ok(warnings(fixture).some((i) => i.beatId === "equip" && i.assetClass === "strap-on"),
      "scene assets: the runtime parser finds a strap-on in " + JSON.stringify(equip));
  }
  const bundled = warnings(story, { requiresOf: () => [
    { detect: { scene: ["Billyy", "Leito"] } }, { name: "ocreatures - billyy (fork)" },
  ] });
  ok(bundled.some((i) => i.assetName === "SLAL_AnimationsByLeito.esp") &&
    bundled.every((i) => i.assetName !== "SLALAnimObjBillyy.esp" && i.assetClass !== "provider"),
  "scene assets: a bundled plugin or declared fork is covered, while Leito needs an explicit plugin");
  const groups = checker.groupSceneAssets(warnings({ ...story, "second-story": Object.values(story)[0] }));
  const leito = groups.filter((i) => i.assetName === "SLAL_AnimationsByLeito.esp");
  ok(leito.length === 1 && leito[0].beats.length === 2 && leito[0].msg.includes("2 beats"),
    "scene assets: grouped plugin count preserves both affected beats");
  const fork = groups.filter((i) => i.assetClass === "provider");
  ok(fork.length === 1 && fork[0].beats.length === 2 && fork[0].beats[0].scenes.length === 3,
    "scene assets: several objects on one beat count once for a mesh provider");

  const bodyStory = { title: "Body fixture", pairing: "MF", start: "a", beats: {
    a: { scene: "BodyFixture", say: [{ who: "player", text: "Ready." }], next: "b" },
    b: { scene: "BodyFixture", say: [{ who: "player", text: "Let's go." }], end: true },
  } };
  const bodyAssets = { scenes: { bodyfixture: { body: ["schlong"] } } };
  const generic = warnings({ bodyStory }, { sceneAssets: bodyAssets });
  ok(generic.length === 1 && generic[0].assetClass === "body setup" && !generic[0].beatId,
    "scene assets: generic body setup produces one pack note");
  ok(!warnings({ bodyStory }, { sceneAssets: bodyAssets, requiresOf: () => [{ name: "Custom mesh", kind: "body" }] }).length &&
    !warnings({ bodyStory }, { sceneAssets: bodyAssets, requiresOf: () => [{ name: "HIMBO" }] }).length,
  "scene assets: a known or explicitly marked body requirement clears the pack note");
  const specific = warnings({ bodyStory }, { sceneAssets: { scenes: { bodyfixture: { body: ["HIMBO"] } } } });
  ok(specific.length === 2 && specific.every((i) => i.assetClass === "specific body" && i.beatId),
    "scene assets: a specific body dependency stays on the affected beats");

  const scenes = {
    single: { furniture: "singlebed" }, double: { furniture: "doublebed" }, anyBed: { furniture: "bed" },
  };
  const bed = { title: "A bed", start: "sit", setup: { furniture: { type: "bed" } }, beats: { sit: {
    scene: "single", fallback: "double", say: [{ who: "player", text: "Sit here." }], end: true,
  } } };
  const furniture = warnings({ bed }, { scenes });
  ok(furniture.some((i) => i.msg.includes("no compatible fallback for bed, bedroll") && !i.msg.includes("doublebed")),
    "scene assets: a double-bed fallback leaves the bedroll uncovered");
  bed.beats.sit.fallback = "anyBed";
  ok(!warnings({ bed }, { scenes }).length, "scene assets: a generic-bed fallback covers every bed type");

  const seat = { title: "Take a seat", start: "sit", setup: { furniture: { type: "chair" } }, beats: { sit: {
    scene: "bench", say: [{ who: "player", text: "Sit here." }], end: true,
  } } };
  const seats = { bench: { furniture: "bench" }, chair: { furniture: "chair" } };
  ok(warnings({ seat }, { scenes: seats }).some((i) => i.msg.includes("no compatible fallback for chair")),
    "scene assets: a bench-only beat warns for a requested chair even without sibling chair types");
  seat.beats.sit.fallback = "chair";
  ok(!warnings({ seat }, { scenes: seats }).length, "scene assets: a chair fallback covers the requested furniture");

  fs.mkdirSync(ASSET_PACK_ABS, { recursive: true });
  fs.writeFileSync(path.join(ASSET_PACK_ABS, "pack.json"), JSON.stringify({ name: "Scene asset fixture" }));
  fs.writeFileSync(path.join(ASSET_PACK_ABS, "story.json"), JSON.stringify(story));
  const result = await call("check", { pack: ASSET_PACK });
  const output = good(result) ? JSON.parse(result.text) : {};
  const plugin = output.items?.find((i) => i.msg.startsWith("Scene assets: SLAL_AnimationsByLeito.esp"));
  ok(plugin?.beats?.[0].beat === "toy" && plugin.fix.includes("pack.json") &&
    output.items.some((i) => i.msg.startsWith("Scene assets: OCreatures - Billyy (fork)")),
  "check MCP: groups dependencies and returns the beat list", result.text);
}

async function main() {
  await sceneAssetChecks();
  console.log("osv-studio MCP test, temp pack " + PACK);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "osv-test", version: "1" } });
  ok(init.result && init.result.serverInfo.name === "osv-studio" && init.result.protocolVersion === "2025-06-18", "initialize");
  notify("notifications/initialized");
  const list = await rpc("tools/list", {});
  const names = list.result.tools.map((t) => t.name);
  const want = ["guide", "list_packs", "read_story", "new_story", "edit_story", "add_beat", "edit_beat", "add_line", "set_choice", "write_story", "check", "find_scenes", "scene_info", "next_scenes", "scene_words", "list_characters", "list_actor_types", "would_play", "export_text", "import_text",
    "list_quests", "new_quest", "edit_quest", "add_start", "preview_quest", "export_esp", "list_translations", "set_translations", "find_places", "find_quests", "find_dialogue", "add_actor", "critic"];
  ok(want.every((n) => names.includes(n)), `tools/list has ${want.length} tools`, names.join(", "));
  ok(list.result.tools.every((t) => /Example:/.test(t.description) && t.inputSchema.type === "object"), "every tool has an example and a schema");
  ok((await rpc("ping", {})).result !== undefined, "ping");
  ok((await rpc("no/such", {})).error.code === -32601, "unknown method -> -32601");

  const g = await call("guide", { topic: "rules" });
  ok(good(g) && /exactly one of: next/.test(g.text), "guide");
  const gq = await call("guide", { topic: "quests" }), ga = await call("guide", { topic: "all" });
  ok(good(gq) && /on_end/.test(gq.text) && /"then"/.test(ga.text) && /first story/i.test(ga.text.slice(0, 1500)), "guide: a quests topic, the then chain, and a first-story path at the top");
  const gf = await call("guide", { topic: "features" });
  ok(good(gf) && /noBack: true.*onClimax/.test(gf.text), "guide: noBack and onClimax cut history");

  await schemas(list.result.tools);
  await inOrder();
  await quests();
  await noBack();
  await portraitEmotions();
  await gameIndex();
  await questOrder();
  await translations();
  await externalPacks();

  // the story and scene steps need base OStim's scenes (local.config.json "mo2" / "ostimScenes", or OSTIM_SCENES);
  // without them (CI, a fresh clone) those steps are skipped, and the server-only steps still run
  const probe = await call("find_scenes", { include_transitions: true, limit: 1 });
  if (!(good(probe) && probe.json && probe.json.installed > 0)) {
    console.log("  skip the story, scene, would_play and text steps: no installed OStim scenes (set \"mo2\" and \"profile\" in local.config.json)");
    const res0 = await rpc("resources/read", { uri: "osv://guide" });
    ok(res0.result && /Writing an OStim VN story/.test(res0.result.contents[0].text), "resources/read osv://guide");
    const pr0 = await rpc("prompts/get", { name: "write-story", arguments: { idea: "a walk" } });
    ok(pr0.result && pr0.result.messages.length === 1, "prompts/get");
    return;
  }
  // new_oneoff picks an installed scene, so it runs only with them
  await oneOff();

  // ---- a story, step by step
  let r = await call("new_story", { pack: PACK, pack_name: "MCP test", id: STORY, title: "A walk (test)", pairing: "MF", partner: "Lydia", start_scene: "OStim2PStandingApartMF", start_beat: "meet", public: true,
    lines: [{ who: "narrator", text: "The road is quiet." }, "lydia: Shall we walk a while, {player}?"] });
  ok(good(r) && r.json.ok && fs.existsSync(path.join(PACK_ABS, "pack.json")) && fs.existsSync(path.join(PACK_ABS, STORY + ".json")), "new_story makes the pack and the story", r.text);
  ok(good(r) && r.json.check.errors === 0, "new_story: no check errors", r.text);
  const storyFile = path.join(PACK_ABS, STORY + ".json");
  const publicValue = () => JSON.parse(fs.readFileSync(storyFile, "utf8"))[STORY].public;
  ok(publicValue() === true, "new_story writes a public story");
  r = await call("edit_story", { pack: PACK, story: STORY, set: { public: "true" } });
  ok(r.isError && publicValue() === true, "edit_story refuses a non-boolean public value");
  r = await call("edit_story", { pack: PACK, story: STORY, set: { public: false } });
  ok(good(r) && publicValue() === false, "edit_story can make the story private");
  r = await call("edit_story", { pack: PACK, story: STORY, remove: ["public"] });
  ok(good(r) && publicValue() === undefined, "edit_story can restore the default audience");
  // SkyrimNet memories: an empty one is refused, the checker flags one that names no one or runs long, and an end
  // beat's memory follows the ending when add_beat puts a beat after it
  const storyJson = () => JSON.parse(fs.readFileSync(storyFile, "utf8"))[STORY];
  const memoryWarn = (x, re) => x.json && x.json.check.items.some((it) => / memory/.test(it.where) && re.test(it.msg));
  r = await call("edit_story", { pack: PACK, story: STORY, set: { memory: "  " } });
  ok(r.isError && storyJson().memory === undefined, "edit_story refuses an empty memory", r.text);
  r = await call("edit_story", { pack: PACK, story: STORY, set: { memory: "She took his arm and they walked until dark." } });
  ok(good(r) && memoryWarn(r, /names no one/), "check: a memory of pronouns only names no one", r.text);
  r = await call("edit_story", { pack: PACK, story: STORY, set: { memory: "{lydia} walked with {player} along the river. ".repeat(10) } });
  ok(good(r) && memoryWarn(r, /SkyrimNet gets the first 400/) && !memoryWarn(r, /names no one/), "check: a memory over 400 characters", r.text);
  r = await call("edit_story", { pack: PACK, story: STORY, set: { memory: "{lydia} walked with {player} along the river at dusk." } });
  ok(good(r) && !memoryWarn(r, /./) && storyJson().memory.startsWith("{lydia}"), "edit_story sets a story memory", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "meet", set: { memory: "{lydia} met {player} on the quiet road." } });
  ok(good(r) && storyJson().beats.meet.memory, "edit_beat sets an end beat's memory", r.text);
  r = await call("add_beat", { pack: PACK, story: STORY, id: "talk", after: "meet", scene: "OStim2PStandingHoldingMF", lines: [{ who: "player", text: "Gladly." }] });
  ok(good(r) && r.json.check.errors === 0 && r.json.story.some((l) => /-> talk/.test(l)), "add_beat after meet", r.text);
  ok(storyJson().beats.meet.memory === undefined && /quiet road/.test(storyJson().beats.talk.memory || ""), "the end beat's memory moves to the new end beat", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "meet", set: { memory: "{lydia} talked." } });
  ok(r.isError && /not an end beat/.test(r.text) && storyJson().beats.meet.memory === undefined, "edit_beat refuses a memory on a beat that does not end the story", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", remove: ["memory"] });
  r = await call("edit_story", { pack: PACK, story: STORY, remove: ["memory"] });
  ok(good(r) && storyJson().memory === undefined && storyJson().beats.talk.memory === undefined, "memories removed again", r.text);
  r = await call("set_choice", { pack: PACK, story: STORY, beat: "talk", text: "Hug her", next: "hug", new_beat: { scene: "OStim2PStandingHugMF", lines: [{ who: "lydia", text: "Oh. Hello to you too." }] } });
  ok(good(r) && r.json.check.errors === 0, "set_choice makes 'hug'", r.text);
  r = await call("set_choice", { pack: PACK, story: STORY, beat: "talk", text: "Take her hand", next: "hands", sets: { "osvtest.hands": "+1" }, prompt: "What now?",
    new_beat: { scene: "OStim2PStandingHandHoldingLowMF", lines: [{ who: "lydia", emotion: "happy", text: "Lead the way." }] } });
  ok(good(r) && r.json.check.errors === 0, "set_choice makes 'hands'", r.text);
  r = await call("add_line", { pack: PACK, story: STORY, beat: "talk", who: "Lydia", text: "The sun is low already." });
  ok(good(r) && r.json.story.some((l) => /lydia: The sun is low/.test(l)), "add_line (who in any case)", r.text);
  const talkLines = () => JSON.parse(fs.readFileSync(path.join(PACK_ABS, STORY + ".json"), "utf8"))[STORY].beats.talk.say;
  const lineIds = talkLines().map((l) => l.id);
  r = await call("add_line", { pack: PACK, story: STORY, beat: "talk", replace: 1, who: "Lydia", text: "The sun is setting." });
  ok(good(r) && lineIds.every(Boolean) && new Set(lineIds).size === 2 &&
    talkLines().every((l, i) => l.id === lineIds[i]), "Studio assigns and preserves authored line IDs on replacement", r.text);
  const reviewStoryFile = path.join(PACK_ABS, STORY + ".json");
  const storyWithoutIds = JSON.parse(fs.readFileSync(reviewStoryFile, "utf8"));
  for (const l of storyWithoutIds[STORY].beats.meet.say) delete l.id;
  fs.writeFileSync(reviewStoryFile, JSON.stringify(storyWithoutIds));
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", set: { say: talkLines().map(({ id, ...l }) => l) } });
  ok(good(r) && talkLines().every((l, i) => l.id === lineIds[i]), "edit_beat keeps IDs for unchanged resubmitted lines", r.text);
  storyWithoutIds[STORY].beats.talk.say = talkLines().map(({ id, ...l }) => l);
  r = await call("write_story", { pack: PACK, scripts: storyWithoutIds });
  const meetLines = JSON.parse(fs.readFileSync(reviewStoryFile, "utf8"))[STORY].beats.meet.say;
  ok(good(r) && talkLines().every((l, i) => l.id === lineIds[i]) && meetLines.every((l) => l.id === undefined),
    "write_story preserves unchanged authored IDs and leaves unchanged legacy lines without IDs", r.text);
  const reviewId = "osvtest-review-identity";
  const reviewLines = [{ id: "happy-id", who: "partner", text: "Wait.", emotion: "happy" },
    { id: "sad-id", who: "partner", text: "Wait.", emotion: "sad" }];
  const reviewStory = (say) => ({ [reviewId]: { title: "Wait", pairing: "MF", start: "a", beats: {
    a: { scene: "OStim2PStandingApartMF", say, end: true },
  } } });
  const readReview = () => JSON.parse(fs.readFileSync(path.join(PACK_ABS, reviewId + ".json"), "utf8"))[reviewId].beats.a.say;
  r = await call("write_story", { pack: PACK, scripts: reviewStory(reviewLines) });
  ok(good(r), "write_story seeds a beat with same words and different emotions", r.text);
  const withoutReviewIds = (rows) => rows.map(({ id, ...l }) => l);
  r = await call("edit_beat", { pack: PACK, story: reviewId, beat: "a", set: { say: withoutReviewIds(reviewLines.slice().reverse()) } });
  ok(good(r) && readReview().map((l) => l.id).join(",") === "sad-id,happy-id",
    "edit_beat follows full line content when same-speaker lines with different emotions swap", r.text);
  r = await call("write_story", { pack: PACK, scripts: reviewStory(withoutReviewIds(reviewLines)) });
  ok(good(r) && readReview().map((l) => l.id).join(",") === "happy-id,sad-id",
    "write_story matches the same words and distinct emotions after reordering", r.text);
  r = await call("edit_beat", { pack: PACK, story: reviewId, beat: "a", set: { say: reviewLines.map((l) => ({ ...l, emotion: "happy" })) } });
  ok(good(r), "edit_beat seeds two fully identical lines with explicit IDs", r.text);
  r = await call("write_story", { pack: PACK, scripts: reviewStory(withoutReviewIds(readReview())) });
  ok(good(r) && readReview().every((l) => l.id && !["happy-id", "sad-id"].includes(l.id)) && /need manual review/.test(r.text),
    "write_story flags retired IDs for ambiguous identical lines", r.text);
  r = await call("edit_story", { pack: PACK, story: reviewId, delete: true });
  ok(good(r), "removed the review identity fixture", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", set: { speed: 0 } });
  ok(good(r), "edit_beat set speed", r.text);
  // faces, excitement, climax, objects, moans, onClimax, sequence (docs/reference.md section 9d)
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", set: { excitement: { lydia: 40 }, climax: { player: "hold" }, expression: { lydia: "kiss" }, mute: false, onClimax: { everyone: "hug" } } });
  ok(good(r) && r.json.story.some((l) => /\[talk\].*excitement \{"lydia":40\}.*onClimax/.test(l)), "edit_beat sets excitement, climax, expression, mute, onClimax", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", set: { climax: { player: "later" } } });
  ok(r.isError && /"hold"/.test(r.text) && /EXAMPLE:/.test(r.text), "a wrong climax value is refused with the values", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", set: { onClimax: { lydia: "nowhere" } } });
  ok(r.isError && /'nowhere' does not exist/.test(r.text), "onClimax to a beat that doesn't exist is refused", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "hug", rename: "embrace" });
  ok(good(r) && r.json.story.some((l) => /onClimax \{"everyone":"embrace"\}/.test(l)), "a rename follows onClimax", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "embrace", rename: "hug" });
  r = await call("add_line", { pack: PACK, story: STORY, beat: "talk", who: "lydia", text: "Mm.", expression: "moan" });
  ok(good(r) && r.json.story.some((l) => /\[face moan\]: Mm\./.test(l)), "add_line with an expression", r.text);
  r = await call("edit_story", { pack: PACK, story: STORY, set: { mute: { lydia: true }, onClimax: { lydia: "hands" } } });
  ok(good(r) && r.json.check.errors === 0, "edit_story sets the story's mute and onClimax", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", remove: ["excitement", "climax", "expression", "mute", "onClimax"] });
  r = await call("edit_story", { pack: PACK, story: STORY, remove: ["mute", "onClimax"] });

  // parallel writes (an AI app's calls sent in one batch) all land: each runs on the state the one before left
  const par = [
    call("set_choice", { pack: PACK, story: STORY, beat: "meet", text: "Walk on", next: "par-a", new_beat: { lines: [{ who: "lydia", text: "This way." }] } }),
    call("set_choice", { pack: PACK, story: STORY, beat: "meet", text: "Wait here", next: "par-b", new_beat: { lines: [{ who: "lydia", text: "As you like." }] } }),
    call("set_choice", { pack: PACK, story: STORY, beat: "meet", prompt: "Where to?" }),
    call("add_line", { pack: PACK, story: STORY, beat: "meet", who: "player", text: "Lead on." }),
  ];
  const inProc = require("./server.js").callTool;   // the same tools in this process: no stdio queue in between
  par.push(inProc("add_line", { pack: PACK, story: STORY, beat: "meet", who: "narrator", text: "A bird calls." }).then((x) => ({ isError: !!x.isError, text: x.content[0].text })));
  const parR = await Promise.all(par);
  ok(parR.every(good), "five writes at once all succeed", parR.map((x) => x.text.slice(0, 120)).join("\n"));
  r = await call("read_story", { pack: PACK, story: STORY });
  const meet = r.json && r.json.script.beats.meet;
  ok(meet && meet.choices && meet.choices.length === 2 && meet.prompt === "Where to?" && r.json.script.beats["par-a"] && r.json.script.beats["par-b"] && meet.say.some((l) => l.text === "Lead on.") && meet.say.some((l) => l.text === "A bird calls."),
    "and every one of them is in the story", JSON.stringify(meet));
  r = await call("set_choice", { pack: PACK, story: STORY, beat: "meet", index: 1, text: "Stay a while" });
  ok(good(r) && /changed choice 1/.test(r.text), "set_choice sees the same choices as read_story", r.text);
  r = await call("set_choice", { pack: PACK, story: STORY, beat: "meet", text: "Run", next: "par-c", new_beat: { say: [{ who: "lydia", text: "Hey!" }] } });
  ok(r.isError && /new_beat has no field 'say'/.test(r.text) && /lines/.test(r.text), "new_beat with an unknown field is refused (not ignored)", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "meet", set: { next: "talk" } });
  ok(good(r) && /\[meet\][^[]*-> talk/.test(r.json.story.join("\n")) && !/\[meet\][^[]*choice/.test(r.json.story.join("\n")), "edit_beat set next drops the choices again", r.text);
  for (const b of ["par-a", "par-b"]) await call("edit_beat", { pack: PACK, story: STORY, beat: b, delete: true });
  r = await call("add_line", { pack: PACK, story: STORY, beat: "meet", remove: 3 });
  r = await call("add_line", { pack: PACK, story: STORY, beat: "meet", remove: 2 });
  r = await call("new_story", { pack: PACK, id: "osvtest-face", title: "Face", pairing: "MF", start_scene: "OStim2PStandingApartMF", lines: [{ who: "partner", text: "Mm.", expression: "kiss" }] });
  ok(good(r) && r.json.story.some((l) => /\[face kiss\]/.test(l)), "new_story takes a line's expression", r.text);
  await call("edit_story", { pack: PACK, story: "osvtest-face", delete: true });

  r = await call("check", { pack: PACK, story: STORY });
  ok(good(r) && r.json.ok === true && r.json.errors === 0, `check: ok (${r.json && r.json.warnings} warnings)`, r.text);
  ok(good(r) && Array.isArray(r.json.before_you_finish) && r.json.before_you_finish.length >= 3 && r.json.before_you_finish.length <= 5, "a passing check has the short checklist inline", r.text);

  // ---- errors say what and how
  r = await call("add_line", { pack: PACK, story: STORY, beat: "talk", who: "bob", text: "Hi." });
  ok(r.isError && /FIX:/.test(r.text) && /lydia/.test(r.text), "add_line with an unknown speaker is refused with a fix", r.text);
  r = await call("add_beat", { pack: PACK, story: STORY, id: "x", scene: "OStim2PStandingHugM" });
  ok(r.isError && /OStim2PStandingHugMF/.test(r.text), "an unknown scene id suggests the closest", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "hug", set: { scene: "OStim1PStandingM" } });
  ok(r.isError && /refused/.test(r.text) && /FIX:/.test(r.text), "an edit that adds a check error is refused", r.text);
  r = await call("add_beat", { pack: PACK, story: STORY });
  ok(r.isError && /'id' is missing/.test(r.text) && /EXAMPLE:/.test(r.text), "a missing argument names it and gives an example", r.text);
  r = await call("edit_beat", { pack: PACK, story: STORY, beat: "talk", delete: true });
  ok(r.isError && /meet/.test(r.text), "deleting a linked beat is refused", r.text);
  r = await call("new_story", { pack: PACK, version_of: STORY, pairing: "FF" });
  ok(r.isError && /refused/.test(r.text), "a version that copies MF scenes for FF is refused", r.text);

  // ---- scenes
  r = await call("find_scenes", { pairing: "MF", furniture: "none", actions_within: TEST_ACTIONS, limit: 5 });
  ok(good(r) && r.json.total > 0 && r.json.scenes.length <= 5 && r.json.scenes.every((s) => s.slots && s.furniture === "none" && Array.isArray(s.actions)), `find_scenes (MF, no furniture, actions_within): ${r.json && r.json.total} of ${r.json && r.json.installed}`, r.text);
  const all = await call("find_scenes", { include_transitions: true, limit: 1 });
  ok(good(all) && all.json.total === all.json.installed && all.json.total > 1000, `find_scenes with no filter lists every installed scene (${all.json && all.json.total})`);
  r = await call("find_scenes", { pairing: "MF", furniture: "none", text: "osvtest-no-such-words", limit: 5 });
  ok(good(r) && r.json.total === 0 && r.json.without && r.json.without.text > 0 && !r.json.without.furniture, "find_scenes with no result: \"without\" names the filter to drop", r.text);
  r = await call("find_scenes", { fits_story: { pack: PACK, story: STORY }, actions_any: ["hug"], limit: 50 });
  ok(good(r) && r.json.scenes.some((s) => s.id === "OStim2PStandingHugMF"), "find_scenes fits_story", r.text);
  r = await call("find_scenes", { connects_from: "OStim2PStandingHugMF", actions_within: TEST_ACTIONS });
  ok(good(r) && r.json.scenes.some((s) => s.id === "OStim2PStandingHoldingMF"), "find_scenes connects_from", r.text);
  r = await call("scene_info", { scene: "OStim2PStandingHugMF" });
  ok(good(r) && r.json.base && r.json.actions.some((a) => a.type === "hug") && r.json.slots.length === 2, "scene_info", r.text);
  // each actor's role in plain words: who sits on whose lap (the man sits, the woman on his lap), who sets the pace
  r = await call("scene_info", { scenes: ["OStimChair2PSittingOnLapMF", "OStim2PKneelingBlowjobMF"] });
  ok(good(r) && /^actor 0 \(the man\): sits on the chair, actor 1 on the lap/.test(r.json[0].roles[0]) && /^actor 1 \(the woman\): kneels on actor 0's lap/.test(r.json[0].roles[1]) &&
    /^actor 1 \(the woman\): kneels; sets the pace \(blowjob\)/.test(r.json[1].roles[1]), "scene_info: the roles in plain words (lap, who sets the pace)", r.text);
  r = await call("find_scenes", { pairing: "MF", furniture: "chair", text: "straddling", pack: "base", limit: 5 });
  ok(good(r) && r.json.scenes.length && r.json.scenes.every((x) => /actor 0 \(the man\): .*; actor 1 \(the woman\): /.test(x.roles)), "find_scenes: the roles per scene", r.text);
  r = await call("next_scenes", { scene: "OStim2PStandingHugMF", fits_story: { pack: PACK, story: STORY } });
  ok(good(r) && r.json.moves_to.some((m) => m.id === "OStim2PStandingHoldingMF"), "next_scenes", r.text);
  // what scenes show (OStimNet's descriptions and intents, bundled or installed; Navigator's auto-description)
  ok(good(r) && r.json.moves_to.every((m) => typeof m.desc === "string" && m.desc.length > 10 && m.desc.length <= 90), "next_scenes: a short description per move", r.text);
  r = await call("scene_info", { scene: "OStim2PStandingHugMF", names: ["Ralof", "Lydia"] });
  ok(good(r) && /^Ralof /.test(r.json.description) && /Lydia/.test(r.json.description) && !/scenedata/.test(r.json.description) && r.json.description_from === "ostimnet" && r.json.intent === "platonic",
    "scene_info: the description with the actors' names, its source and the intent", r.text);
  r = await call("find_scenes", { pairing: "MF", intent: "romantic", text: "kiss", limit: 5 });
  ok(good(r) && r.json.total > 0 && r.json.scenes.every((s) => /romantic/.test(s.intent) && /kiss/i.test(s.desc + s.id)), `find_scenes: intent and text over the descriptions (${r.json && r.json.total})`, r.text);
  r = await call("find_scenes", { positions: ["doggy style"], pairing: "MF", limit: 3, desc: "none" });
  ok(good(r) && r.json.total > 0 && r.json.scenes.every((s) => s.positions.includes("doggystyle") && s.desc === undefined), "find_scenes: positions by alias, desc none", r.text);
  r = await call("find_scenes", { intent: "cozy" });
  ok(r.isError && /platonic/.test(r.text), "find_scenes: an unknown intent is refused with the list", r.text);
  r = await call("find_scenes", { pairing: "MF", furniture: "bed", limit: 50 });
  ok(good(r) && r.json.scenes.every((s) => typeof s.desc === "string" && s.desc.length > 10 && !/scenedata/.test(s.desc)), "find_scenes: every scene has a description (written or built)", r.text);
  r = await call("scene_words", { kind: "all", pairing: "MF", min: 2 });
  ok(good(r) && r.json.actions.vaginalsex > 0 && r.json.actions.hug > 0 && Object.keys(r.json.tags).length > 0 && r.json.intents_known.length === 6 && r.text.length < 20000, `scene_words: real action and tag names with counts (${r.text.length} chars)`, r.text.slice(0, 300));
  r = await call("list_characters", { query: "lydia" });
  ok(good(r) && r.json.characters.some((c) => c.id === "Skyrim.esm|0A2C8E"), `list_characters (${r.json && r.json.source})`, r.text);
  r = await call("list_actor_types", {});
  ok(good(r) && r.json.some((t) => t.type === "npc"), "list_actor_types");

  // ---- would it play?
  r = await call("would_play", { pack: PACK, story: STORY, player_sex: "M", actors: [{ name: "Lydia", sex: "F" }] });
  ok(good(r) && r.json.plays === true, "would_play: plays for a man and Lydia", r.text);
  r = await call("would_play", { pack: PACK, story: STORY, player_sex: "F", actors: [{ name: "Lydia" }] });
  ok(good(r) && r.json.plays === false && r.json.reason === "sexes" && r.json.fix, "would_play: not for two women, with a fix", r.text);
  r = await call("would_play", { pack: PACK, story: STORY, player_sex: "M", actors: [{ id: "Skyrim.esm|01A696", sex: "F" }] });
  ok(good(r) && r.json.plays === false && r.json.reason === "cast", "would_play: the cast needs Lydia", r.text);
  // a flag unmet: the reason is "flags" (not "sexes" from another version), and "route" names the route it is from
  r = await call("write_story", { pack: PACK, scripts: {
    "osvtest-flags": { title: "Flags", pairing: "MF", trigger: ["manual", "quest"], cast: { lydia: { id: "Skyrim.esm|0A2C8E" } }, requires: { flags: { "osvtest.met": 1 } },
      start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "lydia", text: "Again?" }], end: true } } } } });
  ok(good(r) && r.json.ok, "write_story: a story that needs a flag", r.text);
  r = await call("would_play", { pack: PACK, story: "osvtest-flags", player_sex: "M", actors: [{ name: "Lydia", sex: "F" }] });
  ok(good(r) && r.json.plays === false && r.json.reason === "flags" && r.json.routes.some((x) => x.how === r.json.route) && r.json.routes.every((x) => x.reason === "flags"), "would_play: flags unmet -> flags, with its route", r.text);
  r = await call("would_play", { pack: PACK, story: "osvtest-flags", player_sex: "M", actors: [{ name: "Lydia", sex: "F" }], flags: { "osvtest.met": 1 } });
  ok(good(r) && r.json.plays === true, "would_play: flags met -> plays", r.text);
  // a version takes the main script's "watch" (the DLL's inherited fields, spec/script.schema.json): a version of a
  // watch story plays without the player in the scene. would_play once inherited only 7 of the DLL's 11 fields
  r = await call("write_story", { pack: PACK, scripts: {
    "osvtest-watch": { title: "Watch", watch: true, pairing: "FF", trigger: "quest", cast: { lydia: { id: "Skyrim.esm|0A2C8E" }, aela: { id: "Skyrim.esm|01A696" } },
      start: "a", beats: { a: { scene: "OStim2PStandingCloseFF", say: [{ who: "narrator", text: "Two voices." }, { who: "lydia", text: "Here." }], end: true } } },
    "osvtest-watch-mf": { versionOf: "osvtest-watch", pairing: "MF", cast: { faendal: { id: "Skyrim.esm|013480" }, lydia: { id: "Skyrim.esm|0A2C8E" } },
      start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "narrator", text: "Two voices." }, { who: "lydia", text: "Here." }], end: true } } } } });
  const wrote = good(r) && r.json.ok ? "" : r.text;
  r = await call("would_play", { pack: PACK, story: "osvtest-watch", player_sex: "M", actors: [{ name: "Faendal", sex: "M" }, { name: "Lydia", sex: "F" }] });
  ok(!wrote && good(r) && r.json.plays === true && r.json.version === "osvtest-watch-mf", "would_play: a version of a watch story is one too (the player only watches)", wrote || r.text);
  for (const story of ["osvtest-watch-mf", "osvtest-watch"]) await call("edit_story", { pack: PACK, story, delete: true });   // the pack has no "api": 3
  // a walk: would_play follows the choices and says what each beat does in game
  r = await call("write_story", { pack: PACK, scripts: {
    "osvtest-fxwalk": { title: "Walk", pairing: "MF", trigger: ["manual"], cast: { lydia: { id: "Skyrim.esm|0A2C8E" } }, mute: { lydia: true },
      start: "a", beats: {
        a: { scene: "OStim2PStandingApartMF", equip: { lydia: "light" }, say: [{ who: "lydia", text: "Choose." }], choices: [{ text: "Stay", next: "b" }, { text: "Leave", next: "c", sets: { "osvtest.left": 1 } }] },
        b: { sequence: "osvtest-seq", say: [{ who: "lydia", text: "Good." }], next: "c" },
        c: { scene: "OStim2PStandingApartMF", say: [{ who: "lydia", text: "Bye." }], end: true, then: { story: "osvtest-flags", furniture: "bed" } } } } } });
  ok(good(r) && r.json.ok, "write_story: a story with a choice, a sequence and then", r.text);
  r = await call("would_play", { pack: PACK, story: "osvtest-fxwalk", player_sex: "M", actors: [{ name: "Lydia", sex: "F" }], choices: ["Stay"] });
  const w = good(r) && r.json.walk, wt = w ? JSON.stringify(w.steps) : "";
  ok(w && w.path === "a -> b -> c" && w.ended && /Moans muted \(Lydia\) \(whole story\)/.test(wt) && /Lydia equips a light/.test(wt) && /Plays the sequence osvtest-seq \(continues by itself\)/.test(wt) && /Moves to a bed \(story osvtest-flags\)/.test(wt) && w.then.story === "osvtest-flags",
    "would_play: choices walk the story and list its effects (moans, objects, sequence, then)", r.text);
  r = await call("would_play", { pack: PACK, story: "osvtest-fxwalk", player_sex: "M", actors: [{ name: "Lydia", sex: "F" }], choices: ["c"] });
  ok(good(r) && r.json.walk.path === "a -> c" && r.json.walk.flags_set["osvtest.left"] === 1, "would_play: a choice by the beat it goes to, with its flags", r.text);
  r = await call("edit_story", { pack: PACK, story: "osvtest-fxwalk", delete: true });

  // ---- text round trip
  r = await call("export_text", { pack: PACK, stories: [STORY] });
  ok(good(r) && /== script osvtest-walk/.test(r.text) && /-- beat talk/.test(r.text), "export_text");
  const txt2 = r.text.replace("Gladly.", "Gladly, yes.");
  r = await call("import_text", { pack: PACK, text: txt2, dry_run: true });
  ok(good(r) && r.json.dry_run, "import_text dry run", r.text);
  r = await call("import_text", { pack: PACK, text: txt2 });
  ok(good(r) && r.json.story.some((l) => /Gladly, yes\./.test(l)), "import_text", r.text);
  r = await call("import_text", { pack: PACK, text: txt2.replace("-> hug", "-> nowhere") });
  ok(r.isError, "import_text with a broken target is refused", r.text);

  // ---- in-story conditions
  const story = "osvtest-memory", base = { pack: PACK, story }, actors = [{ name: "Lydia", sex: "F" }];
  const memory = { flags: { "osvtest.visits": ">=2" } };
  r = await call("new_story", { pack: PACK, id: story, title: "She remembers", pairing: "MF", start_scene: "OStim2PStandingApartMF", lines: ["partner: Come and sit."] });
  ok(good(r), "memory story starts", r.text);
  r = await call("add_line", { ...base, beat: "start", who: "partner", text: "Welcome back.", requires: memory });
  ok(good(r), "add_line accepts requires", r.text);
  r = await call("set_choice", { ...base, beat: "start", text: "Remember last time", next: "old", requires: memory, new_beat: { lines: ["partner: I remember."] } });
  ok(good(r), "set_choice accepts requires", r.text);
  r = await call("set_choice", { ...base, beat: "start", text: "Sit down", next: "new", sets: { "osvtest.visits": "+2" }, new_beat: { lines: ["player: Thank you."] } });
  ok(good(r), "memory story has an unconditional choice", r.text);
  const next = [{ requires: memory, beat: "old" }, { beat: "last", requires: {} }];
  r = await call("add_beat", { ...base, id: "last", lines: ["partner: Stay warm."] });
  ok(good(r), "memory story has an end", r.text);
  r = await call("add_beat", { ...base, id: "after", after: "new", next, lines: [{ who: "partner", text: "I knew you'd come back.", requires: memory }] });
  ok(good(r), "add_beat accepts conditional next and conditional lines", r.text);
  r = await call("edit_beat", { ...base, beat: "after", set: { next: [{ requires: memory, beat: "old" }] } });
  ok(good(r) && /fallback entry without requires/.test(r.text), "missing fallback is a checker warning", r.text);
  r = await call("edit_beat", { ...base, beat: "after", set: { next } });
  ok(good(r) && !/fallback entry without requires/.test(r.text), "edit_beat accepts an empty requires as the unconditional fallback", r.text);
  r = await call("add_line", { ...base, beat: "start", who: "partner", text: "Invalid.", requires: { flags: [] } });
  ok(r.isError && /requires.flags/.test(r.text), "invalid nested requirements are refused", r.text);
  r = await call("would_play", { ...base, actors, walk: true });
  ok(good(r) && r.json.walk.path === "start -> new -> after -> old" &&
    /^1 "Sit down"/.test(r.json.walk.steps[0].choice) &&
    !r.json.walk.steps[0].lines.some((l) => /Welcome back/.test(l.text)) &&
    r.json.walk.steps[2].lines.some((l) => /knew you'd come back/.test(l.text)),
    "would_play skips locked choices and lines, then routes using choice sets", r.text);
  r = await call("would_play", { ...base, actors, flags: { "osvtest.visits": 2 }, walk: true });
  ok(good(r) && r.json.walk.path === "start -> old" && r.json.walk.steps[0].lines.some((l) => /Welcome back/.test(l.text)), "would_play uses initial memory flags", r.text);
  r = await call("would_play", { ...base, actors, choices: [1] });
  ok(good(r) && r.json.walk.path === "start -> new -> after -> old" && /^1 "Sit down"/.test(r.json.walk.steps[0].choice),
    "would_play accepts the authored index after an earlier choice is hidden", r.text);
  r = await call("would_play", { ...base, actors, choices: [0] });
  ok(r.isError && /choice 0.*is hidden because its requirements fail/.test(r.text) && /Available choices: 1 "Sit down"/.test(r.text),
    "would_play explains a hidden choice and lists available choices by authored index", r.text);
  r = await call("export_text", { pack: PACK, stories: [story] });
  ok(good(r) && /@next \[/.test(r.text) && /@line .*"requires"/.test(r.text), "text export represents inline conditions", r.text);
  r = await call("import_text", { pack: PACK, text: r.text, dry_run: true });
  ok(good(r), "text round-trip accepts conditional next", r.text);

  // ---- whole-story writes
  r = await call("write_story", { pack: PACK, scripts: { "osvtest-short": { title: "Short", start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hello." }], next: "missing" } } } } });
  ok(r.isError && /next 'missing' does not exist/.test(r.text) && !fs.existsSync(path.join(PACK_ABS, "osvtest-short.json")), "write_story refuses an invalid story and writes nothing", r.text);
  r = await call("write_story", { pack: PACK, scripts: { "osvtest-short": { title: "Short", pairing: "MF", start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hello, {player}." }], end: true } } } } });
  ok(good(r) && r.json.ok, "write_story writes a valid story", r.text);
  r = await call("edit_story", { pack: PACK, story: "osvtest-short", set: { trigger: ["manual", "quest"] } });
  ok(good(r), "edit_story", r.text);
  const before = fs.readFileSync(path.join(PACK_ABS, STORY + ".json"), "utf8");
  r = await call("edit_story", { pack: PACK, story: "osvtest-short", delete: true });
  ok(good(r) && !JSON.parse(fs.readFileSync(path.join(PACK_ABS, "osvtest-short.json"), "utf8"))["osvtest-short"], "edit_story delete", r.text);
  ok(fs.readFileSync(path.join(PACK_ABS, STORY + ".json"), "utf8") === before, "other files are left as they are");

  r = await call("read_story", { pack: PACK, story: STORY });
  ok(good(r) && r.json.script.cast.lydia.id === "Skyrim.esm|0A2C8E" && r.json.check.errors === 0, "read_story", r.text);
  r = await call("list_packs", { pack: PACK });
  ok(good(r) && r.json[0].stories.some((s) => s.id === STORY && s.for === "Man + Woman"), "list_packs", r.text);

  await furniture();

  // ---- resources, prompts
  const res = await rpc("resources/read", { uri: "osv://guide" });
  ok(res.result && /Writing an OStim VN story/.test(res.result.contents[0].text), "resources/read osv://guide");
  const pr = await rpc("prompts/get", { name: "write-story", arguments: { idea: "a walk" } });
  ok(pr.result && pr.result.messages.length === 1, "prompts/get");

  // ---- the same verdict as tools/check-scripts.js
  const cs = spawnSync(process.execPath, [path.join(ROOT, "tools", "check-scripts.js"), PACK_ABS], { encoding: "utf8" });
  ok(cs.status === 0, "tools/check-scripts.js passes the pack", cs.stdout + cs.stderr);
  JSON.parse(fs.readFileSync(path.join(PACK_ABS, STORY + ".json"), "utf8"));
}

// ---- every argument a description or the guide shows is one the tool's schema takes, and every argument is explained
async function schemas(tools) {
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  /** the JSON objects in a text that are not inside another one, with the text before each */
  function objects(s) {
    const out = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== "{") continue;
      let d = 0, str = false, end = -1;
      for (let j = i; j < s.length && end < 0; j++) {
        const c = s[j];
        if (str) { if (c === "\\") j++; else if (c === '"') str = false; }
        else if (c === '"') str = true; else if (c === "{") d++; else if (c === "}" && !--d) end = j;
      }
      if (end < 0) continue;
      try { out.push({ o: JSON.parse(s.slice(i, end + 1)), before: s.slice(Math.max(0, i - 40), i) }); i = end; } catch (e) { /* not JSON: look inside */ }
    }
    return out;
  }
  const bad = [];
  function scan(where, text, own) {
    for (const { o, before } of objects(text)) {
      if (!o || Array.isArray(o)) continue;
      const m = /([a-z_]+)\s*$/.exec(before), named = m && by[m[1]];
      const t = named || own;
      if (!t) continue;
      const props = t.inputSchema.properties, keys = Object.keys(o);
      // an object in a tool's own text is a call when most of its keys are arguments (else it is a field's value)
      if (!named && (keys.filter((k) => props[k]).length * 2 < keys.length || /"[a-z_]+":\s*$/.test(before))) continue;
      const unknown = keys.filter((k) => !props[k]);
      if (unknown.length) bad.push(`${where}: ${t.name} ${JSON.stringify(o).slice(0, 80)} has ${unknown.join(", ")}`);
    }
  }
  for (const t of tools) scan(t.name, t.description, t);
  scan("guide", (await call("guide", { topic: "all" })).text, null);
  ok(!bad.length, "every call in the descriptions and the guide uses arguments the schema takes", bad.join("\n"));
  const quiet = [];
  for (const t of tools) for (const [k, p] of Object.entries(t.inputSchema.properties)) if (!p.description && !t.description.includes(k)) quiet.push(`${t.name}.${k}`);
  ok(!quiet.length, "every argument is explained (its own description or the tool's)", quiet.join(", "));
  // the fields a description lists are the ones the tool takes
  const D = require("./data.js"), cc = D.CheckCore();
  const eb = by.edit_beat, f = /Fields for "set": ([^.]*)\./.exec(eb.description)[1].split(", ").map((x) => x.replace(/ \(.*\)$/, ""));
  ok(f.length === cc.BEAT_KEYS.length && f.every((k) => cc.BEAT_KEYS.includes(k)), "edit_beat lists every beat field it takes", f.join(","));
  const sf = /\(whole values\): (.*)$/.exec(by.edit_story.inputSchema.properties.set.description)[1].split(", ");
  const takes = cc.SCRIPT_KEYS.filter((k) => k !== "beats" && k !== "pack");
  ok(sf.length === takes.length && sf.every((k) => takes.includes(k)), "edit_story lists every story field it takes", sf.join(","));
  // the guide's faces are the ones the checker knows (view/js/actions.js), and it says what to do without an exact one
  const Act = require(path.join(ROOT, "vendor", "ostimvn-core", "overlay", "js", "actions.js")), gf = (await call("guide", { topic: "features" })).text;
  ok(Act.EXPRESSIONS.every((x) => new RegExp("\\b" + x + "\\b").test(gf.slice(gf.indexOf("Emotions and faces")))) && /closest/.test(gf) && /smug/.test(gf), "guide: every expression name, the emotions and the closest-one rule", Act.EXPRESSIONS.join(","));
  // climax "now" on a beat with no sex in its scene: a hint (warning), with "allow" only when no sex comes after
  const sd = { K: { actors: [{ intendedSex: "male" }, { intendedSex: "female" }], actions: ["kissing"] }, X: { actors: [{ intendedSex: "male" }, { intendedSex: "female" }], actions: ["vaginalsex"] } };
  const mk = (b2, b3) => ({ "osvtest-c": { title: "c", pairing: "MF", start: "a", beats: { a: { scene: "K", say: [{ who: "partner", text: "Hi." }], climax: { player: "hold" }, next: "b" }, b: Object.assign({ scene: "X", say: [{ who: "partner", text: "Yes." }], next: "c" }, b2), c: Object.assign({ scene: "K", say: [{ who: "partner", text: "There." }], end: true }, b3) } } });
  const hint = (sc) => cc.check(sc, { scenes: sd }).items.filter((x) => /has no sex/.test(x.msg));
  const h1 = hint(mk({}, { climax: { player: "now" } })), h2 = hint(mk({ climax: { player: "allow" } }, {})), h3 = hint(mk({}, { climax: { player: "allow" } }));
  ok(h1.length === 1 && h1[0].level === "warn" && h1[0].beatId === "c" && !h2.length && h3.length === 1, "check: climax now/allow on a beat without sex is a warning; on the sex beat it is fine", JSON.stringify([h1, h2, h3]));
  const outfit = (undress, later = {}, setup) => {
    const scripts = mk({ undress }, later);
    scripts["osvtest-c"].setup = setup;
    return cc.check(scripts, { scenes: sd }).items.filter((item) => item.msg.startsWith("In Skyrim the body slot"));
  };
  const bottomOnly = outfit({ player: ["bottom", "feet"] }, { undress: { partner: "top" }, dress: "all" });
  ok(bottomOnly.length === 1 && bottomOnly[0].level === "warn" && bottomOnly[0].beatId === "b" && /player/.test(bottomOnly[0].where),
    "check: another actor's undress and dress all do not cover bottom-only outfit removal", JSON.stringify(bottomOnly));
  ok(!outfit(["top", "bottom"]).length && !outfit({ player: "bottom" }, { undress: { player: [32] } }).length &&
    !outfit("bottom", { undress: "all" }).length && !outfit("bottom", {}, { undress: true }).length &&
    !outfit("bottom", { undress: { player: "top", partner: "all" } }).length && outfit("bottom", { undress: { player: "top" } }).length === 1,
  "check: top, slot 32, and all cover their own targets across the story");
  // an ending on the climax, or an afterglow with only the narrator: a hint; an afterglow where they talk: none
  const mkE = (b, c) => ({ "osvtest-e": { title: "e", pairing: "MF", start: "a", beats: { a: { scene: "K", say: [{ who: "partner", text: "Hi." }], climax: { player: "hold" }, next: "b" },
    b: Object.assign({ scene: "X", say: [{ who: "partner", text: "Now." }], climax: { player: "now" } }, b), ...(c ? { c: Object.assign({ scene: "K", end: true }, c) } : {}) } } });
  const afterHint = (x) => /^the story ends on the climax|^the afterglow '/.test(x.msg);
  const after = (sc) => cc.check(sc, { scenes: sd }).items.filter(afterHint);
  const e1 = after(mkE({ end: true })), e2 = after(mkE({ next: "c" }, { say: [{ who: "narrator", text: "Quiet." }] })), e3 = after(mkE({ next: "c" }, { say: [{ who: "partner", text: "Stay." }] }));
  ok(e1.length === 1 && e1[0].beatId === "b" && e1[0].level === "warn" && e2.length === 1 && e2[0].beatId === "c" && !e3.length, "check: an ending on the climax or a silent afterglow is a hint; an afterglow with talk is not", JSON.stringify([e1, e2, e3]));
  const watch = { "osvtest-watch": { title: "Watch", watch: true, pairing: "MF", cast: { host: {}, guest: {} }, start: "a", beats: {
    a: { scene: "X", say: [{ who: "narrator", text: "You wait by the door." }], climax: "now", next: "b" },
    b: { scene: "K", say: [{ who: "host", text: "Stay." }], next: "c" },
    c: { say: [{ who: "guest", text: "I will." }], end: true },
  } } };
  const issues = cc.check(watch, { scenes: sd }).items.filter((x) => x.level === "error" || afterHint(x));
  ok(!issues.length, "check: a watch story can continue after climax now to an afterglow ending with talk", JSON.stringify(issues));
  // a speed the scene doesn't have
  const sdS = Object.assign({ S1: { actors: [{ intendedSex: "male" }, { intendedSex: "female" }], actions: ["kissing"], speeds: 1 } }, sd);
  const sp = (v) => cc.check({ "osvtest-s": { title: "s", pairing: "MF", start: "a", beats: { a: { scene: "S1", speed: v, say: [{ who: "partner", text: "Hi." }], end: true } } } }, { scenes: sdS }).items.filter((x) => /^speed \d/.test(x.msg));
  ok(sp(2).length === 1 && sp(2)[0].level === "warn" && /one speed \(0\)/.test(sp(2)[0].msg) && !sp(0).length, "check: a speed above the scene's speeds is a warning", JSON.stringify(sp(2)));
  // three people, two of one sex: the player's slot pinned with setup.positions, else a hint
  const three = (setup) => cc.check({ "osvtest-3": { title: "3", pairing: "MFF", setup, start: "a", beats: { a: { say: [{ who: "partner", text: "Hi." }], end: true } } } }, {}).items.filter((x) => /player fits \d slots/.test(x.msg));
  ok(three(undefined).length === 1 && /female player fits 2 slots/.test(three(undefined)[0].msg) && !three({ positions: ["partner", "partner2", "player"] }).length && !three({ dominant: ["player"] }).length,
    "check: a three-person story with two slots of one sex and no positions for the player is a hint", JSON.stringify(three(undefined)));
  // the bench marks a provider's content filter as blocked, not a model failure
  const B = require(path.join(ROOT, "tools", "mcp-bench", "bench.js"));
  ok(B.isBlocked({ error: 'exit 1: {"type":"error","error":{"name":"provider.content-filter","data":{"message":"Provider blocked the response"}}}' }) && B.isBlocked({ error: "OpenRouter 403: Your chosen model requires moderation and your input was flagged" }) && !B.isBlocked({ error: "exit 1: timeout" }) && !B.isBlocked({}),
    "mcp-bench: content-filter and moderation errors count as provider blocks");
  const md = B.summaryMd({ name: "t", adapter: "opencode", model: "m", data: "real", index: "x", date: "d" }, [{ scenario: "dense-a", score: { built: false }, usage: { tokens_in: 1, tokens_out: 0, cost_usd: 0 }, ms: 1, turns: 2, blocked: 2 }]);
  ok(/\| dense-a \| no \| 2\/2 turns \|/.test(md) && /Provider-blocked: dense-a \(2 of 2 turns\)/.test(md) && /not model failures/.test(md), "mcp-bench: results.md says the run was provider-blocked", md);
}

// ---- tool calls run one at a time, in order (the protocol's queue; the same code runs in the Studio page)
async function inOrder() {
  const { makeProtocol } = require(path.join(ROOT, "web", "js", "mcp", "protocol.js"));
  let state = [];
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 10));
  const schema = { type: "object", properties: { v: { type: "integer" } }, required: [] };
  const TOOLS = [{ name: "push", description: "", inputSchema: schema, handler: async (a) => { const s = state.slice(); await tick(); s.push(a.v); await tick(); state = s; return { text: "ok" }; } },
    { name: "fail", description: "", inputSchema: schema, handler: async () => { await tick(); throw new Error("boom"); } },
    { name: "read", description: "", inputSchema: schema, handler: async () => ({ text: JSON.stringify(state) }) }];
  const P = makeProtocol({ TOOLS, UserError: class extends Error {} });
  const rs = await Promise.all([1, 2, 3].map((v) => P.callTool("push", { v })).concat([P.callTool("fail", {}), P.callTool("push", { v: 4 }), P.callTool("read", {})]));
  ok(JSON.stringify(state) === "[1,2,3,4]" && rs[3].isError && rs[5].content[0].text === "[1,2,3,4]", "calls at once run one after the other, in order (a failing one does not stop the rest)", JSON.stringify(state));
}

// ---- noBack edits and checker diagnostics, with no installed scenes needed
async function noBack() {
  const a = { pack: QPACK, story: "osvtest-talk" };
  let r = await call("add_beat", { ...a, id: "result", after: "a", noBack: true, lines: [{ who: "narrator", text: "Done." }] });
  ok(good(r) && r.json.story.some((l) => /\[result\].*noBack true/.test(l)), "add_beat saves noBack true", r.text);
  r = await call("edit_beat", { ...a, beat: "result", set: { noBack: false } });
  ok(good(r) && r.json.story.some((l) => /\[result\].*noBack false/.test(l)), "edit_beat saves noBack false", r.text);
  r = await call("add_beat", { ...a, id: "later", after: "result", noBack: null, lines: [{ who: "narrator", text: "Later." }] });
  ok(good(r) && r.json.story.some((l) => /\[later\]/.test(l) && !/noBack/.test(l)), "add_beat treats noBack null as absent", r.text);
  r = await call("edit_beat", { ...a, beat: "result", set: { noBack: "true" }, allow_errors: true });
  ok(r.isError && /noBack must be true or false/.test(r.text), "edit_beat rejects a string for noBack", r.text);
  r = await call("edit_beat", { ...a, beat: "a", set: { noBack: true } });
  ok(good(r) && r.json.check.items.some((i) => i.level === "warn" && /noBack has no effect on the start beat/.test(i.msg)), "checker warns when noBack on the start beat is redundant", r.text);
  const cc = require(path.join(ROOT, "web/js/check-core.js"));
  const story = { title: "History", start: "a", beats: { a: { noBack: true, next: "b" }, b: { choices: [{ text: "Again", next: "a" }, { text: "Finish", next: "end" }] }, end: { noBack: 1, end: true } } };
  const issues = cc.check({ "history-test": story }, {}).items.filter((i) => /noBack/.test(i.msg));
  ok(issues.length === 1 && /must be true or false/.test(issues[0].msg), "checker rejects non-boolean noBack and the start beat boundary can matter on a loop", issues);
}

async function portraitEmotions() {
  const a = { pack: QPACK, story: "osvtest-warm", beat: "a" };
  const emotions = { atronach: "happy", player: "pack-specific_emotion" };
  let r = await call("add_line", { ...a, who: "narrator", text: "The atronach flares up.", emotions });
  ok(good(r), "add_line accepts narrator portrait emotions for a role and the player", r.text);
  r = await call("read_story", { pack: a.pack, story: a.story });
  ok(JSON.stringify(r.json?.script.beats.a.say.at(-1).emotions) === JSON.stringify(emotions), "read_story retains both actor emotions", r.text);
  r = await call("edit_beat", { ...a, set: { say: [{ who: "player", text: "Easy there.", emotions: { atronach: "default" } }] } });
  ok(good(r), "edit_beat accepts portrait emotions in say", r.text);
  r = await call("read_story", { pack: a.pack, story: a.story });
  ok(r.json?.script.beats.a.say[0].emotions?.atronach === "default", "edit_beat retains the default reset", r.text);
  r = await call("add_line", { ...a, who: "narrator", text: "Quiet.", emotions: { nobody: "Happy Face" } });
  ok(r.isError && /unknown portrait actor 'nobody'/.test(r.text) && /portrait emotion name/.test(r.text), "MCP rejects an unknown actor and malformed emotion name", r.text);

  const story = r => ({ title: "Portraits", start: "a", beats: { a: { say: [{ who: "narrator", text: "Quiet.", emotions: r }], end: true } } });
  const cc = require(path.join(ROOT, "web/js/check-core.js"));
  const bad = cc.check({ "portrait-test": story({ narrator: "happy", player: 42 }) }, {}).items;
  const shape = cc.check({ "portrait-test": story(["happy"]) }, {}).items;
  ok(bad.some((i) => i.level === "error" && /unknown portrait actor 'narrator'/.test(i.msg)) &&
    bad.some((i) => i.level === "error" && /portrait emotion name/.test(i.msg)) &&
    shape.some((i) => i.level === "error" && /emotions must be/.test(i.msg)), "checker catches invalid portrait actor, emotion and map");

  const st = require(path.join(ROOT, "web/js/script-text.js"));
  const scripts = { "portrait-test": story(emotions) };
  const plain = st.toText(scripts);
  const imported = st.fromText(plain, {});
  ok(plain.includes('@line {"emotions":') && JSON.stringify(imported.scripts["portrait-test"]?.beats.a.say[0].emotions) === JSON.stringify(emotions),
    "script text round-trips portrait emotions through @line", plain);
  const translated = st.toText(scripts, { lang: "de" });
  const changed = st.fromText(translated.replace("pack-specific_emotion", "happy"), scripts, { lang: "de" });
  ok(changed.report.some((i) => i.level === "error" && /@line/.test(i.msg)), "translation import guards portrait emotions as line metadata", JSON.stringify(changed.report));
}

// ---- quests (docs/quests.md): need no installed scenes, so they run everywhere. The story is written as a file
async function quests() {
  fs.mkdirSync(QPACK_ABS, { recursive: true });
  fs.writeFileSync(path.join(QPACK_ABS, "pack.json"), JSON.stringify({ id: QPACK_ID, name: "MCP quest test", author: "test" }, null, 2) + "\n");
  fs.writeFileSync(path.join(QPACK_ABS, "talks.json"), JSON.stringify({ "osvtest-talk": { title: "A talk", trigger: ["manual", "quest"], pairing: "MF", start: "a",
    beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hello, {player}." }], end: true } } },
    "osvtest-talk-ff": { versionOf: "osvtest-talk", pairing: "FF", start: "book-group",
      beats: { "book-group": { scene: "OStim2PStandingApartFF", say: [{ who: "partner", text: "Shall we read together?" }], end: true } } },
    "osvtest-warm": { title: "Warm hands", trigger: ["manual", "quest"], pairing: [{ sex: "F" }, { type: "atronachflame", sex: "M" }], cast: { atronach: {} }, start: "a",
      beats: { a: { scene: "OCrAtronachFlameIdleFX", say: [{ who: "narrator", text: "{atronach} crackles softly." }], end: true } } },
    // a story with choices that set flags, and OStim features (clothes, face, excitement, climax, onClimax)
    "osvtest-choose": { title: "A choice", trigger: ["manual", "quest"], pairing: "MF", start: "a", onClimax: { partner: "after" },
      beats: {
        a: { scene: "OStim2PStandingApartMF", undress: { partner: ["top", "hands"] }, expression: "kiss", excitement: { partner: 40, player: 30 }, climax: { player: "hold" },
          say: [{ who: "partner", text: "Well?", expression: "moan" }], choices: [{ text: "Kiss her", next: "kiss", sets: { "osvtest.kissed": 1 }, requires: { flags: { "osvtest.skip-kiss": 0 } } }, { text: "Just talk", next: "talk" }] },
        kiss: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Mm." }], next: "after" },
        talk: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Fine." }], sets: { "osvtest.talked": 1 }, end: true },
        after: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Again soon." }], end: true } } } }, null, 2) + "\n");
  let r = await call("new_quest", { pack: QPACK, quest: "favor", title: "A Favor", stages: [
    { stage: 10, journal: "Lydia wants a word.", objectives: [{ text: "Talk to Lydia", target: "Lydia" }] },
    { stage: 20, journal: "We talked.", complete: true }] });
  ok(good(r) && r.json.ok && r.json.actors[0].key === "lydia" && r.json.actors[0].ref === "Skyrim.esm|0A2C94" && r.json.actors[0].kind === "human", "new_quest: quests.json with Lydia (id and placed ref)", r.text);
  ok(good(r) && r.json.actors[0].nearby_key === path.basename(QPACK_ABS) + ":lydia", "quest actor summaries show the pack-qualified Papyrus lookup key", r.text);
  ok(JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "pack.json"), "utf8")).api === 2, "new_quest sets pack.json \"api\": 2");
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "bad-result", npc: "lydia", say: "Test?", reply: "Test.", story: "osvtest-talk",
    on_end: { resultFlags: { "osvtest.command": "+1" } } });
  ok(r.isError && /signed 32-bit integer/.test(r.text), "the checker refuses relative changes in resultFlags", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "clashing-result", npc: "lydia", say: "Test?", reply: "Test.", story: "osvtest-talk",
    on_end: { resultFlags: { "osvtest.command": 100 } }, endings: { a: { resultFlags: { "OSVtest.command": 300 } } } });
  ok(r.isError && /without ASCII uppercase letters/.test(r.text), "the checker refuses case-only result conflicts across onEnd and endings", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "evening", npc: "lydia", say: "A word?", reply: "Of course.", story: "osvtest-talk", follow: false,
    when: { stage: 10, hour: "18-4", pairing: "mf", flags: { "osvtest.ok": ">=1" } }, on_end: { stage: 20, flags: { "osvtest.done": 1 } } });
  ok(good(r) && r.json.check.errors === 0 && r.json.conditions.includes("the player is male") && /18:00/.test(r.json.in_words), "add_start with time, pairing and flags", r.text);
  const savedStart = JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "quests.json"), "utf8")).quests.favor.starts.find((st) => st.id === "evening");
  ok(savedStart.follow === false, "add_start persists the Follow me opt-out");
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "evening", npc: "lydia", say: "x", reply: "y" });
  ok(r.isError && /already/.test(r.text) && /FIX:/.test(r.text), "add_start refuses a second 'evening'", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "other", npc: "lydia", say: "x", reply: "y", story: "no-such-story" });
  ok(r.isError && /no story 'no-such-story'/.test(r.text), "add_start refuses a story the pack doesn't have", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "other", npc: "lydia", say: "x", reply: "y", when: { pairing: "MM" }, on_end: { complete: true } });
  ok(r.isError && /never happens/.test(r.text), "add_start refuses two men with Lydia (a check error)", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", hour: 20, flags: { "osvtest.ok": 1 }, talk: [{ quest: "favor", start: "evening" }] });
  const last = good(r) && r.json.steps[r.json.steps.length - 1];
  ok(good(r) && r.json.steps[0].lines[0].shown && last.journal[0].completed && r.json.flags["osvtest.done"] === 1, "preview_quest: the line shows, the story ends, the quest completes", r.text);
  r = await call("critic", { pack: QPACK, story: "osvtest-talk", request: "a short hello, nothing else" });
  ok(good(r) && /# Critic brief: /.test(r.text) && /The user decides/.test(r.text) && /Hello, \{player\}\./.test(r.text) && /a short hello, nothing else/.test(r.text) && /## What the checker says/.test(r.text),
    "critic: the rules, the user's request, the story's lines in full and the checker's items", r.text);
  r = await call("critic", { pack: QPACK, story: "no-such-story" });
  ok(r.isError && /FIX:/.test(r.text), "critic: an unknown story is refused with a fix", r.text);
  r = await call("guide", { topic: "critic" });
  ok(good(r) && /The user decides/.test(r.text) && /Must fix/.test(r.text), "guide topic critic", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "F", hour: 12, talk: [{ quest: "favor", start: "evening" }] });
  ok(good(r) && r.json.steps[1].shown === false && r.json.steps[1].why_not.length >= 2, "preview_quest: a woman at noon without the flag gets no line", r.text);
  r = await call("edit_quest", { pack: QPACK, quest: "favor", set: { title: "A Small Favor" }, add_stage: { stage: 15, journal: "Lydia will think about it." } });
  ok(good(r) && r.json.quests[0].title === "A Small Favor" && r.json.quests[0].stages.length === 3, "edit_quest: title and a stage", r.text);
  // a creature actor: Ember is a flame atronach (OStim type "atronachflame"); a creature can't be talked to, its start is a prompt
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "warm", npc: "Ember", actor_type: "atronachflame", how: "talk", say: "Hello?", reply: "Crackle." });
  ok(r.isError && /creature/.test(r.text) && /interact/.test(r.text), "add_start refuses Talk to with a creature", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "warm", npc: "Ember", actor_type: "atronachflame", prompt: "Warm", story: "osvtest-warm", when: { stage: 10, pairing: "MF" } });
  ok(r.isError && /player's sex/.test(r.text), "add_start refuses a human pairing with a creature", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "warm", npc: "Ember", actor_type: "atronachflame", prompt: "Warm", story: "osvtest-warm", when: { stage: 10, pairing: "woman" }, on_end: { flags: { "osvtest.warmed": "+1" } } });
  ok(good(r) && r.json.how === "interact" && r.json.actor.type === "atronachflame" && r.json.check.errors === 0 && r.json.conditions.includes("the player is female")
    && r.json.conditions.includes("the quest is running") && /Interact with Ember \(flame atronach\): Warm/.test(r.json.in_words), "add_start: an Interact start on a flame atronach, for a female player", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "F", talk: [{ quest: "favor", start: "warm" }] });
  const warm = good(r) && r.json.steps[0].lines.find((x) => x.start === "warm");
  ok(warm && warm.shown && warm.how === "interact" && warm.prompt === "Warm" && warm.plays === "osvtest-warm" && r.json.flags["osvtest.warmed"] === 1, "preview_quest: the prompt shows for a woman and plays the creature version", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M" });
  ok(good(r) && r.json.steps[0].lines.find((x) => x.start === "warm").shown === false, "preview_quest: not for a man", r.text);
  // a story's choices: preview_quest follows them, applies their flags and reports what each beat does in game
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "ask", npc: "lydia", say: "Can I ask you something?", reply: "Ask.", story: "osvtest-choose", topic_priority: 0, when: { stage: 10, pairing: "mf" } });
  ok(good(r) && r.json.check.errors === 0, "add_start: a start whose story has choices", r.text);
  // endings: more end effects per end beat (a stage per ending, affection with the actor's name)
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "ask", npc: "lydia", say: "Can I ask you something?", reply: "Ask.", story: "osvtest-choose", when: { stage: 10, pairing: "mf" },
    endings: { after: { stage: 20, affection: { Lydia: "+1" } }, talk: { stage: 15 } }, replace: true });
  const qAsk = () => JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "quests.json"), "utf8")).quests.favor.starts.find((x) => x.id === "ask");
  let qa = qAsk();
  ok(good(r) && r.json.check.errors === 0 && qa.endings && qa.endings.after.affection.lydia === "+1" && qa.endings.talk.stage === 15, "add_start: endings per end beat, affection by the actor's key", r.text + JSON.stringify(qa));
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "ask", npc: "lydia", say: "Can I ask you something?", reply: "Ask.", story: "osvtest-choose", when: { stage: 10, pairing: "mf" }, replace: true });
  qa = qAsk();
  ok(good(r) && qa.endings && qa.endings.talk.stage === 15, "add_start: a replace without endings keeps them", JSON.stringify(qa));
  ok(qa.topicPriority === 0, "add_start: an explicit priority of zero survives replacement", JSON.stringify(qa));
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "ask", npc: "lydia", say: "Can I ask you something?", reply: "Ask.", story: "osvtest-choose", when: { stage: 10, pairing: "mf" }, endings: {}, topic_priority: null, replace: true });
  ok(good(r) && !Object.hasOwn(qAsk(), "topicPriority"), "add_start: null restores automatic priority", JSON.stringify(qAsk()));
  ok(good(r) && !qAsk().endings, "add_start: endings {} removes them", JSON.stringify(qAsk()));
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask", choices: ["Kiss her"] }] });
  let st = good(r) && r.json.steps[1].story;
  ok(st && st.path === "a -> kiss -> after" && st.ended && r.json.flags["osvtest.kissed"] === 1 && !("osvtest.talked" in r.json.flags) && /0 "Kiss her"/.test(st.steps[0].choice),
    "preview_quest: choices [\"Kiss her\"] takes that choice, sets its flag", r.text);
  const eff = st ? st.steps[0].effects.join(" | ") : "";
  ok(/Partner: takes off top, hands/.test(eff) && /Face: kiss/.test(eff) && /Excitement: Partner 40, Player 30/.test(eff) && /Climax held for Player/.test(eff) && /When Partner climaxes: goes to after/.test(eff) && st.steps[0].faces[0] === "Face (Partner): moan",
    "preview_quest: the story's effects in words (clothes, face, excitement, climax, onClimax)", eff);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask", choices: [1] }] });
  st = good(r) && r.json.steps[1].story;
  ok(st && st.path === "a -> talk" && r.json.flags["osvtest.talked"] === 1 && !("osvtest.kissed" in r.json.flags), "preview_quest: choices [1] takes the second choice and its beat's flags", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask" }] });
  st = good(r) && r.json.steps[1].story;
  ok(st && st.path === "a -> kiss -> after" && st.notes && /first choice/.test(st.notes[0]), "preview_quest: no choices takes the first, and says so", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask", choices: [{ climax: "player" }, { climax: "partner" }] }] });
  st = good(r) && r.json.steps[1].story;
  ok(st && st.path === "a -> after" && /climax held/.test(st.steps[0].climax[0]) && /Partner climaxes: goes to after/.test(st.steps[0].climax[1]), "preview_quest: a held climax does nothing, the partner's follows onClimax", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask", choices: ["Dance"] }] });
  ok(r.isError && /no choice "Dance"/.test(r.text) && /Kiss her/.test(r.text), "preview_quest: a choice the beat doesn't have is an error that lists the choices", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", flags: { "osvtest.skip-kiss": 1 }, talk: [{ quest: "favor", start: "ask", choices: [1] }] });
  st = good(r) && r.json.steps[1].story;
  ok(st && st.path === "a -> talk" && /^1 "Just talk"/.test(st.steps[0].choice) && r.json.flags["osvtest.talked"] === 1,
    "preview_quest keeps the authored index and flags when choice 0 is hidden", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", flags: { "osvtest.skip-kiss": 1 }, talk: [{ quest: "favor", start: "ask", choices: ["Kiss her"] }] });
  ok(r.isError && /choice 0.*is hidden because its requirements fail/.test(r.text),
    "preview_quest explains when the requested choice text names a hidden choice", r.text);
  r = await call("edit_beat", { pack: QPACK, story: "osvtest-choose", beat: "kiss", set: {
    next: [{ beat: "after", requires: { flags: { "osvtest.allow-end": 1 } } }],
  } });
  ok(good(r), "preview_quest stopped-route fixture", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "M", talk: [{ quest: "favor", start: "ask", choices: [0] }] });
  const stopped = good(r) && r.json.steps[1];
  ok(stopped && stopped.plays === "osvtest-choose" && !stopped.story.ended && /stopped at 'kiss'/.test(stopped.note) &&
    stopped.story.notes.some((n) => /no next requirement passed/.test(n)) && !/no story can play/.test(stopped.step),
    "preview_quest distinguishes a stopped story from a refused start", r.text);
  r = await call("edit_quest", { pack: QPACK, quest: "favor", remove_start: "ask" });
  if (!good(r)) { const q = JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "quests.json"), "utf8")); q.quests.favor.starts = q.quests.favor.starts.filter((x) => x.id !== "ask"); fs.writeFileSync(path.join(QPACK_ABS, "quests.json"), JSON.stringify(q, null, 2)); }
  r = await call("list_quests", { pack: QPACK });
  ok(good(r) && r.json[0].quests[0].starts[0].id === "evening" && r.json[0].check.errors === 0, "list_quests", r.text);
  r = await call("check", { pack: QPACK });
  ok(good(r) && r.json.errors === 0 && r.json.items.some((i) => /quests\.json/.test(i.where) && /stage 15/.test(i.where)), "check includes the quests (stage 15 is never set: a warning)", r.text);
  r = await call("add_start", { pack: QPACK, quest: "favor", id: "evening", npc: "lydia", say: "A word?", reply: "Of course.", story: "osvtest-talk",
    when: { stage: 10, flags: { "osvtest.ok": ">=1" } }, on_end: { stage: 20, resultFlags: { "osvtest.command": 100, "osvtest.marker": 3 } },
    endings: { "BOOK-GROUP": { stage: 15, resultFlags: { "osvtest.command": 300 } }, missing: {} }, replace: true });
  ok(good(r) && r.json.check.errors === 0, "add_start accepts a version-only ending and a warning for an unknown ending", r.text);
  r = await call("preview_quest", { pack: QPACK, player_sex: "F", flags: { "osvtest.ok": 1, "osvtest.command": 7 },
    talk: [{ quest: "favor", start: "evening", result: "stopped" }, { quest: "favor", start: "evening" }] });
  ok(good(r) && r.json.steps[1].result_flags == null && r.json.steps[2].result_flags?.["osvtest.command"] === 300 &&
    r.json.steps[2].result_flags?.["osvtest.marker"] === 3 && r.json.flags["osvtest.command"] === 7,
    "preview_quest delivers merged result flags only on completion without changing saved flags", r.text);
  ok(good(r) && r.json.steps[2].plays === "osvtest-talk-ff" && r.json.steps[2].journal[0].stage === 15, "preview_quest applies the played version's ending", r.text);
  r = await call("export_esp", { pack: QPACK });
  const espFile = path.join(QMOD_ABS, "OSVQ_" + QPACK_ID.split("-").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("") + ".esp");
  ok(good(r) && r.json.lint === "clean" && fs.existsSync(espFile) && r.json.files.length === 2, "export_esp writes the plugin and the SEQ file", r.text);
  const saved = JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "quests.json"), "utf8"));
  ok(saved.quests.favor.fids && saved.quests.favor.starts[0].fids.gate && saved.nextFormId, "export_esp saves the form ids back to quests.json", JSON.stringify(saved));
  ok(saved.quests.favor.starts[0].endings?.["BOOK-GROUP"]?.stage === 15 && saved.quests.favor.starts[0].endings?.missing, "export_esp preserves version-only and unmatched ending keys", JSON.stringify(saved));
  const Esp = require(path.join(ROOT, "web/js/esp.js"));
  const first = fs.existsSync(espFile) ? fs.readFileSync(espFile) : Buffer.alloc(0);
  const parsed = Esp.parse(new Uint8Array(first));
  ok(!parsed.errors.length && parsed.tes4.header.light && Esp.lint(parsed, { light: true }).length === 0, "the plugin parses, is light and lints clean");
  const perk = Esp.describe(parsed).find((x) => x.type === "PERK");
  ok(perk && perk.entries.length === 1 && perk.entries[0].word === "Warm" && perk.entries[0].tabs === 2 && saved.quests.favor.fids.perk && saved.quests.favor.starts.find((s) => s.id === "warm").fids.effect,
    "export_esp: the Interact start is a perk entry (Activate, 2 condition tabs) with its spell and effect", JSON.stringify(perk));
  r = await call("export_esp", { pack: QPACK });
  ok(good(r) && fs.existsSync(espFile) && Buffer.compare(first, fs.readFileSync(espFile)) === 0, "a second export gives the same bytes (stable ids)");
  const cs = spawnSync(process.execPath, [path.join(ROOT, "tools", "check-scripts.js"), QPACK_ABS], { encoding: "utf8" });
  ok(cs.status === 0, "tools/check-scripts.js passes the quest pack", cs.stdout + cs.stderr);
  r = await call("edit_quest", { pack: QPACK, quest: "favor", delete: true });
  ok(good(r) && !JSON.parse(fs.readFileSync(path.join(QPACK_ABS, "quests.json"), "utf8")).quests.favor, "edit_quest delete", r.text);
}

// ---- the offline game index (the fixture: OSV_INDEX=fixture) and the quest-building fixes from the model tests
async function gameIndex() {
  let r = await call("list_characters", { query: "camilla" });
  ok(good(r) && r.json.characters.some((c) => c.id === "Skyrim.esm|01347B" && c.name === "Camilla Valerius"), "list_characters finds Camilla Valerius in the offline index", r.text);
  r = await call("find_places", { query: "jorrvaskr" });
  ok(good(r) && r.json.places[0].id === "Skyrim.esm|01F877", "find_places: Jorrvaskr", r.text);
  r = await call("find_quests", { query: "golden claw" });
  ok(good(r) && r.json.quests[0].id === "Skyrim.esm|039645" && r.json.quests[0].stages.some((s) => s.stage === 10 && s.journal), "find_quests: The Golden Claw with its stages", r.text);
  r = await call("find_dialogue", { npc: "Camilla" });
  ok(good(r) && r.json.total === 2 && /Camilla Valerius/.test(r.json.speaker), "find_dialogue: a character's lines", r.text);
  r = await call("find_dialogue", {});
  ok(r.isError && /FIX:/.test(r.text), "find_dialogue needs npc, quest or query", r.text);
}

async function questOrder() {
  const QP = `out/mcp-order-${process.pid}`, QA = path.join(ROOT, QP);
  fs.mkdirSync(QA, { recursive: true });
  fs.writeFileSync(path.join(QA, "pack.json"), JSON.stringify({ id: path.basename(QP), name: "MCP order test", author: "test" }, null, 2) + "\n");
  fs.writeFileSync(path.join(QA, "camilla.json"), JSON.stringify({ "osvtest-camilla": { title: "Camilla", pairing: "MF", cast: { camilla: { id: "Skyrim.esm|01347B" } }, start: "a",
    beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "camilla", text: "Hello, {player}." }], end: true } } } }, null, 2) + "\n");
  try {
    // an id no list knows: refused, not "Skyrim.esm|0F1234 liked that" in the journal
    let r = await call("add_actor", { pack: QP, npc: "Skyrim.esm|0F1234" });
    ok(r.isError && /name is unknown/.test(r.text) && /"name"/.test(r.text), "add_actor refuses an unknown id without a name", r.text);
    // before any quest: the actor comes first, then its name works in new_quest
    r = await call("add_actor", { pack: QP, npc: "Skyrim.esm|01347B", affection: { ranks: { friend: 2 } } });
    ok(good(r) && r.json.actor.key === "camilla-valerius" && r.json.actor.name === "Camilla Valerius" && fs.existsSync(path.join(QA, "quests.json")), "add_actor before any quest: an id gets its name from the index", r.text);
    r = await call("new_quest", { pack: QP, quest: "claw", title: "After the Claw", stages: [{ stage: 10, journal: "Camilla wants to talk.", objectives: [{ text: "Talk to Camilla", target: "Camilla Valerius" }] }, { stage: 20, journal: "Done." }, { stage: 30, journal: "Later.", complete: true }] });
    ok(good(r) && r.json.actors.length === 1 && !r.json.check.items.some((i) => /nothing moves|has no starts/.test(i)) && /normal while building/.test(r.json.check.note || ""), "new_quest: the actor by name; building warnings only counted", r.text);
    r = await call("new_quest", { pack: QP, quest: "other", title: "Other", stages: [{ stage: 10, journal: "x", objectives: [{ text: "Talk to Nobody", target: "Nobody Atall" }] }] });
    ok(r.isError && /add_actor/.test(r.text), "new_quest with an unknown target says to add the actor first", r.text);
    // a story a quest starts gets trigger "quest" (no Play button)
    r = await call("add_start", { pack: QP, quest: "claw", id: "talk", npc: "Camilla Valerius", say: "A word?", reply: "Yes.", story: "osvtest-camilla", when: { stage: 10, pairing: "MF" }, on_end: { stage: 20 } });
    const story = JSON.parse(fs.readFileSync(path.join(QA, "camilla.json"), "utf8"))["osvtest-camilla"];
    ok(good(r) && story.trigger === "quest" && r.json.did && /trigger "quest"/.test(r.json.did[0]), "add_start sets an unset trigger to \"quest\"", r.text);
    // replace
    r = await call("add_start", { pack: QP, quest: "claw", id: "talk2", npc: "Camilla Valerius", say: "x", reply: "y", story: "osvtest-camilla", when: { stage: 10, pairing: "MF" }, replace: true });
    ok(r.isError && /no start 'talk2' to replace/.test(r.text) && /talk/.test(r.text), "add_start replace with an id that isn't there: says which ids are", r.text);
    r = await call("add_start", { pack: QP, quest: "claw", id: "talk2", npc: "Camilla Valerius", say: "Again?", reply: "Yes.", story: "osvtest-camilla", when: { stage: 10, pairing: "MF" }, on_end: { stage: 20 }, replace: "talk" });
    let q = JSON.parse(fs.readFileSync(path.join(QA, "quests.json"), "utf8")).quests.claw;
    ok(good(r) && q.starts.length === 1 && q.starts[0].id === "talk2" && q.starts[0].say === "Again?", "add_start replace: \"<old id>\" replaces that start", r.text);
    // an event start its own flag condition stops: no "happens again every time"
    r = await call("add_start", { pack: QP, quest: "claw", id: "visit", how: "event", on: "arrive", npc: "Camilla Valerius", story: "osvtest-camilla",
      when: { stage: 20, flags: { "osvtest.visits": "<2" }, where: { places: ["Skyrim.esm|013163"], near: 1500 } }, on_end: { flags: { "osvtest.visits": "+1" } } });
    ok(good(r) && !r.json.check.items.some((i) => /happens again/.test(i)), "an event start its own flag stops: no repeat warning", r.text);
    r = await call("add_start", { pack: QP, quest: "claw", id: "visit2", how: "event", on: "arrive", npc: "Camilla Valerius", story: "osvtest-camilla",
      when: { stage: 20, flags: { "osvtest.night": 1 }, where: { near: 1500 } } });
    ok(good(r) && r.json.check.items.some((i) => /nothing here changes osvtest\.night/.test(i)), "a flag nothing changes: the softer warning names it", r.text);
    // an event start keeps its cooldown (the "N days between two starts" recipe: a clock start with no story)
    r = await call("add_start", { pack: QP, quest: "claw", id: "day", how: "event", on: "hour", at: 6, cooldown: "20", when: { stage: 20 }, on_end: { flags: { "osvtest.days": "+1" } } });
    q = JSON.parse(fs.readFileSync(path.join(QA, "quests.json"), "utf8")).quests.claw;
    ok(good(r) && q.starts.find((s) => s.id === "day").cooldown === 20 && !r.json.check.items.some((i) => /happens again/.test(i)), "an event start keeps its cooldown", r.text);
    for (const [id, stage] of [["journal-one", 20], ["journal-two", 30]]) {
      r = await call("add_start", { pack: QP, quest: "claw", id, how: "event", on: "arrive", parallel_stages: true, when: { stage: 10 }, on_end: { stage } });
      ok(good(r), `add_start: ${id} opens a stage on arrival`, r.text);
    }
    r = await call("preview_quest", { pack: QP, talk: [{ event: "arrive" }] });
    ok(good(r) && r.json.steps[1].journal[0].stage === 30 && r.json.steps[1].log.some((l) => l.includes("journal-one")),
      "preview_quest dispatches every stage-only arrival from the original state", r.text);
    const beforeWait = [{ quest: "claw", start: "talk2" }, { event: "hour", at: 6 }];
    const combined = await call("preview_quest", { pack: QP, talk: [...beforeWait, { wait: 24, event: "hour", at: 6 }] });
    const separate = await call("preview_quest", { pack: QP, talk: [...beforeWait, { wait: 24 }, { event: "hour", at: 6 }] });
    ok(good(combined) && good(separate) && combined.json.flags["osvtest.days"] === 2 &&
      combined.json.flags["osvtest.days"] === separate.json.flags["osvtest.days"],
      "an event combined with waiting checks the expired cooldown just as separate steps do", combined.text);
    r = await call("preview_quest", { pack: QP, hour: 10, talk: [{ wait: 2, event: "wake" }] });
    ok(good(r) && r.json.hour === 12 && r.json.steps[1].log.some((l) => l.includes("2 hours pass")), "waiting still applies when no event starts match", r.text);
    r = await call("preview_quest", { pack: QP, where: { fighting: true }, talk: [{ event: "arrive" }] });
    ok(good(r) && r.json.steps[1].journal[0].stage === 10 && r.json.steps[0].lines.filter((s) => s.how === "event").every((s) => !s.shown),
      "an arrival preview refuses all event starts during combat", r.text);
    const questFile = path.join(QA, "quests.json");
    const { assignIds } = require("../../web/js/quest-core.js");
    const appendFormIds = () => fs.writeFileSync(questFile, JSON.stringify(assignIds(JSON.parse(fs.readFileSync(questFile, "utf8"))).model, null, 2));
    r = await call("add_start", { pack: QP, quest: "claw", id: "old-wake", how: "event", on: "wake", on_end: { stage: 20 } });
    ok(good(r), "author the first wake start", r.text);
    appendFormIds();
    r = await call("add_start", { pack: QP, quest: "claw", id: "new-wake", how: "event", on: "wake", on_end: { stage: 30 } });
    ok(good(r), "append a wake start after assigning the old IDs", r.text);
    const summon = { base: "Skyrim.esm|0204C0", as: "flame" };
    const summonArgs = { pack: QP, quest: "claw", id: "summon-test", how: "event", on: "wake", summon,
      on_end: { summon: [{ ...summon, fx: "none" }], stage: 20 } };
    r = await call("add_start", summonArgs);
    ok(good(r) && JSON.parse(fs.readFileSync(path.join(QA, "pack.json"), "utf8")).api === 4,
      "add_start writes summon and raises the pack API", r.text);
    const { summon: omitted, ...replaceSummon } = summonArgs;
    r = await call("add_start", { ...replaceSummon, on_end: { stage: 30 }, replace: true });
    const patch = await call("edit_quest", { pack: QP, quest: "claw", start: "summon-test", summon: { ...summon, dismiss: "never" } });
    const afterSummon = JSON.parse(fs.readFileSync(questFile, "utf8")).quests.claw.starts.find((x) => x.id === "summon-test");
    ok(good(r) && good(patch) && afterSummon.summon.dismiss === "never" && afterSummon.onEnd.summon[0].fx === "none" && afterSummon.onEnd.stage === 30,
      "MCP replacement and patch keep unedited summon effects", patch.text);
    await call("edit_quest", { pack: QP, quest: "claw", remove_start: "summon-test" });
    const beforeExport = await call("preview_quest", { pack: QP, talk: [{ event: "wake" }] });
    appendFormIds();
    const afterExport = await call("preview_quest", { pack: QP, talk: [{ event: "wake" }] });
    ok(good(beforeExport) && good(afterExport) && beforeExport.json.steps[1].journal[0].stage === 20 &&
      afterExport.json.steps[1].journal[0].stage === 20, "MCP keeps the same winner when the draft receives export IDs", beforeExport.text);
    r = await call("add_start", { pack: QP, quest: "claw", id: "retry", how: "event", on: "script", when: { stage: 10 }, on_end: { stage: 30 } });
    ok(r.isError && /event name/.test(r.text), "a Papyrus event requires a name", r.text);
    r = await call("add_start", { pack: QP, quest: "claw", id: "retry", how: "event", on: "script", event: "forge-retry", when: { stage: 10 }, on_end: { stage: 30 } });
    ok(good(r) && r.json.in_words.includes("forge-retry"), "MCP authors a named Papyrus event", r.text);
    r = await call("preview_quest", { pack: QP, talk: [{ script_event: "other" }, { script_event: "forge-retry" }, { script_event: "forge-retry" }] });
    ok(good(r) && !r.json.steps[1].shown && r.json.steps[2].journal[0].stage === 30 && !r.json.steps[3].shown,
      "a named event dispatches its own eligible start and checks its conditions again on retry", r.text);
    r = await call("preview_quest", { pack: QP, where: { fighting: true }, talk: [{ script_event: "FORGE-RETRY" }] });
    ok(good(r) && !r.json.steps[1].shown && r.json.steps[1].journal[0].stage === 10, "a named event is blocked during combat", r.text);
    r = await call("add_start", { pack: QP, quest: "claw", id: "cool-script", how: "event", on: "script", event: "cool-script", cooldown: "20",
      when: { stage: 10 }, on_end: { flags: { "osvtest.script": "+1" } } });
    ok(good(r), "a named event can have a cooldown", r.text);
    const fired = { script_event: "COOL-SCRIPT" };
    const namedCombined = await call("preview_quest", { pack: QP, talk: [fired, { ...fired, wait: 24 }] });
    const namedSeparate = await call("preview_quest", { pack: QP, talk: [fired, { wait: 24 }, fired] });
    ok(good(namedCombined) && good(namedSeparate) && namedCombined.json.flags["osvtest.script"] === 2 &&
      namedCombined.json.flags["osvtest.script"] === namedSeparate.json.flags["osvtest.script"],
      "named events fold the call's spelling and select after the wait", namedCombined.text);
    for (const journal of ["first-journal", "second-journal"]) {
      r = await call("new_quest", { pack: QP, quest: journal, title: journal, stages: [{ stage: 10, journal: "Start." }, { stage: 20, journal: "Open." }] });
      ok(good(r), "create a journal for the named batch", r.text);
      r = await call("add_start", { pack: QP, quest: journal, id: "open", how: "event", on: "script", event: "dispatch",
        parallel_stages: true, when: { stage: 10 }, on_end: { stage: 20 } });
      ok(good(r), "opt a stage-only start in to the named batch", r.text);
    }
    r = await call("add_start", { pack: QP, quest: "claw", id: "dispatch", how: "event", on: "script", event: "dispatch",
      npc: "Camilla Valerius", story: "osvtest-camilla", when: { stage: 10, where: { near: 1500 } }, endings: { a: { resultFlags: { "osvtest.command": 300 } } } });
    ok(good(r), "the named batch also has a finishing story", r.text);
    r = await call("preview_quest", { pack: QP, talk: [{ script_event: "DISPATCH", result: "stopped" }, { script_event: "dispatch" }] });
    ok(good(r) && r.json.steps[1].journal.filter((q) => q.quest.endsWith("journal") && q.stage === 20).length === 2 &&
      r.json.steps[1].journal.find((q) => q.quest === "claw")?.stage === 10 && !r.json.steps[1].result_flags &&
      r.json.steps[2].result_flags?.["osvtest.command"] === 300,
      "two opted-in stage starts and the matching story run, other names stay idle, and only completion sends its result", r.text);
  } finally { fs.rmSync(QA, { recursive: true, force: true }); }
}

// ---- one furniture per story (docs/reference.md section 10): a mixed story is refused, a bed start sets the furniture
async function furniture() {
  const bad = { "osvtest-mixed": { title: "Mixed", pairing: "MF", start: "a", beats: {
    a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Sit with me." }], next: "b" },
    b: { scene: "OStimBench2PBothSittingMF", say: [{ who: "partner", text: "Now the bed." }], next: "c" },
    c: { scene: "OStimDoubleBedLeft2PBothSittingMF", say: [{ who: "partner", text: "Here." }], end: true } } } };
  let r = await call("write_story", { pack: PACK, file: "mixed.json", scripts: bad });
  ok(r.isError && /mixes furniture/.test(r.text) && /"then"/.test(r.text) && /no furniture/.test(r.text), "write_story refuses standing -> bench -> bed in one story (one furniture per story, then)", r.text);
  r = await call("new_story", { pack: PACK, id: "osvtest-bed", title: "Bed", pairing: "MF", start_scene: "OStimDoubleBedLeft2PBothSittingMF", lines: [{ who: "partner", text: "Come here." }] });
  ok(good(r) && r.json.check.errors === 0 && r.json.did.some((d) => /setup\.furniture: doublebed/.test(d)), "new_story on a bed scene sets setup.furniture", r.text);
  r = await call("add_beat", { pack: PACK, story: "osvtest-bed", id: "bench", after: "start", scene: "OStimBench2PBothSittingMF", lines: [{ who: "partner", text: "x" }] });
  ok(r.isError && /one story plays on one furniture/.test(r.text), "add_beat refuses a bench scene in a bed story", r.text);
  await call("edit_story", { pack: PACK, story: "osvtest-bed", delete: true });
  await goingSomewhere();
  await seatAndSwap();
  await readingHints();
  await jumpsAndRepeats();
}

// add_beat / edit_beat note a scene OStim can't move to from the beat before; check says when nothing changed since
async function jumpsAndRepeats() {
  let r = await call("new_story", { pack: PACK, id: "osvtest-jump", title: "Jump", pairing: "MF", start_scene: "OStim2PStandingApartMF", lines: ["partner: Hi."] });
  ok(good(r), "jumps: new_story", r.text);
  r = await call("add_beat", { pack: PACK, story: "osvtest-jump", id: "hold", after: "start", scene: "OStim2PStandingHoldingMF", lines: ["partner: Closer."] });
  ok(good(r) && !r.json.did.some((d) => /no move from/.test(d)), "add_beat: an OStim move from the beat before: no note", r.text);
  const jump = await call("add_beat", { pack: PACK, story: "osvtest-jump", id: "kneel", after: "hold", scene: "OStim2PKneelingBlowjobMF", lines: ["partner: Down."] });
  const note = jump.json && jump.json.did.find((d) => /no move from 'OStim2PStandingHoldingMF'/.test(d));
  ok(good(jump) && note && /next_scenes .*"to": "OStim2PKneelingBlowjobMF"/.test(note), "add_beat: a jump to a scene OStim can't move to is noted, with next_scenes \"to\"", jump.text);
  r = await call("check", { pack: PACK, story: "osvtest-jump" });
  const r2 = await call("check", { pack: PACK, story: "osvtest-jump" });
  ok(good(r) && !r.json.since_last_check && good(r2) && /no edits since the last check/.test(r2.json.since_last_check || ""), "check: a second check with no edits between says so", r2.text);
  await call("add_line", { pack: PACK, story: "osvtest-jump", beat: "kneel", who: "partner", text: "Good." });
  r = await call("check", { pack: PACK, story: "osvtest-jump" });
  ok(good(r) && !r.json.since_last_check, "check: after an edit, no such note", r.text);
  await call("edit_story", { pack: PACK, story: "osvtest-jump", delete: true });
}

// a move to other furniture mid-story (move_to): the beat ends the story, a story on that furniture with the same people
// goes on there (then); next_scenes lists the furniture and the steps between two scenes
async function goingSomewhere() {
  let r = await call("new_story", { pack: PACK, id: "osvtest-go", title: "Go", pairing: "MF", partner: "Lydia", start_scene: "OStim2PStandingApartMF", lines: ["lydia: Sit with me?"] });
  ok(good(r), "goingSomewhere: new_story", r.text);
  r = await call("add_beat", { pack: PACK, story: "osvtest-go", id: "to-bench", after: "start", lines: ["lydia: Over here."], move_to: { furniture: "bench", lines: ["lydia: Better."] } });
  const made = r.json && r.json.did.find((d) => /made the story 'osvtest-go-bench' on a bench/.test(d));
  ok(good(r) && r.json.scene_shows && Object.keys(r.json.scene_shows).some((k) => /^OStimBench/.test(k)), "the reply says what the new story's scene shows", r.text);
  ok(good(r) && made && r.json.check.errors === 0 && /add_beat .*osvtest-go-bench/.test(r.json.next_step), "add_beat move_to: ends the beat with a move and makes the bench story", r.text);
  const rs = await call("read_story", { pack: PACK, story: "osvtest-go-bench" });
  const ch = rs.json && rs.json.script;
  ok(ch && ch.trigger === "quest" && ch.setup.furniture.type === "bench" && ch.cast.lydia && /^OStimBench/.test(ch.beats.start.scene) && ch.beats.start.say[0].text === "Better.",
    "the bench story: the same cast, trigger quest, setup.furniture bench, a bench scene, the given lines", rs.text);
  const go = await call("read_story", { pack: PACK, story: "osvtest-go" });
  ok(go.json && go.json.script.beats["to-bench"].end && go.json.script.beats["to-bench"].then.story === "osvtest-go-bench" && go.json.script.beats["to-bench"].then.furniture === "bench", "the moving beat ends with then", go.text);
  r = await call("set_choice", { pack: PACK, story: "osvtest-go-bench", beat: "start", text: "Take her to the bed", next: "up", new_beat: { lines: ["lydia: Lead the way."] }, move_to: { furniture: "bed" } });
  ok(good(r) && r.json.did.some((d) => /made the story 'osvtest-go-bench-bed' on a bed/.test(d)), "set_choice move_to: a choice leads to a move to a bed", r.text);
  r = await call("add_beat", { pack: PACK, story: "osvtest-go-bench", id: "stand", move_to: { furniture: "standing" } });
  ok(r.isError && /can't leave a bench/.test(r.text), "move_to standing off a bench is refused with why", r.text);
  r = await call("next_scenes", { scene: "OStim2PStandingApartMF", to: "OStim2PStandingHoldingMF" });
  ok(good(r) && /"path_to"/.test(r.text) && /OStim2PStandingHoldingMF/.test(r.text) && /"other_furniture"/.test(r.text), "next_scenes: the way to a scene, and the other furniture", r.text);
  r = await call("find_scenes", { fits_story: { pack: PACK, story: "osvtest-go" }, furniture: "bed", limit: 3 });
  ok(good(r) && /"other_furniture"/.test(r.text) && /move_to/.test(r.text), "find_scenes: scenes on other furniture point to move_to", r.text);
  for (const id of ["osvtest-go-bench-bed", "osvtest-go-bench", "osvtest-go"]) await call("edit_story", { pack: PACK, story: id, delete: true });
}

// a seated watch and swap places (API 5) through the tools, in a pack of its own (its pack.json is raised to api 5):
// the seat survives the write, new_story swap_to makes the next story and links the end beat, beat seat / focus go
// in, check is clean, and would_play's swap verdict follows the player's sex
async function seatAndSwap() {
  const SP = `out/mcp-seat-${process.pid}`;
  try {
    const seat = { who: "player", furniture: "chair", scene: { M: "OStimChair1PSittingM", F: "OStimChair1PSittingF" } };
    let r = await call("write_story", { pack: SP, scripts: { "osvtest-seat": { title: "Seat", watch: true, pairing: "MF", trigger: "quest",
      cast: { farkas: { id: "Skyrim.esm|01A692" }, lydia: { id: "Skyrim.esm|0A2C8E" } }, setup: { positions: ["farkas", "lydia"], seat },
      start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "narrator", text: "You sit by the wall." }, { who: "farkas", text: "Stay a while." }], next: "b" },
        b: { scene: "OStim2PStandingHugMF", say: [{ who: "lydia", text: "Your turn." }], end: true } } } } });
    ok(good(r) && r.json.ok && JSON.parse(fs.readFileSync(path.join(ROOT, SP, "pack.json"), "utf8")).api >= 5, "seat: write_story keeps setup.seat and raises the pack to api 5", r.text);
    r = await call("add_beat", { pack: SP, story: "osvtest-seat", id: "look", after: "a", lines: ["player: Not yet."], focus: "seat", seat: { speed: 1 } });
    ok(good(r) && r.json.check.errors === 0, "seat: add_beat takes focus and seat", r.text);
    r = await call("add_beat", { pack: SP, story: "osvtest-seat", id: "bad", after: "look", focus: "player" });
    ok(r.isError && /focus must be "main" or "seat"/.test(r.text), "seat: a wrong focus is refused", r.text);
    r = await call("new_story", { pack: SP, swap_to: { from: "osvtest-seat", role: "farkas", beat: "b" }, lines: ["farkas: Fine. Show me."] });
    ok(good(r) && r.json.check.errors === 0, "swap: new_story swap_to makes the next story", r.text);
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, SP, "osvtest-seat.json"), "utf8"));
    const next = all["osvtest-seat-swap"], end = all["osvtest-seat"].beats.b;
    ok(next && !next.watch && next.trigger === "quest" && next.pairing === "MF" && next.setup.seat.who === "farkas" && next.cast.farkas
      && end.end && end.then.story === "osvtest-seat-swap" && end.then.swap === "farkas", "swap: the next story seats farkas and the end beat swaps into it", JSON.stringify({ next, end }));
    const vp = (sex) => call("would_play", { pack: SP, story: "osvtest-seat", player_sex: sex, actors: [{ name: "Farkas", sex: "M" }, { name: "Lydia", sex: "F" }] });
    r = await vp("M");
    ok(good(r) && r.json.seat && r.json.swap && r.json.swap[0].plays === true && /refused/.test(r.json.swap[0].other_sex), "would_play: a male player swaps; a female one is refused (no FF version)", r.text);
    r = await vp("F");
    ok(good(r) && r.json.swap && r.json.swap[0].plays === false, "would_play: a female player in farkas's place: no version", r.text);
    r = await call("edit_beat", { pack: SP, story: "osvtest-seat", beat: "b", set: { then: { story: "osvtest-seat-swap", swap: "farkas", furniture: "bed" } } });
    ok(r.isError && /neither join nor furniture/.test(r.text), "swap: then.swap with furniture is refused", r.text);
  } finally { fs.rmSync(path.join(ROOT, SP), { recursive: true, force: true }); }
}

// how a story reads: warnings with a fix, never errors
async function readingHints() {
  const s = { "osvtest-read": { title: "Read", pairing: "MF", start: "a", beats: {
    a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hello." }], undress: "all",
      choices: [{ text: "Go with her to the private room and let her set the pace, and tell her to stop if you change your mind", next: "b" }, { text: "Stay dressed", next: "c", sets: { "osvtest.stage": 40 } }] },
    b: { scene: "OStim2PCowgirlHoldingBodyMF", say: [{ who: "narrator", text: "She locks the door and asks once more if you want her to lead tonight." },
      { who: "narrator", text: "She locks the door, then pauses to make sure you still want her to lead." }], end: true },
    c: { say: [{ who: "partner", text: "Bye." }], end: true } } },
    "osvtest-read-ff": { versionOf: "osvtest-read", pairing: "FF", start: "a", beats: {
      a: { scene: "OStim2PStandingApartFF", say: [{ who: "partner", text: "Hello." }], choices: [{ text: "Leave", next: "c" }] },
      c: { say: [{ who: "partner", text: "Bye." }], climax: "allow", end: true } } } };
  let r = await call("write_story", { pack: PACK, file: "read.json", scripts: s });
  ok(good(r) && r.json.check.errors === 0, "readingHints: the story is written (warnings only)", r.text);
  r = await call("check", { pack: PACK, story: "osvtest-read" });
  const its = (r.json && r.json.items) || [], has = (re) => its.find((x) => x.level === "warn" && re.test(x.msg));
  ok(has(/^choice text is \d+ characters/) && /set_choice/.test(has(/^choice text/).fix), "a long choice: a warning with a fix", r.text);
  ok(has(/say nearly the same thing/), "near-repeat lines in a beat", r.text);
  ok(has(/^only narrator lines in an intimate scene step/), "an intimate beat with only narrator lines", r.text);
  ok(has(/^a big step: scene 'OStim2PCowgirlHoldingBodyMF'/) && /next_scenes .*"to"/.test(has(/^a big step/).fix), "a big jump from apart to sex, with next_scenes to in the fix", r.text);
  ok(has(/^this version has no beat 'b' and fewer choices in 'a'/), "a version that drops a branch", r.text);
  ok(has(/^undresses before its choices, but choice "Stay dressed"/), "undress before the choice that keeps them dressed", r.text);
  ok(has(/^"allow" with no "hold"/), "climax allow without a hold", r.text);
  ok(has(/^the sex is a single scene step that ends the story/), "the sex as one last beat", r.text);
  ok(has(/^flag 'osvtest.stage' is named like a quest stage/), "a flag named like a quest stage", r.text);
  ok(its.every((x) => x.level === "warn"), "all of them are warnings", r.text);
  await call("edit_story", { pack: PACK, story: "osvtest-read-ff", delete: true });
  await call("edit_story", { pack: PACK, story: "osvtest-read", delete: true });
  // a fuller night: no build-up, one position; the same actors on a bed with no "then" between
  const f = { "osvtest-full": { title: "Full", pairing: "MF", start: "a", beats: {
      a: { scene: "OStim2PCowgirlHoldingBodyMF", say: [{ who: "partner", text: "Now." }], climax: "now", next: "b" },
      b: { say: [{ who: "partner", text: "Again tomorrow." }], end: true } } },
    "osvtest-full-bed": { title: "Bed", pairing: "MF", trigger: "quest", setup: { furniture: { type: "bed" } }, start: "a", beats: {
      a: { scene: "OStimDoubleBedLeft2PBothSittingKissMF", say: [{ who: "partner", text: "Here." }], end: true } } } };
  r = await call("write_story", { pack: PACK, file: "full.json", scripts: f });
  ok(good(r) && r.json.check.errors === 0, "fuller night: the stories are written", r.text);
  r = await call("check", { pack: PACK });
  const fi = ((r.json && r.json.items) || []).filter((x) => /^osvtest-full/.test(x.story || "")), fh = (re) => fi.find((x) => x.level === "warn" && re.test(x.msg));
  ok(fh(/^no build-up before the first sex step 'a'/) && /add_beat/.test(fh(/^no build-up/).fix), "a sex step with nothing before it: a hint with a fix", r.text);
  ok(fh(/^only one sex position/) && /next_scenes/.test(fh(/^only one sex position/).fix), "one sex position: a hint", r.text);
  ok(fh(/^same actors as 'osvtest-full'/) && /"then"/.test(fh(/^same actors as/).fix), "same actors on a bed with no then: a hint", r.text);
  ok(/the night could have more/.test(r.json.next_step || ""), "check's next_step suggests more", r.json && r.json.next_step);
  r = await call("edit_beat", { pack: PACK, story: "osvtest-full", beat: "a", set: { end: true } });
  ok(/\(sex\) ends the story\. What can follow/.test((r.json && r.json.next_step) || ""), "edit_beat: the sex step ends the story, next_step says what can follow", r.text);
  r = await call("edit_beat", { pack: PACK, story: "osvtest-full", beat: "a", set: { end: true, then: { story: "osvtest-full-bed", furniture: "bed" } } });
  r = await call("check", { pack: PACK });
  ok(!((r.json && r.json.items) || []).some((x) => /^same actors as/.test(x.msg)), "joined with then: no hint", r.text);
  await call("edit_story", { pack: PACK, story: "osvtest-full", delete: true });
  await call("edit_story", { pack: PACK, story: "osvtest-full-bed", delete: true });
}

// a pack whose main language is German: the texts are plain German strings; English and French are translations
async function translations() {
  fs.mkdirSync(TPACK_ABS, { recursive: true });
  fs.writeFileSync(path.join(TPACK_ABS, "pack.json"), JSON.stringify({ id: path.basename(TPACK), name: "MCP language test", language: "de" }, null, 2) + "\n");
  const story = { "osvtest-lang": { title: "Ein Spaziergang", pairing: "MF", start: "a", beats: {
    a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hallo, {player}." }, { who: "player", text: "Hallo." }], prompt: "Was nun?",
      choices: [{ text: "Gehen", next: "b" }, { text: "Bleiben", next: "b" }] },
    b: { say: [{ who: "partner", text: "Gut." }], end: true } } } };
  const file = path.join(TPACK_ABS, "walk.json");
  fs.writeFileSync(file, JSON.stringify(story, null, 2) + "\n");
  let r = await call("list_packs", { pack: TPACK });
  ok(good(r) && r.json[0].language === "de" && r.json[0].stories[0].title === "Ein Spaziergang", "list_packs: the main language and the title in it", r.text);
  r = await call("list_translations", { pack: TPACK, lang: "en" });
  ok(good(r) && r.json.main_language === "de" && r.json.total === 7 && r.json.missing === 7 && r.json.texts[0].key === "osvtest-lang/title" && r.json.texts[0].source === "Ein Spaziergang",
    "list_translations: every text is missing in English, with its German source", r.text);
  r = await call("list_translations", { pack: TPACK, lang: "de" });
  ok(r.isError && /main language/.test(r.text), "list_translations refuses the main language", r.text);
  // A pre-translated pack without history opens as done. A normal source edit saves the old text first.
  const legacy = story["osvtest-lang"].beats.a.say[0];
  legacy.text = { de: "Hallo, {player}.", en: "Hello, {player}." };
  story["osvtest-lang"].beats.a.say[1].text = { de: "Guten Abend, {player}.", en: "Good evening, {player}." };
  fs.writeFileSync(file, JSON.stringify(story, null, 2) + "\n");
  r = await call("list_translations", { pack: TPACK, lang: "en" });
  ok(good(r) && r.json.done === 2 && r.json.outdated === 0, "legacy translations start as done", r.text);
  r = await call("edit_beat", { pack: TPACK, story: "osvtest-lang", beat: "a", set: { say: [
    { who: "partner", text: { de: "Guten Abend, {player}.", en: "Hello, {player}." } },
    { who: "player", text: { de: "Guten Abend, {player}.", en: "Good evening, {player}." } },
  ] } });
  ok(good(r), "edit_beat changes the source of a legacy translation", r.text);
  r = await call("list_translations", { pack: TPACK, lang: "en" });
  const stale = r.json?.texts.find((t) => t.key === "osvtest-lang/a/line/0");
  ok(good(r) && r.json.done === 1 && r.json.outdated === 1 && stale?.source === "Guten Abend, {player}." &&
    stale.previous_source === "Hallo, {player}." && stale.text === "Hello, {player}.",
    "legacy translation becomes outdated even when its new source matches another translated line", r.text);
  story["osvtest-lang"].beats.a.say[1].text = "Hallo.";
  fs.writeFileSync(file, JSON.stringify(story, null, 2) + "\n");
  r = await call("set_translations", { pack: TPACK, lang: "en", texts: { "osvtest-lang/a/line/0": "Hello." } });
  ok(r.isError && /placeholders differ/.test(r.text), "set_translations refuses a translation that drops a {placeholder}", r.text);
  r = await call("set_translations", { pack: TPACK, lang: "en", texts: { "osvtest-lang/title": "A walk", "osvtest-lang/a/line/0": "Hello, {player}.", "osvtest-lang/a/prompt": "What now?" } });
  const s1 = JSON.parse(fs.readFileSync(file, "utf8"))["osvtest-lang"], m1 = JSON.parse(fs.readFileSync(path.join(TPACK_ABS, "pack.json"), "utf8"));
  ok(good(r) && r.json.done === 3 && r.json.missing === 4 && s1.title.de === "Ein Spaziergang" && s1.title.en === "A walk" && s1.beats.a.say[1].text === "Hallo." &&
    m1.translatedFrom.en["osvtest-lang/a/line/0"][0] === "Hallo, {player}." && m1.language === "de", "set_translations fills English next to the German and records it in pack.json", r.text + JSON.stringify(m1));
  // the German line changes: its English translation is outdated
  s1.beats.a.say[0].text.de = "Guten Abend, {player}.";
  fs.writeFileSync(file, JSON.stringify({ "osvtest-lang": s1 }, null, 2) + "\n");
  r = await call("list_translations", { pack: TPACK, lang: "en" });
  const out = r.json && r.json.texts.find((t) => t.key === "osvtest-lang/a/line/0");
  ok(good(r) && out && out.status === "outdated" && out.previous_source === "Hallo, {player}." && out.text === "Hello, {player}." && r.json.outdated === 1, "list_translations: a changed German line makes its translation outdated", r.text);
  r = await call("export_text", { pack: TPACK, lang: "en" });
  ok(good(r) && /^# de: Guten Abend, \{player\}\.$/m.test(r.text) && /# changed:/.test(r.text) && /^@title A walk$/m.test(r.text), "export_text for English: German sources as # de:, the changed one marked", r.text);
  r = await call("set_translations", { pack: TPACK, lang: "en", confirm: ["osvtest-lang/a/line/0"] });
  ok(good(r) && r.json.outdated === 0 && r.json.done === 3, "set_translations confirm: an outdated translation that still fits", r.text);
  // the AI route: export French, fill one text, import it back
  r = await call("export_text", { pack: TPACK, lang: "fr" });
  const fr = r.text.replace(/^@title $/m, "@title Une promenade");
  r = await call("import_text", { pack: TPACK, text: fr });
  const s2 = JSON.parse(fs.readFileSync(file, "utf8"))["osvtest-lang"], m2 = JSON.parse(fs.readFileSync(path.join(TPACK_ABS, "pack.json"), "utf8"));
  ok(good(r) && s2.title.fr === "Une promenade" && s2.title.de === "Ein Spaziergang" && s2.beats.b.say[0].text === "Gut." && m2.translatedFrom.fr["osvtest-lang/title"][0] === "Ein Spaziergang",
    "import_text of a French text: only French changes, and it is recorded", r.text + JSON.stringify(m2));
  let cs = spawnSync(process.execPath, [path.join(ROOT, "tools", "check-scripts.js"), TPACK_ABS], { encoding: "utf8" });
  ok(cs.status === 0 && /translated: en 3\/7, fr 1\/30/.test(cs.stdout), "check-scripts: missing translations are no problem", cs.stdout + cs.stderr);
  // a text with no German (the main language) is an error
  s2.beats.b.say[0].text = { en: "Good." };
  fs.writeFileSync(file, JSON.stringify({ "osvtest-lang": s2 }, null, 2) + "\n");
  cs = spawnSync(process.execPath, [path.join(ROOT, "tools", "check-scripts.js"), TPACK_ABS], { encoding: "utf8" });
  ok(cs.status === 1 && /no text in the main language \(de\)/.test(cs.stdout), "check-scripts: a text without the main language is an error", cs.stdout);
  // a new pack in another main language
  const NPACK = `out/mcp-lang-new-${process.pid}`;
  r = await call("write_story", { pack: NPACK, language: "fr", scripts: { "osvtest-fr": { title: "Bonjour", start: "a", beats: { a: { say: [{ who: "narrator", text: "Bonjour." }], end: true } } } }, file: "fr.json" });
  const nm = fs.existsSync(path.join(ROOT, NPACK, "pack.json")) ? JSON.parse(fs.readFileSync(path.join(ROOT, NPACK, "pack.json"), "utf8")) : {};
  ok(good(r) && nm.language === "fr", "write_story: a new pack takes \"language\"", r.text + JSON.stringify(nm));
  try { fs.rmSync(path.join(ROOT, NPACK), { recursive: true, force: true }); } catch (e) { /* removed at the end */ }
}

// new_oneoff: declining keeps the line for later, only the "after" ending completes the quest; hour and place are the
// story's (the line shows and is refused), the player's sex and the other quest's stage the line's
const OPACK = `out/mcp-oneoff-${process.pid}`;
async function oneOff() {
  let r = await call("new_oneoff", { pack: OPACK, story: "osvtest-oneoff", title: "A night", npc: "Lydia", player_sex: "M", say: "Got a bed?", reply: "Maybe.",
    refuse: "Not now.", hour: [18, 4], where: { places: ["inn"] }, after_quests: { "Skyrim.esm|04E50D": ">=10" } });
  ok(good(r) && r.json.quest === "oneoff", "new_oneoff: story and quest made", r.text);
  const q = JSON.parse(fs.readFileSync(path.join(ROOT, OPACK, "quests.json"), "utf8")), st = q.quests.oneoff.starts[0];
  const story = JSON.parse(fs.readFileSync(path.join(ROOT, OPACK, "osvtest-oneoff.json"), "utf8"))["osvtest-oneoff"];
  ok(st.say === "[VN] Got a bed?" && st.when.pairing === "MF" && st.when.quests["Skyrim.esm|04E50D"] === ">=10" && st.when.hour == null && q.dialogueRefusals === true &&
    story.requires.hour[0] === 18 && story.requires.where.places[0] === "inn" && story.trigger === "quest", "new_oneoff: the gate is split between the line and the story", JSON.stringify(st) + JSON.stringify(story.requires));
  r = await call("preview_quest", { pack: OPACK, player_sex: "M", hour: 20, where: { place: "inn" }, game: { "Skyrim.esm|04E50D": 10 },
    talk: [{ quest: "oneoff", start: "start", choices: ["Not tonight"] }, { quest: "oneoff", start: "start", choices: ["Yes"] }, { quest: "oneoff", start: "start" }] });
  const st3 = r.json && r.json.steps;
  ok(good(r) && st3[1].journal[0].stage === 10 && st3[1].lines[0].shown === true && st3[2].journal[0].completed === true && st3[3].shown === false,
    "new_oneoff: decline keeps the line, accept completes the quest and hides it", r.text.slice(0, 3000));
  // preview_setup: the gate as console lines (the own quest is at its first stage already: no setstage for it)
  r = await call("preview_setup", { pack: OPACK, story: "osvtest-oneoff" });
  const con = (r.json && r.json.console) || [];
  ok(good(r) && /^set gamehour to 18\.5 /.test(con[0]) && con.some((l) => /^setstage 0004E50D 10 /.test(l)) && !con.some((l) => /OSVQ_/.test(l)) &&
    con.some((l) => /^player\.moveto 000A2C94 /.test(l)) && /^OSVCall start osvtest-oneoff /.test(con[con.length - 1]), "preview_setup: hour, the other quest's stage, the player to the actor, the story", r.text);
  const SU = require("./setup.js");
  ok(SU.lowestPassing([">=310", "<320"]) === 310 && SU.lowestPassing("100") === 100 && SU.lowestPassing([">5", "<3"]) === null && SU.hourIn([[22, 3], [0, 4]]) === 0.5 && Number.isNaN(SU.hourIn([[8, 10], [20, 22]])),
    "preview_setup: stage ranges, hours past midnight, hours that can't overlap");
  // someone in the cast without a known placed reference: refused, with the reason
  const sf = path.join(ROOT, OPACK, "osvtest-oneoff.json"), sj = JSON.parse(fs.readFileSync(sf, "utf8"));
  sj["osvtest-oneoff"].cast.hod = { id: "Skyrim.esm|01347D" };
  sj["osvtest-oneoff"].requires.hour = [8, 10];
  fs.writeFileSync(sf, JSON.stringify(sj, null, 2) + "\n");
  const qf = path.join(ROOT, OPACK, "quests.json"), qj = JSON.parse(fs.readFileSync(qf, "utf8"));
  qj.quests.oneoff.starts[0].when.hour = [20, 22];
  fs.writeFileSync(qf, JSON.stringify(qj, null, 2) + "\n");
  r = await call("preview_setup", { pack: OPACK, story: "osvtest-oneoff" });
  ok(r.isError && /hod \(Skyrim\.esm\|01347D\): no placed reference/.test(r.text) && /hours don't overlap/.test(r.text), "preview_setup: refused with every reason (a cast member it can't move, hours)", r.text);
  r = await call("new_oneoff", { pack: OPACK, story: "osvtest-oneoff", title: "Again", npc: "Lydia", player_sex: "M", say: "x", reply: "y", refuse: "z" });
  ok(r.isError && /already has a story/.test(r.text), "new_oneoff: an existing story is refused before anything is written", r.text);
}

// open_pack: a pack outside the repo is written in place; the MO2 instance's mod folders are refused (junctions too)
async function externalPacks() {
  const EXT = require("./external.js");
  // a fake instance: a Wabbajack mod, a "(Claude)" mod, and a junction outside it that points into the Wabbajack mod
  const inst = path.join(EXT_TMP, "inst"), mods = path.join(inst, "mods");
  const wj = path.join(mods, "Some List Mod", "OStimVN", "scripts", "p"), mine = path.join(mods, "My Stories (Claude)", "OStimVN", "scripts", "p");
  for (const d of [wj, mine, path.join(inst, "profiles", "Default")]) fs.mkdirSync(d, { recursive: true });
  const link = path.join(EXT_TMP, "link");
  fs.symlinkSync(wj, link, "junction");
  const cfg = { root: ROOT, mo2: inst, mods, gameRoot: path.join(inst, "Game Root"), writableMods: [] };
  ok(/Wabbajack/.test(EXT.refusal(wj, cfg)) && /writableMods/.test(EXT.refusal(mine, cfg)) && /instance/.test(EXT.refusal(path.join(inst, "profiles", "Default"), cfg)),
    "external: a list mod, an unlisted (Claude) mod and profiles/ are refused");
  ok(/Wabbajack/.test(EXT.refusal(link, cfg)) && /Wabbajack/.test(EXT.refusal(path.join(link, "new.json"), cfg)), "external: a junction into a list mod is refused (its target counts)");
  ok(EXT.refusal(mine, Object.assign({}, cfg, { writableMods: ["my stories (claude)"] })) === "" && /Wabbajack/.test(EXT.refusal(wj, Object.assign({}, cfg, { writableMods: ["Some List Mod"] }))),
    "external: writableMods opens a (Claude) mod only, never a list mod");
  let threw = "";
  try { EXT.open(path.join(mods, "Some List Mod"), cfg, { create: true }); } catch (e) { threw = e.message; }
  ok(/Wabbajack/.test(threw) && !fs.existsSync(path.join(wj, "pack.json")), "external: open with create refuses a list mod and writes nothing", threw);

  // through the server: a pack in a mod layout outside the repo
  const mod = path.join(EXT_TMP, "Outside Stories (Claude)"), pdir = path.join(mod, "OStimVN", "scripts", "outside");
  let r = await call("open_pack", { path: mod });
  ok(r.isError && /no pack/.test(r.text), "open_pack: a folder without a pack is refused", r.text);
  r = await call("open_pack", { path: pdir, create: true, name: "Outside" });
  ok(good(r) && r.json.made && fs.existsSync(path.join(pdir, "pack.json")), "open_pack create: a new pack outside the repo", r.text);
  const ext = r.json.packs[0].pack;
  r = await call("write_story", { pack: "outside", file: "o.json", scripts: { "osvtest-outside": { title: "Out", pairing: "MF", start: "a", beats: { a: { scene: "OStim2PStandingApartMF", say: [{ who: "partner", text: "Hi." }], end: true } } } } });
  ok(good(r) && fs.existsSync(path.join(pdir, "o.json")), "write_story by the pack's id writes into the outside folder", r.text);
  r = await call("new_quest", { pack: ext, quest: "q", title: "Q", type: "misc", stages: [{ stage: 10 }, { stage: 20, complete: true }] });
  r = await call("add_start", { pack: ext, quest: "q", id: "s", npc: "Lydia", say: "[VN] Hi.", reply: "Hi.", story: "osvtest-outside", when: { stage: 10, pairing: "MF" }, on_end: { stage: 20 } });
  r = await call("export_esp", { pack: ext });
  ok(good(r) && r.json.files.every((f) => f.startsWith(mod.split(path.sep).join("/"))) && fs.existsSync(path.join(mod, r.json.plugin)), "export_esp: an outside pack's plugin goes to its own mod folder", r.text);
  r = await call("list_packs", {});
  ok(good(r) && r.text.includes(ext), "list_packs shows the outside pack");
  r = await call("open_pack", { path: mod, close: true });
  ok(good(r) && !(await call("list_packs", {})).text.includes(ext), "open_pack close: the pack is gone from the list", r.text);
}

main().catch((e) => { anyFailed = true; test("the run reaches its end", () => { throw e; }); }).finally(() => {
  srv.stdin.end();
  srv.kill();
  for (const d of [QPACK_ABS, QMOD_ABS, TPACK_ABS, ASSET_PACK_ABS, EXT_TMP, path.join(ROOT, OPACK)]) try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { console.log("could not remove " + d + ": " + e.message); }
  try { fs.rmSync(PACK_ABS, { recursive: true, force: true }); } catch (e) { console.log("could not remove " + PACK_ABS + ": " + e.message); }
  if (fs.existsSync(PACK_ABS)) console.log("temp pack left: " + PACK_ABS);
  if (anyFailed && stderr.trim()) console.log("server stderr:\n" + stderr.slice(-3000));
});
