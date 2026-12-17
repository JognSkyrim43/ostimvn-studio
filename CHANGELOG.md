# Changelog

## 0.18.0

- Needs OStim VN 0.18.0 (built against core 0.18.0).
- The checker warns when a story's first scene needs a female body part in a slot its pairing gives to a man; in game the story would refuse to start.

## 0.17.0

- Needs OStim VN 0.17.0 (built against core 0.17.0).
- The seat row of a watch story has "Conjure a chair if none is free" (`setup.seat.summon`): with no free chair or bench near, the player gets a conjured chair, which fades when the seat ends. Picking furniture None (the player stands) also clears it.
- Play mode: a step whose scene is a clip that plays once (an insert or undressing) starts with the clip, and Next and Back wait for it to end.
- Guide: after Undo restores a lost step, the guide goes back to where you were instead of waiting on **Pick the first scene**.
- Guide: **Connect your AI app** shows its settings when an AI app has already connected.
- Jenassa example: her two topics are offered on a new game again (the `.seq` was out of date).

## 0.16.0

- New **Snap to nearby bed if free** checkbox on the story's Place row (and in Scene setup), with a radius (default 512). The story starts on a free bed when one is near, else on the floor where the actors stand. Off by default. The next OStim VN core searches only on the same floor and logs where the story started.
- The scene picker has a Place filter **Works on bed or floor** (actors lying, kneeling or on all fours, no furniture), picked by default for those stories. `find_scenes` takes `"bed_safe": true` for the same list, and `would_play` shows what happens with and without a free bed.
- The checker warns about standing, untagged and bed-only scenes in a story with Snap to nearby bed, and about a move to a bed (`then`) without a fallback story.
- Watch stories can continue to an afterglow after the NPCs climax. This needs OStim VN 0.16.0 and OStim 7.5.2a.
- Watch from a seat: in a watch story's Story settings, **Seat** sits the player in a chair or on a bench near the actors, with an opening scene for a man and one for a woman, clothes, and "Only start if a seat is free". The camera shows the actors by default. Each scene step has a **Seat** row: the seat's scene, speed, Climax now, clothes, and **Camera shows** (the actors or you).
- Swap places: a seated watch's last step can end with **Swap places · <actor> takes the seat**. That actor gets up and takes your chair, and you take their place in the scene. **Create another story…** makes the story that goes on, with the same actors. The checker says when a player of one sex has no version to swap into.
- Seat and swap need API 5. The Studio sets it in pack.json when you save. MCP: `new_story` `swap_to`, beat `seat` and `focus`, `find_scenes` `seat`, and `would_play` shows the seat and the swap. Needs OStim VN 0.16.0.

## 0.15.0

- Actors can swap places mid-scene, for example a sub/dom swap. On a scene step, use **Change positions here** to set the new order, or **Swap** for two actors; **Clear positions** goes back to the order before. Play from here keeps earlier swaps. Needs OStim VN 0.14.0.
- The checker and the MCP tools know beat `positions`: each actor once, `player` once in a player story, and the order follows each path.
- Built against OStim VN core 0.14.0.

## 0.14.1

- Fixed actor references in summon starts and quest objective markers when another plugin overrides the actor. Open and export affected packs again to repair their references.
- Fixed checks that could block valid watch stories with NPC-only casts.

## 0.14.0

- Fewer options on screen. Common controls stay in view, and extra settings are folded under **More** or in their own sections. Examples and the tutorial are on the home page.
- Tick **The player only watches** to make a watch story. Give the player **Join in** and **Leave** choices. Watch stories with NPC-only casts work with OStim VN 0.13.0.
- Summon a creature when a quest starts and use it as an actor in the story. Summoned creatures need the next OStim VN core (0.14).
- Studio shows export warnings and the exact Mod Organizer 2 destination before you confirm an install.
- The **Translate** page explains which story text you can translate there and how to localize quest text in the exported plugin.
- Fixed cast positions when switching to watch mode, scene and portrait picking, and undo history after opening Settings.

## 0.13.1

- Find NPCs from your entire active load order in the character picker. Same-name creatures are grouped, and NPC results show their source plugins. Use **Replace character** to swap someone across a quest and its stories.
- Open **Actor positions and Dom** in Stories to assign each actor a slot and choose who leads (Dom). Add a third actor and choose who takes the middle slot.
- Browse scenes by activity, with counts for each group. Filter descriptions explain which scenes those filters hide.
- Use **Meet later at a place and time** to start a meeting quest. You can set it for tomorrow or later, limit it to tomorrow, or require an outdoor meeting.
- Checks explain in plain words what could stop a story from starting, including follower-only conditions on characters who may not be able to follow you.
- Translations go back to **To do** when the English text changes, and you can see the previous English text while updating them.
- Studio asks before installing an export into Mod Organizer 2. The exported README lists the story titles and the plugins its scenes need.
- Revisit completed tutorial steps or look up Studio controls in the in-app guide.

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
