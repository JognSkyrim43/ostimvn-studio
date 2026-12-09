# Test: Farkas: Blood of the Wolf

**Requires OCreatures** (the werewolf actor type) and its werewolf animations (`FlufyWerewolf...` scenes, FlufyFox pack). Without them stage
30's werewolf story doesn't play, and the start says "Farkas doesn't come."

Automated: `node tools/test-examples.js` (section "Farkas") walks these steps in the quest preview.

## In game

1. Finish Proving Honor (Companions, stage 200). Before that, Farkas has no new line: check it.
2. Journal: "Blood of the Wolf", stage 10, marker on Farkas. Talk to him: **Farkas, got a moment?** A woman gets
   `farkas-meet`, a man `farkas-meet-mm` (`OSVCall playing`).
3. Stage 20. During the day the line "You said you'd show me something." doesn't show. At 20:00 or later it does;
   pick it, `farkas-show` plays.
4. When the story ends: Farkas plays the werewolf transformation and turns into a werewolf (race
   `WerewolfBeastRace`; his gear comes off and is kept). Stage 30. His talk lines are gone.
5. Magic > Powers has **Call the wolf**. Cast it at him: a woman gets `farkas-wolf` (the werewolf scenes), a man
   `farkas-watch` (alone).
6. When it ends he turns back: race Nord, his gear back on. The quest completes (stage 40).
7. Save at step 5, load: he is still a werewolf; finish the story, he turns back. Save during the story at step 5,
   load: he turns back on load.
8. With Farkas cured (Purity done, `FarkasHasBeastBlood` false): at step 4 a notice says "Farkas doesn't turn now.",
   and step 5 plays `farkas-wolf-human`.
9. Check `OStimVN.log` for `transform:` lines, and that he never turns while in another quest's scene.
