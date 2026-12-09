# Changelog

## 0.13.0

- Split into two repos: the Studio is here, the mod is
  [ostimvn-core](https://github.com/JognSkyrim43/ostimvn-core). The Studio reads the story format from
  ostimvn-core at the commit in `core.ref` (core 0.13.0, API 3), copied into a git-ignored `vendor/ostimvn-core/`
  by `tools/prepare.js`.
  Versions 0.9.0 to 0.12.0 came from the earlier combined repo.
- Fixed: the app skipped packs made for API 3 (all watch stories). It now takes the API version from core's spec.
- Fixed: would_play and Play mode gave a story's versions only 7 of the 11 fields they take from the main story, and
  put the player into watch stories. They now follow the game.
- The examples are SFW stand-ins now. The Studio works the same with any story on your PC.
- Story fields `memory` and `memoryInterrupted`, and `memory` on end beats: what SkyrimNet NPCs remember after the
  story. The MCP tools `edit_story` and `edit_beat` set them; `check` warns on one that is too long or names no one.
- New creature example: `examples/ember-flame-atronach`, a summoned flame atronach (needs OCreatures). It replaces the
  old dog example.
