# Test: Lydia: chapters

Automated: `node tools/test-examples.js` (section "Lydia: chapters").

## In game

1. Journal: "Lydia's Trust", stage 10, marker on Lydia. With Lydia not following, "You seem quiet today." doesn't
   show. Make her follow you: it shows. A man gets `lydia-word`, a woman `lydia-word-ff`.
2. Stage 20. Before 18:00 the evening line doesn't show; after it does. `lydia-evening` plays.
3. Stage 30. Away from any bed, "Let's rest a while." gives "Not on the floor, my Thane. Let's find somewhere to sit properly." Next to a
   bed it plays `lydia-rest`. Pick "Say nothing and sit with her": `OSVCall flag lydia.trust` is 1.
4. The quest completes (stage 40).
5. Start any OStim scene with Lydia by hand (MCM Overlay > **Show the overlay** = **Every OStim scene**; the default skips scenes started by hand): the Play button offers "Lydia: Whiterun memories", and "Lydia: burdens"
   while she follows you.
6. End a chapter's scene early (End scene): the stage doesn't change and the line shows again.
