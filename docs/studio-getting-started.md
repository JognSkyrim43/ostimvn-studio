# OStim VN Studio: get started

OStim VN Studio is a program to make story mods for OStim VN. You write the story, try it in the Studio, and the
Studio makes a normal Mod Organizer 2 mod from it. You don't need to code, and you don't need to start the game to
try your story.

This page shows how to install it and start the guide inside the app.

## Writing on a Mac

On Windows, configure the repo for your MO2 profile and run `node tools/snapshot.js export`. Copy the resulting folder to your Mac with AirDrop or a private cloud drive. It contains other mods’ text and is for your own machines only. Keep it out of Git and releases.

Clone the repo on the Mac, set `OSV_SNAPSHOT` to the copied folder, and run `node tools/studio-mcp/server.js` for MCP or the Studio's server for the web Studio (`cargo build` in `app/src-tauri`, then `OStimVNStudio --serve --repo studio`) at `http://127.0.0.1:8777/dev/studio/`. These tools can search scenes, people, quests and dialogue and export quest plugins. The snapshot carries scene metadata. 3D previews require separate animation files. Install exported mods on Windows. [MCP setup](mcp.md#writing-on-a-mac)

Use the live load order for the **Extend a mod** browser, which reads the original plugins. You can still look up people, quests and dialogue in the snapshot.

## What you need

To write and try stories in the Studio:

- Windows 10 or 11.
- Mod Organizer 2 (MO2) with Skyrim SE or AE and **OStim Standalone** installed. The Studio reads your OStim scenes
  from there.
- For the 3D preview of the scenes: an XP32 Maximum Skeleton (or another mod with the character skeleton) and an
  internet connection (the 3D view loads one part from the internet).

