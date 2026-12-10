/* Build mode: who a story is for, and its versions (docs/versions.md sections 2 and 3).
   A story can come in versions for different actors (a man and a woman, two women, a woman and a troll); in game
   OStim VN plays the first one that fits who is in the scene. Versions are named in words from their slots, never as
   letter codes, and are made or changed in an inline panel: one row per actor (Who: a human or a creature type;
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

    const all = () => Store.scripts();
    const eff = (id) => CheckCore.effective(all(), all()[id]);
    const name = (p) => BuildUtil.pairingName(p);
    const key = (p) => CheckCore.pairingKey(p);

    // the actors of a story, one row per actor, each role once: setup.positions' roles first, then the player and the
    // other cast roles (CheckCore.positionedRoles, as play mode's H.order); a partner as the second when n asks for two
    // or more (n = 1: a solo story, the player alone)
    function actorRoles(id, n) {
      const s = eff(id) || {};
      const pos = CheckCore.castRoles(s).length ? CheckCore.positionedRoles(s) : ["player"];
      if (pos.length < Math.min(2, n || 2)) pos.push("partner");
      return Array.from({ length: Math.max(n || 0, pos.length) }, (_, i) => (typeof pos[i] === "string" ? pos[i] : null));
    }
    const roleLabel = (r, i) => (!r ? `Actor ${i + 1}` : r === "player" ? "Player" : r === "partner" ? "Partner" : r[0].toUpperCase() + r.slice(1));
    function actorLabels(id, n) { return actorRoles(id, n).map(roleLabel); }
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
      const e = eff(id) || {}, kept = new Set(rows.length === 1 ? ["player"] : rows.map((r) => r.role).filter(Boolean));
      const gone = Object.keys(e.cast || {}).filter((r) => r !== "player" && !(e.cast[r] && e.cast[r].id === "player") && !kept.has(r));
      if (!gone.length) return false;
      const own = (k, v) => { if (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length && target.versionOf == null) delete target[k]; else target[k] = v; };
      const cast = Object.assign({}, e.cast); gone.forEach((r) => delete cast[r]);
      own("cast", cast);
      const setup = clone(target.setup || e.setup);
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
    function keepInherited(mainId) {
      const main = all()[mainId];
      ctx.members(mainId).filter((v) => v !== mainId).forEach((v) => {
        const s = all()[v]; let ch = false;
        for (const k of ["cast", "setup", "requires"]) if (s[k] === undefined && main[k] !== undefined) { s[k] = clone(main[k]); ch = true; }
        if (ch) ctx.changed(v);
      });
    }

    // ------------------------------------------------------------ the strip: "Who is in this story"
    function strip() {
      const sid = Store.state.scriptId; if (!all()[sid]) return null;
      const mainId = ctx.mainOf(sid), ids = ctx.members(mainId);
      const chip = (id) => {
        const p = eff(id).pairing, on = id === sid;
        return h("button", { class: "who-chip" + (on ? " on" : ""), role: "tab", "aria-selected": String(on),
          title: (id === mainId ? "The main story" : "A version of the story") + ` (script id ${id})` + (on ? "" : ". Click to edit it."),
          onclick: () => { if (!on) { close(); Store.select(id); } } },
          on ? h("span", { class: "tick", "aria-hidden": "true", text: "✓" }) : null, h("span", { text: name(p) }), BuildUtil.probIcon(ctx.probs(id)));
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
    function guessNew(mainId, n) {
      const taken = ctx.members(mainId).map((id) => key(eff(id).pairing));
      for (const p of ["F", "M", "FF", "MM", "MF", "FM"].filter((x) => x.length === n)) if (!taken.includes(key(p))) return CheckCore.pairingSlots(p);
      return Array.from({ length: n }, () => ({ type: "npc", sex: "*" }));
    }
    function open(m) {
      const sid = Store.state.scriptId, mainId = ctx.mainOf(sid);
      if (!all()[sid]) return;
      mode = m; setMain = true;
      const cur = CheckCore.pairingSlots(eff(m === "new" ? mainId : sid).pairing);
      const n = cur ? cur.length : 2;
      const slots = m === "edit" ? (cur || Array.from({ length: n }, () => ({ type: "npc", sex: "*" }))) : guessNew(mainId, n);
      const src = m === "edit" ? sid : mainId, roles = actorRoles(src, slots.length);
      rows = slots.map((x, i) => ({ label: roleLabel(roles[i], i), role: roles[i], type: x.type, sex: x.sex, dom: domOf(src, roles[i]) }));
      ctx.rerender();
      setTimeout(() => { const f = document.querySelector(".vpanel .vp-kind .on"); if (f) f.focus(); }, 0);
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
      const known = new Set(["npc"].concat(Store.state.actorTypes || []));
      const others = ctx.members(mainId).filter((id) => !(editing && id === sid));
      const clash = () => others.find((id) => key(eff(id).pairing) === key(value()));
      const mainAny = !editing && eff(mainId).pairing == null;
      const mainGuess = () => { const n = rows.length; const p = ["M", "F", "MF", "FM", "MM", "FF"].find((x) => x.length === n && key(x) !== key(value()) && !others.some((id) => id !== mainId && key(eff(id).pairing) === key(x))); return p || null; };

      const nameEl = h("strong", { class: "vp-name" });
      const note = h("p", { class: "vp-note", role: "status" });
      const go = h("button", { class: "primary big", text: editing ? "Apply" : "Create version" });
      const mainBox = h("input", { type: "checkbox", checked: setMain, onchange: (e) => { setMain = e.target.checked; refresh(); } });
      const mainRow = h("label", { class: "vp-main" }, mainBox, h("span"));
      function refresh() {
        const v = value(), c = clash();
        nameEl.textContent = name(v);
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
          const doms = h("div", { class: "seg vp-dom", role: "radiogroup", "aria-label": r.label + ": dom or sub" }, [["dom", "Dom"], ["sub", "Sub"], ["", "Any"]].map(([v, t]) =>
            h("button", { role: "radio", "aria-checked": String(r.dom === v), class: r.dom === v ? "on" : "", disabled: !r.role, text: t,
              title: r.role ? "" : "Name this actor in the cast first", onclick: () => { r.dom = v; drawRows(); refresh(); } })));
          list.append(h("div", { class: "vp-row" },
            h("span", { class: "vp-actor", text: r.label }),
            h("div", { class: "vp-who" }, kind, who, count, other),
            h("div", { class: "vp-sexwrap" }, h("span", { class: "dim", text: "Sex" }), seg),
            rows.length > 1 ? h("div", { class: "vp-sexwrap" }, h("span", { class: "dim", text: "Role" }), doms) : null,
            rows.length > 1 ? h("button", { class: "x", text: "Remove", title: "Leave this actor out", onclick: () => {
              rows.splice(i, 1);
              // one actor left: a solo story, and in game that actor is always the player (OStim VN needs the player in the scene)
              if (rows.length === 1) Object.assign(rows[0], { role: "player", label: "Player", dom: "" });
              drawRows(); refresh(); } }) : null,
            hint));
        });
      }
      const focusRow = (i) => setTimeout(() => { const f = list.querySelectorAll(".vp-kind")[i]; const b = f && f.querySelector(".on"); if (b) b.focus(); }, 0);
      const focusWho = (i) => setTimeout(() => { const f = list.querySelectorAll(".vp-row")[i]; const s = f && f.querySelector("select:not([hidden])"); if (s) s.focus(); }, 0);
      const focusSex = (i, v) => setTimeout(() => { const s = list.querySelectorAll(".vp-sex")[i]; const b = s && s.querySelector(".on"); if (b) b.focus(); }, 0);
      drawRows();
      const addRow = h("button", { class: "add", text: "Add another actor", onclick: () => { const roles = actorRoles(mainId, rows.length + 1), r = roles[rows.length]; rows.push({ label: roleLabel(r, rows.length), role: r, type: "npc", sex: "*", dom: "" }); drawRows(); refresh(); focusRow(rows.length - 1); } });

      go.onclick = () => {
        if (clash()) return;
        const v = value();
        if (editing) {
          const s = all()[sid], was = s.pairing;
          if (isMain && rows.length < (CheckCore.pairingSlots(was) || []).length) keepInherited(sid);
          s.pairing = v;
          saveDominant(s, sid);
          dropLeftOut(s, sid);
          ctx.changed(sid);
          // a version whose id was made from its old name follows the new name
          const slugOf = (p) => name(p).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
          const oldId = mainId + "-" + slugOf(was);
          if (!isMain && (sid === oldId || sid === ctx.scopedId(oldId))) {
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
      };
      const anyBtn = editing && isMain && eff(sid).pairing != null
        ? h("button", { class: "link", text: "Make it for anyone (no check)", title: "Remove the pairing: the story plays with any actors, any number",
          onclick: () => { delete all()[sid].pairing; mode = ""; rows = []; ctx.changed(sid); ctx.rerender(); } }) : null;

      const box = h("section", { class: "vpanel", "aria-label": editing ? "Who this is for" : "New version" },
        h("h3", { text: editing ? (isMain ? "Who the main story is for" : "Who this version is for") : "New version: who is it for?" }),
        h("p", { class: "dim", text: "One row per actor, in any order: OStim VN puts each actor in the scene slot that fits them, and Dom actors in the scene's dominant slot." +
          (editing ? "" : " The new version starts as a copy of the main story's scene steps and lines.") }),
        list, addRow,
        mainAny ? mainRow : null,
        h("div", { class: "vp-foot" }, h("span", { class: "dim", text: editing ? "Name: " : "This version: " }), nameEl, note, h("span", { class: "grow" }), anyBtn, go,
          h("button", { text: "Cancel", onclick: close })));
      box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } });
      refresh();
      return box;
    }

    return { strip, open, close, isOpen: () => !!mode };
  };
})();
