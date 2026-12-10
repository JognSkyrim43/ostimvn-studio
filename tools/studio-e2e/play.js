/* tools/studio-e2e.js, group "play": 3b: Play's states and the layout. */
"use strict";
const fs = require("fs");
const path = require("path");
const mock = require("../studio-mock.js");
const { ROOT, base, log, ok, tool, waitFor } = require("./lib.js");

async function playAndLayout(B, stamp) {
  log("Play: empty state, Talk, a scene step with no lines, More; the layout at 1280x720 and 390x844");
  const mk = (name, meta, files) => {
    const d = path.join(ROOT, "out", "studio", name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "pack.json"), JSON.stringify(Object.assign({ id: name, author: "e2e", version: "1.0.0" }, meta), null, 2));
    for (const [f, j] of Object.entries(files)) fs.writeFileSync(path.join(d, f), JSON.stringify(j, null, 2));
    return "out/studio/" + name;
  };
  const empty = mk(`e2e-play-empty-${stamp}`, { name: "E2E no stories" }, { "scripts.json": {} });
  const events = mk(`e2e-play-events-${stamp}`, { name: "E2E event starts" }, {
    "scripts.json": {},
    "quests.json": { plugin: "OSVQ_E2EEvents.esp", npcs: { serana: { id: "Dawnguard.esm|002B6C", name: "Serana", female: true } },
      quests: { visit: { title: "A visit", stages: [{ stage: 10, journal: "Visit Serana." }],
        starts: [{ id: "arrival", npc: "serana", on: "arrive", parallelStages: true,
          when: { quests: { "Other.esp|001234": "<20" } }, onEnd: { quests: { "Other.esp|001234": 20 } } }] } } },
  });
  const full = mk(`e2e-play-${stamp}`, { name: "E2E Serana by the fire, a mod with a name too long for the top bar", portraits: ["mock-player-male"] }, {
    "scripts.json": {
      "e2e-fire": { title: "By the fire", pairing: "MF", start: "start", beats: {
      start: { scene: "fx_stand", say: [{ who: "partner", text: "You came back. I was starting to think the cold had taken you." }, { who: "player", text: "Not yet." }],
        prompt: "What now?", choices: [{ text: "Sit with her", next: "sit" }, { text: "Kiss her", next: "beat1" }] },
      sit: { scene: "fx_sit", say: [{ who: "partner", text: "Sit. The fire is warm." }], end: true },
      beat1: { say: [], end: true } } },
      // what a scene step does in game (clothes, face, excitement, climax, a sequence, onClimax): Play shows it in words
      "e2e-fx": { title: "Effects", pairing: "MF", start: "a", onClimax: { partner: "after" }, beats: {
        a: { scene: "fx_stand", undress: { partner: ["top", "hands"] }, expression: "kiss", excitement: { partner: 40, player: 30 }, climax: { player: "hold" },
          say: [{ who: "partner", text: "Closer.", expression: "moan", emotions: { player: "happy" } }], next: "b" },
        b: { noBack: true, sequence: "e2e-seq", say: [{ who: "partner", text: "Watch." }, { who: "player", text: "I see." }], next: "c", sets: { "e2e.result": 2 } },
        c: { scene: "fx_stand", say: [{ who: "partner", text: "Again?" }], end: true, sets: { "e2e.result": "+1" } },
        after: { noBack: true, say: [{ who: "partner", text: "That was something." }], end: true } } },
      "e2e-memory": { title: "She remembers", pairing: "MF", start: "meet",
        requires: { flags: { "e2e.visits": 0 } }, setup: { furniture: { type: "bed", required: false } }, beats: {
        meet: { scene: "fx_stand", sets: { "e2e.visits": 2 }, say: [
          { who: "partner", text: "Nice to meet you.", requires: { flags: { "e2e.visits": 0 } } },
          { who: "partner", text: "I saved you a seat.", requires: { flags: { "e2e.visits": ">=2" } } },
        ], choices: [
          { text: "Introduce yourself", next: "end", requires: { flags: { "e2e.visits": 0 } } },
          { text: "Sit down", next: "tell", sets: { "e2e.visits": "+1" } },
        ] },
        tell: { say: [{ who: "partner", text: "I was hoping you'd ask." }],
          next: [{ beat: "remember", requires: { flags: { "e2e.visits": ">=3" } } }, { beat: "end" }] },
        remember: { scene: "fx_stand_b", say: [{ who: "partner", text: "That was the night it snowed." }], end: true },
        end: { say: [{ who: "partner", text: "Good night." }], end: true },
      } },
      "e2e-bed-replay": { title: "Talk by the bed", pairing: "MF", start: "sit",
        setup: { furniture: { type: "bed", required: true } }, beats: {
          sit: { scene: "fx_lie", say: [{ who: "partner", text: "Let's stay here a bit." }], next: "stand" },
          stand: { scene: "fx_stand", say: [{ who: "partner", text: "Good night." }], end: true },
        },
      },
      "e2e-fit": { title: "Preview requirements", pairing: "MF", start: "start",
        requires: { flags: { "e2e.route": 1 }, hour: [20, 5] },
        beats: {
          start: { scene: "fx_stand", say: [{ who: "partner", text: "Right on time." }], next: "jump" },
          jump: { sets: { "e2e.entry": "+1" }, say: [
            { who: "partner", text: "We can go through now.", requires: { flags: { "e2e.entry": 3 } } },
          ], next: [{ beat: "done", requires: { flags: { "e2e.exit": ">1" } } }] },
          done: { say: [{ who: "partner", text: "Here we are." }], end: true },
        },
      },
      "e2e-no-fit": { title: "Missing bed", trigger: "test", pairing: "MF", start: "start",
        requires: { furniture: "bed", flags: { "e2e.blocked": 1 } },
        beats: { start: { scene: "fx_stand", say: [{ who: "partner", text: "Hello." }], end: true } },
      },
      "e2e-no-opening": { title: "Missing opening", pairing: "MF", start: "start",
        setup: { furniture: { type: "table", required: true } },
        beats: { start: { scene: "OARE_MissingOpening", say: [{ who: "partner", text: "Hello." }], end: true } },
      },
      // for the Who switch: two women on a bench, a woman and a creature
      "e2e-ff": { title: "Two on a bench", pairing: "FF", setup: { furniture: { type: "bench" } }, start: "a", beats: { a: { scene: "mk_ff_sit", say: [{ who: "partner", text: "Sit." }], end: true } } },
      "e2e-wolf": { title: "The wolf", pairing: [{ sex: "F" }, { type: "mockwolf", sex: "M" }], start: "a", beats: { a: { scene: "mk_wolf_greet", say: [{ who: "narrator", text: "It sniffs the air." }], end: true } } },
      "e2e-watch": { title: "From the doorway", watch: true, pairing: "F", cast: { guest: {} },
        setup: { furniture: { type: "chair" } }, start: "watch", beats: {
          watch: { scene: "mk_solo_rest", say: [{ who: "narrator", text: "You wait by the door." }],
            choices: [{ text: "Join in", next: "join" }, { text: "Leave", next: "leave" }] },
          join: { end: true, then: { story: "e2e-join", join: true }, say: [{ who: "narrator", text: "You step inside." }] },
          leave: { end: true, leave: true, say: [{ who: "narrator", text: "You head home." }] },
        } },
      "e2e-join": { title: "Inside", pairing: "MF", cast: { guest: {} },
        setup: { furniture: { type: "chair" } }, start: "join", beats: {
          join: { scene: "e2e_pair_chair", end: true, say: [{ who: "guest", text: "Come sit by me." }] },
        } } },
    "quests.json": { plugin: "OSVQ_E2EFire.esp", npcs: { serana: { id: "Dawnguard.esm|002B6C", name: "Serana", female: true } },
      quests: { fire: { title: "By the fire", type: "side", startsWithGame: true,
        stages: [{ stage: 10, journal: "Serana waits by the fire.", objectives: [{ text: "Talk to Serana", target: "serana", index: 10 }] }, { stage: 20, journal: "We sat by the fire.", complete: true, objectives: [] }],
        starts: [{ id: "talk", npc: "serana", say: "Sit with me?", reply: "Gladly.", story: "e2e-fire", when: { stage: 10 }, endings: { BEAT1: { stage: 20, resultFlags: { "e2e.command": 300 } } } },
          { id: "retry", on: "script", event: "retry", when: { stage: 10, flags: { "e2e.retry": 0 } }, onEnd: { flags: { "e2e.retry": 1 } } }] } } },
  });
  await B.size(1280, 720);
  await B.go(base() + "/dev/studio/");
  const open = async (dir, mode) => { await B.eval(`Store.loadPacks().then(() => Store.loadPack(${JSON.stringify(dir)})).then(() => { Store.setMode(${JSON.stringify(mode)}); return true; })`); await B.settle(); };

  // a mod with no story: an empty state, no scene and no stray lines behind it
  await open(empty, "play");
  await waitFor(() => B.eval(`!document.querySelector(".pl-empty").hidden`), 30000, "the empty state");   // the first Play waits for the 3D stage (three.js from its CDN, software WebGL)
  ok(await B.eval(`!PlayMode.frame() && !PlayMode.host.st && /no stories yet/.test(document.querySelector(".pl-empty").textContent)`), "Play on a mod with no story shows an empty state, with no overlay page or scene");
  log("  shot " + path.relative(ROOT, await B.shot("21-play-empty")));

  // the toolbar: Story, Restart and Talk in sight; the rest under More
  await open(full, "play");
  await waitFor(() => B.eval(`!!PlayMode.frame() && !!PlayMode.frame().contentWindow.Director && PlayMode.frame().contentWindow.Director.active`), 15000, "the story to play");
  const bar = await B.eval(`(() => { const vis = (e) => !!e && e.getClientRects().length > 0 && !e.closest("details:not([open])");
    const k = (n) => document.querySelector('#play [data-k="' + n + '"]');
    return { main: ["script", "restart", "questbtn"].every((n) => vis(k(n))), more: ["flagsbtn", "cam", "logbtn", "check", "standins"].every((n) => !vis(k(n)) && k(n).closest(".pl-more")) }; })()`);
  ok(bar.main && bar.more, "the Play toolbar shows Story, Restart and Talk; Flags, Camera, Log, Would it play? and stand-ins are under More", bar);
  await B.eval(`(() => { document.querySelector(".pl-more").open = true; return true; })()`);
  log("  shot " + path.relative(ROOT, await B.shot("22-play-more")));
  await B.eval(`(() => { document.querySelector(".pl-more").open = false; return true; })()`);

  await B.eval(`(PlayMode.restart("e2e-no-opening"), true)`);
  await waitFor(() => B.eval(`document.querySelector('[data-k="endedText"]').textContent === "Opening unavailable"`), 8000, "the unavailable opening");
  ok(await B.eval(`!PlayMode.frame() && !PlayMode.host.st && document.querySelector(".pl-stage").hidden && !document.querySelector(".pl-ended").hidden &&
    /Open Animations RE/.test(document.querySelector('[data-k="endedWhy"]').textContent)`),
    "Play shows the missing source when no opening fits and creates no preview thread");
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    log("  shot " + path.relative(ROOT, await B.shot(`22b-opening-unavailable-${w}x${h}`)));
  }
  await B.viewport(1280, 720);

  // a quest's start: the actor of the start is the partner, the dialogue box is beside the panel, nothing to grade
  await B.eval(`(() => { PlayQuest.open(); return true; })()`);
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    log("  shot " + path.relative(ROOT, await B.shot(`22c-script-event-${w}x${h}`)));
  }
  await B.viewport(1280, 720);
  await B.click(".pl-qline button", "Fire event");
  ok(await B.eval(`PlayMode.host.flags["e2e.retry"] === 1 && ![...document.querySelectorAll(".pl-qline button")].some((b) => b.textContent === "Fire event")`),
    "Play fires the named event, and its updated condition hides the start");
  ok(await B.eval(`[...document.querySelectorAll('.pl-qline')].some((line) => line.textContent.includes('Player to Serana: "Sit with me?"'))`),
    "Talk attributes the line the player picks to the player");
  await B.click(".pl-qline button", "Talk");
  await waitFor(() => B.eval(`(() => { const D = PlayMode.frame() && PlayMode.frame().contentWindow.Director; return !!D && D.active && D.name === "e2e-fire"; })()`), 15000, "the start's story to play");
  await waitFor(() => B.eval(`/Serana/.test(PlayMode.frame().contentDocument.querySelector("#vnDlg").textContent)`), 5000).catch(() => {});
  await B.settle();
  const lay = await B.eval(`(() => { const panel = document.querySelector(".pl-quest").getBoundingClientRect(), f = PlayMode.frame(), fr = f.getBoundingClientRect();
    const box = f.contentDocument.getElementById("vnDlg").getBoundingClientRect(), say = f.contentDocument.querySelector("#vnDlg .say, #vnDlg [class*=say]");
    const partner = document.querySelector('.pl-cast input[data-role="partner"]');
    return { frameLeft: fr.left, panelRight: panel.right, boxLeft: fr.left + box.left, boxRight: fr.left + box.right, boxBottom: fr.top + box.bottom, frameRight: fr.right, frameBottom: fr.bottom,
      font: say ? parseFloat(getComputedStyle(say).fontSize) : 0, partner: partner ? partner.value : null,
      grade: [...document.querySelectorAll(".pl-quest button")].some((b) => /reached its end|stopped early/i.test(b.textContent)), who: f.contentDocument.querySelector("#vnDlg").textContent }; })()`);
  ok(lay.frameLeft >= lay.panelRight - 1 && lay.boxLeft >= lay.panelRight && lay.boxRight <= lay.frameRight + 1 && lay.boxBottom <= lay.frameBottom + 1, "the dialogue box is beside the Talk panel, fully in view", lay);
  ok(lay.font >= 16, "the dialogue text reads at 1280x720 (16 px or more)", lay.font);
  ok(lay.partner === "Serana" && /Serana/.test(lay.who), "the start's actor (Serana) plays the partner, in the toolbar and the dialogue", { partner: lay.partner, who: lay.who });
  ok(!lay.grade, "Play doesn't ask whether the story reached its end");
  log("  shot " + path.relative(ROOT, await B.shot("23-play-talk")));

  await B.eval(`(() => { const st = PlayMode.host.st; st.speed = 1; st.actors[0].excitement = 49; return true; })()`);
  await waitFor(() => B.eval(`PlayMode.host.st.actors[0].excitement !== 49`), 2500, "the excitement tick in a kissing scene");
  ok(await B.eval(`PlayMode.host.st.actors[0].excitement === 50 && PlayMode.host.st.actors[0].climaxes === 0`),
    "kissing caps the preview actor's excitement below a climax");

  // a choice to a scene step with no lines: a note says so and goes on; the quest moves on by itself
  await B.eval(`(() => { const D = PlayMode.frame().contentWindow.Director; D.choose(1); return true; })()`);
  await waitFor(() => B.eval(`!document.querySelector(".pl-note").hidden`), 10000, "the no-lines note");
  ok(await B.eval(`/has no lines yet/.test(document.querySelector(".pl-note").textContent) && !document.querySelector('.pl-note [data-k="noteGo"]').hidden`), "a scene step with no lines shows a note with Go on");
  log("  shot " + path.relative(ROOT, await B.shot("24-play-no-lines")));
  await B.click('.pl-note [data-k="noteGo"]');
  await waitFor(() => B.eval(`/stage 20, completed/.test(document.querySelector(".pl-quest-body").textContent)`), 8000, "the quest to move on").then(() => ok(true, "Go on applies the reached beat's ending"), () => ok(false, "Go on applies the reached beat's ending"));
  ok(await B.eval(`[...document.querySelectorAll('.pl-qline .why')].some((line) => /Unmet requirements: this quest's stage is 10/.test(line.textContent))`),
    "Talk describes the earlier stage as a requirement after the quest advances");
  ok(await B.eval(`document.querySelector(".pl-note").hidden`), "the note goes when the story ends");
  ok(await B.eval(`document.querySelector(".pl-qlog").textContent.includes('OSV_ScriptResult {"e2e.command":300}') &&
    !("e2e.command" in PlayMode.host.flags)`), "the completed quest ending logs its run result without modifying the Play flags");

  // what a scene step does in game: words under the scene, Climax buttons (a held climax does nothing, onClimax jumps),
  // a sequence waits for "Sequence ends", Back puts the excitement back
  await B.eval(`(() => { document.querySelector('.pl-quest [data-k="questClose"]').click(); PlayMode.restart("e2e-fx", "", true); return true; })()`);
  const D = `PlayMode.frame().contentWindow.Director`, fxText = `[...document.querySelectorAll(".pl-fx-list span")].map((x) => x.textContent).join(" | ")`;
  await waitFor(() => B.eval(`!!PlayMode.frame() && !!${D} && ${D}.active && ${D}.name === "e2e-fx" && ${D}.beatId === "a" && !document.querySelector(".pl-fx").hidden`), 15000, "the effects story to play");
  await waitFor(() => B.eval(`/Face \\(\\w+\\): moan/.test(${fxText})`), 5000).catch(() => {});
  let fx = await B.eval(fxText);
  ok(/\w+: takes off top, hands/.test(fx) && /Face: kiss/.test(fx) && /Excitement: \w+ 40, Player 30/.test(fx) && /Climax held for Player/.test(fx) && /When \w+ climaxes: goes to after \(any scene step\)/.test(fx),
    "Play shows the step's effects under the scene (clothes, face, excitement, held climax, onClimax)", fx);
  ok(/Face \(\w+\): moan/.test(fx), "and a line's face when the line shows", fx);
  const playerPortrait = `PlayMode.frame().contentDocument.querySelector('#stage [data-who="player"] .lit')`;
  const happyPortrait = await waitFor(() => B.eval(`${playerPortrait}?.src.endsWith("/happy.png") && ${playerPortrait}.naturalWidth > 0`), 5000, "the player's happy portrait").catch(() => false);
  ok(happyPortrait, "Play applies the speaking partner's emotion map to the player's portrait");
  const flags = await B.eval(`PlayMode.frame().contentWindow.Bridge.call("sets", { sets: {
    "e2e.result": 10, "e2e.bool": 3, "e2e.string": 7, "e2e.float": 9
  } }).then(() => PlayMode.frame().contentWindow.Bridge.call("sets", { sets: {
    "e2e.result": "+2", "e2e.bool": true, "e2e.string": "invalid", "e2e.float": 4.5
  } })).then((r) => ({ before: r.before, flags: { ...PlayMode.host.flags } }))`);
  ok(Object.keys(flags.before).length === 1 && flags.before["e2e.result"] === 10 && flags.flags["e2e.result"] === 12 &&
    flags.flags["e2e.bool"] === 3 && flags.flags["e2e.string"] === 7 && flags.flags["e2e.float"] === 9,
  "Play's flag undo includes only valid integer changes", flags);
  const btns = await B.eval(`[...document.querySelectorAll('.pl-fx [data-fx="climax"]')].map((b) => b.textContent)`);
  ok(btns.length === 2 && btns.includes("Climax: Player"), "a Climax button per actor (the story has onClimax)", btns);
  log("  shot " + path.relative(ROOT, await B.shot("24b-play-effects")));
  await B.click('.pl-fx [data-fx="climax"][data-form="20"]', "Climax: Player");
  await B.settle();
  fx = await B.eval(fxText);
  ok(/Climax held for Player: nothing happens/.test(fx) && (await B.eval(`${D}.beatId`)) === "a", "the player's climax is held: nothing happens, the story stays", fx);
  await B.eval(`(${D}.forward(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "b" && !!document.querySelector('.pl-fx [data-fx="seq"]')`), 8000, "the sequence step");
  fx = await B.eval(fxText);
  ok(/Plays the sequence e2e-seq \(continues by itself\)/.test(fx) && /Back stops here/.test(fx) && !(await B.eval(`${D}.canForward()`)), "Play shows the sequence and the Back limit, and Next waits for sequence end", fx);
  await B.click('.pl-fx [data-fx="seq"]', "Sequence ends");
  await waitFor(() => B.eval(`${D}.beatId === "c"`), 8000, "the story to go on after the sequence").then(() => ok(true, "Sequence ends: the story goes on by itself"), () => ok(false, "Sequence ends: the story goes on by itself"));
  await waitFor(() => B.eval(`PlayMode.host.flags["e2e.result"] === 3 && ${D}.canBack()`), 5000, "the last beat's flags");
  await B.settle();
  await B.eval(`(${D}.back(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "b" && PlayMode.host.flags["e2e.result"] === 2 && /Back: excitement as it was/.test(${fxText})`), 5000, "Back to the boundary");
  ok(await B.eval(`(() => { const f = PlayMode.frame(), back = f.contentDocument.getElementById("vnBack");
    if (back.disabled) return false;
    back.click();
    return f.contentWindow.VN.pos === 0 && back.disabled && !${D}.canBack();
  })()`), "Back restores flags and excitement, and rereads lines up to the noBack beat's first line");

  await B.eval(`(PlayMode.restart("e2e-fx", "", true), true)`);
  await waitFor(() => B.eval(`!!PlayMode.frame() && !!${D} && ${D}.active && ${D}.beatId === "a"`), 15000, "the effects story to restart");
  await B.eval(`(${D}.forward(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "b" && PlayMode.host.st.sequence`), 8000, "the sequence to start again");
  await B.click('.pl-fx [data-fx="climax"]:not([data-form="20"])');
  await waitFor(() => B.eval(`${D}.beatId === "after"`), 8000, "onClimax during the sequence");
  fx = await B.eval(fxText);
  ok(/\w+ climaxes/.test(fx), "and says who climaxed", fx);
  ok(await B.eval(`!PlayMode.host.st.sequence && !document.querySelector('.pl-fx [data-fx="seq"]')`), "a climax stops the sequence even when its destination keeps the same scene");
  await B.eval(`(${D}.back(), true)`);
  ok(await B.eval(`${D}.beatId === "after" && !${D}.canBack()`), "the partner's Climax branches during the sequence, and Back cannot undo it");

  await B.eval(`(PlayMode.restart("e2e-memory", "", true), true)`);
  await waitFor(() => B.eval(`!!PlayMode.frame() && !!${D} && ${D}.name === "e2e-memory" && !${D}.moving && ${D}.choices().length === 1`),
    10000, "the memory story's filtered choices");
  ok(await B.eval(`PlayMode.frame().contentDocument.querySelector("#vnText").textContent === "I saved you a seat." &&
    ${D}.choices()[0].text === "Sit down"`), "Studio Play filters lines and choices using the current beat's sets");
  await B.eval(`(${D}.choose(0), ${D}.forward(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "remember" && !${D}.moving`), 10000, "the remembered route");
  ok(await B.eval(`PlayMode.host.flags["e2e.visits"] === 3 && PlayMode.host.st.sceneId === "fx_stand_b"`),
    "Studio Play resolves the conditional next and arrives at the ending pose");

  const replayButton = (id) => `PlayMode.frame().contentDocument.getElementById("${id}")`;
  ok(await B.eval(`${replayButton("vnEnding")}.textContent === "The End" &&
    !${replayButton("vnFinish")}.hidden && !${replayButton("vnReplay")}.hidden`), "the final line shows The End, Finish and Replay");
  await B.eval(`(${replayButton("vnReplay")}.click(), true)`);
  await waitFor(() => B.eval(`PlayMode.host.st.replaying && ${D}.beatId === "meet" && ${D}.choices().length === 1`),
    10000, "the one-shot story to replay without its optional bed");
  ok(await B.eval(`PlayMode.host.st.sceneId === "fx_stand" && PlayMode.host.flags["e2e.visits"] === 3 &&
    !${replayButton("pReplayTag")}.hidden && ${replayButton("pReplayTag")}.textContent === "Replay"`),
    "replay returns the one-shot story to its opening pose on the floor");
  await B.eval(`(${D}.choose(0), ${D}.forward(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "remember" && !${D}.moving`), 10000, "the remembered route during replay");
  ok(await B.eval(`PlayMode.host.flags["e2e.visits"] === 3 && ${replayButton("vnReplay")}.hidden &&
    !${replayButton("vnFinish")}.hidden && ${replayButton("pReplayTag")}.hidden`),
    "Studio Replay keeps the real flags and offers Finish at the replayed ending");
  await B.eval(`(${replayButton("vnFinish")}.click(), true)`);
  await waitFor(() => B.eval("!PlayMode.host.st?.active"), 10000, "Finish to close the rehearsal");

  await B.eval(`(PlayMode.restart("e2e-bed-replay", "", true), true)`);
  await waitFor(() => B.eval(`!!PlayMode.frame() && !!${D} && ${D}.name === "e2e-bed-replay" &&
    ${D}.beatId === "sit" && !${D}.moving`), 10000, "the bed story to open");
  await B.eval(`(${D}.forward(), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "stand" && !${D}.moving`), 10000, "the bed story's standing ending");
  ok(await B.eval(`PlayMode.host.st.sceneId === "fx_stand" && PlayMode.host.st.furniture === "bed"`),
    "the standing ending keeps the live thread's bed");
  await B.eval(`(${replayButton("vnReplay")}.click(), true)`);
  await waitFor(() => B.eval(`PlayMode.host.st.replaying && ${D}.beatId === "sit" &&
    PlayMode.host.st.sceneId === "fx_lie"`), 10000, "the replay to return to the bed opening");
  ok(await B.eval("PlayMode.host.st.furniture === 'bed'"), "Replay returns to the bed after a standing ending");

  const playControl = (key) => `#play [data-k="${key}"]`;
  const control = (key) => `document.querySelector(${JSON.stringify(playControl(key))})`;
  const fitText = control("fitText");
  const startedAt = (beat) => waitFor(() => B.eval(`!!PlayMode.frame() && !!${D} && ${D}.name === "e2e-fit" &&
    ${D}.beatId === "${beat}" && !${D}.moving`), 15000, "the preview requirements story to play");
  await B.eval(`(PlayMode.restart("e2e-fit"), true)`);
  await waitFor(() => B.eval(`!${control("fitPlay")}.hidden`), 10000, "Set it and play");
  ok(await B.eval(`!${control("anyway")}.hidden && !${control("whyBtn")}.hidden &&
    PlayMode.host.flags["e2e.route"] === undefined`), "the block offers a fix, Play anyway and Game state without editing flags");
  for (const [w, hgt] of [[2560, 1440], [1920, 1080]]) {
    await B.size(w, hgt);
    log("  shot " + path.relative(ROOT, await B.shot(`play-fit-blocked-${w}`)));
  }
  await B.click(playControl("fitPlay"));
  await startedAt("start");
  ok(await B.eval(`PlayMode.host.flags["e2e.route"] === 1 && (WouldPlay.game.hour >= 20 || WouldPlay.game.hour < 5) &&
    ${fitText}.textContent.includes("Preview: set") && ${fitText}.textContent.includes("e2e.route = 1")`),
    "Set it and play changes the necessary preview flags and hour and shows a note");
  log("  shot " + path.relative(ROOT, await B.shot("play-fit-note-1920")));
  await B.size(2560, 1440);
  log("  shot " + path.relative(ROOT, await B.shot("play-fit-note-2560")));
  await B.size(1280, 720);
  await B.click(playControl("fitDismiss"));
  ok(await B.eval(`${control("fitNote")}.hidden && !Store.state.dirty && Store.scripts()["e2e-fit"].requires.flags["e2e.route"] === 1`),
    "the preview note dismisses and the pack stays clean");

  await B.eval(`(() => { const s = ${control("beat")}; s.value = "jump"; s.onchange(); return true; })()`);
  await waitFor(() => B.eval(`!${control("fitPlay")}.hidden && /Start at .*We can go through now/.test(${control("endedWhy")}.textContent)`),
    10000, "the Start at block");
  await B.click(playControl("fitPlay"));
  await startedAt("jump");
  ok(await B.eval(`PlayMode.host.flags["e2e.entry"] === 3 && PlayMode.host.flags["e2e.exit"] === 2 &&
    ${fitText}.textContent.includes("e2e.entry = 2") &&
    PlayMode.frame().contentDocument.querySelector("#vnText").textContent === "We can go through now."`),
    "Start at preserves the beat, accounts for its sets and fits both the line and route");
  await B.eval(`(${D}.forward(), true)`);
  await startedAt("done");

  await B.eval(`(() => { const input = ${control("fitState")}; input.checked = true; return input.onchange(); })()`);
  await B.go(base() + "/dev/studio/");
  await waitFor(() => B.eval(`!!${control("fitState")}`), 10000, "Play controls after reload");
  ok(await B.eval(`${control("fitState")}.checked`), "the automatic fit preference survives a reload");
  await open(full, "play");
  await B.eval(`(PlayMode.restart("e2e-fit"), true)`);
  await startedAt("start");
  ok(await B.eval(`${control("ended")}.hidden && !${control("fitNote")}.hidden && PlayMode.host.flags["e2e.route"] === 1`),
    "automatic fit plays and reports its changes without the block");
  await B.eval(`(WouldPlay.game.pass["furniture|bed"] = false, PlayMode.restart("e2e-no-fit"), true)`);
  await waitFor(() => B.eval(`!${control("ended")}.hidden && !${control("anyway")}.hidden`), 10000, "the blocked story");
  ok(await B.eval(`${control("fitPlay")}.hidden && ${control("fitNote")}.hidden && PlayMode.host.flags["e2e.blocked"] === undefined`),
    "an unavailable bed still blocks Play without applying a partial fix");

  // the Who switch follows a story picked while another plays: the first pairing the story fits, a creature's too
  for (const [id, want] of [["e2e-ff", /^Woman \+ Woman$/], ["e2e-wolf", /wolf/i], ["e2e-fire", /^Man \+ Woman$/]]) {
    await B.eval(`(() => { const s = document.querySelector('#play [data-k="script"]'); s.value = ${JSON.stringify(id)}; s.onchange(); return true; })()`);
    await B.settle();
    const who = await B.eval(`(() => { const p = document.querySelector('#play [data-k="pairing"]'), e = document.querySelector('#play [data-k="ended"]');
      return { label: p.selectedOptions[0] ? p.selectedOptions[0].textContent : "", ended: e && !e.hidden ? e.textContent : "" }; })()`);
    ok(want.test(who.label) && !/"sexes"/.test(who.ended), `Play: picking '${id}' sets Who to the pairing it is for`, who);
  }

  // the layout at 390x844: the top bar's buttons and the steps in view, the editors stacked, no sideways scroll
  for (const [w, hgt] of [[1280, 720], [390, 844]]) {
    await B.size(w, hgt);
    for (const mode of ["quest", "build", "play"]) {
      await B.eval(`(() => { Store.setMode(${JSON.stringify(mode)}); return true; })()`);
      await B.settle();
      const r = await B.eval(`(() => { const W = innerWidth, H = innerHeight, inView = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= W + 1 && r.top >= -1 && r.bottom <= H + 1; };
        const top = ["homeBtn", "save", "aiBtn", "guideBtn"].map((id) => document.getElementById(id)).concat([...document.querySelectorAll("#steps button")]);
        const pane = document.getElementById(${JSON.stringify(mode)}), side = pane.querySelector(".bl-side, .qm-side"), main = pane.querySelector(".bl-main, .qm-main");
        return { top: top.filter((e) => !inView(e)).map((e) => e.id || e.textContent.trim()), scroll: document.scrollingElement.scrollWidth > W + 1 || document.scrollingElement.scrollTop !== 0,
          paneTop: pane.getBoundingClientRect().top, barBottom: document.getElementById("top").getBoundingClientRect().bottom,
          mainW: main ? main.getBoundingClientRect().width : W, sideW: side ? side.getBoundingClientRect().width : 0 }; })()`);
      ok(!r.top.length && !r.scroll && r.paneTop >= r.barBottom - 1, `${w}x${hgt} ${mode}: Home, the steps, Save, AI and Guide are in view, under them the pane, no sideways scroll`, r);
      if (w < 600 && mode !== "play") ok(r.mainW >= w - 2 && r.sideW >= w - 2, `${w}x${hgt} ${mode}: the side column stacks above the editor at full width`, r);
      log("  shot " + path.relative(ROOT, await B.shot(`25-layout-${w}-${mode}`)));
    }
  }
  await B.size(390, 844);
  await B.eval(`(() => { Store.setMode("play"); PlayMode.restart(); PlayQuest.open(); return true; })()`);
  await waitFor(() => B.eval(`!!PlayMode.frame() && !PlayMode.frame().hidden && !!PlayMode.frame().contentWindow.Director && PlayMode.frame().contentWindow.Director.active`), 15000, "the story to play again");
  await B.settle();
  const narrow = await B.eval(`(() => { const p = document.querySelector(".pl-quest").getBoundingClientRect(), f = PlayMode.frame(); if (!f) return { frame: false };
    const fr = f.getBoundingClientRect(); return { panelBottom: p.bottom, frameTop: fr.top, frameH: fr.height }; })()`);
  ok(narrow.frameTop >= narrow.panelBottom - 1 && narrow.frameH > 200, "390 px: the Talk panel is above the overlay page, not over it", narrow);
  log("  shot " + path.relative(ROOT, await B.shot("26-play-390-talk")));
  await B.size(1440, 900);
  await open(events, "play");
  await B.eval(`(PlayQuest.open(), true)`);
  const stageInput = '.pl-qgame input[aria-label="Other.esp|001234: stage"]';
  const stageValue = `document.querySelector(${JSON.stringify(stageInput)}).value`;
  const hasArrival = `[...document.querySelectorAll(".pl-qline button")].some((b) => b.textContent === "It happens")`;
  await B.eval(`(() => { const input = document.querySelector(${JSON.stringify(stageInput)}); input.value = "5"; input.onchange(); return true; })()`);
  await B.click(".pl-qline button", "It happens");
  ok(await B.eval(`${stageValue} === "20" && !(${hasArrival})`), "Play shows the changed external stage and gates the next arrival");
  await B.click(".pl-quest-body button", "New game");
  ok(await B.eval(`${stageValue} === "5" && (${hasArrival})`), "New game restores the authored external stage and enables the arrival again");
  for (const [w, h] of [[2560, 1440], [1920, 1080]]) {
    await B.viewport(w, h);
    log("  shot " + path.relative(ROOT, await B.shot(`27-play-new-game-${w}x${h}`)));
  }
  await B.viewport(1440, 900);
  await B.eval(`(Store.setMode("quest"), true)`);
  await B.click("#qm-start-arrival .qm-how button", "Interact");
  const converted = await B.eval(`(() => {
    const model = Store.quests(false), st = model.quests.visit.starts[0];
    const check = QuestCore.check(model, { scripts: Store.scripts() });
    if (check.errors) return { issues: check.items.filter((i) => i.level === "error") };
    const plugin = Esp.build(model);
    return { prompt: st.interact, hasBatch: Object.hasOwn(st, "parallelStages"), hasEffect: !!plugin.model.quests.visit.starts[0].fids?.effect,
      issues: Esp.lint(Esp.parse(plugin.bytes)).filter((i) => i.level === "error") };
  })()`);
  ok(converted.prompt && !converted.hasBatch && converted.hasEffect && !converted.issues.length,
    "converting an opted-in event to Interact clears the batch field and exports a valid prompt", converted);
  await editorRenames(B);
  await open(full, "play");
  await B.eval(`(() => {
    Store.state.scenes.e2e_pair_chair = { ...Store.state.scenes.fx_stand, furniture: "chair" };
    PlayMode.restart("e2e-watch", "", true);
    return true;
  })()`);
  await waitFor(() => B.eval(`!!PlayMode.frame()?.contentWindow.Director && ${D}.name === "e2e-watch" && ${D}.choices().length === 2`),
    10000, "the watch story’s Join in choice");
  const guest = await B.eval(`PlayMode.host.st.roles.guest`);
  ok(await B.eval(`PlayMode.host.st.actors.length === 1 && !PlayMode.host.st.actors[0].player`), "the watch scene begins without the player in its cast");
  await B.eval(`(${D}.choose(0), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "join" && !${D}.moving`), 8000, "the watch ending");
  await B.eval(`(PlayMode.frame().contentDocument.getElementById("vnFinish").click(), true)`);
  await waitFor(() => B.eval(`PlayMode.host.st?.script === "e2e-join" && ${D}.name === "e2e-join"`), 10000, "the story the player joins");
  ok(await B.eval(`PlayMode.host.st.actors.length === 2 && PlayMode.host.st.actors.some((a) => a.player) &&
    PlayMode.host.st.roles.guest === ${guest} && PlayMode.host.st.sceneId === "e2e_pair_chair"`),
    "Join in keeps the guest and adds the player to a compatible scene");

  const closing = await B.eval(`(() => {
    const host = PlayMode.host, actor = host.st.actors.find((a) => !a.player);
    const lines = PlayMode.frame().contentWindow.OSV_LINES.triggers;
    const hasPartner = () => lines.end.flat().some((line) => line.who === "partner");
    host.setClosingLines(true);
    const human = hasPartner();
    actor.type = "werewolf";
    host.setClosingLines(true);
    const creature = hasPartner(), narrator = lines.end.flat().some((line) => line.who === "narrator");
    delete actor.type;
    host.setClosingLines(true);
    return { human, creature, narrator };
  })()`);
  ok(closing.human && !closing.creature && closing.narrator, "generic closing beats skip creature speakers and keep narration", closing);

  await B.eval(`(() => {
    Store.state.scenes.e2e_pair_chair.furniture = "bench";
    PlayMode.restart("e2e-watch", "", true);
    return true;
  })()`);
  await waitFor(() => B.eval(`!!PlayMode.frame()?.contentWindow.Director && ${D}.name === "e2e-watch" && ${D}.choices().length === 2`),
    10000, "the watch story to restart");
  await B.eval(`(${D}.choose(0), true)`);
  await waitFor(() => B.eval(`${D}.beatId === "join" && !${D}.moving`), 8000, "the join ending with mismatched furniture");
  await B.eval(`(PlayMode.frame().contentDocument.getElementById("vnFinish").click(), true)`);
  await waitFor(() => B.eval(`!document.querySelector(".pl-ended").hidden`), 10000, "the failed join to end the preview");
  ok(await B.eval(`(() => {
    const why = document.querySelector('[data-k="endedWhy"]');
    return !why.hidden && /opening scene for this place/.test(why.textContent);
  })()`), "the end screen reports why the player could not join");

  return [empty, full, events];
}

