# Recipes

Complete, working story packs to copy. Each recipe is an MO2 mod folder in `examples/` (the whole set, and what each tests: `ostimvn-core/docs/archive/2026-12-04-examples-plan.md`). Every one passes
`node tools/check-scripts.js`; the expected output is under each recipe. The scenes are the
test scenes from `ostimvn-core/docs/resources.md`. Your own mod may use any scene.

To use a recipe:

1. Copy its folder from `examples/` and rename the folder, the pack folder and every id to your own (rules 5–7 in
   `docs/rules.md`).
2. Change the lines and scenes.
3. Run `node tools/check-scripts.js <your pack folder>`.
4. Test as in `docs/writing-stories.md` steps 10 and 11.

| # | Recipe | Folder |
|---|---|---|
| 1 | A two-person story with any partner | `examples/recipe-two-person` |
| 2 | Versions for different pairings | `examples/recipe-versions` |
| 3 | A creature story (Requires OCreatures) | `examples/farkas-blood-of-the-wolf` |
| 4 | A three-person story | `examples/lydia-aela-campfire` |
| 5 | A branching choice | `examples/recipe-branching` |
| 6 | Flags across stories | `examples/recipe-flags` |
| 7 | A story started from Papyrus or a dialogue | `examples/recipe-quest-start` (TODO: its plugin is not built; `examples/jenassa-showcase` does the same, complete) |
| 8 | A translation | `examples/recipe-translation` |
| 9 | A portrait pack | `examples/custom-follower` (Ingrid's portraits) |
| 10 | A flame atronach (creature versions per player sex, one named creature, a solo stand-in; Requires OCreatures) | `examples/ember-flame-atronach` |
| 11 | A story on a bench, standing when there is none (furniture fallback) | `examples/jenassa-showcase` |
| 12 | Watch from a seat, then swap places (API 5) | `ostimvn-core/tests/packs/ostimvn-dev` (`osvdev-watch-seat.json`, `osvdev-watch-swap.json`) |

The tutorial's finished story (`examples/tutorial-first-story`) shows a character cast, an FF version and a
fallback in one file. Solo stories (the player alone): `ostimvn-core/docs/api.md`, "Solo stories", and the dev test
`ostimvn-core/tests/packs/ostimvn-dev/osvdev-solo.json`.

## 1. A two-person story with any partner

A man and a woman. The role `companion` has no `id`, so any partner of the right sex plays it. No `trigger`: the
story is `"manual"` and shows a Play button in any OStim VN scene with a fitting partner.

`examples/recipe-two-person/OStimVN/scripts/recipe-two-person/two-person.json`:

```json
{
  "recipe-two-person": {
    "title": "A word on the road",
    "pairing": "MF",
    "cast": { "companion": {} },
    "setup": {
      "positions": ["player", "companion"],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "apart",
    "beats": {
      "apart": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The wind drops. For a moment the road is silent." },
          { "who": "companion", "text": "You've been quiet since the river, {player}." },
          { "who": "player", "text": "Just thinking." }
        ],
        "next": "hands"
      },
      "hands": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "companion", "text": "Thinking about what?", "emotion": "shy" },
          { "who": "player", "text": "About how far we have come." }
        ],
        "next": "hug"
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "companion", "text": "Far enough to rest for a moment.", "emotion": "happy" },
          { "who": "narrator", "text": "Neither of you is in a hurry to move on." }
        ],
        "end": true
      }
    }
  }
}
```

Test in game: select the partner in the console (click them), then type `OSVCall start recipe-two-person`. With an
actor selected, `OSVCall` passes that actor (`StartScriptWith`).

Checker:

```
node tools/check-scripts.js examples/recipe-two-person/OStimVN/scripts/recipe-two-person
1 scripts, 31 texts
OK (0 warning(s))
```

## 2. Versions for different pairings

One story, three versions: MF (the main script), FF and MM. Each version has its own scenes. The FF and MM versions
inherit `title`, `cast` and `setup` (with `dominant: ["player"]`) from the main script. The MM version's second beat
has no `scene`: it is talk only, and the scene stays as it is.

When the story starts, the DLL tries `recipe-versions` (MF), then `recipe-versions-ff`, then `recipe-versions-mm`,
and plays the first that fits the player and the partner. `ostimvn-core/docs/api.md` section 3, "Pairing versions", has the full
rule.

`examples/recipe-versions/OStimVN/scripts/recipe-versions/versions.json`:

```json
{
  "recipe-versions": {
    "title": "Shelter from the rain",
    "pairing": "MF",
    "cast": { "companion": {} },
    "setup": {
      "positions": ["player", "companion"],
      "dominant": ["player"],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "rain",
    "beats": {
      "rain": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "narrator", "text": "The rain comes down hard. You both duck under the same ledge." },
          { "who": "companion", "text": "Well. This is cosy." }
        ],
        "next": "close"
      },
      "close": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "player", "text": "Come closer. You're soaked." },
          { "who": "companion", "text": "So are you, {player}.", "emotion": "happy" }
        ],
        "end": true
      }
    }
  },
  "recipe-versions-ff": {
    "versionOf": "recipe-versions",
    "pairing": "FF",
    "start": "rain",
    "beats": {
      "rain": {
        "scene": "OStim2PStandingCloseFF",
        "say": [
          { "who": "narrator", "text": "The rain comes down hard. You both duck under the same ledge." },
          { "who": "companion", "text": "Well. This is cosy." }
        ],
        "next": "sit"
      },
      "sit": {
        "scene": "OStim2PSittingFF",
        "say": [
          { "who": "player", "text": "Sit with me. It will pass." },
          { "who": "companion", "text": "It had better, {player}.", "emotion": "happy" }
        ],
        "end": true
      }
    }
  },
  "recipe-versions-mm": {
    "versionOf": "recipe-versions",
    "pairing": "MM",
    "start": "rain",
    "beats": {
      "rain": {
        "scene": "OStim2PStandingApartMM",
        "say": [
          { "who": "narrator", "text": "The rain comes down hard. You both duck under the same ledge." },
          { "who": "companion", "text": "Well. This is cosy." }
        ],
        "next": "wait"
      },
      "wait": {
        "say": [
          { "who": "player", "text": "It will pass." },
          { "who": "companion", "text": "It had better, {player}.", "emotion": "happy" }
        ],
        "end": true
      }
    }
  }
}
```

Checker:

```
node tools/check-scripts.js examples/recipe-versions/OStimVN/scripts/recipe-versions
3 scripts, 36 texts
OK (0 warning(s))
```

### Trade places in the FF version

Suppose slot one leads and the FF version starts with `"positions": ["player", "companion"]` in `setup`.
In **Stories**, find the step where the companion takes the Lead and click **Swap**. Click **Swap** again
on a later step to trade back. For more actors, choose **Change positions here** and pick an actor for
each slot. **Clear positions** removes the change so the step inherits the order from the path into it.

The first swap looks like this in the story file.

```json
"trade": {
  "positions": ["companion", "player"],
  "say": [{ "who": "companion", "text": "My turn to lead." }],
  "next": "walk"
}
```

OStim fades while the actors trade places. The same actors keep their names and lines. The new order applies
to this beat's scene and to `walk`. If another path skips `trade`, it keeps its own order. Set `positions`
on `walk` too if both paths should arrive in the same order. A refused swap leaves the order unchanged
and writes a warning to `OStimVN.log`.

## 3. A creature story

A woman and a werewolf, with scenes from OCreatures - FlufyFox Animation Pack. A creature pairing is a list
of slots with an actor `type`. This is the last story of `examples/farkas-blood-of-the-wolf` (**Requires OCreatures**),
where it has versions for Farkas in human form too: a Transform effect turns him into a werewolf at the end of the
story before, and the version follows his form (that example's README).

- The pairing is written woman first. The scenes put the werewolf in slot 1. The DLL seats the pairing in the first
  scene's slot order, so this fits. Write the people in any order.
- `"sex": "M"` on the werewolf slot matches the scenes' male werewolf slot. Without it the Studio warns that the
  scene wants a male actor there.
- `{farkas}` shows the character's name.
- A werewolf story needs an installed scene that can take a werewolf to start a new thread. Base OStim has none.
  The DLL checks the actors in each installed scene and fallback against the pairing.
- The command-line checker knows only base OStim's scenes, so it can't check these scenes' slots. Open the pack in
  the Studio, which knows every installed scene, to check them.

`examples/farkas-blood-of-the-wolf/OStimVN/scripts/osvex-farkas/farkas.json`, the werewolf version:

```json
{
  "farkas-wolf": {
    "title": "The quiet wolf",
    "trigger": [
      "manual",
      "quest"
    ],
    "pairing": [
      {
        "sex": "F"
      },
      {
        "type": "werewolf",
        "sex": "M"
      }
    ],
    "cast": {
      "farkas": {
        "id": "Skyrim.esm|01A692"
      }
    },
    "setup": {
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "calm",
    "beats": {
      "calm": {
        "scene": "FlufyWerewolfGoodBoy-1",
        "say": [
          {
            "who": "narrator",
            "text": "The beast that was Farkas lowers its head. Its breathing slows when it knows your scent."
          },
          {
            "who": "player",
            "text": "It's me. You're safe."
          }
        ],
        "next": "rest"
      },
      "rest": {
        "scene": "FlufyWerewolfVanhelsingHowl-1",
        "say": [
          {
            "who": "narrator",
            "text": "{farkas} settles beside you, warm and heavy, until the change lets go of him."
          }
        ],
        "end": true
      }
    }
  }
}
```

Checker (the whole pack):

```
node tools/check-scripts.js examples/farkas-blood-of-the-wolf/OStimVN/scripts/osvex-farkas
9 scripts, 48 texts
OK (0 warning(s))
```

## 4. A three-person story

The player, Lydia and Aela, from `examples/lydia-aela-campfire`. Pairing `"MFF"`. Both roles have ids, so
`OSVCall start lydia-aela-campfire` finds them near the player; from the example's quest start (Talk to Lydia) the DLL
brings Aela along when she is near. `requires.nearby` makes `CheckScript` return `nearby` when Aela is more than 2000
units away.

- `OStim3PStandingMFF` (base OStim) has slots M, F, F. The second beat uses a three-person scene from Open
  Animations 3P Plus, with the base scene as its fallback.
- `positions` puts the player in slot 1, Lydia in 2, Aela in 3. `dominant: ["player"]` puts the player in the
  dominant slot.
- `{partners}` becomes "Lydia and Aela".
- `OSVCall start` with an actor selected passes only that one actor. For three people, give every role an `id` and
  start with nothing selected.

`examples/lydia-aela-campfire/OStimVN/scripts/lydia-aela-campfire/campfire.json`:

```json
{
  "lydia-aela-campfire": {
    "title": {
      "en": "Stories by the fire"
    },
    "pairing": "MFF",
    "cast": {
      "lydia": {
        "id": "Skyrim.esm|0A2C8E"
      },
      "aela": {
        "id": "Skyrim.esm|01A696"
      }
    },
    "setup": {
      "positions": [
        "player",
        "lydia",
        "aela"
      ],
      "dominant": [
        "player"
      ],
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "requires": {
      "nearby": {
        "aela": 2000
      }
    },
    "start": "fire",
    "beats": {
      "fire": {
        "scene": "OStim3PStandingMFF",
        "say": [
          {
            "who": "narrator",
            "text": "The fire cracks. {aela} drops a brace of rabbits beside it."
          },
          {
            "who": "aela",
            "text": "Your housecarl says you once fell off a horse. Twice."
          },
          {
            "who": "lydia",
            "text": "Three times. I was being kind."
          }
        ],
        "next": "laugh"
      },
      "laugh": {
        "scene": "OA3PP_3PStandingKissF1HoldF2Hand",
        "fallback": "OStim3PStandingMFF",
        "say": [
          {
            "who": "player",
            "text": "The horse was cursed. Everyone knows that."
          },
          {
            "who": "aela",
            "text": "Cursed. Of course it was.",
            "emotion": "happy"
          },
          {
            "who": "narrator",
            "text": "{partners} trade a look across the fire."
          }
        ],
        "end": true
      }
    },
    "trigger": [
      "manual",
      "quest"
    ]
  }
}
```

Checker:

```
node tools/check-scripts.js examples/lydia-aela-campfire/OStimVN/scripts/lydia-aela-campfire
1 scripts, 30 texts
OK (0 warning(s))
```

## 5. A branching choice

Three choices, one of which leads to a second choice. All branches meet again at the beat `end`.

- `prompt` sets the question over the buttons. Without it the overlay asks "What do you do?".
- `sets` on a choice changes a flag when it is picked.
- Branches can join: several beats can name the same `next`.
- `test` is the choice that dev tests take (`?test=recipe-branching` in the browser). It does nothing for players.
- Two beats (`ask`, `quiet`) have no `scene`: the scene stays.

`examples/recipe-branching/OStimVN/scripts/recipe-branching/branching.json`:

```json
{
  "recipe-branching": {
    "title": "The letter",
    "pairing": "MF",
    "cast": { "companion": {} },
    "setup": { "positions": ["player", "companion"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "start": "letter",
    "beats": {
      "letter": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "companion", "text": "A courier brought this for you. I didn't read it." },
          { "who": "companion", "text": "Much." }
        ],
        "prompt": "What do you say?",
        "choices": [
          { "text": "Thank {companion}", "next": "thanks", "sets": { "recipe.branch.kind": "+1" } },
          { "text": "Ask what it says", "next": "ask" },
          { "text": "Say nothing", "next": "quiet", "sets": { "recipe.branch.quiet": 1 } }
        ],
        "test": 0
      },
      "thanks": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "player", "text": "Thank you. Truly." },
          { "who": "companion", "text": "It was only a letter.", "emotion": "shy" }
        ],
        "next": "end"
      },
      "ask": {
        "say": [
          { "who": "player", "text": "Much? So what does it say?" },
          { "who": "companion", "text": "That someone in Riften misses you. Should I be worried?" }
        ],
        "prompt": "Your answer:",
        "choices": [
          { "text": "Laugh it off", "next": "end" },
          { "text": "Hug {companion}", "next": "hug", "sets": { "recipe.branch.kind": "+1" } }
        ],
        "test": 1
      },
      "hug": {
        "scene": "OStim2PStandingHugMF",
        "say": [
          { "who": "player", "text": "Not for a moment." }
        ],
        "next": "end"
      },
      "quiet": {
        "say": [
          { "who": "narrator", "text": "You fold the letter away. {companion} lets it go." }
        ],
        "next": "end"
      },
      "end": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "companion", "text": "Come on. The road won't walk itself." }
        ],
        "end": true
      }
    }
  }
}
```

Checker:

```
node tools/check-scripts.js examples/recipe-branching/OStimVN/scripts/recipe-branching
1 scripts, 40 texts
OK (0 warning(s))
```

## 6. Flags across stories

Chapter 1 sets flags; chapter 2 comes in two stories, and the flags decide which one can play. Flags are global:
any story and any Papyrus script reads them by name.

- Chapter 1's choice adds 1 to `recipe.trust`. Its script-level `sets` sets `recipe.ch1` to 1 when the story ends
  (not when the scene ends early).
- `recipe-flags-ch2-warm` requires `recipe.ch1` = 1 and `recipe.trust` >= 1. `recipe-flags-ch2-cool` requires
  `recipe.ch1` = 1 and `recipe.trust` == 0. Exactly one of them can play after chapter 1.
- Both are `"manual"`, so the one that can play shows as a Play button. A quest can also ask `CheckScript` for each
  and start the one that returns `""`.
- Read a flag in Papyrus: `OStimVN.GetFlag("recipe.trust")`. In the console: `OSVCall flag recipe.trust`. Set one
  for a test: `OSVCall flag recipe.ch1 1`.
- In the Studio, flags carry over from one play to the next until you click **Reset**, so you can play chapter 1 and
  then chapter 2.

`examples/recipe-flags/OStimVN/scripts/recipe-flags/chapters.json`:

```json
{
  "recipe-flags-ch1": {
    "title": "Chapter 1: The bridge",
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": { "positions": ["player", "lydia"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "start": "bridge",
    "beats": {
      "bridge": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "lydia", "text": "The bridge is out. We go around, or we wade." }
        ],
        "choices": [
          { "text": "Take her hand and wade", "next": "wade", "sets": { "recipe.trust": "+1" } },
          { "text": "Go around", "next": "around" }
        ]
      },
      "wade": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [ { "who": "lydia", "text": "Cold! Don't let go.", "emotion": "happy" } ],
        "end": true
      },
      "around": {
        "say": [ { "who": "lydia", "text": "The long way, then. Sensible." } ],
        "end": true
      }
    },
    "sets": { "recipe.ch1": 1 }
  },
  "recipe-flags-ch2-warm": {
    "title": "Chapter 2: Dry clothes",
    "pairing": "MF",
    "priority": 10,
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": { "positions": ["player", "lydia"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "requires": { "flags": { "recipe.ch1": 1, "recipe.trust": ">=1" } },
    "start": "fire",
    "beats": {
      "fire": {
        "scene": "OStim2PStandingHugMF",
        "say": [ { "who": "lydia", "text": "You held on the whole way across. I noticed.", "emotion": "shy" } ],
        "end": true
      }
    },
    "sets": { "recipe.ch2": 1 }
  },
  "recipe-flags-ch2-cool": {
    "title": "Chapter 2: Dry clothes",
    "pairing": "MF",
    "cast": { "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": { "positions": ["player", "lydia"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "requires": { "flags": { "recipe.ch1": 1, "recipe.trust": "==0" } },
    "start": "fire",
    "beats": {
      "fire": {
        "scene": "OStim2PStandingApartMF",
        "say": [ { "who": "lydia", "text": "Dry boots. The long way was worth it." } ],
        "end": true
      }
    },
    "sets": { "recipe.ch2": 1 }
  }
}
```

Checker:

```
node tools/check-scripts.js examples/recipe-flags/OStimVN/scripts/recipe-flags
3 scripts, 33 texts
OK (0 warning(s))
```

## 7. A story started from Papyrus or a dialogue

`"trigger": "quest"`: no Play button; a mod starts it. A dialogue topic's end fragment checks the story and starts
it. A quest script hears the story's end and sets a stage.

The story, `examples/recipe-quest-start/OStimVN/scripts/recipe-quest-start/talk.json`:

```json
{
  "recipe-quest-start": {
    "title": "Lydia's question",
    "trigger": "quest",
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
    "requires": { "follower": "lydia", "hour": [18, 4] },
    "start": "ask",
    "beats": {
      "ask": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "lydia", "text": "May I ask you something, my Thane?" },
          { "who": "player", "text": "Always." }
        ],
        "choices": [
          { "text": "Listen", "next": "listen", "sets": { "recipe.quest.listened": 1 } },
          { "text": "Ask her to wait until morning", "next": "later" }
        ]
      },
      "listen": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [ { "who": "lydia", "text": "Do you ever think about stopping? Just for a while?", "emotion": "shy" } ],
        "end": true
      },
      "later": {
        "say": [ { "who": "lydia", "text": "Morning, then." } ],
        "end": true
      }
    }
  }
}
```

The dialogue fragment, `examples/recipe-quest-start/Scripts/Source/TIF_Recipe_LydiaAsk.psc`. Attach it as the end
fragment of a topic Lydia says (condition `GetIsID Lydia == 1`):

```papyrus
;BEGIN FRAGMENT CODE - Do not edit anything between this and the end comment
;NEXT FRAGMENT INDEX 1
Scriptname TIF_Recipe_LydiaAsk Extends TopicInfo Hidden
{End fragment of Lydia's topic "You look like you want to say something." (docs/recipes.md, recipe 7).}

;BEGIN FRAGMENT Fragment_0
Function Fragment_0(ObjectReference akSpeakerRef)
Actor akSpeaker = akSpeakerRef as Actor
;BEGIN CODE
string why = OStimVN.CheckScript("recipe-quest-start", OActorUtil.ToArray(akSpeaker))
if why == ""
	OStimVN.StartScriptWith("recipe-quest-start", akSpeaker)
elseif why == "hour"
	Debug.Notification("Lydia: Not now. Ask me in the evening.")
else
	OStimVN.Log("recipe-quest-start can't play: " + why)
endif
;END CODE
EndFunction
;END FRAGMENT

;END FRAGMENT CODE - Do not edit anything between this and the begin comment
```

The quest script, `examples/recipe-quest-start/Scripts/Source/Recipe_LydiaAskQuest.psc`. Attach it to a quest that
starts with the game. The example also refreshes its registration from a player alias's `OnPlayerLoadGame`.

```papyrus
Scriptname Recipe_LydiaAskQuest extends Quest
{docs/recipes.md, recipe 7: hears the end of "recipe-quest-start" and moves the quest on.
 Stages: 10 the question is ready, 20 the player listened, 30 the player put it off.}

Event OnInit()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
EndEvent

; Call this from a player alias's OnPlayerLoadGame to refresh the registration.
Function OnGameLoad()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
EndFunction

; scriptId: the version that played; finished: 1 = reached its end, 0 = the scene ended first, -1 = never started
Event OnScriptEnd(string eventName, string scriptId, float finished, Form sender)
	if OStimVN.GetScriptStory(scriptId) != "recipe-quest-start" || finished < 1.0
		return
	endif
	if OStimVN.GetFlag("recipe.quest.listened") == 1
		SetStage(20)
	else
		SetStage(30)
	endif
EndEvent
```

- `CheckScript` returns `""` or a reason key: `"hour"` here outside 18:00–04:00, `"not-follower"`, `"cast"`, ...
  (`ostimvn-core/docs/api.md` section 4).
- `StartScriptWith` adds the player, picks the version that fits, builds the OStim scene from `setup` and starts it.
- `OSV_ScriptEnd` carries the version id. `GetScriptStory` turns it into the story id.
- Compile both against `OStimVN.psc` (OStim VN), OStim's sources (`OActorUtil`) and SKSE's. They use
  `RegisterForModEvent` (SKSE), so compile with houseCARL `compile_script`, `auto_imports=true` and
  `import_dirs` = `ostimvn-core/dll/papyrus;ostimvn-core/dll/papyrus/stubs` (or `auto_imports=false` with SKSE's `Scripts/Source` folder added to
  `import_dirs`). `auto_imports=false` without SKSE's sources is only for `OStimVN.psc` itself (`ostimvn-core/docs/api.md`
  section 4).
- Before you ship or commit the `.pex` files: `node ostimvn-core/tools/pex-scrub.js <file.pex>` (in place; it replaces the
  user name and computer name that the compiler writes into the file).
- Without a plugin, test it from the console: `OSVCall check recipe-quest-start`, `OSVCall start recipe-quest-start`.

Other ways to start a story from Papyrus (`ostimvn-core/docs/api.md` section 4): `StartScript(id, actors)`,
`StartScriptNearby(id)` (finds the cast by id), and `Start(builderId, id)` with your own `OThreadBuilder` (no version
choice: name the version that fits).

To match the end of a particular run, register the companion events before saving the game.
Keep the run ID in a quest variable so it can be compared after loading.

```papyrus
String activeRun = ""

Event OnInit()
    RegisterForModEvent("OSV_ScriptRunStart", "OnRunStart")
    RegisterForModEvent("OSV_ScriptRunEnd", "OnRunEnd")
EndEvent

Event OnRunStart(String eventName, String payload, Float status, Form sender)
    String version = OStimVN.GetRunResultInfo(payload, "script")
    If OStimVN.GetScriptStory(version) == "recipe-quest-start"
        activeRun = OStimVN.GetRunResultInfo(payload, "run")
    EndIf
EndEvent

Event OnRunEnd(String eventName, String payload, Float status, Form sender)
    If activeRun != "" && activeRun == OStimVN.GetRunResultInfo(payload, "run")
        activeRun = ""
        ; Clear this run's temporary state, including when status is -2 after loading.
    EndIf
EndEvent
```

Checker:

```
node tools/check-scripts.js examples/recipe-quest-start/OStimVN/scripts/recipe-quest-start
1 scripts, 30 texts
OK (0 warning(s))
```

## 8. A translation

A mod is written in one main language, picked when the mod is made: `pack.json` `"language"` (English when it has
none). Every text (title, line, choice, prompt) is written in it. Translating is a later, optional step: a text
becomes a map with the main language and its translations. A text without the player's language shows the main
language, so a half-done translation still plays. Placeholders stay the same in every language.

`examples/recipe-translation/OStimVN/scripts/recipe-translation/pack.json` says `"language": "en"`, and
`translated.json` has the German next to each English text:

```json
{
  "recipe-translation": {
    "title": { "en": "A warm hand", "de": "Eine warme Hand" },
    "pairing": "MF",
    "cast": { "companion": {} },
    "setup": { "positions": ["player", "companion"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "start": "cold",
    "beats": {
      "cold": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "companion", "text": { "en": "Your hands are cold, {player}.", "de": "Deine Hände sind kalt, {player}." } },
          { "who": "player", "text": { "en": "Then warm them.", "de": "Dann wärm sie." } }
        ],
        "prompt": { "en": "What do you do?", "de": "Was tust du?" },
        "choices": [
          { "text": { "en": "Hold out your hands", "de": "Halte deine Hände hin" }, "next": "hands" },
          { "text": { "en": "Laugh", "de": "Lachen" }, "next": "laugh" }
        ]
      },
      "hands": {
        "scene": "OStim2PStandingHandHoldingLowMF",
        "say": [
          { "who": "companion", "text": { "en": "Better?", "de": "Besser?" }, "emotion": "happy" }
        ],
        "end": true
      },
      "laugh": {
        "say": [
          { "who": "companion", "text": { "en": "Suit yourself.", "de": "Wie du willst." } }
        ],
        "end": true
      }
    }
  }
}
```

A missing translation is no problem for the checker (a text without the main language is an error). It counts each
language's texts. The total includes the 23 English trigger lines of `ostimvn-core/overlay/data/lines.js`, so `de 8/31` means all 8
German texts of this pack are there:

Checker:

```
node tools/check-scripts.js examples/recipe-translation/OStimVN/scripts/recipe-translation
1 scripts, 31 texts; translated: de 8/31
OK (0 warning(s))
```

**Translate** covers story text. Quest titles, journal entries, objectives, dialogue topics and replies use one
language in the exported plugin. To translate those, use a Skyrim plugin localization tool after your final export.

Write in the main language in **Stories**, then open **Mod menu > Translate…** and pick a language. **To do**
includes missing translations and translations marked **English changed** (or the name of your main language).
The row shows the previous and current source text when both are available. Update the translation or click
**Still correct** to count it as done. **Export for an AI** gives you the story text and a translation prompt.
**Import from an AI** brings the translation back. In **Play**, use **Preview language** to try it. To write a mod
in German, pick German when you create it or in **Mod settings**.

On the command line, the same text (`docs/script-text.md`):

```
node tools/script-text.js export examples/recipe-translation/OStimVN/scripts/recipe-translation --lang fr --out fr.txt
```

Fill in the French texts in `fr.txt` (each shows its English source as a `# en:` comment), then:

```
node tools/script-text.js import examples/recipe-translation/OStimVN/scripts/recipe-translation fr.txt --dry
node tools/script-text.js import examples/recipe-translation/OStimVN/scripts/recipe-translation fr.txt
```

`--dry` reports what would change without writing. An AI assistant uses the MCP tools `list_translations` and
`set_translations` (`docs/mcp.md`). How the overlay picks the language: `ostimvn-core/spec/schema.md`, "Languages".

## 9. A portrait pack

A portrait pack gives characters pictures beside the text box. Ingrid's (`examples/custom-follower`) has one
character with a default image. Each image file name is an emotion (`happy.png` shows for lines with
`"emotion": "happy"`).

```
examples/custom-follower/
  OStimVN/portraits/custom-follower/
    pack.json
    ingrid/default.png
```

`examples/custom-follower/OStimVN/portraits/custom-follower/pack.json`:

```json
{
  "name": "Ingrid",
  "author": "OStim VN examples",
  "version": "1.0.0",
  "description": "Ingrid's portraits: one character with a default image, keyed to her character id. Add happy.png and shy.png next to it (cut-outs looking left).",
  "facing": "left",
  "scale": 1.0,
  "characters": {
    "OSVEx_Ingrid.esp|000801": { "folder": "ingrid", "name": "Ingrid" }
  }
}
```

- The keys of `characters` are character ids (`docs/reference.md` section 8). `folder` is relative to the pack.
  Ingrid's id is in the mod's own plugin; a pack for a vanilla character uses its id the same way
  (`"Skyrim.esm|0A2C8E"` is Lydia).
- Images: PNG or WebP cut-outs with a transparent background, head to hips, looking to the viewer's left (else
  `"facing": "right"`), about 1024 wide and 1024–1536 tall. `ingrid/default.png` here is the built-in placeholder.
