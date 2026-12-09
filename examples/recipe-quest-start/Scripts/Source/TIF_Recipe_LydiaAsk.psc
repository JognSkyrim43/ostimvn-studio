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
