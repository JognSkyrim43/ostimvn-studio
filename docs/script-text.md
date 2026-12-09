# Script text: script packs as plain text

A script pack can be turned into plain text with markers and back. Use it to rewrite a story with an AI chat, or to
translate it: export, paste the text into the chat with an instruction, paste the answer back, import. The importer
checks the text and refuses it with a list of errors when the structure is broken.

- In the Studio: **Export text** / **Import text** in the Mod menu (the stories, in the main language), and **Export
  for an AI** / **Import from an AI** on the Translate screen (Mod menu > Translate: a translation into the language
  picked there).
- On the command line: `node tools/script-text.js export <pack dir> [--lang ru] [--source en] [--script id,id] [--out f.txt]`
  and `node tools/script-text.js import <pack dir> f.txt [--lang ru] [--file new.json] [--dry]` (writes each script back
  into the file that holds it; new scripts go to `--file`, default the pack's first file). Without `--lang` it is the
  pack's main language (`pack.json` `"language"`, default `en`).
- MCP: `export_text` / `import_text` (`docs/mcp.md`).
- Code: `web/js/script-text.js` (`ScriptText.toText` / `ScriptText.fromText`), shared by both.


## Review a prose pass

1. Generate a numbered Markdown diff. The base defaults to Git HEAD in the pack's own repository.
   Use one of `--base <git rev>` or `--base-dir <pack dir>` to compare against something else.
   `--script id,id` selects exact script IDs and `--lang xx` selects a language
   (the pack's main language by default).

   ```sh
   node tools/script-text.js diff packs/my-pack --out changes.md
   ```

2. Give the reviewer `changes.md` and ask for a separate `verdicts.md`. Each verdict is a heading
   with the entry number followed by one action. Unlisted entries are kept.

   ```markdown
   ### 3
   REVERT

   ### 7
   TWEAK: player: We can take the long road home.

   ### 12
   KEEP
   ```

   `REVERT` restores the base words of an existing row. `TWEAK: text` replaces its words.
   For dialogue, you can include the current speaker prefix. If the prose itself starts with a
   speaker-like prefix such as `Notice: `, include the current speaker before it to make the
   intent clear. Use `\n` for a line break and `\\` for a literal backslash. A new row accepts
   KEEP or TWEAK. A removed row accepts KEEP.

3. Preview the proposals and fix any reported errors, then run the same command without `--dry`.

   ```sh
   node tools/script-text.js apply-review packs/my-pack verdicts.md --diff changes.md --dry
   node tools/script-text.js apply-review packs/my-pack verdicts.md --diff changes.md
   ```

The diff includes dialogue, choice labels, prompts and titles. Beat IDs survive reordering.
Within a beat, the tool uses line IDs where available, anchors unchanged rows, and pairs the remaining
rows by position. A recognized reorder within a beat can appear as MOVED. Moving a row to another beat
appears as a removal plus an addition. Each entry carries a stable key in an HTML comment. Use the
original diff with numbered verdicts, or copy that comment under a verdict heading to identify its row
if entries are renumbered.

Apply checks the current text against NEW and previews all proposals before writing. If the diff is
stale, generate it again and review the new entries. Applying verdicts changes only the selected
language's text. The stdio Studio MCP offers the same workflow through `diff_text` and
`apply_review` (see [MCP tools](mcp.md#diff_text--apply_review)).

## The format

```
# OStim VN script text v1 | language: en
== script oare-evening-walk
@title An evening walk
@trigger ["manual","quest"]
@start hands
@cast {"companion":{}}

-- beat hands
@scene OARE_StandingHandHolding
@fallback OStim2PStandingHandHoldingLowMF
companion: The road can wait a little, can't it?
player (happy): It has waited this long.
@next both

-- beat both
@prompt What now?
* Lean in -> kiss {"sets":{"oare.walk.kiss":"+1"}}
* Stay like this -> stay
```

| Marker | Means |
|---|---|
| `== script <id>` | a script starts |
| `-- beat <id>` | a beat starts (in the script's order) |
| `speaker (emotion): text` | a line. The speaker is a cast role, `player`, `partner`, `partner2`…, or `narrator`; `(emotion)` is optional |
| `* text -> beat {json}` | a choice and the beat it goes to; the JSON (sets, ...) is optional |
| `@prompt text` | the question over the choices |
| `@next beat` / `@end` | where the beat goes after its lines (a beat has exactly one of `@next`, choices or `@end`) |
| `@title text` | the script's title |
| `@<field> value` | any other field, as JSON or a bare word: `@scene`, `@fallback`, `@speed`, `@cast`, `@setup`, ... |
| `@line {json}` | extra fields of the line above it, for example `@line {"emotions":{"partner":"happy"}}` |
| `# ...` | a comment, ignored. In a translation export `# de: ...` shows the main-language text to translate from, and `# changed: ...` marks a translation whose main text changed after it was made |

Inside a text, a newline is written `\n` and a backslash `\\`; import turns them back. `@scene`, `@fallback`, `@start`,
`@pairing`, `@versionOf` and `@trigger` are words (a scene id stays a string even when it looks like a number or
`true`); write them as JSON (`["a", "b"]`, `"..."`) only for a list. The other `@fields` are JSON. A version
(`ostimvn-core/docs/versions.md`) exports as its own `== script` with `@versionOf` and `@pairing`.

## Languages

A pack has one main language (`pack.json` `"language"`, default English; `docs/reference.md` section 12). The text
holds one language (the header names it). Export the main language to rewrite; export another language to translate:
each text then shows its main-language source as a comment (`# de:` in a German pack), a translation whose source
changed since is marked `# changed`, and an empty text stays as it was on import.

**The main language** (the story): the text is the whole structure. A removed beat or `@field` is removed (removing
`@scene`, `@cast`, `@requires`, `@setup` and the like is a warning in the report). Keep the `id` in a line's
`@line` marker when rewriting or moving that line. If you copy a line, remove the ID from the copy before importing.
Duplicate IDs in a beat block the import. Matching IDs carry translations with their lines. Lines without IDs
match the remaining lines in the same beat by speaker and unchanged source text. Repeated matches are consumed in
their original order. The report calls out unmatched translations that are dropped and line IDs that need manual review.

**Another language** (a translation): only that language's words change; the main language and every other language
are kept. The structure must match the scripts exactly: the same scripts, beats, `@fields` and values, number of
lines, speakers, emotions, choices and targets. Dialogue rows with `@line` IDs match by ID, so their order in the
translation file may differ. Rows without IDs match by position. Import the main language to change the story's
structure. An empty text keeps what was there. The texts it fills count as translated from today's
main text (`pack.json` `translatedFrom`).

## Prompt for an AI

The Studio's export window has the prompt to copy (rewrite in the main language, or translate). To rewrite:

> Rewrite the dialogue in this OStim VN script text. Keep every line that starts with `==`, `--`, `@` or `*` in
> the same shape, keep the beat ids and the `-> beat` targets, keep `speaker:` at the start of each line. You may
> change the words, add or remove dialogue lines, and change the choice texts.

A conditional beat exit uses a JSON array on the `@next` line. Exported lines carry requirements in the
`@line` JSON, and exported choices carry them in the JSON object after the target.

```text
partner: You came back.
@line {"requires":{"flags":{"mymod.visits":">=2"}}}
@next [{"requires":{"flags":{"mymod.visits":">=2"}},"beat":"remember"},{"beat":"meet"}]
```
