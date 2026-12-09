// Vendored from mudcrab (https://github.com/Mudcrab-Team/mudcrab), licensed GPL-3.0-or-later (tools/osv-anim/LICENSE),
// path crates/converter/src/animation/mod.rs, commit 9464e9f7ae7e3acf8bc2a0cd4bcdefcea20fea81.
// Changes for osv-anim are marked "osv-anim:".

//! Decoding of Havok 2010.2 64-bit animation clips and skeletons.
//!
//! Only the Skyrim SE layout is supported: 64-bit pointers, three sections, and
//! `hk_2010.2.0-r1`. The decoded clip is plain data; GLB emission belongs to a later stage.

mod classes;
mod packfile;
mod spline;
// osv-anim: XML tagfile clips.
mod tagxml;
// osv-anim: rotation control point checks for `osv-anim probe`.
pub use spline::take_quat_stats;

use classes::{Binding, Skeleton, SplineAnimation};
use color_eyre::{
    Result,
    eyre::{ensure, eyre},
};
use packfile::Packfile;
use spline::Decoded;
use std::collections::BTreeSet;

#[derive(Debug, Clone, PartialEq)]
pub struct AnimationClip {
    /// The packfile carries no clip name, so this is empty. Callers set it from the asset path.
    pub name: String,
    pub original_skeleton_name: String,
    pub duration_seconds: f32,
    pub frame_count: u32,
    pub frames_per_second: f32,
    /// Indexed by track index.
    pub tracks: Vec<TransformTrack>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TransformTrack {
    /// Resolved through the binding map; identity when that map is empty.
    pub bone_index: u16,
    /// Filled in when decoded with a skeleton.
    pub bone_name: Option<String>,
    /// One sample per integer frame, `0..frame_count`.
    pub samples: Vec<TransformSample>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TransformSample {
    pub translation: [f32; 3],
    pub rotation: [f32; 4],
    pub scale: [f32; 3],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SkeletonBones {
    pub name: String,
    pub bone_names: Vec<String>,
    pub parent_indices: Vec<i16>,
    /// The first bone whose parent index is negative, if the skeleton declares a root.
    pub root_index: Option<usize>,
}

impl SkeletonBones {
    pub fn root_name(&self) -> Option<&str> {
        self.root_index
            .and_then(|index| self.bone_names.get(index))
            .map(String::as_str)
    }
}

/// Decodes a clip without a skeleton; every track keeps `bone_name = None`.
pub fn decode_clip(bytes: &[u8]) -> Result<AnimationClip> {
    decode(bytes, None)
}

/// Decodes a clip and names every track from the skeleton whose name matches the clip's
/// `originalSkeletonName`.
pub fn decode_clip_with_skeleton(bytes: &[u8], skeleton_bytes: &[u8]) -> Result<AnimationClip> {
    decode(bytes, Some(skeleton_bytes))
}

/// Decodes the first skeleton in a skeleton packfile.
pub fn decode_skeleton(bytes: &[u8]) -> Result<SkeletonBones> {
    let packfile = Packfile::parse(bytes)?;
    let skeletons = read_skeletons(&packfile)?;
    let skeleton = skeletons
        .first()
        .ok_or_else(|| eyre!("skeleton container has no skeletons"))?;
    Ok(skeleton_bones(skeleton))
}

/// How a clip's animated bones matched the bone names of the body it plays on.
/// Duplicate names and tracks whose target node is already claimed are skipped.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct BoneBindingReport {
    /// Tracks whose bone name matched a body node exactly.
    pub exact: usize,
    /// Tracks renamed to a node that differs only in case: `(clip name, body name)`.
    pub aliased: Vec<(String, String)>,
    /// Tracks that do not uniquely own a body node, sorted by clip name.
    pub skipped: Vec<String>,
}

impl BoneBindingReport {
    /// Number of tracks that address a body node after binding.
    pub fn bound(&self) -> usize {
        self.exact + self.aliased.len()
    }
}

/// Binds a decoded clip to the bone names of the body it will play on.
///
/// Exact names win. A name that matches exactly one body node once case is
/// ignored is rewritten to that node's spelling, which is how the attachment
/// bones are stored: `QUIVER`/`SHIELD`/`WEAPON` in `skeleton.nif` against
/// `Quiver`/`Shield`/`Weapon` in `skeleton.hkx`. A bone with no body node, or
/// with more than one case-insensitive candidate, is cleared and reported
/// rather than guessed at.
pub fn bind_clip_to_bones(
    clip: &mut AnimationClip,
    body_bone_names: &BTreeSet<String>,
) -> BoneBindingReport {
    let mut report = BoneBindingReport::default();
    let mut claimed = BTreeSet::new();

    // Reserve exact targets first so an alias earlier in clip order cannot take them.
    for track in &mut clip.tracks {
        let Some(name) = track.bone_name.as_ref() else {
            continue;
        };
        if !body_bone_names.contains(name) {
            continue;
        }
        if claimed.insert(name.clone()) {
            report.exact += 1;
        } else {
            report.skipped.push(name.clone());
            track.bone_name = None;
        }
    }

    for track in &mut clip.tracks {
        let Some(name) = track.bone_name.clone() else {
            continue;
        };
        if body_bone_names.contains(&name) {
            continue;
        }
        let folded = name.to_ascii_lowercase();
        let mut candidates = body_bone_names
            .iter()
            .filter(|body| body.to_ascii_lowercase() == folded);
        match (candidates.next(), candidates.next()) {
            (Some(only), None) if claimed.insert(only.clone()) => {
                track.bone_name = Some(only.clone());
                report.aliased.push((name, only.clone()));
            }
            _ => {
                track.bone_name = None;
                report.skipped.push(name);
            }
        }
    }

    report.aliased.sort();
    report.skipped.sort();
    report
}

fn decode(bytes: &[u8], skeleton_bytes: Option<&[u8]>) -> Result<AnimationClip> {
    // osv-anim: a clip saved as an XML tagfile goes through the same spline decoder.
    let (animation, binding, decoded) = if tagxml::is_tagfile(bytes) {
        let (animation, binding) = tagxml::read(bytes)?;
        finish_parts(animation, binding)?
    } else {
        let packfile = Packfile::parse(bytes)?;
        decode_parts(&packfile)?
    };

    let skeleton = match skeleton_bytes {
        Some(bytes) => {
            let skeleton_packfile = Packfile::parse(bytes)?;
            let skeletons = read_skeletons(&skeleton_packfile)?;
            Some(select_skeleton(&skeletons, &binding.original_skeleton_name)?.clone())
        }
        None => None,
    };

    build_clip(animation, binding, decoded, skeleton.as_ref())
}

fn decode_parts(packfile: &Packfile) -> Result<(SplineAnimation, Binding, Decoded)> {
    let container = animation_container(packfile)?;
    ensure!(
        container.animations.len() == 1,
        "expected one animation, found {}",
        container.animations.len()
    );
    ensure!(
        container.bindings.len() == 1,
        "expected one binding, found {}",
        container.bindings.len()
    );

    let animation_at = container.animations[0];
    let animation_object = packfile.object_at(animation_at)?;
    ensure!(
        animation_object.class == "hkaSplineCompressedAnimation",
        "animation is {}, only hkaSplineCompressedAnimation is supported",
        animation_object.class
    );
    let animation = classes::spline_animation(packfile, animation_at)?;

    let binding = classes::binding(packfile, container.bindings[0])?;
    ensure!(
        binding.animation == Some(animation_at),
        "binding points at {:?}, animation is at {animation_at:#x}",
        binding.animation
    );
    if animation.extracted_motion.is_some() {
        log::warn!("clip carries extracted motion; only its transform tracks are decoded");
    }
    finish_parts(animation, binding)
}

// osv-anim: the part shared by packfile and XML tagfile clips.
fn finish_parts(animation: SplineAnimation, mut binding: Binding) -> Result<(SplineAnimation, Binding, Decoded)> {

    let track_count = usize::try_from(animation.num_transform_tracks).map_err(|_| {
        eyre!(
            "clip has {} transform tracks",
            animation.num_transform_tracks
        )
    })?;
    if binding.transform_track_to_bone.is_empty() {
        binding.transform_track_to_bone = (0..track_count)
            .map(|index| {
                i16::try_from(index)
                    .map_err(|_| eyre!("track index {index} does not fit the binding map"))
            })
            .collect::<Result<Vec<_>>>()?;
    } else {
        ensure!(
            binding.transform_track_to_bone.len() == track_count,
            "binding maps {} tracks but the animation has {track_count}",
            binding.transform_track_to_bone.len()
        );
    }

    let decoded = Decoded::new(&animation)?;
    Ok((animation, binding, decoded))
}

fn build_clip(
    animation: SplineAnimation,
    binding: Binding,
    decoded: Decoded,
    skeleton: Option<&Skeleton>,
) -> Result<AnimationClip> {
    let frame_count = u32::try_from(animation.num_frames)
        .map_err(|_| eyre!("clip has {} frames", animation.num_frames))?;
    ensure!(frame_count > 0, "clip has no frames");
    ensure!(
        animation.duration.is_finite() && animation.duration >= 0.0,
        "clip duration {} is invalid",
        animation.duration
    );
    ensure!(
        animation.frame_duration.is_finite() && animation.frame_duration > 0.0,
        "clip frame duration {} is invalid",
        animation.frame_duration
    );

    let mut tracks = Vec::with_capacity(binding.transform_track_to_bone.len());
    for (track_index, &bone_index) in binding.transform_track_to_bone.iter().enumerate() {
        let bone_index = u16::try_from(bone_index)
            .map_err(|_| eyre!("track {track_index} has bone index {bone_index}"))?;
        let bone_name = match skeleton {
            // osv-anim: a track past the skeleton (a clip made on an extended skeleton) stays
            // unnamed instead of failing the whole clip.
            Some(skeleton) => skeleton.bone_names.get(usize::from(bone_index)).cloned(),
            None => None,
        };
        let samples = (0..frame_count as usize)
            .map(|frame| decoded.sample(track_index, frame))
            .collect();
        tracks.push(TransformTrack {
            bone_index,
            bone_name,
            samples,
        });
    }

    Ok(AnimationClip {
        name: String::new(),
        original_skeleton_name: binding.original_skeleton_name,
        duration_seconds: animation.duration,
        frame_count,
        frames_per_second: 1.0 / animation.frame_duration,
        tracks,
    })
}

fn animation_container(packfile: &Packfile) -> Result<classes::AnimationContainer> {
    let variants = classes::root_level_container(packfile)?;
    let variant = variants
        .iter()
        .find(|variant| variant.class_name == "hkaAnimationContainer")
        .ok_or_else(|| eyre!("packfile has no hkaAnimationContainer variant"))?;
    let at = variant
        .variant
        .ok_or_else(|| eyre!("hkaAnimationContainer variant is a null pointer"))?;
    classes::animation_container(packfile, at)
}

fn read_skeletons(packfile: &Packfile) -> Result<Vec<Skeleton>> {
    let container = animation_container(packfile)?;
    container
        .skeletons
        .iter()
        .map(|&at| classes::skeleton(packfile, at))
        .collect()
}

fn select_skeleton<'a>(skeletons: &'a [Skeleton], name: &str) -> Result<&'a Skeleton> {
    skeletons
        .iter()
        .find(|skeleton| skeleton.name == name)
        .ok_or_else(|| {
            let available: Vec<&str> = skeletons
                .iter()
                .map(|skeleton| skeleton.name.as_str())
                .collect();
            eyre!("clip names skeleton {name:?}, but the skeleton packfile has {available:?}")
        })
}

fn skeleton_bones(skeleton: &Skeleton) -> SkeletonBones {
    SkeletonBones {
        name: skeleton.name.clone(),
        bone_names: skeleton.bone_names.clone(),
        parent_indices: skeleton.parent_indices.clone(),
        root_index: skeleton
            .parent_indices
            .iter()
            .position(|&parent| parent < 0),
    }
}

// osv-anim: mudcrab's tests for this module are left out (they need mudcrab's NIF crate and retail data).
