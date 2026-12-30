// Newspaper Reader for Windows.
// A window that shows the reader's own files (built into this program) with the
// Microsoft Edge WebView2 engine that comes with Windows. The page itself cannot reach the internet.
// This program does it only when asked: "Check for updates" (update.rs), "Download" for a language (lang.rs),
// and "Summarise here" when an AI service on the internet was set up (ai.rs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod files;
mod keys;
mod lang;
mod net;
mod update;

use std::{borrow::Cow, path::PathBuf, sync::Mutex};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use update::Updater;
use wry::{
    http::{header, Request, Response},
    NewWindowResponse, WebContext, WebViewBuilder,
};

include!(concat!(env!("OUT_DIR"), "/files.rs")); // static FILES: &[(&str, &[u8])]

const HOME: &str = "https://reader.localhost/";
// the page may only use its own files: this blocks every connection to the internet
const RULES: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; \
    base-uri 'none'; form-action 'none'";

enum Say {
    Quit,
    Tested(String),
}

type Page = Response<Cow<'static, [u8]>>;

fn make(status: u16, kind: &str, body: impl Into<Cow<'static, [u8]>>) -> Page {
    Response::builder().status(status).header(header::CONTENT_TYPE, kind).header("content-security-policy", RULES).header("cache-control", "no-store").body(body.into()).unwrap()
}

