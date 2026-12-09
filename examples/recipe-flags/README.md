# Recipe: flags across stories

`docs/recipes.md`, recipe 6: chapter 1 sets flags, chapter 2 reads them.

```
recipe-flags/
  OStimVN/scripts/recipe-flags/
    pack.json, chapters.json
```

No plugin: try it from the console in a scene, `OSVCall start recipe-flags-ch1`, or with Play in the Studio.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-flags-ch1, recipe-flags-ch2-cool |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-flags-ch1 |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-flags-ch2-warm |
