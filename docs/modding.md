# Modding OStim VN

How to add things to OStim VN: scenes with dialogue (scripts), trigger lines, characters and portraits, translations.
It is written for AI models working in this repo, and works as a guide for people too. Paths, ids and lookups are in
`ostimvn-core/docs/resources.md`. Writing stories (script packs) is in its own docs: start at `ostimvn-core/docs/README.md`
(`writing-stories.md` the tutorial, `reference.md` every field, `recipes.md` complete examples). Portrait packs:
`ostimvn-core/docs/packs.md`. Story mods (quests, gating, Papyrus, saves): `ostimvn-core/docs/api.md`.

## Before you start

- **No edits in other mods' folders** (`<MO2 instance>\mods\*`). Work in this repo, then stage and install
  (`ostimvn-core\tools\stage.ps1`, `ostimvn-core\tools\install.ps1`; the paths come from `local.config.json`, see the README). Back up your MO2
  profile before you change it.
- **Check UI changes with screenshots** (`tools\ui-shot.ps1`) at 2560×1440 and 1920×1080 before you call them done.

## What goes where

| You want to… | Edit | Format |
|---|---|---|
| Add a scene with dialogue and choices | a script pack in your own MO2 mod's `OStimVN/scripts/<pack>/` | `writing-stories.md`, `reference.md` |
| Tie a script to a character, a quest or game state | the script's `cast`, `trigger`, `requires` | `reference.md` |
| Give stories a quest (journal, objectives, a line to pick when talking to someone), no code | the pack's `quests.json` (the Studio makes the plugin on Export as mod) | `quests.md` |
| Hook stories into another mod's quests and people | `quests.json` `extends` | `extend-a-mod.md` |
| Start a script from your own quest or dialogue | Papyrus `OStimVN.StartScript…` | `api.md`, `examples/` |
| Add lines for scenes without a script | `ostimvn-core/overlay/data/lines.js` | trigger lines, below |
| Translate dialogue | the same files: `text` becomes `{ en, ru, … }` | `recipes.md` recipe 8; new languages below |
| Add portraits for a character | a pack: `ostimvn-core/packs/<pack>/` (built in) or a separate MO2 mod | `packs.md` |
| Add an emotion to the Characters page's list | `ostimvn-core/overlay/data/portraits.js` → `emotions` | any file name works as an emotion anyway |
| Add a language name or the word for "and" | `ostimvn-core/overlay/js/i18n.js` → `NAMES`, `WORDS`, `GAME` | |
| Add a UI preview state | `ostimvn-core/overlay-dev/scenarios.js` | header of that file |

There is no build step for the page: plain JS files are loaded by `ostimvn-core/overlay/index.html` in order. They are data first
(`ostimvn-core/data/*.js`), then `js/i18n.js`, then the rest. Scripts come from the DLL (`Data/OStimVN/scripts/`) in game, and from
the Studio's server, `tools\ui-serve.ps1` (the dev test pack `ostimvn-core/tests/packs/ostimvn/` and the examples' packs), in the browser.

## Write a script (a scene with dialogue)

Writing stories has its own docs. Start at `ostimvn-core/docs/README.md`:

- `docs/writing-stories.md`: the tutorial, from an empty pack to a story that plays in game.
- `docs/reference.md`: every field (beats, lines, choices, cast, pairing, versions, setup, requires, flags).
- `docs/rules.md`: the rules in one page. `docs/errors.md`: every checker message and its fix.
- `docs/recipes.md`: complete packs (two people, versions, creatures, three people, choices, flags, Papyrus,
  translation, portraits).

OStim VN ships no story pack; the dev test `osvdev-basic` is in `ostimvn-core/tests/packs/ostimvn/` (dev installs only); new stories go in their own packs.
Director errors (a missing beat, a move that never arrives) go to `OStimVN.log` as `director: …`.

## The Studio

The Studio edits script packs and plays them over a 3D preview of the scenes, without the game. It is a separate
download, not part of the mod. **New to it? Open the Studio and follow the guide**: the first launch asks whether you
work with an AI assistant or by hand, and the guide builds your first mod with you, step by step (Guide in the top bar
starts it again). In the Studio a pack is called a **mod** and a beat a **scene step**; the files keep their names.

