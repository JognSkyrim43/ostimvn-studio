#!/usr/bin/env node
// Install a story pack into the MO2 instance as a NEW mod folder "<pack name> (Claude)" (or --mod-name), with its
// quest plugin and SEQ file exported fresh, enabled under a separator at the top of modlist.txt and in
// plugins.txt / loadorder.txt. MO2 and the game must be closed (refused otherwise). First a snapshot of profiles/
// (without saves) and ModOrganizer.ini goes to <backups>/<yyyyMMdd-HHmm>-<pack>-install with an undo.ps1; last an entry
// goes to the changelog. Profile files keep their exact encoding, BOM and line endings; only the lines it changes
// change. Paths from local.config.json (mo2, profile, gameRoot, backups, changelog; OSV_CONFIG names another file).
//
//   node tools/install-pack.js --pack <folder or id> [--mod-name "X (Claude)"] [--replaces "Old (Claude)"]
//        [--remove-replaced] [--separator "One-off stories (Claude)"] [--why "..."] [--dry-run] [--json]
//   powershell -File tools\install-pack.ps1 -Pack ... (the same, PowerShell style)
// --replaces: an older "(Claude)" mod this one replaces: disabled in modlist.txt with its plugins in plugins.txt;
// with --remove-replaced its folder moves into the backup (undo.ps1 moves it back) and its lines go.
"use strict";
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_SEPARATOR = "One-off stories (Claude)";
// the processes that hold the profile files or the game's data: refused while one runs from the instance or the game
const HOLDERS = ["modorganizer.exe", "skyrimse.exe", "skyrimvr.exe", "skse64_loader.exe", "sksevr_loader.exe", "skyrimselauncher.exe"];

class Refused extends Error {}

// ---------------------------------------------------------------- text files, byte for byte

