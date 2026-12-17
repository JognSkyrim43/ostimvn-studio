# Checker messages

Every error and warning that `node tools/check-scripts.js` and the Studio print, why it happens, and the exact fix.
The list comes from `web/js/check-core.js` and `tools/check-scripts.js` (every `err(` and `warn(` call;
the pairing texts of `pairingError` and the furniture texts of `furnitureMismatch`), plus the "not installed" warning
of `tools/studio-mcp/data.js`.

How to read a message:

```
ERROR script 'my-first-walk' beat 'meet': next 'wlak' does not exist
^^^^^ ^^^^^^^^^^^^^^^^^^^^^^ ^^^^^^^^^^^  ^^^^^^^^^^^^^^^^^^^^^^^^^^^^
level the script             the beat     what is wrong
```

- `ERROR`: the story is broken. The checker exits with code 1. Fix every error.
- `warn`: the story loads, but something is likely wrong. Read each one. Some are expected (the recipe or tutorial
  says so).
- The last two lines are always a count (`N scripts, N texts`; texts include the trigger lines of
  `ostimvn-core/overlay/data/lines.js`) and the result (`OK (N warning(s))` or `N error(s), N warning(s)`).
- In the messages below, `<x>` stands for a value the checker fills in.

Field rules: `docs/reference.md`. Short rules: `docs/rules.md`.

## Files and packs (check-scripts.js)

