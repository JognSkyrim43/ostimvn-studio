// Scene preview (dev only): plays exported OStim scene animations as mannequins, with transitions and routes.
// Data: tools/osv-anim/FORMAT.md. ?data=/anim/ (default, out/anim/) or ?data=/anim-fixture/ (tools/anim-fixture.py).
// ?autotest=1 runs a scripted check and writes the result into #autotest; window.__animTest drives the same things.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let BASE = params.get("data") || "/anim/";
if (!BASE.endsWith("/")) BASE += "/";
const FADE = 0.3;                     // cross-fade seconds between clips
const BODY = /^(?!.*(MagicNode|Twist|Pauldron)).*(Root|COM|Pelvis|Spine|Neck|Head|Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe)/;
const FURN = { bed: [200, 140, 50], bench: [120, 40, 45] };
const FURN_DEFAULT = [80, 80, 45];
const COLORS = [0x6fa8dc, 0xe6a57e, 0x93c47d, 0xc27ba0];
const thick = (n) => /Spine|Pelvis/.test(n) ? 6 : /Neck/.test(n) ? 3.5 : /Thigh/.test(n) ? 4.2 : /Calf|UpperArm/.test(n) ? 3.2 : 2.4;

// ---------- three.js scene ----------
const view = $("view");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
view.insertBefore(renderer.domElement, view.firstChild);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x16181d);
scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3340, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(200, 400, 250); scene.add(sun);
scene.add(new THREE.GridHelper(600, 30, 0x3a3f4a, 0x262a32));
const cam = new THREE.PerspectiveCamera(35, 1, 1, 5000);
const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true;
function resetCamera() { cam.position.set(230, 150, 270); ctl.target.set(0, 80, 0); ctl.update(); }
resetCamera();
function resize() {
  const w = Math.max(1, view.clientWidth), h = Math.max(1, view.clientHeight);
  renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view); addEventListener("resize", resize); resize();
const world = new THREE.Group(); world.rotation.x = -Math.PI / 2; scene.add(world);   // Skyrim is Z-up, game units

// ---------- data ----------
let D = null;                          // index.json
// skeletons by key ("" = the character skeleton; creature keys are actor folders, index.json `skeletons`)
const skels = new Map();
function skel(key) {
  key = key || "";
  if (skels.has(key)) return skels.get(key);
  const src = key ? D?.skeletons?.[key] : D?.skeleton;
  if (key && !src) return skel("");
  const bones = src?.bones || [], name = bones.map((b) => b[0]);
  const s = { key, name, parent: bones.map((b) => b[1]), draw: key ? name.map(() => true) : name.map((n) => BODY.test(n)) };
  skels.set(key, s);
  return s;
}
const clipCache = new Map();           // url -> Promise<clip>
const errors = [];
function showErr(msg) { if (!errors.includes(msg)) errors.push(msg); $("err").textContent = errors.slice(-4).join("\n"); }

