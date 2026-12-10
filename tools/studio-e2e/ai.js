/* tools/studio-e2e.js, group "ai": 1, 3 and 5: /mcp with no page open, the "With an AI assistant" guide (this script plays the AI app), and a real OpenCode session (--opencode). */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const mock = require("../studio-mock.js");
const { ROOT, argv, sleep, group, base, log, counts, ok, mcp, tool, waitFor, launchChrome, atStep, playToEnd } = require("./lib.js");

async function noPage() {
  log("MCP with no Studio page open");
  const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "studio-e2e", version: "1" } });
  ok(init && init.result && init.result.serverInfo, "initialize answers", init);
  await mcp("notifications/initialized", {}, null);
  const list = await mcp("tools/list", {});
  ok(list && list.result && list.result.tools.some((t) => t.name === "new_story") && list.result.tools.some((t) => t.name === "add_start"), "tools/list has the story and quest tools");
  const r = await tool("list_packs");
  ok(r.error && /not open/i.test(r.text), "a tool call says to open the Studio first", r.text.slice(0, 120));
}

/** the scene picker: OStimNet's descriptions (the mock's mod, and the player's own in MO2's overwrite folder), the
    auto-description for the rest, search by what happens, the mood filter */

async function aiPath(B, stamp) {
  log("The With an AI assistant guide and the live MCP link");
  await B.go(base() + "/dev/studio/?guide=ai");
  await atStep(B, "Create your mod");
  ok((await B.step()).n === "Step 1 of 6", "the AI path has 6 steps", (await B.step()).n);
  log("  shot " + path.relative(ROOT, await B.shot("12-ai-create")));
  await B.click("#homeCreate");
  await B.type('.md-create input[aria-label="Mod name"]', `E2E AI ${stamp}`);
  await B.click('.md-create [data-start="empty"]');
  await B.click(".md-create .md-foot .primary");
  await atStep(B, "Connect your AI app");
  const dir = await B.eval("Store.state.pack.dir");
  log("  shot " + path.relative(ROOT, await B.shot("13-ai-connect")));
  ok(await B.eval(`document.querySelector(".tour-card .cn-code pre").textContent.includes('"type": "remote"')`), "the OpenCode config is offered");
  ok(await B.eval(`!!document.querySelector(".tour-card .cn-note a[href$='/docs/make-a-mod-with-an-agent.md']") && !!document.querySelector(".tour-card .cn-get a[href^='https://opencode.ai']")`), "links to the agent guide and the app are on the Connect step");
  ok(await B.eval(`!!document.querySelector('.tour-card [data-tour="no-ai"]')`), "\"I don't have an AI app\" is offered");
  await B.click('.tour-card [data-client="claude-code"]');
  ok(await B.eval(`(() => { const t = document.querySelector(".tour-card .cn-code pre").textContent; return t.startsWith("claude mcp add --scope user --transport http ostimvn http") && t.endsWith("/mcp"); })()`), "Claude Code's command adds the link for every folder (--scope user)",
    await B.eval(`document.querySelector(".tour-card .cn-code pre").textContent`));
  await B.click('.tour-card [data-client="other"]');
  ok(await B.eval(`[...document.querySelectorAll(".tour-card .cn-code pre")].some(e => /^& ".+" --mcp$/.test(e.textContent))`), "the stdio command uses PowerShell's call operator");
  await B.click('.tour-card [data-client="opencode"]');

  // this script is the AI app from here on
  await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "studio-e2e", version: "1" } });
  const packs = await tool("list_packs");
  ok(!packs.error && packs.text.includes(dir.split("/").pop()), "list_packs runs in the page and sees the new mod", packs.text.slice(0, 160));
  // the AI app was connected already (this page answered calls before): the step says so and has a real Next
  await waitFor(() => B.eval(`!!document.querySelector('.tour-card [data-tour="next"]') || (Tour.active() && OsvTourSteps[Tour.active().path][Tour.active().i].title === "Your first request")`), 3000).catch(() => {});
  if (await B.eval(`!!document.querySelector('.tour-card [data-tour="next"]')`)) await B.mouse('.tour-card [data-tour="next"]');
  await atStep(B, "Your first request");
  ok(await B.eval(`document.getElementById("aiBtn").classList.contains("on")`), "the AI button turns green");
  const pack = dir.split("/").pop();
  const q = await tool("new_quest", { pack, quest: "evening", title: "An evening with Lydia" });
  ok(!q.error, "new_quest", q.text.slice(0, 200));
  await atStep(B, "Watch it work");
  let st = await B.eval(`({ open: Store.state.pack.dir, has: !!(Store.quests(false) || { quests: {} }).quests.evening, mode: Store.state.mode, dirty: Store.state.dirty, undo: BuildHistory.labels().undoLabel, feed: OsvMcpBridge.feed()[0] })`);
  ok(st.open === dir && st.has, "the quest is in the open mod at once");
  ok(st.mode === "quest", "Follow AI shows Quests", st.mode);
  ok(await waitFor(() => B.eval("!Store.state.dirty && document.getElementById(\"save\").dataset.state === \"saved\""), 8000, "the autosave").catch(() => false), "and saved on its own (autosave)");
  ok(/^AI: /.test(st.undo || ""), "one undo step named after the AI's change", st.undo);
  ok(st.feed && st.feed.undo && st.feed.ok, "an entry in the activity list", st.feed);
  log("  shot " + path.relative(ROOT, await B.shot("14-ai-first-change")));
  const made = await tool("new_story", { pack, id: "campfire", title: "By the campfire", pairing: "MF", start_scene: "fx_stand",
    lines: [{ who: "partner", text: "You came." }, { who: "player", text: "I said I would." }] });
  ok(!made.error, "new_story", made.text.slice(0, 200));
  // the fire's seat is a bench: one story, one furniture (the standing start plays there too)
  const fur = await tool("edit_story", { pack, story: "campfire", set: { setup: { furniture: { type: "bench" } } } });
  ok(!fur.error, "edit_story: the story plays on a bench", fur.text.slice(0, 300));
  const b1 =await tool("add_beat", { pack, story: "campfire", id: "talk", after: "start", scene: "fx_sit", lines: [{ who: "partner", text: "Sit with me." }], end: true });
  const b2 = await tool("set_choice", { pack, story: "campfire", beat: "start", text: "Sit down", next: "talk" });
  ok(!b1.error && !b2.error, "add_beat and set_choice", (b1.text + " " + b2.text).slice(0, 200));
  ok(await B.eval(`Store.state.mode === "build" && !!Store.scripts().campfire`), "Follow AI moves to Stories for the story");
  // Both fixture scenes can use the same plugin. The toolbar counts one
  // dependency while each beat still shows its own warning.
  const toolbarCount = `(() => {
    const text = document.querySelector("button.probs")?.textContent || "";
    return Number(text.match(/Show the (\\d+) problems/)?.[1] || (text.includes("Show the problem") ? 1 : 0));
  })()`;
  const beforeAssets = await B.eval(toolbarCount);
  try {
    await B.eval(`(() => {
      window.e2eOriginalAssets = Store.state.sceneAssets;
      const prop = { object: "FixtureProp", plugin: "FixtureProps.esp" };
      Store.state.sceneAssets = { scenes: {
        fx_stand: { props: [prop], body: ["schlong"] },
        fx_sit: { props: [prop] },
      } };
      Store.emit("scenes");
    })()`);
    ok(await B.eval(toolbarCount) === beforeAssets + 2, "toolbar counts the grouped prop warning and pack body note");
    ok(await B.eval(`[...document.querySelectorAll(".bprobs .prob")].filter((item) => item.textContent.includes("FixtureProps.esp")).length === 2`),
      "both affected beats retain a prop warning");
    for (const [width, height] of [[2560, 1440], [1920, 1080]]) {
      await B.viewport(width, height);
      log("  shot " + path.relative(ROOT, await B.shot(`asset-warnings-${width}x${height}`)));
    }
    await B.eval(`(() => {
      Store.state.sceneAssets = { scenes: { fx_stand: { body: ["schlong"] } } };
      Store.emit("scenes");
    })()`);
    ok(await B.eval(toolbarCount) === beforeAssets + 1, "toolbar counts the lone body setup note");
  } finally {
    await B.eval(`(() => { Store.state.sceneAssets = window.e2eOriginalAssets; delete window.e2eOriginalAssets; Store.emit("scenes"); })()`);
    await B.viewport(1440, 900);
  }
  // Undo takes back the AI's last change, and Redo puts it back
  await B.click("#undo");
  ok(await B.eval(`!Store.scripts().campfire.beats.start.choices`), "Undo takes back the AI's last change");
  await B.click("#redo");
  ok(await B.eval(`!!Store.scripts().campfire.beats.start.choices`), "Redo puts it back");
  // the Studio open in a second tab: the calls still go to this page only (each tab has its own copy of the mod in
  // memory, so calls spread over both would lose changes), also when they come at once; the other tab says so
  const B2 = await launchChrome({ cache: "ai2" });
  try {
    await B2.go(base() + "/dev/studio/");
    await sleep(1500);   // its poll is waiting on the server
    const both = await Promise.all([
      tool("set_choice", { pack, story: "campfire", beat: "start", text: "Stay standing", next: "stand", new_beat: { lines: [{ who: "partner", text: "Fine." }] } }),
      tool("set_choice", { pack, story: "campfire", beat: "start", text: "Walk away", next: "walk", new_beat: { lines: [{ who: "partner", text: "Oh." }] } }),
      tool("set_choice", { pack, story: "campfire", beat: "start", prompt: "Well?" }),
    ]);
    const st2 = await B.eval(`(() => { const b = Store.scripts().campfire.beats; return { n: b.start.choices.length, prompt: b.start.prompt, stand: !!b.stand, walk: !!b.walk }; })()`);
    ok(both.every((x) => !x.error) && st2.n === 3 && st2.prompt === "Well?" && st2.stand && st2.walk, "with a second Studio tab open, writes sent at once all land in the first", { both: both.map((x) => x.text.slice(0, 80)), st2 });
    await waitFor(() => B2.eval(`OsvMcpBridge.status().here === false`), 6000).catch(() => {});
    ok(await B2.eval(`OsvMcpBridge.status().here === false && /another Studio tab/.test(OsvMcpBridge.words().text)`), "the second tab says the AI link is in another tab", await B2.eval("OsvMcpBridge.words().text"));
  } finally { await B2.close(); }
  for (const [i, b] of [[2, "walk"], [1, "stand"]]) {
    await tool("set_choice", { pack, story: "campfire", beat: "start", remove: i });
    await tool("edit_beat", { pack, story: "campfire", beat: b, delete: true });
  }
  await tool("edit_beat", { pack, story: "campfire", beat: "start", remove: ["prompt"] });
  const a = await tool("add_start", { pack, quest: "evening", id: "talk", npc: "Lydia", say: "Sit by the fire?", reply: "Gladly.", story: "campfire", on_end: { complete: true } });
  ok(!a.error, "add_start", a.text.slice(0, 300));
  await atStep(B, "Review it and play it");
  ok(await B.eval(`document.querySelectorAll("#aiPanel .ai-row").length >= 5`), "each change is listed");
  ok(await B.eval(`Store.state.mode === "quest" && !!document.getElementById("qm-start-talk")`), "Follow AI shows the start it made");
  log("  shot " + path.relative(ROOT, await B.shot("15-ai-feed")));
  await B.click(".qm-start button", "Try it in Play");
  await B.click(".pl-qline button", "Talk");
  await playToEnd(B);
  await atStep(B, "Export it as a mod");
  log("  shot " + path.relative(ROOT, await B.shot("16-ai-play")));
  await B.click("#packMenu summary");
  await B.click("#exportMod");
  await B.click(".md .md-foot .primary");   // "Export", or "Save and export" while an autosave is still on its way
  await atStep(B, "Done! Your mod is exported.", 15000);
  log("  shot " + path.relative(ROOT, await B.shot("17-ai-done")));
  await B.click(".md .md-foot button", "Close");
  await B.click(".tour-foot .primary", "Finish");

  // a file changed on disk while the Studio is open is taken over (nothing unsaved in it)
  const f = path.join(ROOT, ...dir.split("/"), await B.eval(`Store.fileOf("campfire")`));
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  j.campfire.title = "By the campfire (edited on disk)";
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
  await waitFor(() => B.eval(`Store.scripts().campfire.title === "By the campfire (edited on disk)"`), 8000, "the disk change to load").then(() => ok(true, "a change on disk is reloaded"), () => ok(false, "a change on disk is reloaded"));
  await B.go(base() + "/dev/studio/");
  ok(await B.eval(`!document.querySelector(".md-guide")`), "the choice is asked once");
  ok(await B.eval(`Store.state.mode === "home"`), "the home page shows again on the next launch");
  log("  shot " + path.relative(ROOT, await B.shot("18-home-mods")));
  await B.click("#homeExample");
  const ex = await B.eval(`({ cats: [...document.querySelectorAll(".md-examples .hm-excat h3")].map((x) => x.firstChild.textContent), names: [...document.querySelectorAll(".md-examples .hm-exwhat b")].map((x) => x.textContent) })`);
  ok(ex.cats.slice(0, 4).join(",") === "Showcase,Tutorials,Recipes,Examples", "the examples are grouped", ex.cats);
  ok(!ex.names.some((n) => /^OStim VN( dev tests)?$/.test(n)), "the built-in pack and the dev tests are not offered", ex.names);
  log("  shot " + path.relative(ROOT, await B.shot("19-home-examples")));
  await B.click(".md-examples .md-foot button", "Close");
  return dir;
}

