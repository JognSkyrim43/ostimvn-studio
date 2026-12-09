/* tools/studio-e2e.js's shared part: the options, each group's output lines and the pass/fail counts, the MCP client,
   headless Chrome over the DevTools protocol, and the guide helpers the flows use. */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const mock = require("../studio-mock.js");

const ROOT = path.join(__dirname, "..", "..");
const SHOTS = path.join(ROOT, "out", "studio-e2e");
const argv = process.argv.slice(2);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = Number(opt("--port", "8783"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// the groups of checks run side by side, each on its own server (port) and Chrome: the group's server and its output
// lines come from here, and the lines are printed group by group at the end, in order
const { AsyncLocalStorage } = require("async_hooks");
const group = new AsyncLocalStorage();
const base = () => (group.getStore() ? group.getStore().base : process.env.OSV_E2E_BASE || `http://127.0.0.1:${PORT}`);
const log = (s) => { const g = group.getStore(); if (g) g.lines.push(s); else console.log(s); };

const counts = { passed: 0, failed: 0 };   // every group's checks (studio-e2e.js prints them)
function ok(cond, what, detail) {
  if (cond) { counts.passed++; log("  ok   " + what); }
  else { counts.failed++; log("  FAIL " + what + (detail !== undefined ? ": " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : "")); }
  return !!cond;
}

// ---------------------------------------------------------------- the server and the MCP client
async function mcp(method, params, id) {
  const body = { jsonrpc: "2.0", method, params: params || {} };
  if (id !== null) body.id = id || Math.floor(Math.random() * 1e9);
  const r = await fetch(base() + "/mcp", { signal: AbortSignal.timeout(200000), method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(body) });
  if (r.status === 202) return null;
  return r.json();
}
async function tool(name, args) {
  const r = await mcp("tools/call", { name, arguments: args || {} });
  const c = r && r.result && r.result.content && r.result.content[0];
  return { error: !!(r && r.result && r.result.isError) || !!(r && r.error), text: c ? c.text : JSON.stringify(r) };
}
async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > (ms || 8000)) throw new Error("timed out waiting for " + (what || "a condition"));
    await sleep(40);
  }
}

