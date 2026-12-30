#!/usr/bin/env python3
"""Run by the GitHub workflow on an Android emulator: installs an older version, presses "Check for updates" in it as a reader would,
   and lets Android install the newest release.      tests/android-update.py older.apk 1.4.13"""
import os, re, subprocess, sys, time, xml.etree.ElementTree as ET
OLD, NEW = sys.argv[1:3]; APP = 'io.github.nagendra333333.newspaperreader'; os.makedirs('shots', exist_ok=True); seen = ''
def adb(*a, raw=False):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=120); return r.stdout if raw else (r.stdout + r.stderr).decode('utf8', 'replace').strip()
sh = lambda c: adb('shell', c); shot = lambda n: open(f'shots/{n}.png', 'wb').write(adb('exec-out', 'screencap', '-p', raw=True))
version = lambda: (re.findall(r'versionName=(\S+)', sh(f'dumpsys package {APP}')) or [''])[0]
def nodes():
    global seen
    sh('uiautomator dump /sdcard/ui.xml'); t = sh('cat /sdcard/ui.xml')
    try: L = [((n.get('text') or n.get('content-desc') or '').strip(), [int(v) for v in re.findall(r'\d+', n.get('bounds'))], n.get('enabled') == 'true') for n in ET.fromstring(t[t.index('<?xml'):] if '<?xml' in t else t).iter('node')]
    except Exception: return []
    seen = ' | '.join(a for a, _, _ in L if a)[:1500]; return L
def fail(what): shot('update-failed'); print('The app says: failed:', what, '| on the screen:', seen, '| version', version()); sys.exit(1)
def press(pattern, t=40, must=True):
    end = time.time() + t
    while time.time() < end:
        for text, b, on in nodes():
            if re.fullmatch(pattern, text) and on and b[2] > b[0]: sh(f'input tap {(b[0] + b[2]) // 2} {(b[1] + b[3]) // 2}'); time.sleep(1.2); print('pressed', text, flush=True); return text
        time.sleep(1)
    return fail(f'no "{pattern}"') if must else False
adb('install', OLD); was = version(); sh(f'am start -W -n {APP}/reader.MainActivity'); time.sleep(6); press('More'); press(r'Check for updates.*'); time.sleep(4); shot('update-1'); press('Download')
# the first time, Android asks for permission to install; the app carries on after that. Then Android's installer asks "Update"
if press('Open the setting|Allow from this source', 120) == 'Open the setting': time.sleep(1.5); press('Allow from this source')
time.sleep(1); shot('update-2'); sh('input keyevent 4'); time.sleep(3); shot('update-3'); end = time.time() + 120
while version() != NEW and time.time() < end: press('Update|UPDATE|Install|INSTALL', 5, must=False)
if version() != NEW: fail('the new version was not installed')
time.sleep(2); shot('update-5'); press('Open|OPEN', 15, must=False) or sh(f'am start -W -n {APP}/reader.MainActivity'); time.sleep(5); shot('update-6')
for _ in range(10):
    nodes()
    if 'Papers' in seen: break
    time.sleep(2)
else: fail('it did not open again')
print(f'Updated by itself from {was} to {NEW} and opened again')
