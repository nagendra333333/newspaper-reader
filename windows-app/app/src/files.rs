// Clippings and backups: saved as ordinary files in Documents\Newspaper Clippings.
// Also measures how much space the app's own folder uses.
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[cfg(windows)]
fn documents() -> Option<PathBuf> {
    use windows::Win32::{System::Com::CoTaskMemFree, UI::Shell::{FOLDERID_Documents, SHGetKnownFolderPath, KF_FLAG_DEFAULT}};
    unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const _));
        s.map(PathBuf::from)
    }
}
#[cfg(not(windows))]
fn documents() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Documents"))
}

pub fn folder() -> PathBuf {
    documents().unwrap_or_else(crate::data_folder).join("Newspaper Clippings")
}

/// only a plain file name of a kind the app makes; never a path
fn allowed(name: &str) -> bool {
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, ""));
    let first = stem.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL"].contains(&first.as_str()) || (first.len() == 4 && (first.starts_with("COM") || first.starts_with("LPT")));
    ["md", "html", "png", "json"].contains(&ext)
        && !stem.trim().is_empty()
        && !device
        && name.chars().count() < 160
        && !name.starts_with(['.', ' '])
        && !stem.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
}

/// `over`: replace a file this app saved before. Otherwise a taken name gets a number.
pub fn save(name: &str, over: bool, data: &[u8]) -> Value {
    if !allowed(name) {
        return json!({"error": "name"});
    }
    if data.is_empty() {
        return json!({"error": "empty"});
    }
    let dir = folder();
    if fs::create_dir_all(&dir).is_err() {
        return json!({"error": "disk"});
    }
    let (stem, ext) = name.rsplit_once('.').unwrap();
    let mut name = name.to_string();
    let mut n = 2;
    while !over && dir.join(&name).exists() {
        name = format!("{stem} {n}.{ext}");
        n += 1;
    }
    match fs::write(dir.join(&name), data) {
        Ok(_) => json!({"name": name, "path": dir.join(&name).display().to_string()}),
        Err(_) => json!({"error": "disk"}),
    }
}

pub fn open() -> Value {
    let dir = folder();
    let _ = fs::create_dir_all(&dir);
    let program = if cfg!(windows) { "explorer" } else { "xdg-open" };
    json!({"opened": std::process::Command::new(program).arg(dir).spawn().is_ok()})
}

fn weigh(p: &Path) -> u64 {
    let Ok(all) = fs::read_dir(p) else { return 0 };
    all.flatten().map(|e| match e.metadata() {
        Ok(m) if m.is_dir() => weigh(&e.path()),
        Ok(m) => m.len(),
        Err(_) => 0,
    }).sum()
}

/// everything in the app's folder; "engine" is what isn't the reader's own data
pub fn storage() -> Value {
    let dir = crate::data_folder();
    let all = weigh(&dir);
    let own = weigh(&dir.join("EBWebView").join("Default").join("IndexedDB"));
    json!({"folder": dir.display().to_string(), "bytes": all, "engine": all.saturating_sub(own)})
}

#[cfg(test)]
mod tests {
    use super::allowed;
    #[test]
    fn names() {
        for good in ["2026-12-30 Mint GST plan for power.md", "ரூபாய் மதிப்பு.html", "Backup 3.85GW.json", "a.b.png"] {
            assert!(allowed(good), "{good}");
        }
        for bad in ["..\\x.md", "a/b.md", "C:x.md", ".md", "con.md", "COM1.html", "x.exe", "x.md.exe", "x", " x.md", "x .md", "a\nb.md", "..md"] {
            assert!(!allowed(bad), "{bad}");
        }
    }
}