/** Play's states and the layout at small sizes, on two mods written to disk here: one with no story, one with a
    quest whose start (Serana) plays a story with a choice that leads to a scene step with no lines */

async function openCode(B) {
  log("A real OpenCode session");
  const i = argv.indexOf("--opencode"), m = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : "opencode/deepseek-v4.1-flash-free";
  // outside the checkout, so OpenCode has only the MCP link to work with (in here it finds the CLI tools too)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osv-opencode-"));
  // the same settings the Connect your AI window gives for OpenCode
  const cfg = await B.eval(`(() => { const pre = [...OsvConnect.render({ client: "opencode" }).querySelectorAll(".cn-code pre")][0]; return pre.textContent; })()`);
  fs.writeFileSync(path.join(dir, "opencode.json"), cfg);
  const before = await B.eval("OsvMcpBridge.feed().length");
  const r = cp.spawnSync("opencode", ["run", "-m", m, "--auto", "Call the MCP tool ostimvn_list_packs once (no shell commands, no files), then answer with the number of mods it lists. Do nothing else."],
    { cwd: dir, env: Object.assign({}, process.env, { PWD: dir }), encoding: "utf8", timeout: 240000 });
  if (r.error) { ok(false, "opencode runs", r.error.message); return; }
  const said = ((r.stdout || "") + (r.stderr || "")).replace(/\x1b\[[0-9;]*m/g, "").trim();
  log("  OpenCode said: " + said.slice(-1500).replace(/\n/g, "\n    "));
  const feed = await B.eval("OsvMcpBridge.feed()");
  ok(feed.length > before && feed.some((e) => e.tool === "list_packs"), "its tool call ran in the page", feed.slice(0, 2));
  const st = await B.eval("OsvMcpBridge.status()");
  ok(st.client && /opencode/i.test(String(st.client.name)), "the page names the client", st.client);
  log("  shot " + path.relative(ROOT, await B.shot("20-opencode")));
  fs.rmSync(dir, { recursive: true, force: true });
}

/** a server for one group: the dev server, or the desktop app's (--app, its own state folder) */

module.exports = { noPage, aiPath, openCode };
