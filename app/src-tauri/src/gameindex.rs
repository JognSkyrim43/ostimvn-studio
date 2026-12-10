//! The offline game index (as tools/lib/game-index.js): the characters (NPC_), places (LCTN) and quests (QUST, with
//! their stages' journal text and objectives) of the load order's plugins, and on request their dialogue (DIAL / INFO),
//! read from the plugin files without the game. Read only. `GET /api/studio/gamedata` answers the Studio MCP's
//! list_characters, find_places, find_quests and find_dialogue with it.
//!
//! Plugins: the profile's plugins.txt (enabled, "*") in loadorder.txt's order, after the official masters; each from
//! the highest layer that has it (MO2's overwrite, the enabled mods by priority, the game's Data folder). Localized
//! plugins read their names from Strings/<plugin>_<language>.(DL|IL)STRINGS, loose or in a BSA. A later plugin's
//! override wins a record. Each plugin's part is cached (`<state>/game-index.json`) by its size and time.

use crate::settings::Source;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

const VERSION: u64 = 1;
const OFFICIAL: [&str; 5] = ["skyrim.esm", "update.esm", "dawnguard.esm", "hearthfires.esm", "dragonborn.esm"];
/// The fixture the find tools answer from in mock mode.
pub const FIXTURE: &str = include_str!("../../../tools/lib/game-fixture.json");
const FIXTURE_NOTE: &str = "Demo data (the Studio mock)";

/// Where the plugins are: the layers (highest first), the profile folder (plugins.txt, loadorder.txt), the cache.
#[derive(Clone, PartialEq)]
pub struct Src {
    pub layers: Vec<PathBuf>,
    pub profile: Option<PathBuf>,
    pub cache: PathBuf,
    pub language: String,
}

/// The game's Data folder of an MO2 instance (ModOrganizer.ini's gamePath).
fn mo2_data(instance: &Path) -> Option<PathBuf> {
    let ini = if instance.is_dir() { instance.join("ModOrganizer.ini") } else { instance.to_path_buf() };
    let text = std::fs::read(&ini).ok()?;
    let m = crate::mo2::parse_ini(&String::from_utf8_lossy(&text));
    let g = m.get("general/gamepath").filter(|s| !s.is_empty())?;
    crate::util::path_ci(Path::new(g), &["Data"])
}

pub fn source_of(source: &Source, cache: &Path) -> Src {
    let mut layers = Vec::new();
    let profile;
    match source {
        Source::Data { data } => {
            layers.push(data.clone());
            // a game run outside MO2: the plugins.txt in the account's local app data
            profile = dirs::data_local_dir().map(|d| d.join("Skyrim Special Edition"));
        }
        Source::Mo2 { mods, modlist, instance, .. } => {
            let inst = instance.clone().or_else(|| mods.parent().map(Path::to_path_buf));
            if let Some(ow) = mods.parent().and_then(|p| crate::util::path_ci(p, &["overwrite"])) {
                layers.push(ow);
            }
            layers.extend(crate::gamedata::layers_of(source).0.into_iter().map(|(_, d)| d));
            if let Some(d) = inst.as_deref().and_then(mo2_data) {
                layers.push(d);
            }
            profile = modlist.parent().map(Path::to_path_buf);
        }
    }
    Src { layers, profile, cache: cache.to_path_buf(), language: "english".into() }
}

// ---------------------------------------------------------------- text

/// Windows-1252's 0x80..0x9F (the rest is Latin-1)
const W1252: [u16; 32] = [
    0x20AC, 0x81, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8D, 0x017D, 0x8F, 0x90, 0x2018, 0x2019, 0x201C,
    0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x9D, 0x017E, 0x0178,
];
/// A plugin or strings file's text: UTF-8 when valid, else Windows-1252 (English plugins); trailing zeros dropped.
fn decode(b: &[u8]) -> String {
    let mut n = b.len();
    while n > 0 && b[n - 1] == 0 {
        n -= 1;
    }
    let d = &b[..n];
    match std::str::from_utf8(d) {
        Ok(s) => s.to_owned(),
        Err(_) => d.iter().map(|&c| if (0x80..0xA0).contains(&c) { char::from_u32(W1252[(c - 0x80) as usize] as u32).unwrap_or('?') } else { c as char }).collect(),
    }
}
fn u16le(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([b[o], b[o + 1]])
}
fn u32le(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]])
}
fn hex6(n: u32) -> String {
    format!("{:06X}", n & 0xFFFFFF)
}

// ---------------------------------------------------------------- files and layers

fn read_at(f: &mut std::fs::File, pos: u64, len: usize) -> Vec<u8> {
    let mut b = vec![0u8; len];
    if f.seek(SeekFrom::Start(pos)).is_err() {
        return Vec::new();
    }
    let mut got = 0;
    while got < len {
        match f.read(&mut b[got..]) {
            Ok(0) | Err(_) => break,
            Ok(n) => got += n,
        }
    }
    b.truncate(got);
    b
}

struct Layer {
    files: HashMap<String, PathBuf>,
    strings: Option<PathBuf>,
}
fn layer(dir: &Path) -> Layer {
    let mut files = HashMap::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if e.file_type().is_ok_and(|t| t.is_file()) {
            files.insert(e.file_name().to_string_lossy().to_lowercase(), e.path());
        }
    }
    Layer { files, strings: crate::util::path_ci(dir, &["Strings"]) }
}

