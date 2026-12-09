Scriptname Recipe_LydiaAskQuest extends Quest
{docs/recipes.md, recipe 7: hears the end of "recipe-quest-start" and moves the quest on.
 Stages: 10 the question is ready, 20 the player listened, 30 the player put it off.}

Event OnInit()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
EndEvent

; ModEvent registrations are lost when a save loads: call this from a player alias's OnPlayerLoadGame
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
