// The Studio MCP tools only the Node host has (files outside the repo, the game's console, the MO2 instance): added to
// the shared tools in tools.js. The app's live MCP (the Studio page) has no such host, so server.js leaves them out of
// its manifest.
"use strict";
const path = require("path");

module.exports = function nodeTools(D, TOOLS) {
  const { UserError } = D;
  const j = (v) => JSON.stringify(v, null, 1);
  const names = [];
  function tool(name, description, properties, required, handler) {
    names.push(name);
    TOOLS.push({ name, description, inputSchema: { type: "object", properties, required: required || [], additionalProperties: false }, handler });
  }

  tool("open_pack", "Open a story pack in any folder (outside this repo): every tool then reads and writes it in place, by its absolute path or its id. Give a pack folder (with pack.json) or a mod folder with OStimVN/scripts/<pack> in it (every pack there opens). \"create\": true makes a new pack in an empty or new folder. The list stays until \"close\": true.\n" +
    'Example: {"path": "C:/Projects/my-stories/My Stories (Claude)"}\n' +
    'Never inside the MO2 instance or the game: a folder in <mods>/<mod> is refused, except a "(Claude)" mod that local.config.json "writableMods" names. export_esp writes a pack in a mod layout into its own mod folder.',
    { path: { type: "string", description: "absolute folder path" }, create: { type: "boolean", description: "make a new pack there (pack.json) when there is none" },
      name: { type: "string", description: "with create: the pack's display name" }, author: { type: "string", description: "with create: the author" },
      close: { type: "boolean", description: "forget the packs at this path (the files stay)" } },
    ["path"],
    async (a) => {
      const r = D.openPack(String(a.path || "").trim(), { create: !!a.create, close: !!a.close, name: a.name, author: a.author });
      const rel = r.packs.map((p) => D.relOf(p));
      if (a.close) return { text: j({ ok: true, closed: rel, open: D.externalPacks().map((p) => D.relOf(p)) }) };
      const packs = rel.map((p) => { const pk = D.loadPack(path.resolve(p)); return { pack: p, id: pk.id, name: pk.meta.name || pk.id, stories: Object.keys(pk.scripts).length, quests: D.hasQuests(pk.dir), export_to: D.modRoot(pk.dir, pk) }; });
      return { text: j({ ok: true, made: r.made || undefined, packs, note: "use the pack's path (or its id) as \"pack\" in every tool; writes go straight to this folder",
        next: `list_packs, or read_story {"pack": "${rel[0]}", "story": "<id>"}` }) };
    });

  tool("preview_setup", "The console lines that put the game where a story can start, for a test in game: the hour into its range, the other quests' stages and flags its gate needs, the player to the start's actor, the cast to the player, then the story. The gate is the story's requires plus the when of the quest start that plays it. In game, `OSVCall setup <story>` does all of it itself (also finding people this tool can't) and starts the story through its quest start, so the start's end effects run.\n" +
    'Example: {"pack": "my-stories", "story": "mymod-gerdur-night"}\n' +
    "Refused, with every reason, when the hours can't overlap, a quest isn't in the load order, or someone in the cast has no known placed reference (the game's character list has them while it runs).",
    { pack: { type: "string", description: "the pack: a folder or an id (list_packs)" }, story: { type: "string", description: "the story id" } },
    ["pack", "story"],
    async (a) => {
      const ex = { pack: "my-stories", story: "mymod-gerdur-night" };
      const dir = D.findPack(String(a.pack || "").trim());
      if (!dir) throw new UserError(`no pack '${a.pack}'`, "list_packs shows them", ex);
      const pack = D.loadPack(dir), quests = D.loadQuests(dir);
      const QC = require(path.join(D.ROOT, "web", "js", "quest-core.js"));
      // placed references the game's (or mock's) character list knows
      const refs = {};
      try { for (const c of (await D.characters("", 5000)).list) if (c && c.id && c.ref) refs[c.id] = c.ref; } catch (e) { /* none */ }
      const r = require("./setup.js").plan({ scripts: pack.scripts, quests, story: String(a.story || "").trim(), edidPrefix: QC.edidPrefix, camel: QC.camel, consoleId: D.consoleId, refs });
      if (r.problems.length) throw new UserError("can't set up '" + a.story + "':\n" + r.problems.map((p) => "- " + p).join("\n"), `in game, OSVCall setup ${a.story} resolves people and places itself`, ex);
      return { text: j({ ok: true, story: r.story, start: r.start || "none (no quest start plays it)", console: r.lines, notes: r.notes.length ? r.notes : undefined,
        in_game: `OSVCall setup ${r.story}    ; the same in one command ([Dev] Commands = 1), then the story starts` }) };
    });

  tool("install_pack", "Install a pack into the MO2 instance as a NEW mod folder \"<pack name> (Claude)\" (tools/install-pack.js): the quest plugin and SEQ exported fresh, the mod enabled under a separator at the top of modlist.txt and its plugin in plugins.txt / loadorder.txt (their encoding and line endings kept), a snapshot of profiles/ (no saves) and ModOrganizer.ini with an undo.ps1 in the backups folder, an entry in the changelog. \"dry_run\" is true unless you pass false: it shows the plan. The real install is refused while MO2 or the game runs from the instance.\n" +
    'Example: {"pack": "riverwood-comfort", "replaces": "Riverwood Comfort (Claude)", "why": "new Riverwood stories", "dry_run": false}\n' +
    '"replaces": an older "(Claude)" mod this one replaces (disabled with its plugins; "remove_replaced": true moves its folder into the backup). "mod_name" and "separator" (default "One-off stories (Claude)") change the names. Paths: local.config.json mo2, profile, backups, changelog.',
    { pack: { type: "string", description: "the pack: a folder or an id (list_packs)" }, mod_name: { type: "string", description: 'the new mod folder, ending in "(Claude)"' },
      replaces: { type: "string", description: 'an older "(Claude)" mod it replaces' }, remove_replaced: { type: "boolean", description: "move the replaced mod's folder into the backup instead of only disabling it" },
      separator: { type: "string", description: 'the separator it goes under (default "One-off stories (Claude)")' }, why: { type: "string", description: "why, for the changelog" },
      dry_run: { type: "boolean", description: "default true: only the plan; false installs" } },
    ["pack"],
    async (a) => {
      const I = require("../install-pack.js");
      try {
        const r = I.install({ pack: a.pack, modName: a.mod_name, replaces: a.replaces, removeReplaced: !!a.remove_replaced, separator: a.separator, why: a.why, dryRun: a.dry_run !== false });
        return { text: j(Object.assign(r, r.dry_run ? { next: 'run it with "dry_run": false once MO2 and the game are closed' } : {})) };
      } catch (e) {
        if (e instanceof I.Refused) throw new UserError("not installed: " + e.message, "fix the reason, or close MO2 and the game first", { pack: a.pack, dry_run: true });
        throw e;
      }
    });

  return names;
};
