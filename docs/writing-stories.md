# Writing a story, step by step

This tutorial takes you from nothing to a story that passes the checker, plays in the Studio and plays in game. Do
the steps in order. Each step gives the complete file and the exact checker output you should see.

The story: the player and Lydia take a walk. Lydia asks a question, the player picks an answer, and the story ends.
It has a version for a female player. The finished pack is `examples/tutorial-first-story/`.

Three ways to do the same work:

- **By hand:** write the JSON files in a text editor. Every step below shows the files.
- **In the Studio:** the same steps with buttons. Each step says which ones.
- **With an AI assistant:** the Studio MCP server lets an assistant do the steps for you. See
  ["With an AI assistant"](#with-an-ai-assistant) at the end and `docs/mcp.md`.

Words such as **beat**, **cast** and **pairing** are defined in the glossary in `ostimvn-core/docs/README.md`. Every field is
in `docs/reference.md`. Every checker message is in `docs/errors.md`.

## Step 0. What you need

1. Node.js (for the checker): `node --version` prints a version.
2. Rust (for the Studio server, which `tools\ui-serve.ps1` builds the first time): `cargo --version` prints a version. Or use the Studio app.
3. This repo, cloned or unpacked anywhere. Run every command below from its folder.
4. For the in-game test (step 11): Skyrim SE with OStim Standalone, OStim VN and a male player character.

## Step 1. Make the pack

A **pack** is a folder of stories that ships as one mod. Its folder name is the pack id.

**By hand:**

1. Make the folder `out/studio/my-first-pack/`.
2. In it, save `pack.json`:

```json
{
  "name": "My first pack",
  "author": "You",
  "version": "1.0.0",
  "description": "The story from docs/writing-stories.md, as it is at the end of the tutorial."
}
```

**In the Studio:**

1. Run `powershell -ExecutionPolicy Bypass -File tools\ui-serve.ps1`.
2. Open http://127.0.0.1:8777/dev/studio/.
3. On the home page, click **Create a mod**, name it `My first pack` and pick **A story**. The Studio makes
   `out/studio/my-first-pack/` (the Studio calls a pack a mod) and opens **2 Stories** to make the first story.

**Check it:**

```
node tools/check-scripts.js out/studio/my-first-pack
```

Expected output:

```
0 scripts, 23 texts
OK (0 warning(s))
```

The text count includes the 23 trigger lines of `ostimvn-core/overlay/data/lines.js`. It grows as you add lines.

## Step 2. The smallest story

A **script** has a `title`, a `start` beat and `beats`. A **beat** plays in one OStim scene, shows its lines, then
goes on. This story has one beat, and it ends.

Save `out/studio/my-first-pack/walk.json`:

```json
{
  "my-first-walk": {
    "title": "A walk with Lydia",
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {partner} stops beside you." },
          { "who": "partner", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "end": true
      }
    }
  }
}
```

What each part does:

- `"my-first-walk"` is the script id. Write ids in lower case with `-`. Start them with your mod's name.
- `"scene"` is an OStim scene id. `OStim2PStandingApartMF` is a base OStim scene: two people, man and woman,
  standing apart. Take scene ids from `ostimvn-core/docs/resources.md` or the Studio's scene picker. Never guess one.
- `"say"` is the list of lines. `who` is the speaker: `player`, `partner` (the other actor), or `narrator`.
- `{partner}` and `{player}` become the actors' names.
- `"end": true` ends the story after the last line. Next then stops the OStim scene.

**In the Studio:** click **+ New story**, type the title, then set the beat's scene with the scene picker and add
lines with **Add line**. The picker shows what each scene shows in one line; search by it ("kiss", "bench") or pick a
mood. Click **Saved** (Ctrl+S) to write the file.

**Check it:** `node tools/check-scripts.js out/studio/my-first-pack`

```
1 scripts, 27 texts
OK (0 warning(s))
```

## Step 3. More beats

Beats join with `next`. Add a beat where they hold hands and a goodbye beat.

Replace `walk.json` with:

```json
{
  "my-first-walk": {
    "title": "A walk with Lydia",
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {partner} stops beside you." },
          { "who": "partner", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "next": "walk"
      },
      "walk": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "partner", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "next": "bye"
      },
      "bye": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "partner", "text": "We should get back. It is getting dark.", "emotion": "default" }
        ],
        "end": true
      }
    }
  }
}
```

Rules this step uses:

- Every beat has exactly one of `next`, `choices` or `end`.
- Every `next` names a beat that exists.
- `"emotion": "happy"` shows Lydia's happy portrait from that line on. `"default"` switches back.
- To change a portrait on any line, open **Portrait emotions** in Studio and enter the emotion beside that actor.
  In JSON, write `{"who": "narrator", "text": "Lydia smiles.", "emotions": {"partner": "happy"}}`.
  Use cast roles or the same actor keys you use for speakers. Each emotion stays until a later line changes it.
  Use `default` to reset it. The speaker's `emotion` takes precedence when both fields target the same actor.
  Back restores the portraits as of the line you return to, across scene steps as well as within one.
- The Director moves OStim to each beat's scene by itself. Beats need not be OStim neighbours.

**In the Studio:** click **+ beat** (or "Add the next beat" at the end of a beat). The beat's ending shows
"Go on to" with the next beat.

**Check it:**

```
1 scripts, 30 texts
OK (0 warning(s))
```

## Step 4. A choice and a flag

A choice beat has `choices` instead of `next`. Each choice has a `text` and a `next`. A choice can change a
**flag** with `sets`. Flags are whole numbers saved with the game. Any script and any Papyrus script can read them.

Replace `walk.json` with:

```json
{
  "my-first-walk": {
    "title": "A walk with Lydia",
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {partner} stops beside you." },
          { "who": "partner", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "next": "walk"
      },
      "walk": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "partner", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Hug {partner}", "next": "hug", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "partner", "text": "Oh. Well. I won't complain." }
        ],
        "next": "bye"
      },
      "bye": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "partner", "text": "We should get back. It is getting dark.", "emotion": "default" }
        ],
        "end": true
      }
    },
    "sets": { "myfirst.done": 1 }
  }
}
```

What changed:

- `walk` now has `prompt` (the question over the buttons) and two `choices`.
- `"sets": { "myfirst.hugs": "+1" }` adds 1 to the flag `myfirst.hugs` when the player picks the hug.
- The script's own `"sets": { "myfirst.done": 1 }` sets a flag when the story reaches its end.
- `"+1"` adds, `"-1"` subtracts, a number sets. Prefix flag names with your mod.
- Back undoes a choice's flags, so a flag changes once even when the player goes back and picks again.

**In the Studio:** on the beat, choose "Player chooses", then **Add choice**. The flag button on a choice adds
`sets`.

**Check it:**

```
1 scripts, 34 texts
OK (0 warning(s))
```

## Step 5. Cast and pairing

So far the story plays with any partner. Now tie it to Lydia and say who it is for.

- The **cast** names roles. A role with an `id` is that character. `who: "lydia"` and `{lydia}` then mean her.
- The **pairing** says who is in the story: `"MF"` is a man and a woman. The letters can be in any order.
- `setup` tells `StartScript` how to build the OStim scene: the slot order (`positions`), who is dominant
  (`dominant`), and OStim features to turn off.

Replace `walk.json` with:

```json
{
  "my-first-walk": {
    "title": "A walk with Lydia",
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": {
      "positions": ["player", "lydia"],
      "dominant": ["player"],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {lydia} stops beside you." },
          { "who": "lydia", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "next": "walk"
      },
      "walk": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "lydia", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Hug {lydia}", "next": "hug", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "lydia", "text": "Oh. Well. I won't complain." }
        ],
        "next": "bye"
      },
      "bye": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "lydia", "text": "We should get back. It is getting dark.", "emotion": "default" }
        ],
        "end": true
      }
    },
    "sets": { "myfirst.done": 1 }
  }
}
```

How the cast and pairing work in game:

1. The DLL binds the cast: the actor whose character id is `Skyrim.esm|0A2C8E` becomes `lydia`. Without her the
   story doesn't play (reason `cast`).
2. The pairing `"MF"` is **seated** in the slot order of the story's first scene. `OStim2PStandingApartMF` has a
   male slot 1 and a female slot 2, so the man sits in slot 1.
3. Every later scene must have the same people in the same slots. All scenes here are MF scenes, so they fit.
4. `dominant: ["player"]` puts the player in the first scene's dominant slot (slot 1 when the scene file tags none).
   In the Studio this is the **Dom / Sub / Any** switch per actor in the "Who" panel.
5. With a male player and Lydia this plays. With a female player it doesn't (reason `sexes`) until step 6.

Character ids: `<plugin file>|<6 hex digits>`, upper case, from the base NPC record. `ostimvn-core/docs/resources.md`,
"Finding a character id", shows how to look one up.

**In the Studio:** open the story's **Settings** card. Set "Who" (add a role, search "Lydia"), and the pairing
("Man + Woman").

**Check it:**

```
1 scripts, 34 texts
OK (0 warning(s))
```

## Step 6. A version for another pairing

A **story** can have **versions**: whole scripts for other pairings. The main script is the story; a version names
it with `versionOf`. When the story starts, the DLL tries the main script first, then each version in file order,
and plays the first one that fits the actors. The version below is for a female player (`"FF"`).

A version inherits the main script's `title`, `trigger`, `priority`, `cast`, `requires`, `setup` and `sets`. It
always has its own `pairing`, `start` and `beats`, and its scenes must fit its pairing. FF scenes from base OStim:
`OStim2PStandingCloseFF`, `OStim2PSittingFF`.

Replace `walk.json` with:

```json
{
  "my-first-walk": {
    "title": "A walk with Lydia",
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": {
      "positions": ["player", "lydia"],
      "dominant": ["player"],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {lydia} stops beside you." },
          { "who": "lydia", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "next": "walk"
      },
      "walk": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "lydia", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Hug {lydia}", "next": "hug", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "lydia", "text": "Oh. Well. I won't complain." }
        ],
        "next": "bye"
      },
      "bye": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "lydia", "text": "We should get back. It is getting dark.", "emotion": "default" }
        ],
        "end": true
      }
    },
    "sets": { "myfirst.done": 1 }
  },
  "my-first-walk-ff": {
    "versionOf": "my-first-walk",
    "pairing": "FF",
    "start": "meet",
    "beats": {
      "meet": {
        "scene": "OStim2PStandingCloseFF",
        "say": [
          { "who": "narrator", "text": "The road is quiet. {lydia} stops beside you." },
          { "who": "lydia", "text": "You wanted a word, {player}?" },
          { "who": "player", "text": "Walk with me a while." }
        ],
        "next": "walk"
      },
      "walk": {
        "scene": "OStim2PStandingCloseFF",
        "say": [
          { "who": "lydia", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Sit down with {lydia}", "next": "sit", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
      "sit": {
        "scene": "OStim2PSittingFF",
        "say": [
          { "who": "lydia", "text": "A rest. I won't complain." }
        ],
        "next": "bye"
      },
      "bye": {
        "scene": "OStim2PStandingCloseFF",
        "say": [
          { "who": "lydia", "text": "We should get back. It is getting dark.", "emotion": "default" }
        ],
        "end": true
      }
    }
  }
}
```

Rules for versions:

- The version is in the same pack as the main script and names the main script, never another version.
- No two members of a story have the same pairing.
- Put narrow pairings first. A `"F*"` version before an `"FF"` version would always win, and the checker warns
  `never plays`.
- Flags are not per version: `myfirst.hugs` is the same flag in both.

**In the Studio:** the "Who is in this story" strip over the story shows "Man + Woman". Click
"+ Add a version for other actors", set both rows to Woman. The new version starts as a copy of the
main script: change each beat's scene to an FF scene (the scene picker shows only fitting scenes).

**Check it:**

```
2 scripts, 44 texts
OK (0 warning(s))
```

Try a mistake: change the `sit` beat's scene to `OStim2PStandingHugMF` and check again. Expected:

```
ERROR script 'my-first-walk-ff' beat 'sit': scene 'OStim2PStandingHugMF' is for Man + Woman; the pairing 'Woman + Woman' is for Woman + Woman
2 scripts, 44 texts
1 error(s), 0 warning(s)
```

Change it back.

## Step 7. Trigger and requires

`trigger` says how the story starts. `requires` says what the game must look like. Both live in the main script;
the version inherits them.

| `trigger` | Starts when |
|---|---|
| `"manual"` (default) | The player clicks its **Play** button in a scene OStim VN started that has no story yet. A mod can also start it |
| `"quest"` | Only when a mod starts it (Papyrus, or `OSVCall start` in the console) |
| `"scene"` | By itself, when an OStim VN scene with no story starts in the story's start scene |
| `"test"` | Only from the dev commands `OSVTest` / `OSVCall` |

This story uses `["manual", "quest"]`: a Play button, and a mod may start it. It requires Lydia to be a follower.

In `walk.json`, replace the main script's first lines, from `"title"` down to `"setup"`, with:

```json
    "title": "A walk with Lydia",
    "trigger": ["manual", "quest"],
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": {
      "positions": ["player", "lydia"],
      "dominant": ["player"],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "requires": { "follower": "lydia" },
```

Everything else stays as in step 6. The other requirement keys (quest stage, global, hour, flags, item, rank,
nearby, perk condition, furniture) are in `docs/reference.md` section 11. When a requirement fails, `CheckScript`
returns its reason key (`not-follower` here) and the story doesn't start.

**In the Studio:** the Settings card has "When it plays" and "Only if".

**Check it:**

```
2 scripts, 44 texts
OK (0 warning(s))
```

## Step 8. A scene from an animation pack, with a fallback

Scenes from animation packs work in any beat. Give the beat a **fallback** with the same people so it can still
change scenes without the pack. The overlay names the unavailable source and says when stand-ins play.

Change the `walk` beat of the main script to use Open Animations RE's hand-holding scene:

```json
      "walk": {
        "scene": "OARE_StandingHandHolding",
        "fallback": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "lydia", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Hug {lydia}", "next": "hug", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
```

And the `walk` beat of the FF version (its fallback must be an FF scene):

```json
      "walk": {
        "scene": "OARE_StandingHandHolding",
        "fallback": "OStim2PStandingCloseFF",
        "say": [
          { "who": "lydia", "text": "This is not the usual way to the market.", "emotion": "happy" },
          { "who": "player", "text": "No. It is the long way." }
        ],
        "prompt": "What do you do?",
        "choices": [
          { "text": "Sit down with {lydia}", "next": "sit", "sets": { "myfirst.hugs": "+1" } },
          { "text": "Walk on", "next": "bye" }
        ]
      },
```

The complete file is now the same as `examples/tutorial-first-story/OStimVN/scripts/my-first-pack/walk.json`.

**Check it:**

```
2 scripts, 44 texts
OK (0 warning(s))
```

Without the `fallback` line in the main script, the checker warns:

```
warn  script 'my-first-walk' beat 'walk': scene 'OARE_StandingHandHolding' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
2 scripts, 44 texts
OK (1 warning(s))
```

## Step 9. Run the checker and read the result

```
node tools/check-scripts.js out/studio/my-first-pack
```

- `OK (0 warning(s))`: go on to step 10.
- `ERROR`: the story is broken. Look the message up in `docs/errors.md` and apply its fix. Then run the checker
  again.
- `warn`: the story loads, but read each warning in `docs/errors.md`.

The exit code is 1 when there is an error. Run `node tools/check-scripts.js` with no folder to check the built-in
pack and every example.

Common first mistakes and what they print:

```
ERROR script 'my-first-walk' beat 'meet': next 'wlak' does not exist
warn  script 'my-first-walk': beat 'walk' is never reached from the start
warn  script 'my-first-walk': beat 'hug' is never reached from the start
warn  script 'my-first-walk': beat 'bye' is never reached from the start
ERROR script 'my-first-walk': from beat 'meet' no path reaches an end
```

One typo in `next` causes all five lines. Fix the typo and all of them go away.

```
ERROR script 'my-first-walk' beat 'walk' choice 0: unknown placeholder {Lydia}
ERROR script 'my-first-walk' beat 'hug' line 0: who 'Lydia' is not player, partner, partner2..., narrator, or a cast role
```

Role names are case-sensitive: write `lydia` as in `cast`.

## Step 10. Play it in the Studio

1. Start the server: `powershell -ExecutionPolicy Bypass -File tools\ui-serve.ps1`.
2. Open http://127.0.0.1:8777/dev/studio/ and open **my-first-pack** on the home page (the Studio app works the
   same way).
