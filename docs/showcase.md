# Showcase plan

What to show when recording OStim VN, where each feature appears, and a shot list. The main story is the Jenassa
showcase (`examples/jenassa-showcase`, its README has the beat graph and flags). Beat ids are given as
`story:beat`; `ch1` = `jenassa-showcase`, `hearth` = `jenassa-showcase-hearth`, `biz` = `jenassa-showcase-business`.

## Features and where they show

| Feature | Where | Notes |
|---|---|---|
| Text box, Next / Back, pages for long lines | every beat | Back before a beat's first line returns to the previous beat and its scene |
| Narrator lines (italic, no name) | `ch1:hire`, `ch1:table`, `ch1:night`, `ch1:kiss`, `ch1:dawn`, `hearth:sit`, `hearth:close` | |
| Named cast role with a real character id | all: `jenassa` = `Skyrim.esm|0B9982` | binds to Jenassa in any slot |
| Emotions and portraits | most lines: happy `ch1:hire`, angry `ch1:haggle`, sad `ch1:past`, shy `ch1:flirt`, surprised `ch1:paid`, default `ch1:dawn` | needs a portrait pack for Jenassa (Characters page, `docs/portraits.md`); without one the placeholder shows |
| Choices with a prompt | `ch1:hire` (3), `ch1:table` (3), `ch1:night` (3), `hearth:talk` (3), `biz:road` (2) | branches meet again at `table`, `night`, `dawn`, `close` |
| Talk-only beats (scene stays) | `ch1:paid`, `ch1:haggle`, `ch1:past`, `ch1:cheap`, `ch1:goodnight`, `hearth:home` | |
| Scene changes, OStim moves or jumps | `ch1:table` → `flirt`/`honest` → `night` → `kiss` → `clause` → `dawn` | Open Animations RE scenes |
| Another pack's scenes with base fallbacks | every `OARE_*` beat in `ch1` and `hearth` | without the pack the overlay says it plays stand-ins |
| Flags set on choices and the story's end | `jenassa.deal`, `jenassa.trust`, `jenassa.kissed`, `jenassa.ch1`, `jenassa.ch2` | Back undoes a choice's flags |
| Flags decide what comes next | `hearth` needs trust ≥ 2, `biz` needs trust ≤ 1 | `OSVCall flag jenassa.trust` shows the value |
| Furniture story | `hearth` on a bench (`setup.furniture` bench, required) | 4 bench scenes |
| Furniture fallback (`PickVersionExcept`) | `hearth` → `jenassa-showcase-hearth-standing` when no bench is near | `OSVCall playing` names the version |
| Pairing versions | `hearth` (FF) and its `F*` standing version | other pairings: `examples/recipe-versions` |
| Requirements and reason keys | `OSVCall check jenassa-showcase-hearth`: `flags`, `not-follower`, `no-bench` | |
| Quest / dialogue start, Papyrus events | Jenassa's quest (stages 10, 20, 30, 40/45; `OSV_ScriptEnd`, `GetFlag`) | the plugin `OSVEx_JenassaShowcase.esp`: the example's README |
| Console API | `OSVCall check/start/flag/playing/next/choose` | `ostimvn-core/docs/api.md` section 9 |
| Play button ("Stories for this scene") | any scene with Jenassa started through OStim VN with no story yet | all three stories are `manual` too |
| Scene panel: speed, OStim's menus, Look, End | top bar during any beat | speed shows only for scenes with several speeds; OStim's auto mode runs from OStim's key and the Director waits |
| Settings gear and MCM | gear: portraits, size, text size, background, labels, language | MCM: Show the overlay, cursor key, Reload stories |
| Characters page and portrait packs | gear → Characters and emotions; `/characters.html` | `examples/custom-follower` (Ingrid's portraits), `ostimvn-core/docs/packs.md` |
| Timed reading (dev test mode) | browser: `index.html?test=jenassa-showcase` | every choice beat has a `test` index |
| Studio: the Stories and Play steps | the Studio, Home > Start from an example: the Jenassa example | Play mode has a pairing switch; flags carry over between plays until Reset |
| Studio MCP / `osv-studio.js` | `would_play`, `find_scenes`, `check` | `docs/mcp.md` |
| Translations | all 13 overlay languages (gear → language) | `examples/recipe-translation`, `docs/script-text.md` |
| Three people | not in this story | `examples/lydia-aela-campfire` |
| A story that starts on its own, at a place | not in this story | `examples/lydia-inn-night` |
| Creatures (Requires OCreatures) | not in this story | `examples/farkas-blood-of-the-wolf` (a transform), `examples/ember-flame-atronach` (spells, a menu) |
| Quests made in the Studio | not in this story | `examples/lydia-chapters`, `examples/farkas-blood-of-the-wolf`, `examples/ember-flame-atronach` |
| Solo stories | not in this story | `ostimvn-core/tests/packs/ostimvn-dev/osvdev-solo.json` |

## Shot list

Set up: a female character, Jenassa in the Drunken Huntsman, evening, Cinematic OStim Camera on. Save first.

1. **Dialogue start (10 s).** Talk to Jenassa: "You look like you've seen a few fights." Show the journal (stage 20).
   Wait until 18:00, "About those terms." The scene starts with the overlay. (Without the plugin: `OSVCall start
   jenassa-showcase`.)
2. **Reading (20 s).** Click through `hire`. Show the portrait change on "five hundred septims" (happy). Click **‹**
   once to show Back.
3. **Choice (15 s).** At "What do you say?" pick **Ask why she sells her sword**: sad, then shy.
4. **Scene change (20 s).** At "Why her?" pick **You're the best. I asked around.** The scene moves to holding hands.
5. **Panel (15 s).** Point at the top bar: names with excitement, Look (camera), the gear (text size, portraits),
   then back. Optionally the OStim button and back.
6. **The kiss (20 s).** At "Before the night ends…" pick **Kiss her**: two scene changes, then `dawn` and the end.
   Show the quest notification and the journal (stage 40).
7. **Flags (10 s).** Console: `OSVCall flag jenassa.trust` (3).
8. **Bench (30 s).** Hire Jenassa, sit near a bench, `OSVCall start jenassa-showcase-hearth`: four bench scenes,
   a choice. Then move away from benches and start it again: the same chapter standing. `OSVCall playing` each time.
9. **The other branch (20 s).** Load the save, replay chapter 1 with **Pay her price**, **You were the cheapest.**,
   **Say good night**. `OSVCall check jenassa-showcase-hearth` says `flags`; "Strictly Business" plays instead.
10. **Tools (30 s, browser).** The Characters page with Jenassa's portraits; the Studio with the pack open (graph,
    a line edited, Play mode); `index.html?test=jenassa-showcase` playing by itself.