- The checker does not read portrait packs. Compare `pack.json` with `ostimvn-core/spec/pack.schema.json`.
- In game, the Characters page (Settings → "Characters and emotions") lists the pack and lets the player pick it.
- Everything about portrait packs: `ostimvn-core/docs/packs.md`.

## 10. A flame atronach

`examples/ember-flame-atronach` (**Requires OCreatures**, which gives the flame atronach race the actor type
`atronachflame`). Made entirely in the Studio: two Cast a spell starts, **Warm your hands** on Ember (the summoned
flame atronach; a menu: warm hands or watching the sparks) and **Greet an atronach** on any flame atronach (an actor
of a kind: the race, not Ember, not a follower). Its README has the details.

- **The scenes.** The creature beats use OCreatures' idle `OCrAtronachFlameIdleMX`: slot 1 a man, slot 2 the
  atronach. The lines do the rest.
- **The creature's sex can vary with the load order.** The atronach's pairing slot leaves sex at Any. The idle's
  person slot is male, so for a woman the start's second story, `fire-alone` (the player alone, with an `"M"` version),
  plays instead.
- **A named creature.** `ember-warm` names the summon's base record, `Skyrim.esm|0204C0`, so it plays only with the
  atronach of the Conjure Flame Atronach spell.

`examples/ember-flame-atronach/OStimVN/scripts/osvex-ember/atronachs.json`, the first story (shortened: the other beats are like these):