function decodeOSVA(buf, url) {
  if (buf.byteLength < 20) throw new Error(`clip ${url}: too short (${buf.byteLength} bytes)`);
  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true), ver = dv.getUint32(4, true);
  if (magic !== 0x4156534F) throw new Error(`clip ${url}: bad magic 0x${magic.toString(16)} (expected OSVA)`);
  if (ver !== 1 && ver !== 2) throw new Error(`clip ${url}: unsupported version ${ver} (this page reads 1 and 2)`);
  const frames = dv.getUint32(8, true), fps = dv.getFloat32(12, true), n = dv.getUint32(16, true);
  if (!(frames > 0) || !(fps > 0)) throw new Error(`clip ${url}: bad frameCount ${frames} / fps ${fps}`);
  const tracks = new Map();
  let o = 20;
  for (let k = 0; k < n; k++) {
    const a = new Float32Array(frames * 7);
    if (ver === 1) {
      if (o + 4 + frames * 28 > buf.byteLength) throw new Error(`clip ${url}: truncated at track ${k} of ${n}`);
      const bone = dv.getUint16(o, true); o += 4;
      for (let i = 0; i < a.length; i++, o += 4) a[i] = dv.getFloat32(o, true);
      tracks.set(bone, a);
      continue;
    }
    // v2: u16 bone, u8 flags (1 = constant), u8 0, f32 translation scale, N x (3 + 4) i16
    if (o + 8 > buf.byteLength) throw new Error(`clip ${url}: truncated at track ${k} of ${n}`);
    const bone = dv.getUint16(o, true), constant = dv.getUint8(o + 2) & 1, sc = dv.getFloat32(o + 4, true); o += 8;
    const cnt = constant ? 1 : frames;
    if (o + cnt * 14 > buf.byteLength) throw new Error(`clip ${url}: truncated at track ${k} of ${n}`);
    for (let f = 0; f < cnt; f++) {
      const b = f * 7;
      for (let i = 0; i < 3; i++, o += 2) a[b + i] = dv.getInt16(o, true) * sc;
      for (let i = 3; i < 7; i++, o += 2) a[b + i] = dv.getInt16(o, true) / 32767;
    }
    if (constant) for (let f = 1; f < frames; f++) a.copyWithin(f * 7, 0, 7);
    tracks.set(bone, a);
  }
  return { frames, fps, dur: frames / fps, tracks };
}
async function fetchClip(url) {
  const res = await fetch(BASE + url);
  if (!res.ok) throw new Error(`clip ${url}: HTTP ${res.status}`);
  return decodeOSVA(await res.arrayBuffer(), url);
}
function loadClip(url) {
  if (!url) return Promise.resolve(null);
  if (!clipCache.has(url)) clipCache.set(url, fetchClip(url).catch((e) => { clipCache.delete(url); throw e; }));
  return clipCache.get(url);
}
async function loadSceneClips(sc, si) {
  const sp = sc.speeds[si];
  if (!sp) return [];
  return Promise.all(sp.clips.map((u) => loadClip(u).catch((e) => { showErr(String(e.message)); return null; })));
}

// ---------- player state ----------
const P = {
  id: null, sc: null, si: 0, clips: [], t: 0, dur: 1, loop: true, playing: true, loading: false,
  fade: null, shown: [], cur: [], rig: [], route: null, routeIdx: 0, history: [], jumpTo: null,
};
let manual = false, gotoTok = 0, lastGoto = Promise.resolve(), showJoints = false;

function clipDur(clips, sc) { const c = clips.find(Boolean); return c ? c.dur : Math.max(0.1, sc.length || 1); }

