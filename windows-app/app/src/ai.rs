// Optional: asks an AI model for a summary, only when the reader presses the button. Two kinds of place are accepted:
// - http:// on this computer (Ollama, LM Studio, llama.cpp and others): nothing leaves it;
// - https:// anywhere: a service such as Groq or NVIDIA NIM, with the key that was saved for exactly that address (keys.rs).
// All of them speak the same language: OpenAI's /models and /chat/completions.
use crate::{keys, net};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, ErrorKind, Read, Write},
    net::{SocketAddr, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Default)]
struct Talk {
    text: String,
    done: bool,
    error: Option<String>,
    status: u16,
    thinking: bool,
    cut: bool,
    links: Vec<(String, String)>,
    stop: Arc<AtomicBool>,
}

/// what went wrong, and the number the service gave with it (0: none)
type Trouble = (String, u16);

#[derive(Clone, Default)]
pub struct Local(Arc<Mutex<Talk>>);

struct Place {
    host: String,
    port: u16,
    path: String,
    far: bool,
}

/// a service on the internet, or this computer
fn place(url: &str) -> Option<Place> {
    here(url).or_else(|| far(url))
}

/// https://api.groq.com/openai/v1 -> its parts
fn far(url: &str) -> Option<Place> {
    let rest = url.trim().strip_prefix("https://")?;
    let (who, path) = rest.split_once('/').map(|(a, b)| (a, format!("/{b}"))).unwrap_or((rest, String::new()));
    let (host, port) = who.split_once(':').unwrap_or((who, "443"));
    let host = host.to_ascii_lowercase();
    let named = !host.is_empty() && host.len() < 250 && host.chars().all(|c| c.is_ascii_alphanumeric() || "-.".contains(c)) && !host.starts_with(['-', '.']);
    (named && plain(&path)).then_some(Place { host, port: port.parse().ok()?, path: path.trim_end_matches('/').to_string(), far: true })
}

fn plain(path: &str) -> bool {
    path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c))
}

/// http://localhost:11434/v1 -> its parts; anything that isn't this computer is refused
fn here(url: &str) -> Option<Place> {
    let rest = url.trim().strip_prefix("http://")?;
    let (who, path) = rest.split_once('/').map(|(a, b)| (a, format!("/{b}"))).unwrap_or((rest, String::new()));
    let (host, port) = match who.strip_prefix("[::1]") {
        Some(p) => ("[::1]", if p.is_empty() { "80" } else { p.strip_prefix(':')? }),
        None => who.split_once(':').unwrap_or((who, "80")),
    };
    let host = host.to_ascii_lowercase();
    (["localhost", "127.0.0.1", "[::1]"].contains(&host.as_str()) && plain(&path)).then_some(Place { host, port: port.parse().ok()?, path: path.trim_end_matches('/').to_string(), far: false })
}

/// waits as long as the model needs, but stops at once when asked to
struct Patient {
    line: TcpStream,
    stop: Arc<AtomicBool>,
    until: Instant,
}
impl Read for Patient {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        loop {
            if self.stop.load(Ordering::Relaxed) {
                return Err(std::io::Error::other("stopped"));
            }
            match self.line.read(into) {
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) && Instant::now() < self.until => {}
                other => return other,
            }
        }
    }
}

/// sends one request; `each` gets every line of the answer
fn ask(at: &Place, what: &str, body: Option<&Value>, stop: Arc<AtomicBool>, patience: Duration, each: &mut dyn FnMut(&str)) -> Result<(), Trouble> {
    if at.far {
        return ask_far(at, what, body, stop, each);
    }
    ask_here(at, what, body, stop, patience, each)
}

/// a service: over HTTPS with its key
fn ask_far(at: &Place, what: &str, body: Option<&Value>, stop: Arc<AtomicBool>, each: &mut dyn FnMut(&str)) -> Result<(), Trouble> {
    let key = keys::get(&format!("{}:{}", at.host, at.port)).unwrap_or_default();
    let data = body.map(|b| b.to_string().into_bytes());
    let mut text = Lines::default();
    let q = net::Ask { host: &at.host, port: at.port, path: &format!("{}{what}", at.path), key: &key, body: data.as_deref(), stop: &stop };
    let status = net::talk(&q, &mut |code, part| {
        text.keep = code != 200;
        text.add(part, each)
    })
    .map_err(|e| (e, 0))?;
    text.add(b"\n", each);
    if status == 200 { Ok(()) } else { Err(text.trouble(status)) }
}

