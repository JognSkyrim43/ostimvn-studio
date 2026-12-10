/* The home page (Studio mode "home", shown on every launch): create a mod, start from an example, your mods, how a
   mod is made up, the scene scan, the AI link, the Guide window and Mod settings. window.Home: init(Store, el), show(), render(),
   openGuide(), createMod(), modSettings(). Words: a "pack" is a "mod" on screen (the folders keep their names). */
(function () {
  "use strict";
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  let Store, root, aiWords = "";

  const packsRoot = () => (Store.app && Store.app.packs) || "out/studio";
  const slug = (v) => StudioNames.slug(v);
  const mine = () => (Store.state.packs || []).filter((p) => p.editable !== false && p.dir.startsWith(packsRoot() + "/"));
  const examples = () => (Store.state.packs || []).filter((p) => p.dir.startsWith("examples/"));
  // the built-in pack and the dev tests: never offered for editing, except to a developer (?dev=1)
  const devMode = () => new URLSearchParams(location.search).has("dev");
  const devPacks = () => (Store.state.packs || []).filter((p) => !p.dir.startsWith("examples/") && !p.dir.startsWith(packsRoot() + "/"));
  const CATEGORIES = [["Showcase", "Finished mods that show what OStim VN can do"], ["Tutorials", "The mods the written tutorials build"],
    ["Recipes", "One feature each, simple to advanced"], ["Examples", "Small mods built around one idea"], ["For modders", "Hand-written Papyrus that starts a story"]];
  /** the step to open a mod at: Quests when it has quests or nothing yet, else Stories */
  const firstStep = (dir) => { const s = stats[dir]; return s && s.stories && !s.quests ? "build" : "quest"; };
  /** a folder name nobody has: name, name-2, name-3… */
  function freeDir(base) {
    const taken = new Set((Store.state.packs || []).flatMap((p) => [p.dir.split("/").pop(), String(p.id).toLowerCase()]));
    base = base || "my-mod";
    if (!taken.has(base)) return base;
    let n = 2; while (taken.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
  }
  function ago(sec) {
    if (!sec) return "";
    const d = Date.now() / 1000 - sec;
    if (d < 90) return "edited just now";
    if (d < 3600) return `edited ${Math.round(d / 60)} min ago`;
    if (d < 86400 * 2) return `edited ${Math.round(d / 3600)}h ago`;
    return `edited ${Math.round(d / 86400)}d ago`;
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  async function okToLeave(what) {
    // saved first (js/autosave.js); asked only when that didn't work
    if (Store.state.dirty && window.Autosave) await Autosave.flush();
    if (!Store.state.dirty) return true;
    return U().confirmBox("Unsaved changes", `The open mod has unsaved changes. ${what} and lose them?`, "Lose them and continue", "Keep editing");
  }
  async function open(dir) {
    if (!(Store.state.pack && Store.state.pack.dir === dir)) {
      if (!(await okToLeave("Open another mod"))) return false;
      await Store.loadPack(dir);
    }
    const sel = document.getElementById("packSel"); if (sel) sel.value = dir;
    return true;
  }

  // ---------------------------------------------------------------- create a mod
  /** asks the name and the main language; the folder (the mod's id) comes from the name, the author from Mod settings
      (kept for next time) */
  async function createMod() {
    if (!(await okToLeave("Make a new mod"))) return;
    const name = h("input", { placeholder: "e.g. Lydia's Evening", "aria-label": "Mod name", maxLength: 120 });
    const err = h("p", { class: "bad", role: "alert" });
    let start = "quest";
    const opt = (v, title, text) => {
      const b = h("button", { class: "hm-opt" + (v === start ? " on" : ""), role: "radio", "aria-checked": String(v === start), "data-start": v },
        h("b", { text: title }), h("span", { text }));
      b.onclick = () => { start = v; seg.querySelectorAll(".hm-opt").forEach((x) => { const on = x.dataset.start === v; x.classList.toggle("on", on); x.setAttribute("aria-checked", String(on)); }); };
      return b;
    };
    const seg = h("div", { class: "hm-opts", role: "radiogroup", "aria-label": "Start with" },
      opt("quest", "A quest with a story", "Talking to someone gives a line that plays the story. Pick this if unsure."),
      opt("story", "Only a story (for developers)", "No quest: your own Papyrus or another mod starts it."),
      opt("empty", "Empty", "Nothing yet: add stories and quests yourself."));
    const make = h("button", { class: "primary", text: "Create mod" });
    const lang = TranslateUI.languageSelect(Prefs.get("language", "en"));
    const d = U().dialog("Create a mod", h("div", { class: "md-col" },
      h("label", { class: "md-field" }, h("span", { text: "Name players see" }), name),
      h("label", { class: "md-field" }, h("span", { text: "Main language: the language you write the stories in" }), lang,
        h("span", { text: "Every text is written in it, and it shows when a player's language has no translation. Translations are optional and come later (Mod menu > Translate)." })),
      h("p", { class: "dim", text: "Translate adds languages to stories. Write quest dialogue and journal text in Quests. The exported plugin uses Western European text encoding. For Russian quest text, translate the exported plugin in a Skyrim plugin localization tool." }),
      h("div", { class: "md-field" }, h("span", { text: "Start with" }), seg),
      h("p", { class: "dim", text: "You can change the name, the author and the main language later in Mod menu > Mod settings." }), err),
      [h("span", { class: "grow" }), make, h("button", { text: "Cancel", onclick: () => d.close() })]);
    d.box.classList.add("md-create");
    const submit = async () => {
      err.textContent = "";
      const n = name.value.trim();
      if (!n) { err.textContent = "Give your mod a name."; name.focus(); return; }
      make.disabled = true;
      try {
        await Store.loadPacks();
        const dir = freeDir(slug(n));
        const r = await Store.api("/api/studio/new", { dir, name: n, author: Prefs.get("author", "") });
        d.close();
        await Store.loadPacks();
        await Store.loadPack(r.dir);
        await TranslateUI.writeLanguage(lang.value);
        Prefs.set({ language: lang.value });
        const sel = document.getElementById("packSel"); if (sel) sel.value = r.dir;
        begin(start);
        Store.emit("mod-created", { dir: r.dir, name: n, start });
        say(`Made "${n}".`);
      } catch (e) { make.disabled = false; err.textContent = "Could not make the mod: " + e.message; }
    };
    make.onclick = submit;
    d.box.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); submit(); } });
    name.focus();
  }
  /** what a new mod starts with: a story (Stories), a quest whose start plays a story (Quests), or nothing */
  function begin(what) {
    if (what === "empty") { Store.setMode("quest"); return; }
    Store.setMode("build");
    if (window.BuildMode && BuildMode.newStory) BuildMode.newStory(what === "quest" ? "quest" : "manual");
    if (what !== "quest") return;
    const story = Store.state.scriptId, m = Store.quests(true);
    m.quests.main = { title: (Store.state.pack.meta && Store.state.pack.meta.name) || "My quest", type: "side", startsWithGame: true,
      stages: [{ stage: 10, journal: "", objectives: [] }, { stage: 20, journal: "", objectives: [], complete: true }],
      starts: [{ id: "talk", npc: "", say: "", reply: "", follow: false, story, when: { stage: 10 }, onEnd: { stage: 20 } }] };
    Store.questsChanged({ structural: true, label: "New quest" });
    Store.setMode("quest");
    if (window.QuestMode) QuestMode.select("main", "talk");
  }

  // ---------------------------------------------------------------- start from an example
  /** "Needs OCreatures (not detected)": what the example needs besides OStim VN, from the scene scan */
  function needs(p) {
    const req = window.Requirements ? Requirements.list(p) : [];
    if (!req.length) return null;
    return h("span", { class: "hm-exneeds" }, ...req.map((r) => {
      const d = Requirements.detected(Store.state, r);
      return h("span", { class: "hm-need" + (d === false && !r.optional ? " bad" : d ? " ok" : ""), title: (r.for ? r.for + ". " : "") + (r.link || ""), text: Requirements.label(Store.state, r) });
    }));
  }
  /** the examples by category (pack.json "category", "summary", "order"), each with Copy to my mods */
  function chooseExample() {
    const ex = examples(), groups = new Map(CATEGORIES.map(([c]) => [c, []]));
    for (const p of ex) { const c = groups.has(p.category) ? p.category : "More"; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(p); }
    const body = h("div", { class: "md-col hm-exlist" });
    for (const [c, list] of groups) {
      if (!list.length) continue;
      list.sort((a, b) => (a.order || 99) - (b.order || 99) || String(a.name).localeCompare(String(b.name)));
      const note = (CATEGORIES.find((x) => x[0] === c) || [])[1];
      body.append(h("section", { class: "hm-excat" }, h("h3", {}, c, note ? h("span", { class: "dim", text: " " + note }) : null),
        ...list.map((p) => h("div", { class: "hm-exrow" },
          h("div", { class: "hm-exwhat" }, h("b", { text: p.name || p.id }), h("span", { class: "dim", text: p.summary || p.description || "" }), needs(p),
            p.storiesOnly ? h("span", { class: "dim", text: "Stories only. The example's quest plugin and scripts stay with the example." }) : null),
          h("button", { text: "Copy to my mods", title: `An editable copy of ${p.dir} in ${packsRoot()}/`, onclick: () => { d.close(); copyExample(p); } })))));
    }
    if (!ex.length) body.append(h("p", { class: "dim", text: "No example mods here." }));
    const d = U().dialog("Start from an example", body, [h("span", { class: "dim", text: "You get your own copy to change; the example stays as it is." }), h("span", { class: "grow" }), h("button", { text: "Close", onclick: () => d.close() })]);
    d.box.classList.add("md-examples");
  }
  async function copyExample(p) {
    if (!(await okToLeave("Copy the example"))) return;
    const to = freeDir(slug((p.name || p.id || "example") + " copy"));
    const name = StudioNames.copyName(p.name || p.id || "Example", (Store.state.packs || []).map((x) => x.name || x.id || ""));
    try {
      const r = await Store.api("/api/studio/copy", { dir: p.dir, to, name });
      await Store.loadPacks();
      await Store.loadPack(r.dir);
      const sel = document.getElementById("packSel"); if (sel) sel.value = r.dir;
      await loadStats();
      Store.setMode(firstStep(r.dir));
      Store.emit("mod-created", { dir: r.dir, name: p.name, example: p.dir });
      say(`Made "${name}", your own copy. The example stays as it is.`);
    } catch (e) { say("Could not copy the example: " + e.message); }
  }

  // ---------------------------------------------------------------- mod settings (pack.json name, author, language)
  async function modSettings() {
    const p = Store.state.pack; if (!p) return;
    const ro = (Store.state.packs || []).some((x) => x.dir === p.dir && x.editable === false);
    const meta = Object.assign({}, p.meta || {});
    const name = h("input", { value: meta.name || "", "aria-label": "Mod name", maxLength: 120, disabled: ro });
    const author = h("input", { value: meta.author || "", placeholder: "Your name or nickname", "aria-label": "Author", maxLength: 120, disabled: ro });
    const err = h("p", { class: "bad", role: "alert" });
    const ok = h("button", { class: "primary", text: "Save", disabled: ro });
    // the main language: changing it asks how (js/translate/translate.js)
    const lang = TranslateUI.languageField(ro);
    const d = U().dialog("Mod settings", h("div", { class: "md-col" },
      h("label", { class: "md-field" }, h("span", { text: "Name players see" }), name),
      h("label", { class: "md-field" }, h("span", { text: "Author" }), author, h("span", { text: "New mods get this author too." })),
      lang.el,
      h("p", { class: "dim", text: `Folder: ${p.dir}. Mod id: ${meta.id || p.dir.split("/").pop()} (it names the mod's files, so it stays).` }), ro ? h("p", { class: "dim", text: "This mod is read-only. Copy it to your mods to change it." }) : null, err),
      [h("span", { class: "grow" }), ok, h("button", { text: "Cancel", onclick: () => d.close() })]);
    ok.onclick = async () => {
      if (!name.value.trim()) { err.textContent = "The mod needs a name."; return; }
      const m2 = Object.assign({}, meta, { name: name.value.trim() });
      if (author.value.trim()) m2.author = author.value.trim(); else delete m2.author;
      try {
        if (!(await lang.apply(m2))) return;
        const r = await Store.saveJson("pack.json", m2);
        if (r.skipped) return;
        p.meta = m2;
        lang.done();
        if (m2.author) Prefs.set({ author: m2.author });
        d.close();
        await Store.loadPacks();
        say("Mod settings saved.");
      } catch (e) { err.textContent = e.message; }
    };
  }

  const say = (t) => { const s = document.getElementById("status"); if (s) s.textContent = t; };

  // ---------------------------------------------------------------- the Guide window
  function guideChoices(close) {
    const pick = (v) => { close(); Prefs.set({ guide: v }); start(v); render(); };
    return h("div", { class: "hm-choose" },
      h("button", { class: "hm-choice", "data-guide": "ai", onclick: () => pick("ai") },
        h("span", { class: "hm-ico", "aria-hidden": "true", text: "✦" }), h("b", { text: "With an AI assistant" }),
        h("span", { text: "Your AI app writes the stories and quests; you watch them appear here, play-test and fix by hand." })),
      h("button", { class: "hm-choice", "data-guide": "hand", onclick: () => pick("hand") },
        h("span", { class: "hm-ico", "aria-hidden": "true", text: "✎" }), h("b", { text: "By hand" }),
        h("span", { text: "You build everything in the editor, step by step." })));
  }
  function start(path) { Store.setMode("home"); if (window.Tour) Tour.start(path); }
  /** "Continue the By hand guide (step 3 of 9)": which guide, since the choices below start either one again */
  function continueText(saved, act) {
    const path = (act && act.path) || (saved && saved.path), i = (act ? act.i : saved && saved.step) || 0;
    const total = (saved && saved.total) || (window.OsvTourSteps && OsvTourSteps[path] ? OsvTourSteps[path].filter((s) => !s.final).length : 0);
    const name = path === "ai" ? "AI" : "By hand";
    return `Continue the ${name} guide (step ${i + 1}${total ? " of " + total : ""})`;
  }
  function openGuide() {
    const saved = window.Tour && Tour.saved(), act = window.Tour && Tour.active();
    const ref = () => {
      d.close();
      const m = Store.quests(false), { quest, start } = QuestMode.selected();
      const q = m?.quests[quest];
      const st = q?.starts.find((s) => s.id === start) || q?.starts[0];
      const items = st ? QuestCore.check(m, { scripts: Store.scripts(), npcOf: Store.npc, actorTypes: Store.state.actorTypes, scenes: Store.state.scenes }).items
        .filter((item) => item.quest === quest && (!item.start || item.start === st.id)) : [];
      const help = U().dialog("Why doesn’t my line show?", h("div", { class: "md-col" },
        h("p", { text: "Check the quest stage, actor, location, time and follower requirements in Conditions. The story’s conditions also have to pass before it can play." }),
        h("p", { text: "In Play, change the hour, wait or toggle Following and read the reason on the start. Checks can tell you when a requirement can’t be met in this load order." }),
        st ? h("div", { class: "md-row" },
          h("button", { text: "Show Conditions and Checks", onclick: () => { help.close(); QuestMode.openConditions(quest, st.id); } }),
          h("button", { text: "Try this start in Play", onclick: () => { help.close(); Store.setMode("play"); PlayQuest.open(quest, st.id); } })) : null,
        items.length ? h("ul", {}, items.map((item) => h("li", { text: U().readable(item.msg) }))) : null),
        [h("button", { text: "Back to Guide", onclick: () => { help.close(); openGuide(); } }),
          h("button", { text: "Close", onclick: () => help.close() })]);
    };
    const answer = (question, text) => h("details", {}, h("summary", { text: question }), h("p", { text }));
    const d = U().dialog("Guide", h("div", { class: "md-col" },
      saved || act ? h("button", { class: "primary", "data-tour": "continue", text: continueText(saved, act), onclick: () => { d.close(); Tour.resume(); } }) : null,
      h("section", { class: "md-col guide-reference" },
        h("h3", { text: "Studio reference" }),
        h("button", { text: "Why doesn’t my line show?", onclick: ref }),
        answer("How do I start a story from dialogue?", "In Quests, add a Talk start and choose its actor. Write the line the player picks and the reply. Choose the story and tick the follower rule if it should only show while that actor follows the player."),
        answer("How do I summon an actor before a story?", "Open Summon a creature on the start. Choose the creature, where it appears, and when it leaves. If the actor joins the scene, give it the same cast role in the story."),
        answer("How can the player watch, then join or leave?", "In Stories, tick The player only watches and choose a scene for the other actors. Send a choice to an ending. Its Destination can leave the actors in the scene or join them in another story with the same actors, the player, and the same place."),
        answer("Why are scenes missing from the picker?", "Story cast filters for the actors and pairing in the story. Clear Story cast to include other casts. Use Filters to check the count, Lead and place. A filtered result can still depend on an installed animation pack."),
        answer("Where do the closing lines come from?", "OStim VN can choose a built-in closing line after a scene ends. In Play, open More and turn off OStim VN closing lines to hide them. To change them in Skyrim, make a separate mod that overrides the overlay’s data/lines.js and edit or empty its end list."),
        answer("Which control changes the actor’s face?", "Portrait emotion changes the speaker’s portrait in the dialogue overlay. Open Line details and use In-game expression to change the actor’s face in the scene."),
        answer("How do I test and export?", "Use Try it in Play on a quest start to rehearse the conditions and the scene. Mod → Export as mod writes a shareable folder. Open Install a copy and choose the output destination if you also want a copy. Review translation warnings before sharing."),
        h("nav", { class: "md-row", "aria-label": "Further reading" },
          ...[["Quests", "quests.md"], ["Writing stories", "writing-stories.md"], ["Story format", "reference.md"], ["Using an AI assistant", "mcp.md"]]
            .map(([label, file]) => h("a", { text: label, href: "https://github.com/JognSkyrim43/ostimvn-studio/blob/main/docs/" + file, target: "_blank", rel: "noopener" })))),
      h("h3", { text: "Tutorials" }),
      guideChoices(() => d.close())), [h("span", { class: "grow" }), h("button", { text: "Close", onclick: () => d.close() })]);
    d.box.classList.add("md-guide");
  }

  // ---------------------------------------------------------------- the page
  let stats = {};
  async function loadStats() {
    const list = mine().slice(0, 40);
    await Promise.all(list.map(async (p) => {
      try {
        const j = await Store.api("/api/studio/pack?dir=" + encodeURIComponent(p.dir));
        let stories = 0;
        for (const f of Object.values(j.files || {})) for (const s of Object.values(f || {})) if (s && typeof s === "object" && !s.versionOf) stories++;
        const quests = j.quests && j.quests.quests ? Object.keys(j.quests.quests).length : 0;
        const mt = Math.max(0, ...Object.values(j.stamps || {}).map((s) => (s && s.mtime) || 0));
        stats[p.dir] = { stories, quests, mtime: mt };
      } catch (e) { /* the list shows the mod without its counts */ }
    }));
    render();
  }

  function render() {
    if (!root) return;
    U().clear(root);
    const scenes = Object.values(Store.state.scenes || {}), n = scenes.length, prev = scenes.filter((s) => s && s.preview).length;
    const exSel = h("button", { id: "homeExample", class: "primary big", text: "Start from an example…", title: "An editable copy of an example mod in your mods", onclick: chooseExample });
    const mods = mine().slice().sort((a, b) => ((stats[b.dir] || {}).mtime || 0) - ((stats[a.dir] || {}).mtime || 0));
    const list = h("div", { class: "hm-mods", role: "list" });
    for (const p of mods) {
      const s = stats[p.dir], cur = Store.state.pack && Store.state.pack.dir === p.dir;
      list.append(h("button", { class: "hm-mod" + (cur ? " on" : ""), role: "listitem", title: p.dir, onclick: async () => { if (await open(p.dir)) Store.setMode(firstStep(p.dir)); } },
        h("span", { class: "hm-name", text: p.name || p.id }),
        h("span", { class: "hm-meta", text: s ? [plural(s.stories, "story", "stories"), s.quests ? plural(s.quests, "quest", "quests") : ""].filter(Boolean).join(" · ") : "" }),
        h("span", { class: "hm-when", text: s ? ago(s.mtime) : "" })));
    }
    if (!mods.length) list.append(h("p", { class: "dim", text: `No mods yet. Create one, or start from an example. They are kept in ${Store.app?.packsPath || packsRoot() + "/"}.` }));
    const w = window.OsvMcpBridge ? OsvMcpBridge.words() : { cls: "off", text: "No AI assistant connected" };
    aiWords = w.text;
    const saved = window.Tour && !Tour.active() && Tour.saved();
    const rescan = Store.app ? h("a", { class: "button", href: "/app/setup.html?settings=1&step=scan", text: "Rescan", title: "Look for your OStim scenes again" })
      : h("button", { text: "Rescan", title: "Read the scene list again", onclick: async () => { await Store.loadScenes(); render(); } });
    root.append(h("div", { class: "hm" },
      h("header", { class: "hm-head" }, h("h1", { text: "Make a mod" }),
        h("span", { class: "grow" }),
        saved ? h("button", { class: "hm-continue", text: `Continue the guide (step ${saved.step + 1} of ${saved.total})`, onclick: () => Tour.resume() }) : null),
      h("div", { class: "hm-actions" },
        h("button", { id: "homeCreate", class: "primary big", text: "+ Create a mod", onclick: createMod }), exSel),
      h("section", { class: "hm-sec" }, h("h2", { text: "Your mods" }), list),
      devMode() ? h("section", { class: "hm-sec" }, h("h2", { text: "Built-in, test and example packs (dev)" }),
        h("div", { class: "hm-mods", role: "list" }, ...devPacks().concat(examples()).map((p) => h("button", { class: "hm-mod", role: "listitem", title: p.dir,
          onclick: async () => { if (await open(p.dir)) Store.setMode("build"); } }, h("span", { class: "hm-name", text: p.name || p.id }), h("span", { class: "hm-meta", text: p.dir }), h("span"))))) : null,
      h("section", { class: "hm-sec hm-how" }, h("h2", { text: "How a mod works" }),
        h("div", { class: "hm-chain" }, ...[["Mod", "One Mod Organizer 2 mod"], ["Quests", "Lines to pick when talking to someone"], ["Stories", "What plays during an OStim scene"], ["Scenes", "An animation, the lines spoken in it, any choices"]]
          .flatMap(([t, d], i) => [i ? h("span", { class: "hm-arrow", "aria-hidden": "true", text: "→" }) : null, h("div", { class: "hm-node" }, h("b", { text: t }), h("span", { text: d }))]).filter(Boolean))),
      h("section", { class: "hm-sec hm-status" },
        h("p", { class: "hm-line " + (n ? "on" : "off") }, h("span", { class: "dot", "aria-hidden": "true" }),
          n ? `${n.toLocaleString()} scenes found` + (prev ? ` · ${prev.toLocaleString()} with 3D previews` : " · no 3D previews yet") : "No scenes found yet: the scene list is empty.", " ", rescan),
        h("p", { class: "hm-line " + w.cls, id: "homeAi" }, h("span", { class: "dot", "aria-hidden": "true" }), w.text, " ",
          h("button", { text: w.cls === "on" ? "AI panel" : "Connect your AI…", onclick: () => (w.cls === "on" ? OsvMcpBridge.panel(true) : window.OsvConnect && OsvConnect.open()) })))));
  }

  function show() { Store.setMode("home"); }

  window.Home = {
    init(store, el) {
      Store = store; root = el;
      el.classList.add("home");
      Store.on("packs", () => { if (Store.state.mode === "home") { render(); loadStats(); } });
      Store.on("mode", (m) => { if (m === "home") { render(); loadStats(); } });
      Store.on("scenes", () => { if (Store.state.mode === "home") render(); });
      // the status is polled every few seconds: redraw only when its words change (an open menu stays open)
      if (window.OsvMcpBridge) OsvMcpBridge.onStatus(() => { const t = OsvMcpBridge.words().text; if (t !== aiWords && Store.state.mode === "home") render(); });
      if (window.Tour) Tour.onChange(() => { if (Store.state.mode === "home") render(); });
    },
    show, render, openGuide, createMod, modSettings, begin, chooseExample,
  };
})();