| Message | Why | Fix |
|---|---|---|
| `ERROR <pack>/pack.json: does not load: <JSON error>` | `pack.json` is not valid JSON | Fix the JSON (a missing comma or quote is the usual cause). Minimal file: `{ "name": "My pack" }` |
| `ERROR <pack>/pack.json: is not a JSON object` | `pack.json` is a list or a value | Make it an object: `{ "name": "My pack" }` |
| `warn  <pack>/pack.json: no name` | `pack.json` has no `name` | Add `"name": "My pack"` |
| `ERROR <pack>/pack.json: "api" is not a whole number >= 1` | `api` is text, a decimal, or below 1 | `"api": 1`, or leave it out |
| `warn  <pack>/pack.json: needs API <n>; this OStim VN has API 2, which leaves the pack out` | `api` is higher than this OStim VN's API version | Lower it to the version you need (`ostimvn-core/docs/api.md` section 1) |
| `ERROR <pack>/<file>: does not load: <JSON error> (the game skips this file)` | A pack file is not valid JSON | Fix the JSON at the position the message gives |
| `ERROR <pack>/<file>: is not a JSON object { "<script id>": script }` | The file's top level is a list or a value | Wrap the scripts: `{ "my-story": { ... } }` |
| `ERROR script '<id>': defined twice in one pack: <file a> and <file b> (the later file wins)` | Two files of one pack use the same script id | Rename one of them |
| `warn  script '<id>': defined in <file a> and <file b>: the later pack wins` | Two packs use the same script id | Prefix your ids with your mod name (`mylydia-walk`) |
| `ERROR checker: stopped on an unexpected value: <stack>` | A value the checker can't read (for example `"beats": null`) | Compare the script with `docs/reference.md`; give each field the listed type |
| `ERROR <pack>/quests.json: does not load: <JSON error> (the game leaves out the pack's quests)` | `quests.json` is not valid JSON | Fix the JSON; the Studio never writes over a file that doesn't load |
| `ERROR <pack>/quests.json: <where>: <what>` | A quest check (the same list the Studio's Quests step shows under Checks, in the same words) | Fix it in the Quests step; `docs/quests.md` explains each part |
| `ERROR <pack>/pack.json: the pack has quests (quests.json): set "api": 2 ...` | Quests need OStim VN API 2 | Add `"api": 2` to `pack.json` (saving in the Studio or any quest tool does it) |

## Script

| Message | Why | Fix |
|---|---|---|
| `ERROR script '<id>': is not an object { title, start, beats }` | The script's value is not an object | `"my-story": { "title": "...", "start": "a", "beats": { ... } }` |
| `warn  script '<id>': unknown field '<f>' (a typo? title, start, beats, ...)` | A field the format doesn't have | Fix the spelling, or remove it. Lines and choices go inside beats |
| `warn  script '<id>': no title` | A main script without `title` | Add `"title": "A walk with Lydia"` |
| `ERROR script '<id>': start beat '<b>' does not exist` | `start` is missing or names no beat | Set `"start"` to a key of `beats` |
| `ERROR script '<id>': priority must be a number` | `priority` is text | `"priority": 10` (no quotes) |
| `ERROR script '<id>' trigger: '<t>' is not scene, manual, quest, test` | Unknown trigger | Use one of those, or a list: `["manual", "quest"]` |
| `ERROR script '<id>': trigger "scene" needs a scene on the start beat '<b>': it is how the script is matched` | A `"scene"` story whose start beat has no `scene` | Give the start beat a `scene`, or use another trigger |
| `ERROR script '<id>': ids that start with 'osvdev-' are reserved for OStim VN's dev tests: rename it ...` | `osvdev-` ids belong to OStim VN's own dev tests (`ostimvn-core/tests/packs/ostimvn/`, `ostimvn-core/tests/packs/ostimvn-dev/`) | Give the story your mod's own prefix, e.g. `mymod-walk` |
| `warn  start scene <scene>: shared by <a>, <b> with no cast or requires: the one with the highest priority plays` | Two `"scene"` stories start in the same scene and nothing tells them apart | Give one a `cast` with an `id`, a `requires`, or a different start scene; or set `priority` on purpose |
| `ERROR script '<id>' sets: sets must be { flag: value }` | `sets` is not an object | `"sets": { "mymod.done": 1 }` |
| `ERROR script '<id>' sets: sets '<flag>': <v> is not a whole number or "+1" / "-1"` | A flag value that is a decimal, `true`, or text like `"1"` | Use `1`, `"+1"` or `"-1"` |

## Versions and pairing

| Message | Why | Fix |
|---|---|---|
| `ERROR script '<id>' versionOf: must be the id of the main script` | `versionOf` is not a string | `"versionOf": "my-story"` |
| `ERROR script '<id>' versionOf: names the script itself` | A script names itself | Name the main script |
| `ERROR script '<id>' versionOf: '<x>' is not a script` | No script has that id | Fix the spelling; the main script must be loaded |
| `ERROR script '<id>' versionOf: '<x>' is itself a version of '<y>': name the main script` | It names another version | `"versionOf": "<y>"` |
| `ERROR script '<id>' versionOf: '<x>' is in another pack (<p>): versions live in the main script's pack` | The main script is in a different pack | Move the version into the main script's pack folder |
| `ERROR script '<id>' pairing: '<p>' is not a pairing: one letter per OStim slot, M, F or * (e.g. "MF", "FF", "MFF"), or a list of slots` | Letters other than `M`, `F`, `*` (for example `"mf"` or `"M F"`) | Upper-case letters, no spaces: `"MF"` |
| `ERROR script '<id>' pairing: must be letters like "MF" or a list of slots [{ "sex": "F" }, { "type": "troll" }]` | `pairing` is a number, an object or an empty list | Use letters or a non-empty list |
| `ERROR script '<id>' pairing: has <n> slots; OStim VN takes 1 to 8 (in game the script is off: "invalid")` | A pairing with more than 8 letters or slots | Use at most 8 actors |
| `ERROR script '<id>' pairing: slot <i> must be { type, sex }` | A list item is not an object | `{ "sex": "F" }` |
| `ERROR script '<id>' pairing: slot <i>: type <t> is not an OStim actor type name` | A type with characters other than `a-z 0-9 _ - space`, or empty | Lower-case type name: `"werewolf"` |
| `ERROR script '<id>' pairing: slot <i>: sex <s> is not "M", "F" or "*"` | Wrong sex value | `"M"`, `"F"` or `"*"` |
| `ERROR script '<id>' pairing: slot <i>: an actor slot needs "sex" ("M", "F" or "*")` | An `npc` slot without `sex` | `{ "sex": "*" }` |
| `warn script '<id>' pairing: Slot <i> (<type>): creature sex depends on the load order. Leave it out unless the scene needs it.` | A creature slot specifies `"M"` or `"F"` | Use a type-only slot such as `{ "type": "atronachflame" }` and an opening scene that accepts either sex. Keep the sex when the scene specifically requires it. |
| `warn script '<id>' pairing: start scene '<scene>': slot <i> needs a <vagina or breast>, but with the pairing '<p>' the actor there is male and has none, so the game refuses the start ("Not now (requirements)")` | The story's first scene has a slot that needs a vagina or breast (OStim's default actor properties give those to females only), and no order of the pairing's actors puts a female there. The checker does not judge other requirements (a penis is given to every human by default) or your own actor-property files. | Start on a scene without that requirement (a standing or kissing one) and move to this one from there, or change the pairing or actors |
| `ERROR script '<id>' pairing: not a pairing` | Any other broken pairing | Rewrite it as in `docs/reference.md` section 7 |
| `ERROR script '<id>' pairing: the cast needs <n> actors. The pairing '<p>' has <k>` | More required actors than the pairing has slots | Remove an actor from Who, make them optional, or choose a pairing and scene with enough slots |
| `ERROR script '<id>' cast: the cast needs <n> actors. The opening scene '<s>' has <k>` | The opening scene has fewer slots than the cast needs | Remove an actor from Who, make them optional, or choose a scene with enough slots |
| `ERROR script '<id>' setup: positions names <n> actors; the pairing '<p>' has <k>` | `positions` lists more actors than the pairing | Remove names from `positions` |
| `ERROR script '<id>' pairing: '<other>' of the same story is for the same actors (<words>)` | Two members of one story have the same pairing | Change one pairing, or delete the duplicate version |
| `warn  script '<id>' pairing: never plays: '<other>' comes first in the story '<main>' and takes every '<words>' it takes` | An earlier member's pairing covers this one (for example `"F*"` before `"FF"`) | Make the earlier pairing narrower, or move the narrow version up in the file (main script first, then file order) |
| `warn  script '<id>' pairing: never plays: '<other>' comes first in the story '<main>' and takes any actors (it is for any pair)` | An earlier member has no pairing | Give that member a pairing |