fn lines_of(f: &Path) -> Option<Vec<String>> {
    let t = std::fs::read(f).ok()?;
    Some(String::from_utf8_lossy(&t).lines().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty() && !l.starts_with('#')).collect())
}
/// The enabled plugins in load order (lower case): official masters, then plugins.txt in loadorder.txt's order.
fn load_order(profile: Option<&Path>, present: &HashSet<String>) -> Vec<String> {
    let mut out: Vec<String> = OFFICIAL.iter().filter(|p| present.contains(**p)).map(|p| p.to_string()).collect();
    let mut seen: HashSet<String> = out.iter().cloned().collect();
    let pt = profile.and_then(|p| lines_of(&p.join("plugins.txt")));
    let Some(pt) = pt else {
        let mut rest: Vec<String> = present.iter().filter(|p| !seen.contains(*p)).cloned().collect();
        rest.sort_by_key(|p| (!p.ends_with(".esm"), p.clone()));
        out.extend(rest);
        return out;
    };
    let enabled: Vec<String> = pt.iter().filter_map(|l| l.strip_prefix('*')).map(str::to_lowercase).collect();
    let en: HashSet<&String> = enabled.iter().collect();
    let order: Vec<String> = profile
        .and_then(|p| lines_of(&p.join("loadorder.txt")))
        .unwrap_or_else(|| pt.iter().map(|l| l.trim_start_matches('*').to_owned()).collect())
        .into_iter()
        .map(|l| l.to_lowercase())
        .collect();
    for p in order.iter().chain(enabled.iter()) {
        if en.contains(p) && present.contains(p) && seen.insert(p.clone()) {
            out.push(p.clone());
        }
    }
    out
}

// ---------------------------------------------------------------- BSA (v104 / v105) and LZ4

#[derive(Clone)]
struct BsaEntry {
    offset: u64,
    size: usize,
    compressed: bool,
    embed: bool,
    v105: bool,
}
fn bsa_dir(file: &Path) -> Option<HashMap<String, BsaEntry>> {
    let mut f = std::fs::File::open(file).ok()?;
    let h = read_at(&mut f, 0, 36);
    if h.len() < 36 || &h[0..4] != b"BSA\0" {
        return None;
    }
    let ver = u32le(&h, 4);
    let flags = u32le(&h, 12);
    let (n_folders, n_files) = (u32le(&h, 16) as usize, u32le(&h, 20) as usize);
    let (folder_names, file_names) = (u32le(&h, 24) as usize, u32le(&h, 28) as usize);
    let rec = if ver == 105 { 24 } else { 16 };
    let len = n_folders * rec + folder_names + n_folders + n_files * 16 + file_names;
    let d = read_at(&mut f, 36, len);
    if d.len() < len {
        return None;
    }
    let counts: Vec<usize> = (0..n_folders).map(|i| u32le(&d, i * rec + 8) as usize).collect();
    let mut o = n_folders * rec;
    let mut recs: Vec<(String, u32, u32)> = Vec::new();
    for c in counts {
        let mut folder = String::new();
        if flags & 1 != 0 {
            let n = d[o] as usize;
            folder = String::from_utf8_lossy(&d[o + 1..o + n]).trim_end_matches('\0').to_owned();
            o += 1 + n;
        }
        for _ in 0..c {
            recs.push((folder.clone(), u32le(&d, o + 8), u32le(&d, o + 12)));
            o += 16;
        }
    }
    let mut out = HashMap::new();
    if flags & 2 != 0 {
        let mut s = o;
        let mut i = 0;
        for p in o..d.len() {
            if i >= recs.len() {
                break;
            }
            if d[p] == 0 {
                let (folder, size, offset) = &recs[i];
                let name = format!("{}\\{}", folder, String::from_utf8_lossy(&d[s..p])).to_lowercase();
                out.insert(name, BsaEntry { offset: *offset as u64, size: (*size & 0x3FFF_FFFF) as usize, compressed: (flags & 4 != 0) != (*size & 0x4000_0000 != 0), embed: flags & 0x100 != 0, v105: ver == 105 });
                i += 1;
                s = p + 1;
            }
        }
    }
    Some(out)
}
fn lz4_block(src: &[u8], out: &mut Vec<u8>) {
    let mut ip = 0;
    while ip < src.len() {
        let tok = src[ip];
        ip += 1;
        let mut lit = (tok >> 4) as usize;
        if lit == 15 {
            while ip < src.len() {
                let b = src[ip];
                ip += 1;
                lit += b as usize;
                if b != 255 {
                    break;
                }
            }
        }
        let end = (ip + lit).min(src.len());
        out.extend_from_slice(&src[ip..end]);
        ip = end;
        if ip + 2 > src.len() {
            break;
        }
        let off = src[ip] as usize | ((src[ip + 1] as usize) << 8);
        ip += 2;
        let mut ml = (tok & 15) as usize;
        if ml == 15 {
            while ip < src.len() {
                let b = src[ip];
                ip += 1;
                ml += b as usize;
                if b != 255 {
                    break;
                }
            }
        }
        ml += 4;
        if off == 0 || off > out.len() {
            return;
        }
        let start = out.len() - off;
        for k in 0..ml {
            let c = out[start + k];
            out.push(c);
        }
    }
}
fn lz4_frame(src: &[u8]) -> Option<Vec<u8>> {
    if src.len() < 7 || u32le(src, 0) != 0x184D_2204 {
        return None;
    }
    let flg = src[4];
    let mut ip = 6 + if flg & 8 != 0 { 8 } else { 0 } + if flg & 1 != 0 { 4 } else { 0 } + 1;
    let mut out = Vec::new();
    while ip + 4 <= src.len() {
        let n = u32le(src, ip);
        ip += 4;
        if n == 0 {
            break;
        }
        let len = (n & 0x7FFF_FFFF) as usize;
        let blk = src.get(ip..ip + len)?;
        ip += len;
        if n & 0x8000_0000 != 0 {
            out.extend_from_slice(blk);
        } else {
            lz4_block(blk, &mut out);
        }
        if flg & 0x10 != 0 {
            ip += 4;
        }
    }
    Some(out)
}
fn inflate(b: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::ZlibDecoder::new(b).read_to_end(&mut out).ok()?;
    Some(out)
}
fn bsa_read(file: &Path, e: &BsaEntry) -> Option<Vec<u8>> {
    let mut f = std::fs::File::open(file).ok()?;
    let (mut pos, mut size) = (e.offset, e.size);
    if e.embed {
        let n = *read_at(&mut f, pos, 1).first()? as usize;
        pos += 1 + n as u64;
        size = size.checked_sub(1 + n)?;
    }
    let b = read_at(&mut f, pos, size);
    if !e.compressed {
        return Some(b);
    }
    if b.len() < 4 {
        return None;
    }
    if e.v105 { lz4_frame(&b[4..]) } else { inflate(&b[4..]) }
}

