# Recipe: a translation

`docs/recipes.md`, recipe 8: a mod written in English (`pack.json` `"language": "en"`), translated into German. Each
text holds both: `{ "en": "...", "de": "..." }`. A text without the player's language shows the English.

In the Studio the stories are edited in English (Stories); the German is on the Translate screen (Mod menu >
Translate…), each text next to its English, with Export for an AI / Import from an AI for a whole translation at once.

```
recipe-translation/
  OStimVN/scripts/recipe-translation/
    pack.json, translated.json
```

No plugin: try it from the console in a scene, `OSVCall start recipe-translation`, or with Play in the Studio.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-translation |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-translation |
