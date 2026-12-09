//! A decoded clip bound to the export skeleton, resampled, and written as `OSVA` v2 (FORMAT.md).

use crate::animation::{self, AnimationClip, SkeletonBones};
use color_eyre::Result;
use std::path::Path;

pub const MAX_FPS: f32 = 20.0;

pub struct BoundClip {
    pub fps: f32,
    pub frame_count: usize,
    /// (bone index, per frame `[tx, ty, tz, qx, qy, qz, qw]`).
    pub tracks: Vec<(u16, Vec<[f32; 7]>)>,
    /// Notes for the scene's `problems` (dropped tracks, a different source skeleton).
    pub notes: Vec<String>,
}

/// `drawn`: the bones whose tracks are kept (`drawn_bones` or `creature_bones`).
pub fn load(path: &Path, skeleton: &SkeletonBones, drawn: &[bool]) -> Result<BoundClip> {
    let bytes = std::fs::read(path)?;
    let clip = animation::decode_clip(&bytes)?;
    Ok(bind(&clip, skeleton, drawn))
}

/// For a creature skeleton the preview draws every bone except helpers (magic nodes, cameras, weapon and
/// shield nodes); the stage has no per-creature body part list.
pub fn creature_bones(skeleton: &SkeletonBones) -> Vec<bool> {
    const SKIP: [&str; 7] = ["magicnode", "camera", "weapon", "shield", "quiver", "projectile", "magiceffect"];
    skeleton
        .bone_names
        .iter()
        .map(|n| {
            let n = n.to_ascii_lowercase();
            !SKIP.iter().any(|x| n.contains(x))
        })
        .collect()
}

/// The bones the preview draws (view/dev/studio/js/stage3d.js `BODY`) and their ancestors; other tracks
/// (fingers, weapons, cloth, ...) are left out of the export.
pub fn drawn_bones(skeleton: &SkeletonBones) -> Vec<bool> {
    const PARTS: [&str; 14] = ["Root", "COM", "Pelvis", "Spine", "Neck", "Head", "Clavicle", "UpperArm", "Forearm",
        "Hand", "Thigh", "Calf", "Foot", "Toe"];
    let body = |n: &str| !["MagicNode", "Twist", "Pauldron"].iter().any(|x| n.contains(x)) && PARTS.iter().any(|p| n.contains(p));
    let mut keep = vec![false; skeleton.bone_names.len()];
    for (i, name) in skeleton.bone_names.iter().enumerate() {
        if !body(name) {
            continue;
        }
        let mut b = i as i64;
        let mut guard = 0;
        while b >= 0 && (b as usize) < keep.len() && !keep[b as usize] && guard < 512 {
            keep[b as usize] = true;
            b = i64::from(skeleton.parent_indices[b as usize]);
            guard += 1;
        }
    }
    keep
}

