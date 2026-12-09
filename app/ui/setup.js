/* The app's first-run setup and its settings page (/app/setup.html, ?settings=1): where the game data comes from,
   the scan (scene list and 3D previews), the folders. Talks to the app's own server (/api/app/..., src/server.rs). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const settingsMode = new URLSearchParams(location.search).has("settings");
  let info = null, choice = null, poll = 0;

  async function api(path, body) {
    const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const text = await r.text();
    let data; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!r.ok) { const e = new Error((data && (data.detail || data.error)) || r.status + " " + r.statusText); e.status = r.status; e.data = data; throw e; }
    return data;
  }
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "text") e.textContent = v; else if (k.startsWith("on")) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((k) => k != null && e.append(k));
    return e;
  }
  function show(id) { ["overview", "source", "scan", "done"].forEach((s) => { $(s).hidden = s !== id; }); }

  function describe(src) {
    if (!src) return "Not set: the Studio runs without your scenes.";
    if (src.kind === "data") return (info.data && info.underMo2 ? "Through MO2: " : "Data folder: ") + src.data;
    return `MO2: ${src.instance || src.mods}, profile ${src.profile || "?"}`;
  }
  function describeScan(s) {
    if (!s) return "Never scanned.";
    const p = s.previews ? `, 3D previews of ${s.previews}` : ", no 3D previews";
    return `${s.scenes} scenes, ${s.actorTypes} creature types${p}.` + (s.warning ? " " + s.warning : "");
  }

  // ------------------------------------------------------------------ settings overview
  function overview() {
    show("overview");
    $("lead").textContent = "Where the Studio reads your game from, and where it keeps your work.";
    $("ovSource").textContent = describe(info.source);
    $("ovScan").textContent = describeScan(info.lastScan);
    $("ovPacks").textContent = info.packsPath;
    $("ovMods").textContent = info.modsPath;
    $("ovMo2").textContent = info.mo2Mods || "Not known: Install into MO2 is off (export and copy the folder by hand).";
    document.querySelectorAll("[data-open]").forEach((b) => {
      b.onclick = () => api("/api/app/open", { what: b.dataset.open }).catch((e) => alertIn(b, e.message));
    });
    const g = $("ovGuide");
    g.value = (info.prefs && info.prefs.guide) || "skip";
    g.onchange = () => api("/api/app/prefs", { guide: g.value, tour: null }).catch(() => null);
    $("toSource").onclick = sourceStep;
    $("toScan").onclick = scanStep;
    $("pickMo2").onclick = async () => {
      const r = await api("/api/app/browse", {}).catch(() => null);
      if (!r || !r.path) return;
      try { const x = await api("/api/app/mo2-mods", { dir: r.path }); $("ovMo2").textContent = x.mo2Mods; }
      catch (e) { $("ovMo2").textContent = "That folder: " + e.message; }
    };
  }
  function alertIn(node, msg) { node.title = msg; node.textContent = "Can't open here"; }

  // ------------------------------------------------------------------ step 1: the source
  function select(c, row) {
    choice = c;
    document.querySelectorAll("#found .choice").forEach((x) => x.classList.toggle("on", x === row));
    if (row) row.querySelector("input[type=radio]").checked = true;
    $("next1").disabled = !choice;
  }
  function instanceRow(i) {
    const prof = el("select", { "aria-label": "Profile" }, i.profiles.map((p) => el("option", { value: p, text: p, selected: p === i.selectedProfile })));
    const row = el("label", { class: "choice" },
      el("input", { type: "radio", name: "src" }),
      el("span", { class: "what" },
        el("strong", { text: `MO2: ${i.name}` }), i.ostim ? el("span", { class: "tag ok", text: "has OStim" }) : el("span", { class: "tag", text: "no OStim found" }),
        el("div", { class: "where", text: i.dir + (i.game ? ` (${i.game})` : "") }),
        el("div", {}, "Profile ", prof)));
    const pick = () => select({ kind: "mo2", instance: i.dir, profile: prof.value }, row);
    row.onclick = (e) => { if (e.target !== prof) pick(); };
    prof.onchange = pick;
    return row;
  }
  function dataRow(path, label, ostim) {
    const row = el("label", { class: "choice" }, el("input", { type: "radio", name: "src" }),
      el("span", { class: "what" }, el("strong", { text: label }), ostim ? el("span", { class: "tag ok", text: "has OStim" }) : null, el("div", { class: "where", text: path })));
    row.onclick = () => select({ kind: "data", data: path }, row);
    return row;
  }
  async function sourceStep() {
    show("source");
    $("sourceErr").textContent = "";
    const found = $("found");
    found.textContent = "";
    choice = null; $("next1").disabled = true;
    if (info.data) {
      $("mo2run").hidden = false; $("mo2hint").hidden = true;
      $("mo2run").textContent = info.underMo2
        ? "Started from MO2: the Studio reads your game's Data folder through MO2, with the profile you started it from. Nothing else to pick."
        : "The Studio sits in your game's Data folder and reads it from there. Nothing else to pick.";
      const row = dataRow(info.data, info.underMo2 ? "Data, as MO2 shows it" : "The game's Data folder", true);
      found.append(row); select({ kind: "data", data: info.data }, row);
      return;
    }
    // started from MO2 outside its Data folder: the app left MO2's VFS (its window can't run in it) and reads the instance
    $("mo2run").hidden = !info.underMo2; $("mo2hint").hidden = !!info.underMo2;
    if (info.underMo2) $("mo2run").textContent = "Started from MO2: the Studio reads that MO2 instance and the profile you started it with (picked below).";
    found.append(el("p", { class: "dim", text: "Looking for MO2…" }));
    let d;
    try { d = await api("/api/app/detect"); } catch (e) { found.textContent = ""; $("sourceErr").textContent = "Could not look for MO2: " + e.message; return; }
    found.textContent = "";
    const rows = [];
    d.instances.forEach((i) => { const r = instanceRow(i); rows.push([i.ostim, r]); found.append(r); });
    d.gameData.forEach((g) => { const r = dataRow(g.path, "The game's Data folder (for mods installed into the game folder, as Vortex does)", g.ostim); rows.push([g.ostim, r]); found.append(r); });
    if (!rows.length) found.append(el("p", { class: "dim", text: "No MO2 found in the usual folders. Browse to it below, or run the Studio from MO2." }));
    const cur = info.source && rows.find(([, r]) => r.querySelector(".where").textContent.startsWith(info.source.instance || info.source.data || "\u0000"));
    const best = cur || rows.find(([ostim]) => ostim);
    if (best) best[1].click();
  }
  async function usePath(p) {
    $("sourceErr").textContent = "";
    p = (p || "").trim(); if (!p) return;
    try {
      const i = await api("/api/app/instance", { dir: p });
      const row = instanceRow(i); $("found").prepend(row); row.click();
    } catch (e) {
      if (/[\\/]data[\\/]?$/i.test(p)) { const row = dataRow(p, "Data folder", false); $("found").prepend(row); row.click(); }
      else $("sourceErr").textContent = e.message;
    }
  }

  // ------------------------------------------------------------------ step 2: the scan
  function scanStep() {
    show("scan");
    $("scanErr").textContent = "";
    $("scanFrom").textContent = "Reading: " + describe(info.source);
    const pv = info.previews || "all";
    document.querySelectorAll("input[name=pv]").forEach((r) => { r.checked = r.value === pv; });
  }
  function scanUi(running) {
    $("go").hidden = running; $("stop").hidden = !running; $("back2").disabled = running;
    document.querySelectorAll("input[name=pv]").forEach((r) => { r.disabled = running; });
    document.querySelector(".progress").hidden = false;
  }
  async function startScan() {
    $("scanErr").textContent = "";
    const previews = document.querySelector("input[name=pv]:checked").value;
    try { await api("/api/app/scan", { previews }); } catch (e) { if (e.status !== 409) { $("scanErr").textContent = e.message; return; } }
    scanUi(true);
    clearInterval(poll);
    poll = setInterval(async () => {
      let s; try { s = await api("/api/app/scan"); } catch (e) { return; }
      $("step").textContent = s.total ? `${s.step}: ${s.done} / ${s.total}` : s.step;
      $("bar").style.width = s.total ? Math.round((100 * s.done) / s.total) + "%" : (s.running ? "5%" : "100%");
      if (s.log && s.log.length) { $("log").hidden = false; $("log").textContent = s.log.join("\n"); $("log").scrollTop = 1e9; }
      if (s.running) return;
      clearInterval(poll); scanUi(false);
      if (s.error) { $("scanErr").textContent = s.error; return; }
      await api("/api/app/setup-done", {});
      info = await api("/api/app/info");
      doneStep(s.result);
    }, 500);
  }
  function doneStep(r) {
    show("done");
    $("summary").textContent = "Found " + describeScan(r);
    $("warning").hidden = !r.warning; $("warning").textContent = r.warning || "";
    // the first-launch choice, asked once (the Studio asks it too when this page was skipped): it starts the guide
    const asked = info.prefs && info.prefs.guide;
    $("guideAsk").hidden = !!asked; $("openRow").hidden = !asked;
    document.querySelectorAll("#guideAsk [data-guide]").forEach((b) => {
      b.onclick = async () => {
        const g = b.dataset.guide;
        await api("/api/app/prefs", { guide: g }).catch(() => null);
        location.href = "/dev/studio/" + (g === "skip" ? "" : "?guide=" + g);
      };
    });
  }

  async function start() {
    info = await api("/api/app/info");
    $("browse").onclick = async () => {
      try { const r = await api("/api/app/browse", {}); if (r && r.path) { $("path").value = r.path; usePath(r.path); } }
      catch (e) { $("sourceErr").textContent = "No folder picker here: paste the folder instead."; }
    };
    $("usePath").onclick = () => usePath($("path").value);
    $("path").onkeydown = (e) => { if (e.key === "Enter") usePath($("path").value); };
    $("skip").onclick = async () => { await api("/api/app/setup-done", {}); location.href = "/dev/studio/"; };
    $("next1").onclick = async () => {
      if (!choice) return;
      try { await api("/api/app/source", choice); info = await api("/api/app/info"); scanStep(); }
      catch (e) { $("sourceErr").textContent = e.message; }
    };
    $("back2").onclick = settingsMode ? overview : sourceStep;
    $("go").onclick = startScan;
    $("stop").onclick = () => api("/api/app/scan/stop", {});
    if (settingsMode) overview(); else sourceStep();
  }
  start().catch((e) => { document.querySelector("main").append(el("p", { class: "bad", text: "The setup could not start: " + e.message })); });
})();
