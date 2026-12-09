"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { once } = require("node:events");
const { spawn, spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { ROOT } = require("./lib/config.js");
const { FAKE } = require("./lib/fake-plugin.js");

const baseEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(OSV_|MO2_|OSTIM_SCENES$)/i.test(key)));
const node = (args, env, input) => spawnSync(process.execPath, args, { cwd: ROOT, env, input, encoding: "utf8", timeout: 30000 });
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));

function mcp(env, requests) {
  const input = requests.map(([name, args], id) => JSON.stringify({
    jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args },
  })).join("\n") + "\n";
  const r = node(["tools/studio-mcp/server.js"], env, input);
  assert.equal(r.status, 0, r.stderr || String(r.error));
  const replies = r.stdout.trim().split("\n").map(JSON.parse).sort((a, b) => a.id - b.id);
  assert.equal(replies.length, requests.length, r.stderr);
  return replies.map((reply) => reply.result);
}

function checkPrivateFiles(work, snap) {
  const isolated = path.join(work, "isolated");
  fs.mkdirSync(isolated);
  for (const name of fs.readdirSync(snap)) {
    const file = path.join(isolated, name);
    fs.copyFileSync(path.join(snap, name), file);
    const release = node(["tools/privacy-check.js", "--no-tracked", "--dir", isolated], baseEnv);
    assert.equal(release.status, 1, name);
    assert.ok(release.stdout.includes(name + "  [game snapshot]"), release.stdout);

    const env = { ...baseEnv, GIT_INDEX_FILE: path.join(work, name + ".index") };
    const added = spawnSync("git", ["add", "-f", "--", path.relative(ROOT, file)], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(added.status, 0, added.stderr);
    fs.unlinkSync(file);
    const staged = node(["tools/privacy-check.js", "--no-history"], env);
    assert.equal(staged.status, 1, name);
    assert.ok(staged.stdout.includes(name + "  [game snapshot]"), staged.stdout);
  }
}

function checkExtendControls(snapshot) {
  const window = { BuildUtil: { h(tag, props, ...children) {
    return { tag, props, children, append(...items) { children.push(...items); } };
  } } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web/js/quest/extend.js"), "utf8"), { window });
  for (const m of [{}, { extends: { plugin: FAKE.plugin } }]) {
    const Store = { state: { snapshot } };
    const box = window.QuestExtend.side({ Store, m });
    assert.ok(box.children.some((n) => n.tag === "button" && n.props.disabled));
    assert.ok(box.children.some((n) => n.props.text === snapshot.pluginBrowserUnavailable));
    Store.state.snapshot = null;
    assert.ok(window.QuestExtend.side({ Store, m }).children.some((n) => n.tag === "button" && !n.props.disabled));
  }
}

/** the Studio's server (the app's, --serve) on the snapshot; null when the app is not built (cargo build in
    app/src-tauri; tools/run-tests.js --cargo builds it) */
async function web(t, env, state) {
  const bin = require("./studio-mock.js").appBinary();
  if (!bin) return null;
  const child = spawn(bin, ["--serve", "--repo", ROOT, "--state", state, "--port", "0"],
    { cwd: ROOT, env, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let out = "";
  for await (const buf of child.stdout) { out += buf; if (/http:\/\/127\.0\.0\.1:\d+/.test(out)) break; }
  const origin = out.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  return async (route, status = 200) => {
    const response = await fetch(origin + route);
    const answer = await response.json();
    assert.equal(response.status, status, JSON.stringify(answer).slice(0, 1000));
    return answer;
  };
}

test("portable game snapshot serves the same Studio data and exports a quest plugin", { timeout: 30000 }, async (t) => {
  const out = path.join(ROOT, "out");
  fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(out, "test-snapshot-"));
  const id = path.basename(work).toLowerCase();
  const pack = `out/studio/${id}`;
  const packDir = path.join(ROOT, pack);
  const mod = path.join(out, "studio-mods", id);
  t.after(() => { for (const dir of [work, packDir, mod]) fs.rmSync(dir, { recursive: true, force: true }); });
  require("./studio-mock.js").build(path.join(work, "game"));
  const config = path.join(work, "game", "local.config.json");
  const cfg = read(config);
  const anim = path.join(work, "anim");
  fs.mkdirSync(anim);
  write(path.join(anim, "index.json"), { scenes: {
    fx_stand: { speeds: [{ clips: ["clip.bin"] }] },
    extra: { actors: [{ intendedSex: "female" }], pack: "Preview pack", speeds: [] },
  } });
  const live = { ...baseEnv, OSV_CONFIG: config, OSV_ANIM: anim,
    OSV_GAME_URL: "http://127.0.0.1:1", OSV_SERVE_URL: "http://127.0.0.1:1" };
  const snap = path.join(work, "export");
  // no machine config: an empty OSV_CONFIG, or tools/lib/config.js would read the repo's local.config.json
  const noConfig = path.join(work, "no-config.json");
  write(noConfig, {});
  const offline = { ...baseEnv, OSV_CONFIG: noConfig, OSV_SNAPSHOT: snap };
  const exportArgs = ["tools/snapshot.js", "export", "--out", snap];
  const interrupt = path.join(work, "interrupt.cjs");
  fs.writeFileSync(interrupt, `
    const fs = require("fs");
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to === process.env.TEST_SNAPSHOT_BLOCK) throw new Error("interrupted publication");
      rename(from, to);
    };
  `);
  function interruptedAt(file) {
    const env = { ...live, TEST_SNAPSHOT_BLOCK: file };
    const failed = node(["--require", interrupt, ...exportArgs], env);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /interrupted publication/);
  }
  interruptedAt(snap);
  assert.equal(fs.existsSync(snap), false);
  assert.equal(fs.existsSync(snap + ".zip"), false);
  interruptedAt(snap + ".zip");
  assert.equal(fs.readdirSync(snap).length, 7);
  const firstManifest = read(path.join(snap, "manifest.json"));
  const r = node(exportArgs, live);
  assert.equal(r.status, 0, r.stderr);
  const exported = JSON.parse(r.stdout);
  assert.ok(exported.bytes > 0 && fs.statSync(exported.zip).size === exported.zipBytes);
  assert.equal(exported.counts["scenes.json"], 14);
  assert.equal(exported.counts["game-index.json"].places, 1);
  checkPrivateFiles(work, snap);
  const manifest = path.join(snap, "manifest.json");
  const saved = read(manifest);
  assert.deepEqual(saved, firstManifest);
  assert.equal(saved.plugins[0].name, FAKE.plugin);
  const actors = read(path.join(snap, "characters.json")).data;
  assert.deepEqual(Object.keys(actors), ["list"]);
  assert.deepEqual(actors.list.map(({ id }) => id), [FAKE.npc]);
  const fixtureSearch = ["list_characters", { query: "Janessa" }];
  assert.match(mcp(live, [fixtureSearch])[0].content[0].text, /MockFollower\.esp/);
  assert.deepEqual(JSON.parse(mcp(offline, [fixtureSearch])[0].content[0].text).characters, []);

  fs.mkdirSync(packDir, { recursive: true });
  write(path.join(packDir, "pack.json"), { id, name: "Snapshot test", api: 2 });
  const story = id + "-walk";
  write(path.join(packDir, "walk.json"), { [story]: { title: "A walk", trigger: ["manual", "quest"],
    pairing: "MF", start: "a", beats: { a: { scene: "fx_stand", say: [{ who: "partner", text: "Hello." }], end: true } } } });
  const requests = [
    ["find_scenes", { text: "mock lanterns" }],
    ["scene_info", { scene: "FX_SIT" }],
    ["next_scenes", { scene: "FX_STAND" }],
    ["list_characters", { query: "mira" }],
    ["find_places", { query: "river bank" }],
    ["find_quests", { id: FAKE.quest }],
    ["find_dialogue", { npc: "Mira" }],
    ["list_actor_types", {}],
    ["check", { pack, story }],
    ["would_play", { pack, story, player_sex: "M", actors: [{ name: "Mira" }] }],
    ["new_quest", { pack, quest: "walk", title: "A Walk", stages: [{ stage: 10, journal: "Go for a walk." }] }],
    ["add_start", { pack, quest: "walk", id: "walk", npc: "Mira", say: "A walk?", reply: "Yes.", story }],
    ["export_esp", { pack }],
  ];
  function run(env, snapshot) {
    const replies = mcp(env, requests);
    const rows = replies.map((reply, i) => {
      const [name] = requests[i];
      const body = reply.content[0].text;
      assert.ok(!reply.isError, `${name}: ${body}`);
      if (snapshot) assert.match(reply.content[1]?.text || "", /^Source: snapshot Default \d{4}-\d{2}-\d{2}$/, name);
      const row = JSON.parse(body);
      for (const key of ["source", "scene_data"]) if (row[key]) {
        if (snapshot) assert.match(row[key], /^snapshot Default \d{4}-\d{2}-\d{2}$/);
        delete row[key];
      }
      return row;
    });
    const files = rows.at(-1).files.map((file) => fs.readFileSync(path.join(ROOT, file)));
    assert.ok(files[0].subarray(0, 4).equals(Buffer.from("TES4")));
    fs.rmSync(mod, { recursive: true, force: true });
    fs.unlinkSync(path.join(packDir, "quests.json"));
    return { rows, files };
  }
  const expected = run(live, false);
  assert.match(JSON.stringify(expected.rows[1]), /mock fire/);
  assert.equal(expected.rows[3].characters[0].id, FAKE.npc);
  assert.equal(expected.rows[4].places[0].name, "Mock River Bank");
  assert.equal(expected.rows[6].total, 1);
  assert.equal(expected.rows[8].ok, true);
  assert.equal(expected.rows[9].plays, true);
  assert.deepEqual(run(offline, true), expected);

  const status = () => node(["tools/snapshot.js", "status", snap], live);
  assert.equal(JSON.parse(status().stdout).status, "current");
  fs.appendFileSync(path.join(cfg.mods, "Mock Romance", FAKE.plugin), " ");
  fs.appendFileSync(path.join(cfg.ostimScenes, "OStim Standalone", "fx_sit.json"), " ");
  const stale = status();
  assert.equal(stale.status, 1);
  assert.deepEqual(JSON.parse(stale.stdout).plugins.changed, [FAKE.plugin]);
  assert.deepEqual(JSON.parse(stale.stdout).sceneMods.changed, ["OStim Standalone"]);

  const configOnly = path.join(work, "snapshot-config.json");
  write(configOnly, { snapshot: snap });
  const local = { ...baseEnv, OSV_CONFIG: configOnly };
  assert.match(mcp(local, [requests[4]])[0].content[0].text, /snapshot Default/);
  assert.doesNotMatch(mcp({ ...live, OSV_SNAPSHOT: snap }, [requests[4]])[0].content[0].text, /snapshot Default/);

  write(manifest, { ...saved, created: new Date(Date.now() - 15 * 86400000).toISOString() });
  assert.match(mcp(offline, [requests[0]])[0].content[2].text, /older than 14 days/);
  // the page's Extend controls on the snapshot's context (the server's when the app is built, else the Node reader's)
  const get = await web(t, offline, path.join(work, "app-state"));
  if (!get) t.diagnostic("the server part was not run: no app build (cargo build in app/src-tauri)");
  const context = get ? await get("/api/studio/snapshot") : require("./lib/snapshot.js").open(snap).context();
  assert.match(context.warning, /older than 14 days/);
  assert.match(context.pluginBrowserUnavailable, /requires the original plugin files/);
  checkExtendControls(context);
  if (get) {
    assert.ok((await get("/api/scenes")).some((s) => s.id === "extra" && s.mod === "Preview pack"));
    assert.match((await get("/api/ostimnet")).descriptions.fx_sit, /mock fire/);
    assert.ok((await get("/api/actor-types")).includes("MockWolf"));
    assert.equal((await get("/api/characters?q=Mira"))[0].id, FAKE.npc);
    assert.deepEqual(await get("/api/characters?q=Janessa"), []);
    assert.deepEqual(await get("/api/nearby"), []);
    assert.equal((await get("/api/studio/plugins", 409)).error, context.pluginBrowserUnavailable);
    assert.equal((await get("/api/studio/plugin?name=" + encodeURIComponent(FAKE.plugin), 409)).error, context.pluginBrowserUnavailable);
    assert.match((await get("/api/studio/gamedata?kind=dialogue&quest=" + encodeURIComponent(FAKE.quest))).source, /^snapshot Default/);
  }

  const broken = path.join(snap, "game-dialogue.json");
  fs.unlinkSync(broken);
  let reply = mcp(offline, [requests[6]])[0];
  assert.ok(reply.isError);
  assert.match(reply.content[0].text, /game-dialogue\.json.*re-export/i);
  if (get) assert.match((await get("/api/scenes", 500)).error, /game-dialogue\.json.*re-export/i);
  fs.writeFileSync(broken, "{");
  reply = mcp(offline, [requests[6]])[0];
  assert.ok(reply.isError);
  assert.match(reply.content[0].text, /game-dialogue\.json.*re-export/i);

  write(manifest, { ...saved, version: -1 });
  reply = mcp(offline, [requests[0]])[0];
  assert.ok(reply.isError);
  assert.match(reply.content[0].text, /manifest\.json.*format version.*re-export/i);
  if (get) assert.match((await get("/api/studio/gamedata?kind=place", 500)).error, /manifest\.json.*format version/i);
});
