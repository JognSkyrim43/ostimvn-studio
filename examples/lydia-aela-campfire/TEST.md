# Test: Lydia and Aela: campfire

Automated: `node tools/test-examples.js` (section "campfire").

## In game

The line shows in the evening: from 18:00 to 04:00 (`when.hour [18, 4]`, as the README says). Use 20:00 for the
runs below (`set gamehour to 20`).

1. Journal: "Around the Fire", marker on Lydia.
2. At 17:00 the line "Let's sit by the fire." is not in Lydia's dialogue; at 18:00 it is.
3. A male player, at 20:00, with Aela within 2000 units (Jorrvaskr, or Aela as a follower): talk to Lydia, "Let's sit
   by the fire." The three-person scene starts and the lines go to Lydia and Aela.
4. Without Aela near: "Aela isn't here. Another night." Nothing changes.
5. Without Open Animations 3P Plus: the second beat plays `OStim3PStandingMFF` and `OStimVN.log` says so.
6. When the story ends the quest completes, a notice says "Lydia liked that." and `OStimVN.log` has
   `quests: start 'fire': Lydia's affection 0 -> 1`.
7. Once a day: "Another night by the fire?" shows from then on in the evening. After its story it is gone until a game
   day has passed (`OStimVN.log`: `rests until day ...`); wait 24 hours and it is back. Each time: "Lydia liked that."
8. Affection 3 or more (after two more evenings): "You seem happier these days." shows once; after Lydia's reply it
   never shows again.
9. Relationship ranks: `GetRelationshipRank` in the console on Lydia, with the player as the other (or a mod that shows
   it) follows the affection: friend at 1, confidant at 2, lover at 4, never lowered. If Lydia's rank was already
   higher (she is the player's housecarl: ally), only lover raises it.
10. Console on Lydia: `GetFactionRank OSVExCampfire_LydiaAffection` gives her affection.

Steps 1 to 10 passed in game on 2026-12-04 (male player, Lydia as housecarl: her rank stayed ally at affection 1
to 3 and went to lover at 4).