// ---------------------------------------------------------------- strings files

fn parse_strings(b: &[u8], kind: &str) -> HashMap<u32, String> {
    let mut map = HashMap::new();
    if b.len() < 8 {
        return map;
    }
    let n = u32le(b, 0) as usize;
    let base = 8 + n * 8;
    for i in 0..n {
        if 16 + i * 8 > b.len() {
            break;
        }
        let id = u32le(b, 8 + i * 8);
        let off = base + u32le(b, 12 + i * 8) as usize;
        if off >= b.len() {
            continue;
        }
        if kind == "strings" {
            let end = b[off..].iter().position(|&c| c == 0).map(|p| off + p).unwrap_or(b.len());
            map.insert(id, decode(&b[off..end]));
        } else if off + 4 <= b.len() {
            let len = u32le(b, off) as usize;
            let end = (off + 4 + len).min(b.len());
            map.insert(id, decode(&b[off + 4..end]));
        }
    }
    map
}

struct Indexer {
    layers: Vec<Layer>,
    language: String,
    bsas: HashMap<PathBuf, Option<HashMap<String, BsaEntry>>>,
}
impl Indexer {
    /// a localized plugin's [strings, dlstrings, ilstrings]
    fn strings_of(&mut self, plugin: &str) -> [HashMap<u32, String>; 3] {
        let lower = plugin.to_lowercase();
        let base = lower.trim_end_matches(".esm").trim_end_matches(".esp").trim_end_matches(".esl").to_owned();
        let mut out: [HashMap<u32, String>; 3] = Default::default();
        for (k, kind) in ["strings", "dlstrings", "ilstrings"].iter().enumerate() {
            let name = format!("{base}_{}.{kind}", self.language);
            let mut bytes: Option<Vec<u8>> = None;
            for li in 0..self.layers.len() {
                if let Some(f) = self.layers[li].strings.as_ref().and_then(|s| crate::util::path_ci(s, &[&name])) {
                    bytes = std::fs::read(f).ok();
                    if bytes.is_some() {
                        break;
                    }
                }
                let mut bsas: Vec<PathBuf> = self.layers[li].files.iter().filter(|(k, _)| k.ends_with(".bsa") && (k.starts_with(&base) || k.as_str() == "skyrim - interface.bsa")).map(|(_, p)| p.clone()).collect();
                bsas.sort();
                for b in bsas {
                    let dir = self.bsas.entry(b.clone()).or_insert_with(|| bsa_dir(&b)).clone();
                    if let Some(e) = dir.as_ref().and_then(|d| d.get(&format!("strings\\{name}"))) {
                        bytes = bsa_read(&b, e);
                        if bytes.is_some() {
                            break;
                        }
                    }
                }
                if bytes.is_some() {
                    break;
                }
            }
            if let Some(b) = bytes {
                out[k] = parse_strings(&b, kind);
            }
        }
        out
    }
}

// ---------------------------------------------------------------- plugin records

struct Sub<'a> {
    t: [u8; 4],
    d: &'a [u8],
}
fn subrecords(b: &[u8]) -> Vec<Sub<'_>> {
    let mut out = Vec::new();
    let (mut o, mut big) = (0usize, 0usize);
    while o + 6 <= b.len() {
        let t = [b[o], b[o + 1], b[o + 2], b[o + 3]];
        let mut size = u16le(b, o + 4) as usize;
        o += 6;
        if &t == b"XXXX" {
            if o + 4 <= b.len() {
                big = u32le(b, o) as usize;
            }
            o += size;
            continue;
        }
        if big != 0 {
            size = big;
            big = 0;
        }
        let end = (o + size).min(b.len());
        out.push(Sub { t, d: &b[o..end] });
        o = end;
    }
    out
}

/// every record in a group's bytes (nested groups walked): f(type, form id, its body, the topic it is under)
fn walk(buf: &[u8], parent: u32, f: &mut dyn FnMut(&[u8], u32, Vec<u8>, u32)) {
    let mut o = 0usize;
    while o + 24 <= buf.len() {
        let t = &buf[o..o + 4];
        let size = u32le(buf, o + 4) as usize;
        if t == b"GRUP" {
            let end = (o + size).min(buf.len());
            let label = u32le(buf, o + 8);
            let gtype = u32le(buf, o + 12);
            walk(&buf[o + 24..end], if gtype == 7 { label } else { parent }, f);
            o = end.max(o + 24);
            continue;
        }
        let flags = u32le(buf, o + 8);
        let fid = u32le(buf, o + 12);
        let end = (o + 24 + size).min(buf.len());
        let body = &buf[o + 24..end];
        let data = if flags & 0x40000 != 0 { if body.len() > 4 { inflate(&body[4..]).unwrap_or_default() } else { Vec::new() } } else { body.to_vec() };
        f(t, fid, data, parent);
        o = end;
    }
}

