// osv-anim: decodes OStim scene animations (Skyrim SE .hkx) into the OStim VN scene preview
// export (FORMAT.md). Copyright the OStim VN authors; GPL-3.0-or-later (see LICENSE). The Havok
// decoder in src/animation is vendored from mudcrab (GPL-3.0-or-later).

use color_eyre::{
    Result,
    eyre::{bail, eyre},
};
use osv_anim::animation;
use osv_anim::export::{self, ExportOptions, Sink, Source};
use std::collections::HashMap;
use std::path::PathBuf;

const USAGE: &str = "usage:
  osv-anim export (--mods <dir> --modlist <modlist.txt> | --data <Data dir>) --skeleton <skeleton.hkx> --scenes <ids.txt> --out <dir> [--vanilla <dir>]
  osv-anim probe <file.hkx>...";

fn main() -> Result<()> {
    color_eyre::install()?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("export") => export_cmd(&args[1..]),
        Some("probe") if args.len() > 1 => probe(&args[1..]),
        _ => {
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
    }
}

fn probe(files: &[String]) -> Result<()> {
    const NAMES: [&str; 6] = [
        "Polar32",
        "ThreeComp40",
        "ThreeComp48",
        "ThreeComp24",
        "Straight16",
        "Uncompressed",
    ];
    for file in files {
        let bytes = match std::fs::read(file) {
            Ok(bytes) => bytes,
            Err(e) => {
                println!("{file}: error: {e}");
                continue;
            }
        };
        animation::take_quat_stats();
        match animation::decode_clip(&bytes) {
            Ok(c) => {
                println!(
                    "{file}: clip {:.3} s, {} frames @ {:.2} fps, {} tracks (skeleton {:?})",
                    c.duration_seconds,
                    c.frame_count,
                    c.frames_per_second,
                    c.tracks.len(),
                    c.original_skeleton_name
                );
                for (name, s) in NAMES.iter().zip(animation::take_quat_stats()) {
                    if s.points > 0 {
                        println!(
                            "  rotations {name}: {} points, {} off the unit sphere, {} with a larger stored component",
                            s.points, s.off_sphere, s.not_largest
                        );
                    }
                }
            }
            Err(clip_error) => match animation::decode_skeleton(&bytes) {
                Ok(s) => println!("{file}: skeleton {:?}, {} bones", s.name, s.bone_names.len()),
                Err(_) => println!("{file}: error: {clip_error}"),
            },
        }
    }
    Ok(())
}

fn parse_export_args(args: &[String]) -> Result<ExportOptions> {
    let mut map = HashMap::new();
    let mut it = args.iter();
    while let Some(flag) = it.next() {
        let value = it.next().ok_or_else(|| eyre!("{flag} needs a value\n{USAGE}"))?;
        map.insert(flag.as_str(), PathBuf::from(value));
    }
    let data = map.remove("--data");
    let vanilla = map.remove("--vanilla");
    let mut take = |flag: &str| {
        map.remove(flag)
            .ok_or_else(|| eyre!("missing {flag}\n{USAGE}"))
    };
    let source = match data {
        Some(data) => Source::Layers(vec![("Data".into(), data)]),
        None => Source::Mo2 { mods: take("--mods")?, modlist: take("--modlist")? },
    };
    let skeleton = take("--skeleton")?;
    let list = take("--scenes")?;
    let out = take("--out")?;
    let scenes: Vec<String> = std::fs::read_to_string(&list)?.lines().map(str::to_owned).collect();
    if !scenes.iter().any(|l| !l.trim().is_empty() && !l.trim().starts_with('#')) {
        bail!("{} lists no scenes", list.display());
    }
    let parsed = ExportOptions {
        source,
        skeleton,
        scenes,
        out,
        vanilla,
    };
    if let Some(flag) = map.keys().next() {
        bail!("unknown option {flag}\n{USAGE}");
    }
    Ok(parsed)
}

struct Stderr;

impl Sink for Stderr {
    fn log(&mut self, line: &str) {
        eprintln!("{line}");
    }
}

fn export_cmd(args: &[String]) -> Result<()> {
    let opts = parse_export_args(args)?;
    export::export(&opts, &mut Stderr)?;
    Ok(())
}
