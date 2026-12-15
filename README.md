# OStim VN Studio

An app for writing stories for [OStim VN](https://github.com/JognSkyrim43/ostimvn-core). You write a story, pick the
scene for each part, and play it over a 3D preview of your own installed animations, without starting the game. Then
export it as a mod for Mod Organizer 2.

<p align="center"><img alt="The Studio's setup screen" src="docs/images/studio/setup-ready.webp" width="640"></p>

- Write stories and quests by hand in the editor, or let an AI assistant write them through the Studio's MCP server
  and watch them appear
- Find scenes by actions, positions and furniture; play them in 3D
- Checks that catch broken stories before you play them in game
- Export plugins (`.esp`) for quest starts, so no Creation Kit is needed

## Requirements

- Windows 10 or 11 (the WebView2 runtime they include)
- [OStim VN](https://github.com/JognSkyrim43/ostimvn-core) (ostimvn-core) 0.17.0 or newer (API version 5), for the stories to play in
  game. `core.ref` names the core commit this Studio is built against.
- Your Skyrim install with OStim and its animation packs, for the scene list and the previews

## Install

Every click, with pictures: [Get started with OStim VN Studio](docs/studio-getting-started.md).

1. Download `OStimVN-Studio-<version>.zip` from the [releases page](https://github.com/JognSkyrim43/ostimvn-studio/releases)
   and install it in MO2 like any mod (it has no plugin).
2. In MO2, add `mods\<the Studio mod>\Tools\OStim VN Studio\OStimVNStudio.exe` as an executable and run it.
3. The first start scans your scenes and makes the previews. Then follow the guide in the app.

The Studio writes nothing next to itself and keeps its files in `%LOCALAPPDATA%\OStimVN Studio`.

## Docs

- [Write your first story](docs/writing-stories.md)
- [Make a story mod with an AI agent](docs/make-a-mod-with-an-agent.md) and [the MCP tools](docs/mcp.md)
- [Quests without code](docs/quests.md) and [stories for another mod's quests](docs/extend-a-mod.md)
- [Recipes](docs/recipes.md) and [example mods](examples/)
- [Making assets: props, wearables, skin overlays, animations](docs/assets.md)
- [Reference](docs/reference.md)

## Development

`node tools/run-tests.js` runs the test suites; `--cargo` adds the Rust tests of the app (`app/src-tauri`) and the
animation tool (`tools/osv-anim`). Setup: clone [ostimvn-core](https://github.com/JognSkyrim43/ostimvn-core) too,
copy `local.config.example.json` to `local.config.json` and set `coreRepo` to that clone (default `../ostimvn-core`).
The test runner and the exe build first run `node tools/prepare.js`, which copies core at `core.ref` into the
git-ignored `vendor/ostimvn-core/` and builds the generated files (the MCP manifest, the spec data, the example plugins).

## Credits

- tetherball88: scene descriptions, moods and positions from [OStimNet](https://github.com/tetherball88/OStimNet) and
  the description builder from [OStim Navigator](https://github.com/tetherball88/OStimNavigator), used with the
  author's permission. `tools/ostimnet-data.js` downloads them to your PC; they are not part of this repo.

## Licence

GPL-3.0-or-later ([LICENSE](LICENSE)), with an additional permission and CC0 exceptions in [LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md).