// ---------------------------------------------------------------- Chrome over the DevTools protocol
function chromePath() {
  const c = [opt("--chrome"), process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  return c.find((p) => fs.existsSync(p));
}
/** opts.gl: software WebGL (SwiftShader), so the scene preview draws in a headless browser too. It keeps a few cores
    busy for as long as a preview is on screen, so only the group that needs it (Play) has it; the others run without
    WebGL, as on a machine without a GPU (the Studio shows no preview there).
    opts.cache: a name for an HTTP cache kept between runs (three.js comes from a CDN; a fresh browser fetches it again) */
async function launchChrome(opts) {
  const bin = chromePath();
  if (!bin) throw new Error("no Chrome found (pass --chrome <path>)");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "osv-e2e-"));
  const cache = opts && opts.cache ? [`--disk-cache-dir=${path.join(os.tmpdir(), "osv-e2e-cache", opts.cache)}`] : [];
  const proc = cp.spawn(bin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...cache, "--no-first-run", "--no-default-browser-check",
    ...(opts && opts.gl ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--disable-gpu"]), "--window-size=1440,900", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  await waitFor(() => fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").includes("\n"), 15000, "Chrome to start");
  const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find((p) => p.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let n = 0; const waiting = new Map(); const errors = [];
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.id && waiting.has(j.id)) { const w = waiting.get(j.id); waiting.delete(j.id); if (j.error) w.rej(new Error(j.error.message)); else w.res(j.result); }
    if (j.method === "Runtime.exceptionThrown") errors.push(j.params.exceptionDetails.exception ? j.params.exceptionDetails.exception.description : j.params.exceptionDetails.text);
    if (j.method === "Runtime.consoleAPICalled" && j.params.type === "error") errors.push(j.params.args.map((a) => a.value || a.description).join(" "));
    // "Leave the page? Changes you made may not be saved": a navigation away while an autosave is still on its way
    // waits on this dialog in a headless browser; leave, as the test asked
    if (j.method === "Page.javascriptDialogOpening" && j.params.type === "beforeunload") send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  };
  // a browser that went away (crashed, killed) fails what waits on it, instead of a run that never ends
  let gone = null;
  const fail = (why) => { gone = gone || why; for (const w of waiting.values()) w.rej(new Error(gone)); waiting.clear(); };
  ws.onclose = () => fail("the browser closed");
  proc.once("exit", () => fail("the browser exited"));
  const send = (method, params) => new Promise((res, rej) => {
    if (gone) return rej(new Error(gone));
    const id = ++n;
    const t = setTimeout(() => { if (waiting.delete(id)) rej(new Error(`no answer from the browser to ${method} in 60 s`)); }, 60000);
    waiting.set(id, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  await send("Runtime.enable"); await send("Page.enable");
  // the page's requests in flight (not the MCP bridge's long poll), so a wait can end when the page is idle
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const st = window.__e2e = { inflight: 0 }, f = window.fetch;
    window.fetch = function (u) { if (/\\/api\\/mcp\\/poll/.test(String(u && u.url || u))) return f.apply(this, arguments);
      st.inflight++; const done = () => { st.inflight--; }; const p = f.apply(this, arguments); p.then(done, done); return p; }; })()` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const B = {
    errors, send,
    /** waits until the page is idle: its timers for this moment have run (the guide looks again 40 ms after a click),
        two frames are drawn, no request is in flight and no animation or transition is running (the guide's ring
        slides to its target) */
    async settle(ms) {
      await B.eval(`new Promise((res) => setTimeout(() => { const t = setTimeout(res, 150); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); res(true); })); }, 60))`).catch(() => {});
      await waitFor(() => B.eval(`(!window.__e2e || __e2e.inflight <= 0) && document.getAnimations().every((a) => a.playState !== "running" || !isFinite(a.effect.getComputedTiming().endTime))`), ms || 3000).catch(() => {});
    },
    /** a click on the guide's card counts only 450 ms after the card appeared (the second click of a double click is
        dropped): wait like a reader would */
    async cardReady() {
      await waitFor(() => B.eval(`(() => { const t = window.Tour && Tour.active(); return !t || performance.now() - t.entered >= 470; })()`), 3000).catch(() => {});
    },
    /** a real key press (Escape, Enter...) through the page's input pipeline */
    async key(key) {
      const code = { Escape: 27, Enter: 13, Tab: 9 }[key] || 0;
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      await B.settle();
    },
    /** a real mouse click at the middle of the first element matching sel (so whatever covers it gets the click) */
    async mouse(sel, text) {
      const find = () => B.eval(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.getClientRects().length && (${JSON.stringify(text || "")} === "" || e.textContent.trim().startsWith(${JSON.stringify(text || "")})));
        if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (/tour/.test(sel)) await B.cardReady();
      const p = await waitFor(find, 3000, `${sel} ${text || ""} to click`).catch(() => null);
      if (!p) throw new Error(`nothing to click: ${sel} ${text || ""}`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", clickCount: 1 });
      await B.settle();
    },
    async viewport(width, height) { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); await B.settle(); },
    async go(url) {
      // the page before is marked, so the wait is for the new one
      await B.eval("(window.__e2eOld = true)").catch(() => {});
      await send("Page.navigate", { url });
      await waitFor(() => B.eval("!window.__e2eOld && document.readyState === 'complete' && !!window.StudioReady"), 15000, "the Studio to load");
      await B.settle();
    },
    async eval(expr) {
      const r = await send("Runtime.evaluate", { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    },
    async shot(name) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await B.settle();   // the coach mark's ring slides to its target
      const r = await send("Page.captureScreenshot", { format: "png" });
      const f = path.join(SHOTS, name + ".png");
      fs.writeFileSync(f, Buffer.from(r.data, "base64"));
      return f;
    },
    /** clicks the first element matching the CSS selector whose text starts with `text` (when given) */
    async click(sel, text) {
      if (/tour/.test(sel)) await B.cardReady();
      const done = await B.eval(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length && (${JSON.stringify(text || "")} === "" || e.textContent.trim().startsWith(${JSON.stringify(text || "")})));
        if (!els.length) return false; els[0].scrollIntoView({ block: "center" }); els[0].click(); return true; })()`);
      if (!done) throw new Error(`nothing to click: ${sel} ${text || ""}`);
      await B.settle();
    },
    async type(sel, value) {
      await B.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    },
    /** the viewport size (CSS px) */
    async size(w, h) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await B.settle(); },
    /** the guide's step: from its card, or from its pill when the card is shrunk */
    step: () => B.eval(`(() => { const t = window.Tour && Tour.active(); if (!t || t.hidden) return null;
      const st = OsvTourSteps[t.path][t.i], list = OsvTourSteps[t.path].filter((x) => !x.final);
      const c = document.querySelector(".tour-card:not([hidden])"), pill = document.querySelector(".tour-pill:not([hidden])");
      if (!c && !pill) return null;
      return { n: st.final ? "All done" : "Step " + (t.i + 1) + " of " + list.length, title: typeof st.title === "function" ? st.title(t.ctx) : st.title, pill: !c }; })()`),
    /** closes Chrome and deletes its profile once it has let go of the files */
    async close() {
      try { ws.close(); } catch (e) { /* closed */ }
      const exited = proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.once("exit", r));
      proc.kill();
      await Promise.race([exited, sleep(3000)]);
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* Windows still holds a file: left in the temp folder */ }
    },
  };
  return B;
}
/** for a check that a change does NOT finish the step: the guide looks at once on a change and again every 700 ms,
    and marks a finished step at once (it moves on 1.1 s later), so after one look of its clock this says whether the
    step is still not done */
