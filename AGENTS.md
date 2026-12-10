# OStim VN Studio: the guide for agents and contributors

This is the one home for the project's rules and working notes. `CLAUDE.md` adds only what is specific to one
machine and to Claude Code (paths, saves, MCP servers) and points here.

OStim VN Studio is the authoring side of OStim VN: the story editor (browser pages and the Tauri desktop app), its
MCP server for AI agents, the checkers, the plugin export, the scene preview (`tools/osv-anim`) and the example
story mods. The mod itself (the DLL, the overlay page, the contracts in `spec/`) is
https://github.com/JognSkyrim43/ostimvn-core; paths below that start with `ostimvn-core/` are in that repo. This
repo reads core only through its git-ignored copy in `vendor/ostimvn-core/`, taken at the commit pinned in `core.ref`
(see Layout).

Git tracks source only. Anything a script, the plugin export, a build or your installed mods can produce stays out of
git and is made locally or in CI (`tools/prepare.js`); the exceptions are files CI can't build (the Jenassa `.pex`
files, hand-made plugins).

## Machine paths

Nothing in the repo names a folder on your machine. Copy `local.config.example.json` to `local.config.json`
(git-ignored) and fill in your MO2 instance and profile. Every key has an environment variable that wins over the
file. Read by `tools/lib/config.js` and `app/src-tauri/src/settings.rs` (keep them in step). The keys also hold the
skeleton for the scene preview and the install folder name, and `coreRepo`: your ostimvn-core checkout (needed
by `tools/prepare.js`). No machine path goes into tracked files.

The scene asset index (`scene-assets.json`: which scenes need which prop plugins, body meshes and furniture) is made
from your installed animation packs by core's `tools/check-scene-assets.py --generate`. The Studio reads it from the
installed OStim VN mod (`mo2` + `installMod`), else from `<coreRepo>/data/OStimVN/`; without one it skips the prop
and furniture warnings with one notice. It is never committed or embedded in the exe; tests use the hand-made
`tools/studio-mcp/fixtures/scene-assets.json`.

## No NSFW in the repo

The repo holds code, tools and docs only. Nothing tracked may contain sexual text, scene descriptions, or explicit
images or screenshots. That covers README, docs, examples, test fixtures, dev pages and generated data. OStim's own
scene ids and codewords (actions, furniture, positions as OStim publishes them) are fine. Data with descriptive scene
text, such as OStimNet scene descriptions, is generated on the user's PC by a script and kept out of git. Example
and test stories are SFW stand-ins. Story packs people write live in their own repos and mods, not here. The tools
and the mod still work with any content on the user's machine; this rule covers only what git tracks.

## Mod manager rules

- Never edit files inside other mods' folders. New content goes into new mod folders.
- Back up your MO2 profile before you change it, and close MO2 while editing `modlist.txt` / `plugins.txt`.

## Adding content

- Read `docs/modding.md` (how) and `ostimvn-core/docs/resources.md` (scene ids, character ids, actor and furniture types, paths,
  API) first. The docs map is `ostimvn-core/docs/README.md`.
- To write or edit stories, use the Studio tools: the MCP server `osv-studio` (`tools/studio-mcp`, registered in
  `.mcp.json`) or, from a shell, `node tools/osv-studio.js <tool> ...` (same tools; `node tools/osv-studio.js guide`
  first). For any call with text in it, write the arguments to a JSON file and pass `--file args.json` (no quoting
  problems). A story is done after `check`, `would_play` and `critic` (the user decides what the critic's findings
  change). Details: `docs/mcp.md`; which model: `docs/mcp-models.md`.
- Run `node tools/check-scripts.js` after editing scripts (every message and its fix: `docs/errors.md`). It reads the
  same installed scenes as the Studio MCP.
- In Skyrim the body slot (32, in `top`) is the whole outfit. `bottom` affects only underwear and pelvis slots 49 and 52–54. Use `top` or `all` to remove the outfit; both also take off helmets, hoods and circlets (head slots 30, 31, 42, 43), never the hair mesh.
- New props, wearable items, skin overlays or animations: `docs/assets.md`.
- Story ids get your mod's own prefix. Ids that start with `osvdev-` are reserved for OStim VN's dev tests; the
  checker reports them as errors in any other pack.
- The story-mod API (script packs, cast, gating, saves, Papyrus, OStim builder integration) is `ostimvn-core/docs/api.md`, with
  example mods in `examples/` and recipes in `docs/recipes.md`. The player-facing guide is `ostimvn-core/docs/player-guide.md`.
- Quests without code (`quests.json`, the Studio exports the plugin): `docs/quests.md`; hooks into another mod's
  quests and people: `docs/extend-a-mod.md`. Quests in hand-made plugins (houseCARL): every objective the player should follow needs a target, or the compass and map show
  no marker. Add a reference alias for the person or place (a forced reference to the placed ref, not the base
  NPC), raise `NextAliasID`, and add a `QuestObjectiveTarget` with that alias's id to each objective's `Targets`. An
  alias added to a quest that is already running in a save fills only after the quest restarts (`stopquest` then
  `startquest`; `resetquest` left it empty; then `setstage` back to where the save was). houseCARL can't
  write a plugin while the game has it loaded: stop the game first.
