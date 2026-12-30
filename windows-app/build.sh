#!/bin/bash
# Builds the installer on Ubuntu 24.04. GitHub runs this for every push (.github/workflows/release.yml).
#   APP_VERSION=1.1.5 ./build.sh        -> windows-app/Newspaper-Reader-Setup.exe
# Needs: Rust with the x86_64-pc-windows-gnu target, and: apt install gcc-mingw-w64-x86-64 nsis
# Without rustup, Ubuntu's own Rust works too: apt install rustc-1.97 cargo-1.97 rust-1.97-src,
# then once: python3 patch-std.py /usr/src/rustc-1.97.1/library, and run with UBUNTU_RUST=1.
set -e; cd "$(dirname "$0")"
export APP_VERSION="${APP_VERSION:-1.1.0}"
./prepare-web.sh                                                                              # 1. the reader's files, fonts and update button
if [ -n "$UBUNTU_RUST" ]; then
  export RUSTC=rustc-1.97 RUSTC_BOOTSTRAP=1 CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc-posix
  (cd app && cargo-1.97 build --locked --release --target x86_64-pc-windows-gnu -Zbuild-std=std,panic_abort)
else
  (cd app && cargo build --locked --release --target x86_64-pc-windows-gnu)                   # 2. the program
fi
loader=$(find app/target/ -path '*/x64/WebView2Loader.dll' -printf '%T@ %p\n' | sort -rn | head -1 | cut -d' ' -f2-)   # its folder differs between Rust versions
[ -n "$loader" ] || { echo "WebView2Loader.dll was not built"; exit 1; }
mkdir -p build; cp "$loader" build/
exe=app/target/x86_64-pc-windows-gnu/release/newspaper-reader.exe
needs=$(x86_64-w64-mingw32-objdump -p "$exe" | sed -n 's/.*DLL Name: //p' | sort -fu); echo "The program uses:" $needs
if echo "$needs" | grep -i '^lib'; then echo "These files do not come with Windows"; exit 1; fi
makensis -V2 "-DVER=$APP_VERSION" "-DSETUP=Newspaper-Reader-Setup.exe" installer.nsi          # 3. the installer
ls -la Newspaper-Reader-Setup.exe