```json
{
  "fire-meet": {
    "title": "A fire on the road",
    "pairing": [
      {
        "sex": "M"
      },
      {
        "type": "atronachflame",
        "sex": "M"
      }
    ],
    "cast": {
      "atronach": {}
    },
    "setup": {
      "furniture": false,
      "undress": false,
      "auto": false,
      "postDialogue": false
    },
    "start": "hello",
    "beats": {
      "hello": {
        "scene": "OCrAtronachFlameIdleMX",
        "say": [
          {
            "who": "narrator",
            "text": "Heat on your face, then a crackle like a campfire. A flame atronach has stopped to look at you."
          },
          {
            "who": "player",
            "text": "Easy. I'm not here to fight.",
            "emotion": "surprised"
          },
          {
            "who": "narrator",
            "text": "{atronach} turns slowly in the air and waits, as if you should know what comes next."
          }
        ],
        "prompt": "What do you do?",
        "choices": [
          {
            "text": "Hold out your hands to the heat",
            "next": "hands"
          },
          {
            "text": "Offer a fire salt",
            "next": "salt",
            "sets": {
              "ember.salt": 1
            }
          },
          {
            "text": "Ask where it came from",
            "next": "ask"
          }
        ]
      }
    }
  }
}
```

Test in game: select a flame atronach in the console, then `OSVCall check fire-meet` and `OSVCall start fire-meet`,
or cast the example's Greet an atronach at it.