async function notDone(B) {
  await B.settle(); await sleep(750);
  return B.eval("!!Tour.active() && !Tour.active().ctx.justDone");
}
/** waits until the guide's ring is on the element sel (its style: headless Chrome may skip the slide) and its text
    matches re */
async function ringIs(B, sel, what, re) {
  const look = () => B.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), ring = document.querySelector(".tour-ring"), c = document.querySelector(".tour-card:not([hidden]) .tour-text");
    const txt = c ? c.textContent : "";
    if (!e || ring.hidden) return { on: false, txt };
    const r = e.getBoundingClientRect(), st = ring.style;
    return { on: Math.abs(parseFloat(st.left) + 6 - r.left) < 2 && Math.abs(parseFloat(st.top) + 6 - r.top) < 2 && Math.abs(parseFloat(st.width) - 12 - r.width) < 2, txt }; })()`);
  let s;
  for (const t0 = Date.now(); ;) { s = await look(); if ((s.on && (!re || re.test(s.txt))) || Date.now() - t0 > 4000) break; await sleep(100); }
  ok(s.on && (!re || re.test(s.txt)), what, JSON.stringify(s));
}
/** waits until the guide shows the step with this title */
async function atStep(B, title, ms) {
  return waitFor(async () => { const s = await B.step(); return s && s.title === title ? s : null; }, ms || 8000, `the step "${title}"`).catch(async (e) => { ok(false, `reach the step "${title}"`, (await B.step()) || "no guide card"); throw e; });
}

/** the story the quest preview started plays to its end, as the overlay reports it (play.js passes its events on) */
async function playToEnd(B) {
  await waitFor(() => B.eval(`!!document.querySelector(".pl-qwait")`), 8000, "the story to start");
  await B.eval(`(PlayQuest.onEvent({ kind: "end", completed: true }), true)`);
}

module.exports = { ROOT, SHOTS, argv, opt, PORT, sleep, group, base, log, counts, ok, mcp, tool, waitFor, chromePath, launchChrome, notDone, ringIs, atStep, playToEnd };