// ---------- rigs (mannequins) ----------
function disposeRig() {
  for (const a of P.rig) { world.remove(a.root); for (const m of a.meshes) { scene.remove(m); m.geometry.dispose(); } a.mat.dispose(); }
  P.rig = [];
  for (const o of extras) { world.remove(o); o.traverse((x) => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); }); }
  extras.length = 0;
}
const extras = [];
function labelSprite(text) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 64;
  const g = c.getContext("2d"); g.font = "bold 30px system-ui,sans-serif"; g.fillStyle = "#d9a066"; g.textAlign = "center"; g.fillText(text, 128, 42);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  s.scale.set(48, 12, 1); return s;
}
function buildRig(sc, clips) {
  disposeRig();
  sc.actors.forEach((act, ai) => {
    const clip = clips[ai];
    const scale = Number.isFinite(act.scale) ? act.scale : 1;
    const root = new THREE.Object3D(); root.scale.setScalar(scale); world.add(root);
    const sk = skel(act.skeleton), boneName = sk.name, boneParent = sk.parent;
    const nodes = boneName.map(() => new THREE.Object3D());
    boneParent.forEach((p, i) => (p >= 0 ? nodes[p] : root).add(nodes[i]));
    const mat = new THREE.MeshStandardMaterial({ color: COLORS[ai % COLORS.length], roughness: 0.55 });
    const meshes = [], segs = [];
    if (clip) {
      const has = (i) => sk.draw[i] && clip.tracks.has(i);
      boneName.forEach((name, i) => {
        if (!has(i)) return;
        if (/^NPC Head \[/.test(name)) { const h = new THREE.Mesh(new THREE.SphereGeometry(9 * scale, 20, 14), mat); h.userData.head = nodes[i]; meshes.push(h); scene.add(h); }
        const j = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1, thick(name) * 1.05) * scale, 10, 8), mat);
        j.userData.joint = nodes[i]; meshes.push(j); scene.add(j);
        let p = boneParent[i]; while (p >= 0 && !has(p)) p = boneParent[p];
        if (p < 0 || /COM|Root/.test(boneName[p])) return;
        const t = thick(name) * scale, m = new THREE.Mesh(new THREE.CylinderGeometry(t, t, 1, 12), mat);
        scene.add(m); meshes.push(m); segs.push([m, nodes[i], nodes[p], scale]);
      });
    }
    P.rig.push({ root, nodes, segs, meshes, mat, clip, sk });
  });
  const f = sc.furniture;
  if (f) {
    const [w, d, h] = FURN[f] || FURN_DEFAULT;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), new THREE.MeshStandardMaterial({ color: 0x8899aa, transparent: true, opacity: 0.22, depthWrite: false }));
    box.position.set(0, 0, h / 2); box.add(new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: 0x8899aa })));
    const lab = labelSprite(f); lab.position.set(0, 0, h + 14);
    world.add(box, lab); extras.push(box, lab);
  }
}

// ---------- pose sampling and blending ----------
const IDENT = [0, 0, 0, 0, 0, 0, 1];
function newPose(sk) { const n = sk.name.length, a = new Float32Array(n * 7); for (let i = 0; i < n; i++) a.set(IDENT, i * 7); return a; }
function sample(out, clip, t, loop) {
  const fr = clip.frames, f = Math.max(0, t) * clip.fps;
  let i0 = Math.floor(f); const w = f - i0;
  let i1 = i0 + 1;
  if (loop) { i0 %= fr; i1 %= fr; } else { i0 = Math.min(i0, fr - 1); i1 = Math.min(i1, fr - 1); }
  for (const [b, a] of clip.tracks) {
    const o = b * 7, p0 = i0 * 7, p1 = i1 * 7;
    for (let k = 0; k < 3; k++) out[o + k] = a[p0 + k] + (a[p1 + k] - a[p0 + k]) * w;
    THREE.Quaternion.slerpFlat(out, o + 3, a, p0 + 3, a, p1 + 3, w);
  }
}
function blend(out, from, to, clip, w) {   // per bone: lerp translation, slerp rotation, only bones the new clip drives
  for (const b of clip.tracks.keys()) {
    const o = b * 7;
    for (let k = 0; k < 3; k++) out[o + k] = from[o + k] + (to[o + k] - from[o + k]) * w;
    THREE.Quaternion.slerpFlat(out, o + 3, from, o + 3, to, o + 3, w);
  }
}
const up = new THREE.Vector3(0, 1, 0), pa = new THREE.Vector3(), pb = new THREE.Vector3(), hq = new THREE.Quaternion(), hv = new THREE.Vector3();
let poseCount = 0;
function computePose() {
  P.rig.forEach((a, ai) => {
    if (!a.clip) return;
    const cur = P.cur[ai] || (P.cur[ai] = newPose(a.sk)), shown = P.shown[ai] || (P.shown[ai] = newPose(a.sk));
    const t = P.loop ? P.t % a.clip.dur : Math.min(P.t, a.clip.dur);
    sample(cur, a.clip, t, P.loop);
    const from = P.fade && P.fade.from[ai];
    if (from) {
      const x = Math.min(1, P.fade.t / FADE), w = x * x * (3 - 2 * x);
      shown.set(cur); blend(shown, from, cur, a.clip, w);
    } else shown.set(cur);
    for (const b of a.clip.tracks.keys()) {
      const s = b * 7, n = a.nodes[b];
      n.position.set(shown[s], shown[s + 1], shown[s + 2]); n.quaternion.set(shown[s + 3], shown[s + 4], shown[s + 5], shown[s + 6]);
    }
  });
  world.updateMatrixWorld(true);
  for (const a of P.rig) {
    for (const [m, n, p, sc] of a.segs) {
      n.getWorldPosition(pa); p.getWorldPosition(pb); const len = pa.distanceTo(pb);
      m.visible = len > 0.3; if (!m.visible) continue;
      m.position.copy(pa).add(pb).multiplyScalar(0.5); m.scale.set(1, len, 1); m.quaternion.setFromUnitVectors(up, pb.sub(pa).normalize());
    }
    for (const m of a.meshes) {
      if (m.userData.head) { m.userData.head.getWorldPosition(m.position); m.userData.head.getWorldQuaternion(hq); m.position.add(hv.set(0, 0, 7 * a.root.scale.x).applyQuaternion(hq)); }
      if (m.userData.joint) { m.userData.joint.getWorldPosition(m.position); m.visible = showJoints; }
    }
  }
  poseCount++;
}

