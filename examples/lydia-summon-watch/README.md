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
