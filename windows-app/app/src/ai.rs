// Optional: asks an AI model that runs on this computer (Ollama, LM Studio, llama.cpp and others that speak the same language).
// Only addresses on this computer are accepted, so a story never leaves it this way.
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
    stop: Arc<AtomicBool>,
}

#[derive(Clone, Default)]
pub struct Local(Arc<Mutex<Talk>>);

struct Place {
    host: String,
    port: u16,
    path: String,
}

/// http://localhost:11434/v1 -> its parts; anything that isn't this computer is refused
fn place(url: &str) -> Option<Place> {
    let rest = url.trim().strip_prefix("http://")?;
    let (who, path) = rest.split_once('/').map(|(a, b)| (a, format!("/{b}"))).unwrap_or((rest, String::new()));
    let (host, port) = match who.strip_prefix("[::1]") {
        Some(p) => ("[::1]", if p.is_empty() { "80" } else { p.strip_prefix(':')? }),
        None => who.split_once(':').unwrap_or((who, "80")),
    };
    let host = host.to_ascii_lowercase();
    let plain = path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c));
    (["localhost", "127.0.0.1", "[::1]"].contains(&host.as_str()) && plain).then_some(Place { host, port: port.parse().ok()?, path: path.trim_end_matches('/').to_string() })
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
fn ask(at: &Place, what: &str, body: Option<&Value>, stop: Arc<AtomicBool>, patience: Duration, each: &mut dyn FnMut(&str)) -> Result<(), String> {
    let homes: &[&str] = match at.host.as_str() {
        "[::1]" => &["[::1]"],
        "localhost" => &["127.0.0.1", "[::1]"],
        _ => &["127.0.0.1"],
    };
    let line = homes.iter().filter_map(|h| format!("{h}:{}", at.port).parse::<SocketAddr>().ok()).find_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(3)).ok()).ok_or("off")?;
    line.set_read_timeout(Some(Duration::from_millis(250))).map_err(|_| "off")?;
    let data = body.map(|b| b.to_string()).unwrap_or_default();
    let verb = if body.is_some() { "POST" } else { "GET" };
    let head = format!("{verb} {}{what} HTTP/1.1\r\nHost: {}:{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", at.path, at.host, at.port, data.len());
    let mut out = line.try_clone().map_err(|_| "off")?;
    out.write_all(head.as_bytes()).and_then(|_| out.write_all(data.as_bytes())).map_err(|_| "off")?;
    let mut from = BufReader::new(Patient { line, stop: stop.clone(), until: Instant::now() + patience });
    let lost = |_| if stop.load(Ordering::Relaxed) { "stopped".to_string() } else { "off".to_string() };

    let (mut status, mut chunked, mut length, mut first) = (0u16, false, None, true);
    loop {
        let mut l = String::new();
        if from.read_line(&mut l).map_err(lost)? == 0 {
            return Err("off".into());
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
    let mut text = Lines { rest: Vec::new(), all: Vec::new(), keep: status != 200 };
    if chunked {
        loop {
            let mut l = String::new();
            if from.read_line(&mut l).map_err(lost)? == 0 {
                break;
            }
            let n = usize::from_str_radix(l.trim().split(';').next().unwrap_or(""), 16).map_err(|_| "off")?;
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
        let v: Value = serde_json::from_slice(&text.all).unwrap_or(Value::Null);
        let e = &v["error"];
        return Err(e["message"].as_str().or(e.as_str()).map(str::to_string).unwrap_or(format!("error {status}")));
    }
    Ok(())
}

struct Lines {
    rest: Vec<u8>,
    all: Vec<u8>,
    keep: bool,
}
impl Lines {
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
                json!({"models": v["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str()).collect::<Vec<_>>()).unwrap_or_default()})
            }
            Err(e) => json!({"error": e}),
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
        let body = json!({"model": s("model"), "stream": true, "temperature": 0.2, "messages": [{"role": "user", "content": s("prompt")}]});
        let me = self.clone();
        std::thread::spawn(move || {
            // a newer question replaces this one: then its answer is dropped
            let mine = |f: &mut dyn FnMut(&mut Talk)| {
                let mut t = me.0.lock().unwrap();
                if Arc::ptr_eq(&t.stop, &stop) {
                    f(&mut t);
                }
            };
            let end = ask(&at, "/chat/completions", Some(&body), stop.clone(), Duration::from_secs(900), &mut |l| {
                let l = l.strip_prefix("data:").unwrap_or(l).trim();
                let Ok(v) = serde_json::from_str::<Value>(l) else { return };
                let c = &v["choices"][0];
                if let Some(more) = c["delta"]["content"].as_str().or(c["message"]["content"].as_str()) {
                    mine(&mut |t| t.text.push_str(more));
                }
                if let Some(e) = v["error"]["message"].as_str() {
                    mine(&mut |t| t.error = Some(e.into()));
                }
            });
            mine(&mut |t| {
                t.done = true;
                if let Err(e) = &end {
                    t.error = Some(e.clone());
                }
            });
        });
        self.progress()
    }

    pub fn progress(&self) -> Value {
        let t = self.0.lock().unwrap();
        json!({"text": t.text, "done": t.done, "error": t.error})
    }

    pub fn stop(&self) -> Value {
        self.0.lock().unwrap().stop.store(true, Ordering::Relaxed);
        json!({"stopped": true})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_this_computer() {
        for good in ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1/", "http://[::1]:8080", "http://LOCALHOST"] {
            assert!(place(good).is_some(), "{good}");
        }
        for bad in ["https://api.example.com/v1", "http://example.com/v1", "http://localhost.example.com", "http://localhost@example.com/", "http://192.168.1.5:11434/v1", "http://localhost:99999", "http://localhost:80/a b", "http://localhost:80/\r\nX: y", "file:///c:/x", ""] {
            assert!(place(bad).is_none(), "{bad}");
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
        assert_eq!(finish(&l), json!({"text": "Hello ₹5", "done": true, "error": null}));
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
        assert_eq!(finish(&l), json!({"text": "A", "done": true, "error": "stopped"}));
        assert!(at.elapsed() < Duration::from_secs(1));
    }
}
