# For modders: a story started from Papyrus

`docs/recipes.md`, recipe 7: a Papyrus dialogue fragment starts the story and a quest hears its end. For modders who write their own Papyrus; everything else is made in the Studio (see `lydia-chapters`).

```
recipe-quest-start/
  OStimVN/scripts/recipe-quest-start/
    pack.json, talk.json
```

No plugin is built yet (`TODO.md`): try it from the console in a scene, `OSVCall start recipe-quest-start`, or with Play in the Studio.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-quest-start |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-quest-start |