- **Home** (every launch): Create a mod (a name is all it needs), Start from an example (an editable copy), your
  mods, the scene scan and the AI link. The top bar shows the open mod (its menu has Mod settings, Import / Export
  text, Export as mod) and the steps **1 Quests › 2 Stories › 3 Play**.
- **With an AI assistant**: the Studio is an MCP server for AI apps (OpenCode, Claude, Cursor, any MCP app). Their
  changes land in the open mod as you watch, each one an undo step; the AI panel lists them. Setup in
  [docs/mcp.md](mcp.md#the-studio-app-as-the-mcp-server). The AI finishes with `check`, `would_play` and the
  `critic` review; you decide what to change. Which model: [docs/mcp-models.md](mcp-models.md).

- **The app (`OStimVN-Studio-<version>.7z`):** one portable program, `OStimVNStudio.exe` (Windows 10 / 11; it uses the
  system's WebView2 runtime and says so with a download link if it is missing). Install the archive in MO2 like any mod
  (it puts the exe in `Tools\OStim VN Studio\`), then add it as an MO2 executable, like BodySlide: the executables
  menu (the gears next to **Run**) > **Edit Executables** > **+** > **Add from file**, pick
  `mods\<the Studio mod>\Tools\OStim VN Studio\OStimVNStudio.exe`, **Apply**, then run it from MO2's Run list.
  - **Run from MO2** (best): the exe sees the game's `Data` folder through MO2's virtual file system, with every enabled
    mod of the profile you run, and reads the scenes, actor types, furniture types and animations from there. The
    setup has nothing to ask but the scan.
  - **Run on its own** (double-click): it looks for MO2 (the global instances in `%LOCALAPPDATA%\ModOrganizer`,
    portable ones in the usual folders, or a folder you browse to), reads its `ModOrganizer.ini` for the mods and
    profiles folders, and lets you pick the profile. It only reads MO2, and says "Run it from MO2 for the best
    results". A game folder a mod manager deploys into (Vortex) works too: pick its `Data` folder.
  - **The scan** (first start, and Settings > Rescan): the installed OStim scenes and actor types, and the 3D previews
    (every installed scene, only base OStim's, or none). The previews are decoded from your own files by
    `tools/osv-anim` (linked into the app) and stay on your PC. Creatures whose skeleton is only in the game's BSAs get
    no 3D preview.
  - **Where things go:** the app writes nothing next to the exe (run from MO2, writes into `Data` would land in MO2's
    overwrite folder). Its settings, your packs, the previews and the WebView2 profile are in
    `%LOCALAPPDATA%\OStimVN Studio`; exported mods go to `Documents\OStim VN Studio\mods`. The examples that come
    with it are read-only: **Mod menu > Copy to my mods** (or Home > Start from an example) makes an editable copy.
  - **Export as mod** then **Install into MO2** copies the export into MO2's mods folder as a new mod (when the app
    knows the folder: run from MO2, or picked in Settings). It never overwrites another mod: a name that is taken gets
    a "name (2)" offer, and only a mod the Studio installed itself can be updated. Press F5 in MO2 and tick it.
  - `OStimVNStudio.exe --serve` runs the server without a window (`--port`, `--state <folder>`); inside a checkout of
    this repo it uses the repo's packs and roots, like `tools\ui-serve.ps1` (dev mode, `app/`).
- **The browser version (`tools\ui-serve.ps1` in a checkout of this repo: the app's server, `--serve`; it builds the app with `cargo` the first time):** open `http://127.0.0.1:8777/dev/studio/`. Open a mod on the home page, or **Create a mod** (it
  goes to `out/studio/<id>/`); `?dev=1` also lists the built-in pack, the dev tests and the examples to open in place. It reads and writes packs in `scripts/`, `examples/*/OStimVN/scripts/`, `ostimvn-core/tests/packs/` and
  `out/studio/`.
- **Export as mod:** writes the saved pack (it saves first) as a Mod Organizer 2 mod folder,
  `out/studio-mods/<name>/OStimVN/scripts/<pack id>/` (the app: `Documents\OStim VN Studio\mods\<name>\...`) with a
  `README.txt` and a `meta.ini`. To install it by hand, copy that folder into MO2's mods folder (Open > Open Mods
  folder), press F5 and tick it; it has no plugin. A pack with a file that doesn't load is not exported.
- **Quests** (step 1): the mod's quests, stages, actors and starts (`docs/quests.md`), hooks into another mod
  (`docs/extend-a-mod.md`); the plugin is made on Export as mod.
- **Build** (step 2, Stories): the left side lists the stories and the beats of the open one. The middle is the story as a document:
  the header card (title, **Settings**: who, pairing, when it plays, only if, scene setup, flags), then each beat with
  its scene, its lines and how it ends (continues, choices, ends). The scene picker shows each scene's actor slots
  ("M F", "F F", "any") and by default only the scenes that fit the story's pairing; transition scenes are not offered.
  A story's versions are in the "Who is in this story" strip over the document, named in words ("Man + Woman",
  "Woman + Woman"); "+ Add a version for other actors" copies the main script for another pairing. Problems show inline and as counts. **Save** (Ctrl+S) writes the changed files; when a file changed
  on disk since it was loaded, the Studio asks before it overwrites it. A file that doesn't load (bad JSON) is shown as
  broken and is never written: fix it in a text editor and reload the pack. **Undo / Redo** (↶ ↷, Ctrl+Z and
  Ctrl+Shift+Z) take back any edit, including deleted beats, renames and an Import, and select where it happened.
  A scene id that starts with `OStim` but is not a base OStim scene is flagged as a likely typo, with the closest ids.
