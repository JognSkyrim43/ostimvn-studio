# Lydia and Aela: campfire

Three actors in one story, made in the Studio. It merges the three-person recipe.

```
lydia-aela-campfire/
  OSVEx_Campfire.esp                built from quests.json by node tools/build-examples.js, not in git (ESL)
  SEQ/OSVEx_Campfire.seq
  OStimVN/scripts/lydia-aela-campfire/
    pack.json, quests.json, campfire.json
```

The quest "Around the Fire": in the evening (18:00-04:00), talk to Lydia: **"Let's sit by the fire."** The story
`lydia-aela-campfire` plays with the player, Lydia and Aela, then the quest completes.

- **Aela must be near.** The story's `requires.nearby: { "aela": 2000 }`: OStimVN.dll finds Aela within 2000 units
  and adds her to the scene. Without her near, Lydia says "Aela isn't here. Another night."
- **Positions.** `setup.positions` lists the cast in OStim's order (player, Lydia, Aela), `dominant` the dominant ones.
- **An animation-pack scene with a fallback.** The second beat uses `OA3PP_3PStandingKissF1HoldF2Hand`, with base
  OStim's `OStim3PStandingMFF` as its `fallback`.
- **Three slots.** The pairing is `MFF`: the player and Lydia take two of them, Aela the third.
- **Once a day.** After the quest, **"Another night by the fire?"** plays the story again, at most once a game day
  (Again: Once a day, `"cooldown": 24`).
- **Affection.** Each evening by the fire raises Lydia's affection by 1 (a notice: "Lydia liked that."). At 3 or more,
  **"You seem happier these days."** shows, only once. Her vanilla relationship rank follows: friend at 1, confidant at
  2, lover at 4 (`npcs.lydia.affection.ranks`), never lowered.

## Requirements

Besides OStim VN and its requirements:

- Open Animations 3P Plus (no public download link) (optional): the second beat's scene; without it the base scene OStim3PStandingMFF plays (its fallback)

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OA3PP_3PStandingKissF1HoldF2Hand` | Open Animations 3P Plus | lydia-aela-campfire |
| `OStim3PStandingMFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | lydia-aela-campfire, lydia-aela-campfire (fallback) |
