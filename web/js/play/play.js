/* Play mode (docs/archive/2026-12-04-studio-plan.md): the real overlay page (/index.html?studio=1) in an iframe over the 3D stage
   (js/stage3d.js), with js/play/host.js standing in for the DLL. The toolbar picks the script and the beat to start
   from, restarts and ends the scene, and names the cast. Before a script plays, "would it play?" (js/play/wouldplay.js)
   runs the DLL's checks with the actors typed in the cast fields, the pairing switch and the game state set in the
   check panel; when the game would not play it, the reason shows with a way to fix or skip the checks. "Preview language" (shown when
   the mod has translations) plays it in a translation, as a player with that game language sees it: a text with no
   translation shows in the mod's main language. Plain script; registers window.PlayMode for main.js. */
(function () {
  "use strict";
  const H = window.PlayHost;
  const STAGE_URL = new URL("../stage3d.js", document.currentScript.src).href;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let Store, root, $ = {}, frame = null, stageReady = null, pending = null, lastBeat = "", editedHint = false, verdict = null;
  const logs = [];
  // the language the overlay plays in: the main language, or a translation ("Preview language")
  let preview = "";
  const previewLang = () => preview || BuildUtil.mainLang();

  function text(t) {
    if (t == null) return "";
    if (typeof t !== "object") return String(t);
    const l = previewLang(), m = BuildUtil.mainLang();
    return String(t[l] != null ? t[l] : t[m] != null ? t[m] : t.en != null ? t.en : t[Object.keys(t)[0]] || "");
  }
  /** the Preview language picker: the main language and the mod's translations; hidden when there are none */
  function fillLangs() {
    const m = BuildUtil.mainLang(), list = [m].concat(window.TranslateCore ? TranslateCore.languages(Store.scripts(), m) : []);
    if (!list.includes(preview)) preview = "";
    const html = list.map((l) => `<option value="${esc(l)}">${esc(BuildUtil.langName(l))}${l === m ? " (main)" : ""}</option>`).join("");
    if ($.lang.innerHTML !== html) $.lang.innerHTML = html;
    $.lang.value = previewLang();
    $.langWrap.hidden = list.length < 2;
  }

  // ---------------------------------------------------------------- DOM
  function build(el) {
    el.classList.add("pl");
    el.innerHTML = `
      <div class="pl-bar">
        <label title="The story to play">Story <select data-k="script"></select></label>
        <label title="The scene step the story starts at">Start at <select data-k="beat"></select></label>
        <label title="Who the actors are, in actor order (setup.positions): men, women, or a creature a version is written for. The version of the story that fits them plays, as in game; the mannequins follow (blue for men, warm for women, grey-green with a label for creatures).">Who <select data-k="pairing"></select></label>
        <label data-k="langWrap" title="Play the story in a translation, as a player whose game is in that language sees it. A text with no translation shows in the main language." hidden>Preview language <select data-k="lang"></select></label>
        <button type="button" data-k="restart" title="Start the story again (unsaved edits included)">Restart</button>
        <button type="button" data-k="questbtn" aria-pressed="false" title="Talk to the mod's actors as a new game has them: pick a line, play its story, see the journal (Quests makes them)">Talk</button>
        <span class="pl-status" data-k="status"></span>
        <details class="pl-more" data-k="more">
          <summary title="The actors, the game's checks, flags, the camera and the log">More <span class="pl-dot" data-k="moreDot" hidden></span><span class="caret" aria-hidden="true">▾</span></summary>
          <div class="pl-more-list">
            <span class="pl-place" data-k="place" title="Where the story happens (Place in the story card, setup.furniture). The 3D preview draws a scene's furniture as a box."></span>
            <div class="pl-more-cast"><span class="pl-more-h">Actors</span><span class="pl-cast" data-k="cast" title="The actors in the scene, by cast role. Clear a name to leave that actor out; type another character's name to test the cast check."></span></div>
            <button type="button" class="pl-verdict" data-k="check" aria-pressed="false" title="Would the game play this script with these actors and this game state? (the DLL's checks)">Would it play?</button>
            <label title="A scene step whose scene is not in the scene list plays its fallback, as the DLL does when the animation pack is missing"><input type="checkbox" data-k="standins"> Use stand-in scenes</label>
            <label title="These default lines come from OStim VN’s overlay, after a scene ends. This switch changes Play only."><input type="checkbox" data-k="closingLines"> OStim VN closing lines</label>
            <label title="When a story would not play in this preview game state, set the flags, hour and switches it needs (preview only, never the pack) and play it"><input type="checkbox" data-k="fitState"> Always set the game state to fit</label>
            <div class="pl-more-row">
              <button type="button" data-k="flagsbtn" aria-pressed="false" title="OStim VN flags written by sets in this session; they carry over to the next play">Flags</button>
              <button type="button" data-k="cam" title="Reset the camera">Camera</button>
              <button type="button" data-k="logbtn" aria-pressed="false">Log</button>
              <button type="button" data-k="end" title="End the scene from outside the page, as OStim would">End scene</button>
            </div>
          </div>
        </details>
      </div>
      <div class="pl-fit-note" data-k="fitNote" hidden><span data-k="fitText" role="status"></span>
        <button type="button" data-k="fitDismiss" aria-label="Dismiss preview changes">&times;</button></div>
      <div class="pl-view" data-k="view">
        <div class="pl-stage" data-k="stage"></div>
        <div class="pl-empty" data-k="empty" hidden><p class="pl-empty-t" data-k="emptyText">This mod has no stories yet.</p><p class="pl-empty-s" data-k="emptySub"></p>
          <div class="pl-empty-row"><button type="button" class="primary" data-k="emptyWrite">Write a story</button> <button type="button" data-k="emptyTalk" hidden>Talk</button></div></div>
        <div class="pl-note" data-k="note" hidden role="status"><p class="pl-note-t" data-k="noteText"></p><p class="pl-note-s" data-k="noteSub"></p>
          <div class="pl-note-row"><button type="button" class="primary" data-k="noteGo">Go on</button> <button type="button" data-k="noteEdit">Write the lines</button> <button type="button" data-k="noteEnd">End the scene</button></div></div>
        <div class="pl-cursor" data-k="cursorHint" hidden>The mouse turns the camera. <button type="button" data-k="cursorBack">Back to the page</button> <span>(Esc)</span></div>
        <div class="pl-ended" data-k="ended" hidden><p data-k="endedText">The scene ended.</p><p class="pl-why" data-k="endedWhy" hidden></p>
          <button type="button" data-k="restart2">Restart</button> <button type="button" class="primary" data-k="fitPlay" hidden>Set it and play</button> <button type="button" data-k="anyway" hidden>Play anyway</button> <button type="button" data-k="whyBtn" hidden>Game state</button></div>
        <aside class="pl-check" data-k="checkPanel" hidden><div class="pl-log-head">Would it play? <button type="button" data-k="checkClose" aria-label="Close">×</button></div><div class="pl-check-body" data-k="checkBody"></div></aside>
        <aside class="pl-quest" data-k="quest" hidden><div class="pl-log-head">Talk (a new game) <button type="button" data-k="questClose" aria-label="Close">×</button></div><div class="pl-quest-body" data-k="questBody"></div></aside>
        <aside class="pl-flags" data-k="flags" hidden><div class="pl-log-head">Flags (this session) <button type="button" data-k="flagsreset">Reset</button></div><div class="pl-log-body" data-k="flagsbody"></div></aside>
        <aside class="pl-log" data-k="log" hidden><div class="pl-log-head">Log <button type="button" data-k="logclear">Clear</button></div><div class="pl-log-body" data-k="logbody"></div></aside>
      </div>
      <div class="pl-fx" data-k="fx" hidden><span class="pl-fx-h" title="What this scene step does in game beside its lines (OStim does it; the preview has no clothes, faces or objects)">In game</span><span class="pl-fx-list" data-k="fxList" aria-live="polite"></span><span class="pl-fx-act" data-k="fxAct"></span></div>`;
    el.querySelectorAll("[data-k]").forEach((n) => { $[n.dataset.k] = n; });
  }

  // ---------------------------------------------------------------- pickers, cast, status
  // stories: main scripts; their versions are picked by the pairing switch (docs/versions.md)
  const mainOf = (id) => { const all = Store.scripts(), s = all[id]; return s && typeof s.versionOf === "string" && all[s.versionOf] ? s.versionOf : id; };
  const versionsOf = (id) => { const all = Store.scripts(); return [id].concat(Object.keys(all).filter((k) => all[k] && all[k].versionOf === id)); };
  const effOf = (id) => { const all = Store.scripts(); return all[id] ? CheckCore.effective(all, all[id]) : null; };
  /** a script's pairing (letters or a slot list, with the main script's filled in), or null */
  const pairingOf = (id) => { const all = Store.scripts(); const p = all[id] && window.CheckCore ? CheckCore.effective(all, all[id]).pairing : null; return p == null || p === "" ? null : p; };
  const spelled = () => H.spelled();
  /** a pairing in words: "Man + Woman", "Woman + Troll" */
  const pairName = (p) => CheckCore.pairingName(p, spelled());
  function fillScripts() {
    const all = Store.scripts(), cur = mainOf(blockedStart?.scriptId || (H.version && H.version.asked ? H.version.asked : H.scriptId || Store.state.scriptId));
    const mains = Object.keys(all).filter((id) => mainOf(id) === id);
    const html = mains.map((id) => {
      const ps = versionsOf(id).map(pairingOf).filter((p) => p != null).map(pairName);
      return `<option value="${esc(id)}" >${all[id] && all[id].title ? esc(text(all[id].title)) : "Untitled story"}${ps.length ? " (" + esc(ps.join(", ")) + ")" : ""}</option>`;
    }).join("") || `<option value="">(no stories yet)</option>`;
    if ($.script.innerHTML !== html) $.script.innerHTML = html;
    $.script.value = all[cur] ? cur : mains[0] || "";
    fillPairing(); fillBeats();
  }
  // the pairing switch: for the story's actor count every Man / Woman combination, plus one option per version whose
  // pairing has a creature slot ("Woman + Troll"), plus "As the scene says". H.sexes holds the slots of the pick.
  // H.pairingFor: the story the switch was last set for (quest-preview.js sets it with H.sexes)
  let pairOpts = [];
  function roleWord(s, r) { return H.names[r] || H.defaultName(s, r, $.script.value); }
  function pairingOptions(id) {
    const s = Store.scripts()[id], CC = window.CheckCore;
    if (!s || !CC) return [];
    // each actor count the story's versions have (a solo version and a pair one: both), the main story's first
    const orders = {};
    versionsOf(id).forEach((v) => { const e = effOf(v), o = e && H.order(e); if (o && !orders[o.length]) orders[o.length] = { s: e, order: o }; });
    const sp = spelled(), out = [];
    const add = (slots) => {
      const key = CC.pairingKey(slots), at = orders[slots.length];
      if (!at || out.some((o) => o.key === key)) return;
      out.push({ key, slots, label: CC.pairingName(slots, sp), title: at.order.map((r, i) => `${roleWord(at.s, r)}: ${CC.slotName(slots[i], sp)}`).join(", ") });
    };
    for (const { order } of Object.values(orders)) { const n = order.length; if (n <= 4) for (let k = 0; k < 1 << n; k++) add(order.map((_, i) => ({ type: "npc", sex: (k >> (n - 1 - i)) & 1 ? "F" : "M" }))); }
    for (const v of versionsOf(id)) {
      const sl = CC.pairingSlots(pairingOf(v));
      // a human slot with "any" sex is played as a man here; a creature keeps its sex ("*" fits both)
      if (sl && sl.some((x) => x.type !== "npc")) add(sl.map((x) => (x.type === "npc" && x.sex === "*" ? { type: "npc", sex: "M" } : x)));
    }
    return out;
  }
  function fillPairing() {
    const id = $.script.value, s = Store.scripts()[id];
    if (!s) { $.pairing.innerHTML = ""; H.sexes = null; pairOpts = []; return; }
    pairOpts = pairingOptions(id);
    const html = `<option value="">As cast</option>` + pairOpts.map((o) => `<option value="${esc(o.key)}" title="${esc(o.title)}">${esc(o.label)}</option>`).join("");
    if ($.pairing.innerHTML !== html) $.pairing.innerHTML = html;
    defaultPairing(id);
    const cur = H.toSlots(H.sexes), key = cur ? CheckCore.pairingKey(cur) : "";
    const o = pairOpts.find((x) => x.key === key);
    $.pairing.value = o ? o.key : "";
    $.pairing.title = o ? o.title : "The actors' sexes come from the scene's slots";
  }
  /** a story the switch is not set for yet: the first option the story, else one of its versions, fits (a "Woman +
      Werewolf" story plays as that, not as the last story's Man + Woman; a woman's story with a female player) */
  function defaultPairing(id) {
    const m = mainOf(id);
    if (!Store.scripts()[m] || (H.pairingFor && mainOf(H.pairingFor) === m)) return;
    H.pairingFor = m;
    H.names = {};
    const story = effOf(id);
    const bindings = H.roles(story).map((r) => story.cast[r]?.id).filter(Boolean);
    if (bindings.length) {
      H.sexes = story.pairing != null && bindings.every((id) => Store.npc(id)) ? inferredSlots(story, id) : null;
      return;
    }
    const opts = pairingOptions(m);
    for (const v of versionsOf(m)) {
      const p = pairingOf(v), o = p != null ? opts.find((x) => CheckCore.fitsAnyOrder(p, x.slots)) : null;
      if (o) { H.sexes = o.slots.map((x) => Object.assign({}, x)); return; }
    }
    H.sexes = null;
  }
  /** the switch's slots that make a version play: the first option its pairing fits */
  function sexesFor(versionId) {
    const p = pairingOf(versionId), s = Store.scripts()[mainOf(versionId)];
    if (p == null || !s) return H.sexes;
    const o = pairingOptions(mainOf(versionId)).find((x) => CheckCore.fitsAnyOrder(p, x.slots));
    return o ? o.slots.map((x) => Object.assign({}, x)) : H.sexes;
  }
  function fillBeats() {
    const version = blockedStart ? verdict?.version : H.version?.id;
    const playing = version && mainOf(version) === $.script.value ? version : $.script.value;
    const s = Store.scripts()[playing];
    const beats = (s && s.beats) || {};
    const fur = s && window.CheckCore ? ((CheckCore.effective(Store.scripts(), s) || s).setup || {}).furniture : undefined;
    $.place.textContent = s && window.BuildUtil ? "Place: " + BuildUtil.placeName(fur) : "";
    const html = `<option value="">${s?.start ? esc(BuildUtil.beatLabel(s, s.start)) + " (start)" : "The start"}</option>` +
      BuildUtil.storyOrder(s).order.filter((b) => b !== s?.start)
        .map((b) => `<option value="${esc(b)}">${esc(BuildUtil.beatLabel(s, b))}</option>`).join("");
    if ($.beat.innerHTML !== html) $.beat.innerHTML = html;
    const picked = blockedStart?.beatId ?? (playing === H.scriptId ? H.startBeat : "");
    $.beat.value = picked !== s?.start && beats[picked] ? picked : "";
  }
  // the cast fields: one per actor of the story (H.order), filled with the names typed so far
  /** the script whose actors the pairing switch stands for: of the story's versions, the first with as many actors as
      the switch has slots (a story may have a solo version and a pair one), else the script itself */
  function actorScript(id) {
    const pick = H.toSlots(H.sexes);
    if (pick && id) for (const v of versionsOf(mainOf(id))) { const e = effOf(v); if (e && H.order(e).length === pick.length) return e; }
    return effOf(id);
  }
  function nameFor(s, r, id) {
    if (H.names[r] != null) return H.names[r];
    const x = r !== "player" && H.slotOf(s, r);
    if (x && x.type !== "npc" && !s?.cast?.[r]?.id) return CheckCore.typeName(x.type, spelled());
    return H.defaultName(s, r, id);
  }
  let castFor = "";
  function renderCast(id) {
    id = id || H.scriptId || $.script.value;
    const s = actorScript(id), list = H.order(s);
    const key = id + "|" + list.join(",") + "|" + (H.toSlots(H.sexes) ? CheckCore.pairingKey(H.toSlots(H.sexes)) : "") + "|" + list.map((r) => nameFor(s, r, id)).join(",");
    if (castFor === key && $.cast.children.length) return;
    if ($.cast.contains(document.activeElement)) return;
    castFor = key;
    $.cast.innerHTML = list.map((r) => {
      const c = s && s.cast && s.cast[r], tip = r === "player" ? "The player" : c && c.id ? `Cast role '${r}': the character ${c.id}${c.optional ? " (optional)" : ""}` : `Cast role '${r}': any actor`;
      const label = H.defaultName(s, r, id);
      return `<label title="${esc(tip)}">${esc(label)} <input data-role="${esc(r)}" value="${esc(nameFor(s, r, id))}" size="9" ${r === "player" ? "" : 'placeholder="(not there)"'}></label>`;
    }).join("");
  }

  function inferredSlots(s, id) {
    if (!s) return null;
    const roles = H.order(s);
    const opening = CheckCore.firstScene(s, Store.state.scenes);
    const scene = CheckCore.sceneSlots(opening?.[1]);
    const speaker = BuildUtil.questSpeaker(s, id);
    return BuildUtil.castSeating(s, roles, scene, speaker).slots;
  }

  // ---------------------------------------------------------------- would it play? (js/play/wouldplay.js)
  /** the actors the cast fields name, as the check takes them: { role, name, id, sex, type } (the player apart; type
      "npc" for people). Sex and type come from the pairing switch, else from the start scene's slots */
  function castActors(id) {
    const s = actorScript(id); if (!s) return { actors: [], playerSex: "", playerType: "npc" };
    const order = H.order(s);
    const pick = H.toSlots(H.sexes) || inferredSlots(s, id);
    const slotAt = (i) => pick[i] || { type: "npc", sex: "*" };
    const sexAt = (i) => { const x = slotAt(i).sex; return x === "*" ? "" : x; };
    const typeAt = (i) => slotAt(i).type || "npc";
    const actors = [];
    order.forEach((r, i) => {
      if (r === "player") return;
      const name = String(nameFor(s, r, id) || "").trim();
      if (!name) return;
      const cid = s.cast?.[r]?.id || (r === "partner" && BuildUtil.questSpeaker(s, id)?.id);
      let aid = "";
      if (cid && (name.toLowerCase() === String(cid).toLowerCase() || name.toLowerCase() === String(H.defaultName(s, r, id)).toLowerCase())) aid = cid;
      else aid = H.idOfName(name) || "typed:" + name.toLowerCase();
      actors.push({ role: r, name, id: aid, sex: sexAt(i), type: typeAt(i) });
    });
    const pi = order.indexOf("player");
    return { actors, playerSex: pi < 0 ? "" : sexAt(pi), playerType: pi < 0 ? "npc" : typeAt(pi) };
  }
  function sceneKnown(id) { return !!CheckCore.findScene(Store.state.scenes, id) || !!(window.__playStage && window.__playStage.has && window.__playStage.has(id)); }
  function check(id, beatId) {
    id = id || blockedStart?.scriptId || $.script.value;
    beatId = beatId ?? (blockedStart?.scriptId === id ? blockedStart.beatId : $.beat.value);
    if (!id || !Store.scripts()[id]) { verdict = null; renderVerdict(); return null; }
    const ids = [];
    for (const sc of Object.values(Store.scripts())) for (const b of Object.values((sc && sc.beats) || {})) if (b) ids.push(b.scene, ...[].concat(b.fallback == null ? [] : b.fallback));
    if (window.BuildUtil && BuildUtil.askScenes) BuildUtil.askScenes(ids);
    const ca = castActors(id);
    verdict = WouldPlay.preview({ scripts: Store.scripts(), storyId: id, beatId, actors: ca.actors, playerSex: ca.playerSex, playerType: ca.playerType, flags: H.flags || {}, spelled: spelled(),
      scenes: Store.state.scenes || {}, known: sceneKnown });
    verdict.storyId = id;
    verdict.beatId = beatId;
    renderVerdict();
    return verdict;
  }
  const REASON_TEXT = { cast: "the cast doesn't fit the actors", actors: "wrong number of actors", sexes: "the actors don't fit any version", requirements: "OStim's actor requirements of the start scene", invalid: "the script is broken (versionOf or pairing)",
    scenes: "a scene doesn't fit or a scene trigger has no match", busy: "an actor is busy", quest: "a quest stage", global: "a global", "not-follower": "not a follower", rank: "relationship rank",
    item: "an item", hour: "the hour", flags: "a flag", nearby: "not near", condition: "perk conditions", test: "dev test only", trigger: "no trigger", "unknown-script": "no such script" };
  /** a version in words: "Woman + Troll" (its pairing), or its id when it has none */
  const versionWords = (vid) => { const p = pairingOf(vid); return p != null ? pairName(p) : vid; };
  const reasonText = (r) => REASON_TEXT[r] || (/^no-/.test(r) ? "no " + r.slice(3) + " near" : r);
  function renderVerdict() {
    const v = verdict;
    $.check.classList.toggle("ok", !!(v && v.ok)); $.check.classList.toggle("bad", !!(v && !v.ok));
    $.check.textContent = !v ? "Would it play?" : v.ok ? "Would play" : `Off in game: ${reasonText(v.reason)}`;
    $.check.title = !v ? "" : v.ok ? "The game would play it with these actors and this game state" : `In game: ${reasonText(v.reason)}. ${v.detail}`;
    if (!$.checkPanel.hidden) renderCheckPanel();
    renderMoreDot();
    // Keep the blocked request (including the selected version and beat) when the controls are redrawn.
    if (!$.ended.hidden && blockedStart && v?.storyId === blockedStart.scriptId) renderBlocked(v);
  }
  let blockedStart = null;
  function retryBlocked(force, fit) {
    if (blockedStart) schedule(blockedStart.scriptId, blockedStart.beatId, force, fit);
  }
  const readable = (message, id) => BuildUtil.readable(message, Store.scripts()[id], id);
  function renderCheckPanel() {
    const v = verdict, b = $.checkBody;
    // redrawn on every change: keep the focused field focused
    const fk = document.activeElement && b.contains(document.activeElement) ? document.activeElement.dataset.fk : "";
    b.textContent = "";
    if (!v) { b.innerHTML = `<p class="dim">No script picked.</p>`; return; }
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const head = el("p", "pl-v " + (v.ok ? "ok" : "bad"), v.ok ? `In game it plays${v.version && v.version !== v.storyId ? " (version " + versionWords(v.version) + ")" : ""}.` : `In game it doesn't play: ${reasonText(v.reason)}.`);
    b.append(head);
    if (!v.ok && v.detail) b.append(el("p", "pl-d", readable(v.detail, v.version || v.storyId) + (v.routeLabel ? ` (${v.routeLabel})` : "")));
    const ul = el("ul", "pl-routes");
    v.routes.forEach((r) => {
      const li = el("li", r.on ? (r.ok ? "ok" : "bad") : "off");
      li.append(el("span", "lbl", r.label), el("span", "res", !r.on ? (r.key === "test" ? "not a test script" : "not a trigger of this script") : r.ok ? "yes" + (r.version && r.version !== v.storyId ? " (" + versionWords(r.version) + ")" : "") : `no: "${reasonText(r.reason)}"`));
      if (r.on && !r.ok && r.detail && r.key !== v.route) li.title = readable(r.detail, r.version || v.storyId);
      ul.append(li);
    });
    b.append(ul);
    // game state
    b.append(el("h4", "", "Game state"));
    const ca = castActors(v.storyId);
    const who = (type, sex) => (type === "npc" && !sex ? "" : CheckCore.slotName({ type, sex: sex || "*" }, spelled()));
    const whoP = who(ca.playerType, ca.playerSex);
    b.append(el("p", "dim", "Actors: Player" + (whoP ? " (" + whoP + ")" : "") + ca.actors.map((a) => {
      const kind = who(a.type, a.sex);
      const w = kind.toLowerCase() === String(a.name).toLowerCase() ? "" : kind;
      return `, ${a.name}${w ? " (" + w + ")" : ""}`;
    }).join("") +
      ". Change them in the cast fields and with Who; clear a name to leave that actor out."));
    const row = (label, input) => { const l = el("label", "pl-gs"); l.append(input, el("span", "", label)); return l; };
    const hour = Object.assign(el("input"), { type: "number", min: 0, max: 24, step: 0.5, value: WouldPlay.game.hour, className: "num" });
    hour.dataset.fk = "hour";
    hour.oninput = () => { WouldPlay.game.hour = Math.max(0, Math.min(24, +hour.value || 0)); check(v.storyId); };
    const hl = el("label", "pl-gs"); hl.append(el("span", "", "Hour of day"), hour); b.append(hl);
    const busy = Object.assign(el("input"), { type: "checkbox", checked: !!WouldPlay.game.busy });
    busy.dataset.fk = "busy";
    busy.onchange = () => { WouldPlay.game.busy = busy.checked; check(v.storyId); };
    b.append(row("An actor is already in an OStim scene (busy; only a mod's start checks it)", busy));
    (v.toggles || []).forEach((t) => {
      const c = Object.assign(el("input"), { type: "checkbox", checked: WouldPlay.game.pass[t.key] !== false });
      c.dataset.fk = "t:" + t.key;
      c.onchange = () => { WouldPlay.game.pass[t.key] = c.checked; check(v.storyId); };
      b.append(row(readable(t.label, v.version || v.storyId), c));
    });
    // flags: the ones the script reads, and the session's
    b.append(el("h4", "", "Flags"));
    const s = effOf(v.storyId), startFlags = (s && s.requires && s.requires.flags) || {};
    const names = WouldPlay.requirementsOf(s).flatMap((rq) => Object.keys(rq.flags || {}));
    b.append(flagEditor([...new Set(names)], (k) => (startFlags[k] != null ? "wants " + startFlags[k] : "")));
    const foot = el("div", "pl-check-foot");
    if (v.changes) {
      const fit = el("button", "primary", "Set it and play");
      fit.type = "button";
      fit.onclick = () => schedule(v.storyId, v.beatId, false, true);
      foot.append(fit);
    }
    const go = el("button", !v.ok && !v.changes ? "primary" : "", v.ok ? "Restart" : "Play anyway");
    go.type = "button";
    go.onclick = () => schedule(v.storyId, v.beatId, !v.ok);
    foot.append(go);
    b.append(foot);
    if (fk) { const n = [...b.querySelectorAll("[data-fk]")].find((x) => x.dataset.fk === fk); if (n) n.focus(); }
  }
  /** an editable list of flags (H.flags): the given names first, then every flag set this session; + a new one */
  function flagEditor(names, hint) {
    const box = document.createElement("div"); box.className = "pl-flagedit";
    const keys = [...new Set(names.concat(Object.keys(H.flags || {})))];
    const changed = () => { if (verdict) check(verdict.storyId); renderFlags(); };
    keys.forEach((k) => {
      const l = document.createElement("label");
      const inp = Object.assign(document.createElement("input"), { type: "number", step: 1, value: H.flags[k] != null ? H.flags[k] : "", placeholder: "0" });
      inp.dataset.fk = "f:" + k; inp.setAttribute("aria-label", "Flag " + k);
      inp.oninput = () => { if (inp.value === "") delete H.flags[k]; else H.flags[k] = Math.trunc(+inp.value); if (verdict) check(verdict.storyId); };
      inp.onchange = changed;
      const c = document.createElement("code"); c.textContent = k;
      const h = document.createElement("span"); h.className = "dim"; h.textContent = hint ? hint(k) : "";
      l.append(c, inp, h); box.append(l);
    });
    const add = document.createElement("form");
    add.className = "pl-flagadd";
    add.innerHTML = `<input name="k" placeholder="flag name" aria-label="New flag name"><input name="v" type="number" step="1" value="1" aria-label="Value"><button type="submit">Set</button>`;
    add.onsubmit = (e) => { e.preventDefault(); const k = add.k.value.trim(); if (!k) return; H.flags[k] = Math.trunc(+add.v.value || 0); changed(); };
    box.append(add);
    if (!keys.length) { const p = document.createElement("p"); p.className = "dim"; p.textContent = "No flags yet. Choices, scene steps and story ends with \"sets\" write them; they stay for the next play until Reset."; box.prepend(p); }
    return box;
  }
  function lastStep() {
    const story = Store.scripts()[H.scriptId];
    return story ? BuildUtil.beatLabel(story, lastBeat) : "Last step";
  }
  function renderStatus() {
    const st = H.st;
    if (!st) { $.status.textContent = ""; return; }
    const sc = (Store.state.scenes || {})[st.sceneId];
    const parts = [];
    parts.push((st.name || st.sceneId) + (st.transition ? " (transition)" : "") + (st.preview ? "" : " · no preview"));
    if (st.maxSpeed > 0) parts.push(`speed ${(st.speed | 0) + 1}/${st.maxSpeed + 1}`);
    if (st.auto) parts.push("OStim auto");
    if (lastBeat) parts.push(lastStep());
    if (!st.active) parts.push("ended");
    if (H.version && H.version.id && H.version.id !== mainOf(H.version.id)) parts.push("version " + versionWords(H.version.id));
    if (editedHint) parts.push("edited: Restart to play the changes");
    renderFx();
    $.status.textContent = parts.join(" · ");
    $.status.title = st.sceneId + (sc && sc.pack ? " (" + sc.pack + ")" : "");
    $.status.classList.toggle("edited", editedHint);
  }

  // ---------------------------------------------------------------- what the story does in game (js/play/effects.js)
  // a row under the scene: the beat's clothes, faces, excitement, climax, objects, moans, sequence and `then` in words,
  // a line's face when it shows, Back's excitement; buttons to make an actor climax (stories with climax / onClimax)
  // and to end a sequence. An entry with keep 1 stays through the next beat (a climax that jumped, a story's start)
  let fx = [], fxStarted = false, fxClimax = false, fxActKey = "";
  function fxName(who) {
    const st = H.st; if (!st) return "";
    const actors = st.actors || [], others = actors.filter((a) => !a.player);
    let a = null;
    if (who === "player") a = actors.find((x) => x.player);
    else if (st.roles && st.roles[who] != null) a = actors.find((x) => x.formId === st.roles[who]);
    else if (/^partner(\d*)$/.test(who)) a = others[(+(who.slice(7)) || 1) - 1];
    return a ? a.name || (a.player ? "Player" : "Partner") : "";
  }
  const fxOpts = () => ({ nameOf: fxName, text, sceneOf: (id) => (Store.state.scenes || {})[id] || null });
  function fxBeat(scriptId, id) {
    const s = H.scripts()[scriptId || (H.st && H.st.script) || H.scriptId], b = s && s.beats && s.beats[id];
    // a line's face of this beat may come before the beat's event (the page shows the first line first)
    fx = fx.filter((c) => (c.beat && c.beat === id) || c.keep-- > 0);
    if (s && window.OsvEffects) {
      fxClimax = OsvEffects.usesClimax(s);
      const w = (fxStarted ? [] : OsvEffects.storyWords(s, fxOpts())).concat(b ? OsvEffects.words(b, fxOpts()) : []);
      fxStarted = true;
      fx = w.map((t, i) => ({ key: "beat:" + i, text: t, keep: 0 })).concat(fx);   // the beat's own first
    }
    renderFx();
  }
  function fxAdd(t, o) {
    o = o || {};
    if (o.key) fx = fx.filter((c) => c.key !== o.key);
    fx.push({ key: o.key || "", text: String(t), keep: o.keep | 0, beat: o.beat || "" });
    renderFx();
  }
  function fxReset() { fx = []; fxStarted = false; fxClimax = false; fxActKey = "x"; renderFx(); }
  function renderFx() {
    const html = fx.map((c) => `<span>${esc(c.text)}</span>`).join("");
    if ($.fxList.innerHTML !== html) $.fxList.innerHTML = html;
    const st = H.st, on = !!(st && st.active);
    const climax = on && fxClimax ? st.actors || [] : [];
    const key = (on && st.sequence ? "seq|" : "|") + climax.map((a) => a.formId + ":" + (a.name || "")).join(",");
    if (key !== fxActKey) {
      fxActKey = key;
      $.fxAct.textContent = "";
      const btn = (label, title, data, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.title = title; Object.assign(b.dataset, data); b.onclick = fn; $.fxAct.append(b); };
      if (on && st.sequence) btn("Sequence ends", `In game the sequence${H.sequenceId ? " " + H.sequenceId : ""} plays its scenes, then the story goes on by itself. Here you end it`, { fx: "seq" }, () => H.endSequence());
      climax.forEach((a) => {
        const n = a.name || (a.player ? "Player" : "Partner");
        btn("Climax: " + n, `${n} climaxes now, as in game at full excitement: the story follows its onClimax (a held climax does nothing)`, { fx: "climax", form: String(a.formId) }, () => H.climax(a.formId));
      });
    }
    $.fx.hidden = !on || (!fx.length && !$.fxAct.children.length);
  }

  // ---------------------------------------------------------------- log
  function log(msg, level) {
    logs.push({ t: new Date().toTimeString().slice(0, 8), msg: String(msg), level: level || "info" });
    if (logs.length > 400) logs.splice(0, logs.length - 400);
    if (level === "error") console.warn("play:", msg);
    if (!$.log.hidden) renderLog();
    $.logbtn.textContent = "Log" + (logs.some((l) => l.level === "error" && !l.seen) ? " !" : "");
    renderMoreDot();
  }
  /** the More menu's dot: the game wouldn't play the story, or the log has an error not seen yet */
  function renderMoreDot() {
    const bad = !!(verdict && !verdict.ok), err = logs.some((l) => l.level === "error" && !l.seen);
    $.moreDot.hidden = !bad && !err;
    $.moreDot.title = bad ? `Off in game: ${reasonText(verdict.reason)}` : err ? "The log has an error" : "";
  }
  function renderLog() {
    $.logbody.innerHTML = logs.slice(-200).map((l) => { l.seen = true; return `<div class="${esc(l.level)}"><time>${l.t}</time> ${esc(l.msg)}</div>`; }).join("");
    $.logbody.scrollTop = $.logbody.scrollHeight;
    $.logbtn.textContent = "Log";
    renderMoreDot();
  }

  // ---------------------------------------------------------------- sessions
  let startRequest = 0;
  function schedule(scriptId, beatId, force, fit) {
    startRequest++;
    const first = !pending;
    pending = { scriptId, beatId, force, fit };
    if (first) setTimeout(() => { const p = pending; pending = null; start(p.scriptId, p.beatId, p.force, p.fit, startRequest); }, 0);
  }
  function renderBlocked(v) {
    const id = blockedStart.scriptId;
    const title = BuildUtil.titleOf(Store.scripts()[id], Store.state.lang) || "Untitled story";
    if (blockedStart.opening) {
      $.endedText.textContent = "Opening unavailable";
      $.endedWhy.textContent = readable(blockedStart.opening, id);
      $.endedWhy.hidden = false;
      $.restart2.hidden = false;
      return;
    }
    $.endedText.textContent = v.ok ? `In game “${title}” would play now.` : `In game “${title}” would not play: ${reasonText(v.reason)}.`;
    $.endedWhy.textContent = readable(v.detail || "", v.version || id); $.endedWhy.hidden = v.ok || !v.detail;
    $.fitPlay.hidden = !v.changes;
    $.anyway.classList.toggle("primary", !v.changes);
    $.anyway.hidden = v.ok; $.whyBtn.hidden = v.ok; $.restart2.hidden = !v.ok;
  }
  function blocked(scriptId, beatId, v) {
    blockedStart = { scriptId, beatId, opening: v.reason === "opening-unavailable" ? v.detail : "" };
    $.ended.hidden = false;
    renderBlocked(v);
    renderStatus();
  }
  function fitState(v) {
    WouldPlay.applyChanges(v.changes, H.flags, WouldPlay.game);
    const values = [], matched = [];
    for (const { key, value, label } of v.changes) {
      if (key === "hour") values.push(`hour = ${value}`);
      else if (key.startsWith("flag|")) values.push(`${key.slice(5)} = ${value}`);
      else matched.push(label);
    }
    $.fitText.textContent = "Preview: " + [values.length && "set " + values.join(", "), matched.length && "matched " + matched.join(", ")].filter(Boolean).join("; ");
    $.fitNote.hidden = false;
    renderFlags();
  }
  /** no story to play: say so (and what to do), with no scene and no page behind it */
  function showEmpty(on) {
    $.empty.hidden = !on;
    $.view.classList.toggle("is-empty", on);
    for (const k of ["script", "beat", "pairing", "restart"]) $[k].disabled = on;
    if (!on) return;
    const m = Store.quests ? Store.quests(false) : null, quests = !!(m && Object.keys(m.quests || {}).length);
    $.emptyText.textContent = Store.state.pack ? "This mod has no stories yet." : "No mod is open.";
    $.emptySub.textContent = !Store.state.pack ? "Open a mod on the home page, then play its stories here."
      : quests ? "Write a story in Stories to see it play here. Talk tries the quests' lines now." : "Write a story in Stories, then play it here as in game.";
    $.emptyWrite.hidden = !Store.state.pack;
    $.emptyTalk.hidden = !quests || !window.PlayQuest;
  }
  async function start(scriptId, beatId, force, fit, request) {
    await stageReady;
    if (request !== startRequest) return;
    $.ended.hidden = true; lastBeat = ""; editedHint = false; hideNote(); fxReset();
    $.fitPlay.hidden = true; $.fitNote.hidden = true;
    $.anyway.hidden = true; $.whyBtn.hidden = true; $.restart2.hidden = false; $.endedWhy.hidden = true;
    $.stage.hidden = false;
    blockedStart = null;
    H.drop();
    if (frame) { frame.remove(); frame = null; }
    if (!scriptId) { fillScripts(); scriptId = $.script.value; }
    if (scriptId) await H.loadCharNames(scriptId);
    if (request !== startRequest) return;
    if (!scriptId || !Store.scripts()[scriptId]) {
      // nothing to play: no scene, no page, no trigger lines from an empty thread
      H.scriptId = ""; H.startBeat = "";
      verdict = null; renderVerdict(); fillScripts(); renderStatus();
      showEmpty(true);
      stageReady.then((s) => s && s.setVisible(false));
      return;
    }
    showEmpty(false);
    stageReady.then((s) => s && s.setVisible(Store.state.mode === "play"));
    defaultPairing(scriptId);
    renderCast(scriptId);
    let v = check(scriptId, beatId);
    if (!force && v.changes && (fit || Prefs.get("fitPreviewState", false))) {
      fitState(v);
      v = check(scriptId, beatId);
    }
    if (!force && !v.ok) {
      log(`would not play in game: ${reasonText(v.reason)}: ${readable(v.detail, v.version || scriptId)}`, "error");
      blocked(scriptId, beatId, v);
      fillScripts();
      return;
    }
    if (force) log("play anyway: the game's start checks are skipped");
    const st = await H.start(scriptId, beatId, force, v.ok ? v.version : undefined, inferredSlots(actorScript(v.version || scriptId), v.version || scriptId));
    if (request !== startRequest) return;
    if (!st) {
      if (H.version && H.version.reason && H.version.asked === scriptId) {
        fillScripts();
        $.ended.hidden = false;
        if (H.version.reason === "opening-unavailable") {
          $.stage.hidden = true;
          stageReady.then((s) => s && s.setVisible(false));
        }
        blocked(scriptId, beatId, { ok: false, reason: H.version.reason, detail: H.version.detail ||
          `No version of “${BuildUtil.titleOf(Store.scripts()[mainOf(scriptId)]) || "Untitled story"}” fits ${H.slotsName(H.sexes) || "these actors"}. Pick another pairing, or add a version.` });
      }
      return;   // or a newer start came in
    }
    fillScripts(); renderCast(H.scriptId);
    frame = document.createElement("iframe");
    frame.className = "pl-page"; frame.title = "OStim VN overlay";
    H.attach(frame);
    frame.src = "/index.html?studio=1&lang=" + encodeURIComponent(previewLang());
    $.view.insertBefore(frame, $.cursorHint);
    renderStatus();
  }
  function restart() { schedule($.script.value, $.beat.value); }

  function renderFlags() {
    const ent = Object.entries(H.flags || {});
    $.flagsbtn.textContent = ent.length ? `Flags (${ent.length})` : "Flags";
    if ($.flags.hidden) return;
    $.flagsbody.textContent = "";
    $.flagsbody.append(flagEditor([]));
  }
  // ---------------------------------------------------------------- a scene step the page can't go on from
  /** a line with words in any language */
  const hasText = (l) => !!l && l.text != null && (typeof l.text === "object" ? Object.values(l.text).some((v) => String(v == null ? "" : v).trim()) : String(l.text).trim() !== "");
  let noteBeat = "";
  function hideNote() { $.note.hidden = true; noteBeat = ""; }
  /** the page shows a beat: with no lines and no choices its text box stays empty and Next never shows, and a beat
      with no next, no choices and no end leaves the player with nowhere to go. In game the story would hang there, so
      say what happened and offer the way on the page can't */
  function checkBeat(id) {
    hideNote();
    const s = H.scripts()[H.scriptId], b = s && s.beats && s.beats[id];
    if (!b) return;
    const choices = Array.isArray(b.choices) && b.choices.length > 0, lines = (b.say || []).some(hasText);
    const goesOn = !!b.end || (b.next != null && b.next !== "");
    if (choices) return;
    if (!lines) {
      $.noteText.textContent = `${BuildUtil.beatLabel(s, id)} has no lines yet.`;
      $.noteSub.textContent = goesOn ? "In game the text box stays empty here and the player can't go on. Write a line for it, or go on to see the rest." : "In game the story stops here: the text box stays empty and nothing comes next.";
      $.noteGo.hidden = !goesOn; $.noteGo.textContent = b.end ? "Go on to the end" : "Go on";
      $.noteEdit.textContent = "Write the lines";
    } else if (!goesOn) {
      $.noteText.textContent = `The story can’t go on after ${BuildUtil.beatLabel(s, id)}.`;
      $.noteSub.textContent = "This scene step has no next step, no choices, and doesn't end the story, so in game the player is stuck after its last line.";
      $.noteGo.hidden = true;
      $.noteEdit.textContent = "Edit the scene step";
    } else return;
    noteBeat = id;
    $.note.hidden = false;
  }
  function noteGo() {
    const D = frame && frame.contentWindow && frame.contentWindow.Director;
    if (D && D.active && D.canForward()) D.forward();
  }
  function noteEdit() {
    const sid = H.scriptId, bid = noteBeat;
    if (!sid) return;
    Store.select(sid, bid);
    Store.setMode("build");
  }

  const hooks = {
    log: (msg, level) => { log(msg, level); if (/^sets: |^flags reset/.test(msg)) renderFlags(); },
    changed: renderStatus,
    effect: fxAdd,
    onEvent(a) {
      if (a.kind === "beat") { lastBeat = a.beat || ""; checkBeat(lastBeat); fxBeat(a.script, lastBeat); }
      if (a.kind === "back") { fx = []; renderFx(); }
      if (a.kind === "end") fxStarted = false;   // a story that follows (then) shows its own start
      if (a.kind === "end" || a.kind === "choice") hideNote();
      renderStatus();
      if (window.PlayQuest) PlayQuest.onEvent(a);
    },
    ended(detail) {
      hideNote();
      if (window.PlayQuest) PlayQuest.onEnded();
      $.ended.hidden = false;
      $.endedText.textContent = lastBeat ? `The scene ended at ${lastStep()}.` : "The scene ended.";
      $.endedWhy.textContent = detail;
      $.endedWhy.hidden = !detail;
      if (frame) frame.hidden = true;   // in game the view hides when the thread ends
      renderStatus();
    },
    cursor(on) {
      if (frame) frame.classList.toggle("look", !on);
      $.cursorHint.hidden = on;
    },
  };

  // ---------------------------------------------------------------- init
  window.PlayMode = {
    init(store, el) {
      Store = store; root = el;
      build(el);
      H.init(Store, hooks);
      if (window.PlayQuest) PlayQuest.init(Store, H, { button: $.questbtn, panel: $.quest, body: $.questBody, close: $.questClose, log,
        flagsChanged: renderFlags, others: () => { $.flags.hidden = true; $.checkPanel.hidden = true; $.check.setAttribute("aria-pressed", "false"); $.flagsbtn.setAttribute("aria-pressed", "false"); } });
      else $.questbtn.hidden = true;
      $.standins.checked = H.standIns;
      $.closingLines.checked = Prefs.get("playClosingLines", true);
      H.setClosingLines($.closingLines.checked);
      $.closingLines.onchange = () => {
        H.setClosingLines($.closingLines.checked);
        Prefs.set({ playClosingLines: $.closingLines.checked });
      };
      stageReady = import(STAGE_URL)
        .then((m) => m.createStage($.stage, { base: "/anim/", onError: (msg) => log("stage: " + msg, "error") }))
        .then((s) => { H.setStage(s); s.setVisible(Store.state.mode === "play"); window.__playStage = s; return s; })
        .catch((e) => { log("3D stage unavailable: " + (e.message || e) + " (scenes show as placeholders)", "error"); return null; });

      $.script.onchange = () => { const id = $.script.value; Store.select(id); schedule(id, ""); };
      $.beat.onchange = restart;
      $.restart.onclick = restart;
      $.restart2.onclick = () => blockedStart ? retryBlocked() : restart();
      $.pairing.onchange = () => {
        const o = pairOpts.find((x) => x.key === $.pairing.value);
        H.sexes = o ? o.slots.map((x) => Object.assign({}, x)) : null;
        $.pairing.title = o ? o.title : "";
        renderCast($.script.value); check(); restart();
      };
      const hideQuest = () => { $.quest.hidden = true; $.questbtn.setAttribute("aria-pressed", "false"); };
      $.flagsbtn.onclick = () => { $.flags.hidden = !$.flags.hidden; $.flagsbtn.setAttribute("aria-pressed", String(!$.flags.hidden)); if (!$.flags.hidden) { $.checkPanel.hidden = true; hideQuest(); } renderFlags(); };
      $.flagsreset.onclick = () => { H.resetFlags(); renderFlags(); check(); };
      $.check.onclick = () => { $.checkPanel.hidden = !$.checkPanel.hidden; $.check.setAttribute("aria-pressed", String(!$.checkPanel.hidden)); if (!$.checkPanel.hidden) { $.flags.hidden = true; hideQuest(); check(); } };
      $.checkClose.onclick = () => { $.checkPanel.hidden = true; $.check.setAttribute("aria-pressed", "false"); };
      $.anyway.onclick = () => retryBlocked(true);
      $.fitPlay.onclick = () => retryBlocked(false, true);
      $.fitDismiss.onclick = () => { $.fitNote.hidden = true; };
      $.fitState.checked = Prefs.get("fitPreviewState", false);
      $.fitState.onchange = () => Prefs.set({ fitPreviewState: $.fitState.checked });
      $.whyBtn.onclick = () => { $.checkPanel.hidden = false; $.check.setAttribute("aria-pressed", "true"); $.flags.hidden = true; check(); };
      if (window.BuildUtil && BuildUtil.onAsked) BuildUtil.onAsked.push(() => { if (Store.state.mode === "play") check(); });
      $.end.onclick = () => H.stop("studio: End scene");
      $.standins.onchange = () => { H.standIns = $.standins.checked; restart(); };
      $.lang.onchange = () => { preview = $.lang.value === BuildUtil.mainLang() ? "" : $.lang.value; H.setLang(previewLang()); fillScripts(); };
      $.cam.onclick = () => stageReady.then((s) => s && s.resetCamera());
      $.logbtn.onclick = () => { $.log.hidden = !$.log.hidden; $.logbtn.setAttribute("aria-pressed", String(!$.log.hidden)); if (!$.log.hidden) renderLog(); };
      $.logclear.onclick = () => { logs.length = 0; renderLog(); };
      let castSearch;
      $.cast.addEventListener("input", (e) => {
        const r = e.target.dataset.role;
        if (!r) return;
        const name = e.target.value;
        H.rename(r, name); check();
        clearTimeout(castSearch);
        if (r !== "player") castSearch = setTimeout(async () => {
          await H.findTypedNpc(name);
          if (H.names[r] === name && Store.state.mode === "play") check();
        }, 250);
      });
      $.cursorBack.onclick = () => H.setCursor(true);
      $.noteGo.onclick = noteGo;
      $.noteEdit.onclick = noteEdit;
      $.noteEnd.onclick = () => { hideNote(); H.stop("studio: End scene"); };
      $.emptyWrite.onclick = () => Store.setMode("build");
      $.emptyTalk.onclick = () => { if (window.PlayQuest) PlayQuest.open(); };
      // the More menu: a button in it does its thing and closes it; a click outside closes it
      $.more.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && $.more.contains(b)) $.more.open = false; });
      document.addEventListener("pointerdown", (e) => { if ($.more.open && !$.more.contains(e.target)) $.more.open = false; });
      addEventListener("keydown", (e) => { if (e.key === "Escape" && $.more.open) { $.more.open = false; $.more.querySelector("summary").focus(); } });
      // a side panel (Talk, Would it play?, Flags on the left; the log on the right) takes its strip of the view, and
      // the overlay page fills the rest, so the dialogue box is never under a panel
      const sides = () => {
        const left = [$.quest, $.checkPanel, $.flags].some((x) => !x.hidden), right = !$.log.hidden;
        $.view.classList.toggle("side-l", left); $.view.classList.toggle("side-r", right);
      };
      new MutationObserver(sides).observe($.view, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
      sides();
      addEventListener("keydown", (e) => { if (e.key === "Escape" && Store.state.mode === "play" && H.st && !H.st.cursor) H.setCursor(true); });

      Store.on("mode", (m) => {
        stageReady.then((s) => s && s.setVisible(m === "play" && $.empty.hidden));
        if (m === "play" && !H.st && Store.state.pack) schedule(Store.state.scriptId, "");
        else if (m === "play" && !Store.state.pack) showEmpty(true);
        if (m !== "play") $.more.open = false;
      });
      Store.on("play", (p) => {
        // "Play" on a version: set the pairing switch so that version is the one the game would pick
        const m = mainOf(p.scriptId);
        if (m !== p.scriptId) { H.pairingFor = m; H.sexes = sexesFor(p.scriptId); }
        schedule(p.scriptId, p.beatId || "");
      });
      Store.on("pack", () => {
        $.fitNote.hidden = true;
        blockedStart = null;
        H.drop(); if (frame) { frame.remove(); frame = null; }
        H.scriptId = ""; H.startBeat = ""; H.pairingFor = ""; H.names = {}; lastBeat = ""; preview = "";
        fillLangs(); fillScripts(); renderStatus();
        if (Store.state.mode === "play") schedule(Store.state.scriptId || $.script.value, "");
      });
      Store.on("script", () => { if (!H.st) fillScripts(); });
      Store.on("change", (d) => {
        fillLangs(); fillScripts();
        if (Store.state.mode === "play") check();
        if (H.st && d && d.scriptId === H.scriptId) { editedHint = true; renderStatus(); }
        H.event("scripts");   // the page takes the scripts again (the story on screen keeps its copy until Restart)
      });
      // a new main language (Mod settings) or Preview language
      Store.on("lang", () => { fillLangs(); H.setLang(previewLang()); fillScripts(); });
      Store.on("scenes", () => { if (H.st) renderStatus(); });
    },
    // for tests and the console
    host: H,
    restart: (scriptId, beatId, force) => schedule(scriptId != null ? scriptId : $.script.value, beatId || "", force),
    check: (id) => check(id),
    verdict: () => verdict,
    frame: () => frame,
    logs: () => logs.slice(),
    effects: () => fx.map((c) => c.text),
  };
})();
