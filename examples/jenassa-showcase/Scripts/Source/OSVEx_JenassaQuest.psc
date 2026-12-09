Scriptname OSVEx_JenassaQuest extends Quest
{Jenassa showcase (examples/jenassa-showcase): the quest owns the progress; OStim VN plays the evening.
 Stages: 10 meet Jenassa in the Drunken Huntsman; 20 she agreed to talk terms after dark; 30 the evening (the story
 "jenassa-showcase" plays); 40 done, she warmed to you (flag jenassa.trust >= 2); 45 done, strictly business.}

Actor Property Jenassa Auto   ; Jenassa's placed reference (Skyrim.esm, base NPC 0B9982)

Event OnInit()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
	if GetStage() < 10
		SetStage(10)   ; the quest starts with the game: "Meet Jenassa"
		SetObjectiveDisplayed(10)
	endif
EndEvent

; ModEvent registrations are lost when a save loads: the player alias calls this from OnPlayerLoadGame
Function OnGameLoad()
	RegisterForModEvent("OSV_ScriptEnd", "OnScriptEnd")
EndFunction

; Called from Jenassa's evening topic. Starts the story with her, or says why not.
Function StartEvening(Actor akJenassa)
	string why = OStimVN.CheckScript("jenassa-showcase", OActorUtil.ToArray(akJenassa))
	if why != ""
		OStimVN.Log("jenassa-showcase can't play: " + why)
		if why == "busy"
			Debug.Notification("Jenassa: Finish what you're doing first.")
		elseif why == "sexes"
			Debug.Notification("Jenassa: Not tonight.")
		else
			Debug.Notification("Jenassa: Not here. Not now. (" + why + ")")
		endif
		return
	endif
	if OStimVN.StartScriptWith("jenassa-showcase", akJenassa) >= 0
		if GetStage() < 30
			SetStage(30)
			SetObjectiveCompleted(20)
		endif
	endif
EndFunction

; scriptId: the version that played; finished: 1 = reached its end, 0 = the scene ended first, -1 = never started
Event OnScriptEnd(string eventName, string scriptId, float finished, Form sender)
	if OStimVN.GetScriptStory(scriptId) != "jenassa-showcase" || GetStage() >= 40
		return
	endif
	if finished < 1.0
		return   ; the scene ended before the story did: the evening topic stays, ask her again
	endif
	; the choices set the flags; the quest reads them (docs/api.md section 7)
	if OStimVN.GetFlag("jenassa.trust") >= 2
		SetStage(40)
	else
		SetStage(45)
	endif
	if OStimVN.GetFlag("jenassa.kissed") == 1
		Debug.Notification("Jenassa will remember tonight.")
	endif
EndEvent