const GET_IS_ID: u16 = 72;
const GET_STAGE: u16 = 58;
const GET_IN_FACTION: u16 = 71;

impl Indexer {
    /// one plugin's part: { npcs, places, quests } (dialogue: { lines })
    fn read_plugin(&mut self, file: &Path, name: &str, dialogue: bool) -> Option<Value> {
        let mut fh = std::fs::File::open(file).ok()?;
        let total = fh.metadata().ok()?.len();
        let h = read_at(&mut fh, 0, 24);
        if h.len() < 24 || &h[0..4] != b"TES4" {
            return None;
        }
        let hsize = u32le(&h, 4) as usize;
        let localized = u32le(&h, 8) & 0x80 != 0;
        let hb = read_at(&mut fh, 24, hsize);
        let masters: Vec<String> = subrecords(&hb).iter().filter(|s| &s.t == b"MAST").map(|s| decode(s.d)).collect();
        let own = masters.len() as u32;
        let id_of = |fid: u32| -> String {
            let mi = fid >> 24;
            format!("{}|{}", if mi < own { masters[mi as usize].as_str() } else { name }, hex6(fid))
        };
        let want: &[&[u8; 4]] = if dialogue { &[b"DIAL"] } else { &[b"NPC_", b"LCTN", b"QUST"] };
        let mut groups: Vec<([u8; 4], Vec<u8>)> = Vec::new();
        let mut pos = 24 + hsize as u64;
        while pos + 24 <= total {
            let g = read_at(&mut fh, pos, 24);
            if g.len() < 24 || &g[0..4] != b"GRUP" {
                break;
            }
            let size = u32le(&g, 4) as u64;
            let label = [g[8], g[9], g[10], g[11]];
            if want.iter().any(|w| **w == label) {
                groups.push((label, read_at(&mut fh, pos + 24, size.saturating_sub(24) as usize)));
            }
            pos += size.max(24);
        }
        let mut strings: Option<[HashMap<u32, String>; 3]> = None;
        let mut lstr = |me: &mut Indexer, s: Option<&Sub>, prefer: usize| -> String {
            let Some(s) = s else { return String::new() };
            if !localized {
                return decode(s.d);
            }
            if s.d.len() < 4 {
                return String::new();
            }
            let id = u32le(s.d, 0);
            if id == 0 {
                return String::new();
            }
            let st = strings.get_or_insert_with(|| me.strings_of(name));
            st[prefer].get(&id).or_else(|| st[0].get(&id)).or_else(|| st[1].get(&id)).or_else(|| st[2].get(&id)).cloned().unwrap_or_default()
        };
        let first = |subs: &[Sub], t: &[u8; 4]| -> Option<usize> { subs.iter().position(|s| &s.t == t) };
        let zs = |subs: &[Sub], t: &[u8; 4]| -> String { subs.iter().find(|s| &s.t == t).map(|s| decode(s.d)).unwrap_or_default() };
        if dialogue {
            let mut lines: Vec<Value> = Vec::new();
            let mut topics: HashMap<u32, (String, String, String)> = HashMap::new();
            for (_, buf) in &groups {
                let mut recs: Vec<(Vec<u8>, u32, Vec<u8>, u32)> = Vec::new();
                walk(buf, 0, &mut |t, fid, data, parent| recs.push((t.to_vec(), fid, data, parent)));
                for (t, fid, data, parent) in recs {
                    let subs = subrecords(&data);
                    if t == b"DIAL" {
                        let topic = lstr(self, first(&subs, b"FULL").map(|i| &subs[i]), 0);
                        let quest = subs.iter().find(|s| &s.t == b"QNAM").filter(|s| s.d.len() >= 4 && u32le(s.d, 0) != 0).map(|s| id_of(u32le(s.d, 0))).unwrap_or_default();
                        topics.insert(fid, (topic, quest, zs(&subs, b"EDID")));
                        continue;
                    }
                    if t != b"INFO" {
                        continue;
                    }
                    let (mut speakers, mut factions, mut stages, mut texts) = (Vec::<String>::new(), Vec::<String>::new(), Vec::<Value>::new(), Vec::<String>::new());
                    let mut prompt = String::new();
                    for s in &subs {
                        match &s.t {
                            b"NAM1" => {
                                let x = lstr(self, Some(s), 2);
                                if !x.trim().is_empty() {
                                    texts.push(x);
                                }
                            }
                            b"RNAM" => prompt = lstr(self, Some(s), 0),
                            b"ANAM" if s.d.len() >= 4 && u32le(s.d, 0) != 0 => speakers.push(id_of(u32le(s.d, 0))),
                            b"CTDA" if s.d.len() >= 16 => {
                                let (fun, p1, op) = (u16le(s.d, 8), u32le(s.d, 12), s.d[0] & 0xE0);
                                let val = f32::from_le_bytes([s.d[4], s.d[5], s.d[6], s.d[7]]);
                                if fun == GET_IS_ID && p1 != 0 && val == 1.0 && op == 0 {
                                    speakers.push(id_of(p1));
                                } else if fun == GET_IN_FACTION && p1 != 0 && val == 1.0 && op == 0 {
                                    factions.push(id_of(p1));
                                } else if fun == GET_STAGE && p1 != 0 {
                                    let ops = match op { 0x20 => "!=", 0x40 => ">", 0x60 => ">=", 0x80 => "<", 0xA0 => "<=", _ => "==" };
                                    stages.push(json!({ "quest": id_of(p1), "op": ops, "value": val }));
                                }
                            }
                            _ => {}
                        }
                    }
                    if texts.is_empty() {
                        continue;
                    }
                    let mut seen = HashSet::new();
                    speakers.retain(|x| seen.insert(x.clone()));
                    let (topic, quest, edid) = topics.get(&parent).cloned().unwrap_or_default();
                    let mut l = json!({ "id": id_of(fid), "plugin": name, "topic": topic, "topicEdid": edid, "quest": quest, "speakers": speakers, "text": texts.join(" ") });
                    if !prompt.is_empty() {
                        l["prompt"] = json!(prompt);
                    }
                    if !factions.is_empty() {
                        l["factions"] = json!(factions);
                    }
                    if !stages.is_empty() {
                        l["stages"] = json!(stages);
                    }
                    lines.push(l);
                }
            }
            return Some(json!({ "lines": lines }));
        }
        let (mut npcs, mut places, mut quests) = (Vec::new(), Vec::new(), Vec::new());
        for (label, buf) in &groups {
            let mut recs: Vec<(u32, Vec<u8>)> = Vec::new();
            walk(buf, 0, &mut |t, fid, data, _| {
                if t == label {
                    recs.push((fid, data));
                }
            });
            for (fid, data) in recs {
                let subs = subrecords(&data);
                let id = id_of(fid);
                let edid = zs(&subs, b"EDID");
                let full = lstr(self, first(&subs, b"FULL").map(|i| &subs[i]), 0);
                match label {
                    b"NPC_" => {
                        let fl = subs.iter().find(|s| &s.t == b"ACBS" && s.d.len() >= 4).map(|s| u32le(s.d, 0)).unwrap_or(0);
                        let race = subs.iter().find(|s| &s.t == b"RNAM" && s.d.len() >= 4).map(|s| id_of(u32le(s.d, 0))).unwrap_or_default();
                        npcs.push(json!({ "id": id, "edid": edid, "name": full, "female": fl & 1 != 0, "unique": fl & 0x20 != 0, "race": race }));
                    }
                    b"LCTN" => places.push(json!({ "id": id, "edid": edid, "name": full })),
                    _ => {
                        let (mut stages, mut objectives): (Vec<Value>, Vec<Value>) = (Vec::new(), Vec::new());
                        let mut section = 0;
                        for s in &subs {
                            match &s.t {
                                b"INDX" if s.d.len() >= 2 => {
                                    stages.push(json!({ "stage": u16le(s.d, 0), "journal": [] }));
                                    section = 2;
                                }
                                b"CNAM" if section == 2 => {
                                    let t = lstr(self, Some(s), 1);
                                    if !t.trim().is_empty() {
                                        if let Some(Value::Array(j)) = stages.last_mut().and_then(|x| x.get_mut("journal")) {
                                            j.push(json!(t));
                                        }
                                    }
                                }
                                b"QOBJ" if s.d.len() >= 2 => {
                                    objectives.push(json!({ "index": u16le(s.d, 0), "text": "" }));
                                    section = 3;
                                }
                                b"NNAM" if section == 3 => {
                                    let t = lstr(self, Some(s), 0);
                                    if let Some(o) = objectives.last_mut() {
                                        o["text"] = json!(t);
                                    }
                                }
                                b"ANAM" | b"ALST" | b"ALLS" => section = 5,
                                _ => {}
                            }
                        }
                        quests.push(json!({ "id": id, "edid": edid, "name": full, "stages": stages, "objectives": objectives }));
                    }
                }
            }
        }
        Some(json!({ "npcs": npcs, "places": places, "quests": quests }))
    }
}

