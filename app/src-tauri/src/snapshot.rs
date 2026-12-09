//! A portable game snapshot (tools/snapshot.js exports it on the PC with the game; tools/lib/snapshot.js reads it for
//! the Node tools): the scenes, OStimNet data, actor types, characters and the game index of one MO2 profile, so the
//! Studio runs on a machine without the game (a Mac). Used in dev mode when the machine config names a `snapshot`
//! folder (env OSV_SNAPSHOT) and no live load order (settings.rs DevConfig). Same files, checks and messages as
//! tools/lib/snapshot.js: a missing or broken file is an error that says to re-export, never a silent fallback.

use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const FORMAT: &str = "ostim-vn-game-snapshot";
pub const VERSION: i64 = 2;
const MAX_AGE_MS: i64 = 14 * 24 * 60 * 60 * 1000;
/// Why "Extend a mod" can't browse plugins: a snapshot has no plugin files.
pub const PLUGIN_BROWSER: &str = "Extend a mod requires the original plugin files. Open the Studio with the live load order.";
pub const FILES: [&str; 6] = ["scenes.json", "ostimnet.json", "actor-types.json", "game-index.json", "game-dialogue.json", "characters.json"];

fn arrays(x: &Value, keys: &[&str]) -> bool {
    x.is_object() && keys.iter().all(|k| x[*k].is_array())
}

/// the shape each file's `data` must have (tools/lib/snapshot.js `files`)
fn valid(name: &str, x: &Value) -> bool {
    match name {
        "scenes.json" => arrays(x, &["list", "base"]),
        "ostimnet.json" => x.is_null() || (x["descriptions"].is_object() && x["meta"].is_object()),
        "actor-types.json" => {
            x["npc"] == "npc" && x.as_object().is_some_and(|m| m.iter().all(|(k, v)| v.as_str().is_some_and(|s| s.to_lowercase() == *k)))
        }
        "game-index.json" => arrays(x, &["plugins", "npcs", "places", "quests"]),
        "game-dialogue.json" => arrays(x, &["plugins", "lines"]),
        "characters.json" => arrays(x, &["list"]) && x.get("fallback").is_none(),
        _ => false,
    }
}

fn fail(file: &Path, why: &str) -> String {
    format!("Game snapshot {}: {why}. Re-export the snapshot on Windows and copy the whole folder again.", file.display())
}

fn read(file: &Path) -> Result<Value, String> {
    let b = std::fs::read(file).map_err(|e| fail(file, &e.to_string()))?;
    serde_json::from_slice(b.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&b)).map_err(|e| fail(file, &e.to_string()))
}

/// days since 1970-01-01 of a proleptic Gregorian date
fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}

/// ms since the epoch of an ISO 8601 time as JavaScript's toISOString writes it ("2026-12-09T10:20:30.123Z"; a date
/// alone, no seconds, no fraction or a "+hh:mm" offset also read), or None
pub fn parse_time(s: &str) -> Option<i64> {
    let s = s.trim();
    let num = |t: &str| -> Option<i64> { (!t.is_empty() && t.bytes().all(|c| c.is_ascii_digit())).then(|| t.parse().ok()).flatten() };
    let (date, rest) = s.split_at(s.find('T').unwrap_or(s.len()));
    let mut dp = date.split('-');
    let (y, mo, d) = (num(dp.next()?)?, num(dp.next()?)?, num(dp.next()?)?);
    if dp.next().is_some() || !(1..=12).contains(&mo) || !(1..=31).contains(&d) {
        return None;
    }
    let mut ms = days(y, mo, d) * 86_400_000;
    if let Some(t) = rest.strip_prefix('T') {
        let (clock, offset) = if let Some(c) = t.strip_suffix('Z') {
            (c, 0)
        } else if let Some(i) = t.rfind(['+', '-']) {
            let (c, o) = t.split_at(i);
            let (h, m) = o[1..].split_once(':')?;
            let v = (num(h)? * 60 + num(m)?) * 60_000;
            (c, if o.starts_with('-') { -v } else { v })
        } else {
            (t, 0)
        };
        let (hms, frac) = clock.split_once('.').unwrap_or((clock, ""));
        let mut p = hms.split(':');
        let (h, mi) = (num(p.next()?)?, num(p.next()?)?);
        let sec = p.next().map(num).unwrap_or(Some(0))?;
        if p.next().is_some() || h > 24 || mi > 59 || sec > 60 {
            return None;
        }
        let frac_ms = if frac.is_empty() { 0 } else { num(&format!("{:0<3}", &frac[..frac.len().min(3)]))? };
        ms += ((h * 60 + mi) * 60 + sec) * 1000 + frac_ms - offset;
    }
    Some(ms)
}

