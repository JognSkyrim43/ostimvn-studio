# Recipe: a two-person story

`docs/recipes.md`, recipe 1: the smallest story, a man and a woman, any partner.

```
recipe-two-person/
  OStimVN/scripts/recipe-two-person/
    pack.json, two-person.json
```

No plugin: try it from the console in a scene, `OSVCall start recipe-two-person`, or with Play in the Studio.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-two-person |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-two-person |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | recipe-two-person |
