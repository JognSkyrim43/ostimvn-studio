# Quests without code

Give your stories a quest: a journal entry, objectives with map markers, and a way in: a line the player can pick when
talking to an actor, a spell the player casts at them (**Warm your hands** at a flame atronach), or a prompt on them. The player picks the
line or casts the spell, your story plays (or the player picks one from a menu), and when it ends the quest moves on,
and an actor can turn into another form ("Then Farkas turns into a werewolf"). An actor is anyone a story can have: a
human, a creature (Ember the flame atronach), or anyone of a kind (any flame atronach). You make all of it in the Studio. No Creation Kit, no
Papyrus, nothing to compile.

What you need: OStim VN 0.10.0 or later (API 2; `GetApiVersion()` returns 2), the Studio, and a pack with at least one story
(`writing-stories.md`). Finished examples, all made this way: `examples/lydia-chapters/` (three chapters),
`examples/ember-flame-atronach/` (spells, a menu, any flame atronach), `examples/farkas-blood-of-the-wolf/` (a transform) and
`examples/lydia-inn-night/` (stories that start on their own, places). The
last two **require OCreatures** for their creature stories; OStim VN itself doesn't.

## The idea in one picture

```
Stage 10  ──>  Talk to Lydia: "You seem quiet today."  ──>  story "A word on the road"  ──>  stage 20
Stage 20  ──>  Talk to Lydia: "The sun is down..."      ──>  story "An evening with Lydia" ──>  stage 30 (quest done)
Stage 10  ──>  Cast Warm your hands at Ember             ──>  the player picks: warm hands, or sparks ──> stage 20
Stage 20  ──>  Talk to Farkas at night                    ──>  story "Something to show you" ──>  stage 30,
                                                                 then Farkas turns into a werewolf
```

- A **quest** has a title (what the journal shows) and **stages**: 10, 20, 30... Each stage adds a journal entry and
  can show **objectives** ("Talk to Lydia"). An objective points at an actor, so the compass and the map show where
  they are.
- A **start** is how the player begins a story with one actor. **Talk to**: a line in the actor's dialogue menu;
  picking it, the actor replies, then the story plays. **Cast a spell**: the player has a power with your name
  ("Pet", "Call the wolf") while the quest runs and casts it at the actor. **Interact**: a prompt on the actor with
  your word in place of Talk. **On its own**: no click; the game starts it when the player arrives at a place, wakes
  up, or the clock reaches an hour. Each works only when its conditions pass (the stage, the time of day, the place,
  the actor follows you, the actor's form, flags, who the player and the actor are, the base game's quests and
  globals).
- **Then the story**: one story, or several: the first that can play now, or **Let the player choose**: a menu, "Which
  story do you want to play?", lists those that can play now, by title.
- **After the story** (only when it reaches its end): the quest moves to another stage, completes, flags change,
  an actor's affection goes up or down, and/or an actor turns into another form or back. A story that stops early
  (the scene ends first) changes nothing, so the line shows again.
- **Again**: a start can be only once, once a day, or again after some hours or days. Until then it doesn't show.

## Step by step in the Studio

