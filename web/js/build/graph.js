/* Build mode: the Map view, the beats as a top-down layered graph (SVG). The start beat is at the top, each next
   layer below it, the beats a choice leads to side by side under their beat. Edges flow down; an edge that goes back
   up (a loop) runs up the right-hand side. Rows wider than the pane wrap, so the map only scrolls vertically.
   Click a beat to open it in the story.
   BuildGraph(el, { status() -> { beatId: { error, warn } }, open(beatId) }) -> { render() } */
(function () {
  "use strict";
  const { h, clear } = BuildUtil;
  const NS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
    kids.forEach((c) => c != null && e.append(c.nodeType ? c : document.createTextNode(c)));
    return e;
  };
  const NW = 210, NH = 64, GX = 36, GY = 46, PAD = 28, LOOP = 26;
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  const edgesOf = BuildUtil.targets;

  // layers by breadth-first depth from the start; beats not reached go in the last layers. availW: the pane width
  function layout(script, availW) {
    const beats = script.beats || {}, ids = Object.keys(beats);
    const depth = {};
    if (beats[script.start]) {
      depth[script.start] = 0; const q = [script.start];
      while (q.length) { const a = q.shift(); for (const n of edgesOf(beats[a])) if (beats[n] && !(n in depth)) { depth[n] = depth[a] + 1; q.push(n); } }
    }
    const lost = ids.filter((i) => !(i in depth));
    const reachedLayers = Math.max(-1, ...Object.values(depth)) + 1;
    const layers = [];
    ids.filter((i) => i in depth).forEach((i) => { (layers[depth[i]] = layers[depth[i]] || []).push(i); });
    const perRow = Math.max(1, Math.floor((availW - 2 * PAD - 2 * LOOP - 24 + GX) / (NW + GX)));
    const contentW = (n) => n * NW + (n - 1) * GX;
    const W = Math.max(availW, contentW(Math.min(perRow, Math.max(1, ...layers.map((l) => (l ? l.length : 0)), lost.length))) + 2 * PAD + LOOP * 2);
    const pos = {};
    let y = PAD;
    // within a layer: in the order of the beats pointing in (x of the parents), choices in their order
    const placeRow = (row) => {
      const x0 = (W - contentW(row.length)) / 2;
      row.forEach((id, i) => { pos[id] = { x: x0 + i * (NW + GX), y }; });
      y += NH + GY;
    };
    layers.forEach((layer) => {
      const score = (id) => {
        let best = 1e9;
        for (const p of ids) {
          if (!pos[p]) continue;
          const outs = edgesOf(beats[p]), k = outs.indexOf(id);
          if (k >= 0) best = Math.min(best, pos[p].x * 100 + k);
        }
        return best;
      };
      const sorted = layer.slice().sort((a, b) => score(a) - score(b));
      for (let i = 0; i < sorted.length; i += perRow) placeRow(sorted.slice(i, i + perRow));
    });
    let lostY = -1;
    if (lost.length) {
      y += 12; lostY = y; y += 22;
      for (let i = 0; i < lost.length; i += perRow) placeRow(lost.slice(i, i + perRow));
    }
    return { pos, W, H: y - GY + PAD + 8, lostY, reachedLayers };
  }

  // a point on a cubic bezier, for the choice labels
  function bez(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
  }

  // an orthogonal path through the points with rounded corners
  function rounded(pts, r) {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
      const r1 = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
      const ax = x - Math.sign(x - px) * r1, ay = y - Math.sign(y - py) * r1, bx = x + Math.sign(nx - x) * r1, by = y + Math.sign(ny - y) * r1;
      d += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
    }
    const [lx, ly] = pts[pts.length - 1];
    return d + ` L${lx},${ly}`;
  }

  window.BuildGraph = function (el, ctx) {
    const box = h("div", { class: "graphbox" });
    el.append(box);
    let lastW = 0;
    function render() {
      clear(box);
      const script = Store.script();
      if (!script) { box.append(h("p", { class: "dim pad", text: "No story open." })); return; }
      const beats = script.beats || {};
      const availW = el.clientWidth || 900;
      lastW = availW;
      const L = layout(script, availW - 2), st = ctx.status(), lang = Store.state.lang;
      const order = BuildUtil.storyOrder(script).order;
      const svg = sv("svg", { width: L.W, height: Math.max(L.H, 80), class: "graph", role: "img", "aria-label": "Map of the story's scene steps" });
      svg.append(sv("defs", {}, sv("marker", { id: "arr", viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, sv("path", { d: "M0,0 L8,4 L0,8 z", fill: "currentColor" }))));
      if (L.lostY >= 0) svg.append(sv("text", { x: L.W / 2, y: L.lostY + 10, class: "colnote", "text-anchor": "middle" }, "Not reached from the start"));
      const labels = [];
      let loops = 0;
      for (const [id, b] of Object.entries(beats)) {
        const a = L.pos[id]; if (!a) continue;
        const outs = [];
        for (const to of CheckCore.nextTargets(b.next)) outs.push({ to, kind: "next" });
        (Array.isArray(b.choices) ? b.choices : []).forEach((c, i) => c && outs.push({ to: c.next, kind: "choice", n: i + 1, c }));
        outs.forEach((o, k) => {
          const t = L.pos[o.to]; if (!t) return;
          const hot = id === Store.state.beatId;
          let d, lab = null;
          if (t.y > a.y) {
            // down: from the bottom of the beat (choices spread along it) to the top of the next one
            const x1 = a.x + NW * (k + 1) / (outs.length + 1), y1 = a.y + NH, x2 = t.x + NW / 2, y2 = t.y;
            const dy = Math.max(28, (y2 - y1) / 2);
            const P = [[x1, y1], [x1, y1 + dy], [x2, y2 - dy], [x2, y2]];
            d = `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}`;
            if (o.kind === "choice") lab = bez(...P, t.y - a.y > NH + GY + 1 ? 0.18 : 0.42);
          } else {
            // back up (or across): down into the gap under the beat's row, along it to a lane right of every beat in
            // the rows it passes, up the lane, into the right side of the target. It never crosses a beat.
            const n = loops++ % 4;
            const sx = a.x + NW - 18 - k * 10, gapY = a.y + NH + 12 + n * 6;
            let right = Math.max(a.x, t.x) + NW;
            for (const q of Object.values(L.pos)) if (q.y >= t.y && q.y <= a.y) right = Math.max(right, q.x + NW);
            const lane = right + LOOP + n * 8, ty = t.y + NH / 2 - 6 + n * 4;
            d = rounded([[sx, a.y + NH], [sx, gapY], [lane, gapY], [lane, ty], [t.x + NW, ty]], 8);
            if (o.kind === "choice") lab = [(sx + lane) / 2, gapY];
          }
          const p = sv("path", { d, class: "edge " + o.kind + (hot ? " hot" : "") + (t.y > a.y ? "" : " back"), "marker-end": "url(#arr)" });
          if (o.kind === "choice") p.append(sv("title", {}, BuildUtil.textIn(o.c.text, lang) || BuildUtil.textIn(o.c.text, BuildUtil.mainLang()) || "Choice " + o.n));
          svg.append(p);
          if (lab) {
            const txt = BuildUtil.textIn(o.c.text, lang) || BuildUtil.textIn(o.c.text, BuildUtil.mainLang());
            const full = o.n + ". " + (txt || "(no text)");
            labels.push({ x: lab[0], y: lab[1], text: cut(full, Math.max(16, Math.floor(NW / Math.max(1, outs.length) / 6.2) + 8)), full, hot });
          }
        });
      }
      for (const [id, b] of Object.entries(beats)) {
        const a = L.pos[id]; if (!a) continue;
        const s = st[id] || {};
        const cls = ["node", id === Store.state.beatId ? "sel" : "", id === script.start ? "start" : "", b.end ? "end" : "", s.error ? "bad" : s.warn ? "warn" : ""].join(" ");
        const label = BuildUtil.beatLabel(script, id, order);
        const g = sv("g", { class: cls, transform: `translate(${a.x},${a.y})`, tabindex: 0, role: "button", "aria-label": "Open " + label });
        g.append(sv("rect", { width: NW, height: NH, rx: 6 }));
        g.append(sv("text", { x: 10, y: 19, class: "nid" }, cut(label, 29)));
        const sc = b.scene ? BuildUtil.sceneName(b.scene) : "stays in the scene";
        g.append(sv("text", { x: 10, y: 37, class: "nsc" }, cut(sc, 30)));
        const tags = [id === script.start ? "Start" : "", b.end && (b.then?.swap != null && b.then?.story ? "swap places" : b.then?.story ? "continues in another story" : "story ends"),
          b.seat !== undefined && "seat", b.focus === "seat" ? "camera: seat" : b.focus === "main" ? "camera: scene" : ""].filter(Boolean);
        if (tags.length) g.append(sv("text", { x: 10, y: 54, class: "ntag" }, cut(tags.join(" · "), 34)));
        g.append(sv("title", {}, [label, b.scene, id].filter(Boolean).join("\n")));
        g.addEventListener("click", () => ctx.open(id));
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.open(id); } });
        svg.append(g);
      }
      box.append(svg);
      // choice labels last, over the edges, on a backing so crossing lines don't hide them
      // a label that would sit on one placed before it moves down past it, so no two labels overlap
      const placed = [];
      for (const l of labels) {
        const t = sv("text", { x: l.x, y: l.y + 4, class: "elabel" + (l.hot ? " hot" : ""), "text-anchor": "middle" }, l.text);
        if (l.full !== l.text) t.append(sv("title", {}, l.full));
        svg.append(t);
        let bb;
        try { bb = t.getBBox(); } catch (e) { continue; }   // not laid out yet
        const box = { x: bb.x - 4, y: bb.y - 2, w: bb.width + 8, h: bb.height + 4 };
        for (let moved = true, guard = 0; moved && guard < 12; guard++) {
          moved = false;
          for (const p of placed) {
            if (box.x < p.x + p.w && p.x < box.x + box.w && box.y < p.y + p.h && p.y < box.y + box.h) { box.y = p.y + p.h + 1; moved = true; }
          }
        }
        t.setAttribute("y", String(l.y + 4 + (box.y - (bb.y - 2))));
        placed.push(box);
        svg.insertBefore(sv("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: 3, class: "elabel-bg" }), t);
      }
      const sp = L.pos[Store.state.beatId];
      if (sp) { const r = el.getBoundingClientRect(); if (sp.y + NH > el.scrollTop + r.height || sp.y < el.scrollTop) el.scrollTop = Math.max(0, sp.y - 40); }
    }
    // the rows wrap to the pane's width: lay out again when it changes
    if (window.ResizeObserver) new ResizeObserver(() => { if (!el.hidden && el.clientWidth && Math.abs(el.clientWidth - lastW) > 20) render(); }).observe(el);
    return { render };
  };
})();
