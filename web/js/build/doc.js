/* Build mode: the script as a document. A header card (title, settings), then the beats in story order: each with its
   scene, its dialogue as rows, and how it ends (continues, choices, or the end). Edits go into the Store's live objects.
   Every text is edited in the mod's main language (Store.state.lang); translations are made on the Translate screen
   (js/translate/translate.js).
   BuildDoc(el, ctx) -> { render(), renderBeat(id), problems(items), scrollTo(beatId, focus) } */
(function () {
  "use strict";
  const { h, clear, textIn, putText } = BuildUtil;
  const EMOTIONS = ["default", "happy", "sad", "shy", "surprised", "angry", "aroused", "pleasure", "flustered", "pout", "tired", "thinking", "laugh", "smug"];

  window.BuildDoc = function (el, ctx) {
    let settingsOpen = false;
    let returnFromPlay = null;
    Store.on("mode", (mode) => {
      if (mode !== "build" || !returnFromPlay) return;
      const saved = returnFromPlay;
      returnFromPlay = null;
      requestAnimationFrame(() => {
        if (Store.script() !== saved.story || Store.state.beatId !== saved.beat) return;
        el.scrollTop = saved.scroll;
        el.querySelector(`[data-beat="${CSS.escape(saved.beat)}"] .bh > .play`)?.focus({ preventScroll: true });
      });
    });
    const lang = () => Store.state.lang;
    const script = () => Store.script();

    // ------------------------------------------------------------ text fields
    // a text field for owner[key] in the main language
    function textField(owner, key, o) {
      o = o || {};
      const L = lang(), multi = o.multi !== false;
      const inp = h(multi ? "textarea" : "input", { class: "t " + (o.cls || ""), rows: multi ? 1 : null, value: textIn(owner[key], L), lang: L, spellcheck: true,
        placeholder: o.ph || "", "aria-label": o.label || key,
        "data-key": o.key || "" });
      inp.addEventListener("input", () => {
        // a newline typed with Shift+Enter (or pasted) stays in the text; Enter alone adds the next line row
        putText(owner, key, L, multi ? inp.value.replace(/\r\n?/g, "\n") : inp.value, { optional: o.optional });
        if (o.dialogue) ReviewKey.assignId(owner);
        if (multi) grow(inp);
        const section = o.dialogue && inp.closest("section.beat");
        if (section) section.querySelector(".step-label").textContent = BuildUtil.beatLabel(script(), section.dataset.beat);
        ctx.changed(o.texty !== false);
      });
      const wrap = h("div", { class: "tf" + (o.wrapCls ? " " + o.wrapCls : "") },
        o.lead ? h("span", { class: "lead", text: o.lead }) : null, inp);
      wrap.input = inp;
      return wrap;
    }
    function grow(ta) { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; }
    function growAll(root) { root.querySelectorAll("textarea.t").forEach(grow); }

    // ------------------------------------------------------------ speakers
    function speakers(s, cur) {
      const list = [...speakerRoles(s), "narrator"];
      if (cur && !list.includes(cur)) {
        const alias = BuildUtil.partnerRole(s, cur);
        const i = list.indexOf(alias);
        if (i >= 0 && s.cast?.[alias]?.id) list[i] = cur;
        else list.push(cur);
      }
      return list;
    }
    function whoClass(s, who) {
      if (who === "player") return "w-player";
      if (who === "narrator") return "w-narr";
      const others = Object.keys(s.cast || {}).filter((r) => r !== "player").concat(["partner", "partner2", "partner3"]);
      const i = others.indexOf(who);
      return "w-" + (i < 0 ? 4 : i % 4);
    }
    function speakerRoles(s) {
      const cast = CheckCore.castRoles(s);
      const opening = CheckCore.firstScene(s, Store.state.scenes);
      const count = CheckCore.pairingSlots(s.pairing)?.length || opening?.[1].actors?.length || 2;
      const unassigned = Array.from({ length: Math.max(0, count - Number(!s.watch) - cast.length) }, (_, i) => {
        const index = cast.length + i + 1;
        return index === 1 ? "partner" : "partner" + index;
      });
      return [...new Set(["player", ...Object.keys(s.cast || {}), ...unassigned])];
    }
    const whoLabel = (w, s = script()) => BuildUtil.roleName(CheckCore.effective(Store.scripts(), s), w, Store.state.scriptId);

    // ------------------------------------------------------------ beat pickers
    function beatSelect(s, value, onpick, selfId) {
      const order = BuildUtil.storyOrder(s).order;
      const sel = h("select", { class: "bsel", "aria-label": "Scene step" },
        !value || s.beats[value] ? null : h("option", { value, text: "Missing step", selected: true }),
        order.map((id) => h("option", { value: id, selected: id === value, text: BuildUtil.beatLabel(s, id, order) + (id === selfId ? " (this scene step)" : "") })),
        h("option", { value: "\u0000new", text: "New scene step…" }));
      sel.onchange = () => {
        if (sel.value === "\u0000new") { const id = ctx.newBeat(selfId); onpick(id); ctx.structural(id); return; }
        onpick(sel.value); ctx.structural();
      };
      return sel;
    }

    // ------------------------------------------------------------ scene chip
    function sceneChip(s, bid, b) {
      const prev = BuildUtil.prevScene(s, bid);
      const tags = [];
      let name;
      if (b.scene) {
        const sc = Store.state.scenes[b.scene];
        name = BuildUtil.sceneName(b.scene);
        if (!sc) tags.push(h("span", { class: "tag bad", text: "not in the scene list" }));
        else {
          const base = BuildUtil.isBase(b.scene);
          tags.push(h("span", { class: "tag" + (base ? " ok" : ""), text: base ? "Base OStim" : "Animation pack" }));
          if (sc.preview) tags.push(h("span", { class: "tag", text: "3D preview" }));
        }
        const slots = BuildUtil.slotTag(b.scene);
        if (slots) {
          const pairing = BuildUtil.pairingOf(s), fit = BuildUtil.sceneFits(b.scene, s);
          tags.push(h("span", { class: "tag" + (fit === false ? " bad" : ""), title: fit === false ? `Doesn't fit who this is for (${BuildUtil.pairingName(pairing)})` : "Who the scene is for, slot by slot", text: slots }));
        }
        const df = BuildUtil.sceneFurniture(b.scene), mis = sc ? CheckCore.furnitureMismatch(BuildUtil.storyFurniture(s), df) : "";
        if (df || mis) tags.push(h("span", { class: "tag furn" + (mis ? " bad" : ""), title: mis ? "This scene " + mis : "The scene is on furniture",
          text: (df ? "on a " + BuildUtil.furnitureName(df) : "no furniture") + (mis ? ": doesn't fit the place" : "") }));
        const r = BuildUtil.reach(prev && prev.scene, b.scene);
        if (r.label && r.kind !== "same") tags.push(h("span", { class: "tag r-" + r.kind, title: r.tip || "", text: r.label }));
        for (const id of [].concat(b.fallback || [])) tags.push(h("span", { class: "tag", title: id, text: "Stand-in: " + BuildUtil.sceneName(id) }));
      } else name = prev ? "Stays in " + BuildUtil.sceneName(prev.scene) : "No scene";
      if (b.speed != null) tags.push(h("span", { class: "tag", text: "speed " + b.speed }));
      const own = !!b.scene;
      const btn = h("button", { class: "chip" + (own ? "" : " none"), title: (b.scene || "No scene of its own: the OStim scene stays where it is") + "\nClick to pick the scene for this scene step",
        "aria-haspopup": "dialog", "data-key": bid + ":scene" },
        h("span", { class: "chip-k", text: "Scene" }), own || prev ? h("span", { class: "chip-n", text: name }) : null, tags,
        h("span", { class: "chip-act", text: own ? "Change" : "Pick a scene" }));
      btn.onclick = () => BuildScenePick.open(btn, { script: s, beatId: bid, beat: b, changed: () => ctx.changed(), done: (selected) => {
        ctx.structural(null, selected && b.say?.length ? bid + ":line:0" : bid + ":scene");
        if (selected && !b.say?.length) document.querySelector(`#beat-${CSS.escape(bid)} .add-line`)?.focus();
        window.Autosave?.flush();
      } });
      return btn;
    }

    // The checker walks every branch, including jumps and loops. A null order means the
    // original seating, which can depend on the actors and the opening scene's Lead.
    function positions(paths) {
      const s = script();
      if (!s) return;
      const story = CheckCore.effective(Store.scripts(), s);
      const roles = BuildUtil.positionRoles(story, true);
      const speaker = BuildUtil.questSpeaker(story, Store.state.scriptId);
      const slots = CheckCore.sceneSlots(CheckCore.firstScene(story, Store.state.scenes)?.[1]);
      const count = paths?.count || roles.length;
      const actors = roles.slice();
      if (actors.length === 1 && speaker && !story.watch) actors.push("partner");
      const seated = BuildUtil.castSeating(story, actors, slots, speaker).order;
      const opening = seated ? seated.map((i) => actors[i]) : actors;
      // Keep required actors when optional cast members outnumber the available slots.
      while (opening.length > count) {
        const extra = opening.findLastIndex((r) => story.cast?.[r]?.optional);
        if (extra < 0) break;
        opening.splice(extra, 1);
      }
      const canonical = (r) => story.cast?.[r]?.id === "player" ? "player" : r;
      const choices = roles.map(canonical);
      const name = (r) => BuildUtil.roleName(story, r, Store.state.scriptId);
      for (const old of el.querySelectorAll(".beat-positions")) {
        const bid = old.closest("section.beat").dataset.beat, b = s.beats[bid];
        if (!b) continue;
        const explicit = Object.hasOwn(b, "positions");
        const row = h("div", { class: "beat-positions" },
          h("button", { class: "link", text: "Cast positions and Lead", onclick: ctx.editPairing }),
          explicit && h("strong", { text: "Positions set here" }));
        const incoming = paths?.incoming.get(bid) || new Map([[null, [b.scene]]]);
        const variants = new Map();
        for (const [order, scenes] of incoming) for (const sid of scenes) {
          const data = CheckCore.findScene(Store.state.scenes, sid)?.[1];
          const middle = window.OsvSceneDesc?.middleSlot(data);
          const scene = CheckCore.sceneSlots(data);
          const current = (order || opening).map(canonical);
          const labels = current.map((r, i) => name(r) + (i === middle ? " · Middle" : "") + (scene[i]?.dom ? " · Lead" : ""));
          variants.set(JSON.stringify([current, labels]), labels);
        }
        if (variants.size > 1) row.append("Depends on path");
        let first = true;
        for (const labels of variants.values()) {
          if (!first) row.append("or");
          row.append(h("span", { class: "slot-order" }, labels.map((text) => h("span", { class: "tag", text }))));
          first = false;
        }
        function save(order, focus) {
          if (order) b.positions = order;
          else delete b.positions;
          ctx.positionsChanged();
          ctx.focusKey(bid + ":positions:" + focus);
        }
        const button = (text, key, onclick) => h("button", { class: "link", text, "data-key": bid + ":positions:" + key, onclick });
        const current = (incoming.keys().next().value || opening).map(canonical);
        const editable = roles.length >= count && current.length === count && count > 1;
        if (editable) {
          if (!explicit) row.append(button("Change positions here", "edit", () => save(current, 0)));
          if (count === 2 && incoming.size === 1) row.append(button("Swap", "swap", () => save(current.slice().reverse(), "swap")));
          if (explicit) {
            const picks = h("div", { class: "slot-order" });
            current.forEach((role, i) => {
              const select = h("select", { "data-key": bid + ":positions:" + i },
                choices.map((value) => h("option", { value, text: name(value), selected: value === role })));
              select.onchange = () => {
                const next = current.slice(), other = next.indexOf(select.value);
                if (other !== -1) next[other] = role;
                next[i] = select.value;
                save(next, i);
              };
              picks.append(h("label", {}, "Slot " + (i + 1) + " ", select));
            });
            row.append(picks);
          }
        } else if (count > roles.length && count > 1) row.append("Add the missing actors in Cast positions and Lead to change positions here.");
        if (explicit) row.append(button("Clear positions", "edit", () => save(null, "edit")));
        // Keep keyboard focus across checks, even when two roles have the same display name.
        row.dataset.order = JSON.stringify(current);
        if (!old.isEqualNode(row)) old.replaceWith(row);
      }
    }

    function conditionNote(owner) {
      return Object.hasOwn(owner, "requires")
        ? h("span", { class: "beat-condition", text: "Conditions · " + BuildUtil.requirementWords({ ...script(), requires: owner.requires }, Store.state.scriptId).join(", ") })
        : null;
    }

    // ------------------------------------------------------------ dialogue rows
    function portraitEmotions(s, actors, line, i) {
      const existing = BuildUtil.isObj(line.emotions) ? line.emotions : {};
      const summary = h("summary");
      function updateCount() {
        const count = Object.keys(line.emotions || {}).length;
        summary.textContent = count ? "Portrait emotions (" + count + ")" : "Portrait emotions";
      }
      updateCount();
      const targets = [...new Set(actors.concat(Object.keys(existing)))];
      const role = (w) => BuildUtil.partnerRole(s, w) || w;
      return BuildUtil.fold(line, "portraits", { class: "portrait-emotions" }, summary, targets.map((actor) => {
        const speakerEmotion = line.emotion && role(actor) === role(line.who) ? line.emotion : "";
        const input = h("input", { class: "emo", list: "bl-emotions", placeholder: "Keep current",
          value: speakerEmotion || existing[actor] || "", disabled: !!speakerEmotion,
          title: speakerEmotion ? "Set by this line’s Portrait emotion" : null,
          "aria-label": whoLabel(actor) + " portrait emotion on line " + (i + 1) });
        input.classList.toggle("set", !!input.value);
        input.oninput = () => {
          const current = BuildUtil.isObj(line.emotions) ? line.emotions : {};
          const value = input.value.trim();
          const values = { ...current, [actor]: value };
          if (!value) delete values[actor];
          if (Object.keys(values).length) line.emotions = values;
          else delete line.emotions;
          input.classList.toggle("set", !!value);
          updateCount();
          ReviewKey.assignId(line);
          ctx.changed();
        };
        return h("label", {}, h("span", { text: whoLabel(actor) }), input);
      }));
    }

    function linesBlock(s, bid, b) {
      const lines = Array.isArray(b.say) ? b.say : [];
      const effective = CheckCore.effective(Store.scripts(), s) || s;
      const actors = speakerRoles(effective);
      const box = h("div", { class: "lines", "data-beat": bid });
      const relayout = (focusI, caret) => ctx.rerenderBeat(bid, focusI == null ? null : bid + ":line:" + focusI, caret);
      function nextWho(i) {
        return lines[i]?.who || CheckCore.castRoles(effective)[0] || "partner";
      }
      function insertAfter(i) { if (!Array.isArray(b.say)) b.say = lines; b.say.splice(i + 1, 0, ReviewKey.assignId({ who: nextWho(i), text: "" })); ctx.changed(); relayout(i + 1); }
      function move(i, d) { const j = i + d; if (j < 0 || j >= lines.length) return; b.say.splice(j, 0, b.say.splice(i, 1)[0]); ctx.changed(); relayout(j); }
      lines.forEach((line, i) => {
        if (!line || typeof line !== "object") { box.append(h("div", { class: "ln bad", text: "Line " + (i + 1) + " is not { who, text }: fix it in Import text." })); return; }
        const who = h("select", { class: "who " + whoClass(s, line.who), "aria-label": "Speaker of line " + (i + 1) },
          speakers(effective, line.who).map((w) => h("option", { value: w, text: w === "player" && effective.watch ? "Player (thought)" : whoLabel(w, s), selected: w === line.who })));
        const tf = textField(line, "text", { dialogue: true, key: bid + ":line:" + i, label: "Line " + (i + 1), ph: i === 0 && lines.length === 1 ? "What is said" : "", cls: line.who === "narrator" ? "narr" : "" });
        const condition = conditionNote(line);
        if (condition) tf.append(condition);
        let portraits = portraitEmotions(effective, actors, line, i);
        const refreshPortraits = () => {
          const next = portraitEmotions(effective, actors, line, i);
          next.open = portraits.open;
          portraits.replaceWith(next);
          portraits = next;
        };
        who.onchange = () => {
          line.who = who.value;
          ReviewKey.assignId(line);
          who.className = "who " + whoClass(effective, line.who);
          refreshPortraits();
          ctx.changed();
        };
        const ta = tf.input;
        ta.addEventListener("keydown", (e) => {
          const atStart = ta.selectionStart === 0 && ta.selectionEnd === 0, atEnd = ta.selectionStart === ta.value.length;
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); insertAfter(i); }
          else if (e.key === "Backspace" && ta.value === "" && atStart && !otherLangs(line.text)) { e.preventDefault(); b.say.splice(i, 1); ctx.changed(); relayout(i > 0 ? i - 1 : lines.length ? 0 : null, "end"); }
          else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(i, e.key === "ArrowUp" ? -1 : 1); }
          else if (e.key === "ArrowUp" && atStart && i > 0) { e.preventDefault(); ctx.focusKey(bid + ":line:" + (i - 1), "end"); }
          else if (e.key === "ArrowDown" && atEnd && i < lines.length - 1) { e.preventDefault(); ctx.focusKey(bid + ":line:" + (i + 1), "start"); }
        });
        const emo = h("select", { class: "emo" + (line.emotion ? " set" : ""), "aria-label": "Emotion of line " + (i + 1),
          title: "Portrait only. The speaker’s portrait shows this emotion from this line on." }, new Option("Portrait emotion", ""),
          [...new Set([...EMOTIONS, line.emotion].filter(Boolean))].map((e) => new Option(e + " · portrait only", e)), new Option("Custom emotion…", "!custom"));
        emo.value = line.emotion || "";
        emo.onchange = () => {
          const value = emo.value === "!custom" ? window.prompt("Portrait emotion name", line.emotion || "")?.trim() : emo.value;
          if (value) line.emotion = value;
          else if (value === "") delete line.emotion;
          if (line.emotion && ![...emo.options].some((o) => o.value === line.emotion)) emo.add(new Option(line.emotion + " · portrait only", line.emotion), emo.options.length - 1);
          emo.value = line.emotion || ""; emo.classList.toggle("set", !!emo.value); refreshPortraits(); ReviewKey.assignId(line); ctx.changed();
        };
        const face = h("input", { class: "emo face" + (line.expression ? " set" : ""), placeholder: "OStim expression", list: "bl-faces", value: line.expression || "", "aria-label": "OStim expression of line " + (i + 1),
          title: "In game the speaker's face plays this OStim expression when the line shows (kiss, moan, spank, climax)" });
        face.oninput = () => { if (face.value.trim()) line.expression = face.value.trim(); else delete line.expression; face.classList.toggle("set", !!face.value); ReviewKey.assignId(line); ctx.changed(); };
        tf.append(BuildUtil.fold(line, "line", { class: "line-details" }, h("summary", { text: "Line details" + (line.expression ? " · In-game expression" : "") }),
          h("label", { class: "set-row" }, "In-game expression ", face),
          portraits));
        const grip = h("span", { class: "grip", draggable: true, title: "Drag to reorder (or Alt+Up / Alt+Down)", "aria-hidden": "true" });
        const row = h("div", { class: "ln", "data-i": i }, grip, who, tf, h("span", { class: "emos" }, emo),
          h("button", { class: "x", text: "×", title: "Remove this line", "aria-label": "Remove line " + (i + 1), tabIndex: -1, onclick: () => { b.say.splice(i, 1); ctx.changed(); relayout(); } }));
        grip.addEventListener("dragstart", (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/x-osv-line", bid + ":" + i); e.dataTransfer.setDragImage(row, 20, 16); row.classList.add("dragging"); });
        grip.addEventListener("dragend", () => row.classList.remove("dragging"));
        row.addEventListener("dragover", (e) => {
          if (![...e.dataTransfer.types].includes("text/x-osv-line")) return;
          e.preventDefault(); const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
          row.classList.toggle("drop-before", !after); row.classList.toggle("drop-after", after);
        });
        row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after"));
        row.addEventListener("drop", (e) => {
          const d = e.dataTransfer.getData("text/x-osv-line"); row.classList.remove("drop-before", "drop-after");
          if (!d) return; e.preventDefault();
          const [fb, fi] = [d.slice(0, d.lastIndexOf(":")), Number(d.slice(d.lastIndexOf(":") + 1))];
          if (fb !== bid) return;
          const r = row.getBoundingClientRect(); let to = i + (e.clientY > r.top + r.height / 2 ? 1 : 0);
          if (fi < to) to--;
          if (to === fi) return;
          b.say.splice(to, 0, b.say.splice(fi, 1)[0]); ctx.changed(); relayout(to);
        });
        box.append(row);
      });
      if (!lines.length) box.append(h("p", { class: "empty-lines", text: "No lines yet. Add what is said, or paste a whole story with Mod menu > Import text." }));
      box.append(h("button", { class: "addbtn add-line", text: "Add line", title: "Pressing Enter in a line also adds the next one", onclick: () => insertAfter(lines.length - 1) }));
      return box;
    }
    const otherLangs = (t) => BuildUtil.isObj(t) && Object.keys(t).some((k) => k !== lang() && t[k]);

    // ------------------------------------------------------------ how the beat ends
    function endingBlock(s, bid, b) {
      const mode = b.choices != null ? "choices" : b.end != null && b.end !== false ? "end" : b.next != null ? "next" : "none";
      const others = Object.keys(s.beats).filter((x) => x !== bid);
      function setMode(m) {
        if (m === mode) return;
        const keepTarget = CheckCore.nextTargets(b.next)[0] || (Array.isArray(b.choices) && b.choices[0] && b.choices[0].next) || "";
        delete b.next; delete b.choices; delete b.end;
        if (m !== "end") { delete b.then; delete b.leave; }
        if (m === "end") b.end = true;
        else {
          const target = keepTarget && s.beats[keepTarget] ? keepTarget : others[0] || ctx.newBeat(bid);
          if (m === "next") b.next = target; else b.choices = [{ text: "", next: target }];
        }
        ctx.structural(null, m === "choices" ? bid + ":choice:0" : null);
      }
      const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "After " + BuildUtil.beatLabel(s, bid) },
        [["next", "Go on to"], ["choices", "Player chooses"], ["end", "Story ends"]].map(([m, t]) =>
          h("button", { role: "radio", "aria-checked": String(mode === m), class: mode === m ? "on" : "", text: t, onclick: () => setMode(m) })));
      const body = h("div", { class: "end-body" });
      if (mode === "none") body.append(h("span", { class: "bad", text: "Pick how this scene step ends, or the story stalls here." }));
      if (mode === "next" && Array.isArray(b.next)) {
        body.append(h("ol", { class: "beat-routes", "aria-label": "Next beat routes in order" }, b.next.map((n) => {
          if (!BuildUtil.isObj(n)) return h("li", { class: "bad", text: "Invalid route" });
          return h("li", {}, beatSelect(s, n.beat, (v) => { n.beat = v; ctx.changed(); }, bid),
            conditionNote(n) || h("span", { class: "dim", text: "Always" }));
        })));
      }
      const wrap = h("div", { class: "ending" }, h("div", { class: "end-head" }, h("span", { class: "end-lbl", text: "After this scene step" }), seg, body));
      if (mode === "end" || (mode === "next" && !Array.isArray(b.next))) wrap.append(thenRow(s, bid, b));
      if (mode === "choices") {
        const choices = Array.isArray(b.choices) ? b.choices : [];
        wrap.append(textField(b, "prompt", { key: bid + ":prompt", label: "Question over the choices", lead: "Question", ph: "What do you do?", multi: false, optional: true, wrapCls: "prompt" }));
        const list = h("ol", { class: "choices" });
        choices.forEach((c, i) => {
          if (!c || typeof c !== "object") return;
          const tf = textField(c, "text", { key: bid + ":choice:" + i, label: "Choice " + (i + 1), ph: "What the player picks", multi: false });
          const condition = conditionNote(c);
          if (condition) tf.append(condition);
          tf.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addChoice(i + 1); } });
          const nSets = c.sets ? Object.keys(c.sets).length : 0;
          const setsBox = BuildUtil.fold(c, "sets", { class: "ch-sets" },
            h("summary", { title: "OStim VN flags this choice changes", text: nSets ? "flags " + nSets : "flags" }),
            BuildUtil.mapEditor({ get: () => c.sets, make: () => (c.sets = {}), drop: () => delete c.sets, sets: true, keyPh: "flag", valPh: "+1", addLabel: "Add flag",
              fresh: (o) => { let n = 1; while (("flag" + n) in o) n++; return ["flag" + n, "+1"]; }, onChange: () => ctx.changed() }));
          list.append(h("li", { class: "ch", "data-i": i },
            tf, h("span", { class: "dim go", text: "goes to" }), beatSelect(s, c.next, (v) => { c.next = v; ctx.changed(); }, bid), setsBox,
            h("button", { class: "x", text: "↑", title: "Move up", "aria-label": "Move choice up", disabled: i === 0, tabIndex: -1, onclick: () => { b.choices.splice(i - 1, 0, b.choices.splice(i, 1)[0]); ctx.structural(); } }),
            h("button", { class: "x", text: "×", title: "Remove choice", "aria-label": "Remove choice " + (i + 1), tabIndex: -1, onclick: () => {
              b.choices.splice(i, 1); if (!b.choices.length) { delete b.choices; b.end = true; } ctx.structural();
            } })));
        });
        function addChoice(at) {
          if (!Array.isArray(b.choices)) b.choices = choices;
          b.choices.splice(at, 0, { text: "", next: ctx.newBeat() });
          ctx.structural(null, bid + ":choice:" + at);
        }
        wrap.append(list, h("button", { class: "addbtn", text: "Add choice", onclick: () => addChoice(choices.length) }));
      }
      return wrap;
    }

    // "Then": the story's end leads on to another story with the same actors, on other furniture (beat.then)
    function thenRow(s, bid, b) {
      const all = Store.scripts(), mine = s.versionOf != null ? all[s.versionOf] : s;
      const stories = Object.keys(all).filter((k) => all[k] && typeof all[k] === "object" && all[k].versionOf == null && all[k] !== mine);
      const t = b.end && b.then && typeof b.then === "object" ? b.then : null;
      const put = (k, v) => {
        if (k === "story" && !v) { delete b.then; ctx.structural(); return; }
        b.then = b.then || {};
        if (v === "" || v == null) delete b.then[k]; else b.then[k] = v;
        ctx.structural();
      };
      const storySel = (k, val, none) => {
        const sel = h("select", { "aria-label": k === "story" ? "The story that plays next" : "The story if none is near" },
          h("option", { value: "", text: none }),
          val && !stories.includes(val) ? h("option", { value: val, text: "Story outside this mod" }) : null,
          stories.map((id) => h("option", { value: id, text: BuildUtil.titleOf(all[id]) || "Untitled story" })));
        sel.value = val || "";
        sel.onchange = () => put(k, sel.value);
        return sel;
      };
      const effective = CheckCore.effective(all, s), watch = effective.watch === true;
      const destination = h("select", { "aria-label": "Destination" });
      const row = h("div", { class: "for then-row" }, h("span", { class: "dim", text: "Destination" }), destination);
      const steps = BuildUtil.storyOrder(s).order;
      const stepChoice = (id) => "!step:" + id;
      const current = typeof b.next === "string" && !b.end ? b.next : "";
      if (current && !steps.includes(current)) destination.add(new Option("Missing step", stepChoice(current)));
      for (const id of steps) destination.add(new Option(
        BuildUtil.beatLabel(s, id, steps) + (id === bid ? " (this step)" : ""), stepChoice(id)));
      destination.add(new Option("New scene step…", "!new-step"));
      destination.add(new Option("End the scene", ""));
      const ordinary = stories.filter((id) => (all[id].watch === true) === watch);
      const joining = stories.filter((id) => all[id].watch !== true && !CheckCore.seatRole(CheckCore.effective(all, all[id])));   // a swap's next story seats the leaver: not a join
      const nextChoice = t?.story ? (t.swap != null ? "!swap:" + t.swap + ":" : t.join ? "!join:" : "") + t.story : b.leave ? "!leave" : "";
      const name = (r) => BuildUtil.roleName(effective, r, Store.state.scriptId);
      if (watch || b.leave) destination.add(new Option("Leave the actors in the scene", "!leave"));
      for (const id of ordinary) destination.add(new Option(BuildUtil.titleOf(all[id]) || "Untitled story", id));
      if (watch) {
        for (const id of joining) destination.add(new Option("Join in · " + (BuildUtil.titleOf(all[id]) || "Untitled story"), "!join:" + id));
        destination.add(new Option("Join in · Create another story…", "!create-join"));
        // swap places (API 5): an actor takes the player's seat and the player takes their place
        if (CheckCore.playerSeat(effective)) for (const role of CheckCore.castRoles(effective)) {
          for (const id of stories.filter((x) => all[x].watch !== true && CheckCore.seatRole(CheckCore.effective(all, all[x])) === role))
            destination.add(new Option(`Swap places · ${name(role)} takes the seat · ${BuildUtil.titleOf(all[id]) || "Untitled story"}`, `!swap:${role}:${id}`));
          destination.add(new Option(`Swap places · ${name(role)} takes the seat · Create another story…`, "!create-swap:" + role));
        }
      }
      if (nextChoice && ![...destination.options].some((option) => option.value === nextChoice))
        destination.add(new Option(t?.swap != null ? `Swap places · ${name(t.swap)} takes the seat · ${all[t.story] ? BuildUtil.titleOf(all[t.story]) || "Untitled story" : "a story outside this list"}` : t?.join ? "Join a story outside this list" : "Story outside this list", nextChoice));
      const here = effective.setup?.furniture?.type?.toLowerCase();
      for (const type of watch ? [] : BuildUtil.furnitureTypes().filter((x) => !here || !CheckCore.furnitureChildOf(x, here))) {
        destination.add(new Option("Move to a " + BuildUtil.furnitureName(type) + " · New story", "!move:" + type));
      }
      destination.value = current ? stepChoice(current) : nextChoice;
      destination.onchange = () => {
        const value = destination.value;
        if (value.startsWith("!move:")) {
          const f = value.slice(6), id = ctx.chainTo(f);
          if (!id) { destination.value = current ? stepChoice(current) : nextChoice; return; }
          delete b.next;
          delete b.leave;
          b.end = true;
          b.then = { story: id, furniture: f };
          ctx.structural();
          return;
        }
        delete b.leave;
        if (value === "!new-step" || value.startsWith("!step:")) {
          const next = value === "!new-step" ? ctx.newBeat(bid) : value.slice(6);
          delete b.then;
          delete b.end;
          b.next = next;
          ctx.structural(value === "!new-step" ? next : null);
          return;
        }
        delete b.next;
        b.end = true;
        if (value === "!leave") {
          delete b.then;
          b.leave = true;
        } else if (value === "!create-join" || value.startsWith("!join:")) {
          b.then = { story: value === "!create-join" ? ctx.joinTo() : value.slice(6), join: true };
        } else if (value.startsWith("!create-swap:")) {
          const role = value.slice(13);
          b.then = { story: ctx.swapTo(role), swap: role };
        } else if (value.startsWith("!swap:")) {
          const [role, ...rest] = value.slice(6).split(":");
          b.then = { story: rest.join(":"), swap: role };
        } else if (!value) {
          delete b.then;
        } else {
          b.then = { ...t, story: value };
          delete b.then.join;
          delete b.then.swap;
        }
        ctx.structural();
      };
      if (t?.swap != null) {
        row.append(h("span", { class: "help", text: `${name(t.swap)} goes to the seat and the player takes their place in the scene. ` }),
          all[t.story] ? h("button", { class: "link", text: "Open swap story", onclick: () => Store.select(t.story) }) : null);
        return row;
      }
      if (t?.join) {
        row.append(h("span", { class: "help", text: "The player joins these actors at the same place." }),
          all[t.story] ? h("button", { class: "link", text: "Open joining story", onclick: () => Store.select(t.story) }) : null);
        return row;
      }
      if (!t) return row;
      const types = BuildUtil.furnitureTypes(), cur = typeof t.furniture === "string" ? t.furniture.toLowerCase() : "";
      if (cur && !types.includes(cur)) types.push(cur);
      const fsel = h("select", { "aria-label": "Where it plays" },
        h("option", { value: "", text: "where the next story is set up to play" }),
        types.map((x) => h("option", { value: x, text: "they move to a " + BuildUtil.furnitureName(x) })));
      fsel.value = cur;
      fsel.onchange = () => put("furniture", fsel.value);
      row.append(h("span", { class: "dim", text: "with the same actors," }), fsel,
        h("span", { class: "dim", text: "If none is near:" }), storySel("fallback", t.fallback, "the scene ends"));
      return row;
    }

    // ------------------------------------------------------------ beat options (flags, Back, dev test)
    function optionsBlock(b) {
      const summary = () => ["Flags and Back", ...Object.entries(b.sets || {}).map(([key, value]) => `${key} ${value}`),
        b.noBack === true && "Back stops here", (b.test != null || b.hold != null) && "Test behavior set"].filter(Boolean).join(" · ");
      const sum = h("summary", { text: summary() });
      const num = (k, step, label) => h("label", { class: "set-row" }, h("span", { class: "set-lbl", text: label }),
        h("input", { type: "number", min: 0, step, class: "num", value: b[k] == null ? "" : b[k], oninput: (e) => { if (e.target.value === "") delete b[k]; else b[k] = Number(e.target.value); ctx.changed(); } }));
      return BuildUtil.fold(b, "flags", { class: "bopts" }, sum,
        h("label", { class: "chk", title: "This becomes the earliest scene step Back can reach" },
          h("input", { type: "checkbox", checked: b.noBack === true, onchange: (e) => {
            if (e.target.checked) b.noBack = true; else delete b.noBack;
            sum.textContent = summary(); ctx.changed();
          } }), "Back stops here"),
        h("div", { class: "set-lbl", text: "Flags this scene step changes" }),
        BuildUtil.mapEditor({ get: () => b.sets, make: () => (b.sets = {}), drop: () => delete b.sets, sets: true, keyPh: "flag", valPh: "+1", addLabel: "Add flag",
          fresh: (o) => { let k = 1; while (("flag" + k) in o) k++; return ["flag" + k, "+1"]; }, onChange: () => { sum.textContent = summary(); ctx.changed(); } }),
        BuildUtil.fold(b, "developer", {}, h("summary", { text: "Developer controls" + (b.test != null || b.hold != null ? " · Test behavior set" : "") }),
          b.choices ? num("test", 1, "Choice to take (0 = first)") : null, num("hold", 0.5, "Seconds to wait")));
    }

    // ------------------------------------------------------------ clothes (undress / dress, view/js/clothes.js)
    const PART_LABEL = { head: "Head", top: "Top", bottom: "Bottom", hands: "Hands", feet: "Feet" };
    function clothesBlock(s, bid, b) {
      if (!window.OsvClothes) return null;
      const effective = CheckCore.effective(Store.scripts(), s) || s;
      const who = ["everyone", ...speakerRoles(effective)];
      const name = (w) => (w === "everyone" ? "Everyone" : whoLabel(w));
      const rowsOf = (k) => { const v = b[k]; if (v == null) return []; return v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v) : [["everyone", v]]; };
      const write = (k, rows) => {
        rows = rows.filter(([w]) => w);
        if (!rows.length) delete b[k];
        else if (rows.length === 1 && rows[0][0] === "everyone") b[k] = rows[0][1];
        else { b[k] = {}; rows.forEach(([w, v]) => { b[k][w] = v; }); }
        ctx.changed();
      };
      const summary = () => {
        const bits = [];
        for (const [key, verb] of [["dress", "puts back on"], ["undress", "takes off"]]) {
          for (const [actor, parts] of rowsOf(key)) {
            const items = parts === true || parts === "all" ? "everything" : [].concat(parts).map((part) => PART_LABEL[part]?.toLowerCase() || "slot " + part).join(", ");
            bits.push(name(actor) + " " + verb + " " + items);
          }
        }
        return bits.length ? "Clothes · " + bits.join(" · ") : "Clothes · as they are";
      };
      const sum = h("h4", { class: "clothes-title", text: summary() });
      const body = h("div", { class: "clothes" });
      const head = h("div", { class: "clothes-head" }, sum);
      function field(k, label, help) {
        const box = h("div", { class: "cl-field" });
        function render() {
          clear(box);
          const rows = rowsOf(k);
          if (rows.length || k !== "undress") box.append(h("div", { class: "set-lbl", text: label, title: help }));
          rows.forEach((r, i) => {
            const alias = BuildUtil.partnerRole(effective, r[0]);
            const sel = h("select", { "aria-label": label + ": who", onchange: () => { rows[i][0] = sel.value; write(k, rows); sum.textContent = summary(); } },
              (who.includes(r[0]) ? who : who.includes(alias) ? who.map((w) => w === alias ? r[0] : w) : [...who, r[0]])
                .map((w) => h("option", { value: w, text: name(w), selected: w === r[0] })));
            const all = r[1] === "all" || r[1] === true;
            const list = all ? [] : [].concat(r[1]).map(String);
            const mode = h("select", { "aria-label": label + ": what", onchange: () => { rows[i][1] = mode.value === "all" ? "all" : ["top"]; write(k, rows); sum.textContent = summary(); render(); } },
              h("option", { value: "all", text: "everything", selected: all }), h("option", { value: "some", text: "some of it", selected: !all }));
            const parts = all ? null : h("span", { class: "cl-parts" }, Object.keys(PART_LABEL).map((p) => {
              const cb = h("input", { type: "checkbox", checked: list.includes(p), onchange: () => {
                const cur = new Set(list); if (cb.checked) cur.add(p); else cur.delete(p);
                const next = [...cur].filter(Boolean); if (!next.length) return render();
                rows[i][1] = next.map((x) => (/^\d+$/.test(x) ? +x : x)); write(k, rows); sum.textContent = summary(); render();
              } });
              return h("label", { class: "chk" }, cb, PART_LABEL[p]);
            }), list.filter((x) => !PART_LABEL[x]).length ? h("span", { class: "dim", text: "slots " + list.filter((x) => !PART_LABEL[x]).join(", ") }) : null);
            box.append(h("div", { class: "row cl-row" }, sel, mode, parts,
              h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove", onclick: () => { rows.splice(i, 1); write(k, rows); sum.textContent = summary(); render(); } })));
          });
          const add = h("button", { class: "add", text: rows.length ? "+ Someone else" : "+ " + label, onclick: () => {
            const free = who.find((w) => !rows.some((r) => r[0] === w)) || "everyone";
            rows.push([free, "all"]); write(k, rows); sum.textContent = summary(); render();
          } });
          if (k === "undress" && !rows.length) {
            head.querySelector(".add")?.remove();
            head.append(add);
          } else {
            if (k === "undress") head.querySelector(".add")?.remove();
            box.append(add);
          }
        }
        render();
        return box;
      }
      body.append(...[
        field("undress", "Take off", "OStim's undressing: everything, or only some parts"),
        BuildUtil.fold(b, "restore clothes", { open: b.dress != null }, h("summary", { text: "Restore clothes" }),
          field("dress", "Put back on", "Puts back on what OStim took off in this scene"),
          h("p", { class: "help", text: "OStim restores the outfit when the scene ends." })),
        (b.undress != null && s.setup && s.setup.undress === false) ? h("p", { class: "help bad", text: "Clothes at the start is \"keep them on\": OStim then takes nothing off. Set it to OStim's setting in the story card." }) : null].filter(Boolean));
      return h("div", { class: "bopts bclothes" }, head, body);
    }

    // ------------------------------------------------------------ actors (faces, excitement, climax, objects, moans,
    // onClimax, sequence: view/js/actions.js, docs/reference.md section 9d)
    const ACTOR_KINDS = [
      ["expression", "OStim expression", "kiss"], ["excitement", "Excitement", 50], ["climax", "Climax", "hold"],
      ["equip", "Puts on", ["strapon"]], ["unequip", "Takes off", ["strapon"]], ["mute", "Moans", true]];
    function actorsBlock(s, bid, b) {
      const A = window.OsvActions;
      if (!A) return null;
      const who = ["everyone", ...speakerRoles(CheckCore.effective(Store.scripts(), s))];
      const name = (w) => (w === "everyone" ? "Everyone" : whoLabel(w));
      const label = (k) => ACTOR_KINDS.find((x) => x[0] === k)[1];
      const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
      // all the fields as rows [field, who, value]
      const rowsNow = () => {
        const out = [];
        ACTOR_KINDS.forEach(([k]) => { const v = b[k]; if (v == null) return; if (isMap(v)) Object.entries(v).forEach(([w, x]) => out.push([k, w, x])); else out.push([k, "everyone", v]); });
        return out;
      };
      const writeAll = (rows) => {
        ACTOR_KINDS.forEach(([k]) => {
          const rs = rows.filter((r) => r[0] === k && r[1]);
          if (!rs.length) delete b[k];
          else if (rs.length === 1 && rs[0][1] === "everyone") b[k] = rs[0][2];
          else { b[k] = {}; rs.forEach(([, w, v]) => { b[k][w] = v; }); }
        });
        ctx.changed();
      };
      const summary = () => {
        const bits = ACTOR_KINDS.filter(([k]) => b[k] != null).map(([k]) => A.describe(k, b[k], name));
        if (b.onClimax) bits.push("after a climax: " + Object.entries(b.onClimax).map(([w, t]) => (w === "everyone" ? "Anyone" : name(w)) + " → " + BuildUtil.beatLabel(s, t)).join(", "));
        if (b.sequence) bits.push("plays the sequence " + b.sequence);
        return bits.length ? "Actors: " + bits.join(" · ") : "Actors: as they are";
      };
      const sum = h("summary", { text: summary() });
      const upd = () => { sum.textContent = summary(); };
      const box = h("div", { class: "pp-field" });
      function valueControl(r, rows) {
        const [k, , v] = r;
        const put = (x) => { r[2] = x; writeAll(rows); upd(); };
        if (k === "excitement") {
          const n = h("input", { type: "number", min: 0, max: 100, step: 5, class: "num", value: v, "aria-label": "Excitement (0-100)" });
          n.oninput = () => { if (n.value !== "") put(Math.max(0, Math.min(100, Number(n.value)))); };
          return h("span", {}, n, h("span", { class: "dim", text: " of 100" }));
        }
        if (k === "climax" || k === "mute") {
          const opts = k === "climax" ? [["hold", "not yet (held off)"], ["allow", "allowed again"], ["now", "now"]] : [["true", "muted"], ["false", "back on"]];
          const sel = h("select", { "aria-label": label(k) + ": how" }, opts.map(([x, t]) => h("option", { value: x, text: t, selected: String(v) === x })));
          sel.onchange = () => put(k === "mute" ? sel.value === "true" : sel.value);
          return sel;
        }
        const list = k === "expression" ? "bl-faces" : "bl-objects";
        const inp = h("input", { class: "v", list, value: [].concat(v).join(", "), placeholder: k === "expression" ? "kiss, moan, spank, climax, none" : "strapon, light, book",
          "aria-label": label(k) + ": what", title: k === "expression" ? "An OStim expression event; none = OStim's own face again" : "OStim equip object types, comma separated" });
        inp.onchange = () => {
          const l = inp.value.split(",").map((x) => x.trim()).filter(Boolean);
          if (!l.length) return;
          put(k === "expression" ? l[0] : l.length === 1 ? l[0] : l);
        };
        return inp;
      }
      function render() {
        clear(box);
        const rows = rowsNow();
        rows.forEach((r, i) => {
          const wsel = h("select", { "aria-label": "Actors: who", onchange: () => { r[1] = wsel.value; writeAll(rows); upd(); } },
            who.concat(who.includes(r[1]) ? [] : [r[1]]).map((w) => h("option", { value: w, text: name(w), selected: w === r[1] })));
          const ksel = h("select", { "aria-label": "Actors: what", onchange: () => { r[0] = ksel.value; r[2] = ACTOR_KINDS.find((x) => x[0] === ksel.value)[2]; writeAll(rows); upd(); render(); } },
            ACTOR_KINDS.map(([k, t]) => h("option", { value: k, text: t, selected: k === r[0] })));
          box.append(h("div", { class: "row pp-row" }, wsel, ksel, valueControl(r, rows),
            h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove", onclick: () => { rows.splice(i, 1); writeAll(rows); upd(); render(); } })));
        });
        box.append(h("button", { class: "add", text: "+ OStim expression, excitement, climax, object or moans", onclick: () => {
          // the first field and person not set yet (one value per actor and field)
          const rows2 = rowsNow();
          let pick = null;
          for (const [k, , v] of ACTOR_KINDS) { const w = who.find((x) => !rows2.some((r) => r[0] === k && r[1] === x)); if (w) { pick = [k, w, v]; break; } }
          if (!pick) return;
          rows2.push(pick); writeAll(rows2); upd(); render();
        } }));
        // onClimax
        const oc = b.onClimax && isMap(b.onClimax) ? Object.entries(b.onClimax) : [];
        const writeOc = () => { const live = oc.filter(([w]) => w); if (!live.length) delete b.onClimax; else { b.onClimax = {}; live.forEach(([w, t]) => { b.onClimax[w] = t; }); } ctx.changed(); upd(); };
        box.append(h("div", { class: "set-lbl", text: "When someone climaxes", title: "The story goes to that scene step (also counts a climax \"now\")" }));
        oc.forEach((e, i) => {
          const wsel = h("select", { "aria-label": "Climax: who", onchange: () => { e[0] = wsel.value; writeOc(); } },
            who.concat(who.includes(e[0]) ? [] : [e[0]]).map((w) => h("option", { value: w, text: w === "everyone" ? "Anyone" : name(w), selected: w === e[0] })));
          box.append(h("div", { class: "row pp-row" }, wsel, h("span", { class: "dim", text: "→ go to" }),
            beatSelect(s, e[1], (id) => { e[1] = id; writeOc(); }, bid),
            h("button", { class: "x", text: "×", title: "Remove", "aria-label": "Remove", onclick: () => { oc.splice(i, 1); writeOc(); render(); } })));
        });
        box.append(h("button", { class: "add", text: oc.length ? "+ Someone else" : "+ When someone climaxes", onclick: () => {
          const free = who.find((w) => !oc.some((e) => e[0] === w)) || "everyone";
          oc.push([free, CheckCore.nextTargets(b.next)[0] || Object.keys(s.beats).find((x) => x !== bid) || bid]); writeOc(); render();
        } }));
        // sequence
        const seq = h("input", { class: "v", value: b.sequence || "", placeholder: "Enter an OStim sequence ID", "aria-label": "Sequence",
          title: "A file in SKSE/Plugins/OStim/sequences (from an animation pack), without .json" });
        seq.onchange = () => { const v = seq.value.trim(); if (v) b.sequence = v; else delete b.sequence; ctx.changed(); upd(); render(); };
        box.append(h("div", { class: "set-lbl", text: "Play an OStim sequence" }), h("div", { class: "row pp-row" }, seq));
        if (b.sequence) box.append(h("p", { class: "help" + (b.scene || b.choices ? " bad" : ""), text: b.scene || b.choices
            ? "A step with a sequence has no scene and no choices: the sequence moves the scene, and when it ends the story goes on by itself."
            : "OStim plays it; Next waits, and when it ends the story goes on by itself. The lines can be read meanwhile." }));
      }
      render();
      return BuildUtil.fold(b, "actors", { class: "bopts bactors", open: ACTOR_KINDS.some(([k]) => b[k] != null) || b.onClimax != null || b.sequence != null }, sum,
        h("div", { class: "actors" },
          h("p", { class: "help", text: "When this scene step shows, OStim changes the actors in it: a face, excitement (0-100), climax (not yet, allowed, now), an object such as a strap-on or a book, or the moans. Going Back restores excitement, not the rest." }),
          box));
    }

    // ------------------------------------------------------------ the seat (a seated watch, or a swap's seated actor:
    // ostimvn-core docs/api.md section 12 "Seat and focus"): the seat's scene, speed, climax, clothes, and the camera
    function seatBlock(s, bid, b) {
      const story = CheckCore.effective(Store.scripts(), s) || s, seat = CheckCore.seatOf(story);
      if (!CheckCore.hasSeat(story) && b.seat === undefined && b.focus === undefined) return null;
      const npc = !story.watch, who = npc ? BuildUtil.roleName(story, seat?.who, Store.state.scriptId) : "You";
      const furniture = CheckCore.seatFurniture(seat);
      const bs = () => CheckCore.beatSeat(b) || {};
      const obj = () => { if (typeof b.seat === "string") b.seat = { scene: b.seat }; return (b.seat = b.seat && typeof b.seat === "object" ? b.seat : {}); };
      const tidy = () => { if (b.seat && typeof b.seat === "object" && !Object.keys(b.seat).length) delete b.seat; ctx.changed(); sum.textContent = summary(); };
      const clothesWord = (v) => v === true || v === "all" ? "everything" : [].concat(v).map((p) => PART_LABEL[p]?.toLowerCase() || "slot " + p).join(", ");
      const summary = () => {
        const x = bs(), bits = [];
        if (x.scene != null) bits.push("scene " + CheckCore.seatSceneEntries(x.scene).map(([, id]) => BuildUtil.sceneName(id)).filter((n, i, a) => a.indexOf(n) === i).join(" / "));
        if (x.speed != null) bits.push("speed " + x.speed);
        if (x.climax === "now") bits.push(who === "You" ? "you climax" : who + " climaxes");
        if (x.undress != null && x.undress !== false) bits.push("takes off " + clothesWord(x.undress));
        if (x.dress != null && x.dress !== false) bits.push("puts back on " + clothesWord(x.dress));
        if (b.focus) bits.push(b.focus === "seat" ? "camera on the seat" : "camera on the scene");
        return "Seat · " + (bits.length ? bits.join(" · ") : "as before");
      };
      const sum = h("summary", { text: summary() });
      const box = h("div", { class: "seat-row" });
      function render() {
        clear(box);
        const x = bs(), scene = x.scene;
        const value = (sex) => typeof scene === "string" ? scene : scene && typeof scene === "object" ? scene[sex] || "" : "";
        const pick = (sex) => (id) => {
          const cur = obj(), map = typeof cur.scene === "string" ? { M: cur.scene, F: cur.scene } : { ...(cur.scene && typeof cur.scene === "object" ? cur.scene : {}) };
          if (id) map[sex] = id; else delete map[sex];
          if (Object.keys(map).length) cur.scene = map; else delete cur.scene;
        };
        const chip = (sex, label) => BuildUtil.seatSceneButton({ script: s, beatId: bid, label, sex, furniture, value: value(sex), same: true, pick: pick(sex),
          changed: () => {}, done: () => { tidy(); render(); } });
        if (furniture !== "none") box.append(h("div", { class: "row seat-scenes" }, h("span", { class: "set-lbl", text: "Seat scene" }), chip("M", "Man"), chip("F", "Woman")));
        const speed = h("input", { type: "number", min: 0, step: 1, class: "num", value: x.speed == null ? "" : x.speed, placeholder: "as is", "aria-label": "Seat speed" });
        speed.oninput = () => { if (speed.value === "") delete obj().speed; else obj().speed = Math.max(0, Math.round(Number(speed.value))); tidy(); };
        const climax = h("input", { type: "checkbox", checked: x.climax === "now", onchange: (e) => { if (e.target.checked) obj().climax = "now"; else delete obj().climax; tidy(); } });
        const clothes = (k, label) => {
          const v = x[k], cur = v === true || v === "all" ? "all" : Array.isArray(v) && v.length === 1 ? String(v[0]) : v == null || v === false ? "" : "custom";
          const sel = h("select", { "aria-label": "Seat: " + label, onchange: () => {
            if (sel.value === "") delete obj()[k]; else if (sel.value === "all") obj()[k] = true; else if (sel.value !== "custom") obj()[k] = [sel.value];
            tidy();
          } }, [["", "nothing"], ["all", "everything"], ["top", "the top"], ["bottom", "the bottom"], ...(cur === "custom" ? [["custom", "as set in the file"]] : [])]
            .map(([key, t]) => h("option", { value: key, text: t, selected: key === cur })));
          return h("label", { class: "seat-f" }, label + " ", sel);
        };
        if (furniture !== "none") box.append(h("div", { class: "row seat-fields" },
          h("label", { class: "seat-f" }, "Speed ", speed),
          h("label", { class: "chk", title: (npc ? who + " climaxes" : "The player climaxes") + "; the seat goes on" }, climax, npc ? who + " climaxes now" : "Climax now"),
          clothes("undress", "Takes off"), clothes("dress", "Puts back on")));
        const focus = h("select", { "aria-label": "Camera", onchange: () => { if (focus.value) b.focus = focus.value; else delete b.focus; ctx.changed(); sum.textContent = summary(); } },
          [["", "same as before"], ["main", "the scene"], ["seat", npc ? who + " on the seat" : "you on the seat"]].map(([k, t]) => h("option", { value: k, text: t, selected: (b.focus || "") === k })));
        box.append(h("div", { class: "row seat-fields" }, h("label", { class: "seat-f" }, "Camera shows ", focus),
          h("span", { class: "help", text: "The story opens on the scene. The camera stays where a step puts it; the player can switch it in game." })));
        if (!CheckCore.hasSeat(story)) box.append(h("p", { class: "help bad", text: "The story has no seat: OStim VN skips this. Turn on Seat in Story settings." }));
      }
      render();
      return BuildUtil.fold(b, "seat", { class: "bopts bseat", open: b.seat !== undefined || b.focus !== undefined }, sum, box);
    }

    // ------------------------------------------------------------ beat
    function beatSection(s, bid) {
      const b = s.beats[bid];
      const sec = h("section", { class: "beat" + (bid === Store.state.beatId ? " sel" : ""), id: "beat-" + bid, "data-beat": bid });
      if (!b || typeof b !== "object") { sec.append(h("p", { class: "bad", text: `${BuildUtil.beatLabel(s, bid)} needs repair in Import text.` })); return sec; }
      const idIn = h("input", { class: "bid", value: bid, "aria-label": "Scene step name", title: "Scene step name (used by Continues and choices)", size: Math.max(4, bid.length),
        "data-key": bid + ":id" });
      idIn.oninput = () => { idIn.size = Math.max(4, idIn.value.length); };
      idIn.onchange = () => { const to = idIn.value.trim(), e = ctx.renameBeat(bid, to); if (e) { idIn.value = bid; idIn.size = Math.max(4, bid.length); BuildUtil.fieldError(idIn, `Not renamed to '${to}': ${e}`); } };
      idIn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); idIn.blur(); } if (e.key === "Escape") { idIn.value = bid; idIn.blur(); } };
      const only = Object.keys(s.beats).length < 2;
      const menu = h("details", { class: "bmenu" }, h("summary", { "aria-label": "More actions for " + BuildUtil.beatLabel(s, bid) }, "More ", h("span", { class: "caret", "aria-hidden": "true", text: "▾" })),
        h("div", { class: "menu" },
          h("details", {}, h("summary", { text: "Technical details" }), h("label", { class: "bid-wrap" }, h("span", { class: "bid-k", text: "Step ID" }), idIn)),
          h("button", { text: "Make this the start", disabled: s.start === bid, title: s.start === bid ? "This scene step is the start" : "", onclick: () => { menu.open = false; s.start = bid; ctx.structural(); } }),
          h("button", { text: "Add a scene step after this one", onclick: () => { menu.open = false; const id = ctx.addAfter(bid); ctx.structural(id); } })));
      const remove = only ? null : h("button", { class: "danger step-remove", text: "Delete step", "aria-label": "Delete scene step",
        onclick: () => ctx.deleteBeat(bid, remove) });
      sec.append(
        h("div", { class: "bh" }, h("span", { class: "step-label", text: BuildUtil.beatLabel(s, bid) }), s.start === bid ? h("span", { class: "start", title: "The story starts with this scene step", text: "Start" }) : null, sceneChip(s, bid, b),
          h("span", { class: "grow" }),
          h("button", { class: "play", text: "Play from here", title: "Play mode, from this scene step (unsaved edits included)", onclick: () => {
            returnFromPlay = { story: s, beat: bid, scroll: el.scrollTop };
            Store.play(Store.state.scriptId, bid);
          } }), menu, remove),
        h("div", { class: "beat-positions" }),
        ...[clothesBlock(s, bid, b), seatBlock(s, bid, b)].filter(Boolean),
        h("div", { class: "bprobs" }),
        linesBlock(s, bid, b), endingBlock(s, bid, b),
        ...[actorsBlock(s, bid, b), optionsBlock(b)].filter(Boolean));
      sec.addEventListener("focusin", () => ctx.selectBeat(bid));
      sec.addEventListener("pointerdown", () => ctx.selectBeat(bid));
      return sec;
    }

    // ------------------------------------------------------------ header card
    function headCard(s) {
      const id = Store.state.scriptId;
      if (s.versionOf != null) return versionCard(s, id);
      const title = textField(s, "title", { key: "title", label: "Story title", lead: "Story title", ph: "Story title", multi: false, wrapCls: "title" });
      title.input.addEventListener("input", () => ctx.titleChanged());
      const idIn = idField(id);
      const chips = BuildSettings.summary(s).map(([k, v]) => h("span", { class: "sum" }, h("span", { class: "dim", text: k + " " }), v));
      const toggle = h("button", { class: "set-toggle", "aria-expanded": String(settingsOpen), text: settingsOpen ? "Hide Story Settings" : "Story Settings",
        onclick: () => { settingsOpen = !settingsOpen; ctx.refreshHead(); } });
      const card = h("header", { class: "card" + (settingsOpen ? " open" : "") }, title,
        forRow(s, "This story is for", h("span", { class: "grow" }),
          h("button", { text: "Duplicate", title: "A copy as a new story", onclick: ctx.dupScript }), h("button", { class: "danger", text: "Delete story", onclick: () => ctx.delScript() })),
        placeRow(s),
        h("div", { class: "for" }, watchControl(s),
          h("button", { text: "Clothes at the start · " + BuildSettings.clothesAtStart(s), onclick: () => {
            settingsOpen = true;
            renderHead();
            BuildUtil.reveal(el.querySelector('[data-settings="setup"] [aria-label="Clothes at the start"]'));
          } }),
          s.watch === true || CheckCore.seatOf(s) ? h("button", { class: "seat-btn", text: seatWords(s), onclick: () => {
            settingsOpen = true;
            renderHead();
            const sec = el.querySelector('[data-settings="seat"]');
            if (sec) { sec.open = true; BuildUtil.reveal(sec.querySelector("input, select") || sec); }
          } }) : null),
        h("div", { class: "sums" }, chips, toggle),
        h("div", { class: "sprobs" }),
        settingsOpen ? BuildUtil.fold(s, "key", { class: "set-sec" }, h("summary", { text: "Story key and file" }), idRow(id, idIn)) : null,
        settingsOpen ? BuildSettings.form(s, { changed: () => ctx.changed(), refresh: ctx.refreshStory, refreshHead: ctx.refreshHead, editPairing: ctx.editPairing, renameRole: ctx.renameRole }) : null);
      return card;
    }

    // "Place:": where the story happens (setup.furniture), a dropdown of the furniture types the scenes use
    function placeRow(s) {
      const f = s.setup ? s.setup.furniture : undefined;
      const types = BuildUtil.furnitureTypes();
      const cur = f === false ? "none" : f && typeof f === "object" ? String(f.type || "").toLowerCase() : "";
      if (cur && cur !== "none" && !types.includes(cur)) types.push(cur);
      const put = (v) => { s.setup = s.setup || {}; if (v === undefined) delete s.setup.furniture; else s.setup.furniture = v; if (!Object.keys(s.setup).length) delete s.setup; ctx.structural(); };
      const sel = h("select", { class: "place-sel", "aria-label": "Place: furniture the story uses" },
        h("option", { value: "", text: "OStim decides" }), h("option", { value: "none", text: "No furniture (standing, on the ground)" }),
        h("optgroup", { label: "On furniture, if one is near" }, types.map((t) => h("option", { value: t, text: "A " + BuildUtil.furnitureName(t) }))),
        h("option", { value: "__other", text: "Other furniture type…" }));
      sel.value = cur;
      const other = h("input", { class: "place-other", placeholder: "OStim furniture type, e.g. bench", hidden: true, spellcheck: false, "aria-label": "Furniture type" });
      sel.onchange = () => {
        if (sel.value === "__other") { other.hidden = false; other.focus(); return; }
        if (sel.value === "") put(undefined); else if (sel.value === "none") put(false);
        else put(Object.assign({}, f && typeof f === "object" ? f : {}, { type: sel.value }));
      };
      other.onchange = () => { const t = other.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, ""); if (t) put(Object.assign({}, f && typeof f === "object" ? f : {}, { type: t })); };
      const req = f && typeof f === "object" ? h("label", { class: "chk", title: "Without one near, the story doesn't start (checked: required). Unchecked: it starts without furniture." },
        h("input", { type: "checkbox", checked: !!f.required, onchange: (e) => { if (e.target.checked) f.required = true; else delete f.required; ctx.structural(); } }), "Only start if one is near") : null;
      const snap = CheckCore.isBedSnap(f);
      const [snapBox, snapRadius] = BuildUtil.bedSnapControl(f, put);
      const help = snap ? "On a free bed, else on the floor where they stand. Pick scenes that work on both." :
        f === undefined ? "OStim picks furniture by its own settings." : f === false ? "The scenes play without furniture." : "OStim looks for one near the actors" + (f.radius ? ` (${f.radius} units)` : "") + ".";
      return h("div", { class: "for place" }, h("span", { class: "dim", text: "Place:" }), sel, other, snap ? null : req, snapBox, snapRadius, h("span", { class: "dim", text: help }));
    }
    // Settings: the story id (what mods and the console start it by) and its file
    function idRow(id, idIn) {
      return h("div", { class: "set-row idrow" }, h("span", { class: "set-lbl", text: "Story id" }), idIn,
        h("span", { class: "dim", text: "Mods and the console start the story by this id. Saved in " + Store.fileOf(id) + "." }));
    }
    // the script id, renamed on Enter or blur; a bad id shows why under the field
    function idField(id) {
      const idIn = h("input", { class: "sid", value: id, "aria-label": "Story id", title: "Story id: lower-case letters, digits and dashes. Other mods start the story by it.", size: Math.max(6, id.length) });
      idIn.onchange = () => { const to = idIn.value.trim(), e = ctx.renameScript(id, to); if (e) { idIn.value = id; BuildUtil.fieldError(idIn, `Not renamed to '${to}': ${e}`); } };
      idIn.onkeydown = (e) => { if (e.key === "Enter") idIn.blur(); };
      return idIn;
    }
    /** the head card's seat button: "Seat · the player sits on a chair" */
    function seatWords(s) {
      const v = CheckCore.seatOf(s);
      if (!v) return "Seat · the player stands";
      const who = s.watch ? "the player" : BuildUtil.roleName(s, v.who, Store.state.scriptId);
      return CheckCore.seatFurniture(v) === "none" ? `Seat · ${who} stands` : `Seat · ${who} sits on ${BuildUtil.seatPlace(v)}`;
    }
    function watchControl(s) {
      const input = h("input", { type: "checkbox", checked: s.watch === true, onchange: () => {
        const id = Store.state.scriptId, all = Store.scripts();
        const stories = [[id, s], ...Object.entries(all).filter(([, member]) => member?.versionOf === id)];
        const speaker = input.checked && !CheckCore.castRoles(s).length && BuildUtil.questSpeaker(s, id);
        const role = speaker?.id ? BuildUtil.newCastRole(s.cast || {}, speaker) : "";
        for (const [sid, story] of stories) {
          const current = CheckCore.effective(all, story);
          const slots = CheckCore.seatedSlots(all, story, Store.state.scenes);
          if (slots) {
            if (input.checked && slots.length > CheckCore.castRoles(current).length) {
              const roles = BuildUtil.positionRoles(current, true);
              const opening = CheckCore.sceneSlots(CheckCore.firstScene(current, Store.state.scenes)?.[1]);
              const seating = BuildUtil.castSeating(current, roles, opening, BuildUtil.questSpeaker(current, sid));
              const player = roles.findIndex((role) => role === "player" || current.cast?.[role]?.id === "player");
              const order = seating.order;
              const index = order?.indexOf(player) ?? player;
              if (index >= 0 && index < slots.length && slots[index].type === "npc") {
                const pairing = BuildUtil.authoredPairing(slots.filter((_, i) => i !== index));
                if (pairing == null) delete story.pairing; else story.pairing = pairing;
              }
            } else if (!input.checked) {
              story.pairing = BuildUtil.authoredPairing([{ type: "npc", sex: "*" }, ...slots]);
            }
          }
          if (role && (story === s || story.cast === undefined)) BuildUtil.remapRole(story, "partner", role);
          if (story !== s && Object.hasOwn(story, "watch")) delete story.watch;
          Store.changed(sid);
        }
        if (input.checked) {
          if (role) s.cast = { ...s.cast, [role]: { id: speaker.id, name: speaker.name } };
          s.watch = true;
        } else delete s.watch;
        ctx.changed();
        ctx.refreshStory();
      } });
      return h("label", { class: "chk", title: "Only the other actors take part. The player can join at an ending." }, input, "The player only watches");
    }

    // "This story is for: [Man + Woman ▾]": opens the who panel (js/build/versions.js) for this script
    function forRow(s, label, ...extra) {
      const e = CheckCore.effective(Store.scripts(), s), p = e.pairing, cast = BuildUtil.castLabel(e, Store.state.scriptId);
      const nearby = Object.entries(e.requires?.nearby || {});
      const needs = CheckCore.pairingSlots(p)?.length || nearby.length + 2;
      const affected = nearby.length && Object.entries(s.beats || {}).find(([, beat]) => beat?.scene && BuildUtil.slots(beat.scene).length !== needs);
      return h("div", { class: "for" }, h("span", { class: "dim", text: label + ":" }),
        h("button", { class: "for-btn", title: "Edit cast and actor positions", onclick: ctx.editPairing }, cast || BuildUtil.pairingName(p), h("span", { class: "caret", "aria-hidden": "true", text: " ▾" })),
        ctx.canAddActor() ? h("button", { class: "add-person", text: "Add an actor", onclick: ctx.addActor }) : null,
        p == null && !cast ? h("span", { class: "dim", text: e.watch ? "Add the actors who take part in the scene." : "OStim VN plays it with anyone in the scene." }) : null, ...extra,
        nearby.length ? BuildUtil.fold(s, "nearby", { class: "cast-nearby" },
          h("summary", { text: "Must be near the player · " + nearby.map(([r, distance]) => `${whoLabel(r, s)} within ${distance} units`).join(", ") }),
          nearby.map(([r, distance]) => h("label", { class: "set-row" }, whoLabel(r, s) + " · Distance in game units",
            h("input", { type: "number", min: 1, value: distance, onchange: (ev) => {
              const value = +ev.target.value;
              if (value > 0) { s.requires = { ...e.requires, nearby: { ...e.requires.nearby, [r]: value } }; ctx.changed(); ctx.refreshHead(); }
              else ev.target.value = distance;
            } })))) : null,
        affected ? h("button", { text: `Choose a ${needs}-actor scene`, onclick: () => {
          const button = el.querySelector(`[data-key="${CSS.escape(affected[0] + ":scene")}"]`);
          BuildUtil.reveal(button);
          button?.click();
        } }) : null);
    }

    // a version (docs/versions.md): its own pairing, beats and lines; title, cast, when, only if, setup and flags come
    // from the main script unless the version sets them (in Import text or the JSON)
    function versionCard(s, id) {
      const all = Store.scripts(), main = all[s.versionOf], eff = CheckCore.effective(all, s);
      const own = CheckCore.INHERITED.filter((k) => s[k] !== undefined);
      const chips = BuildSettings.summary(eff).map(([k, v]) => h("span", { class: "sum" }, h("span", { class: "dim", text: k + " " }), v));
      return h("header", { class: "card version" },
        h("div", { class: "title vtitle" }, h("button", { class: "link", text: BuildUtil.titleOf(main, lang()) || "Untitled story", title: "Open the main story", onclick: () => Store.select(s.versionOf) }),
          h("span", { class: "dim", text: ": the " + BuildUtil.pairingName(eff.pairing) + " version" })),
        h("div", { class: "for place" }, h("span", { class: "dim", text: "Place:" }), h("span", { class: "place-ro", text: BuildUtil.placeName(BuildUtil.storyFurniture(s)) }), h("span", { class: "dim", text: "(from the main story)" })),
        forRow(s, "This version is for", h("span", { class: "grow" }),
          h("button", { text: "Duplicate", title: "A copy as a story of its own", onclick: ctx.dupScript }), h("button", { class: "danger", text: "Delete version", onclick: () => ctx.delScript() })),
        BuildUtil.fold(s, "key", { class: "set-sec" }, h("summary", { text: "Version key and file" }), idRow(id, idField(id))),
        h("div", { class: "sums" }, chips),
        BuildSettings.audience(s, () => { ctx.changed(); ctx.refreshHead(); }, true),
        h("p", { class: "help", text: own.length ? `Sets its own ${own.join(", ")}; the rest comes from the main story.` : "Its scene steps and lines are its own. The title, cast, when it plays, only if, scene setup and flags come from the main story: change them there." }),
        h("div", { class: "sprobs" }));
    }

    // ------------------------------------------------------------ whole document
    function render() {
      const keep = el.scrollTop;
      clear(el);
      const s = script();
      if (!s) {
        el.append(h("div", { class: "empty" }, h("p", { text: Store.state.pack ? "This mod has no stories yet. A story is dialogue that plays over OStim scenes, scene step by scene step. Start one, or paste a whole story as text." : "Pick a pack in the top bar, or make one with Pack menu > New pack." }),
          Store.state.pack ? [h("button", { class: "primary big", text: "New story", onclick: () => ctx.newScript() }), " ", h("button", { class: "big", text: "Import text", onclick: () => BuildText.openImport() })] : null));
        return;
      }
      if (!s.beats || typeof s.beats !== "object") s.beats = {};
      const so = BuildUtil.storyOrder(s);
      const doc = h("div", { class: "doc" }, headCard(s),
        h("p", { class: "beat-help" }, h("strong", { text: "Scene steps. " }), "A scene step is one moment of the story: a scene and the lines said in it. When its lines are done, the story goes on to the next scene step, lets the player choose, or ends."));
      so.order.forEach((id, n) => {
        if (n === so.order.length - so.lost.length) doc.append(h("h2", { class: "lost", text: "Not reached from the start" }));
        doc.append(beatSection(s, id));
      });
      doc.append(h("div", { class: "doc-end" }, h("button", { class: "addbtn", text: "Add a scene step at the end", title: "A new scene step after the last one; the scene step that ended the story goes on to it", onclick: () => { const id = ctx.addAtEnd(); ctx.structural(id); } })));
      el.append(doc);
      if (!document.getElementById("bl-emotions")) document.body.append(h("datalist", { id: "bl-emotions" }, EMOTIONS.map((e) => h("option", { value: e }))));
      const A = window.OsvActions;
      if (A && !document.getElementById("bl-faces")) document.body.append(h("datalist", { id: "bl-faces" }, A.EXPRESSIONS.map((e) => h("option", { value: e }))));
      if (A && !document.getElementById("bl-objects")) document.body.append(h("datalist", { id: "bl-objects" }, A.EQUIP_TYPES.map((e) => h("option", { value: e }))));
      growAll(el);
      el.scrollTop = keep;
    }
    function renderBeat(bid) {
      const old = el.querySelector(`section.beat[data-beat="${CSS.escape(bid)}"]`), s = script();
      if (!old || !s || !s.beats[bid]) return render();
      const sec = beatSection(s, bid); old.replaceWith(sec); growAll(sec);
    }
    function renderHead() {
      const old = el.querySelector("header.card"), s = script();
      if (!old || !s) return render();
      const c = headCard(s); old.replaceWith(c);
    }

    // ------------------------------------------------------------ problems inline
    function problems(items) {
      el.querySelectorAll(".bprobs, .sprobs").forEach((p) => clear(p));
      el.querySelectorAll(".p-error, .p-warn").forEach((n) => n.classList.remove("p-error", "p-warn"));
      const sid = Store.state.scriptId;
      for (const it of items) {
        if (it.scriptId !== sid && it.assetClass !== "body setup") continue;
        const cls = it.level === "error" ? "p-error" : "p-warn";
        let where = String(it.where).replace(/^script '[^']*'\s*/, "").replace(/^beat '[^']*'\s*/, "");
        let target = null;
        const sec = it.beatId ? el.querySelector(`section.beat[data-beat="${CSS.escape(it.beatId)}"]`) : null;
        const m = where.match(/^(line|choice) (\d+)/);
        if (sec && m) {
          target = sec.querySelector(m[1] === "line" ? `.lines .ln[data-i="${m[2]}"]` : `.choices .ch[data-i="${m[2]}"]`);
          where = where.replace(/^(line|choice) (\d+)/, (_, k, n) => (k === "line" ? "Line " : "Choice ") + (Number(n) + 1));
        }
        if (target) target.classList.add(cls);
        const box = sec ? sec.querySelector(".bprobs") : el.querySelector(".sprobs");
        if (!box || (sec && it.msg === "no lines" && sec.querySelector(".empty-lines"))) continue;   // the empty beat says it already
        const follower = !sec && /follows the player|requires .* to follow/i.test(it.msg);
        const go = target ? () => BuildUtil.reveal(target.querySelector("textarea, input"))
          : follower ? () => {
            const linked = QuestMode.storyStarts(sid)[0];
            const field = ".story-conditions .chks input:checked";
            if (linked) QuestMode.openConditions(linked.quest, linked.start, sid, field);
            else {
              settingsOpen = true;
              renderHead();
              BuildUtil.reveal(el.querySelector(field));
            }
          } : it.translation ? () => { TranslateUI.target = it.translation; Store.setMode("translate"); }
            : sec && it.msg.startsWith("Choose an opening scene.") ? () => BuildUtil.reveal(sec.querySelector(".bh .chip")) : null;
        box.append(h(go ? "button" : "div", { class: "prob " + cls, onclick: go },
          h("span", { class: "lv", text: it.level === "error" ? "Error" : "Warning" }), h("span", { text: BuildUtil.readable((where ? where + (/^is /.test(it.msg) ? " " : ": ") : "") + it.msg, Store.script(), sid) })));
        (sec || el.querySelector("header.card")).classList.add(cls);
      }
    }

    function scrollTo(bid, focus) {
      const sec = el.querySelector(`section.beat[data-beat="${CSS.escape(bid)}"]`);
      if (!sec) return;
      el.scrollTo({ top: sec.offsetTop - 56, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (focus) { const f = sec.querySelector(".lines textarea") || sec.querySelector(".bh button.chip"); f?.focus({ preventScroll: true }); }
    }

    return { render, renderBeat, renderHead, positions, problems, scrollTo, growAll: () => growAll(el) };
  };
})();
