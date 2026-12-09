# Rules a story must not break

Short rules for writing a script pack by hand or with a model. Each rule links to its full text. Follow every rule,
then run `node tools/check-scripts.js <your pack folder>` and fix every `ERROR`.

## Files

1. Put each pack in its own folder: `OStimVN/scripts/<pack id>/`. Example: `OStimVN/scripts/my-first-pack/`.
2. Give the folder a `pack.json` with a name: `{ "name": "My first pack" }`.
3. Write every other file as one JSON object of scripts: `{ "my-story": { ... } }`.
4. Write valid JSON: double quotes, no trailing commas, no comments.

## Ids

5. Write script ids in lower case with `-`: `my-first-walk`. Not `My_First_Walk`.
6. Start every script id with your mod's prefix: `mylydia-ch1`, `mylydia-ch2`.
7. Never reuse a script id, in your pack or anyone else's.
8. Name beats with short lower-case words: `meet`, `walk`, `bye`. Never a bare number (`"1"`). Beat ids only need to be
   unique inside one script.
9. Name cast roles in lower case: `lydia`, `guard`. Never name a role `partner`, `partner2` or `narrator`.
10. Write character ids as `<plugin file>|<6 upper-case hex digits>`: `Skyrim.esm|0A2C8E`. Never `0a2c8e`, never the
    load-order prefix (`000A2C8E`).
11. Prefix flag names with your mod: `mylydia.trust`. Flags are shared by every mod.

## Scripts

12. Give every main script a `title`, a `start` and `beats`. Example: `"title": "A walk", "start": "meet"`.
13. Set `start` to a beat id that exists.
14. Use only the fields in `docs/reference.md`. Any other field is ignored.
15. Use `trigger` values `"manual"`, `"quest"`, `"scene"` or `"test"` only. Leave it out for `"manual"`.

## Beats

16. Give every beat exactly one of `"next": "<beat>"`, `"choices": [...]` or `"end": true`.
17. Point every `next` (beat and choice) at a beat that exists.
18. Make every beat reachable from `start`.
19. Make sure every beat can reach a beat with `"end": true`.
20. Give every beat at least one line in `say`.
21. Give a choice beat at most six choices.
22. Leave `scene` out of a beat that should keep the current scene (talk only).

## Lines

23. Write each line as `{ "who": "...", "text": "..." }`.
24. Use only these speakers: `player`, `narrator`, `partner`, `partner2`, `partner3`…, or a role from `cast`.
25. Use only these placeholders: `{player}`, `{partner}`, `{partner2}`…, `{partners}`, `{<role>}`. Case counts:
    `{Lydia}` is an error when the role is `lydia`.
26. Don't give lines or placeholders to an `optional` role.
27. In a solo story (pairing of one letter), give lines only to `player` and `narrator`.
28. Write one or two sentences per line.
29. Write `emotion` as a plain word (`"happy"`). Write `"default"` to switch back.

## Scenes

30. Use scene ids that exist, spelled exactly as the scene file (letter case counts). Copy them from
    `ostimvn-core/docs/resources.md` or the Studio's scene picker. Never guess an id.
31. Never use a transition scene as a beat's scene.
32. Use scenes with the same number of actors in every beat of a script.
33. Give every scene from an animation pack a `fallback` from base OStim with the same people:
    `"scene": "OARE_StandingHandHolding", "fallback": "OStim2PStandingHandHoldingLowMF"`. When no base OStim scene
    has those people (a flame atronach, any creature), there is none to give, and the checker doesn't ask for one.
34. Use furniture scenes only with `setup.furniture` of that type: a chair scene needs
    `"furniture": { "type": "chair" }`.

## Pairing and cast

35. Give every script a `pairing`: `"MF"`, `"FF"`, `"MM"`, `"MFF"`. Write letters `M`, `F`, `*` in upper case.
36. Write a creature pairing as a list: `[ { "sex": "F" }, { "type": "werewolf", "sex": "M" } ]`.
37. Use at most 8 slots.
38. Make every beat's scene fit the pairing: an FF version uses FF scenes.
39. Keep the slot order of the first scene in every later scene.
40. Keep the cast at most one smaller than the pairing: the player plus each non-optional role.
41. List in `setup.positions` and `setup.dominant` only `player` and roles from `cast`.

## Versions

42. Give a version `"versionOf": "<main script id>"`, its own `pairing`, `start` and `beats`.
43. Keep a version in the same pack as its main script.
44. Point `versionOf` at the main script, never at another version.
45. Give each member of a story a different pairing.
46. Put narrow pairings before wide ones. `"FF"` before `"F*"`.

## Values

47. Write flag values as `1`, `"+1"` or `"-1"`. Never `"1"`, `true` or `1.5`.
48. Write comparisons as `">=20"`, `"<3"`, `"==1"`, `"!=0"`, or a bare whole number. No decimals.
49. Write form ids as `"<plugin>|<6 hex digits>"`: `"MyStory.esp|000D62"`.
50. Write texts as a string or `{ "en": "...", "de": "..." }`. Always include `en`.

## Check and test

51. Run `node tools/check-scripts.js <pack folder>` after every edit. Fix every `ERROR`. Read every `warn`.
52. Play the story in the Studio (`docs/writing-stories.md` step 10) before testing in game.
53. Test in game with `OSVCall check <id>` first, then `OSVCall start <id>`.
