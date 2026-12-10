/* Reads another mod's plugin for "Extend a mod" (docs/extend-a-mod.md): its quests (stages with journal text,
   objectives), characters, globals, factions and dialogue topics, so a pack can hook into them without copying them.
   Read only. Plain JS on top of js/esp.js's parser, shared by the Studio (browser: window.PluginRead) and node
   (require: the tests, the MCP).

   await PluginRead.read(bytes, { inflate, strings }) -> {
     plugin, masters, localized, counts: { TYPE: n },
     quests:   [{ id, edid, title, stages: [{ stage, journal: [text], fragment?: { script, fn } }], objectives: [{ index, text }] }],
     npcs:     [{ id, edid, name, female }],
     globals:  [{ id, edid, value }],
     factions: [{ id, edid, name }],
     topics:   [{ id, edid, text, quest, speakers: [id], stages: [{ quest, op, value }], infos }] }
   Ids are "<plugin>|<6 hex>" with the plugin that defines the form (a master's name for forms the plugin only
   points at), as quests.json writes them. Only the forms the plugin itself defines are listed (not its overrides).
   strings: the localized string tables in STRINGS, DLSTRINGS, ILSTRINGS order.
   inflate(Uint8Array) -> Uint8Array | Promise<Uint8Array>: zlib for compressed records (NPC_ often are); without it
   their names are left out. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./esp.js"));
  else root.PluginRead = factory(root.Esp);
})(typeof self !== "undefined" ? self : this, function (Esp) {
  "use strict";
  const hex6 = (n) => (n & 0xffffff).toString(16).toUpperCase().padStart(6, "0");
  const dv = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
  const zstr = (d) => Esp.decode(d[d.length - 1] === 0 ? d.slice(0, -1) : d);
  // the condition functions a topic's lines use that say who speaks and at which stage
  const GET_IS_ID = 72, GET_STAGE = 58;
  const OPS = { 0x00: "==", 0x20: "!=", 0x40: ">", 0x60: ">=", 0x80: "<", 0xa0: "<=" };

  /** a quest's VMAD: its stage fragments { stage: { script, fn } } (the script a stage runs; js/pex-read.js follows
      it), or {} when it has none or doesn't read */
  function questFragments(d) {
    const out = {};
    try {
      const v = dv(d);
      let o = 0;
      const u16 = () => { const x = v.getUint16(o, true); o += 2; return x; };
      const wstr = () => { const n = u16(); const t = Esp.decode(d.slice(o, o + n)); o += n; return t; };
      const version = u16(), objFormat = u16();
      const value = (t) => {
        if (t === 1) o += 8;
        else if (t === 2) wstr();
        else if (t === 3 || t === 4) o += 4;
        else if (t === 5) o += 1;
        else if (t >= 11 && t <= 15) {
          const n = v.getUint32(o, true); o += 4;
          for (let i = 0; i < n; i++) value(t - 10);
        } else throw new Error("property type " + t);
      };
      void objFormat;
      for (let n = u16(); n > 0; n--) {
        wstr(); o += 1;   // script name, flags
        for (let k = u16(); k > 0; k--) { wstr(); const t = d[o++]; if (version >= 4) o += 1; value(t); }
      }
      if (o >= d.length) return out;
      o += 1;   // extra bind data version
      const count = u16();
      wstr();   // the fragment script's file name
      for (let i = 0; i < count; i++) {
        const stage = u16(); o += 2 + 4 + 1;   // stage, unknown, stage index, unknown
        const script = wstr(), fn = wstr();
        if (!out[stage]) out[stage] = { script, fn };
      }
    } catch (e) { /* a VMAD this reader doesn't know: no fragments */ }
    return out;
  }

  /** a plugin's subrecords from a compressed record body: u32 size, then zlib */
  async function inflated(r, inflate) {
    if (!r.compressed) return r.subs;
    if (!inflate) return null;
    try {
      const raw = await inflate(r.compressed.slice(4));
      const u = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      const out = [];
      let o = 0;
      const v = dv(u);
      while (o + 6 <= u.length) {
        const type = String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]), size = v.getUint16(o + 4, true);
        if (o + 6 + size > u.length) break;
        out.push({ type, data: u.slice(o + 6, o + 6 + size) });
        o += 6 + size;
      }
      return out;
    } catch (e) {
      return null;
    }
  }

  async function read(bytes, opts) {
    opts = opts || {};
    const p = Esp.parse(bytes);
    if (!p.tes4) throw new Error(p.errors[0] || "not a plugin");
    const masters = p.tes4.header.masters, own = masters.length;
    const localized = !!(p.tes4.flags & 0x80);
    const plugin = opts.name || "";
    const idOf = (fid) => { const mi = fid >>> 24; const name = mi < own ? masters[mi] : plugin; return `${name}|${hex6(fid)}`; };
    const mine = (r) => r.fid >>> 24 === own;
    const readText = (s, table = 0) => {
      if (!s) return "";
      if (!localized) return zstr(s.data);
      if (s.data.length < 4) return "";
      const id = dv(s.data).getUint32(0, true);
      if (!id) return "";
      const strings = opts.strings || [];
      return strings[table]?.[id] ?? strings[0]?.[id] ?? strings[1]?.[id] ?? strings[2]?.[id] ?? "";
    };
    const text = (subs, t) => readText(subs && subs.find((x) => x.type === t));
    const edid = (subs) => { const s = subs && subs.find((x) => x.type === "EDID"); return s ? zstr(s.data) : ""; };
    const counts = {};
    for (const r of p.records) if (r !== p.tes4) counts[r.type] = (counts[r.type] || 0) + 1;
    const out = { plugin, masters, localized, counts, quests: [], npcs: [], globals: [], factions: [], topics: [] };

    for (const r of p.records) {
      if (r === p.tes4 || !mine(r)) continue;
      if (r.type === "QUST") {
        const q = { id: idOf(r.fid), edid: edid(r.subs), title: text(r.subs, "FULL"), stages: [], objectives: [] };
        let stage = null, obj = null, section = 0;
        for (const s of r.subs) {
          if (s.type === "INDX" && s.data.length >= 2) { stage = { stage: dv(s.data).getUint16(0, true), journal: [] }; q.stages.push(stage); section = 2; }
          else if (s.type === "CNAM" && stage && section === 2) { const t = readText(s, 1); if (t.trim()) stage.journal.push(t); }
          else if (s.type === "QOBJ" && s.data.length >= 2) { obj = { index: dv(s.data).getUint16(0, true), text: "" }; q.objectives.push(obj); section = 3; }
          else if (s.type === "NNAM" && obj && section === 3) obj.text = readText(s);
          else if (s.type === "ANAM" || s.type === "ALST") section = 5;
        }
        const vmad = r.subs.find((x) => x.type === "VMAD");
        if (vmad) { const fr = questFragments(vmad.data); for (const st of q.stages) if (fr[st.stage]) st.fragment = fr[st.stage]; }
        out.quests.push(q);
      } else if (r.type === "NPC_") {
        const subs = await inflated(r, opts.inflate);
        const acbs = subs && subs.find((x) => x.type === "ACBS");
        out.npcs.push({ id: idOf(r.fid), edid: edid(subs), name: subs ? text(subs, "FULL") : "", female: acbs && acbs.data.length >= 4 ? !!(dv(acbs.data).getUint32(0, true) & 1) : null });
      } else if (r.type === "GLOB") {
        const v = r.subs.find((x) => x.type === "FLTV");
        out.globals.push({ id: idOf(r.fid), edid: edid(r.subs), value: v && v.data.length === 4 ? dv(v.data).getFloat32(0, true) : 0 });
      } else if (r.type === "FACT") {
        out.factions.push({ id: idOf(r.fid), edid: edid(r.subs), name: text(r.subs, "FULL") });
      }
    }
    // topics: a DIAL and the group of its INFOs that follows it (any plugin's topic the plugin defines)
    const walk = (children) => {
      for (let i = 0; i < children.length; i++) {
        const c = children[i];
        if (c.kind === "group") { if (c.gtype === 0) walk(c.children); continue; }
        if (c.type !== "DIAL" || !mine(c)) continue;
        const qn = c.subs.find((x) => x.type === "QNAM");
        const t = { id: idOf(c.fid), edid: edid(c.subs), text: text(c.subs, "FULL"), quest: qn ? idOf(dv(qn.data).getUint32(0, true)) : "", speakers: [], stages: [], infos: 0 };
        const next = children[i + 1];
        if (next && next.kind === "group" && next.gtype === 7 && next.label === c.fid) {
          for (const info of next.children) {
            if (info.kind !== "record" || info.type !== "INFO") continue;
            t.infos++;
            for (const s of info.subs) {
              if (s.type !== "CTDA" || s.data.length < 16) continue;
              const v = dv(s.data), fn = v.getUint16(8, true), p1 = v.getUint32(12, true);
              if (fn === GET_IS_ID && p1 && v.getFloat32(4, true) === 1 && (s.data[0] & 0xe0) === 0) { const id = idOf(p1); if (!t.speakers.includes(id)) t.speakers.push(id); }
              if (fn === GET_STAGE && p1) {
                const st = { quest: idOf(p1), op: OPS[s.data[0] & 0xe0] || "==", value: v.getFloat32(4, true) };
                if (!t.stages.some((x) => x.quest === st.quest && x.op === st.op && x.value === st.value)) t.stages.push(st);
              }
            }
          }
        }
        out.topics.push(t);
      }
    };
    walk(p.top);
    for (const k of ["quests", "npcs", "globals", "factions", "topics"]) out[k].sort((a, b) => (a.edid || a.id).localeCompare(b.edid || b.id));
    return out;
  }

  /** zlib for the browser (DecompressionStream) */
  async function browserInflate(u8) {
    const ds = new DecompressionStream("deflate");
    const buf = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }

  /** the masters an extension plugin of this one would have, in plain words for the UI */
  function forms(index) {
    const out = new Map();
    for (const q of index.quests) out.set(q.id.toLowerCase(), { kind: "quest", label: q.title || q.edid });
    for (const n of index.npcs) out.set(n.id.toLowerCase(), { kind: "npc", label: n.name || n.edid });
    for (const g of index.globals) out.set(g.id.toLowerCase(), { kind: "global", label: g.edid });
    for (const f of index.factions) out.set(f.id.toLowerCase(), { kind: "faction", label: f.name || f.edid });
    return out;
  }

  return { read, browserInflate, forms };
});
