// The 3D scene player of the studio's Play mode: exported OStim scene animations as mannequins, cross-fades between
// clips, transitions played once. The same player as view/dev/anim.js (which keeps its own copy for the preview page),
// as a factory without page UI. Data: tools/osv-anim/FORMAT.md (out/anim/, served at /anim/).
//
//   const stage = await createStage(element, { base: "/anim/" });
//   stage.has(id) / stage.data            the export (index.json), null if there is none
//   await stage.show(id, { speedIdx, label })   -> { dur (real seconds of one play), preview (clips shown) }
//   stage.setSpeedIdx(i), stage.setVisible(bool), stage.resetCamera(), stage.state()
//   stage.setSexes(["M", "F"])            colours the mannequins by sex, slot by slot (blue M, warm F); [] = by slot
//   stage.setSlots([{ type, sex, label }])  the same per slot with OStim actor types (docs/versions.md section 3): a
//                                         "npc" slot is coloured by sex; any other type is a grey-green placeholder
//                                         mannequin with a text label over its head (label, default the type), since
//                                         the export has people only. [] = by slot. stage.slots reads it back.
// A scene that is not in the export shows a placeholder with its name (show() then returns preview: false).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const FADE = 0.3;                     // cross-fade seconds between clips
const BODY = /^(?!.*(MagicNode|Twist|Pauldron)).*(Root|COM|Pelvis|Spine|Neck|Head|Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe)/;
// furniture boxes [width, depth, height] in game units (a person is about 128 tall)
const FURN = { bed: [100, 190, 40], singlebed: [100, 190, 40], doublebed: [160, 190, 40], bedroll: [70, 180, 8],
  chair: [44, 44, 38], bench: [120, 40, 38], table: [110, 70, 55], alchemytable: [140, 70, 60], enchantingtable: [110, 110, 60],
  tableleanmarker: [110, 70, 55], tableleanmarkerbbls: [110, 70, 55], shelf: [100, 30, 150], wall: [200, 10, 180],
  wardrobe: [100, 50, 170], wardrobethick: [120, 60, 170], wardrobethin: [70, 45, 170], cookingpot: [40, 40, 30] };
const FURN_DEFAULT = [50, 50, 40];

/** OSVA clip (tools/osv-anim/FORMAT.md, versions 1 and 2) -> { frames, fps, dur, tracks: Map(bone -> Float32Array frames*7) } */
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
const COLORS = [0x6fa8dc, 0xe6a57e, 0x93c47d, 0xc27ba0];
// by sex (the play toolbar's pairing switch): male blues, female warm tones; a second actor of the same sex gets the next shade
const SEX_COLORS = { M: [0x6fa8dc, 0x5fb3b3, 0x8e9fe0], F: [0xe6a57e, 0xd98ab0, 0xe0c070] };
// creature slots (a type other than "npc"): neutral grey-greens, drawn over the scene's mannequin as a stand-in
const CREATURE_COLORS = [0x8fa58a, 0x7f9a95, 0xa3a77f];
const thick = (n) => /Spine|Pelvis/.test(n) ? 6 : /Neck/.test(n) ? 3.5 : /Thigh/.test(n) ? 4.2 : /Calf|UpperArm/.test(n) ? 3.2 : 2.4;
const IDENT = [0, 0, 0, 0, 0, 0, 1];