/** a text file as lines with their own endings: { bom, latin1, eol (the usual one), lines: [{ text, end }] } */
function readDoc(file) {
  const buf = fs.readFileSync(file);
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const body = bom ? buf.subarray(3) : buf;
  let text, latin1 = false;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(body); }
  catch (e) { text = body.toString("latin1"); latin1 = true; }   // not UTF-8: kept byte for byte
  const lines = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let m;
  while ((m = re.exec(text)) && !(m[0] === "" && m.index === text.length)) { lines.push({ text: m[1], end: m[2] }); if (!m[2]) break; }
  const crlf = lines.filter((l) => l.end === "\r\n").length, lf = lines.filter((l) => l.end === "\n").length;
  return { bom, latin1, eol: crlf >= lf && crlf ? "\r\n" : lf ? "\n" : "\r\n", lines };
}
function docText(doc) {
  const s = doc.lines.map((l) => l.text + l.end).join("");
  const body = doc.latin1 ? Buffer.from(s, "latin1") : Buffer.from(s, "utf8");
  return doc.bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]) : body;
}
/** insert lines at i with the file's usual ending (a last line without an ending keeps having none) */
function insert(doc, i, texts) {
  const add = texts.map((t) => ({ text: t, end: doc.eol }));
  if (i >= doc.lines.length && doc.lines.length && !doc.lines[doc.lines.length - 1].end) {
    doc.lines[doc.lines.length - 1].end = doc.eol;
    add[add.length - 1].end = "";
  }
  doc.lines.splice(i, 0, ...add);
}
function writeAtomic(file, bytes) {
  const tmp = file + ".install-tmp-" + process.pid;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------- the profile files

const eqName = (a, b) => a.toLowerCase() === b.toLowerCase();
const isSep = (t) => /^[+-].*_separator$/.test(t);

/** modlist.txt (highest priority first; a separator's mods are the lines above it, up to the previous separator):
    the new mod at the top of the separator's group, or a new separator at the top of the file */
function editModlist(doc, mod, separator, replaces, removeReplaced) {
  const did = [];
  doc.lines = doc.lines.filter((l) => !(/^[+-]/.test(l.text) && eqName(l.text.slice(1), mod)));
  if (replaces) {
    const i = doc.lines.findIndex((l) => /^[+-]/.test(l.text) && eqName(l.text.slice(1), replaces));
    if (i >= 0 && removeReplaced) { doc.lines.splice(i, 1); did.push(`modlist.txt: removed '${replaces}'`); }
    else if (i >= 0 && doc.lines[i].text[0] === "+") { doc.lines[i].text = "-" + doc.lines[i].text.slice(1); did.push(`modlist.txt: disabled '${replaces}'`); }
  }
  let head = 0;
  while (head < doc.lines.length && doc.lines[head].text.startsWith("#")) head++;
  const s = doc.lines.findIndex((l) => isSep(l.text) && eqName(l.text.slice(1), separator + "_separator"));
  if (s >= 0) {
    let top = s;
    while (top > head && !isSep(doc.lines[top - 1].text)) top--;
    insert(doc, top, ["+" + mod]);
    did.push(`modlist.txt: '+${mod}' at the top of the separator '${separator}'`);
  } else {
    insert(doc, head, ["+" + mod, "-" + separator + "_separator"]);
    did.push(`modlist.txt: '+${mod}' under a new separator '${separator}' at the top`);
  }
  return did;
}
/** plugins.txt: "*Plugin" enabled (in place, or added at the end); the replaced plugins disabled or removed */
function editPlugins(doc, plugin, replacedPlugins, removeReplaced) {
  const did = [];
  for (const p of replacedPlugins) {
    const i = doc.lines.findIndex((l) => eqName(l.text.replace(/^\*/, ""), p));
    if (i < 0) continue;
    if (removeReplaced) { doc.lines.splice(i, 1); did.push(`plugins.txt: removed ${p}`); }
    else if (doc.lines[i].text.startsWith("*")) { doc.lines[i].text = doc.lines[i].text.slice(1); did.push(`plugins.txt: disabled ${p}`); }
  }
  if (plugin) {
    const i = doc.lines.findIndex((l) => eqName(l.text.replace(/^\*/, ""), plugin));
    if (i >= 0) { if (!doc.lines[i].text.startsWith("*")) { doc.lines[i].text = "*" + plugin; did.push(`plugins.txt: enabled ${plugin}`); } }
    else { insert(doc, doc.lines.length, ["*" + plugin]); did.push(`plugins.txt: added *${plugin}`); }
  }
  return did;
}
/** loadorder.txt: the plugin at the end when missing; removed replaced plugins go */
function editLoadorder(doc, plugin, replacedPlugins, removeReplaced) {
  const did = [];
  if (removeReplaced) for (const p of replacedPlugins) {
    const i = doc.lines.findIndex((l) => eqName(l.text, p));
    if (i >= 0) { doc.lines.splice(i, 1); did.push(`loadorder.txt: removed ${p}`); }
  }
  if (plugin && !doc.lines.some((l) => eqName(l.text, plugin))) { insert(doc, doc.lines.length, [plugin]); did.push(`loadorder.txt: added ${plugin}`); }
  return did;
}

// ---------------------------------------------------------------- checks

const inside = (a, b) => { const x = path.resolve(a).toLowerCase(), y = path.resolve(b).toLowerCase().replace(/[\\/]+$/, ""); return x === y || x.startsWith(y + path.sep); };
/** the processes running from the instance or the game folder (a holder whose path can't be read counts too) */
function runningHolders(cfg) {
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress"], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0 || !r.stdout.trim()) throw new Refused("can't list the running processes (powershell Get-CimInstance failed), so it can't tell whether MO2 or the game runs: " + (r.stderr || "").trim());
  let list = JSON.parse(r.stdout);
  if (!Array.isArray(list)) list = [list];
  return list.filter((p) => {
    const exe = p.ExecutablePath, name = String(p.Name || "").toLowerCase();
    if (exe) return [cfg.mo2, cfg.gameRoot].some((d) => d && inside(exe, d));
    return HOLDERS.includes(name);
  }).map((p) => `${p.Name} (pid ${p.ProcessId}${p.ExecutablePath ? ", " + p.ExecutablePath : ""})`);
}

const stamp = (d) => d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");
const plugins = (dir) => { try { return fs.readdirSync(dir).filter((f) => /\.(esp|esm|esl)$/i.test(f) && fs.statSync(path.join(dir, f)).isFile()); } catch (e) { return []; } };
function copyDir(from, to, skip) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip && skip(e)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, skip); else fs.copyFileSync(a, b);
  }
}
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) { if (e.code !== "EXDEV") throw e; copyDir(from, to); fs.rmSync(from, { recursive: true, force: true }); }
}
const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

