// Downloads over HTTPS with the Windows internet functions, so the computer's own proxy and certificate settings apply.
pub type Got = Result<Vec<u8>, String>;

#[cfg(windows)]
pub fn get(url: &str, limit: usize, step: &mut dyn FnMut(usize)) -> Got {
    use std::ffi::c_void;
    use windows::{core::HSTRING, core::PCWSTR, Win32::Networking::WinInet::*};
    struct Handle(*mut c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe { let _ = InternetCloseHandle(self.0); }
        }
    }
    let offline = || "offline".to_string();
    unsafe {
        let net = Handle(InternetOpenW(&HSTRING::from("NewspaperReader"), INTERNET_OPEN_TYPE_PRECONFIG.0, PCWSTR::null(), PCWSTR::null(), 0));
        if net.0.is_null() {
            return Err(offline());
        }
        let secure = if url.starts_with("https://") { INTERNET_FLAG_SECURE } else { 0 };
        let flags = secure | INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_NO_COOKIES | INTERNET_FLAG_NO_UI;
        let page = Handle(InternetOpenUrlW(net.0, &HSTRING::from(url), None, flags, None));
        if page.0.is_null() {
            return Err(offline());
        }
        let (mut code, mut size) = (0u32, 4u32);
        HttpQueryInfoW(page.0, HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER, Some(&mut code as *mut u32 as *mut c_void), &mut size, None).map_err(|_| offline())?;
        if code != 200 {
            return Err(format!("status {code}"));
        }
        let (mut all, mut part) = (Vec::new(), vec![0u8; 64 * 1024]);
        loop {
            let mut n = 0u32;
            InternetReadFile(page.0, part.as_mut_ptr() as *mut c_void, part.len() as u32, &mut n).map_err(|_| offline())?;
            if n == 0 {
                return Ok(all);
            }
            all.extend_from_slice(&part[..n as usize]);
            if all.len() > limit {
                return Err("too big".into());
            }
            step(all.len());
        }
    }
}

/// One request to an AI service. The key goes only to the address asked for: redirects are not followed.
/// `each` gets the answer piece by piece, as it arrives, with the status in front. Err("off"): no answer at all.
pub struct Ask<'a> {
    pub host: &'a str,
    pub port: u16,
    pub path: &'a str,
    pub key: &'a str,
    /// None: a GET
    pub body: Option<&'a [u8]>,
    pub stop: &'a std::sync::atomic::AtomicBool,
}

#[cfg(windows)]
pub fn talk(q: &Ask, each: &mut dyn FnMut(u16, &[u8])) -> Result<u16, String> {
    use std::{ffi::c_void, sync::atomic::Ordering};
    use windows::{core::HSTRING, core::PCWSTR, Win32::Networking::WinInet::*};
    struct Handle(*mut c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe { let _ = InternetCloseHandle(self.0); }
        }
    }
    let off = |_| if q.stop.load(Ordering::Relaxed) { "stopped".to_string() } else { "off".to_string() };
    let open = |h: *mut c_void| if h.is_null() { Err("off".to_string()) } else { Ok(Handle(h)) };
    let none = PCWSTR::null();
    unsafe {
        let net = open(InternetOpenW(&HSTRING::from("NewspaperReader"), INTERNET_OPEN_TYPE_PRECONFIG.0, none, none, 0))?;
        let patience: u32 = 300_000;      // a big model can think for minutes before its first word
        let _ = InternetSetOptionW(Some(net.0), INTERNET_OPTION_RECEIVE_TIMEOUT, Some(&patience as *const u32 as *const c_void), 4);
        let line = open(InternetConnectW(net.0, &HSTRING::from(q.host), q.port, none, none, INTERNET_SERVICE_HTTP, 0, None))?;
        let flags = INTERNET_FLAG_SECURE | INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_NO_COOKIES | INTERNET_FLAG_NO_UI | INTERNET_FLAG_NO_AUTO_REDIRECT | INTERNET_FLAG_NO_AUTH;
        let page = open(HttpOpenRequestW(line.0, &HSTRING::from(if q.body.is_some() { "POST" } else { "GET" }), &HSTRING::from(q.path), none, none, None, flags, None))?;
        let mut head = String::from("Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\n");
        if !q.key.is_empty() {
            head += &format!("Authorization: Bearer {}\r\n", q.key);
        }
        let head: Vec<u16> = head.encode_utf16().collect();
        HttpSendRequestW(page.0, Some(&head), q.body.map(|b| b.as_ptr() as *const c_void), q.body.map_or(0, |b| b.len() as u32)).map_err(|_| off(()))?;
        let (mut code, mut size) = (0u32, 4u32);
        HttpQueryInfoW(page.0, HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER, Some(&mut code as *mut u32 as *mut c_void), &mut size, None).map_err(|_| off(()))?;
        loop {
            if q.stop.load(Ordering::Relaxed) {
                return Err("stopped".into());
            }
            let mut here = 0u32;      // waits for the next piece and takes just that, so words appear as they are written
            InternetQueryDataAvailable(page.0, Some(&mut here), 0, None).map_err(|_| off(()))?;
            if here == 0 {
                return Ok(code as u16);
            }
            let (mut part, mut n) = (vec![0u8; here.min(1 << 16) as usize], 0u32);
            InternetReadFile(page.0, part.as_mut_ptr() as *mut c_void, part.len() as u32, &mut n).map_err(|_| off(()))?;
            each(code as u16, &part[..n as usize]);
        }
    }
}