- **Play:** **Play from the start** or **Play from here** on a beat. The real overlay page plays the story over the
  scene's animations (stand-in scenes where there is no preview). **Pairing** sets the actors' sexes: the version that
  fits plays, as in game, and the mannequins take those sexes (blue M, warm F). **Flags** shows the flags `sets` wrote;
  they carry over to the next play until **Reset**, so chapters gated on `requires.flags` can be tested in a row; you
  can also set them by hand there.
- **Would it play?** Before playing, the Studio runs the game's checks: the cast against the actors named in the cast
  fields (clear a name to leave that actor out), the pairing, the scenes it knows, the trigger, and `requires` against
  the flags and the game state you set in the panel (hour, a busy actor, and a pass/fail toggle for each quest, global,
  rank, item, distance, perk or furniture requirement). The toolbar shows "Would play" or the reason the game gives
  (`cast`, `actors`, `sexes`, `scenes`, `flags`, `hour`, `test`, ...), the panel lists the Play list, auto start, a
  mod's StartScript and the dev test each with their answer. **Set it and play** adjusts preview flags, the hour, and
  pass/fail switches as needed. The preview shows what changed. Use **Always set the game state to fit** under
  **More** to apply these fixes on each Play. **Play anyway** and **Game state** remain available when Play stops.
- **Export text / Import text:** the story as plain text to rewrite or translate (`docs/script-text.md`). An English
  import can change the story; an import in another language is a translation and changes only that language's words
  (a changed structure is refused). **Check** shows what Apply would change (scripts and beats added, removed or
  edited, texts changed); Undo takes an applied import back.

## Make your own mod

A story mod is a separate MO2 mod; it never edits OStim VN's files. The layout, the steps and the test in game are in
`docs/writing-stories.md` (steps 1 and 11) and `docs/reference.md` section 1. Start from the closest pack in
`docs/recipes.md` or `api.md` section 8.

## Trigger lines (scenes without a script)

When no script matches the scene, `ostimvn-core/overlay/data/lines.js` answers what OStim does. Each trigger kind is a list of
**beats**, and each beat is a list of lines. One beat is picked at random each time (never the same one twice in a row).

```js
node: [
  [{ who: "partner", text: "Like this?" }],
  [{ who: "player", text: "Is this all right?" }, { who: "partner", text: "More than all right." }],
],
```

| Kind | Fires when |
|---|---|
| `start` | the scene starts |
| `node` | the scene changes |
| `faster` / `slower` | the speed changes |
| `auto` | OStim's auto mode turns on |
| `climax` | an actor's climax count goes up |
| `end` | the scene ends |

Keep these generic: they play over any scene, so they can't say what is happening.

## Translations

How to write translated texts in a script: `docs/reference.md` section 12 and `docs/recipes.md` recipe 8. How the
overlay picks the language: `ostimvn-core/spec/schema.md`, "Languages". To add a new language to the page:

- Language codes: two letters, lower case (`en ru de fr es it pl pt cs tr ja zh ko uk`). A new code shows up in the
  Settings picker by itself. Give it a native name in `i18n.js` → `NAMES`; otherwise the picker shows the code.