fn ask_here(at: &Place, what: &str, body: Option<&Value>, stop: Arc<AtomicBool>, patience: Duration, each: &mut dyn FnMut(&str)) -> Result<(), Trouble> {
    let off = || ("off".to_string(), 0);
    let homes: &[&str] = match at.host.as_str() {
        "[::1]" => &["[::1]"],
        "localhost" => &["127.0.0.1", "[::1]"],
        _ => &["127.0.0.1"],
    };
    let line = homes.iter().filter_map(|h| format!("{h}:{}", at.port).parse::<SocketAddr>().ok()).find_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(3)).ok()).ok_or_else(off)?;
    line.set_read_timeout(Some(Duration::from_millis(250))).map_err(|_| off())?;
    let data = body.map(|b| b.to_string()).unwrap_or_default();
    let verb = if body.is_some() { "POST" } else { "GET" };
    let head = format!("{verb} {}{what} HTTP/1.1\r\nHost: {}:{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", at.path, at.host, at.port, data.len());
    let mut out = line.try_clone().map_err(|_| off())?;
    out.write_all(head.as_bytes()).and_then(|_| out.write_all(data.as_bytes())).map_err(|_| off())?;
    let mut from = BufReader::new(Patient { line, stop: stop.clone(), until: Instant::now() + patience });
    let lost = |_| if stop.load(Ordering::Relaxed) { ("stopped".to_string(), 0) } else { off() };

    let (mut status, mut chunked, mut length, mut first) = (0u16, false, None, true);
    loop {
        let mut l = String::new();
        if from.read_line(&mut l).map_err(lost)? == 0 {
            return Err(off());
        }
        let l = l.trim_end().to_ascii_lowercase();
        if first {
            status = l.split(' ').nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
            first = false;
        } else if l.is_empty() {
            break;
        } else if l.starts_with("transfer-encoding:") && l.contains("chunked") {
            chunked = true;
        } else if let Some(n) = l.strip_prefix("content-length:") {
            length = n.trim().parse::<usize>().ok();
        }
    }
    let mut text = Lines { keep: status != 200, ..Lines::default() };
    if chunked {
        loop {
            let mut l = String::new();
            if from.read_line(&mut l).map_err(lost)? == 0 {
                break;
            }
            let n = usize::from_str_radix(l.trim().split(';').next().unwrap_or(""), 16).map_err(|_| off())?;
            if n == 0 || n > 16 << 20 {
                break;
            }
            let mut part = vec![0; n + 2]; // and the line end after it
            from.read_exact(&mut part).map_err(lost)?;
            text.add(&part[..n], each);
        }
    } else {
        let (mut left, mut part) = (length.unwrap_or(usize::MAX), vec![0; 8192]);
        while left > 0 {
            let most = left.min(part.len());
            let n = from.read(&mut part[..most]).map_err(lost)?;
            if n == 0 {
                break;
            }
            left -= n;
            text.add(&part[..n], each);
        }
    }
    text.add(b"\n", each);
    if status != 200 {
        return Err(text.trouble(status));
    }
    Ok(())
}

#[derive(Default)]
struct Lines {
    rest: Vec<u8>,
    all: Vec<u8>,
    keep: bool,
}
impl Lines {
    /// the service's own words about what went wrong; they are worded a little differently everywhere
    fn trouble(&self, status: u16) -> Trouble {
        let mut v: Value = serde_json::from_slice(&self.all).unwrap_or(Value::Null);
        if v.is_array() {
            v = v[0].take();
        }
        let said = [&v["error"]["message"], &v["error"], &v["detail"], &v["message"], &v["title"]].into_iter().find_map(|m| m.as_str()).unwrap_or("").trim().to_string();
        (if said.is_empty() { format!("error {status}") } else { said }, status)
    }
    fn add(&mut self, part: &[u8], each: &mut dyn FnMut(&str)) {
        if self.keep {
            return self.all.extend_from_slice(&part[..part.len().min(65536 - self.all.len().min(65536))]);
        }
        self.rest.extend_from_slice(part);
        while let Some(i) = self.rest.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.rest.drain(..=i).collect();
            each(String::from_utf8_lossy(&line).trim());
        }
    }
}

impl Local {
    pub fn models(&self, q: &Value) -> Value {
        let Some(at) = place(q["url"].as_str().unwrap_or("")) else { return json!({"error": "address"}) };
        let mut all = String::new();
        match ask(&at, "/models", None, Arc::default(), Duration::from_secs(10), &mut |l| all.push_str(l)) {
            Ok(_) => {
                let v: Value = serde_json::from_str(&all).unwrap_or(Value::Null);
                json!({"models": v["data"].as_array().or(v.as_array()).map(|a| a.iter().filter_map(|m| m["id"].as_str()).collect::<Vec<_>>()).unwrap_or_default()})
            }
            Err((e, n)) => json!({"error": e, "status": n}),
        }
    }

