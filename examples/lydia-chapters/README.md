# Lydia: chapters

A quest in three chapters with Lydia, made entirely in the Studio. It merges four older examples (Lydia's courtship,
"not on the floor", Lydia's extra dialogue and the quest editor demo).

```
lydia-chapters/
  OSVEx_Lydia.esp                   built from quests.json by node tools/build-examples.js, not in git (ESL)
  SEQ/OSVEx_Lydia.seq
  OStimVN/scripts/osvex-lydia/
    pack.json, quests.json
    chapters.json                   lydia-word, lydia-evening, lydia-rest (and FF versions)
    lydia-more.json                 lydia-whiterun, lydia-burdens: Play-button stories, no plugin
```

| Stage | Start (Talk to Lydia) | When | Story | Then |
|---|---|---|---|---|
| 10 | "You seem quiet today." | she follows you | `lydia-word` (MF, FF) | stage 20, flag `lydia.talks` + 1 |
| 20 | "The sun is down. You wanted to talk?" | 18:00-04:00 and `lydia.talks` >= 1 | `lydia-evening` (MF, FF) | stage 30 |
| 30 | "Let's rest a while." | she follows you | `lydia-rest`: **needs a bed** within 1500 units | stage 40, done |

What it shows:

- **Gameplay in between.** Each chapter waits for something the player does in the world: travel with her, wait for
  the evening, find a bed. The quest stage gates each line.
- **A story that needs a bed.** `lydia-rest` has `setup.furniture: { "type": "bed", "required": true }`. Without a bed
  near, it can't play and Lydia says the start's refusal: "Not on the floor, my Thane. Let's find somewhere to sit properly."
- **Stories with no plugin.** `lydia-whiterun` and `lydia-burdens` (`trigger: "manual"`) need no quest at all: the
  overlay's Play button offers them whenever an OStim scene with Lydia runs.
- **A choice that sets a flag.** `lydia-rest`'s "Say nothing and sit with her" sets `lydia.trust`.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | lydia-evening, lydia-word |
| `OStim2PStandingCloseFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | lydia-evening-ff, lydia-word-ff |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | lydia-evening, lydia-word |