- Add its words to `i18n.js` → `WORDS` (`and`, `you`, `You`, `them`; Chinese and Japanese: `sep: "、", space: ""`).
  If Skyrim has a matching `sLanguage` value, add it to `GAME` so "Auto" picks the language.
- Check it: the `lang-ru` and `lang-zh` scenarios, or add `lang: "<code>"` to your own scenario.

## Characters and portraits

A character is the game's base NPC record: `"<plugin>|<local form id, 6 hex>"`, e.g. `Skyrim.esm|0A2C8E` (Lydia).
The main character is `player`. Look ids up while the game runs (`resources.md` → "Finding a character id").

**Add portraits as an MO2 mod (preferred for anything you ship):**

```
My Portraits/                                  the MO2 mod folder
  OStimVN/portraits/my-portraits/
    pack.json
    lydia/default.png  lydia/happy.png  lydia/shy.png
```

```json
{ "name": "My Portraits", "author": "...", "facing": "left",
  "characters": { "Skyrim.esm|0A2C8E": { "folder": "lydia", "name": "Lydia" } } }
```

- The pack id is the folder name (a-z, 0-9, `-`, `_`). One pack can cover any number of characters.
- Images: transparent PNG or WebP cut-outs, head to hips, looking to the viewer's left (else `"facing": "right"`),
  about 1024 × 1024–1536. Each file name is an emotion; `default` is the fallback.
- Validate `pack.json` against `ostimvn-core/spec/pack.schema.json`.
- **Built-in pack:** `ostimvn-core/packs/ostimvn-placeholders/` is staged to `Data/OStimVN/portraits/` on dev installs (the release
  ships no portraits). If you change the pack format, update `ostimvn-core/spec/pack.schema.json`, `ostimvn-core/dll/src/Characters.cpp` and the mock in `app/src-tauri/src/mock.rs` together.
- **Players** can do all of this on the Characters page (Settings → "Characters and emotions", which opens in the
  browser): search, upload, pick a pack per character, then Save. Their uploads go to the `user` pack in MO2's overwrite.

## Testing

| | How |
|---|---|
| Check scripts | `node tools/check-scripts.js` (Node.js) |
| Page, no game | `tools\ui-serve.ps1` (the Studio app's server), then `http://127.0.0.1:8777/dev/harness.html` (interactive) |
| Screenshots | `powershell -ExecutionPolicy Bypass -File tools\ui-shot.ps1 -Scenario <a,b> -Size 1920x1080` → `out\shots\` |
| A script in the browser | `index.html?script=<id>`; the dev test with timed reading: `index.html?test=<id>`. Add `&lang=<code>`, `&choice=<i>`, `&partner=<id>&partnerName=<name>` |
| The Play button | `index.html?offers=<id>,<id>` (the `offers` scenario) |
| In game | load a save with a male player (needed for the MF base scenes), console `OSVTest` (needs a `ostimvn-core/tools/stage.ps1` dev install: it sets `[Dev] Commands = 1` in `OStimVN.ini` and adds the test script and the page's test runner, which the release files leave out). Plays `osvdev-basic` with Lydia; the result goes to `OStimVN.log` (`PASS` / `FAIL at '<step>'`) |
| The Papyrus API in game | console `OSVCall check <id>`, `OSVCall start <id>`, `OSVCall flag <key> [value]`, `OSVCall choice <id>`, `OSVCall playing`, `OSVCall version <id>`, `OSVCall next`, `OSVCall choose <i>` (`api.md` section 9). `ostimvn-core/tests/packs/ostimvn-dev/` holds `osvdev-api` (Lydia, standing scenes) for this: copy it into the installed mod's `OStimVN/scripts/` for the session |

`OSVTest` always runs the first entry of `kTests` in `ostimvn-core/dll/src/Test.cpp`, starting in the script's start scene. A new
in-game test needs an entry there, and a rebuild with `ostimvn-core\dll\build.cmd`.

After you change anything:
1. Screenshot the scenarios you touched.
2. Stage and install: `ostimvn-core\tools\stage.ps1`, then `ostimvn-core\tools\install.ps1`. The game must be closed; back up first.
3. Note what players will notice in `CHANGELOG.md`.
