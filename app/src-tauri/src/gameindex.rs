//! The offline game index (as tools/lib/game-index.js): the characters (NPC_), places (LCTN) and quests (QUST, with
//! their stages' journal text and objectives) of the load order's plugins, and on request their dialogue (DIAL / INFO),
//! read from the plugin files without the game. Read only. `GET /api/studio/gamedata` answers the Studio MCP's
//! list_characters, find_places, find_quests and find_dialogue with it.
//!
//! Plugins: the profile's plugins.txt (enabled, "*") in loadorder.txt's order, after the official masters; each from
//! the highest layer that has it (MO2's overwrite, the enabled mods by priority, the game's Data folder). Localized
//! plugins read their names from Strings/<plugin>_<language>.(DL|IL)STRINGS, loose or in a BSA. A later plugin's
//! override wins a record. The cache tracks the winning plugin and localized strings files for the game language.

use crate::gamedata::{layers_of, load_order, plugins_in, profile_of, OFFICIAL};
use crate::settings::Source;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

const VERSION: u64 = 5;
/// The fixture the find tools answer from in mock mode.
pub const FIXTURE: &str = include_str!("../../../tools/lib/game-fixture.json");
const FIXTURE_NOTE: &str = "Demo data (the Studio mock)";

/// Where the plugins are: the layers (highest first), the profile folder (plugins.txt, loadorder.txt), the cache.
#[derive(Clone, PartialEq)]
pub struct Src {
    pub layers: Vec<(String, PathBuf)>,
    pub profile: Option<PathBuf>,
    pub cache: PathBuf,
    pub language: String,
}

pub fn source_of(source: &Source, cache: &Path) -> Src {
    let layers = layers_of(source);
    let profile = profile_of(source);
    let data = layers.iter().rev().find(|(name, _)| name == "Data").map(|(_, path)| path);
    let root = data.and_then(|p| p.parent());
    let documents = dirs::document_dir().map(|d| d.join("My Games").join("Skyrim Special Edition"));
    let language = [
        profile.as_deref().and_then(|p| language_in(p, "Skyrim.ini")),
        root.and_then(|p| language_in(p, "Skyrim.ini")),
        documents.as_deref().and_then(|p| language_in(p, "Skyrim.ini")),
        root.and_then(|p| language_in(p, "Skyrim_Default.ini")),
    ].into_iter().flatten().next().unwrap_or_else(|| "english".into());
    Src { layers, profile, cache: cache.to_path_buf(), language }
}

fn language_in(dir: &Path, name: &str) -> Option<String> {
    let path = crate::util::file_ci(dir, name)?;
    let bytes = std::fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let ini = crate::mo2::parse_ini(text.trim_start_matches('\u{feff}'));
    let value = ini.get("general/slanguage")?.split(';').next()?.trim().to_ascii_lowercase();
    (!value.is_empty() && value.bytes().all(|c| c.is_ascii_alphabetic())).then_some(value)
}

// ---------------------------------------------------------------- text

/// Prefer UTF-8. Older strings and inline plugin text can use the game's legacy code page.
fn decode(b: &[u8], language: &str) -> String {
    let b = &b[..b.iter().rposition(|&c| c != 0).map_or(0, |i| i + 1)];
    if let Ok(text) = std::str::from_utf8(b) {
        return text.to_owned();
    }
    let encoding = match language {
        "russian" => encoding_rs::WINDOWS_1251,
        "polish" | "czech" | "hungarian" => encoding_rs::WINDOWS_1250,
        "japanese" => encoding_rs::SHIFT_JIS,
        "korean" => encoding_rs::EUC_KR,
        "chinese" | "traditionalchinese" => encoding_rs::BIG5,
        "simplifiedchinese" => encoding_rs::GBK,
        _ => encoding_rs::WINDOWS_1252,
    };
    encoding.decode_without_bom_handling(b).0.into_owned()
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

fn parse_strings(b: &[u8], kind: &str, language: &str) -> HashMap<u32, String> {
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
            map.insert(id, decode(&b[off..end], language));
        } else if off + 4 <= b.len() {
            let len = u32le(b, off) as usize;
            let end = (off + 4 + len).min(b.len());
            map.insert(id, decode(&b[off + 4..end], language));
        }
    }
    map
}

const STRING_KINDS: [&str; 3] = ["strings", "dlstrings", "ilstrings"];

struct StringFile {
    path: PathBuf,
    entry: Option<BsaEntry>,
}

impl StringFile {
    fn read(&self) -> Option<Vec<u8>> {
        match &self.entry {
            Some(entry) => bsa_read(&self.path, entry),
            None => std::fs::read(&self.path).ok(),
        }
    }
}

