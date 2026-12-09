# An evening walk: a story on another mod's animations (Open Animations RE)

A script pack whose beats use scenes from an animation pack instead of base OStim. No plugin, no Papyrus.

```
An evening walk/
  OStimVN/scripts/open-animations-walk/
    pack.json
    walk.json
```

**Uses** [Open Animations RE for OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98732) when it
is installed, and base OStim scenes when it is not. List it as optional on your mod page.

- The beats' `scene` ids (`OARE_StandingHandHolding`, `OARE_StandingTwoHandsHolding`,
  `OARE_StandingTwoHandsHoldingKiss`, `OARE_StandingEmbraceKiss`) come from that pack. Find a pack's ids in its files
  (`SKSE/Plugins/OStim/scenes/**/<id>.json`) or with OStim's scene search in game.
- Every beat has a `fallback`: a base OStim scene (or a list; the first installed one wins). Without the pack, the DLL
  swaps them in on the first game load, `OStimVN.log` warns about each swap, and the overlay says "Some scenes of this
  story are not installed. It plays stand-ins."
- The story comes in two versions (`ostimvn-core/docs/versions.md`): `oare-evening-walk` has `"pairing": "MF"` (its stand-ins are
  base OStim's MF scenes), and `oare-evening-walk-ff` is `"versionOf": "oare-evening-walk"` with `"pairing": "FF"`: the
  same beats and lines with base OStim's FF scenes as stand-ins. It takes the title, cast, trigger, setup and flags of
  the main script. When the story starts, the version that fits the actors' sexes plays; with any other pairing (MM)
  the story is off (`CheckScript` says `"sexes"`). Another pairing is another version.
- A beat with no installed scene or fallback keeps the current scene. The overlay names Open Animations RE when its
  scenes are unavailable. `node tools/check-scripts.js` warns about pack scenes without a base fallback.
- The cast has one role without an id (`companion`), so the script fits any one partner. `trigger` is
  `["manual", "quest"]`: the panel offers it in a scene OStim VN runs with the player and one partner (a pairing of two
  letters needs exactly two actors), and a mod can start it with `OStimVN.StartScriptWith("oare-evening-walk", someActor)`.
- These Open Animations RE scenes take actors of any sex, so they fit both versions; only the stand-ins differ.
- The Director moves between beats with OStim's own navigation where the pack links the scenes, and jumps straight to
  the scene where it doesn't (from the hand-holding kiss to the embrace).
- `setup` keeps clothes on and auto mode and post-scene dialogue off when a mod starts it.
- A choice and the script's end add to the flags `oare.walk.kiss` and `oare.walk.done`.

Test in game (dev): select an actor in the console, then `OSVCall check oare-evening-walk` and
`OSVCall start oare-evening-walk`.
Preview in a browser: `tools\ui-serve.ps1`, then http://127.0.0.1:8777/index.html?offers=oare-evening-walk

## Requirements

Besides OStim VN and its requirements:

- [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732): every beat's scene; without it the story is off (reason scenes)

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OARE_StandingEmbraceKiss` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | oare-evening-walk, oare-evening-walk-ff |
| `OARE_StandingHandHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | oare-evening-walk, oare-evening-walk-ff |
| `OARE_StandingTwoHandsHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | oare-evening-walk, oare-evening-walk-ff |
| `OARE_StandingTwoHandsHoldingKiss` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | oare-evening-walk, oare-evening-walk-ff |
| `OStim2PSittingFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk-ff (fallback) |
| `OStim2PStandingCloseFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk-ff (fallback) |
| `OStim2PStandingCuddleHoldingHeadMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk (fallback) |
| `OStim2PStandingHandHoldingHighMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk (fallback) |
| `OStim2PStandingHandHoldingKissMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk (fallback) |
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk (fallback) |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | oare-evening-walk (fallback) |
