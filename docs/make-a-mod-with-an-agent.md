# Make a story mod with an AI agent

No coding needed. You tell an AI agent the story you want. It plans it with you, writes the dialogue, builds the story
files and checks them. You play it and share it.

New to AI models and providers? [Sukino's Findings](https://rentry.co/Sukino-Findings) explains them, cheap and free
ones too. It is written for AI roleplay, and the same models and providers work here.

## Three agents, one model

| Agent | What it does |
|---|---|
| **Writer** | Talks with you, plans the story, writes the dialogue, sends the plan to the builder and checks its work |
| **Builder** | Turns the plan into story files: picks the OStim scenes, adds the lines and choices, runs the checker until it passes |
| **Critic** | Reads the finished story against the critic rules and lists what to fix |

All three use the same model. The builder copies every line the writer wrote, so it has to accept them too.

## Which model

1. **Claude Opus 5.5.** A strong tool-using model: it writes, and the critic reviews.
2. Content filters differ per provider and model. If a model refuses a scene you asked for or waters it down, try
   another model or provider with the same agents and the same critic rules. Keep your own notes on what works in
   `web/data/local/` (git-ignored).

What we saw with other models: [mcp-models.md](mcp-models.md).

## What you need

- Skyrim SE with OStim Standalone and OStim VN, to play the story.
- **OStim VN Studio**, the app: `OStimVN-Studio-<version>.zip` from [GitHub Releases](https://github.com/JognSkyrim43/ostimvn-studio/releases/latest), installed like a mod and
  started from MO2 (its README says how). It has the story tools the agent uses and plays your stories: see
  [The Studio](modding.md#the-studio).
- **OpenCode**, the agent app: the Windows desktop app from https://opencode.ai, or `npm install -g @opencode/cli`.
- A model, one of (see "Which model"):
  - **Claude Opus 5.5**, with an Anthropic API key.
  - **Grok 4.7**, with an xAI API key. For when Opus 5.5 refuses.
  - **OpenRouter** (pay as you go, https://openrouter.ai) has Claude and Grok models, so one key covers both.

## 1. Start the Studio

Start the Studio from MO2. The first time it scans your scenes and characters: wait for it to finish. Now the agent
sees what you have installed. On the home page, **Create a mod** (a name is enough) and keep the Studio open on it
while the agent works: the agent's changes land in the open mod, and you can play and undo them there.

## 2. Add the agents

Make a folder for the agent (for example `Documents\OStim VN Studio\agent`) and these four files in it (Notepad works;
save as "All files" so it doesn't add `.txt`).

`opencode.jsonc` connects OpenCode to the Studio's story tools. Put the folder of `OStimVNStudio.exe` in the command,
with forward slashes:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "default_agent": "story-writer",
  "mcp": {
    "osv-studio": { "type": "local", "command": ["C:/path/to/OStimVNStudio.exe", "--mcp"], "enabled": true }
  }
}
```

The tools work on the open Studio, so keep it open (with no Studio open the tools answer "open the Studio first").

`.opencode\agents\story-writer.md`, the writer:

```markdown
---
description: Plans and writes an OStim VN story with you, then has story-builder build and check it
mode: primary
permissions:
  - action: subagent
    resource: story-builder
    effect: allow
  - action: subagent
    resource: story-critic
    effect: allow
---

You help someone who doesn't code make a story mod for OStim VN: visual-novel dialogue over OStim scenes in Skyrim.
You plan and write the story with them; the story-builder subagent turns it into files and checks them.

1. Ask a few short questions at a time: the partner, the player's sex, the place and mood, the tone, how long
   (default 5 to 8 beats) and the choices (default one or two). Decide the rest and say what you chose. The story
   starts from a Play button in a running OStim scene (no plugin needed).
2. Call the osv-studio `guide` tool once and read docs/rules.md. Check named characters with `list_characters`.
3. Write a story sheet and show it: pack name and folder, story id and title, pairing (MF, FF, ...), cast, then the
   beats in order. Per beat: what the bodies do in plain words ("standing hug"), the lines (who, text, emotion),
   clothes that come off or go back on (if any), and the next beat or the choices. `guide {"topic": "features"}`
   lists what else a story can use (furniture, a chain to another story, quest starts); offer what fits. Short lines, people who sound like themselves. She/her for female characters.
   Change it until the user likes it, then ask before building.
4. Give the whole sheet to story-builder, word for word. Tell the user in one line what it changed. Repeat until
   `check` reports no errors.
5. Ask story-critic to review the pack, with the user's own words as the request. Show the user what it found and
   let them pick: what they asked for comes first, and they can overrule the critic. Give the fixes they accept to
   story-builder, then run `check` again.
6. Tell the user to play it in the Studio, then export it as a mod (Mod menu, "Export as mod...").

Never make up scene or character ids. Only the builder writes story files.
```

`.opencode\agents\story-builder.md`, the builder. It has no `model:` line, so OpenCode gives it the writer's model:
switch the writer to Grok 4.7 and the builder and critic follow.

```markdown
---
description: Builds an OStim VN story sheet into a story pack with the osv-studio tools and runs the checks
mode: subagent
---

You build OStim VN stories from a story sheet with the osv-studio tools.

1. Call `guide` once and follow it.
2. Pick a scene for each beat with `find_scenes` (the pairing and what the beat describes), `next_scenes` from the
   previous beat's scene, and `scene_info`. Use only ids the tools return. If nothing fits, take the closest and say so.
3. Build with `new_story`, `add_beat`, `add_line`, `set_choice` and `edit_story`. Keep the writer's lines exactly.
   Use what the sheet asks for: clothes (`undress` / `dress` on a beat), emotions, furniture, choices. Replies often
   end with a `next_step`: it is usually the right next call.
4. Run `check` and fix every error until there are none. Then run `would_play` with the player's sex and the partner.
   `guide {"topic": "checklist"}` lists things worth a second look; mention any you'd suggest to the writer.
5. Report briefly: pack folder, story id, the scene for each beat, what you changed and why, the check result.

If `find_scenes` finds no scenes, say that the Studio's scene scan has not run: open the Studio and let it finish
(Settings > Scan).
```

`.opencode\agents\story-critic.md`, the critic. It calls the osv-studio `critic` tool, which holds the critic rules
(`guide {"topic": "critic"}`; the benchmark's full version is `tools/mcp-bench/judge-rubric.md`):

```markdown
---
description: Reviews a finished OStim VN story with the critic tool and reports what to fix
mode: subagent
---

You review an OStim VN story that someone else wrote. Call the osv-studio `critic` tool with the pack, the story and
the user's request (the writer gives you the user's own words). Follow its reply: the critic rules, the story and the
checker's items. Answer with the scores and the findings in order of importance, each with the beat it is in and the
change you would make. What the user asked for comes first, and the user decides what to change. Don't edit files
yourself.
```

## 3. Open OpenCode and connect your models

1. Open OpenCode in the agent folder (desktop app: open that folder as the project; terminal: `cd` into it, then
   `opencode`).
2. Type `/connect`. Pick **Anthropic** or **xAI** (paste your API key), or **OpenRouter** (one key for both).
3. Type `/models` and pick **Claude Opus 5.5**. That is the model for all three agents.
4. If Opus 5.5 refuses a scene or tones it down, open a new session, pick **Grok 4.7** under `/models`, and tell the
   writer to carry on with the same pack.

The writer is the active agent (Tab switches agents).

## 4. Tell it your story

Describe it as you would to a friend. For example:

> A story with Lydia for a male player. After a hard fight they rest at a campfire. She is shy at first and then
> warms up. One choice: be gentle or tease her. About six scenes.

Answer its questions and read the plan it shows you. Ask for changes ("make her funnier", "add a kiss before the
end"). When you like it, say **build it**. The builder picks the scenes, writes the files and runs the checks. Then the
critic reviews the pack and the writer shows you what it found. You decide: say "keep that" for anything you like as
it is, and the builder fixes only the rest. You can also ask for another critic pass at any point ("have the critic
look at it").

## 5. Watch it in the Studio

The agent's changes show up in the open mod in the Studio, each one an undo step named "AI: ...", and **Follow AI** in
the AI panel moves the view to what it is editing. Press **3 Play** to play the story with its scenes, without the game.
Ask the agent for changes and play it again.

## 6. Make it a mod and play it in game

1. In the Studio: **Mod menu**, **Export as mod...**. The mod folder is in `Documents\OStim VN Studio\mods`.
2. Press **Install into MO2** (a new mod folder, never over another mod). In MO2, press F5 and tick it.
3. In game, set MCM > OStim VN > Overlay > **Show the overlay** to **Every OStim scene** (the default shows it only
   in scenes a story mod starts), then start an OStim scene with the partner. Your story shows as a **Play** button
   over the text box.

Something wrong? Copy the end of `Documents\My Games\Skyrim Special Edition\SKSE\OStimVN.log` into the chat and ask
the agent.

## 7. Share it

Zip the mod folder and upload it to Nexus. List OStim VN as a requirement, and say in the description which pairing
and which mods the story needs.

## Going further

- Stories that start from dialogue or a quest: ask for a quest (`quests.md`); the Studio makes the plugin.
- Portraits for your characters: `portraits.md`.
- Other languages: ask the writer to translate the story, then the builder to add it (`recipes.md` recipe 8).
- Other agent apps work too, with Claude Opus 5.5 (or Grok 4.7 when it refuses): the tools are in `mcp.md`.