struct Indexer<'a> {
    language: &'a str,
    loose: HashMap<String, PathBuf>,
    archives: HashMap<String, PathBuf>,
    bsas: HashMap<PathBuf, Option<HashMap<String, BsaEntry>>>,
}

impl<'a> Indexer<'a> {
    fn new(layers: &[(String, PathBuf)], language: &'a str) -> Self {
        let mut loose = HashMap::new();
        let mut archives = HashMap::new();
        for (_, dir) in layers {
            for (dir, files, extensions) in [
                (Some(dir.clone()), &mut archives, &["bsa"][..]),
                (crate::util::path_ci(dir, &["Strings"]), &mut loose, &STRING_KINDS[..]),
            ] {
                let Some(dir) = dir else { continue };
                for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                    let name = e.file_name().to_string_lossy().to_lowercase();
                    if name.rsplit_once('.').is_some_and(|(_, ext)| extensions.contains(&ext)) && e.path().is_file() {
                        files.entry(name).or_insert_with(|| e.path());
                    }
                }
            }
        }
        Self { language, loose, archives, bsas: HashMap::new() }
    }

    fn string_files(&mut self, plugin: &str) -> [Option<StringFile>; 3] {
        let lower = plugin.to_lowercase();
        let base = lower.rsplit_once('.').map_or(lower.as_str(), |(stem, _)| stem);
        let mut archives: Vec<_> = self.archives.iter()
            .filter(|(name, _)| {
                if base == "skyrim" {
                    return name.as_str() == "skyrim - interface.bsa";
                }
                name.strip_suffix(".bsa").is_some_and(|stem| stem == base
                    || stem.strip_prefix(base).is_some_and(|suffix| suffix.starts_with(" - "))
                    || (OFFICIAL.contains(&lower.as_str()) && stem == "skyrim - interface"))
            })
            .collect();
        archives.sort_by_key(|(name, _)| *name);
        STRING_KINDS.map(|kind| {
            let name = format!("{base}_{}.{kind}", self.language);
            if let Some(path) = self.loose.get(&name) {
                return Some(StringFile { path: path.clone(), entry: None });
            }
            let key = format!("strings\\{name}");
            archives.iter().rev().find_map(|(_, path)| {
                let dir = self.bsas.entry((*path).clone()).or_insert_with(|| bsa_dir(path));
                let entry = dir.as_ref()?.get(&key)?.clone();
                Some(StringFile { path: (*path).clone(), entry: Some(entry) })
            })
        })
    }

    fn read_strings(&self, files: &[Option<StringFile>; 3]) -> [HashMap<u32, String>; 3] {
        std::array::from_fn(|i| {
            files[i].as_ref().and_then(StringFile::read)
                .map(|bytes| parse_strings(&bytes, STRING_KINDS[i], self.language))
                .unwrap_or_default()
        })
    }
}

/// The same winning strings used by the index, for the Extend plugin reader.
pub fn plugin_strings(source: &Source, name: &str) -> Value {
    let src = source_of(source, Path::new(""));
    let mut ix = Indexer::new(&src.layers, &src.language);
    let files = ix.string_files(name);
    json!(ix.read_strings(&files))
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
        let end = o.saturating_add(size).min(b.len());
        out.push(Sub { t, d: &b[o..end] });
        o = end;
    }
    out
}

fn master_names(header: &[u8], language: &str) -> Vec<String> {
    subrecords(header).iter().filter(|s| &s.t == b"MAST").map(|s| decode(s.d, language)).collect()
}

/// Exported plugins use the same TES4 master table as plugins in the load order.
pub fn exported_masters(plugin: &[u8]) -> Vec<String> {
    if plugin.len() < 24 || !plugin.starts_with(b"TES4") {
        return Vec::new();
    }
    let size = u32le(plugin, 4) as usize;
    plugin[24..].get(..size).map(|header| master_names(header, "english")).unwrap_or_default()
}

/// every record in a group's bytes (nested groups walked): f(type, form id, its body, the topic it is under)
fn walk(buf: &[u8], parent: u32, f: &mut dyn FnMut(&[u8], u32, &[u8], u32, u32)) {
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
        f(t, fid, body, parent, flags);
        o = end;
    }
}

fn record_data(body: &[u8], flags: u32) -> std::borrow::Cow<'_, [u8]> {
    if flags & 0x40000 != 0 {
        std::borrow::Cow::Owned(body.get(4..).and_then(inflate).unwrap_or_default())
    } else {
        std::borrow::Cow::Borrowed(body)
    }
}

