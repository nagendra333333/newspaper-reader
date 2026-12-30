// Puts every file of app/web into the program, and adds the icon and version details.
// APP_VERSION and UPDATE_REPO come from the GitHub workflow; without them the values below are used.
use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    let here = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let version = env::var("APP_VERSION").unwrap_or_else(|_| env::var("CARGO_PKG_VERSION").unwrap());
    let repo = env::var("UPDATE_REPO").unwrap_or_else(|_| "nagendra333333/newspaper-reader".into());
    println!("cargo:rustc-env=APP_VERSION={version}");
    println!("cargo:rustc-env=UPDATE_REPO={repo}");
    for name in ["APP_VERSION", "UPDATE_REPO"] {
        println!("cargo:rerun-if-env-changed={name}");
    }
    for name in ["web", "app.rc", "app.ico", "app.manifest"] {
        println!("cargo:rerun-if-changed={name}");
    }

    let mut list = String::from("static FILES: &[(&str, &[u8])] = &[\n");
    let mut names: Vec<_> = fs::read_dir(here.join("web")).expect("web folder: run build.sh").map(|e| e.unwrap().path()).filter(|p| p.is_file()).collect();
    names.sort();
    for p in names {
        list += &format!("    ({:?}, include_bytes!({:?})),\n", p.file_name().unwrap().to_str().unwrap(), p.to_str().unwrap());
    }
    fs::write(out.join("files.rs"), list + "];\n").unwrap();

    if env::var("CARGO_CFG_TARGET_OS").unwrap() == "windows" {
        let mut n: Vec<&str> = version.split('.').collect();
        n.resize(4, "0");
        let rc = fs::read_to_string(here.join("app.rc")).unwrap().replace("@COMMAS@", &n.join(",")).replace("@VERSION@", &version);
        fs::write(out.join("app.rc"), rc).unwrap();
        let o = out.join("app_rc.o");
        let ok = Command::new("x86_64-w64-mingw32-windres").current_dir(&here).arg("-I").arg(&here).arg(out.join("app.rc")).arg("-O").arg("coff").arg("-o").arg(&o).status().expect("windres").success();
        assert!(ok, "app.rc did not compile");
        println!("cargo:rustc-link-arg-bins={}", o.display());
    }
}
