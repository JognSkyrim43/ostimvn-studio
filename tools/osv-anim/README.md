# osv-anim

Decodes OStim scene animations (Skyrim SE Havok 2010.2 64-bit `.hkx`) and writes the export the
scene preview (`view/dev/anim.html`) reads. The format is in [FORMAT.md](FORMAT.md).

## Usage

```
cargo build --release
osv-anim export (--mods <mods dir> --modlist <profile modlist.txt> | --data <Data dir>) --skeleton <skeleton.hkx> --scenes <ids.txt> --out <dir> [--vanilla <dir>]
osv-anim probe <file.hkx>...
```

- `export` reads the listed scene ids (one per line, `#` comments allowed) from the enabled mods of
  the profile (MO2 priority: the top line of `modlist.txt` wins), adds the transition scenes between
  them (a navigation target of a listed scene whose `destination` is listed), and writes
  `index.json` and `clips/<animation>_<n>.bin` (`n`: the actor's `animationIndex` in the scene file, else its
  slot). Navigations only point at exported scenes. `--data` reads one folder laid out like the game's `Data`
  instead (a Vortex install, or `Data` as a program run from MO2 sees it).
  Clips are bound to the skeleton by bone index (tracks past it are dropped and noted) and
  resampled to at most 30 fps. A clip that cannot be decoded is `null` with a note in `problems`.
  `--vanilla` is a folder of creature skeletons the instance has only in BSAs, extracted as loose files
  (`meshes/actors/...`); `tools\anim-export.ps1` passes `out\skeletons`.
- `probe` prints duration, frames and track count per clip (or the bone count of a skeleton), and
  checks the decoded rotation control points.

`tools\anim-export.ps1` runs the export with this instance's paths and `test-scenes.txt`.

The crate is a library too (`src/lib.rs`, `osv_anim::export::export` with a progress `Sink`): the OStim VN Studio app
(`studio-app/`) links it for its "Scan" step.

Supported rotation compressions: ThreeComp40 and ThreeComp48.

## License

GPL-3.0-or-later; see [LICENSE](LICENSE). This program is free software: you can redistribute it
and/or modify it under the terms of the GNU General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any later version. It is
distributed WITHOUT ANY WARRANTY.

The Havok decoder in `src/animation/` (classes.rs, packfile.rs, spline.rs, mod.rs) is vendored from
mudcrab (GPL-3.0-or-later), `crates/converter/src/animation/` at commit
`9464e9f7ae7e3acf8bc2a0cd4bcdefcea20fea81`. Local changes are marked `osv-anim:` in the source:
tracks past the skeleton no longer fail a clip, ThreeComp48 rotations (after HavokLib's
`Read48Quat`), and rotation checks for `probe`.