/// Recover the owner of an old actor ID from records in the named plugin. An ID
/// with more than one possible owner (including the named file itself) is ambiguous.
fn actor_origin(file: &Path, id: &str, placed: bool) -> Option<String> {
    let (_, hex) = id.split_once('|')?;
    let local = u32::from_str_radix(hex, 16).ok().filter(|_| hex.len() == 6)?;
    let mut fh = std::fs::File::open(file).ok()?;
    let total = fh.metadata().ok()?.len();
    let h = read_at(&mut fh, 0, 24);
    if h.len() != 24 || &h[..4] != b"TES4" { return None; }
    let size = u32le(&h, 4) as usize;
    let masters = master_names(&read_at(&mut fh, 24, size), "english");
    if masters.is_empty() { return None; }
    let mut owners = std::collections::BTreeSet::new();
    let mut pos = 24 + size as u64;
    while pos + 24 <= total {
        let g = read_at(&mut fh, pos, 24);
        if g.len() != 24 || &g[..4] != b"GRUP" { break; }
        let size = u32le(&g, 4) as u64;
        if size < 24 || pos + size > total { break; }
        let wanted = if placed { matches!(&g[8..12], b"CELL" | b"WRLD") } else { &g[8..12] == b"NPC_" };
        if wanted {
            let buf = read_at(&mut fh, pos + 24, (size - 24) as usize);
            walk(&buf, 0, &mut |t, fid, _, _, _| {
                if t == (if placed { b"ACHR" } else { b"NPC_" }) && fid & 0xFFFFFF == local {
                    owners.insert((fid >> 24) as usize);
                }
            });
        }
        pos += size;
    }
    if owners.len() != 1 { return None; }
    Some(format!("{}|{}", masters.get(*owners.first()?)?, hex6(local)))
}

const GET_IS_ID: u16 = 72;
const GET_STAGE: u16 = 58;
const GET_IN_FACTION: u16 = 71;

