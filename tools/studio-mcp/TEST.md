# Test: going somewhere (move_to)

Automated: `node --test tools/studio-mcp/test.js` (add_beat and set_choice with `move_to`, next_scenes `to` and
`other_furniture`, find_scenes `other_furniture`, the reading hints). No DLL change: a move is a `then` chain, which
`examples/evening-chain/TEST.md` already tests in game.

## In the Studio

1. Open a story, go to an end beat: the "Then:" row has "or move them to…". Pick "a bed (new story)": a story
   `<story>-bed` appears in the list (same pairing and cast, trigger "quest", setup.furniture bed, a bed scene), and
   the row shows it with "they move to a bed".
2. Play the first story in Play mode: at the end the log says `then: <story> → <story>-bed` and the bed story plays.

## In game

1. With the Studio MCP: `new_story` (MF, Lydia, a standing scene), then `add_beat {"after": "start", "lines": [...],
   "move_to": {"furniture": "bed"}}`. Export or install the pack.
2. In an inn room, select Lydia, `OSVCall start <story>`. At the moving beat's end the screen fades, the couple is on
   the nearest bed in the new story's first scene, and its lines show. `OStimVN.log`: `chain: <story> -> <story>-bed`.
3. The bed story is no Play button in other scenes (trigger "quest").
4. Outdoors with no bed near: "No bed near: the scene ends here" (or the `fallback` story, when given).