Checker:

```
node tools/check-scripts.js examples/ember-flame-atronach/OStimVN/scripts/osvex-ember
6 scripts, 86 texts
OK (1 warning(s))
```

The warning is the objective without a map marker (a summoned atronach has no fixed place). No base OStim scene has
a flame atronach, so the checker doesn't ask for a base fallback (`docs/errors.md`), and a story without a
named character is a story for any flame atronach.

## 11. A story on a bench, standing when there is none

From the Jenassa showcase (`examples/jenassa-showcase`, chapter 2, "By the Hearth"). The main script wants a bench
(`"required": true`). When no bench is near, `StartScript` (and `OSVCall start`) skips it and plays the next version
that fits: the same lines, standing (`FurnishedVersion` in `OStimVN.psc`, built on `PickVersionExcept`).

- Two members of a story can't have the same pairing (checker error). The standing version is `"F*"`, so it is a
  different pairing that still takes the player and Jenassa; it comes after the `"FF"` bench version, so the bench
  version wins when a bench is near.
- The standing version sets its own `setup` with `"furniture": false`. Without it, it would inherit the bench.
- A bench scene from an animation pack gets the base bench scene as `fallback`. The `"F*"` standing version has
  no authored fallbacks. Without Open Animations RE, OStim picks the opening scene and those beats keep it.