impl Indexer<'_> {
    /// one plugin's part: { npcs, places, quests } (dialogue: { lines })
    fn read_plugin(&self, file: &Path, name: &str, dialogue: bool, files: &[Option<StringFile>; 3]) -> Option<Value> {
        let mut fh = std::fs::File::open(file).ok()?;
        let total = fh.metadata().ok()?.len();
        let h = read_at(&mut fh, 0, 24);
        if h.len() < 24 || &h[0..4] != b"TES4" {
            return None;
        }
        let hsize = u32le(&h, 4) as usize;
        let localized = u32le(&h, 8) & 0x80 != 0;
        let hb = read_at(&mut fh, 24, hsize);
        let masters = master_names(&hb, self.language);
        let own = masters.len() as u32;
        let id_of = |fid: u32| -> String {
            let mi = fid >> 24;
            format!("{}|{}", if mi < own { masters[mi as usize].as_str() } else { name }, hex6(fid))
        };
        let want: &[&[u8; 4]] = if dialogue { &[b"DIAL"] } else { &[b"NPC_", b"LCTN", b"QUST", b"RACE"] };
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
        let mut lstr = |s: Option<&Sub>, prefer: usize| -> String {
            let Some(s) = s else { return String::new() };
            if !localized {
                return decode(s.d, self.language);
            }
            if s.d.len() < 4 {
                return String::new();
            }
            let id = u32le(s.d, 0);
            if id == 0 {
                return String::new();
            }
            let st = strings.get_or_insert_with(|| self.read_strings(files));
            st[prefer].get(&id).or_else(|| st[0].get(&id)).or_else(|| st[1].get(&id)).or_else(|| st[2].get(&id)).cloned().unwrap_or_default()
        };
        let first = |subs: &[Sub], t: &[u8; 4]| -> Option<usize> { subs.iter().position(|s| &s.t == t) };
        let zs = |subs: &[Sub], t: &[u8; 4]| -> String { subs.iter().find(|s| &s.t == t).map(|s| decode(s.d, self.language)).unwrap_or_default() };
        if dialogue {
            let mut lines: Vec<Value> = Vec::new();
            let mut topics = Vec::new();
            for (_, buf) in &groups {
                walk(buf, 0, &mut |t, fid, data, parent, flags| {
                    let data = record_data(data, flags);
                    let subs = subrecords(&data);
                    if t == b"DIAL" {
                        let topic = lstr(first(&subs, b"FULL").map(|i| &subs[i]), 0);
                        let quest = subs.iter().find(|s| &s.t == b"QNAM").filter(|s| s.d.len() >= 4 && u32le(s.d, 0) != 0).map(|s| id_of(u32le(s.d, 0))).unwrap_or_default();
                        topics.push(json!({ "id": id_of(fid), "topic": topic, "quest": quest, "topicEdid": zs(&subs, b"EDID") }));
                        return;
                    }
                    if t != b"INFO" {
                        return;
                    }
                    if flags & 0x20 != 0 {
                        lines.push(json!({ "id": id_of(fid) }));
                        return;
                    }
                    let (mut speakers, mut factions, mut stages, mut texts) = (Vec::<String>::new(), Vec::<String>::new(), Vec::<Value>::new(), Vec::<String>::new());
                    let mut prompt = String::new();
                    for s in &subs {
                        match &s.t {
                            b"NAM1" => {
                                let x = lstr(Some(s), 2);
                                if !x.trim().is_empty() {
                                    texts.push(x);
                                }
                            }
                            b"RNAM" => prompt = lstr(Some(s), 0),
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
                    let mut seen = HashSet::new();
                    speakers.retain(|x| seen.insert(x.clone()));
                    let mut l = json!({ "id": id_of(fid), "plugin": name, "parent": id_of(parent), "speakers": speakers, "text": texts.join(" ") });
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
                });
            }
            return Some(json!({ "lines": lines, "topics": topics }));
        }
        let (mut npcs, mut places, mut quests, mut races) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for (label, buf) in &groups {
            let mut recs: Vec<(u32, Vec<u8>)> = Vec::new();
            walk(buf, 0, &mut |t, fid, data, _, flags| {
                if t == label {
                    recs.push((fid, record_data(data, flags).into_owned()));
                }
            });
            for (fid, data) in recs {
                let subs = subrecords(&data);
                let id = id_of(fid);
                let edid = zs(&subs, b"EDID");
                let full = lstr(first(&subs, b"FULL").map(|i| &subs[i]), 0);
                match label {
                    b"NPC_" => {
                        let acbs = first(&subs, b"ACBS").map(|i| subs[i].d).unwrap_or_default();
                        let fl = if acbs.len() >= 4 { u32le(acbs, 0) } else { 0 };
                        let race = subs.iter().find(|s| &s.t == b"RNAM" && s.d.len() >= 4).map(|s| id_of(u32le(s.d, 0))).unwrap_or_default();
                        // An NPC with "Use Factions" inherits its memberships from the template.
                        let inherits_factions = acbs.len() >= 20 && u16le(acbs, 18) & 0x04 != 0;
                        let follower = (!inherits_factions).then(|| subs.iter().any(|s| {
                            if &s.t != b"SNAM" || s.d.len() < 5 || (s.d[4] as i8) < 0 {
                                return false;
                            }
                            let faction = id_of(u32le(s.d, 0));
                            faction.eq_ignore_ascii_case("Skyrim.esm|05C84D") || faction.eq_ignore_ascii_case("Skyrim.esm|05C84E")
                        }));
                        npcs.push(json!({ "id": id, "edid": edid, "name": full, "female": fl & 1 != 0, "unique": fl & 0x20 != 0, "race": race, "follower": follower }));
                    }
                    b"LCTN" => places.push(json!({ "id": id, "edid": edid, "name": full })),
                    b"RACE" => races.push(json!({ "id": id, "edid": edid, "name": full })),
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
                                    let t = lstr(Some(s), 1);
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
                                    let t = lstr(Some(s), 0);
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
        Some(json!({ "npcs": npcs, "places": places, "quests": quests, "races": races }))
    }
}

// ---------------------------------------------------------------- the index

fn file_key(file: &Path) -> Value {
    let meta = file.metadata().ok();
    let modified = meta.as_ref().and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|t| t.as_nanos().to_string());
    json!([file, meta.map(|m| m.len()), modified])
}

/// The merged index: { plugins, npcs, places, quests } (dialogue: { plugins, lines }).
pub fn build(src: &Src, dialogue: bool) -> Value {
    let wherefrom = plugins_in(&src.layers);
    let order = load_order(src.profile.as_deref(), &wherefrom.keys().cloned().collect());
    let cache_file = src.cache.join(if dialogue { "game-dialogue.json" } else { "game-index.json" });
    let mut cache: Value = std::fs::read(&cache_file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
    if cache.get("version").and_then(Value::as_u64) != Some(VERSION) || cache.get("language").and_then(Value::as_str) != Some(src.language.as_str()) {
        cache = json!({ "version": VERSION, "language": src.language, "plugins": {} });
    }
    let mut ix = Indexer::new(&src.layers, &src.language);
    let mut parts: Vec<(String, Value)> = Vec::new();
    let mut read = 0;
    for low in &order {
        let (_, file) = &wherefrom[low];
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let localized = std::fs::File::open(file).ok().is_some_and(|mut f| {
            let header = read_at(&mut f, 0, 12);
            header.len() == 12 && &header[..4] == b"TES4" && u32le(&header, 8) & 0x80 != 0
        });
        let files = if localized { ix.string_files(&name) } else { Default::default() };
        let strings = files.each_ref().map(|f| f.as_ref().map(|file| file_key(&file.path)));
        let key = json!([file_key(file), src.language, strings]);
        let hit = cache["plugins"].get(low).filter(|c| c["key"] == key).and_then(|c| c.get("data")).cloned();
        let part = match hit {
            Some(p) => p,
            None => {
                read += 1;
                let p = ix.read_plugin(file, &name, dialogue, &files).unwrap_or(json!({}));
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
        let winners = |kind: &str| {
            let mut out = Map::new();
            for record in parts.iter().flat_map(|(_, p)| p[kind].as_array().into_iter().flatten()) {
                if let Some(id) = record["id"].as_str() {
                    out.insert(id.to_lowercase(), record.clone());
                }
            }
            out
        };
        let topics = winners("topics");
        let lines: Vec<Value> = winners("lines").into_iter().filter_map(|(_, mut line)| {
            line["text"].as_str().filter(|t| !t.is_empty())?;
            let parent = line.as_object_mut()?.shift_remove("parent")?;
            let topic = topics.get(&parent.as_str()?.to_lowercase());
            for field in ["topic", "topicEdid", "quest"] {
                line[field] = json!(topic.and_then(|t| t[field].as_str()).unwrap_or(""));
            }
            Some(line)
        }).collect();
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
                        let was = &out[i];
                        v["plugin"] = was["plugin"].clone();
                        if v["name"].as_str().unwrap_or("").is_empty() {
                            v["name"] = was["name"].clone();
                        }
                        if kind == "races" && v["edid"].as_str().unwrap_or("").is_empty() {
                            v["edid"] = was["edid"].clone();
                        }
                        if kind == "quests" && !v["stages"].as_array().into_iter().flatten().any(|s| s["journal"].as_array().is_some_and(|j| !j.is_empty())) {
                            v["stages"] = was["stages"].clone();
                        }
                        if kind == "npcs" {
                            let mut overrides = was["overrides"].as_array().cloned().unwrap_or_default();
                            overrides.push(json!(n));
                            v["overrides"] = json!(overrides);
                        }
                        v["by"] = json!(n);
                        out[i] = v;
                    }
                    None => {
                        v["plugin"] = json!(id.split('|').next().unwrap_or(""));
                        v["by"] = json!(n);
                        if kind == "npcs" && !n.eq_ignore_ascii_case(id.split('|').next().unwrap_or("")) {
                            v["overrides"] = json!([n]);
                        }
                        m.insert(id.to_lowercase(), out.len());
                        out.push(v);
                    }
                }
            }
        }
        out
    };
    let races: HashMap<_, _> = merge("races").into_iter()
        .map(|r| (r["id"].as_str().unwrap_or("").to_lowercase(), r)).collect();
    let mut npcs = merge("npcs");
    for npc in &mut npcs {
        if let Some(race) = npc["race"].as_str().and_then(|id| races.get(&id.to_lowercase())) {
            npc["raceEditorId"] = race["edid"].clone();
        }
    }
    json!({ "plugins": plugins, "npcs": npcs, "places": merge("places"), "quests": merge("quests") })
}

// ---------------------------------------------------------------- queries

fn norm(s: &str) -> String {
    let mut out = String::new();
    let mut sp = false;
    for c in s.to_lowercase().chars() {
        if c.is_alphanumeric() || c == '|' {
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
    if r["id"].as_str().unwrap_or("").to_lowercase() == q.trim().to_lowercase() {
        return 100;
    }
    if qq.is_empty() {
        return 0;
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
            && (a.query.trim().is_empty() || !words.is_empty() && {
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
    origins: Option<(Src, Instant, ActorOrigins)>,
}
const KEEP: Duration = Duration::from_secs(120);

#[derive(Default)]
pub struct ActorOrigins {
    plugins: HashMap<String, (usize, PathBuf)>,
    resolved: HashMap<(String, bool), Option<String>>,
}

impl Cache {
    pub fn actor_origins(&mut self, src: &Src) -> &mut ActorOrigins {
        if !self.origins.as_ref().is_some_and(|(s, t, _)| s == src && t.elapsed() < KEEP) {
            self.origins = Some((src.clone(), Instant::now(), ActorOrigins {
                plugins: plugins_in(&src.layers),
                resolved: HashMap::new(),
            }));
        }
        &mut self.origins.as_mut().unwrap().2
    }
}

impl ActorOrigins {
    fn field(&mut self, value: Option<&mut Value>, placed: bool) -> bool {
        let Some(Value::String(id)) = value else { return false };
        let Some((plugin, _)) = id.split_once('|') else { return false };
        let Some((_, path)) = self.plugins.get(&plugin.to_lowercase()) else { return false };
        let resolved = self.resolved.entry((id.to_lowercase(), placed))
            .or_insert_with(|| actor_origin(path, id, placed));
        if let Some(owner) = resolved {
            *id = owner.clone();
            return true;
        }
        false
    }

    pub fn stories(&mut self, stories: &mut Map<String, Value>) -> bool {
        let mut changed = false;
        for story in stories.values_mut() {
            for role in object_values(story, "cast") {
                changed |= self.field(role.get_mut("id"), false);
            }
        }
        changed
    }

    fn summons(&mut self, owner: &mut Value) -> bool {
        match owner.get_mut("summon") {
            Some(Value::Array(items)) => items.iter_mut().fold(false, |changed, entry| {
                self.field(entry.get_mut("base"), false) | changed
            }),
            Some(entry) => self.field(entry.get_mut("base"), false),
            None => false,
        }
    }

    pub fn quests(&mut self, model: &mut Value) -> bool {
        let mut changed = false;
        for npc in object_values(model, "npcs") {
            changed |= self.field(npc.get_mut("id"), false);
            changed |= self.field(npc.get_mut("ref"), true);
        }
        for quest in object_values(model, "quests") {
            for start in quest.get_mut("starts").and_then(Value::as_array_mut).into_iter().flatten() {
                changed |= self.summons(start);
                if let Some(end) = start.get_mut("onEnd") {
                    changed |= self.summons(end);
                }
                for end in object_values(start, "endings") {
                    changed |= self.summons(end);
                }
            }
        }
        changed
    }
}

fn object_values<'a>(value: &'a mut Value, field: &str) -> impl Iterator<Item = &'a mut Value> {
    value.get_mut(field).and_then(Value::as_object_mut).into_iter().flat_map(|v| v.values_mut())
}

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
                find(npcs, q, a.limit, &|r| (if r["unique"].as_bool() == Some(true) { 5 } else { 0 }) + if official(r["id"].as_str().unwrap_or("")) { 6 } else { 0 })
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
        assert_eq!(decode(b"caf\xe9\x93\0", "english"), "café“");
        assert_eq!(decode("Ж".as_bytes(), "russian"), "Ж");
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

    #[test]
    fn reads_a_plugin_and_its_load_order() {
        let d = tempfile::tempdir().unwrap();
        // a tiny plugin: TES4 with no masters, one NPC_ (Anna, female) and one LCTN
        let mut p = rec(b"TES4", 0, &sub(b"HEDR", &[0; 12]));
        let npc = [sub(b"EDID", b"AnnaRef\0"), sub(b"FULL", b"Anna\0"), sub(b"ACBS", &[0x21, 0, 0, 0])].concat();
        let unnamed = rec(b"NPC_", 0x000801, &sub(b"EDID", b"UnnamedActor\0"));
        p.extend(grup(b"NPC_", &[rec(b"NPC_", 0x000800, &npc), unnamed].concat()));
        p.extend(grup(b"LCTN", &rec(b"LCTN", 0x000802, &[sub(b"EDID", b"AnnaHouse\0"), sub(b"FULL", b"Anna's House\0")].concat())));
        std::fs::write(d.path().join("Anna.esp"), p).unwrap();
        let prof = d.path().join("profile");
        std::fs::create_dir_all(&prof).unwrap();
        std::fs::write(prof.join("plugins.txt"), "*Anna.esp\n").unwrap();
        let src = Src { layers: vec![("Data".into(), d.path().to_path_buf())], profile: Some(prof), cache: d.path().join("cache"), language: "english".into() };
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

    #[test]
    fn actor_overrides_use_the_defining_master() {
        let d = tempfile::tempdir().unwrap();
        let update = [
            rec(b"TES4", 0, &sub(b"MAST", b"Skyrim.esm\0")),
            grup(b"CELL", &grup(b"0000", &rec(b"ACHR", 0x000A2C94, &[]))),
        ].concat();
        let dragonborn = [
            rec(b"TES4", 0, &[sub(b"MAST", b"Skyrim.esm\0"), sub(b"MAST", b"Dawnguard.esm\0")].concat()),
            grup(b"NPC_", &rec(b"NPC_", 0x01000800, &[])),
            grup(b"WRLD", &grup(b"0000", &[rec(b"ACHR", 0x01000801, &[]), rec(b"ACHR", 0x02000802, &[])].concat())),
        ].concat();
        std::fs::write(d.path().join("Update.esm"), update).unwrap();
        std::fs::write(d.path().join("Dragonborn.esm"), dragonborn).unwrap();
        let src = Src { layers: vec![("Data".into(), d.path().into())], profile: None, cache: d.path().join("cache"), language: "english".into() };
        let mut cache = Cache::default();
        let origins = cache.actor_origins(&src);
        let mut model = json!({
            "npcs": {
                "lydia": { "id": "Skyrim.esm|0A2C8E", "ref": "Update.esm|0A2C94" },
                "guide": { "id": "Dragonborn.esm|000800", "ref": "Dragonborn.esm|000801" },
                "local": { "ref": "Dragonborn.esm|000802" }
            },
            "quests": { "visit": { "starts": [{ "summon": { "base": "Dragonborn.esm|000800", "at": "lydia" } }] } }
        });
        assert!(origins.quests(&mut model));
        assert_eq!(model["npcs"]["lydia"]["ref"], "Skyrim.esm|0A2C94");
        assert_eq!(model["npcs"]["guide"], json!({ "id": "Dawnguard.esm|000800", "ref": "Dawnguard.esm|000801" }));
        assert_eq!(model["npcs"]["local"]["ref"], "Dragonborn.esm|000802");
        assert_eq!(model["quests"]["visit"]["starts"][0]["summon"], json!({ "base": "Dawnguard.esm|000800", "at": "lydia" }));
        let mut stories = json!({ "visit": { "cast": { "guide": { "id": "Dragonborn.esm|000800" } } } });
        assert!(origins.stories(stories.as_object_mut().unwrap()));
        assert_eq!(stories["visit"]["cast"]["guide"]["id"], "Dawnguard.esm|000800");
        assert!(!origins.quests(&mut model));
    }

    #[test]
    fn npc_search_keeps_new_records_and_lists_overrides_on_the_original() {
        let d = tempfile::tempdir().unwrap();
        let race_id = 0x801u32;
        let npc = [sub(b"FULL", b"Ember\0"), sub(b"RNAM", &race_id.to_le_bytes())].concat();
        let header = sub(b"HEDR", &[0; 12]);
        let base = [
            rec(b"TES4", 0, &header),
            grup(b"NPC_", &rec(b"NPC_", 0x800, &npc)),
            grup(b"RACE", &rec(b"RACE", race_id, &sub(b"EDID", b"AtronachFlameRace\0"))),
        ].concat();
        std::fs::write(d.path().join("Skyrim.esm"), base).unwrap();
        let header = [header, sub(b"MAST", b"Skyrim.esm\0")].concat();
        let patch = [
            rec(b"TES4", 0, &header),
            grup(b"NPC_", &[rec(b"NPC_", 0x800, &npc), rec(b"NPC_", 0x01000800, &npc)].concat()),
        ].concat();
        std::fs::write(d.path().join("Appearance.esp"), patch).unwrap();
        let patch = [rec(b"TES4", 0, &header), grup(b"NPC_", &rec(b"NPC_", 0x800, &npc))].concat();
        std::fs::write(d.path().join("Equipment.esp"), patch).unwrap();
        std::fs::write(d.path().join("plugins.txt"), "*Appearance.esp\n*Equipment.esp\n").unwrap();
        let src = Src { layers: vec![("Data".into(), d.path().to_path_buf())], profile: Some(d.path().to_path_buf()), cache: d.path().join("cache"), language: "english".into() };
        let r = query(&mut Cache::default(), Some(&src), &q("npc", "ember")).unwrap();
        let rows = r["list"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["id"], "Skyrim.esm|000800");
        assert_eq!(rows[0]["raceEditorId"], "AtronachFlameRace");
        assert_eq!(rows[0]["overrides"], json!(["Appearance.esp", "Equipment.esp"]));
        assert_eq!(rows[1]["id"], "Appearance.esp|000800");
        assert!(rows[1].get("overrides").is_none());
    }
    #[test]
    fn localized_index_tracks_strings_winners_and_language() {
        let d = tempfile::tempdir().unwrap();
        let mods = d.path().join("mods");
        let profile = d.path().join("profile");
        let base = mods.join("Base");
        let overwrite = d.path().join("overwrite");
        let strings = base.join("Strings");
        std::fs::create_dir_all(&strings).unwrap();
        std::fs::create_dir_all(overwrite.join("Strings")).unwrap();
        std::fs::create_dir_all(&profile).unwrap();
        let modlist = profile.join("modlist.txt");
        std::fs::write(&modlist, "+Base\n").unwrap();
        std::fs::write(profile.join("plugins.txt"), "*Names.esp\n").unwrap();
        let ini = profile.join("Skyrim.ini");
        std::fs::write(&ini, "\u{feff}[General]\nsLanguage = RUSSIAN ; Profile setting\n").unwrap();
        let source = Source::Mo2 { mods, modlist, instance: None, profile: None };
        let cache = d.path().join("cache");

        let mut plugin = rec(b"TES4", 0, &sub(b"HEDR", &[0; 12]));
        plugin[8] = 0x80;
        plugin.extend(grup(b"NPC_", &rec(b"NPC_", 0x800, &sub(b"FULL", &1u32.to_le_bytes()))));
        std::fs::write(base.join("Names.esp"), plugin).unwrap();
        let write_table = |dir: &Path, filename: &str, text: &[u8]| {
            let len = (text.len() + 1) as u32;
            let mut body: Vec<u8> = [1, len, 1, 0].into_iter().flat_map(u32::to_le_bytes).collect();
            body.extend_from_slice(text);
            body.push(0);
            std::fs::write(dir.join(filename), body).unwrap();
        };
        // Windows-1251, as found in legacy Russian strings files.
        write_table(&strings, "Names_Russian.STRINGS", b"\xcc\xe8\xf0\xe0");
        write_table(&strings, "Names_English.STRINGS", b"Mira");
        let src = source_of(&source, &cache);
        assert_eq!(src.language, "russian");
        let first = build(&src, false);
        assert_eq!(first["npcs"][0]["name"], "\u{41c}\u{438}\u{440}\u{430}");
        let answer = |ix: &Value, query| super::answer(ix, "lines", "test".into(), None, &q("npc", query)).unwrap();
        assert_eq!(answer(&first, "\u{41c}\u{418}\u{420}")["list"].as_array().unwrap().len(), 1);
        assert_eq!(answer(&first, "\u{41b}\u{438}\u{434}\u{438}\u{44f}")["list"], json!([]));

        // The ESP never changes. Try a strings-only override, an edit to the winner, and its removal.
        let dir = overwrite.join("Strings");
        write_table(&dir, "names_russian.strings", b"\xcb\xe0\xf0\xe0");
        let winner = build(&src, false);
        assert_eq!(winner["npcs"][0]["name"], "\u{41b}\u{430}\u{440}\u{430}");
        assert_eq!(plugin_strings(&source, "Names.esp")[0]["1"], winner["npcs"][0]["name"]);
        write_table(&dir, "names_russian.strings", b"\xc0\xeb\xe8\xed\xe0");
        assert_eq!(build(&src, false)["npcs"][0]["name"], "\u{410}\u{43b}\u{438}\u{43d}\u{430}");
        std::fs::remove_file(dir.join("names_russian.strings")).unwrap();
        assert_eq!(build(&src, false)["npcs"], first["npcs"]);

        std::fs::write(ini, "[General]\nsLanguage=English\n").unwrap();
        assert_eq!(build(&source_of(&source, &cache), false)["npcs"][0]["name"], "Mira");
    }

    #[test]
    fn dialogue_overrides_win_by_form_id_and_use_the_winning_topic() {
        let d = tempfile::tempdir().unwrap();
        let info = |response: &[u8], second: &[u8], deleted| {
            let mut recs = rec(b"INFO", 0x801, &sub(b"NAM1", response));
            let mut record = rec(b"INFO", 0x802, &sub(b"NAM1", second));
            if deleted {
                record[8] = 0x20;
            }
            recs.extend(record);
            let mut group = grup(&0x800u32.to_le_bytes(), &recs);
            group[12] = 7;
            grup(b"DIAL", &group)
        };
        let mut base = rec(b"TES4", 0, &[]);
        let dial = [sub(b"FULL", b"Greetings\0"), sub(b"QNAM", &0x900u32.to_le_bytes())].concat();
        let mut topics = rec(b"DIAL", 0x800, &dial);
        topics.extend_from_slice(&info(b"Original\0", b"Also original\0", false)[24..]);
        base.extend(grup(b"DIAL", &topics));
        std::fs::write(d.path().join("Base.esm"), base).unwrap();

        let patch = |name: &str, text: &[u8], deleted| {
            let mut bytes = rec(b"TES4", 0, &sub(b"MAST", b"base.esm\0"));
            bytes.extend(info(text, b"First patch\0", deleted));
            std::fs::write(d.path().join(name), bytes).unwrap();
        };
        patch("First.esp", b"Earlier override\0", false);
        patch("Second.esp", b"Last override\0", true);
        std::fs::write(d.path().join("plugins.txt"), "*Second.esp\n*Base.esm\n*First.esp\n").unwrap();
        std::fs::write(d.path().join("loadorder.txt"), "Base.esm\nFirst.esp\nSecond.esp\n").unwrap();
        let src = Src {
            layers: vec![("Data".into(), d.path().to_path_buf())],
            profile: Some(d.path().to_path_buf()),
            cache: d.path().join("cache"),
            language: "english".into(),
        };
        let data = build(&src, true);
        let lines = data["lines"].as_array().unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0]["text"], "Last override");
        assert_eq!(lines[0]["topic"], "Greetings");
        assert!(lines[0]["quest"].as_str().unwrap().eq_ignore_ascii_case("Base.esm|000900"));
    }

}
