/* tools/studio-e2e.js, group "hand": 2 and 2b: the "By hand" guide step by step, and Extend a mod. */
"use strict";
const path = require("path");
const mock = require("../studio-mock.js");
const { ROOT, sleep, base, log, ok, waitFor, notDone, ringIs, atStep, playToEnd } = require("./lib.js");

async function scenePicker(B) {
  await B.eval(`(() => { const s = Store.script(); BuildScenePick.open(document.getElementById("modName"), { script: s, beatId: s.start, beat: s.beats[s.start], changed() {}, done() {} }); return true; })()`);
  const rowText = (id) => `(() => { const r = [...document.querySelectorAll(".sp-row")].find((x) => x.title === ${JSON.stringify(id)}); const d = r && r.querySelector(".ds"); return d ? d.textContent : ""; })()`;
  const stand = await B.eval(rowText("fx_stand"));
  ok(/^The man and the woman stand close and kiss under the mock lanterns/.test(stand), "a row shows the scene's OStimNet description, the actors named", stand);
  ok(/mock fire/.test(await B.eval(rowText("fx_sit"))), "the player's own description (MO2's overwrite folder) wins", await B.eval(rowText("fx_sit")));
  const auto = await B.eval(rowText("mk_embrace"));
  ok(/^The man/.test(auto) && /woman/.test(auto), "a scene without one gets a description built from its actions and tags", auto);
  const ids = `[...document.querySelectorAll(".sp-row")].map((x) => x.title).filter(Boolean).join(",")`;
  await B.eval(`(() => { const i = document.querySelector('.sp input[type=search]'); i.value = "mock fire"; i.dispatchEvent(new Event("input")); return true; })()`);
  ok(await B.eval(ids) === "fx_sit", "search finds a scene by what happens in it", await B.eval(ids));
  await B.eval(`(() => { const i = document.querySelector('.sp input[type=search]'); i.value = ""; i.dispatchEvent(new Event("input"));
    const m = document.querySelector('.sp select[aria-label="Mood"]'); m.value = "romantic"; m.dispatchEvent(new Event("change")); return true; })()`);
  ok(await B.eval(ids) === "fx_stand", "the mood filter keeps the romantic scenes", await B.eval(ids));
  log("  shot " + path.relative(ROOT, await B.shot("06b-scene-picker")));
  await B.eval(`(() => { const m = document.querySelector('.sp select[aria-label="Mood"]'); m.value = ""; m.dispatchEvent(new Event("change")); BuildScenePick.close(); return true; })()`);
}