async function editorRenames(B) {
  await B.eval(`(() => {
    const model = Store.quests(false), start = model.quests.visit.starts[0], files = Store.state.pack.files;
    start.story = "e2e-path";
    model.quests.visit.starts.push({ id: "other-path", stories: ["e2e-path", "e2e-link"] });
    const beats = { a: { end: true, say: [{ who: "guide", text: { en: "Follow {guide}.", fr: "Suivez {guide}." } }] } };
    files["scripts.json"] = { "e2e-path": { title: "Trail", start: "a", cast: { guide: {} },
      setup: { positions: ["guide", "player"], dominant: ["guide"] }, beats } };
    files["links.json"] = {
      "e2e-link": { start: "a", beats: { a: { end: true, then: { story: "e2e-path", fallback: "e2e-path" } } } },
      "e2e-path-alt": { versionOf: "e2e-path", pairing: "FF", start: "a", beats: BuildUtil.clone(beats) },
    };
    Store.select("e2e-path");
    Store.setMode("build");
    BuildHistory.reset();
  })()`);
  const settings = ".card .set-toggle";
  if (!await B.eval(`document.querySelector(${JSON.stringify(settings)}).getAttribute("aria-expanded") === "true"`))
    await B.click(settings);
  const checkId = (id) => B.eval(`(() => {
    const all = Store.scripts(), starts = Store.quests(false).quests.visit.starts;
    const chain = all["e2e-link"].beats.a.then;
    return Store.state.scriptId === "${id}" && !!all["${id}"] && chain.story === "${id}" && chain.fallback === "${id}"
      && all["e2e-path-alt"].versionOf === "${id}" && starts[0].story === "${id}" && starts[1].stories[0] === "${id}";
  })()`);
  await B.type('input[aria-label="Story id"]', "e2e-new-path");
  ok(await checkId("e2e-new-path") && await B.eval(`["scripts.json","links.json","quests.json"].every(f => Store.unsavedFiles().includes(f))`),
    "renaming a story rewrites references across script files and quest starts, and marks all changed files");
  await B.click("#undo");
  ok(await checkId("e2e-path") && await B.eval("!BuildHistory.canUndo()"), "one Undo restores the old story id and every reference");
  await B.click("#redo");
  ok(await checkId("e2e-new-path"), "Redo restores the new story id and every reference");

  await B.type('input[aria-label="Role name"]', "scout");
  ok(await B.eval(`(() => {
    const s = Store.script(), line = s.beats.a.say[0];
    const speaker = document.querySelector("select.who");
    return Object.hasOwn(s.cast, "scout") && line.who === "scout" && line.text.en === "Follow {scout}."
      && line.text.fr === "Suivez {scout}." && s.setup.positions.join() === "scout,player" && s.setup.dominant.join() === "scout"
      && Store.scripts()["e2e-path-alt"].beats.a.say[0].who === "scout"
      && speaker.value === "scout" && ![...speaker.options].some(o => o.value === "guide");
  })()`), "renaming a cast role updates speakers, translated tokens, seating, and versions that inherit the cast");
}

/** a real AI app: OpenCode, configured as the Connect window says, asked for one read-only tool call */

module.exports = { playAndLayout };
