# Jenassa: a showcase

A short story in two chapters with Jenassa, the Dunmer sellsword in the Drunken Huntsman (Whiterun), for a female
Dragonborn. It is the story to record when you show OStim VN off: choices that matter and meet again, emotions on
almost every line, flags that decide which chapter 2 you get, a bench chapter that falls back to standing, and a quest
with journal entries that starts the story from Jenassa's dialogue.

`docs/showcase.md` has the full feature list and the shot list for a recording.

## The story

| Story id | Title | When it can play |
|---|---|---|
| `jenassa-showcase` | Jenassa: Coin and Company | any time (Play button, the quest, or the console) |
| `jenassa-showcase-hearth` | Jenassa: By the Hearth | after chapter 1, `jenassa.trust` ≥ 2, Jenassa hired. On a bench; standing when no bench is near |
| `jenassa-showcase-business` | Jenassa: Strictly Business | after chapter 1, `jenassa.trust` ≤ 1, Jenassa hired |

Chapter 1 (FF, standing):

```
hire --(Pay her price)------------> paid ----\
     --(Haggle)-------------------> haggle ---> table --(trouble)---> flirt  ---\
     --(Ask why she sells her sword)> past ---/       --(the best)--> honest ---> night --(Kiss her)------> kiss -> clause --\
                                                      --(cheapest)--> cheap  ---/       --(Take her hand)-> hand ------------> dawn (end)
                                                                                         --(Say good night)> goodnight ------/
```

Flags (saved with the game, `docs/reference.md` section 13):

| Flag | Set by | Read by |
|---|---|---|
| `jenassa.deal` | the first choice: 1 paid, 2 haggled, 3 asked | yours to use (Papyrus `GetFlag`) |
| `jenassa.trust` | haggle +1, ask +1, "trouble" +1, "the best" +1, "cheapest" −1, the kiss +1; chapter 2 choices +1 | chapter 2's `requires.flags`; the quest's last stage |
| `jenassa.kissed` | "Kiss her" | the quest (a notification at the end) |
| `jenassa.ch1` | chapter 1 reaches its end | chapter 2's `requires.flags` |
| `jenassa.ch2` | chapter 2: 1 hearth, 2 business | yours to use |

"Strictly Business" can raise trust to 2 ("Then I'll earn it"), which opens "By the Hearth" next time.

## Install

Copy this folder into MO2 as a mod (or zip it and install the zip). Needs OStim VN, OStim Standalone and, for the
scenes, Open Animations RE for OStim Standalone. Without Open Animations RE, chapter 1 and the bench chapter play base
OStim stand-ins (the overlay says so); the standing version of chapter 2 is then off.

```
OStimVN/scripts/jenassa-showcase/   the story pack (pack.json and three pack files)
Scripts/*.pex, Scripts/Source/*.psc the quest and dialogue scripts
OSVEx_JenassaShowcase.esp           the quest and its two topics (ESL-flagged, master: Skyrim.esm)
SEQ/OSVEx_JenassaShowcase.seq       starts the Start Game Enabled quest
```

### Portraits

