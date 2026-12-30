// API keys for AI services on the internet. Each key belongs to the one address it was entered for and is only ever sent there.
// Windows encrypts them for this Windows account (DPAPI), so the file is of no use on another computer or to another user.
// The page can save, replace or remove a key, but never read one back: it only learns the last four letters.
use serde_json::{json, Map, Value};
use std::{fs, path::PathBuf};

fn file() -> PathBuf {
    crate::data_folder().join("ai-keys.json")
}

fn all() -> Map<String, Value> {
    fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    s.is_ascii().then(|| (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect())?
}

#[cfg(windows)]
mod lock {
    use std::ffi::c_void;
    #[repr(C)]
    struct Blob {
        len: u32,
        data: *mut u8,
    }
    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(from: *const Blob, name: *const u16, more: *const Blob, no: *const c_void, ask: *const c_void, flags: u32, to: *mut Blob) -> i32;
        fn CryptUnprotectData(from: *const Blob, name: *mut *mut u16, more: *const Blob, no: *const c_void, ask: *const c_void, flags: u32, to: *mut Blob) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(p: *mut c_void) -> *mut c_void;
    }
    const NO_WINDOW: u32 = 1;

    fn run(data: &[u8], close: bool) -> Option<Vec<u8>> {
        use std::ptr::{null, null_mut};
        let from = Blob { len: data.len() as u32, data: data.as_ptr() as *mut u8 };
        let mut to = Blob { len: 0, data: null_mut() };
        unsafe {
            let ok = if close { CryptProtectData(&from, null(), null(), null(), null(), NO_WINDOW, &mut to) } else { CryptUnprotectData(&from, null_mut(), null(), null(), null(), NO_WINDOW, &mut to) };
            if ok == 0 || to.data.is_null() {
                return None;
            }
            let out = std::slice::from_raw_parts(to.data, to.len as usize).to_vec();
            LocalFree(to.data as *mut c_void);
            Some(out)
        }
    }
    pub fn close(d: &[u8]) -> Option<Vec<u8>> {
        run(d, true)
    }
    pub fn open(d: &[u8]) -> Option<Vec<u8>> {
        run(d, false)
    }
}
// only used to try the app out on Linux: not encrypted there
#[cfg(not(windows))]
mod lock {
    pub fn close(d: &[u8]) -> Option<Vec<u8>> {
        Some(d.to_vec())
    }
    pub fn open(d: &[u8]) -> Option<Vec<u8>> {
        Some(d.to_vec())
    }
}

/// `place` is the host and port, such as "api.groq.com:443"
pub fn get(place: &str) -> Option<String> {
    String::from_utf8(lock::open(&unhex(all().get(place)?.as_str()?)?)?).ok()
}

/// an empty key removes the saved one
pub fn save(place: &str, key: &str) -> Value {
    let key = key.trim();
    let mut a = all();
    if key.is_empty() {
        a.remove(place);
    } else if key.len() > 1000 || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return json!({"error": "key"});
    } else {
        let Some(shut) = lock::close(key.as_bytes()) else { return json!({"error": "disk"}) };
        a.insert(place.into(), hex(&shut).into());
    }
    let _ = fs::create_dir_all(crate::data_folder());
    match fs::write(file(), Value::Object(a).to_string()) {
        Ok(_) => json!({"end": end(key)}),
        Err(_) => json!({"error": "disk"}),
    }
}

/// the last four letters, to tell keys apart; nothing of a very short one
pub fn end(key: &str) -> String {
    if key.len() < 12 { String::new() } else { key[key.len() - 4..].to_string() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hexes() {
        assert_eq!(unhex(&hex(b"\x00\xffa")).unwrap(), b"\x00\xffa");
        assert!(unhex("zz").is_none() && unhex("₹₹").is_none());
        assert_eq!((end("gsk_1234567890"), end("short")), ("7890".into(), String::new()));
    }
}