// ---------------------------------------------------------------- the index

/// The merged index: { plugins, npcs, places, quests } (dialogue: { plugins, lines }).
pub fn build(src: &Src, dialogue: bool) -> Value {
    let layers: Vec<Layer> = src.layers.iter().map(|d| layer(d)).collect();
    let mut wherefrom: HashMap<String, PathBuf> = HashMap::new();
    for l in &layers {
        for (k, f) in &l.files {
            if (k.ends_with(".esm") || k.ends_with(".esp") || k.ends_with(".esl")) && !wherefrom.contains_key(k) {
                wherefrom.insert(k.clone(), f.clone());
            }
        }
    }
    let order = load_order(src.profile.as_deref(), &wherefrom.keys().cloned().collect());
    let cache_file = src.cache.join(if dialogue { "game-dialogue.json" } else { "game-index.json" });
    let mut cache: Value = std::fs::read(&cache_file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
    if cache.get("version").and_then(Value::as_u64) != Some(VERSION) || cache.get("language").and_then(Value::as_str) != Some(src.language.as_str()) {
        cache = json!({ "version": VERSION, "language": src.language, "plugins": {} });
    }
    let mut ix = Indexer { layers, language: src.language.clone(), bsas: HashMap::new() };
    let mut parts: Vec<(String, Value)> = Vec::new();
    let mut read = 0;
    for low in &order {
        let file = &wherefrom[low];
        let Ok(md) = std::fs::metadata(file) else { continue };
        let ms = md.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|t| t.as_millis() as u64).unwrap_or(0);
        let key = format!("{}|{}", md.len(), ms);
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let hit = cache["plugins"].get(low).filter(|c| c.get("key").and_then(Value::as_str) == Some(key.as_str())).and_then(|c| c.get("data")).cloned();
        let part = match hit {
            Some(p) => p,
            None => {
                read += 1;
                let p = ix.read_plugin(file, &name, dialogue).unwrap_or(json!({}));
                cache["plugins"][low.as_str()] = json!({ "key": key, "data": p });
                p
            }
        };
        parts.push((name, part));
    }
    if let Some(m) = cache["plugins"].as_object_mut() {
        m.retain(|k, _| wherefrom.contains_key(k));
    }
    if read > 0 {
        let _ = std::fs::create_dir_all(&src.cache);
        let _ = std::fs::write(&cache_file, serde_json::to_vec(&cache).unwrap_or_default());
    }
    let plugins: Vec<&String> = parts.iter().map(|(n, _)| n).collect();
    if dialogue {
        let lines: Vec<Value> = parts.iter().flat_map(|(_, p)| p.get("lines").and_then(Value::as_array).cloned().unwrap_or_default()).collect();
        return json!({ "plugins": plugins, "lines": lines });
    }
    // later plugins win a record; an override keeps the name (and the journal) it doesn't change
    let merge = |kind: &str| -> Vec<Value> {
        let mut m: HashMap<String, usize> = HashMap::new();
        let mut out: Vec<Value> = Vec::new();
        for (n, p) in &parts {
            for r in p.get(kind).and_then(Value::as_array).into_iter().flatten() {
                let id = r["id"].as_str().unwrap_or("").to_owned();
                let mut v = r.clone();
                match m.get(&id.to_lowercase()) {
                    Some(&i) => {
                        let was = out[i].clone();
                        v["plugin"] = was["plugin"].clone();
                        if v["name"].as_str().unwrap_or("").is_empty() {
                            v["name"] = was["name"].clone();
                        }
                        if kind == "quests" && !v["stages"].as_array().into_iter().flatten().any(|s| s["journal"].as_array().is_some_and(|j| !j.is_empty())) {
                            v["stages"] = was["stages"].clone();
                        }
                        v["by"] = json!(n);
                        out[i] = v;
                    }
                    None => {
                        v["plugin"] = json!(id.split('|').next().unwrap_or(""));
                        v["by"] = json!(n);
                        m.insert(id.to_lowercase(), out.len());
                        out.push(v);
                    }
                }
            }
        }
        out
    };
    json!({ "plugins": plugins, "npcs": merge("npcs"), "places": merge("places"), "quests": merge("quests") })
}

