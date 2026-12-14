/* Build mode: the script settings inside the header card (who, when, only if, scene setup, flags). docs/api.md has
   the meaning of each field. BuildSettings.summary(script) -> chips for the folded card; BuildSettings.form(script, ctx). */
(function () {
  "use strict";
  const { h, clear, mapEditor } = BuildUtil;
  const TRIGGERS = [
    ["scene", "When its start scene plays", "Any OStim scene in the start scene step's scene can pick this story."],
    ["manual", "From the panel", "Offered on the scene panel's Play list."],
    ["quest", "When a quest or mod starts it", "Started from Papyrus (OStimVN.StartScript)."],
    ["test", "Dev test only", "Only OSVTest / OSVCall start it; never on the Play list."],
  ];
  const hasAudience = (s) => s.watch === true || Object.keys(s.cast || {}).some((role) =>
    /^(onlooker|bystander|watcher|spectator|audience)s?(?:$|[_0-9-])/i.test(role));
  const DEFAULT_TRIGGER = "manual";   // docs/versions.md section 1

  let nextCastList = 0;

  function castCharacter(c, changed) {
    const list = h("datalist", { id: "bl-chars-" + ++nextCastList });
    const id = h("input", { class: "v", placeholder: "Name or NPC id", "aria-label": "Character", list: list.id, value: c.id || "",
      title: 'Type a name, "player", or an NPC id such as Skyrim.esm|01347B.' });
    const who = h("span", { class: "dim charname", "aria-live": "polite" });
    let timer, request = 0;
    function note(text, invalid = false) {
      who.textContent = text;
      who.classList.toggle("bad", invalid);
      id.setAttribute("aria-invalid", String(invalid));
    }
    function save(value) {
      if (value === (c.id || "")) return;
      if (value) c.id = value;
      else delete c.id;
      changed();
    }
    async function lookup(commit = false) {
      clearTimeout(timer);
      const asked = id.value.trim(), lower = asked.toLowerCase(), token = ++request;
      clear(list);
      if (!asked) { note(""); return; }
      if (lower === "player") {
        if (commit) { id.value = "player"; save("player"); }
        note("The player");
        return;
      }
      const isId = CheckCore.CHAR_ID.test(asked);
      if (asked.includes("|") && !isId) { note("Invalid NPC id. Use a plugin name, |, and six hexadecimal digits.", true); return; }
      note("Searching…");
      try {
        const result = await Store.findNpcs(asked, isId ? 1 : 40);
        if (token !== request || asked !== id.value.trim() || !id.isConnected) return;
        const hits = result.list;
        const exact = hits.filter((npc) => (isId ? npc.id : npc.name).toLowerCase() === lower);
        const demo = result.source.startsWith("Demo data") ? " (demo data)" : "";
        if (exact.length === 1 && (isId || commit)) {
          if (commit) { id.value = exact[0].id; save(exact[0].id); }
          note(exact[0].name + " · " + BuildUtil.npcDetails(exact[0]) + demo);
        } else if (hits.length && !isId) {
          for (const npc of hits) list.append(h("option", { value: npc.id, label: [npc.name, BuildUtil.npcDetails(npc)].join(" · ") + demo }));
          note("Choose a match" + demo, commit);
        } else {
          note("No match in load order" + demo + ". Check the spelling or type the NPC id.", true);
        }
      } catch (e) {
        if (token === request && asked === id.value.trim()) note(e.message, !isId);
      }
    }
    id.oninput = () => {
      clearTimeout(timer); request++;
      const value = id.value.trim();
      // Keep the data and field in sync even if an edit needs correcting.
      save(value);
      if (!value || value.includes("|") || value.toLowerCase() === "player") {
        lookup(CheckCore.CHAR_ID.test(value));
      } else {
        clear(list); note("Searching…");
        timer = setTimeout(lookup, 200);
      }
    };
    id.onchange = () => lookup(true);
    id.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) lookup(true);
    });
    if (c.id) lookup();
    return h("div", { class: "cast-character" }, id, list, who);
  }

  function summary(s) {
    const out = [];
    const tr = [].concat(s.trigger == null ? [DEFAULT_TRIGGER] : s.trigger);
    const anyone = !Object.values(s.cast || {}).some((c) => c && c.id);
    const id = Object.entries(Store.scripts()).find(([, story]) => story === s)?.[0] || Store.state.scriptId;
    const all = Store.scripts(), main = all[id]?.versionOf || id;
    const joined = !BuildUtil.questStartsFor(s, id).length && Object.values(all).some((story) =>
      Object.values(story?.beats || {}).some((b) => b?.then?.join === true && b.then.story === main));
    out.push(["Plays", tr.map((t) => ({ scene: "with its start scene", manual: anyone ? "from the panel, with any partner" : "from the panel", quest: joined ? "when the player joins" : "from a quest", test: "as a dev test" }[t] || t)).join(", ")]);
    if (s.public === true || hasAudience(s)) out.push(["Audience", "Public"]);
    const roles = Object.keys(s.cast || {});
    if (roles.length) out.push(["Cast", roles.map((r) => BuildUtil.roleName(s, r, Store.state.scriptId)).join(", ")]);
    const gates = BuildUtil.requirementWords(s, Store.state.scriptId);
    if (gates.length) out.push(["Conditions", gates.join(", ")]);
    if (s.priority != null) out.push(["Priority", String(s.priority)]);
    return out;
  }

  function audience(s, changed, version = false) {
    const options = version ? [["", "Use the main story's setting"], ["false", "Private"], ["true", "Public"]] :
      [["", "Private"], ["true", "Public"]];
    const value = s.public === true ? "true" : version && s.public === false ? "false" : "";
    const select = h("select", { "aria-label": "Audience", onchange: () => {
      if (select.value === "") delete s.public;
      else s.public = select.value === "true";
      changed();
    } }, options.map(([key, label]) => h("option", { value: key, text: label, selected: key === value })));
    return h("label", { class: "set-row" }, h("span", { class: "set-lbl", text: "Audience" }), select,
      h("span", { class: "help", text: "Choose Public if nearby witnesses should stay. Watch stories and cast roles such as onlooker keep their audience automatically." }));
  }

  function conditions(s, id, ch) {
    const row = (label, ...kids) => h("label", { class: "set-row" }, h("span", { class: "set-lbl", text: label }), ...kids);
    const name = (role) => BuildUtil.roleName(s, role, id);
    const touch = () => {
      const inherited = s.versionOf && Store.scripts()[s.versionOf]?.requires;
      if (s.requires && !Object.keys(s.requires).length && !Object.keys(inherited || {}).length) delete s.requires;
      ch();
    };
    const mk = () => (s.requires = s.requires || {});
    const R = s.requires || {};
    const roles = () => ["player", ...CheckCore.castRoles(s), ...(!s.watch && !CheckCore.castRoles(s).length ? ["partner"] : [])];
    const roleKeys = () => roles().map((r) => [r, name(r)]);
    const map = (key, label, opts) => h("div", { class: "set-map", "data-condition": key }, h("div", { class: "set-lbl", text: label }),
      mapEditor(Object.assign({ get: () => s.requires && s.requires[key], make: () => (mk()[key] = {}), drop: () => { delete s.requires[key]; }, onChange: touch, addLabel: "Add" }, opts)));
    const followers = new Set([].concat(R.follower || []));
    const followerRows = [...new Set([...roles().filter((r) => r !== "player"), ...followers])].map((role) =>
      h("label", { class: "chk" }, h("input", { type: "checkbox", checked: followers.has(role), onchange: (e) => {
        if (e.target.checked) followers.add(role); else followers.delete(role);
        if (followers.size) mk().follower = typeof R.follower === "string" && followers.size === 1 ? [...followers][0] : [...followers];
        else if (s.requires) delete s.requires.follower;
        touch();
      } }), name(role) + " follows the player"));
    const hours = BuildUtil.hours(R.hour, (value) => {
      if (value) mk().hour = value; else if (s.requires) delete s.requires.hour;
      touch();
    });
    const one = (key, ph) => { const i = h("input", { class: "v", value: R[key] || "", placeholder: ph, oninput: () => { if (i.value) mk()[key] = i.value; else delete mk()[key]; touch(); } }); return i; };
    // where the player is (requires.where): one kind of place (more by hand), inside or out, not sneaking
    const W = R.where || {}, setW = (k, v) => { const w = Object.assign({}, (s.requires && s.requires.where) || {}); if (v == null) delete w[k]; else w[k] = v; if (Object.keys(w).length) mk().where = w; else if (s.requires) delete s.requires.where; touch(); };
    const pick = (aria, opts, value, on) => { const e = h("select", { "aria-label": aria }, ...opts.map(([v, t]) => new Option(t, v))); e.value = value; e.onchange = () => on(e.value); return e; };
    const placeWords = { home: "the player's home", dwelling: "someone's home", store: "a shop", guild: "a guild hall", camp: "a bandit camp" };
    const places = Array.isArray(W.places) ? W.places : [];
    const placeSel = places.length > 1 ? h("span", { class: "help", text: places.map((place) => QuestCore.CHAR.test(place) ? BuildUtil.recordName(place, "Location") : QuestCore.placeWords(place)).join(" or ") })
      : pick("Place", [["", "Anywhere"]].concat(CheckCore.WHERE_PLACES.map((p) => [p, placeWords[p] || (/^[aeiou]/.test(p) ? "an " : "a ") + p])), places[0] || "", (v) => setW("places", v ? [v] : null));
    const tri = (k, aria, yes, no) => pick(aria, [["", aria + ": either"], ["true", yes], ["false", no]], W[k] == null ? "" : String(W[k]), (v) => setW(k, v === "" ? null : v === "true"));
    const form = (o) => { let n = 0; const k = () => "Plugin.esp|" + String(n).padStart(6, "0"); while (k() in o) n++; return k(); };
    return h("div", { class: "set-sec story-conditions" },
      h("div", { class: "chks" }, followerRows), hours,
      row("Where", placeSel, tri("indoors", "Inside or out", "Indoors", "Outdoors"), tri("sneaking", "Sneaking", "While sneaking", "Not while sneaking")),
      map("flags", "OStim VN flags", { keyPh: "lydia.trust", valPh: ">=3", fresh: (o) => { let n = 1; while (("flag" + n) in o) n++; return ["flag" + n, ">=1"]; } }),
      map("rank", "Relationship rank", { keys: roleKeys, keyName: name, keyPh: "Relationship actor", valPh: ">=1", fresh: (o) => [roles().find((r) => !(r in o)) || "role", ">=1"] }),
      map("nearby", "Must be near the player", { isNum: true, keys: roleKeys, keyName: name, keyPh: "Nearby actor", valPh: "600", fresh: (o) => [roles().find((r) => !(r in o)) || "role", 600] }),
      BuildUtil.fold(s, "game conditions", { open: !!(R.quest || R.global || R.item || R.condition) },
        h("summary", { text: "Game and mod conditions" }),
        map("quest", "Quest stage", { keyPh: "Plugin.esp|000D62", valPh: ">=10", fresh: (o) => [form(o), ">=10"] }),
        map("global", "Global value", { keyPh: "Plugin.esp|000D62", valPh: ">=1", fresh: (o) => [form(o), ">=1"] }),
        map("item", "Player carries", { isNum: true, keyPh: "Plugin.esp|000D62", valPh: "1", fresh: (o) => [form(o), 1] }),
        row("Perk condition", one("condition", "Plugin.esp|000000"))),
      row("Furniture nearby", one("furniture", "bed")));
  }

  function form(s, ctx) {
    const ch = () => ctx.changed();
    const sec = (key, title, help, ...kids) => BuildUtil.fold(s, key, { class: "set-sec", "data-settings": key }, h("summary", { text: title }), help ? h("p", { class: "help", text: help }) : null, ...kids);
    const row = (label, ...kids) => h("label", { class: "set-row" }, h("span", { class: "set-lbl", text: label }), ...kids);

    // who
    function removeRole(role) {
      const id = Store.state.scriptId;
      const stories = Store.scripts();
      const affected = new Map();
      for (const [key, story] of Object.entries(stories)) {
        if (story !== s && !(story?.versionOf === id && story.cast === undefined)) continue;
        const lines = Object.values(story.beats || {}).flatMap((beat) => Array.isArray(beat?.say) ? beat.say : [])
          .filter((line) => line?.who === role);
        if (lines.length) affected.set(key, lines);
      }
      const remove = (speaker) => {
        if (Store.script() !== s || !Object.hasOwn(s.cast || {}, role)) return;
        delete s.cast[role];
        if (!Object.keys(s.cast).length) delete s.cast;
        for (const [key, lines] of affected) {
          for (const line of lines) line.who = speaker;
          if (key !== id) Store.changed(key);
        }
        ch();
        ctx.refresh();
      };
      if (!affected.size) { remove(); return; }

      const name = BuildUtil.roleName(s, role, id);
      const choices = ["player", ...Object.keys(s.cast).filter((r) => r !== role && r !== "player" && s.cast[r]?.id !== "player"), "narrator"];
      const pick = h("select", { "aria-label": "Who should say these lines?" },
        h("option", { value: "", text: "Choose a speaker…" }),
        choices.map((r) => h("option", { value: r, text: BuildUtil.roleName(s, r, id) })));
      const count = [...affected.values()].reduce((n, lines) => n + lines.length, 0);
      const confirm = h("button", { class: "primary", text: "Remove role", disabled: true });
      const dialog = BuildUtil.dialog(`Remove ${name}`, h("div", { class: "md-col" },
        h("p", { text: count === 1 ? `${name} has one line. Choose who should say it.` : `${name} has ${count} lines. Choose who should say them.` }),
        row("New speaker", pick)), [confirm, h("button", { text: "Cancel", onclick: () => dialog.close() })]);
      pick.onchange = () => { confirm.disabled = !pick.value; };
      confirm.onclick = () => { if (pick.value) { dialog.close(); remove(pick.value); } };
      pick.focus();
    }

    function cast() {
      const wrap = h("div", { class: "map" });
      function render() {
        clear(wrap);
        Object.entries(s.cast || {}).forEach(([role, c]) => {
          if (!c || typeof c !== "object") return;
          const rin = h("input", { class: "k", value: role, "aria-label": "Role name", onchange: () => {
            const nr = rin.value.trim();
            if (nr === role) { rin.value = role; return; }
            if (!CheckCore.ROLE.test(nr) || CheckCore.WHO.test(nr) || Object.hasOwn(s.cast, nr)) {
              BuildUtil.fieldError(rin, "Use a unique role name with no spaces. Start with a letter. Use a dash between words.");
              return;
            }
            ctx.renameRole(role, nr);
          } });
          const character = castCharacter(c, ch);
          const opt = h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!c.optional, onchange: (e) => { if (e.target.checked) c.optional = true; else delete c.optional; ch(); } }), "optional");
          wrap.append(h("div", { class: "row cast-row" }, h("div", { class: "cast-role-name" }, rin), character, opt,
            h("button", { class: "x", title: "Remove role", "aria-label": "Remove role", text: "×", onclick: () => removeRole(role) })));
        });
        wrap.append(h("button", { class: "add", text: "+ Add role", onclick: () => {
          s.cast = s.cast || {}; let n = 1; while (("role" + n) in s.cast) n++; s.cast["role" + n] = {}; ch(); ctx.refresh();
        } }));
      }
      render();
      return sec("cast", "Cast roles · " + (Object.keys(s.cast || {}).map((r) => BuildUtil.roleName(s, r, Store.state.scriptId)).join(", ") || "Automatic"), "Roles speak lines and can be required. A role without a character is played by whoever is in the scene.", wrap);
    }

    // when
    function when() {
      const cur = [].concat(s.trigger == null ? [DEFAULT_TRIGGER] : s.trigger);
      const boxes = TRIGGERS.map(([t, label, tip]) => h("label", { class: "chk", title: tip }, h("input", { type: "checkbox", checked: cur.includes(t), onchange: (e) => {
        const set = new Set(cur); if (e.target.checked) set.add(t); else set.delete(t);
        const list = TRIGGERS.map((x) => x[0]).filter((x) => set.has(x));
        if (!list.length) { e.target.checked = true; return; }
        if (list.length === 1) { if (!(s.trigger == null && list[0] === DEFAULT_TRIGGER)) s.trigger = list[0]; }
        else s.trigger = list;
        cur.length = 0; list.forEach((x) => cur.push(x)); ch(); ctx.refreshHead();
      } }), label));
      const pr = h("input", { type: "number", class: "num", value: s.priority == null ? "" : s.priority, placeholder: "0",
        oninput: () => { if (pr.value === "") delete s.priority; else s.priority = Number(pr.value); ch(); } });
      return sec("starts", "Starts, priority and audience" + (s.priority != null ? " · priority " + s.priority : "") + (s.public ? " · Public" : ""), null,
        h("div", { class: "chks" }, boxes.slice(0, -1)),
        BuildUtil.fold(s, "developer", {}, h("summary", { text: "Developer controls" + (cur.includes("test") ? " · Test start" : "") }), boxes.at(-1)),
        row("Priority", pr, h("span", { class: "help", text: "the highest wins when several stories match" })),
        audience(s, () => { ch(); ctx.refreshHead(); }));
    }

    // scene setup
    function setup() {
      const get = () => s.setup || {};
      const put = (k, v) => { s.setup = s.setup || {}; if (v === undefined) delete s.setup[k]; else s.setup[k] = v; if (!Object.keys(s.setup).length) delete s.setup; ch(); };
      const tri = (k, label, names) => {
        const v = get()[k];
        const sel = h("select", { "aria-label": label, onchange: () => put(k, sel.value === "" ? undefined : sel.value === "true") },
          (names || [["", "OStim default"], ["true", "Yes"], ["false", "No"]]).map(([val, t]) => h("option", { value: val, text: t, selected: String(v == null ? "" : v) === val })));
        return row(label, sel);
      };
      const f = get().furniture;
      const fmode = f === false ? "false" : f && typeof f === "object" ? "type" : "none";
      const fsel = h("select", { onchange: () => {
        if (fsel.value === "none") put("furniture", undefined); else if (fsel.value === "false") put("furniture", false);
        else put("furniture", { type: "bed" }); ctx.refresh();
      } }, [["none", "OStim default"], ["false", "No furniture"], ["type", "Use furniture"]].map(([v, t]) => h("option", { value: v, text: t, selected: v === fmode })));
      const fx = [];
      if (fmode === "type" && !CheckCore.isBedSnap(f)) {
        const ft = h("input", { class: "v", value: f.type || "", placeholder: "bed", "aria-label": "Furniture type", oninput: () => { f.type = ft.value; ch(); } });
        const fr = h("input", { type: "number", class: "num", value: f.radius == null ? "" : f.radius, placeholder: "radius", "aria-label": "Search radius", oninput: () => { if (fr.value === "") delete f.radius; else f.radius = Number(fr.value); ch(); } });
        const fq = h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!f.required, onchange: (e) => { if (e.target.checked) f.required = true; else delete f.required; ch(); } }), "required");
        fx.push(ft, fr, fq);
      }
      const [snapBox, snapRadius] = BuildUtil.bedSnapControl(f, (v) => { put("furniture", v); ctx.refresh(); });
      return sec("setup", "Scene setup · " + BuildUtil.placeName(f) + " · " + clothesAtStart(s), "How the OStim scene is built when this story starts it (quest and panel starts).",
        row("Furniture", fsel, ...fx),
        h("div", { class: "set-row" }, h("span", { class: "set-lbl" }), snapBox, snapRadius),
        tri("undress", "Clothes at the start", [["", "OStim's setting"], ["true", "Take everything off"], ["false", "Keep them on (OStim takes nothing off, all scene)"]]), tri("auto", "OStim auto mode"), tri("postDialogue", "OStim dialogue after"));
    }

    // the seat (API 5, ostimvn-core docs/api.md section 12 "Seat and focus"): the player's in a watch story; in a
    // player story that a swap leads to, the seat of the actor who left the scene (setup.seat.who)
    function seatSection() {
      const id = Store.state.scriptId, all = Store.scripts();
      const swapBeat = Object.values(all).flatMap((x) => Object.values(x?.beats || {})).find((b) => b?.then?.swap != null && b.then.story === id);
      const swapIn = !!swapBeat;
      const v = CheckCore.seatOf(s);
      if (!s.watch && !v && !swapIn) return null;
      const npc = !s.watch;
      const roles = CheckCore.castRoles({ ...s, setup: { ...s.setup, seat: undefined } });
      const put = (seat) => {
        s.setup = s.setup || {};
        if (seat) s.setup.seat = seat; else delete s.setup.seat;
        if (!Object.keys(s.setup).length) delete s.setup;
        ch(); ctx.refresh();
      };
      const fresh = () => ({ who: npc ? (roles.includes(swapBeat?.then.swap) ? swapBeat.then.swap : roles[0] || "") : "player", furniture: "chair", scene: { ...BuildUtil.SEAT_SCENES } });
      const name = (r) => BuildUtil.roleName(s, r, id);
      const summary = !v ? (npc ? "not set" : "the player stands") : (npc ? name(v.who) + " sits" : "the player sits") + " · " + BuildUtil.seatPlace(v);
      const on = h("input", { type: "checkbox", checked: !!v, onchange: (e) => put(e.target.checked ? fresh() : null) });
      const kids = [h("label", { class: "chk" }, on, npc ? "The actor who leaves the scene in a swap sits down" : "The player sits down near the actors")];
      if (v) {
        if (npc) {
          const who = h("select", { "aria-label": "Who sits", onchange: () => { v.who = who.value; ch(); ctx.refresh(); } },
            [...new Set([...roles, ...(v.who ? [v.who] : [])])].map((r) => h("option", { value: r, text: name(r), selected: r === v.who })));
          kids.push(row("Who sits", who, h("span", { class: "help", text: "This actor takes the seat when the player takes their place in the scene." })));
        }
        const furniture = CheckCore.seatFurniture(v);
        const fsel = h("select", { "aria-label": "Seat furniture", onchange: () => { if (fsel.value === "chair") delete v.furniture; else v.furniture = fsel.value; if (fsel.value === "none") delete v.summon; ch(); ctx.refresh(); } },
          [["chair", "A chair (a bench if no chair is free)"], ["bench", "A bench"], ["none", npc ? "None: the actor stands aside" : "None: the player stands"]]
            .map(([k, t]) => h("option", { value: k, text: t, selected: k === furniture })));
        kids.push(row("Furniture", fsel));
        if (furniture !== "none") {
          const scene = v.scene;
          const value = (sex) => typeof scene === "string" ? scene : scene && typeof scene === "object" ? scene[sex] || "" : "";
          const pick = (sex) => (sceneId) => {
            const map = typeof scene === "string" ? { M: scene, F: scene } : { ...(scene && typeof scene === "object" ? scene : {}) };
            if (sceneId) map[sex] = sceneId; else delete map[sex];
            if (Object.keys(map).length) v.scene = map; else delete v.scene;
          };
          const chip = (sex, label) => BuildUtil.seatSceneButton({ script: s, beatId: s.start, label, sex, furniture, value: value(sex), pick: pick(sex), changed: ch, done: () => ctx.refresh() });
          kids.push(h("div", { class: "set-row seat-scenes" }, h("span", { class: "set-lbl", text: "Opening scene" }), h("div", { class: "v seat-chips" }, chip("M", "Man"), chip("F", "Woman")),
            h("span", { class: "help", text: npc ? "Picked by the seated actor's sex." : "Picked by the player's sex." })));
          const undress = v.undress === true || v.undress === "all" ? "all" : Array.isArray(v.undress) && v.undress.length === 1 ? String(v.undress[0]) : typeof v.undress === "string" ? v.undress : v.undress == null || v.undress === false ? "" : "custom";
          const usel = h("select", { "aria-label": "Clothes on the seat", onchange: () => {
            if (usel.value === "") delete v.undress; else if (usel.value === "all") v.undress = true; else if (usel.value !== "custom") v.undress = [usel.value];
            ch();
          } }, [["", "Keep them on"], ["all", "Take everything off"], ["top", "Take off the top"], ["bottom", "Take off the bottom"], ...(undress === "custom" ? [["custom", "As set in the file"]] : [])]
            .map(([k, t]) => h("option", { value: k, text: t, selected: k === undress })));
          kids.push(row("Clothes", usel));
          if (!npc) {
            kids.push(h("label", { class: "chk", title: "Checked: with no free chair or bench near, a chair is conjured (a spell flash) between the player and the actors, and it fades away when the seat ends. Unchecked: the player looks for a free seat only." },
              h("input", { type: "checkbox", checked: v.summon === true, onchange: (e) => { if (e.target.checked) v.summon = true; else delete v.summon; ch(); ctx.refresh(); } }), "Conjure a chair if none is free"));
            kids.push(h("label", { class: "chk", title: "Checked: with no free seat the story ends with a message. Unchecked: the player stays standing and the story plays as a plain watch." },
              h("input", { type: "checkbox", checked: v.required === true, onchange: (e) => { if (e.target.checked) v.required = true; else delete v.required; ch(); } }), v.summon === true ? "Only start if a seat is free or conjured" : "Only start if a seat is free"));
            const radius = h("input", { type: "number", class: "num", min: 1, value: v.radius == null ? "" : v.radius, placeholder: "1500", "aria-label": "Seat search radius",
              oninput: () => { if (radius.value === "") delete v.radius; else v.radius = Number(radius.value); ch(); } });
            const ref = h("input", { class: "v", value: v.ref || "", placeholder: "Plugin.esp|000000", "aria-label": "A placed chair or bench",
              oninput: () => { if (ref.value.trim()) v.ref = ref.value.trim(); else delete v.ref; ch(); } });
            kids.push(BuildUtil.fold(s, "seat search", { open: v.radius != null || v.ref != null }, h("summary", { text: "Where to look" + (v.radius != null ? " · " + v.radius + " units" : "") + (v.ref ? " · a placed seat" : "") }),
              row("Radius", radius, h("span", { class: "help", text: "Around the first actor, in game units. Default 1500." })),
              row("Placed seat", ref, h("span", { class: "help", text: "Optional: one chair or bench by its reference." }))));
          }
        }
      }
      const help = npc ? "When a watch story's ending swaps places, this actor goes to the player's seat. The camera shows the scene by default."
        : "The player sits in a scene of their own while the actors play. The camera shows the actors by default; a scene step's Seat row can turn it to the player.";
      return sec("seat", "Seat · " + summary, help, ...kids);
    }

    // the whole story: moans, and where a climax leads (view/js/actions.js, docs/reference.md section 9d)
    function during() {
      const who = ["everyone", "player"].concat(Object.keys(s.cast || {}).filter((r) => r !== "player"), ["partner", "partner2"]);
      const name = (w) => w === "everyone" ? "Anyone" : BuildUtil.roleName(s, w, Store.state.scriptId);
      const m = s.mute, custom = m != null && typeof m === "object";
      const msel = h("select", { "aria-label": "Moans", disabled: custom, onchange: () => { if (msel.value === "") delete s.mute; else s.mute = true; ch(); } },
        [["", "as OStim plays them"], ["true", "muted for everyone"]].map(([v, t]) => h("option", { value: v, text: t, selected: String(m === true ? true : "") === v })));
      const moans = row("Moans", msel, custom ? h("span", { class: "dim", text: "per actor: " + Object.entries(m).map(([w, v]) => name(w) + (v ? " muted" : " on")).join(", ") }) : null);
      const wrap = h("div", { class: "map" });
      function render() {
        clear(wrap);
        const oc = s.onClimax && typeof s.onClimax === "object" && !Array.isArray(s.onClimax) ? Object.entries(s.onClimax) : [];
        const write = () => { if (!oc.length) delete s.onClimax; else { s.onClimax = {}; oc.forEach(([w, t]) => { s.onClimax[w] = t; }); } ch(); };
        const beats = Object.keys(s.beats || {});
        oc.forEach((e, i) => {
          const wsel = h("select", { "aria-label": "Story climax: who", onchange: () => { e[0] = wsel.value; write(); } },
            who.concat(who.includes(e[0]) ? [] : [e[0]]).map((w) => h("option", { value: w, text: name(w), selected: w === e[0] })));
          const bsel = h("select", { "aria-label": "Story climax: scene step", onchange: () => { e[1] = bsel.value; write(); } },
            beats.concat(beats.includes(e[1]) ? [] : [e[1]]).map((b) => h("option", { value: b, text: BuildUtil.beatLabel(s, b), selected: b === e[1] })));
          wrap.append(h("div", { class: "row" }, wsel, h("span", { class: "dim", text: "climaxes → go to" }), bsel,
            h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove", onclick: () => { oc.splice(i, 1); write(); render(); } })));
        });
        wrap.append(h("button", { class: "add", text: "+ When someone climaxes", onclick: () => {
          const free = who.find((w) => !oc.some((e) => e[0] === w)); if (!free || !beats.length) return;
          oc.push([free, beats[beats.length - 1]]); write(); render();
        } }));
      }
      render();
      return sec("playback", "Playback · " + ([s.mute && "Moans changed", s.onClimax && "Climax destinations"].filter(Boolean).join(" · ") || "defaults"), "For every scene step. A scene step's own Actors row comes first.", moans, wrap);
    }

    function flags() {
      return sec("flags", "Ending flags · " + (Object.entries(s.sets || {}).map(([k, v]) => `${k} ${v}`).join(", ") || "none"), "Changes OStim VN flags when the story reaches an end (completed): +1, -1 or a number.",
        mapEditor({ get: () => s.sets, make: () => (s.sets = {}), drop: () => delete s.sets, sets: true, keyPh: "flag", valPh: "+1", addLabel: "Add flag",
          fresh: (o) => { let n = 1; while (("flag" + n) in o) n++; return ["flag" + n, "+1"]; }, onChange: ch }));
    }

    const id = Store.state.scriptId;
    const linked = window.QuestMode?.storyStarts(id) || [];
    const gates = BuildUtil.requirementWords(CheckCore.effective(Store.scripts(), s), id);
    const title = "Conditions · " + (gates.length ? gates.join(", ") : "none");
    const gatesEntry = sec("conditions", title, "These conditions apply wherever the story starts.",
      linked.length ? h("div", { class: "chks" }, linked.map((start, index) =>
        h("button", { text: index ? "Open “" + start.label + "” in Quests" : `Used by ${linked.length} ${linked.length === 1 ? "start" : "starts"} · open in Quests`,
          onclick: () => QuestMode.openConditions(start.quest, start.start, id) }))) : conditions(s, id, ch));
    return h("div", { class: "set-grid" }, gatesEntry, when(), cast(), setup(), seatSection(), during(), flags());
  }

  function clothesAtStart(s) {
    return s.setup?.undress === true ? "take everything off" : s.setup?.undress === false ? "keep clothes on" : "use OStim’s setting";
  }

  window.BuildSettings = { summary, form, audience, conditions, clothesAtStart };
})();
