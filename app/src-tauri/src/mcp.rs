//! The live MCP endpoint: a standard MCP server (streamable HTTP, `POST /mcp`) on the app's local port, whose tool
//! calls the open Studio page carries out against the packs it has loaded (view/dev/studio/js/mcp/bridge.js). The page
//! long-polls `/api/mcp/poll` for the calls and answers each with `/api/mcp/reply`; `/api/mcp/status` tells it which
//! AI app is connected. With no page open, `initialize` and the lists are answered from the tools' manifest
//! (view/dev/studio/js/mcp/manifest.json) and a tool call says to open the Studio first.
//! `OStimVNStudio --mcp` (proxy below) carries stdio MCP to this endpoint for apps that only speak stdio.

use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

/// How long a page counts as open after it was last heard from (it polls again at once, and sends its status
/// request every few seconds even while it works on a call).
const PAGE_GRACE: Duration = if cfg!(test) { Duration::from_millis(300) } else { Duration::from_secs(8) };
/// How long a tool call waits for the page (it may be asking the user something, like a file changed on disk).
const CALL_TIMEOUT: Duration = Duration::from_secs(180);
pub const POLL_WAIT: Duration = Duration::from_secs(20);

pub const STALE: &str = "ERROR: the only open Studio tab runs older code than the Studio has now, so it can't take the call (it would answer with outdated tools).\nFIX: ask the user to save their work in that Studio tab and reload it (F5), then call the tool again.";
/// How long a page told to reload (older code) makes a tool call say so, instead of "not open".
const STALE_GRACE: Duration = Duration::from_secs(60);

/// The version of the Studio code the server serves: a hash of the Studio pages' js/ (`web`: view/dev/studio, web/ in
/// dev mode) .js file names, sizes and times
/// A page loaded before the files changed sends an older one and is told to
/// reload; it takes no calls.
pub fn code_version(web: &Path) -> String {
    use sha1::{Digest, Sha1};
    let root = web.join("js");
    let mut files: Vec<(String, u64, u64)> = Vec::new();
    let mut todo = vec![root.clone()];
    while let Some(d) = todo.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                todo.push(p);
            } else if p.extension().is_some_and(|x| x == "js") {
                let Ok(m) = e.metadata() else { continue };
                let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|t| t.as_secs()).unwrap_or(0);
                let rel = p.strip_prefix(&root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default();
                files.push((rel, m.len(), t));
            }
        }
    }
    files.sort();
    let mut h = Sha1::new();
    for (rel, len, t) in files {
        h.update(format!("{rel}|{len}|{t}\n").as_bytes());
    }
    h.finalize().iter().take(6).map(|b| format!("{b:02x}")).collect()
}

pub const NOT_OPEN: &str = "ERROR: the OStim VN Studio is not open, so nothing was done.\nFIX: ask the user to open the OStim VN Studio and keep it open while you work (every change shows up there live), then call the tool again.";

#[derive(Default)]
struct State {
    queue: VecDeque<(u64, Value)>,
    /// calls a page took and has not answered yet: id -> (the page, the call)
    taken: HashMap<u64, (String, Value)>,
    replies: HashMap<u64, Option<Value>>,
    next: u64,
    polling: usize,
    /// the pages in a long poll now (they count as heard from all the while)
    polling_pages: HashMap<String, usize>,
    /// the one page that carries out the calls (the first one open; the next when it goes away). Each page has its own
    /// copy of the open mod in memory, so calls spread over two tabs would edit two copies and lose changes.
    owner: Option<String>,
    /// each page (a tab, the app's window) by the id it sends: when it was last heard from
    pages: HashMap<String, Instant>,
    /// pages running older code (told to reload): when last heard from
    stale: HashMap<String, Instant>,
    client: Option<Value>,
    first_call: Option<Instant>,
    last_call: Option<Instant>,
    calls: u64,
}

#[derive(Default)]
pub struct Bridge {
    s: Mutex<State>,
    cv: Condvar,
}

pub enum Forward {
    Reply(Value),
    NoPage,
    /// only a page with older code is open (it was told to reload)
    Stale,
    Timeout,
}

