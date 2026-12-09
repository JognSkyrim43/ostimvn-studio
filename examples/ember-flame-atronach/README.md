# Ember: a flame atronach

**Requires OCreatures** (the flame atronach actor type and its scene). OStim VN itself doesn't; without OCreatures
only the solo stories play.

A small quest made entirely in the Studio: no Papyrus, no hand-made perk.

```
ember-flame-atronach/
  OSVEx_Ember.esp                   built from quests.json by node tools/build-examples.js, not in git (ESL; master Skyrim.esm only)
  SEQ/OSVEx_Ember.seq               starts the quest on a new game
  OStimVN/scripts/osvex-ember/
    pack.json, quests.json, ember.json, atronachs.json
```

The quest "Warm Hands" (stage 10: "Warm your hands at Ember", stage 20: done) gives the player two powers while it
runs:

- **Warm your hands** (Cast a spell, at Ember: the flame atronach of the Conjure Flame Atronach spell,
  `Skyrim.esm|0204C0`): the start has two stories and **Let the player choose**: a menu, "Which story do you want to
  play?", lists those that can play now: **Warm hands** (`ember-warm`, a man and Ember) and **Watching the sparks**
  (`ember-sparks`, the player alone; version `ember-sparks-m`). A woman gets only the sparks, so it plays without a
  menu. Then stage 20 and the flag `ember.warmed` + 1.
- **Greet an atronach** (Cast a spell, at **any flame atronach**): an actor of a kind (`match`): the flame atronach
  race, not Ember (Ember has its own power), not a follower. The first story that can play: `fire-meet` (a man and
  an atronach), else `fire-alone` (the player alone). Sets `ember.others` + 1.

The spell's conditions sit on its magic effect: the quest runs, the target has the race and is not Ember, not a
teammate, not dead, not in combat. Cast at anything else, the spell does nothing.

The objective has no map marker: a summoned atronach has no fixed place.

## Requirements

Besides OStim VN and its requirements:

- [OCreatures](https://www.loverslab.com/files/file/49059-ocreatures/): the flame atronach actor type and the scene
  OCrAtronachFlameIdleMX. Without it only the solo stories play.

`pack.json` lists it under `requires`; the Studio shows it under Start from an example ("Needs OCreatures (not
detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OCrAtronachFlameIdleMX` | [OCreatures](https://www.loverslab.com/files/file/49059-ocreatures/) | ember-warm, fire-meet |
| `OStim1PStandingF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | ember-sparks, fire-alone |
| `OStim1PStandingM` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | ember-sparks-m, fire-alone-m |