1. Open the Studio (the app, or `tools\ui-serve.ps1` then http://127.0.0.1:8777/dev/studio/) and open your mod on the
   home page.
2. Click **1 Quests** in the top bar, then **Make the first quest**. Give it a title, for example *Lydia's Trust*.
3. **Stages.** The quest starts with stage 10. Write its journal text ("Lydia has been quiet on the road...").
   Add an objective ("Talk to Lydia") and pick the actor for its marker. Add stage 20 and stage 30 the same way.
   Tick **Completes the quest** on the last one.
4. **Actors.** The first time you pick an actor, a search window opens: type a name and pick them. Named characters
   (unique NPCs) work best; the map marker finds them. Each actor in the **Actors** list has a kind: **Human**, or a
   creature type (the OStim actor types your mods install, e.g. AtronachFlame, Werewolf). A creature the game knows as one
   (Ember) gets its type when the Studio can tell it from the race; else pick it. For someone in a creature form, pick
   the form's type: Farkas with **Werewolf** is Farkas in beast form. **+ Anyone of a kind** adds an actor that is
   anyone of some races or keywords ("Any flame atronach": the race's form id), with who it leaves out and whether
   followers count. It has no map marker. A creature actor shows "OCreatures not detected: creature stories won't
   play" when the scene scan found no creature of its type.
5. **Starts.** Click **+ Start** and pick the actor. **Talk to**: write what the player says (short: the dialogue
   menu shows about 80 characters) and what they reply. **Cast a spell**: write the spell's name ("Pet"). **Interact**:
   write the prompt's word. Creatures have no dialogue menu in Skyrim (and nobody in beast form can talk), so a
   creature's start is Cast a spell (or Interact). Prefer Cast a spell: other mods that put prompts on the same actors
   (petting mods) can clash with Interact. Pick the story that plays (**Then the story**); **+ Another story** makes a
   list: **The first that can play** (the last one is the fallback) or **Let the player choose** (a menu).
   Linking a story that played from the panel alone switches it to quest playback. You can offer both ways in the
   story's **Settings**.
   **On its own**: pick **When** (the player arrives at a place, wakes up, or the clock reaches an hour). The actor
   is optional (**Nobody** plays a story for the player alone); when there is one, they must be near.
   **More start options** includes dialogue priority, which controls where Talk to starts appear in the actor's menu. Higher numbers appear first.
   Leave it blank for the default.
6. **The line (or prompt) shows when.** Pick the stage ("Stage is 10"). **More conditions** includes hours (18:00 to
   04:00 wraps past midnight), only while the actor follows the player, who it is for, flags ("mymod.trust at least
   2"). **Who** with a human: Anyone, A man and a woman, Two women, Two men. With a creature: Anyone, A man, A woman
   (the player; the creature is itself). **<Actor>'s form**: In any form, Only in human form, Only as a werewolf.
   **Only if Lydia's affection is** at least (or below) a number.
   **The base game or another mod**: a quest's stage or a global by form id ("Skyrim.esm|06E803" at 200 or more:
   Proving Honor is done). Under **Where**, pick a kind of place or search the active load order for a named
   location, and set how close the actor must be. **More place conditions** includes indoors, weather, sneaking,
   riding and fighting.
7. **When the story reaches its end.** Pick the next stage ("Moves to stage 20"), or tick Complete the quest. Flags can
   be set too ("lydia.talks add 1"): a later start can check them. **Affection**: "Lydia's affection goes up by 1"
   (or down, or is set). **Again**: Any time, Only once, Once a day, After some hours, After some days. **Transform**: "Then Farkas turns into a
   werewolf", with **Turn back after the story** (he turns back when his next story ends) and **Only if** (a quest's
   stage, a global, a script's property); or "Then Farkas turns back".
8. The **Flow** at the top shows it all: which stages show each line, the story it plays, and where the quest goes
   next. The **Checks** list on the left says what is missing, in plain words. Click a check to go to it.
9. **Try it.** Click **Try it in Play** on a start (or **Play**, then **Talk**). The panel is a new game: pick the
   player, the hour, who follows you, and **The game** (the base game's values the quest reads: Proving Honor's
   stage, Farkas's beast blood). **Talk** (or the spell's name) plays the story in the preview with the version that
   fits the player and the actor now; a menu start shows one button per story that can play. When it reaches its
   end, the quest moves on, the journal updates, and an actor that turned shows its new form ("Farkas is a werewolf
   now"), so the next start plays its werewolf version.
10. **Save**, then **Mod menu → Export as mod**. The mod folder gets your stories, `quests.json`, the plugin
    (`OSVQ_<Pack>.esp`, a light plugin) and `SEQ/<plugin>.seq`. Install it with Mod Organizer 2 and tick the plugin
    in the right pane. The README lists the plugin's masters. You can change the destination for an installed copy
    in the export window. Light plugins take no load order slot.

## Good to know

- **Meet later at a place and time.** In Quests, pick the actor, a named location and the allowed hours. The
  template makes a line to arrange the meeting, a journal entry and objective with a marker on the actor, and a
  second line that plays the story once. The second line requires the player to be at the location during those
  hours and the actor to be nearby. The actor keeps their usual schedule, so choose a place and time they already
  visit. Choose **Outdoors** with the larger location when a place has no Location record of its own. For a
  courtyard at the College, choose Winterhold College and Outdoors. **Not before tomorrow** opens the meeting
  24 game hours after making plans. **Only that day** closes it another 24 hours later. The chosen hours
  still apply within that window.

- **Follow me.** To offer it in a new Talk to start, turn on **Offer Follow me before the story** under **More start options**.
  After the reply, pick **Here** to start now or **Follow me** to lead the
  speaker and the selected story's other actors somewhere else. If the start offers several stories, choose
  the story first. Activate the same speaker to choose **Start the scene here**, **Keep following**,
  **Stop following**, or **Talk**. Starting here rechecks the original dialogue conditions, story and cast.
  A refused start keeps the actors following and gives a hint, such as finding a free bed. **Talk** opens
  ordinary dialogue, including the fallback follow topics. Stopping leaves the start available and applies
  no end effects or cooldown. Turn off **Offer Follow me before the story** (set `"follow": false` in
  `quests.json`) for starts tied to a fixed place. Players can turn it off under **OStim VN -> Story options**.
  These choices work with existing Studio-exported Talk to plugins.
- **Hold the cast.** Set `"holdCast": true` on a start whose NPC has a schedule or a travel package that can take
  her away in the few seconds between the start and OStim's scene. The story's NPCs then stay where they are from
  the moment the start is chosen until the scene starts. A start that fails, a load or 30 seconds without a
  scene lets them go again.
- **On its own** (event starts). "Arrives at a place" fires each time the player's location changes (a town, an
  inn, a house: the place the game names, not the hold around it); "wakes up" after sleeping; "the clock reaches
  20:00" once a game day (waiting and sleeping count). It starts about 3 seconds later, and only when the game is
  free: no menu, no dialogue, no fight, no scene. The first passing start wins. A stage-only start can
  opt in to running alongside it. [Quest event dispatch](reference.md#quest-event-dispatch).
  Move the quest to another stage after it, or it happens again every time.
- **Where** checks the place the game names: inside the Bannered Mare the place is the inn (it has the inn
  keyword); in Whiterun's streets it is the city. "At an inn" is the game's `LocTypeInn` keyword, so mod-added inns
  count when their location has it.
- **One language per quest plugin.** Edit the journal, objectives and dialogue in Quests. The exporter writes
  Western European text encoding. For Russian quest text, translate the exported plugin in a Skyrim plugin
  localization tool after your final export. Use **Mod menu → Translate** for story translations.
- **Keep the plugin name** once players use your mod. Saves remember the quest by plugin and form id. The Studio
  keeps the form ids in `quests.json` (`fids`), so a new export points at the same records: change the text,
  add stages or starts freely.
- **Enable dialogue and first objectives when the game loads.** On by default. The quest enters its first stage on
  a new game or the next load of an existing save. Turn it off for a quest that another quest's start begins
  ("After the story: move another quest").
- **Who.** "A man and a woman" with Lydia shows the line only to a male player; "Two women" only to a female one. The
  story plays the version that fits the player and the actor (Stories, Who). If none fits, the actor says the
  refusal line ("If the story can't play now, they say"; a notice for an Interact start) and nothing changes.
- **Creatures.** The story needs a version for the player with that creature: "Man + AtronachFlame" (`[{"sex": "M"},
  {"type": "atronachflame"}]`) for a man with a flame atronach (`versions.md`, section 3). Who **A man** shows Ember's prompt only
  to a male player; Anyone shows it to both, and the checks say when one of them has no version. The creature's own
  sex counts too (the game counts Ember as male): the version's slot must allow it.
- **Transform.** "Then Farkas turns into a werewolf" (`onEnd.transform`): OStimVN.dll casts the vanilla werewolf
  change effect on him and switches his race to `WerewolfBeastRace`, keeps his gear and his old race in the save, and
  with **Turn back after the story** turns him back when his next story ends (also on a load, if the save was made
  mid-story). OStim reads the actor type live, so the next story's werewolf version plays (`versions.md`, section 3).
  He never turns while dead, in combat, or in another quest's scene; **Only if** adds the game's own gates. For
  Farkas: Proving Honor (`Skyrim.esm|06E803`) at 200 or more, and `CompanionsHousekeepingScript.FarkasHasBeastBlood`
  on `C00` (`Skyrim.esm|04B2D9`) true (false after Purity cures him). The form condition ("Only in human form") is
  `GetIsRace WerewolfBeastRace == 0` in the plugin.
- **Creature forms without a transform.** An actor whose type is Werewolf (set in Actors) is always seen as one by the
  Studio; prefer a human actor and a Transform, so the form follows the game.
- **Cast a spell** gives the player a lesser power (Magic > Powers) while the start's quest runs; the conditions sit on
  its magic effect, so it works only on an actor they fit, and does nothing (a notice) on anyone else.
- **Interact replaces Talk** on that actor while its conditions pass (Run Immediately + Replace Default). Keep its
  conditions tight (stage, hours, flags), so a follower can still be talked to.
- **Anyone of a kind.** "Any flame atronach" is any actor of the races (OR) or keywords, minus the ones it leaves out (Ember has
  its own start), and not a follower unless you allow it. A race or keyword from another plugin makes that plugin a
  master of yours: prefer the base game's and the DLCs'.
- **Requirements.** A story with creature scenes needs OCreatures (and its animation packs); list what your mod needs
  in `pack.json` `requires` (`reference.md` section 2). The Studio shows "Needs OCreatures (not detected)" and warns
  when a story uses a scene from a pack it doesn't detect.
- **The story's cast.** A story written for Lydia (its cast names her id) can't be started by talking to Jenassa; the
  checks say so.
- **Again** (`cooldown`: `"once"` or game hours, 24 for once a day). The plugin has a float global per such start, the
  day it is ready again; its line (or spell, or prompt) needs `GetGlobalValue(<it>) <= GameDaysPassed`, the way
  Amorous Adventures times its partners. OStimVN.dll sets it when the story reaches its end (now + the hours; never
  for Only once). Waiting, sleeping or fast travel all count. In the Play preview, **Wait** lets hours pass.
- **Affection** is a number per actor, 0 to 100, starting at 0. A story's end changes it ("Lydia's affection goes up
  by 1"); the player sees "Lydia liked that." (or "didn't like that."). A start can need it ("Only if Lydia's
  affection is at least 3"). In the plugin it is the actor's rank in a hidden faction (`<Plugin>_<Actor>Affection`),
  so the conditions read `GetFactionRank` and other mods and the console can read it too. With anyone of a kind it is
  each one's own value (each atronach). **Affection** next to the actor in Actors sets the game's relationship rank to
  follow: friend, confidant, ally, lover at the values you pick (`Actor.SetRelationshipRank` with the player, so
  vanilla dialogue and other mods see it). It is only raised, never below what the game or another mod set, unless
  you tick "Lower it again"; "No notices" hides the notices.
- **Flags** are OStim VN's flags (`api.md` section 7): stories set them with `sets`, Papyrus reads them with
  `GetFlag`. Prefix them with your mod (`mymod.trust`).
- **A result that Back can't undo.** Put `"noBack": true` on the beat that shows the result. Its `sets` and the
  choice that led there stay applied, and Back can return to that beat from later beats. An `onClimax` jump
  already creates the same boundary, including during a sequence. See `reference.md` sections 9 and 9d.
- **Trigger "quest".** A story a quest starts should have trigger `"quest"`; with `"manual"` it also shows as a Play
  button any time (the checks warn). The MCP's `add_start` sets an unset trigger.
- **After the story** runs when the start's story ends. With a chain (`then` on its end beat) that is at the
  handoff, before the next story plays, so the journal changes while the scene goes on: write that stage's journal
  for that moment.
- **Affection in `quests.json`** uses the actor's key (`"lydia"`, `"aela-the-huntress"`), not the name.
- **Your own world.** Before writing for a named character, check who they are, where they live and what happened to
  them. When you extend a mod, read its own lines first, so the names, the voice and the events match. The MCP's
  `find_dialogue`, `find_quests` and `find_places` read them from the load order (`mcp.md`).
- Quests need **OStim VN API 2**.

## Summon a creature

Open **Then a creature appears…** on a start to place a creature before the story looks for its cast. Choose a
creature by kind, choose where it appears, and set whether to play the summon effect and whether it leaves after the
story. Use **Cast role** to match the story's role key. A role with a specific character must use the same actor base.
Leave the creature's pairing sex at **Any** unless your scene requires a specific sex.

Use the same controls under **When the story reaches its end** to place a creature for a later story. Under **More
effects**, select an ending beat to give it its own summon. A beat's summon replaces the common ending's summon.
An ending or storyless summon can stay until a later story uses it or the game reloads. Choose **Never** under
**Dismiss the creature** to keep it.

Summon requires OStim VN API 4. Saving a quest with a summon sets the pack's minimum API to 4. In `quests.json`,
the effect is `summon` on the start, in `onEnd`, or in `endings.<beat>`:

```json
{ "base": "Skyrim.esm|0204C0", "as": "flame", "at": "lydia", "fx": "conjure", "dismiss": "end" }
```

You can add up to four actors per effect. Give each one a unique `as` key. An actor can appear near the player, a
quest actor, or a creature listed earlier in the same effect. The defaults are `at: "player"`, `fx: "conjure"`, and
`dismiss: "end"`. Use `fx: "none"` to skip the effect and `dismiss: "never"` to keep the actor after completion.

## Patterns

Suggestions; adapt them.

- **N days between two starts.** There is no "N days after X" field. Count mornings with a clock start that has no
  story (its end applies right away), and give the second start a flag condition:
  `{"id": "day", "on": "hour", "at": 6, "cooldown": 20, "when": {"stage": 20}, "onEnd": {"flags": {"mymod.days": "+1"}}}`,
  then `"when": {"stage": 20, "flags": {"mymod.days": ">=3"}}` on the next start. A jump of a whole day (waiting 24
  hours) skips that morning. For "again after 3 days" on the same start, `"cooldown": 72` is enough.
- **The player picks one of two characters.** A start has one actor: give each character a start (two Talk starts,
  the player picks by whom they talk to; or two arrive starts with a distance, the first that passes plays). To offer
  a menu with one actor, list stories with `"pick": "menu"` (her alone, or a version where the other one joins).
- **The other one is jealous next time.** Each character's story sets one "last pick" flag with its own value
  (`"sets": {"mymod.last": 1}` on Lydia's story, `2` on Aela's). Each start lists `["<her jealous story>", "<her
  story>"]` (pick first); the jealous story has `"requires": {"flags": {"mymod.last": 2}}`. One flag that says who
  came last is simpler than a counter per character.
- **One furniture per story.** Standing, then a bench, then a bed is three stories joined with `then`, each with its
  own `setup.furniture` (`reference.md` section 10).
- **A relationship that grows.** Several meetings (one start per stage, or flags), each with a few beats, and
  affection or flags carrying what happened into the next one. Saving a pack with quests sets `"api": 2` in `pack.json`; an older OStim VN leaves
  the pack out (and says so in `OStimVN.log`).

## With an AI assistant or the command line

The Studio MCP server has the same quest tools (`mcp.md`, "Quests"): `list_quests`, `new_quest`, `edit_quest`,
`add_actor`, `add_start`, `preview_quest`, `export_esp`, and `check` checks the quests too. Without MCP:

```
node tools/osv-studio.js new_quest --file new-quest.json
node tools/osv-studio.js add_start --file start.json
node tools/osv-studio.js preview_quest pack=my-stories player_sex=M hour=20
node tools/osv-studio.js export_esp pack=my-stories
```

The quest examples (`lydia-chapters`, `ember-flame-atronach`, `farkas-blood-of-the-wolf`, `lydia-aela-campfire`, `lydia-inn-night`) were
made exactly this way: the same tool calls, then `export_esp`.

## If something doesn't work in game

`OStimVN.log` (Documents/My Games/Skyrim Special Edition/SKSE) has a `quests:` line for each step:

| Log line | Meaning | Fix |
|---|---|---|
| `quests: pack x: the plugin 'X.esp' is not enabled` | the plugin is not ticked | enable it in MO2's right pane |
| `quests: pack x: quest 'q' is not in X.esp` | `quests.json` is newer than the plugin | export again |
| `quests: story s can't play now: <reason>` | `CheckScript` said no (reason keys: `api.md` section 4) | the actor said the refusal line; try when the reason is gone |
| `quests: pack x: quest 'q' has prompts but its perk is not in X.esp` | `quests.json` has Interact starts the plugin doesn't | export again |
| `transform: Farkas doesn't turn: ...` | a Transform was refused (in another quest's scene, in combat, an Only if failed) | the reason is in the line; the player sees "Farkas doesn't turn now." |
| `quests: pack x needs API 2 ...` (as `scripts:`) | OStim VN is older than the pack | update OStim VN |

The line or prompt doesn't show at all: check the conditions in the Play preview first (it lists why each one is
hidden). A prompt needs the quest's perk on the player: `OStimVN.log` says `the player gets the perk of quest 'q'` once
per save. A spell needs the quest running: the power is in Magic > Powers only then.

## How it works (for modders)

### `quests.json`

The pack's quests, next to its story files in `OStimVN/scripts/<pack>/`. Schema: `ostimvn-core/spec/quests.schema.json`; the
checks: `web/js/quest-core.js` (the Studio, the MCP and `tools/check-scripts.js` share it).

```json
{
  "plugin": "OSVEx_Ember.esp",
  "npcs": { "ember": { "id": "Skyrim.esm|0204C0", "name": "Ember", "female": false, "type": "atronachflame" },
            "atronach": { "name": "Any flame atronach", "type": "atronachflame",
                          "match": { "races": ["Skyrim.esm|0131F5"], "keywords": [], "except": ["ember"], "followers": false } } },
  "quests": {
    "warm-hands": {
      "title": "Warm Hands", "type": "side", "startsWithGame": true,
      "stages": [
        { "stage": 10, "journal": "...", "objectives": [{ "text": "Warm your hands at Ember", "index": 10 }] },
        { "stage": 20, "journal": "...", "complete": true, "objectives": [] }
      ],
      "starts": [{
        "id": "warm-ember", "npc": "ember", "spell": "Warm your hands", "stories": ["ember-warm", "ember-sparks"], "pick": "menu",
        "refuse": "Ember flares and drifts out of reach.",
        "when": { "stage": ">=10" }, "onEnd": { "stage": 20, "flags": { "ember.warmed": "+1" } },
        "fids": { "effect": "000802", "spell": "000803" }
      }, {
        "id": "greet-atronach", "npc": "atronach", "spell": "Greet an atronach", "stories": ["fire-meet", "fire-alone"],
        "when": {}, "onEnd": { "flags": { "ember.others": "+1" } },
        "fids": { "effect": "000804", "spell": "000805" }
      }],
      "fids": { "quest": "000800", "view": "000801" }, "aliases": {}
    }
  },
  "nextFormId": "000806"
}
```

Set `"dialogueRefusals": true` at the top of `quests.json` to show a refused Talk to start as
a forced NPC subtitle. Use `refuse` for the actor's line. An absent line uses "Not now.".
Refused Interact or spell starts, and refusals without a loaded speaker, use a message box.
The box waits until the player is out of OStim and dialogue is closed. It also waits for menus
that pause the game, use the cursor or menu input, or are modal. Passive HUD overlays can stay open.
Automatic event starts stay silent when no story can play.

A talk start and a transform, from `examples/farkas-blood-of-the-wolf`:

```json
{
  "id": "show", "npc": "farkas", "say": "You said you'd show me something.", "reply": "Not here. Come down to the Underforge.",
  "story": "farkas-show", "refuse": "Not now. Later, when it's dark.",
  "when": { "stage": 20, "hour": [20, 4], "form": "human", "quests": { "Skyrim.esm|06E803": ">=200" } },
  "onEnd": { "stage": 30, "transform": { "npc": "farkas", "into": "werewolf", "back": true, "requires": {
    "quests": { "Skyrim.esm|06E803": ">=200" },
    "property": { "quest": "Skyrim.esm|04B2D9", "script": "CompanionsHousekeepingScript", "name": "FarkasHasBeastBlood", "value": true } } } }
}
```

For a Talk to start, set `"topicPriority": 65` to override its menu position. The value can be any number from 0 to 100.
Story starts and lines beginning with `[VN]` default to 60, above ordinary dialogue at 50. The exporter writes this value
to the topic's `DIAL.PNAM` field. The generated branch is top-level, so Skyrim's blocking branches and forcegreets
still control when the normal topic menu is available. Re-export the plugin to apply the new defaults to an existing pack.

An event can also be fired by Papyrus without changing locations. Use `"on":"script"` with an `event` name
and call `OStimVN.FireQuestEvent`. [Named quest events from Papyrus](reference.md#named-quest-events-from-papyrus).

When one event passes several starts, the first one wins. A storyless start that only sets stages can also run
beside the winner with `"parallelStages": true` (`reference.md`). A start's `onEnd` or an ending can send
run-scoped values to Papyrus with `resultFlags` (`OSV_ScriptResult`, `reference.md`).

An event start with a place, from `examples/lydia-inn-night`:

```json
{
  "id": "arrive", "on": "arrive", "npc": "lydia", "story": "osvex-inn-arrive",
  "when": { "stage": 10, "pairing": "MF", "where": { "places": ["inn"], "near": 1500, "sneaking": false } },
  "onEnd": { "stage": 20 }, "fids": { "effect": "000802" }
}
```

The key `npcs` holds the quests' actors. `id` is the base NPC (`resources.md`, "Finding a character id"); `ref` is
the placed reference (the DLL's `/api/characters` gives it for unique NPCs with one placed reference, and
`"creature": true` for a creature race). `type` makes the actor a creature: OStim's actor type in lower case, as in a
version's `pairing` slots; without it the actor is a human (`npc`). `match` makes it anyone of a kind (`races`,
`keywords`: form ids, any one fits; `except`: actor keys it leaves out; `followers`); such an actor has no `id` and
no marker. A start with `spell` is a Cast a spell start, one with `interact` an Interact start (neither has `say` /
`reply`); with a creature (or `when.form` a creature form) its `when.pairing` is `"M"` or `"F"` (the player's sex).
`story` is one story; `stories` a list, with `pick` `"first"` (default) or `"menu"`. `when.form` is `"human"` or a
form (`"werewolf"`); `when.quests` takes this pack's quest keys or any quest's form id; `when.globals` a global's form
id and a comparison; `when.factions` a faction's form id and the actor's rank (`">=0"`: in it, `"<0"`: not).
`onEnd.globals` sets a global: a number sets it, `"+1"` / `"-1"` adds, `"days+3"` is the days passed plus 3.
`onEnd.quests` takes this pack's quest keys or another mod's quest id (`"Their.esp|504852": 50`; set once the player
and the actor are out of OStim). A start's `endings` (`{ "<end beat>": { onEnd fields } }`) add end effects when the
story ends on that beat, e.g. `"original"` hands over to the extended mod's own scene (`extend-a-mod.md`, "Their scene
or yours"). `startsAfter` (on a quest) starts it when another quest reaches a stage (`{ "Their.esp|0376E9": ">=50" }`); such a
quest doesn't start with the game. `extends` (top level) names the mod a pack extends (`{ plugin, name, url }`): its
plugin is always a master (`extend-a-mod.md`). `onEnd.transform` is `{ npc, into, back, requires: { quests, globals, property } }`,
`onEnd.turnBack` an actor key. A start with `on` is an event start: `"arrive"`, `"wake"` or `"hour"` (with `at`, 0-23);
its `npc` is optional. `when.where` is the place and the situation: `places` (kinds: inn, home, house, dwelling,
city, town, settlement, store, temple, castle, guild, farm, mine, jail, dungeon, camp; or a location's form id),
`indoors`, `sneaking`, `riding`, `fighting` (true or false), `near` (units from the actor to the player) and
`weather` (clear, cloudy, rain, snow). `cooldown` is `"once"` or game hours. `when.affection` compares the start's actor's
affection (`">=3"`); `onEnd.affection` is `{ "<actor key>": "+1" | "-1" | 3 }`; an actor's `affection` is `{ "ranks":
{ "friend": 1, "confidant": 2, "lover": 4 }, "lower": false, "quiet": false }` (`examples/lydia-aela-campfire`).
`fids`, `index`, `aliases` and an actor's `fids.affection` are written by the export and kept.

### The plugin (`js/esp.js`)

A light (ESL-flagged, form ids 0x800-0xFFF) `.esp`, form version 44, masters: `Skyrim.esm` plus any plugin an actor's
id points into. Per quest:

| Record | What |
|---|---|
| `QUST` | title, `Start Game Enabled` (when `startsWithGame`), priority 50, type side / misc; one `INDX` per stage with its journal entry (`CNAM`), the first stage flagged as the start-up stage, a `complete` stage with "complete quest"; objectives (`QOBJ`/`NNAM`) with targets (`QSTA`) on reference aliases; one alias per actor an objective points at: `Optional` + `Allow Reserved`, forced to the placed reference (`ALFR`) when known, else the unique actor (`ALUA`) |
| `DIAL` + `INFO` | per Talk to start: a top-level player topic (`say`) in its own branch (`DLBR`), and its reply (`INFO`, Goodbye when a story follows) with the conditions below |
| `PERK` | per quest with Interact starts: a hidden perk, one Activate entry per start ("Add Activate Choice", the prompt's word, Run Immediately + Replace Default, `PerkConditionTabCount` 2: the conditions below on tab 1, the target), casting the start's spell. `OStimVN.dll` gives it to the player |
| `SPEL` + `MGEF` | per Interact start: the spell the entry casts (no cost, fire and forget, target actor) and its effect (script archetype with no script, hidden), the layout of `ostimvn-core/spec/fixtures/OSVEx_GreetActivate.esp` without its script. Per Cast a spell start: a lesser power named by the start (`SPIT` type 3, no cost, fire and forget, target actor) and its effect (shown in the UI, named the same), with the start's conditions on the spell's effect item |
| `GLOB` | per start with flag conditions: a gate the INFO (or the perk entry) checks (`GetGlobalValue == 1`); per start with a cooldown: the day it is ready again (a float) |
| `MGEF` | per event start: a hidden effect that nothing casts; it holds the start's conditions, which `OStimVN.dll` evaluates when the event comes |
| `FACT` | per actor with affection: a hidden faction; the affection is the actor's rank in it |
| `DLVW` | a dialogue view per quest (only for the Creation Kit) |

Plus `SEQ/<plugin>.seq`: the form ids of the start-game-enabled quests, which Skyrim needs to run their dialogue from a
new game.

The INFO's conditions (`QuestCore.conditionsOf`, run on the speaker): `GetIsID` (the actor), `GetStage` on the quest
(and on other quests), `GetCurrentTime` (an hour range that wraps midnight is `>= from OR < to`), `GetPlayerTeammate
== 1 OR GetFactionRank CurrentFollowerFaction >= 0` (follower), `GetPCIsSex` / `GetIsSex` for the pairing (MF is
`(player male OR actor male) AND (player female OR actor female)`; with a creature only `GetPCIsSex`), `GetGlobalValue`
of the gate, `GetIsRace WerewolfBeastRace == 0` for "Only in human form" (`== 1` for a creature form), `GetStage` /
`GetGlobalValue` on other plugins' forms, `GetFactionRank` on the affection faction (for "below" or "at most" also
`OR GetFactionRank < 0`: an actor not yet in it has affection 0), `GetGlobalValue(<cooldown>) <= GameDaysPassed` (the
comparison value is the global `Skyrim.esm|000039`, the CTDA's "use global" flag). A perk entry or a spell has the same list on the target, after
`GetQuestRunning` on the quest (a dialogue line needs its quest running; a perk doesn't), `GetDead == 0` and
`IsInCombat == 0`. `when.where`: `LocationHasKeyword` (the place kind's `LocType*` keyword; several are OR'd) or `GetInCurrentLoc`,
`IsInInterior`, `IsSneaking`, `IsRidingMount`, `IsInCombat`, all run on the reference `PlayerRef` (the way Inigo's lines
do), `GetDistance PlayerRef < near` on the actor, and `IsPleasant` / `IsCloudy` / `IsRaining` / `IsSnowing`. An event
start has the prompt's list (the quest running, the actor alive and not fighting) plus its own. Anyone of a kind: `GetIsRace` / `HasKeyword` OR'd together, `GetIsID == 0` for each it leaves
out, `GetPlayerTeammate == 0` unless followers count. Transforms need no record: the DLL does them.

The writer is tested by `node tools/test-quests.js`: the hand-made plugins in `examples/` parse, pass an xEdit-like
lint and write back byte for byte; an exported plugin lints clean, has the same subrecord layout as the hand-made
ones, keeps its form ids across exports, and each example's plugin (built from its `quests.json` by `tools/build-examples.js`, not committed) builds to the same bytes twice and loads.

### What `OStimVN.dll` does (no Papyrus per mod)

The plugin has no scripts; the DLL does their work (`ostimvn-core/dll/src/QuestLoad.cpp`, `QuestStarts.cpp`, `QuestState.cpp`, `api.md` section 7, "Quests"):

- A quest with `startsAfter`: the DLL watches the other quests' stage changes (`TESQuestStageEvent`) and checks
  them on every load and, in play, shortly after each stage or flag change (the stage event comes before the
  stage is applied, so the DLL looks again after 0.5 s and 2 s); once each is at its stage, it sets the quest's first stage (Papyrus `SetStage`, which starts it).
  `onEnd.globals` sets the globals' values when a story ends (`days+N` reads the game's days passed).
- The player picks a start's line: the DLL sees the topic end (`TESTopicInfoEvent`) for an INFO that a `quests.json`
  names, and calls `OStimVN.CheckScript(story, actors)`, then `OStimVN.StartScript(story, actors)` (the speaker and
  the story's other cast near the player): the same calls a dialogue fragment would make. With several stories it
  tries them in order; with a menu it shows the overlay's story menu of those that can play. When none can, the
  actor's refusal line shows as a notification. A start without a story applies its flag changes when the reply
  begins, so linked choices can read the updated gates. Its other end effects apply after the reply.
- The player casts a start's spell: the DLL sees its effect land on an actor, checks the effect's conditions on them,
  and starts the story the same way. The player has each spell while its quest runs (`AddSpell` / `RemoveSpell`).
- The player presses an Interact start's prompt: the entry casts the start's spell on the actor, and the DLL sees its
  effect land (`TESMagicEffectApplyEvent`, cast by the player) and starts the story with that actor the same way.
- For **Follow me**, the DLL fills the optional aliases in `OSV_FollowQuest` with the speaker and the
  other actors of the chosen story. The aliases supply Skyrim's `DefaultFollowPlayer` package until the
  DLL stops its quest. The pending start lives in memory and is canceled on load. The DLL stops that
  quest if the loaded save has it running, so the saved aliases and packages are removed as well.
  Player activation of the speaker opens a Skyrim message box during an active follow. Combat, quest scenes
  and forced greetings bypass it. **Talk** continues the original NPC activation after the box closes.
- A game loads (and after Reload stories): the player gets each quest's perk (`AddPerk`; it stays in the save), so the
  prompts can show.

- The story sends `OSV_ScriptEnd` with 1 (it reached its end): the DLL applies the start's `onEnd` (plus its
  `endings` entry for the end beat the Director's end event names): `Quest.SetStage`
  (the journal entry shows), `CompleteQuest`, other quests' stages, the flags, then a transform once the actor is out
  of the scene (`ostimvn-core/dll/src/Transform.cpp`, `api.md` section 7). An actor set to turn back does when their story ends.
- A quest's stage changes, it starts, or a game loads: its objectives follow the stage (shown from their stage on,
  completed once a later stage is reached or the quest completes).
- Flags change: each gate global is set to 1 while its start's flag conditions pass.
- The end of a start with a cooldown sets its global to `GameDaysPassed + hours / 24` (`1e9` for once). The end's
  `affection` adds the actor to the faction (`AddToFaction`) or sets the rank (`Actor.SetFactionRank`), shows the
  notice, and with ranks compares `Actor.GetRelationshipRank(player)` and raises it with `SetRelationshipRank` (lowers
  it only with `lower`).
- An event comes (`TESActorLocationChangeEvent` for the player, `TESSleepStopEvent`, or the clock passing an event's
  hour, checked every 5 seconds): 3 seconds later, if the game is free (no OStim scene, story menu, menu, dialogue or
  fight), the DLL checks the effects' conditions with the nearby actor or player as the subject. It dispatches the
  passing stage-only starts that opted in and then the first other passing start. An event plays no refusal line.

A quest can start the same story at several meetings. Set a story flag on completion or through a quest hook,
then use the flag in a line, choice or beat route. The [She remembers recipe](recipes.md#she-remembers) shows the
story side of that setup.

## Watch stories as quest starts

A start whose story is a watch story (`"watch": true`, `ostimvn-core/docs/api.md` section 12) starts the NPC-only scene with the cast found near
the player; the player watches. It needs no player scene: the start's usual rules (place, time, conditions, cooldown) apply, and the
Walk-in and Talk starts work as for other stories. "Follow me" and furniture leads stay for player stories. Endings: the end beat's
id is matched as usual; leaving, a caught end and a join are end beats of the story.

With the next OStim VN core on OStim 7.5.2a, the NPCs can climax and the story can continue to an afterglow
before its end beat. Other OStim builds may end the scene right after the climax. If that happens before
the end beat, Next closes the story without completing it, so the quest start's ending does not run.