impl Bridge {
    fn page_open(s: &State) -> bool {
        s.polling > 0 || s.pages.values().any(|t| t.elapsed() < PAGE_GRACE)
    }

    fn alive(s: &State, page: &str) -> bool {
        s.polling_pages.contains_key(page) || s.pages.get(page).is_some_and(|t| t.elapsed() < PAGE_GRACE)
    }

    /// Whether this page carries out the calls: it is the owner, or the owner is gone (then it becomes the owner).
    fn take_owner(s: &mut State, page: &str) -> bool {
        let free = match &s.owner {
            None => true,
            Some(o) => o == page || !Self::alive(s, o),
        };
        if free {
            s.owner = Some(page.to_owned());
        }
        free
    }

    /// A page said it is closing (its pagehide): the next page takes the calls at once, and the calls it took and
    /// did not answer go back in the queue.
    pub fn bye(&self, page: &str) {
        let mut s = self.s.lock().unwrap();
        s.pages.remove(page);
        if s.owner.as_deref() == Some(page) {
            s.owner = None;
        }
        self.cv.notify_all();
    }

    pub fn page_connected(&self) -> bool {
        let s = self.s.lock().unwrap();
        Self::page_open(&s) || Self::stale_open(&s)
    }

    fn stale_open(s: &State) -> bool {
        s.stale.values().any(|t| t.elapsed() < STALE_GRACE)
    }

    /// A page with older code polled: it takes no calls and is no longer an open page (it reloads).
    pub fn stale_seen(&self, page: &str) {
        let mut s = self.s.lock().unwrap();
        s.stale.insert(page.to_owned(), Instant::now());
        s.stale.retain(|_, t| t.elapsed() < Duration::from_secs(600));
        s.pages.remove(page);
        if s.owner.as_deref() == Some(page) {
            s.owner = None;
        }
        self.cv.notify_all();
    }

    /// A page was heard from (its poll, its status request).
    pub fn seen(&self, page: &str) {
        let mut s = self.s.lock().unwrap();
        s.pages.insert(page.to_owned(), Instant::now());
        s.pages.retain(|_, t| t.elapsed() < Duration::from_secs(600));
    }

    /// Passes one JSON-RPC message to the page and waits for its response.
    pub fn forward(&self, msg: Value) -> Forward {
        let mut s = self.s.lock().unwrap();
        if !Self::page_open(&s) {
            return if Self::stale_open(&s) { Forward::Stale } else { Forward::NoPage };
        }
        s.next += 1;
        let id = s.next;
        s.queue.push_back((id, msg));
        s.replies.insert(id, None);
        self.cv.notify_all();
        let until = Instant::now() + CALL_TIMEOUT;
        loop {
            if let Some(Some(_)) = s.replies.get(&id) {
                s.taken.remove(&id);
                return Forward::Reply(s.replies.remove(&id).flatten().unwrap_or(Value::Null));
            }
            // a page that took the call and went away (closed, reloaded) without answering: the call goes back in the
            // queue for the page that is open now
            let lost = s.taken.get(&id).is_some_and(|(page, _)| !Self::alive(&s, page));
            if lost {
                let (_, m) = s.taken.remove(&id).unwrap();
                s.queue.push_front((id, m));
                self.cv.notify_all();
            }
            let now = Instant::now();
            // a call still queued when no page is left is not going to be answered
            let queued = s.queue.iter().any(|(i, _)| *i == id);
            if now >= until || (queued && !Self::page_open(&s)) {
                s.queue.retain(|(i, _)| *i != id);
                s.taken.remove(&id);
                s.replies.remove(&id);
                return if queued { Forward::NoPage } else { Forward::Timeout };
            }
            let wait = (until - now).min(Duration::from_secs(1));
            s = self.cv.wait_timeout(s, wait).unwrap().0;
        }
    }

