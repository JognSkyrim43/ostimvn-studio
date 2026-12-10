/* Build mode: who a story is for, and its versions (docs/versions.md sections 2 and 3).
   A story can come in versions for different actors (a man and a woman, two women, a woman and a troll); in game
   OStim VN plays the first one that fits who is in the scene. Versions are made or changed in an inline panel:
   one row per actor (Who: a human or a creature type;
   Human or Creature, and which creature; Sex: man / woman / any), a live name, Create.
   BuildVersions(ctx) -> { strip(), panel(), open(mode), close(), isOpen() }
   ctx: { mainOf(id), members(mainId), freeId(base), renameScript(from, to) -> error, insertAfterMembers(mainId, id, script), changed(id), rerender(),
   probs(scriptId) -> { error, warn, msgs } } */
(function () {
  "use strict";
  const { h, clone } = BuildUtil;
  const HELP_KEY = "osv-studio-versions-help";
  const helpSeen = () => { try { return localStorage.getItem(HELP_KEY) === "1"; } catch (e) { return false; } };
  const setHelpSeen = () => { try { localStorage.setItem(HELP_KEY, "1"); } catch (e) { /* private window: it shows again next time */ } };

  window.BuildVersions = function (ctx) {
    let mode = "";          // "" | "new" | "edit": the panel under the strip
    let rows = [];          // [{ label, role, type, sex, dom }] while the panel is open (role: the cast role the row stands for;
                            // dom: "dom", "sub" or "" for either, saved as setup.dominant)
    let setMain = true;     // "new" with a main story for any pair: also give the main story the suggested pairing
    let originalPairing, originalCount, originalRoles, placement;

    const all = () => Store.scripts();
    const eff = (id) => CheckCore.effective(all(), all()[id]);
    const name = (p) => BuildUtil.pairingName(p);
    const key = (p) => CheckCore.pairingKey(p);

    // A pairing row can describe an unnamed actor. Only named roles can be saved as Dom.
    function actorRoles(id, n) {
      const pos = BuildUtil.positionRoles(eff(id) || {}, true);
      return Array.from({ length: n }, (_, i) => pos[i] || null);
    }
    const roleLabel = (r, i) => (!r ? `Actor ${i + 1}` : r === "player" ? "Player" : r === "partner" ? "Partner" : r[0].toUpperCase() + r.slice(1));
    const isPlayer = (s, r) => r === "player" || s.cast?.[r]?.id === "player";
    const castSize = (s, first) => Math.max(CheckCore.pairingSlots(s.pairing)?.length || first?.[1].actors?.length || 2,
      BuildUtil.positionRoles(s, true).length);
    // dom / sub of a cast role from setup.dominant (OStim: once anyone is dominant, the others are submissive)
    function domOf(id, role) {
      const d = ((eff(id) || {}).setup || {}).dominant;
      if (!role || !Array.isArray(d) || !d.length) return "";
      return d.includes(role) ? "dom" : "sub";
    }
    // the rows' dom / sub as setup.dominant: the Dom rows; with none but some Sub, the rows that are not Sub; else none
    function dominantOf() {
      const named = rows.filter((r) => r.role);
      const dom = named.filter((r) => r.dom === "dom").map((r) => r.role);
      if (dom.length) return dom;
      return named.some((r) => r.dom === "sub") ? named.filter((r) => r.dom !== "sub").map((r) => r.role) : [];
    }
    // writes setup.dominant to a script (a version gets its own setup, a copy of the one it inherits); true if changed
    function saveDominant(target, id) {
      const want = dominantOf(), cur = ((eff(id) || {}).setup || {}).dominant || [];
      if (JSON.stringify(want) === JSON.stringify(Array.isArray(cur) ? cur : [])) return false;
      const setup = Object.assign({}, (eff(id) || {}).setup || {});
      if (want.length) setup.dominant = want; else delete setup.dominant;
      target.setup = setup;
      return true;
    }

    // the cast roles the rows leave out (a solo version of a story with a partner role, say): the script gets its own
    // cast without them, and its own setup and requires without their names, so neither the checker nor the DLL looks
    // for an actor the story no longer has. One row is the player alone. True if changed
    function dropLeftOut(target, id) {
      const e = eff(id) || {}, kept = new Set(rows.map((r) => r.role).filter(Boolean));
      const gone = Object.keys(e.cast || {}).filter((r) => r !== "player" && !(e.cast[r] && e.cast[r].id === "player") && !kept.has(r));
      if (!gone.length) return false;
      const own = (k, v) => { if (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length && target.versionOf == null) delete target[k]; else target[k] = v; };
      const cast = Object.assign({}, e.cast); gone.forEach((r) => delete cast[r]);
      own("cast", cast);
      const priorSetup = target.setup || e.setup;
      const setup = priorSetup && clone(priorSetup);
      if (setup) {
        for (const k of ["positions", "dominant"]) if (Array.isArray(setup[k])) { setup[k] = setup[k].filter((r) => !gone.includes(r)); if (!setup[k].length) delete setup[k]; }
        own("setup", setup);
      }
      if (e.requires && typeof e.requires === "object") {
        const rq = clone(e.requires);
        for (const k of ["nearby", "rank"]) if (rq[k] && typeof rq[k] === "object") { gone.forEach((r) => delete rq[k][r]); if (!Object.keys(rq[k]).length) delete rq[k]; }
        if (rq.follower != null) { const f = [].concat(rq.follower).filter((r) => !gone.includes(r)); if (f.length) rq.follower = f; else delete rq.follower; }
        if (JSON.stringify(rq) !== JSON.stringify(e.requires)) own("requires", rq);
      }
      return true;
    }
    // before the main story's cast changes: its versions that inherit cast, setup or requires keep the old ones
    function keepInherited(mainId, changing) {
      const main = all()[mainId];
      ctx.members(mainId).filter((v) => v !== mainId).forEach((v) => {
        const s = all()[v]; let ch = false;
        for (const k of changing || ["cast", "setup", "requires"]) {
          if (s[k] === undefined && (main[k] !== undefined || changing)) {
            s[k] = clone(main[k] ?? {}); ch = true;
          }
        }
        if (ch) ctx.changed(v);
      });
    }

    // ------------------------------------------------------------ the strip: "Who is in this story"
    function strip() {
      const sid = Store.state.scriptId; if (!all()[sid]) return null;
      const mainId = ctx.mainOf(sid), ids = ctx.members(mainId);
      const chip = (id) => {
        const story = eff(id), p = story.pairing, on = id === sid;
        const slots = CheckCore.pairingSlots(p);
        const pairing = typeof p === "string" && /^[MF]+$/.test(p) ? p : slots?.some((s) => s.type !== "npc")
          ? slots.map((s) => s.type === "npc" ? s.sex === "*" ? "Any" : s.sex
            : BuildUtil.typeName(s.type).toLowerCase() + (s.sex === "*" ? "" : ` (${s.sex})`)).join(" + ")
          : name(p);
        const cast = BuildUtil.castLabel(story, id);
        return h("button", { class: "who-chip" + (on ? " on" : ""), role: "tab", "aria-selected": String(on),
          title: (id === mainId ? "The main story" : "A version of the story") + ` (script id ${id})` + (on ? "" : ". Click to edit it."),
          onclick: () => { if (!on) { close(); Store.select(id); } } },
          on ? h("span", { class: "tick", "aria-hidden": "true", text: "✓" }) : null,
          h("span", { text: cast ? `${cast} · ${pairing}` : pairing }), BuildUtil.probIcon(ctx.probs(id)));
      };
      const add = h("button", { class: "who-add" + (mode === "new" ? " on" : ""), "aria-expanded": String(mode === "new"),
        text: "+ Add a version for other actors", onclick: () => (mode === "new" ? close() : open("new")) });
      const wrap = h("div", { class: "who" },
        h("div", { class: "who-row" }, h("span", { class: "who-lbl", id: "who-lbl", text: "Who is in this story" }),
          h("div", { class: "who-chips", role: "tablist", "aria-labelledby": "who-lbl" }, ids.map(chip)), add));
      if (!helpSeen()) wrap.append(h("p", { class: "who-help" },
        "A story can have versions for different actors: OStim VN plays the one that fits who is in the scene. ",
        h("button", { class: "link", text: "Got it", onclick: () => { setHelpSeen(); ctx.rerender(); } })));
      if (mode) wrap.append(panel());
      return wrap;
    }

    // ------------------------------------------------------------ the panel
    function alternative(slots, player, taken) {
      if (player < 0) return null;
      for (const sex of ["F", "M"]) {
        const next = slots.map((slot, i) => i === player ? { ...slot, sex } : slot);
        if (!taken.includes(key(CheckCore.pairingValue(next)))) return next;
      }
      return null;
    }
    function canAddActor() {
      const s = eff(Store.state.scriptId);
      return !!s && castSize(s, CheckCore.firstScene(s, Store.state.scenes)) < 4;
    }
    async function addActor() {
      const sid = Store.state.scriptId, pack = Store.state.pack, target = all()[sid], current = eff(sid);
      if (!target || !canAddActor()) return;
      const cast = { ...current.cast };
      const existing = CheckCore.castRoles(current);
      const questSpeaker = !current.watch && !existing.length ? BuildUtil.questSpeaker(current, sid) : null;
      const excluded = new Set([...Object.values(cast).map((c) => c?.id), questSpeaker?.id].filter(Boolean).map((id) => id.toLowerCase()));
      const summons = BuildUtil.questSummons(current, sid);
      await Store.loadCastNpcs([], summons.map(({ base }) => ({ id: base })));
      if (Store.state.pack !== pack || all()[sid] !== target) return;
      const choices = summons.filter(({ as, base }) =>
        String(cast[as]?.id || "").toLowerCase() !== base.toLowerCase() && !excluded.has(base.toLowerCase()))
        .map((summon) => ({ summon, actor: Store.npc(summon.base) })).filter(({ actor }) => actor);
      let npc = await QuestMode.pickCharacter(excluded, "Add an actor", false, choices.map(({ actor }) => actor));
      if (!npc || Store.state.pack !== pack || all()[sid] !== target) return;
      const matching = choices.filter(({ actor }) => BuildUtil.characterType(actor) === BuildUtil.characterType(npc));
      const linked = choices.find(({ actor }) => actor.id.toLowerCase() === npc.id.toLowerCase())
        || (BuildUtil.characterType(npc) !== "npc" && matching.length === 1 ? matching[0] : null);
      if (linked) npc = linked.actor;
      if (linked && Object.hasOwn(cast, linked.summon.as)) {
        const role = linked.summon.as;
        if (sid === ctx.mainOf(sid)) keepInherited(sid, ["cast"]);
        cast[role] = { ...cast[role], id: linked.summon.base, name: npc.name };
        target.cast = cast;
        const slots = CheckCore.pairingSlots(current.pairing);
        if (slots) target.pairing = BuildUtil.authoredPairing(slots);
        ctx.changed(sid);
        ctx.rerender();
        ctx.refreshStory();
        document.querySelector(".for-btn")?.focus();
        return;
      }
      function assign(character) {
        const role = BuildUtil.newCastRole(cast, character);
        cast[role] = character ? { id: character.id, name: character.name } : {};
        return role;
      }
      if (linked) cast[linked.summon.as] = { id: linked.summon.base, name: npc.name };
      const first = CheckCore.firstScene(current, Store.state.scenes);
      const oldSlots = CheckCore.pairingSlots(current.pairing) || CheckCore.sceneSlots(first?.[1]);
      const count = current.watch && !oldSlots.length ? existing.length : castSize(current, first);
      const speakerRole = questSpeaker ? assign(questSpeaker) : "";
      const nonPlayer = count - Number(!current.watch);
      const fillsSlot = !!linked && oldSlots.some((slot) => slot.type === BuildUtil.characterType(npc))
        && count >= existing.length + Number(!!questSpeaker) + Number(!current.watch) + 1;
      const unfilled = nonPlayer + Number(!!linked && !fillsSlot);
      while (Object.keys(cast).filter((r) => !isPlayer(current, r)).length < unfilled) assign(null);
      const added = linked ? linked.summon.as : assign(npc);
      const paired = Array.from({ length: count }, (_, i) => {
        const slot = oldSlots[i] || (current.watch ? BuildUtil.characterSlot(Store.npc(cast[existing[i]]?.id)) : null);
        return { type: slot?.type || "npc", sex: slot?.sex || "*" };
      });
      if (!oldSlots.length && questSpeaker) paired[1] = BuildUtil.characterSlot(questSpeaker);
      const addedSlot = BuildUtil.characterSlot(npc);
      const vacancy = fillsSlot ? paired.findLastIndex((slot) => slot.type === addedSlot.type) : -1;
      if (vacancy < 0) paired.push(addedSlot);
      else paired[vacancy] = addedSlot;
      const pairing = BuildUtil.authoredPairing(paired);
      if (ctx.members(ctx.mainOf(sid)).some((id) => id !== sid && key(eff(id).pairing) === key(pairing))) {
        const d = BuildUtil.dialog("This cast already has a version",
          h("p", { text: "Open its version chip to edit the actors for " + name(pairing) + "." }),
          [h("button", { text: "Close", onclick: () => d.close() })]);
        return;
      }
      if (sid === ctx.mainOf(sid)) keepInherited(sid, linked ? ["cast"] : ["cast", "requires"]);
      target.cast = cast;
      target.pairing = pairing;
      if (speakerRole) BuildUtil.remapRole(target, "partner", speakerRole);
      if (!linked) target.requires = { ...current.requires, nearby: { ...current.requires?.nearby, [added]: 600 } };
      ctx.changed(sid);
      ctx.rerender();
      ctx.refreshStory();
      document.querySelector(linked ? ".for-btn" : ".cast-nearby > summary")?.focus();
    }
    async function open(m) {
      const sid = Store.state.scriptId, mainId = ctx.mainOf(sid);
      if (!all()[sid]) return;
      if (m === "new") {
        const pack = Store.state.pack;
        await Store.loadCastNpcs([eff(mainId)]);
        if (Store.state.pack !== pack || Store.state.scriptId !== sid || !all()[sid]) return;
      }
      mode = m; setMain = true;
      const source = eff(m === "new" ? mainId : sid);
      const cur = CheckCore.pairingSlots(source.pairing);
      const first = CheckCore.firstScene(source, Store.state.scenes);
      const n = castSize(source, first);
      const src = m === "edit" ? sid : mainId, roles = actorRoles(src, n);
      const openingSlots = CheckCore.sceneSlots(first?.[1]);
      const speaker = !source.watch && !CheckCore.castRoles(source).length ? BuildUtil.questSpeaker(source, src) : null;
      const displayRoles = roles.map((r, i) => r || (i === 1 && speaker?.id ? "partner" : null));
      const inferred = BuildUtil.castSeating(source, displayRoles.filter(Boolean), openingSlots, speaker).slots;
      const defaults = displayRoles.map((r, i) => {
        const npc = r === "partner" ? speaker : Store.npc(source.cast?.[r]?.id);
        const slot = BuildUtil.characterSlot(npc) || inferred[i] || cur?.[i] || openingSlots[i];
        const type = slot?.type || "npc";
        return { type, sex: type === "npc" ? slot?.sex || "*" : "*" };
      });
      const taken = ctx.members(mainId).map((id) => key(eff(id).pairing));
      const player = displayRoles.findIndex((r) => isPlayer(source, r));
      const slots = m === "edit"
        ? defaults.map((slot, i) => cur?.[i] || slot)
        : taken.includes(key(CheckCore.pairingValue(defaults))) || !cur && defaults[player]?.sex === "*"
          ? alternative(defaults, player, taken) || defaults : defaults;
      rows = slots.map((x, i) => ({ label: displayRoles[i] ? BuildUtil.roleName(source, displayRoles[i], src) : roleLabel(null, i),
        role: roles[i], type: x.type, sex: x.sex, dom: domOf(src, roles[i]) }));
      originalPairing = key(CheckCore.pairingValue(slots));
      originalCount = slots.length;
      originalRoles = roles.filter((r) => r && !isPlayer(source, r));
      placement = { cast: {}, order: null, dom: null, beat: null, startingSlots: new Map(), playerSex: null, speaker };
      roles.forEach((r, i) => { if (r) placement.startingSlots.set(r, defaults[i]); });
      ctx.rerender();
      setTimeout(() => document.querySelector(m === "edit" ? ".vp-placement h4" : ".vpanel .vp-kind .on")?.focus(), 0);
    }
    function close() { if (!mode) return; mode = ""; rows = []; ctx.rerender(); }

    // "Who" names: Human, then the creature types in words; typed text that is no known type is used as typed
    function typeOptions() {
      const sp = Store.state.typeSpelling || {};
      return [["npc", "Human"]].concat((Store.state.actorTypes || []).map((t) => [t, BuildUtil.typeName(sp[t] || t)]).sort((a, b) => a[1].localeCompare(b[1])));
    }
    function typeFromText(v) {
      const q = v.trim().toLowerCase(); if (!q) return "npc";
      const hit = typeOptions().find(([t, label]) => label.toLowerCase() === q || t === q.replace(/\s+/g, ""));
      return hit ? hit[0] : q.replace(/[^a-z0-9_ -]/g, "").replace(/\s+/g, "") || "npc";
    }

    function panel() {
      const sid = Store.state.scriptId, mainId = ctx.mainOf(sid), main = all()[mainId];
      const editing = mode === "edit", isMain = sid === mainId;
      const sp = Store.state.typeSpelling || {};
      const value = () => CheckCore.pairingValue(rows.map((r) => ({ type: r.type, sex: r.sex })));
      const pairingChanged = () => key(value()) !== originalPairing;
      const removedRoles = () => originalRoles.filter((role) => !rows.some((r) => r.role === role));
      const known = new Set(["npc"].concat(Store.state.actorTypes || []));
      const others = ctx.members(mainId).filter((id) => !(editing && id === sid));
      const selectedPairing = () => editing && placement.pairingSlots ? CheckCore.pairingValue(placement.pairingSlots)
        : editing && !pairingChanged() ? eff(sid).pairing : value();
      const clash = () => {
        const p = key(selectedPairing());
        return editing && p === key(eff(sid).pairing) ? null : others.find((id) => key(eff(id).pairing) === p);
      };
      const mainAny = !editing && eff(mainId).pairing == null;
      const mainGuess = () => {
        const slots = alternative(rows, rows.findIndex((r) => isPlayer(main, r.role)),
          [key(value()), ...others.map((id) => key(eff(id).pairing))]);
        return slots ? CheckCore.pairingValue(slots) : null;
      };

      const nameEl = h("strong", { class: "vp-name" });
      const note = h("p", { class: "vp-note", role: "status" });
      const go = h("button", { class: "primary big", text: editing ? "Apply" : "Create version" });
      const mainBox = h("input", { type: "checkbox", checked: setMain, onchange: (e) => { setMain = e.target.checked; refresh(); } });
      const mainRow = h("label", { class: "vp-main" }, mainBox, h("span"));
      function refresh() {
        if (editing) drawPlacement();
        else refreshPairing();
      }
      function refreshPairing() {
        const v = selectedPairing(), c = clash();
        nameEl.textContent = v == null ? "Any compatible actors" : name(v);
        note.textContent = "";
        note.className = "vp-note";
        if (c) { note.textContent = `This story already has a ${name(v)} version.`; note.classList.add("bad"); }
        else if (rows.length === 1) note.textContent = "The player alone, in one-actor scenes. Lines by other actors don't fit: the checker marks them.";
        go.disabled = !!c;
        if (mainAny) {
          const g = mainGuess();
          mainRow.hidden = !g;
          if (g) mainRow.lastChild.textContent = `Make the main story for ${name(g)}. It is for any pair now, so it would always play first and this version never would.`;
        }
      }
      const positionList = h("ol", { class: "vp-positions" });
      const positionTools = h("div", { class: "vp-position-tools" });
      const openingLabel = h("p", { class: "dim" });
      const current = editing ? eff(sid) : null;
      const first = editing ? CheckCore.firstScene(current, Store.state.scenes) : null;
      const openingBeat = first?.[2] || current?.start;
      const playerSex = h("select", { "aria-label": "Player sex for this story",
        onchange: () => { placement.playerSex = playerSex.value; refresh(); } },
        h("option", { value: "", text: "Infer from pairing and scene" }), h("option", { value: "M", text: "Man" }), h("option", { value: "F", text: "Woman" }));
      playerSex.value = placement?.playerSex || "";
      const positionPanel = editing ? h("section", { class: "vp-placement" },
        h("h4", { text: "Cast positions and Lead", tabIndex: -1 }), openingLabel,
        positionList,
        h("details", { class: "vp-advanced" }, h("summary", { text: "Advanced positions" + (current.setup?.positions?.length ? " · Preferred order" : "") }),
          h("label", { class: "vp-player-sex" }, "Player sex for this story", playerSex),
          h("p", { class: "dim", text: "OStim uses scene slot requirements and the Lead selection before the preferred order." }),
          positionTools)) : null;
      function characterSlot(draft, r) {
        const player = isPlayer(draft, r);
        const hint = rows.find((row) => row.role === r);
        const fromPairing = pairingChanged() && hint ? hint : placement.startingSlots.get(r);
        if (player && placement.playerSex) return { type: fromPairing?.type || "npc", sex: placement.playerSex };
        const c = Store.npc(draft.cast[r]?.id);
        return BuildUtil.characterSlot(c) || fromPairing || { type: "npc", sex: "*" };
      }
      function placementPairing(draft, order) {
        const wanted = order.map((r) => characterSlot(draft, r));
        if (placement.playerSex) return wanted;
        return placement.order?.length ? CheckCore.seatSlots(draft.pairing, wanted) : CheckCore.pairingSlots(draft.pairing);
      }
      function drawPlacement(focusRole, focusControl) {
        const pairing = pairingChanged() ? value() : current.pairing;
        const draft = { ...current, pairing, cast: { ...current.cast, ...placement.cast } };
        draft.setup = { ...current.setup };
        if (placement.order) draft.setup.positions = placement.order;
        if (placement.dom) draft.setup.dominant = placement.dom;
        const sceneId = placement.beat ? placement.beat.scene : first?.[0] || current.beats?.[openingBeat]?.scene;
        const scene = CheckCore.findScene(Store.state.scenes, sceneId)?.[1];
        const slots = CheckCore.sceneSlots(scene);
        for (const r of removedRoles()) delete draft.cast[r];
        const reduced = rows.length < originalCount;
        const roles = BuildUtil.positionRoles(draft, true);
        const count = reduced ? rows.length : Math.max(slots.length, rows.length, roles.length);
        let number = 1;
        while (roles.length < count) {
          while (Object.hasOwn(current.cast || {}, "actor" + number) || Object.hasOwn(draft.cast, "actor" + number)) number++;
          const role = "actor" + number++;
          roles.push(role);
          const speaker = roles.length === 2 && placement.speaker;
          draft.cast[role] = speaker?.id ? { id: speaker.id } : {};
          if (!placement.startingSlots.has(role)) placement.startingSlots.set(role, slots[roles.length - 1]);
        }
        const rememberOrder = () => {
          for (const r of roles) if (r !== "player" && !Object.hasOwn(current.cast || {}, r) && !Object.hasOwn(placement.cast, r)) placement.cast[r] = draft.cast[r] || {};
          placement.order = roles.slice();
        };
        const dom = Array.isArray(draft.setup.dominant) ? draft.setup.dominant : [];
        const actor = (r) => draft.cast[r]?.id === "player" ? "player" : r;
        const isDom = (r) => dom.some((d) => actor(d) === actor(r));
        const nameOf = (r) => BuildUtil.roleName(draft, r, sid);
        const wanted = roles.map((r) => characterSlot(draft, r));
        const arranged = placementPairing(draft, roles);
        placement.pairingSlots = placement.playerSex || placement.order?.length ? arranged : null;
        const given = (draft.watch ? [] : ["player"]).concat(CheckCore.castRoles(draft));
        const seated = slots.length ? CheckCore.seatOrder(draft, given.map((r) => ({
          ...characterSlot(draft, r), player: r === "player", id: draft.cast[r]?.id || "",
        })), { start: slots, pairing: CheckCore.seatSlots(arranged || pairing, slots) }) : {};
        const predicted = seated.order?.map((i) => given[i]);
        const poses = scene && window.OsvSceneDesc?.roles(scene, false, (predicted || roles).map(nameOf));
        const middle = scene ? window.OsvSceneDesc?.middleSlot(scene) : -1;
        const fixed = Array.isArray(draft.setup.positions) && draft.setup.positions.length;
        const mismatch = (r, i) => slots[i] && !CheckCore.actorFits(slots[i], characterSlot(draft, r));
        const wrongDom = (r, i) => dom.length && slots[i] && isDom(r) !== slots[i].dom;
        const questActors = Object.values(Store.quests(false)?.npcs || {}).filter((n) => CheckCore.CHAR_ID.test(n?.id || "")).map((n) => [n.id, n]);
        openingLabel.textContent = sceneId ? "Opening scene · " + BuildUtil.sceneName(sceneId) : "Pick an opening scene to see its slots and poses.";
        positionList.textContent = "";
        for (let i = 0; i < count; i++) {
          const role = roles[i], label = nameOf(role), lead = slots[i]?.dom;
          const candidates = new Map(questActors);
          const prior = draft.cast[role]?.id;
          if (prior && !candidates.has(prior)) candidates.set(prior, Store.npc(prior) || { id: prior, name: label });
          const taken = new Set(Object.values(draft.cast).map((c) => c?.id?.toLowerCase()).filter((id) => id && id !== prior?.toLowerCase()));
          const choose = h("select", { "aria-label": `Character in slot ${i + 1}` },
            h("option", { value: "", text: "Any actor" }),
            [...candidates.values()].filter((n) => !taken.has(n.id.toLowerCase())).map((n) =>
              h("option", { value: n.id, text: (n.name || "Actor") + " · " + BuildUtil.npcDetails(n) })),
            h("option", { value: "+search", text: "Find a character…" }));
          choose.value = prior || "";
          choose.onchange = async () => {
            const id = choose.value;
            const npc = id === "+search" ? await QuestMode.pickCharacter(taken) : candidates.get(id);
            if (id && !npc) { choose.value = prior || ""; return; }
            if (!positionPanel.isConnected) return;
            rememberOrder();
            const c = placement.cast[role] = { ...draft.cast[role] };
            const row = rows.find((r) => r.role === role) || rows[i];
            if (row && !row.role) {
              row.role = role;
              row.label = npc?.name || roleLabel(role, i);
            }
            if (row) {
              const slot = BuildUtil.characterSlot(npc);
              if (rows.indexOf(row) >= originalCount && row.type === slot?.type && row.sex === "*") row.sex = slot.sex;
              drawRows();
            }
            if (npc) {
              if (c.id !== npc.id) delete c.name;
              c.id = npc.id;
            } else {
              delete c.id;
              delete c.name;
            }
            refresh();
            positionList.querySelectorAll("li")[i]?.querySelector("select")?.focus();
          };
          const move = (delta, direction) => h("button", { text: direction, disabled: !roles[i + delta],
            "aria-label": `Move ${label} ${direction.toLowerCase()}`, onclick: () => {
              [roles[i], roles[i + delta]] = [roles[i + delta], roles[i]];
              rememberOrder();
              drawPlacement(role, direction);
            } });
          const domBox = h("input", { type: "checkbox", checked: isDom(role), "aria-label": `Lead for ${label}`,
            onchange: (e) => {
              if (!Object.hasOwn(current.cast || {}, role) && actor(role) !== "player") placement.cast[role] ||= draft.cast[role] || {};
              placement.dom = roles.filter((r) => r === role ? e.target.checked : isDom(r));
              drawPlacement(role, "Lead");
            } });
          const up = move(-1, "Up"), down = move(1, "Down");
          const seatedName = predicted ? nameOf(predicted[i]) : "";
          positionList.append(h("li", { class: mismatch(role, i) ? "vp-mismatch" : "" },
            h("div", { class: "vp-slot-info" },
              h("strong", { text: slots[i] ? CheckCore.slotName(slots[i], sp) : "Open slot" }),
              i === middle ? h("span", { class: "tag", text: "In the middle" }) : null,
              lead ? h("span", { class: "tag", text: isDom(role) ? "Lead" : "Lead · automatic" }) : null),
            h("div", { class: "vp-assignment" }, actor(role) === "player" ? h("strong", { text: "Player" }) : choose,
              h("span", { class: "vp-position-actions" }, h("label", { class: "chk" }, domBox, "Lead"), h("details", {}, h("summary", { text: "Order" }), up, down))),
            scene ? h("span", { class: "dim", text: [seatedName && `Expected: ${seatedName}`, poses?.[i]].filter(Boolean).join(" · ") }) : null,
            mismatch(role, i) ? h("span", { class: "bad", role: "status", text: `${label} (${CheckCore.slotName(wanted[i], sp)}) does not fit this ${CheckCore.slotName(slots[i], sp).toLowerCase()} slot.` +
              (wanted[i].type === slots[i].type ? " This placement requires OStim to allow other sexes in the slot." : "") })
              : wrongDom(role, i) ? h("span", { class: "bad", text: `${label}’s Lead selection and this slot differ.` }) : null));
          if (role && role === focusRole) {
            const buttons = focusControl === "Up" ? [up, down] : [down, up];
            const focus = focusControl === "Lead" ? domBox : buttons.find((b) => !b.disabled);
            if (focus) BuildUtil.reveal(focus);
          }
        }
        positionTools.textContent = "";
        if (fixed)
          positionTools.append(h("button", { text: "Reset to automatic order", onclick: () => { placement.order = []; drawPlacement(); positionPanel.querySelector("h4").focus(); } }));
        if (!fixed && roles.length)
          positionTools.append(h("button", { text: "Use this order", onclick: () => { rememberOrder(); drawPlacement(); positionPanel.querySelector("h4").focus(); } }));
        if (dom.length || (placement.dom === null && current.setup?.dominant !== undefined))
          positionTools.append(h("button", { text: "Clear Lead selections", onclick: () => { placement.dom = []; drawPlacement(); positionPanel.querySelector("h4").focus(); } }));
        if (count < 4) positionTools.append(h("button", { class: "add", text: "Add an actor", onclick: appendActor }));
        if (openingBeat && roles.length) {
          const search = h("button", { text: "Find scenes for this slot order", onclick: () => {
            const beat = clone(placement.beat || current.beats[openingBeat]);
            const script = { ...draft, pairing: CheckCore.pairingValue(arranged) ?? pairing, beats: { ...draft.beats, [openingBeat]: beat } };
            const lead = roles.flatMap((role, i) => isDom(role) ? [i + 1] : []);
            BuildScenePick.open(search, { script, beatId: openingBeat, beat,
              layout: { slots: wanted, lead }, changed() {},
              done() {
                placement.beat = beat;
                drawPlacement();
                positionPanel.querySelector("h4").focus();
              },
            });
          } });
          positionTools.append(search, h("p", { class: "dim", text: "Slot numbers follow the animation file. Physical placement comes from the pose or 3D preview. For a different slot order, find a scene that supports it." }));
        }
        if (dom.length && scene?.actors?.length && !scene.actors.some((slot) => slot?.dominant))
          positionTools.append(h("p", { class: "dim", role: "status", text: "The opening scene has no Lead tags. OStim uses slot 1 as Lead and fits the scene’s actor requirements first." }));
        if (predicted && slots.some((_, i) => actor(roles[i]) !== predicted[i]))
          positionTools.append(h("p", { class: "bad", role: "status", text: "OStim is expected to change this order to fit the opening scene." }));
        else if (seated.why === "sexes")
          positionTools.append(h("p", { class: "bad", role: "status", text: "No order of this cast fits the opening scene and the pairing." }));
        refreshPairing();
      }

      function savePlacement(s) {
        if (Object.keys(placement.cast).length) s.cast = { ...current.cast, ...placement.cast };
        if (placement.beat) {
          const target = s.beats[openingBeat];
          for (const field of ["scene", "fallback", "speed"]) {
            if (Object.hasOwn(placement.beat, field)) target[field] = placement.beat[field];
            else delete target[field];
          }
        }
        const setup = { ...(s.setup ?? current.setup) };
        for (const [key, roles] of [["positions", placement.order], ["dominant", placement.dom]]) {
          if (roles === null) continue;
          if (roles.length) setup[key] = roles;
          else delete setup[key];
        }
        if (placement.order !== null || placement.dom !== null) {
          if (Object.keys(setup).length || s.versionOf != null) s.setup = setup;
          else delete s.setup;
        }
        if (placement.pairingSlots) s.pairing = CheckCore.pairingValue(placement.pairingSlots);
      }
      const list = h("div", { class: "vp-rows" });
      function drawRows() {
        list.textContent = "";
        rows.forEach((r, i) => {
          const human = r.type === "npc";
          // Human or Creature, as a visible switch; Creature shows the creature dropdown (every installed type, and
          // "Other type…" to type one by hand)
          const opts = typeOptions(), creatures = opts.filter(([t]) => t !== "npc");
          const kind = h("div", { class: "seg vp-kind", role: "radiogroup", "aria-label": r.label + ": human or creature" },
            [["human", "Human"], ["creature", "Creature"]].map(([v, t]) => h("button", { role: "radio", "aria-checked": String(human === (v === "human")), class: human === (v === "human") ? "on" : "", text: t,
              onclick: () => { if (v === "human" && !human) setType("npc"); else if (v === "creature" && human) { const prev = r.lastCreature || (creatures[0] && creatures[0][0]); if (prev) { setType(prev); focusWho(i); } else { other.hidden = false; other.focus(); } } } })));
          const who = h("select", { "aria-label": r.label + ": which creature", class: "vp-whosel", hidden: human });
          creatures.forEach(([t, label]) => who.append(h("option", { value: t, text: label })));
          if (!human && !known.has(r.type)) who.append(h("option", { value: r.type, text: BuildUtil.typeName(r.type) + " (typed)" }));
          who.append(h("option", { value: "__other", text: "Other type…" }));
          if (!human) who.value = r.type;
          const count = h("span", { class: "dim vp-count", hidden: human, text: creatures.length ? creatures.length + " installed" : "none found: pick Other type" });
          const other = h("input", { placeholder: "OStim actor type, e.g. troll", spellcheck: false, hidden: true, class: "vp-other" });
          const hint = h("span", { class: "vp-hint" });
          const showHint = () => { hint.textContent = known.has(r.type) ? "" : (window.Requirements && Requirements.creatureNote(Store.state, r.type)) || "Not in the installed creature list: used as typed."; };
          const setType = (t) => { const was = r.type; r.type = t; if (t !== "npc") r.lastCreature = t; if ((was === "npc") !== (t === "npc")) r.sex = t === "npc" ? "M" : "*"; drawRows(); refresh(); };
          who.onchange = () => {
            if (who.value === "__other") { other.hidden = false; other.focus(); return; }
            setType(who.value);
          };
          other.onchange = () => { const t = typeFromText(other.value); if (t && t !== "npc") setType(t); };
          showHint();
          const sexes = human ? [["M", "Man"], ["F", "Woman"], ["*", "Any"]] : [["M", "Male"], ["F", "Female"], ["*", "Any"]];
          const seg = h("div", { class: "seg vp-sex", role: "radiogroup", "aria-label": r.label + ": sex" }, sexes.map(([v, t]) =>
            h("button", { role: "radio", "aria-checked": String(r.sex === v), class: r.sex === v ? "on" : "", text: t, onclick: () => { r.sex = v; drawRows(); refresh(); focusSex(i, v); } })));
          // dom / sub: OStim's dominant actors (setup.dominant); OStim VN seats them in each story's dominant slots
          const doms = h("div", { class: "seg vp-dom", role: "radiogroup", "aria-label": r.label + ": Lead" }, [["dom", "Lead"], ["sub", "Other slot"], ["", "Any"]].map(([v, t]) =>
            h("button", { role: "radio", "aria-checked": String(r.dom === v), class: r.dom === v ? "on" : "", disabled: !r.role, text: t,
            title: !r.role ? "Name this actor in the cast first" : v === "dom" ? "Lead" : "",
            onclick: () => { r.dom = v; drawRows(); refresh(); } })));
          list.append(h("div", { class: "vp-row" },
            h("span", { class: "vp-actor", text: r.label }),
            h("div", { class: "vp-who" }, kind, who, count, other),
            h("div", { class: "vp-sexwrap" }, h("span", { class: "dim", text: "Sex" }), seg),
            !editing && rows.length > 1 ? h("div", { class: "vp-sexwrap" }, h("span", { class: "dim", text: "Role" }), doms) : null,
            rows.length > 1 ? h("button", { class: "x", text: "Remove",
              disabled: isPlayer(current || main, r.role),
              title: isPlayer(current || main, r.role) ? "The player stays in this story" : "Leave this actor out", onclick: () => {
              rows.splice(i, 1);
              if (r.role && placement.order) placement.order = placement.order.filter((role) => role !== r.role);
              drawRows(); refresh(); } }) : null,
            hint));
        });
      }
      const focusRow = (i) => setTimeout(() => { const f = list.querySelectorAll(".vp-kind")[i]; const b = f && f.querySelector(".on"); if (b) b.focus(); }, 0);
      const focusWho = (i) => setTimeout(() => { const f = list.querySelectorAll(".vp-row")[i]; const s = f && f.querySelector("select:not([hidden])"); if (s) s.focus(); }, 0);
      const focusSex = (i, v) => setTimeout(() => { const s = list.querySelectorAll(".vp-sex")[i]; const b = s && s.querySelector(".on"); if (b) b.focus(); }, 0);
      function appendActor() {
        const r = actorRoles(editing ? sid : mainId, Math.max(rows.length + 1, originalCount)).find((role) => role && !rows.some((row) => row.role === role)) || null;
        rows.push({ label: roleLabel(r, rows.length), role: r, type: "npc", sex: "*", dom: "" });
        drawRows(); refresh();
        if (editing) positionList.lastElementChild?.querySelector("select")?.focus();
        else focusRow(rows.length - 1);
      }
      const addRow = h("button", { class: "add", text: "Add an actor", onclick: appendActor });
      drawRows();

      go.onclick = () => {
        if (clash()) return;
        const v = value();
        if (editing) {
          const s = all()[sid], was = s.pairing;
          const changedPairing = pairingChanged();
          const reduced = removedRoles().length > 0;
          if (isMain && reduced) keepInherited(sid);
          if (changedPairing) s.pairing = v;
          savePlacement(s);
          if (reduced) dropLeftOut(s, sid);
          ctx.changed(sid);
          // a version whose id was made from its old name follows the new name
          const slugOf = (p) => name(p).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
          const oldId = mainId + "-" + slugOf(was);
          if (changedPairing && !isMain && slugOf(was) !== slugOf(v) && (sid === oldId || sid === ctx.scopedId(oldId))) {
            const to = ctx.freeId(mainId + "-" + slugOf(v));
            if (!ctx.renameScript(sid, to)) Store.select(to);
          }
        } else {
          const vs = clone(main);
          CheckCore.INHERITED.forEach((k) => delete vs[k]);
          delete vs.versionOf; delete vs.pairing;
          const sc = Object.assign({ versionOf: mainId, pairing: v }, vs);
          saveDominant(sc, mainId);
          dropLeftOut(sc, mainId);
          const slug = name(v).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "version";
          const id = ctx.freeId(mainId + "-" + slug);
          if (mainAny && setMain && mainGuess()) { main.pairing = mainGuess(); ctx.changed(mainId); }
          ctx.insertAfterMembers(mainId, id, sc);
          mode = ""; rows = [];
          ctx.changed(id); Store.select(id); ctx.rerender();
          return;
        }
        mode = ""; rows = []; ctx.rerender();
        ctx.refreshStory();
      };
      const anyBtn = editing && isMain && eff(sid).pairing != null
        ? h("button", { class: "link", text: "Make it for anyone (no check)", title: "Remove the pairing: the story plays with any actors, any number",
          onclick: () => { delete all()[sid].pairing; mode = ""; rows = []; ctx.changed(sid); ctx.rerender(); } }) : null;

      const box = h("section", { class: "vpanel", "aria-label": editing ? "Who this is for" : "New version" },
        h("h3", { text: editing ? "Cast" : "New version: who is it for?" }),
        editing ? null : h("p", { class: "dim", text: "The new version starts as a copy of the main story's scene steps and lines. OStim VN fits actors to the scene and assigns actors marked Lead to the scene’s Lead slots." }),
        positionPanel,
        editing ? h("details", { class: "vp-pairing" }, h("summary", { text: "Pairing · who can play" }), list, addRow) : [list, addRow],
        mainAny ? mainRow : null,
        h("div", { class: "vp-foot" }, h("span", { class: "dim", text: editing ? "Name: " : "This version: " }), nameEl, note, h("span", { class: "grow" }), anyBtn, go,
          h("button", { text: "Cancel", onclick: close })));
      box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } });
      refresh();
      return box;
    }

    return { strip, open, close, canAddActor, addActor, isOpen: () => !!mode };
  };
})();