    /// starts writing in the background; progress() gives the text so far
    pub fn start(&self, q: &Value) -> Value {
        let Some(at) = place(q["url"].as_str().unwrap_or("")) else { return json!({"error": "address"}) };
        let s = |k: &str| q[k].as_str().unwrap_or("").to_string();
        if s("model").is_empty() {
            return json!({"error": "model"});
        }
        self.stop();
        let stop = Arc::<AtomicBool>::default();
        *self.0.lock().unwrap() = Talk { stop: stop.clone(), ..Talk::default() };
        let mut body = json!({"model": s("model"), "stream": true, "messages": [{"role": "user", "content": s("prompt")}]});
        if !at.far {
            body["temperature"] = 0.2.into();      // some services refuse it for their newer models
        }
        for (k, v) in q["more"].as_object().into_iter().flatten() {
            if ["tools", "tool_choice", "max_tokens"].contains(&k.as_str()) {
                body[k] = v.clone();
            }
        }
        let me = self.clone();
        std::thread::spawn(move || {
            // a newer question replaces this one: then its answer is dropped
            let mine = |f: &mut dyn FnMut(&mut Talk)| {
                let mut t = me.0.lock().unwrap();
                if Arc::ptr_eq(&t.stop, &stop) && !stop.load(Ordering::Relaxed) {
                    f(&mut t);
                }
            };
            let end = ask(&at, "/chat/completions", Some(&body), stop.clone(), Duration::from_secs(900), &mut |l| {
                let l = l.strip_prefix("data:").unwrap_or(l).trim();
                let Ok(v) = serde_json::from_str::<Value>(l) else { return };
                let c = &v["choices"][0];
                let said = if c["delta"].is_object() { &c["delta"] } else { &c["message"] };
                if let Some(more) = said["content"].as_str() {
                    mine(&mut |t| t.text.push_str(more));
                }
                if said["reasoning"].is_string() || said["reasoning_content"].is_string() {
                    mine(&mut |t| t.thinking = true);
                }
                for a in said["annotations"].as_array().into_iter().flatten() {
                    let u = &a["url_citation"];
                    if let Some(url) = u["url"].as_str() {
                        mine(&mut |t| if t.links.len() < 30 && !t.links.iter().any(|l| l.0 == url) { t.links.push((url.into(), u["title"].as_str().unwrap_or("").into())) });
                    }
                }
                if c["finish_reason"] == "length" {
                    mine(&mut |t| t.cut = true);
                }
                if let Some(e) = v["error"]["message"].as_str() {
                    mine(&mut |t| t.error = Some(e.into()));
                }
            });
            mine(&mut |t| {
                t.done = true;
                if let Err((e, n)) = &end {
                    (t.error, t.status) = (Some(e.clone()), *n);
                }
            });
        });
        self.progress()
    }

    pub fn progress(&self) -> Value {
        let t = self.0.lock().unwrap();
        let links: Vec<_> = t.links.iter().map(|(u, n)| json!({"url": u, "title": n})).collect();
        json!({"text": t.text, "done": t.done, "error": t.error, "status": t.status, "thinking": t.thinking, "cut": t.cut, "links": links})
    }

    pub fn stop(&self) -> Value {
        let mut t = self.0.lock().unwrap();
        t.stop.store(true, Ordering::Relaxed);
        if !t.done {
            (t.done, t.error) = (true, Some("stopped".into()));      // the line itself closes with the next word that arrives
        }
        json!({"stopped": true})
    }

    /// keeps a key for one address, or removes it when it is empty
    pub fn key(&self, q: &Value) -> Value {
        match place(q["url"].as_str().unwrap_or("")) {
            Some(at) if at.far => keys::save(&format!("{}:{}", at.host, at.port), q["key"].as_str().unwrap_or("")),
            _ => json!({"error": "address"}),
        }
    }

