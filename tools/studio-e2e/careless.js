/* tools/studio-e2e.js, group "careless": 4: a careless user on the guides. */
"use strict";
const path = require("path");
const { ROOT, sleep, base, log, counts, ok, waitFor, notDone, atStep, playToEnd } = require("./lib.js");

/** the guide's state on screen: where the card (or its pill) is, what it covers, whether the top bar is reachable */
const SANE = `(() => {
  const vis = (el) => !!el && !el.hidden && el.getClientRects().length > 0, R = (el) => el.getBoundingClientRect();
  const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const card = document.querySelector(".tour-card"), pill = document.querySelector(".tour-pill"), ring = document.querySelector(".tour-ring");
  const shown = vis(card) ? card : vis(pill) ? pill : null, top = document.getElementById("top");
  const t = Tour.active(), step = t && OsvTourSteps[t.path][t.i];
  let ringOn = null, ringAt = null, cover = 0, avoid = 0;
  if (vis(ring)) {
    // where the ring goes (its style), not where its slide is now: headless Chrome may not run the transition
    const st = ring.style, r = { left: parseFloat(st.left), top: parseFloat(st.top), width: parseFloat(st.width), height: parseFloat(st.height) };
    r.right = r.left + r.width; r.bottom = r.top + r.height;
    ringAt = [r.left, r.top, r.width, r.height, innerWidth, innerHeight].map(Math.round).join(",");
    // what is under the ring: something real, not the page's background
    ring.style.visibility = "hidden"; if (shown) shown.style.visibility = "hidden";
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    ring.style.visibility = ""; if (shown) shown.style.visibility = "";
    ringOn = el && el !== document.body && el !== document.documentElement ? el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : "") : null;
    if (shown) cover = over(R(shown), { left: r.left + 6, top: r.top + 6, right: r.right - 6, bottom: r.bottom - 6 });
  }
  if (shown && step && step.avoid) for (const el of step.avoid(t.ctx) || []) if (el && el.getClientRects && vis(el)) avoid += over(R(shown), R(el));
  return { title: t && !t.hidden ? (typeof step.title === "function" ? step.title(t.ctx) : step.title) : null, topY: R(top).top,
    scroll: document.documentElement.scrollTop + document.body.scrollTop, shown: shown === card ? "card" : shown === pill ? "pill" : null,
    ring: vis(ring), ringOn, ringAt, cover, avoid, overTop: shown ? over(R(shown), R(top)) : 0 };
})()`;
async function sane(B, what) {
  // the guide places its card and ring on its own clock (a check every 700 ms, a frame after a resize): the state
  // it settles in counts, so a bad one is looked at again for up to 2.5 s
  let s, bad;
  for (const t0 = Date.now(); ;) {
    s = await B.eval(SANE); bad = saneBad(s);
    if (!bad.length || Date.now() - t0 > 2500) break;
    await sleep(100);
  }
  ok(!bad.length, what, bad.join("; ") + (bad.length ? ` [${s.title}]` : ""));
  return s;
}
function saneBad(s) {
  const bad = [];
  if (s.topY < 0 || s.scroll) bad.push(`the page scrolled (top bar at ${s.topY}, scroll ${s.scroll})`);
  if (!s.shown) bad.push("no card and no pill");
  if (s.ring && !s.ringOn) bad.push(`the ring points at nothing (x,y,w,h,window: ${s.ringAt})`);
  if (s.cover) bad.push(`the card covers its target (${s.cover} px²)`);
  if (s.avoid) bad.push(`the card covers the fields the step asks for (${s.avoid} px²)`);
  if (s.overTop) bad.push("the card covers the top bar");
  return bad;
}
const text = (B) => B.eval(`(() => { const c = document.querySelector(".tour-card:not([hidden]) .tour-text"); return c ? c.textContent : ""; })()`);