// ---------------------------------------------------------------- the install

/**
 * o: { pack, modName, replaces, removeReplaced, separator, why, dryRun }
 * -> { ok, dry_run, mod, plugin, backup, undo, did: [..], warnings: [..] } ; throws Refused
 */
function install(o) {
  const cfg = require("./lib/config.js").load();
  const D = require("./studio-mcp/data.js");
  const QC = require(path.join(ROOT, "web", "js", "quest-core.js"));
  const Esp = require(path.join(ROOT, "web", "js", "esp.js"));
  const did = [], warnings = [];
  for (const k of ["mo2", "profile", "mods", "backups", "changelog"]) if (!cfg[k]) throw new Refused(`local.config.json has no "${k}" (or its environment variable): install-pack needs mo2, profile, backups and changelog`);
  const prof = path.join(cfg.mo2, "profiles", cfg.profile);
  const files = { modlist: path.join(prof, "modlist.txt"), plugins: path.join(prof, "plugins.txt"), loadorder: path.join(prof, "loadorder.txt") };
  for (const f of Object.values(files)) if (!fs.existsSync(f)) throw new Refused(`no ${f}: check mo2 and profile in local.config.json`);

  // the pack
  const dir = o.pack && D.findPack(String(o.pack));
  if (!dir) throw new Refused(`no pack '${o.pack}' (a pack folder, an id list_packs shows, or a pack opened with open_pack)`);
  const pack = D.loadPack(dir);
  if (Object.keys(pack.broken).length) throw new Refused(`the pack has files that don't load: ${Object.keys(pack.broken).join(", ")}`);
  const modName = String(o.modName || `${pack.meta.name || pack.id} (Claude)`).trim();
  if (!/\(Claude\)$/.test(modName) || /[\\/:*?"<>|]/.test(modName)) throw new Refused(`'${modName}' is not a mod folder name ending in "(Claude)" (new content goes into new "(Claude)" mod folders only)`);
  const separator = String(o.separator || DEFAULT_SEPARATOR).trim();
  if (o.replaces && !/\(Claude\)$/.test(o.replaces)) throw new Refused(`--replaces '${o.replaces}': only an older "(Claude)" mod can be replaced (the list's own mods are never disabled or moved by this tool)`);
  if (o.replaces && eqName(o.replaces, modName)) throw new Refused("--replaces names the new mod itself (reinstalling the same name already moves the old folder into the backup)");
  const modDir = path.join(cfg.mods, modName);
  const oldDir = o.replaces ? path.join(cfg.mods, o.replaces) : null;
  const modlist0 = readDoc(files.modlist);
  if (o.replaces && !fs.existsSync(oldDir) && !modlist0.lines.some((l) => /^[+-]/.test(l.text) && eqName(l.text.slice(1), o.replaces)))
    throw new Refused(`--replaces '${o.replaces}': no such mod in ${cfg.mods} or in modlist.txt (check the name)`);
  const replacedPlugins = oldDir ? plugins(oldDir) : [];

  // the plugin, exported now (refused while the quests have check errors)
  let build = null;
  const quests = D.loadQuests(dir);
  if (quests) {
    const c = QC.check(quests, { scripts: pack.scripts });
    if (c.errors) throw new Refused("the quests have check errors, so nothing was installed:\n" + c.items.filter((i) => i.level === "error").map((i) => `- ${i.where}: ${i.msg}`).join("\n"));
    build = Esp.build(quests, Esp.packOptions(pack.meta));
    const bad = Esp.lint(Esp.parse(build.bytes), { light: true }).filter((l) => l.level === "error");
    if (bad.length) throw new Refused("the plugin writer made a file that fails its own checks: " + bad.map((l) => l.msg).join("; "));
    if (replacedPlugins.some((p) => eqName(p, build.plugin)) && !o.removeReplaced) warnings.push(`the replaced mod has a plugin with the same name (${build.plugin}): it is disabled in plugins.txt only by name, so the new one is enabled again`);
  }
  const plugin = build ? build.plugin : null;

  // the edits, made in memory first
  const docs = { modlist: modlist0, plugins: readDoc(files.plugins), loadorder: readDoc(files.loadorder) };
  const edits = [];
  edits.push(...editModlist(docs.modlist, modName, separator, o.replaces, o.removeReplaced));
  const samePlugin = plugin && replacedPlugins.some((p) => eqName(p, plugin));
  const offPlugins = samePlugin ? replacedPlugins.filter((p) => !eqName(p, plugin)) : replacedPlugins;
  edits.push(...editPlugins(docs.plugins, plugin, offPlugins, o.removeReplaced));
  edits.push(...editLoadorder(docs.loadorder, plugin, offPlugins, o.removeReplaced));
  const sepDir = path.join(cfg.mods, separator + "_separator");
  const plan = [`new mod folder ${modDir}: the pack in OStimVN/scripts/${path.basename(dir)}` + (plugin ? `, ${plugin} and SEQ/${plugin.replace(/\.[^.]+$/, ".seq")}` : " (no quests: no plugin)"),
    ...(fs.existsSync(modDir) ? [`the existing folder '${modName}' moves into the backup first`] : []),
    ...(fs.existsSync(sepDir) ? [] : [`new separator folder ${sepDir}`]),
    ...(o.replaces && o.removeReplaced && fs.existsSync(oldDir) ? [`the replaced folder '${o.replaces}' moves into the backup`] : []),
    ...edits];

  // MO2 and the game closed
  const running = runningHolders(cfg);
  const closeFirst = "MO2 or the game is running from this instance: close it first";
  if (o.dryRun) return { ok: true, dry_run: true, mod: modName, plugin, plan, warnings: running.length ? warnings.concat([`${closeFirst} (${running.join("; ")}): the real install is refused until then`]) : warnings };
  if (running.length) throw new Refused(closeFirst + " (nothing was changed):\n" + running.map((r) => "- " + r).join("\n"));

  // 1. the snapshot and its undo
  let bk = path.join(cfg.backups, `${stamp(new Date())}-${pack.id}-install`);
  for (let n = 2; fs.existsSync(bk); n++) bk = path.join(cfg.backups, `${stamp(new Date())}-${pack.id}-install-${n}`);
  copyDir(path.join(cfg.mo2, "profiles"), path.join(bk, "profiles"), (e) => e.isDirectory() && e.name.toLowerCase() === "saves");
  const ini = path.join(cfg.mo2, "ModOrganizer.ini");
  if (fs.existsSync(ini)) fs.copyFileSync(ini, path.join(bk, "ModOrganizer.ini"));
  const moved = [];   // [from (in mods), to (in the backup)]
  if (fs.existsSync(modDir)) moved.push([modDir, path.join(bk, "mods-moved", modName)]);
  if (o.replaces && o.removeReplaced && fs.existsSync(oldDir)) moved.push([oldDir, path.join(bk, "mods-moved", o.replaces)]);
  const madeSep = !fs.existsSync(sepDir);
  const undo = path.join(bk, "undo.ps1");
  fs.writeFileSync(undo, "﻿" + [
    `# Undo of the install of '${modName}' (tools/install-pack.js). Close MO2 and the game first.`,
    "$ErrorActionPreference = 'Stop'",
    `$mo2 = ${psq(path.resolve(cfg.mo2))}; $game = ${psq(cfg.gameRoot ? path.resolve(cfg.gameRoot) : "")}; $mods = ${psq(path.resolve(cfg.mods))}; $bk = ${psq(bk)}`,
    "# MO2 or the game running from this instance (by path, like the install)",
    "$held = @(Get-CimInstance Win32_Process | Where-Object { $p = $_.ExecutablePath; $p -and ($p.ToLower().StartsWith($mo2.ToLower() + '\\') -or ($game -and $p.ToLower().StartsWith($game.ToLower() + '\\'))) })",
    "if ($held.Count) { throw ('close MO2 and the game first: ' + (($held | ForEach-Object { $_.Name }) -join ', ')) }",
    "# the profiles (saves were not snapshotted and stay as they are) and ModOrganizer.ini",
    "Copy-Item -Path (Join-Path $bk 'profiles\\*') -Destination (Join-Path $mo2 'profiles') -Recurse -Force",
    "if (Test-Path -LiteralPath (Join-Path $bk 'ModOrganizer.ini')) { Copy-Item -LiteralPath (Join-Path $bk 'ModOrganizer.ini') -Destination (Join-Path $mo2 'ModOrganizer.ini') -Force }",
    "# the new mod folder (a (Claude) folder only)",
    `$new = Join-Path $mods ${psq(modName)}`,
    "if ($new -notmatch '\\(Claude\\)$') { throw \"refusing to delete $new\" }",
    "if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }",
    ...(madeSep ? [`$sep = Join-Path $mods ${psq(separator + "_separator")}`, "if (Test-Path -LiteralPath $sep) { Remove-Item -LiteralPath $sep -Recurse -Force }"] : []),
    "# folders the install moved into the backup go back",
    ...moved.map(([from, to]) => `if (Test-Path -LiteralPath ${psq(to)}) { Move-Item -LiteralPath ${psq(to)} -Destination ${psq(from)} }`),
    `Write-Host ${psq(`Undone: '${modName}' removed, the profiles and ModOrganizer.ini restored from ${bk}.`)}`,
    ""].join("\r\n"));
  did.push(`snapshot of profiles/ (without saves) and ModOrganizer.ini: ${bk}`);

  // 2. the mod folder
  for (const [from, to] of moved) { move(from, to); did.push(`moved '${path.basename(from)}' into the backup`); }
  if (build) {
    // the form ids the export gave go back to the source, so a later export keeps them (saves stay valid)
    const before = JSON.stringify(quests), after = JSON.stringify(build.model);
    if (before !== after) {
      if (D.writable(dir)) { D.saveQuests(dir, build.model); did.push("saved the plugin's form ids to the source quests.json"); }
      else warnings.push("the source pack is read-only here, so its quests.json keeps no form ids: export_esp it before the next install, or saves may lose the quest");
    }
  }
  copyDir(dir, path.join(modDir, "OStimVN", "scripts", path.basename(dir)), (e) => e.name.startsWith(".") || /\.tmp-\d+$/.test(e.name));
  if (build) {
    fs.writeFileSync(path.join(modDir, "OStimVN", "scripts", path.basename(dir), "quests.json"), D.pretty(build.model) + "\n");
    fs.writeFileSync(path.join(modDir, build.plugin), build.bytes);
    if (build.seq.length) { fs.mkdirSync(path.join(modDir, "SEQ"), { recursive: true }); fs.writeFileSync(path.join(modDir, "SEQ", build.plugin.replace(/\.[^.]+$/, ".seq")), build.seq); }
  }
  fs.writeFileSync(path.join(modDir, "meta.ini"), ["[General]", "gameName=SkyrimSE", "modid=0", `version=${pack.meta.version || ""}`, "installationFile=",
    `comments=OStim VN story pack '${pack.id}', installed by tools/install-pack.js`, ""].join("\r\n"));
  did.push(`made ${modDir}` + (plugin ? ` with ${plugin}` : ""));
  if (madeSep) {
    fs.mkdirSync(sepDir, { recursive: true });
    fs.writeFileSync(path.join(sepDir, "meta.ini"), ["[General]", "modid=0", "version=", 'category="-1,"', "gameName=SkyrimSE", `comments=${separator} separator`, "", "[installedFiles]", "size=0", ""].join("\r\n"));
    did.push(`made the separator folder ${separator}_separator`);
  }

  // 3. the profile files, then the changelog
  for (const k of ["modlist", "plugins", "loadorder"]) writeAtomic(files[k], docText(docs[k]));
  did.push(...edits);
  const why = o.why ? String(o.why).trim() : "a story pack to play";
  const now = new Date(), when = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const entry = [`## ${when} — Installed ${modName} (tools/install-pack.js)`,
    `- What: new mod folder \`${modName}\` (OStim VN pack \`${pack.id}\`${plugin ? `, light plugin ${plugin} + SEQ` : ""}) from ${dir.split(path.sep).join("/")}, enabled under the separator "${separator}" at the top of profile ${cfg.profile}${plugin ? `; ${plugin} in plugins.txt/loadorder.txt` : ""}.` +
      (o.replaces ? ` Replaces \`${o.replaces}\`${o.removeReplaced ? " (folder moved into the backup, its lines removed)" : " (disabled, with its plugins)"}.` : ""),
    `- Why: ${why}`,
    `- Undo (MO2 and the game closed): powershell -ExecutionPolicy Bypass -File "${undo}"`];
  if (fs.existsSync(cfg.changelog)) {
    const log = readDoc(cfg.changelog);
    if (log.lines.length && log.lines[log.lines.length - 1].text !== "") insert(log, log.lines.length, [""]);
    insert(log, log.lines.length, entry.concat([""]));
    writeAtomic(cfg.changelog, docText(log));
  } else fs.writeFileSync(cfg.changelog, entry.join("\r\n") + "\r\n");
  did.push(`changelog: ${cfg.changelog}`);
  return { ok: true, mod: modName, plugin, backup: bk, undo, did, warnings };
}

module.exports = { install, readDoc, docText, editModlist, editPlugins, editLoadorder, Refused };

if (require.main === module) {
  const argv = process.argv.slice(2), o = {};
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const val = () => { if (i + 1 >= argv.length) { console.error(`${k} needs a value`); process.exit(2); } return argv[++i]; };
    if (k === "--pack") o.pack = val();
    else if (k === "--mod-name") o.modName = val();
    else if (k === "--replaces") o.replaces = val();
    else if (k === "--remove-replaced") o.removeReplaced = true;
    else if (k === "--separator") o.separator = val();
    else if (k === "--why") o.why = val();
    else if (k === "--dry-run") o.dryRun = true;
    else if (k === "--json") json = true;
    else { console.error(`unknown argument ${k}\nusage: node tools/install-pack.js --pack <folder or id> [--mod-name "X (Claude)"] [--replaces "Old (Claude)"] [--remove-replaced] [--separator "..."] [--why "..."] [--dry-run] [--json]`); process.exit(2); }
  }
  try {
    const r = install(o);
    if (json) console.log(JSON.stringify(r, null, 1));
    else {
      console.log(r.dry_run ? `DRY RUN: would install '${r.mod}'` : `INSTALLED '${r.mod}'`);
      for (const l of r.dry_run ? r.plan : r.did) console.log("  " + l);
      for (const w of r.warnings) console.log("  warning: " + w);
      if (!r.dry_run) console.log(`undo: powershell -ExecutionPolicy Bypass -File "${r.undo}"`);
    }
  } catch (e) {
    if (json) console.log(JSON.stringify({ ok: false, refused: e.message }, null, 1));
    else console.error((e instanceof Refused ? "REFUSED: " : "FAILED: ") + e.message + (e instanceof Refused ? "" : "\n" + e.stack));
    process.exit(1);
  }
}