- A story a player should find needs a way in that isn't the console: a quest and dialogue (`examples/jenassa-showcase`)
  or a perk's Activate entry (`vendor/ostimvn-core/spec/fixtures/OSVEx_GreetActivate.esp`: a "Greet" entry on any person). Activate entries take `PerkConditionTabCount` 2
  (perk owner, target); with 3 the choice never shows.
- In game, `OSVCall` calls the Papyrus API from the console (`ostimvn-core/docs/api.md` section 9).
- The test scene ids (base OStim, Open Animations RE, furniture, solo, other pairings) live in `ostimvn-core/docs/resources.md`.
- Portrait packs: `ostimvn-core/docs/packs.md`. The built-in one lives in `ostimvn-core/packs/` and is staged to `OStimVN/portraits/` (dev installs
  only). Keep `ostimvn-core/spec/pack.schema.json`, the DLL (`ostimvn-core/dll/src/Characters.cpp`) and the mock in step. New portraits with an
  image model: `docs/portraits.md` (`tools/portraits/portraits.js`; the OpenRouter key from the env or
  `~/.config/ostimvn/openrouter.key`, never in chat or the repo).

## Dev tests in game

The dev test packs (`osvdev-*`) and `OSVTest` belong to core: ostimvn-core's `AGENTS.md`, "Dev tests". The Studio
lists the packs from `vendor/ostimvn-core/tests/packs/`.

## UI iteration

- Use “actor” and “actors” for cast members in UI text, checks, tutorials, MCP descriptions and linked help.
  An actor can be a human or a creature. Keep existing saved keys and API values.


- Work on the overlay page without the game: `vendor/ostimvn-core/overlay-dev/harness.html` (core's) (interactive; serve it with `tools\ui-serve.ps1` and
  open http://127.0.0.1:8777/dev/harness.html) and `tools\ui-shot.ps1` (a PNG per scenario in `out\shots`; run with
  `powershell -ExecutionPolicy Bypass -File`). Look at the shots after every UI change, at 2560×1440 and 1920×1080,
  and check the dashed game-UI zones for overlaps.
- Add a scenario to `ostimvn-core/overlay-dev/scenarios.js` for every new UI state.
- `tools\ui-serve.ps1` runs the Studio's server: the desktop app with `--serve` (no window; it builds the app
  first when there is no build), which serves the overlay, the harness and the Studio and mocks OStimVN.dll's web API
  (`/api/characters`, `/api/nearby`, `/api/portraits`, ...) with a small fixture list, so `characters.html` works
  without the game. Keep the mock (`app/src-tauri/src/mock.rs`) in step with `ostimvn-core/dll/src/Web.cpp`:
  `ostimvn-core/spec/web-api.md` lists which route each server has; the fixtures the mock loads are in `ostimvn-core/spec/api-fixtures/`.
- Scene preview without the game: `tools\anim-export.ps1` decodes the scenes in a list (default
  `tools/osv-anim/test-scenes.txt`; `-Scenes <ids.txt>` for any other list) with their .hkx clips, navigations and
  transitions to `out/anim/`. All installed scenes: `-Scenes out/all-scene-ids.txt -Out out/anim-all` (the ids from
  `/api/scenes`; about 1.2 GB, clips in the compact OSVA v2 format of `tools/osv-anim/FORMAT.md`). Each actor plays
  the clip of its `animationIndex`. Creature clips come through the FNIS lists and play on their own skeletons; the
  vanilla ones are extracted from the BSAs to `out/skeletons` (houseCARL `bsa_extract`,
  `meshes/actors/**/skeleton*.hkx`). The server serves `out/anim-all` at `/anim/` when it exists (`OSV_ANIM`
  overrides); open http://127.0.0.1:8777/dev/anim.html. It reads your own MO2 instance: never commit or ship its
  output. `tools/osv-anim` is GPL-3.0-or-later (decoder vendored from mudcrab).
- Studio desktop app: `app/` (Tauri 2; `cargo test` and `cargo build --release` in `app/src-tauri`,
  smoke test `tools\studio-app-smoke.ps1`). It is the only Studio server: the window and the browser version
  (`--serve`) run the same code. Run
  inside the repo it uses the repo's roots (dev mode); the release exe is portable and keeps its state in
  `%LOCALAPPDATA%\OStimVN Studio`, never next to itself (`ostimvn-core/docs/archive/2026-12-04-studio-plan.md`, "The desktop app").
