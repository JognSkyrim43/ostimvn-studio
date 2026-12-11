// The offline game index: the characters (NPC_), places (LCTN) and quests (QUST, with their stages' journal text and
// objectives) of the load order's plugins, and on request their dialogue (DIAL / INFO), read from the plugin files
// without the game. Read only. Used by the Studio MCP's Node host (tools/studio-mcp/data.js) and the preview server
// app/src-tauri/src/gameindex.rs is the
// same in Rust for the app.
//
// Plugins: the profile's plugins.txt (enabled, "*" first) in loadorder.txt's order, after the official masters; each is
// taken from the highest layer that has it (MO2's overwrite, the enabled mods by priority, the game's Data folder).
// Localized plugins (Skyrim.esm and the DLCs) read their names from Strings/<plugin>_<language>.(DL|IL)STRINGS, loose or
// in a BSA. A later plugin's override wins a record. Each plugin's part is cached by its size and time.
//
//   node tools/lib/game-index.js build                 builds the cache, prints counts
//   node tools/lib/game-index.js query <kind> [text] [--id <form id>] [--limit N]   kind: npc, place, quest, dialogue
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { configured } = require("./snapshot.js");

const VERSION = 4;
const OFFICIAL = ["skyrim.esm", "update.esm", "dawnguard.esm", "hearthfires.esm", "dragonborn.esm"];
const WANT = new Set(["NPC_", "RACE", "LCTN", "QUST"]);
const hex6 = (n) => (n & 0xffffff).toString(16).toUpperCase().padStart(6, "0");

// ---------------------------------------------------------------- text
const U8 = new TextDecoder("utf-8", { fatal: true });
const W1252 = new TextDecoder("windows-1252");
/** a plugin or strings file's text: UTF-8 when it is valid UTF-8, else Windows-1252 (English plugins) */
function decode(b) {
  let n = b.length;
  while (n > 0 && b[n - 1] === 0) n--;
  const d = b.subarray(0, n);
  try { return U8.decode(d); } catch (e) { return W1252.decode(d); }
}

// ---------------------------------------------------------------- files and layers
function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  let got = 0;
  while (got < len) { const n = fs.readSync(fd, b, got, len - got, pos + got); if (!n) break; got += n; }
  return got === len ? b : b.subarray(0, got);
}
function childCI(dir, name) {
  try { const low = name.toLowerCase(); for (const c of fs.readdirSync(dir)) if (c.toLowerCase() === low) return path.join(dir, c); } catch (e) { /* none */ }
  return null;
}
/** a layer's top files by lower-case name -> path, and its Strings folder */
function layerFiles(dir) {
  const files = new Map();
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isFile()) files.set(e.name.toLowerCase(), path.join(dir, e.name)); } catch (e) { /* gone */ }
  return { dir, files, strings: childCI(dir, "Strings") };
}

/** the layers, highest priority first: { mods, modlist, overwrite, data } (MO2) or { data } (one Data folder) */
function layersOf(src) {
  const out = [];
  if (src.mods && src.modlist) {
    const ow = src.overwrite || path.join(path.dirname(path.resolve(src.mods)), "overwrite");
    if (fs.existsSync(ow)) out.push(ow);
    let names = [];
    try { names = fs.readFileSync(src.modlist, "utf8").split(/\r?\n/).filter((l) => l.startsWith("+")).map((l) => l.slice(1).trim()); } catch (e) { /* none */ }
    for (const n of names) { const d = path.join(src.mods, n); if (fs.existsSync(d)) out.push(d); }
  }
  if (src.data && fs.existsSync(src.data)) out.push(src.data);
  return out;
}

