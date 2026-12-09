// Packs outside the repo (open_pack): a story pack in any folder, read and written in place, so a one-off story in its
// own project needs no copy or junction under out/. The list is local.config.json "externalPacks" plus what open_pack
// registered (out/studio-external.json, git-ignored; OSV_EXTERNAL_PACKS names another file).
//
// Safety: never write into the MO2 instance or the game. A folder inside <mo2>/mods/<mod> is refused, except when the
// mod's name ends in "(Claude)" AND local.config.json "writableMods" names it: every other mod folder belongs to the
// Wabbajack list. Anything else in the instance (profiles, overwrite, downloads) and the game root are refused. The
// check runs when a pack is opened and again before every write (the config can change in between).
"use strict";
const fs = require("fs"), path = require("path");

const norm = (p) => path.resolve(p).replace(/[\\/]+$/, "");
const low = (p) => norm(p).toLowerCase();
/** a path with its symlinks and junctions resolved (the deepest folder that exists, then the rest as given) */
function real(p) {
  let cur = norm(p), rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(cur), ...rest); }
    catch (e) {
      const up = path.dirname(cur);
      if (up === cur) return norm(p);
      rest.unshift(path.basename(cur)); cur = up;
    }
  }
}
/** a is b or inside b (case-insensitive, Windows paths) */
const inside = (a, b) => { const x = low(a), y = low(b); return x === y || x.startsWith(y + path.sep); };

/**
 * Why a folder may not be written, or "" when it may.
 * cfg: { root (the repo), mo2, mods, gameRoot, writableMods: [names] }
 */
function refusal(dir, cfg) {
  const abs = real(dir);
  const mods = cfg.mods ? real(cfg.mods) : null;
  if (mods && inside(abs, mods)) {
    const rel = path.relative(mods, abs);
    const mod = rel.split(path.sep)[0];
    if (!mod) return `'${abs}' is the MO2 mods folder itself`;
    if (!/\(Claude\)$/.test(mod)) return `'${abs}' is inside the MO2 mod folder '${mod}', which belongs to the Wabbajack list: never written`;
    const allowed = (cfg.writableMods || []).some((m) => String(m).toLowerCase() === mod.toLowerCase());
    if (!allowed) return `'${abs}' is inside the MO2 mod folder '${mod}': add "${mod}" to local.config.json "writableMods" to let the Studio write there (or work on a copy outside the instance and install it with install_pack)`;
    return "";
  }
  if (cfg.mo2 && inside(abs, real(cfg.mo2))) return `'${abs}' is inside the MO2 instance (profiles, overwrite, downloads): never written`;
  if (cfg.gameRoot && inside(abs, real(cfg.gameRoot))) return `'${abs}' is inside the game folder: never written`;
  return "";
}

const listFile = (cfg) => process.env.OSV_EXTERNAL_PACKS || path.join(cfg.root, "out", "studio-external.json");
function readList(cfg) {
  try { const v = JSON.parse(fs.readFileSync(listFile(cfg), "utf8").replace(/^﻿/, "")); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch (e) { return []; }
}
function writeList(cfg, list) {
  const f = listFile(cfg);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(list, null, 1) + "\n");
}
const isPack = (d) => { try { return fs.statSync(path.join(d, "pack.json")).isFile(); } catch (e) { return false; } };

/** the registered pack folders that exist (config first, then open_pack's), absolute, without duplicates */
function packs(cfg) {
  const seen = new Set(), out = [];
  for (const p of (cfg.externalPacks || []).concat(readList(cfg))) {
    if (!p) continue;
    const d = norm(p);
    if (seen.has(d.toLowerCase()) || !isPack(d)) continue;
    seen.add(d.toLowerCase()); out.push(d);
  }
  return out;
}
/** the registered pack a folder is in (itself or a folder inside it), or null */
const packOf = (dir, cfg) => packs(cfg).find((p) => inside(real(dir), real(p))) || null;

/** the packs a path means: a pack folder, or a mod folder with OStimVN/scripts/<pack>/pack.json in it */
function packsAt(dir) {
  if (isPack(dir)) return [norm(dir)];
  const scripts = path.join(dir, "OStimVN", "scripts");
  let names = [];
  try { names = fs.readdirSync(scripts).sort(); } catch (e) { /* none */ }
  return names.map((n) => path.join(scripts, n)).filter(isPack);
}

/** register (or with close: forget) the packs at a path. -> { packs: [abs], made } ; throws Error(reason) */
function open(dir, cfg, opt) {
  opt = opt || {};
  if (!dir || !path.isAbsolute(dir)) throw new Error(`'${dir || ""}' is not an absolute folder path`);
  const abs = norm(dir);
  if (opt.close) {
    const before = readList(cfg), after = before.filter((p) => !inside(p, abs));
    writeList(cfg, after);
    return { packs: before.filter((p) => !after.includes(p)), made: false };
  }
  if (inside(real(abs), real(cfg.root))) throw new Error(`'${abs}' is inside this repo: use it as a pack path directly ("pack": "<repo-relative folder>")`);
  const why = refusal(abs, cfg);
  if (why) throw new Error(why);
  let found = packsAt(abs), made = false;
  if (!found.length) {
    if (!opt.create) throw new Error(`no pack at '${abs}' (no pack.json there, and no OStimVN/scripts/<pack>/pack.json under it)`);
    if (fs.existsSync(abs) && fs.readdirSync(abs).length) throw new Error(`'${abs}' exists and is not a pack (no pack.json): open an empty or new folder with "create"`);
    fs.mkdirSync(abs, { recursive: true });
    const meta = { id: path.basename(abs).toLowerCase().replace(/[^a-z0-9._-]+/g, "-"), name: String(opt.name || path.basename(abs)).slice(0, 120) };
    if (opt.author) meta.author = String(opt.author).slice(0, 120);
    meta.version = "1.0.0";
    fs.writeFileSync(path.join(abs, "pack.json"), JSON.stringify(meta, null, 2) + "\n");
    found = [abs]; made = true;
  }
  for (const p of found) { const w = refusal(p, cfg); if (w) throw new Error(w); }
  const list = readList(cfg);
  for (const p of found) if (!list.some((x) => low(x) === low(p))) list.push(p);
  writeList(cfg, list);
  return { packs: found, made };
}

module.exports = { refusal, packs, packOf, packsAt, open, inside, real };
