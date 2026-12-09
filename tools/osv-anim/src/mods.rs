//! A read-only view of an MO2 instance: the enabled mods of a profile in priority order, and the
//! files they provide (the highest-priority mod wins a path several mods ship).

use color_eyre::{Result, eyre::WrapErr};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub struct Mod {
    pub name: String,
    pub dir: PathBuf,
    /// Lower-case file name -> lower-case paths relative to the mod folder (`meshes/...`).
    hkx_by_name: HashMap<String, Vec<String>>,
}

pub struct Instance {
    /// Lowest priority first (the reverse of `modlist.txt`).
    pub mods: Vec<Mod>,
    /// Lower-case path relative to a mod folder -> index of the winning mod.
    hkx_winner: HashMap<String, usize>,
    /// Lower-case scene id -> (winning mod, scene file).
    scenes: HashMap<String, (usize, PathBuf)>,
    /// FNIS lists: lower-case animation event -> actor folder (`werewolf`, `dlc02/scrib`) -> lower-case
    /// clip path relative to a mod folder. A higher-priority mod's list wins an event in a folder.
    fnis: HashMap<String, HashMap<String, String>>,
    /// Loose skeletons from outside the instance (`--vanilla`): lower-case path below that folder -> file.
    vanilla: HashMap<String, PathBuf>,
}

/// The actor folder of a path below `meshes/actors/` (`werewolf`, `dlc02/scrib`), up to `/animations`
/// or `/character assets*`. `character` for anything else.
pub fn actor_folder(rel: &str) -> String {
    let Some(rest) = rel.strip_prefix("meshes/actors/") else { return "character".into() };
    let mut parts = Vec::new();
    for part in rest.split('/') {
        if part == "animations" || part.starts_with("character assets") || part == "characterassets" || part.ends_with(".hkx") {
            break;
        }
        parts.push(part);
    }
    if parts.is_empty() { "character".into() } else { parts.join("/") }
}

/// Resolves `.` and `..` segments of a `/`-separated path.
fn normalize(path: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            p => out.push(p),
        }
    }
    out.join("/")
}

/// Reads an FNIS list: (event, clip file) per animation line. Lines are `<type> [-options] <event> <file.hkx> [objects]`.
fn fnis_lines(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with("'") {
            continue;
        }
        let tokens: Vec<&str> = line.split_whitespace().collect();
        let Some(at) = tokens.iter().position(|t| t.to_ascii_lowercase().ends_with(".hkx")) else { continue };
        if at < 2 || tokens[at - 1].starts_with('-') {
            continue;
        }
        out.push((tokens[at - 1].to_ascii_lowercase(), tokens[at].replace('\\', "/").to_ascii_lowercase()));
    }
    out
}

/// Enabled mods in `modlist.txt`, highest priority first. Separators are skipped.
pub fn enabled_mods(modlist: &Path) -> Result<Vec<String>> {
    let text = std::fs::read_to_string(modlist)
        .wrap_err_with(|| format!("reading {}", modlist.display()))?;
    Ok(text
        .lines()
        .filter_map(|line| line.trim_end_matches('\r').strip_prefix('+'))
        .filter(|name| !name.ends_with("_separator"))
        .map(str::to_owned)
        .collect())
}

fn walk(dir: &Path, base: &Path, out: &mut Vec<(String, PathBuf)>, ext: &str) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            walk(&path, base, out, ext);
        } else if path
            .extension()
            .is_some_and(|e| e.to_string_lossy().eq_ignore_ascii_case(ext))
        {
            let rel = path
                .strip_prefix(base)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/")
                .to_ascii_lowercase();
            out.push((rel, path));
        }
    }
}

impl Instance {
    pub fn load(mods_dir: &Path, modlist: &Path, vanilla_dir: Option<&Path>) -> Result<Self> {
        let mut names = enabled_mods(modlist)?;
        names.reverse();
        let layers = names.into_iter().map(|name| {
            let dir = mods_dir.join(&name);
            (name, dir)
        });
        Ok(Self::from_layers(layers.collect(), vanilla_dir))
    }