- `requires.flags` gates the chapter on chapter 1's flags; `requires.follower` needs Jenassa hired.

`examples/jenassa-showcase/OStimVN/scripts/jenassa-showcase/2-by-the-hearth.json` (lines shortened):

```json
{
  "jenassa-showcase-hearth": {
    "title": "Jenassa: By the Hearth",
    "trigger": ["manual", "quest"],
    "priority": 10,
    "pairing": "FF",
    "cast": { "jenassa": { "id": "Skyrim.esm|0B9982" } },
    "setup": { "positions": ["player", "jenassa"], "undress": false, "auto": false, "postDialogue": false,
               "furniture": { "type": "bench", "radius": 1500, "required": true } },
    "requires": { "follower": "jenassa", "flags": { "jenassa.ch1": 1, "jenassa.trust": ">=2" } },
    "start": "sit",
    "beats": {
      "sit":  { "scene": "OStimBench2PBothSittingFF", "say": [ "..." ], "next": "talk" },
      "talk": { "scene": "OARE_BenchBothSittingFaceEachother", "fallback": "OStimBench2PBothSittingFF", "say": [ "..." ], "choices": [ "..." ] }
    }
  },
  "jenassa-showcase-hearth-standing": {
    "versionOf": "jenassa-showcase-hearth",
    "pairing": "F*",
    "setup": { "positions": ["player", "jenassa"], "furniture": false, "undress": false, "auto": false, "postDialogue": false },
    "start": "sit",
    "beats": {
      "sit":  { "scene": "OARE_Standing", "say": [ "..." ], "next": "talk" },
      "talk": { "scene": "OARE_StandingTwoHandsHolding", "say": [ "..." ], "choices": [ "..." ] }
    }
  }
}
```

