#!/usr/bin/env node
/* Fills the git-ignored vendor/ostimvn-core/ with the files of OStim VN core (the ostimvn-core repo) that the Studio
   reads, taken from a core checkout at the commit or tag in core.ref (the repo root). The Studio reads core ONLY
   through that folder. The test runner (tools/run-tests.js), tools/prepare.js and the exe build (app/src-tauri/build.rs)
   run this; nothing in vendor/ is committed or edited by hand.
     spec/                         the contracts: schemas, api-version.json, places.json, api-fixtures/, fixtures/
     overlay/                      the overlay page (Play mode shows it; the Studio's checkers use js/clothes.js,
                                   actions.js, stand-ins.js, review-key.js; the desktop app embeds it as view/)
     overlay-dev/                  harness.html and scenarios.js (the app embeds them as view/dev/)
     packs/                        the built-in portrait packs (the mocks' read-only packs; the app embeds them)
     tests/packs/                  the dev test packs (osvdev-*): the Studio lists them and the app embeds osvdev-basic
     data/OStimVN.esp              core's plugin (tools/build-follow-plugin.js writes its follow/privacy records;
                                   tools/test-quests.js checks it)
     lib/pex-read.js               core's .pex reader (tools/lib/pex-read.js): served as /dev/studio/js/pex-read.js
     lib/pex-scrub.js              core's .pex scrubber (tools/pex-scrub.js): tools/release.ps1 checks the Jenassa .pex
     THIRD-PARTY-NOTICES.md        shipped with the Studio exe (tools/release.ps1)
     core-version.txt              core's VERSION at that commit
   The core checkout: --from <folder>, else env OSV_CORE_REPO, else "coreRepo" in local.config.json, else
   ../ostimvn-core next to this repo. CI checks out JognSkyrim43/ostimvn-core at core.ref and sets OSV_CORE_REPO.
   usage: node tools/sync-core.js [--from <core folder>]              copy core at core.ref (skipped when vendor/ has it)
          node tools/sync-core.js [--from <core folder>] --worktree   copy core's working tree instead (try out an
                                                                      unpublished core change; the next plain run
                                                                      goes back to core.ref) */
"use strict";
const fs = require("fs"), path = require("path");
const { spawnSync } = require("child_process");

const STUDIO = path.join(__dirname, "..");
const VENDOR = path.join(STUDIO, "vendor", "ostimvn-core");
const STAMP = path.join(VENDOR, ".core-ref");
const REF_FILE = path.join(STUDIO, "core.ref");
// what is copied, as { vendor path: core path }; a folder is copied whole
const PARTS = {
  "spec": "spec", "overlay": "overlay", "overlay-dev": "overlay-dev", "packs": "packs", "tests/packs": "tests/packs",
  "data/OStimVN.esp": "data/OStimVN.esp", "THIRD-PARTY-NOTICES.md": "THIRD-PARTY-NOTICES.md",
  "lib/pex-read.js": "tools/lib/pex-read.js", "lib/pex-scrub.js": "tools/pex-scrub.js",
};

/** the pinned core ref (a tag or a commit sha) */
function pinnedRef() {
  if (!fs.existsSync(REF_FILE)) throw new Error("no core.ref at the repo root");
  const ref = fs.readFileSync(REF_FILE, "utf8").trim();
  if (!/^[\w./-]+$/.test(ref)) throw new Error(`core.ref: not a tag or sha: '${ref}'`);
  return ref;
}

/** the core checkout to read */
function coreRepo(argv) {
  const at = argv.indexOf("--from");
  if (at >= 0) return path.resolve(argv[at + 1] || "");
  if (process.env.OSV_CORE_REPO) return path.resolve(STUDIO, process.env.OSV_CORE_REPO);
  const cfg = require("./lib/config.js").load();
  if (cfg.coreRepo) return path.resolve(STUDIO, cfg.coreRepo);
  return path.resolve(STUDIO, "..", "ostimvn-core");
}

