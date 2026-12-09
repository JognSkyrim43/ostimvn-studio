//! osv-anim: Havok XML tagfiles (`<hktagfile version="1">`, written by HCT / hkxcmd as text). Some
//! OStim packs ship their clips this way. Only what the spline decoder needs is read: the
//! `hkaSplineCompressedAnimation` object and the `hkaAnimationBinding`. Fields a tagfile leaves out
//! have their default (0, empty).

use super::classes::{Binding, SplineAnimation};
use color_eyre::{Result, eyre::eyre};

pub fn is_tagfile(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(256)];
    let text = String::from_utf8_lossy(head);
    let text = text.trim_start_matches('\u{feff}').trim_start();
    text.starts_with("<?xml") || text.starts_with("<hktagfile")
}

/// The body of the first `<object ... type="<ty>">` up to its `</object>`.
fn object<'a>(text: &'a str, ty: &str) -> Option<&'a str> {
    let key = format!("type=\"{ty}\"");
    let mut from = 0;
    while let Some(at) = text[from..].find("<object ") {
        let start = from + at;
        let open_end = start + text[start..].find('>')?;
        if text[start..open_end].contains(&key) {
            let end = open_end + text[open_end..].find("</object>")?;
            return Some(&text[open_end + 1..end]);
        }
        from = open_end;
    }
    None
}

/// The text inside `<tag name="<name>">...</tag>`, or None when the member is left out.
fn member<'a>(body: &'a str, tag: &str, name: &str) -> Option<&'a str> {
    let open = format!("<{tag} name=\"{name}\"");
    let at = body.find(&open)?;
    let rest = &body[at + open.len()..];
    let gt = rest.find('>')?;
    if rest[..gt].ends_with('/') {
        return Some("");
    }
    let inner = &rest[gt + 1..];
    let end = inner.find(&format!("</{tag}>"))?;
    Some(&inner[..end])
}

fn int(body: &str, name: &str) -> Result<i32> {
    match member(body, "int", name) {
        None => Ok(0),
        Some(t) => t.trim().parse().map_err(|e| eyre!("int {name}: {e}")),
    }
}

/// Reals are written as their bits (`x40a00000 <!-- 5.0 -->`) or as decimals.
fn real(body: &str, name: &str) -> Result<f32> {
    let Some(t) = member(body, "real", name) else { return Ok(0.0) };
    let t = t.split("<!--").next().unwrap_or("").trim();
    if let Some(hex) = t.strip_prefix('x') {
        let bits = u32::from_str_radix(hex, 16).map_err(|e| eyre!("real {name}: {e}"))?;
        Ok(f32::from_bits(bits))
    } else {
        t.parse().map_err(|e| eyre!("real {name}: {e}"))
    }
}

fn numbers<T: std::str::FromStr>(body: &str, name: &str) -> Result<Vec<T>> {
    let Some(t) = member(body, "array", name) else { return Ok(Vec::new()) };
    t.split_whitespace()
        .map(|v| v.parse::<T>().map_err(|_| eyre!("array {name}: bad value {v:?}")))
        .collect()
}

pub fn read(bytes: &[u8]) -> Result<(SplineAnimation, Binding)> {
    let text = String::from_utf8_lossy(bytes);
    let anim = object(&text, "hkaSplineCompressedAnimation").ok_or_else(|| {
        let other = ["hkaInterleavedUncompressedAnimation", "hkaDeltaCompressedAnimation", "hkaWaveletCompressedAnimation"]
            .into_iter()
            .find(|t| text.contains(&format!("type=\"{t}\"")));
        match other {
            Some(t) => eyre!("XML tagfile animation is {t}, only hkaSplineCompressedAnimation is supported"),
            None => eyre!("XML tagfile has no hkaSplineCompressedAnimation"),
        }
    })?;
    let data: Vec<u8> = numbers::<u8>(anim, "data")?;
    let animation = SplineAnimation {
        duration: real(anim, "duration")?,
        num_transform_tracks: int(anim, "numberOfTransformTracks")?,
        num_float_tracks: int(anim, "numberOfFloatTracks")?,
        // The decoder only logs extracted motion; it is not needed here.
        extracted_motion: None,
        num_frames: int(anim, "numFrames")?,
        num_blocks: int(anim, "numBlocks")?,
        max_frames_per_block: int(anim, "maxFramesPerBlock")?,
        frame_duration: real(anim, "frameDuration")?,
        block_offsets: numbers(anim, "blockOffsets")?,
        float_block_offsets: numbers(anim, "floatBlockOffsets")?,
        data,
        endian: int(anim, "endian")?,
    };
    let binding = match object(&text, "hkaAnimationBinding") {
        Some(b) => Binding {
            original_skeleton_name: member(b, "string", "originalSkeletonName").unwrap_or("").trim().to_owned(),
            animation: None,
            transform_track_to_bone: numbers(b, "transformTrackToBoneIndices")?,
        },
        None => Binding { original_skeleton_name: String::new(), animation: None, transform_track_to_bone: Vec::new() },
    };
    Ok((animation, binding))
}
