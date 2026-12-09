# TODO: the plugin is not built

The story pack and the Papyrus sources are written, but the plugin is missing, so this example can't be played yet:

- a plugin with Lydia's topic and the quest the recipe's two scripts attach to (TIF_Recipe_LydiaAsk, Recipe_LydiaAskQuest)

Build it with houseCARL the way `examples/jenassa-showcase` was built (its README lists every record), test it in game, then delete this file and `"status": "draft"` in the pack's `pack.json`. The Studio exe and `ostimvn-core/tools/release.ps1` leave out every example whose pack says `"status": "draft"`.