// ---------------------------------------------------------------- queries

fn norm(s: &str) -> String {
    let mut out = String::new();
    let mut sp = false;
    for c in s.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() || c == '|' {
            out.push(c);
            sp = false;
        } else if !sp && !out.is_empty() {
            out.push(' ');
            sp = true;
        }
    }
    out.trim().to_owned()
}
/// loose match: every word of q in the name or editor id (or the id itself); a score, 0 = no match
fn score(r: &Value, q: &str) -> i64 {
    if q.is_empty() {
        return 1;
    }
    let (n, e) = (norm(r["name"].as_str().unwrap_or("")), norm(r["edid"].as_str().unwrap_or("")));
    let qq = norm(q);
    if r["id"].as_str().unwrap_or("").eq_ignore_ascii_case(q.trim()) {
        return 100;
    }
    if n == qq {
        return 90;
    }
    if e == qq.replace(' ', "") {
        return 80;
    }
    let hay = format!("{n} {e}");
    let words: Vec<&str> = qq.split(' ').filter(|w| !w.is_empty()).collect();
    if !words.iter().all(|w| hay.contains(w)) {
        return 0;
    }
    (if n.starts_with(&qq) { 60 } else { 40 }) + if words.iter().all(|w| n.contains(w)) { 10 } else { 0 }
}
fn find(list: &[Value], q: &str, limit: usize, extra: &dyn Fn(&Value) -> i64) -> Vec<Value> {
    let mut hits: Vec<(i64, &Value)> = list
        .iter()
        .filter_map(|r| {
            let s = score(r, q);
            (s > 0 && (!q.is_empty() || !r["name"].as_str().unwrap_or("").is_empty())).then(|| (s + extra(r), r))
        })
        .collect();
    hits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1["name"].as_str().unwrap_or("").cmp(b.1["name"].as_str().unwrap_or(""))));
    hits.into_iter().take(limit).map(|(_, r)| r.clone()).collect()
}
fn official(id: &str) -> bool {
    let p = id.split('|').next().unwrap_or("").to_lowercase();
    OFFICIAL.contains(&p.as_str())
}
fn dialogue_query(lines: &[Value], a: &Query) -> Value {
    let words: Vec<String> = norm(&a.query).split(' ').filter(|w| !w.is_empty()).map(str::to_owned).collect();
    let has = |l: &Value| -> bool {
        (a.npc.is_empty() || l["speakers"].as_array().into_iter().flatten().any(|s| s.as_str().unwrap_or("").eq_ignore_ascii_case(&a.npc)))
            && (a.quest.is_empty() || l["quest"].as_str().unwrap_or("").eq_ignore_ascii_case(&a.quest))
            && (words.is_empty() || {
                let t = norm(&format!("{} {} {}", l["text"].as_str().unwrap_or(""), l["topic"].as_str().unwrap_or(""), l["prompt"].as_str().unwrap_or("")));
                words.iter().all(|w| t.contains(w.as_str()))
            })
    };
    let mut hits: Vec<&Value> = lines.iter().filter(|l| has(l)).collect();
    if !a.first.is_empty() {
        let mine = |l: &&Value| l["plugin"].as_str().unwrap_or("").eq_ignore_ascii_case(&a.first);
        let (x, y): (Vec<&Value>, Vec<&Value>) = hits.into_iter().partition(mine);
        hits = x.into_iter().chain(y).collect();
    }
    json!({ "total": hits.len(), "lines": hits.into_iter().take(a.limit).cloned().collect::<Vec<_>>() })
}

