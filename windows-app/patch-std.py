# Ubuntu's rust-src package leaves out std's own "windows-link" helper. Add it back so std can be built for Windows.
import sys
lib = sys.argv[1]
p = lib + '/std/Cargo.toml'; t = open(p).read()
if 'windows-link' not in t:
    t = t.replace("\n[features]\nbacktrace = [", "\n[target.'cfg(windows)'.dependencies.windows-link]\npath = \"../windows_link\"\n\n[features]\nbacktrace = [", 1); assert 'windows-link' in t; open(p, 'w').write(t)
p = lib + '/Cargo.lock'; t = open(p).read()
if 'name = "windows-link"' not in t:
    t = t.replace('[[package]]\nname = "windows-sys"', '[[package]]\nname = "windows-link"\nversion = "0.0.0"\n\n[[package]]\nname = "windows-sys"', 1)
    a, b = t.split('name = "std"\n', 1); d, e = b.split(']\n', 1); t = a + 'name = "std"\n' + d + ' "windows-link",\n]\n' + e; open(p, 'w').write(t)
