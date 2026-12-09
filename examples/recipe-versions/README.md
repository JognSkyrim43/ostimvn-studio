# Recipe: versions for different pairings

`docs/recipes.md`, recipe 2: one story with MF, FF and MM versions.

```
recipe-versions/
  OStimVN/scripts/recipe-versions/
    pack.json, versions.json
```

No plugin: try it from the console in a scene, `OSVCall start recipe-versions`, or with Play in the Studio.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PSittingFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-versions-ff |
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-versions |
| `OStim2PStandingApartMM` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-versions-mm |
| `OStim2PStandingCloseFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-versions-ff |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-versions |
