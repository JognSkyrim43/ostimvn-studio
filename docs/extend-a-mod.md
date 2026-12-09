# Extend a mod

Add OStim VN stories to another mod's quests and characters without changing that mod. You share your part as its
own small mod. It needs the original mod installed and contains none of its files.

Example: `examples/amorous-adventures-extension`, a story for Aela that starts after Amorous Adventures' romance.

## How it works

Your mod is:

- a light plugin (ESL-flagged `.esp`) that has the other mod's plugin as a **master**;
- an OStim VN pack (`OStimVN/scripts/<pack id>/`) with your stories and `quests.json`.

The plugin points at the other mod's forms by id (`"SexLab-AmorousAdventures.esp|0376E9"`). It doesn't copy or
change any of their records: no overrides of their quests (QUST), topics (DIAL) or lines (INFO). Your lines are new
topics of your own quest, with conditions that read their mod's state. So nothing of theirs is replaced, and a later
update of their mod doesn't break yours unless it removes or renumbers the forms you use.

## In the Studio

Quests mode, left side, **Another mod**: **+ Extend a mod** lists the plugins of your enabled mods. Pick one, then
**Browse** it:

| Tab | What you see | What you can do |
|---|---|---|
| Quests | each quest, its stages and journal text; a stage that plays the mod's own sex scene says so | **Start my quest at this stage** (`startsAfter`), **Line shows from this stage** (`when.quests`), **Hand "original" over to this stage** (`endings`, below) |
| People | the characters it adds | **Add as an actor** |
| Globals | each global and its value | **Line shows only if at least** (`when.globals`), **After the story, set it to** / **days passed + value** (`onEnd.globals`) |
| Factions | each faction | **Line shows only if the actor is in it** (`when.factions >=0`), **not if in it** (`<0`) |
| Dialogue | its topics, who they're said to and from which stage | **New line for <name>**: their character as your actor, a new Talk to start with the same stage condition |

The start cards and the quest header show these hooks as rows you can edit; the form names come from the plugin.
**Export as mod** writes the plugin with that mod as a master, and a README that says to install it first and to
put your plugin below it.

The same fields work in `quests.json` by hand (`quests.md`, "quests.json"):

```json
"extends": { "plugin": "SexLab-AmorousAdventures.esp", "name": "Amorous Adventures" },
"quests": { "afterhunt": {
  "startsAfter": { "SexLab-AmorousAdventures.esp|0376E9": ">=50" },
  "starts": [{ "npc": "aela", "when": { "factions": { "SexLab-AmorousAdventures.esp|011AEC": ">=1" } },
               "onEnd": { "globals": { "SexLab-AmorousAdventures.esp|504853": "days+5" } } }] } }
```

- `startsAfter`: OStimVN.dll starts your quest when theirs reaches the stage, and checks again on every load (so a
  save already past that stage starts it too). Such a quest doesn't start with the game and has no SEQ entry.
- `when.globals` / `when.factions` / `when.quests`: plain conditions on your line, read by the game.
- `onEnd.globals`: only when you ask for it. `5` sets, `"+1"` adds, `"days+5"` is days passed + 5 (the way many
  mods write a cooldown).

## Their scene or yours

Where the other mod plays its own sex scene, let the player choose between both instead of replacing either:
**Play the original scene (<their mod>)** and **Play the new scene (OStim VN)**. This is a suggestion, never
required.

- **Finding their scenes.** The Studio reads the stage's script fragment (the quest's VMAD) and follows its calls
  through the mod's loose `.pex` scripts (`GET /api/studio/script`, `js/pex-read.js`). A stage whose calls reach
  OStim (`OThread.QuickStart`, `OThreadBuilder.Start`, `OThread.PlaySequence`...), SexLab (`StartSex`...) or OStim VN
  gets a note in **Browse → Quests**: what it calls, and a sequence tag it passes when there is one. Scripts packed
  in a BSA are not read; a scene started some other way (a scene record, a dialogue fragment) isn't found.
- **The choice.** In your story, the choice "Play the original scene (<their mod>)" leads to an end beat with the id
  `original`; "Play the new scene (OStim VN)" leads on to your scene.