// ---------- navigation, transitions, routes ----------
function edgesOf(id) {
  const sc = D.scenes[id], out = [];
  for (const n of sc.navigations || []) if (D.scenes[n.destination]) out.push(n.destination);
  if (sc.destination && D.scenes[sc.destination]) out.push(sc.destination);
  return out;
}
function findRoute(from, to) {          // BFS; transition scenes are steps like any other
  const prev = new Map([[from, null]]), q = [from];
  while (q.length) {
    const c = q.shift();
    if (c === to) { const r = []; for (let x = to; x !== null; x = prev.get(x)) r.unshift(x); return r; }
    for (const n of edgesOf(c)) if (!prev.has(n)) { prev.set(n, c); q.push(n); }
  }
  return null;
}
// Switches to scene `id`, cross-fading from the pose on screen. Clips load first (cached afterwards).
function gotoScene(id, opts = {}) {
  const sc = D.scenes[id];
  if (!sc) { showErr(`no scene '${id}' in the data`); return Promise.resolve(); }
  if (!opts.keepRoute) { P.route = null; setMsg(""); }
  const tok = ++gotoTok; P.loading = true;
  const si = Math.min(opts.speedIdx ?? 0, Math.max(0, sc.speeds.length - 1));
  lastGoto = loadSceneClips(sc, si).then((clips) => {
    if (tok !== gotoTok) return;
    const fromKeys = P.rig.map((a) => a.sk.key);
    const from = P.shown.map((s, i) => (fromKeys[i] === skel(sc.actors[i]?.skeleton).key ? s.slice() : null));
    P.id = id; P.sc = sc; P.si = si; P.clips = clips; P.t = opts.t ?? 0;
    P.dur = clipDur(clips, sc); P.loop = !sc.destination;
    P.fade = from.some(Boolean) && P.rig.length ? { t: 0, from } : null;
    P.cur = []; P.history.push(id);
    buildRig(sc, clips); P.shown = clips.map((c, i) => (P.fade?.from[i] ? P.fade.from[i].slice() : newPose(P.rig[i].sk)));
    P.loading = false; refreshUI(); computePose();
  }).catch((e) => { P.loading = false; showErr(String(e.message || e)); });
  return lastGoto;
}
function pendingRoute() { return P.route && P.routeIdx + 1 < P.route.length; }
function sceneEnded() {                 // a once-played scene finished, or a looping one finished a cycle on a route
  if (pendingRoute()) { P.routeIdx++; const id = P.route[P.routeIdx]; if (!pendingRoute()) setMsg("Route done."); gotoScene(id, { keepRoute: true }); return; }
  if (P.sc.destination) gotoScene(P.sc.destination, { keepRoute: !!P.route });
}
function advance(dt) {
  if (!P.sc) return;
  if (P.fade) { P.fade.t += dt; if (P.fade.t >= FADE) P.fade = null; }
  if (!P.playing || P.loading) return;
  const speed = +$("spd").value * (P.sc.speeds[P.si]?.playbackSpeed || 1);
  P.t += dt * speed;
  if (P.t >= P.dur) {
    if (P.loop) { if (pendingRoute()) { sceneEnded(); return; } P.t %= P.dur; }
    else { P.t = P.dur; sceneEnded(); }
  }
}
function setMsg(s) { $("msg").textContent = s; $("jump").hidden = true; if (!s) P.jumpTo = null; }
function goPath(target) {
  if (!D.scenes[target]) return null;
  if (target === P.id) { setMsg("Already there."); renderCrumbs(); return []; }
  const r = findRoute(P.id, target);
  if (!r) { P.route = null; P.jumpTo = target; $("msg").textContent = `No route from '${P.id}' to '${target}' over the navigations.`; $("jump").hidden = false; renderCrumbs(); return null; }
  setMsg(""); P.route = r; P.routeIdx = 1; renderCrumbs();
  gotoScene(r[1], { keepRoute: true });
  return r;
}

