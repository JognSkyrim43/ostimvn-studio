# Script reference

Every field of a script pack, one table per object. This file is the canonical home of the script format. The
formal schema is `ostimvn-core/spec/script.schema.json`; the checker is `web/js/check-core.js` (run it with
`node tools/check-scripts.js`). Where the schema, the checker and the DLL differ, this file says which one wins in
game. Words in **bold** are defined in the glossary in `ostimvn-core/docs/README.md`.

- New to this? Start with `docs/writing-stories.md`.
- Rules in one page: `docs/rules.md`. Every checker message: `docs/errors.md`.
- When a script plays, the Papyrus API, events and reason keys: `ostimvn-core/docs/api.md`.

## 1. Files and folders

```
<Your mod>/                                   the MO2 mod folder
  OStimVN/scripts/<pack id>/                  one script pack
    pack.json                                 the pack's name (section 2)
    <any name>.json                           a pack file: { "<script id>": script, ... } (section 3)
  OStimVN/portraits/<pack id>/                optional portrait pack (docs/packs.md)
  Scripts/*.pex, Scripts/Source/*.psc         optional Papyrus
  <YourMod>.esp                               optional plugin
```

- In game the folder is `Data/OStimVN/scripts/<pack id>/`. The DLL reads it once when the game starts, and again
  when the player clicks **Reload stories** in the MCM (`OStimVN.ReloadStories()`).
- A folder is a pack only when it has a `pack.json`; the DLL skips any other folder.
- The pack id is the folder name. The DLL loads packs in folder-name order, and the files of a pack in file-name
  order (`ostimvn-core/dll/src/PackLoad.cpp`, `LoadPacks`).
- Every `*.json` file in the folder except `pack.json` is a pack file. A file that is not valid JSON is skipped
  and logged (`scripts: <file> does not load: ...`). A UTF-8 BOM is fine.
- A script id is global across all packs. If two packs define the same id, the later pack (by folder name) wins and
  the log says `scripts: '<id>' in pack <b> replaces the one in pack <a>`.

