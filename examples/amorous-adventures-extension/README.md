# Aela: after the hunt (an Amorous Adventures extension)

**Requires Amorous Adventures for OStim** ([Nexus 48912](https://www.nexusmods.com/skyrimspecialedition/mods/48912)),
plugin `SexLab-AmorousAdventures.esp`. This example holds none of its files: the plugin only points at its forms.

It shows "Extend a mod" (`docs/extend-a-mod.md`): a story for Aela that starts once Amorous Adventures' own
romance with her is done, made in the Studio without editing that mod.

```
amorous-adventures-extension/
  OSVEx_AelaAA.esp                  built from quests.json by node tools/build-examples.js, not in git (ESL); masters: Skyrim.esm,
                                    SexLab-AmorousAdventures.esp
  OStimVN/scripts/osvex-aela-aa/
    pack.json, quests.json, osvex-aela-aa-after-the-hunt.json
```

No SEQ file: the quest doesn't start with the game. OStimVN.dll starts it.

| Hook | In quests.json | What it does |
|---|---|---|
| Starts after their quest | `startsAfter: { "SexLab-AmorousAdventures.esp\|0376E9": ">=50" }` | When Hunting The Huntress (AA's Aela quest) reaches stage 50 (Silver Hand gone, Aela is your lover), "After the Hunt" starts at stage 10. Also checked on load, so an old save where AA's quest is already past 50 starts it too |
| Only their lovers | `when.factions: { "SexLab-AmorousAdventures.esp\|011AEC": ">=1" }` | The line shows only while Aela is in AA's lover faction (AmorAdvLoverFaction) |
| Sets their cooldown | `onEnd.globals: { "SexLab-AmorousAdventures.esp\|504853": "days+5" }` | After the story, AA's AmorousAdvAelaHungerTimer is days passed + 5, the same as AA sets after its own love scene, so its "hungry" lines wait too |
| Their scene or yours | `endings.original: { quests: { "SexLab-AmorousAdventures.esp\|504852": 50 } }` | The player picks "Play the original scene (Amorous Adventures)": the story ends on its beat `original`, and once our scene is over OStimVN.dll sets AA's "LOVERS: Dialogue Aela" to stage 50, so AA plays its own love scene with Aela (and sets its timer itself) |

| Stage | Journal | Start | Story | Then |
|---|---|---|---|---|
| 10 | The Silver Hand is gone and Aela is my lover. She said to find her after dark. | Talk to Aela: "Still hungry, huntress?" (20:00-04:00, male player, Aela in AA's lover faction) | `osvex-aela-aa-after-the-hunt` (MF) | stage 20, AA's timer + 5 days; on "original" also AA's lover quest stage 50 (its own scene) |
| 20 | Aela and I spent the night together. The huntress keeps her word. | | | the quest completes |

The story: standing, an embrace, then a choice:

- **Play the new scene (OStim VN)**: our scene (she takes the lead, cowgirl).
- **Play the original scene (Amorous Adventures)**: a line from Aela, the story ends, then AA's own love scene.
- **Just hold her tonight**: no sex, an embrace.

## When AA plays its own scenes

AA starts its Aela scenes from quest stage fragments (houseCARL records; AA's `Source/Scripts`):

| AA quest, stage | What plays |
|---|---|
| Hunting The Huntress (`0376E9`), 30 | Gallows Rock: `AnimateAmorousAdvLoveScene1`, with "AA OStim Sequences" the sequence `Amor_FM_Aela_Gallows_Rock_Regular` |
| Hunting The Huntress, 50 | Ysgramor's Tomb: `AnimateAmorousAdvLoveScene2` (`Amor_FM_Aela_Ysgramors_Tomb_Regular`), then Aela joins the lover faction and the quest stops (stage 200) |
| LOVERS: Dialogue Aela (`504852`), 50 | her repeatable love scene (`AnimateMyLover`, `OThread.QuickStart`), hunger timer + 5 days |

"After the Hunt" starts when the romance reaches stage 50, so AA's Ysgramor's Tomb scene has already played (it plays
the moment stage 50 is set). The story itself plays later, on another night, so it never played instead of an AA
scene, but it did stand in for AA's repeatable lover scene without asking. Now the player chooses, and "original" runs
AA's own repeatable stage, not the one-time romance stage (that one would re-run the lover faction and stop the quest
again). The sequences need Billyy's animations; without them AA falls back to a scene by theme.

The Studio finds such stages by itself: **Browse → Quests** marks a stage whose script starts a scene and offers the
same choice (`docs/extend-a-mod.md`, "Their scene or yours").