export async function createStage(el, opts = {}) {
  let BASE = opts.base || "/anim/";
  if (!BASE.endsWith("/")) BASE += "/";
  const onError = opts.onError || ((m) => console.warn("stage:", m));

  // ---------- three.js scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.domElement.className = "stage3d-canvas";
  el.appendChild(renderer.domElement);
  const ph = document.createElement("div"); ph.className = "stage3d-ph"; ph.hidden = true;
  ph.innerHTML = '<div class="nm"></div><div class="sub"></div><div class="slots" hidden></div>'
    + '<a href="/app/setup.html?settings=1&amp;step=scan">Scan for 3D previews in Settings</a>';
  el.appendChild(ph);
  const phSlots = ph.querySelector(".slots");
  const scene = new THREE.Scene(); scene.background = new THREE.Color(opts.background ?? 0x16181d);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3340, 1.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(200, 400, 250); scene.add(sun);
  scene.add(new THREE.GridHelper(600, 30, 0x3a3f4a, 0x262a32));
  const cam = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true;
  function resetCamera() { cam.position.set(230, 150, 270); ctl.target.set(0, 80, 0); ctl.update(); }
  resetCamera();
  function resize() {
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el); resize();
  const world = new THREE.Group(); world.rotation.x = -Math.PI / 2; scene.add(world);   // Skyrim is Z-up, game units

  // ---------- data ----------
  let D = null;
  // skeletons by key ("" = the character skeleton; creature keys are actor folders, index.json `skeletons`):
  // { key, name: [bone names], parent: [indices], draw: [bool] }. Creature clips carry only drawable tracks.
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
  const clipCache = new Map();
  try {
    const res = await fetch(BASE + "index.json");
    if (!res.ok) throw new Error(`Scan for 3D previews in Settings (HTTP ${res.status}).`);
    const d = await res.json();
    if (d.version !== 1) throw new Error(`index.json version ${d.version} is not supported (this player reads 1)`);
    D = d;
  } catch (e) { onError(String(e.message || e)); }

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
  function loadSceneClips(sc, si) {
    const sp = sc.speeds[si];
    if (!sp) return Promise.resolve([]);
    return Promise.all(sp.clips.map((u) => loadClip(u).catch((e) => { onError(String(e.message)); return null; })));
  }

  // ---------- player state ----------
  const P = { id: null, sc: null, si: 0, clips: [], t: 0, dur: 1, loop: true, fade: null, shown: [], cur: [], rig: [] };
  let tok = 0, visible = true, sexes = [], slots = [];
  const isCreature = (x) => !!(x && x.type && x.type !== "npc");
  function colorOf(ai) {
    if (isCreature(slots[ai])) return CREATURE_COLORS[slots.slice(0, ai).filter(isCreature).length % CREATURE_COLORS.length];
    const x = sexes[ai];
    if (!SEX_COLORS[x]) return COLORS[ai % COLORS.length];
    const nth = sexes.slice(0, ai).filter((y) => y === x).length;
    return SEX_COLORS[x][nth % SEX_COLORS[x].length];
  }
  function recolor() { P.rig.forEach((a, ai) => a.mat.color.setHex(colorOf(ai))); relabel(); }
  function setSexes(list) { sexes = Array.isArray(list) ? list.slice() : []; slots = []; recolor(); }
  function setSlots(list) {
    slots = (Array.isArray(list) ? list : []).map((x) => {
      const type = String((x && x.type) || "npc").toLowerCase();
      return { type, sex: (x && x.sex) || "*", label: String((x && x.label) || (type === "npc" ? "" : type)) };
    });
    sexes = slots.map((x) => (x.type === "npc" ? x.sex : ""));
    recolor();
  }
  const extras = [];
  /** Labels above the rigs and a slot list when clips are unavailable. */
  function relabel() {
    P.rig.forEach((a, ai) => {
      const want = slots[ai]?.label || "";
      if (a.label && a.label.userData.text === want) return;
      if (a.label) { scene.remove(a.label); a.label.material.map.dispose(); a.label.material.dispose(); a.label = null; }
      if (!want) return;
      a.label = labelSprite(want, "#cfe3c8", 64); a.label.renderOrder = 10; scene.add(a.label);
    });
    placeLabels();
    const cl = slots.map((x, i) => x.label ? `Slot ${i + 1} · ${x.label}` : "").filter(Boolean);
    phSlots.textContent = cl.join("  /  ");
    phSlots.hidden = !cl.length;
  }
  const labelPoint = new THREE.Vector3(), labelUp = new THREE.Vector3();
  function placeLabels() {
    cam.updateMatrixWorld();
    labelUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const projection = cam.projectionMatrix.elements;
    const labels = [];
    for (const a of P.rig) {
      if (!a.label) continue;
      const { position, scale } = a.label;
      const head = a.meshes.find((m) => m.userData.head);
      if (head) { position.copy(head.position); position.y += 22 * a.root.scale.x; }
      else { a.root.getWorldPosition(position); position.y += 150; }
      const view = labelPoint.copy(position).applyMatrix4(cam.matrixWorldInverse);
      if (view.z >= -cam.near) continue;
      const xScale = projection[0] / -view.z, yScale = projection[5] / -view.z;
      const half = scale.y * yScale / 2;
      labels.push({ position, left: (view.x - scale.x / 2) * xScale, right: (view.x + scale.x / 2) * xScale,
        bottom: view.y * yScale - half, height: 2 * half, yScale });
    }
    // Stack labels that overlap horizontally, in order of their projected height above the actor.
    labels.sort((a, b) => a.bottom - b.bottom);
    for (const [i, a] of labels.entries()) {
      let bottom = a.bottom;
      for (let j = 0; j < i; j++) {
        const b = labels[j];
        if (a.left < b.right && a.right > b.left) bottom = Math.max(bottom, b.bottom + b.height + 0.006);
      }
      a.position.addScaledVector(labelUp, (bottom - a.bottom) / a.yScale);
      a.bottom = bottom;
    }
  }

  function disposeRig() {
    for (const a of P.rig) {
      world.remove(a.root); for (const m of a.meshes) { scene.remove(m); m.geometry.dispose(); } a.mat.dispose();
      if (a.label) { scene.remove(a.label); a.label.material.map.dispose(); a.label.material.dispose(); }
    }
    P.rig = [];
    for (const o of extras) { world.remove(o); o.traverse((x) => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); }); }
    extras.length = 0;
  }
  function labelSprite(text, color, width) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d"); let px = 30;
    g.font = `bold ${px}px system-ui,sans-serif`;
    while (px > 14 && g.measureText(text).width > 244) { px -= 2; g.font = `bold ${px}px system-ui,sans-serif`; }
    g.textAlign = "center"; g.lineWidth = 5; g.strokeStyle = "rgba(22,24,29,.85)"; g.strokeText(text, 128, 42);
    g.fillStyle = color || "#d9a066"; g.fillText(text, 128, 42);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    const w = width || 48; s.scale.set(w, w / 4, 1); s.userData.text = text; return s;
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
      const mat = new THREE.MeshStandardMaterial({ color: colorOf(ai), roughness: 0.55 });
      const meshes = [], segs = [];
      if (clip) {
        const has = (i) => sk.draw[i] && clip.tracks.has(i);
        boneName.forEach((name, i) => {
          if (!has(i)) return;
          if (/^NPC Head \[/.test(name)) { const h = new THREE.Mesh(new THREE.SphereGeometry(9 * scale, 20, 14), mat); h.userData.head = nodes[i]; meshes.push(h); scene.add(h); }
          let p = boneParent[i]; while (p >= 0 && !has(p)) p = boneParent[p];
          if (p < 0 || /COM|Root/.test(boneName[p])) return;
          const t = thick(name) * scale, m = new THREE.Mesh(new THREE.CylinderGeometry(t, t, 1, 12), mat);
          scene.add(m); meshes.push(m); segs.push([m, nodes[i], nodes[p]]);
        });
        // joints: small spheres that round off the segments
        boneName.forEach((name, i) => {
          if (!has(i)) return;
          const j = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1, thick(name) * 1.05) * scale, 10, 8), mat);
          j.userData.joint = nodes[i]; meshes.push(j); scene.add(j);
        });
      }
      P.rig.push({ root, nodes, segs, meshes, mat, clip, label: null, sk });
    });
    relabel();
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
  function blend(out, from, to, clip, w) {
    for (const b of clip.tracks.keys()) {
      const o = b * 7;
      for (let k = 0; k < 3; k++) out[o + k] = from[o + k] + (to[o + k] - from[o + k]) * w;
      THREE.Quaternion.slerpFlat(out, o + 3, from, o + 3, to, o + 3, w);
    }
  }
  const up = new THREE.Vector3(0, 1, 0), pa = new THREE.Vector3(), pb = new THREE.Vector3(), hq = new THREE.Quaternion(), hv = new THREE.Vector3();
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
      for (const [m, n, p] of a.segs) {
        n.getWorldPosition(pa); p.getWorldPosition(pb); const len = pa.distanceTo(pb);
        m.visible = len > 0.3; if (!m.visible) continue;
        m.position.copy(pa).add(pb).multiplyScalar(0.5); m.scale.set(1, len, 1); m.quaternion.setFromUnitVectors(up, pb.sub(pa).normalize());
      }
      for (const m of a.meshes) {
        if (m.userData.head) { m.userData.head.getWorldPosition(m.position); m.userData.head.getWorldQuaternion(hq); m.position.add(hv.set(0, 0, 7 * a.root.scale.x).applyQuaternion(hq)); }
        if (m.userData.joint) m.userData.joint.getWorldPosition(m.position);
      }
    }
    placeLabels();
  }

  // ---------- switching scenes ----------
  function placeholder(id, label) {
    tok++;
    disposeRig();
    P.id = id; P.sc = null; P.clips = []; P.shown = []; P.cur = []; P.fade = null;
    ph.querySelector(".nm").textContent = label || id || "";
    ph.querySelector(".sub").textContent = id && label && label !== id ? id + " · no preview" : "no preview";
    ph.querySelector("a").hidden = !!(D && Object.keys(D.scenes).length);
    ph.hidden = false;
  }
  /** cross-fades to a scene from the pose on screen; clips load first (cached afterwards) */
  function show(id, o = {}) {
    const sc = D && D.scenes[id];
    if (!sc) { placeholder(id, o.label); return Promise.resolve({ dur: 0, preview: false }); }
    const my = ++tok;
    const si = Math.min(o.speedIdx ?? 0, Math.max(0, sc.speeds.length - 1));
    return loadSceneClips(sc, si).then((clips) => {
      if (my !== tok) return { dur: 0, preview: true, stale: true };
      const fromKeys = P.rig.map((a) => a.sk.key);
      const from = P.shown.map((s, i) => (fromKeys[i] === skel(sc.actors[i]?.skeleton).key ? s.slice() : null));
      P.id = id; P.sc = sc; P.si = si; P.clips = clips; P.t = o.t ?? 0;
      const c = clips.find(Boolean);
      P.dur = c ? c.dur : Math.max(0.1, sc.length || 1);
      P.loop = o.loop ?? !sc.destination;
      P.fade = o.fade !== false && from.some(Boolean) && P.rig.length ? { t: 0, from } : null;
      P.cur = [];
      buildRig(sc, clips);
      P.shown = clips.map((cl, i) => (P.fade?.from[i] ? P.fade.from[i].slice() : newPose(P.rig[i].sk)));
      ph.hidden = true;
      computePose();
      return { dur: P.dur / (sc.speeds[si]?.playbackSpeed || 1), preview: clips.some(Boolean) };
    }).catch((e) => { onError(String(e.message || e)); placeholder(id, o.label); return { dur: 0, preview: false }; });
  }
  function setSpeedIdx(i) {
    if (!P.sc) return;
    const si = Math.max(0, Math.min(i | 0, P.sc.speeds.length - 1));
    if (si === P.si) return;
    const f = P.t / P.dur;
    show(P.id, { speedIdx: si, t: 0, loop: P.loop }).then(() => { P.t = f * P.dur; });
  }

  // ---------- frame loop ----------
  let last = performance.now(), lastErr = "";
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!visible) return;
    try {
      ctl.update();
      if (P.sc) {
        if (P.fade) { P.fade.t += dt; if (P.fade.t >= FADE) P.fade = null; }
        P.t += dt * (P.sc.speeds[P.si]?.playbackSpeed || 1);
        if (!P.loop && P.t > P.dur) P.t = P.dur;   // a transition holds its last frame until the host moves on
        computePose();
      }
      renderer.render(scene, cam);
    } catch (e) { if (String(e) !== lastErr) { lastErr = String(e); onError("frame: " + (e.message || e)); } }
  }
  requestAnimationFrame(loop);

  return {
    get data() { return D; },
    has: (id) => !!(D && D.scenes[id]),
    show, setSpeedIdx, resetCamera, setSexes, setSlots,
    get sexes() { return sexes.slice(); },
    get slots() { return slots.map((x) => Object.assign({}, x)); },
    setVisible(v) { visible = !!v; if (visible) resize(); },
    state: () => ({ id: P.id, preview: !!P.sc, t: +P.t.toFixed(3), dur: +P.dur.toFixed(3), loop: P.loop, si: P.si, fading: !!P.fade, actors: P.rig.length, placeholder: !ph.hidden,
      colors: P.rig.map((a) => "#" + a.mat.color.getHexString()), labels: P.rig.map((a) => (a.label ? a.label.userData.text : "")) }),
    element: renderer.domElement,
  };
}
