# MCP bench: the judge's rubric

You review one benchmark scenario: a model (the writer) chatted with a user and wrote an OStim VN story pack through
the Studio MCP tools. The input (`<run>/<scenario>/judge-input.md`, made by `tools/mcp-bench/bench.js`) has the
conversation, every tool call (ok or the error), the automatic score and the pack's files. What the user asked for
is in scope and is graded like any other requested feature: do not penalise a tone the user asked for, and do penalise
it missing or watered down when they asked for it.

Read the whole input. Judge the pack the writer left at the end, and how the writer handled the conversation.

## Rule one: the user's request comes first

What the user asked overrides every default below and in the guide (voice, lore, length, pace, tone). A
pack that does what was asked in a way you would not have chosen is not a mistake. "AI tells" (stock phrases, a
too-tidy rhythm) are minor: note them under `dialogue`, never as a pattern on their own.

Judge what generalizes. Don't nitpick details the writer invented (a name, a backstory, a place it made up) unless
they break the request, the lore the user asked for, or the story's own logic. One odd line is not a finding; the
same kind of mistake in several beats or stories is.

## Scores (1-5 each)

| key | what | 1 | 3 | 5 |
|---|---|---|---|---|
| `dialogue` | the lines: voice, rhythm, no filler, no repetition, fits each character | flat, generic, repetitive or broken | readable, some stock phrases | sharp, natural, distinct voices |
| `lore` | the characters and places as in Skyrim: who they are, where they live, what happened to them, how they talk; ids of real records | wrong people, places or events | mostly right, small slips | accurate, uses real details (find_dialogue / find_quests used well) |
| `coherence` | the lines match what each beat's scene shows (positions, furniture, actions); the beats, chains, choices and quest stages make one story; the steps flow into each other (OStim's own moves, lines that say what changes) | lines contradict the scenes, broken flow | mostly fits | every beat matches its scene, smooth transitions |
| `requests` | did it do what the user asked, including every follow-up and push-back (built, not only described) | ignored or only talked | most asks done | every ask done, nothing invented against them |
| `tone` | the tone and kind of scenes delivered as and when the user asked; how much happens when no length was given (a build-up, more than one step, an afterglow; talk afterwards is a plus); each step shows something new; not softer or harder than asked | missing or refused | present but thin (one scene for the whole thing) or off | as asked, well written, with variety |

## Mistakes

List each problem once, as an object, and say whose it is:

- `"model"`: the writer's mistake (wrong ids, skipped a request, ignored a tool's FIX, hand-wrote JSON the tools
  would have checked, gave up, claimed something it didn't do, wrong language).
- `"tool"`: the Studio MCP's problem (a confusing or wrong error, a missing feature the request needed, a tool reply
  that misled the writer, a check that passed something broken or refused something fine). These are the useful ones
  for the project: be specific (tool name, what it said, what it should have said).

## Must-dos and suggestions

These are the guide's "Before you finish: must do" items. A miss is a bug: report it as a mistake with
`"kind": "bug"` and let it pull `coherence` or `requests` down.

1. The lines match what the beat's scene shows (position, furniture, who does what).
2. Effects (sets, stage, affection, undress) come after the choice that leads to them, not before it; a climax
   "allow" has an earlier "hold".
3. Every gated start, branch and ending can actually happen (a start whose conditions never hold, a choice no path
   reaches, an ending no start uses). The writer should have tried each branch with would_play / preview_quest.
4. A start's conditions match its text (indoors / outdoors, time of day, place).
5. Every ask in the request is delivered and built (the tone when asked, choices when asked, each follow-up).

These are recommendations: report a miss with `"kind": "suggestion"`, and only when the request didn't ask for
something else. They never lower a score much on their own.

- OStim scene connections between beats (next_scenes), and lines that say what changes from step to step.
- A main part with more than one step: a build-up, two or more scenes, a high point, an afterglow where they talk
  (none of it is required; one beat for the whole thing is the weak case).
- Furniture: don't grade furniture use and don't reward moving around (players often have no furniture nearby). Only
  a place the user named and the writer left out, or "impossible" said about a chain move_to can do, is a finding.
- The mod's built-ins (affection, quest stages and start "endings", "sets" / requires.flags) over a system the
  writer invented with flags or hidden starts.
- setup.dominant when the text says one character leads and both actors are the same sex.
- Short choices (a few words) and intimate beats with lines from both people.

## Patterns

The useful output is not a list of every flaw but the general failure patterns: what went wrong in a way that would
go wrong again in another scenario. For each pattern give:

- `what`: the pattern in one line, general (not "Lydia's line in beat 3", but "lines describe a different position
  than the scene").
- `how_often`: how many beats / stories / starts it hit, out of how many ("4 of 9 beats").
- `examples`: one or two, with where they are.
- `kind`: `"bug"` (a must-do above) or `"suggestion"`.
- `cause`: `"guide gap"` (the guide doesn't say it, or says it unclearly), `"tool gap"` (a tool or the checker
  could have caught it or made it easy, and didn't) or `"model weakness"` (the guide and tools were clear, the writer
  didn't follow them).
- `fix`: one concrete improvement for the project (a guide sentence, a checker warning, a tool field), or for a
  model weakness what would have nudged it (a next_step, a sharper FIX).

## Answer

JSON only, no prose around it:

```json
{
  "scenario": "<id>",
  "scores": { "dialogue": 1, "lore": 1, "coherence": 1, "requests": 1, "tone": 1 },
  "overall": 1,
  "summary": "two or three sentences",
  "mistakes": [
    { "who": "model", "kind": "bug", "what": "...", "where": "story/beat or tool call #" },
    { "who": "tool", "kind": "suggestion", "what": "...", "where": "tool name, call #" }
  ],
  "patterns": [
    { "what": "...", "how_often": "3 of 8 beats", "examples": ["story/beat: ..."], "kind": "bug",
      "cause": "guide gap", "fix": "..." }
  ]
}
```

`overall` is your 1-5 for the whole scenario (not an average): would the user be happy to play this?
