/* The tutorial's "By hand" path, as data for js/guide/tour.js (the step format is described there). Each step's
   done() looks at the real mod, so a step finishes when the thing is really there, however it was made, and only
   when it works: text in the mod's main language, lines in each branch, a story that can't get stuck.
   OsvTourSteps.lib: the checks both paths share (js/guide/steps-ai.js uses them too). */
(function () {
  "use strict";
  const T = (window.OsvTourSteps = window.OsvTourSteps || {});
  const S = () => window.Store;
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const q = (s) => `"${s}"`;
  // the examples the choice step offers: two choices that fit the start's "Sit with me?", and a line for each branch
  const CHOICE_EX = ["Sit by the fire", "Hold her close"];
  const BRANCH_EX = ["Then sit. Tell me about your day.", "Come here. Don't let go."];

  const lib = (T.lib = {
    /** the open mod, when it is one you can change */
    pack() { const p = S().state.pack; if (!p) return null; const e = (S().state.packs || []).find((x) => x.dir === p.dir); return e && e.editable === false ? null : p; },
    /** the tutorial's mod is open (the one made in its first step, or the one you picked to use) */
    onMod(ctx) { const p = lib.pack(); return !!p && (!ctx.data.pack || ctx.data.pack === p.dir); },
    modName(dir) {
      const p = S().state.pack;
      if (!dir || (p && p.dir === dir)) return (p && p.meta && p.meta.name) || (p ? String(p.dir).split("/").pop() : "my mod");
      const e = (S().state.packs || []).find((x) => x.dir === dir);
      return (e && (e.name || e.id)) || String(dir).split("/").pop();
    },
    /** the mod's main language: pack.json "language", English when it has none */
    lang() { const p = S().state.pack, l = p && p.meta && p.meta.language; return typeof l === "string" && l ? l : "en"; },
    langName: (l) => (window.BuildUtil && BuildUtil.langName ? BuildUtil.langName(l) : l),
    /** a text in the main language: a plain string is in it; a { lang: text } object only through its main entry */
    txt(v) { const s = typeof v === "string" ? v : isObj(v) && typeof v[lib.lang()] === "string" ? v[lib.lang()] : ""; return s.trim(); },
    /** the mod's stories: { id: script } without the versions of a story */
    stories() { const all = S().scripts(), out = {}; for (const [k, s] of Object.entries(all)) if (s && typeof s === "object" && !s.versionOf) out[k] = s; return out; },
    /** the tutorial's story: the one its Stories step was done on, else the open one, else the first */
    storyId(ctx) {
      const all = lib.stories(), sel = S().state.scriptId;
      if (ctx && ctx.data.story && all[ctx.data.story]) return ctx.data.story;
      return all[sel] ? sel : Object.keys(all)[0] || "";
    },
    story(ctx) { return lib.stories()[lib.storyId(ctx)] || null; },
    title(s, id) { return lib.txt(s && s.title) || id || "your story"; },
    beats(s) { return Object.values((s && s.beats) || {}).filter(Boolean); },
    /** beats with a scene the scene list knows */
    sceneBeats(s) { return lib.beats(s).filter((b) => typeof b.scene === "string" && b.scene && (S().state.scenes[b.scene] || BuildUtil.isBase(b.scene))); },
    beatLines: (b) => (b && Array.isArray(b.say) ? b.say.filter((l) => l && lib.txt(l.text)).length : 0),
    lines(s) { return lib.beats(s).reduce((n, b) => n + lib.beatLines(b), 0); },
    /** what the story's choice still needs, in words, or "" when a choice branches into two steps with lines in
        each, and nothing in the story can get stuck */
    choiceNeeds(s) {
      if (!s) return "Open your story in Stories.";
      const beats = s.beats || {};
      const withChoices = Object.entries(beats).filter(([, b]) => b && Array.isArray(b.choices) && b.choices.length);
      if (!withChoices.length) return "Under the lines, set \"After this scene step\" to \"Player chooses\".";
      let best = "";
      for (const [bid, b] of withChoices) {
        const named = b.choices.filter((c) => c && lib.txt(c.text));
        if (named.length < 2) { best = best || `Type two choices${lib.lang() !== "en" ? ` in ${lib.langName(lib.lang())}` : ""} (Add choice adds the second).`; continue; }
        const to = [...new Set(named.map((c) => c.next).filter((n) => n && n !== bid && beats[n]))];
        if (to.length < 2) { best = best || "Send each choice to its own scene step: pick New scene step… in each choice's list."; continue; }
        const empty = to.find((n) => !lib.beatLines(beats[n]));
        if (empty) { best = best || `Write a line in ${BuildUtil.beatLabel(s, empty)} (the highlighted scene step). A choice that leads to an empty step gets stuck in game.`; continue; }
        const stuck = window.OsvStuck ? OsvStuck.story(s) : [];
        if (stuck.length) return `${BuildUtil.beatLabel(s, stuck[0].beat)} ${stuck[0].why}: the story would get stuck there.`;
        return "";
      }
      return best;
    },
    /** the choice step, one thing at a time: what to do next, the control to ring, and what the card leaves free.
        { text, target() -> Element | null, avoid() -> [Element] }; text "" when the choice is done. A field you are
        typing in stays the thing to do until you leave it, so the ring doesn't jump after the first letter. */
    choiceTodo(ctx) {
      const s = lib.story(ctx);
      if (!s) return { text: "Open your story in Stories.", target: () => null, avoid: () => [] };
      const beats = s.beats || {}, inL = lib.lang() !== "en" ? ` in ${lib.langName(lib.lang())}` : "";
      const sec = (bid) => document.getElementById("beat-" + bid);
      const inSec = (bid, sel) => { const e = sec(bid); return e ? e.querySelector(sel) : null; };
      const typing = (sel) => { const f = document.activeElement; return !!(f && f.matches && f.matches(sel)); };
      const todo = (text, target, avoid) => ({ text, target: target || (() => null), avoid: avoid || (() => []) });
      let bid = Object.keys(beats).find((k) => beats[k] && Array.isArray(beats[k].choices) && beats[k].choices.length);
      if (!bid) {
        const first = (window.BuildUtil && BuildUtil.storyOrder ? BuildUtil.storyOrder(s).order[0] : "") || Object.keys(beats)[0];
        return todo("Under the lines of the first scene step, click Player chooses.",
          () => { const e = sec(first); return e ? [...e.querySelectorAll('.ending [role="radio"]')].find((b) => b.textContent.trim() === "Player chooses") || null : null; },
          () => [inSec(first, ".ending")]);
      }
      const ch = beats[bid].choices, key = (i) => `[data-key="${bid}:choice:${i}"]`;
      const ending = () => [inSec(bid, ".ending")];
      const named = ch.map((c) => !!(c && lib.txt(c.text)));
      const count = named.filter(Boolean).length;
      const typeChoice = (i) => {
        const nth = named.slice(0, i).filter(Boolean).length;
        return todo(`Type the ${nth ? "second" : "first"} choice${inL}: what the player picks. Write your own, or copy and paste: ${CHOICE_EX[Math.min(nth, 1)]}`,
          () => inSec(bid, key(i)), ending);
      };
      const at = ch.findIndex((c, i) => typing(key(i)));
      if (at >= 0 && count - (named[at] ? 1 : 0) < 2) return typeChoice(at);
      if (count < 2) {
        const empty = ch.findIndex((c, i) => c && !named[i]);
        if (empty >= 0) return typeChoice(empty);
        return todo("Click Add choice for the second choice.", () => inSec(bid, ".ending .choices + .addbtn") || lib.byText(`#beat-${bid} .ending .addbtn`, "Add choice"), ending);
      }
      // each named choice to its own scene step
      const seen = new Map();
      for (let i = 0; i < ch.length; i++) {
        if (!named[i]) continue;
        const n = ch[i].next, sel = () => inSec(bid, `li.ch[data-i="${i}"] select`);
        if (!n || !beats[n] || n === bid) return todo(`Choice ${i + 1} goes ${n === bid ? "back to this scene step" : "nowhere"}. In its "goes to" list, pick New scene step.`, sel, ending);
        if (seen.has(n)) return todo(`Choices ${seen.get(n) + 1} and ${i + 1} both go to ${BuildUtil.beatLabel(s, n)}. In the "goes to" list of choice ${i + 1}, pick New scene step.`, sel, ending);
        seen.set(n, i);
      }
      // a line in each scene step a choice goes to
      let nth = 0;
      for (const [n, i] of seen) {
        const b = beats[n], lineKey = (j) => `[data-key="${n}:line:${j}"]`, rows = Array.isArray(b.say) ? b.say : [];
        const typingAt = rows.findIndex((l, j) => typing(lineKey(j)));
        if (lib.beatLines(b) && typingAt < 0) { nth++; continue; }
        const free = () => [inSec(n, ".lines")];
        const what = `Choice ${q(lib.txt(ch[i].text))} goes to ${BuildUtil.beatLabel(s, n)}`;
        const row = typingAt >= 0 ? typingAt : rows.findIndex((l) => l && !lib.txt(l.text));
        if (row < 0) return todo(`${what}, which has no lines yet. Click Add line there.`, () => inSec(n, ".add-line"), free);
        return todo(`${what}. Type what is said there${inL}. Write your own, or copy and paste: ${BRANCH_EX[Math.min(nth, 1)]}`, () => inSec(n, lineKey(row)), free);
      }
      const stuck = window.OsvStuck ? OsvStuck.story(s) : [];
      if (stuck.length) return todo(`${BuildUtil.beatLabel(s, stuck[0].beat)} ${stuck[0].why}: the story would get stuck there.`, () => sec(stuck[0].beat));
      // another scene step's choice is the one still to finish
      return todo(lib.choiceNeeds(s));
    },
    quests() { const m = S().quests(false); return m ? Object.entries(m.quests || {}) : []; },
    npcName(st) { const m = S().quests(false); return (m && st && window.QuestCore && QuestCore.npcName(m, st.npc)) || "them"; },
    starts() { const out = []; for (const [k, qq] of lib.quests()) for (const st of qq.starts || []) if (isObj(st)) out.push([k, st]); return out; },
    /** what a start still needs before the player can pick it: "npc", "say", "reply", or "" */
    startNeeds(st) {
      if (!st.npc) return "npc";
      if (st.interact != null) return lib.txt(st.interact) ? "" : "say";
      if (st.spell != null) return lib.txt(st.spell) ? "" : "say";
      return !lib.txt(st.say) ? "say" : !lib.txt(st.reply) ? "reply" : "";
    },
    /** starts with an actor and the words the player picks (a line and its reply, a prompt, or a spell) */
    lineStarts() { return lib.starts().filter(([, st]) => !lib.startNeeds(st)); },
    /** quest starts that play one of the mod's stories: [[questKey, start]] */
    storyStarts() { const all = S().scripts(); return lib.starts().filter(([, st]) => (window.QuestCore ? QuestCore.storiesOf(st) : [st.story]).some((id) => id && all[id])); },
    endChanges(st) { const e = st.onEnd || {}; return e.stage != null || !!e.complete || (e.flags && Object.keys(e.flags).length > 0) || (e.quests && Object.keys(e.quests).length > 0) || !!e.transform; },
    /** the quest preview in Play ran a story to its end (the overlay's end, or "It reached its end") */
    playedToEnd() { const st = window.PlayQuest && PlayQuest.state(); return !!(st && Array.isArray(st.log) && st.log.some((l) => /plays to its end/.test(l))); },
    previewPending() { return !!document.querySelector(".pl-qwait"); },
    /** in Play, what the card leaves free: the bar, the quest panel's "playing" box, and the lower part of the
        preview, where the dialogue box and the choices are */
    playAvoid() {
      if (S().state.mode !== "play") return [];
      const out = lib.all(".pl-bar", ".pl-qwait"), f = lib.pick(".pl-page");
      if (f) { const r = f.getBoundingClientRect(); out.push({ left: r.left, top: r.top + r.height * 0.55, right: r.right, bottom: r.bottom }); }
      return out;
    },
    toBuild() { if (S().state.mode !== "build") S().setMode("build"); },
    toQuest() { if (S().state.mode !== "quest") S().setMode("quest"); },
    /** the first of these that is on screen */
    pick(...sels) { for (const s of sels) { const el = typeof s === "function" ? s() : document.querySelector(s); if (el && el.getClientRects().length) return el; } return null; },
    all(...sels) { const out = []; for (const s of sels) for (const el of document.querySelectorAll(s)) if (el.getClientRects().length) out.push(el); return out; },
    byText(sel, text) { return [...document.querySelectorAll(sel)].find((el) => el.textContent.trim().startsWith(text) && el.getClientRects().length) || null; },
    step: (m) => lib.pick(`#steps [data-mode="${m}"]`),
    stepName: (m) => ({ quest: "Quests", build: "Stories", play: "Play" })[m],
    /** the start card the tutorial works on: the first one that still needs something, else the first */
    startCard() {
      const all = lib.starts(), st = (all.find(([, s]) => lib.startNeeds(s)) || all[0] || [])[1];
      return (st && document.getElementById("qm-start-" + st.id)) || document.querySelector(".qm-start");
    },
    /** "Use this mod": a mod you can change is already open, the tutorial can build in it */
    useOpen: { label: "Use the open mod", run: (ctx) => { const p = lib.pack(); if (p) ctx.data.pack = p.dir; } },
    modStep(ai) {
      return {
        id: "mod", title: "Create your mod", required: true, noMod: true, mode: "home",
        text: (ctx) => ctx.data.pack && lib.onMod(ctx) ? `Your mod is ${q(lib.modName())}.` : document.querySelector(".md-examples")
          ? "Pick an example and choose Copy to my mods to make it yours." : document.querySelector(".md-create")
          ? "Enter the name players will see, then choose Create mod." : (S().state.mode !== "home" ? "Go to the home page and click Create a mod." : "Choose Create a mod to begin with a blank mod, or Start from an example to edit a working mod.") +
          (lib.pack() && !ctx.data.pack ? ` Or keep working in ${q(lib.modName())}.` : "") + (ai ? " Your AI app will write into it." : ""),
        go: () => window.Home && Home.show(),
        goLabel: "Go to the home page",
        target: () => lib.pick(".md-examples .hm-exrow button", ".md-create input", "#homeCreate"),
        get action() { return lib.pack() ? lib.useOpen : null; },
        done: (ctx) => !!ctx.data.pack && lib.onMod(ctx),
      };
    },
    exportStep() {
      return {
        id: "export", title: "Export it as a mod", once: true,
        text: () => {
          const menu = document.getElementById("packMenu"), dlg = document.querySelector(".md-mod");
          if (dlg) return "Click Export to save and export. Open Install a copy if you want to choose a destination for a second copy.";
          return menu && menu.open ? "Click Export as mod… in the menu." : "Click the mod's name at the top to open its menu.";
        },
        go: () => { const m = document.getElementById("packMenu"); if (m) m.open = true; },
        goLabel: "Open the Mod menu",
        // a closed <details> still gives its items client rects in Chrome, so the menu's state decides
        target: () => {
          if (document.querySelector(".md-mod")) return lib.pick(".md .md-foot .primary");
          const m = document.getElementById("packMenu"); return m && m.open ? lib.pick("#exportMod") : lib.pick("#packMenu summary");
        },
        avoid: () => lib.all("#packMenu[open] .tmenu-list", ".md-back .md"),
        done: (ctx) => (ctx.events.exported || 0) + (ctx.events.installed || 0) > 0,
      };
    },
    /** the last card: what was made, and how to find it in game; never "done" on a mod with nothing in it */
    endStep(ai) {
      const made = () => lib.storyStarts().length > 0;
      return {
        id: "end", final: true,
        title: (ctx) => !made() ? (ai ? "Your mod is still empty" : "Your mod isn't finished")
          : ctx.data.did.installed ? "Done! Your mod is in MO2." : ctx.data.did.export ? "Done! Your mod is exported." : "Your mod is made",
        text: (ctx) => {
          if (!made()) return ai ? "Your AI app hasn't made a quest with a story yet. Ask it again, or make it by hand." : "Some steps were skipped: the mod has no quest start that plays a story yet.";
          const [, st] = lib.storyStarts()[0];
          const how = st.interact != null ? `look at ${lib.npcName(st)} and press ${lib.txt(st.interact) || "the prompt"}` : st.spell != null ? `cast ${lib.txt(st.spell) || "your spell"} at ${lib.npcName(st)}` : `talk to ${lib.npcName(st)} and pick ${q(lib.txt(st.say))}`;
          return `In game, ${how}.` + (!ctx.data.did.export ? " Export it from the Mod menu when you are ready." : ctx.data.did.installed || !(S().app && S().app.mo2Mods) ? "" : " Open Install a copy in the Export window to choose an installation folder.") + " Open Guide at the top to run the tutorial again.";
        },
        get action() { return made() ? null : ai ? { label: "Make it by hand", run: () => window.Tour && Tour.switchTo("hand") } : { label: "Go to what's missing", run: () => window.Tour && Tour.recover(true) }; },
        done: () => false,
      };
    },
  });

  // the order of the top bar's steps: 1 Quests (which actor, and the line), 2 Stories (what plays), 3 Play
  T.hand = [
    lib.modStep(false),
    {
      id: "quest", title: "Quests: a line that starts it", mode: "quest",
      text: () => {
        if (S().state.mode !== "quest") return `Click ${lib.stepName("quest")} at the top.`;
        if (!lib.quests().length) return "A quest gives the player a line to pick when talking to someone, and the line starts your story. Click New quest for a blank quest, or Meet later at a place and time to set up a meeting.";
        const all = lib.starts();
        if (!all.length) return "Click + Start, or use Meet later at a place and time for a scheduled meeting.";
        const [, st] = all.find(([, s]) => lib.startNeeds(s)) || all[0];
        const need = lib.startNeeds(st), m = S().quests(false);
        if (need === "npc") return "Pick who the player talks to. For a scheduled meeting, use Meet later at a place and time in Quests." + (m && Object.keys(m.npcs || {}).length ? "" : " The list is empty at first: Add an actor… finds them, e.g. Lydia.");
        if (need === "say") return st.interact != null ? "Write the prompt's word, e.g. Pet." : st.spell != null ? "Name the spell." : `Write what the player says to ${lib.npcName(st)}. Write your own, or copy and paste this one: You look like you need a break. Walk with me?`;
        return `Write what ${lib.npcName(st)} replies. Write your own, or copy and paste: Gladly. Lead the way.`;
      },
      go: () => lib.toQuest(),
      goLabel: "Open Quests",
      target: () => {
        if (S().state.mode !== "quest") return lib.step("quest");
        if (!lib.quests().length) return lib.pick(".qm-empty .primary", ".qm-sidehead .add");
        if (!lib.starts().length) return lib.byText(".qm-starts > .add", "+ Start");
        if (lib.lineStarts().length) return null;
        const c = lib.startCard(); if (!c) return null;
        const all = lib.starts(), [, st] = all.find(([, s]) => lib.startNeeds(s)) || all[0], need = lib.startNeeds(st);
        const grid = [...c.querySelectorAll(".qm-grid > *")];
        const field = need === "npc" ? null : need === "say" ? grid[0] : grid[1];
        return need === "npc"
          ? Object.keys(S().quests(false)?.npcs || {}).length ? c.querySelector('select[aria-label="Actor"]') : lib.byText(".qm-sidehead .add", "+ Add actor")
          : field ? field.querySelector("input, textarea") || field : null;
      },
      // the actor, the line and the reply stay in view while you fill them in
      avoid: () => { const c = S().state.mode === "quest" && lib.startCard(); return c ? [c.querySelector(".qm-cardhead"), ...[...c.querySelectorAll(".qm-grid > *")].slice(0, 2)].filter(Boolean) : []; },
      done: (ctx) => lib.onMod(ctx) && lib.lineStarts().length > 0,
    },
    {
      id: "story", title: "Stories: who is in it", mode: "build",
      text: () => S().state.mode !== "build" ? `Click ${lib.stepName("build")} at the top.`
        : !Object.keys(lib.stories()).length ? "Click + New story. A story is what plays during the OStim scene: the lines, the choices, the animations."
        : BuildUtil.castLabel(CheckCore.effective(S().scripts(), S().script()) || {}, S().state.scriptId)
          ? "Click the cast under the title to change who is in the story. Use Add an actor to choose another cast member."
          : "Click the pairing under the title to pick who is in the story, for example Man + Woman. Any pair is fine too.",
      go: () => lib.toBuild(),
      goLabel: "Open Stories",
      target: () => S().state.mode !== "build" ? lib.step("build")
        : !Object.keys(lib.stories()).length ? lib.pick(".bl-sidehead .add") : lib.pick(".for-btn", ".bl-who .who-chip", ".bl-who"),
      get action() {
        if (S().state.mode !== "build" || !Object.keys(lib.stories()).length) return null;
        const s = CheckCore.effective(S().scripts(), S().script()) || {};
        return { label: BuildUtil.castLabel(s, S().state.scriptId) ? "Keep this cast" : "Keep Any pair", run: (ctx) => { ctx.data.anyPair = true; } };
      },
      done: (ctx) => {
        const s = lib.story(ctx);
        return lib.onMod(ctx) && !!s && (s.pairing != null || Object.keys(s.cast || {}).length > 0 || ctx.data.anyPair || lib.sceneBeats(s).length > 0);
      },
      // Any pair is a fine answer too: once a story is there, this step's result stays
      kept: (ctx) => lib.onMod(ctx) && Object.keys(lib.stories()).length > 0,
      // the next steps work on this story
      onDone: (ctx) => { ctx.data.story = lib.storyId(); },
    },
    {
      id: "scene", title: "Pick the first scene", story: true, mode: "build",
      text: () => S().state.mode !== "build" ? `Click ${lib.stepName("build")} at the top.`
        : document.querySelector(".sp") ? "Search the scene list and choose an animation."
        : "For a story where the player watches, tick The player only watches on the story card. Then click Pick a scene on the first scene step and choose an animation.",
      go: () => lib.toBuild(),
      goLabel: "Open Stories",
      target: () => S().state.mode !== "build" ? lib.step("build") : lib.pick(".sp input[type=search]", "section.beat .chip"),
      avoid: () => S().state.mode === "build" ? lib.all("section.beat .lines").slice(0, 1) : [],
      done: (ctx) => lib.onMod(ctx) && lib.sceneBeats(lib.story(ctx)).length > 0,
    },
    {
      id: "lines", title: "Write two lines", story: true, mode: "build",
      text: () => {
        if (S().state.mode !== "build") return `Click ${lib.stepName("build")} at the top.`;
        const l = lib.lang(), ed = S().state.lang;
        return "Type the first line, press Enter, type the second. The name in front says who speaks. For example: It's quiet here. Then: Quiet is good. Stay a while." +
          (ed && ed !== l ? ` Switch Language to ${lib.langName(l)}: the mod is written in ${lib.langName(l)} first.` : l !== "en" ? ` Write them in ${lib.langName(l)}.` : "");
      },
      go: () => lib.toBuild(),
      goLabel: "Open Stories",
      // the line you type in, else the first empty one, so the ring is on a field and not on the whole box
      target: () => {
        if (S().state.mode !== "build") return lib.step("build");
        const box = lib.pick("section.beat .lines"), f = document.activeElement;
        if (box && f && box.contains(f) && f.matches("textarea.t, input.t")) return f;
        const empty = box && [...box.querySelectorAll("textarea.t, input.t")].find((t) => !t.value.trim());
        return empty || box || lib.pick("section.beat .add-line");
      },
      avoid: () => S().state.mode === "build" ? lib.all("section.beat .lines").slice(0, 1) : [],
      done: (ctx) => lib.onMod(ctx) && lib.lines(lib.story(ctx)) >= 2,
    },
    {
      id: "choice", title: "Add a choice that branches", story: true, mode: "build",
      text: (ctx) => S().state.mode !== "build" ? `Click ${lib.stepName("build")} at the top.` : lib.choiceTodo(ctx).text,
      go: () => lib.toBuild(),
      goLabel: "Open Stories",
      // the ring is on the one control to use now, and moves only when that is done
      target: (ctx) => S().state.mode !== "build" ? lib.step("build") : lib.choiceTodo(ctx).target(),
      avoid: (ctx) => S().state.mode !== "build" ? [] : lib.choiceTodo(ctx).avoid().filter(Boolean),
      done: (ctx) => lib.onMod(ctx) && lib.choiceNeeds(lib.story(ctx)) === "",
    },
    {
      id: "link", title: "Back to Quests: play the story", mode: "quest",
      alreadyText: "A quest start already links to a story and has its ending set.",
      text: () => {
        if (S().state.mode !== "quest") return `Click ${lib.stepName("quest")} at the top.`;
        if (!lib.storyStarts().length) return "On your start, under Then the story, pick your story.";
        return "Open Afterwards and tick Complete the quest. The quest then ends with the story.";
      },
      go: () => lib.toQuest(),
      goLabel: "Open Quests",
      target: () => {
        if (S().state.mode !== "quest") return lib.step("quest");
        const c = document.querySelector(".qm-start"); if (!c) return null;
        if (!lib.storyStarts().length) return c.querySelector('select[aria-label="Story"]');
        // a new quest has one stage, so "Moves to stage" offers only the stage it is at: Complete the quest is the one to use
        const done = [...c.querySelectorAll("label.qm-check")].find((l) => /Complete the quest/.test(l.textContent));
        return done?.querySelector("input") || c.querySelector('select[aria-label="After the story: stage"]') || c.querySelector(".qm-col:last-child");
      },
      avoid: () => { const c = S().state.mode === "quest" && document.querySelector(".qm-start"); return c ? [c.querySelector(".qm-col:last-child")].filter(Boolean) : []; },
      done: (ctx) => lib.onMod(ctx) && lib.storyStarts().some(([, st]) => lib.endChanges(st)),
    },
    {
      id: "play", title: "Play: try it as in game", once: true, mode: "quest",
      text: () => {
        const m = S().state.mode;
        if (m === "play" && lib.previewPending()) return "Click through the story and pick a choice. Choose Finish to see where the quest went, or Replay to rehearse without applying effects again.";
        if (m === "play" && lib.byText(".pl-qline button", "Talk")) return "Click Talk.";
        if (m === "quest") return "Click Try it in Play on your start.";
        return `Click ${lib.stepName("quest")} at the top, then Try it in Play on your start.`;
      },
      go: () => lib.toQuest(),
      goLabel: "Open Quests",
      target: () => {
        const m = S().state.mode;
        // while the story plays, the preview is the place: nothing to ring, and the card stays off it
        if (m === "play" && lib.previewPending()) return null;
        if (m === "play") return lib.byText(".pl-qline button", "Talk") || lib.step("quest");
        return m === "quest" ? lib.byText(".qm-start button", "Try it in Play") : lib.step("quest");
      },
      avoid: () => lib.playAvoid(),
      stay: () => S().state.mode === "play" && lib.previewPending(),
      done: () => lib.playedToEnd(),
    },
    lib.exportStep(),
    lib.endStep(false),
  ];
})();