/// One find query: kind "npc" | "place" | "quest" | "dialogue".
pub struct Query {
    pub kind: String,
    pub query: String,
    pub npc: String,
    pub quest: String,
    pub first: String,
    pub limit: usize,
}

/// The index kept in memory (rebuilt from the cache after two minutes: a changed plugin is read again).
#[derive(Default)]
pub struct Cache {
    index: Option<(Src, Instant, Value)>,
    dialogue: Option<(Src, Instant, Value)>,
}
const KEEP: Duration = Duration::from_secs(120);

/// `src` None: the explicitly requested demo fixture. -> { source, list } or an error.
pub fn query(cache: &mut Cache, src: Option<&Src>, a: &Query) -> Result<Value, String> {
    match src {
        None => {
            let fixture: Value = serde_json::from_str(FIXTURE).unwrap_or(Value::Null);
            answer(&fixture, "dialogue", FIXTURE_NOTE.to_owned(), None, a)
        }
        Some(s) => {
            let slot = if a.kind == "dialogue" { &mut cache.dialogue } else { &mut cache.index };
            if !slot.as_ref().is_some_and(|(x, t, _)| x == s && t.elapsed() < KEEP) {
                *slot = Some((s.clone(), Instant::now(), build(s, a.kind == "dialogue")));
            }
            let v = &slot.as_ref().unwrap().2;
            let n = v["plugins"].as_array().map(Vec::len).unwrap_or(0);
            if n == 0 {
                return Err("No enabled plugins could be read. Check the game source and load order in Studio Settings.".into());
            }
            answer(v, "lines", format!("the load order's plugins ({n}, read offline)"), None, a)
        }
    }
}

