// The OStim VN Studio MCP tools over files on disk: the shared tool code (view/dev/studio/js/mcp/tools.js, the same
// code the Studio page runs for the app's live MCP) with this folder's Node host (data.js).
"use strict";
const path = require("path");
const D = require("./data.js");
const MCP = path.join(D.ROOT, "web", "js", "mcp");
const { guideText, setStyle } = require(path.join(MCP, "guide.js"));
// the user's own style notes (git-ignored, web/data/local/style.md): appended to the guide when there are any
try { setStyle(require("fs").readFileSync(path.join(__dirname, "..", "..", "web", "data", "local", "style.md"), "utf8")); } catch (e) { /* none on this PC */ }
const installQuestTools = require(path.join(MCP, "quest-tools.js"));

module.exports = require(path.join(MCP, "tools.js"))(D, { guideText, installQuestTools, ReviewKey: require("../../vendor/ostimvn-core/overlay/js/review-key.js") });
module.exports.guideText = guideText;
// the Node host's own tools (outside packs, the console setup, installs): not in the Studio page's MCP
module.exports.NODE_ONLY = require("./node-tools.js")(D, module.exports.TOOLS);