## Scenes in beats

These need scene data. The command line and the Studio read every installed scene of the MO2 instance; without it the
command line knows only base OStim's folder, or just the `OStim` prefix.

| Message | Why | Fix |
|---|---|---|
| `ERROR ... beat '<b>': scene '<s>' is a transition (OStim moves on by itself to <d>): use the scene it leads to` | Transition scenes can't be a beat's scene | Use the scene named after "to" |
| `ERROR ... beat '<b>': scene '<s>' has <n> actors. The pairing '<p>' needs <k>` | Actor count differs from the pairing | Pick a scene with the pairing's count or make a version for the scene's count |
| `ERROR ... beat '<b>': scene '<s>' has <n> actors. The opening scene has <k>` | The scenes have different actor counts | Pick scenes with the same count or make a version for the other count |
| `ERROR ... beat '<b>': scene '<s>' is for <words>; the pairing '<p>' is for <words>` | The scene's slots don't fit the pairing's actors (for example an MF scene in an FF version) | Pick a scene for those actors. Example: FF versions use `OStim2PStandingCloseFF`, `OStim2PSittingFF` |
| `ERROR ... beat '<b>': scene '<s>' puts the actors in other slots than the story's first scene '<f>' (...). Pick a scene with the same slot order or set positions on this beat` | Same actors, other slot order than the first scene | Choose matching slots or set `positions` on the beat |
| `ERROR ... positions needs all <n> actors in slot order` or `positions: '<role>' is not a cast role` | The beat needs a complete order | Name every actor once using cast roles. Include the player exactly once except in watch stories |
| `warn ... with intended sex only, <role> is in a slot for the other sex` | The scene conflicts with the order on at least one path | Check the last beat with `positions` on each path or choose a matching scene |
| `warn  ... beat '<b>': scene '<s>' wants a male actor in slot <i>; the pairing allows any sex there` | The pairing has `*` where the scene needs a sex | Set that slot's sex in the pairing, or accept that some actors won't fit |
| `warn  ... beat '<b>': scene id case: use '<Id>' (scene '<id>')` (also `fallback`) | The id differs from the scene file's only in letter case. OStim finds it, but reports its own spelling, and the overlay compares ids exactly | Copy the spelling the message gives |
| `warn  ... beat '<b>': scene '<s>''s Lead slot is <slots>; the first scene's is <slots>: <who> takes the Lead here` (or `is not dominant here`) | `setup.dominant` is set and the scene or a change in actor order gives the Lead to someone else | Pick a scene whose dominant slots match the first scene's, or accept the change |
| `warn  ... beat '<b>': scene '<s>' is on a <type>, but the story uses no furniture` | A furniture scene in a story with `setup.furniture` `false` | Set `"furniture": { "type": "<type>" }`, or pick a standing scene |
| `warn  ... beat '<b>': scene '<s>' has no furniture, but the story uses a <type> when one is near` | A standing scene in a story on furniture (`required` not set) | Pick a scene for that furniture, or set `furniture` to `false` |
| `warn  ... beat '<b>': scene '<s>' has no furniture, but the story uses a <type>` | Same, with `required: true` | Same |
| `warn  ... beat '<b>': scene '<s>' is on a <a>, but the story uses a <b>` | Different furniture types | Use the scene's type in `setup.furniture` |
| `warn  ... beat '<b>': scene '<s>' has a standing actor: with Snap to nearby bed on, it plays standing on the mattress when a bed is free. ...` | A scene with an actor tagged `standing` or `handstanding` in a story with Snap to nearby bed | Pick a scene with the Place filter "Works on bed or floor" (`find_scenes` `"bed_safe": true`), or turn the snap off |
| `warn  ... beat '<b>': scene '<s>' doesn't tag every actor's posture: with Snap to nearby bed on, check it on a bed in game, ...` | An actor of the scene has no posture tag (lying, kneeling, all fours, standing) | Check it on a bed in game, or pick a scene that works on bed or floor |
| `warn  ... beat '<b>': scene '<s>' needs a <bed type>: with Snap to nearby bed on, the story plays on the floor when no bed is free, ...` | A bed scene in a story with Snap to nearby bed: on the floor the jump is refused and the story stops | Pick a scene that works on bed or floor, or end on the floor and move to a bed with `then` and a `fallback` story |
| `warn  ... beat '<b>' then: no fallback: when no free <bed type> is near, the scene ends. ...` | A `then` to a bed without `fallback` | Add `"fallback": "<a story that plays where they are>"` |
| `warn  ... beat '<b>': fallback '<s>' ...` | Any of the scene messages above, for a fallback | Same fixes, for the fallback |
| `warn  ... beat '<b>': scene '<s>' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack` | The scene is not in base OStim | Add `"fallback": "<base scene>"` with the same actors. Not shown when no base OStim scene can take the version's actors at all (see below) |
| `warn  ... beat '<b>': scene '<s>' looks like a base OStim id but base OStim has no such scene: a typo? Closest: <ids>.` | A scene id that starts with `OStim` but doesn't exist | Copy one of the closest ids |
| `warn  ... beat '<b>': fallback '<s>' looks like a base OStim id but ...` | Same, for a fallback | Same |
| `warn  ... beat '<b>': no fallback is a base OStim scene (<ids>): without those packs this beat keeps the current scene` | Every fallback is from a pack | Add a base OStim fallback |
| `warn  ... beat '<b>': scene '<s>' is not installed in this load order (nor its fallback). This beat keeps the current scene.` | Neither the scene nor any fallback is in the installed scenes | Install the pack, or add a fallback that is installed |
| `ERROR ... beat '<b>': has a fallback but no scene` | `fallback` without `scene` | Add `scene`, or remove `fallback` |
| `ERROR ... beat '<b>': fallback must be a scene id or a list of scene ids` | Empty list, or a non-string | `"fallback": "OStim2PStandingHugMF"` |

