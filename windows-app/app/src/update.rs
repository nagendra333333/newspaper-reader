// Check for updates: asks GitHub for the newest release, downloads its installer, checks it and runs it.
// Nothing here runs until the button in the app is pressed.
use crate::net;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

pub const VERSION: &str = env!("APP_VERSION");
const REPO: &str = env!("UPDATE_REPO");
const LIMIT: usize = 200 * 1024 * 1024;

#[derive(Clone, Default)]
struct Found {
    version: String,
    file: String,
    size: usize,
    sha256: String,
}

#[derive(Default)]
struct State {
    found: Option<Found>,
    busy: bool,
    got: usize,
    ready: Option<PathBuf>,
    error: Option<String>,
}

#[derive(Clone, Default)]
pub struct Updater(Arc<Mutex<State>>);

/// where releases are kept; UPDATE_FROM is only set in test builds
fn address(rest: &str) -> String {
    match option_env!("UPDATE_FROM") {
        Some(u) => format!("{u}/{rest}"),
        None => format!("https://github.com/{REPO}/releases/{rest}"),
    }
}

fn folder() -> PathBuf {
    crate::data_folder().join("updates")
}

fn numbers(v: &str) -> Vec<u64> {
    let mut n: Vec<u64> = v.trim_start_matches('v').split('.').map(|p| p.parse().unwrap_or(0)).collect();
    n.resize(4, 0);
    n
}

impl Updater {
    /// what the newest release is, compared with this program
    pub fn check(&self) -> Value {
        let bytes = match net::get(&address("latest/download/latest.json"), 256 * 1024, &mut |_| {}) {
            Ok(b) => b,
            Err(e) if e == "status 404" => return json!({"current": VERSION, "error": "none"}),
            Err(_) => return json!({"current": VERSION, "error": "offline"}),
        };
        let v: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        let s = |k: &str| v[k].as_str().unwrap_or("").to_string();
        let f = Found { version: s("version"), file: s("file"), size: v["size"].as_u64().unwrap_or(0) as usize, sha256: s("sha256").to_lowercase() };
        let plain = |t: &str, extra: &str| !t.is_empty() && t.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
        if !plain(&f.version, ".") || !plain(&f.file, ".-_") || f.sha256.len() != 64 || !plain(&f.sha256, "") || f.size == 0 {
            return json!({"current": VERSION, "error": "offline"});
        }
        let newer = numbers(&f.version) > numbers(VERSION);
        let answer = json!({"current": VERSION, "latest": f.version, "newer": newer, "size": f.size, "notes": v["notes"].as_str().unwrap_or("")});
        self.0.lock().unwrap().found = newer.then_some(f);
        answer
    }

    /// starts the download in the background; progress() tells how far it is
    pub fn download(&self) {
        let found = {
            let mut s = self.0.lock().unwrap();
            if s.busy || s.found.is_none() {
                return;
            }
            (s.busy, s.got, s.ready, s.error) = (true, 0, None, None);
            s.found.clone().unwrap()
        };
        let me = self.clone();
        std::thread::spawn(move || {
            let done = me.fetch(&found);
            let mut s = me.0.lock().unwrap();
            s.busy = false;
            match done {
                Ok(p) => s.ready = Some(p),
                Err(e) => s.error = Some(e),
            }
        });
    }

    fn fetch(&self, f: &Found) -> Result<PathBuf, String> {
        let bytes = net::get(&address(&format!("download/v{}/{}", f.version, f.file)), LIMIT, &mut |n| self.0.lock().unwrap().got = n).map_err(|_| "offline")?;
        let sum: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
        if bytes.len() != f.size || sum != f.sha256 {
            return Err("damaged".into());
        }
        let _ = fs::remove_dir_all(folder());
        fs::create_dir_all(folder()).map_err(|_| "disk")?;
        let path = folder().join(format!("Newspaper Reader Setup {}.exe", f.version));
        fs::write(&path, &bytes).map_err(|_| "disk")?;
        Ok(path)
    }

    pub fn progress(&self) -> Value {
        let s = self.0.lock().unwrap();
        json!({"got": s.got, "size": s.found.as_ref().map(|f| f.size), "ready": s.ready.is_some(), "error": s.error})
    }

    /// starts the installer, which waits for this program to close, replaces it and opens it again
    pub fn install(&self) -> bool {
        let path = self.0.lock().unwrap().ready.take();
        path.is_some_and(|p| std::process::Command::new(p).args(["/S", "/UPDATE"]).spawn().is_ok())
    }
}

/// removes the installer of an update that is finished
pub fn tidy() {
    let _ = fs::remove_dir_all(folder());
}

#[cfg(test)]
mod tests {
    use super::numbers;
    #[test]
    fn order() {
        assert!(numbers("1.1.10") > numbers("1.1.9"));
        assert!(numbers("v1.2") > numbers("1.1.99"));
        assert!(numbers("1.1.0") == numbers("1.1"));
        assert!(numbers("2.0.0") > numbers("1.99.99"));
    }

    // needs a pretend release server: build with UPDATE_FROM=http://127.0.0.1:8222 and run with --ignored
    #[test]
    #[ignore]
    fn whole_download() {
        let u = super::Updater::default();
        let c = u.check();
        println!("{c}");
        assert_eq!(c["newer"], true);
        u.download();
        for _ in 0..600 {
            let p = u.progress();
            if p["ready"] == true {
                let f = u.0.lock().unwrap().ready.clone().unwrap();
                println!("saved {}", f.display());
                return assert_eq!(std::fs::metadata(f).unwrap().len(), p["size"].as_u64().unwrap());
            }
            assert!(p["error"].is_null(), "{p}");
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("too slow");
    }
}