async function carelessPath(B, stamp) {
  log("The By hand guide with a careless user (1280x720)");
  await B.viewport(1280, 720);
  await B.go(base() + "/dev/studio/?guide=hand");
  await atStep(B, "Create your mod");
  ok(!(await B.eval(`!!document.querySelector('.tour-card [data-tour="skip"]')`)), "the first step can't be skipped");
  await B.click("#homeCreate");
  await B.type('.md-create input[aria-label="Mod name"]', `E2E Careless ${stamp}`);
  await B.click('.md-create [data-start="quest"]');
  await B.click(".md-create .md-foot .primary");
  await atStep(B, "Quests: a line that starts it");
  const dir = await B.eval("Store.state.pack.dir");
  await B.settle();
  let t = await text(B);
  ok(!/\+ Start/.test(t) && /Add an actor/.test(t), "with a start already there it doesn't say + Start; with no actors it says how to add one", t);
  await sane(B, "step 2: the top bar is in place and the card leaves the start's fields free");
  log("  shot " + path.relative(ROOT, await B.shot("21-careless-quest")));
  await B.viewport(390, 844);
  await sane(B, "at 390 px wide: the card fits, covers nothing it must not, the page doesn't scroll");
  log("  shot " + path.relative(ROOT, await B.shot("21b-careless-narrow")));
  await B.viewport(1280, 720);

  // Resume later, then the Guide window: its Continue says which guide and which step (B.mouse waits like a reader)
  await B.mouse('.tour-foot button', "Resume later");
  await B.mouse("#guideBtn");
  const cont = await B.eval(`(() => { const b = document.querySelector('.md-guide [data-tour="continue"]'); return b ? b.textContent : ""; })()`);
  ok(cont === "Continue the By hand guide (step 2 of 9)", "the Guide window's Continue names the guide and the step", cont);
  await B.mouse('.md-guide [data-tour="continue"]');
  await atStep(B, "Quests: a line that starts it");

  // wandering off mid-step: every section, the home page, the menus
  for (const [sel, name] of [['#steps [data-mode="build"]', "Stories"], ['#steps [data-mode="play"]', "Play"], ["#homeBtn", "Home"], ['#steps [data-mode="quest"]', "Quests"]]) {
    await B.mouse(sel);
    const s = await sane(B, `on ${name} mid-step: same step, the ring on something real, nothing covered`);
    ok(s.title === "Quests: a line that starts it", `on ${name} the step stays`, s.title);
    if (name === "Home") ok(/Click Quests at the top/.test(await text(B)), "on Home it says where to go", await text(B));
  }
  await B.mouse("#packMenu summary");
  await sane(B, "with the Mod menu open the card leaves it free");
  await B.key("Escape");
  ok(await B.eval(`!document.getElementById("packMenu").open && !document.querySelector(".tour-card").hidden`), "Escape closes the open menu first, the card stays");
  await B.key("Escape");
  ok(await B.eval(`document.querySelector(".tour-card").hidden && !document.querySelector(".tour-pill").hidden`), "Escape again shrinks the card to a pill");
  log("  shot " + path.relative(ROOT, await B.shot("22-careless-pill")));
  await B.mouse(".tour-pill");
  ok(await B.eval(`!document.querySelector(".tour-card").hidden`), "the pill opens the card again");

  // the start, filled in by hand; text in another language than the mod's doesn't count
  await B.eval(`(() => { const m = Store.quests(false), q = Object.values(m.quests)[0];
    m.npcs.lydia = { id: "Skyrim.esm|0A2C8E", name: "Lydia", female: true }; q.starts[0].npc = "lydia"; q.starts[0].say = { de: "Setz dich zu mir?" }; q.starts[0].reply = "Gladly.";
    Store.questsChanged({ structural: true }); QuestMode.render(); return true; })()`);
  ok(await notDone(B) && (await B.step()).title === "Quests: a line that starts it", "a line only in German doesn't finish the step (the mod is in English)");
  await B.eval(`(() => { const q = Object.values(Store.quests(false).quests)[0]; q.starts[0].say = "Sit with me?"; Store.questsChanged({}); QuestMode.render(); return true; })()`);
  await atStep(B, "Stories: who is in it");
  await B.mouse('#steps [data-mode="build"]');
  await sane(B, "step 3: the ring is on the pairing under the title");
  const ringAt = await B.eval(`(() => { const s = document.querySelector(".tour-ring").style, r = { left: parseFloat(s.left), top: parseFloat(s.top) }, b = document.querySelector(".for-btn").getBoundingClientRect(); return [r.left + 6, r.top + 6, b.left, b.top]; })()`);
  ok(Math.abs(ringAt[0] - ringAt[2]) < 3 && Math.abs(ringAt[1] - ringAt[3]) < 3, "the ring is on the pairing button under the title", ringAt.concat(await B.eval("Store.state.mode")));
  ok(/Click the cast/.test(await text(B)), "step 3 explains the cast button when the quest already names someone");
  await B.mouse(".tour-foot .primary", "Keep this cast");
  await atStep(B, "Pick the first scene");
  // a double click on Skip step skips one step, not two
  await B.cardReady();
  await B.eval(`(() => { const b = document.querySelector('.tour-card [data-tour="skip"]'); b.click(); const b2 = document.querySelector('.tour-card [data-tour="skip"]'); if (b2) b2.click(); return true; })()`);
  await B.settle();
  ok((await B.step()).title === "Write two lines", "a double click on Skip step skips one step", (await B.step()).title);
  await B.eval(`(() => { const s = Store.script(); s.beats.start.say = [{ who: "partner", text: { de: "Das Feuer ist warm." } }, { who: "player", text: { de: "Bleib noch." } }]; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  ok(await notDone(B) && (await B.step()).title === "Write two lines", "two lines only in German don't finish \"Write two lines\"");
  await B.eval(`(() => { const s = Store.script(); s.beats.start.scene = "fx_stand"; s.beats.start.say = [{ who: "partner", text: "The fire is warm tonight." }, { who: "player", text: "Stay a while." }]; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  await atStep(B, "Add a choice that branches");
  await sane(B, "step 6: the card leaves the lines and the ending free");
  log("  shot " + path.relative(ROOT, await B.shot("23-careless-choice")));
  // both choices to one new, empty scene step: not a branch, and it would get stuck in game
  await B.eval(`(() => { const s = Store.script(); delete s.beats.start.end; s.beats.beat1 = { end: true };
    s.beats.start.choices = [{ text: "Kiss her", next: "beat1" }, { text: "Talk", next: "beat1" }]; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  ok(await notDone(B) && (await B.step()).title === "Add a choice that branches" && /both go to scene step "beat1"/.test(await text(B)), "two choices into one step don't finish it, and it says why", await text(B));
  await B.eval(`(() => { const s = Store.script(); s.beats.beat2 = { end: true }; s.beats.start.choices[1].next = "beat2"; Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  ok(await notDone(B) && (await B.step()).title === "Add a choice that branches" && /scene step "beat1", which has no lines yet/.test(await text(B)), "branches with no lines don't finish it (they get stuck in game)", await text(B));
  await sane(B, "step 6 on an empty branch: the ring is on its Add line, the card leaves its lines free");
  await B.click("#packMenu summary"); await B.click("#exportMod");
  ok(await B.eval(`!!document.querySelector(".md .osv-stuck")`), "Export as mod warns about a story that can get stuck");
  await sane(B, "with the Export window open the card leaves it free");
  log("  shot " + path.relative(ROOT, await B.shot("24-careless-stuck-export")));
  await B.key("Escape");
  await B.eval(`(() => { const s = Store.script(); s.beats.beat1 = { scene: "fx_sit", say: [{ who: "partner", text: "Come here." }], end: true }; s.beats.beat2 = { say: [{ who: "partner", text: "Tell me a story." }], end: true };
    Store.changed(Store.state.scriptId); BuildMode.refresh(); return true; })()`);
  // The template already links the story to the quest. Show that completed step before moving on to Play.
  await atStep(B, "Back to Quests: play the story");
  ok(await B.eval("Tour.active().already"), "step 7 explains that the template already linked the story");
  await sleep(1300);
  ok((await B.step()).title === "Back to Quests: play the story" && !/Click Quests/.test(await text(B)),
    "an already completed step stays put and omits the completed instruction");
  await B.mouse('.tour-foot [data-tour="next"]');
  await atStep(B, "Play: try it as in game");

  // a reload (saved first), and Back out of the Studio and Forward again: the guide reopens its mod at the same step
  await B.click("#save"); await waitFor(() => B.eval("!Store.state.dirty"), 8000, "the save").catch(() => {});
  await B.eval(`(Store.setMode("home"), true)`);
  await B.go(base() + "/dev/studio/");
  await atStep(B, "Play: try it as in game");
  ok(await B.eval(`Store.state.pack && Store.state.pack.dir === ${JSON.stringify(dir)} && Store.state.mode === "quest"`), "after a reload the tutorial's mod is open again, at the step's place");
  await sane(B, "after a reload");
  await B.send("Page.navigate", { url: "about:blank" }); await waitFor(() => B.eval("location.href === 'about:blank' && document.readyState === 'complete'"), 8000, "about:blank");
  await B.send("Runtime.evaluate", { expression: "history.back()" });
  await waitFor(() => B.eval("location.pathname.startsWith('/dev/studio') && document.readyState === 'complete' && !!window.StudioReady"), 15000, "the Studio after Back");
  await atStep(B, "Play: try it as in game");
  ok(await B.eval(`Store.state.pack && Store.state.pack.dir === ${JSON.stringify(dir)}`), "after Back out of the Studio and in again, the same mod and step");
  // another mod open: the guide says so and offers the way back, and points at nothing in the other mod
  await B.eval(`(async () => { const p = Store.state.packs.find((x) => x.dir.startsWith("examples/")); await Store.loadPack(p.dir); return true; })()`);
  await waitFor(async () => /another mod is open/.test(await text(B)), 3000).catch(() => {});
  await B.settle();
  ok(/another mod is open/.test(await text(B)) && !(await B.eval(`!document.querySelector(".tour-ring").hidden`)), "in another mod: it says so and rings nothing", await text(B));
  await B.mouse(".tour-foot .primary", "Open");
  await waitFor(() => B.eval(`Store.state.pack.dir === ${JSON.stringify(dir)}`), 5000, "the tutorial's mod");
  ok(true, "Open brings the tutorial's mod back");

  // what an earlier step made is gone (the story deleted): back to that step, with a note; Undo, and forward again
  await B.mouse('#steps [data-mode="build"]');
  await B.eval(`(Store.removeScript(Object.keys(Store.scripts())[0]), true)`);
  await atStep(B, "Stories: who is in it", 6000);
  ok(/isn't there any more/.test(await B.eval(`document.querySelector(".tour-card .tour-note-back") ? document.querySelector(".tour-card .tour-note-back").textContent : ""`)), "it says why it went back");
  await sane(B, "back at the Stories step");
  log("  shot " + path.relative(ROOT, await B.shot("25a-careless-back")));
  await B.mouse("#undo");
  await atStep(B, "Play: try it as in game", 6000);
  ok(true, "after Undo it returns to where it was, past the steps that are done");

  await B.mouse('#steps [data-mode="quest"]');
  await sane(B, "step 8 on Quests");
  await B.mouse(".qm-start button", "Try it in Play");
  await B.mouse(".pl-qline button", "Talk");
  await waitFor(() => B.eval(`!!document.querySelector(".pl-qwait")`), 8000).catch(() => {});
  await B.settle();
  await sane(B, "step 8 while the story plays");
  log("  shot " + path.relative(ROOT, await B.shot("25-careless-play")));
  await playToEnd(B);
  await atStep(B, "Export it as a mod");
  ok(!/Install into MO2/.test(await text(B)) || !!(await B.eval("Store.app && Store.app.mo2Mods")), "Install into MO2 is named only where it exists", await text(B));
  await B.mouse("#packMenu summary");
  await sane(B, "step 9 with the Mod menu open: the menu is free");
  log("  shot " + path.relative(ROOT, await B.shot("26-careless-modmenu")));
  await B.click("#exportMod");
  ok(await B.eval(`!document.querySelector(".md .osv-stuck")`), "no stuck warning on a story that can't get stuck");
  await B.click(".md .md-foot .primary, .md .primary", "Export");
  await atStep(B, "Done! Your mod is exported.", 15000);
  await B.click(".md .md-foot button", "Close");
  await B.mouse('.tour-foot [data-tour="finish"]');
  ok(!(await B.step()), "Finish closes the guide");
  await B.mouse("#guideBtn");
  ok(await B.eval(`!!document.querySelector(".md-guide") && !document.querySelector('.md-guide [data-guide="skip"]')`), "the Guide window doesn't offer \"Skip, just open the Studio\"");
  ok(await B.eval(`!document.querySelector('.md-guide [data-tour="continue"]')`), "after Finish the Guide window has nothing to continue");
  await B.key("Escape");

  // the AI path without an AI app: switch to By hand, keeping the mod; skipped to the end, it never says done
  log("The AI guide without an AI app");
  await B.eval(`(Tour.start("ai"), true)`);
  await atStep(B, "Create your mod");
  // a click right as a card appears is taken for the second click of a double click: B.mouse waits like a reader would
  await B.mouse(".tour-foot .primary", "Use the open mod");
  await atStep(B, "Connect your AI app");
  await sane(B, "the Connect step");
  log("  shot " + path.relative(ROOT, await B.shot("27-ai-connect")));
  await B.mouse('.tour-card [data-tour="no-ai"]');
  await waitFor(() => B.eval("Tour.active().path === 'hand'"), 3000).catch(() => {});
  await B.settle();
  const s = await B.eval(`({ path: Tour.active().path, title: document.querySelector(".tour-card:not([hidden]) h3") ? document.querySelector(".tour-card h3").textContent : "" })`);
  ok(s.path === "hand" && s.title === "Play: try it as in game", "\"I don't have an AI app\" switches to By hand, at the first thing left to do", s);
  await B.eval(`(Tour.exit(), true)`);
  // a new, empty mod and every AI step skipped
  await B.eval(`(Tour.start("ai"), true)`);
  await B.click("#homeBtn");
  await B.click("#homeCreate");
  await B.type('.md-create input[aria-label="Mod name"]', `E2E Empty ${stamp}`);
  await B.click('.md-create [data-start="empty"]');
  await B.click(".md-create .md-foot .primary");
  await atStep(B, "Connect your AI app");
  const empty = await B.eval("Store.state.pack.dir");
  // Connect is done already (this page has answered an AI's calls): Next; the rest skipped
  for (let i = 0; i < 5; i++) { await B.mouse('.tour-card [data-tour="skip"], .tour-card [data-tour="next"]'); }
  await atStep(B, "Your mod is still empty");
  log("  shot " + path.relative(ROOT, await B.shot("28-ai-empty-end")));
  ok(true, "skipped to the end on an empty mod, it says the mod is still empty");
  await B.eval(`(Tour.exit(), true)`);
  await B.viewport(1440, 900);
  return [dir, empty];
}

module.exports = { carelessPath };
