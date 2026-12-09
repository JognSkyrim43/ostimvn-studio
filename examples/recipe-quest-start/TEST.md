# Test: For modders: a story started from Papyrus

Automated: `node tools/test-examples.js` checks the stories (`node tools/check-scripts.js` too).

## In the Studio

1. Start from an example > For modders: a story started from Papyrus > Copy to my mods. Play mode: play `recipe-quest-start` for each pairing it has (Who under
   the title); every beat's scene plays and every choice leads on.

## In game

1. Near a partner who fits, `OSVCall check recipe-quest-start` says "" and `OSVCall start recipe-quest-start` plays it.
2. Once the plugin exists (`TODO.md`): Lydia's topic starts the story; the quest's `OSV_ScriptEnd` handler moves it on.
