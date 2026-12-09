// "<plugin>|<6 hex>" -> the form id the console takes ("0001348C", "FE00A800"), from the profile's load order
// (tools/lib/game-index.js: plugins.txt in loadorder.txt's order after the official masters) and each plugin's TES4 flags
// (light: the ESL flag 0x200 or a .esl file). Without a load order only the official masters resolve (00-04).
"use strict";
const fs = require("fs");
const GI = require("./game-index.js");

const OFFICIAL = ["skyrim.esm", "update.esm", "dawnguard.esm", "hearthfires.esm", "dragonborn.esm"];
function isLight(name, file) {
  if (/\.esl$/i.test(name)) return true;
  let fd;
  try { fd = fs.openSync(file, "r"); const b = Buffer.alloc(12); fs.readSync(fd, b, 0, 12, 0); return b.toString("latin1", 0, 4) === "TES4" && !!(b.readUInt32LE(8) & 0x200); }
  catch (e) { return false; }
  finally { if (fd != null) fs.closeSync(fd); }
}

/** a resolver for one load order: src as game-index's sourceOf (null: the official masters only) */
function resolver(src) {
  const idx = new Map();
  if (src && !src.snapshot) {
    const { order, where } = GI.pluginFiles(src);
    let full = 0, light = 0;
    for (const p of order) idx.set(p, isLight(p, where.get(p)) ? { light: true, i: light++ } : { light: false, i: full++ });
  } else OFFICIAL.forEach((p, i) => idx.set(p, { light: false, i }));
  return (id) => {
    const m = /^(.+\.(?:esm|esp|esl))\|([0-9A-Fa-f]{1,8})$/i.exec(String(id || "").trim());
    if (!m) return null;
    const at = idx.get(m[1].toLowerCase());
    if (!at) return null;
    const local = parseInt(m[2], 16);
    if (at.light) return ("FE" + at.i.toString(16).padStart(3, "0") + (local & 0xfff).toString(16).padStart(3, "0")).toUpperCase();
    return (at.i.toString(16).padStart(2, "0") + (local & 0xffffff).toString(16).padStart(6, "0")).toUpperCase();
  };
}

module.exports = { resolver };