    /// whether there is a key for this address, and how it ends
    pub fn has_key(&self, q: &Value) -> Value {
        let key = place(q["url"].as_str().unwrap_or("")).filter(|at| at.far).and_then(|at| keys::get(&format!("{}:{}", at.host, at.port)));
        json!({"saved": key.is_some(), "end": key.map(|k| keys::end(&k))})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_this_computer() {
        for good in ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1/", "http://[::1]:8080", "http://LOCALHOST"] {
            assert!(!place(good).unwrap().far, "{good}");
        }
        for bad in ["http://example.com/v1", "http://localhost.example.com", "http://localhost@example.com/", "http://192.168.1.5:11434/v1", "http://localhost:99999", "http://localhost:80/a b", "http://localhost:80/\r\nX: y", "file:///c:/x", ""] {
            assert!(place(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn services() {
        for (good, host, path) in [("https://api.groq.com/openai/v1", "api.groq.com:443", "/openai/v1"), ("https://Integrate.api.nvidia.com/v1/", "integrate.api.nvidia.com:443", "/v1"), ("https://ai.my-firm.in:8443", "ai.my-firm.in:8443", "")] {
            let p = place(good).unwrap();
            assert!(p.far && format!("{}:{}", p.host, p.port) == host && p.path == path, "{good}");
        }
        for bad in ["https://", "https://a b/v1", "https://user:pw@api.groq.com/v1", "https://api.groq.com@evil.com/v1", "https://api.groq.com:x/v1", "https://api.groq.com/v1?x=1", "https://api.groq.com/\r\nX: y", "https://-x.com", "ftp://api.groq.com"] {
            assert!(place(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn trouble_in_many_words() {
        for (body, want) in [(r#"{"error":{"message":"No."}}"#, "No."), (r#"{"error":"No."}"#, "No."), (r#"{"status":401,"title":"Unauthorized","detail":"No."}"#, "No."), (r#"[{"error":{"message":"No."}}]"#, "No."), ("<html>", "error 401")] {
            let l = Lines { all: body.into(), keep: true, ..Lines::default() };
            assert_eq!(l.trouble(401), (want.to_string(), 401));
        }
    }

    fn serve(answer: Vec<String>) -> u16 {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut b = [0; 4096];
            let _ = s.read(&mut b);
            for part in &answer {
                let _ = s.write_all(part.as_bytes());
                std::thread::sleep(Duration::from_millis(300));
            }
        });
        port
    }

    fn finish(l: &Local) -> Value {
        for _ in 0..100 {
            let p = l.progress();
            if p["done"] == true {
                return p;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("too slow");
    }

    #[test]
    fn streams_in_chunks() {
        let chunk = |t: &str| format!("{:x}\r\n{t}\r\n", t.len());
        let say = |t: &str| format!("data: {}", json!({"choices": [{"delta": {"content": t}}]}));
        let whole = say("lo ₹5");
        let (one, two) = whole.split_at(20); // a line may arrive in pieces
        let port = serve(vec!["HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n".into(), chunk(&(say("Hel") + "\n\n")), chunk(one), chunk(two), chunk("\n\ndata: [DONE]\n\n") + "0\r\n\r\n"]);
        let l = Local::default();
        l.start(&json!({"url": format!("http://localhost:{port}/v1"), "model": "m", "prompt": "p"}));
        let p = finish(&l);
        assert_eq!((&p["text"], &p["error"]), (&json!("Hello ₹5"), &Value::Null));
    }

    #[test]
    fn says_what_went_wrong() {
        let e = json!({"error": {"message": "model 'x' not found"}}).to_string();
        let port = serve(vec![format!("HTTP/1.1 404 Not Found\r\nContent-Length: {}\r\n\r\n{e}", e.len())]);
        let l = Local::default();
        l.start(&json!({"url": format!("http://127.0.0.1:{port}/v1"), "model": "x", "prompt": "p"}));
        assert_eq!(finish(&l)["error"], "model 'x' not found");
        l.start(&json!({"url": "http://127.0.0.1:1/v1", "model": "x", "prompt": "p"}));
        assert_eq!(finish(&l)["error"], "off");
    }

    #[test]
    fn stops_at_once() {
        let mut slow = vec![String::new(); 16];
        slow[0] = format!("HTTP/1.1 200 OK\r\n\r\ndata: {}\n", json!({"choices": [{"delta": {"content": "A"}}]}));
        let port = serve(slow);
        let l = Local::default();
        l.start(&json!({"url": format!("http://127.0.0.1:{port}"), "model": "x", "prompt": "p"}));
        std::thread::sleep(Duration::from_millis(400));
        l.stop();
        let at = Instant::now();
        let p = finish(&l);
        assert_eq!((&p["text"], &p["error"]), (&json!("A"), &json!("stopped")));
        assert!(at.elapsed() < Duration::from_secs(1));
    }
}