/// One query over an index already read (the load order's, the fixture's, or a game snapshot's game-index.json /
/// game-dialogue.json): `lines` names the index's list of dialogue lines.
pub fn answer(ix: &Value, lines: &str, source: String, warning: Option<String>, a: &Query) -> Result<Value, String> {
    let list = |k: &str| ix.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let mut out = match a.kind.as_str() {
        "dialogue" => dialogue_query(list(lines), a),
        "npc" => {
            let q = a.query.trim();
            let npcs = list("npcs");
            let mut hits = if q.contains('|') {
                let id = q.to_lowercase();
                npcs.iter().find(|r| r["id"].as_str().is_some_and(|i| i.to_lowercase() == id)).cloned().into_iter().collect()
            } else {
                find(npcs, q, a.limit, &|r| (if r["unique"].as_bool() == Some(true) { 5 } else { 0 }) + if official(r["id"].as_str().unwrap_or("")) { 3 } else { 0 })
            };
            for npc in &mut hits {
                if npc["name"].as_str().unwrap_or("").is_empty() {
                    npc["name"] = json!(npc["edid"].as_str().filter(|s| !s.is_empty()).or_else(|| npc["id"].as_str()));
                }
            }
            json!({ "list": hits })
        }
        "place" => json!({ "list": find(list("places"), &a.query, a.limit, &|_| 0) }),
        "quest" => json!({ "list": find(list("quests"), &a.query, a.limit, &|r| if r["stages"].as_array().into_iter().flatten().any(|s| s["journal"].as_array().is_some_and(|j| !j.is_empty())) { 5 } else { 0 }) }),
        k => return Err(format!("kind '{k}' is not npc, place, quest or dialogue")),
    };
    if let Some(m) = out.as_object_mut() {
        let mut o = Map::new();
        o.insert("source".into(), json!(source));
        if let Some(w) = warning {
            o.insert("warning".into(), json!(w));
        }
        o.extend(std::mem::take(m));
        return Ok(Value::Object(o));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(kind: &str, query: &str) -> Query {
        Query { kind: kind.into(), query: query.into(), npc: String::new(), quest: String::new(), first: String::new(), limit: 10 }
    }

    #[test]
    fn the_fixture_answers_without_a_load_order() {
        let mut c = Cache::default();
        let r = query(&mut c, None, &q("npc", "camilla")).unwrap();
        assert_eq!(r["list"][0]["id"], "Skyrim.esm|01347B");
        let r = query(&mut c, None, &q("place", "jorrvaskr")).unwrap();
        assert_eq!(r["list"][0]["id"], "Skyrim.esm|01F877");
        let r = query(&mut c, None, &q("quest", "golden claw")).unwrap();
        assert_eq!(r["list"][0]["id"], "Skyrim.esm|039645");
        let mut d = q("dialogue", "");
        d.npc = "Skyrim.esm|01347B".into();
        let r = query(&mut c, None, &d).unwrap();
        assert_eq!(r["total"], 2);
        assert!(query(&mut c, None, &q("cat", "")).is_err());
    }

    /// The machine's own load order (MO2_MODS + MO2_MODLIST): `cargo test -- --ignored real_load_order`
    #[test]
    #[ignore]
    fn real_load_order() {
        let (Ok(mods), Ok(modlist)) = (std::env::var("MO2_MODS"), std::env::var("MO2_MODLIST")) else { return };
        let d = tempfile::tempdir().unwrap();
        let src = source_of(&Source::Mo2 { mods: mods.into(), modlist: modlist.into(), instance: None, profile: None }, d.path());
        let mut c = Cache::default();
        let t = Instant::now();
        let r = query(&mut c, Some(&src), &q("npc", "camilla")).unwrap();
        eprintln!("{} ms, {}", t.elapsed().as_millis(), r["source"]);
        assert_eq!(r["list"][0]["name"], "Camilla Valerius");
        let r = query(&mut c, Some(&src), &q("place", "jorrvaskr")).unwrap();
        assert!(r["list"].as_array().unwrap().iter().any(|p| p["id"] == "Skyrim.esm|01F877"));
        let r = query(&mut c, Some(&src), &q("quest", "golden claw")).unwrap();
        assert_eq!(r["list"][0]["id"], "Skyrim.esm|039645");
        assert!(r["list"][0]["stages"].as_array().unwrap().iter().any(|s| s["stage"] == 10 && !s["journal"].as_array().unwrap().is_empty()));
        let mut dq = q("dialogue", "");
        dq.npc = "Skyrim.esm|01347B".into();
        let t = Instant::now();
        let r = query(&mut c, Some(&src), &dq).unwrap();
        eprintln!("dialogue {} ms: {} lines", t.elapsed().as_millis(), r["total"]);
        assert!(r["total"].as_u64().unwrap() > 20);
    }

    #[test]
    fn decodes_windows_1252() {
        assert_eq!(decode(b"caf\xe9\x93\0"), "café“");
        assert_eq!(decode("Ж".as_bytes()), "Ж");
    }

    #[test]
    fn lz4_frames() {
        // "abcabcabcabc": literals "abc", then a match of 9 at offset 3
        let block = [0x35u8, b'a', b'b', b'c', 3, 0];
        let mut f = vec![0x04, 0x22, 0x4D, 0x18, 0x40, 0x40, 0x00];
        f.extend_from_slice(&(block.len() as u32).to_le_bytes());
        f.extend_from_slice(&block);
        f.extend_from_slice(&[0, 0, 0, 0]);
        assert_eq!(lz4_frame(&f).unwrap(), b"abcabcabcabc");
    }

    #[test]
    fn reads_a_plugin_and_its_load_order() {
        let d = tempfile::tempdir().unwrap();
        // a tiny plugin: TES4 with no masters, one NPC_ (Anna, female) and one LCTN
        fn sub(t: &[u8; 4], d: &[u8]) -> Vec<u8> {
            let mut v = t.to_vec();
            v.extend_from_slice(&(d.len() as u16).to_le_bytes());
            v.extend_from_slice(d);
            v
        }
        fn rec(t: &[u8; 4], fid: u32, body: &[u8]) -> Vec<u8> {
            let mut v = t.to_vec();
            v.extend_from_slice(&(body.len() as u32).to_le_bytes());
            v.extend_from_slice(&0u32.to_le_bytes());
            v.extend_from_slice(&fid.to_le_bytes());
            v.extend_from_slice(&[0; 8]);
            v.extend_from_slice(body);
            v
        }
        fn grup(label: &[u8; 4], recs: &[u8]) -> Vec<u8> {
            let mut v = b"GRUP".to_vec();
            v.extend_from_slice(&((recs.len() + 24) as u32).to_le_bytes());
            v.extend_from_slice(label);
            v.extend_from_slice(&[0; 12]);
            v.extend_from_slice(recs);
            v
        }
        let mut p = rec(b"TES4", 0, &sub(b"HEDR", &[0; 12]));
        let npc = [sub(b"EDID", b"AnnaRef\0"), sub(b"FULL", b"Anna\0"), sub(b"ACBS", &[0x21, 0, 0, 0])].concat();
        let unnamed = rec(b"NPC_", 0x000801, &sub(b"EDID", b"UnnamedActor\0"));
        p.extend(grup(b"NPC_", &[rec(b"NPC_", 0x000800, &npc), unnamed].concat()));
        p.extend(grup(b"LCTN", &rec(b"LCTN", 0x000801, &[sub(b"EDID", b"AnnaHouse\0"), sub(b"FULL", b"Anna's House\0")].concat())));
        std::fs::write(d.path().join("Anna.esp"), p).unwrap();
        let prof = d.path().join("profile");
        std::fs::create_dir_all(&prof).unwrap();
        std::fs::write(prof.join("plugins.txt"), "*Anna.esp\n").unwrap();
        let src = Src { layers: vec![d.path().to_path_buf()], profile: Some(prof), cache: d.path().join("cache"), language: "english".into() };
        let mut c = Cache::default();
        let r = query(&mut c, Some(&src), &q("npc", "anna")).unwrap();
        assert_eq!(r["list"][0]["id"], "Anna.esp|000800");
        assert_eq!(r["list"][0]["female"], true);
        assert_eq!(r["list"][0]["unique"], true);
        let r = query(&mut c, Some(&src), &q("npc", "aNNA.ESP|000801")).unwrap();
        assert_eq!(r["list"][0]["name"], "UnnamedActor");
        let r = query(&mut c, Some(&src), &q("npc", "Anna.esp|00080")).unwrap();
        assert_eq!(r["list"], json!([]));
        let r = query(&mut c, Some(&src), &q("place", "house")).unwrap();
        assert_eq!(r["list"][0]["name"], "Anna's House");
        assert!(d.path().join("cache").join("game-index.json").is_file());
    }
}
