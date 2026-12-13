# By the atronach's light

**Requires OCreatures**, API 4 of OStim VN, and the Billyy animation assets listed below.

A short quest with one Talk start. Recruit Lydia, then ask **[VN] Could we light the trail?** The start
summons a flame atronach near her before checking the Watch story. Lydia and the atronach enter the
scene while the player watches. **Keep watching** ends the scene and dismisses the summon.
**Leave** lets Lydia and the atronach carry on, then dismisses it when the NPC scene ends.

The cast names the atronach base `Skyrim.esm|0204C0`. Its pairing uses `{ "type": "atronachflame" }`
so a load-order change to the creature's sex does not rule out the story. Lydia fills the human
female slot. The Watch story uses OCreatures' `OCrAtronachFlameIdleFX`. Install its assets from
**OCreatures - Billyy (fork)** with `SLALAnimObjBillyy.esp`.

Run `node tools/build-examples.js` from the Studio checkout to produce the ESL-flagged
`OSVEx_LydiaSummon.esp` and `SEQ/OSVEx_LydiaSummon.seq`. The plugin and SEQ go beside
this example's `OStimVN/` folder in the mod.

## A seat variant (API 5)

The player can watch from a chair instead of standing. Add a seat to the Watch story's `setup` and raise
`pack.json` to `"api": 5` (the Studio does both: Story settings → Seat):

```json
"seat": { "who": "player", "furniture": "chair", "required": false,
          "scene": { "M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF" } }
```

With no free chair or bench near them, the player stands and the story plays as it does now.
The camera still opens on Lydia and the atronach; give a beat `"focus": "seat"` to show the player, and
`"focus": "main"` to turn back. A swap is not offered here: the next story would put the player in a scene with the
atronach, which needs player + creature scenes. The seat and swap together: `docs/recipes.md` recipe 12.
