;BEGIN FRAGMENT CODE - Do not edit anything between this and the end comment
;NEXT FRAGMENT INDEX 1
Scriptname TIF_OSVEx_JenassaMeet Extends TopicInfo Hidden
{End fragment of the topic "You look like you've seen a few fights." (stage 10): Jenassa agrees to talk terms after dark. Stage 20.}

;BEGIN FRAGMENT Fragment_0
Function Fragment_0(ObjectReference akSpeakerRef)
Actor akSpeaker = akSpeakerRef as Actor
;BEGIN CODE
Quest q = GetOwningQuest()
q.SetStage(20)
q.SetObjectiveCompleted(10)
q.SetObjectiveDisplayed(20)
;END CODE
EndFunction
;END FRAGMENT

;END FRAGMENT CODE - Do not edit anything between this and the begin comment
