# Test: Lydia: a night at the inn

Automated: `node tools/test-examples.js` (section "Lydia: a night at the inn") and `node tools/test-quests.js`
(section "event starts and places").

## In game

A male player with Lydia as a follower (the stories are for a man and a woman). Enable `OSVEx_InnNight.esp`.

1. Journal: "A Room for the Night", stage 10, objective "Take Lydia to an inn" with a marker on Lydia.
2. Walk into the Bannered Mare with Lydia. About 3 seconds after the load, "A room for the night" plays with no
   click. `OStimVN.log`: `quests: event 'arrive': start 'arrive' (osvex-inn / inn) fires`. The journal moves to
   stage 20.
3. Walk into a house or a shop instead: nothing happens. Walk in sneaking: nothing happens.
4. Stage 20, inside the inn: Lydia's dialogue has "Join me for a drink?"; outside the inn it doesn't.
5. Rent a room, sleep. On waking, "Morning at the inn" plays and the quest completes.
6. Close OStimNet's Configure Scene dialog with Cancel if it opens.

Steps 1, 2, 3 (a house, sneaking into the inn), 4 (inside) and 5 passed in game on 2026-12-04 (the Sleeping Giant
Inn in Riverwood, Lydia as a follower).

## Not tested in game yet

- Step 4 outside the inn: "Join me for a drink?" is hidden there.
- Skipping an event while a menu, a dialogue, a fight or a scene is on (only the load screen case was seen:
  `the game is busy`).
- An "hour" event, and the weather conditions (`IsRaining`, `IsSnowing`, `IsPleasant`, `IsCloudy`): unit tests only.
