// The Studio MCP tools: new_oneoff (made from the other tools).
// Installed by ../tools.js (makeTools) in a fixed order (tools/list keeps it); ctx: the host D, the shared helpers
// and argument schemas of tools.js, and what the families before this one return.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.OsvMcpToolFamilies = root.OsvMcpToolFamilies || {})["oneoff"] = factory;
})(typeof self !== "undefined" ? self : this, function (ctx) {
"use strict";
const { D, UserError, STORY_ID, isObj, txt, j, str, line, lines, key, P, TEXT, LANGUAGE, TOOLS, tool, character } = ctx;

// ---------------------------------------------------------------- one-off quest (new_oneoff)

/** the shape the one-off stories share, made by the tools above (new_story, set_choice, add_beat, edit_story,
    new_quest, add_start), so every check they run still runs */
tool("new_oneoff", "Make a one-off story quest in one call: a misc quest (stage 10 running, stage 20 done), a \"[VN] ...\" line on an actor that starts the story, and the story's skeleton to fill in. The line shows only for the player's sex and the other quests' stages (\"after_quests\"); outside the hours or the place (\"hour\", \"where\") the line shows and the actor says \"refuse\". With \"decline\" (default true) the first beat asks; declining ends the story and keeps the line for later, and only the \"after\" ending completes the quest.\n" +
  'Example: {"pack": "my-stories", "story": "mymod-gerdur-night", "title": "A bed for the night", "npc": "Gerdur", "player_sex": "F", "say": "I came out of Helgen with nowhere to sleep.", "reply": "Then you\'ll stay with us.", "refuse": "Come back after supper.", "hour": [17, 4], "where": {"places": ["Skyrim.esm|01CB8A"], "indoors": true}, "after_quests": {"Skyrim.esm|04E50D": ">=10"}}\n' +
  'The story: start (the actor\'s opening; choices "accept_text" -> accept, "decline_text" -> decline) -> accept -> after (the ending that completes the quest); decline ends at once. Fill it in: add_beat {"after": "accept", ...} adds beats before "after", add_line / edit_beat change the TODO lines. preview_setup prints the console lines that put the game in the right state.',
  { pack: P, story: { type: "string", description: 'the new story id, prefixed with your mod: "mymod-gerdur-night"' }, title: TEXT,
    npc: { type: "string", description: "the actor the player talks to: a name or id" }, role: { type: "string", description: "the actor's cast role (default: the name's first word, lower case)" },
    player_sex: { type: "string", enum: ["M", "F"], description: "the player's sex the story is for (the pairing follows from the actor's sex)" },
    say: { type: "string", description: 'the player\'s line; "[VN] " is put in front when missing' }, reply: { type: "string", description: "the actor's answer" },
    refuse: { type: "string", description: "what the actor says when the hour or the place is wrong" },
    hour: { anyOf: [{ type: "array", items: { type: "number" } }, { type: "string" }], description: 'the hours the story plays: [17, 4] or "17-4"' },
    where: { type: "object", description: '{"places": ["<plugin>|<location id>" or "inn", ...], "indoors": true} (find_places gives location ids)' },
    nearby: { type: "object", description: 'other cast who must be near: {"hod": 2000} (roles of the story\'s cast)' },
    after_quests: { type: "object", description: 'other quests\' stages the line waits for: {"Skyrim.esm|04E50D": ">=10"} (find_quests gives ids)' },
    when: { type: "object", description: "more conditions for the line (add_start's when: flags, affection, ...)" },
    decline: { type: "boolean", description: "the first beat offers to decline (default true)" }, accept_text: TEXT, decline_text: TEXT,
    quest: { type: "string", description: "the quest key (default: the story id without its mod prefix)" }, quest_title: { type: "string", description: "the journal title (default: the story's title)" },
    start_scene: { type: "string", description: "the first beat's scene (default: a standing scene that fits)" }, pack_name: { type: "string", description: "display name of a new pack" }, author: { type: "string", description: "the author of a new pack" }, language: LANGUAGE },
  ["pack", "story", "title", "npc", "player_sex", "say", "reply", "refuse"],
  async (a) => {
    const ex = { pack: "my-stories", story: "mymod-gerdur-night", title: "A bed for the night", npc: "Gerdur", player_sex: "F", say: "I came out of Helgen with nowhere to sleep.", reply: "Then you'll stay with us.", refuse: "Come back after supper.", hour: [17, 4] };
    const call = (n, args) => TOOLS.find((t) => t.name === n).handler(args);
    const id = str(a, "story", ex, "the new story id");
    if (!STORY_ID.test(id)) throw new UserError(`'${id}' is not a story id`, 'lower-case letters, digits and -, e.g. "mymod-gerdur-night"', ex);
    const sex = String(a.player_sex || "").toUpperCase();
    if (sex !== "M" && sex !== "F") throw new UserError(`player_sex '${a.player_sex}' is not M or F`, '"M" or "F"', ex);
    const ch = await character(str(a, "npc", ex), ex);
    if (typeof ch.female !== "boolean") throw new UserError(`the sex of '${ch.name || ch.id}' is unknown, so the pairing can't be picked`, "give the character's id from list_characters", ex);
    const other = ch.female ? "F" : "M", pairing = sex === other ? sex + sex : "MF";
    const role = a.role ? String(a.role).trim().toLowerCase() : String(ch.name || "partner").split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9_-]/g, "") || "partner";
    const qk = a.quest ? String(a.quest).trim() : id.replace(/^[a-z0-9]+-/, "") || id;
    const decline = a.decline !== false;
    // refuse before anything is written: an existing story or quest
    const existing = await D.findPack(String(a.pack).trim());
    if (existing) {
      const pk = await D.loadPack(existing);
      if (pk.scripts[id]) throw new UserError(`the pack already has a story '${id}'`, "pick another id", ex);
      const qm = await D.loadQuests(existing);
      if (qm && qm.quests && qm.quests[qk]) throw new UserError(`the pack already has a quest '${qk}'`, 'give another "quest" key', ex);
    }
    const todo = (who) => [{ who, text: "TODO" }];
    const made = [];
    let r = await call("new_story", { pack: a.pack, id, title: a.title, pairing, partner: ch.id, role, start_scene: a.start_scene, start_beat: "start", lines: todo(role), trigger: "quest", pack_name: a.pack_name, author: a.author, language: a.language });
    const pack = JSON.parse(r.text).pack;
    made.push(`story '${id}' (${pairing}, ${ch.name || ch.id} as "${role}")`);
    if (decline) {
      await call("set_choice", { pack, story: id, beat: "start", text: a.accept_text || "Yes", next: "accept", new_beat: { lines: todo(role) } });
      await call("set_choice", { pack, story: id, beat: "start", text: a.decline_text || "Not tonight", next: "decline", new_beat: { lines: todo(role) } });
      await call("add_beat", { pack, story: id, id: "after", after: "accept", lines: todo(role) });
      made.push("beats: start (accept / decline) -> accept -> after; decline ends");
    } else {
      await call("add_beat", { pack, story: id, id: "after", after: "start", lines: todo(role) });
      made.push("beats: start -> after");
    }
    const requires = {};
    if (a.hour != null) requires.hour = typeof a.hour === "string" ? a.hour.split("-").map(Number) : a.hour;
    if (a.where != null) requires.where = a.where;
    if (a.nearby != null) requires.nearby = a.nearby;
    if (Object.keys(requires).length) { await call("edit_story", { pack, story: id, set: { requires } }); made.push("the story's conditions (refused with the line outside them): " + Object.keys(requires).join(", ")); }
    await call("new_quest", { pack, quest: qk, title: a.quest_title || (typeof a.title === "string" ? a.title : txt(a.title)), type: "misc", stages: [{ stage: 10 }, { stage: 20, complete: true }] });
    const when = Object.assign({}, isObj(a.when) ? a.when : {}, { stage: 10, pairing });
    if (isObj(a.after_quests)) when.quests = Object.assign({}, when.quests || {}, a.after_quests);
    const say = /^\[VN\]\s/.test(String(a.say)) ? String(a.say) : "[VN] " + String(a.say).trim();
    const st = { pack, quest: qk, id: "start", npc: ch.id, say, reply: a.reply, story: id, follow: false, refuse: a.refuse, when };
    if (decline) { st.on_end = {}; st.endings = { after: { stage: 20 } }; } else st.on_end = { stage: 20 };
    r = await call("add_start", st);
    made.push(`quest '${qk}' (misc, 10 -> 20) with the line "${say}"` + (decline ? " (the ending 'after' completes it; declining keeps the line)" : ""));
    // a refused Talk to start says the actor's line (docs/quests.md, dialogueRefusals)
    const model = await D.loadQuests(await D.findPack(pack));
    if (model && model.dialogueRefusals !== true) { model.dialogueRefusals = true; await D.saveQuests(await D.findPack(pack), model); made.push('quests.json "dialogueRefusals": true (the actor says the refusal)'); }
    return { text: j({ ok: true, pack, story: id, quest: qk, made, start: JSON.parse(r.text).in_words,
      next: `fill in the TODO lines (read_story {"pack": "${pack}", "story": "${id}"}), add beats with add_beat {"after": "accept", ...}, then check, would_play and preview_setup {"pack": "${pack}", "story": "${id}"}` }, null, 1) };
  });

return {};
});