## 2. `pack.json` (script pack)

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `name` | string | none | `"My Lydia Story"` | Shown in the Studio and in the Characters page's reason for using a linked portrait pack. The checker warns `no name` without it |
| `author` | string | none | `"You"` | Informational |
| `portraits` | list of portrait pack folder IDs | `[]` | `["guild-college"]` | Preferred portrait packs while any story from this pack plays, first ID first. Each ID is 1–64 lower-case letters, digits, hyphens or underscores. Invalid entries and missing packs are skipped. See [Which image shows](https://github.com/JognSkyrim43/ostimvn-core/blob/main/docs/packs.md#which-image-shows) |
| `version` | string | none | `"1.0.0"` | Informational |
| `description` | string | none | `"Three chapters with Lydia."` | Informational |
| `api` | integer ≥ 1 | `1` | `1` | The lowest OStim VN API version the pack needs (`ostimvn-core/docs/api.md` section 1). A pack that needs a newer one is left out (the log and the MCM say so). The checker errors on a value that is not a whole number ≥ 1 |
| `category` | string | none | `"Recipes"` | The Studio's home page groups the examples by it under Start from an example (`Showcase`, `Tutorials`, `Recipes`, `Examples`, `For modders`). The DLL does not read it |
| `summary` | string | none | `"Choices that branch and meet again."` | One line under the example's name on the Studio's home page. The DLL does not read it |
| `order` | integer | none | `5` | The order within its category on the home page (smaller first; simple before advanced). The DLL does not read it |
| `status` | `"draft"` | none | `"draft"` | Examples only: an example still being made (its `TODO.md` says what is missing). The Studio exe and `ostimvn-core/tools/release.ps1` leave it out. The DLL does not read it |
| `requires` | list | none | `[{ "name": "OCreatures", "link": "https://www.loverslab.com/files/file/49059-ocreatures/", "detect": { "plugin": "OCreatures.esp", "type": "atronachflame", "scene": "OCr" }, "for": "the creature scenes" }]` | What the mod needs besides OStim VN. `detect` is how the Studio finds it in the scene scan: a plugin name, an actor type, or a scene id prefix (any one found counts). `optional: true` when a fallback plays without it. The Studio shows dependency status under Start from an example. For missing story scenes, the runtime and the Studio use the name of the longest matching `detect.scene` prefix. Prefixes are case-insensitive and can be a string or a list. The runtime checks scene availability in OStim and reads the name and scene prefixes for the warning |
| `id` | string | the folder name | `"my-lydia-story"` | Only `tools/check-scripts.js` reads it (for the "same pack" rule of versions). The DLL always uses the folder name. Leave it out |
| `language` | two-letter code | `"en"` | `"de"` | The main language: every text of the pack is written in it (section 12). A text with no translation for the player's language shows in it. The Studio asks for it when a mod is made (Mod settings changes it). The DLL hands it to the page with each script (`language`). The checker errors on a value that is not two lower-case letters |
| `translatedFrom` | object | none | `{ "en": { "my-story/title": ["Ein Spaziergang", "A walk"] } }` | Studio translation history. Each language records the source and translation for each text. A changed source makes the translation outdated (section 12). Studio and its tools write this field. The DLL ignores it |

For an animation pack with its own scene prefix, add an entry such as
`{ "name": "My Animation Pack", "detect": { "scene": ["MyPack_"] }, "optional": true }` to the manifest's `requires` list.
Use a specific prefix when providers share an ID stem. The game can name common packs from their prefixes and shows
the scene ID when the source is unknown. A pack may be present with an individual scene missing from its installed modules.

Declare a separate prop plugin under `detect.plugin` and a required mesh provider by `name`. A body setup
uses the same `requires` list. Studio recognizes common body mods by name, or you can write
`{ "name": "My body setup", "kind": "body" }` for a custom requirement.

## 3. Pack file

A JSON object. Each key is a **script id**, each value a script (section 4).

| Key | Rule |
|---|---|
| script id | Lower-case letters, digits and `-`, starting with a letter or digit (`^[a-z0-9][a-z0-9-]*$`, the schema's pattern). Prefix it with your mod: `mylydia-ch1`. The checker does not test the pattern; the schema does. Unique across every installed pack |

```json
{
  "mylydia-ch1": { "title": "Chapter 1", "start": "a", "beats": { "a": { "say": [], "end": true } } },
  "mylydia-ch2": { "title": "Chapter 2", "start": "a", "beats": { "a": { "say": [], "end": true } } }
}
```

## 4. Script

A **main script** has a `title`. A **version** has `versionOf` (section 6) and may leave the title out.

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `title` | text (section 12) | none (warning `no title`) | `"A walk with Lydia"` | Shown as "Story: <title>" while it plays and on the Play button. Required unless the script is a version |
| `start` | string | required | `"meet"` | The id of the first beat. It must exist. A start beat without a `scene` starts the thread in the story's first scene (the first beat, in file order, with an installed scene) |
| `beats` | object: beat id → beat | required, at least one | `{ "meet": { ... } }` | Section 9. Beat ids are any string; use lower-case words |
| `watch` | `true` | none | `true` | A watch story (API 3, `ostimvn-core/docs/api.md` section 12): the thread holds only the cast, the player watches. `pairing` counts the NPCs only; no `player` role or per-actor field for `player`; player lines are thoughts. The main script's, like `trigger`. Needs `"api": 3` in `pack.json` |
| `trigger` | `"manual"`, `"quest"`, `"scene"`, `"test"`, or a list of them | `"manual"` | `["manual", "quest"]` | How the story starts. Section 5 |
| `public` | boolean | `false` | `true` | Keeps nearby NPCs on their normal schedules. Set it for scenes that need witnesses. Versions inherit it and can set their own value. Watch stories and cast roles named onlooker, bystander, watcher, spectator or audience are always public. Role variants such as `onlooker2` and `bystander_guard` also count |
| `priority` | number | `0` | `10` | Higher first: the order of Play buttons, and which `"scene"` story wins a start scene |
| `pairing` | letters or a list of slots | none (any actors) | `"MF"` | Who the script is for. Section 7 |
| `versionOf` | script id | none | `"mylydia-ch1"` | Makes this script a version of that main script. Section 6 |
| `cast` | object: role → role entry | `{}` | `{ "lydia": { "id": "Skyrim.esm|0A2C8E" } }` | Named actors in the story. Section 8 |
| `setup` | object | `{}` | `{ "positions": ["player", "lydia"] }` | How `StartScript` builds the OStim scene. Section 10 |
| `requires` | object | `{}` | `{ "follower": "lydia" }` | Game state the story needs. Section 11 |
| `sets` | flags object | none | `{ "mylydia.ch1": 1 }` | Flags changed when the story reaches an `end` beat and the player clicks Next. Not applied when the scene ends first. Section 13 |
| `mute` | moans (section 9d) | none | `{ "lydia": true }` | Applied when the story starts. Not taken over by versions |
| `onClimax` | `{ who: beat }` (section 9d) | none | `{ "everyone": "after" }` | On every beat, for the climaxes the beat's own `onClimax` doesn't name. Not taken over by versions |
| `memory` | text | none | `"{lydia} and {player} watched the stars from the roof of Breezehome."` | With SkyrimNet installed: what each NPC of the cast remembers when the story reaches an end beat. Section 13b |
| `memoryInterrupted` | text | none | `"{lydia} and {player} were interrupted before they reached the roof."` | The same, when the story is cut short. Without it nothing is sent then. Section 13b |

Any other field: the checker warns `unknown field '<name>'`. A field of the wrong type (for example `"priority": "10"`)
turns the script off in game (reason `invalid`; the log says `scripts: '<id>' (pack <p>): <why>: the script is off`).
The DLL adds `pack` (the pack id) and the story pack's portrait metadata to every script it loads. Set `portraits` only in the pack manifest.

## 5. `trigger`

OStim VN acts only on OStim scenes started through its API (`StartScript`, `StartScriptWith`,
`StartScriptNearby`, `Start`, `OSVTest`, `OSVCall`), unless the player sets `Show = all` in `OStimVN.ini`
(`ostimvn-core/docs/api.md` section 3). Inside such a scene:

| Value | The story plays when |
|---|---|
| `"manual"` (default) | The scene has no story yet: the overlay shows a **Play** button for every manual story that can play with the scene's actors, highest `priority` first. A mod can also start it by id |
| `"quest"` | A mod starts it by id (`OStimVN.StartScriptWith("<id>", actor)`). Never offered as a Play button |
| `"scene"` | A scene OStim VN owns with no story yet (`OStimVN.Start(builder, "")`, or any player scene with `Show = all`) starts in this story's start scene, and the story can play with the actors. Of several, the highest `priority` wins. Needs a `scene` on the start beat |
| `"test"` | Dev tests only. Only `OSVTest` and `OSVCall` start it. `CheckScript` from a mod returns `"test"` |

A list combines them: `["manual", "quest"]` is offered as a Play button and can be started by a mod. Every value
also allows a start by id; only `"test"`-only scripts refuse it.

## 6. Versions (`versionOf`)

A **story** is a main script plus its **versions**. Every member is a whole script with its own `start` and
`beats`. The story id is the main script's id.

| Rule | Detail |
|---|---|
| Target | `versionOf` names a main script: it exists, is not the script itself, is not a version, and is in the same pack. Otherwise the version is off (reason `invalid`) |
| Inherited fields | A version takes the main script's `title`, `trigger`, `priority`, `cast`, `requires`, `setup`, `sets`, `public`, `watch`, `memory` and `memoryInterrupted` unless it sets them itself (`x-inherited` in `ostimvn-core/spec/script.schema.json`, `kInherited` in `ostimvn-core/dll/src/PackLoad.cpp`). It never inherits `start`, `beats` or `pairing` |
| Choice | Anything that takes the story id (Play, `StartScript`, `CheckScript`, `OSVCall`) tries the main script first, then the versions in file order, and plays the first that fits the actors. `ostimvn-core/docs/api.md` section 3, "Pairing versions", has the full rule |
| Own id | A version's own id plays only that version |
| Distinct pairings | No two members may have the same pairing (checker error). A member with no pairing, or a wider pairing, placed before another one hides it (checker warning `never plays`) |
| Flags | Flags are global (section 13). The last choice (`GetLastChoice`) is stored per story |

## 7. `pairing`

Who the script is for. Two forms.

**Letters** (actors only): one letter per actor, `M`, `F` or `*` (any sex). `"MF"`, `"FF"`, `"MM"`, `"MFF"`,
`"F*"`. One letter (`"M"`, `"F"`, `"*"`) is a solo story: the player alone (`ostimvn-core/docs/api.md`, "Solo stories").

**A list of slots** (needed for creatures):

| Slot field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `type` | string, lower case | `"npc"` | `"werewolf"` | OStim's actor type for the slot. Actors are `"npc"`. Creature packs add types. `GET /api/actor-types` lists the installed ones |
| `sex` | `"M"`, `"F"` or `"*"` | `"*"` for a creature slot; required for an `npc` slot | `"F"` | The sex the slot takes |

```json
"pairing": [ { "sex": "F" }, { "type": "werewolf", "sex": "M" } ]
```

`"MF"` is short for `[ { "sex": "M" }, { "sex": "F" } ]`.

| Rule | Detail |
|---|---|
| Count | 1 to 8 slots. A longer pairing is a checker error, and the DLL turns it off (`invalid`) |
| Order | The order does not matter. `"FM"` and `"MF"` are the same actors. The DLL **seats** the pairing in the slot order of the story's first scene (the start beat's scene, else the first beat with an installed scene) |
| Scenes | Every beat's `scene` and every `fallback` must have as many actors as the pairing, the same actor type in each slot, and a fitting sex where the scene's slot names one, in the order active on that path. A beat can change that order with `positions` |
| No pairing | The script takes any sexes. The actor count must equal the start scene's actor count (reason `actors` otherwise). Beats are not checked against sexes |
| Sexes | Counted the way OStim fills slots. `ostimvn-core/docs/api.md` section 3, "Sexes, as OStim counts them" |

## 8. `cast`

Named roles. Keys are role names; values are role entries.

| Role entry field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `id` | character id | none | `"Skyrim.esm|0A2C8E"` | The role is that character. Without `id`, the role is "any other actor" |
| `optional` | boolean | `false` | `true` | The story can play without this role's actor |
| `name` | text (section 12) | none | `{ "en": "Colette", "ru": "Колетта" }` | What the speaker tab and `{role}` show for this role's actor, in the language in use. Without it they show the actor's name from the game. Translated like other texts (`list_translations` key `<story>/cast/<role>/name`) |

| Rule | Detail |
|---|---|
| Role names | Start with a letter; then letters, digits, `_` or `-`. Use lower case (`lydia`); the schema allows only lower case. Not `partner`, `partner2`, `narrator` |
| Character id | `"<plugin>|<local form id, 6 hex digits>"` of the base NPC record, or `"player"`. Write the plugin name exactly as the file is named; the hex digits may be in any case (`Skyrim.esm|0A2C8E`), the DLL compares them case-insensitively. `ostimvn-core/docs/resources.md` "Finding a character id" |
| Binding | When the story starts, roles with an `id` take the actor with that id. Then roles without an `id` take the remaining actors that are not the player, in the order the actors were given (the `StartScript` call's). The binding is made once and kept for the whole thread, even when the actors are reordered for the scene's slots. A thread OStim VN did not start binds in OStim's order. A missing non-optional role: the story does not play (reason `cast`) |
| Role `player` | A role named `player`, or with `"id": "player"`, is the player |
| Count | The player plus every non-optional role must fit the pairing (checker: `the cast needs N actors`) |
| Optional roles | Don't give lines or `{placeholders}` to an optional role. When the actor is absent, its line shows with no name and `{role}` shows as written |

## 9. Beat

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `scene` | OStim scene id | none | `"OStim2PStandingHugMF"` | The Director moves OStim there before the lines show: OStim's own move when one lands there, else a jump. No `scene`: the OStim scene stays as it is. A transition scene (one of OStim's undressing scenes, section 9c) plays once; the lines show where it leads. Not for the start beat |
| `fallback` | scene id, or a list | none | `"OStim2PStandingHandHoldingLowMF"` | Used when `scene` is unavailable. The first installed one wins. With none available, the beat keeps the current scene and still plays its lines and choices. Needs `scene`. Prefer base OStim scenes |
| `say` | list of lines (section 9a) | required | `[ { "who": "player", "text": "Hello." } ]` | The lines, in order. An empty list is allowed (warning `no lines`) |
| `next` | beat id or ordered list of routes | none | `"walk"` | After the last line, Next goes there. For routes, the first passing entry wins (section 11) |
| `choices` | list of choices (section 9b), at least 1 | none | see below | After the last line, the choices show |
| `prompt` | text | `"What do you do?"` | `"What do you say?"` | The line over the choices |
| `end` | `true` | none | `true` | After the last line, Next ends the story: the script's `sets` apply, `OSV_ScriptEnd` is sent with 1, and the OStim scene stops. A quest start's `endings` match the played end beat's id case-insensitively across the main story and its versions (see [Their scene or yours](extend-a-mod.md) for handoffs). |
| `then` | object | none | `{ "story": "mymod-by-the-fire", "furniture": "chair" }` | Only with `end`: instead of stopping, the same OStim scene moves to that furniture and plays the next story with the same actors. Fields `story` (required), `furniture`, `ref`, `radius`, `fallback`: `ostimvn-core/docs/api.md` section 5, "Then". In a watch story `"join": true` adds the player to the NPCs' thread and plays `story`, a story with the player (`ostimvn-core/docs/api.md` section 12) |
| `positions` | list of cast roles | keep current order | `["guide", "player"]` | All actors once, in OStim slot order. Include the player except in watch stories. Takes effect before the scene and carries forward on this path until changed. See recipe 2 |
| `speed` | integer ≥ 0 | none | `1` | OStim's speed when the beat shows |
| `leave` | `true` | none | `true` | Only with `end`, only in a watch story: the watcher walks away and the NPCs carry on (climax allowed, auto mode back on) instead of the scene stopping. Section 12 of `ostimvn-core/docs/api.md` |
| `undress` | clothes (section 9c) | none | `{ "lydia": ["top"] }` | OStim takes these clothes off when the beat shows going forward |
| `dress` | clothes (section 9c) | none | `"all"` | OStim puts back on what it took off in this scene, when the beat shows going forward |
| `expression` | faces (section 9d) | none | `{ "lydia": "kiss" }` | Faces when the beat shows going forward |
| `excitement` | 0–100 (section 9d) | none | `{ "lydia": 60 }` | OStim's excitement when the beat shows going forward. Back restores it |
| `climax` | `"hold"`, `"allow"`, `"now"` (section 9d) | none | `{ "lydia": "hold" }` | Holds climax off, allows it again, or makes it happen |
| `equip`, `unequip` | equip objects (section 9d) | none | `{ "lydia": "strapon" }` | OStim puts the objects on / takes them off |
| `mute` | moans (section 9d) | none | `true` | `true`: no moans or talk; `false`: back on |
| `onClimax` | `{ who: beat }` (section 9d) | none | `{ "lydia": "after" }` | While the beat shows, that actor's climax goes to that beat (before the story's `onClimax`) |
| `noBack` | boolean | `false` | `true` | Makes this the earliest beat Back can reach once it shows |
| `memory` | text | none | `"{lydia} turned {player} down at the Bannered Mare."` | Only with `end`: sent to SkyrimNet instead of the story's `memory` when the story ends here, so each route reports its own outcome. Section 13b |
| `sequence` | OStim sequence id | none | `"OCR_FM_CaressHug"` | Plays the sequence; when it ends the story goes on by itself (section 9d). Not with `scene` or `choices` |
| `sets` | flags object | none | `{ "lydia.met": 1 }` | Applied when the beat shows going forward |
| `test` | integer ≥ 0 | `0` | `1` | Dev tests (`OSVTest`, `?test=`): the choice index to take. Must be a valid index |
| `hold` | number ≥ 0 | `3` | `2` | Dev tests: seconds to wait after the last line |

