# Example: an evening in three stories

One evening made of three stories with the same couple, linked with `then` (`ostimvn-core/docs/api.md` section 5): a standing
talk, a chair by the fire, then a rest on a bed. Each story is an ordinary story of its own; an end beat's `then` leads
on to the next one in the same OStim scene.

| Feature | Where | Docs |
|---|---|---|
| `then` to a chair, with a standing fallback | `evening-chain` beat `sit` | `ostimvn-core/docs/api.md` section 5 |
| `then` to a bed (no bed near: the scene ends) | `evening-chain-chair` beat `bed` | the same |
| an OStim undressing animation as a beat's scene (gloves) | `evening-chain` beat `gloves` | `docs/reference.md` section 9c |
| `undress` / `dress` per person and part (boots off, back on) | `evening-chain-chair` beats `talk`, `stay` | section 9c |
| `undress` for everyone (gloves and boots) | `evening-chain-bed` beat `sit` | section 9c |
| `equip` / `unequip` an object (a light) | `evening-chain-bed` beats `sit`, `after` | section 9d |
| a line's `expression` and a beat's `expression` (kiss) | `evening-chain-bed` beats `sit`, `slow` | section 9d |
| `excitement`, `climax` `"hold"` then `"allow"` | `evening-chain-bed` beats `lie`, `slow` | section 9d |
| `onClimax` to a quiet beat, `mute` | `evening-chain-bed`, beat `after` | section 9d |

```
evening-chain/
  OStimVN/scripts/evening-chain/
    pack.json, evening.json
```

No plugin: start it from the console in Riverwood's inn or a house with a chair and a bed near,
`OSVCall start evening-chain` (a partner selected in the console), or press Play in a scene started through OStim VN.

| Story | Where | How it goes on |
|---|---|---|
| `evening-chain` (Play button) | standing | "Sit down with her": she takes her gloves off (the beat `gloves` plays `OStim2PUndressGloves1MF`), then `then` `evening-chain-chair` on a chair; with no chair near, `evening-chain-stay` plays where they stand |
| `evening-chain-chair` | a chair (`talk`: `"undress": {"partner": ["feet"]}`; `stay`: `"dress"` the same) | "Go up and rest": `then` `evening-chain-bed` on a bed; with no bed near, the scene ends |
| `evening-chain-bed` | a bed (`sit`: both take off gloves and boots, she wears a light; `lie`: excitement, the player's climax held; `slow`: allowed; `after`: when someone climaxes) | ends the evening |
| `evening-chain-stay` | standing | the fallback when no chair is near |

No story sets `setup.undress`: with `false` OStim would undress nobody, not even for a beat.

The chair, bed and stay stories have `trigger: "quest"`: they never show as Play buttons on their own.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingHandHoldingLowMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain |
| `OStim2PStandingHugMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain |
| `OStim2PUndressGloves1MF` (an undressing animation, plays once) | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain |
| `OStim2PStandingKissEmbraceMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain |
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain |
| `OStimChair2PSittingOnLapMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain-chair |
| `OStimChair2PSittingKneelingMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain-chair |
| `OStim2PSittingMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain-bed |
| `OStim2PBothLyingMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain-bed |
| `OStim2PStandingHugFromBehindMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | evening-chain-stay |
