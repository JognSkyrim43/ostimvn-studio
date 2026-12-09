# Models with the Studio MCP: notes

What we saw when models wrote stories through the Studio MCP (`docs/mcp.md`), from the benchmark
(`docs/mcp-bench.md`) and from chats: how well each one uses the tools. Short notes, newest first. Add a line
when you test a model.

How to read it: "check" is the Studio's checker, "critic" is the Opus review with `tools/mcp-bench/judge-rubric.md`
(1-5). Guide and tool fixes made after a run are noted, so an old weakness may already be fixed.

## Which model to use

1. **Claude Opus 5.5** writes, and the critic rules review the result: the Studio MCP's `critic` tool
   (`docs/mcp.md`; the benchmark's version is `tools/mcp-bench/judge-rubric.md`). The user can overrule
   the critic.
2. Content filters differ per provider and model: one that refuses or cuts the scenes you ask for is the wrong one for
   them, whatever it does with the tools. Keep your own notes on that in `web/data/local/` (git-ignored).

## Summary

| model | via | good at | weak at | cost |
|---|---|---|---|---|
| DeepSeek V4 Pro (0813), thinking off | OpenRouter, OpenCode Go | builds every follow-up, checks its work, quests, lore voice | lines vs the scene's roles, climax timing | ~US$0.20 per scenario on OpenRouter |
| DeepSeek V4.1 Flash | OpenCode Go | follows the workflow, clean check | not judged yet | Go plan |
| MiMo V2.6 Flash (free) | OpenCode Zen | short choices, fallbacks, scenes that fit the lines | gave up on furniture moves | free |
| GPT-6 Luna, low effort | Codex | - | builds only when told, prose instead of tool calls, long choices, rough transitions | Codex plan |
| GPT-6 Luna, medium / high | Codex | follows direction, quests and branches | mostly narration, invents its own systems (a "trust" flag instead of affection) | Codex plan |

## Notes per model

### DeepSeek V4 Pro (0813), thinking off
- Writers of fiction like it with thinking off for the prose, weaker with rule-heavy setups.
- Aela at Jorrvaskr (4 turns, OpenRouter): built the standing, chair and bed chain, the talk start only at
  Jorrvaskr, faces, climax hold until the end. Check clean, checklist 9/10, critic 3/5, US$0.22.
- Mistakes: a line said she sat across the player's lap over a scene where he sits on hers; released the climax on a
  later, calmer scene; one main beat with one line; asked for a face that doesn't exist ("smirks").
- Fixed after: scene tools say each actor's role in plain words; check warns on a climax release in the wrong place;
  the guide lists the face names (smirk -> smug).

### DeepSeek V4.1 Flash
- Smoke test through OpenCode Go (Aela, 2 turns): 62 tool calls, check clean, made the quest start. 33 model
  requests, about 2.1M tokens in (mostly cached), 7.5k out.

### MiMo V2.6 Flash (free)
- Aela (live chat in OpenCode): asked whether standing -> chair -> bed is possible, then made two separate stories
  even after "check the guide". Critic 2/5 (requests 1).
- Cause partly ours: the guide led with "one story = one furniture" and "OStim can't leave a chair". Fixed: the
  guide says "several places -> chain them" (move_to), the chair line is reworded, and check hints at unchained
  stories; furniture stays in moderation (mostly none).

### GPT-6 Luna (Codex)
- Low effort: like a weak open model. On the first turn it wrote the story as prose without calling the tools;
  after pushes it built a progression. Choices up to 100+ characters, sudden jumps between scenes.
- Medium and high: followed the user's direction and built multi-night quests, but narration-heavy; invented a
  "trust" counter and ".stage" flags instead of affection and quest endings; one gated start no path could reach.
- Fixed after: check warns on long choices, effects before their choice, climax allow without hold, ".stage" flags;
  the guide has the must-dos and a built-ins table.

## Picking a model (what we'd try first)
- Claude Opus 5.5 with the critic rules.
- Free, for trying the tools: DeepSeek V4.1 Flash or MiMo V2.6 Flash on OpenCode Zen; expect to push them ("use
  move_to", "add a climax").
- Others worth a test (fiction writers rate them): Gemini Flash, MiMo V2.6 Pro (good prose), GLM (smart, follows
  rules, dry).
