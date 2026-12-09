/* The tutorial's "With an AI assistant" path, as data for js/guide/tour.js. The AI app (OpenCode, Claude, Cursor…)
   works through the Studio's MCP link (js/mcp/bridge.js): its changes land in the open mod as you watch, each one an
   undo step. Without an AI app, the Connect step switches to the By hand path, keeping the mod.
   Uses OsvTourSteps.lib from js/guide/steps-hand.js. */
(function () {
  "use strict";
  const T = (window.OsvTourSteps = window.OsvTourSteps || {});
  const lib = T.lib;
  const h = (...a) => BuildUtil.h(...a);
  const S = () => window.Store;
  const B = () => window.OsvMcpBridge;
  const calls = () => (B() ? B().status().calls || 0 : 0);
  /** the AI's changes to the open mod since the page loaded */
  const aiEdits = () => (B() ? B().feed().filter((e) => e.undo).length : 0);
  const made = () => lib.quests().length > 0 || Object.keys(lib.stories()).length > 0;

  function copyable(text) {
    const b = h("button", { text: "Copy" });
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(text); } catch (e) { const ta = h("textarea", { value: text }); document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
      b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1400);
    };
    return h("div", { class: "cn-code tour-prompt" }, h("pre", { text }), b);
  }
  const showPanel = () => B() && B().panel(true);

  T.ai = [
    lib.modStep(true),
    {
      id: "connect", title: "Connect your AI app", wide: true, once: true,
      text: "Pick your AI app, copy its settings, and start it. The dot on the AI button turns green on its first call (ask it e.g. \"list my mods\").",
      // the way out first: the settings below are long
      body: () => h("div", { class: "tour-connect" },
        h("p", { class: "tour-noai" }, h("button", { class: "link", "data-tour": "no-ai", text: "I don't have an AI app", onclick: () => window.Tour && Tour.switchTo("hand") }),
          h("span", { class: "dim", text: ": make it by hand instead, keeping what you have." })),
        window.OsvConnect ? OsvConnect.render() : null),
      target: () => lib.pick("#aiBtn"),
      done: () => calls() > 0,
    },
    {
      id: "ask", title: "Your first request", once: true,
      text: "Copy this into your AI app and send it. Change it as you like. It writes the quest first, then the story.",
      body: () => copyable(`In my mod "${lib.modName()}", make a quest: talking to Lydia gives the line "Sit with me by the fire?", which plays a new story. ` +
        "The story: three scene steps with two lines each, then a choice: stay and talk, or go to bed together. Each choice goes to its own scene step with lines. Pick fitting OStim scenes from my scene list. " +
        "When the story reaches its end, the quest completes. Check the quest and the story when you are done."),
      start: (ctx) => { ctx.base.edits = aiEdits(); showPanel(); },
      target: () => lib.pick("#aiBtn"),
      done: (ctx) => lib.onMod(ctx) && aiEdits() > (ctx.base.edits || 0) && made(),
      kept: (ctx) => !!ctx.data.did.ask && made(),
    },
    {
      id: "watch", title: "Watch it work", once: true,
      text: () => "Each change shows in the Activity list and flashes where it lands. With Follow AI on, the view moves to what it edits. Let it finish." +
        (lib.storyStarts().length ? "" : " It's done when a quest start plays a story."),
      start: (ctx) => { ctx.base.edits = aiEdits(); showPanel(); },
      target: () => lib.pick("#aiPanel .ai-list", "#aiBtn"),
      get action() { return lib.storyStarts().length ? { label: "It's done", run: (ctx) => { ctx.data.watched = true; } } : null; },
      done: (ctx) => lib.storyStarts().length > 0 && (aiEdits() >= (ctx.base.edits || 0) + 2 || !!ctx.data.watched),
      kept: (ctx) => !!ctx.data.did.watch && lib.storyStarts().length > 0,
    },
    {
      id: "review", title: "Review it and play it", once: true, mode: "quest",
      text: () => {
        const m = S().state.mode;
        if (m === "play" && lib.previewPending()) return "Play the story to its end: click through the lines and pick a choice.";
        if (m === "play" && lib.byText(".pl-qline button", "Talk")) return "Click Talk, then play the story to its end.";
        return "Read the quest and the story, and fix anything by hand. Undo takes back one AI change at a time. Then click Try it in Play on the start.";
      },
      go: () => lib.toQuest(),
      goLabel: "Open Quests",
      target: () => {
        const m = S().state.mode;
        if (m === "play" && lib.previewPending()) return null;
        if (m === "play") return lib.byText(".pl-qline button", "Talk") || lib.step("quest");
        return m === "quest" ? lib.byText(".qm-start button", "Try it in Play") : lib.step("quest");
      },
      avoid: () => lib.playAvoid(),
      stay: () => S().state.mode === "play" && lib.previewPending(),
      done: () => lib.playedToEnd(),
    },
    lib.exportStep(),
    lib.endStep(true),
  ];
})();