/** the enabled plugins in load order (lower-case names): official masters, then plugins.txt in loadorder.txt's order */
function loadOrder(src, present) {
  const prof = src.modlist ? path.dirname(src.modlist) : src.pluginsDir || "";
  const lines = (f) => { try { return fs.readFileSync(path.join(prof, f), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")); } catch (e) { return null; } };
  const pt = lines("plugins.txt"), lo = lines("loadorder.txt");
  const out = OFFICIAL.filter((p) => present.has(p));
  const seen = new Set(out);
  if (!pt) {
    // no plugins.txt: every plugin of the layers, masters first, by name
    const rest = [...present].filter((p) => !seen.has(p)).sort((a, b) => (b.endsWith(".esm") - a.endsWith(".esm")) || (a < b ? -1 : 1));
    return out.concat(rest);
  }
  const enabled = new Set(pt.filter((l) => l.startsWith("*")).map((l) => l.slice(1).toLowerCase()));
  const order = (lo || pt.map((l) => l.replace(/^\*/, ""))).map((l) => l.toLowerCase());
  for (const p of order) if (enabled.has(p) && present.has(p) && !seen.has(p)) { out.push(p); seen.add(p); }
  for (const p of enabled) if (present.has(p) && !seen.has(p)) { out.push(p); seen.add(p); }
  return out;
}

// ---------------------------------------------------------------- BSA (v104 / v105) and LZ4
const bsaCache = new Map();   // path -> Map(lower "folder\\file" -> { offset, size, compressed }) | null
function bsaDir(file) {
  if (bsaCache.has(file)) return bsaCache.get(file);
  let out = null;
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const h = readAt(fd, 0, 36);
    if (h.toString("latin1", 0, 4) !== "BSA\0") throw new Error("not a BSA");
    const ver = h.readUInt32LE(4), flags = h.readUInt32LE(12), nFolders = h.readUInt32LE(16), nFiles = h.readUInt32LE(20);
    const folderNames = h.readUInt32LE(24), fileNames = h.readUInt32LE(28);
    const rec = ver === 105 ? 24 : 16;
    const dirLen = nFolders * rec + folderNames + nFolders + nFiles * 16 + fileNames;
    const d = readAt(fd, 36, dirLen);
    const counts = [];
    for (let i = 0; i < nFolders; i++) counts.push(d.readUInt32LE(i * rec + 8));
    let o = nFolders * rec;
    const recs = [];
    for (let i = 0; i < nFolders; i++) {
      let folder = "";
      if (flags & 1) { const n = d[o]; folder = d.toString("latin1", o + 1, o + n).replace(/\0+$/, ""); o += 1 + n; }
      for (let k = 0; k < counts[i]; k++) { recs.push({ folder, size: d.readUInt32LE(o + 8), offset: d.readUInt32LE(o + 12) }); o += 16; }
    }
    out = new Map();
    let i = 0;
    if (flags & 2) {
      let s = o;
      for (let p = o; p < d.length && i < recs.length; p++) if (d[p] === 0) { const r = recs[i++]; out.set((r.folder + "\\" + d.toString("latin1", s, p)).toLowerCase(), { offset: r.offset, size: r.size & 0x3fffffff, compressed: !!(flags & 4) !== !!(r.size & 0x40000000), embed: !!(flags & 0x100), ver }); s = p + 1; }
    }
  } catch (e) { out = null; }
  finally { if (fd != null) fs.closeSync(fd); }
  bsaCache.set(file, out);
  return out;
}
/** LZ4 block decompression into out (a Buffer of the decompressed size), from pos; -> bytes written */
function lz4Block(src, out, op) {
  let ip = 0;
  while (ip < src.length) {
    const tok = src[ip++];
    let lit = tok >> 4;
    if (lit === 15) { let b; do { b = src[ip++]; lit += b; } while (b === 255); }
    src.copy(out, op, ip, ip + lit); ip += lit; op += lit;
    if (ip >= src.length) break;
    const off = src[ip] | (src[ip + 1] << 8); ip += 2;
    let ml = tok & 15;
    if (ml === 15) { let b; do { b = src[ip++]; ml += b; } while (b === 255); }
    ml += 4;
    for (let k = 0; k < ml; k++, op++) out[op] = out[op - off];
  }
  return op;
}
function lz4Frame(src, size) {
  const out = Buffer.alloc(size);
  if (src.readUInt32LE(0) !== 0x184d2204) throw new Error("not an LZ4 frame");
  const flg = src[4];
  let ip = 6 + (flg & 8 ? 8 : 0) + (flg & 1 ? 4 : 0) + 1;
  let op = 0;
  for (;;) {
    const n = src.readUInt32LE(ip); ip += 4;
    if (n === 0) break;
    const len = n & 0x7fffffff, raw = !!(n & 0x80000000);
    const blk = src.subarray(ip, ip + len); ip += len;
    if (raw) { blk.copy(out, op); op += len; } else op = lz4Block(blk, out, op);
    if (flg & 0x10) ip += 4;
  }
  return out.subarray(0, op);
}
function bsaRead(file, entry) {
  const fd = fs.openSync(file, "r");
  try {
    let pos = entry.offset, size = entry.size;
    if (entry.embed) { const n = readAt(fd, pos, 1)[0]; pos += 1 + n; size -= 1 + n; }
    const b = readAt(fd, pos, size);
    if (!entry.compressed) return b;
    const full = b.readUInt32LE(0), body = b.subarray(4);
    return entry.ver === 105 ? lz4Frame(body, full) : zlib.inflateSync(body);
  } finally { fs.closeSync(fd); }
}

// ---------------------------------------------------------------- strings files
function parseStrings(b, kind) {
  const map = new Map();
  if (b.length < 8) return map;
  const n = b.readUInt32LE(0), base = 8 + n * 8;
  for (let i = 0; i < n; i++) {
    const id = b.readUInt32LE(8 + i * 8), off = base + b.readUInt32LE(12 + i * 8);
    if (off >= b.length) continue;
    if (kind === "strings") { let e = off; while (e < b.length && b[e]) e++; map.set(id, decode(b.subarray(off, e))); }
    else { const len = b.readUInt32LE(off); map.set(id, decode(b.subarray(off + 4, off + 4 + len))); }
  }
  return map;
}
/** a localized plugin's strings: { strings, dlstrings, ilstrings } maps (missing ones empty) */
function stringsOf(plugin, layers, language, kinds) {
  const base = plugin.replace(/\.(esm|esp|esl)$/i, "").toLowerCase();
  const out = {};
  for (const kind of kinds) {
    const name = `${base}_${language}.${kind}`;
    let bytes = null;
    for (const L of layers) {
      if (L.strings) { const f = childCI(L.strings, name); if (f) { bytes = fs.readFileSync(f); break; } }
      // a BSA named after the plugin ("<plugin>.bsa", "<plugin> - Textures.bsa"), and the game's interface BSA for the masters
      const bsas = [...L.files.keys()].filter((k) => k.endsWith(".bsa") && (k.startsWith(base) || k === "skyrim - interface.bsa"));
      for (const k of bsas) {
        const dir = bsaDir(L.files.get(k));
        const e = dir && dir.get("strings\\" + name);
        if (e) { try { bytes = bsaRead(L.files.get(k), e); } catch (err) { bytes = null; } if (bytes) break; }
      }
      if (bytes) break;
    }
    out[kind] = bytes ? parseStrings(bytes, kind) : new Map();
  }
  return out;
}

// ---------------------------------------------------------------- plugin records
function subrecords(b) {
  const out = [];
  let o = 0, big = 0;
  while (o + 6 <= b.length) {
    const type = b.toString("latin1", o, o + 4);
    let size = b.readUInt16LE(o + 4);
    o += 6;
    if (type === "XXXX") { big = b.readUInt32LE(o); o += size; continue; }
    if (big) { size = big; big = 0; }
    out.push({ type, data: b.subarray(o, o + size) });
    o += size;
  }
  return out;
}
function recordSubs(b, o, size, flags) {
  let data = b.subarray(o, o + size);
  if (flags & 0x40000) { try { data = zlib.inflateSync(data.subarray(4)); } catch (e) { return null; } }
  return subrecords(data);
}
/** the TES4 header: masters, localized, light */
function header(fd) {
  const h = readAt(fd, 0, 24);
  if (h.length < 24 || h.toString("latin1", 0, 4) !== "TES4") return null;
  const size = h.readUInt32LE(4), flags = h.readUInt32LE(8);
  const subs = subrecords(readAt(fd, 24, size));
  return { end: 24 + size, localized: !!(flags & 0x80), masters: subs.filter((s) => s.type === "MAST").map((s) => decode(s.data)) };
}
/** the top groups of these record types: [{ label, buf }] */
function topGroups(fd, start, want) {
  const out = [];
  const total = fs.fstatSync(fd).size;
  let pos = start;
  while (pos + 24 <= total) {
    const h = readAt(fd, pos, 24);
    if (h.toString("latin1", 0, 4) !== "GRUP") break;
    const size = h.readUInt32LE(4), label = h.toString("latin1", 8, 12);
    if (size < 24 || pos + size > total) break;
    if (want.has(label)) out.push({ label, buf: readAt(fd, pos + 24, size - 24) });
    pos += size;
  }
  return out;
}
/** every record in a group's bytes (nested groups walked): fn(type, formId, subs-thunk, group stack) */
function walk(buf, fn, stack) {
  let o = 0;
  stack = stack || [];
  while (o + 24 <= buf.length) {
    const type = buf.toString("latin1", o, o + 4), size = buf.readUInt32LE(o + 4);
    if (type === "GRUP") {
      if (size < 24 || o + size > buf.length) break;
      walk(buf.subarray(o + 24, o + size), fn, stack.concat([{ type: buf.readUInt32LE(o + 12), label: buf.readUInt32LE(o + 8) }]));
      o += size;
      continue;
    }
    const flags = buf.readUInt32LE(o + 8), fid = buf.readUInt32LE(o + 12);
    const at = o + 24;
    fn(type, fid, () => recordSubs(buf, at, size, flags), stack);
    o += 24 + size;
  }
}

const GET_IS_ID = 72, GET_STAGE = 58, GET_IN_FACTION = 71;
/** one plugin's part of the index (names resolved), or of the dialogue */
function readPlugin(file, name, layers, language, dialogue) {
  const fd = fs.openSync(file, "r");
  try {
    const hd = header(fd);
    if (!hd) return null;
    const own = hd.masters.length;
    const idOf = (fid) => { const mi = fid >>> 24; return `${mi < own ? hd.masters[mi] : name}|${hex6(fid)}`; };
    let S = null;
    const lstr = (s, prefer) => {
      if (!s) return "";
      if (!hd.localized) return decode(s.data);
      if (s.data.length < 4) return "";
      if (!S) S = stringsOf(name, layers, language, ["strings", "dlstrings", "ilstrings"]);
      const id = s.data.readUInt32LE(0);
      if (!id) return "";
      return S[prefer].get(id) || S.strings.get(id) || S.dlstrings.get(id) || S.ilstrings.get(id) || "";
    };
    const first = (subs, t) => subs.find((x) => x.type === t);
    const zs = (s) => (s ? decode(s.data) : "");
    if (dialogue) {
      const lines = [];
      for (const g of topGroups(fd, hd.end, new Set(["DIAL"]))) {
        const topics = new Map();
        walk(g.buf, (type, fid, subsOf, stack) => {
          if (type === "DIAL") {
            const subs = subsOf() || [];
            const qn = first(subs, "QNAM");
            topics.set(fid, { topic: lstr(first(subs, "FULL"), "strings"), quest: qn && qn.data.length >= 4 && qn.data.readUInt32LE(0) ? idOf(qn.data.readUInt32LE(0)) : "", edid: zs(first(subs, "EDID")) });
            return;
          }
          if (type !== "INFO") return;
          const parent = stack.length ? topics.get(stack[stack.length - 1].label) : null;
          const subs = subsOf();
          if (!subs) return;
          const speakers = [], factions = [], stages = [];
          let prompt = "";
          const texts = [];
          for (const s of subs) {
            if (s.type === "NAM1") { const t = lstr(s, "ilstrings"); if (t.trim()) texts.push(t); }
            else if (s.type === "RNAM") prompt = lstr(s, "strings");
            else if (s.type === "ANAM" && s.data.length >= 4 && s.data.readUInt32LE(0)) speakers.push(idOf(s.data.readUInt32LE(0)));
            else if (s.type === "CTDA" && s.data.length >= 16) {
              const fn = s.data.readUInt16LE(8), p1 = s.data.readUInt32LE(12), op = s.data[0] & 0xe0, val = s.data.readFloatLE(4);
              if (fn === GET_IS_ID && p1 && val === 1 && op === 0) speakers.push(idOf(p1));
              else if (fn === GET_IN_FACTION && p1 && val === 1 && op === 0) factions.push(idOf(p1));
              else if (fn === GET_STAGE && p1) stages.push({ quest: idOf(p1), op: ({ 0: "==", 0x20: "!=", 0x40: ">", 0x60: ">=", 0x80: "<", 0xa0: "<=" })[op] || "==", value: val });
            }
          }
          if (!texts.length) return;
          lines.push({ id: idOf(fid), plugin: name, topic: parent ? parent.topic : "", topicEdid: parent ? parent.edid : "", quest: parent ? parent.quest : "", prompt: prompt || undefined,
            speakers: [...new Set(speakers)], factions: factions.length ? factions : undefined, stages: stages.length ? stages : undefined, text: texts.join(" ") });
        });
      }
      return { lines };
    }
    const npcs = [], races = [], places = [], quests = [];
    for (const g of topGroups(fd, hd.end, WANT)) {
      walk(g.buf, (type, fid, subsOf) => {
        if (type !== g.label) return;
        const subs = subsOf();
        if (!subs) return;
        const id = idOf(fid), edid = zs(first(subs, "EDID")), override = fid >>> 24 < own;
        if (type === "NPC_") {
          const acbs = first(subs, "ACBS"), rn = first(subs, "RNAM");
          const fl = acbs && acbs.data.length >= 4 ? acbs.data.readUInt32LE(0) : 0;
          const follower = subs.some((s) => s.type === "SNAM" && s.data.length >= 5 && s.data.readInt8(4) >= 0 &&
            idOf(s.data.readUInt32LE(0)).toLowerCase() === "skyrim.esm|05c84d");
          npcs.push({ id, edid, name: lstr(first(subs, "FULL"), "strings"), female: !!(fl & 1), unique: !!(fl & 0x20),
            race: rn && rn.data.length >= 4 ? idOf(rn.data.readUInt32LE(0)) : "", follower, override });
        } else if (type === "RACE") {
          races.push({ id, edid });
        } else if (type === "LCTN") {
          places.push({ id, edid, name: lstr(first(subs, "FULL"), "strings"), override });
        } else if (type === "QUST") {
          const q = { id, edid, name: lstr(first(subs, "FULL"), "strings"), stages: [], objectives: [], override };
          let stage = null, obj = null, section = 0;
          for (const s of subs) {
            if (s.type === "INDX" && s.data.length >= 2) { stage = { stage: s.data.readUInt16LE(0), journal: [] }; q.stages.push(stage); section = 2; }
            else if (s.type === "CNAM" && stage && section === 2) { const t = lstr(s, "dlstrings"); if (t.trim()) stage.journal.push(t); }
            else if (s.type === "QOBJ" && s.data.length >= 2) { obj = { index: s.data.readUInt16LE(0), text: "" }; q.objectives.push(obj); section = 3; }
            else if (s.type === "NNAM" && obj && section === 3) obj.text = lstr(s, "strings");
            else if (s.type === "ANAM" || s.type === "ALST" || s.type === "ALLS") section = 5;
          }
          quests.push(q);
        }
      });
    }
    return { npcs, races, places, quests };
  } finally { fs.closeSync(fd); }
}

// ---------------------------------------------------------------- the index
/** src: { mods, modlist, overwrite?, data, language?, cacheDir } -> the index { plugins, npcs, places, quests, source } */
function pluginFiles(src) {
  const layers = layersOf(src).map(layerFiles);
  const where = new Map();   // lower plugin name -> path (the highest layer's)
  for (const L of layers) for (const [k, f] of L.files) if (/\.(esm|esp|esl)$/.test(k) && !where.has(k)) where.set(k, f);
  const order = loadOrder(src, new Set(where.keys()));
  return { layers, order, where };
}

/** Resolve old actor IDs using the named plugin's records and TES4 master table. */
function actorOrigins(src) {
  if (!src || src.snapshot) return (id) => id;
  const { where } = pluginFiles(src);
  const resolved = new Map();
  return (id, placed = false) => {
    const match = typeof id === "string" && /^([^|]+)\|([0-9a-f]{6})$/i.exec(id);
    const file = match && where.get(match[1].toLowerCase());
    if (!file) return id;
    const key = id.toLowerCase() + (placed ? ":ref" : ":base");
    if (!resolved.has(key)) {
      let fd, owner;
      try {
        fd = fs.openSync(file, "r");
        const hd = header(fd);
        if (hd?.masters.length) {
          const local = parseInt(match[2], 16), owners = new Set();
          const groups = new Set(placed ? ["CELL", "WRLD"] : ["NPC_"]);
          for (const g of topGroups(fd, hd.end, groups)) walk(g.buf, (type, fid) => {
            if (type === (placed ? "ACHR" : "NPC_") && (fid & 0xffffff) === local) owners.add(fid >>> 24);
          });
          if (owners.size === 1) owner = hd.masters[owners.values().next().value];
          if (owner) owner += "|" + hex6(local);
        }
      } catch (e) {
        // Without the original record, keep the ID supplied by the author.
      } finally {
        if (fd !== undefined) fs.closeSync(fd);
      }
      resolved.set(key, owner);
    }
    return resolved.get(key) || id;
  };
}

function build(src, opts = {}) {
  const language = (src.language || "english").toLowerCase();
  const { layers, order, where } = pluginFiles(src);
  const cacheFile = src.cacheDir ? path.join(src.cacheDir, opts.dialogue ? "game-dialogue.json" : "game-index.json") : null;
  let cache = { version: VERSION, language, plugins: {} };
  if (cacheFile) { try { const c = JSON.parse(fs.readFileSync(cacheFile, "utf8")); if (c.version === VERSION && c.language === language) cache = c; } catch (e) { /* new */ } }
  const parts = [];
  let read = 0;
  for (const low of order) {
    const file = where.get(low);
    let st;
    try { st = fs.statSync(file); } catch (e) { continue; }
    const name = path.basename(file);
    const key = `${st.size}|${Math.floor(st.mtimeMs)}`;
    let part = cache.plugins[low] && cache.plugins[low].key === key ? cache.plugins[low].data : null;
    if (!part) {
      try { part = readPlugin(file, name, layers, language, !!opts.dialogue); } catch (e) { part = null; }
      part = part || {};
      cache.plugins[low] = { key, data: part };
      read++;
    }
    parts.push([name, part]);
  }
  for (const k of Object.keys(cache.plugins)) if (!where.has(k)) delete cache.plugins[k];
  if (cacheFile && read) { try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch (e) { /* read-only: no cache */ } }
  if (opts.dialogue) return { lines: parts.flatMap(([, p]) => p.lines || []), plugins: parts.map(([n]) => n) };
  // later plugins win a record; an override keeps the name it doesn't change
  const merge = (kind) => {
    const m = new Map();
    for (const [n, p] of parts) for (const r of p[kind] || []) {
      const k = r.id.toLowerCase(), was = m.get(k);
      const v = Object.assign({}, r, { plugin: was ? was.plugin : r.id.split("|")[0], by: n });
      if (was && !v.name) v.name = was.name;
      if (was && kind === "races" && !v.edid) v.edid = was.edid;
      if (was && kind === "quests" && !v.stages.some((s) => s.journal.length)) v.stages = was.stages;
      delete v.override;
      m.set(k, v);
    }
    return [...m.values()];
  };
  const races = new Map(merge("races").map((r) => [r.id.toLowerCase(), r.edid]));
  const npcs = merge("npcs");
  for (const npc of npcs) {
    const edid = races.get(npc.race.toLowerCase());
    if (edid) npc.raceEditorId = edid;
  }
  return { plugins: parts.map(([n]) => n), npcs, places: merge("places"), quests: merge("quests"), read, language };
}

// ---------------------------------------------------------------- queries
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9|]+/g, " ").trim();
/** loose match: every word of q in the name or editor id (or the id itself); -> a score (higher is better), 0 no match */
function score(r, q) {
  if (!q) return 1;
  const n = norm(r.name), e = norm(r.edid), id = r.id.toLowerCase(), qq = norm(q);
  if (id === String(q).toLowerCase().trim()) return 100;
  if (n === qq) return 90;
  if (e === qq.replace(/ /g, "")) return 80;
  const words = qq.split(" ").filter(Boolean);
  const hay = n + " " + e;
  if (!words.every((w) => hay.includes(w))) return 0;
  return (n.startsWith(qq) ? 60 : 40) + (words.every((w) => n.includes(w)) ? 10 : 0);
}
function find(list, q, limit, extra) {
  return list.map((r) => [r, score(r, q)]).filter(([r, s]) => s > 0 && (q || r.name)).map(([r, s]) => [r, s + (extra ? extra(r) : 0)])
    .sort((a, b) => b[1] - a[1] || String(a[0].name).localeCompare(String(b[0].name))).slice(0, limit || 30).map(([r]) => r);
}
const OFFICIAL_RE = /^(skyrim|update|dawnguard|hearthfires|dragonborn)\.esm\|/i;
const characters = (ix, q, limit) => find(ix.npcs.filter((r) => r.name), q, limit, (r) => (r.unique ? 5 : 0) + (OFFICIAL_RE.test(r.id) ? 3 : 0));
const places = (ix, q, limit) => find(ix.places, q, limit);
const quests = (ix, q, limit) => find(ix.quests, q, limit, (r) => (r.stages.some((s) => s.journal.length) ? 5 : 0));
/** dialogue lines: by speaker (npc id), quest id, and/or words; the lines of `first` (a plugin) come first */
function dialogue(dx, o) {
  const npc = o.npc ? String(o.npc).toLowerCase() : "", quest = o.quest ? String(o.quest).toLowerCase() : "";
  const words = norm(o.query).split(" ").filter(Boolean), first = o.first ? String(o.first).toLowerCase() : "";
  let hits = dx.lines.filter((l) => (!npc || l.speakers.some((s) => s.toLowerCase() === npc)) && (!quest || l.quest.toLowerCase() === quest) &&
    (!words.length || words.every((w) => norm(l.text + " " + l.topic + " " + (l.prompt || "")).includes(w))));
  if (first) hits = hits.filter((l) => l.plugin.toLowerCase() === first).concat(hits.filter((l) => l.plugin.toLowerCase() !== first));
  return { total: hits.length, lines: hits.slice(0, o.limit || 40) };
}