/// "YYYY-MM-DD" (UTC) of ms since the epoch
fn date_of(ms: i64) -> String {
    let z = ms.div_euclid(86_400_000) + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", yoe + era * 400 + i64::from(m <= 2), m, d)
}

pub struct Snapshot {
    pub dir: PathBuf,
}

impl Snapshot {
    pub fn new(dir: PathBuf) -> Snapshot {
        Snapshot { dir }
    }

    fn manifest(&self) -> Result<Map<String, Value>, String> {
        let file = self.dir.join("manifest.json");
        let m = match read(&file)? {
            Value::Object(m) => m,
            _ => return Err(fail(&file, "unexpected JSON contents")),
        };
        if m.get("format").and_then(Value::as_str) != Some(FORMAT) {
            return Err(fail(&file, "unrecognized format marker"));
        }
        if m.get("version").and_then(Value::as_i64) != Some(VERSION) {
            let v = m.get("version").map(Value::to_string).unwrap_or_else(|| "undefined".into());
            return Err(fail(&file, &format!("format version {v} is unsupported (expected {VERSION})")));
        }
        let created = m.get("created").and_then(Value::as_str).and_then(parse_time);
        if !m.get("profile").is_some_and(Value::is_string) || created.is_none() || !["mods", "plugins", "sceneMods"].iter().all(|k| m.get(*k).is_some_and(Value::is_array)) {
            return Err(fail(&file, "invalid profile, timestamp or load order"));
        }
        Ok(m)
    }

    /// the manifest, after checking that every file of the snapshot is there (before anything falls back or writes)
    pub fn validate(&self) -> Result<Map<String, Value>, String> {
        let m = self.manifest()?;
        for name in FILES {
            let file = self.dir.join(name);
            match std::fs::metadata(&file) {
                Ok(md) if md.is_file() => {}
                Ok(_) => return Err(fail(&file, "expected a file")),
                Err(e) => return Err(fail(&file, &e.to_string())),
            }
        }
        Ok(m)
    }

    /// { source: "snapshot <profile> <date>", warning (older than 14 days), pluginBrowserUnavailable }
    pub fn context(&self) -> Result<Value, String> {
        let m = self.validate()?;
        let created = m["created"].as_str().and_then(parse_time).unwrap_or(0);
        let source = format!("snapshot {} {}", m["profile"].as_str().unwrap_or(""), date_of(created));
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
        let mut c = json!({ "source": source, "pluginBrowserUnavailable": PLUGIN_BROWSER });
        if now - created > MAX_AGE_MS {
            c["warning"] = json!(format!("Warning: {source} is older than 14 days. Re-export it on Windows."));
        }
        Ok(c)
    }

    /// one file's data
    pub fn read(&self, name: &str) -> Result<Value, String> {
        if !FILES.contains(&name) {
            return Err(format!("unknown snapshot file '{name}'"));
        }
        self.validate()?;
        let file = self.dir.join(name);
        match read(&file)? {
            Value::Object(mut e) if e.get("format").and_then(Value::as_str) == Some(FORMAT) && e.get("data").is_some_and(|d| valid(name, d)) => {
                Ok(e.remove("data").unwrap_or(Value::Null))
            }
            _ => Err(fail(&file, "unexpected JSON contents")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_as_javascript_writes_them() {
        assert_eq!(parse_time("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(parse_time("2026-12-09T10:20:30.123Z"), Some(1_796_811_630_123));
        assert_eq!(parse_time("2026-12-09T12:20:30+02:00"), parse_time("2026-12-09T10:20:30Z"));
        assert_eq!(parse_time("2024-02-29"), Some(days(2024, 2, 29) * 86_400_000));
        for bad in ["", "yesterday", "2026-13-01", "2026-12-09T25:00:00Z", "2026-12-09T10:20:30.1x2Z"] {
            assert_eq!(parse_time(bad), None, "{bad}");
        }
        assert_eq!(date_of(parse_time("2026-12-09T23:59:59Z").unwrap()), "2026-12-09");
        assert_eq!(date_of(parse_time("2000-02-29T00:00:00Z").unwrap()), "2000-02-29");
    }
}
