/* Quest mode (docs/quests.md): the pack's quests without code. A quest has stages (journal text, objectives that
   point at an actor) and starts: talking to an actor shows a line to pick and the actor replies, or an Interact start
   puts a prompt on the actor, or a Cast a spell start gives the player a power to cast at them ("Pet"); then a story
   of the pack plays (or the first of several that can, or the one the player picks from a menu), and when it ends
   the quest moves on, and an actor can turn into another form ("Then Farkas turns into a werewolf"). Actors are
   humans, creatures (an OStim actor type: a flame atronach, a werewolf), or anyone of a kind (any flame atronach). The model is
   quests.json (js/quest-core.js: checks, plain words, the simulation); Export as mod writes the plugin (js/esp.js).
   Plain script; registers window.QuestMode for main.js. */
(function () {
  "use strict";
  const QC = window.QuestCore;
  let Store, root, sel = { quest: "", start: "" }, sideTimer = 0, showKeys = false, editingStoryConditions = false;
  const U = () => window.BuildUtil;
  const h = (...a) => U().h(...a);
  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const HOURS = Array.from({ length: 24 }, (_, i) => i);
  const hourWord = (n) => String(n).padStart(2, "0") + ":00";
  const STAGE_OPS = [["", "Any stage"], ["==", "Stage is"], [">=", "Stage is at least"], [">", "Stage is after"],
    ["<", "Stage is before"], ["<=", "Stage is at most"], ["!=", "Stage differs from"]];
  const FLAG_OPS = [[">=", "at least"], ["==", "is"], ["!=", "is not"], ["<", "below"], [">", "above"], ["<=", "at most"]];
  const moreOpen = new WeakMap();

  const model = () => Store.quests(false);
  const scripts = () => Store.scripts();
  const mainStories = () => Object.entries(scripts()).filter(([, s]) => isObj(s) && !s.versionOf).map(([id, s]) => ({ id, title: U().textIn(s.title, U().mainLang()) || "Untitled story" }));
  const changed = (structural) => { Store.questsChanged({ structural: !!structural }); if (structural) render(); else sideSoon(); };
  function changedStart(st) {
    if (Object.hasOwn(st, "parallelStages") && !QC.isStageOnlyEvent(st)) delete st.parallelStages;
    changed(true);
  }
  function more(st, label, defaultOpen, ...fields) {
    const summary = typeof label === "string" ? h("summary", { text: label }) : label;
    label = summary.dataset.section || summary.textContent;
    const open = moreOpen.get(st) || new Map();
    moreOpen.set(st, open);
    let previous = open.get(label) ?? defaultOpen;
    const details = h("details", { class: "qm-more", open: previous }, summary, fields);
    details.ontoggle = () => {
      if (details.open !== previous) open.set(label, details.open);
      previous = details.open;
    };
    return details;
  }
  function storyStarts(id) {
    const main = scripts()[id]?.versionOf || id;
    return Object.entries(model()?.quests || {}).flatMap(([quest, q]) =>
      q.starts.filter((st) => QC.storiesOf(st).includes(id) || QC.storiesOf(st).includes(main))
        .map((st) => ({ quest, start: st.id, label: st.say || QC.wordOf(st) || QC.npcName(model(), st.npc) })));
  }
  function storyTitle(id) { return U().textIn(scripts()[id]?.title, U().mainLang()) || "Untitled story"; }
  function storyGroups(st) {
    return QC.storiesOf(st).flatMap((id) => {
      if (!scripts()[id]) return [];
      return [[id, scripts()[id]], ...Object.entries(scripts()).filter(([, s]) => s?.versionOf === id)];
    });
  }
  function conditionSummary(m, st) {
    const place = (p) => {
      const label = Store.placeName(p);
      return QC.CHAR.test(label) ? "Named location from " + p.split("|")[0] : label;
    };
    const start = QC.startConditions(m, st, U().recordName, place);
    const groups = storyGroups(st).filter(([, s]) => !s.versionOf || s.requires != null);
    const stories = groups.map(([id, s]) => ({
      title: storyTitle(s.versionOf || id) + (s.versionOf ? " (" + U().pairingName(s.pairing) + ")" : ""),
      gates: U().requirementWords(CheckCore.effective(scripts(), s), id),
    }));
    return [
      "Shows when · " + (start.join(", ") || "Any time"),
      "Story plays when · " + (stories.some(({ gates }) => gates.length)
        ? stories.map(({ title, gates }) => (stories.length > 1 ? title + " · " : "") + (gates.join(", ") || "Any time")).join(" / ")
        : "Any time"),
    ];
  }
  function refreshConditions() {
    const m = model(), q = m?.quests[sel.quest];
    if (!q) return;
    for (const st of q.starts) {
      const summary = document.getElementById("qm-start-" + st.id)?.querySelector(".qm-conditions > summary");
      if (summary) updateConditionSummary(summary, m, st);
    }
  }
  function updateConditionSummary(summary, m, st) {
    summary.replaceChildren(...conditionSummary(m, st).map((line) => h("span", { class: "qm-condition-line", text: line })));
  }
  function openConditions(quest, start, story, field) {
    Store.setMode("quest"); sel = { quest, start }; render();
    const card = document.getElementById("qm-start-" + start);
    if (!card) return;
    const group = story ? [...card.querySelectorAll("[data-story-conditions]")].find((e) => e.dataset.storyConditions === story) : null;
    card.querySelector(".qm-conditions").open = true;
    if (group) group.open = true;
    U().reveal((field && group?.querySelector(field)) || group?.querySelector("summary") || card.querySelector(".qm-conditions > summary"));
  }
  function useFromQuest(id) {
    const s = scripts()[id];
    if (!s) return;
    const triggers = [].concat(s.trigger ?? "manual");
    if (triggers.includes("quest") || triggers.every((t) => t === "test")) return;
    s.trigger = triggers.length === 1 && triggers[0] === "manual" ? "quest" : [...triggers, "quest"];
    Store.changed(id, "Play from the quest");
  }
  function slug(s, taken, fallback) {
    let k = window.StudioNames ? StudioNames.slug(s, 24) : String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
    if (!/^[a-z]/.test(k)) k = (fallback || "q") + (k ? "-" + k : "");
    let out = k, n = 2;
    while (taken(out)) out = k + "-" + n++;
    return out;
  }
  const field = (label, input, help) => h("label", { class: "qm-field" }, h("span", { class: "qm-lbl", text: label }), input, help ? h("span", { class: "qm-help", text: help }) : null);
  function select(options, value, onchange, aria) {
    const s = h("select", { "aria-label": aria || "" });
    for (const [v, t] of options) s.add(new Option(t, v));
    s.value = value == null ? "" : String(value);
    s.onchange = () => onchange(s.value);
    return s;
  }
  function text(value, oninput, opts) {
    opts = opts || {};
    const i = h(opts.area ? "textarea" : "input", { value: value || "", placeholder: opts.placeholder || "", "aria-label": opts.aria || opts.placeholder || "", rows: opts.area ? 2 : null, maxLength: opts.max || null });
    i.oninput = () => oninput(i.value);
    return i;
  }

  // ---------------------------------------------------------------- actors (the game's characters and creatures)
  const typeLabel = (t) => U().typeName((Store.state.typeSpelling || {})[t] || t);
  function pickerKind(npc) {
    if (npc.unique !== false) return null;
    const type = U().characterType(npc);
    if (type !== "npc") return { type, name: typeLabel(type) };
    // Some mods add their own atronach races without adding a corresponding OStim type.
    const variant = npc.raceEditorId?.match(/atronach([a-z]+)race$/i)?.[1];
    if (!variant) return null;
    const words = variant.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return { type: "atronach" + variant.toLowerCase(), name: words[0].toUpperCase() + words.slice(1) + " atronach" };
  }
  /** Find a character in the load order by name or base NPC id. */
  let pickingCharacter = false;
  function pickCharacter(exclude = new Set(), title = "Add an actor", creaturesOnly = false, questActors = []) {
    if (pickingCharacter) return Promise.resolve(null);
    pickingCharacter = true;
    return searchCharacters(exclude, title, creaturesOnly, questActors).finally(() => { pickingCharacter = false; });
  }
  function searchCharacters(exclude, title, creaturesOnly, questActors) {
    return new Promise((resolve) => {
      const q = h("input", { placeholder: creaturesOnly ? "Creature name or NPC id" : "Name or NPC id", "aria-label": "Character name" });
      const list = h("div", { class: "qm-found", role: "list" }), note = h("p", { class: "dim", "aria-live": "polite" });
      let result = null, timer = 0, searching = null, shown = null, request = 0;
      const d = U().dialog(title, h("div", { class: "md-col" }, q, note, list), [h("span", { class: "grow" }), h("button", { text: "Cancel", onclick: () => d.close() })], () => resolve(result));
      const pick = (c, label = c.name || c.id, details = U().npcDetails(c)) => {
        const b = h("button", { class: "qm-pick" }, h("b", { text: label }), h("span", { class: "dim", text: " · " + details }));
        b.onclick = () => { result = c; d.close(); };
        return b;
      };
      const record = (c) => h("div", { role: "listitem" }, pick(c),
        h("details", {}, h("summary", { text: "Record details" }), h("span", { text: U().npcTechnicalDetails(c) })));
      const visiblePicks = () => [...list.querySelectorAll(".qm-pick")].filter((b) => !b.closest("details:not([open])"));
      const search = () => (searching = (async () => {
        const asked = q.value.trim();
        const token = ++request;
        U().clear(list); note.textContent = "Searching…";
        q.setAttribute("aria-invalid", "false");
        shown = asked;
        const needle = asked.toLowerCase();
        const linked = [...new Map(questActors.map((actor) => [actor.id.toLowerCase(), actor])).values()]
          .filter((actor) => actor.id.toLowerCase() === needle || (actor.name || "").toLowerCase().includes(needle));
        for (const actor of linked) list.append(h("div", { role: "listitem" }, pick(actor, actor.name, "Used by this quest summon · " + U().npcDetails(actor))));
        if (!asked && (creaturesOnly || linked.length)) {
          note.textContent = linked.length ? "Choose the quest summon or search for another actor." : "Type a creature name or NPC id.";
          return;
        }
        const isId = asked.includes("|");
        if (isId && !QC.CHAR.test(asked)) {
          q.setAttribute("aria-invalid", "true");
          note.textContent = "Use an NPC id such as Skyrim.esm|01347B.";
          return;
        }
        let data;
        try { data = await Store.findNpcs(asked, isId ? 1 : 40); }
        catch (e) {
          if (token === request) note.textContent = e.message;
          return;
        }
        if (token !== request || asked !== q.value.trim()) return;
        const found = data.list.filter((c) => QC.CHAR.test(c.id) && !exclude.has(c.id.toLowerCase()) && (!creaturesOnly || pickerKind(c)));
        if (!found.length && !linked.length && isId) q.setAttribute("aria-invalid", "true");
        note.textContent = (data.source.startsWith("Demo data") ? "Demo data. " : "") + (found.length || linked.length
          ? "Pick an actor, or press Enter for the first result."
          : "No match in your load order. Check the spelling or type the NPC id.");
        const groups = new Map();
        const hits = found.map((c) => {
          const kind = (!isId || creaturesOnly) && pickerKind(c);
          if (kind) {
            if (!groups.has(kind.type)) groups.set(kind.type, []);
            groups.get(kind.type).push(c);
          }
          return [c, kind];
        });
        for (const [c, kind] of hits) {
          if (linked.some((actor) => actor.id.toLowerCase() === c.id.toLowerCase())) continue;
          const group = kind && groups.get(kind.type);
          if (!group || (!creaturesOnly && group.length === 1)) list.append(record(c));
          else if (group[0] === c) {
            const { name, type } = kind;
            const vanilla = (n, prefix) => n.name.toLowerCase() === name.toLowerCase() && /^Skyrim\.esm\|/i.test(n.id) &&
              n.edid?.toLowerCase() === prefix + type;
            const typical = linked.find((actor) => pickerKind(actor)?.type === type)
              || (creaturesOnly && group.find((n) => vanilla(n, "mag_summon"))) || group.find((n) => vanilla(n, "enc")) || c;
            if (linked.includes(typical)) continue;
            list.append(h("div", { role: "listitem" },
              pick(typical, name),
              creaturesOnly ? null : h("details", {}, h("summary", { text: `More · ${group.length} records` }),
                group.map(record))));
          }
        }
      })());
      q.oninput = () => { request++; shown = null; U().clear(list); note.textContent = "Searching…"; clearTimeout(timer); timer = setTimeout(search, 250); };
      // Enter picks the first one found (searching first if the list is not for what is typed); the arrows move
      // through the list
      q.addEventListener("keydown", async (e) => {
        if (e.key === "ArrowDown") { const [f] = visiblePicks(); if (f) { e.preventDefault(); f.focus(); } return; }
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        if (shown !== q.value.trim()) { clearTimeout(timer); await search(); }
        else await searching;
        const [f] = visiblePicks();
        if (f && q.isConnected) f.click();
      });
      list.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const all = visiblePicks(), i = all.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        if (e.key === "ArrowUp" && i === 0) q.focus(); else (all[i + (e.key === "ArrowDown" ? 1 : -1)] || all[i]).focus();
      });
      q.focus(); search();
    });
  }
  /** Add the selected character to the quest's actor list. Returns its key or "". */
  async function pickActor() {
    const m = Store.quests(true);
    const c = await pickCharacter();
    if (!c) return "";
    const same = Object.keys(m.npcs).find((k) => (m.npcs[k].id || "").toLowerCase() === c.id.toLowerCase());
    if (same) return same;
    const key = slug(c.name || "npc", (k) => !!m.npcs[k], "npc");
    m.npcs[key] = questActor(c);
    Store.questsChanged({ structural: true });
    return key;
  }
  function questActor(c) {
    const n = { id: c.id, name: c.name || c.id };
    if (typeof c.ref === "string" && QC.CHAR.test(c.ref)) n.ref = c.ref;
    if (typeof c.female === "boolean") n.female = c.female;
    if (typeof c.unique === "boolean") n.unique = c.unique;
    const t = U().characterType(c);
    if (t !== "npc") n.type = t;
    return n;
  }
  /** Replace the actor bound to this quest key, keeping aliases and effects tied to the same slot. */
  async function replaceActor(m, key) {
    const old = m.npcs[key], beforePack = Store.state.pack;
    const oldId = old.id.toLowerCase();
    const npc = await pickCharacter(new Set([oldId]), "Replace " + (old.name || key));
    if (!npc || Store.state.pack !== beforePack || Store.quests(false) !== m || m.npcs[key] !== old) return;

    const all = scripts();
    const drafts = new Map(Object.entries(all).filter(([, s]) => isObj(s)).map(([id, s]) => [id, U().clone(CheckCore.effective(all, s))]));
    const nameOf = (s, id) => U().titleOf(s, U().mainLang()) || id;
    const idOf = (c) => typeof c?.id === "string" ? c.id.toLowerCase() : "";
    const matches = (c) => idOf(c) === oldId;
    const castHasNew = (s) => Object.values(s.cast || {}).some((c) => idOf(c) === idOf(npc));
    const conflict = [...drafts].find(([, s]) => castHasNew(s) && Object.values(s.cast || {}).some(matches));
    const tell = (title, lines) => {
      const d = U().dialog(title, h("div", { class: "md-col", role: "status" }, lines.map((text) => h("p", { text }))),
        [h("button", { class: "primary", text: "Done", onclick: () => d.close() })]);
    };
    if (conflict) {
      tell("Character already in this cast", [`${npc.name} and ${old.name || key} both appear in “${nameOf(conflict[1], conflict[0])}”. Choose another replacement.`]);
      return;
    }

    const oldName = slug(old.name, () => false, "npc");
    const candidateRoles = new Set([key, oldName].filter((r) => r !== "player"));
    const claimed = new Set([...drafts.values()].filter((s) => Object.values(s.cast || {}).some(matches))
      .flatMap((s) => Object.entries(s.cast || {}).filter(([r, c]) => !candidateRoles.has(r) || !matches(c)).map(([r]) => r)));
    const newRole = slug(npc.name, (r) => claimed.has(r) || CheckCore.WHO.test(r) || r === "everyone", "npc");
    const follower = new Set();
    let affected = 0;
    for (const [id, s] of drafts) {
      const roles = Object.entries(s.cast || {}).filter(([, c]) => matches(c));
      if (!roles.length) continue;
      const renamed = roles.find(([r]) => candidateRoles.has(r));
      for (const [, c] of roles) { c.id = npc.id; delete c.name; }
      if (renamed && renamed[0] !== newRole) U().remapRole(s, renamed[0], newRole);
      const names = new Set(roles.map(([r]) => r === renamed?.[0] ? newRole : r));
      const checks = [s, ...Object.values(s.beats || {}).flatMap((b) => b ? [b, ...[].concat(b.say || [], b.choices || [], b.next || [])] : [])];
      if (checks.some((p) => [].concat(p?.requires?.follower || []).some((r) => names.has(r)))) follower.add("Story “" + nameOf(s, id) + "”");
      affected++;
    }

    let starts = 0, markers = 0;
    for (const q of Object.values(m.quests)) {
      markers += q.stages.flatMap((s) => s.objectives).filter((o) => o.target === key).length;
      for (const st of q.starts.filter((s) => s.npc === key)) {
        starts++;
        if (st.when?.follower) follower.add("Start “" + (U().textIn(st.say || st.interact || st.spell, U().mainLang()) || st.id) + "”");
      }
    }
    const next = { ...old };
    for (const field of ["ref", "female", "unique", "type"]) delete next[field];
    m.npcs[key] = { ...next, ...questActor(npc) };

    const edited = [];
    for (const [id, draft] of drafts) {
      const s = all[id], main = drafts.get(s.versionOf);
      const updated = { ...draft };
      for (const field of CheckCore.INHERITED) {
        if (main && s[field] === undefined && JSON.stringify(updated[field]) === JSON.stringify(main[field])) delete updated[field];
      }
      if (JSON.stringify(updated) !== JSON.stringify(s)) {
        Object.assign(s, updated);
        edited.push(id);
      }
    }
    for (const id of edited) Store.changed(id);
    changed(true);

    const notes = [`Replaced ${old.name || key} with ${npc.name || npc.id} in ${starts} starts, ${markers} objective markers and ${affected} story scripts.`];
    if (follower.size && npc.follower === false) {
      notes.push(`${npc.name} is not marked as a potential follower in this load order. These follower-only conditions may prevent play: ${[...follower].join(", ")}.`);
    }
    if (markers && npc.unique === false && !npc.ref) notes.push("This NPC has no placed reference. Its objective markers will need a unique NPC or a placed reference.");
    if (QC.actorType(old) !== QC.actorType(m.npcs[key]) || old.female !== npc.female && typeof npc.female === "boolean") {
      notes.push("Review the start conditions, story pairings and scene slots for the replacement’s kind and sex.");
    }
    tell("Character replaced", notes);
  }
  function actorSelect(value, onchange, none, filter = () => true) {
    const m = model();
    const opts = [["", none || "Pick an actor…"]].concat(Object.entries(m.npcs).filter(([, n]) => filter(n)).map(([k]) => [k, QC.actorLabel(m, k)]), [["+add", "Add an actor…"]]);
    let previous = value;
    const s = select(opts, value, async (v) => {
      if (v !== "+add") { previous = v; onchange(v); return; }
      const k = await pickActor();
      if (k && filter(m.npcs[k])) {
        if (![...s.options].some((o) => o.value === k)) s.add(new Option(QC.actorLabel(m, k), k), s.options.length - 1);
        previous = k;
      }
      s.value = previous;
      onchange(previous);
    }, "Actor");
    return s;
  }
  /** a start follows its actor: a creature's start is Interact (no dialogue menu), and Who fits the actor's kind */
  function fitStart(m, st) {
    const n = m.npcs[st.npc];
    if (QC.isCreature(n) && !QC.isPrompt(st) && !QC.isEvent(st)) toSpell(st);
    if (st.when.pairing && !QC.pairingsFor(n, st).includes(st.when.pairing)) delete st.when.pairing;
  }
  function toInteract(st) { delete st.topicPriority; delete st.say; delete st.reply; delete st.spell; delete st.on; delete st.at; delete st.event; st.interact = st.interact || "Approach"; }
  function toSpell(st) { const w = st.interact; delete st.topicPriority; delete st.say; delete st.reply; delete st.interact; delete st.on; delete st.at; delete st.event; st.spell = st.spell || w || "Approach"; }
  function toTalk(st) { delete st.interact; delete st.spell; delete st.on; delete st.at; delete st.event; st.say = st.say || ""; st.reply = st.reply || ""; st.follow ??= false; }
  function toEvent(st) { delete st.topicPriority; delete st.interact; delete st.spell; delete st.say; delete st.reply; delete st.refuse; st.on = st.on || "arrive"; }
  /** an actor's kind: Human, or one of the installed creature types (a type the pack has that isn't installed shows
      as typed) */
  function kindSelect(m, k, n) {
    const cur = QC.actorType(n), types = (Store.state.actorTypes || []).slice();
    if (cur !== "npc" && !types.includes(cur)) types.push(cur);
    const opts = [["npc", "Human"]].concat(types.map((t) => [t, typeLabel(t) + ((Store.state.actorTypes || []).includes(t) ? "" : " (not installed)")]).sort((a, b) => a[1].localeCompare(b[1])));
    const s = select(opts, cur, (v) => {
      if (v === "npc") delete n.type; else n.type = v;
      for (const q of Object.values(m.quests)) for (const st of q.starts) if (st.npc === k) fitStart(m, st);
      changed(true);
    }, "Kind of " + (n.name || k));
    s.classList.add("qm-kind");
    s.title = "Human, or a creature type from OStim's actor types (e.g. a flame atronach, or Farkas in his werewolf form)";
    return s;
  }

  /** "OCreatures not detected: creature stories won't play" on a creature actor when the scan found no creature
      types (Requirements, js/requirements.js) */
  function creatureNote(n) {
    if (!QC.isCreature(n) || !window.Requirements) return null;
    const r = Requirements.creatureNote(Store.state, QC.actorType(n));
    return r ? h("p", { class: "qm-help qm-req", text: r }) : null;
  }
  /** anyone of a kind: a name, a kind, races and keywords (form ids), who it leaves out, followers or not */
  function groupDialog(key) {
    const m = Store.quests(true);
    const n = key && m.npcs[key] ? m.npcs[key] : { name: "", match: { races: [], keywords: [] } };
    const name = h("input", { value: n.name || "", placeholder: "Any flame atronach", "aria-label": "Name" });
    const races = h("textarea", { rows: 2, value: (n.match.races || []).join(", "), placeholder: "Skyrim.esm|0131EE, Dawnguard.esm|003D01", "aria-label": "Races" });
    const kws = h("textarea", { rows: 1, value: (n.match.keywords || []).join(", "), placeholder: "OCreatures.esp|000807", "aria-label": "Keywords" });
    const others = Object.entries(m.npcs).filter(([k, x]) => k !== key && !QC.isGroup(x));
    const except = others.map(([k, x]) => { const cb = h("input", { type: "checkbox", checked: (n.match.except || []).includes(k) }); cb.dataset.k = k; return h("label", { class: "qm-check" }, cb, " not " + (x.name || k)); });
    const fol = h("input", { type: "checkbox", checked: !!n.match.followers });
    const err = h("p", { class: "bad", role: "alert" });
    const ok = h("button", { class: "primary", text: key ? "Save" : "Add" });
    const ids = (t) => t.value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    const d = U().dialog(key ? "Anyone of a kind" : "Add anyone of a kind", h("div", { class: "md-col" },
      field("Name", name, "What the Studio calls them, e.g. Any flame atronach"),
      field("Races", races, "Form ids of the races, separated by commas. The actor is anyone of one of these races, or with one of the keywords."),
      field("Keywords", kws),
      others.length ? h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "Leave out" }), ...except) : null,
      h("label", { class: "qm-check" }, fol, " Followers count too (off: a follower keeps their own Talk and prompts)"), err),
      [h("span", { class: "grow" }), ok, h("button", { text: "Cancel", onclick: () => d.close() })]);
    ok.onclick = () => {
      const r = ids(races), k2 = ids(kws), bad = r.concat(k2).filter((x) => !QC.CHAR.test(x));
      if (!name.value.trim()) { err.textContent = "Give it a name."; return; }
      if (!r.length && !k2.length) { err.textContent = "Give at least one race or keyword."; return; }
      if (bad.length) { err.textContent = `Not a form id ("<plugin>|<6 hex digits>"): ${bad.join(", ")}`; return; }
      const k = key || slug(name.value, (x) => !!m.npcs[x], "any");
      const mt = { races: r, keywords: k2 };
      const ex = except.map((l) => l.querySelector("input")).filter((cb) => cb.checked).map((cb) => cb.dataset.k);
      if (ex.length) mt.except = ex;
      if (fol.checked) mt.followers = true;
      m.npcs[k] = Object.assign({}, key ? m.npcs[k] : {}, { name: name.value.trim(), match: mt });
      delete m.npcs[k].id; delete m.npcs[k].ref;
      d.close(); changed(true);
    };
    name.focus();
  }

  // ---------------------------------------------------------------- left column: quests, actors, checks
  function side(m, check) {
    const box = h("div", { class: "qm-side" });
    const quests = h("div", { class: "qm-list" });
    for (const [k, q] of Object.entries(m.quests)) {
      const its = check.items.filter((i) => i.quest === k), e = its.filter((i) => i.level === "error").length, w = its.length - e;
      quests.append(h("button", { class: "qm-it" + (k === sel.quest ? " on" : ""), onclick: () => { sel = { quest: k, start: "" }; render(); } },
        h("span", { class: "ti", text: q.title || k }), e ? h("span", { class: "cnt e", text: e, title: `${e} error(s)` }) : w ? h("span", { class: "cnt w", text: w, title: `${w} warning(s)` }) : null,
        h("span", { class: "id", text: `${q.stages.length} stage${q.stages.length === 1 ? "" : "s"}, ${q.starts.length} start${q.starts.length === 1 ? "" : "s"}` })));
    }
    if (!Object.keys(m.quests).length) quests.append(h("p", { class: "dim pad", text: "No quests yet." }));
    const actors = h("div", { class: "qm-list" });
    for (const [k, n] of Object.entries(m.npcs)) {
      const used = Object.values(m.quests).some((q) => q.starts.some((s) => s.npc === k) || q.stages.some((s) => s.objectives.some((o) => o.target === k)));
      const rm = h("button", { class: "x", text: "×", title: used ? "Used by a start or an objective" : "Remove", disabled: used, "aria-label": "Remove " + (n.name || k) });
      rm.onclick = () => { delete m.npcs[k]; changed(true); };
      const sex = QC.isCreature(n) ? (n.female === true ? "female" : n.female === false ? "male" : "") : n.female === true ? "woman" : n.female === false ? "man" : "";
      const group = QC.isGroup(n);
      const tip = group ? `Anyone of a kind: ${(n.match.races || []).length} race(s), ${(n.match.keywords || []).length} keyword(s)${(n.match.except || []).length ? ", not " + n.match.except.map((x) => QC.npcName(m, x)).join(", ") : ""}${n.match.followers ? "" : ", not followers"}` : `${n.id}${n.ref ? "\nplaced: " + n.ref : ""}${sex ? "\n" + sex : ""}`;
      const name = h("span", { class: "ti", text: (n.name || k) + (group ? " (any of a kind)" : ""), title: tip });
      if (group) { name.classList.add("qm-link"); name.onclick = () => groupDialog(k); }
      const aff = QC.affectionActors(m).includes(k) ? h("button", { class: "qm-aff", text: "Affection", title: `${n.name || k}'s affection: the game's relationship rank, notices`, "aria-label": `${n.name || k}'s affection`, onclick: () => affectionDialog(k) }) : null;
      const replace = !group && QC.CHAR.test(n.id || "") ? h("button", { class: "link qm-replace", text: "Replace character…",
        "aria-label": "Replace " + (n.name || k), onclick: () => replaceActor(m, k) }) : null;
      actors.append(h("div", { class: "qm-person" }, name, kindSelect(m, k, n), aff, rm, replace, creatureNote(n)));
    }
    if (!Object.keys(m.npcs).length) actors.append(h("p", { class: "dim pad", text: "Add the actors your quests use: humans, creatures, or someone in a creature form." }));
    const addQ = h("button", { class: "add", text: "+ New quest", onclick: newQuest });
    const addP = h("button", { class: "add", text: "+ Add actor", onclick: async () => {
      const key = await pickActor();
      const st = extendCtx(m).current().st;
      if (key && st && !st.npc) { st.npc = key; fitStart(m, st); changedStart(st); }
      else render();
    } });
    const addG = h("button", { class: "add", text: "+ Anyone of a kind", title: "Any flame atronach, any troll: an actor that is anyone of some races or keywords (no map marker)", onclick: () => groupDialog("") });
    const checks = h("div", { class: "qm-checks", "aria-live": "polite" });
    fillChecks(checks, check);
    box.append(h("div", { class: "qm-sidehead" }, h("h2", { text: "Quests" }), addQ), quests, meetingButton(),
      h("div", { class: "qm-sidehead" }, h("h2", { text: "Actors" }), addP, addG), actors,
      h("div", { class: "qm-sidehead" }, h("h2", { text: "Another mod" })), window.QuestExtend ? QuestExtend.side(extendCtx(m)) : null,
      h("div", { class: "qm-sidehead" }, h("h2", { text: "Checks" })), checks);
    return box;
  }
  /** what "Extend a mod" (js/quest/extend.js) works on: the open quest and its start (the one last edited, else the
      first) */
  function extendCtx(m) {
    return {
      m, Store, changed,
      current() { const q = m.quests[sel.quest] || null; return { qk: sel.quest, q, st: q ? q.starts.find((x) => x.id === sel.start) || q.starts[0] || null : null }; },
      select(id) { sel.start = id; },
    };
  }
  /** a check's place in the names you see (the quest's title, the start's line, the actor's name), not its keys */
  function niceWhere(where, quest) {
    const m = model() || { quests: {}, npcs: {} };
    return String(where)
      .replace(/quest '([^']*)'/g, (x, k) => (m.quests[k] && U().textIn(m.quests[k].title, U().mainLang()) ? `"${U().textIn(m.quests[k].title, U().mainLang())}"` : x))
      .replace(/start '([^']*)'/g, (x, id) => {
        const st = m.quests[quest]?.starts?.find((t) => t?.id === id);
        if (!st) return x;
        if (QC.isInteract(st)) return `the prompt "${st.interact || "…"}" on ${QC.npcName(m, st.npc) || "an actor"}`;
        if (QC.isEvent(st)) return `"when ${QC.eventWords(st)}"`;
        if (QC.isSpell(st)) return `the spell "${st.spell || "…"}" at ${QC.npcName(m, st.npc) || "an actor"}`;
        return st.say ? `the line "${st.say.length > 40 ? st.say.slice(0, 39) + "…" : st.say}"` : `the line to ${QC.npcName(m, st.npc) || "someone"} (no words yet)`;
      })
      .replace(/actor '([^']*)'/g, (x, k) => (m.npcs[k] && m.npcs[k].name ? m.npcs[k].name : x));
  }
  function fillChecks(box, check) {
    U().clear(box);
    if (!check.items.length) { box.append(h("p", { class: "okc pad", text: "No problems found." })); return; }
    for (const i of check.items) {
      const error = i.level === "error" && !i.todo;
      const li = h("button", { class: "qm-chk " + (error ? "bad" : "wn"), title: i.quest ? "Show it" : "" }, h("b", { text: i.todo ? "To do" : error ? "Error" : "Note" }), ` ${BuildUtil.words(niceWhere(i.where, i.quest))}: ${U().readable(i.msg)}`);
      // a click shows the place: the start's card, or the quest
      li.onclick = () => {
        if (!i.quest) return;
        sel = { quest: i.quest, start: i.start || "" }; render();
        const stage = i.where.match(/ stage (\d+)/)?.[1];
        const c = i.start ? document.getElementById("qm-start-" + i.start)
          : stage ? root.querySelector(`.qm-stage[data-stage="${stage}"]`) || root.querySelector(".qm-head")
          : root.querySelector(".qm-head");
        if (c) { toCard(c); c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 900); const field = /“The actor follows the player”/.test(i.msg) ? '[aria-label="The actor follows the player"]' :
          /Must be near the player/.test(i.msg) ? '.story-conditions [data-condition="nearby"] select, .story-conditions [data-condition="nearby"] button' :
          /story.*follower|follower.*story/i.test(i.msg) ? '.story-conditions .chks input' :
          /place condition|kind of place|location/i.test(i.msg) ? '.qm-where select' :
          /\bhour|\btime window/i.test(i.msg) ? '.qm-show-conditions [aria-label="From"]' :
          /\bsummon/i.test(i.msg) ? ".qm-summon button, .qm-summon input" :
          /\bstage\b/i.test(i.msg) ? '[aria-label="Stage condition"], [aria-label="Stage number"]' :
          /no line|player says/.test(i.msg) ? '[aria-label="The player says"]' : '[aria-label="Story"]';
        const storyGroup = i.scriptId && [...c.querySelectorAll("[data-story-conditions]")].find((group) => group.dataset.storyConditions === i.scriptId);
        U().reveal(storyGroup?.querySelector(field) || c.querySelector(field) || c.querySelector("input, textarea, select")); }
      };
      box.append(li);
    }
  }

  async function newQuest() {
    const m = Store.quests(true);
    const t = h("input", { placeholder: "e.g. Lydia's Trust", "aria-label": "Quest title" });
    const err = h("p", { class: "bad", role: "alert" });
    const make = h("button", { class: "primary", text: "Make quest" });
    const d = U().dialog("New quest", h("div", { class: "md-col" }, field("Title in the journal", t), h("p", { class: "dim", text: "It starts with one stage (10). Add stages and starts next." }), err),
      [h("span", { class: "grow" }), make, h("button", { text: "Cancel", onclick: () => d.close() })]);
    const go = () => {
      const title = t.value.trim();
      if (!title) { err.textContent = "Give the quest a title."; t.focus(); return; }
      const k = slug(title, (x) => !!m.quests[x], "q");
      m.quests[k] = { title, type: "side", startsWithGame: true, stages: [{ stage: 10, journal: "", objectives: [] }], starts: [] };
      sel = { quest: k, start: "" };
      d.close(); changed(true);
    };
    make.onclick = go;
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    t.focus();
  }

  const meetingButton = () => h("button", { class: "primary", text: "Meet later at a place and time…", onclick: meetingQuest });
  function starterQuest(m) {
    const q = m.quests.main, st = q?.starts[0];
    if (!st || q.fids?.quest || q.title !== Store.state.pack.meta?.name || q.starts.length !== 1 ||
        q.type !== "side" || q.startsWithGame !== true || q.startsAfter || q.stages.length !== 2) return null;
    const untouchedStages = q.stages.every((stage, i) => stage.stage === (i + 1) * 10 && stage.journal === "" &&
      stage.objectives.length === 0 && !!stage.complete === (i === 1) && Object.keys(stage).length === 3 + i);
    if (!untouchedStages) return null;
    const blank = { id: "talk", npc: "", say: "", reply: "", follow: false, story: st.story, when: { stage: 10 }, onEnd: { stage: 20 } };
    if (Object.keys(st).length !== Object.keys(blank).length ||
        Object.entries(blank).some(([key, value]) => JSON.stringify(st[key]) !== JSON.stringify(value))) return null;
    return q;
  }
  function meetingQuest() {
    const m = Store.quests(true);
    const title = text("", () => {}, { aria: "Quest title", max: 200 });
    const canTalk = (n) => n && !QC.isCreature(n) && !QC.isGroup(n);
    const who = actorSelect("", () => {}, "Pick a named actor…", canTalk);
    const starter = starterQuest(m);
    const storyChoice = select([["", "Create a new story"], ...mainStories().map((s) => [s.id, s.title])],
      starter?.starts[0].story || "", () => {}, "Meeting story");
    const hour = (n, label) => select(HOURS.map((x) => [String(x), hourWord(x)]), String(n), () => {}, label);
    const from = hour(20, "Meeting from"), to = hour(4, "Meeting until");
    const indoors = select([["", "Either"], ["true", "Indoors"], ["false", "Outdoors"]], "", () => {}, "Indoors or outdoors");
    const day = select([["any", "Any day"], ["later", "Not before tomorrow"], ["only", "Only that day"]], "any", () => {}, "Meeting day");
    let place;
    const pick = h("button", { text: "Choose a named location…", onclick: async () => {
      const found = await pickPlace(true);
      if (found) { place = found; pick.textContent = Store.placeName(found); }
    } });
    const err = h("p", { class: "bad", role: "alert" });
    const make = h("button", { class: "primary", text: "Create meeting quest" });
    const d = U().dialog("Meet later at a place and time", h("div", { class: "md-col" },
      field("Title in the journal", title), field("Who the player will meet", who), field("Where to meet", pick),
      field("Indoors or outdoors", indoors),
      h("div", { class: "qm-row" }, field("From", from), field("Until", to)),
      field("Meeting day", day, "Tomorrow starts 24 game hours after making plans. Only that day allows the following 24 hours."),
      field("Story at the meeting", storyChoice),
      starter ? h("p", { class: "qm-help", text: "This replaces the empty starter quest." }) : null,
      h("p", { class: "qm-help", text: "The first conversation makes the plan and adds it to the journal. The meeting line appears when the player is at the location during these hours and the actor is close enough to talk. The actor keeps their usual schedule. Pick a place and time where they already go." }), err),
      [h("span", { class: "grow" }), make, h("button", { text: "Cancel", onclick: () => d.close() })]);
    make.onclick = () => {
      const name = title.value.trim(), npc = who.value;
      if (!name || !canTalk(m.npcs[npc]) || !place || from.value === to.value) {
        err.textContent = "Enter a title, choose a named actor and a location, and set two different hours.";
        return;
      }
      const story = storyChoice.value || BuildMode.newStory("quest");
      const k = slug(name, (x) => !!m.quests[x], "q");
      const actor = QC.npcName(m, npc), location = Store.placeName(place);
      const setting = indoors.value === "" ? "" : indoors.value === "true" ? " inside" : " outside";
      const at = setting ? `${setting} at ${location}` : ` at ${location}`;
      const date = day.value === "only" ? " tomorrow only" : day.value === "later" ? " from tomorrow onward" : "";
      const hours = `${hourWord(+from.value)} to ${hourWord(+to.value)}`;
      const objective = `Meet ${actor}${at} from ${hours}${date}`;
      m.quests[k] = { title: name, type: "side", startsWithGame: true,
        stages: [
          { stage: 10, journal: `I should talk to ${actor} about meeting later.`, objectives: [] },
          { stage: 20, journal: `I agreed to meet ${actor}${at} from ${hours}${date}.`, objectives: [{ text: objective, target: npc }] },
          { stage: 30, journal: `I met ${actor} at ${location}.`, objectives: [], complete: true },
        ],
        starts: [
          { id: "make-plans", npc, say: "Can we meet later?", reply: `Meet me${at} from ${hours}${date}.`, follow: false, when: { stage: 10 }, onEnd: { stage: 20 } },
          { id: "meet", npc, say: "I'm here for our meeting.", reply: "Good to see you.", follow: false,
            story, when: { stage: 20, hour: [+from.value, +to.value],
              where: { places: [place], near: 500, ...(setting ? { indoors: indoors.value === "true" } : {}) } },
            ...(day.value === "any" ? {} : { meeting: { after: "make-plans", only: day.value === "only" } }),
            cooldown: "once", onEnd: { stage: 30 } },
        ] };
      if (starter && starterQuest(m) === starter) {
        const blankId = starter.starts[0].story, blank = scripts()[blankId], step = blank?.beats?.start;
        const line = step?.say?.[0], exclusive = questStories(m, starter);
        const untouched = blank?.title === "New story" && blank.trigger === "quest" && blank.start === "start" &&
          Object.keys(blank).length === 4 && Object.keys(blank.beats).length === 1 && step?.end === true &&
          Object.keys(step).length === 2 && step.say.length === 1 && line?.who === "partner" && line.text === "" &&
          Object.keys(line).every((key) => ["who", "text", "id"].includes(key));
        delete m.quests.main;
        if (blankId !== story && untouched && exclusive.size === 1 && exclusive.has(blankId)) Store.removeScript(blankId);
      }
      sel = { quest: k, start: "make-plans" };
      useFromQuest(story);
      d.close(); changed(true);
    };
    title.focus();
  }

  // ---------------------------------------------------------------- the quest: header and stages
  /** a stage's number changed: the starts that name it follow */
  function renumber(m, qk, from, to) {
    for (const [k2, q2] of Object.entries(m.quests)) for (const st of q2.starts) {
      if (k2 === qk && st.onEnd.stage === from) st.onEnd.stage = to;
      if (k2 === qk && st.when.stage != null) st.when.stage = swapCmp(st.when.stage, from, to);
      if (isObj(st.onEnd.quests) && st.onEnd.quests[qk] === from) st.onEnd.quests[qk] = to;
      if (isObj(st.when.quests) && st.when.quests[qk] != null) st.when.quests[qk] = swapCmp(st.when.quests[qk], from, to);
    }
  }
  function swapCmp(v, from, to) {
    const one = (c) => { const p = QC.parseCmp(c); return p.value === from ? (p.op === "==" ? to : p.op + to) : c; };
    return Array.isArray(v) ? v.map(one) : one(v);
  }

  function questStories(m, q) {
    const all = scripts();
    const used = (quest) => quest.starts.flatMap(QC.storiesOf);
    const ids = new Set(used(q).filter((id) => all[id]));
    const other = new Set(Object.values(m.quests).filter((quest) => quest !== q).flatMap(used));
    for (const [id, story] of Object.entries(all)) if (ids.has(story?.versionOf)) ids.add(id);
    // A story or version that another quest or story uses stays in the mod.
    for (const id of other) ids.delete(id);
    for (;;) {
      const size = ids.size;
      for (const [id, story] of Object.entries(all)) {
        if (ids.has(id)) continue;
        ids.delete(story?.versionOf);
        ids.delete(story?.soloFallback);
        for (const b of Object.values(story?.beats || {})) {
          ids.delete(b?.then?.story);
          ids.delete(b?.then?.fallback);
        }
      }
      if (ids.size === size) return ids;
    }
  }

  function header(m, qk, q, pluginRow) {
    const title = text(q.title, (v) => { q.title = v; changed(false); }, { aria: "Quest title", max: 200 });
    const type = select([["side", "Side quest"], ["misc", "Miscellaneous"]], q.type || "side", (v) => { q.type = v; changed(true); }, "Quest type");
    const after = isObj(q.startsAfter) && Object.keys(q.startsAfter).length > 0;
    const swg = h("input", { type: "checkbox", checked: q.startsWithGame !== false && !after, disabled: after });
    swg.onchange = () => { q.startsWithGame = swg.checked; changed(true); };
    const afterRows = formRows(q.startsAfter, "+ Starts after another mod's quest", (v) => { if (v) { q.startsAfter = v; q.startsWithGame = false; } else delete q.startsAfter; changed(true); }, { def: ">=10", placeholder: ">=50" });
    const del = h("button", { class: "danger", text: "Delete quest" });
    del.onclick = () => {
      const ids = questStories(m, q);
      const storiesToo = h("input", { type: "checkbox" });
      const d = U().dialog(`Delete the quest "${q.title || qk}"?`,
        h("div", { class: "md-col" }, h("p", { text: "This removes the quest, its stages, and its starts. Undo brings them back." }),
          ids.size ? h("label", { class: "qm-check" }, storiesToo,
            ` Also delete ${[...ids].map((id) => U().titleOf(scripts()[id], U().mainLang()) || id).join(", ")}`) : null),
        [h("span", { class: "grow" }), h("button", { class: "danger-solid", text: "Delete quest", onclick: () => {
          const remove = storiesToo.checked ? questStories(m, q) : [];
          delete m.quests[qk];
          for (const id of remove) Store.removeScript(id);
          sel = { quest: Object.keys(m.quests)[0] || "", start: "" };
          d.close(); changed(true);
        } }), h("button", { text: "Cancel", onclick: () => d.close() })]);
    };
    const keys = h("input", { type: "checkbox", checked: showKeys, onchange: (e) => { showKeys = e.target.checked; render(); } });
    return h("section", { class: "qm-card qm-head" },
      field("Title in the journal", title),
      more(q, h("summary", { "data-section": "Quest options", text: "Quest options" + (after ? " · Starts after another quest" : !swg.checked ? " · Starts on request" : " · Starts with the game")
        + (q.type === "misc" ? " · Miscellaneous" : "") }), false, pluginRow, field("Kind", type),
      h("label", { class: "qm-check" }, swg, " Enable dialogue and first objectives when the game loads"),
      !swg.checked ? h("p", { class: "qm-help", text: "This quest needs a stage set by another quest or script before its dialogue can appear." }) : null,
      h("details", { class: "qm-more", open: after }, h("summary", { text: "Starts when another mod's quest reaches a stage" }),
        h("p", { class: "qm-help", text: "Their quest (its form id) and the stage: your quest starts at its first stage once theirs is there. Extend a mod (left) picks them for you." }), afterRows),
      h("label", { class: "qm-check qm-keys" }, keys, " Show keys (advanced)"),
      h("div", { class: "qm-row end" }, showKeys ? h("span", { class: "dim", text: `Key: ${qk}` }) : null, del)));
  }

  function stages(m, qk, q) {
    const box = h("section", { class: "qm-card" }, h("div", { class: "qm-cardhead" }, h("h3", { text: "Stages" }),
      h("span", { class: "qm-help", text: "The quest moves from stage to stage. Each stage adds its journal text; its objectives show until a later stage is reached." })));
    for (const s of QC.stagesOf(q)) {
      const num = h("input", { type: "number", class: "num", min: 1, max: 65535, value: s.stage, "aria-label": "Stage number" });
      num.onchange = () => {
        const n = parseInt(num.value, 10);
        if (!Number.isInteger(n) || n < 1 || n > 65535 || q.stages.some((x) => x !== s && x.stage === n)) { num.value = s.stage; num.classList.add("invalid"); return; }
        renumber(m, qk, s.stage, n); s.stage = n; q.stages.sort((a, b) => a.stage - b.stage); changed(true);
      };
      const journal = text(s.journal, (v) => { s.journal = v; changed(false); }, { area: true, placeholder: "What the journal says at this stage", aria: "Journal text", max: 2000 });
      const done = h("input", { type: "checkbox", checked: !!s.complete });
      done.onchange = () => { if (done.checked) s.complete = true; else delete s.complete; changed(true); };
      const objs = h("div", { class: "qm-objs" });
      s.objectives.forEach((o, i) => {
        const rm = h("button", { class: "x", text: "×", title: "Remove the objective", "aria-label": "Remove objective" });
        rm.onclick = () => { s.objectives.splice(i, 1); changed(true); };
        objs.append(h("div", { class: "qm-obj" },
          text(o.text, (v) => { o.text = v; changed(false); }, { placeholder: "What the player should do, e.g. Talk to Lydia", aria: "Objective" }),
          h("span", { class: "dim", text: "marker on" }), actorSelect(o.target || "", (v) => { if (v) o.target = v; else delete o.target; changed(true); }), rm));
      });
      const addO = h("button", { class: "add", text: "+ Objective", onclick: () => {
        moreOpen.get(s).set("Stage", true);
        s.objectives.push({ text: "" });
        changed(true);
        const fields = root.querySelectorAll(`.qm-stage[data-stage="${s.stage}"] [aria-label="Objective"]`);
        U().reveal(fields[fields.length - 1]);
      } });
      const rm = h("button", { class: "x", text: "Remove stage", title: "Remove this stage" });
      rm.onclick = () => { q.stages.splice(q.stages.indexOf(s), 1); changed(true); };
      const first = QC.firstStage(q) === s.stage;
      box.append(more(s, h("summary", { "data-section": "Stage", text:
        [`Stage ${s.stage}`, s.complete && "completes quest", s.journal?.trim(), ...s.objectives.map((o) => [o.text?.trim(), o.target && "marker on " + QC.npcName(m, o.target)].filter(Boolean).join(" · "))].filter(Boolean).join(" · ") }), !s.complete && !s.journal?.trim() && !s.objectives.length,
        h("div", { class: "qm-stage", "data-stage": s.stage },
        h("div", { class: "qm-row" }, h("label", { class: "qm-num" }, "Stage ", num), first ? h("span", { class: "qm-tag", text: "first stage" }) : null,
          h("label", { class: "qm-check" }, done, " Completes the quest"), h("span", { class: "grow" }), rm),
        journal, objs, addO)));
    }
    const add = h("button", { class: "add", text: "+ Stage" });
    add.onclick = () => { const last = q.stages.reduce((a, s) => Math.max(a, s.stage), 0); q.stages.push({ stage: last + 10, journal: "", objectives: [] }); changed(true); };
    box.append(add);
    return box;
  }

  // ---------------------------------------------------------------- starts
  function stageCond(m, qk, q, st) {
    const w = st.when;
    const raw = w.stage == null ? [] : Array.isArray(w.stage) ? w.stage : [w.stage];
    if (raw.length > 1) {
      // more than one comparison (written by hand or by an agent): edited as text
      const t = text(raw.join(", "), (v) => { const parts = v.split(",").map((x) => x.trim()).filter(Boolean); if (parts.length) w.stage = parts.length === 1 ? parts[0] : parts; else delete w.stage; changed(false); }, { aria: "Stage conditions", placeholder: ">=10, <30" });
      return field("Quest stage", t, "Comparisons, all must pass: >=10, <30");
    }
    const p = raw.length ? QC.parseCmp(raw[0]) : { op: "", value: QC.firstStage(q) || 10 };
    const op = select(STAGE_OPS, raw.length ? p.op : "", (v) => set(v, +num.value), "Stage condition");
    const stages = [...new Set([...QC.stagesOf(q).map((s) => s.stage), p.value])].filter(Number.isInteger).sort((a, b) => a - b);
    const num = select(stages.map((stage) => [String(stage), String(stage)]), String(p.value), (v) => set(op.value, +v), "Stage");
    num.hidden = !raw.length;
    function set(o, n) { if (!o) delete w.stage; else w.stage = o === "==" ? n : o + n; changed(true); }
    return h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "Quest stage" }), h("div", { class: "qm-row" }, op, num));
  }
  function hourCond(st) {
    return U().hours(st.when.hour, (value) => {
      if (value) st.when.hour = value; else delete st.when.hour;
      changed(true);
    });
  }
  /** who the start is for: with a human actor the pair (Anyone, a man and a woman, two women, two men); with a
      creature the player's sex, the creature being itself (docs/versions.md: the story's version must fit both) */
  function pairingCond(m, st) {
    const w = st.when, cur = w.pairing || "any", n = m.npcs[st.npc], creature = QC.pairingsFor(n, st) === QC.CREATURE_PAIRINGS;
    const seg = h("div", { class: "qm-seg", role: "radiogroup", "aria-label": "Who" });
    for (const p of QC.pairingsFor(n, st)) {
      const b = h("button", { class: p === cur ? "on" : "", role: "radio", "aria-checked": String(p === cur), text: QC.PAIRING_WORDS[p] });
      b.onclick = () => { if (p === "any") delete w.pairing; else w.pairing = p; changed(true); };
      seg.append(b);
    }
    const label = creature ? `Who can start with ${QC.actorLabel(m, st.npc)}` : "Who can start this conversation";
    return h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: label }), seg,
      QC.storiesOf(st).length ? h("span", { class: "qm-help", text: "Set the full cast in Stories → Cast positions and Lead. Other required named actors must be nearby when the story starts." }) : null);
  }
  /** rows of { name: value } for flags: conditions (op + number) or changes (set / add / subtract) */
  function flagRows(obj, kind, onSet) {
    const box = h("div", { class: "qm-flags" });
    const entries = Object.entries(obj || {});
    const write = (rows) => { const o = {}; for (const [k, v] of rows) if (k) o[k] = v; onSet(Object.keys(o).length ? o : null); };
    entries.forEach(([k, v], i) => {
      const name = h("input", { value: k, placeholder: "mymod.flag", "aria-label": "Flag name" });
      let op, num;
      if (kind === "when") {
        const p = QC.CMP.test(String(v)) ? QC.parseCmp(v) : { op: ">=", value: 1 };
        op = select(FLAG_OPS, p.op, () => save(), "Comparison"); num = h("input", { type: "number", class: "num", value: p.value, "aria-label": "Value" });
      } else {
        const mm = /^([+-])(\d+)$/.exec(String(v));
        op = select([["=", "set to"], ["+", "add"], ["-", "subtract"]], mm ? mm[1] : "=", () => save(), "Change");
        num = h("input", { type: "number", class: "num", value: mm ? mm[2] : v, "aria-label": "Value" });
      }
      const val = () => (kind === "when" ? (op.value === "==" ? String(+num.value || 0) : op.value + (+num.value || 0)) : op.value === "=" ? (+num.value || 0) : op.value + Math.abs(+num.value || 0));
      function save() { const rows = entries.slice(); rows[i] = [name.value.trim(), val()]; write(rows); }
      name.onchange = save; num.onchange = save;
      const rm = h("button", { class: "x", text: "×", "aria-label": "Remove flag" });
      rm.onclick = () => { const rows = entries.slice(); rows.splice(i, 1); write(rows); };
      box.append(h("div", { class: "qm-row" }, name, op, num, rm));
    });
    box.append(h("button", { class: "add", text: kind === "when" ? "+ Flag condition" : "+ Set a flag", onclick: () => {
      let n = "mymod.flag", i = 2; while (obj && obj[n]) n = "mymod.flag" + i++;
      write(entries.concat([[n, kind === "when" ? ">=1" : 1]]));
    } }));
    return box;
  }
  function otherQuestsCond(m, qk, obj, kind, onSet) {
    const others = Object.keys(m.quests).filter((k) => k !== qk);
    if (!others.length) return null;
    const box = h("div", { class: "qm-flags" });
    const entries = Object.entries(obj || {});
    const write = (rows) => { const o = {}; for (const [k, v] of rows) if (k) o[k] = v; onSet(Object.keys(o).length ? o : null); };
    entries.forEach(([k, v], i) => {
      const q2 = m.quests[k];
      const qs = select(others.map((x) => [x, m.quests[x].title || x]), k, (nv) => { const rows = entries.slice(); rows[i] = [nv, v]; write(rows); }, "Quest");
      const stOpts = q2 ? QC.stagesOf(q2).map((s) => [String(s.stage), String(s.stage)]) : [];
      let op = null, num;
      if (kind === "when") {
        const p = QC.parseCmp(Array.isArray(v) ? v[0] : v);
        op = select(STAGE_OPS.slice(1), p.op, (o) => { const rows = entries.slice(); rows[i] = [k, o === "==" ? +num.value : o + num.value]; write(rows); }, "Comparison");
        num = select(stOpts, String(p.value), (nv) => { const rows = entries.slice(); rows[i] = [k, op.value === "==" ? +nv : op.value + nv]; write(rows); }, "Stage");
      } else num = select(stOpts, String(v), (nv) => { const rows = entries.slice(); rows[i] = [k, +nv]; write(rows); }, "Stage");
      const rm = h("button", { class: "x", text: "×", "aria-label": "Remove" });
      rm.onclick = () => { const rows = entries.slice(); rows.splice(i, 1); write(rows); };
      box.append(h("div", { class: "qm-row" }, qs, op, num, rm));
    });
    box.append(h("button", { class: "add", text: kind === "when" ? "+ Another quest's stage" : "+ Move another quest", onclick: () => {
      const k = others.find((x) => !(obj && x in obj)); if (!k) return;
      const f = QC.firstStage(m.quests[k]) || 10;
      write(entries.concat([[k, kind === "when" ? ">=" + f : f]]));
    } }));
    return box;
  }

  /** rows of { "<plugin>|<6 hex>": comparison } for the game's or another mod's quest stages and globals */
  function formRows(obj, add, onSet, opts) {
    opts = opts || {};
    const box = h("div", { class: "qm-flags" });
    const entries = Object.entries(obj || {});
    const write = (rows) => { const o = {}; for (const [k, v] of rows) if (k) o[k] = v; onSet(Object.keys(o).length ? o : null); };
    const def = opts.def || ">=1";
    // a value as quests.json keeps it: a set value that is a plain number is a number
    const conv = (t) => (opts.set && /^-?\d+(\.\d+)?$/.test(t) ? +t : t);
    entries.forEach(([k, v], i) => {
      const id = h("input", { value: k, placeholder: "Skyrim.esm|06E803", "aria-label": "Form id" });
      const cmp = h("input", { value: Array.isArray(v) ? v.join(", ") : String(v), class: "num", placeholder: opts.placeholder || ">=200", "aria-label": opts.set ? "Value" : "Comparison" });
      const save = () => { const rows = entries.slice(); rows[i] = [id.value.trim(), conv(cmp.value.trim() || def)]; write(rows); };
      id.onchange = save; cmp.onchange = save;
      const rm = h("button", { class: "x", text: "×", "aria-label": "Remove" });
      rm.onclick = () => { const rows = entries.slice(); rows.splice(i, 1); write(rows); };
      const name = window.QuestExtend ? QuestExtend.label(k) : "";
      box.append(h("div", { class: "qm-row" }, id, cmp, rm), ...(name ? [h("span", { class: "qm-help qm-formname", text: name })] : []));
    });
    box.append(h("button", { class: "add", text: add, onclick: () => write(entries.concat([["Skyrim.esm|000000", conv(def)]])) }));
    return box;
  }
  /** onEnd.quests split: this pack's quests (own) or other mods' (form ids) */
  function ownQuests(m, obj, own) {
    return Object.fromEntries(Object.entries(isObj(obj) ? obj : {}).filter(([k]) => !!m.quests[k] === own));
  }
  /** a start's endings: more end effects when its story ends on a given end beat ("original": hand over to the
      extended mod's own scene, docs/extend-a-mod.md). Shown in words, each removable; Extend a mod adds them */
  function endingsField(m, st) {
    const en = isObj(st.endings) ? st.endings : {};
    const all = scripts();
    const mains = new Set(QC.storiesOf(st).map((id) => all[id]?.versionOf || id));
    const beats = new Map();
    for (const [id, s] of Object.entries(all)) if (mains.has(s?.versionOf || id)) {
      for (const [beat, b] of Object.entries(s.beats || {})) {
        if (b?.end === true && !beats.has(beat)) beats.set(beat, U().beatLabel(s, beat));
      }
    }
    const unused = [...beats].filter(([id]) => !Object.hasOwn(en, id));
    if (!Object.keys(en).length && !unused.length) return null;
    const box = h("div", { class: "qm-flags" });
    for (const [beat, e] of Object.entries(en)) {
      const parts = [];
      if (isObj(e)) {
        for (const [k, n] of Object.entries(isObj(e.quests) ? e.quests : {})) parts.push(`${(m.quests[k] && m.quests[k].title) || (window.QuestExtend && QuestExtend.label(k)) || k} to stage ${n}`);
        if (e.stage != null) parts.push(`this quest to stage ${e.stage}`);
        for (const k of Object.keys(e)) if (!["quests", "stage", "summon"].includes(k)) parts.push(k);
      }
      const label = beat === "original" ? "Original quest scene" : beats.get(beat) || "Missing ending step";
      const rm = h("button", { class: "x", text: "×", "aria-label": "Remove the ending " + label });
      rm.onclick = () => { delete st.endings[beat]; if (!Object.keys(st.endings).length) delete st.endings; changed(true); };
      box.append(h("div", { class: "qm-row" }, h("span", { text: `Ends on ${label}${parts.length ? ": " + parts.join(", ") : ""}` }), rm));
      if (isObj(e)) box.append(summonField(m, st, e));
    }
    if (unused.length) box.append(select([["", "+ Choose an ending step"], ...unused], "", (id) => {
      if (!id) return;
      (st.endings ||= {})[id] = {};
      changedStart(st);
    }, "Add effects for an ending beat"));
    return h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "If the story ends on a beat" }), box,
      h("p", { class: "qm-help", text: "Added to the effects above when the story ends on that end beat (Extend a mod adds \"original\": their own scene)." }));
  }
  function summonField(m, st, owner, onChange) {
    const beforeStory = owner === st && QC.storiesOf(st).length > 0;
    const summary = h("summary", { "data-section": "Summon" });
    const details = more(owner, summary, QC.summonList(owner.summon).length > 0);
    details.classList.add("qm-summon");
    const body = h("div", { class: "qm-flags" });
    details.append(summary, body);
    function draw() {
      const entries = QC.summonList(owner.summon);
      const labelOf = (id) => pickerKind(Store.npc(id) || {})?.name || Store.npc(id)?.name;
      const refresh = () => {
        summary.textContent = entries.length ? QC.summonWords(m, owner.summon, (id) => labelOf(id) || "Creature") : "Summon a creature…";
        for (const button of body.querySelectorAll("[data-summon-base]")) {
          const id = button.dataset.summonBase;
          button.textContent = labelOf(id) || "Creature";
        }
      };
      refresh();
      if (entries.some((x) => x?.base && !Store.npc(x.base))) {
        const loaded = owner.summon;
        Store.loadCastNpcs([], entries.map((x) => ({ id: x?.base }))).then(() => {
          if (loaded === owner.summon && details.isConnected) refresh();
        });
      }
      U().clear(body);
      const write = (next) => {
        if (!next.length) delete owner.summon;
        else owner.summon = Array.isArray(owner.summon) || next.length > 1 ? next : next[0];
        if (!QC.isStageOnlyEvent(st)) delete st.parallelStages;
        onChange?.();
        changed(false);
        draw();
      };
      entries.forEach((item, index) => {
        const update = (key, value, fallback) => {
          const next = { ...item };
          if (value === fallback) delete next[key]; else next[key] = value;
          write(entries.map((old, i) => i === index ? next : old));
        };
        const anchors = [["player", "The player"], ...Object.keys(m.npcs).filter((k) => k !== "player").map((k) => [k, QC.npcName(m, k)]),
          ...entries.slice(0, index).filter((x) => x?.as).map((x) => [x.as, labelOf(x.base) || x.as])];
        if (item?.at && !anchors.some(([key]) => key === item.at)) anchors.push([item.at, item.at]);
        const role = h("input", { value: item?.as || "", "aria-label": "Summoned actor's cast role" });
        const feedback = h("span", { class: "qm-help bad", role: "status", hidden: true });
        role.oninput = () => {
          role.removeAttribute("aria-invalid");
          feedback.hidden = true;
        };
        role.onchange = () => {
          const issue = QC.summonRoleIssue(role.value, entries.some((x, i) => i !== index && x?.as === role.value));
          if (issue) {
            role.setAttribute("aria-invalid", "true");
            feedback.textContent = issue;
            feedback.hidden = false;
            return;
          }
          write(entries.map((x, i) => i === index ? { ...x, as: role.value } : x?.at === item?.as ? { ...x, at: role.value } : x));
        };
        body.append(h("div", { class: "qm-row" },
          h("button", { class: "link", "data-summon-base": item?.base || null, text: labelOf(item?.base) || (item?.base ? "Creature" : "Choose creature…"), onclick: async () => {
            const npc = await pickCharacter(new Set(), "Choose a creature", true);
            if (npc) update("base", npc.id);
          } }),
          h("button", { class: "x", text: "×", "aria-label": "Remove summon", onclick: () => write(entries.filter((_, i) => i !== index)) })),
          field("Appears near", select(anchors, item?.at || "player", (v) => update("at", v, "player"), "Appears near")),
          field("Cast role", role), feedback,
          field("Summon effect", select([["conjure", "On"], ["none", "Off"]], item?.fx || "conjure", (v) => update("fx", v, "conjure"), "Summon effect")),
          field(beforeStory ? "After this story" : "Dismiss the creature",
            select(beforeStory ? [["end", "Leaves"], ["never", "Stays"]]
              : [["end", "After a later story uses it or on reload"], ["never", "Never"]],
            item?.dismiss || "end", (v) => update("dismiss", v, "end"), "Summoned creature dismissal")));
      });
      if (entries.length < 4) body.append(h("button", { class: "add", text: "+ Choose a creature", onclick: async () => {
        const npc = await pickCharacter(new Set(), "Choose a creature", true);
        if (!npc) return;
        const roles = QC.storiesOf(st).flatMap((id) => Object.entries(CheckCore.effective(scripts(), scripts()[id])?.cast || {}));
        const taken = (key) => key === "player" || entries.some((x) => x?.as === key);
        const matching = roles.find(([key, actor]) => !taken(key) && actor?.id?.toLowerCase() === npc.id.toLowerCase());
        const as = matching?.[0] || slug(pickerKind(npc)?.name || npc.name, taken, "creature");
        write([...entries, { base: npc.id, as }]);
      } }));
    }
    draw();
    return details;
  }
  /** the form the actor must be in for the start: any, human, or a creature form ("Only as a werewolf") */
  function formCond(m, st) {
    const n = m.npcs[st.npc];
    if (!n || QC.isCreature(n) || QC.isGroup(n)) return null;
    const opts = [["", "In any form"], ["human", "Only in human form"]].concat(Object.keys(QC.FORM_RACES).map((t) => [t, `Only as a ${QC.formWords(t).toLowerCase()}`]));
    if (st.when.form && !opts.some(([v]) => v === st.when.form)) opts.push([st.when.form, `Only as ${st.when.form}`]);
    const s = select(opts, st.when.form || "", (v) => { if (v) st.when.form = v; else delete st.when.form; fitStart(m, st); changed(true); }, "Form");
    return field(`${QC.npcName(m, st.npc)}'s form`, s, "A Transform effect (Then ... turns into) changes it.");
  }
  /** Then <actor> turns into <form> (and back after the story); Then <actor> turns back */
  function transformEnd(m, st) {
    const e = st.onEnd, t = isObj(e.transform) ? e.transform : null;
    const people = Object.entries(m.npcs).filter(([, n]) => !QC.isCreature(n) && !QC.isGroup(n));
    if (!people.length) return null;
    const opts = [["", "Nobody turns"]];
    for (const [k, n] of people) for (const f of Object.keys(QC.FORM_RACES)) opts.push([`${k}>${f}`, `Then ${n.name || k} turns into a ${QC.formWords(f).toLowerCase()}`]);
    const cur = t ? `${t.npc}>${t.into}` : "";
    if (t && !opts.some(([v]) => v === cur)) opts.push([cur, `Then ${QC.npcName(m, t.npc)} turns into ${t.into}`]);
    const pick = select(opts, cur, (v) => {
      if (!v) delete e.transform;
      else { const [k, f] = v.split(">"); e.transform = Object.assign({}, t || { back: true }, { npc: k, into: f }); }
      changedStart(st);
    }, "Transform");
    const back = h("input", { type: "checkbox", checked: !!(t && t.back), disabled: !t });
    back.onchange = () => { if (back.checked) t.back = true; else delete t.back; changed(true); };
    const backOpts = [["", "Nobody turns back"]].concat(people.map(([k, n]) => [k, `Then ${n.name || k} turns back`]));
    const turnBack = select(backOpts, typeof e.turnBack === "string" ? e.turnBack : "", (v) => { if (v) e.turnBack = v; else delete e.turnBack; changedStart(st); }, "Turn back");
    const out = [field("Transform", pick), h("label", { class: "qm-check" }, back, " Turn back after the story (their next story)"), field("Turn back", turnBack)];
    if (t) {
      const rq = isObj(t.requires) ? t.requires : {};
      const setRq = (part) => (v) => { const r = Object.assign({}, rq); if (v) r[part] = v; else delete r[part]; if (Object.keys(r).length) t.requires = r; else delete t.requires; changed(true); };
      const pr = isObj(rq.property) ? rq.property : null;
      const prIn = ["quest", "script", "name"].map((f) => { const i = h("input", { value: pr ? pr[f] || "" : "", placeholder: { quest: "Skyrim.esm|04B2D9", script: "CompanionsHousekeepingScript", name: "FarkasHasBeastBlood" }[f], "aria-label": "Property " + f }); return i; });
      const prVal = select([["true", "is true"], ["false", "is false"]], pr && pr.value === false ? "false" : "true", () => savePr(), "Value");
      function savePr() { const [q, sc, nm] = prIn.map((i) => i.value.trim()); setRq("property")(q || sc || nm ? { quest: q, script: sc, name: nm, value: prVal.value === "true" } : null); }
      prIn.forEach((i) => { i.onchange = savePr; });
      out.push(h("details", { class: "qm-more", open: !!t.requires }, h("summary", { text: "Only if (the base game or another mod)" }),
        h("p", { class: "qm-help", text: `${QC.npcName(m, t.npc)} doesn't turn while in another quest's scene. Also only if:` }),
        h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "A quest's stage" }), formRows(rq.quests, "+ A quest's stage", setRq("quests"))),
        h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "A global" }), formRows(rq.globals, "+ A global", setRq("globals"))),
        h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "A script's property (quest, script, property)" }), h("div", { class: "qm-row" }, ...prIn, prVal))));
    }
    return h("div", { class: "qm-transform" }, ...out);
  }
  /** the stories a start plays: one, or a list (the first that can play, or the player picks from a menu) */
  // ---- event starts and the place (when.where) ----
  /** "When": the player arrives somewhere, wakes up, or the clock reaches an hour */
  function eventPicker(st) {
    const ev = select([["arrive", "The player arrives at a place"], ["wake", "The player wakes up"], ["hour", "The clock reaches"], ["script", "Papyrus fires a quest event"]], st.on, (v) => {
      st.on = v;
      if (v === "hour") st.at = Number.isInteger(st.at) ? st.at : 20; else delete st.at;
      if (v === "script") st.event ||= st.id; else delete st.event;
      changed(true);
    }, "When");
    const at = st.on === "hour" ? select(HOURS.map((x) => [String(x), hourWord(x)]), String(Number.isInteger(st.at) ? st.at : 20), (v) => { st.at = +v; changed(true); }, "Hour") : null;
    if (st.on === "script") {
      const name = text(st.event, (v) => { st.event = v; changed(false); }, { aria: "Event name", max: 32 });
      return field("When", h("div", { class: "qm-row" }, ev, name), "Call OStimVN.FireQuestEvent with the pack folder and event name.");
    }
    const help = st.on === "arrive" ? "Each time the player comes to a new place (a town, an inn, a house). Pick which places under Where."
      : st.on === "wake" ? "After the player sleeps in a bed." : "Once a day, when the game's clock passes this hour (waiting and sleeping count).";
    return field("When", h("div", { class: "qm-row" }, ev, at), help + " It needs no click: it starts a few seconds later, if nothing else is going on.");
  }
  const where = (st) => (isObj(st.when.where) ? st.when.where : null);
  /** writes when.where, dropping it when empty */
  function setWhere(st, k, v) {
    const w = Object.assign({}, where(st) || {});
    if (v == null || (Array.isArray(v) && !v.length)) delete w[k]; else w[k] = v;
    if (Object.keys(w).length) st.when.where = w; else delete st.when.where;
    changed(true);
  }
  function pickPlace(meeting = false) {
    return new Promise((resolve) => {
      const input = h("input", { placeholder: "e.g. Bee and Barb", "aria-label": "Location name or ID" });
      const status = h("p", { class: "dim", "aria-live": "polite", text: "Search the active load order by name or location ID." });
      const results = h("div", { class: "qm-found" });
      let picked = "", timer = 0, request = 0;
      const d = U().dialog("Choose a named location", h("div", { class: "md-col" }, input, status, results),
        [h("span", { class: "grow" }), h("button", { text: "Cancel", onclick: () => d.close() })],
        () => { clearTimeout(timer); request++; resolve(picked); });
      input.oninput = () => {
        const token = ++request, query = input.value.trim();
        clearTimeout(timer); U().clear(results);
        status.textContent = query ? "Searching…" : "Search the active load order by name or location ID.";
        if (!query) return;
        timer = setTimeout(async () => {
          try {
            const places = await Store.findPlaces(query);
            if (token !== request) return;
            status.textContent = places.length ? "Pick the location the player should be in."
              : "No matching Location record. Search for the larger named location, such as Winterhold College for its courtyard."
                + (meeting ? " Then choose Outdoors in the meeting setup." : "");
            for (const p of places) results.append(h("button", { class: "qm-pick", onclick: () => { picked = p.id; d.close(); } },
              h("b", { text: Store.placeName(p.id) }), h("span", { class: "dim", text: " · " + (p.plugin || p.id.split("|")[0]) })));
          } catch (e) { if (token === request) status.textContent = e.message; }
        }, 250);
      };
      input.focus();
    });
  }

  function whereCond(m, st) {
    const w = where(st) || {}, places = Array.isArray(w.places) ? w.places : [];
    const chips = h("div", { class: "qm-row qm-chips" }, places.map((p, i) => {
      const label = h("span", { text: QC.CHAR.test(Store.placeName(p)) ? "Named location" : Store.placeName(p) });
      const remove = h("button", { class: "x", text: "×", "aria-label": "Remove " + label.textContent,
        onclick: () => setWhere(st, "places", places.filter((_, j) => j !== i)) });
      Store.resolvePlaceName(p).then((name) => { if (!QC.CHAR.test(name)) { label.textContent = name; remove.setAttribute("aria-label", "Remove " + name); } refreshConditions(); });
      return h("span", { class: "qm-chip" }, label, remove);
    }));
    const addPlace = select([["", places.length ? "Or a kind of place" : "Anywhere"]].concat(Object.keys(QC.PLACES).filter((p) => !places.includes(p)).map((p) => [p, QC.placeWords(p)])), "",
      (v) => { if (v) setWhere(st, "places", places.concat([v])); }, "Place");
    const named = h("button", { text: "Choose a named location…", onclick: async () => {
      const id = await pickPlace();
      if (id && !places.some((p) => String(p).toLowerCase() === id.toLowerCase())) setWhere(st, "places", places.concat(id));
    } });
    const tri = (k, label, yes, no) => select([["", label + ": either"], ["true", yes], ["false", no]], w[k] == null ? "" : String(w[k]), (v) => setWhere(st, k, v === "" ? null : v === "true"), label);
    const who = st.npc ? QC.npcName(m, st.npc) : "";
    const near = st.npc ? select([["", `${who} can be anywhere`], ["500", `${who} is in the same room`], ["1500", `${who} is close by`], ["4000", `${who} is in sight`]],
      w.near == null ? "" : String(w.near), (v) => setWhere(st, "near", v ? +v : null), "Distance") : null;
    if (near && w.near != null && ![500, 1500, 4000].includes(w.near)) near.append(new Option(`${who} is within ${w.near} units`, String(w.near))), near.value = String(w.near);
    const weather = select([["", "Any weather"]].concat(Object.keys(QC.WEATHERS).map((k) => [k, QC.WEATHERS[k][1].replace(/^./, (c) => c.toUpperCase())])), w.weather || "", (v) => setWhere(st, "weather", v || null), "Weather");
    return h("div", { class: "qm-field qm-where" }, h("span", { class: "qm-lbl", text: "Where" }), chips,
      h("div", { class: "qm-row" }, addPlace, named), near,
      w.near != null ? h("span", { class: "qm-help", text: "This checks where the actor already is. Their schedule stays the same." }) : null,
      more(st, "More place conditions", ["indoors", "sneaking", "riding", "fighting", "weather"].some((k) => w[k] != null),
        h("div", { class: "qm-row" }, tri("indoors", "Inside or out", "Indoors", "Outdoors"), weather),
        h("div", { class: "qm-row" }, tri("sneaking", "Sneaking", "While sneaking", "Not while sneaking"), tri("riding", "Horse", "On a horse", "Not on a horse")),
        tri("fighting", "Fighting", "In a fight", "Not in a fight")));
  }
  function storyPicker(m, st) {
    const list = QC.storiesOf(st), create = ":create";
    const stories = mainStories().map((s) => [s.id, s.title]);
    const none = QC.isPrompt(st) || QC.isEvent(st) ? "No story (only the end applies)" : "No story (the reply is all)";
    const write = (ids) => {
      delete st.story; delete st.stories;
      if (ids.length === 1) { st.story = ids[0]; delete st.pick; } else if (ids.length > 1) st.stories = ids; else delete st.pick;
      for (const id of ids) if (!list.includes(id)) useFromQuest(id);
      changedStart(st);
    };
    const row = (id, i, adding = false) => {
      const opts = [["", adding ? "Choose or create a story" : none], [create, "Create a story"],
        ...stories.filter(([key]) => key === id || !list.includes(key))];
      const s = select(opts, id, (v) => {
        if (adding && !v) return;
        const ids = list.slice(), chosen = v === create ? BuildMode.newStory("quest") : v;
        if (chosen) ids[i] = chosen;
        else if (!v) ids.splice(i, 1);
        else return;
        write(ids.filter(Boolean));
      }, "Story");
      return h("div", { class: "qm-row" }, adding || list.length > 1 ? h("span", { class: "dim", text: `${i + 1}.` }) : null, s);
    };
    const choices = h("div", { class: "md-col" }, (list.length ? list : [""]).map((id, i) => row(id, i)));
    if (list.length) choices.append(h("button", { class: "add", text: "+ Another story",
      title: "Several stories: the first that can play, or the player picks", onclick: (event) => {
        const next = row("", list.length, true);
        event.currentTarget.replaceWith(next);
        next.querySelector("select").focus();
      } }));
    let pick = null;
    if (list.length > 1) {
      pick = h("div", { class: "qm-seg", role: "radiogroup", "aria-label": "Which story plays" });
      for (const [v, t] of [["first", "The first that can play"], ["menu", "Let the player choose"]]) {
        const on = QC.pickOf(st) === v;
        const b = h("button", { class: on ? "on" : "", role: "radio", "aria-checked": String(on), text: t });
        b.onclick = () => { if (v === "menu") st.pick = "menu"; else delete st.pick; changed(true); };
        pick.append(b);
      }
    }
    const help = list.length > 1 ? (QC.pickOf(st) === "menu" ? "A menu lists the stories that can play now (their titles); the player picks one." : "Tried in order: the first that can play now plays, so the last one is the fallback.")
      : scripts()[list[0]]?.watch ? "The player watches the other actors in this story."
        : list.length && storyGroups(st).length > 1 ? "The story version that fits the actors plays." : null;
    return field("Then the story", h("div", { class: "md-col" }, choices, pick), help);
  }

  function topicPriorityField(st) {
    const input = h("input", { type: "number", min: 0, max: 100, step: "any", value: st.topicPriority ?? "", placeholder: "Automatic" });
    input.oninput = () => {
      if (!input.validity.valid) return;
      if (input.value === "") delete st.topicPriority; else st.topicPriority = input.valueAsNumber;
      changed(false);
    };
    input.onblur = () => { if (!input.validity.valid) input.value = st.topicPriority ?? ""; };
    return field("Dialogue priority", input, "Higher appears first. Leave blank for automatic.");
  }

  // ---------------------------------------------------------------- cooldown and affection
  /** Again: any time, only once, once a day, after N hours or days (start.cooldown: "once" | hours) */
  function againField(st) {
    const c = QC.cooldownOf(st);
    const kind = !c ? "" : c.once ? "once" : c.hours === 24 ? "day" : c.hours % 24 === 0 ? "days" : "hours";
    const num = h("input", { type: "number", class: "num", min: 1, value: !c || c.once ? 2 : kind === "days" ? c.hours / 24 : kind === "hours" ? c.hours : 2, "aria-label": "How many" });
    const pick = select([["", "Any time"], ["once", "Only once"], ["day", "Once a day"], ["hours", "After some hours"], ["days", "After some days"]], kind, () => save(), "Again");
    num.hidden = !(kind === "hours" || kind === "days");
    function save() {
      const n = Math.max(1, parseInt(num.value, 10) || 1), v = pick.value;
      if (!v) delete st.cooldown; else st.cooldown = v === "once" ? "once" : v === "day" ? 24 : v === "days" ? n * 24 : n;
      changed(true);
    }
    num.onchange = save;
    return field("Again", h("div", { class: "qm-row" }, pick, num), "After the story reaches its end. Until then the start doesn't show.");
  }
  /** Only if <actor>'s affection is at least / below N (when.affection, on the start's actor) */
  function affectionCond(m, st) {
    const w = st.when, n = m.npcs[st.npc];
    if (!n) return null;
    const cur = w.affection == null ? null : QC.parseCmp(Array.isArray(w.affection) ? w.affection[0] : w.affection);
    const cb = h("input", { type: "checkbox", checked: !!cur });
    const op = select([[">=", "at least"], ["<", "below"]], cur && cur.op === "<" ? "<" : ">=", () => save(), "Comparison");
    const num = h("input", { type: "number", class: "num", min: 0, max: QC.AFFECTION_MAX, value: cur ? cur.value : "", "aria-label": "Affection" });
    const threshold = h("div", { class: "qm-row", hidden: !cb.checked }, op, num);
    function save() {
      if (cb.checked && num.value !== "") w.affection = op.value + Math.max(0, Math.min(QC.AFFECTION_MAX, parseInt(num.value, 10)));
      else delete w.affection;
      changed(false);
      refreshConditions();
    }
    cb.onchange = () => { threshold.hidden = !cb.checked; if (cb.checked) num.focus(); else { num.value = ""; save(); } };
    num.onchange = () => {
      if (num.value === "") { cb.checked = false; threshold.hidden = true; }
      save();
    };
    return h("div", { class: "qm-field" }, h("label", { class: "qm-check" }, cb, ` Only if ${QC.npcName(m, st.npc)}'s affection is`), threshold);
  }
  /** after the story: an actor's affection goes up, down, or is set (onEnd.affection) */
  function affectionEnd(m, st) {
    const e = st.onEnd, box = h("div", { class: "qm-flags" });
    const entries = Object.entries(isObj(e.affection) ? e.affection : {});
    const write = (rows) => { const o = {}; for (const [k, v] of rows) if (k) o[k] = v; if (Object.keys(o).length) e.affection = o; else delete e.affection; changedStart(st); };
    entries.forEach(([k, v], i) => {
      const mm = /^([+-])(\d+)$/.exec(String(v));
      const who = select(Object.keys(m.npcs).map((x) => [x, QC.npcName(m, x)]), k, () => save(), "Actor");
      const op = select([["+", "goes up by"], ["-", "goes down by"], ["=", "is set to"]], mm ? mm[1] : "=", () => save(), "Change");
      const num = h("input", { type: "number", class: "num", min: 0, max: QC.AFFECTION_MAX, value: mm ? mm[2] : v, "aria-label": "Amount" });
      function save() { const rows = entries.slice(), n = Math.max(0, Math.min(QC.AFFECTION_MAX, Math.abs(parseInt(num.value, 10) || 0))); rows[i] = [who.value, op.value === "=" ? n : op.value + n]; write(rows); }
      num.onchange = save;
      const rm = h("button", { class: "x", text: "×", "aria-label": "Remove" });
      rm.onclick = () => { const rows = entries.slice(); rows.splice(i, 1); write(rows); };
      box.append(h("div", { class: "qm-row" }, who, h("span", { class: "dim", text: "'s affection" }), op, num, rm));
    });
    box.append(h("button", { class: "add", text: "+ Affection", title: "The player sees a notice: \"Lydia liked that.\"", onclick: () => {
      const k = st.npc && !entries.some(([x]) => x === st.npc) ? st.npc : Object.keys(m.npcs).find((x) => !entries.some(([y]) => y === x));
      if (k) write(entries.concat([[k, "+1"]]));
    } }));
    return h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "Affection" }), box);
  }
  /** an actor's affection in the game: the vanilla relationship rank it raises (other mods see it), notices */
  function affectionDialog(k) {
    const m = Store.quests(true), n = m.npcs[k];
    if (!n) return;
    const a = isObj(n.affection) ? n.affection : {}, ranks = isObj(a.ranks) ? a.ranks : {};
    const DEF = { friend: 3, confidant: 6, ally: 0, lover: 10 };
    const on = h("input", { type: "checkbox", checked: Object.keys(ranks).length > 0 });
    const rows = Object.keys(QC.RELATIONSHIP_RANKS).map((r) => {
      const cb = h("input", { type: "checkbox", checked: ranks[r] != null || (!Object.keys(ranks).length && DEF[r] > 0) });
      const num = h("input", { type: "number", class: "num", min: 1, max: QC.AFFECTION_MAX, value: ranks[r] != null ? ranks[r] : DEF[r] || 8, "aria-label": r });
      return { r, cb, num, el: h("label", { class: "qm-check" }, cb, ` ${r[0].toUpperCase() + r.slice(1)} at `, num) };
    });
    const showRows = () => { for (const x of rows) x.el.hidden = !on.checked; };
    on.onchange = showRows; showRows();
    const lower = h("input", { type: "checkbox", checked: !!a.lower });
    const quiet = h("input", { type: "checkbox", checked: !!a.quiet });
    const ok = h("button", { class: "primary", text: "Save" });
    const d = U().dialog(`${n.name || k}'s affection`, h("div", { class: "md-col" },
      h("p", { class: "dim", text: "Stories raise or lower it at their end (0 to 100). A start can need it: \"affection at least 3\"." }),
      h("label", { class: "qm-check" }, on, " Also set the game's relationship rank (other mods see it)"),
      ...rows.map((x) => x.el),
      h("label", { class: "qm-check" }, lower, " Lower it again when affection drops"),
      h("p", { class: "qm-help", text: "Off: the rank only goes up, never below what the game or another mod set." }),
      h("label", { class: "qm-check" }, quiet, " No notices (\"Lydia liked that.\")")),
      [h("span", { class: "grow" }), ok, h("button", { text: "Cancel", onclick: () => d.close() })]);
    ok.onclick = () => {
      const out = {};
      if (on.checked) { const rk = {}; for (const x of rows) if (x.cb.checked) rk[x.r] = Math.max(1, Math.min(QC.AFFECTION_MAX, parseInt(x.num.value, 10) || 1)); if (Object.keys(rk).length) out.ranks = rk; }
      if (lower.checked) out.lower = true;
      if (quiet.checked) out.quiet = true;
      if (Object.keys(out).length) n.affection = out; else delete n.affection;
      d.close(); changed(true);
    };
  }

  function startCard(m, qk, q, st) {
    const card = h("section", { class: "qm-card qm-start" + (st.id === sel.start ? " sel" : ""), id: "qm-start-" + st.id });
    const idIn = h("input", { value: st.id, class: "qm-id", "aria-label": "Start key", title: "The start's key (it names the dialogue records; the plugin keeps their form ids when it changes)" });
    idIn.onchange = () => {
      const v = idIn.value.trim();
      if (!QC.KEY.test(v) || q.starts.some((x) => x !== st && x.id === v)) { idIn.value = st.id; idIn.classList.add("invalid"); return; }
      for (const start of q.starts) if (start.meeting?.after === st.id) start.meeting.after = v;
      st.id = v; sel.start = v; changed(true);
    };
    const rm = h("button", { class: "x", text: "Remove start" });
    rm.onclick = async () => {
      if (!(await U().ask(rm, { text: "Remove this start?", yes: "Remove", danger: true }))) return;
      if (st.meeting) {
        const plan = q.starts.find((s) => s.id === st.meeting.after);
        for (const [key] of QC.meetingBounds(st)) {
          if (plan?.onEnd.globals && st.fids?.[key]) delete plan.onEnd.globals[`${m.plugin}|${st.fids[key]}`];
        }
        if (plan?.onEnd.globals && !Object.keys(plan.onEnd.globals).length) delete plan.onEnd.globals;
      }
      q.starts.splice(q.starts.indexOf(st), 1); changed(true);
    };
    const interact = QC.isPrompt(st), kind = QC.kindOf(st), creature = QC.isCreature(m.npcs[st.npc]) || QC.pairingsFor(m.npcs[st.npc], st) === QC.CREATURE_PAIRINGS;
    const preview = h("button", { text: "Try it in Play", title: interact ? "Play mode's quest preview: use the spell or the prompt on the actor and play the story" : "Play mode's quest preview: talk to the actor and play the story" });
    preview.onclick = () => { Store.setMode("play"); if (window.PlayQuest) PlayQuest.open(qk, st.id); };
    const follower = h("input", { type: "checkbox", checked: !!st.when.follower, "aria-label": "The actor follows the player" });
    follower.onchange = () => { if (follower.checked) st.when.follower = true; else delete st.when.follower; changed(true); };
    const e = st.onEnd;
    const thenStage = select([["", "Stays at its stage"]].concat(QC.stagesOf(q).map((s) => [String(s.stage), `Moves to stage ${s.stage}` + (s.complete ? " · completes quest" : "")])),
      e.stage == null ? "" : String(e.stage), (v) => { if (v) e.stage = +v; else delete e.stage; changedStart(st); }, "After the story: stage");
    const complete = h("input", { type: "checkbox", checked: !!e.complete, "aria-label": "Complete the quest" });
    complete.onchange = () => { if (complete.checked) e.complete = true; else delete e.complete; changedStart(st); };
    const setObj = (owner, key) => (v) => { if (v) owner[key] = v; else delete owner[key]; changedStart(st); };

    // Talk to (a dialogue line), Cast a spell (a power the player casts at the actor) or Interact (a prompt on the
    // actor); a creature has no dialogue menu
    const how = h("div", { class: "qm-seg qm-how", role: "radiogroup", "aria-label": "How the player starts it" });
    const otherKinds = h("div", { class: "qm-seg" });
    for (const [v, t] of [["talk", "Talk to"], ["spell", "Cast a spell"], ["interact", "Interact"], ["event", "On its own"]]) {
      const on = v === kind;
      const b = h("button", { class: on ? "on" : "", role: "radio", "aria-checked": String(on), text: t });
      if (v === "talk" && creature) { b.disabled = true; b.title = "Creatures have no dialogue menu in Skyrim (nor does someone in beast form): use Cast a spell"; }
      if (v === "interact") b.title = "A prompt on the actor in place of Talk. Other mods that add prompts (petting mods, say) can clash with it: Cast a spell can't";
      if (v === "event") b.title = "No click: it starts when the player arrives somewhere, wakes up, or at an hour";
      b.onclick = () => { if (on) return; if (v === "interact") toInteract(st); else if (v === "spell") toSpell(st); else if (v === "event") toEvent(st); else toTalk(st); changedStart(st); };
      (on || v === "talk" || v === "spell" && creature ? how : otherKinds).append(b);
    }
    how.append(more(st, "More start types", false, otherKinds));
    const who = QC.npcName(m, st.npc) || "the actor";
    const words = kind === "event"
      ? [eventPicker(st)]
      : kind === "interact"
      ? [field("The prompt says", text(st.interact, (v) => { st.interact = v; changed(false); }, { placeholder: "Pet", aria: "The prompt's word", max: 40 }),
        `The player looks at ${who} and the activate prompt shows this word instead of Talk. Pressing it plays the story.`)]
      : kind === "spell"
        ? [field("The spell is called", text(st.spell, (v) => { st.spell = v; changed(false); }, { placeholder: "Pet", aria: "The spell's name", max: 40 }),
          `The player has this power while the quest runs (Magic, Powers) and casts it at ${who}. It works only when the conditions below pass.`)]
        : [field("The player says", text(st.say, (v) => { st.say = v; changed(false); }, { placeholder: "A short line for the dialogue menu", max: 200 })),
          field("They reply", text(st.reply, (v) => { st.reply = v; changed(false); }, { area: true, placeholder: "What the actor answers", max: 1000 }))];
    const follow = h("input", { type: "checkbox", checked: st.follow === true });
    follow.onchange = () => { st.follow = follow.checked; changedStart(st); };
    const followOption = kind === "talk" && QC.storiesOf(st).length
      ? h("div", { hidden: !!st.summon }, h("label", { class: "qm-check" }, follow, " Offer Follow me before the story"))
      : null;
    const moreOptions = !!st.refuse || (kind === "talk" && (st.topicPriority != null || (!st.summon && st.follow === true)));
    const w = st.when;
    const moreConditions = !!(w.form || (w.pairing && w.pairing !== "any") || w.affection != null
      || [w.flags, w.quests, w.globals, w.factions].some((o) => Object.keys(o || {}).length));
    const groups = storyGroups(st);
    const conditions = more(st, h("summary", { "data-section": "Conditions", text: "Conditions" }),
      !!w.follower || !!w.hour || moreConditions || !!w.where && Object.keys(w.where).length > 0 ||
      groups.some(([id, s]) => U().requirementWords(CheckCore.effective(scripts(), s), id).length));
    conditions.classList.add("qm-conditions");
    updateConditionSummary(conditions.querySelector("summary"), m, st);
    const destinationCompletes = QC.stageOf(q, e.stage)?.complete;
    const afterwards = [e.stage != null && !destinationCompletes && `Stage ${e.stage}`,
      e.complete && !destinationCompletes && "completes quest", QC.cooldownOf(st) && QC.cooldownWords(st)].filter(Boolean);
    const extraEffects = Object.keys(e).filter((key) => !["stage", "complete"].includes(key));
    const effectNames = { flags: "Flags", quests: "Other quest stages", globals: "Globals", affection: "Affection",
      transform: "Change form", turnBack: "Turn back", summon: "Summon an actor" };
    if (isObj(st.endings) && Object.keys(st.endings).length) extraEffects.push("Ending overrides");
    if (extraEffects.length) afterwards.push(...extraEffects.map((key) => effectNames[key] || key));
    card.append(
      h("div", { class: "qm-cardhead" }, h("h3", {}, how, " ", actorSelect(st.npc || "", (v) => { if (v) st.npc = v; else delete st.npc; fitStart(m, st); changed(true); }, kind === "event" ? "Nobody (the player alone)" : "")), h("span", { class: "grow" }), showKeys ? idIn : null, preview, rm),
      // Element.append writes a null as the text "null"
      ...(creature && kind !== "event" ? [h("p", { class: "qm-help qm-why", text: `${QC.isCreature(m.npcs[st.npc]) ? QC.actorLabel(m, st.npc) + " is a creature" : who + " is in a creature form here"}. Creatures can't talk in Skyrim (and someone in beast form can't either), so this start is a spell the player casts at them, or a prompt on them.` })] : []),
      h("div", { class: "qm-grid" },
        ...words,
        h("div", { class: "qm-start-actions" },
          storyPicker(m, st),
          st.npc ? h("label", { class: "qm-check" }, follower, ` ${who} follows the player`) : null,
          summonField(m, st, st, () => { if (followOption) followOption.hidden = !!st.summon; })),
        kind === "talk" || (QC.storiesOf(st).length && kind !== "event") ? more(st,
          h("summary", { "data-section": "Start options", text: "Start options" + [
            st.topicPriority != null && "priority " + st.topicPriority, !st.summon && st.follow === true && "offers Follow me", st.refuse && "refusal reply"
          ].filter(Boolean).map((t) => " · " + t).join("") }), moreOptions,
          kind === "talk" ? topicPriorityField(st) : null,
          followOption,
          QC.storiesOf(st).length ? field(interact ? "If no story can play now, a notice says" : "If no story can play now, they say", text(st.refuse, (v) => { if (v) st.refuse = v; else delete st.refuse; changed(false); }, { placeholder: "Not now." })) : null) : null),
      conditions,
      h("div", { class: "qm-col" },
          field("This quest after the start", thenStage),
          more(st, h("summary", { "data-section": "Afterwards", text: "Afterwards" + (afterwards.length ? " · " + afterwards.join(", ") : "") }),
            !!e.summon || !!QC.cooldownOf(st) || !!e.complete && !destinationCompletes,
            !destinationCompletes ? h("label", { class: "qm-check" }, complete, " Complete the quest") : null,
            againField(st),
            summonField(m, st, e),
            h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "Flags" }), flagRows(e.flags, "end", setObj(e, "flags"))),
            affectionEnd(m, st),
            otherQuestsCond(m, qk, ownQuests(m, e.quests, true), "end", (v) => { const o = Object.assign({}, ownQuests(m, e.quests, false), v || {}); setObj(e, "quests")(Object.keys(o).length ? o : null); }),
            h("details", { class: "qm-more", open: !!e.globals || Object.keys(ownQuests(m, e.quests, false)).length > 0 }, h("summary", { text: "Set a global or a quest of the base game or another mod" }),
              formRows(e.globals, "+ Set a global", setObj(e, "globals"), { set: true, def: "1", placeholder: "1, +1, days+3" }),
              h("p", { class: "qm-help", text: "A number sets it, +1 / -1 adds, days+3 is the days passed plus 3 (a cooldown the other mod reads)." }),
              formRows(ownQuests(m, e.quests, false), "+ Set another mod's quest stage", (v) => { const o = Object.assign({}, ownQuests(m, e.quests, true), v || {}); setObj(e, "quests")(Object.keys(o).length ? o : null); }, { set: true, def: "10", placeholder: "50" }),
              h("p", { class: "qm-help", text: "Their quest moves to that stage once the scene is over. If that stage plays their own scene, it plays then." })),
            endingsField(m, st),
            more(e, "More · Change the actor’s form", !!e.transform || e.turnBack != null, transformEnd(m, st))),
          QC.storiesOf(st).length ? h("p", { class: "qm-help", text: `A story that stops early (the scene ends first) changes nothing: ${kind === "event" ? "it can happen again" : `the ${interact ? "prompt" : "line"} shows again`}.` }) : null));
    conditions.append(h("div", { class: "qm-col qm-show-conditions" },
      h("h4", { text: kind === "event" ? "Run this start when" : kind === "spell" ? "Use this spell when" : interact ? "Show this prompt when" : "Show this line when" }),
      stageCond(m, qk, q, st), whereCond(m, st),
      kind === "event" && st.on === "hour" ? null : hourCond(st),
      more(st, "More · Game and mod conditions", false,
            formCond(m, st),
            pairingCond(m, st),
            affectionCond(m, st),
            h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "Flags" }), flagRows(st.when.flags, "when", setObj(st.when, "flags"))),
            otherQuestsCond(m, qk, Object.fromEntries(Object.entries(st.when.quests || {}).filter(([k]) => m.quests[k])), "when", (v) => { const ext = Object.fromEntries(Object.entries(st.when.quests || {}).filter(([k]) => !m.quests[k])); setObj(st.when, "quests")(Object.keys(Object.assign({}, ext, v || {})).length ? Object.assign({}, ext, v || {}) : null); }),
            h("details", { class: "qm-more", open: !!(st.when.globals || st.when.factions || Object.keys(st.when.quests || {}).some((k) => !m.quests[k])) }, h("summary", { text: "The base game or another mod" }),
              h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "A quest's stage (form id)" }), formRows(Object.fromEntries(Object.entries(st.when.quests || {}).filter(([k]) => !m.quests[k])), "+ A quest's stage", (v) => { const own = Object.fromEntries(Object.entries(st.when.quests || {}).filter(([k]) => m.quests[k])); const all = Object.assign({}, own, v || {}); setObj(st.when, "quests")(Object.keys(all).length ? all : null); })),
              h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: "A global" }), formRows(st.when.globals, "+ A global", setObj(st.when, "globals"))),
              h("div", { class: "qm-field" }, h("span", { class: "qm-lbl", text: `${who}'s rank in a faction (>=0: in it)` }), formRows(st.when.factions, "+ A faction", setObj(st.when, "factions"), { def: ">=0", placeholder: ">=0" }))))));
    if (groups.length) conditions.append(h("p", { class: "qm-help", text: "The start’s conditions and the chosen story’s conditions both have to pass. Story conditions apply wherever that story starts." }));
    for (const [id, s] of groups) {
      const main = s.versionOf && scripts()[s.versionOf];
      const e = CheckCore.effective(scripts(), s);
      const label = "Play " + storyTitle(s.versionOf || id) + (s.versionOf ? " · " + U().pairingName(s.pairing) : "") + " when";
      const other = storyStarts(id).filter((ref) => ref.quest !== qk || ref.start !== st.id);
      const shared = other.length ? h("p", { class: "qm-help", text: "Changes also affect " + other.map((r) => `“${r.label}”`).join(", ") + "." }) : null;
      const editor = main && s.requires == null ? h("p", { class: "qm-help", text: "Uses the main story’s conditions." })
        : BuildSettings.conditions(s, id, () => {
          editingStoryConditions = true;
          try { Store.changed(id); } finally { editingStoryConditions = false; }
          refreshConditions(); sideSoon();
        });
      const section = more(st, label, U().requirementWords(e, id).length > 0, shared, editor);
      section.dataset.storyConditions = id;
      conditions.append(section);
    }
    card.addEventListener("focusin", () => { sel.start = st.id; });
    return card;
  }
  function starts(m, qk, q) {
    const box = h("section", { class: "qm-starts" }, h("div", { class: "qm-cardhead" }, h("h3", { text: "Starts" }),
      h("span", { class: "qm-help", text: "A start is how a story begins: a line to pick when talking to an actor, a spell the player casts at them (Warm your hands at a flame atronach), a prompt on them (Interact), or on its own (when the player arrives somewhere, wakes up, or at an hour). A story plays, and the quest moves on." })));
    for (const st of q.starts) box.append(startCard(m, qk, q, st));
    const add = h("button", { class: "add", text: "+ Start" });
    add.onclick = async () => {
      const npc = Object.keys(m.npcs)[0] || (await pickActor());
      // a creature can't be talked to: its start is a prompt
      const creature = npc && QC.isCreature(m.npcs[npc]);
      const id = slug(creature ? "spell" : "talk", (x) => q.starts.some((s) => s.id === x), creature ? "spell" : "talk");
      const first = QC.firstStage(q);
      const st = { id, npc: npc || "" };
      if (creature) st.spell = "Approach"; else { st.say = ""; st.reply = ""; st.follow = false; }
      st.when = first != null ? { stage: first } : {}; st.onEnd = {};
      q.starts.push(st);
      sel.start = id; changed(true);
      const c = document.getElementById("qm-start-" + id); if (c) toCard(c);
    };
    box.append(add);
    return box;
  }

  // ---------------------------------------------------------------- the flow: one block per stage, its starts under it
  // A start is a row under the first stage it shows at; each later stage it shows at lists it as "Still open" (a chip).
  // A start with no stage condition goes under "Any stage", one whose condition no stage meets under "Never shows".
  // Each row reads left to right: the start, the story it plays, what changes after. The strip on top and the
  // "Stage 30" buttons in the rows jump to a stage's block. flowShut keeps the hidden blocks across re-renders.
  const flowShut = new Set(), flowChips = new Set();
  function flow(m, qk, q) {
    const stages = QC.stagesOf(q), first = QC.firstStage(q);
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
    const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
    const endsOf = (s) => [s.onEnd].concat(isObj(s.endings) ? Object.values(s.endings) : []).filter(isObj);
    const groups = stages.map((x) => ({ key: x.stage, stage: x, rows: [], open: [] }));
    const any = { key: "any", rows: [], open: [] }, stray = { key: "never", rows: [], open: [] };
    const gOf = (n) => groups.find((g) => g.key === n);
    for (const s of q.starts) {
      const cmps = s.when.stage == null ? [] : (Array.isArray(s.when.stage) ? s.when.stage : [s.when.stage]).map(QC.parseCmp);
      const at = cmps.length ? stages.filter((x) => cmps.every((c) => QC.compare(x.stage, c.op, c.value))) : [];
      if (!cmps.length) any.rows.push({ s, at: [] });
      else if (!at.length) stray.rows.push({ s, at: [] });
      else { gOf(at[0].stage).rows.push({ s, at }); for (const x of at.slice(1)) gOf(x.stage).open.push({ s, from: at[0].stage }); }
    }
    // the stages something in this mod moves the quest to (the first stage is where it starts)
    const led = new Set(first != null ? [first] : []);
    for (const q2 of Object.values(m.quests)) for (const s of (isObj(q2) && q2.starts) || []) for (const e of endsOf(s)) {
      if (q2 === q && e.stage != null) led.add(Number(e.stage));
      if (isObj(e.quests) && e.quests[qk] != null) led.add(Number(e.quests[qk]));
    }
    const card = h("section", { class: "qm-card qm-flowcard" });
    const flash = (el) => { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); };
    const open = (s) => () => { sel.start = s.id; const c = document.getElementById("qm-start-" + s.id); if (c) { toCard(c); c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 900); } };
    const jump = (key) => {
      const b = card.querySelector(`.qm-fblock[data-stage="${key}"]`); if (!b) return;
      if (b.classList.contains("shut")) b.querySelector(".qm-fhead").click();
      // below the sticky strip
      const main = root.querySelector(".qm-main"), strip = card.querySelector(".qm-fstrip");
      if (main) main.scrollTop += b.getBoundingClientRect().top - main.getBoundingClientRect().top - (strip ? strip.offsetHeight : 0) - 8;
      flash(b); b.querySelector(".qm-fhead").focus({ preventScroll: true });
    };
    const press = (el, fn) => {
      el.tabIndex = 0; el.setAttribute("role", "button"); el.addEventListener("click", fn);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } });
      return el;
    };
    const cell = (cls, a, b, title) => h("div", { class: "qm-fcell " + cls, title: title || null },
      h("div", { class: "a", text: a }), b ? h("div", { class: "b", text: b }) : null);

    const who = (s) => (s.npc ? QC.npcName(m, s.npc) : "");
    const what = (s) => QC.isEvent(s) ? cap(QC.eventWords(s).replace(/^the player /, ""))
      : QC.isInteract(s) ? `[${s.interact || "no word yet"}]`
        : QC.isSpell(s) ? `cast ${s.spell || "(no name yet)"}`
          : s.say ? `"${s.say}"` : "(no line yet)";
    const startName = (s) => QC.isEvent(s) ? what(s)
      : `${QC.kindOf(s) === "talk" ? "You" : who(s) || "Choose an actor"}: ${what(s)}`;
    const startCell = (s, at) => {
      const sub = QC.isEvent(s) ? (s.npc ? `${who(s)} near` : "on its own") : QC.isInteract(s) ? "a prompt on the actor"
        : QC.isSpell(s) ? "a spell at the actor" : s.reply ? `${who(s) || "Reply"}: "${s.reply}"` : "";
      const el = press(cell("start", startName(s), sub, U().readable(QC.describe(m, qk, s)) + "\n\nClick to edit."), open(s));
      if (spanOf(at)) el.append(h("div", { class: "qm-falso", text: spanOf(at) }));
      return el;
    };
    // the later stages a start also shows at: "stages 30 to 60" when they run on, else "also at stage 10, 40"
    const spanOf = (at) => {
      if (at.length < 2) return null;
      const i = stages.indexOf(at[0]), runs = at.every((x, k) => stages[i + k] === x);
      return runs ? `Shows at stages ${at[0].stage} to ${at[at.length - 1].stage}` : `Also at stage ${at.slice(1).map((x) => x.stage).join(", ")}`;
    };
    const storyCell = (s) => {
      const ss = QC.storiesOf(s);
      if (!ss.length) return cell("none", QC.isEvent(s) || QC.isSpell(s) || QC.isInteract(s) ? "No story" : "Reply only");
      const titleOf = storyTitle;
      const missing = ss.filter((x) => !scripts()[x]);
      const sub = missing.length ? "Missing story"
        : ss.length > 1 ? (QC.pickOf(s) === "menu" ? `the player picks 1 of ${ss.length}` : `or ${ss.length - 1} more, in order`) : "";
      return cell(missing.length ? "story bad" : "story", titleOf(ss[0]), sub, ss.map(titleOf).join("\n"));
    };
    // what one set of end effects changes, as short pieces; a stage is a button to its block
    const effects = (e) => {
      const out = [];
      if (e.stage != null) {
        const to = stageOfN(q, e.stage);
        out.push(to ? h("button", { type: "button", class: "qm-fgo" + (to.complete ? " done" : ""), text: `Stage ${to.stage}`, title: `Go to stage ${to.stage}` + (to.journal ? `: ${to.journal}` : ""), onclick: (ev) => { ev.stopPropagation(); jump(to.stage); } })
          : h("span", { class: "bad", text: `stage ${e.stage} (no such stage)` }));
      }
      if (e.complete) out.push(h("span", { class: "okc", text: "completes the quest" }));
      if (isObj(e.quests)) for (const [k, n] of Object.entries(e.quests)) out.push(`${(m.quests[k] && m.quests[k].title) || (window.QuestExtend && QuestExtend.label(k)) || k}: stage ${n}`);
      if (isObj(e.affection)) for (const [k, v] of Object.entries(e.affection)) out.push(`${QC.npcName(m, k)}'s affection ${typeof v === "number" ? "= " + v : v}`);
      if (isObj(e.flags)) out.push(h("span", { text: plural(Object.keys(e.flags).length, "flag"), title: Object.entries(e.flags).map(([k, v]) => `${k} ${v}`).join("\n") }));
      if (isObj(e.globals)) out.push(h("span", { text: plural(Object.keys(e.globals).length, "global"), title: Object.keys(e.globals).join("\n") }));
      if (isObj(e.transform)) out.push(`${QC.npcName(m, e.transform.npc)} turns`);
      if (e.turnBack) out.push(`${QC.npcName(m, e.turnBack)} turns back`);
      return out;
    };
    const joined = (parts) => parts.flatMap((p, i) => (i ? [", ", p] : [p]));
    const thenCell = (s) => {
      const main = effects(s.onEnd), branches = isObj(s.endings) ? Object.entries(s.endings).filter(([, e]) => isObj(e)) : [];
      const cd = QC.cooldownOf(s) ? QC.cooldownWords(s) : "";
      const done = endsOf(s).some((e) => e.complete || (stageOfN(q, e.stage) || {}).complete);
      if (!main.length && !branches.length) return cell("then none" + (done ? " done" : ""), "No change", cd || "the quest stays at this stage");
      const lines = [];
      if (main.length) lines.push(h("div", { class: "a" }, joined(main)));
      for (const [b, e] of branches) { const x = effects(e); lines.push(h("div", { class: "a" }, h("span", { class: "qm-fif", text: `Ends at "${b}": ` }), x.length ? joined(x) : "no change")); }
      return h("div", { class: "qm-fcell then" + (done ? " done" : "") }, lines, cd ? h("div", { class: "b", text: cd }) : null);
    };
    const row = ({ s, at }) => h("div", { class: "qm-frow" },
      h("div", { class: "qm-fcol" }, startCell(s, at)),
      h("span", { class: "qm-farrow", text: "→", "aria-hidden": "true" }), storyCell(s),
      h("span", { class: "qm-farrow", text: "→", "aria-hidden": "true" }), thenCell(s));

    const allBtn = h("button", { type: "button", class: "x qm-fall" });
    const syncAll = () => { allBtn.textContent = blocks.every((b) => b.classList.contains("shut")) ? "Show all" : "Hide all"; };
    const countOf = (g) => g.rows.length + g.open.length;
    const lost = (g) => g.stage && !led.has(g.stage.stage);
    const block = (g) => {
      if (!countOf(g) && !g.stage) return null;
      const key = qk + ":" + g.key, id = "qm-fb-" + String(g.key).replace(/\W/g, "_");
      const name = g.stage ? `Stage ${g.stage.stage}` : g.key === "any" ? "Any stage" : "Never shows";
      const note = g.stage ? g.stage.journal || "(no journal text)" : g.key === "any" ? "These starts have no stage condition." : "No stage meets the stage condition of these starts.";
      const head = h("button", { type: "button", class: "qm-fhead", "aria-expanded": String(!flowShut.has(key)), "aria-controls": id },
        h("span", { class: "qm-fname" }, name),
        g.stage && g.stage.complete ? h("span", { class: "qm-tag ok", text: "completes the quest" }) : null,
        lost(g) ? h("span", { class: "qm-tag wn", text: "nothing moves the quest here", title: "No start in this mod sets this stage, so the player never reaches it." }) : null,
        h("span", { class: "qm-fcount", text: plural(countOf(g), "start") }),
        h("span", { class: "qm-fj", text: note, title: g.stage && g.stage.journal ? g.stage.journal : null }));
      // the starts still open from an earlier stage: chips, folded away when there are many
      let chips = null;
      if (g.open.length) {
        const list = h("div", { class: "qm-fopen" }, g.open.map(({ s, from }) => h("button", { type: "button", class: "qm-fchip", text: cut(startName(s), 46), title: `${startName(s)}\nFirst shows at stage ${from}. Click to edit.`, onclick: open(s) })));
        const froms = [...new Set(g.open.map((x) => x.from))].sort((a, b) => a - b);
        const sum = `Still open from stage ${froms.join(", ")}`;
        if (g.open.length <= 6) chips = h("div", { class: "qm-fopenrow" }, h("span", { class: "qm-flbl", text: sum + ":" }), list);
        else {
          chips = h("details", { class: "qm-fopenrow", open: flowChips.has(key) }, h("summary", { class: "qm-flbl", text: `${sum}: ${plural(g.open.length, "start")}` }), list);
          chips.addEventListener("toggle", () => { if (chips.open) flowChips.add(key); else flowChips.delete(key); });
        }
      }
      const body = h("div", { class: "qm-fbody", id }, chips, g.rows.map(row),
        !countOf(g) ? h("p", { class: "qm-fnone", text: "No start shows at this stage." }) : null);
      const el = h("div", { class: "qm-fblock" + (g.stage && g.stage.complete ? " done" : "") + (g.key === "never" ? " bad" : "") + (flowShut.has(key) ? " shut" : ""), "data-stage": g.key }, head, body);
      head.onclick = () => { const shut = !flowShut.has(key); if (shut) flowShut.add(key); else flowShut.delete(key); el.classList.toggle("shut", shut); head.setAttribute("aria-expanded", String(!shut)); syncAll(); };
      return el;
    };
    const all = groups.concat(any.rows.length ? [any] : [], stray.rows.length ? [stray] : []);
    const blocks = all.map(block).filter(Boolean);
    const pill = (g) => h("button", { type: "button", class: "qm-fpill" + (g.stage && g.stage.complete ? " done" : "") + (lost(g) ? " wn" : "") + (g.key === "never" ? " bad" : ""),
      title: (g.stage ? `Stage ${g.stage.stage}` + (g.stage.complete ? ", completes the quest" : "") + (lost(g) ? ", nothing moves the quest here" : "") + (g.stage.journal ? `\n${g.stage.journal}` : "") : g.key === "any" ? "Starts with no stage condition" : "Starts that never show"),
      onclick: () => jump(g.key) },
      h("b", { text: g.stage ? String(g.stage.stage) : g.key === "any" ? "Any" : "Never" }), h("span", { text: String(countOf(g)) }));
    const shown = all.filter((g) => g.stage || countOf(g));
    const strip = shown.length > 1 ? h("nav", { class: "qm-fstrip", "aria-label": "Stages" }, h("span", { class: "qm-flbl", text: "Stage / starts" }), shown.map(pill),
      h("span", { class: "grow" }),
      allBtn) : null;
    allBtn.onclick = () => { const open = blocks.some((b) => !b.classList.contains("shut")); for (const b of blocks) if (b.classList.contains("shut") !== open) b.querySelector(".qm-fhead").click(); };
    syncAll();
    card.append(h("div", { class: "qm-cardhead" }, h("h3", { text: "Flow" }),
      h("span", { class: "qm-help", text: "Each block is a stage and the starts the player can use at it: the start, the story it plays, and what changes after. Click a start to edit it, a stage to go to it." })),
    strip, h("div", { class: "qm-flowbox" }, blocks.length ? blocks : h("p", { class: "qm-fnone", text: "No stages or starts yet." })));
    return card;
  }
  // scrolls the main column only (scrollIntoView would also move the page, whose top bar is fixed in place)
  function toCard(c) {
    const main = root.querySelector(".qm-main"); if (!main) return;
    main.scrollTop += c.getBoundingClientRect().top - main.getBoundingClientRect().top - 8;
  }
  const stageOfN = (q, n) => (n == null ? null : QC.stageOf(q, n));

  // ---------------------------------------------------------------- render
  function sideSoon() {
    clearTimeout(sideTimer);
    sideTimer = setTimeout(() => {
      const m = model(); if (!m || !root) return;
      const check = QC.check(m, { scripts: scripts(), npcOf: Store.npc, missingNpc: Store.missingNpc, actorTypes: Store.state.actorTypes, scenes: Store.state.scenes });
      const box = root.querySelector(".qm-checks"); if (box) fillChecks(box, check);
      root.querySelectorAll("[data-words]").forEach((p) => {
        const q = m.quests[sel.quest], st = q && q.starts.find((x) => x.id === p.dataset.words);
        if (st) p.textContent = U().readable(QC.describe(m, sel.quest, st));
      });
      const f = root.querySelector(".qm-flowwrap");
      if (f && m.quests[sel.quest]) { U().clear(f); f.append(flow(m, sel.quest, m.quests[sel.quest])); }
    }, 300);
  }
  function render() {
    if (!root || !Store.state.pack) return;
    const scroll = root.querySelector(".qm-main") ? root.querySelector(".qm-main").scrollTop : 0;
    U().clear(root);
    const broken = Store.questsBroken();
    if (broken) {
      root.append(h("div", { class: "qm-empty" }, h("p", { class: "bad", text: `quests.json doesn't load: ${broken}` }), h("p", { text: "Fix it in a text editor and reload the pack. The Studio never writes over it." })));
      return;
    }
    const m = model();
    if (!m) {
      const make = h("button", { class: "primary", text: "Make the first quest", onclick: newQuest });
      root.append(h("div", { class: "qm-empty" },
        h("h2", { text: "Quests" }),
        h("p", { text: "Give your stories a quest: a journal entry, objectives with map markers, and a way in: a line to pick when the player talks to an actor, or a prompt on the actor (Warm your hands). The story plays, and the quest moves on. No Creation Kit and no scripts needed." }),

        h("p", { class: "dim", text: "Export as mod writes a small plugin (.esp, light: it takes no load order slot) next to the stories." }), make, meetingButton()));
      return;
    }
    if (!m.quests[sel.quest]) sel = { quest: Object.keys(m.quests)[0] || "", start: "" };
    const stories = scripts();
    const check = QC.check(m, { scripts: stories, npcOf: Store.npc, missingNpc: Store.missingNpc, actorTypes: Store.state.actorTypes, scenes: Store.state.scenes });
    Store.loadCastNpcs(Object.values(stories), [...Object.values(m.npcs), ...QC.summonBases(m).map((id) => ({ id }))]).then((updated) => {
      if (updated && Store.state.mode === "quest" && model() === m) sideSoon();
    });
    const main = h("div", { class: "qm-main" });
    const plugin = h("input", { value: m.plugin, "aria-label": "Plugin file name", class: "qm-plugin" });
    plugin.onchange = () => { const v = plugin.value.trim(); if (!QC.PLUGIN.test(v)) { plugin.classList.add("invalid"); return; } plugin.classList.remove("invalid"); m.plugin = v; changed(true); };
    const pluginRow = h("div", { class: "qm-pluginrow" }, h("span", { class: "dim", text: "Plugin file" }), plugin,
      h("span", { class: "qm-help", text: "Export as mod writes it (light, ESL-flagged). Keep the name once players have it: saves remember it." }));
    const qk = sel.quest, q = m.quests[qk];
    if (q) main.append(header(m, qk, q, pluginRow), h("div", { class: "qm-flowwrap" }, flow(m, qk, q)), stages(m, qk, q), starts(m, qk, q));
    else main.append(h("p", { class: "dim pad", text: "No quests yet: + New quest." }));
    root.append(side(m, check), main);
    refreshConditions();
    main.scrollTop = scroll;
  }

  window.QuestMode = {
    pickCharacter, storyStarts, openConditions,
    selected: () => ({ ...sel }),
    init(store, el) {
      Store = store; root = el;
      el.classList.add("qm");
      Store.on("pack", () => { sel = { quest: "", start: "" }; render(); });
      Store.on("change", () => { if (Store.state.mode === "quest" && !editingStoryConditions) render(); });
      Store.on("mode", (m) => { if (m === "quest") render(); });
    },
    render,
    select(quest, start) { sel = { quest: quest || "", start: start || "" }; render(); },
  };
})();