The two "base OStim fallback" warnings above are skipped when no base OStim scene fits the version's actors at all:
the pairing (or, without one, the start scene's slots) in any slot order, each slot taking every actor the pairing
allows. Then there is no fallback to add. Examples: a creature pairing (a flame atronach: base OStim has no creature scenes).
The check needs scene data (the MO2 instance or base OStim's folder); without it the warnings stay.

The checker says nothing about a manual story with no character in the cast. That is a story for any partner. To
tie it to one character, give a cast role an `id`.

## Beats

| Message | Why | Fix |
|---|---|---|
| `ERROR ... beat '<b>': has none of next / choices / end: it would stall` | The beat has no way on | Add `"next": "<beat>"`, `"choices": [...]` or `"end": true` |
| `ERROR ... beat '<b>': has next and choices; use exactly one of next / choices / end` | Two ways on (any pair) | Keep one |
| `warn  ... beat '<b>': unknown field '<f>' (a typo? scene, fallback, ...)` | A field beats don't have (`line`, `lines`, `text`...) | Lines go in `say` |
| `ERROR ... beat '<b>': noBack must be true or false` | The value is a string, number, or another non-boolean value | Use `"noBack": true` to cut Back history or leave the field out |
| `warn  ... beat '<b>': noBack has no effect on the start beat because there is no earlier history` | The story has no route back to its start that can carry earlier history | Remove `noBack` from the start beat |
| `ERROR ... beat '<b>': next '<x>' does not exist` | `next` names no beat | Fix the beat id |
| `ERROR ... beat '<b>': choices must be a non-empty list` | `choices` is empty or not a list | At least one `{ "text": "...", "next": "..." }` |
| `ERROR ... beat '<b>' choice <i>: next '<x>' does not exist` | A choice goes nowhere | Fix the beat id |
| `ERROR ... beat '<b>' choice <i>: no text` | A choice without text | Add `"text"` |
| `warn  ... beat '<b>': <n> choices; more than about six is hard to read` | More than six choices | Split them over two beats |
| `ERROR ... beat '<b>': test <n> is not a choice index` | `test` past the last choice | `test` counts from 0: two choices allow 0 or 1 |
| `warn  ... beat '<b>': no lines` | `say` is empty or missing | Add a line. A beat with no lines passes at once |
| `warn  ... beat '<b>': beat id '<n>' is a whole number: the Studio lists such ids first, the game keeps the file order, so they can disagree on the first beat. Use a name like 'b<n>'` | A beat id such as `"1"` | Rename it: `"b1"`, or a word |
| `ERROR ... beat '<b>' prompt: no text` | `prompt` is empty | Remove `prompt` or give it text |
| `warn  script '<id>': beat '<b>' is never reached from the start` | No `next` or choice leads there | Link to it, or delete it |
| `ERROR script '<id>': from beat '<b>' no path reaches an end` | A loop or dead end with no `end` after it | Add an `end` beat that the beat can reach |
| `ERROR ... beat '<b>' sets: ...` and `ERROR ... choice <i> sets: ...` | Same as the script `sets` messages | Same fix |
| `warn  ... beat '<b>': every line is by an optional role (<roles>): without that actor the beat shows no line` | All lines of the beat belong to optional roles | Add a line by the player or the narrator |

## Lines and text

| Message | Why | Fix |
|---|---|---|
| `ERROR ... line <i>: a line must be { who, text }` | A line is a string or a list | `{ "who": "player", "text": "Hello." }` |
| `ERROR ... line <i>: who '<w>' is not player, partner, partner2..., narrator, or a cast role` | Unknown speaker (case counts: `Lydia` is not `lydia`) | Use a cast role name exactly as in `cast` |
| `ERROR ... line <i>: who '<w>': the story is for the player alone: the line would show with no name. Give it to the player or the narrator` | A `partner` line in a solo story | Give it to `player` or `narrator` |
| `ERROR ... line <i>: who '<w>': the story has <n> actor(s) besides the player: the line would show with no name. Give it to someone in the scene` | `partner3` in a three-actor story, for example | Use a speaker who is in the scene |
| `ERROR ... line <i>: emotion must be a string` | `emotion` is not text | `"emotion": "happy"` |
| `ERROR ... line <i>: emotions must be { actor: emotion }` | `emotions` needs an object | `"emotions": {"partner": "happy"}` |
| `ERROR ... line <i>: emotions: unknown portrait actor ...` | the key does not identify a portrait actor | use a cast role, `player`, `partner`, `partner2`, and so on |
| `ERROR ... line <i>: emotions '<actor>': use a portrait emotion name ...` | the value is not a valid portrait filename stem | use 1–32 lowercase letters, digits, underscores or hyphens |
| `ERROR ... line <i>: no text` (also `choice <i>` and `prompt`) | Empty text | Write the text |
| `ERROR ...: text is a list; use a string or { en: ..., de: ... }` | Text is a list | A string, or a language map |
| `ERROR ...: no text in the main language (de): it is what shows when a language has no translation` | A language map without the pack's main language (`pack.json` `"language"`, default `en`), or with it empty | Add the main-language text (in the Studio: write it in Stories) |
| `ERROR <pack>/pack.json: "language" is not a two-letter lower-case code ("en", "de")` | `"language": "German"` or `"DE"` | Use the code: `"de"` |
| `warn  ...: language code '<c>' is not two lower-case letters` | `"EN"`, `"en-US"`, `"english"` | `"en"`, `"de"`, `"ru"` |
| `ERROR ...: unknown placeholder {<x>}` | A `{word}` that is not a placeholder or cast role (case counts) | Use `{player}`, `{partner}`, `{partner2}`, `{partners}` or `{<role>}` |
| `warn  ...: {<x>}: the story is for the player alone, so it reads "them"` | `{partner}` in a solo story | Remove it |
| `warn  ...: {<x>}: the story has <n> actor(s) besides the player, so it reads "them"` | `{partner3}` in a story with two others | Use a placeholder for someone in the scene |
| `warn  lines '<kind>': not a trigger kind (start, node, faster, slower, auto, climax, end)` | In `ostimvn-core/overlay/data/lines.js` only | Use one of those kinds |

## Memory for SkyrimNet

The story's `memory` and `memoryInterrupted` and an end beat's `memory` (`docs/reference.md` section 13b). Unknown
placeholders in them are the error above.

| Message | Why | Fix |
|---|---|---|
| `ERROR ... memory: must be a text: "{player} and {lydia} ..." or { "en": "..." }` | A number, a list or `true` | One or two sentences as a string |
| `ERROR ... memory: every language's text must be a string` | A language map with a non-text value | `{ "en": "..." }` |
| `ERROR ... memory: is empty: leave the field out, or write one or two sentences` | `"memory": {}` | Remove the field, or write the text |
| `warn  ... memory: is empty: SkyrimNet gets nothing (or the auto summary) ...` | `"memory": ""` (or only spaces and markup) | Write one or two sentences, or remove the field |
| `warn  ... memory: is about <n> characters: SkyrimNet gets the first 400 (cut at a word) ...` | Too long (names count as about 10 characters each) | Who, what, where, how it ended, in one or two sentences |
| `warn  ... memory: names no one (only he / she / they) ...` | No placeholder and no name in it: the NPC can't tell who it was about | Use `{player}` and the cast roles: `"{lydia} kissed {player} by the fire."` |
| `warn  ... beat '<b>' memory: only an end beat's memory is sent ...` | `memory` on a beat with `next` or `choices` | Move it to the end beat, or to the story |

## Cast, setup and requires

| Message | Why | Fix |
|---|---|---|
| `ERROR script '<id>' cast: role '<r>': use a name like "lydia" (not partner, narrator)` | A role named `partner`, `partner2`, `narrator`, or not starting with a letter | Rename the role: `lydia`, `guard` |
| `ERROR script '<id>' cast: role '<r>': id '<x>' is not "player" or "<plugin>|<6 hex>"` | Wrong character id | `"Skyrim.esm|0A2C8E"`: plugin file name, `|`, 6 hex digits (write them upper case) |
| `ERROR script '<id>' setup: positions: '<r>' is not a cast role` | `positions` names an unknown role | Use `player` or a role from `cast` |
| `ERROR script '<id>' setup: dominant: '<r>' is not a cast role` | Same for `dominant` | Same |
| `ERROR script '<id>' setup: furniture must be false or { type: "bed", radius, required }` | Wrong `furniture` value (for example `"bed"`) | `"furniture": { "type": "bed" }` or `false` |
| `ERROR script '<id>' requires: unknown requirement '<k>' (quest, global, ...)` | Unknown key | Use a key from `docs/reference.md` section 11 |
| `ERROR script '<id>' requires.quest: '<f>' is not "<plugin>|<6 hex>"` (also `requires.global`) | Wrong form id | `"MyStory.esp|000D62"` |
| `ERROR script '<id>' requires.quest: '<c>' is not a comparison like ">=20"` (also `requires.global`) | Wrong comparison | `">=20"`, `"==10"`, or `10` |
| `ERROR script '<id>' requires.rank: '<r>' is not a cast role` | Unknown role | Use a role from `cast` |
| `ERROR script '<id>' requires.rank: '<c>' is not a comparison` | Wrong comparison | `">=3"` |
| `ERROR script '<id>' requires.item: '<f>' is not "<plugin>|<6 hex>"` | Wrong form id | `"MyStory.esp|000D70"` |
| `ERROR script '<id>' requires.item: the count must be a whole number` | `1.5` or `"1"` | `1` |
| `ERROR script '<id>' requires.nearby: '<r>' is not a cast role` | Unknown role | Use a role from `cast` |
| `ERROR script '<id>' requires.nearby: the radius must be a number` | `"2000"` | `2000` |
| `ERROR script '<id>' requires.follower: names a role that is not in the cast` | Unknown role | Use a role from `cast` |
| `warn ... Only if: “Following you” requires <name> to follow the player` | The current load order doesn't list that character as a follower or someone the player can recruit | Change **Following you** in Story Settings or choose another character |
| `ERROR script '<id>' requires.hour: use two numbers 0-24 [from, to], e.g. [18, 4]` | Wrong `hour` | `[18, 4]` |
| `ERROR script '<id>' requires.flags: '<k>': '<c>' is not a comparison` | Wrong comparison (decimals count as wrong) | `1`, `">=1"` |
| `ERROR script '<id>' requires.condition: use "<plugin>|<6 hex>" of a perk with conditions` | Wrong form id | `"MyStory.esp|000D80"` |
| `warn  script '<id>' requires.furniture: also set setup.furniture to that type` | `requires.furniture` without matching `setup.furniture` | `"setup": { "furniture": { "type": "bed" } }` |

## How the story reads (warnings only)

Hints on how a story plays, never errors: each has an easy way out, and keeping the story as it is is fine when that is
what it wants. The scene levels come from each scene's OStim actions: apart or talking, holding, kissing or touching,
foreplay, sex.

| Message | Why | Fix |
|---|---|---|
| `warn  ... beat '<b>' choice <i>: choice text is <n> characters: keep choices to a few words ...` | A choice over 60 characters reads like a paragraph on a button | A few words ("Take her to the bed"); the lines carry the detail |
| `warn  ... beat '<b>' line <i>: line is <n> characters: ... split it into two lines` | A line over 240 characters fills the text box | Split it into two lines |
| `warn  ... beat '<b>': lines <i> and <j> say nearly the same thing (<words>) ...` | Two lines of a beat share most of their words (a rewrite left both) | Cut one, or let the second move things on |
| `warn  ... beat '<b>': only narrator lines in an intimate scene step (<level>) ...` | A foreplay or sex step told by the narrator alone | A line or two from the actors in it; a face (`expression`) or `excitement` |
| `warn  ... beat '<b>': a big step: scene '<to>' (<level>) comes right after '<from>' (<level>) in beat '<a>' ...` | From little contact straight into foreplay or sex, with no OStim move between the two scenes | A beat between (closer, kissing, undressing, foreplay): `next_scenes {"scene": "<from>", "to": "<to>"}` lists OStim's steps between. Keep it if the jump is wanted |
| `warn  ... beat '<b>': undresses before its choices, but choice "<c>" leads to '<n>' with less ...` / `plays sex before its choices ...` | The beat already does what a choice should decide ("Stay dressed", "Stay with foreplay") | Put the `undress` or the scene on the branch beats |
| `warn  ... beat '<b>' climax: "now" on a beat whose scene ... has no sex ...` | the release ("now", or "allow" in a story with sex but none after it) sits on a kiss, sitting or afterglow beat, so the climax comes after the sex stopped | move `climax` and the finishing line to the sex beat, or `"onClimax": {"player": "<this beat>"}` on the sex beat |
| `warn  ... beat '<b>' climax: "allow" with no "hold" on an earlier beat does nothing ...` | OStim allows climax by default | `"climax": {"player": "hold"}` on an earlier beat, or drop it |
| `warn  ... beat '<b>': the sex is a single scene step that ends the story ...` | The only sex step is the last beat, with no climax and no afterglow | A few steps: sex, `"climax": "hold"` and an `onClimax` beat after. Or keep it short on purpose |
| `warn  ... beat '<b>': scene '<s>' has a Lead slot and the lines make an actor lead, but with <pairing> either actor may get that slot ...` | Two actors of the same sex: OStim may seat either one in the dominant slot | `setup.dominant: ["<role>"]` |
| `warn  ... beat '<b>': the story ends on the climax ('<b>') ...` / `the afterglow '<b>' after the climax has no line from the actors in it ...` | The story ends on the climax beat, or the beat after it has only the narrator | An afterglow beat (cuddling, lying together) with a line or two from both. Keep it if the user wants it to end there |
| `warn  ... beat '<b>': speed <n>: scene '<s>' has <k> speeds (0 to <k-1>), so it plays at <k-1> ...` | OStim's speeds count from 0, and the DLL clamps a higher one to the top | A speed the scene has, or no speed |
| `warn  script '<id>' setup: <pairing>: a female (male) player fits <n> slots, and nothing says which one ...` | Three or more actors, two or more of the player's sex: OStim may seat the player in any of those slots | `setup.positions` with the roles in slot order, `"player"` included (or `setup.dominant: ["player"]`) |
| `warn  ... sets: flag '<f>' is named like a quest stage, but a flag moves no quest ...` | A flag such as `mymod.stage` set to stage numbers | A quest start's `endings` (a stage per end beat) or `on_end` (`docs/quests.md`) |
| `warn  script '<v>': this version has no beat(s) '<b>' ... that the main story '<m>' has ...` | A version written from the main story (it shares beat ids with it) left out beats or choices | Copy them into the version, or keep it shorter on purpose |

## Reasons the game gives (not checker messages)

`CheckScript` and the Studio's "Would it play?" return reason keys such as `cast`, `actors`, `sexes`, `scenes`,
`pending`, `busy`, `flags`. Their meaning and fixes: `ostimvn-core/docs/api.md` section 4, "Reason keys".

## Watch stories

Checker (errors unless marked): `a watch story has no player in the scene` (a `player` role or id in the cast),
`names the player` (`setup.positions` / `dominant`), `'player' is not in a watch scene` (a beat's `undress`, `dress`,
`expression`, `excitement`, `climax`, `equip`, `mute` for `player`), `leave belongs on an end beat`,
`leave is for watch stories`, `a version can't change watch`, `join: ...` (the next story must not be a watch story,
its pairing is the watch pairing plus the player, the cast roles are the same), `a watch story needs "api": 3`.
Warnings: `no narrator line` on the first beat, `"allow"` on a watch beat, `trigger "scene"` on a watch story.

The warning `no path reaches an end after "now"` means the story needs a route to an end beat through
`next` or choices. With the next OStim VN core on OStim 7.5.2a, a watch story can use `"climax": "now"`
on a sex beat and continue to an afterglow. Other OStim builds may end the scene right after the climax.
The current beat stays readable. Next closes the story without completing it unless it was already on an end beat.

Game reasons: `cell` (a cast actor is in another cell than the player), `busy` (a scene of the player or another watch runs),
`not-watch` / `watch` (a watch story started in a player's scene, or the other way round), `join` (the player does not fit the
next story's scene). In `OStimVN.log`: `watch start`, `watch bind`, `watch end (thread n): <why>`, `join: ...` and `camera: watch ...`.

## Seat, focus and swap places (API 5)

Fields: `docs/reference.md` section 10, "Watch from a seat, and swap places".

| Message | Meaning | Fix |
|---|---|---|
| `ERROR ... a seat, focus or swap needs "api": 5 in pack.json` | An older OStim VN turns the story off | Save the pack in the Studio (it raises `api`), or set `"api": 5` |
| `ERROR ... setup.seat: must be { "who": "player", ... }`, `unknown field`, `furniture '<x>' is not chair, bench or none`, `radius ...`, `required ...`, `ref ...` | The DLL turns the story off on a wrong seat field | Use the fields in section 10 |
| `ERROR ... who '<x>': in a watch story the seat is the player's` | A watch story seats only the player | Set Who sits to the player |
| `ERROR ... the player sits only in a watch story` | A player story's seat is for the actor who left in a swap | Set `who` to that cast role, or remove the seat |
| `ERROR ... who '<x>' is not a cast role` | The swap's next story must have the leaver in its cast | Add them to the cast |
| `WARN ... only a swap seats <role>` | No watch story's end swaps into this story | Link it from a watch story's end beat with `then.swap`, or remove the seat |
| `ERROR ... Choose the seat's opening scene` | No `scene` and furniture is not `none` | Pick one per sex (Story settings → Seat) |
| `ERROR ... <scene> has 2 actors: a seat scene is for one actor`, `has no furniture`, `is on a bench: the seat looks for a chair first`, `is for a man` | The scene can't play on the seat | `find_scenes {"seat": "M"}`; a bench-only scene needs furniture `bench` |
| `WARN ... <scene> is for a man: a female player doesn't sit down` | One plain id for one sex | Give `{ "M": ..., "F": ... }` |
| `WARN ... <scene> is not in the scene list: without it the seat doesn't start` | The scene isn't installed | Pick an installed one |
| `ERROR ... focus is "main" ... or "seat"` | A beat's `focus` has another value | `main` or `seat` |
| `ERROR ... seat: use a seat scene, or { "scene", "speed", "climax": "now", "undress", "dress" }`, `climax: only "now"`, `speed must be a whole number` | A beat's `seat` is malformed | Use those fields |
| `WARN ... seat needs a seat` / `focus needs a seat` | The story has no `setup.seat`; OStim VN skips the field | Add a seat, or remove the field |
| `ERROR ... 'player' sits in the seat: <field> doesn't reach them` | `excitement` / `equip` for the seated player | Use the step's Seat row, or name a cast role |
| `ERROR ... swap is for a watch story's end beat`, `swap needs the player in a seat` | `then.swap` outside a seated watch | Make it a watch story with a player seat |
| `ERROR ... swap: '<role>' is not a cast role in the scene`, `a beat can't both join and swap`, `swap keeps the scene where it is: remove furniture`, `a beat can't both leave and swap` | The swap's fields clash | Keep `story` and `swap` only |
| `ERROR ... swap: '<story>' is a watch story` | After a swap the player is in the scene | Use a player story |
| `ERROR ... swap: '<story>' has no seat for <role>` | The next story doesn't seat the leaver | Set its Seat to that role, or make it with "Create another story…" / `new_story {"swap_to": ...}` |
| `WARN ... swap: no version of '<story>' is for a male (female) player in <role>'s place` | For that player the swap is refused in game and the beat stays | Add a version for that pairing |
| `ERROR ... swap: no version of '<story>' is for the player with the actors who stay` | No player can complete the swap | Fix the next story's pairing (the actors who stay plus the player) |

Game reasons (corner message "You can't swap places. <reason>"): the scene ended, the seat is still starting, a fight,
an actor too far away or in another cell, no version of the next story fits, its opening scene doesn't fit, no seat
scene for the leaver, no free seat. In `OStimVN.log`: `seat: ...`, `focus: ...`, `swap: preflight ...`, `swap: refused: ...`,
`swap: step N ...`, `swap: done ...`.
