# Test: An evening walk

Automated: `node tools/test-examples.js` checks the stories.

## In game

1. With Open Animations RE: start any OStim scene with a partner by hand (MCM Overlay > **Show the overlay** = **Every OStim scene**; the default skips scenes started by hand); the Play button offers the walk
   (`oare-evening-walk`, or `oare-evening-walk-ff` for two women). Every beat plays its `OARE_` scene.
2. Without it: on load `OStimVN.log` warns about each swapped scene, the overlay says "Some scenes of this story are
   not installed. It plays stand-ins.", and the base OStim fallbacks play.