// ---------- UI ----------
const label = (sc, id) => sc.name || id;
function refreshUI() {
  [...$("list").children].forEach((c) => c.classList.toggle("on", c.dataset.id === P.id));
  const sc = P.sc; if (!sc) return;
  const navs = $("navs"); navs.textContent = "";
  for (const n of sc.navigations || []) {
    if (!D.scenes[n.destination]) continue;
    const b = document.createElement("button");
    const dest = D.scenes[n.destination], tr = dest.destination ? D.scenes[dest.destination] : null;
    // a transition is labelled by where it ends up
    b.textContent = tr ? `${tr.name || dest.destination} (via transition)` : (dest.name || n.destination);
    b.title = n.destination; b.onclick = () => { gotoScene(n.destination); b.blur(); };
    navs.appendChild(b); navs.append(" ");
  }
  if (!navs.children.length) navs.textContent = sc.destination ? `Transition: continues to '${sc.destination}' when it ends.` : "No navigations.";
  const notes = $("notes"); notes.textContent = "";
  for (const p of sc.problems || []) { const d = document.createElement("div"); d.textContent = p; notes.appendChild(d); }
  const sel = $("spdsel"), multi = sc.speeds.length > 1;
  $("spdvar").hidden = !multi;
  if (multi) { sel.textContent = ""; sc.speeds.forEach((s, i) => sel.add(new Option(`${s.playbackSpeed}×`, i))); sel.value = P.si; }
  $("info").textContent = `${sc.name || P.id} · ${sc.pack || ""} · ${sc.destination ? "plays once, then " + sc.destination : "loops"}${sc.furniture ? " · furniture: " + sc.furniture : ""}`;
  renderCrumbs();
}
function renderCrumbs() {
  const c = $("crumbs"); c.textContent = "";
  if (!P.route) return;
  P.route.forEach((id, i) => {
    if (i) c.append("›");
    const s = document.createElement("span"); s.className = "crumb" + (i === P.routeIdx ? " cur" : i < P.routeIdx ? " done" : "");
    s.textContent = D.scenes[id].name || id; if (D.scenes[id].destination) s.textContent += " (transition)";
    s.title = id; c.appendChild(s);
  });
}
function buildList() {
  const list = $("list"), go = $("goto");
  for (const [id, sc] of Object.entries(D.scenes)) {
    const d = document.createElement("div"); d.className = "sc"; d.dataset.id = id;
    const t = document.createElement("div"); t.textContent = label(sc, id);
    if (sc.destination) { const b = document.createElement("span"); b.className = "badge"; b.textContent = "transition"; t.appendChild(b); }
    const s = document.createElement("small");
    const np = (sc.problems || []).length;
    s.textContent = `${sc.pack || "?"}${sc.destination ? ` · ${Number(sc.length || 0).toFixed(1)} s` : ""}${np ? ` · ${np} note${np > 1 ? "s" : ""}` : ""}`;
    d.append(t, s); d.title = id; d.onclick = () => gotoScene(id); list.appendChild(d);
    go.add(new Option(label(sc, id) + (sc.destination ? " (transition)" : ""), id));
  }
}
function stepList(dir) {
  const ids = Object.keys(D.scenes), i = ids.indexOf(P.id);
  gotoScene(ids[Math.max(0, Math.min(ids.length - 1, i + dir))]);
}
function setPlaying(v) { P.playing = v; $("play").textContent = v ? "Pause" : "Play"; }
function wireUI() {
  $("play").onclick = () => { setPlaying(!P.playing); $("play").blur(); };
  $("scrub").oninput = (e) => { P.t = (e.target.value / 1000) * P.dur * (P.loop ? 1 : 1); setPlaying(false); };
  $("joints").onchange = (e) => { showJoints = e.target.checked; };
  $("resetcam").onclick = resetCamera;
  $("gobtn").onclick = () => goPath($("goto").value);
  $("jump").onclick = () => { if (P.jumpTo) gotoScene(P.jumpTo); };
  $("spdsel").onchange = (e) => { const f = P.t / P.dur; gotoScene(P.id, { speedIdx: +e.target.value, t: f * P.dur, keepRoute: true }); };
  addEventListener("keydown", (e) => {
    const tag = e.target.tagName;
    if (e.code === "Space" && tag !== "SELECT" && tag !== "BUTTON") { e.preventDefault(); $("play").click(); }
    else if ((e.code === "ArrowDown" || e.code === "ArrowUp") && tag !== "SELECT" && tag !== "INPUT") { e.preventDefault(); stepList(e.code === "ArrowDown" ? 1 : -1); }
  });
}

