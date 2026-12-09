// The Studio MCP tools: check, critic.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["check"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, guideText, lastCheck, CHECKLIST_SHORT, UserError, isObj, txt, mainOf, short, j, nextText, packDir, storyOf, line, sets, runCheck, groupIds, mine, withFix, P, STORY, TOOLS, tool } = ctx;

tool("check", "Check a pack (or one story) with the same checker the Studio and tools/check-scripts.js use. Each item has what is wrong and a fix. Run it before you finish; when it passes, would_play tests the story for given actors.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk"}. Leave out "story" to check the whole pack. Errors keep a story from playing; warnings are worth a look.',
  { pack: P, story: STORY }, ["pack"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk" };
    const S = await D.scenes();
    const dir = await packDir(a, ex), pack = await D.loadPack(dir);
    let its = runCheck(S, pack, pack.scripts).items;
    if (a.story) { const id = storyOf(pack, a, ex); its = mine(its, groupIds(pack.scripts, id)); }
    else its = its.concat(await ctx.quest.questItems(dir, pack));
    for (const [f, e] of Object.entries(pack.broken)) its.unshift({ level: "error", where: `${pack.rel}/${f}`, msg: "does not load: " + e + " (the game skips this file)", scriptId: "", beatId: "" });
    its = D.CheckCore().groupSceneAssets(its);
    const errors = its.filter((x) => x.level === "error").length;
    const ref = a.story ? `"pack": "${pack.rel}", "story": "${a.story}"` : `"pack": "${pack.rel}", "story": "<story>"`;
    const more = its.find((x) => /^(the sex is a single scene step|only one sex position|no build-up before the first sex step)/.test(x.msg));
    const next_step = errors ? "fix each item with its FIX, then check again"
      : (more ? `the night could have more (a hint; the user's request wins): ${withFix(more).fix}. Then ` : "") + `would_play {${ref}, "player_sex": "<M or F>", "actors": [{"name": "<partner>", "sex": "<M or F>"}]} with the people you have in mind` + (await D.hasQuests(dir) ? `; preview_quest {"pack": "${pack.rel}", "talk": [...]} for the quest starts` : "") + `. Last step: critic {${ref}, "request": "<what the user asked for, in their words>"} (the user decides what to change). Ideas for a last pass: guide {"topic": "checklist"}`;
    // a passing check: the checklist in short, in the reply (the whole one: guide {"topic": "checklist"})
    const before_you_finish = errors ? undefined : CHECKLIST_SHORT;
    // nothing written since this pack's last check: said, so a turn that built nothing doesn't pass for done
    let qm = null;
    try { qm = await D.loadQuests(dir); } catch (e) { /* the quest check says it */ }
    const fp = JSON.stringify([pack.scripts, qm, pack.meta?.requires]), same = lastCheck.get(pack.rel) === fp;
    lastCheck.set(pack.rel, fp);
    const since_last_check = same ? "no edits since the last check of this pack: anything the user asked for since then is not built yet. List each ask of their latest message and the call that builds it" : undefined;
    return { text: j({ ok: !errors, pack: pack.rel, since_last_check, errors, warnings: its.length - errors, scene_data: S.source, items: its.map(withFix), before_you_finish, next_step }, null, 1) };
  });