To play your story in the game, you need OStim VN itself and its requirements. See
[Requirements](../../README.md#requirements) in the README.

## 1. Download

1. Open the [latest release](https://github.com/JognSkyrim43/ostimvn-studio/releases/latest).
2. Scroll down to **Assets**.
3. Click **OStimVN-Studio-&lt;version&gt;.7z** (for example `OStimVN-Studio-0.10.1.7z`). This is the Studio.

The other files on that page:

| File | What it is |
|---|---|
| `OStimVN-<version>.7z` | The OStim VN mod. You need it to play stories in the game. |
| `OStimVN-Jenassa-<version>.7z` | A short example story. Optional. |

## 2. Install it in Mod Organizer 2

1. In MO2, click **Install a new mod from archive** (the button with the disc, top left).
2. Pick the file `OStimVN-Studio-<version>.7z` you downloaded.
3. MO2 asks for a name. Keep the name, or type `OStim VN Studio`. Click **OK**.
4. In the left pane, tick the new mod. It has no plugin, so its place in the list does not matter.

Now add the Studio to MO2's list of programs (like BodySlide):

5. Click the gears icon next to the **Run** button and choose **Edit Executables**.
6. Click **+**, then **Add from file**.
7. Open your MO2 folder, then `mods`, then the folder with the name you gave the Studio, then `Tools`, then
   `OStim VN Studio`. Pick `OStimVNStudio.exe`.
8. Click **Apply**, then **OK**.
9. In the list next to **Run**, pick **OStimVNStudio**.
10. Click **Run**.

The Studio opens in its own window. It keeps its files in `%LOCALAPPDATA%\OStimVN Studio`. It adds a mod to MO2 only
when you click **Install into MO2** (part 5).

## 3. First start

The first start has three short screens.

**1 Where is your game?** Started from MO2, the Studio already knows your MO2 and profile. Check that the profile is
the one you play, then click **Next**.

![The first screen: the MO2 instance and profile](images/studio/setup-where.webp)

**2 Scan your scenes.** Choose how many 3D previews to make:

- **Every installed scene**: the best choice. It can take several minutes and about 1 GB with big animation packs.
- **Base OStim scenes only**: quicker and smaller. Other scenes play with stand-ins.
- **No 3D previews**: only the list of scenes.

Click **Start scan** and wait until it finishes. The previews are made from your own game files. They stay on your
PC: don't share them.

![The scan screen with the three preview choices](images/studio/setup-scan.webp)

**3 Ready.** It shows how many scenes it found, and asks how you want to make your mod. This choice starts the guide
(next section).

![The Ready screen asks how you want to make your mod](images/studio/setup-ready.webp)

You can change all of this later with **Settings** at the top right of the Studio. **Rescan** there scans again,
for example after you install new animations.

## 4. Start the guide

The guide is a small card inside the Studio. It shows you what to click, one step at a time, and goes on by itself
when the step is done. It builds a real, small mod with you.

On the **Ready** screen, pick one:

- **By hand**: you write everything yourself in the Studio. Pick this if you are not sure.
- **With an AI assistant**: an AI app (for example OpenCode or Claude) writes the quest and the story, and you
  watch it appear in the Studio. You need an AI app and an account for it. See
  [Make a story mod with an AI agent](make-a-mod-with-an-agent.md).
- **Skip, just open the Studio**: no guide.

If you click **Open the Studio** instead, the Studio asks the same question when it opens.

![The home page with the guide's first step](images/studio/home-guide.webp)

In **By hand** the guide has you:

1. Create a mod (a name is enough).
2. Make a quest: someone the player talks to, a line to pick, and the reply.
3. Make a story: who is in it.
4. Pick the first scene (an animation).
5. Write two lines.
6. Add a choice with two answers.
7. Connect the story to the quest.
8. Play it in the Studio.
9. Export it as a mod.

The **With an AI assistant** guide is shorter: create a mod, connect your AI app, send it a ready-made request,
watch it work, then play, check and export.

The buttons on the card: **Resume later** hides the guide and keeps your place. **Exit tutorial** stops it.

To start the guide again, or to continue it, click **Guide** at the top right.

![The Guide button opens this window](images/studio/guide-button.webp)

## 5. Play it, export it, see it in game

1. **Play**: click **3 Play** at the top. Your story plays over the 3D preview, like in the game.
2. **Export**: click the mod's name at the top to open the **Mod** menu, then **Export as mod...**, then **Export**.
3. **Install into MO2**: in the same window, click **Install into MO2**. It makes a new mod and never overwrites
   another one.
4. In MO2, press **F5** to refresh. Tick your new mod in the left pane. If it has a quest, also tick its plugin in
   the right pane (**Plugins**).
5. In the game, talk to the person you picked and choose your line. The story starts.

OStim VN must be installed and enabled too.

## If something goes wrong

**"WebView2 is missing" when the Studio starts.** Windows needs the Microsoft Edge WebView2 Runtime. Click **OK** in
the message: the download page opens. Get the **Evergreen Bootstrapper**, run it, then start the Studio again.

**The Studio closes at once, or says it "could not start outside MO2's virtual file system".** Start
`OStimVNStudio.exe` by double-clicking it in its folder. It then finds your MO2 by itself. Or, in MO2's settings,
**Workarounds** tab, **Executables Blacklist**, add `msedgewebview2.exe`.

**"No scenes found yet" on the home page.** The scan found no OStim scenes. Click **Settings**, check **Game data**
(the right MO2 and profile, with OStim enabled), then click **Rescan**. In the first screen, an MO2 marked
"no OStim found" is the wrong one.

**No 3D previews (the scenes show as stand-ins or "no preview").**

- The scan says "No character skeleton ... was found": install XP32 Maximum Skeleton (or a mod that has the
  character skeleton), then **Settings** > **Rescan**.
- You picked **Base OStim scenes only** or **No 3D previews**: **Settings** > **Rescan** and pick
  **Every installed scene**.
- Some creatures have no preview. That is normal.
- The 3D view needs the internet. Without it, scenes show as placeholders.

**There is no Install into MO2 button.** The Studio does not know your MO2 mods folder (this happens when you skipped
the first screen). Click **Settings** > **Pick MO2 instance...**, or copy the exported folder into MO2's mods folder
by hand (the export window says how).

**Your story does not show in the game.** Check that OStim VN and your mod are ticked in MO2, and its plugin too if it
has one. The file `Documents\My Games\Skyrim Special Edition\SKSE\OStimVN.log` lists the stories it loaded.

## Licence for your stories

Your stories are yours, and OStim VN puts no licence on them. If you want one, a permissive Creative Commons licence works well: CC0 (public domain) or CC BY 4.0 (people may reuse your story if they credit you). The Studio does not add a licence to your packs.

## Next

- [Make a story mod with an AI agent](make-a-mod-with-an-agent.md): set up an AI app to write stories for you.
- [Write your first story, step by step](writing-stories.md): the full tutorial, with every part of a story.
- [Quests without code](quests.md): more about quests, journal entries and the lines people say.
- [Stories for another mod's quests](extend-a-mod.md): add stories to another mod's quests and characters.
- [The Studio as an MCP server](mcp.md): connect any AI app to the Studio.
- [Portraits with an image model](portraits.md) and [portrait packs](https://github.com/JognSkyrim43/ostimvn-core/blob/main/docs/packs.md): pictures for your characters.
- [Rewrite or translate as plain text](script-text.md): work on a story in an AI chat or a text editor.
- [Checker messages](errors.md): what a warning or error in the Studio means.
- [Review notes](review-notes.md): testers leave notes in Skyrim; turn them into a report and fix them in the Studio.
- [The Studio, in detail](modding.md#the-studio): every part of the app.
- [Docs map](https://github.com/JognSkyrim43/ostimvn-core/blob/main/docs/README.md): all the docs.