// ---------- frame loop ----------
let lastNow = performance.now(), lastErr = "";
function frame(dt) {
  advance(dt);
  if (P.sc) {
    computePose();
    if (P.playing || manual) $("scrub").value = Math.round((P.t / P.dur) * 1000);
    $("time").textContent = `${Math.min(P.t, P.dur).toFixed(2)} / ${P.dur.toFixed(2)} s`;
  }
  updateDebug();
}
function updateDebug() {
  let head = null;
  const a = P.rig[0];
  if (a) { const h = a.nodes[a.sk.name.findIndex((n) => /Head/.test(n))]; if (h) { const v = new THREE.Vector3(); h.getWorldPosition(v); head = v.toArray().map((x) => +x.toFixed(2)); } }
  $("debug").textContent = JSON.stringify(state(), null, 1) + (head ? `\nhead0 ${head}` : "");
}
function state() {
  return { id: P.id, t: +P.t.toFixed(3), dur: +P.dur.toFixed(3), loop: P.loop, playing: P.playing, loading: P.loading, si: P.si, fade: P.fade ? +P.fade.t.toFixed(3) : null,
    route: P.route, routeIdx: P.routeIdx, history: P.history, actors: P.rig.length, errors, poseCount, msg: $("msg").textContent };
}
function loop(now) {
  requestAnimationFrame(loop);          // keep going even if a frame fails
  const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
  try {
    if (!manual) frame(dt);
    ctl.update(); renderer.render(scene, cam);
  } catch (e) { if (String(e) !== lastErr) { lastErr = String(e); console.error(e); showErr("frame: " + (e.message || e)); } }
}

// ---------- test hook ----------
window.__animTest = {
  state,
  manual(v = true) { manual = v; },
  step(dt, n = 1) { for (let i = 0; i < n; i++) frame(dt); return state(); },
  idle: () => lastGoto,
  goto: (id) => gotoScene(id),
  path: (id) => goPath(id),
  pose: () => P.shown.map((s) => Array.from(s)),
  data: () => D,
};