Test in game: `OSVCall check jenassa-showcase-hearth` near a bench and away from one; `OSVCall playing` shows which
version runs. In the Studio MCP, `would_play` with `"fail": ["furniture|bench"]` shows the switch on the
"A mod starts it" route.

Checker:

```
node tools/check-scripts.js examples/jenassa-showcase/OStimVN/scripts/jenassa-showcase
warn  script 'jenassa-showcase-hearth-standing' beat 'sit': scene 'OARE_Standing' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
warn  script 'jenassa-showcase-hearth-standing' beat 'talk': scene 'OARE_StandingTwoHandsHolding' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
warn  script 'jenassa-showcase-hearth-standing' beat 'close': scene 'OARE_StandingEmbraceKiss' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
warn  script 'jenassa-showcase-hearth-standing' beat 'embers': scene 'OARE_StandingHolding' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
4 scripts, 126 texts
OK (4 warning(s))
```

## 12. Watch from a seat, then swap places

From OStim VN's own dev tests (`ostimvn-core/tests/packs/ostimvn-dev`, `osvdev-watch-seat.json` and
`osvdev-watch-swap.json`). The fields: `docs/reference.md` section 10, "Watch from a seat, and swap places".

**The seat.** A watch story with `setup.seat`: the player sits in a chair (a bench when no chair is free) near Farkas
and Lydia, in a one-actor scene for their sex. The camera starts on the actors (`focus` `main` is the default); a beat
with `"focus": "seat"` turns it to the player, and a later `"focus": "main"` turns it back. A beat `seat` moves the
seat: `{"speed": 1}`, or `{"climax": "now"}` for the player's climax while the actors go on. With no free seat the
player stands and the story plays as a plain watch (`"required": false`).