A beat has exactly one of `next`, `choices` or `end`. Every beat must be reachable from `start`, and from every beat
some path must reach an `end` beat. Loops are allowed when they have a way out.

### 9a. Line (`say[]`)

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `who` | string | required | `"lydia"` | `player`, `narrator`, `partner` (the first actor who is not the player), `partner2`, `partner3`… (the next ones, in OStim's order), or a cast role. Narrator lines are italic and show no name |
| `text` | text | required | `"You wanted a word, {player}?"` | Section 12 |
| `emotion` | string | none | `"happy"` | The speaker's portrait shows that image from this line on, until a later line changes it. `"default"` switches back. A missing image falls back to `default` (`ostimvn-core/docs/packs.md`) |
| `emotions` | object | none | `{"lydia": "happy", "player": "shy"}` | Sets portrait emotions when any line shows, including narration. Use cast roles, `player`, `partner`, `partner2`, and so on. Each change persists and uses the same fallback as `emotion`. The speaker's `emotion` wins if both target the same actor, even through different keys. |
| `expression` | OStim expression event | none | `"kiss"` | The speaker's face in game plays it when the line shows (section 9d). Not on narrator lines |

### 9b. Choice (`choices[]`)

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `text` | text | required | `"Hug {lydia}"` | The button. Placeholders work. A few words; at most about six choices (warning above six) |
| `next` | beat id | required | `"hug"` | Where the choice goes |
| `sets` | flags object | none | `{ "lydia.trust": "+1" }` | Applied when the player picks it |

Choices are hidden while OStim's auto mode runs.

### 9c. Clothes (`undress`, `dress`)

OStim does the undressing. A story says when, and who:

| Value | Means | Example |
|---|---|---|
| `"all"` | everyone, everything | `"undress": "all"` |
| a part, or a list of parts | everyone, those parts: `head`, `top`, `bottom`, `hands`, `feet`, or a biped slot number 30–61 | `"undress": ["top", "feet"]` |
| an object | per actor: `player`, `partner`, `partner2`…, a cast role, or `everyone`; each takes `"all"` or parts | `"undress": { "lydia": "all", "player": ["top"] }` |

- `undress` calls OStim's `OActor.Undress` (`"all"`) or `OActor.UndressPartial` (parts); `dress` calls `OActor.Redress` /
  `RedressPartial`. On one beat `dress` runs first, then `undress`.
- OStim takes off only what its own settings allow (its undressing slot list; wigs only with "undress wigs"). It
  remembers what it took off and puts it all back on when the scene ends, also without `dress`. With OStim's "animate
  redress" on, NPCs dress with an animation then.
- `dress` puts back only what OStim took off in this scene. OStim's own undressing still runs: with its "undress mid
  scene" / "partial undressing" settings on (the defaults), a later scene whose action needs it (sex, oral...) takes the
  clothes off again.
- In Skyrim the body slot (32, in `top`) is the whole outfit. `bottom` affects only underwear and pelvis slots 49 and 52–54. Use `top` or `all` to remove the outfit; both also take off helmets, hoods and circlets (head slots 30, 31, 42, 43).
- `top` and `all` also take off head-slot items (slots 30 head, 31 hair-slot helmets and hoods, 42 circlet, 43 ears, 44,
  55; items only, never the body or hair mesh): a helmet on a bare torso is not wanted in a scene. `head` alone takes
  only those; a slot number (`32`) takes only that slot. `all` runs `OActor.Undress` and then `UndressPartial` for the
  head slots, because `Undress` leaves helmets on. OStim's own undressing slot mask skips slots 31 and 42 (and any
  `NoStrip` item), so most helmets would stay on anyway: OStim VN takes the worn head-slot items off itself and puts
  them back on `dress` and when the scene ends (an armor that sits only on slot 31 is treated as hair and stays).