fn bind(clip: &AnimationClip, skeleton: &SkeletonBones, drawn: &[bool]) -> BoundClip {
    let bones = skeleton.bone_names.len();
    let mut notes = Vec::new();
    if clip.original_skeleton_name != skeleton.name {
        notes.push(format!(
            "made for skeleton {:?}, bound to {:?} by bone index",
            clip.original_skeleton_name, skeleton.name
        ));
    }
    let mut seen = vec![false; bones];
    let mut kept = Vec::new();
    let (mut past, mut duplicate) = (0, 0);
    for track in &clip.tracks {
        let bone = usize::from(track.bone_index);
        if bone >= bones {
            past += 1;
        } else if std::mem::replace(&mut seen[bone], true) {
            duplicate += 1;
        } else if drawn.get(bone).copied().unwrap_or(false) {
            kept.push(track);
        }
    }
    if past > 0 {
        notes.push(format!(
            "{past} of {} tracks are past the {bones}-bone skeleton (an extended skeleton) and were dropped",
            clip.tracks.len()
        ));
    }
    if duplicate > 0 {
        notes.push(format!("{duplicate} tracks repeat a bone and were dropped"));
    }

    let source_fps = clip.frames_per_second;
    let source_frames = clip.frame_count as usize;
    let (fps, frame_count, positions): (f32, usize, Vec<f32>) =
        if source_fps <= MAX_FPS + 0.01 || source_frames < 2 {
            (
                source_fps,
                source_frames,
                (0..source_frames).map(|f| f as f32).collect(),
            )
        } else {
            let duration = (source_frames - 1) as f32 / source_fps;
            let count = (duration * MAX_FPS + 1e-3).floor() as usize + 1;
            let fps = (count - 1) as f32 / duration;
            let positions = (0..count)
                .map(|i| (i as f32 / fps * source_fps).min((source_frames - 1) as f32))
                .collect();
            (fps, count, positions)
        };

    let tracks = kept
        .into_iter()
        .map(|track| {
            let frames = positions
                .iter()
                .map(|&position| {
                    let low = position.floor() as usize;
                    let high = (low + 1).min(source_frames - 1);
                    let t = position - low as f32;
                    let a = &track.samples[low];
                    let b = &track.samples[high];
                    let mut out = [0.0; 7];
                    for i in 0..3 {
                        out[i] = a.translation[i] + (b.translation[i] - a.translation[i]) * t;
                    }
                    let dot: f32 = (0..4).map(|i| a.rotation[i] * b.rotation[i]).sum();
                    let sign = if dot < 0.0 { -1.0 } else { 1.0 };
                    let mut q = [0.0; 4];
                    for i in 0..4 {
                        q[i] = a.rotation[i] + (sign * b.rotation[i] - a.rotation[i]) * t;
                    }
                    let norm = q.iter().map(|v| v * v).sum::<f32>().sqrt();
                    for i in 0..4 {
                        out[3 + i] = if norm > 0.0 { q[i] / norm } else if i == 3 { 1.0 } else { 0.0 };
                    }
                    out
                })
                .collect();
            (track.bone_index, frames)
        })
        .collect();

    BoundClip {
        fps,
        frame_count,
        tracks,
        notes,
    }
}

/// OSVA v2: per track a translation scale and 16-bit values; a track that doesn't move is one frame.
pub fn write(clip: &BoundClip, path: &Path) -> Result<()> {
    let mut out = Vec::with_capacity(20 + clip.tracks.len() * (8 + clip.frame_count * 14));
    out.extend_from_slice(b"OSVA");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(clip.frame_count as u32).to_le_bytes());
    out.extend_from_slice(&clip.fps.to_le_bytes());
    out.extend_from_slice(&(clip.tracks.len() as u32).to_le_bytes());
    for (bone, frames) in &clip.tracks {
        let first = frames.first().copied().unwrap_or([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
        let constant = frames.iter().all(|f| {
            (0..3).all(|i| (f[i] - first[i]).abs() < 0.01) && (3..7).all(|i| (f[i] - first[i]).abs() < 1e-4)
        });
        let max_t = frames.iter().flat_map(|f| f[..3].iter()).fold(0.0f32, |m, v| m.max(v.abs()));
        let scale = if max_t > 0.0 { max_t / 32767.0 } else { 1.0 };
        out.extend_from_slice(&bone.to_le_bytes());
        out.push(u8::from(constant));
        out.push(0);
        out.extend_from_slice(&scale.to_le_bytes());
        let q16 = |v: f32| ((v.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes();
        for frame in if constant { &frames[..1.min(frames.len())] } else { &frames[..] } {
            for i in 0..3 {
                out.extend_from_slice(&(((frame[i] / scale).round().clamp(-32767.0, 32767.0)) as i16).to_le_bytes());
            }
            for i in 3..7 {
                out.extend_from_slice(&q16(frame[i]));
            }
        }
    }
    std::fs::write(path, out)?;
    Ok(())
}