    /// The same view over any folders laid out like a game's `Data` (lowest priority first): an MO2 profile's mods,
    /// or one `Data` folder as the game (or a program MO2 runs in its virtual file system) sees it.
    pub fn from_layers(layers: Vec<(String, PathBuf)>, vanilla_dir: Option<&Path>) -> Self {
        let mut mods = Vec::new();
        let mut hkx_winner = HashMap::new();
        let mut scenes = HashMap::new();
        let mut fnis: HashMap<String, HashMap<String, String>> = HashMap::new();
        for (name, dir) in layers {
            if !dir.is_dir() {
                continue;
            }
            let index = mods.len();

            let mut files = Vec::new();
            let scene_dir = dir.join("SKSE").join("Plugins").join("OStim").join("scenes");
            walk(&scene_dir, &dir, &mut files, "json");
            for (_, path) in files.drain(..) {
                let id = path
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_ascii_lowercase())
                    .unwrap_or_default();
                scenes.insert(id, (index, path));
            }

            // OStim clips live anywhere under meshes (OStim's under meshes/actors, 0SA-era packs
            // under meshes/0SA).
            walk(&dir.join("meshes"), &dir, &mut files, "hkx");
            let mut hkx_by_name: HashMap<String, Vec<String>> = HashMap::new();
            for (rel, _) in files {
                let file = rel.rsplit('/').next().unwrap_or(&rel).to_owned();
                hkx_winner.insert(rel.clone(), index);
                hkx_by_name.entry(file).or_default().push(rel);
            }
            for rels in hkx_by_name.values_mut() {
                rels.sort();
            }

            // FNIS lists name the clip each animation event plays, per actor folder (creature packs
            // don't name their clips after the event).
            let mut lists = Vec::new();
            walk(&dir.join("meshes").join("actors"), &dir, &mut lists, "txt");
            for (rel, path) in lists {
                let file = rel.rsplit('/').next().unwrap_or(&rel);
                // FNIS lists, and the same format under another name (`ATT_<mod>_animlist.txt`)
                if !((file.starts_with("fnis_") && file.ends_with("_list.txt")) || file.ends_with("_animlist.txt")) {
                    continue;
                }
                let Some(list_dir) = rel.rsplit_once('/').map(|(d, _)| d.to_owned()) else { continue };
                let folder = actor_folder(&rel);
                let Ok(bytes) = std::fs::read(&path) else { continue };
                for (event, clip) in fnis_lines(&decode_text(&bytes)) {
                    fnis.entry(event).or_default().insert(folder.clone(), normalize(&format!("{list_dir}/{clip}")));
                }
            }
            mods.push(Mod {
                name,
                dir,
                hkx_by_name,
            });
        }
        let mut vanilla = HashMap::new();
        if let Some(v) = vanilla_dir {
            let mut files = Vec::new();
            walk(&v.join("meshes"), v, &mut files, "hkx");
            vanilla.extend(files);
        }
        Self {
            mods,
            hkx_winner,
            scenes,
            fnis,
            vanilla,
        }
    }

    /// The lower-case path of a file below the mod folder it is in (`meshes/actors/...`).
    pub fn rel_path(&self, path: &Path) -> Option<String> {
        self.mods.iter().find_map(|m| {
            path.strip_prefix(&m.dir).ok().map(|p| {
                p.components()
                    .map(|c| c.as_os_str().to_string_lossy().to_ascii_lowercase())
                    .collect::<Vec<_>>()
                    .join("/")
            })
        })
    }

    /// The winning scene file for an id, and the mod that provides it.
    pub fn scene(&self, id: &str) -> Option<(&Mod, &Path)> {
        self.scenes
            .get(&id.to_ascii_lowercase())
            .map(|(index, path)| (&self.mods[*index], path.as_path()))
    }

    /// Finds `file` (case-insensitive) under the scene mod's `meshes`, then returns the winning
    /// copy of that path across all mods. If the scene mod lacks it, the highest-priority mod
    /// that has a file of that name wins, and the second value says so.
    pub fn clip(&self, scene_mod: &Mod, file: &str) -> Option<(PathBuf, Option<String>)> {
        let file = file.to_ascii_lowercase();
        let resolve = |rel: &String| {
            let winner = &self.mods[self.hkx_winner[rel]];
            winner.dir.join(rel)
        };
        if let Some(rel) = scene_mod.hkx_by_name.get(&file).and_then(|r| r.first()) {
            return Some((resolve(rel), None));
        }
        self.mods.iter().rev().find_map(|m| {
            m.hkx_by_name
                .get(&file)
                .and_then(|r| r.first())
                .map(|rel| (resolve(rel), Some(m.name.clone())))
        })
    }

    /// A clip through the FNIS lists: the event's file in an `npc` actor's folder (`character`) or, for a
    /// creature, in a creature folder. Returns the winning file and its actor folder.
    pub fn clip_fnis(&self, event: &str, creature: bool) -> Option<(PathBuf, String)> {
        let by_folder = self.fnis.get(&event.to_ascii_lowercase())?;
        let mut folders: Vec<&String> = by_folder.keys().filter(|f| (f.as_str() != "character") == creature).collect();
        folders.sort();
        for folder in folders {
            let rel = &by_folder[folder];
            if let Some(&index) = self.hkx_winner.get(rel) {
                return Some((self.mods[index].dir.join(rel), folder.clone()));
            }
        }
        None
    }

    /// The skeleton of an actor folder: the winning loose `meshes/actors/<folder>/character assets*/skeleton.hkx`
    /// in the instance, else the same path in the `--vanilla` folder.
    pub fn skeleton(&self, folder: &str) -> Option<PathBuf> {
        let prefix = format!("meshes/actors/{folder}/");
        let pick = |rels: &mut Vec<&String>| {
            rels.retain(|r| {
                r.strip_prefix(&prefix).is_some_and(|rest| {
                    let mut it = rest.split('/');
                    let (d, f, end) = (it.next().unwrap_or(""), it.next().unwrap_or(""), it.next());
                    end.is_none() && (d.starts_with("character assets") || d == "characterassets") && f == "skeleton.hkx"
                })
            });
            rels.sort();
            rels.first().map(|r| (*r).clone())
        };
        if let Some(rel) = pick(&mut self.hkx_winner.keys().collect()) {
            return Some(self.mods[self.hkx_winner[&rel]].dir.join(rel));
        }
        pick(&mut self.vanilla.keys().collect()).map(|rel| self.vanilla[&rel].clone())
    }

    /// Looks up translation keys (`$key`, case-insensitive) in every enabled mod's
    /// `Interface/Translations/*_english.txt`. Only the asked-for keys are kept.
    pub fn translations(&self, keys: &HashSet<String>) -> HashMap<String, String> {
        let mut found = HashMap::new();
        for m in &self.mods {
            let dir = m.dir.join("Interface").join("Translations");
            let Ok(entries) = std::fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if !name.ends_with("_english.txt") {
                    continue;
                }
                let Ok(bytes) = std::fs::read(entry.path()) else {
                    continue;
                };
                for line in decode_text(&bytes).lines() {
                    let mut parts = line.splitn(2, '\t');
                    let key = parts.next().unwrap_or("").trim().to_ascii_lowercase();
                    if let (true, Some(value)) = (keys.contains(&key), parts.next()) {
                        found.insert(key, value.trim().to_owned());
                    }
                }
            }
        }
        found
    }
}

fn decode_text(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes))
            .into_owned()
    }
}
