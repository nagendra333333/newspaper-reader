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