// ---------------------------------------------------------------- critic
const SCENE_FX = ["speed", "dress", "undress", "expression", "excitement", "climax", "equip", "unequip", "mute", "onClimax", "sequence", "noBack", "requires", "sets"];
/** a scene's description and roles (the scene_info reply), or null when it is not installed here */
async function sceneBits(id) {
  const t = TOOLS.find((x) => x.name === "scene_info");
  try { return JSON.parse((await t.handler({ scene: id })).text); } catch (e) { return null; }
}
/** one story as a reader sees it: every line in full, each beat's scene with its description and roles */
async function criticStory(pack, id, main) {
  const cc = D.CheckCore(), scripts = pack.scripts, s0 = scripts[id], s = cc.effective(scripts, s0) || {};
  const out = [`### Story '${id}': "${txt(s.title, main)}", for ${cc.pairingName(s.pairing)}${s.setup && s.setup.furniture ? ", furniture: " + (s.setup.furniture.type || "none") : ""}`];
  const cast = Object.entries(s.cast || {}).map(([r, c]) => r + (c && c.id ? "=" + c.id : ""));
  if (cast.length) out.push(`cast: ${cast.join(", ")}`);
  const versions = Object.keys(scripts).filter((k) => scripts[k] && scripts[k].versionOf === id);
  if (versions.length) out.push(`versions for other pairings (not shown here, read_story has them): ${versions.join(", ")}`);
  out.push(`start: ${s.start}`);
  for (const [bid, b] of Object.entries(s.beats || {})) {
    if (!isObj(b)) continue;
    const bits = b.scene ? await sceneBits(b.scene) : null;
    out.push("", `[${bid}] scene ${b.scene || "(stays as it is)"}${bits && bits.description ? ": " + bits.description : ""}`);
    if (bits && bits.roles) out.push(`  scene roles: ${[].concat(bits.roles).map((r) => (typeof r === "string" ? r : j(r))).join("; ")}`);
    const fx = SCENE_FX.filter((k) => b[k] != null).map((k) => `${k} ${j(b[k])}`);
    if (fx.length) out.push(`  effects: ${fx.join(", ")}`);
    for (const l of b.say || []) out.push(`  ${l && l.who}${l && l.emotion ? " (" + l.emotion + ")" : ""}${l && l.expression ? " [face " + l.expression + "]" : ""}${l && l.emotions ? " [portraits " + j(l.emotions) + "]" : ""}: ${txt(l && l.text, main)}`);
    if (b.prompt) out.push(`  prompt: ${txt(b.prompt, main)}`);
    if (Array.isArray(b.choices)) b.choices.forEach((c, i) => out.push(`  choice ${i}: "${txt(c && c.text, main)}" -> ${c && c.next}${c && c.sets ? " sets " + j(c.sets) : ""}${c && c.requires ? " requires " + j(c.requires) : ""}`));
    else if (b.next) out.push(`  -> ${nextText(b.next)}`);
    else if (b.end) out.push("  -> END" + (b.then && b.then.story ? `, then ${b.then.story}${b.then.furniture ? " on a " + b.then.furniture : ""}` : ""));
  }
  return out;
}

tool("critic", "The last step: a review brief for the finished story, to run when check and would_play are clean. It has the critic rules (also guide {\"topic\": \"critic\"}), the story as a reader sees it (every line in full, each scene's description and roles) and the checker's items. What the user asked for is in scope and judged like any other feature. Review it, preferably with a fresh agent, and tell the user what you found. The user decides: what they asked for overrides the critic.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk", "request": "a slow romantic evening with Lydia, two choices, a warm ending"}. Leave out "story" for every story of the pack (the first six). "request": what the user asked for, in their words (their latest messages too).',
  { pack: P, story: STORY, request: { type: "string", description: "what the user asked for, in their words, including follow-ups. The critic puts it first" } }, ["pack"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk", request: "a slow romantic evening with Lydia, two choices, a warm ending" };
    const S = await D.scenes();
    const dir = await packDir(a, ex), pack = await D.loadPack(dir), main = mainOf(pack);
    const ids = a.story ? [groupIds(pack.scripts, storyOf(pack, a, ex))[0]] : Object.keys(pack.scripts).filter((k) => !(pack.scripts[k] && typeof pack.scripts[k].versionOf === "string"));
    if (!ids.length) throw new UserError("the pack has no stories to review", "build one with new_story first", ex);
    const shown = ids.slice(0, 6), body = [];
    for (const id of shown) body.push(...await criticStory(pack, id, main), "");
    let its = runCheck(S, pack, pack.scripts).items;
    if (a.story) its = mine(its, groupIds(pack.scripts, shown[0]));
    const checker = its.length ? its.map(withFix).map((x) => `- ${x.level}: ${x.msg}${x.fix ? " (FIX: " + x.fix + ")" : ""}`) : ["- nothing: the checker passes with no warnings"];
    const request = a.request && String(a.request).trim() ? String(a.request).trim() : "(not given: ask the user what they asked for, or use the conversation, before you judge 'requests')";
    return { text: [`# Critic brief: ${pack.rel}${a.story ? "/" + shown[0] : ""}`, "", guideText("critic"), "", "## What the user asked for", request, "",
      "## The story", ...body, ids.length > shown.length ? `(${ids.length - shown.length} more stories: call critic with "story")` : "", "## What the checker says", ...checker].join("\n") };
  });

return {};
});