The story has a portrait pack for Jenassa and a wood elf main character, made on your PC and not part of the repo,
the Studio or a release. Without it the overlay shows the placeholder portraits. The recipes are in
`tools/portraits/recipes/jenassa-showcase/` (`jenassa`, `player`, and the pack's `pack.json`); each character
needs an in-game screenshot as `ref-ingame.png` next to its `character.json`, and an image API key
(`docs/portraits.md`). Make the pack in your MO2 mod, never in the repo (the Studio exe takes in what is in the
example's folder). From `studio/`, for each of `jenassa` and `player`, with `<mod>` your Jenassa mod's folder:

```
node tools/portraits/portraits.js base     --char tools/portraits/recipes/jenassa-showcase/jenassa
node tools/portraits/portraits.js approve  --char tools/portraits/recipes/jenassa-showcase/jenassa --base base-1.png
node tools/portraits/portraits.js emotions --char tools/portraits/recipes/jenassa-showcase/jenassa
node tools/portraits/portraits.js pack     --char tools/portraits/recipes/jenassa-showcase/jenassa --pack "<mod>/OStimVN/portraits/jenassa-showcase"
```

Then copy the recipes' `pack.json` over the one `pack` wrote (it names both characters). The player also gets
`--only thinking,laugh` on a second `emotions` run. Lines for the emotions the repo has no line
for come from your local prompt file (`docs/portraits.md`, step 4).

## Start it

**Console (no plugin needed).** Stand near Jenassa in the Drunken Huntsman:

```
OSVCall check jenassa-showcase      ; "" = it can play, else a reason key (docs/api.md section 4)
OSVCall start jenassa-showcase      ; finds Jenassa by id within 2000 units and starts the story
OSVCall flag jenassa.trust          ; read a flag; OSVCall flag jenassa.trust 2 sets one
OSVCall check jenassa-showcase-hearth
OSVCall start jenassa-showcase-hearth
OSVCall playing                     ; which version plays (the bench one or the standing one)
```

Chapter 2 needs Jenassa as a follower: hire her (500 septims in her own dialogue). Otherwise `check` says
`not-follower`.

**From her dialogue (with the plugin).** A quest, "Coin and Company":

| Stage | Journal | What to do |
|---|---|---|
| 10 | A Dunmer sellsword named Jenassa drinks alone in the Drunken Huntsman in Whiterun. She might be worth a word. | Talk to Jenassa: **"You look like you've seen a few fights."** She answers and asks you to come back after dark |
| 20 | Jenassa offered to talk terms over a drink, after dark. | Between 18:00 and 04:00, talk to her: **"About those terms."** The story starts |
| 30 | I spent the evening with Jenassa. | Play the story to its end |
| 40 (done) | Jenassa's price turned out to be more than coin. | Reached when the story ends with `jenassa.trust` ≥ 2 |
| 45 (done) | Jenassa took the job and kept it strictly business. For now. | Reached when it ends with less |

If the scene ends before the story does, the quest stays at 30 and "About those terms." is offered again. Both topics
show only to a female player (`GetPCIsSex Female`).

## What to click for the showcase

1. Start chapter 1. Read with a click on the text; **‹** goes back a line, and back into the previous beat (the scene
   goes back too).
2. First choice: **Ask why she sells her sword** (sad, then shy portraits; trust +1).
3. **You're the best. I asked around.** The scene moves to holding hands.
4. **Kiss her**: two scene changes (kiss, embrace), then the ending. Trust is now 3.
5. Hire her, find a bench (an inn table bench) and start "By the Hearth": four bench scenes. Then start it again away
   from any bench: the same chapter plays standing.
6. Load a save from before chapter 1, pick **You were the cheapest.** and **Say good night**: chapter 2 is now
   "Strictly Business" instead.

## The plugin

Built with houseCARL (`create`, then `compact_plugin` for the ESL flag, then `write_seq`). Enable the plugin with the
rest of this folder; the `.seq` must ship beside it or the quest stays dormant on a new game and Jenassa never offers
its topics. The `.seq` holds the quest's FormID with the plugin's master count in front (`0x02000804`: two masters), so
write it again after adding or removing a master. On an existing save the quest starts when the plugin is first loaded. Records (light plugin, FormIDs in its own range):

| FormID | Editor id | What |
|---|---|---|
| `000804` | `OSVEx_JenassaQuest` | Quest "Coin and Company", Start Game Enabled, priority 50, side quest |
| `000800` | `OSVEx_JenassaMeetTopic` | Topic "You look like you've seen a few fights." |
| `000801` | `OSVEx_JenassaMeetTopic_L1` | Its line |
| `000802` | `OSVEx_JenassaEveningTopic` | Topic "About those terms." |
| `000803` | `OSVEx_JenassaEveningTopic_L1` | Its line |
| `000805` | `OSVEx_JenassaMeetTopicBranch` | Top-level player branch of the first topic |
| `000806` | `OSVEx_JenassaEveningTopicBranch` | Top-level player branch of the second topic |
| `000807` | `OSVEx_JenassaView` | Dialogue view with both branches (for the Creation Kit) |

1. **Quest** `OSVEx_JenassaQuest`: stages and log entries as in the table above; 40 and 45 complete the quest.
   Objectives 10 "Talk to Jenassa" and 20 "Meet Jenassa after dark" (shown and completed by the scripts).
   - Script `OSVEx_JenassaQuest`, property `Jenassa` = `HirelingJenassaREF` (Skyrim.esm `0E1BA9`).
   - Reference alias `Player` (forced: the player, `000014`), script `OSVEx_JenassaPlayerAlias`.
   - Reference alias `Jenassa` (id 1, forced: `HirelingJenassaREF`, Skyrim.esm `0E1BA9`): both objectives target it,
     so the compass and map mark her.
2. **Topic** "You look like you've seen a few fights." Conditions: `GetIsID HirelingJenassa == 1` (Skyrim.esm
   `0B9982`), `GetPCIsSex Female == 1`, `GetStage OSVEx_JenassaQuest == 10`. Response: "A few. I won most of them.
   Buy me a drink after dark and I'll tell you about the rest." Goodbye. End fragment `TIF_OSVEx_JenassaMeet`
   (stage 20, objective 10 done, objective 20 shown).
3. **Topic** "About those terms." Conditions: `GetIsID HirelingJenassa == 1`, `GetPCIsSex Female == 1`,
   `GetStage >= 20`, `GetStage < 40`, `GetCurrentTime >= 18` OR `GetCurrentTime < 4`. Response: "Took you long enough.
   Sit. Or don't, I'm not your mother." Goodbye. End fragment `TIF_OSVEx_JenassaEvening` (`StartEvening`:
   `CheckScript`, then `StartScriptWith`, stage 30).

The lines are unvoiced. Jenassa's line shows as a subtitle (with dialogue subtitles on) and stays on screen for a time
set by its length when Fuz Ro D'oh is installed; without it, an unvoiced line can flash by. No `.fuz` files ship.

Rebuild the scripts with houseCARL `compile_script`, `import_dirs` = `ostimvn-core/dll/papyrus;ostimvn-core/dll/papyrus/stubs` (SKSE's sources
come from the load order), then `node ostimvn-core/tools/pex-scrub.js` on each `.pex`.

**Tested in game** (female player): the quest starts from the `.seq` with its marker on Jenassa, "You look like you've
seen a few fights." moves it to "Meet Jenassa after dark", "About those terms." at 20:00 starts chapter 1, and the
story plays to the end and completes the quest at stage 40. **Not tested yet:** the stage 45 ending, and that the
topics stay hidden from a male player and outside 18:00-04:00. houseCARL's checks pass (no dangling references,
dialogue wiring and CK subrecords OK).

