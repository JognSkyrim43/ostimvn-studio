// osv-anim: decodes OStim scene animations (Skyrim SE .hkx) into the OStim VN scene preview
// export (FORMAT.md). Copyright the OStim VN authors; GPL-3.0-or-later (see LICENSE). The Havok
// decoder in src/animation is vendored from mudcrab (GPL-3.0-or-later).
//
// The library half: the CLI (main.rs) and the OStim VN Studio app both call `export::export`.

#[allow(dead_code)]
pub mod animation;
pub mod clip;
pub mod export;
pub mod mods;
