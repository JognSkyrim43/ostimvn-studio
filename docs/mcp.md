# The Studio MCP server (`osv-studio`)

Two ways in, with the same tools: the **Studio app** serves MCP itself and shows each change live in the open mod
([below](#the-studio-app-as-the-mcp-server)), and **`tools/studio-mcp/`** works on the files with no Studio open.

`tools/studio-mcp/` is an MCP server that lets any model write OStim VN stories with small, checked steps instead
of hand-written JSON. It runs over stdio, needs only Node.js (no npm packages), and uses the same code as the Studio
and `tools/check-scripts.js`:

| Shared module | Used for |
|---|---|
| `web/js/check-core.js` | every check, pairings, slot seating, furniture fit |
| `web/js/script-text.js` | `export_text` / `import_text` (`docs/script-text.md`) |
| `web/js/play/wouldplay.js` | `would_play` (run in a sandbox, as in the Studio's Play mode) |
| `web/js/play/effects.js` | the words for what a story does in game, and the walk with `choices` (`would_play`, `preview_quest`; Play mode's In game row) |
| `web/js/quest-core.js`, `js/esp.js` | the quest tools: checks, plain words, `preview_quest`'s simulation, `export_esp`'s plugin (as the Quests step) |

The modules are re-read when they change on disk, so a running server never disagrees with the Studio.

**Scene data** is read the way the Studio's server (the app) reads it, without the server running: every enabled mod's
`SKSE/Plugins/OStim/scenes` from the MO2 profile's `modlist.txt` (the top mod wins), then base OStim's folder and the
animation export's `out/anim-all/index.json` (preview flags, and ids the list lacks). Scene files also give the action
types and tags for `find_scenes`. Only when no scene files can be read does it ask `http://127.0.0.1:8777/api/scenes`.
**What a scene shows** comes from tetherball88's OStimNet and OStim Navigator (used with the author's permission;
`web/js/scene-desc.js`): OStimNet's description, intent (mood) and positions of a scene, read from the
installed OStimNet (`SKSE/Plugins/OStimNet`: `animationsDescriptions/*.json` and `OStimNetMetaData.json`; MO2's
overwrite folder first, where OStim Navigator saves the player's own descriptions) over a local copy,
`web/data/local/ostimnet-scenes.json`. The descriptions are not shipped and not in git: `node tools/ostimnet-data.js`
makes that copy. It downloads the two repos (https://github.com/tetherball88/OStimNet and OStimNavigator, at the commits
pinned in the script, about 2 MB, said before it starts) into the git-ignored `out/cache/tetherball88/`;
`--offline` (or no network) uses that cache, else the installed OStimNet (read only). The MCP runs it once, offline, when
a file is missing. Without an OStimNet and the copy a scene has no description, intent or positions (the replies say so
and how to make them). A scene with none takes the description of a scene that plays the same animation, or else one
built from its actions, actor tags and furniture (a port of OStim Navigator's builder; its wording, the phrase tables
and sentence templates, is local too, in `web/data/local/scene-tables.json`, made by the same tool from the
pinned OStim Navigator). Without that file the built description is a plain line of OStim's action and position ids.
The actors are "the man", "the woman" ("the first woman" ...) in slot order.
Every installed scene is listed; nothing is filtered. **Characters** come from the game's web server
(`127.0.0.1:8790`) when the game runs, else the preview server (`127.0.0.1:8777`), else the mock's fixture list
(`ostimvn-core/spec/api-fixtures/characters.json`). **Actor types** come from the enabled mods' `actor properties` files.

**Writes** go only to pack folders inside the repo: `scripts/`, `out/` (new packs go to `out/studio/<name>`),
`ostimvn-core/tests/packs/` and `examples/<mod>/OStimVN/scripts/`. Only `*.json` files in a pack folder and its `pack.json` are
written, plus `export_esp`'s plugin and SEQ file in the pack's mod folder under `examples/` or `out/`. Each file is
written to a temp file and renamed over the old one; scripts the edit doesn't touch keep their
exact text. The MO2 instance is only read.

**Packs outside the repo** (`open_pack`, Node server only): `open_pack {"path": "C:/Projects/x/My Stories (Claude)"}`
registers the packs in that folder (a pack folder, or a mod folder with `OStimVN/scripts/<pack>`), and every tool
then reads and writes them in place, by absolute path or id; `export_esp` writes into the pack's own mod folder.
`"create": true` makes a new pack in an empty folder, `"close": true` forgets it. The list is `out/studio-external.json`
plus `local.config.json` `"externalPacks"`. Refused, at open and before every write: anything in the MO2 instance or
the game folder, and every `<mods>/<mod>` folder except a mod whose name ends in `(Claude)` and that
`"writableMods"` names. Junctions and symlinks count by their target.

Machine paths (all optional) come from `local.config.json` or its environment variables (`OSV_MO2`, `OSV_PROFILE`, `MO2_MODS`, `MO2_MODLIST`, `OSTIM_SCENES`; see `ostimvn-core/local.config.example.json`), plus `OSV_ANIM` (as the Studio's server),
`OSV_SERVE_URL` (default `http://127.0.0.1:8777`), `OSV_GAME_URL` (default `http://127.0.0.1:8790`).
`OSV_STUDIO_DIR` (a folder under `out/`) gives the server an isolated Studio: new packs go there, it is the only folder
`list_packs` shows and the only one it writes (`tools/mcp-bench`, `docs/mcp-bench.md`, runs one per scenario).

## Writing on a Mac

On Windows, configure your MO2 paths and run `node tools/snapshot.js export` with Python 3 on PATH. The command prints the snapshot folder and the ZIP beside it. Copy the folder via AirDrop or a private cloud drive. It contains other mods’ text and is for your own machines only. Keep it out of Git and releases.

Clone this repo on the Mac and set `OSV_SNAPSHOT` to the copied folder in your MCP client's environment, or add `"snapshot"` to `local.config.json`. Leave the live game paths unset. Run `node tools/studio-mcp/server.js` as your MCP server. `export_esp` builds the plugin on the Mac. Install and play it on Windows.

Run `node tools/snapshot.js status <folder>` with the live Windows profile to check for changes. Replies warn when a snapshot is older than 14 days.

## The Studio app as the MCP server

The Studio (the desktop app, or its server in a browser: `tools\ui-serve.ps1`) is an MCP server too, and the better one for writing: the AI's
changes land **in the open Studio** as it makes them, so you watch, play-test and undo them there. **AI** in the top
bar opens the panel (the link's state, **Connect your AI…**, **Follow AI**, and the list of what the AI did); the
"With an AI assistant" guide walks through it.

- **The address:** `http://127.0.0.1:8777/mcp` (the port the Studio runs on), MCP over streamable HTTP (one JSON reply
  per POST; protocol versions `2025-06-18`, `2025-03-26`, `2024-11-05`). The tools, resources and prompt are the same
  as `tools/studio-mcp`'s (`web/js/mcp/manifest.json`).
- **The Studio page runs each call** on the open mod, with the same tool code. A change is one undo step named
  "AI: …" (Undo takes it back), an unsaved change (nothing is written until you press **Save**), and an entry in the
  activity list; with Follow AI on, the view moves to it. With no Studio page open, the tools are listed but a call
  replies "open the Studio first". With the Studio open in two tabs or windows, only the first one takes the calls
  (each has its own copy of the mod in memory); the other says so, and takes over when the first is closed.
- **Calls run one at a time**, in the order they come, also when an AI app sends several at once: each edit works on
  what the one before it left, and every tool reads the same, current state.
- **`OStimVNStudio.exe --mcp`**: a stdio MCP server for AI apps that only start a command. It passes everything to the
  running Studio (the port from the app's `server.json`); no Node.js needed.
- The Studio watches the open mod's files: a change made outside it (this repo's Node server, a text editor) is
  loaded; a file with unsaved changes in the Studio is named instead, with a way to take the disk's version.

**Configs per AI app** (the Studio's **Connect your AI…** window gives the same, with its real address and path):

OpenCode (runs Claude Opus 5.5 and other models with your own API key or OpenRouter; which model:
`docs/mcp-models.md`). In `opencode.json`
in the folder you start it in, or `~/.config/opencode/opencode.json`. OpenCode's classic config takes an `mcp` object:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "ostimvn": { "type": "remote", "url": "http://127.0.0.1:8777/mcp", "enabled": true, "oauth": false }
  }
}
```

or the local form, where OpenCode starts the link itself:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "ostimvn": { "type": "local", "command": ["<folder>/OStimVNStudio.exe", "--mcp"], "enabled": true }
  }
}
```

Its tools show as `ostimvn_<tool>`. Start OpenCode outside this repo: inside it, OpenCode also finds the repo's
`.mcp.json` and the command-line tools.

Claude Desktop (Settings > Developer > Edit Config, `claude_desktop_config.json`, then restart it):

```json
{ "mcpServers": { "ostimvn": { "command": "<folder>/OStimVNStudio.exe", "args": ["--mcp"] } } }
```

(with the browser version: `"command": "npx", "args": ["-y", "mcp-remote", "http://127.0.0.1:8777/mcp"]`, needs
Node.js). Claude Code: `claude mcp add --scope user --transport http ostimvn http://127.0.0.1:8777/mcp`. Cursor
(`~/.cursor/mcp.json`): `{ "mcpServers": { "ostimvn": { "url": "http://127.0.0.1:8777/mcp" } } }`. Any other MCP app:
the address, or the command `OStimVNStudio.exe --mcp`.

**How the link works** (for developers): `POST /mcp` answers `initialize`, `tools/list`, `resources/*` and
`prompts/*` itself and queues `tools/call`. Each Studio page long-polls `GET /api/mcp/poll?page=<id>` for calls and
posts the result to `POST /api/mcp/reply`; `GET /api/mcp/status?page=<id>` is its heartbeat (every 4 s). A call taken
by a page that stops polling (closed or reloaded; not heard from for 8 s) is queued again for the next page, so a
reload never loses a call. One page takes the calls (the first one open; its status has `"here": true`); a closing page
posts `POST /api/mcp/bye?page=<id>` so the next takes over at once. The app (`app/src-tauri/src/mcp.rs`) does the same in its window and with `--serve`.
`node tools/studio-e2e.js` tests it end to end, `--opencode` with a real OpenCode session.

## No MCP client? Use the command line

Every tool also runs as a command, with the same checks and replies. Agents that can run shell commands but have no MCP
client (DeepSeek, Qwen, mimo, any shell-only agent loop) use this; nothing to write or install:

```
node tools/osv-studio.js                                  the list of tools
node tools/osv-studio.js guide                            the writing guide: read it first
node tools/osv-studio.js help add_line                    a tool's arguments and an example
node tools/osv-studio.js find_scenes pairing=FF furniture=bench limit=10
node tools/osv-studio.js add_line --file args.json        arguments from a JSON file (best for lines with quotes)
node tools/osv-studio.js check pack=my-stories
```

**Any call with text in it (lines, titles, choices, a whole story): use `--file` first.** Write the arguments as one
JSON object to a file, then pass the file. No shell quoting can break it, in bash, cmd or PowerShell:

```
args.json:  {"pack": "my-stories", "story": "mymod-walk", "beat": "meet", "who": "lydia", "text": "Don't you \"dare\", {player}."}
node tools/osv-studio.js add_line --file args.json
```

`key=value` is for short calls without spaces or quotes (`check pack=my-stories`). A value that is JSON (a number,
`true`, a list, an object) is read as JSON, anything else as text. `--json '{...}'` also works, but the shell's quoting
rules apply to it (PowerShell strips the inner double quotes). The reply is printed; the exit code is 1 when the reply
is an `ERROR` (it says how to fix it).

## Register the server

The repo has a `.mcp.json`, so Claude Code started in the repo offers `osv-studio` without setup (approve it once). By
hand: `claude mcp add osv-studio -- node tools/studio-mcp/server.js`, or this `.mcp.json`:

```json
{
  "mcpServers": {
    "osv-studio": {
      "command": "node",
      "args": ["tools/studio-mcp/server.js"]
    }
  }
}
```

Any other stdio MCP client (Claude Desktop, Cursor, Continue, LM Studio, a small local model's agent loop): run
`node` with the absolute path, so the working directory doesn't matter:

```json
{
  "mcpServers": {
    "osv-studio": {
      "command": "node",
      "args": ["<repo>/tools/studio-mcp/server.js"],
      "env": { "OSV_MO2": "<MO2 instance>", "OSV_PROFILE": "<profile>" }
    }
  }
}
```

The transport is newline-delimited JSON-RPC 2.0 on stdin/stdout (logs go to stderr). Protocol versions
`2025-06-18`, `2025-03-26` and `2024-11-05`. Besides tools it offers resources (`osv://guide`, `osv://schema`,
`osv://example`) and one prompt (`write-story`, arguments `idea`, `characters`, `pack`).

Test: `node --test tools/studio-mcp/test.js` drives the server over stdio in a temp pack under `out/` and removes it after.
`node tools/mcp-model-test.js --model <openrouter id>` checks how another model uses the guidance: it plays the AI
app over OpenRouter (key in `OPENROUTER_API_KEY` or `~/.config/ostimvn/openrouter.key`) with one short user prompt on
the mock game, and writes the tool calls, errors, check results and cost to `out/mcp-model-test/`.

## How the tools behave

- **Edits never break a story silently.** Every edit runs the checker before and after. An edit that would add a
  check error is refused and nothing is written; the reply lists each error with a fix. `"allow_errors": true` keeps
  such an edit when a later call fixes it. `write_story` and `import_text` refuse any story with errors.
- **Errors say what and how**: `ERROR: <what is wrong>`, `FIX: <how>`, `EXAMPLE: <a corrected call>`.
- **Every edit replies** with what it did, the files written, an outline of the story (beats, lines, links) and its
  check result. `"dry_run": true` on an edit shows the result without writing.
- **Replies point to the next useful call** (`next_step`, or `tip` on `find_scenes`): after `new_story` and
  `add_beat`, `next_scenes` from the beat's scene; when the story's one sex step ends it (`add_beat`, `edit_beat`,
  `check`), what can follow (another position, a climax, an afterglow where they talk); after `set_choice`, how to go
  on with the branch; after a `check` with no errors, `would_play` (and `preview_quest` when the pack has quests), the `critic` as the last step,
  and the checklist in short in `before_you_finish`; after a `would_play` that plays, versions for other actors.
- **Forgiving input**: a line can be `{ "who", "text", "emotion", "emotions" }` or `"lydia (shy): Hello."`; `who` in any case;
  scene ids in any case; objects sent as JSON strings are parsed.
- `pack` is a repo folder (`"out/studio/my-stories"`) or a pack id / folder name (`"my-stories"`).

## The tools

### guide
The writing guide, in parts: `workflow` (plan, find scenes, build beats, choices, extras, check, fix), `features`
(every feature with one example call: scene search and descriptions, natural scene order, fallbacks, furniture and
chains, clothes, choices and flags, emotions and faces, excitement, climax and onClimax, objects, mute, sequences,
versions, creatures, how a story starts, quests, extending another mod, language), `quests` (every option of a quest
start: how, when, on_end, creatures, transforms, extending another mod), `checklist` (suggestions to go over before
finishing), `critic` (the critic rules, as the `critic` tool gives them), `rules` (the format), `session` (a worked session), `example` (a finished story). The guide starts with a
short "first story" path. `{"topic": "features"}`; `all` (the default) gives every part. Reply: Markdown.

The guide gives recommendations, not rules: nothing in it asks for a scene order, undressing or any content. It is
written for any model, including smaller and non-Claude ones (DeepSeek, Qwen, Kimi, GLM): short lines, one example
per feature, and tool descriptions that stand on their own, since many clients read only the tool schema.

### list_packs
```json
{"pack": "out/studio/doc-session"}
```
```json
[{ "pack": "out/studio/doc-session", "id": "doc-session", "name": "doc-session", "writable": true,
   "stories": [{ "id": "mymod-lydia-walk", "title": "A walk with Lydia", "for": "Man + Woman", "trigger": "manual",
                 "file": "mymod-lydia-walk.json", "versions": [] }] }]
```

### read_story
```json
{"pack": "doc-session", "story": "mymod-lydia-walk"}
```
Reply: `{ pack, file, story, for, script, outline, versions: [{ id, for, script, inherited: { title: ..., cast: ... },
outline }], check }`. `inherited` lists the fields a version takes from the main script. `"format": "text"` returns
the script text instead.

### new_story
```json
{"pack": "doc-session", "id": "mymod-lydia-walk", "title": "A walk with Lydia", "pairing": "MF", "partner": "Lydia",
 "start_scene": "OStim2PStandingApartMF", "start_beat": "meet",
 "lines": [{"who": "narrator", "text": "The road out of Whiterun is empty this late."},
           {"who": "lydia", "text": "You're quiet tonight, {player}."}]}
```
```json
{ "ok": true,
  "did": ["cast: 'lydia' is Lydia (Skyrim.esm|0A2C8E); lines use \"who\": \"lydia\" and {lydia}",
          "made 'mymod-lydia-walk' in out/studio/doc-session with the beat 'meet' (ends the story)"],
  "pack": "out/studio/doc-session", "files": ["out/studio/doc-session/mymod-lydia-walk.json"],
  "story": ["story 'mymod-lydia-walk': \"A walk with Lydia\", for Man + Woman, trigger \"manual\", cast: lydia=Skyrim.esm|0A2C8E",
            "start: meet", "[meet] scene OStim2PStandingApartMF",
            "   0. narrator: The road out of Whiterun is empty this late.", "   1. lydia: You're quiet tonight, {player}.", "   -> END"],
  "check": { "errors": 0, "warnings": 0, "items": [] },
  "next_step": "add_beat {\"pack\": \"out/studio/doc-session\", \"story\": \"mymod-lydia-walk\", \"id\": \"<next beat>\", \"after\": \"meet\", ...}" }
```
The pack is made when missing. Without `start_scene` a standing scene that fits the pairing is picked; without
`pairing` it comes from the start scene's slots; without `lines` a `TODO` line is added (the checker warns about it).
A version for other actors: `{"pack": "doc-session", "version_of": "mymod-lydia-walk", "pairing": "FF",
"start_scene": "OStim2PStandingCloseFF"}` (a one-beat skeleton), or without `start_scene` a copy of the main story's
beats (refused when those scenes don't fit the new pairing, with the fix). Also `role` (the cast name for `partner`),
`trigger`, `file`, and for a new pack `pack_name`, `author` and `language` (the main language, default `"en"`; every
text is then written in it).

### edit_story
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "set": {"trigger": ["manual", "quest"], "setup": {"furniture": false}}}
```
Sets `title`, `trigger`, `priority`, `cast`, `setup`, `requires`, `sets`, `start`, `pairing`, `versionOf`, `mute`, `onClimax`,
`memory`, `memoryInterrupted`; `"remove": ["priority"]`; `"delete": true`. Reply: like `new_story`.
`memory` (and `memoryInterrupted` for a story cut short) is what SkyrimNet NPCs remember after the story, when
SkyrimNet is installed: `{"set": {"memory": "{lydia} and {player} watched the stars from the roof of Breezehome."}}`.
An empty text is refused; `check` warns on one over 400 characters or one that names no one
(`docs/reference.md` section 13b).

### add_beat
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "id": "talk", "after": "meet", "scene": "OStim2PStandingHoldingMF",
 "lines": [{"who": "player", "text": "Just thinking."}, {"who": "lydia", "emotion": "shy", "text": "About what?"}]}
```
```json
{ "ok": true, "did": ["added the beat 'talk'", "'meet' now goes on to 'talk' (it ended the story; now this beat does)"],
  "story": ["...", "[meet] scene OStim2PStandingApartMF", "   ...", "   -> talk",
            "[talk] scene OStim2PStandingHoldingMF", "   0. player: Just thinking.", "   1. lydia (shy): About what?", "   -> END"],
  "check": { "errors": 0, "warnings": 0, "items": [] } }
```
`after` inserts the beat behind another and hands it that beat's ending, so the story stays valid. Also `fallback`,
`next`, `end`, `speed`, `prompt`, `sets`, `hold`, `undress`, `dress` (clothes: `"all"`, parts like `["top", "feet"]`, or
per actor `{"lydia": "all"}`; `docs/reference.md` section 9c), `expression`, `excitement`, `climax`, `equip`,
`unequip`, `mute` (each a bare value for everyone or per actor `{"lydia": 60}`), `onClimax` (`{"lydia": "after"}`)
and `sequence` (an OStim sequence id; section 9d). When OStim has no move from the beat before (`after`) to the new
scene, `did` notes the jump and the `next_scenes` call with `"to"` that finds steps between; `edit_beat` does the same
for a new `scene`.

### edit_beat
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "beat": "talk", "set": {"speed": 1}}
```
`set` takes any beat field (`scene`, `fallback`, `speed`, `say`, `next`, `end`, `choices`, `prompt`, `sets`, `test`,
`hold`, `undress`, `dress`, `expression`, `excitement`, `climax`, `equip`, `unequip`, `mute`, `onClimax`, `sequence`,
`memory`); setting `next`, `end` or `choices` drops the other two. `memory` goes only on an end beat (refused on
another): it replaces the story's memory when the story ends there. `"remove": [...]`, `"rename": "new-id"` (links
follow), `"delete": true` (refused while a beat links to it).

### add_line
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "beat": "hug", "who": "lydia", "text": "Then think a little longer."}
```
`"expression": "moan"` gives the line a face in game. `"lines": [...]` adds several; `"at": 0` inserts; `"replace": 1` / `"remove": 1` change one line. A wrong speaker:
```
ERROR: line 0: who 'lyda' is not a speaker of this story
FIX: use one of: player, partner, partner2, narrator, lydia. To add a named character, add a cast role: edit_story {"set": {"cast": {"lyda": {"id": "<plugin>|<6 hex>"}}}} (list_characters gives the id)
EXAMPLE: {"pack":"my-stories","story":"mymod-evening-walk","beat":"talk","who":"lydia","text":"About what?"}
```

### set_choice
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "beat": "talk", "prompt": "What do you say?", "text": "Hug her",
 "next": "hug", "new_beat": {"scene": "OStim2PStandingHugMF", "lines": [{"who": "player", "text": "About this."}]}}
```
```json
{ "ok": true, "did": ["added choice 0 to 'talk': \"Hug her\" -> hug", "set the prompt", "made the beat 'hug' (ends the story)",
                      "'talk' now ends in choices (it had end)"], "...": "..." }
```
A `next` that doesn't exist is made as an ending beat (from `new_beat`). `"index": 1` changes a choice, `"remove": 1`
removes one (with none left the beat ends), `"sets"` sets flags when picked.

### write_story
```json
{"pack": "doc-session", "scripts": {"mymod-short": {"title": "A short talk", "pairing": "MF", "start": "a",
  "beats": {"a": {"scene": "OStim2PStandingApartMF", "say": [{"who": "partner", "text": "Hello, {player}."}], "end": true}}}}}
```
Whole scripts at once, refused with every error when one is invalid:
```
ERROR: refused: this would leave 1 check error (nothing was written):
- script 'mymod-short' beat 'a': next 'missing' does not exist
  FIX: add the beat: add_beat {"pack": "out/studio/doc-session", "story": "mymod-short", "id": "missing", "lines": [...]}, or point at a beat that exists
FIX: fix the errors and send it again
```

### check
```json
{"pack": "doc-session", "story": "mymod-lydia-walk"}
```
```json
{ "ok": true, "pack": "out/studio/doc-session", "errors": 0, "warnings": 0, "scene_data": "files", "items": [] }
```
Each item: `{ level, story, beat, where, msg, fix }`. Two warnings come from this server only (`"source": "mcp"`): a
scene that is not installed in this load order, and `TODO` text. Leave out `story` to check the whole pack. When
nothing in the pack changed since its last check, the reply has `since_last_check` ("no edits since the last check"),
so a turn that built nothing doesn't pass for done.

Some warnings are only hints on how full the night is, never errors, and the user's request wins over them: no
build-up (kiss, touching, undressing, foreplay) before the first sex step, only one sex position, the sex as one last
step, an ending on the climax or an afterglow with no talk, and two stories with the same actors on other furniture
(one id is the other's plus `-<word>`) that no `then` joins. Other warnings with a way out: a `speed` above the
scene's top speed, a story for three or more with two slots of one sex that doesn't pin the player
(`setup.positions`), and in quests: affection that no start reads (and no ranks), three talk meetings that can play
back to back, and an opening (narrator lines, a greeting) that names a time of day or a place the start doesn't check. The guide recommends furniture in moderation (mostly none; a chair or a bed sometimes); `move_to` chains
the places a user names.

### find_scenes
```json
{"pairing": "MF", "furniture": "none", "actions_any": ["hug"], "actions_within": ["hug", "holdinghand", "kissing"], "text": "arms", "pack": "base"}
```
```json
{
 "total": 2, "shown": 2, "offset": 0, "installed": 7638, "by_pack": {"OStim2P":2},
 "scenes": [
  {"id":"OStim2PStandingHugMF","pack":"OStim2P","slots":"M + F","furniture":"none","actions":["hug"],"moves":4,"base":true,"intent":"platonic","desc":"The man stands behind the woman, wrapping both arms around her torso with his hands pressed flat against her back."},
  {"id":"OStim2PStandingKissEmbraceMF","pack":"OStim2P","slots":"M + F","furniture":"none","actions":["kissing","hug"],"moves":9,"base":true,"intent":"romantic","desc":"The man and the woman stand facing each other, kissing while his arms wrap around her body and her hands reach up…"}
 ]
}
```
One line per scene, with `roles` (each actor's role in plain words, below). `desc` is cut at about 120 characters (`"desc": "full"` for all of it, `"none"` to leave it out).
Filters (all optional): `actors`, `pairing` (any order, as the DLL seats it; `"in_order": true` for exact slots),
`types`, `furniture` (`"none"` or a type; subtypes count: `"bed"` takes single and double beds), `actions` (all of
them), `actions_any`, `actions_within` (no action outside the list; idle scenes pass), `tags` (scene or actor tags),
`pack` (`"base"` = base OStim), `text` (every word in the description, id or pack), `intent` (any of platonic,
romantic, lustful, transactional, dom, aggressive; OStimNet's, most scenes have none), `positions` (any of: missionary,
cowgirl, doggystyle, ...; aliases like "doggy style" work), `connects_from` / `connects_to` (OStim moves, transitions
followed), `fits_story` (`{"pack", "story", "beat"}`: the story's seated pairing and furniture), `bed_safe` (works on
bed or floor, for a story with Snap to nearby bed: no furniture, every actor lying, kneeling or on all fours; the
Studio picker's "Works on bed or floor" filter; lying first), `previewed`,
`include_transitions`, `limit` (max 500), `offset`. With no filter it lists every installed scene.

### scene_info
```json
{"scene": "OStim2PStandingHugMF"}
```
```json
{ "id": "OStim2PStandingHugMF", "pack": "OStim2P", "mod": "OStim Standalone", "base": true,
  "description": "The man stands behind the woman, wrapping both arms around her torso with his hands pressed flat against her back.",
  "description_from": "ostimnet", "intent": "platonic",
  "slots": [{ "slot": 1, "sex": "M", "type": "npc", "dominant": true }, { "slot": 2, "sex": "F", "type": "npc", "dominant": false }],
  "slots_in_words": "Man + Woman", "furniture": "none", "actions": [{ "type": "hug", "actor": 0, "target": 1 }],
  "tags": [], "actor_tags": [["standing"], ["standing"]],
  "roles": ["actor 0 (the man): stands; does hug → actor 1", "actor 1 (the woman): stands"],
  "moves_to": [{ "id": "OStim2PStandingHoldingMF" }, { "id": "OStim2PStandingCuddleHoldingHeadMF" }, "..."],
  "moves_from": ["OStim2PStandingCuddleHoldingHeadMF", "OStim2PStandingHoldingMF", "..."],
  "length": 2, "speeds": 1, "preview": true }
```
`roles`: each actor slot (actor 0 is the first) in plain words from the scene data: the pose from the actor tags
(sits, lies on the back, kneels, is on all fours...), who is on whose lap or on top (`ontop` / `onbottom`), facing
away, who sets the pace (the action's performer, else its actor) and, here, the actions each one does. For
OStimChair2PSittingOnLapMF: "actor 0 (the man): sits on the chair, actor 1 on the lap", "actor 1 (the woman): kneels
on actor 0's lap". `find_scenes`, `next_scenes` and the `scene_shows` of an `add_beat` reply give the short form.
`"scenes": [...]` takes up to 20. `"names": ["Ralof", "Lydia"]` names the actors in slot order in the description.
`description_from`: `ostimnet` (written for the scene), `inherited` (from a scene with the same animation) or `auto`
(built from its actions and tags).

### next_scenes
```json
{"scene": "OStim2PStandingHugMF", "fits_story": {"pack": "doc-session", "story": "mymod-lydia-walk"}}
```
Reply: `{ scene, moves_to: [{ id, slots, furniture, actions, intent?, positions?, desc, via? }], moves_from: [...] }`
(`desc`: about 90 characters; `via`: the transition OStim plays on the way). A story can also jump to any scene with
the same actors and furniture.

### scene_words
```json
{"kind": "actions", "pairing": "MF", "min": 5}
```
```json
{"scenes":5120,"actions":{"vaginalsex":2410,"holdinghip":1206,"kissing":388,"...":0}}
```
The names the installed scenes use, with how many (non-transition) scenes use each: `actions`, `tags`, `actor_tags`,
`positions`, `intents` (`kind`, default `all`). `pairing` and `furniture` count only the scenes that fit; `min` drops
rare ones. Use these names in `find_scenes`.

### list_characters
```json
{"query": "lydia"}
```
```json
{ "source": "the mock's fixture list (spec/api-fixtures/characters.json; the game is not running: start it for every character)",
  "characters": [{ "id": "Skyrim.esm|0A2C8E", "name": "Lydia", "female": true, "race": "Nord" }] }
```
Without the game it also reads the load order's plugins (the NPC records, offline, cached in `out/cache`), so any
named character of any mod is found; with the game running the live list comes first. Matching is loose (part of a
name, any order).

### find_places, find_quests, find_dialogue
Read-only lookups in the same offline index of the load order:
- `find_places {"query": "jorrvaskr"}` → locations (LCTN) with their ids, for a start's `where.places`.
- `find_quests {"query": "golden claw"}` → quests with their ids; one result lists every stage with its journal text,
  for `startsAfter` and to know what happened.
- `find_dialogue {"npc": "Camilla"}` or `{"quest": "<id>"}` (and `query`, `first`, `limit`) → the existing lines
  of a character or a quest, the `first` plugin's lines first. Read them before extending a mod so new lines match its
  voice, names and events.

### list_actor_types
`{}` → `[{ "type": "npc", "words": "Human" }, { "type": "troll", "words": "Troll" }, ...]`: slot types for
creature pairings (`[{"sex": "F"}, {"type": "troll"}]`) and the `actor_type` of a quest's creature actor.

### would_play
```json
{"pack": "doc-session", "story": "mymod-lydia-walk", "player_sex": "F", "actors": [{"name": "Lydia"}]}
```
```json
{ "plays": false, "version": "mymod-lydia-walk", "route": "Play list (the overlay's Play button)", "reason": "sexes",
  "detail": "the actors (Woman + Woman) don't fit this version (Man + Woman) in any order",
  "fix": "no version fits these actors: add a version for them (new_story {\"version_of\": ..., \"pairing\": ...})",
  "actors": ["Lydia (F)"],
  "routes": [{ "how": "Play list (the overlay's Play button)", "plays": false, "reason": "sexes", "...": "..." },
             { "how": "A mod starts it (StartScript / CheckScript)", "plays": false, "reason": "sexes", "...": "..." }],
  "toggles": [] }
```
The game's checks, as the Studio's Play mode runs them: cast, version choice, scenes, flags, hour. Game state it
can't see passes unless `"fail": ["<toggle key>"]` names it (the keys are in `toggles`). Also `flags`, `hour`,
`busy`, `player_type`, and per actor `id`, `sex`, `type`.

| Field | What it is |
|---|---|
| `plays`, `version`, `reason`, `detail` | the verdict of one route: the one named in `route` |
| `route` | the route the verdict is from: the first route that plays, else the one that got furthest. Its text is that route's `how` |
| `routes` | every route the story has, each with its own verdict |
| `routes[].versions` | (a story with versions) every version and its first failing check |

"Got furthest" means: a version that fits the actors but fails a requirement (`flags`, `hour`, ...) beats one whose
actors don't fit (`sexes`). So with a flag unmet, `reason` is `flags`, not `sexes` from another version or route.
On the Play list route the actors keep the running scene's slots; the tool takes the player first, then the actors
as listed. A version that fits them only in another order says so in its `detail`.

`"choices": [1, "Kiss her", {"climax": "lydia", "at": "bed"}]` (or `"walk": true`) also plays the story through as a
player would and adds `walk`: the `path`, and per beat its `effects` in words ("Lydia: takes off top", "Face: kiss",
"Excitement: Lydia 40, Player 30", "Climax held for Player", "Plays the sequence <id> (continues by itself)", "Moves
to a bed (story <id>)"), the lines' `faces`, the `choice` taken, `climax` results and the flags it `sets`. A choice is
its index (0 = the first), its text or the beat it goes to; `{"climax": who}` makes that actor climax at the beat
reached (or at `"at"`): the beat's `onClimax`, then the story's, unless the story holds their climax. At a choice with
none left the walk takes the first and says so in `notes`.

### Scene assets

The scene's props and furniture must exist for the player. Prefer scenes without optional assets, give a compatible
fallback, or declare the dependency under `requires` in `pack.json`. For example, `LeitoLesbianDildo2-1` needs
`SLAL_AnimationsByLeito.esp` enabled for its toy. A scene can be installed and still have an invisible prop.

`find_scenes` and `scene_info` return known prop plugins, mesh providers and body needs in `asset_requirements`,
alongside `furniture`. `check` and Studio's Check panel warn on the primary scene and fallback candidates.
Check groups undeclared prop plugins and mesh providers, with a count and a list of the affected beats. Studio
keeps the individual beat markers. Declare a plugin with `detect.plugin` (a filename or a list) or a mesh provider by `name`.
The Anub and Billyy prop plugins also count as declared when the matching animation pack is listed with its
`Anubs` or `Billyy` scene prefix and has no explicit plugin detection. Leito's prop plugin needs its own declaration.
Generic body setup produces a single pack note. A known body requirement such as 3BA, HIMBO or The New Gentleman,
or any requirement with `"kind": "body"`, addresses that note. Specific equipment such as a strap-on stays on its beat.
OStim starts the story using its usual placement and actor order. If the opening needs a missing prop plugin,
OStim VN logs the scene and plugin names. Once the thread is running, the Director checks authored fallbacks in
order against the live actors, furniture and scene requirements. It uses the first eligible scene with its prop
plugins loaded. The original opening can appear before that move.

The index is generated on your PC from animation registrations and ANIO records, and is not part of either repo.
The Studio reads it from the installed OStim VN mod, else from your ostimvn-core checkout (`coreRepo`); without it the
prop and furniture warnings are off. To make it from the configured MO2 profile, in ostimvn-core set
`HOUSECARL_MCP` or pass `--housecarl <exe>`:

```text
python tools/check-scene-assets.py --housecarl <exe> --generate data/OStimVN/scene-assets.json --provider "<MO2 folder>=<public mod name>"
python tools/check-scene-assets.py --profile "<MO2 profile>" --housecarl <exe> --pack <story-pack-folder>
```

Repeat `--provider` for each optional mesh provider you want named in the distributed index.
The second command reports broken assets and lists the beats using them. Pack scans use Node to parse explicit
equips with the same rules as Studio. An available mesh from an optional
provider appears as an advisory dependency. Omit `--pack` to scan all installed scenes, or add
`--stories-file <file>` with a JSON array of IDs to limit a pack scan to a release. Add `--json` for structured output.
The audit checks strap-on meshes for scenes and explicit equips, and checks The New Gentleman when present. houseCARL must be set to the same profile.
The scan reads MO2 and houseCARL without running Skyrim. Index coverage depends on the installed packs and their
animation lists. The game can still use a different mesh provider or body preset.

### critic

The last step, when `check` and `would_play` are clean: a review brief for a finished story. Reply: Markdown with the
critic rules (the same text as `guide {"topic": "critic"}`), what the user asked for (`request`), the story as a reader
sees it (every line in full, each beat's scene with its description and roles, the effects, the choices and where they
lead) and the checker's items. The tool makes no model call: the AI reads the brief, best a fresh agent (a subagent)
rather than the one that wrote the story, and tells the user what it found. What the user asked for is in scope and
is judged like any other feature. **The user decides**: what they asked for overrides the critic, and the AI changes nothing they
told it to keep. Only a broken mechanic (a check error, a branch nobody can reach) is fixed without asking.

`{"pack": "my-stories", "story": "mymod-evening-walk", "request": "a slow romantic evening with Lydia, a warm ending"}`.
Leave out `story` for the first six stories of the pack. An unknown pack or story is refused with the fix. The full
benchmark version of the rules is `tools/mcp-bench/judge-rubric.md`.


### diff_text / apply_review

The `osv-studio` stdio server and `tools/osv-studio.js` expose the
[prose review workflow](script-text.md#review-a-prose-pass).

- `diff_text` takes `pack` and optional `base` (Git revision, defaults to HEAD) or `base_dir`
  (another pack). Optional `stories` selects exact script IDs from either side, and `lang`
  selects a language. The reply is the generated Markdown.
- `apply_review` takes `pack`, `diff` (the complete Markdown returned by `diff_text`), and
  `verdicts` (Markdown with `### N` headings and KEEP, REVERT or TWEAK actions). Use
  `dry_run: true` to preview the changes and errors.

For a pack outside the Studio folders, pass its absolute path. Saving a review to an external
source pack requires Git to track its pack metadata and the scripts being edited. The tools use
the pack's own repository for the Git base.

### export_text / import_text
```json
{"pack": "doc-session", "stories": ["mymod-lydia-walk"]}
```
returns the script text (`docs/script-text.md`) in the pack's main language; `"lang": "de"` exports for a
translation (`"source"`: the language to translate from, default the main language; a translation whose main text
changed since is marked `# changed`).
```json
{"pack": "doc-session", "text": "# OStim VN script text v1 | language: en\n== script mymod-lydia-walk\n...", "dry_run": true}
```
merges it back, refused with the importer's report when the text is broken or the result has new check errors. A
translation import records the texts it filled as translated from today's main text (`pack.json` `translatedFrom`).

### list_translations / set_translations
A pack is written in one main language (`pack.json` `"language"`, default `en`; `list_packs` shows `language` and
`translations`, the other languages its texts have). Translating into another language:
```json
{"pack": "doc-session", "lang": "de"}
```
```json
{ "pack": "out/studio/doc-session", "main_language": "en", "lang": "de", "total": 3, "done": 0, "missing": 3,
  "outdated": 0, "other_languages": [],
  "texts": [{ "key": "mymod-lydia-walk/title", "where": "mymod-lydia-walk title", "source": "A walk with Lydia",
              "status": "missing" },
            { "key": "mymod-lydia-walk/meet/line/1", "where": "mymod-lydia-walk beat meet line 1 (lydia)",
              "source": "You're quiet tonight, {player}.", "status": "missing" }, ...] }
```
`"status": "all"` lists the done ones too. `"story"` limits the list to one story and its versions. A status is
`missing` (the game shows the main language), `outdated` (the main text changed after it was translated) or
`done`. Outdated rows include `previous_source` when the previous text is available. Missing translations are
never check problems.
```json
{"pack": "doc-session", "lang": "de", "texts": {"mymod-lydia-walk/title": "Ein Spaziergang mit Lydia",
 "mymod-lydia-walk/meet/line/1": "Du bist still heute Abend, {player}."}}
```
sets them (only that language's words; `""` removes a translation). `"confirm": ["<key>"]` keeps an outdated
translation that still fits. Refused for the main language, an unknown key, or placeholders that differ from the
source.

### Quests: list_quests, new_quest, edit_quest, add_actor, add_start, preview_quest, export_esp

A pack's quests (`quests.json`, `docs/quests.md`): the same model, checks and words as the Studio's Quests step. Every
quest tool writes `quests.json` whole and sets `"api": 2` in `pack.json`; a change that adds a check error is refused
(`"allow_errors": true` keeps it). `check` on a whole pack includes the quest items. Actors are given by name, by a
key from `list_quests`, or by character id; a new name is looked up like `list_characters` (its `ref` is kept for the
map marker). An actor is a human, or a creature with an OStim actor type (`actor_type` in `add_start`; a character the
game lists with `"creature": true` gets its type from its race when an installed type matches). `list_quests` gives
each actor's `kind`: `"human"` or the type. `add_actor` adds or changes one: a character (`npc`, `name`,
`actor_type`, `female`), or anyone of a kind:

```json
{"pack": "my-stories", "key": "atronach", "name": "Any flame atronach", "actor_type": "atronachflame",
 "match": {"races": ["Skyrim.esm|0131F5"], "keywords": [], "except": ["ember"], "followers": false}}
```

```json
{"pack": "my-stories", "quest": "trust", "title": "Lydia's Trust", "plugin": "MyStories_Quests.esp",
 "stages": [{"stage": 10, "journal": "Lydia has been quiet.", "objectives": [{"text": "Talk to Lydia", "target": "Lydia"}]},
            {"stage": 20, "journal": "We talked.", "complete": true}]}
```
`new_quest`: the quest (and `quests.json` when the pack has none; `plugin` defaults to `OSVQ_<PackId>.esp`).
`edit_quest`: `set` (`title`, `type` side/misc, `starts_with_game`), `stages` (the whole list; objectives keep their
numbers when their text stays), `add_stage`, `remove_stage`, `remove_start`, `plugin`, `delete`.

```json
{"pack": "my-stories", "quest": "trust", "id": "evening", "npc": "Lydia", "say": "The sun is down. You wanted to talk?",
 "reply": "I did.", "story": "mystories-evening", "refuse": "Not now.",
 "when": {"stage": 20, "hour": [18, 4], "follower": true, "flags": {"mystories.talks": ">=1"}, "pairing": "MF"},
 "on_end": {"stage": 30, "flags": {"mystories.talks": "+1"}}}
```
`add_start` replies with the start in words, the dialogue conditions the plugin gets, and its check items.
For Talk to starts, `topic_priority` (0?100) overrides the order in the dialogue menu. Higher numbers appear first.
The default is 60 for story starts and lines beginning with `[VN]`, and 50 for other dialogue. When replacing a start,
omit the field to keep the override or pass `null` to restore the default.
`"replace": true` replaces a start with the same id (it keeps its form ids). `pairing`: `any`, `MF`, `FF`, `MM` (any
case); `hour` also as `"18-4"`.

```json
{"pack": "my-stories", "quest": "friends", "id": "warm", "npc": "Ember", "actor_type": "atronachflame", "how": "spell",
 "spell": "Warm your hands", "stories": ["mystories-warm", "mystories-sparks"], "pick": "menu", "refuse": "Ember drifts away.",
 "when": {"stage": 10}, "on_end": {"stage": 20}}
```
A Cast a spell start (`"how": "spell"`, the default with a creature: creatures have no dialogue menu): the player gets
a lesser power named `spell` while the quest runs and casts it at the actor. An Interact start (`"how": "interact"`,
`prompt`) puts a prompt on the actor in place of Talk instead; prefer the spell, which can't clash with other mods'
prompts. With a creature, `pairing` is the player's sex: `any`, `M`, `F`. A Talk to start with a creature is refused.
`stories` with `pick` `"first"` (default) plays the first that can play; `"menu"` lets the player choose from those
that can (the overlay's story menu).

```json
{"pack": "my-stories", "quest": "inn", "id": "arrive", "how": "event", "on": "arrive", "npc": "Lydia",
 "story": "mystories-inn", "when": {"stage": 10, "where": {"places": ["inn"], "near": 1500, "sneaking": false}},
 "on_end": {"stage": 20}}
```
An event start (`"how": "event"`) needs no click: `on` is `"arrive"` (the player comes to a new place), `"wake"`
(wakes up) or `"hour"` (with `at`, 0-23). `npc` is optional; without one only a story for the player alone plays.
`when.where` works on every start: `places` (inn, home, city, dungeon, ... or a location id), `indoors`, `sneaking`,
`riding`, `fighting`, `near` (units), `weather`. `preview_quest` takes `"where": {"place": "inn", "indoors": true}`
for where the player is.

```json
{"pack": "my-stories", "quest": "blood", "id": "show", "npc": "Farkas", "say": "You said you'd show me something.",
 "reply": "Not here.", "story": "mystories-show",
 "when": {"stage": 20, "form": "human", "quests": {"Skyrim.esm|06E803": ">=200"}},
 "on_end": {"stage": 30, "transform": {"npc": "Farkas", "into": "werewolf", "back": true,
   "requires": {"property": {"quest": "Skyrim.esm|04B2D9", "script": "CompanionsHousekeepingScript", "name": "FarkasHasBeastBlood", "value": true}}}}}
```
`when.form` (`"human"`, `"werewolf"`) is the actor's current form; `when.quests` and `when.globals` take the game's
or another mod's form ids. `on_end.transform` turns the actor (OStimVN.dll, `docs/quests.md`, "Transform"), with
`back` (turn back after their next story) and `requires` (a quest's stage, a global, a script property);
`on_end.turn_back` turns an actor back. `endings` adds end effects per end beat of the story, on top of `on_end`:
`{"warm": {"stage": 40, "affection": {"Lydia": "+1"}}, "cold": {"stage": 50}}` (a stage and journal per ending; kept
when a `replace` leaves it out, `{}` removes it).

```json
{"pack": "my-stories", "quest": "trust", "id": "again", "npc": "Lydia", "say": "Sit with me a while?", "reply": "Gladly.",
 "story": "mystories-evening", "cooldown": "24", "when": {"stage": 30}, "on_end": {"affection": {"Lydia": "+1"}}}
```
`cooldown`: `"once"` (never again after its end) or game hours until the start shows again (`"24"`: once a day).
`on_end.affection` raises (`"+1"`), lowers (`"-1"`) or sets (`3`) an actor's affection (0 to 100; the player sees
"Lydia liked that."); `when.affection` (`">=3"`) tests the start's actor. `add_actor` with `"affection": {"ranks":
{"friend": 3, "confidant": 6, "lover": 10}}` also raises the vanilla relationship rank (only raises unless `"lower":
true`; `"quiet": true` hides the notices).

```json
{"pack": "my-stories", "player_sex": "M", "hour": 20, "followers": ["Lydia"], "flags": {},
 "talk": [{"quest": "trust", "start": "word"}, {"quest": "trust", "start": "evening", "result": "end"}]}
```
`preview_quest` plays the quests as a new game: after each talk, every line (`say`), spell (`spell`) and prompt
(`prompt`) with `shown` or `why_not`, the actor's `form` when not human, the version its story would play now (`plays`;
a menu start's `menu` lists the stories that can play), the log and the journal (entries, objectives `shown` /
`done`). `result`: `end` (default), `stopped` (the scene ended first: nothing changes), `refused`; `choose`: the story
picked from a menu; `choices`: the story's choices, as in `would_play` (the step's `story` is the walk: path, effects,
choices, flags; the flags its beats, choices and end set apply before the quest's `onEnd`, as in game); `{"wait": 24}` in the list lets game hours pass (a cooldown runs out). `game` sets what the quests read from the game outside the mod: `{"Skyrim.esm|06E803": 200}` (a
quest's stage or a global), `{"Skyrim.esm|04B2D9:CompanionsHousekeepingScript.FarkasHasBeastBlood": true}` (a script
property); unset, a stage or global is 0 and a property fails.


`export_esp {"pack": "my-stories"}` writes the plugin and `SEQ/<plugin>.seq` to the pack's mod folder (the folder
above `OStimVN/scripts/<pack>` for `examples/`, else `out/studio-mods/<pack id>/`), saves the form ids to
`quests.json` and replies with the records and the lint (`"clean"`). Refused while the quests have check errors.
`"dry_run": true` builds and lints only.

#### Summon effects

Pass `summon` to `add_start` to place actors before the cast check. Use `on_end.summon` or `endings.<beat>.summon`
to place them after a story. Each location accepts one object or an array of up to four. Summon uses API 4 and the
quest tools raise the pack's minimum API when saving.

Use `edit_quest` to change only these effects on an existing start. For example:

```json
{"pack":"my-stories","quest":"lantern","start":"summon-and-watch","summon":{"base":"Skyrim.esm|0204C0","as":"flame","at":"lydia"}}
```

With `edit_quest`, use `"summon": null` at the location you want to clear. An `add_start` replacement keeps
omitted summon fields on the start, its common ending and any retained ending beats.

To check a summon start's cast in `would_play`, pass the story alongside `quest` and `start` and omit `actors`.
Use `preview_quest` to simulate the conversation and see who appears and what changes after each ending.

### new_oneoff: a one-off story quest in one call

`new_oneoff {"pack", "story", "title", "npc", "player_sex", "say", "reply", "refuse", "hour", "where", "after_quests"}`
makes what a one-off needs through the tools above: a misc quest (stage 10 running, 20 done), a `[VN] ...` Talk to line
on the actor (shown for the player's sex and the other quests' stages in `after_quests`; `follow: false`), and a story
skeleton `start` (choices accept / decline) → `accept` → `after`, `decline` ending at once. `hour`, `where` and
`nearby` go on the story's `requires`, so outside them the line still shows and the actor says `refuse`
(`"dialogueRefusals": true`). Declining keeps the line for later: only the ending `after` sets stage 20
(`"decline": false` drops the choice and completes on any end). Fill in the TODO lines and add beats with
`add_beat {"after": "accept"}`; then `check`, `would_play`, and `preview_setup` for a test in game.

### preview_setup: the game state for a test

`preview_setup {"pack", "story"}` (Node server only) prints the console lines that make a story startable: `set
gamehour to <h>` inside the hours, `setstage <quest> <n>` for the other quests' stages (and the start's own quest when
it isn't at its first stage), `OSVCall flag`, `player.moveto <actor>`, `prid` / `moveto player` for the rest of the cast,
then `OSVCall start <story>`. Form ids are the console's, from the profile's load order (light plugins as `FE...`). The
gate is the story's `requires` plus the `when` of the quest start that plays it. Refused, with every reason, when the
hours can't overlap, a quest isn't in the load order, or someone has no known placed reference (the running game's
character list has them; `add_actor` takes `"ref"`). In game, `OSVCall setup <story>` does all of it in one command
and starts the story through its quest start (docs/api.md).

### install_pack: into MO2 as a new mod

`install_pack {"pack", "replaces", "why", "dry_run": false}` (Node server only; `tools/install-pack.js`, or
`tools\install-pack.ps1 -Pack <id> -Replaces "<old (Claude) mod>" [-DryRun]`) installs a pack as a NEW mod folder
`<pack name> (Claude)`: the pack in `OStimVN/scripts/<pack folder>`, its plugin and SEQ exported fresh (the form ids
go back to the source `quests.json`), the mod at the top of its separator's group in `modlist.txt` (default
"One-off stories (Claude)", made at the top when missing) and the plugin in `plugins.txt` / `loadorder.txt`. Each
profile file keeps its encoding, BOM, line endings and final newline; only the changed lines change. `replaces`
disables an older `(Claude)` mod and its plugins (`remove_replaced`: its folder moves into the backup). First a
snapshot of `profiles/` (without `saves`) and `ModOrganizer.ini` goes to `<backups>/<yyyyMMdd-HHmm>-<pack>-install`
with an `undo.ps1`; last an entry (what, why, undo) goes to the changelog. Refused while MO2 or the game runs from
the instance or the game folder, and for a mod name without `(Claude)`. `dry_run` defaults to true in the MCP tool.
Paths: `local.config.json` `mo2`, `profile`, `gameRoot`, `backups`, `changelog`. Tested on a fake instance by
`node tools/test-install-pack.js`.

## A worked session: the player and Lydia

The user says: "Make a short story for the player and Lydia." These are the calls a model makes (replies shortened).

1. `guide {"topic": "rules"}`: the rules.
2. `list_characters {"query": "lydia"}` → `Skyrim.esm|0A2C8E`, female.
3. `find_scenes {"pairing": "MF", "furniture": "none", "actions_any": ["hug", "holdinghand"], "pack": "base"}` → among
   others `OStim2PStandingHugMF`, `OStim2PStandingHandHoldingLowMF`; `OStim2PStandingApartMF` and
   `OStim2PStandingHoldingMF` come from `ostimvn-core/docs/resources.md`.
4. `new_story` (as above): pack `doc-session`, id `mymod-lydia-walk`, partner `Lydia`, start beat `meet` →
   `ok`, 0 errors.
5. `add_beat {"pack": "doc-session", "story": "mymod-lydia-walk", "id": "talk", "after": "meet", "scene":
   "OStim2PStandingHoldingMF", "lines": [...]}` → `meet -> talk -> END`.
6. `set_choice {... "beat": "talk", "prompt": "What do you say?", "text": "Hug her", "next": "hug", "new_beat":
   {"scene": "OStim2PStandingHugMF", "lines": [{"who": "player", "text": "About this."}]}}`.
7. `set_choice {... "beat": "talk", "text": "Take her hand", "next": "hands", "new_beat": {"scene":
   "OStim2PStandingHandHoldingLowMF", "lines": [{"who": "player", "text": "About you."}]}}`.
8. `add_line {... "beat": "hug", "who": "lyda", ...}` → refused: `who 'lyda' is not a speaker ... use one of: player,
   partner, partner2, narrator, lydia`. The model retries with `"who": "lydia"` → ok.
9. A slip: `edit_beat {... "beat": "hands", "set": {"scene": "OStim1PStandingM"}}` → refused:
   ```
   ERROR: refused: this would add 1 check error (nothing was written):
   - script 'mymod-lydia-walk' beat 'hands': scene 'OStim1PStandingM' has 1 actor; the pairing 'Man + Woman' needs 2: OStim can't move a thread to it
     FIX: pick a scene that fits: find_scenes {"fits_story": {"pack": "out/studio/doc-session", "story": "mymod-lydia-walk"}}, then edit_beat {..., "beat": "hands", "set": {"scene": "<id>"}}
   ```
10. `check {"pack": "doc-session", "story": "mymod-lydia-walk"}` → `{"ok": true, "errors": 0, "warnings": 0}`.
11. `would_play {... "player_sex": "M", "actors": [{"name": "Lydia"}]}` → `"plays": true`, version `mymod-lydia-walk`.
12. `critic {"pack": "doc-session", "story": "mymod-lydia-walk", "request": "a short story for the player and Lydia"}`
    → the review brief; a fresh agent reads it and tells the user what it found.

The file it wrote, `out/studio/doc-session/mymod-lydia-walk.json`:

```json
{
  "mymod-lydia-walk": {
    "title": "A walk with Lydia",
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road out of Whiterun is empty this late." },
          { "who": "lydia", "text": "You're quiet tonight, {player}." }
        ],
        "next": "talk"
      },
      "talk": {
        "scene": "OStim2PStandingHoldingMF",
        "say": [
          { "who": "player", "text": "Just thinking." },
          { "who": "lydia", "text": "About what?", "emotion": "shy" }
        ],
        "prompt": "What do you say?",
        "choices": [{ "text": "Hug her", "next": "hug" }, { "text": "Take her hand", "next": "hands" }]
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "player", "text": "About this." },
          { "who": "lydia", "text": "Then think a little longer." }
        ],
        "end": true
      },
      "hands": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [{ "who": "player", "text": "About you." }],
        "end": true
      }
    }
  }
}
```

Next steps: play it in the Studio (`tools\ui-serve.ps1`, http://127.0.0.1:8777/dev/studio/, the mod
`out/studio/doc-session`), export it as a mod there, or move it into a pack of your own mod.

## Watch stories (API 3)

A watch story is an NPC-only scene the player watches (`ostimvn-core/docs/api.md` section 12). `new_story` does not take an NPC-only cast yet: make the story
with its first NPC as `partner`, then `edit_story {"set": {"watch": true, "pairing": "FF", "cast": {"lydia": {"id": "..."}, "aela": {"id": "..."}},
"setup": {"positions": ["aela", "lydia"]}}}` and `check`: the checker reports every player reference (cast, positions, per-actor fields)
and `leave` outside an end beat. Beat endings: `"end": true` (the scene stops), `"end": true, "leave": true`, and
`"then": {"story": "...", "join": true}`. `would_play` takes the NPCs in the thread as its actors. The player is outside a watch story until a Join.

### Watch from a seat, and swap places (API 5)

A watch story can seat the player in a chair or on a bench near the actors (`docs/reference.md` section 10;
`docs/recipes.md` recipe 12). The tools:

- `edit_story {"set": {"setup": {..., "seat": {"who": "player", "furniture": "chair", "scene": {"M": "...", "F": "..."}}}}}`;
  `find_scenes {"seat": "M"}` (or `"F"`, or `true`; with `"furniture": "bench"` for bench-only) lists seat scenes.
- `add_beat` / `edit_beat` take `"focus": "main" | "seat"` (the camera; default `main`, the actors) and `"seat"`
  (`{"scene", "speed", "climax": "now", "undress", "dress"}`, or a scene id).
- `new_story {"swap_to": {"from": "<watch story>", "role": "farkas", "beat": "<end beat>"}}` makes the story after a
  swap (the same cast, the watch's pairing with the player in farkas's place, `setup.seat.who` farkas, trigger
  `quest`) and gives the end beat `"then": {"story": ..., "swap": "farkas"}`. `edit_beat` takes `then.swap` too.
- `would_play` on a seated watch adds `seat` (the free-seat and no-seat outcomes; `"fail": ["seat"]` plays the
  second) and `swap` (per swap ending: does the next story take the actors with the player in the leaver's place,
  which version, and the other sex's verdict).
- Saving raises the pack's `api` to 5. `check` reports a missing version per player sex (warning) or for both (error).

With the next OStim VN core on OStim 7.5.2a, set `"climax": "now"` on the sex beat and use `next`, choices
or `onClimax` to continue to an afterglow with dialogue before the end beat. Other OStim builds may end the
scene right after the climax. The current beat stays readable. Next closes the story without completing it
unless it was already on an end beat.

## Apply in-game review notes

Generate the [review report](review-notes.md#process-notes-in-bulk) for the tester's notes folder and the authored
pack. Open each affected story and pairing version with the Studio tools. Match the beat and source text, using
the recorded index and captured route when the same line appears more than once. Verify any target marked
**Ambiguous, needs review** before editing it. Apply the agreed changes with
the Studio's story editing tools, then run `check`, `would_play` and `critic` as usual. After verifying a fix, run
`node tools/notes-report.js --notes <folder> --resolve <id>` to append its resolved status. The report's coverage
section can guide the next playthrough.
