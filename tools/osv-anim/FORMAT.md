# osv-anim export format (clips v2)

`osv-anim export` writes a folder (default `out/anim/`, git-ignored) that the scene preview
(`view/dev/anim.html`) reads. All numbers little-endian. Units: Skyrim game units, Z-up.

## `index.json`

```json
{
  "version": 1,
  "generated": "2026-12-03T17:00:00Z",
  "skeleton": { "name": "NPC Root [Root]", "bones": [["NPC Root [Root]", -1], ["NPC COM [COM ]", 0]] },
  "skeletons": { "werewolf": { "name": "NPC Root [Root]", "bones": [["NPC Root [Root]", -1]] } },
  "scenes": {
    "OStim2PStandingApartMF": {
      "name": "Standing Apart",
      "pack": "OStim Standalone",
      "length": 4.0,
      "destination": null,
      "furniture": null,
      "actors": [ { "intendedSex": "male", "scale": 1.03 }, { "intendedSex": "female", "scale": 1.0 } ],
      "speeds": [ { "animation": "OStim2PStandingApartMF", "playbackSpeed": 1.0,
                    "clips": ["clips/OStim2PStandingApartMF_0.bin", "clips/OStim2PStandingApartMF_1.bin"] } ],
      "navigations": [ { "destination": "OStim2PStandingApartToHoldingMF", "description": "$ostim_nav_...", "priority": 0 } ],
      "problems": []
    }
  }
}
```

- `skeleton.bones`: `[name, parentIndex]` of the character skeleton (XPMSSE `skeleton.hkx`); the clips of
  people refer to these indices.
- `skeletons`: creature skeletons by actor folder (`werewolf`, `dlc02/scrib`: the path below `meshes/actors/`).
  An actor with `"skeleton": "<key>"` plays clips bound to `skeletons[key]`; actors without one use `skeleton`.
  Creature actors also carry their OStim `type`. Each creature skeleton is the winning loose
  `meshes/actors/<folder>/character assets*/skeleton.hkx` in the instance, else the same path in `--vanilla`
  (the game's BSA skeletons extracted to `out/skeletons`).
- `destination`: set on a transition scene (play its clip once, `length` seconds, then go to `destination`).
- `actors[i]` plays `speeds[s].clips[i]`: the file `<animation>_<n>.hkx` (OStim's naming) in the
  scene's mod, else the clip the FNIS lists (`meshes/actors/<folder>/animations/**/FNIS_*_List.txt`, or the
  same format named `*_animlist.txt`) give the
  animation event `<animation>_<n>`, from a creature folder for a creature slot and from `character`
  for a person. `n` is the scene file's `actors[i].animationIndex`, else `i` (creature scenes often swap them:
  the person in slot 0 plays `_1`). The clip file is named the same, so `clips[i]` may be `..._1.bin` for actor 0.
  A clip that could not be found or decoded is `null`, and `problems` says why.
- `navigations`: only edges whose destination is also in this export (the export is a closed subgraph).
- `furniture`: the scene's furniture type (`"bed"`, `"bench"`, ...) or null.

## `clips/<animation>_<actor>.bin`

```
u32  magic "OSVA" (0x4156534F)
u32  version (2; readers also take 1)
u32  frameCount
f32  fps
u32  trackCount
then trackCount times:
  u16 boneIndex (into skeleton.bones), u8 flags (bit 0: constant), u8 reserved (0)
  f32 translationScale
  N × (3 i16 translation, 4 i16 rotation)   N = 1 when constant, else frameCount
      translation = i16 × translationScale; rotation (qx qy qz qw) = i16 / 32767
```

Version 1 (older exports) had per track `u16 boneIndex, u16 reserved` and `frameCount × 7 f32`.

For people only the bones the preview draws (stage3d.js `BODY`) and their ancestors are exported; for creatures
every bone except helpers (magic nodes, cameras, weapon and shield nodes), and the preview draws all of them. Tracks whose bone is not
in the skeleton (clips made on an extended skeleton) are left out; `problems` on the scene notes how many were
dropped. Frames are resampled to at most 20 fps.

Source clips are Havok 2010.2 64-bit packfiles or XML tagfiles (`<hktagfile version="1">`, which some packs
ship); both must hold an `hkaSplineCompressedAnimation`.