## Rebuilt in the Studio?

Not without losing something, so this example keeps its hand-made plugin. The Studio has the talk starts, the hours,
the female-player condition (a pairing), the stage gates, the journal and the objectives with markers. What it can't do
yet:

- **An end that depends on a flag.** The quest ends at stage 40 when `jenassa.trust` >= 2 and at 45 otherwise. A
  Studio start has one "after the story"; two ends would need a condition on the end, or two starts with the same
  line.
- **A stage set when the story starts.** The quest goes to 30 when chapter 1 starts (and stays there if the scene ends
  early). A Studio start changes the quest only when the story reaches its end.
- **Its notices per reason.** `StartEvening` says a different line for `busy` and `sexes`; a Studio start has one
  refusal line.

## Checks

```
node tools/check-scripts.js examples/jenassa-showcase/OStimVN/scripts/jenassa-showcase
```

Four warnings, all on the standing version of chapter 2: its Open Animations RE scenes have no base OStim fallback,
because no base scene takes "a woman and anyone" (`docs/recipes.md` recipe 11).

In a browser, `tools\ui-serve.ps1` and `index.html?test=jenassa-showcase` plays chapter 1 by itself with timed reading
against the mock (each choice beat's `test` index picks the path: ask, the best, kiss).

## Requirements

Besides OStim VN and its requirements:

- [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) (optional): the standing and bench scenes; the bench chapter falls back to base OStim scenes, the standing version has no fallback

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OARE_BenchBothSittingFaceEachother` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase-hearth |
| `OARE_BenchBothSittingKiss` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase-hearth |
| `OARE_BenchIdleBothSitting` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase-hearth |
| `OARE_Standing` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase, jenassa-showcase-hearth-standing |
| `OARE_StandingEmbraceKiss` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase, jenassa-showcase-hearth-standing |
| `OARE_StandingHandHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase |
| `OARE_StandingHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase-hearth-standing |
| `OARE_StandingKiss` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase |
| `OARE_StandingTwoHandsHolding` | [Open Animations RE](https://www.nexusmods.com/skyrimspecialedition/mods/98732) | jenassa-showcase, jenassa-showcase-hearth-standing |
| `OStim2PStandingCloseFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | jenassa-showcase, jenassa-showcase (fallback), jenassa-showcase-business |
| `OStimBench2PBothSittingFF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | jenassa-showcase-hearth, jenassa-showcase-hearth (fallback) |
