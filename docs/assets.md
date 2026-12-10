# Making assets: props, wearable items, skin overlays, animations

For agents (and people) who add game assets to a story mod: a prop in the scene, a wearable item, a mark on the skin,
a new move. Read `AGENTS.md` first. Nothing here is done until you have seen it in game.

## 1. When to make an asset

- **Only for a beat that exists.** Make an asset because a beat needs it, never write a quest to justify a prop.
- **Text matches the screen.** If a line says the lantern glows, the lantern glows in that beat. Change the line or
  cut the asset when they disagree.
- **Count it.** A new kind of asset (a new overlay system, a new animation set) is a new mechanic in your release
  plan. A prop through an existing path (an equip object) is content.
- **Cheapest first.** An installed mesh or scene, then a new scene JSON over installed animations, then a new mesh,
  then a new animation clip.

## 2. Tools and rules

The stack is from https://wrong.systems/stack/ (sources at github.com/wrong-nebula). No Blender. Nothing paid. Tell
the user the name, source and size before any download.

| Tool | Use | Notes |
|---|---|---|
| Sculta | model a part from a text script | `npx -y sculta-3d eval --strict --out x.glb --render x.png script.sculta`. `#` starts a comment; an apostrophe in a comment breaks parsing. The CLI cannot `load()` meshes; use a small Node driver that preloads them |
| Hullyeah | clean a mesh for the game | `npx -y hullyeah-3d eval --strict --quantize --load raw.glb --out ready.glb script.hull`. Script steps: `weld`, `repair_non_manifold`, `fix_normals`, `decimate`, `uv_pack`, `bake_maps`, `assert watertight`. Its OBJ export has no normals, so take the GLB |
| Jolteon | path-traced previews | Rust; build from source with cargo. `jolteon render file.glb --mode pt --res WxH` |
| BoneDry | cross-check skin weights, play clips | Rust; build from source. It writes no NIF and drops UVs, so never ship its output |
| Outfit Studio | body fitting | GUI only; ask the user |

Build the Rust tools with `CARGO_TARGET_DIR` and `CARGO_HOME` on a big drive. Check flags with `--help` before use.
You also need a NIF reader/writer that clones a vanilla template, a DDS writer (Python with Pillow is enough) and
a plugin writer. Keep these scripts in your own mod workspace; this repo ships none of them.

## 3. Pipeline for a mesh asset

Work in a scratch folder, stage the mod folder there, install only the finished folder.

1. **Model in Sculta** in game units (about 1.43 cm each; Z up, +Y forward). Fit to the real target: dump the vanilla
   head or body to OBJ and model against it. Real-scale glasses come out about 25% too narrow, so judge by the render
   on the target.
2. **Clean in Hullyeah** (weld, watertight, decimate, UV pack, bake normal and ORM maps). One material is one part,
   and one part becomes one NIF shape.
3. **Build the NIF by cloning a vanilla template** (the shader, partition and bone data are kept, the geometry is
   replaced). Head props: clone a vanilla circlet, 100% weight on `NPC Head [Head]`. Male and female heads differ
   slightly, so make a separate NIF for each. Props on the pelvis: bone `NPC Pelvis [Pelv]` with the same rest pose
   as the installed body mesh. Match the NIF's partition id to the biped slot.
4. **Textures.** Uncompressed DDS with mips is fine for small props. BC compression needs `texconv`; report its source
   and size before downloading. Textures go in the same new mod folder.
5. **Check renders.** Convert the NIF to GLB with PNG copies of the textures, render with Jolteon on the target
   head or body. Look at every render, front, side and back, then fix and repeat.
6. **Plugin.** A small light (ESL) plugin with ARMO and ARMA records. houseCARL `create` can write it, but it has no
   `dry_run` and writes straight into the MO2 mods folder: back up first and never use `in_place=` without asking.
   Or write it with a script in staging and copy the folder in.