function git(core, args, input) {
  const r = spawnSync("git", ["-C", core, ...args], { input, maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} in ${core}: ${(r.stderr || "").toString().trim() || r.error}`);
  return r.stdout;
}

/** { vendor path: bytes } from core's git objects at `sha` */
function fromCommit(core, sha) {
  const out = new Map(), byCore = new Map();
  const list = git(core, ["ls-tree", "-r", "-z", sha, "--", ...Object.values(PARTS), "VERSION"]).toString("utf8").split("\0").filter(Boolean);
  for (const line of list) {
    const [meta, file] = line.split("\t"), [mode, type, obj] = meta.split(" ");
    if (type === "blob" && mode !== "120000") byCore.set(file, obj);
  }
  // every blob in one git process: "<sha> blob <size>\n<bytes>\n" per object
  const objs = [...byCore.values()];
  const buf = git(core, ["cat-file", "--batch"], objs.join("\n") + "\n");
  const blobs = new Map();
  let at = 0;
  for (const obj of objs) {
    const nl = buf.indexOf(10, at), head = buf.slice(at, nl).toString().split(" "), size = +head[2];
    if (head[0] !== obj) throw new Error(`git cat-file: unexpected ${head.join(" ")}`);
    blobs.set(obj, buf.slice(nl + 1, nl + 1 + size));
    at = nl + 1 + size + 1;
  }
  for (const [to, from] of Object.entries(PARTS)) {
    const hits = [...byCore.keys()].filter((f) => f === from || f.startsWith(from + "/"));
    if (!hits.length) throw new Error(`core ${sha.slice(0, 12)} has no ${from}`);
    for (const f of hits) out.set(to + f.slice(from.length), blobs.get(byCore.get(f)));
  }
  if (!byCore.has("VERSION")) throw new Error(`core ${sha.slice(0, 12)} has no VERSION`);
  out.set("core-version.txt", Buffer.from(blobs.get(byCore.get("VERSION")).toString().trim() + "\n"));
  return out;
}

/** { vendor path: bytes } from core's working tree */
function fromWorktree(core) {
  const out = new Map();
  const add = (to, abs) => {
    if (!fs.existsSync(abs)) throw new Error(`${abs}: missing in core`);
    if (fs.statSync(abs).isDirectory()) { for (const e of fs.readdirSync(abs).sort()) add(to + "/" + e, path.join(abs, e)); }
    else out.set(to, fs.readFileSync(abs));
  };
  for (const [to, from] of Object.entries(PARTS)) add(to, path.join(core, from));
  out.set("core-version.txt", Buffer.from(fs.readFileSync(path.join(core, "VERSION"), "utf8").trim() + "\n"));
  return out;
}

function write(files, stamp) {
  fs.rmSync(VENDOR, { recursive: true, force: true });
  for (const [rel, bytes] of files) {
    const abs = path.join(VENDOR, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
  }
  fs.writeFileSync(STAMP, stamp + "\n");
}

/** makes vendor/ostimvn-core hold core at core.ref (or the working tree); returns a one-line report */
function sync(argv = []) {
  const ref = pinnedRef(), have = fs.existsSync(STAMP) ? fs.readFileSync(STAMP, "utf8").trim() : "";
  const core = coreRepo(argv);
  if (argv.includes("--worktree")) {
    const files = fromWorktree(core);
    write(files, "worktree");
    return `vendor/ostimvn-core: ${files.size} files from the working tree of ${core} (not core.ref ${ref})`;
  }
  // a full sha already in vendor/: nothing to do, and no core checkout needed
  if (/^[0-9a-f]{40}$/.test(ref) && have === ref) return `vendor/ostimvn-core holds core ${ref.slice(0, 12)} (core.ref)`;
  if (!fs.existsSync(path.join(core, ".git")) && !fs.existsSync(path.join(core, "HEAD"))) {
    throw new Error(`no ostimvn-core checkout at ${core}: clone https://github.com/JognSkyrim43/ostimvn-core and set ` +
      `"coreRepo" in local.config.json (or OSV_CORE_REPO), then run node tools/sync-core.js`);
  }
  let sha;
  try { sha = git(core, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"]).toString().trim(); }
  catch (e) { throw new Error(`${core} does not have core.ref ${ref}: run git -C "${core}" fetch --tags origin`); }
  if (have === sha) return `vendor/ostimvn-core holds core ${sha.slice(0, 12)} (core.ref ${ref})`;
  const files = fromCommit(core, sha);
  write(files, sha);
  return `wrote vendor/ostimvn-core: ${files.size} files, core ${files.get("core-version.txt").toString().trim()} at ${sha.slice(0, 12)} (core.ref ${ref})`;
}

module.exports = { VENDOR, sync };
if (require.main === module) {
  try { console.log(sync(process.argv.slice(2))); }
  catch (e) { console.log("ERROR " + e.message); process.exit(1); }
}
