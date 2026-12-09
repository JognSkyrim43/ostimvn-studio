Scriptname OSVEx_JenassaPlayerAlias extends ReferenceAlias
{Jenassa showcase: the quest's player alias. Registers the quest for OStim VN's events again after a load.}

Event OnPlayerLoadGame()
	(GetOwningQuest() as OSVEx_JenassaQuest).OnGameLoad()
EndEvent