fn kind(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "txt" => "text/plain; charset=utf-8",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn percent(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// "a%20b" -> "a b"
fn unpercent(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        match (b[i], b.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(v)) => { out.push(v); i += 3 }
            (c, _) => { out.push(c); i += 1 }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// the PDF this program was started with, handed over once
fn open_file(waiting: &Mutex<Option<PathBuf>>) -> Page {
    let file = waiting.lock().unwrap().take();
    match file.and_then(|p| std::fs::read(&p).ok().map(|b| (p, b))) {
        Some((p, bytes)) => {
            let title = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let mut r = make(200, "application/pdf", bytes);
            r.headers_mut().insert("x-name", percent(&title).parse().unwrap());
            r
        }
        None => make(404, "text/plain", Vec::new()),
    }
}

fn file(name: &str) -> Page {
    let name = if name.is_empty() { "index.html" } else { name };
    match FILES.iter().find(|(n, _)| *n == name) {
        Some((n, bytes)) => make(200, kind(n), *bytes),
        None => make(404, "text/plain", Vec::new()),
    }
}

/// reading progress, text settings and the last paper are kept in this folder
pub fn data_folder() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir).join("NewspaperReader")
}

#[cfg(windows)]
fn say(text: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(w: isize, text: *const u16, title: *const u16, kind: u32) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    unsafe { MessageBoxW(0, wide(text).as_ptr(), wide("Newspaper Reader").as_ptr(), 0x30) };
}
#[cfg(not(windows))]
fn say(text: &str) {
    eprintln!("{text}");
}

/// used by the GitHub workflow: writes the result where the workflow looks for it and ends the program
fn tested(text: &str) -> ! {
    let _ = std::fs::write(std::env::temp_dir().join("newspaper-reader-test.txt"), text);
    std::process::exit(if text.starts_with("ok") { 0 } else { 1 })
}

fn main() {
    // started as: (nothing) | a PDF | --updated | --self-test a.pdf | --self-test-update
    let mut words: Vec<_> = std::env::args_os().skip(1).collect();
    let first = words.first().map(|w| w.to_string_lossy().into_owned()).unwrap_or_default();
    let (updated, test, test_update) = (first == "--updated", first == "--self-test", first == "--self-test-update");
    if first.starts_with("--") {
        words.remove(0);
    }
    let start = words.first().map(PathBuf::from).filter(|p| p.is_file());
    let mut script = format!("window.APP='{}';", update::VERSION);
    if start.is_some() {
        script += "window.APP_FILE=1;";
    }
    if updated {
        script += "window.APP_UPDATED=1;";
        // the installer that started this is still closing
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(8));
            update::tidy();
        });
    }
    if test {
        script += include_str!("../../page/self-test.js");
    }
    if test_update {
        script += "window.APP_TEST_UPDATE=1;";
    }
    let trying = test || test_update;
    if trying {
        std::panic::set_hook(Box::new(|e| tested(&format!("crashed: {e}"))));
    }

    let events = EventLoopBuilder::<Say>::with_user_event().build();
    let (quit, reply) = (events.create_proxy(), events.create_proxy());
    let window = WindowBuilder::new().with_title("Newspaper Reader").with_inner_size(LogicalSize::new(1280.0, 860.0)).with_min_inner_size(LogicalSize::new(380.0, 480.0)).with_maximized(true);
    #[cfg(windows)]
    let window = {
        use tao::platform::windows::IconExtWindows;
        window.with_window_icon(tao::window::Icon::from_resource(1, None).ok())
    };
    let window = match window.build(&events) {
        Ok(w) => w,
        Err(e) if trying => tested(&format!("no window: {e}")),
        Err(e) => return say(&format!("The window could not be opened.\n\n{e}")),
    };

    let mut context = WebContext::new(Some(data_folder()));
    let waiting = Mutex::new(start);
    let updater = Updater::default();
    let local = ai::Local::default();
    let quit = Mutex::new(quit);
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_asynchronous_custom_protocol("reader".into(), move |_, q: Request<Vec<u8>>, answer| {
            let json = |v: serde_json::Value| make(200, "application/json", v.to_string().into_bytes());
            match (q.method().as_str(), q.uri().path().trim_start_matches('/')) {
                (_, "open-file") => answer.respond(open_file(&waiting)),
                ("POST", "update/check") => {
                    let u = updater.clone();
                    std::thread::spawn(move || answer.respond(json(u.check())));
                }
                ("POST", "update/download") => {
                    updater.download();
                    answer.respond(json(updater.progress()));
                }
                ("POST", "update/progress") => answer.respond(json(updater.progress())),
                ("POST", "update/install") => {
                    let started = updater.install();
                    answer.respond(json(serde_json::json!({ "started": started })));
                    if started {
                        let _ = quit.lock().unwrap().send_event(Say::Quit);
                    }
                }
                // clippings and backups
                ("POST", "files/save") => {
                    let head = |k: &str| q.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
                    answer.respond(json(files::save(&unpercent(&head("x-name")), head("x-over") == "1", q.body())));
                }
                ("POST", "files/open") => answer.respond(json(files::open())),
                (_, "storage") => {
                    std::thread::spawn(move || answer.respond(json(files::storage())));
                }
                ("POST", "browse") => {
                    let v: serde_json::Value = serde_json::from_slice(q.body()).unwrap_or_default();
                    answer.respond(json(serde_json::json!({ "opened": net::browse(v["url"].as_str().unwrap_or("")) })));
                }
                // an AI model on this computer, or a service on the internet
                ("POST", what) if what.starts_with("ai/") => {
                    let (what, local) = (what[3..].to_string(), local.clone());
                    let v = serde_json::from_slice(q.body()).unwrap_or_default();
                    std::thread::spawn(move || {
                        answer.respond(json(match what.as_str() {
                            "models" => local.models(&v),
                            "start" => local.start(&v),
                            "stop" => local.stop(),
                            "key" => local.key(&v),
                            "has-key" => local.has_key(&v),
                            _ => local.progress(),
                        }))
                    });
                }
                // an extra language for page photos
                (_, name) if name.starts_with("lang/") => {
                    let code = name[5..].to_string();
                    std::thread::spawn(move || {
                        answer.respond(match lang::get(&code) {
                            Ok(b) => make(200, "application/octet-stream", b),
                            Err(e) => make(502, "text/plain", e.as_bytes().to_vec()),
                        })
                    });
                }
                (_, name) => answer.respond(file(name)),
            }
        })
        .with_ipc_handler(move |m: Request<String>| {
            if trying {
                let _ = reply.send_event(Say::Tested(m.into_body()));
            }
        })
        .with_clipboard(true)
        .with_general_autofill_enabled(false)
        .with_navigation_handler(|url| url.starts_with(HOME) || url.starts_with("reader://"))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_initialization_script(script);
    #[cfg(windows)]
    let view = {
        use wry::WebViewBuilderExtWindows;
        view.with_https_scheme(true).with_url("reader://localhost/").build(&window)
    };
    #[cfg(not(windows))]
    let view = {
        // only used to try the app out on Linux
        use {tao::platform::unix::WindowExtUnix, wry::WebViewBuilderExtUnix};
        view.with_url("reader://localhost/").build_gtk(window.default_vbox().unwrap())
    };
    let _view = match view {
        Ok(v) => v,
        Err(e) if trying => tested(&format!("no WebView2: {e}")),
        Err(e) => return say(&format!("Newspaper Reader needs Microsoft Edge WebView2, which could not be started on this computer.\n\nInstall it from Microsoft, then open Newspaper Reader again:\nhttps://developer.microsoft.com/microsoft-edge/webview2/\n\nDetails: {e}")),
    };

    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } | Event::UserEvent(Say::Quit) => *flow = ControlFlow::Exit,
            Event::UserEvent(Say::Tested(text)) => tested(&text),
            _ => {}
        }
    });
}