/** a scene step's Clothes row (docs/reference.md section 9c): Take off, some of it, the top; then removed again */
async function clothesRow(B) {
  const sec = `document.querySelector("section.beat .bclothes")`;
  ok(await B.eval(`(() => { const d = ${sec}; return !!d && /Clothes · as they are/.test(d.querySelector(".clothes-title").textContent); })()`), "a scene step has a Clothes row: as they are");
  await B.eval(`(() => { const d = ${sec}; [...d.querySelectorAll("button.add")].find((x) => x.textContent === "+ Take off").click(); return true; })()`);
  await B.eval(`(() => { const m = ${sec}.querySelector('select[aria-label="Take off: what"]'); m.value = "some"; m.dispatchEvent(new Event("change")); return true; })()`);
  const u = await B.eval(`JSON.stringify(Store.script().beats[Store.script().start].undress)`);
  ok(u === JSON.stringify(["top"]), "Take off > some of it writes undress: [\"top\"] for everyone", u);
  ok(await B.eval(`/everyone takes off top/i.test(${sec}.querySelector(".clothes-title").textContent)`), "the row's summary says it in words", await B.eval(`${sec}.querySelector(".clothes-title").textContent`));
  await B.eval(`(() => { ${sec}.scrollIntoView({ block: "start" }); return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("06c-clothes")));
  ok(!(await B.eval(`/null/.test(${sec}.textContent)`)), "no stray text in the row");
  await B.eval(`(() => { ${sec}.querySelector(".cl-row button.x").click(); return true; })()`);
  ok(await B.eval(`Store.script().beats[Store.script().start].undress === undefined`), "× removes it again");
}

/** a scene step's Actors row (docs/reference.md section 9d): a face, then the excitement, a climax target, removed again */
async function actorsRow(B) {
  const sec = `document.querySelector("section.beat .bactors")`;
  ok(await B.eval(`(() => { const d = ${sec}; return !!d && /Actors: as they are/.test(d.querySelector("summary").textContent); })()`), "a scene step has an Actors row: as they are");
  await B.eval(`(() => { const d = ${sec}; d.open = true; [...d.querySelectorAll("button.add")].find((x) => /expression, excitement/i.test(x.textContent)).click(); return true; })()`);
  ok(await B.eval(`Store.script().beats[Store.script().start].expression === "kiss"`), "+ adds a face for everyone (kiss)", await B.eval(`JSON.stringify(Store.script().beats[Store.script().start])`));
  await B.eval(`(() => { const k = ${sec}.querySelector('select[aria-label="Actors: what"]'); k.value = "excitement"; k.dispatchEvent(new Event("change")); return true; })()`);
  await B.eval(`(() => { const n = ${sec}.querySelector('input[aria-label="Excitement (0-100)"]'); n.value = "60"; n.dispatchEvent(new Event("input")); return true; })()`);
  const st = await B.eval(`JSON.stringify(Store.script().beats[Store.script().start])`);
  ok(/"excitement":60/.test(st) && !/"expression"/.test(st), "Face → Excitement 60 writes excitement: 60 (and drops the face)", st);
  ok(await B.eval(`/everyone: excitement 60/.test(${sec}.querySelector("summary").textContent)`), "the summary says it in words", await B.eval(`${sec}.querySelector("summary").textContent`));
  await B.eval(`(() => { [...${sec}.querySelectorAll("button.add")].find((x) => /When someone climaxes/.test(x.textContent)).click(); return true; })()`);
  ok(await B.eval(`(() => { const o = Store.script().beats[Store.script().start].onClimax; return !!o && typeof o.everyone === "string"; })()`), "+ When someone climaxes adds onClimax for anyone");
  await B.eval(`(() => { ${sec}.scrollIntoView({ block: "start" }); return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("06d-actors")));
  ok(!(await B.eval(`/\\b(null|undefined)\\b/.test(${sec}.textContent)`)), "no stray text in the row", await B.eval(`${sec}.textContent`));
  await B.eval(`(() => { [...${sec}.querySelectorAll(".pp-row button.x")].forEach((x) => x.click()); return true; })()`);
  await B.eval(`(() => { [...${sec}.querySelectorAll(".pp-row button.x")].forEach((x) => x.click()); return true; })()`);
  ok(await B.eval(`(() => { const b = Store.script().beats[Store.script().start]; return b.excitement === undefined && b.onClimax === undefined; })()`), "× removes them again");
  ok(await B.eval(`!!document.querySelector('section.beat .line-details input[aria-label="OStim expression of line 1"]')`), "in-game expression is available in Line details");
  const options = `document.querySelector("section.beat .bopts:last-child")`;
  await B.eval(`(() => { const d = ${options}; d.open = true; d.querySelector('input[type="checkbox"]').click(); return true; })()`);
  ok(await B.eval(`Store.script().beats[Store.script().start].noBack === true && /Back stops here/.test(${options}.querySelector("summary").textContent)`), "Back stops here sets noBack and appears in the scene step summary");
  await B.eval(`(() => { ${options}.scrollIntoView({ block: "center" }); return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("06e-back-option")));
  await B.eval(`(${options}.querySelector('input[type="checkbox"]').click(), true)`);
  ok(await B.eval(`Store.script().beats[Store.script().start].noBack === undefined`), "unchecking the Back option removes noBack");
}

async function handPath(B, stamp) {
  log("Home page and the By hand guide");
  await B.go(base() + "/dev/studio/");
  ok(await B.eval(`!document.getElementById("home").hidden`), "the home page shows on launch");
  ok(await B.eval(`!Store.state.pack && document.getElementById("steps").hidden`), "no mod is opened by default, so no steps bar");
  ok(await B.eval(`!document.querySelector("#packSel")`), "no pack dropdown");
  ok(await B.eval(`!document.querySelector(".md-guide")`), "home opens without a guide prompt");
  await B.mouse("#guideBtn");
  ok(await B.eval(`document.activeElement === document.querySelector(".md-guide .x")`), "opening the Guide moves focus into it");
  await B.eval(`document.querySelector(".md-guide .md-foot button").focus()`);
  await B.key("Tab");
  ok(await B.eval(`document.activeElement === document.querySelector(".md-guide .x")`), "Tab wraps inside the Guide");
  await B.key("Escape");
  ok(await B.eval(`document.activeElement.id === "guideBtn"`), "Escape closes the Guide and restores focus");
  await B.mouse("#guideBtn");
  log("  shot " + path.relative(ROOT, await B.shot("01-guide-choice")));
  await B.click('.md-guide [data-guide="hand"]');
  ok(await B.eval(`Prefs.get("guide") === "hand"`), "the choice is kept");
  let s = await atStep(B, "Create your mod");
  ok(s.n === "Step 1 of 9", "the hand path has 9 steps", s.n);
  log("  shot " + path.relative(ROOT, await B.shot("02-hand-step1-home")));
  await B.click("#homeCreate");
  await B.type('.md-create input[aria-label="Mod name"]', `E2E Hand ${stamp}`);
  await B.click('.md-create [data-start="empty"]');
  log("  shot " + path.relative(ROOT, await B.shot("03-create-mod")));
  await B.click(".md-create .md-foot .primary");
  await atStep(B, "Quests: a line that starts it");
  const dir = await B.eval("Store.state.pack.dir");
  ok(/^out\/studio\/e2e-hand-/.test(dir), "the mod is made from the name alone", dir);
  ok(await B.eval(`Store.state.pack.meta.name`) === `E2E Hand ${stamp}`, "its name");
  ok(await B.eval(`Store.state.mode === "quest" && !document.getElementById("steps").hidden && document.getElementById("modName").textContent === ${JSON.stringify(`E2E Hand ${stamp}`)}`), "an empty mod opens at step 1, Quests, with its name in the top bar");
  ok(await B.eval(`[...document.querySelectorAll("#steps [data-mode]")].map((b) => b.textContent.replace(/\\s+/g, "")).join("|")`) === "1Quests|2Stories|3Play", "the steps bar reads 1 Quests, 2 Stories, 3 Play");
  log("  shot " + path.relative(ROOT, await B.shot("04-hand-quests-empty")));

  await B.click(".qm-empty .primary");
  await B.type('.md input[aria-label="Quest title"]', "An evening by the fire");
  await B.click(".md-foot .primary", "Make quest");
  ok(await B.eval(`!document.querySelector(".qm-start input[aria-label='Key']") && !/Talk to .*\\(stage/.test(document.querySelector(".qm-starts") ? document.querySelector(".qm-starts").textContent : "")`), "no raw key field and no duplicate Talk to line");
  await B.eval(`(() => { const m = Store.quests(false), k = Object.keys(m.quests)[0];
    m.npcs.lydia = { id: "Skyrim.esm|0A2C8E", name: "Lydia", female: true };
    m.quests[k].starts.push({ id: "talk", npc: "lydia", say: "Sit with me?", reply: "Gladly.", when: { stage: 10 }, onEnd: {} });
    Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  await atStep(B, "Stories: who is in it");
  log("  shot " + path.relative(ROOT, await B.shot("05-hand-quest-start")));
  await B.click('#steps [data-mode="build"]');
  await B.click(".bl-sidehead .add");
  log("  shot " + path.relative(ROOT, await B.shot("06-hand-story")));
  await B.click(".tour-foot .primary", "Keep Any pair");
  await atStep(B, "Pick the first scene");
  const unchanged = await B.eval("Store.snapshot()");
  await scenePicker(B);
  ok(await B.eval("Store.snapshot()") === unchanged, "opening the picker and changing its search filters leaves the story unchanged");
  // the scene, lines and choice are set the way the editor sets them (the same Store calls), the rest is clicked
  await B.eval(`(() => { const s = Store.script(); s.beats.start.scene = "fx_stand"; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  await clothesRow(B);
  await actorsRow(B);
  await atStep(B, "Write two lines");
  await ringIs(B, `[data-key="start:line:0"]`, "step 5 rings the empty first line, not the whole box", /Type the first line/);
  await B.eval(`(() => { const s = Store.script(); s.beats.start.say = [{ who: "partner", text: "The fire is warm tonight." }, { who: "player", text: "Stay a while." }]; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  await atStep(B, "Add a choice that branches");
  await B.click('#beat-start .ln[data-i="1"] .portrait-emotions summary');
  const portraitInput = '#beat-start .ln[data-i="1"] input[aria-label="Partner portrait emotion on line 2"]';
  await B.type(portraitInput, "happy");
  ok(await B.eval('Store.script().beats.start.say[1].emotions?.partner === "happy"'), "the Studio editor sets another actor's portrait on a player line");
  const viewport = await B.eval("[innerWidth, innerHeight]");
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    log("  shot " + path.relative(ROOT, await B.shot(`07a-portrait-editor-${w}x${h}`)));
  }
  await B.viewport(...viewport);
  await B.type(portraitInput, "");
  ok(await B.eval('!("emotions" in Store.script().beats.start.say[1])'), "clearing the last portrait emotion removes the field");
  await B.click('#beat-start .ln[data-i="1"] .portrait-emotions summary');
  log("  shot " + path.relative(ROOT, await B.shot("07-hand-choice")));
  // step 6, one control at a time: the ring is on the control the card names, an example to copy where you type,
  // and the ring stays on a field while you type in it
  await ringIs(B, `#beat-start .ending [role="radio"]:nth-child(2)`, "step 6 rings Player chooses", /click Player chooses/);
  await B.click(`#beat-start .ending [role="radio"]`, "Player chooses");
  await ringIs(B, `[data-key="start:choice:0"]`, "then the first choice's field, with an example", /first choice.*copy and paste: Sit by the fire/);
  await B.type(`[data-key="start:choice:0"]`, "Sit by the fire");
  await sleep(800);
  await ringIs(B, `[data-key="start:choice:0"]`, "the ring stays on the choice while you type it", /first choice/);
  await B.key("Enter");
  await ringIs(B, `[data-key="start:choice:1"]`, "Enter adds the second choice: its field, with an example", /second choice.*copy and paste: Hold her close/);
  await B.type(`[data-key="start:choice:1"]`, "Hold her close");
  await B.eval(`(document.activeElement.blur(), true)`);
  ok(await B.eval(`(() => { const [a, b] = Store.script().beats.start.choices; return a.next !== b.next && !!Store.script().beats[b.next]; })()`),
    "the new choice goes to its own scene step");
  const branch = await B.eval(`Store.script().beats.start.choices[0].next`);
  await ringIs(B, `#beat-${branch} .add-line`, "an empty branch: the ring is on its Add line", /has no lines yet\. Click Add line there/);
  await B.click(`#beat-${branch} .add-line`);
  await ringIs(B, `[data-key="${branch}:line:0"]`, "then on its new line, with an example", /copy and paste: Then sit\./);
  await B.eval(`(() => { const s = Store.script(); delete s.beats.start.end; for (const k of Object.keys(s.beats)) if (k !== "start") delete s.beats[k];
    s.beats.talk = { scene: "fx_sit", say: [{ who: "partner", text: "Tell me a story." }], end: true };
    s.beats.close = { scene: "mk_embrace", say: [{ who: "partner", text: "Come here." }], end: true };
    s.beats.start.choices = [{ text: "Sit and talk", next: "talk" }, { text: "Hold her close", next: "close" }];
    Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  await atStep(B, "Back to Quests: play the story");
  await B.click('#steps [data-mode="quest"]');
  ok(await B.eval(`OsvTourSteps.hand[0].text(Tour.active().ctx)`) === `Your mod is "E2E Hand ${stamp}".`, "step 1's text once the mod is made says so (no \"Go to the home page\")");
  await B.eval(`(() => { const q = Object.values(Store.quests(false).quests)[0]; q.starts[0].story = Object.keys(Store.scripts())[0]; Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  await B.settle();
  await ringIs(B, `.qm-start input[aria-label="Complete the quest"]`, "step 7 rings Complete the quest (a new quest's stage list has only its own stage)", /tick Complete the quest/);
  await B.eval(`(() => { const m = Store.quests(false), q = Object.values(m.quests)[0], st = Object.keys(Store.scripts())[0];
    q.starts[0].story = st; if (!q.stages.some((x) => x.stage === 20)) q.stages.push({ stage: 20, journal: "", objectives: [], complete: true });
    q.starts[0].onEnd = { stage: 20 }; Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  await atStep(B, "Play: try it as in game");
  log("  shot " + path.relative(ROOT, await B.shot("08-hand-quest-linked")));
  ok(await B.eval(`/: "Sit with me\\?"/.test(document.querySelector("#quest .qm-flowbox") ? document.querySelector("#quest .qm-flowbox").textContent : "")`), "the flow shows the start's line");
  await B.click(".qm-start button", "Try it in Play");
  await B.click(".pl-qline button", "Talk");
  ok(await notDone(B) && (await B.step()).title === "Play: try it as in game", "Talk alone doesn't finish the Play step");
  await playToEnd(B);
  await atStep(B, "Export it as a mod");
  log("  shot " + path.relative(ROOT, await B.shot("09-hand-play")));
  await B.click("#packMenu summary");
  log("  shot " + path.relative(ROOT, await B.shot("10-mod-menu")));
  await B.click("#exportMod");
  await B.click(".md .md-foot .primary");   // "Export", or "Save and export" while an autosave is still on its way
  await atStep(B, "Done! Your mod is exported.", 15000);
  log("  shot " + path.relative(ROOT, await B.shot("11-hand-done")));
  ok(/talk to Lydia and pick "Sit with me\?"/.test(await B.eval(`document.querySelector(".tour-card .tour-text").textContent`)), "the last card says how to find it in game");
  ok(await B.eval("!Store.state.dirty"), "export saved the mod");
  ok(await B.eval(`!/\bnull\b/.test(document.querySelector(".md-mod").textContent)`), "the export report has no stray \"null\" line");
  // the export window (with Install into MO2) can leave the card no room: it is then the pill, which opens it
  if (await B.eval(`(() => { const p = document.querySelector(".tour-pill"); return !!p && !p.hidden; })()`)) await B.click(".tour-pill");
  await B.click(".tour-foot .primary", "Finish");
  ok(!(await B.step()), "Finish closes the guide");

  // a creature actor: its starts are Interact (a prompt on the actor), Talk to is off with the reason shown
  await B.click(".md .md-foot button", "Close");
  await B.click('#steps [data-mode="build"]');
  await B.click(".set-toggle", "Story Settings");
  const setAudience = (value) => B.eval(`(() => {
    const select = document.querySelector('select[aria-label="Audience"]');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event("change"));
    return true;
  })()`);
  await setAudience("true");
  ok(await B.eval('Store.script().public === true'), "the Studio editor marks a story public");
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    await B.eval(`document.querySelector('select[aria-label="Audience"]').scrollIntoView({ block: "center" })`);
    await B.settle();
    ok(await B.eval(`(() => {
      const r = document.querySelector('select[aria-label="Audience"]').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    })()`), `the Audience selector fits at ${w}×${h}`);
    log("  shot " + path.relative(ROOT, await B.shot(`11e-public-story-${w}x${h}`)));
  }
  await B.viewport(...viewport);
  await setAudience("");
  ok(await B.eval('Store.script().public === undefined'), "the Studio editor returns to private by default");
  await B.click(".set-toggle", "Hide Story Settings");

  await B.click('#steps [data-mode="quest"]');
  await B.eval(`(() => { const m = Store.quests(false), q = Object.values(m.quests)[0];
    m.npcs.farkas = { id: "Skyrim.esm|01A692", name: "Farkas", female: false, type: "mockwolf" };
    q.starts.push({ id: "beast", npc: "farkas", interact: "Approach", refuse: "Farkas growls.", when: { stage: 10, pairing: "F" }, onEnd: {} });
    Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  await B.eval(`(() => { const c = [...document.querySelectorAll(".qm-start")].pop(); c.scrollIntoView({ block: "center" }); return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("11b-quest-creature")));
  ok(await B.eval(`(() => { const c = [...document.querySelectorAll(".qm-start")].pop(), t = [...c.querySelectorAll(".qm-how button")].find((b) => b.textContent === "Talk to");
    return !!t && t.disabled && !!c.querySelector(".qm-why") && /Approach/.test(document.querySelector("#quest .qm-flowbox").textContent); })()`), "a creature's start is Interact, Talk to is off and says why, the flow shows the prompt");

  await B.eval(`(() => { document.querySelector('.qm-start input[placeholder="Automatic"]').closest('details').open = true; return true; })()`);
  const priorityInput = '.qm-start label:has(input[placeholder="Automatic"]) input';
  await B.type(priorityInput, "65");
  ok(await B.eval("Object.values(Store.quests(false).quests)[0].starts[0].topicPriority === 65"),
    "the Talk to editor stores the dialogue priority");
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    await B.eval(`document.querySelector(${JSON.stringify(priorityInput)}).scrollIntoView({ block: "center" })`);
    log("  shot " + path.relative(ROOT, await B.shot(`11d-dialogue-priority-${w}x${h}`)));
  }
  await B.viewport(...viewport);
  await B.type(priorityInput, "");
  ok(await B.eval('!Object.hasOwn(Object.values(Store.quests(false).quests)[0].starts[0], "topicPriority")'),
    "clearing the priority restores the automatic value");

  // Again (a cooldown) and affection on Lydia's start, through the card's own controls
  await B.eval(`(() => { const c = document.querySelector(".qm-start"), s = c.querySelector('select[aria-label="Again"]');
    s.value = "day"; s.dispatchEvent(new Event("change")); return true; })()`);
  await B.eval(`(() => { const b = [...document.querySelector(".qm-start").querySelectorAll("button.add")].find((x) => x.textContent === "+ Affection"); b.click(); return true; })()`);
  await B.eval(`(() => { const cb = [...document.querySelector(".qm-start").querySelectorAll("label.qm-check")].find((l) => /affection is/.test(l.textContent)).querySelector("input");
    cb.checked = true; cb.dispatchEvent(new Event("change"));
    const n = document.querySelector('.qm-start input[aria-label="Affection"]');
    n.value = "3"; n.dispatchEvent(new Event("change")); return true; })()`);
  const st0 = await B.eval(`JSON.stringify(Object.values(Store.quests(false).quests)[0].starts[0])`);
  ok(/"cooldown":24/.test(st0) && /"affection":\{"lydia":"\+1"\}/.test(st0) && /"affection":">=3"/.test(st0), "Again: Once a day, + Affection (Lydia goes up by 1) and \"Only if Lydia's affection is at least 3\" write the start", st0);
  await B.eval(`(() => { const n = document.querySelector('.qm-start input[aria-label="Affection"]');
    n.value = ""; n.dispatchEvent(new Event("change")); return true; })()`);
  ok(await B.eval(`Object.values(Store.quests(false).quests)[0].starts[0].when.affection === undefined`),
    "clearing the affection threshold clears the condition");
  ok(await B.eval(`/once a day/.test(document.querySelector("#quest .qm-flowbox").textContent)`), "the flow says once a day");
  await B.click(".qm-aff", "Affection");
  await waitFor(() => B.eval(`!!document.querySelector(".md")`), 3000, "the affection dialog");
  log("  shot " + path.relative(ROOT, await B.shot("11c-quest-affection")));
  await B.eval(`(() => { const on = [...document.querySelectorAll(".md label.qm-check")].find((l) => /relationship rank/.test(l.textContent)).querySelector("input"); on.checked = true; on.dispatchEvent(new Event("change")); return true; })()`);
  await B.click(".md .md-foot .primary", "Save");
  const lyd = await B.eval(`JSON.stringify(Store.quests(false).npcs.lydia.affection || null)`);
  ok(lyd === JSON.stringify({ ranks: { friend: 3, confidant: 6, lover: 10 } }), "the actor's Affection dialog sets the relationship ranks (friend 3, confidant 6, lover 10)", lyd);
  // the start's affection condition back off, so the rest of the run plays it as before
  await B.eval(`(() => { const st = Object.values(Store.quests(false).quests)[0].starts[0]; delete st.when.affection; delete st.cooldown; Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  // an event start: "On its own", When the player arrives at a place, Where: an inn, not sneaking
  await B.eval(`(() => { const q = Object.values(Store.quests(false).quests)[0]; q.starts.push({ id: "inn", npc: "farkas", spell: "Approach", when: { stage: 10 }, onEnd: { stage: 20 } });
    Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  const lastStart = `[...document.querySelectorAll(".qm-start")].pop()`;
  await B.eval(`(() => { const b = [...${lastStart}.querySelectorAll(".qm-how button")].find((x) => x.textContent === "On its own"); b.click(); return true; })()`);
  const pick = (aria, value) => B.eval(`(() => { const s = ${lastStart}.querySelector('select[aria-label="${aria}"]'); if (!s) return false; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  ok(await pick("When", "arrive"), "an On its own start has a When picker");
  ok(await pick("Place", "inn"), "and a Where with the kinds of place");
  ok(await pick("Sneaking", "false"), "and the player's situation");
  await B.eval(`(() => { ${lastStart}.scrollIntoView({ block: "center" }); return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("11c-quest-event")));
  ok(await B.eval(`(() => { const st = Object.values(Store.quests(false).quests)[0].starts.find((s) => s.id === "inn");
    return st.on === "arrive" && st.spell == null && JSON.stringify(st.when.where) === JSON.stringify({ places: ["inn"], sneaking: false }); })()`), "the start is saved as on: arrive with where: an inn, not sneaking");
  ok(await B.eval(`/Arrives at an inn/.test(document.querySelector("#quest .qm-flowbox").textContent) && /an inn/.test(${lastStart}.querySelector(".qm-chips").textContent)`), "the flow says Arrives at an inn; the place shows as a chip");

  // the actor search: Enter picks the first one found, also when pressed before the search has answered
  await B.click(".qm-actors button.add, button.add", "+ Add actor");
  await waitFor(() => B.eval(`!!document.querySelector('.md input[aria-label="Character name"]')`), 3000, "the actor search");
  await B.type('.md input[aria-label="Character name"]', "lyd");
  await B.key("Enter");
  await waitFor(() => B.eval(`!document.querySelector('.md input[aria-label="Character name"]')`), 4000, "Enter to pick").catch(() => {});
  ok(await B.eval(`!document.querySelector('.md input[aria-label="Character name"]') && Object.values(Store.quests(false).npcs).some((n) => n.name === "Lydia")`), "in the actor search, Enter picks the first one found");
  await extendPath(B);
  // saved, so the next page load has no "unsaved changes" prompt
  await B.eval(`(document.getElementById("save").click(), true)`);
  await waitFor(() => B.eval(`!Store.state.dirty`), 8000, "the save").catch(() => ok(false, "the mod saves after the actor search"));
  return dir;
}

/** Extend a mod: the mock game's made-up romance plugin, browsed, its forms used as hooks of the open quest */
async function extendPath(B) {
  log("Extend a mod (the mock's Mock Romance.esp)");
  await B.eval(`(Store.setMode("quest"), true)`);
  await B.click("button.qm-ext-pick");
  await waitFor(() => B.eval(`[...document.querySelectorAll(".md .qm-pick")].some((b) => /Mock Romance\\.esp/.test(b.textContent))`), 5000, "the plugin list");
  ok(true, "the plugin list has the enabled mods' plugins (Mock Romance.esp)");
  await B.click(".md .qm-pick", "Mock Romance.esp");
  await waitFor(() => B.eval(`!!document.querySelector(".qm-extrow")`), 5000, "the plugin to read");
  ok(await B.eval(`Store.quests(false).extends.plugin === "Mock Romance.esp" && /1 quests, 1 actor, 1 globals, 2 factions, 1 dialogue topics/.test(document.querySelector(".qm-extbody").textContent)`), "the mod's plugin reads: its quest, actor, global, factions and topic");
  ok(await B.eval(`/Mira and I are lovers now\\./.test(document.querySelector(".qm-extlist").textContent)`), "its quest's stages show their journal text");
  log("  shot " + path.relative(ROOT, await B.shot("05b-extend-browse")));
  const stage50 = `[...document.querySelectorAll(".qm-extstage")].find((r) => /stage 50/.test(r.textContent))`;
  await B.eval(`(${stage50}.querySelector(".qm-extact").click(), true)`);
  // stage 50's script starts their own OStim scene (the mock's .pex files): the "their scene or yours" suggestion
  await waitFor(() => B.eval(`[...document.querySelectorAll(".qm-exttheirs")].some((x) => !x.hidden)`), 5000, "the stage's scene to be found");
  ok(await B.eval(`(() => { const t = [...document.querySelectorAll(".qm-exttheirs")].filter((x) => !x.hidden); return t.length === 1 && /Stage 50 plays Mock Romance's own sex scene/.test(t[0].textContent) && /Play the original scene \\(Mock Romance\\)/.test(t[0].textContent) && /Play the new scene \\(OStim VN\\)/.test(t[0].textContent) && /mock_mira_river_regular/.test(t[0].textContent); })()`),
    "stage 50 plays their own scene: the suggestion names both choices (and only that stage gets one)", await B.eval(`[...document.querySelectorAll(".qm-exttheirs")].filter((x) => !x.hidden).map((x) => x.textContent)`));
  await B.click(".qm-exttheirs .qm-extact", "Hand \"original\" over");
  ok(await B.eval(`(() => { const st = Object.values(Store.quests(false).quests)[0].starts[0]; return !!(st.endings && st.endings.original && st.endings.original.quests["Mock Romance.esp|000D62"] === 50); })()`), "the button hands the ending \"original\" over to their stage 50");
  await B.click(".md .qm-seg button", "Factions");
  await B.click(".qm-extact", "Line shows only if the actor is in it");
  await B.click(".md .qm-seg button", "Globals");
  await B.click(".qm-extact", "After the story, days passed");
  await B.click(".md .qm-seg button", "Dialogue");
  await B.click(".qm-extact", "New line for Mira");
  const m = await B.eval(`(() => { const m = Store.quests(false), q = Object.values(m.quests)[0]; return { m, q }; })()`);
  const id = "Mock Romance.esp|000D62";
  ok(m.q.startsAfter && m.q.startsAfter[id] === ">=50" && m.q.startsWithGame === false, "Start my quest at this stage: startsAfter, and not with the game", m.q.startsAfter);
  const st0 = m.q.starts[0];
  ok(st0.when.factions && st0.when.factions["Mock Romance.esp|000D65"] === ">=0", "a faction condition on the start", st0.when.factions);
  ok(st0.onEnd.globals && st0.onEnd.globals["Mock Romance.esp|000D64"] === "days+1", "a global set after the story (a cooldown)", st0.onEnd.globals);
  const mira = Object.entries(m.m.npcs).find(([, n]) => n.id === "Mock Romance.esp|000D63");
  const st1 = mira && m.q.starts.find((s) => s.npc === mira[0]);
  ok(!!st1 && st1.when.quests && st1.when.quests[id] === ">=30", "New line for Mira: the actor, a start with their topic's stage condition", st1 && st1.when);
  await B.key("Escape");
  const built = await B.eval(`(() => { const r = Esp.build(Store.quests(false), Esp.packOptions(Store.state.pack.meta)); return { masters: r.masters, lint: Esp.lint(Esp.parse(r.bytes)).filter((x) => x.level === "error").map((x) => x.where + ": " + x.msg) }; })()`);
  ok(built.masters.includes("Mock Romance.esp") && !built.lint.length, "the plugin export has the mod as a master and lints clean", built);
  ok(await B.eval(`/Mock Lovers/.test(document.querySelector("#quest").textContent)`), "the start card names the faction it reads (from the plugin)");
  log("  shot " + path.relative(ROOT, await B.shot("05c-extend-hooks")));
}

module.exports = { handPath };