- Studio (`ostimvn-core/docs/archive/2026-12-04-studio-plan.md`): http://127.0.0.1:8777/dev/studio/ (served by `tools\ui-serve.ps1`). It opens on
  the home page; the top bar has the open mod and the steps 1 Quests, 2 Stories, 3 Play (`?dev=1` lists the built-in
  pack and the dev tests on the home page). The "1 Quests" step edits a pack's `quests.json` and exports its plugin.
  Build mode (the "2 Stories" step) edits script packs (it saves to the repo's pack files; test saves go to a pack made under
  `out/studio/`). Play mode plays a script in the real overlay page (iframe, `?studio=1`) over the 3D preview, with
  the Studio acting as the DLL (`web/js/play/host.js`). `web/js/check-core.js` is the checker
  shared with `tools/check-scripts.js`. Script packs as plain text with markers (for AI rewrites and translations):
  `docs/script-text.md`, Export text / Import text in the Studio, `node tools/script-text.js` on the command line.
- Studio onboarding (`ostimvn-core/docs/archive/2026-12-04-studio-onboarding-plan.md`): the home page, the tutorial (`web/js/guide/`, steps
  as data) and the live MCP link (`/mcp` in `app/src-tauri/src/mcp.rs`, the page side
  in `web/js/mcp/`; the tool code is shared with `tools/studio-mcp`: `js/mcp/tools.js` holds the shared
  helpers and installs the tool families in `js/mcp/tools/`, one file per family). On a Mac or with no game:
  `node tools/studio-mock.js` (fake Data folder and MO2 instance in `out/mock-game/`, then the app's server on
  port 8781 for a browser; `--app` for its window) and `node tools/studio-e2e.js` (headless Chrome through home, both
  tutorials, a careless user on them and the MCP link, against the app's server; `--opencode`; screenshots in `out/studio-e2e/`; one file per flow in `tools/studio-e2e/`, shared helpers in its `lib.js`).

## Tests and builds

| Command | What it does |
|---|---|
| `node tools/run-tests.js` | every test suite with one summary (`--cargo` adds `cargo test` in `app/src-tauri` and `tools/osv-anim`; `--list`, `--only`, `--skip`). It includes the privacy check and the SFW check (`tools/sfw-check.js`) |
| `cargo test --locked`, `cargo build --release --locked` in `app/src-tauri` | the desktop app's tests and its portable exe; `tools\studio-app-smoke.ps1` smoke-tests the exe |
| `node tools/studio-e2e.js` | headless Chrome through the Studio against the app's server |
| `node tools/prepare.js` | makes every generated file (git-ignored): `vendor/ostimvn-core/` from core at `core.ref` (`tools/sync-core.js`; `--worktree` takes core's working tree instead), `web/js/spec.js`, `web/js/mcp/manifest.json` and the example plugins (`tools/build-examples.js`). The test runner and the exe build (`app/src-tauri/build.rs`) run it |
| `node tools/build-examples.js` | builds the example plugins and SEQ files from their `quests.json` |
| `tools\release.ps1` | the Studio app archive and the optional Jenassa example archive |

## Layout

- `web/`: the Studio's pages (served at `/dev/studio/`; the scene preview `web/anim/` at `/dev/anim.html`). The app's
  server (also the browser version, `tools/ui-serve.ps1`) serves one tree: core's overlay at `/`, `overlay-dev` at
  `/dev/`, `web/` at `/dev/studio/`, the first two from `vendor/ostimvn-core`.
- `app/`: the Studio desktop app (Tauri). `tools/studio-mcp/`: the Studio MCP server (`.mcp.json`).
- `examples/`: example story mods, each with a `TEST.md` (what was tested in game). Creature examples use only a
  werewolf or a flame atronach.
- `tools/`: the command-line tools, mocks, e2e tests, the portrait tool, `osv-anim` (GPL-3.0-or-later) and
  `release.ps1`.
- `core.ref`: the ostimvn-core commit (or tag) this Studio is built against. `vendor/ostimvn-core/` (git-ignored) is
  that commit's files the Studio reads (`spec/`, the overlay page, the dev test packs, the portrait packs,
  `OStimVN.esp`, two of core's tools as `lib/`, `THIRD-PARTY-NOTICES.md`) plus `core-version.txt`. Studio code reads
  core only from there. To take a core change: commit it in core, put the new sha in `core.ref`, run the tests. CI
  checks out ostimvn-core at `core.ref`. This Studio version needs core API 4 (`spec/api-version.json`).
- `out/` (git-ignored) holds only what the tools write: test output (`out/test-logs`, `out/studio-e2e`,
  `out/mock-game`), the Studio's dev packs (`out/studio`, `out/studio-mods`) and the scene preview (`out/anim`).
  Agents' own work scripts, notes and scratch go to the workspace, not into the repo's `out/`.
- `tools/privacy-check.js`: no personal or machine data in tracked files, new commits or a release folder.
  Intentional matches go in `.privacy-allow`.

## Commits

Never commit keys. Run `node tools/privacy-check.js` and `node tools/sfw-check.js` before anything goes public.
Commit as JognSkyrim43 with `-s`.