- **The hand-over.** The start's `endings` add end effects for the end beat the story reached. `original` sets
  their quest to the stage that plays their scene. OStimVN.dll sets another mod's quest stage (`onEnd.quests` or an
  ending, with a form id) only once the player and the actor are out of OStim (up to 15 s), so the scene their stage
  starts can begin. **Hand "original" over to this stage** in Browse writes it:

```json
"onEnd": { "stage": 20, "globals": { "SexLab-AmorousAdventures.esp|504853": "days+5" } },
"endings": { "original": { "quests": { "SexLab-AmorousAdventures.esp|504852": 50 } } }
```

Pick a stage that can run again. A romance's one-time stage (the stage that makes the character a lover and moves
the quest on) also re-runs everything else in its fragment; a repeatable "love scene" stage is the safe hand-over.
Read the fragment first (houseCARL's decompile, or the mod's `Source/Scripts`).

## What needs overrides (and isn't done)

These change the other mod's own records, so the Studio doesn't make them:

- adding a line inside one of **their** topics, or changing their lines' conditions or text;
- changing their quest's stages, journal text, objectives or scripts;
- changing what their stage fragment does (setting a stage of **their** quest is possible with `onEnd.quests` or
  `endings`, but it runs their fragment as it is, which may do things you don't expect; check what it does first);
- removing or hiding their lines.

If you make such an override yourself (xEdit, the Creation Kit), the last plugin that loads wins for each record: your
override and theirs (or another patch's) fight, an update of their mod can be undone by your stale copy, and two
extensions that override the same record can't both work. Keep to new records where you can.

## When their mod has its own scene there

If the mod you extend already plays its own sex scene at the point where your story starts, both can be on offer. A
good start lets the player pick and says plainly whose scene each option plays, with the real mod names:

- "Play the original scene (Amorous Adventures)"
- "Play the new scene (OStim VN)"

That works for a start's line, a menu of stories, or a choice in your story. It is a recommendation, not a rule.

## Before you share it

- Read the other mod's permissions on its Nexus page. A mod that only lists theirs as a master and ships none of
  their files is usually fine, but the author's terms decide. Link their page as a requirement.
- Test with their current version: a form id that moved shows as a missing form (houseCARL's check finds it).
- Name your plugin so it is clear what it extends.

## Amorous Adventures notes

`SexLab-AmorousAdventures.esp` (Amorous Adventures for OStim, Nexus 48912, and its Patch and Fixes, 69248). It's a
regular plugin with Skyrim.esm, Update.esm and Dawnguard.esm as masters. One quest per character (Aela: "Hunting The
Huntress", `0376E9`; stage 50 is the romance done, stage 300 declined). When a romance ends it adds the character to
`AmorAdvLoverFaction` (`011AEC`) at rank 1. Each lover has a "hunger" timer global (Aela: `504853`) that its lines
compare with the days passed; it sets it to days passed + 5 after a love scene.

Aela's scenes (Amorous Adventures with its Patch and Fixes, and "AA OStim Sequences" 1.1.0, which replaces
`AmorousAdvAelaQstUtil` to play sequences):

| Quest, stage | Fragment | What plays |
|---|---|---|
| Hunting The Huntress (`0376E9`), 30 | `Fragment_9` → `AnimateAmorousAdvLoveScene1` | the Gallows Rock scene: sequence tag `amor_aela_gallows_rock_regular` (`Amor_FM_Aela_Gallows_Rock_Regular`), else a doggystyle scene; base AA: `OThread.QuickStart` |
| Hunting The Huntress, 50 | `Fragment_4` → `AnimateAmorousAdvLoveScene2`, then the lover faction and stage 200 (quest stops) | the Ysgramor's Tomb scene: `amor_aela_ysgramors_tomb_regular` (`Amor_FM_Aela_Ysgramors_Tomb_Regular`), else a regular scene |
| LOVERS: Dialogue Aela (`504852`), 50 | `Fragment_3` → `AnimateMyLover(4)`, the hunger timer + 5 days, then stage 10 | her repeatable love scene (`OThread.QuickStart`), the one her "hungry" lines lead to |

The sequences need Billyy's animations; without them OStim logs "id BillyySquat-1 of scene 0 in sequence ... doesn't
exist" and AA falls back to a scene by theme. Stage 50 of the romance plays once and moves the quest on, so the
example hands "original" over to the lover quest's stage 50.