3. Click **3 Play** in the top bar, or "Play from here" on a beat.
4. Read **Would it play?**. It runs the game's checks: the cast, the pairing, the scenes, the trigger and
   `requires`. It shows "Would play" or a reason key (`cast`, `sexes`, `not-follower`, ...). Reasons are explained
   in `ostimvn-core/docs/api.md` section 4. Set the game state in the panel (for example, the follower requirement to pass) until it says
   "Would play".
5. Click through the story with Next and Back. Take every choice once (Restart between runs).
6. Switch the pairing to "Woman + Woman": the FF version plays.
7. Open **Flags**: `myfirst.hugs` and `myfirst.done` show the values your choices set. **Reset** clears them.

Without the Studio: `index.html?script=my-first-walk` plays the story in the overlay page
(http://127.0.0.1:8777/index.html?script=my-first-walk), and `?test=my-first-walk&choice=0` plays it by itself.

## Step 11. Play it in game

1. **Make the mod.** In the Studio, **Mod menu** → **Export as mod…**. It writes
   `out/studio-mods/<name>/OStimVN/scripts/my-first-pack/` with a `README.txt` and `meta.ini`. By hand, make the
   same folder layout: `<Mod name>/OStimVN/scripts/my-first-pack/pack.json` and `walk.json`.
2. **Install it.** Close MO2's game first. Copy the folder into MO2's mods folder (in MO2: Open → Open Mods folder),
   press F5 and tick the mod. Back up your profile first.
3. **Start the game** and load a save with a male player and Lydia as a follower nearby.
4. **Check it.** Open the console (`~`) and type `OSVCall check my-first-walk`. Expected:
   `OSVCall: CheckScriptNearby(my-first-walk) = ""`. The empty string means it can play. Any other answer is a
   reason key (`ostimvn-core/docs/api.md` section 4). For example `"not-follower"`: make Lydia a follower.
5. **Start it.** Type `OSVCall start my-first-walk`. Expected: `OSVCall: StartScriptNearby(my-first-walk) = 0` (the
   thread id; -1 means it did not start, and the log says why). The overlay shows
   the story. Click through it. If another mod asks something when the scene starts (for example OStimNet's
   "Configure Scene"), close it with its Cancel option.
6. **Read the log.** `Documents\My Games\Skyrim Special Edition\SKSE\OStimVN.log`. When the game starts it says
   `scripts: N scripts (...)`. Each step shows as `ModEvent OSV_Beat (my-first-walk:meet, 0)`, each flag as
   `flag myfirst.hugs = 1`.
7. **Check the flags.** `OSVCall flag myfirst.done` prints `flag myfirst.done = 1` after you reach the end.

After you change the pack, copy it again and click **Reload stories** in OStim VN's MCM (or restart the game).

Console commands for tests: `OSVCall next` clicks Next, `OSVCall choose <i>` picks a choice, `OSVCall playing`
names the version that plays. All of them: `ostimvn-core/docs/api.md` section 9.

## Next steps

- Start the story from a dialogue or a quest, no code: `docs/quests.md`. With your own plugin and Papyrus:
  `docs/recipes.md`, recipe 7.
- More complete stories to copy: `docs/recipes.md`.
- Every field: `docs/reference.md`. Short rules: `docs/rules.md`.
- Portraits for your characters: `ostimvn-core/docs/packs.md` and recipe 9.

## With an AI assistant

The Studio MCP server (`tools/studio-mcp/`, set up in `docs/mcp.md`) gives an AI assistant the Studio's tools: find
scenes, write stories, run the checker. Claude Code started in the repo gets the server from `.mcp.json`. An
assistant without MCP support runs the same tools as commands: `node tools/osv-studio.js <tool> key=value ...`
(`node tools/osv-studio.js guide` first; `docs/mcp.md`, "No MCP client?").

The workflow is the same as the steps above:

1. **Read the guide:** call `guide` once.
2. **Find scenes:** call `find_scenes` with the people (for example a man and a woman, no furniture), or
   `next_scenes` from a scene you have. `scene_info` tells you more about one. Use only ids these tools return.
3. **Find characters:** call `list_characters` for cast ids (and `list_actor_types` for creature pairings). For a
   named character, check the lore first: `find_dialogue` shows what they already say, `find_quests` the quests they
   are in, `find_places` their places. When extending a mod, read that mod's lines first.
4. **Make the story:** call `new_story` with the pack, the story id, the title, the pairing, the partner and the
   start scene. It makes a valid one-beat story (step 2).
5. **Write beats, lines and choices:** `add_beat`, `add_line`, `set_choice`; change them with `edit_beat` and the
   story's fields (trigger, cast, setup, requires) with `edit_story` (steps 3 to 8). A version: `new_story` with
   `version_of`.
6. **Check:** call `check`. Fix every error it lists; each item carries its fix (also in `docs/errors.md`). Repeat
   until it reports no errors.
7. **Would it play?** Call `would_play` with the player's sex and the partner, as the Studio's Play mode does.
8. **Review:** call `critic` with the user's request, best from a fresh agent. The user decides what to change.
9. **Test:** play it in the Studio (step 10) and in game (step 11).

Give the assistant `docs/rules.md` and this file. The tools' arguments are in `docs/mcp.md`.

## Watch stories (a scene between other people)

Add `"watch": true`, give the cast two or more NPCs, count only them in `pairing`, and write the player as the watcher: their
lines are thoughts and their choices are stay, leave, knock or step in. End beats: plain `end` (caught: the scene stops), `end` with
`leave` (they carry on), `then` with `join` (the player steps in and a normal story takes over). Start with a narrator line saying where the
watcher stands. See `ostimvn-core/docs/api.md` section 12; `ostimvn-core/tests/packs/ostimvn-dev/osvdev-watch.json` is a working example.