    /// A page's long poll: the calls waiting for it (none after `wait`).
    pub fn poll(&self, page: &str, wait: Duration) -> Vec<Value> {
        let mut s = self.s.lock().unwrap();
        s.polling += 1;
        *s.polling_pages.entry(page.to_owned()).or_insert(0) += 1;
        s.pages.insert(page.to_owned(), Instant::now());
        let until = Instant::now() + wait;
        // only the owner takes calls; another page waits (and takes over when the owner goes away)
        let mut mine = Self::take_owner(&mut s, page);
        while s.queue.is_empty() || !mine {
            let now = Instant::now();
            if now >= until {
                break;
            }
            s = self.cv.wait_timeout(s, (until - now).min(Duration::from_secs(1))).unwrap().0;
            mine = Self::take_owner(&mut s, page);
        }
        let taken: Vec<(u64, Value)> = if mine { s.queue.drain(..).collect() } else { Vec::new() };
        for (id, msg) in &taken {
            s.taken.insert(*id, (page.to_owned(), msg.clone()));
        }
        s.polling -= 1;
        if let Some(n) = s.polling_pages.get_mut(page) {
            *n -= 1;
            if *n == 0 {
                s.polling_pages.remove(page);
            }
        }
        s.pages.insert(page.to_owned(), Instant::now());
        taken.into_iter().map(|(id, msg)| json!({ "id": id, "msg": msg })).collect()
    }

    pub fn reply(&self, id: u64, response: Value) -> bool {
        let mut s = self.s.lock().unwrap();
        let known = s.replies.contains_key(&id);
        if known {
            s.replies.insert(id, Some(response));
            // answered: a copy put back in the queue (its page looked gone) must not run again
            s.queue.retain(|(i, _)| *i != id);
            s.taken.remove(&id);
            self.cv.notify_all();
        }
        known
    }

    /// `page`: the asking page; `here` says whether it carries out the calls (false: another Studio tab or window does)
    pub fn status(&self, page: Option<&str>) -> Value {
        let s = self.s.lock().unwrap();
        let ago = |t: Option<Instant>| t.map(|t| t.elapsed().as_millis() as u64);
        let here = page.is_none_or(|p| s.owner.as_deref().is_none_or(|o| o == p || !Self::alive(&s, o)));
        json!({
            "client": s.client, "calls": s.calls, "firstCallAgo": ago(s.first_call), "lastCallAgo": ago(s.last_call),
            "page": Self::page_open(&s), "here": here,
        })
    }

    fn saw_client(&self, info: Option<&Value>) {
        let mut s = self.s.lock().unwrap();
        s.client = Some(info.cloned().unwrap_or_else(|| json!({ "name": "an MCP client" })));
    }

    fn saw_call(&self) {
        let mut s = self.s.lock().unwrap();
        let now = Instant::now();
        s.first_call.get_or_insert(now);
        s.last_call = Some(now);
        s.calls += 1;
    }
}

/// The tools' manifest: server info, protocol versions, instructions, tools, resources, prompts.
/// `web`: the Studio's pages (view/dev/studio; web/ in dev mode).
pub fn manifest(web: &Path) -> Value {
    Value::Object(crate::util::read_json(&web.join("js").join("mcp").join("manifest.json")))
}

