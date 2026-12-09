# Changelog

## 0.13.0 (unreleased)

- The Studio now has its own repo. It reads OStim VN's story format from ostimvn-core at the commit in `core.ref`
  (core 0.13.0, API 3), copied into a git-ignored `vendor/ostimvn-core/` by `tools/prepare.js`.
  Versions 0.9.0 to 0.12.0 came from the earlier combined repo.
- Story fields `memory` and `memoryInterrupted`, and `memory` on end beats: what SkyrimNet NPCs remember after the
  story. The MCP tools `edit_story` and `edit_beat` set them; `check` warns on one that is too long or names no one.
- New creature example: `examples/ember-flame-atronach`, a summoned flame atronach (needs OCreatures). It replaces the
  old dog example.
