# Ingrid: a follower of her own

> **TODO:** the plugin is not built yet, so this example can't be played. See `TODO.md`.


A new NPC, Ingrid, from the mod's own plugin. She has a portrait pack, scripts bound to her character id, and a quest
that starts her first scene.

## Layout (the MO2 mod)

```
Ingrid (OStim VN example)/
  OSVEx_Ingrid.esp                                   the NPC (000801) and her quest (000802), made in the CK
  OStimVN/scripts/custom-follower/                   her scripts
    pack.json
    ingrid.json
  OStimVN/portraits/custom-follower/                 her portraits (docs/packs.md)
    pack.json
    ingrid/default.png                               her default portrait: core's Lydia placeholder (packs/ostimvn-placeholders/lydia/default.png), copied in by node tools/build-examples.js; put your own art here (add happy.png, shy.png)
  Scripts/Source/OSVEx_IngridQuest.psc
```

## Character ids

A character id is `<plugin>|<local form id, 6 hex>` of the NPC's base record: here `OSVEx_Ingrid.esp|000801`. It
stays the same when the load order changes, and for an ESL-flagged plugin it is the id inside the plugin. The
Characters page shows the id of any NPC.

## The two scripts

- `ingrid-meeting` (`trigger: "quest"`): her quest starts it at stage 10 with `OStimVN.StartScriptWith`. At its end,
  the quest sets the flag `ingrid.met` (below).
- `ingrid-chat` (`trigger: "manual"`): when the player starts any OStim scene with Ingrid by hand, and `ingrid.met` is
  set, the overlay offers **Play: Ingrid: small talk**. Its `sets` counts the chats in `ingrid.chats`.
- Lines carry an `emotion`, which picks `happy.png` or `shy.png` from her pack.

## The quest

```papyrus
Scriptname OSVEx_IngridQuest extends Quest

Event OnInit()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
EndEvent

Event OnScriptEnd(string eventName, string scriptId, float finished, Form sender)
	if scriptId == "ingrid-meeting" && finished >= 1.0
		OStimVN.SetFlag("ingrid.met", 1)
		SetStage(20)
	endif
EndEvent
```

## Why the Studio can't make it yet

The quest part could be made in the Studio (a talk start on Ingrid, the story, flags). The Studio can't make the NPC
herself: a new actor record (race, face, outfit, AI packages, a follower's dialogue) is Creation Kit work. The portrait
pack is keyed to her character id, `OSVEx_Ingrid.esp|000801`, so it works once she exists.

## Requirements

Nothing besides OStim VN and its requirements: every scene is a base OStim scene.

`pack.json` lists them under `requires`; the Studio shows each under Start from an example ("Needs OCreatures (not detected)") and warns when a story uses a scene of a pack it doesn't detect.

| Scene | Pack | Used by |
|---|---|---|
| `OStim2PStandingApartMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | ingrid-meeting |
| `OStim2PStandingHeadPattingMF` | [OStim Standalone](https://www.nexusmods.com/skyrimspecialedition/mods/98163) | ingrid-meeting |
