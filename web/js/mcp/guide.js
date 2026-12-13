// The short writing guide the `guide` tool and the osv://guide resource return. Shared by the Node MCP server and the
// Studio's live MCP (window.OsvMcpGuide). setStyle(text): the user's own style notes (the git-ignored
// web/data/local/style.md, read by tools/studio-mcp/tools.js and js/mcp/bridge.js), appended to the workflow, the
// checklist and the critic when there are any.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OsvMcpGuide = factory();
})(typeof self !== "undefined" ? self : this, function () {
"use strict";

const INTRO = `# Writing an OStim VN story (short guide)

A story is a script: beats (steps) joined by next / choices / end. Each beat plays one OStim scene and shows a few
lines. The game moves OStim to each beat's scene by itself, so beats don't need to be neighbours in OStim.

## Your first story (the short path)
1. find_scenes {"pairing": "MF", "furniture": "none", "text": "embrace"}: pick a scene for each step.
2. new_story {"pack": "my-stories", "id": "mymod-walk", "title": "A walk", "pairing": "MF", "start_scene": "<id>",
   "lines": [{"who": "partner", "text": "Walk with me?"}]}
3. add_beat {"pack": "my-stories", "story": "mymod-walk", "id": "talk", "after": "start", "scene": "<id>",
   "lines": [...]} for each next step; set_choice for a choice; add_line for more lines.
4. check {"pack": "my-stories", "story": "mymod-walk"}, fix what it lists, then would_play.
That is a whole story. Everything else (clothes, faces, furniture, chains, versions, quests) is optional.

Topics: guide {"topic": "workflow"} (the steps), "features" (everything you can use, with examples), "quests" (quest
starts in detail), "checklist" (ideas to go over before you finish), "critic" (the last review), "rules" (the format),
"session" (a worked session), "example" (a finished story).`;

const WORKFLOW = `## Workflow (use the tools; never hand-write the whole JSON)
1. Plan. Who is in it (pairing; a named partner or anyone), where (mostly no furniture; each place the user names),
   the mood, about how many beats and choices (no length given: a fuller night, under Writing it well). A short beat
   list helps: per beat, what the bodies do and who says what. List what the user asked for (choices, tone, places,
   actors, how it should feel): the request comes before any suggestion here.
2. Actors and lore. list_characters {"query": "lydia"} gives a named character's id. Leave the partner out for
   "anyone". For a named character, check who they are, where they live and what happened to them before writing:
   find_dialogue {"npc": "Camilla Valerius"} shows what they already say, find_quests the quests they are in (with the
   journal text), find_places their places. When you extend a mod, read that mod's lines first (find_dialogue
   {"npc": ..., "first": "TheirMod.esp"}) so the names, the voice and the events match. When the user wants a
   relationship to grow, plan more than one beat per meeting and more than one meeting.
3. Scenes. For each beat, find a scene that shows what the beat describes:
   find_scenes {"pairing": "MF", "furniture": "none", "text": "kiss", "intent": "romantic"}
   scene_words {"kind": "all", "pairing": "MF"} lists the real action, tag and position names to filter by.
   scene_info {"scene": "<id>"} has the full description and the roles: who sits, lies or kneels, who is on whose lap
   or on top, who sets the pace ("actor 0" is the first slot; with MF the man is actor 0). Read the roles before you
   write who does what: "she sits on your lap" needs her on his lap in the scene, not the other way round. next_scenes {"scene": "<id>"} lists where OStim moves
   smoothly from a scene: a good place to look for the next beat's scene.
4. Build. new_story makes a valid one-beat story. add_beat {"after": "<beat>"} adds the next beat. add_line adds
   dialogue. Every reply shows the outline and the check result, and often a next_step.
5. Choices. set_choice turns a beat into a branch; "new_beat" makes the beat a choice leads to.
6. Extras (optional: only if the story wants them). guide {"topic": "features"} lists what there is: emotions,
   clothes, furniture, a chain into another story on other furniture ("then" on an end beat), versions for other
   pairings, quest starts, and OStim's actor controls. A short story with good lines needs none of them.
7. Check. check {"pack", "story"}; every item has a FIX. Then would_play for the actors you have in mind.
8. Fix and check again until check reports no errors. guide {"topic": "checklist"} has the must-dos and ideas for a
   last pass.
9. The critic, the last step: critic {"pack", "story", "request": "<what the user asked for, in their words>"} when
   check and would_play are clean (guide {"topic": "critic"} has its rules). Tell the user what it found; the user
   decides what to change.
10. Before you reply: list each ask of the user's latest message and the call that built it (check says "no edits
   since the last check" when nothing was written). Tell the user how the story starts in game (would_play names the
   route, e.g. the overlay's Play button). The replies already showed the outline: no need to read it back.`;

const FEATURES = `## Features you can use (optional: pick what fits the story; none is required)

Scenes
- Search: find_scenes filters by pairing, furniture, actions (all of them), actions_any, actions_within, tags,
  positions, intent (mood), text (words in the description), pack ("base" = base OStim) and fits_story.
  {"pairing": "MF", "furniture": "bed", "text": "cuddle", "limit": 10}
  {"fits_story": {"pack": "my-stories", "story": "mymod-walk"}, "text": "hug"}  (only scenes that fit the story)
- Descriptions: each find_scenes result has a short "desc" and the "roles"; scene_info {"scene": "<id>"} has the whole
  description. Lines that match what the bodies do (who sits on whom, who moves) read best.
- Natural order: next_scenes {"scene": "<id>"} lists OStim's own moves from a scene. Following them gives smooth
  transitions; a story may also jump to any scene with the same actors and furniture. A story often builds step by
  step (apart, holding, kissing, ...), but any order works.
- Fallback: use a compatible base OStim scene as "fallback" for an animation-pack scene. Use
  find_scenes {"pack": "base", "fits_story": {...}}. If the main scene and all fallbacks are missing, the beat keeps
  the current scene, its lines and choices still play, and the player sees which animation sources are missing.
  Installed scenes and fallbacks still need to fit the version's actor slots.
- Creature stories: on a human + creature version, set "soloFallback" to a solo human version's id with
  "cast": {} and an opening from a required animation pack. If all the pair's scenes and stand-ins are unavailable
  at a new start, the solo version plays with only the player and the overlay names the missing animation packs.
  Declare them optional in pack.json with detect.scene prefixes. Use would_play with the pair on each load order.
- Speed: "speed": 1 on a beat sets OStim's speed when the beat shows.
- Steps between: next_scenes {"scene": "<from>", "to": "<to>"} gives OStim's own way between two scenes; each step
  can be a beat.

Writing it well (recommendations: the user's request comes first; skip what doesn't fit)
- Short choices: a few words. "Kiss her", "Take her to the bed", "Give her the ledger", "Walk away". Not "Go with
  her to the private room and let her set the pace". The detail goes in the lines of the beat it leads to.
- A fuller night (when the user doesn't say how long): build-up (kiss, touch, undress) -> foreplay (1-2 steps: hands,
  oral) -> two or more positions joined by OStim's own moves (next_scenes) -> a climax -> an afterglow where they
  talk (it's a visual novel: lines after, not just a fade). A short or sudden story is fine when the user wants one.
- Variety: each step shows something new (an action, a position, a face); each line says what changes, not the same
  mood again.
- Furniture in moderation: players often have none nearby. Mostly no furniture; a chair or a bed sometimes; a table,
  wall, shelf, bench or cooking pot only when the user asks or the place is clearly a home. Installed scenes (7672):
  none 6933, chair 175, bed about 159, table 145, wall 116, bench 89. A bed story plays standing scenes too.
- A tone the user asks for ("warmer", "colder", "funnier", "meaner") goes on every beat it touches, not only the
  first one. Don't soften what they asked for.
- A choice that matters changes two or more beats, a position, an ending, or sets a flag or affection that a later
  beat or story reads. A choice that rejoins after one beat is flavour: fine, but when the user asks for choices that
  matter, give at least one real fork.
- Intimate beats: lines from both actors, not only the narrator; a face ("expression"), clothes coming off
  ("undress"), excitement where it fits. Two or three different lines beat five that say the same thing.
- Use what the mod has before inventing: the table below.

What you want -> the built-in for it
- A character likes the player more (or less) -> affection: on_end.affection {"Lydia": "+1"}, when.affection ">=3"
  (guide {"topic": "quests"}). Not a "trust" flag of your own.
- Each ending moves the quest to its own stage (with its own journal) -> add_start "endings" {"<end beat>":
  {"stage": 40}}. Not a flag named "mymod.stage", and not hidden clock starts.
- Days pass between two meetings -> the "N days between two starts" recipe (guide {"topic": "quests"}).
- She leads, and both actors are the same sex -> setup.dominant: ["<her role>"], so she gets the Lead slot.
- Change who leads mid-story: in FF with slot one leading, start with setup.positions: ["player", "guide"].
  Use add_beat with "positions": ["guide", "player"] or edit_beat with "set": {"positions": ["guide", "player"]}.
  List every actor once. Omit the player in a watch story. The order follows that path until changed again.
- Three actors, two of the player's sex -> setup.positions (the roles in slot order, "player" included), so the
  player gets the place the lines describe.
- Remember a choice for a later story -> "sets" on the choice, requires.flags on the later story.

Watch from a seat, and swap places (API 5; the pack's api is raised when you save)
- A watch story can seat the player in a chair or on a bench near the actors, in a one-actor scene of their own:
  edit_story {"set": {"setup": {..., "seat": {"who": "player", "furniture": "chair",
  "scene": {"M": "OStimChair1PSittingM", "F": "OStimChair1PSittingF"}}}}}. furniture "chair" tries a bench when no
  chair is free; "bench" only a bench (chair scenes play on benches, bench scenes not on chairs); "none" = standing.
  find_scenes {"seat": "M"} finds seat scenes. Optional: "undress", "required": true (no free seat ends the story;
  default: the player stays standing and it plays as a plain watch), "radius", "summon": true (no free chair or
  bench near: a chair is conjured for the player and removed after; use furniture "none" when the player must stand).
- The camera shows the actors by default (focus "main"). A beat with "focus": "seat" turns it to the player on the
  seat; it holds until a beat sets "focus": "main" again. The player can switch it too (a button and a key).
- A beat "seat" moves the seat: {"seat": {"scene": {"M": ..., "F": ...}, "speed": 1, "climax": "now", "undress": "all"}}.
  The scene carries forward; speed, climax, undress and dress happen once. Lines, faces and climax for "player"
  are allowed in a watch story only with a player seat.
- Swap places: one of the actors gets up and takes the player's seat, and the player takes their place in the scene.
  new_story {"pack": "my-stories", "swap_to": {"from": "mymod-watch", "role": "farkas", "beat": "swap"}} makes the
  story that goes on (the same cast, setup.seat.who "farkas", trigger "quest") and gives the watch's end beat
  "then": {"story": "mymod-watch-swap", "swap": "farkas"}. That story is a normal player story; "who": "farkas" speaks
  from the seat, and its beat "seat" moves farkas. Its pairing is for a player of farkas's sex; check asks for a
  version for the other sex (without it the swap is refused for them and the beat stays). would_play shows "seat" and
  "swap" for both outcomes. There is no swap back.

Furniture and chains
- One story plays on one kind of furniture: edit_story {"set": {"setup": {"furniture": {"type": "bed"}}}}. Every beat
  then uses scenes for it (standing scenes also play on a bed). find_scenes {"furniture": "chair"} finds them.
  new_story on a furniture scene sets it for you; a bench or bed scene in a story without it is an error.
- A bed if one is free, else the floor ("Snap to nearby bed if free", off by default): edit_story {"set": {"setup":
  {"furniture": {"type": "bed", "radius": 512, "required": false}}}}. Every scene must then work on both: find_scenes
  {"bed_safe": true} (no furniture, every actor lying, kneeling or on all fours). No standing or bed-only scenes; for
  standing first and a bed later, chain with "then" and a "fallback" story. would_play shows both outcomes.
- Several places named (standing, then a chair, then a bed): chain them; it works, never answer that it can't.
  Standing, then a bench, then a bed is three stories joined with "then", not one story:
  mymod-meet (standing; end beat "then": {"story": "mymod-bench", "furniture": "bench"})
  mymod-bench (setup.furniture bench; end beat "then": {"story": "mymod-bed", "furniture": "bed"})
  mymod-bed (setup.furniture bed; a plain end)
- Going somewhere in one call: add_beat {"pack": "my-stories", "story": "mymod-walk", "id": "to-bed", "after": "kiss",
  "lines": [{"who": "lydia", "text": "Upstairs. Now."}], "move_to": {"furniture": "bed"}} ends the story at that beat
  and makes "mymod-walk-bed" on a bed with the same actors (its first scene picked, or "scene"), joined with "then".
  set_choice takes "move_to" too ("Take her to the bed"). next_scenes lists "other_furniture" for the actors, and
  find_scenes with fits_story says when the scenes you want are on other furniture. From a chair the story can't go
  back to standing scenes; it can still move on to a bed or a bench with move_to. On a bed, standing scenes play in
  the same story.
- Chain stories ("then"): the same actors go on in another story on other furniture, in one OStim scene, e.g. talk
  standing, then sit on a chair, then a bed. Write each part as its own story (each with its own furniture), then
  give the first story's end beat a "then":
  edit_beat {"pack": "my-stories", "story": "mymod-walk", "beat": "last", "set": {"end": true,
             "then": {"story": "mymod-on-the-chair", "furniture": "chair", "fallback": "mymod-standing-end"}}}
  "furniture": the OStim furniture type to walk to (default: the next story's own). "fallback": a story that plays
  where they are when none is near (else the scene ends). would_play shows under "then" whether the next story plays.

Clothes
- "undress" (off when the beat shows) / "dress" (back on what OStim took off) on a beat (add_beat, or edit_beat
  "set"): "all", parts ["top", "bottom"] (head, top, bottom, hands, feet, or a slot number 30-61), or per actor
  {"lydia": "all", "player": ["top"]} (player, partner, partner2, a cast role, everyone). Both go through OStim,
  which puts everything back on at the scene's end anyway.
  edit_beat {"pack": "my-stories", "story": "mymod-walk", "beat": "closer", "set": {"undress": {"lydia": ["top"]}}}
- In Skyrim the body slot (32, in "top") is the whole outfit. "bottom" affects only underwear and pelvis slots 49 and 52–54. Use "top" or "all" to remove the outfit.
- Undressing animations: find_scenes {"tags": ["undressing"], "include_transitions": true}. Use one as a later
  beat's scene (not the first beat's); it plays once and the lines show where it leads.
- Start undressed: edit_story {"set": {"setup": {"undress": true}}}. Leave it out to start dressed. OStim puts the
  clothes back on when the scene ends.

Conditions inside a story
- add_line and set_choice take "requires": {"flags": {"mymod.visits": ">=2"}}. A failing line is skipped and a failing
  choice is hidden. add_beat's "lines" and edit_beat's "say" also accept requires on each line.
- add_beat "next" or edit_beat "set.next" can be [{"requires":{"flags":{"mymod.visits":">=2"}},"beat":"remember"},{"beat":"meet"}].
  The first passing route wins. Keep the unconditional route last. Beat and choice sets are visible to later checks.
- Replay skips the story's entry conditions, sets and quest ending effects. Lines, choices and routes read the flags
  from the completed run. Give replaying players a route when a choice or next step would usually rely on a flag set
  earlier in the story.
- would_play with "walk": true shows the route and visible lines. Set "flags" to try different memories.

Choices and branches
- set_choice {"beat": "talk", "text": "Hug her", "next": "hug", "new_beat": {"scene": "...", "lines": [...]}};
  "prompt" sets the question over the choices. Two or three choices is common; at most about six.
- Branches can join again (both choices' beats go on to the same beat) or end in different ways.
- Remember what happened: "sets": {"mymod.trust": "+1"} on a choice or a beat. Another story can then use it:
  edit_story {"set": {"requires": {"flags": {"mymod.trust": ">=1"}}}} (the story is offered only then).
  Name flags with your pack's own prefix ("mymod."), not "osvn." or another mod's.

Emotions and faces
- "emotion" on a line changes the speaker's portrait from that line on. Any image name a portrait pack has; every
  generated pack has default, happy, sad, angry, shy, surprised, aroused, pleasure, and packs may add thinking,
  laugh, smug, flustered, pout, tired (and any name a pack adds). A name the character's pack lacks shows "default".
  {"who": "lydia", "text": "Oh. I didn't expect that.", "emotion": "surprised"}
- "emotions" sets portrait emotions by actor key on any line. Use a cast role, player, partner, partner2, and so on.
  {"who": "narrator", "text": "Lydia smiles.", "emotions": {"lydia": "happy"}}
  Each emotion persists until changed. Use "default" to reset it. If both fields target the speaker, "emotion" wins.
- "expression" on a line plays a face on the speaker in game when the line shows. Base OStim has these: kiss, moan,
  spank, climax, and none (back to OStim's own face); mods add more. {"who": "lydia", "text": "Come here.",
  "expression": "kiss"}
- No exact match for what the user asked (a smirk, a wink, a frown)? Don't skip it: pick the closest one (smirk ->
  emotion "smug", or "happy"; frown -> "angry" or "sad") and say it in a line too ("Aela smirks."). Tell the user
  what you used.

What a beat does to the actors (each optional, run when the beat shows; a bare value for everyone, or per actor
{"lydia": ..., "player": ...}; add_beat takes them, edit_beat "set" changes them; docs/reference.md section 9d)
- expression: a face when the beat shows. edit_beat {"beat": "kiss", "set": {"expression": {"lydia": "kiss"}}}
- excitement: OStim's excitement, 0-100; Back puts it back as it was. {"excitement": {"lydia": 60, "player": 20}}
- climax: "hold" (not yet), "allow" (again), "now". {"climax": {"player": "hold"}} on one beat, "allow" on a later one.
  Release ("allow" / "now") on a sex beat (a scene with sex in it), with the finishing line there, or use onClimax to
  go to the afterglow beat. The afterglow (cuddling, kissing, sitting) comes after; a climax "now" on a kiss or an
  idle scene happens after the sex has stopped.
  In a watch story, natural climaxes are held automatically. Use "climax": "now" on the sex beat, then next,
  choices or onClimax for an afterglow with dialogue before the end. This needs the next OStim VN core and
  OStim 7.5.2a. Other OStim builds may end the scene right after the climax. The current beat stays readable,
  and Next closes the story without completing it unless it was already on an end beat.
- onClimax: go to a beat when someone climaxes: {"onClimax": {"lydia": "after"}} (on a beat, or on the story with
  edit_story for every beat; "everyone" = anyone). A beat like "after" can hold the lines for that moment; it may
  be reached only through onClimax, but the story still needs a normal way to an end (a climax may never come).
  With "climax": "now" and a matching onClimax on the same beat, the story jumps as soon as the actor climaxes.
  That beat's text shows for under a second. Put the climax line on the previous beat or use next instead of onClimax.
- equip / unequip: OStim's objects: strapon, light, tongue, tail, book (mods add more). {"equip": {"lydia": ["strapon"]}}
  Only these objects can be put on; any other prop can only be words, so tell the user, and don't write a prop into
  the lines as if it were on. Put the strapon on a scene whose OStim actions use it (vaginalsex, analsex or an oral
  action on the wearer), not over one where it isn't used; check warns otherwise.
- mute: true stops moans and talk, false brings them back. {"mute": {"lydia": true}} (also a story field).
- sequence: an OStim sequence id plays as the beat and the story goes on by itself when it ends (the beat then has
  no scene and no choices). edit_beat {"beat": "dance", "set": {"sequence": "OCR_FM_CaressHug", "next": "after"}}
- noBack: true makes this beat the earliest one Back can reach; an onClimax jump does the same, including during a sequence.

Actors
- A named partner: new_story {"partner": "Lydia"} makes the cast role "lydia" ("who": "lydia", "{lydia}"). Without
  it the story plays with any partner ("who": "partner", "{partner}").
- Other pairings: new_story {"version_of": "mymod-walk", "pairing": "FF"} adds a version of the story for two women.
- Creatures: a pairing like [{"sex": "F"}, {"type": "troll"}]; list_actor_types lists the types;
  find_scenes {"types": ["troll"]} finds their scenes.

How it starts
- trigger "manual" (default): the Play button in a running OStim scene offers it. "scene": it starts by itself in
  its start scene. "quest": a quest start begins it. A story a quest starts should be "quest" (add_start sets an
  unset one), or it also shows as a Play button any time.
- requires (edit_story "set"): the story is offered only when they pass, e.g. {"hour": [18, 4]},
  {"follower": "lydia"}, {"where": {"places": ["inn"]}}, {"flags": {"mymod.trust": ">=2"}}.
- Quests: new_quest (journal and stages), add_actor, add_start, preview_quest (plays it without the game), export_esp.
  guide {"topic": "quests"} has every option of a start (how, when, on_end, creatures, extending another mod).

Language
- A pack has one main language (list_packs shows "language"; "en" when unset). Write every text in it. Translating
  is a later, optional step: list_translations, then set_translations.

Memory for SkyrimNet (optional)
- With SkyrimNet installed, each NPC of the cast remembers the story after it ends. edit_story {"set": {"memory":
  "{lydia} and {player} watched the stars from the roof of Breezehome."}}: one or two plain sentences, from an outside narrator,
  past tense, names as {player} and the cast roles, English (no translation needed), under 400 characters.
- Routes that end differently: edit_beat on each end beat {"set": {"memory": "{lydia} turned {player} down."}} (it
  replaces the story's). Cut short: edit_story {"set": {"memoryInterrupted": "..."}} (without it nothing is sent).
- Without memory a generic line goes out ("Hadvar and Lydia spent an intimate evening together at Breezehome").`;

const CHECKLIST = `## Before you finish: must do
Fix these before you call it done (check warns about some of them):
- The request: list each ask of the user's latest message (choices, tone, places, actors, mood) and the call that
  built it; one without a call is not done. Choices when they asked for choices; the tone they asked for on every beat.
- Lines match the scene: what a line says the bodies do (kissing, sitting, turned away) is what the beat's scene
  shows (scene_info, or "scene_shows" in the add_beat reply).
- Effects after the choice: an undress or a sex scene comes on the beat a choice leads to, not on the beat that asks
  ("Stay dressed" can't follow undress "all"). climax "allow" needs a "hold" on an earlier beat. The release (climax "allow" / "now" and the finishing line) is
  on a sex beat or reached through onClimax, never on the afterglow after the sex.
- Every branch can happen: each gated start, story and ending has a way in (a flag that only ever goes up can't
  pass "<1" later). Walk each branch with would_play "choices", and preview_quest for the quest starts.
- Start conditions match the text: indoors or outdoors, the hour, the place ("a room above the inn" needs indoors).

## Then consider
Suggestions only; skip what doesn't fit the story.
- Scene assets: the scene's props and furniture must exist for the player. Prefer scenes without optional assets, give
  a compatible fallback, or declare the dependency in pack.json requires. For example, LeitoLesbianDildo2-1 needs
  SLAL_AnimationsByLeito.esp enabled for its toy. Check asset_requirements in find_scenes or scene_info.
- Scenes: did each beat's scene come from find_scenes or next_scenes, and does its description match the lines?
- Order: would next_scenes give a smoother way between two beats ("to" finds the steps between)?
- A fuller night (unless the user wants it short): build-up, foreplay, two or more positions, a climax, an afterglow
  where they talk? Does each step show something new?
- Choice text: a few words each?
- Choices: is there a moment where the player would like to decide?
- Clothes: does a beat want undress or dress, or an undressing animation?
- Emotions: do the lines that carry a feeling have an emotion, or a face ("expression")?
- Excitement and climax: would a beat want excitement set, a climax held ("hold") or let go, or an onClimax beat?
- Objects and sound: an equip object (a light, a book, a strap-on), or mute for a quiet moment?
- Sequences: would an OStim sequence play a stretch of the story better than single scenes?
- Furniture: only where the user asks or the place calls for it (mostly none)? Each place the user named, chained
  with move_to / "then"?
- Fallbacks: does each animation-pack scene have a base OStim fallback?
- Lore: do the names, places and events match the character's own (find_dialogue, find_quests)? When extending a
  mod, do the new lines sound like that mod's?
- Relationship: when the user wants one to develop, does it have more than one beat per meeting and more than one
  meeting (flags or affection carrying it from one to the next)?
- Actors: would a version for another pairing, or a creature, be worth it?
- SkyrimNet: a "memory" for the story, and one per end beat when the routes end differently?
- Start: the Play button, a "scene" trigger, or a quest start (talk, event, Where, cooldown, affection)?
- Extending a mod that has its own scene there: do the options say whose scene plays ("Play the original scene
  (Amorous Adventures)" / "Play the new scene (OStim VN)")?
- check: no errors, and the warnings read.
- would_play with the actors you have in mind, with "choices" to walk each branch and see what it does in game; preview_quest when the pack has quest starts (its talk items take "choices" too, so the story's flags apply).`;

const QUESTS = `## Quest starts (add_start)

Set "follow": true on a Talk to start to offer Here / Follow me before the story. Studio exports default to false.
While following, activating the same speaker opens Start the scene here / Keep following / Stop following / Talk.
Starting here checks the story and its furniture again. Talk opens the speaker's ordinary dialogue.
A start is how the player begins a story with an actor, while a quest runs.
- how: "talk" (default for a human): the player talks to the actor, picks the line "say", the actor answers "reply",
  then the story plays. "spell" (best for creatures; can't clash with other mods' prompts): the player gets a lesser
  power named "spell" (e.g. "Pet") while the quest runs and casts it at the actor. "interact": the activate prompt
  shows "prompt" instead of Talk (other mods' prompts on the same actors can clash). "event": no click; OStimVN.dll
  starts it when "on" happens: "arrive" (a new place; when.where.places says which), "wake" (after sleeping) or "hour"
  (the clock reaches "at", 0-23); its "npc" is optional (they must be near; without one only a story for the player
  alone plays).
  With "how":"event", "on":"script", "event":"forge-retry", a Papyrus call to
  OStimVN.FireQuestEvent("my-stories", "forge-retry") fires the pack's event. Try it with
  preview_quest {"pack":"my-stories", "talk":[{"script_event":"forge-retry"}]}.
- "topic_priority" (Talk to only, 0-100): higher topics appear first. Automatic is 60 if the start has a story or
  its line begins with [VN], otherwise 50. On replacement, omit the field to keep the override or pass null for automatic.
- Stories: "story" (one), or "stories" [ids] with "pick": "first" (default: the first that can play now; the last is
  the fallback) or "menu" (the player picks from those that can play now).
- Creatures: "actor_type" (list_actor_types) makes the actor a creature, or someone in a creature form ("Farkas" with
  "werewolf"); "human" makes it a human again.
  add_start {"pack": "my-stories", "quest": "warmth", "id": "warm", "npc": "Ember", "actor_type": "atronachflame", "how": "spell",
             "spell": "Warm your hands", "story": "mymod-ember", "when": {"stage": 10, "pairing": "F"}, "on_end": {"stage": 20}}
- when (all optional): "stage" (10, ">=10" or [">=10", "<30"]), "quests" {"<other quest>" or "<plugin>|<6 hex>":
  ">=10"}, "globals" {"<plugin>|<6 hex>": ">=1"}, "hour" [from, to] (wraps past midnight), "follower" true, "flags"
  {"mymod.trust": ">=2"}, "form" "human" | "werewolf" (the actor's current form), "pairing": with a human actor
  any|MF|FF|MM, with a creature (or a creature form) any|M|F (the player's sex), "affection" ">=3" (0 to 100),
  "where" {"places": ["inn", "home", "city", "dungeon", ... or a location id], "indoors": true|false, "sneaking":
  false, "riding": false, "fighting": false, "near": 500 (the actor within 500 units), "weather": "clear"|"cloudy"|
  "rain"|"snow"}.
  add_start {"pack": "my-stories", "quest": "coin", "id": "inn", "how": "event", "on": "arrive", "npc": "Jenassa",
             "story": "mymod-inn", "when": {"stage": 20, "where": {"places": ["inn"], "near": 1500}}, "on_end": {"stage": 30}}
- on_end (when the story reaches its end): "stage" (a stage of this quest), "complete" true, "quests" {"<other
  quest>": 10}, "flags" {"mymod.trust": "+1"}, "affection" {"Lydia": "+1"} ("-1" lowers, a number sets; the player
  sees "Lydia liked that."), "transform" {"npc": "Farkas", "into": "werewolf", "back": true (turn back after their
  next story), "requires": {"quests": {"Skyrim.esm|06E803": ">=200"}, "globals": {...}, "property": {"quest":
  "Skyrim.esm|04B2D9", "script": "CompanionsHousekeepingScript", "name": "FarkasHasBeastBlood", "value": true}}},
  "turn_back" "Farkas". Without a story the end applies right away. A transform with "requires" can fail (Farkas was
  cured): give the start that leads to it the same condition, or give the beast-form start a fallback story for him
  as a human ("stories": ["<beast story>", "<human story>"]), so the quest can't get stuck.
- "cooldown": "once" or game hours (24, 72) after the story reaches its end. "refuse": what the actor says (a notice
  for a prompt or a spell) when no story can play now.
- Every pairing a start shows for needs a story version that plays: when check says a start has no version for a
  female player (or two women), add one: new_story {"version_of": "<story>", "pairing": "FF"}; or narrow the
  start's when.pairing.
- Extending another mod: "quests" / "globals" with its plugin's ids ("OtherMod.esp|000D62") read its state
  (docs/extend-a-mod.md). When that mod already plays its own scene at that point, let the player pick, and say
  whose scene each option plays, with the real mod names: "Play the original scene (Amorous Adventures)" and "Play
  the new scene (OStim VN)". Read the mod's own lines first (find_dialogue {"npc": ..., "first": "TheirMod.esp"},
  find_quests for its stages and journal) so names, voice and events match.
- The stories a quest starts get trigger "quest" (add_start sets an unset one); otherwise they also show as a Play
  button any time.
- Affection in quests.json (edit_quest) uses the actor's key (add_actor's "key": "lydia", "aela-the-huntress"), not
  the name; add_start's on_end.affection takes a name and writes the key.
- on_end runs when the start's story ends. With a chain ("then" on its end beat) that is at the handoff, before the
  next story plays: the journal changes while the scene goes on. Write that stage's journal for that moment.
- A story the start's own condition stops (when.flags {"mymod.met": 0}, on_end.flags {"mymod.met": 1}) doesn't need a
  cooldown; a cooldown or a stage change also keeps an event start from happening every time.

Recipes (suggestions; adapt them)
- N days between two starts: there is no "N days after X" field. Count mornings with an "hour" start that has no
  story (its end applies right away) and start the second one after enough of them:
  add_start {"quest": "q", "id": "day", "how": "event", "on": "hour", "at": 6, "cooldown": "20", "when": {"stage": 20},
             "on_end": {"flags": {"mymod.days": "+1"}}}
  add_start {"quest": "q", "id": "later", ..., "when": {"stage": 20, "flags": {"mymod.days": ">=3"}}, "on_end": {"stage": 30}}
  The first start's on_end moves the quest to stage 20. (The clock start skips a day when the game jumps a whole day,
  e.g. waiting 24 hours.) For "again after 3 days" on the same start, a "cooldown": "72" is enough.
- The player picks one of two characters: a start has one actor, so give each character a start (two talk starts:
  the player picks by whom they talk to; or two arrive starts with "near", the first that passes plays). To offer a
  menu with one actor, use "stories" with "pick": "menu" (e.g. her alone, or a version where the other one joins).
- The other one is jealous next time: each character's story sets one "last pick" flag with its own value ("sets":
  {"mymod.last": 1} on the Lydia story, 2 on the Aela one). Give each start "stories": ["<her jealous story>", "<her
  story>"] (pick "first"); the jealous one has requires.flags {"mymod.last": 2} (the other was picked last). One flag
  says who came last; counters for each would need more conditions.
- A slow romance: one talk start per meeting. Kind choices lead to end beats whose "endings" give affection +1, rude
  ones -1 (add_start "endings": {"<end beat>": {"stage": 20, "affection": {"Ysolda": "+1"}}}), each ending a stage
  with its own journal (20 warm, 25 cool). Gate the later meetings and the warm ending on it (when.affection
  ">=2"; the cold one "<2"), and put at least a day between meetings (the "N days" recipe). A few beats per meeting.`;

const RULES = `## Format rules (check refuses or warns about these)
- Story id: lower-case kebab-case, prefixed with your mod ("mymod-evening-walk"). Beat ids: short words ("meet", "talk").
- Every beat has exactly one of: next (a beat), choices (a list), end (true). Every path must reach an end.
- who: "player", "partner" (the first other actor), "partner2"..., "narrator", or a cast role ("lydia").
- Placeholders in text: {player}, {partner}, {partner2}, {partners}, {<role>}. Without a cast, don't write a
  character's name: the partner might be anyone.
- Lines: one or two sentences read best. Choices: a few words, at most about six.
- pairing: who the story is for, one letter per actor (the player included), any order: "MF", "FF", "MM", "M"
  (the player alone), "MFF". Creatures: [{"sex": "F"}, {"type": "troll"}]. Every beat's scene must fit it:
  find_scenes {"fits_story": {...}} lists only scenes that do.
- All beats of one story use scenes with the same actor slots and the same furniture (a chain with "then" moves to
  other furniture). A bench or bed scene needs setup.furniture; mixing furniture kinds in one story is an error.
- Flags: "<your prefix>.<name>" ("mymod.trust"), with your pack's own prefix; not "osvn." or another mod's.
- Give animation-pack scenes a base OStim "fallback" that fits. An unavailable scene with no installed fallback
  keeps the current scene and names the missing source to the player. An installed scene with incompatible slots
  disables a version with a pairing.
- Use a stable scene on the first beat. If that opening is missing and has no usable fallback, a later compatible
  intro or idle can serve as the opening. For a new thread, OStim VN can also look up an intro or idle for the
  ordered actors and furniture. If none fits, the story cannot start a new thread. Transitions can play on later beats.
- A beat with "sequence" has no "scene" and no "choices".
- trigger: "manual" (default), "quest", "scene", "test" (dev tests only).
- public: true when the action needs bystanders to stay (a demonstration, witnesses, or a guard watching the bridge).
  Use new_story {"public": true} or edit_story {"set": {"public": true}}. Private is the default. Versions inherit it.
  Watch stories and cast roles such as onlooker or bystander are public automatically.

## Errors
Every tool error says what is wrong (ERROR), how to fix it (FIX), and often gives a corrected call (EXAMPLE). Edits
that would add a check error are refused (nothing is written); pass "allow_errors": true only when a later call
fixes it.`;


const EXAMPLE = {
  "mymod-evening-walk": {
    title: "An evening walk",
    pairing: "MF",
    cast: { lydia: { id: "Skyrim.esm|0A2C8E" } },
    start: "meet",
    beats: {
      meet: { scene: "OStim2PStandingApartMF", next: "talk", say: [
        { who: "narrator", text: "The lamps of the town come on one by one." },
        { who: "lydia", text: "You're quiet tonight, {player}." }] },
      talk: { scene: "OStim2PStandingHoldingMF", prompt: "What do you say?", say: [
        { who: "player", text: "Just thinking." },
        { who: "lydia", text: "About what?", emotion: "shy" }], choices: [
        { text: "Hug her", next: "hug" },
        { text: "Take her hand", next: "hands" }] },
      hug: { scene: "OStim2PStandingHugMF", end: true, say: [{ who: "player", text: "About this." }] },
      hands: { scene: "OStim2PStandingHandHoldingLowMF", end: true, say: [{ who: "player", text: "About you." }] },
    },
  },
};

const SESSION = `## A worked session (the calls, in order)
new_story {"pack": "my-stories", "id": "mymod-evening-walk", "title": "An evening walk", "pairing": "MF",
           "partner": "Lydia", "start_scene": "OStim2PStandingApartMF", "start_beat": "meet",
           "lines": [{"who": "narrator", "text": "The lamps of the town come on one by one."},
                     {"who": "lydia", "text": "You're quiet tonight, {player}."}]}
add_beat  {"pack": "my-stories", "story": "mymod-evening-walk", "id": "talk", "after": "meet",
           "scene": "OStim2PStandingHoldingMF", "lines": [{"who": "player", "text": "Just thinking."}]}
set_choice {"pack": "my-stories", "story": "mymod-evening-walk", "beat": "talk", "text": "Hug her", "next": "hug",
            "new_beat": {"scene": "OStim2PStandingHugMF", "lines": [{"who": "player", "text": "About this."}]}}
set_choice {"pack": "my-stories", "story": "mymod-evening-walk", "beat": "talk", "text": "Take her hand", "next": "hands",
            "new_beat": {"scene": "OStim2PStandingHandHoldingLowMF", "lines": [{"who": "player", "text": "About you."}]}}
check     {"pack": "my-stories", "story": "mymod-evening-walk"}
would_play {"pack": "my-stories", "story": "mymod-evening-walk", "player_sex": "M", "actors": [{"name": "Lydia", "sex": "F"}]}`;

const CRITIC = `## The critic: the last review before you reply
Call critic {"pack", "story", "request"} when check and would_play are clean. It returns these rules, the story as a
reader sees it (every line in full, each scene's description and roles) and the checker's items. Review it with fresh
eyes: if your app has subagents, give the reply to a fresh critic agent instead of marking your own work.

What the user asked for is in scope and is judged like any other feature: don't mark a tone or a kind of scene
down when the user asked for it, and do mark it down when they asked for it and it is thin or watered down.

The user decides. Rule one: what the user asked for comes first and overrides every default below (voice, lore,
length, pace, tone). The critic recommends; it never overrules the user. If the user told you to keep, add or
drop something the critic flags, do it their way and say so. Show the user the findings and what you would change,
and let them pick. Only a broken mechanic (a check error, a branch nobody can reach) is fixed without asking.

Judge what generalizes. "AI tells" (stock phrases, a too-tidy rhythm) are minor. Don't nitpick what the writer
invented (a name, a place) unless it breaks the request, the lore or the story's own logic. One odd line is not a
finding; the same kind of mistake in several beats is.

Score each from 1 to 5, with one line of why:
- dialogue: voice, rhythm, no filler or repetition, each character sounds like themselves.
- lore: the actors and places as in Skyrim (check named characters with list_characters).
- coherence: the lines match what each beat's scene shows (positions, furniture, who does what); the beats, choices
  and quest stages make one story.
- requests: every ask is built, including each follow-up, not only described.

Must fix (a miss is a bug):
1. The lines match what the beat's scene shows.
2. Effects (sets, stage, affection, undress) come after the choice that leads to them, not before; a climax "allow"
   has an earlier "hold".
3. Every gated start, branch and ending can happen (try them with would_play "choices" or preview_quest).
4. A start's conditions match its text (indoors or outdoors, time of day, place).
5. Every ask in the request is delivered.

Suggest, only when the request didn't ask for something else: choices of a few words, lines from both actors in
intimate beats, the mod's own affection and quest stages instead of invented flags.

Answer the user with the scores, then the findings in order of importance, each with the beat it is in and the change
you would make. Change nothing the user told you to leave as it is.`;

const TOPICS = ["all", "workflow", "features", "quests", "checklist", "critic", "rules", "session", "example"];
let STYLE = "";
function setStyle(text) { STYLE = typeof text === "string" ? text.trim() : ""; }
function guideText(topic) {
  const t = baseText(topic);
  return STYLE && ["all", "workflow", "checklist", "critic"].includes(topic || "all") ? t + "\n\n" + STYLE : t;
}
function baseText(topic) {
  const ex = "## The finished story as JSON\n```json\n" + JSON.stringify(EXAMPLE, null, 2) + "\n```";
  if (topic === "example") return ex;
  if (topic === "session") return SESSION;
  if (topic === "workflow") return WORKFLOW;
  if (topic === "features") return FEATURES;
  if (topic === "quests") return QUESTS;
  if (topic === "checklist") return CHECKLIST;
  if (topic === "critic") return CRITIC;
  if (topic === "rules") return RULES;
  return [INTRO, WORKFLOW, FEATURES, QUESTS, CHECKLIST, CRITIC, RULES, SESSION, ex].join("\n\n");
}

return { guideText, setStyle, EXAMPLE, TOPICS };
});