// ---------------------------------------------------------------- one query, the way the Studio MCP asks
const FIXTURE_FILE = path.join(__dirname, "game-fixture.json");
const FIXTURE_NOTE = "the fixture list (tools/lib/game-fixture.json): no load order is set (local.config.json mo2 + profile, or gameRoot), so only a few records";
/** the source of the machine's load order (tools/lib/config.js), or null when none is set */
function sourceOf(config, { live = false } = {}) {
  const snapshot = !live && configured(config);
  if (snapshot) return { snapshot };
  if (!live && process.env.OSV_INDEX === "fixture") return null;
  // OSV_INDEX_MODS + OSV_INDEX_MODLIST (or OSV_INDEX_DATA): read this load order instead of the configured one (the
  // mock's fake game with a real index: tools/studio-mock.js --real-index). Read-only.
  const E = process.env;
  if ((E.OSV_INDEX_MODS && E.OSV_INDEX_MODLIST) || E.OSV_INDEX_DATA)
    config = { mods: E.OSV_INDEX_MODS, modlist: E.OSV_INDEX_MODLIST, gameRoot: E.OSV_INDEX_DATA ? path.dirname(E.OSV_INDEX_DATA) : null };
  const src = { mods: config.mods, modlist: config.modlist, data: config.gameRoot ? path.join(config.gameRoot, "Data") : null,
    cacheDir: process.env.OSV_INDEX_CACHE || path.join(path.resolve(__dirname, "..", ".."), "out", "cache") };
  return (src.mods && src.modlist && fs.existsSync(src.modlist)) || (src.data && fs.existsSync(src.data)) ? src : null;
}
let IX = null, DX = null;
const recent = (c, src) => c && c.src === src && Date.now() - c.at < 120000;
/** kind "npc" | "place" | "quest" -> { source, list }; "dialogue" -> { source, total, lines }. a: { query, npc, quest, first, limit } */
function query(src, kind, a) {
  a = a || {};
  const limit = Math.min(200, a.limit || 30);
  let ix, dx, source, warning;
  if (src && src.snapshot) {
    ({ source, warning } = src.snapshot.context());
    if (kind === "dialogue") dx = src.snapshot.read("game-dialogue.json");
    else ix = src.snapshot.read("game-index.json");
  } else if (!src) {
    let f = {};
    try { f = JSON.parse(fs.readFileSync(FIXTURE_FILE, "utf8")); } catch (e) { /* none */ }
    ix = { npcs: f.npcs || [], places: f.places || [], quests: f.quests || [] };
    dx = { lines: f.dialogue || [] };
    source = FIXTURE_NOTE;
  } else if (kind === "dialogue") {
    if (!recent(DX, src)) DX = { src, at: Date.now(), ix: build(src, { dialogue: true }) };
    dx = DX.ix;
    source = `the load order's plugins (${dx.plugins.length}, read offline)`;
  } else {
    if (!recent(IX, src)) IX = { src, at: Date.now(), ix: build(src) };
    ix = IX.ix;
    source = `the load order's plugins (${ix.plugins.length}, read offline)`;
  }
  if (kind === "dialogue") return Object.assign({ source, warning }, dialogue(dx, Object.assign({}, a, { limit })));
  const f = kind === "npc" ? characters : kind === "place" ? places : kind === "quest" ? quests : null;
  if (!f) throw new Error(`kind '${kind}' is not npc, place, quest or dialogue`);
  return { source, warning, list: f(ix, a.query || "", limit) };
}