// only used to try the app out on Linux
#[cfg(not(windows))]
pub fn talk(q: &Ask, each: &mut dyn FnMut(u16, &[u8])) -> Result<u16, String> {
    use std::{io::{BufRead, BufReader, Read, Write}, process::{Command, Stdio}, sync::atomic::Ordering};
    let body = std::env::temp_dir().join(format!("nr-ask-{}", std::process::id()));
    let mut c = Command::new("curl");
    c.args(["-sSN", "-i", "--http1.1", "--suppress-connect-headers", "-K", "-"]);
    if let Some(b) = q.body {
        std::fs::write(&body, b).map_err(|_| "off")?;
        c.args(["-X", "POST", "-H", "Expect:", "--data-binary"]).arg(format!("@{}", body.display()));
    }
    let mut run = c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_| "off")?;
    let auth = if q.key.is_empty() { String::new() } else { format!("header = \"Authorization: Bearer {}\"\n", q.key) };
    let _ = run.stdin.take().unwrap().write_all(format!("url = \"https://{}:{}{}\"\nheader = \"Content-Type: application/json\"\n{auth}", q.host, q.port, q.path).as_bytes());
    let mut from = BufReader::new(run.stdout.take().unwrap());
    let (mut code, mut l) = (0u16, String::new());
    while from.read_line(&mut l).map_err(|_| "off")? > 0 && !l.trim().is_empty() {
        if l.starts_with("HTTP/") {
            code = l.split(' ').nth(1).and_then(|s| s.trim().parse().ok()).unwrap_or(0);
        }
        l.clear();
    }
    let mut part = [0; 4096];
    let end = loop {
        if q.stop.load(Ordering::Relaxed) {
            break Err("stopped".into());
        }
        match from.read(&mut part) {
            Ok(0) => break if code == 0 { Err("off".into()) } else { Ok(code) },
            Ok(n) => each(code, &part[..n]),
            Err(_) => break Err("off".into()),
        }
    };
    let _ = run.kill();
    let _ = run.wait();
    let _ = std::fs::remove_file(body);
    end
}

/// opens a web page in the reader's own browser, after a press on a link
pub fn browse(url: &str) -> bool {
    if !url.starts_with("https://") || url.len() > 2000 || !url.bytes().all(|b| b.is_ascii_graphic() && !b"\"<>^`{|}\\".contains(&b)) {
        return false;
    }
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(w: isize, verb: *const u16, what: *const u16, with: *const u16, dir: *const u16, show: i32) -> isize;
        }
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        unsafe { ShellExecuteW(0, wide("open").as_ptr(), wide(url).as_ptr(), std::ptr::null(), std::ptr::null(), 1) > 32 }
    }
    #[cfg(not(windows))]
    std::process::Command::new("xdg-open").arg(url).spawn().is_ok()
}

// only used to try the app out on Linux
#[cfg(not(windows))]
pub fn get(url: &str, limit: usize, step: &mut dyn FnMut(usize)) -> Got {
    let o = std::process::Command::new("curl").args(["-sSfL", "-m", "60", url]).output().map_err(|_| "offline")?;
    if !o.status.success() {
        return Err(if o.status.code() == Some(22) { "status 404".into() } else { "offline".into() });
    }
    if o.stdout.len() > limit {
        return Err("too big".into());
    }
    step(o.stdout.len());
    Ok(o.stdout)
}