fn rpc_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}
fn rpc_error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// The answers that need no page: initialize, ping, and (no page open) the lists and a "not open" tool reply.
/// `forward` is None when no Studio page can take the call.
pub fn answer(m: &Value, msg: &Value, forward: Option<&dyn Fn(Value) -> Forward>) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let Some(id) = id else { return None };
    if msg.get("jsonrpc").and_then(Value::as_str) != Some("2.0") || method.is_empty() {
        return Some(rpc_error(&id, -32600, "invalid request"));
    }
    let versions: Vec<&str> = m.get("versions").and_then(Value::as_array).map(|v| v.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    match method {
        "initialize" => {
            let want = msg.pointer("/params/protocolVersion").and_then(Value::as_str).unwrap_or("");
            let v = if versions.contains(&want) { want } else { versions.first().copied().unwrap_or("2025-06-18") };
            return Some(rpc_result(&id, json!({
                "protocolVersion": v,
                "capabilities": { "tools": { "listChanged": false }, "resources": { "listChanged": false }, "prompts": { "listChanged": false } },
                "serverInfo": m.get("serverInfo").cloned().unwrap_or(json!({ "name": "osv-studio", "version": "1.0.0" })),
                "instructions": m.get("instructions").cloned().unwrap_or(Value::Null),
            })));
        }
        "ping" => return Some(rpc_result(&id, json!({}))),
        _ => {}
    }
    if let Some(f) = forward {
        match f(msg.clone()) {
            Forward::Reply(r) if !r.is_null() => return Some(r),
            Forward::Reply(_) => return Some(rpc_error(&id, -32603, "the Studio gave no answer")),
            Forward::Timeout => {
                if method == "tools/call" {
                    return Some(rpc_result(&id, json!({ "content": [{ "type": "text", "text": "ERROR: the Studio did not answer in time (it may be waiting for the user in a dialog).\nFIX: ask the user to look at the Studio, then call the tool again." }], "isError": true })));
                }
                return Some(rpc_error(&id, -32603, "the Studio did not answer in time"));
            }
            Forward::Stale if method == "tools/call" => return Some(rpc_result(&id, json!({ "content": [{ "type": "text", "text": STALE }], "isError": true }))),
            Forward::NoPage | Forward::Stale => {}
        }
    }
    Some(match method {
        "tools/list" => rpc_result(&id, json!({ "tools": m.get("tools").cloned().unwrap_or(json!([])) })),
        "resources/list" => rpc_result(&id, json!({ "resources": m.get("resources").cloned().unwrap_or(json!([])) })),
        "resources/templates/list" => rpc_result(&id, json!({ "resourceTemplates": [] })),
        "prompts/list" => rpc_result(&id, json!({ "prompts": m.get("prompts").cloned().unwrap_or(json!([])) })),
        "tools/call" => rpc_result(&id, json!({ "content": [{ "type": "text", "text": NOT_OPEN }], "isError": true })),
        "resources/read" | "prompts/get" => rpc_error(&id, -32002, "open the OStim VN Studio first"),
        _ => rpc_error(&id, -32601, &format!("method not found: {method}")),
    })
}

/// `POST /mcp`: one JSON-RPC message (or a batch). Returns the response body, or None (only notifications: 202).
pub fn handle_post(bridge: &Bridge, web: &Path, body: &[u8]) -> Result<Option<Value>, Value> {
    let v: Value = serde_json::from_slice(body).map_err(|e| json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("parse error: {e}") } }))?;
    let m = manifest(web);
    let one = |msg: &Value| -> Option<Value> {
        match msg.get("method").and_then(Value::as_str) {
            Some("initialize") => bridge.saw_client(msg.pointer("/params/clientInfo")),
            Some("tools/call") => bridge.saw_call(),
            _ => {}
        }
        let fwd = |x: Value| bridge.forward(x);
        let open = bridge.page_connected();
        answer(&m, msg, if open { Some(&fwd as &dyn Fn(Value) -> Forward) } else { None })
    };
    Ok(match &v {
        Value::Array(list) => {
            let out: Vec<Value> = list.iter().filter_map(one).collect();
            (!out.is_empty()).then_some(Value::Array(out))
        }
        _ => one(&v),
    })
}

// ---------------------------------------------------------------- OStimVNStudio --mcp: stdio <-> the running app

/// A tiny HTTP/1.1 POST to 127.0.0.1 (no TLS, no redirects): the status and the body.
fn http_post(port: u16, path: &str, body: &[u8], timeout: Duration) -> std::io::Result<(u16, Vec<u8>)> {
    use std::io::{Read, Write};
    let mut s = std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(2))?;
    s.set_read_timeout(Some(timeout))?;
    let head = format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    s.write_all(head.as_bytes())?;
    s.write_all(body)?;
    let mut raw = Vec::new();
    s.read_to_end(&mut raw)?;
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or_else(|| std::io::Error::other("bad reply"))?;
    let head = String::from_utf8_lossy(&raw[..split]).to_string();
    let status = head.split_whitespace().nth(1).and_then(|x| x.parse().ok()).unwrap_or(0);
    let mut body = raw[split + 4..].to_vec();
    if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        body = dechunk(&body);
    }
    Ok((status, body))
}

