#!/usr/bin/env node
"use strict";
const fs = require("fs"), path = require("path");
const { createHash } = require("crypto");
const { execFileSync } = require("child_process");
const config = require("./lib/config.js");
const GI = require("./lib/game-index.js");
const { FORMAT, VERSION, fileNames, open } = require("./lib/snapshot.js");

function loadOrder(cfg, data, src) {
  const { order, where } = GI.pluginFiles(src);
  const plugins = order.map((key) => {
    const file = where.get(key);
    const stat = fs.statSync(file);
    return { name: path.basename(file), mod: path.basename(path.dirname(file)), size: stat.size, mtime: Math.floor(stat.mtimeMs) };
  });

  const folders = data.sceneFolders();
  if (data.SCENES_DIR && !folders.some(([, d]) => path.relative(d, data.SCENES_DIR) === ""))
    folders.push(["Base OStim folder", data.SCENES_DIR]);
  const sceneMods = folders.map(([name, dir]) => {
    const files = [];
    data.walkJson(dir, (file) => files.push(path.relative(dir, file)));
    const hash = createHash("sha256");
    for (const rel of files.sort()) {
      hash.update(rel.split(path.sep).join("/") + "\0");
      hash.update(fs.readFileSync(path.join(dir, rel))).update("\0");
    }
    return { name, files: files.length, sha256: hash.digest("hex") };
  });
  const index = path.join(data.ANIM_DIR, "index.json");
  if (fs.existsSync(index)) sceneMods.push({
    name: "Animation preview index", files: 1, sha256: createHash("sha256").update(fs.readFileSync(index)).digest("hex"),
  });
  return { profile: cfg.profile || (src.modlist ? path.basename(path.dirname(src.modlist)) : "Data"),
    mods: data.enabledMods(), plugins, sceneMods };
}

function changes(previous, current) {
  const key = (item) => item.name.toLowerCase();
  const before = new Map(previous.map((item) => [key(item), item]));
  const after = new Map(current.map((item) => [key(item), item]));
  const sharedOrder = (list, other) => list.map(key).filter((name) => other.has(name));
  return {
    added: current.filter((item) => !before.has(key(item))).map((item) => item.name),
    removed: previous.filter((item) => !after.has(key(item))).map((item) => item.name),
    changed: current.filter((item) => before.has(key(item)) && JSON.stringify(before.get(key(item))) !== JSON.stringify(item)).map((item) => item.name),
    reordered: JSON.stringify(sharedOrder(previous, after)) !== JSON.stringify(sharedOrder(current, before)),
  };
}

function status(dir, current) {
  const old = open(dir).validate();
  const plugins = changes(old.plugins, current.plugins);
  const sceneMods = changes(old.sceneMods, current.sceneMods);
  const profileChanged = old.profile !== current.profile;
  const modsChanged = JSON.stringify(old.mods) !== JSON.stringify(current.mods);
  const stale = profileChanged || modsChanged || [plugins, sceneMods].some((c) => c.added.length || c.removed.length || c.changed.length || c.reordered);
  return { status: stale ? "stale: re-export" : "current", plugins, sceneMods, profileChanged, modsChanged };
}

function createZip(dir, archive) {
  execFileSync(process.platform === "win32" ? "python" : "python3", ["-m", "zipfile", "-c", archive, ...fileNames, "manifest.json"], { cwd: dir });
}

async function exportSnapshot(dir, current, src, data) {
  const created = new Date().toISOString();
  const profile = current.profile.replace(/[^A-Za-z0-9._-]/g, "-");
  const stamp = created.slice(0, 16).replace(/[:-]/g, "").replace("T", "-");
  const out = path.resolve(dir || path.join(config.ROOT, "out", "snapshot", `${profile}-${stamp}`));
  const relative = path.relative(config.ROOT, out).split(path.sep).join("/");
  if (!path.isAbsolute(relative) && !relative.startsWith("../") && !relative.startsWith("out/"))
    throw new Error("Keep snapshots under out/ or outside this checkout.");
  const zip = out + ".zip";
  if (fs.existsSync(zip)) throw new Error(`${zip} already exists; choose another --out folder`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(out), ".snapshot-"));
  try {
    const archive = path.join(temp, "snapshot.zip");
    if (fs.existsSync(out)) {
      // An interruption after publishing the folder can be retried without replacing its data.
      const existing = open(out).validate();
      const bytes = [...fileNames, "manifest.json"].reduce((sum, name) => sum + fs.statSync(path.join(out, name)).size, 0);
      createZip(out, archive);
      fs.renameSync(archive, zip);
      return { out, zip, bytes, zipBytes: fs.statSync(zip).size, plugins: existing.plugins.length, mods: existing.mods.length, counts: existing.counts };
    }
    const staging = path.join(temp, "files");
    fs.mkdirSync(staging);
    const counts = {};
    let bytes = 0;
    function write(name, value, count) {
      const json = JSON.stringify(name === "manifest.json" ? value : { format: FORMAT, data: value });
      fs.writeFileSync(path.join(staging, name), json);
      bytes += Buffer.byteLength(json);
      if (count !== undefined) counts[name] = count;
    }
    const scenes = await data.scenes({ server: false });
    // The hosts apply descriptions and other derived fields from ostimnet.json on load.
    const records = scenes.list.map(({ _hay, intent, positions, desc, descFrom, ...scene }) => scene);
    write("scenes.json", { list: records, base: [...scenes.base] }, records.length);
    const ostimnet = data.installedOStimNet();
    write("ostimnet.json", ostimnet, { descriptions: Object.keys(ostimnet?.descriptions || {}).length, metadata: Object.keys(ostimnet?.meta || {}).length });
    const types = data.actorTypes();
    write("actor-types.json", types, Object.keys(types).length);
    const live = { ...src, cacheDir: null };
    const index = GI.build(live);
    write("game-index.json", index, { npcs: index.npcs.length, places: index.places.length, quests: index.quests.length });
    const list = index.npcs.filter((npc) => npc.name);
    write("characters.json", { list }, list.length);
    const dialogue = GI.build(live, { dialogue: true });
    write("game-dialogue.json", dialogue, dialogue.lines.length);
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: config.ROOT, encoding: "utf8" }).trim();
    write("manifest.json", { format: FORMAT, version: VERSION, created, commit, ...current, counts });
    createZip(staging, archive);
    const zipBytes = fs.statSync(archive).size;
    // Only publish complete files, with the snapshot folder moved into place in one operation.
    fs.renameSync(staging, out);
    fs.renameSync(archive, zip);
    return { out, zip, bytes, zipBytes, plugins: current.plugins.length, mods: current.mods.length, counts };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

async function main() {
  const [command, flag, dir, extra] = process.argv.slice(2);
  if (!(command === "export" && (!flag || (flag === "--out" && dir && !extra))) &&
      !(command === "status" && flag && !dir))
    throw new Error("usage: node tools/snapshot.js export [--out <dir>] | status <dir>");
  const cfg = config.load();
  const src = GI.sourceOf(cfg, { live: true });
  if (!src) throw new Error("A live load order is required. Set mo2 and profile (or gameRoot) in local.config.json.");
  const data = require("./studio-mcp/data.js");
  const current = loadOrder(cfg, data, src);
  const result = command === "status" ? status(path.resolve(flag), current) : await exportSnapshot(dir, current, src, data);
  console.log(JSON.stringify(result, null, 2));
  if (result.status === "stale: re-export") process.exitCode = 1;
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
