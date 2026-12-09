# Tutorial: first story

The story you build in the writing tutorial (`docs/writing-stories.md`), finished: a short walk with Lydia, an MF
story with an FF version, one choice. No plugin: the Play button offers it in a scene with Lydia while she follows
you.

```
tutorial-first-story/
  OStimVN/scripts/my-first-pack/
    pack.json, walk.json
```

## Requirements

Besides OStim VN and its requirements:

- [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) (optional): the hand-holding beat; it falls back to a base OStim scene

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OARE_StandingHandHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | my-first-walk, my-first-walk-ff |
| `OStim2PSittingFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | my-first-walk-ff |
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | my-first-walk |
| `OStim2PStandingCloseFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | my-first-walk-ff, my-first-walk-ff (fallback) |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | my-first-walk (fallback) |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | my-first-walk |