7. **Equip object**, so a beat can use `equip`: `SKSE/Plugins/OStim/equip objects/<name>.json` with `type` (the id the
   beat uses), `name`, `default` (two defaults of one type fight), `mod` (plugin file name) and `formid` (hex, without
   the load-order byte). The item must be non-playable and unused elsewhere (OStim's `equip objects README.txt`).
   The beat field is `equip` (`docs/reference.md`, section 9d); OStim removes the object at scene end.
8. **In-game check** (section 6).

**Biped slots.** OStim's own equip objects use slot 55. Pick a slot that worn outfits and other equip objects do not
use (houseCARL `records` on ARMO), or two items replace each other.

**Pitfall: invisible in game.** The NIF's dismember partition id must equal the ARMA/ARMO biped slot: partition 49
for slot 49. The engine draws only partitions whose slot is worn. The vanilla circlet template carries 142 (slot 42),
so a prop cloned from it onto slot 49 is equipped but never drawn. Symptom: the console says `GetEquipped` = 1 and
nothing shows. Check each NIF before you install it: list its shapes' partitions with your NIF script and compare
them with the plugin's slot, and have the plugin script run that check after writing. Set the partition in the
build config from the same slot value.

## 4. RaceMenu skin overlays

RaceMenu (skee64, the `NiOverride` Papyrus API) draws extra texture layers on the body. The facts below are from the
decompiled `NiOverride.psc`, two installed overlay mods' scripts and `skee64.ini` (read only).

- **Slots.** Nodes `Body [ovl0]` to `Body [ovl5]` (`iNumOverlays=6`), one spell slot `Body [SOvl0]`. Hands, Feet and
  Face have 3 each. Other mods share them: find an empty slot (key 9 reads `""` or
  `actors\character\overlays\default.dds`), fill from 0, and clear only your own paths.
- **Player only by default** (`bPlayerOnly=1`). For an NPC call `NiOverride.AddOverlays(actor)` when
  `HasOverlays(actor)` is false. Do not edit the user's ini.
- **Keys** on the node: `9` texture (String, index 0), `8` alpha (Float, -1), `7` tint (Int RGB, `0` none, -1), `0`
  emissive colour (Int, -1), `2` and `3` (Float, -1, set to `0.0` by both installed scripts). The emissive multiplier is
  probably key `1` (unverified). Then `NiOverride.ApplyNodeOverrides(actor)`.
- **Remove:** set key 9 to the default path, then `RemoveNodeOverride` for keys 9, 7, 0, 8, 2, 3.
- **The texture is in body UV space**, not a screen picture. To put a design on a spot, draw it in front-projected
  body coordinates and bake it through the body mesh's triangles into its UV layout (front-facing triangles, one
  affine map each), then save as DDS.
- **Cleanup** on every exit: story end, abort, save load, actor unload.
- **Never block in a native.** Fade or pulse from an update loop.

## 5. Animations

A Skyrim animation is a `.hkx` clip for one skeleton (XPMSSE). The behavior graph must know its event name before the
game can play it. Regenerate behaviors with Pandora (not FNIS) after adding an animation list: close MO2, back up,
rerun. OStim plays scenes, not clips: a scene JSON has `speeds` whose `animation` values are event names, plus `actors`
(`intendedSex`, tags), `actions`, `navigations` and `tags`. With OStim's "Intended sex only" on, a scene whose
`intendedSex` does not match the cast does not play.

**Cheap path first.** Write a new scene JSON that reuses installed animation ids: copy a scene that exists, change
`name`, `modpack`, the actors' `intendedSex` for the cast you need, and the `navigations`. Find scenes and their ids
with the Studio tools (`find_scenes`, `scene_info`). Preview poses without the game with `tools/anim-export.ps1`
(`AGENTS.md`, "UI iteration"). The copy keeps the base scene's offsets, so check alignment in game.

**New clips.** Keyframe them in a script (skeleton read from XPMSSE), preview with BoneDry or contact sheets, export
to Havok XML, then convert to a 64-bit SE `.hkx`: **to be filled in when the converter is chosen.** A clip must start
and end on OStim's idle pose or the actor pops. Not verified in game yet.

## 6. In-game check, per asset type

Run on the minimal profile first, then the full profile for looks. Open every screenshot yourself.

| Asset | Check |
|---|---|
| Wearable or prop | Shows on the named actor at the beat, on the right bone, for each body type that can wear it; no clipping with hair or outfit across the scene's poses and speeds; textures load; comes off at the scripted beat, at scene end and on abort; no other item is knocked off |
| Prop worn on the pelvis | Visible only without clothes and from below: test it that way with the free camera (`tfc`) |
| Effect or light | Visible in a screenshot, gone afterwards, nothing stuck after save and load |
| Skin overlay | Shows on the player and on an NPC; right place on the body; other mods' overlays untouched; removed on story end, abort and save load |
| New scene JSON | Plays with "Intended sex only" on, with no fallback, T-pose or idle; entry, moves between the new scenes and exit work; the text still matches |
| New clip | Starts and ends on the idle pose with no pop; the cue frame matches the effect |

Say what was checked in game and what was not.

**Where things go.** Every asset is a new mod folder, never an edit inside an existing one. Back up the MO2 profile
before installing and close MO2 while editing profile files. Log what you installed and how to undo it.
