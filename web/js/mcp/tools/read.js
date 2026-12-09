// The Studio MCP tools: guide, list_packs, read_story.
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["read"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, guideText, TOPICS, txt, mainOf, j, packDir, storyOf, runCheck, groupIds, mine, withFix, outline, P, STORY, tool } = ctx;

tool("guide", "The writing guide. Read it first. It has the workflow (plan, find scenes, build beats, choices, extras, check, fix), every feature with an example call (scene search, descriptions, natural scene order, furniture and chains, clothes, choices, emotions, versions, creatures, quests, extending another mod), a checklist to go over before you finish, the format rules, a worked session and a finished story.\n" +
  'Example: {"topic": "all"}. Topics: "all" (default), "workflow", "features", "quests", "checklist", "critic", "rules", "session", "example".',
  { topic: { type: "string", enum: TOPICS, description: '"all" (default) or one part: "workflow", "features", "quests", "checklist", "critic", "rules", "session", "example"' } }, [],
  async (a) => ({ text: guideText(a.topic || "all") }));

tool("list_packs", "List the story packs and the stories in each (id, title, who it is for, versions, file).\n" +
  'Example: {} (all packs) or {"pack": "out/studio/my-stories"}.',
  { pack: P }, [],
  async (a) => {
    const cc = D.CheckCore();
    const dirs = a.pack ? [await packDir(a, { pack: "out/studio/my-stories" })] : await D.listPacks();
    const out = [];
    for (const d of dirs) {
      const p = await D.loadPack(d);
      const stories = Object.entries(cc.groups(p.scripts)).map(([id, ids]) => {
        const s = p.scripts[id];
        return { id, title: txt(s.title, mainOf(p)), for: cc.pairingName(s.pairing), trigger: s.trigger == null ? "manual" : s.trigger, file: p.owner[id], versions: ids.slice(1).map((v) => ({ id: v, for: cc.pairingName(cc.effective(p.scripts, p.scripts[v]).pairing) })) };
      });
      out.push(Object.assign({ pack: p.rel, id: p.id, name: p.meta.name || p.id, language: mainOf(p), translations: D.TranslateCore().languages(p.scripts, mainOf(p)), writable: await D.writable(d), stories }, Object.keys(p.broken).length ? { broken_files: p.broken } : {}));
    }
    return { text: j(out, null, 1) };
  });

tool("read_story", "Read one story: the main script, each version for other pairings (with the fields it inherits from the main script listed under \"inherited\"), an outline, and its check result.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-evening-walk"}. "format": "text" gives the script-text form (docs/script-text.md).',
  { pack: P, story: STORY, format: { type: "string", enum: ["json", "text"] } }, ["pack", "story"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-evening-walk" };
    const S = await D.scenes(), cc = D.CheckCore();
    const pack = await D.loadPack(await packDir(a, ex)), id = storyOf(pack, a, ex);
    const ids = groupIds(pack.scripts, id);
    if (a.format === "text") return { text: D.ScriptText().toText(pack.scripts, { main: mainOf(pack), ids }) };
    const main = pack.scripts[ids[0]];
    const versions = ids.slice(1).map((v) => {
      const s = pack.scripts[v], inherited = {};
      for (const k of cc.INHERITED) if (s[k] === undefined && main[k] !== undefined) inherited[k] = main[k];
      return { id: v, for: cc.pairingName(cc.effective(pack.scripts, s).pairing), script: s, inherited, outline: outline(pack.scripts, v) };
    });
    const its = mine(runCheck(S, pack, pack.scripts).items, ids);
    return { text: j({ pack: pack.rel, file: pack.owner[ids[0]], story: ids[0], for: cc.pairingName(main.pairing), script: main, outline: outline(pack.scripts, ids[0]), versions,
      check: { errors: its.filter((x) => x.level === "error").length, warnings: its.filter((x) => x.level === "warn").length, items: its.map(withFix) } }, null, 1) };
  });

return {};
});