async function runAutotest() {
  const T = window.__animTest, log = [], chk = (name, ok, extra) => log.push({ name, ok: !!ok, extra });
  try {
    T.manual(); await T.idle();
    const ids = Object.keys(D.scenes);
    const start = ids.find((i) => !D.scenes[i].destination && (D.scenes[i].navigations || []).some((n) => D.scenes[n.destination]?.destination));
    chk("has a looping scene with a transition navigation", start, start);
    await T.goto(start); T.step(0.5, 3);
    chk("loop scene plays", P.id === start && P.t > 1.4, state());
    // navigation click on the transition button
    const nav = D.scenes[start].navigations.find((n) => D.scenes[n.destination]?.destination);
    const btn = [...$("navs").children].find((b) => b.title === nav.destination);
    chk("navigation button exists", btn);
    const before = P.shown[0].slice();
    btn.click(); await T.idle();
    chk("transition entered", P.id === nav.destination && P.fade && !P.loop, state());
    const d0 = Math.max(...Array.from(P.shown[0], (x, i) => Math.abs(x - before[i])));
    chk("fade starts from the old pose (no jump)", d0 < 1e-4, d0);
    T.step(0.15); const mid = P.fade ? P.fade.t : -1;
    chk("fade running at 0.15 s", mid > 0.1 && mid < FADE, mid);
    T.step(0.2); chk("fade over after 0.35 s", P.fade === null);
    const tr = D.scenes[nav.destination]; T.step(tr.length, 1);
    const next = P.id;
    await T.idle(); T.step(0.05);
    chk("transition continued to its destination", P.id === tr.destination && P.history.at(-1) === tr.destination, state());
    // path with a transition in the middle
    await T.goto(start); T.step(0.1);
    const far = ids.find((i) => { const r = findRoute(start, i); return r && r.length >= 4; });
    chk("a far scene exists", far, far);
    if (far) {
      const route = T.path(far); await T.idle();
      chk("route found", route && route[0] === start && route.at(-1) === far, route);
      for (let k = 0; k < 40 && (P.id !== far || P.loading); k++) { T.step(0.5, 1); await T.idle(); }
      chk("route played to the end", P.id === far, state());
      chk("route steps were visited in order", JSON.stringify(P.history.slice(-route.length)) === JSON.stringify(route), P.history);
    }
    // no route
    const iso = ids.find((i) => i !== P.id && !findRoute(P.id, i));
    if (iso) { const r = T.path(iso); chk("no route is reported", r === null && !$("jump").hidden && /No route/.test($("msg").textContent), $("msg").textContent); $("jump").click(); await T.idle(); chk("direct jump works", P.id === iso, P.id); }
    // speed variants
    const multi = ids.find((i) => D.scenes[i].speeds.length > 1);
    if (multi) { await T.goto(multi); const o = $("spdsel").options.length; chk("speed selector shown for several speeds", !$("spdvar").hidden && o > 1, o); }
    chk("no page errors", errors.length === 0, errors);
  } catch (e) { chk("autotest threw", false, String(e && e.stack || e)); }
  $("autotest").textContent = JSON.stringify({ done: true, pass: log.every((l) => l.ok), log }, null, 1);
}

// ---------- start ----------
(async function init() {
  requestAnimationFrame(loop);
  try {
    const res = await fetch(BASE + "index.json");
    if (!res.ok) throw new Error(`${BASE}index.json: HTTP ${res.status}. Run the exporter (out/anim/) or tools/anim-fixture.py and open ?data=/anim-fixture/`);
    D = await res.json();
    if (D.version !== 1) throw new Error(`index.json version ${D.version} is not supported (this page reads 1)`);
    $("title").textContent = `Scenes (${Object.keys(D.scenes).length})`;
    buildList(); wireUI();
    const first = params.get("scene") && D.scenes[params.get("scene")] ? params.get("scene") : Object.keys(D.scenes)[0];
    if (first) await gotoScene(first);
    if (params.get("autotest")) await runAutotest();
  } catch (e) { showErr(String(e.message || e)); if (params.get("autotest")) $("autotest").textContent = JSON.stringify({ done: true, pass: false, error: String(e.message || e) }); }
})();