module.exports = { build, query, sourceOf, characters, places, quests, dialogue, layersOf, loadOrder, pluginFiles, readPlugin, parseStrings, lz4Frame, score, VERSION, actorOrigins };

// ---------------------------------------------------------------- command line (by hand)
//   node tools/lib/game-index.js build
//   node tools/lib/game-index.js query <npc|place|quest|dialogue> [text] [--npc id] [--quest id] [--first plugin] [--limit N]
// prints one line of JSON (the query's answer, or { error })
if (require.main === module) {
  const src = sourceOf(require("./config.js").load());
  const [cmd, kind, ...rest] = process.argv.slice(2);
  const arg = (k) => { const i = rest.indexOf("--" + k); return i >= 0 ? rest[i + 1] : undefined; };
  const text = rest.filter((x, i) => !x.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--"))).join(" ");
  const t0 = Date.now();
  try {
    if (cmd === "build") {
      if (!src) throw new Error("no load order: set mo2 and profile (or gameRoot) in local.config.json");
      const ix = src.snapshot ? src.snapshot.read("game-index.json") : build(src);
      console.log(JSON.stringify({ plugins: ix.plugins.length, npcs: ix.npcs.length, places: ix.places.length, quests: ix.quests.length, read: ix.read, ms: Date.now() - t0 }));
    } else if (cmd === "query") {
      console.log(JSON.stringify(query(src, kind, { query: text, npc: arg("npc"), quest: arg("quest"), first: arg("first"), limit: +arg("limit") || 30 })));
    } else {
      console.log("usage: node tools/lib/game-index.js build | query npc|place|quest|dialogue [text] [--npc id] [--quest id] [--first plugin] [--limit N]");
    }
  } catch (e) { console.log(JSON.stringify({ error: e.message, snapshot: !!(src && src.snapshot) })); process.exit(1); }
}
