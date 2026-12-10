/* The app's first-run setup and its settings page (/app/setup.html, ?settings=1): where the game data comes from,
   the scan (scene list and 3D previews), the folders. Talks to the app's own server (/api/app/..., src/server.rs). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const settingsMode = new URLSearchParams(location.search).has("settings");
  let info = null, choice = null, poll = 0, savingSource = false;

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
  function show(id) {
    ["overview", "source", "scan", "done"].forEach((s) => { $(s).hidden = s !== id; });
    const heading = $(id).querySelector("h2");
    heading.tabIndex = -1;
    heading.focus();
  }

  function describe(src) {
    if (!src) return "Not set: the Studio runs without your scenes.";
    if (src.kind === "data") return (info.data && info.underMo2 ? "Through MO2: " : "Data folder: ") + src.data;
    return `MO2: ${src.instance || src.mods}, profile ${src.profile || "?"}`;
  }
  function describeScan(s) {
    if (!s) return "Never scanned.";
    const p = s.previews ? `, ${s.previews} with 3D previews` : ", no 3D previews";
    return `${s.scenes} scenes, ${s.actorTypes} creature types${p}.`;
  }
  function clipDetails(s) {
    if (!s?.failedClips) return null;
    return el("details", {},
      el("summary", { text: `${s.failedClips} animation clip${s.failedClips === 1 ? "" : "s"} could not be loaded for 3D previews` }),
      el("p", { text: "Only Studio’s 3D previews are affected. You can still use these scenes in your stories." }),
      s.clipFailures?.length ? el("ul", {}, s.clipFailures.map((clip) => el("li", { text: clip })))
        : el("p", { text: "Scan again to see which clips could not be loaded." }));
  }

  // ------------------------------------------------------------------ settings overview
  function overview() {
    show("overview");
    $("lead").textContent = "Where the Studio reads your game from, and where it keeps your work.";
    $("ovSource").textContent = describe(info.source);
    $("ovScan").textContent = [describeScan(info.lastScan), info.lastScan?.warning].filter(Boolean).join(" ");
    const clips = clipDetails(info.lastScan);
    if (clips) $("ovScan").append(clips);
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
    $("toScan").onclick = goToScan;
    $("pickMo2").hidden = !info.folderPicker;
    $("mo2PathForm").hidden = !!info.folderPicker;
    $("mo2PathForm").onsubmit = (e) => { e.preventDefault(); setMo2Folder($("mo2Path").value); };
    $("pickMo2").onclick = async () => {
      try {
        const r = await api("/api/app/browse", {});
        if (r.path) await setMo2Folder(r.path);
      } catch (e) {
        $("mo2PathForm").hidden = false;
        $("mo2Path").focus();
      }
    };
  }
  async function setMo2Folder(path) {
    const dir = path.trim();
    if (!dir) return;
    $("mo2Err").textContent = "";
    try {
      const x = await api("/api/app/mo2-mods", { dir });
      $("ovMo2").textContent = info.mo2Mods = x.mo2Mods;
    } catch (e) { $("mo2Err").textContent = e.message; }
  }
  function alertIn(node, msg) { node.title = msg; node.textContent = "Can't open here"; }

  // ------------------------------------------------------------------ step 1: the source
  function select(c, row) {
    if (savingSource) return;
    choice = c;
    document.querySelectorAll("#found .choice").forEach((x) => x.classList.toggle("on", x === row));
    if (row) row.querySelector("input[type=radio]").checked = true;
    $("next1").disabled = !choice;
  }
  function instanceRow(i, currentProfile) {
    const prof = el("select", { "aria-label": `Profile for ${i.name}`, disabled: !i.profiles.length },
      el("option", { value: "", text: "Choose a profile…", disabled: true }),
      i.profiles.map((p) => el("option", { value: p, text: p === i.selectedProfile ? `${p} (last used in MO2)` : p })));
    if (i.profiles.includes(currentProfile)) prof.value = currentProfile;
    else prof.value = "";
    const radio = el("input", { type: "radio", name: "src", "aria-label": `MO2: ${i.name}`, disabled: !i.profiles.length });
    const readiness = el("div", { class: "dim", role: "status" });
    const updateReadiness = () => {
      const r = i.profileReadiness?.[prof.value];
      readiness.textContent = r
        ? `${r.scenes ? "OStim scenes found" : "No OStim scenes"} · ${r.ostimVn == null ? "OStim VN status unknown" : r.ostimVn ? "OStim VN enabled" : "OStim VN off"}`
        : prof.value ? "Profile readiness unknown." : i.profiles.length
          ? (i.selectedProfile ? `Last used in MO2: ${i.selectedProfile}. Choose the profile you want Studio to read.` : "Choose the profile you want Studio to read.")
          : "No profiles found.";
    };
    const row = el("div", { class: "choice" }, radio,
      el("div", { class: "what" },
        el("strong", { text: `MO2: ${i.name}` }),
        el("div", { class: "where", text: i.dir + (i.game ? ` (${i.game})` : "") }),
        el("label", { class: "profile" }, "Profile ", prof), readiness));
    const pick = () => {
      if (savingSource) return;
      select(prof.value ? { kind: "mo2", instance: i.dir, profile: prof.value } : null, row);
      if (!prof.value) prof.focus();
    };
    row.onclick = (e) => { if (!e.target.closest(".profile")) pick(); };
    radio.onchange = pick;
    prof.onchange = () => { updateReadiness(); pick(); };
    updateReadiness();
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
    $("sourceStatus").textContent = "";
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
    const looking = el("p", { class: "dim", text: "Looking for MO2…" });
    found.append(looking);
    let d;
    try { d = await api("/api/app/detect"); }
    catch (e) { looking.remove(); $("sourceErr").textContent = "Could not look for MO2: " + e.message; return; }
    if (!looking.isConnected) return;
    looking.remove();
    const rows = [];
    d.instances.forEach((i) => {
      const current = i.dir === info.source?.instance;
      const row = instanceRow(i, current ? info.source.profile : null);
      rows.push({ current, row, ready: i.profileReadiness?.[row.querySelector("select").value]?.scenes });
      found.append(row);
    });
    d.gameData.forEach((g) => {
      const row = dataRow(g.path, "The game's Data folder (for mods installed into the game folder, as Vortex does)", g.ostim);
      rows.push({ current: g.path === info.source?.data, row, ready: g.ostim });
      found.append(row);
    });
    if (!rows.length) found.append(el("p", { class: "dim", text: "No MO2 instance found. Enter its folder below." }));
    const best = rows.find((r) => r.current) || rows.find((r) => r.ready);
    if (best && !choice) best.row.click();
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
  function goToScan() { return info.source ? scanStep() : sourceStep(); }
  function scanStep() {
    show("scan");
    $("scanErr").textContent = "";
    $("scanFrom").textContent = "Reading: " + describe(info.source);
    const pv = info.previews || "all";
    document.querySelectorAll("input[name=pv]").forEach((r) => { r.checked = r.value === pv; });
    document.querySelector(".progress").hidden = true;
    $("log").hidden = true;
  }
  function scanUi(running) {
    $("go").hidden = running; $("stop").hidden = !running; $("back2").disabled = running;
    document.querySelectorAll("input[name=pv]").forEach((r) => { r.disabled = running; });
    document.querySelector(".progress").hidden = !running;
  }
  async function startScan() {
    $("scanErr").textContent = "";
    const previews = document.querySelector("input[name=pv]:checked").value;
    $("go").disabled = true;
    try { await api("/api/app/scan", { previews }); }
    catch (e) {
      if (e.status !== 409) {
        $("scanErr").textContent = e.message;
        $("go").disabled = false;
        $("go").focus();
        return;
      }
    }
    $("go").disabled = false;
    scanUi(true);
    $("log").hidden = true;
    $("step").textContent = "Starting scan…";
    $("bar").style.width = "0%";
    $("stop").focus();
    clearTimeout(poll);
    async function checkScan() {
      let s;
      try { s = await api("/api/app/scan"); } catch (e) { poll = setTimeout(checkScan, 500); return; }
      $("step").textContent = s.total ? `${s.step}: ${s.done} / ${s.total}` : s.step;
      $("bar").style.width = s.total ? Math.round((100 * s.done) / s.total) + "%" : (s.running ? "5%" : "100%");
      const log = (s.log || []).filter((line) => !/^clip .+: \d+ frames @ [\d.]+ fps, \d+ tracks$/.test(line));
      $("log").hidden = !log.length;
      $("log").textContent = log.join("\n");
      $("log").scrollTop = $("log").scrollHeight;
      if (s.running) { poll = setTimeout(checkScan, 500); return; }
      scanUi(false);
      try {
        if (s.error) throw new Error(s.error);
        await api("/api/app/setup-done", {});
        info = await api("/api/app/info");
        doneStep(s.result);
      } catch (e) { $("scanErr").textContent = e.message; $("go").focus(); }
    }
    poll = setTimeout(checkScan, 500);
  }
  function doneStep(r) {
    show("done");
    $("summary").textContent = "Found " + describeScan(r);
    $("clipDetails").replaceChildren(...[clipDetails(r)].filter(Boolean));
    $("warning").hidden = !r.warning; $("warning").textContent = r.warning || "";
    // The first-launch choice starts the guide.
    const asked = info.prefs && info.prefs.guide;
    $("guideAsk").hidden = !!asked; $("openRow").hidden = !asked;
    document.querySelectorAll("#guideAsk [data-guide]").forEach((b) => {
      b.onclick = async () => {
        const g = b.dataset.guide;
        try {
          await api("/api/app/prefs", { guide: g });
          location.href = "/dev/studio/" + (g === "skip" ? "" : "?guide=" + g);
        } catch (e) { $("warning").hidden = false; $("warning").textContent = e.message; }
      };
    });
  }

  async function start() {
    info = await api("/api/app/info");
    $("browse").hidden = !info.folderPicker;
    $("browse").onclick = async () => {
      try { const r = await api("/api/app/browse", {}); if (r && r.path) { $("path").value = r.path; usePath(r.path); } }
      catch (e) { $("sourceErr").textContent = "Paste the folder path instead."; $("path").focus(); }
    };
    $("usePath").onclick = () => usePath($("path").value);
    $("path").onkeydown = (e) => { if (e.key === "Enter") usePath($("path").value); };
    $("skip").onclick = async () => {
      try { await api("/api/app/setup-done", {}); location.href = "/"; }
      catch (e) { $("sourceErr").textContent = e.message; }
    };
    $("next1").onclick = async () => {
      if (!choice || savingSource) return;
      savingSource = true;
      $("next1").disabled = $("skip").disabled = true;
      $("sourceErr").textContent = "";
      $("sourceStatus").textContent = "Checking your game source…";
      try { await api("/api/app/source", choice); info = await api("/api/app/info"); scanStep(); }
      catch (e) { $("sourceErr").textContent = e.message; }
      finally {
        savingSource = false;
        $("next1").disabled = $("skip").disabled = false;
        $("sourceStatus").textContent = "";
      }
    };
    $("back2").onclick = settingsMode ? overview : sourceStep;
    $("go").onclick = startScan;
    $("stop").onclick = () => api("/api/app/scan/stop", {});
    if (settingsMode) {
      const step = new URLSearchParams(location.search).get("step");
      if (step === "source") sourceStep();
      else if (step === "scan") goToScan();
      else overview();
    } else sourceStep();
  }
  start().catch((e) => { document.querySelector("main").append(el("p", { class: "bad", text: "The setup could not start: " + e.message })); });
})();