- Back doesn't undo clothes.
- `setup.undress: false` sets OStim's "no undressing" on the scene: OStim then ignores `undress` too (checker warning).
  To start dressed and undress on a beat, leave `setup.undress` out (OStim's own "undress at start" is off by default).
- Animated undressing: a beat's `scene` may be one of OStim's undressing scenes (tag `undressing`, transitions: they play
  once and move on). Base OStim has them for two actors, MF, standing: `OStim2PUndressTop1MF`, `...Bottom1MF`,
  `...Gloves1MF`, `...Head1MF`, `...Boots1MF` (the woman, slot 2) and `OStim2PUndressBottom0MF` (the man), between the hubs
  `OStim2PUndressingHub0MF` / `Hub1MF`. Open Animations RE adds more (`OARE_StandingUndressingFemaleGloves`...). The
  animation takes the clothes off itself (OStim's `OStimUndressPartial` annotations); find them with the Studio's scene
  picker or `find_scenes {"tags": ["undressing"], "include_transitions": true}`.

### 9d. Faces, climax, excitement, objects, moans, sequences

OStim does the work through its `OActor` / `OThread` functions; a beat says when and who. Every field below but
`onClimax` and `sequence` takes a bare value (everyone) or an object per actor (`player`, `partner`, `partner2`…, a
cast role, or `everyone`), like clothes (section 9c). They run when the beat shows going forward, in this order:
`mute`, `unequip`, `equip`, `excitement`, `climax` hold / allow, `expression`, `climax` now.

| Field | Value | Example | OStim |
|---|---|---|---|
| `expression` | an expression event: base OStim has `kiss`, `moan`, `spank`, `climax`; mods add more (the `events` of files in `SKSE/Plugins/OStim/facial expressions`). `"none"`: OStim's own face again | `{ "lydia": "kiss" }` | `OActor.PlayExpression` / `ClearExpression` |
| line `expression` | the same, on the line's speaker, when the line shows (also when read again) | `{ "who": "lydia", "text": "...", "expression": "moan" }` | `PlayExpression` |
| `excitement` | 0–100 | `{ "lydia": 60, "player": 20 }` | `OActor.SetExcitement` |
| `climax` | `"hold"`: no climax until allowed (also none from OStim's auto climax animations); `"allow"`: again; `"now"`: a climax at once, also while held | `{ "player": "hold", "lydia": "now" }` | `StallClimax` / `PermitClimax` / `Climax` |
| `equip`, `unequip` | an equip object type or a list: base OStim has `strapon`, `light`, `tongue`, `tail`, `book`; mods add more (`SKSE/Plugins/OStim/equip objects`). The player's choice in OStim's settings picks which strap-on etc. | `{ "lydia": ["strapon"] }` | `EquipObject` / `UnequipObject` |
| `mute` | `true`: no moans or talk; `false`: back on. Also on the story: applies when it starts | `{ "lydia": true }` | `Mute` / `Unmute` |
| `onClimax` | `{ who: beat }`: when that actor climaxes (OStim's count goes up), the destination becomes the earliest beat Back can reach. `everyone`: anyone. The beat's own entries come first, then the story's. A climax during a move to a beat is handled on arrival. With `"climax": "now"` and a matching `onClimax` on the same beat, the story jumps as soon as the actor climaxes. That beat's text shows for under a second. Put the climax line on the previous beat or use `next` instead of `onClimax`. | `{ "lydia": "after", "everyone": "done" }` | the climax count in OStim's thread |
| `sequence` | an OStim sequence id (a file in `SKSE/Plugins/OStim/sequences`, from an animation pack: Open Animations / AA Sequences, OStim Community Resource...) | `"OCR_FM_CaressHug"` | `OThread.PlaySequence` |

- Back doesn't undo these, except excitement: a story that sets `excitement` on any beat restores every actor's
  excitement on Back to what it was when that beat was entered.
- OStim takes equip objects off, unmutes and ends held climaxes when the scene ends.
- `sequence`: OStim navigates to the sequence's first scene (or jumps there) and plays its scenes with their timings.
  Next and Back between beats wait while it runs. A matching `onClimax` stops the sequence before going to its
  destination. It also takes priority if the same update reports the sequence ending. Otherwise the sequence ending
  takes the beat's normal route (`next` or `end`).
  When it doesn't start within 5 seconds (not installed, or it doesn't fit these actors), the log says so and Next
  goes on. A beat with `sequence` has no `scene` (the sequence moves the scene) and no `choices`.
- A climax `"now"` with an `onClimax` for that actor goes to that beat.
- Watch stories hold natural climaxes automatically. With the next OStim VN core on OStim Standalone 7.5.2a,
  use `"climax": "now"` on the sex beat, then `next`, choices or `onClimax` to continue to an afterglow.
  The NPC scene stays active across beats and scene changes. On other OStim builds the scene may end right
  after the climax. The current beat stays readable, choices disappear and Next closes the story. Only an
  end beat counts as completion.
- With the supported OStim Standalone 7.5.2a DLL, OStim's end-on-orgasm settings are suspended for the player
  thread while a story is playing. This covers forced and natural climaxes for any actor, including OStim's
  player, male, female and all-actors settings. The story can finish its last beat and apply its end effects.
  The player's OStim MCM values are preserved, and manual scene stops still work.

The runtime guard checks the OStim.dll build and the original timer instructions before installing. For player stories it uses
OStim's own player-thread lifecycle events and works independently of Skyrim SE or AE addresses. Other OStim
DLL builds retain their usual end-on-orgasm behavior and log that the guard is unavailable.

## 10. `setup`

Used by `StartScript`, `StartScriptWith` and `StartScriptNearby` (`ostimvn-core/dll/papyrus/OStimVN.psc`). `Start` with your own
`OThreadBuilder` ignores it.

| Field | Type | Default | Example | Behaviour |
|---|---|---|---|---|
| `positions` | list of role names (or `player`) | none | `["player", "lydia"]` | A preference for OStim's slot order. The seated pairing and the first scene's slots come first; then `dominant`; then `positions`; then the given order. OStim must accept the order (its own start check) |
| `dominant` | list of role names (or `player`) | none | `["player"]` | These actors are dominant (`OThreadBuilder.SetDominantActors`); the others are submissive. They sit in the first scene's dominant slots: the slots its scene file tags `dominant`, else slot 1. When no fitting order allows it, the log says so and the best order is used. A beat whose scene has other dominant slots is a checker warning (the role becomes dominant there) |
| `furniture` | `false`, or an object | unset = `false` | `{ "type": "bed", "radius": 1500, "required": true }` | `false` or unset: no furniture, and OStim asks no "use bed?" question. An object: the nearest furniture of that OStim type within `radius` |
| `furniture.type` | string | required | `"chair"` | Any OStim furniture type (`bed`, `chair`, `bench`, `table`, ...) |
| `furniture.radius` | number > 0 | `1500` | `2000` | Search radius in game units |
| `furniture.required` | boolean | `false` | `true` | `true`: `CheckScript` returns `no-<type>` when none is near |
| `duration` | number (minutes) | `120` in a watch story | `30` | Watch stories only: how long the NPC thread may run (OStim's NPC threads end after 5 minutes by default). 1 to 600 |
| `undress` | boolean | OStim's setting | `false` | `true`: everyone fully undressed at the start (`OThreadBuilder.UndressActors`). `false`: OStim undresses nobody all scene, not even for a beat's `undress` (`NoUndressing`). Unset: OStim's settings (by default dressed at the start, undressed as the scenes need it). In the Studio: "Clothes at the start" |
| `auto` | boolean | OStim's setting | `false` | `false`: OStim's auto mode off |
| `postDialogue` | boolean | OStim's setting | `false` | `false`: no OStim post-scene dialogue |
| `seat` | object | none | `{ "who": "player", "furniture": "chair", "scene": { "M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF" } }` | API 5. In a watch story: the player sits in a chair or on a bench near the cast, in a one-actor scene of their own. In the next story of a swap: the cast role who took the player's seat. See "Watch from a seat" below |

Every beat's scene must fit the furniture: a bed scene needs `furniture` with a bed type; standing scenes also play
on a bed; a chair scene needs a chair. The checker warns about mismatches.

**Snap to nearby bed if free** (Story card → Place, or Settings → Scene setup → Furniture): a checkbox and a radius.
It writes `"furniture": { "type": "bed", "radius": 512, "required": false }` (the radius is editable, in game units;
512 is about one room). In game the story starts on the nearest free bed or bedroll within the radius on the same
floor, and OStim places scenes without furniture on the mattress; with no free bed, the same opening plays on the
floor where the actors stand (`ostimvn-core/docs/api.md` section 5). Off by default. The checkbox is off and greyed
out when the story already uses other furniture or a required bed. Only `"required": false` written out counts as the
preset: a plain `{ "type": "bed" }` (a chain's next story, an older story) is left as it was.

Every scene of such a story must work on a bed and on the floor. The scene picker's Place filter "Works on bed or
floor" (the default for these stories; `find_scenes` `"bed_safe": true` is the same filter) keeps scenes with no
furniture, not a transition, and every actor tagged `lyingback`, `lyingfront`, `lyingside`, `kneeling` or `allfours`
and none `standing` or `handstanding`; scenes where an actor lies come first. Tags only guide the choice. The checker
warns about a scene with a standing actor, a scene that doesn't tag every actor's posture, and a scene that needs a
bed (it can't play on the floor). For a story that is part standing and part on a bed, keep it on the floor and move
to the bed from an end beat with `then` and a `fallback` story; the checker warns about a move to a bed without one.

### Watch from a seat, and swap places (API 5)

The DLL side is `ostimvn-core/docs/api.md` section 12, "Seat and focus" and "Swap places". The pack needs `"api": 5`;
the Studio raises it when it saves a story that uses a seat, a beat `seat` or `focus`, or `then.swap`.

| Field | Type | Default | Behaviour |
|---|---|---|---|
| `seat.who` | `"player"` or a cast role | `"player"` | `player` in a watch story. In a player story: the role who sits after a swap (the story must be the target of a watch story's `then.swap`, else the checker warns that the seat stays empty) |
| `seat.furniture` | `chair`, `bench`, `none` | `chair` | `chair` tries a bench when no chair is free. Chair scenes play on benches; bench scenes don't play on chairs. `none`: no seat, the player stands |
| `seat.scene` | scene id, or `{ "M": id, "F": id }` | required (not with `none`) | The seat's opening scene, by the seated actor's sex. One actor, not a creature, on the seat's furniture. One plain id for one sex only: the other sex doesn't sit down (warning) |
| `seat.undress` | `false`, `true`, `"top"`, `"bottom"`, a list of parts | `false` | The seated actor's clothes once seated |
| `seat.required` | boolean | `false` | `true`: no free seat ends the story with a message. `false`: the player stays standing and the story plays as a plain watch |
| `seat.radius` | number > 0 | `1500` | How far from the first cast actor to look |
| `seat.ref` | `"<plugin>\|<6 hex>"` | none | A placed chair or bench to use |

Beat fields (section 9) for a seat:

| Field | Type | Behaviour |
|---|---|---|
| `seat` | scene id, or `{ "scene", "speed", "climax": "now", "undress", "dress" }` | The seat thread's step. The scene carries forward; speed, climax, undress and dress happen once. In a swap's next story it moves the actor on the seat |
| `focus` | `"main"` or `"seat"` | What the camera shows from this beat on. Default `main`: the story opens on the actors. The player can switch it too (the page's button and key) |

In a watch story with a player seat, `expression`, `climax`, `undress`, `dress` and `mute` may name `player` (they reach
the seat). Without a seat that is an error, as before. `seat` and `focus` without a seat are warnings (skipped in game).

**Swap places.** An end beat of a seated watch with `"then": { "story": "<next>", "swap": "<role>" }`: that actor gets up
and takes the player's seat, and the player takes their place in the scene. `swap` goes with neither `join` nor
`furniture`. The next story is a player story (not a watch) with `setup.seat.who` = that role (matched by the role's
character id when both stories bind one). Its pairing is the actors who stay plus the player in the leaver's slot, so
it depends on the player's sex: the checker tries both. No version for one sex is a warning (in game the swap is
refused for them and the beat stays, with a corner message); no version for either is an error. The leaver's sex comes
from their character, else the slot `setup.positions` puts them in. In the Studio: the end beat's destination "Swap
places · <role> takes the seat", with "Create another story…" (the same cast, the watch's pairing, trigger `quest`,
the watch's seat scene).

## 11. `requires`

All listed requirements must pass. The first one that fails is the reason key `CheckScript` returns.

| Key | Type | Example | Passes when | Reason key |
|---|---|---|---|---|
| `quest` | form → comparison | `{ "MyStory.esp|000D62": ">=20" }` | the quest's current stage compares true | `quest` |
| `global` | form → comparison | `{ "MyStory.esp|000D63": ">=2" }` | the global's value compares true | `global` |
| `follower` | role, or list of roles | `"lydia"` | each role's actor is a follower (player teammate, or in `CurrentFollowerFaction`) | `not-follower` |
| `rank` | role → comparison | `{ "lydia": ">=3" }` | the role's relationship rank with the player compares true (lover 4 … archnemesis -4) | `rank` |
| `item` | form → whole number ≥ 1 | `{ "MyStory.esp|000D70": 1 }` | the player carries at least that many | `item` |
| `hour` | `[from, to]`, numbers 0–24 | `[18, 4]` | the game hour is in `[from, to)`; `[18, 4]` wraps past midnight | `hour` |
| `flags` | flag → comparison | `{ "lydia.ch1": 1 }` | the flag compares true (a missing flag is 0) | `flags` |
| `condition` | form of a perk | `"MyStory.esp|000D80"` | the perk's conditions pass (subject: the first non-player cast actor by role name; target: the player) | `condition` |
| `nearby` | role → radius | `{ "aela": 2000 }` | the role's actor is within that many units of the player | `nearby` |
| `where` | object | `{ "places": ["inn", "home"], "indoors": true, "sneaking": false }` | the player is at one of the places (a kind: inn, home, house, dwelling, city, town, settlement, store, temple, castle, guild, farm, mine, jail, dungeon, camp: the location's `LocType*` keyword; or a location id, its children count), indoors or not, sneaking / riding / fighting or not, the weather (clear, cloudy, rain, snow) | `where` |
| `furniture` | furniture type | `"bed"` | that furniture is near. Checked only by Papyrus `CheckScript`. Also set `setup.furniture` | `no-<type>` |

- A form is `"<plugin>|<local form id>"`. Write 6 hex digits (`MyStory.esp|000D62`): the checker requires 6.
- A comparison is a string `">=20"`, `"<=3"`, `">5"`, `"<5"`, `"==1"`, `"!=0"`, or a bare whole number (means
  `==`). Use whole numbers: the checker refuses decimals.

### Conditions inside a story

Put `requires` on a line to skip it when any requirement fails, or on a choice to hide it when any requirement
fails. A beat's `next` can be a beat id or an ordered array of `{ "beat": "<beat id>", "requires": { ... } }`.
Next uses the first passing entry. Put an entry with only `beat` last as the fallback. The checker warns if the
fallback is missing or a route comes after an unconditional one. An empty `requires` object also always passes. Keep an unconditional choice where all the
other choices could be hidden. If Next has no route or the beat has no available choices, trying to advance ends
the story early.

The Director checks lines and choices once per visit, after applying the beat's `sets`. It checks the exit when
advancing. Choice `sets` take effect before the destination is checked. Back restores the flags changed by the
step it leaves, then reevaluates the earlier beat without reapplying its `sets`. `noBack` still cuts the history.
`OSV_Choice` and `GetLastChoice` use the original zero-based index in the authored array, even if earlier choices
were hidden. MCP previews use those same indices.

All requirements evaluated by the DLL in the table above work inside a story. The `furniture` search runs in
Papyrus for story starts. Use `rank` for Skyrim relationship rank or a flag for story-specific memory. Studio Play
and MCP previews use their simulated flags, hour and game state. In the Studio's Stories step, conditions are displayed
beside the text or route. Edit them through MCP or Import text. See [She remembers](recipes.md#she-remembers)
for an example.

## 12. Text and translations

A pack has one **main language**: `pack.json` `"language"` (section 2), English when it has none. A text is a string in
the main language, or a map of two-letter lower-case language codes to strings: the main language and its
translations.

```json
"text": "Your hands are cold."
"text": { "en": "Your hands are cold.", "de": "Deine Hände sind kalt." }
```

In a pack with `"language": "de"` the same line is `"Deine Hände sind kalt."`, or
`{ "de": "Deine Hände sind kalt.", "en": "Your hands are cold." }` with an English translation.

- Every text has the main language. A map without it (or with it empty) is a checker error.
- Translations are optional. A text without the player's language shows the main language (else English, else the
  first language it has). Each miss is logged once (`i18n: no 'fr' text for: ...`). A missing translation is no
  checker problem: the Studio's Translate screen (Mod menu > Translate) and the MCP tool `list_translations` list
  them, and `node tools/check-scripts.js` prints a count per language.
- Outdated: when a main text changes after it was translated, the translation is kept and marked as outdated
  (pack.json `translatedFrom`) on the Translate screen, in `list_translations` and as `# changed` in a translation
  export (`docs/script-text.md`). Studio uses the current source as the starting point for translations in older
  packs that have no history. If only a hash was recorded, the previous source text may be unavailable.
- In the Studio every text is edited in the main language. Translating is a separate step: the Translate screen lists
  each text with its main text next to the translation, or the text goes to an AI chat and back (Export for an AI /
  Import from an AI, `docs/script-text.md`). Play mode's Preview language plays a translation.
- A cast role's `name` (section 8) is a text too: translate it like a line.
- Quest titles, journal entries, objectives, dialogue topics and replies (`quests.json`) use one language in the
  exported plugin. To translate them, use a Skyrim plugin localization tool after the final export.
- Placeholders, filled in when the line shows:

| Placeholder | Becomes |
|---|---|
| `{player}` | the player's name ("you" when unknown) |
| `{partner}` | the first actor who is not the player |
| `{partner2}`, `{partner3}`… | the next actors, in OStim's order |
| `{partners}` | all of them, joined with the language's "and" ("Lydia and Aela") |
| `{<role>}` | the actor bound to that cast role (`{lydia}`) |

  Any other `{word}` is a checker error. `{partner}` in a solo story reads "them" (warning). Keep placeholders
  unchanged in every language.
- Language behaviour in the overlay (picker, Auto, fonts, long lines): `ostimvn-core/spec/schema.md`, "Languages" and "Long text".

## 13. Flags (`sets`)

Flags are whole numbers saved in the SKSE co-save. There is one set of flags for the whole game: any script and
any Papyrus script can read any flag by its name. Prefix flag names with your mod: `mylydia.trust`.

| Value in `sets` | Effect | Example |
|---|---|---|
| a whole number | sets the flag | `{ "lydia.met": 1 }` |
| `"+N"` | adds N | `{ "lydia.trust": "+1" }` |
| `"-N"` | subtracts N | `{ "lydia.trust": "-1" }` |

- Where: on a choice (when picked), on a beat (when it shows going forward), on the script (at a completed end).
- Back undoes the flags the step it leaves changed. A `noBack` beat keeps its flags and the choice's flags on the
  way in. An `onClimax` jump also keeps the flags from before and during the jump.
- Read them with `requires.flags`, `OStimVN.GetFlag("name")`, or `OSVCall flag <name>`.
- A missing flag is 0. Loading an older save restores that save's flags.

### Run results from quest endings

Use `resultFlags` in a quest start's `onEnd` or in an entry under `endings` to send a completed run's
values to Papyrus. Each value is a signed 32-bit integer. Write keys without ASCII uppercase
letters. Papyrus lookups accept ASCII case differences for result keys and metadata. The reached
ending adds its keys and replaces any matching keys from `onEnd`.

```json
{
  "endings": {
    "booked": {"resultFlags":{"osvg.col.command":300,"osvg.col.marker":3}}
  }
}
```

When the story completes with any result values, the DLL sends `OSV_ScriptResult` alongside
`OSV_ScriptEnd`. The callback's `strArg` contains the run's snapshot. Use
`OStimVN.GetRunResultFlag(strArg, "osvg.col.command", 0)` to read it, and
`OStimVN.GetRunResultInfo(strArg, "pack")` to filter results by pack. Available metadata fields are
`run` (the same opaque string as in the start and end payloads), `pack`, `quest`, `start`,
`script` (the version that played) and `beat`. A missing value returns the supplied fallback
or an empty string for metadata.

The values stay with their callback even if another story plays before Papyrus handles it. A
completion must reach the engine before OStim reports the thread ended. The engine skips result
delivery for interrupted runs and leaves saved flags alone. In Studio Play,
the payload values appear in the quest log. In MCP `preview_quest`, they appear as `result_flags`.

`OSV_ScriptRunStart` and `OSV_ScriptRunEnd` carry `run` and `script` for any story run.
The co-save stores the run counter. Loading an older co-save in the same Skyrim process preserves the highest
counter already seen, and a new process uses a fresh ID prefix. On `OSV_ScriptRunEnd`, status `-2` identifies a run dropped from
the game state that was left. See [ModEvents and save loading](https://github.com/JognSkyrim43/ostimvn-core/blob/main/docs/api.md#7-state-in-the-save-and-talking-back-to-quests).

## 13b. Memory for SkyrimNet

With SkyrimNet installed, a story that ends tells it what
happened: each NPC of the cast (not the player) gets one persistent event, so they remember it in later conversations.
Persistent events go into the NPC's memory; the NPC does not react at once. Without SkyrimNet nothing happens; it is
never a requirement of your mod or of OStim VN.

```json
"mymod-rooftop": {
  "title": "On the roof",
  "memory": "{lydia} and {player} watched the stars from the roof of Breezehome, and {lydia} fell asleep on {player}'s shoulder.",
  "memoryInterrupted": "{lydia} and {player} climbed onto the roof of Breezehome, but the evening was cut short.",
  "beats": {
    "...": "...",
    "refuse": { "say": [ ... ], "end": true, "memory": "{lydia} turned {player} down on the roof of Breezehome." }
  }
}
```

| When | What is sent |
|---|---|
| The story reaches an end beat (Next on it, a watch story's `leave`, a `then` chain) | The end beat's `memory`, else the story's `memory`, else the generic line (below) |
| The story is cut short (End, the OStim scene stopped first) | The story's `memoryInterrupted`; without it nothing |
| The story could not play at all, a dev test, a solo story | Nothing |

- Once per story run. Replay plays the same run again and sends nothing more.
- Write one or two plain sentences in the from an outside narrator and the past tense: who, what, where, how it ended. Name actors
  with `{player}`, `{partner}`, `{partners}` and the cast roles (`{lydia}`), as in lines (section 12); they become the
  game names. A memory made only of "he" and "she" tells the NPC nothing (checker warning `names no one`).
- English is best: SkyrimNet's language model reads it. A text map works too (`{ "en": ..., "de": ... }`): the English
  one is sent when there is one, else the pack's main language. Memories need no translation and are not listed as
  texts to translate.
- At most 400 characters are sent; a longer text is cut at a word (checker warning). Markup and line breaks become
  plain spaces.
- Versions inherit the story's `memory` and `memoryInterrupted` (section 6); their own end beats can set `memory`.
- The generic line, for a completed story with no `memory` of its own: "Hadvar and Lydia spent an intimate evening
  together at Breezehome (On the roof)." (a watch story: "Hadvar watched Lydia and Aela share an intimate evening at
  ..."). The player can turn it off in the MCM.
- The player's settings (MCM > Story options > SkyrimNet, or `OStimVN.ini`): `SkyrimNetMemory = 0` sends nothing,
  `SkyrimNetAutoMemory = 0` leaves out the generic line.
- How it is sent: OStimVN.dll calls `SkyrimNetApi.RegisterPersistentEvent(text, npc, player)` (SkyrimNet 1.3.1) by name
  through the Papyrus VM, once per NPC, when `SkyrimNet.dll` is loaded and its `SkyrimNetApi` script is there. Each
  call logs one line in `OStimVN.log` (`skyrimnet: story <id> (run <run>, beat <beat>), <npc> (<form id>): <source>,
  length <n>: ok`); a failure is an error line and one corner notice per session.

## 14. How a story plays

1. The story starts at `start`. The Director moves OStim to the beat's `scene` (OStim's own move when one exists,
   else a jump), then shows the lines.
2. Next shows the next line. Past the last line: `next` goes to that beat; `choices` shows the buttons; `end`
   ends the story and stops the OStim scene, unless the beat has `then`: the scene moves on to the next story
   (`ostimvn-core/docs/api.md` section 5, "Then").
3. Back shows the previous line. Before the first line it returns to the previous beat and its scene, as far back
   as the most recent `noBack` beat or `onClimax` destination. Later beats can still return to that beat. The
   start already has no earlier history unless the story loops back to it.
4. The Director sends ModEvents as the story plays (`OSV_ScriptStart`, `OSV_Beat`, `OSV_Choice`, `OSV_Back`, `OSV_ScriptEnd`; `ostimvn-core/docs/api.md` section 7).
5. A beat's faces, excitement, climax, objects and moans run when it shows (section 9d); a climax follows `onClimax`;
   a beat's `sequence` plays and the story goes on when it ends.
6. When a move does not arrive within 20 seconds, or OStim refuses a jump (wrong actor count, slot types or
   furniture), the story stops with "The scene could not move on" and the log says why (`director: ...`).

### Nearby quest actors in Papyrus

`OStimVN.NearbyCharacters(ids, radius)` accepts a key from `quests.json` under `npcs` as
`"pack-folder:npc-key"`, for example `"guild-college:nirya"`. Lookup accepts ASCII case differences.
If two configured keys differ only by case, an exact match wins and other spellings use the first loaded key.
The engine resolves the key to the actor's base `id` and uses the usual live-actor and distance checks.
You can mix these keys with ordinary character IDs such as `"Skyrim.esm|01C194"` in the same array.
Unknown keys and actors outside the radius are omitted.

### Quest event dispatch

By default the first passing start wins. A storyless start that only sets quest stages can
opt in to running alongside that winner with `"parallelStages":true`.

```json
{"id":"open-journal","on":"arrive","parallelStages":true,"when":{"stage":0},"onEnd":{"stage":10}}
```

The engine checks conditions before applying effects. It dispatches the opted-in starts in
effect form ID order, then the first passing start that did not opt in. A Papyrus stage fragment
can finish after the winner starts. In Studio MCP, author the option as `parallel_stages` and
simulate an arrival with `preview_quest` and `"talk":[{"event":"arrive"}]`.
Play and MCP use the exporter's effect ID order even for drafts. Events require a free game,
and a simulated player in combat blocks the whole event.
An OStim player scene also blocks events when another mod owns the scene. Loading a save cancels
queued events and any external quest-stage writes that are still waiting to run.
Each kind (arrive, wake, hour) waits in its own slot, so a wake-up and an arrival inside the same
3 seconds are both evaluated; a second event of a kind that is already waiting joins it. If the
other kind's story check is still running when a kind's turn comes, that kind looks again 3 seconds
later (up to three times). Only one story start waits for OStim at a time.

### Named quest events from Papyrus

Put a start such as this in `quests.json` and export the quest plugin.

```json
{"id":"retry-at-forge","on":"script","event":"forge-retry","story":"osvg-col-forge-selector","when":{"stage":20}}
```

Once your Papyrus code detects the player at the marker, call
`OStimVN.FireQuestEvent("guild-college", "forge-retry")`. The pack folder and event name accept ASCII case
differences. An exact spelling wins if configured names differ only by case; otherwise the first loaded spelling wins.
Only starts in that pack with that event name enter the dispatch. The call returns true when it queues a
request in the current game. The game then checks whether it is free, including player scenes
started by other mods, and evaluates
the start's usual conditions, including any flags the caller just changed. It can be called again in the
same location. While that event's start is still being checked, waits for OStim or plays, a repeated call
changes nothing (the log says "the repeat is ignored"; no refusal is shown).
A story start OStim never starts (it refused after its dialogue wait) is given up after about 30 seconds
without an open dialogue, so a later start is not refused as busy until a load. Studio Play's **Fire event** button simulates the call. In MCP `preview_quest`, use
`"talk":[{"script_event":"forge-retry"}]`.
A turn-back cancels a pending transformation for that actor. Loading a save also cancels pending
transformations and restores the actor's gear when the save was made before the race switch.

## 15. Where the checker, schema and DLL differ

| Topic | Schema | Checker | DLL (what happens in game) |
|---|---|---|---|
| Script id pattern | `^[a-z0-9][a-z0-9-]*$` | not checked | any string |
| Role name | lower case only | upper case allowed | any string |
| Form id digits | 1–8 hex | exactly 6 hex | any hex |
| Character id hex case | any case | any case | any case |
| Comparison | decimals allowed | whole numbers only | decimals allowed |
| Pairing length | any | 1 to 8 (error) | 1 to 8 (else `invalid`) |
| Duplicate pairing in a story | n/a | error | the first one wins (log warning) |

Write what passes all three: lower-case ids and roles, 6 upper-case hex digits, whole numbers, at most 8 slots.