**The swap.** The end beat `swap` has `"then": {"story": "osvdev-watch-swap-to", "swap": "farkas"}`: Farkas gets up
and takes the chair, and the player takes his place. `osvdev-watch-swap-to` is a player story with the same cast,
`setup.seat.who` `farkas` (his seat scene by his sex) and pairing `MF`: Lydia plus the player in Farkas's slot. A male
player fits that slot, so OStim keeps the scene (same node). The FF story `osvdev-watch-swap-ff` shows the other case:
a male player in Aela's place needs an MF next story, so the scene is rebuilt in its opening scene.

In the Studio: Story settings → Seat (Who sits, furniture, the M and F opening scenes, clothes, "Only start if a seat
is free"); each scene step's Seat row (scene, speed, Climax now, clothes, Camera shows); the end beat's destination
"Swap places · farkas takes the seat · Create another story…". MCP: `new_story {"swap_to": {"from":
"osvdev-watch-swap", "role": "farkas", "beat": "swap"}}` makes the next story and links the beat.

`osvdev-watch-swap.json` (lines shortened):

```json
{
  "osvdev-watch-swap": {
    "watch": true, "pairing": "MF",
    "cast": { "farkas": { "id": "Skyrim.esm|01A692" }, "lydia": { "id": "Skyrim.esm|0A2C8E" } },
    "setup": { "positions": ["farkas", "lydia"], "undress": false,
               "seat": { "who": "player", "furniture": "chair", "radius": 1500, "required": false,
                         "scene": { "M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF" } } },
    "start": "door",
    "beats": {
      "door": { "scene": "OStim2PStandingHugMF", "say": [ "..." ], "choices": [ "...", "..." ] },
      "swap": { "say": [ "..." ], "end": true, "then": { "story": "osvdev-watch-swap-to", "swap": "farkas" } }
    }
  },
  "osvdev-watch-swap-to": {
    "trigger": "test", "pairing": "MF",
    "cast": { "player": { "id": "player" }, "lydia": { "id": "Skyrim.esm|0A2C8E" }, "farkas": { "id": "Skyrim.esm|01A692" } },
    "setup": { "positions": ["player", "lydia"], "furniture": false,
               "seat": { "who": "farkas", "furniture": "chair", "scene": { "M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF" } } },
    "start": "hello",
    "beats": {
      "hello": { "scene": "OStim2PStandingHugMF", "say": [ "..." ], "next": "seat" },
      "seat":  { "seat": { "speed": 1 }, "say": [ "..." ], "next": "bye" },
      "bye":   { "scene": "OStim2PStandingApartMF", "say": [ "..." ], "end": true }
    }
  }
}
```

Test in game: `OSVCall watch osvdev-watch-seat` and `OSVCall watch osvdev-watch-swap` near a chair (Breezehome);
`OSVCall focus main|seat` is the player's camera switch. In the Studio's Play mode, "a free chair or bench is near"
under Game state turns the seat off.

Checker (the pack needs `"api": 5`; the swap warnings are on purpose: these tests are for a male player, and
`nofit` tests a refusal):

```
node tools/check-scripts.js <a folder with pack.json, osvdev-watch-seat.json, osvdev-watch-swap.json>
warn  script 'osvdev-watch-seat-join' beat 'hello': scene 'Billyy3pffmstand-1' is from an animation pack, not base OStim: add a "fallback" base scene so this beat can change scenes without the pack
warn  script 'osvdev-watch-swap' beat 'swap' then: swap: no version of 'osvdev-watch-swap-to' is for a female player in farkas's place (Woman + Woman): for them the swap is refused and the beat stays. Add a version for that pairing
warn  script 'osvdev-watch-swap' beat 'nofit' then: swap: no version of 'osvdev-watch-swap-nofit' is for a male player in farkas's place (Woman + Man): for them the swap is refused and the beat stays. Add a version for that pairing
warn  script 'osvdev-watch-swap-ff' beat 'swap' then: swap: no version of 'osvdev-watch-swap-ff-to' is for a female player in aela's place (Woman + Woman): for them the swap is refused and the beat stays. Add a version for that pairing
warn  pack 'ostimvn-dev': Scene assets: Billyy3pffmstand-1 uses a male body animation. Use a compatible male body setup or choose another scene. Declare it in pack.json requires.
7 scripts, 75 texts; translated: ru 23/75
OK (5 warning(s))
```

## She remembers

A quest can record the player's previous visits with a flag. Here, the first two visits skip Lydia's remembered
line and take the first-meeting route. Once the flag reaches 2, the same story can show a personal greeting
and offer a different response.

```json
{
  "mymod-she-remembers": {
    "title": "She remembers",
    "trigger": "quest",
    "pairing": "MF",
    "start": "greet",
    "sets": { "mymod.visits": "+1" },
    "beats": {
      "greet": {
        "scene": "OStim2PStandingApartMF",
        "say": [
          { "who": "partner", "text": "Come in." },
          { "who": "partner", "text": "You made it back. I saved you a seat.", "requires": { "flags": { "mymod.visits": ">=2" } } }
        ],
        "next": [
          { "requires": { "flags": { "mymod.visits": ">=2" } }, "beat": "remember" },
          { "beat": "meet" }
        ]
      },
      "remember": {
        "say": [{ "who": "partner", "text": "How was the road this time?" }],
        "choices": [
          { "text": "Tell her about the pass", "next": "tale", "requires": { "flags": { "mymod.crossed-pass": 1 } } },
          { "text": "Thank her for the seat", "next": "meet" }
        ]
      },
      "tale": { "say": [{ "who": "player", "text": "There was snow all the way to the valley." }], "end": true },
      "meet": { "say": [{ "who": "player", "text": "Thank you. It's good to get out of the wind." }], "end": true }
    }
  }
}
```

The story increments `mymod.visits` when it reaches an end. Set `mymod.crossed-pass` through a quest or an earlier
story choice. Try the routes with `would_play` using `"walk": true` and different initial `flags`.
