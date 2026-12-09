# Lydia: a night at the inn

Stories that start on their own, made in the Studio. No line to pick for the first and the last: the game starts
them when something happens.

```
lydia-inn-night/
  OSVEx_InnNight.esp                built from quests.json by node tools/build-examples.js, not in git (ESL)
  SEQ/OSVEx_InnNight.seq
  OStimVN/scripts/osvex-inn/
    pack.json, quests.json, inn.json
```

The quest "A Room for the Night":

1. **Stage 10.** Walk into any inn with Lydia (she must be within 1500 units, and you not sneaking). A few seconds
   later "A room for the night" plays by itself. The quest moves to stage 20.
2. **Stage 20.** At the inn, indoors, talk to Lydia: **"Join me for a drink?"** plays "A drink by the fire" (the
   line shows only there). Sleep in a bed at the inn: when you wake up, "Morning at the inn" plays by itself and the
   quest completes.

What it shows:

- **Event starts** (Starts, **On its own**): "When the player arrives at a place" and "When the player wakes up".
  OStimVN.dll fires them; the plugin holds their conditions on a hidden magic effect and has no scripts.
- **Where** on a start: the kind of place (an inn), indoors, not sneaking, Lydia near. The same conditions work on a
  Talk line ("drink") and on any start.

## Requirements

Besides OStim VN and its requirements: none. The scenes are base OStim's.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | osvex-inn-arrive, osvex-inn-morning, osvex-inn-drink |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | osvex-inn-arrive, osvex-inn-morning |
