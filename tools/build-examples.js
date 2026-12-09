#!/usr/bin/env node
/* Builds the example mods' plugins from their source: for every examples/<mod>/OStimVN/scripts/<pack>/quests.json, the
   plugin it names (examples/<mod>/<plugin>) and its SEQ file (examples/<mod>/SEQ/<plugin>.seq), as the Studio's
   export does (web/js/esp.js). These files are git-ignored: the test runner, tools/prepare.js and the exe build make
   them. The Jenassa example's plugin is hand-made (no quests.json) and stays in git.
   It also puts core's placeholder portrait (vendor/ostimvn-core/packs/ostimvn-placeholders/lydia/default.png) in as
   the custom-follower example's ingrid/default.png (git-ignored), so the example folder is a complete mod.
   usage: node tools/build-examples.js   (writes only files whose bytes changed) */
"use strict";
const fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..");
const EXAMPLES = path.join(ROOT, "examples");
const PLACEHOLDER = path.join(ROOT, "vendor", "ostimvn-core", "packs", "ostimvn-placeholders", "lydia", "default.png");
const INGRID = path.join(EXAMPLES, "custom-follower", "OStimVN", "portraits", "custom-follower", "ingrid", "default.png");

/** the quest packs of the examples: [{ mod, pack, dir, quests }] */
function questPacks() {
  const out = [];
  for (const mod of fs.readdirSync(EXAMPLES).sort()) {
    const sd = path.join(EXAMPLES, mod, "OStimVN", "scripts");
    if (!fs.existsSync(sd)) continue;
    for (const pack of fs.readdirSync(sd).sort()) {
      const qf = path.join(sd, pack, "quests.json");
      if (fs.existsSync(qf)) out.push({ mod, pack, dir: path.join(sd, pack), quests: JSON.parse(fs.readFileSync(qf, "utf8")) });
    }
  }
  return out;
}

/** one example pack's build: { plugin, esp, seq, espFile, seqFile, model } */
function build(p) {
  const Esp = require("../web/js/esp.js");
  const meta = JSON.parse(fs.readFileSync(path.join(p.dir, "pack.json"), "utf8"));
  const b = Esp.build(p.quests, Esp.packOptions(meta));
  const plugin = p.quests.plugin;
  return {
    plugin, esp: Buffer.from(b.bytes), seq: Buffer.from(b.seq), model: b.model,
    espFile: path.join(EXAMPLES, p.mod, plugin),
    seqFile: path.join(EXAMPLES, p.mod, "SEQ", plugin.replace(/\.[^.]+$/, ".seq")),
  };
}

const writeIfChanged = (file, bytes) => {
  if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return true;
};

function main() {
  let wrote = 0, n = 0;
  for (const p of questPacks()) {
    const b = build(p);
    n++;
    wrote += writeIfChanged(b.espFile, b.esp);
    if (b.seq.length) wrote += writeIfChanged(b.seqFile, b.seq);
  }
  if (fs.existsSync(PLACEHOLDER)) wrote += writeIfChanged(INGRID, fs.readFileSync(PLACEHOLDER));
  else console.log("note: no vendor/ostimvn-core yet (node tools/sync-core.js): the Ingrid example has no portrait");
  console.log(`examples: ${n} plugins built from quests.json (${wrote} files written)`);
}

module.exports = { questPacks, build, main };
if (require.main === module) main();
