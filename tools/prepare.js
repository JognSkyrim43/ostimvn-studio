#!/usr/bin/env node
/* Makes every generated file the Studio needs from its source (all git-ignored). The test runner runs it first, the exe
   build runs it from app/src-tauri/build.rs, and you run it before the browser Studio or the MCP server on a fresh clone:
     vendor/ostimvn-core/      core at core.ref (tools/sync-core.js; needs a core checkout, see that file)
     web/js/spec.js            the browser Studio's copy of core's spec data (tools/sync-spec.js)
     web/js/mcp/manifest.json  the MCP tool list the app's /mcp answers from (tools/studio-mcp/server.js)
     examples/<mod>/<plugin>, SEQ/   the example plugins built from quests.json (tools/build-examples.js)
   Each file is written only when its bytes change, so a cargo build does not rerun for nothing.
   usage: node tools/prepare.js [--from <core folder>] [--worktree]   (the options go to tools/sync-core.js) */
"use strict";
const fs = require("fs");

const writeIfChanged = (file, text) => {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return false;
  fs.writeFileSync(file, text);
  return true;
};

function main() {
  const argv = process.argv.slice(2);
  try { console.log(require("./sync-core.js").sync(argv)); }
  catch (e) { console.log("ERROR " + e.message); process.exit(1); }
  const Spec = require("./sync-spec.js");
  console.log(writeIfChanged(Spec.OUT, Spec.text()) ? "wrote web/js/spec.js" : "web/js/spec.js is current");
  const Server = require("./studio-mcp/server.js");
  console.log(writeIfChanged(Server.MANIFEST, Server.manifestText()) ? "wrote web/js/mcp/manifest.json" : "web/js/mcp/manifest.json is current");
  require("./build-examples.js").main();
}

if (require.main === module) main();
