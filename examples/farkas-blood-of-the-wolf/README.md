# Farkas: Blood of the Wolf

**Requires OCreatures** (for the werewolf). OStim VN itself doesn't; only this story's werewolf part does.

A small quest in three stages, made entirely in the Studio (Quests, and the MCP tools): no Papyrus, no Creation Kit.
It shows a **Transform** effect: at the end of a story Farkas turns into a werewolf, so the next start plays the
werewolf version of its story; after that story he turns back.

```
farkas-blood-of-the-wolf/
  OSVEx_Farkas.esp                  built from quests.json by node tools/build-examples.js, not in git (ESL)
  SEQ/OSVEx_Farkas.seq              starts the quest on a new game
  OStimVN/scripts/osvex-farkas/
    pack.json, quests.json, farkas.json
```

| Stage | Journal | Start | Story | Then |
|---|---|---|---|---|
| 10 | Farkas wants a word with me... | Talk to Farkas: "Farkas, got a moment?" (in human form; Proving Honor done) | `farkas-meet` (MF, version MM) | stage 20 |
| 20 | Farkas said he would show me something, at night. | Talk: "You said you'd show me something." (20:00-04:00) | `farkas-show` (MF, MM) | stage 30, **then Farkas turns into a werewolf** (and turns back after the story) |
| 30 | Farkas showed me what he is... | **Cast a spell** "Call the wolf" at Farkas | `farkas-wolf` (the werewolf version), or `farkas-watch` | stage 40, the quest completes |

What it shows:

- **Then Farkas turns into a werewolf.** The start's end has `"transform": { "npc": "farkas", "into": "werewolf",
  "back": true }`. OStimVN.dll casts the vanilla `WerewolfChangeFX` on him (or plays `IdleWerewolfTransformation`),
  switches his race to `WerewolfBeastRace` (Skyrim.esm `0CDD84`), keeps his gear and his old race in the save, and
  turns him back after his next story (and on a load, if the save was made mid-story). `docs/quests.md`, "Transform".
- **The next story's version follows the form.** `farkas-wolf`'s main pairing is a woman and a werewolf; its versions
  `farkas-wolf-human` (MF) and `farkas-wolf-human-mm` (MM) play when he is human. A turned Farkas counts as OStim's
  actor type `werewolf`, so a woman gets the werewolf scenes. A man has no werewolf scene, so the start's second story,
  `farkas-watch` (the player alone), plays instead.
- **Only in human form.** The two talk starts have "Only in human form" (`when.form: "human"`, the condition
  `GetIsRace WerewolfBeastRace == 0`): a werewolf can't hold a conversation.
- **A spell, not a prompt.** Stage 30's start is a lesser power the player gets while the quest runs ("Call the
  wolf", Magic > Powers). It can't clash with other mods' prompts on the same actor.
- **Gated on the base game.** Talk starts need Proving Honor (Skyrim.esm `06E803`) at stage 200 or more. The transform
  also needs Farkas's beast blood: `CompanionsHousekeepingScript.FarkasHasBeastBlood` on the quest `C00`
  (Skyrim.esm `04B2D9`), read by the DLL through the Papyrus VM. After Purity cures him he doesn't turn, and stage
  30 plays the human version. He never turns while he is in another quest's scene, in combat or in an OStim scene
  with someone else.

## Requirements

Besides OStim VN and its requirements:

- [OCreatures](https://www.loverslab.com/files/file/49059-ocreatures/): the werewolf actor type: without it the werewolf story doesn't play
- [OCreatures - FlufyFox Animation Pack](https://www.loverslab.com/files/file/49059-ocreatures/): the werewolf scenes FlufyWerewolfGoodBoy-1 and FlufyWerewolfVanhelsingHowl-1 (an animation pack for OCreatures)

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim1PStandingF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | farkas-watch-f |
| `OStim1PStandingM` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | farkas-watch |
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | farkas-meet, farkas-show, farkas-wolf-human |
| `OStim2PStandingApartMM` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | farkas-meet-mm, farkas-show-mm, farkas-wolf-human-mm |
| `FlufyWerewolfGoodBoy-1` | [OCreatures - FlufyFox Animation Pack](https://www.loverslab.com/files/file/49059-ocreatures/) | farkas-wolf |
| `FlufyWerewolfVanhelsingHowl-1` | [OCreatures - FlufyFox Animation Pack](https://www.loverslab.com/files/file/49059-ocreatures/) | farkas-wolf |