fn dechunk(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let Some(end) = b[i..].windows(2).position(|w| w == b"\r\n") else { break };
        let n = usize::from_str_radix(String::from_utf8_lossy(&b[i..i + end]).trim(), 16).unwrap_or(0);
        i += end + 2;
        if n == 0 || i + n > b.len() {
            break;
        }
        out.extend_from_slice(&b[i..i + n]);
        i += n + 2;
    }
    out
}

/// The port of the running app: `<state>/server.json`, else 8777.
pub fn running_port(state: &Path) -> u16 {
    crate::util::read_json(&state.join("server.json")).get("port").and_then(Value::as_u64).map(|p| p as u16).unwrap_or(8777)
}

/// Runs the stdio proxy until stdin ends: each line is a JSON-RPC message for the running app's /mcp. When the app is
/// not running, `manifest` answers (the tools are listed; a call says to open the Studio first).
pub fn stdio_proxy(state: &Path, manifest: Value) {
    use std::io::{BufRead, Write};
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let port = running_port(state);
        let reply: Option<Vec<u8>> = match http_post(port, "/mcp", line.as_bytes(), CALL_TIMEOUT + Duration::from_secs(10)) {
            Ok((200, body)) => Some(body),
            Ok((202, _)) => None,
            Ok((status, body)) => {
                eprintln!("[OStimVNStudio --mcp] the app answered {status}: {}", String::from_utf8_lossy(&body));
                local_answer(&manifest, line)
            }
            Err(_) => local_answer(&manifest, line),
        };
        if let Some(r) = reply {
            let text = String::from_utf8_lossy(&r).replace(['\r', '\n'], "");
            let _ = writeln!(out, "{text}");
            let _ = out.flush();
        }
    }
}

fn local_answer(m: &Value, line: &str) -> Option<Vec<u8>> {
    let v: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => return Some(serde_json::to_vec(&json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("parse error: {e}") } })).unwrap()),
    };
    let r = match &v {
        Value::Array(list) => {
            let out: Vec<Value> = list.iter().filter_map(|x| answer(m, x, None)).collect();
            (!out.is_empty()).then_some(Value::Array(out))
        }
        _ => answer(m, &v, None),
    };
    r.map(|r| serde_json::to_vec(&r).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m() -> Value {
        json!({ "versions": ["2025-06-18", "2025-03-26"], "serverInfo": { "name": "osv-studio" }, "instructions": "x", "tools": [{ "name": "guide" }], "resources": [], "prompts": [] })
    }

    #[test]
    fn answers_without_a_page() {
        let init = answer(&m(), &json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } }), None).unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-03-26");
        let list = answer(&m(), &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }), None).unwrap();
        assert_eq!(list["result"]["tools"][0]["name"], "guide");
        let call = answer(&m(), &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "guide" } }), None).unwrap();
        assert_eq!(call["result"]["isError"], true);
        assert!(call["result"]["content"][0]["text"].as_str().unwrap().contains("not open"));
        assert!(answer(&m(), &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), None).is_none());
    }

    #[test]
    fn a_page_with_older_code_takes_no_calls() {
        let b = Bridge::default();
        b.seen("old");
        b.stale_seen("old");
        assert!(b.page_connected());
        let fwd = |x: Value| b.forward(x);
        let call = answer(&m(), &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "guide" } }), Some(&fwd as &dyn Fn(Value) -> Forward)).unwrap();
        assert!(call["result"]["content"][0]["text"].as_str().unwrap().contains("older code"));
        let list = answer(&m(), &json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/list" }), Some(&fwd as &dyn Fn(Value) -> Forward)).unwrap();
        assert_eq!(list["result"]["tools"][0]["name"], "guide");
    }

    #[test]
    fn the_code_version_follows_the_files() {
        let d = tempfile::tempdir().unwrap();
        let js = d.path().join("js").join("mcp");
        std::fs::create_dir_all(&js).unwrap();
        std::fs::write(js.join("tools.js"), "a").unwrap();
        let v1 = code_version(d.path());
        assert_eq!(v1, code_version(d.path()));
        std::fs::write(js.join("tools.js"), "ab").unwrap();
        assert_ne!(v1, code_version(d.path()));
    }

    #[test]
    fn a_page_answers_the_calls() {
        let b = std::sync::Arc::new(Bridge::default());
        assert!(matches!(b.forward(json!({})), Forward::NoPage));
        let b2 = b.clone();
        let page = std::thread::spawn(move || {
            for _ in 0..50 {
                for c in b2.poll("p1", Duration::from_millis(200)) {
                    let id = c["id"].as_u64().unwrap();
                    b2.reply(id, json!({ "jsonrpc": "2.0", "id": c["msg"]["id"], "result": { "echo": c["msg"]["method"] } }));
                    return;
                }
            }
        });
        // wait until the page polls
        for _ in 0..100 {
            if b.page_connected() {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        match b.forward(json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call" })) {
            Forward::Reply(r) => assert_eq!(r["result"]["echo"], "tools/call"),
            _ => panic!("no reply"),
        }
        page.join().unwrap();
    }

    #[test]
    fn a_call_lost_with_its_page_goes_to_the_next_one() {
        let b = std::sync::Arc::new(Bridge::default());
        b.seen("gone");
        let b2 = b.clone();
        let pages = std::thread::spawn(move || {
            // the first page takes the call and is closed before it answers
            let mut took = Vec::new();
            for _ in 0..50 {
                took = b2.poll("gone", Duration::from_millis(100));
                if !took.is_empty() {
                    break;
                }
            }
            assert_eq!(took.len(), 1);
            // the page opened after it gets the same call, and answers it once
            for _ in 0..100 {
                for c in b2.poll("new", Duration::from_millis(100)) {
                    let id = c["id"].as_u64().unwrap();
                    assert!(b2.reply(id, json!({ "result": "done" })));
                    return;
                }
            }
            panic!("the call never came back");
        });
        match b.forward(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call" })) {
            Forward::Reply(r) => assert_eq!(r["result"], "done"),
            _ => panic!("no reply"),
        }
        pages.join().unwrap();
        assert!(b.s.lock().unwrap().queue.is_empty());
    }

    #[test]
    fn one_page_takes_the_calls() {
        let b = std::sync::Arc::new(Bridge::default());
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let took: std::sync::Arc<Mutex<Vec<&'static str>>> = Default::default();
        let mut pages = Vec::new();
        for name in ["first", "second"] {
            let (b2, stop2, took2) = (b.clone(), stop.clone(), took.clone());
            pages.push(std::thread::spawn(move || {
                while !stop2.load(std::sync::atomic::Ordering::Relaxed) {
                    for c in b2.poll(name, Duration::from_millis(50)) {
                        took2.lock().unwrap().push(name);
                        b2.reply(c["id"].as_u64().unwrap(), json!({ "result": name }));
                    }
                }
            }));
            // the first page is open before the second
            std::thread::sleep(Duration::from_millis(30));
        }
        let calls: Vec<_> = (0..6)
            .map(|i| {
                let b2 = b.clone();
                std::thread::spawn(move || matches!(b2.forward(json!({ "jsonrpc": "2.0", "id": i, "method": "tools/call" })), Forward::Reply(_)))
            })
            .collect();
        for c in calls {
            assert!(c.join().unwrap());
        }
        assert!(took.lock().unwrap().iter().all(|p| *p == "first"), "{:?}", took.lock().unwrap());
        assert_eq!(b.status(Some("second"))["here"], false);
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        for p in pages {
            p.join().unwrap();
        }
        // the first page closes (its pagehide): the second takes the calls at once
        assert_eq!(b.status(Some("second"))["here"], false);
        b.bye("first");
        assert_eq!(b.status(Some("second"))["here"], true);
    }

    #[test]
    fn dechunks() {
        assert_eq!(dechunk(b"3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n"), b"abcde");
    }
}
