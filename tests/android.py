#!/usr/bin/env python3
"""Run by the GitHub workflow on an Android emulator: goes through the app with real touches and says what happened.
   tests/android.py reader-test.apk Newspaper-Reader.apk 1.3.12 [before.apk]      before.apk: the last release, if there is one
The test build is the same program, but lets this script look inside its page (over adb). Pictures of the screen go to shots/."""
import base64, json, os, re, subprocess, sys, time, urllib.request
import websocket      # pip install websocket-client

TEST, REAL, VERSION, BEFORE = (sys.argv + [''])[1:5]; APP = 'io.github.nagendra333333.newspaperreader'; done = []; os.makedirs('shots', exist_ok=True)
def adb(*a, bad=False, raw=False, t=120):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=t); out = r.stdout if raw else (r.stdout + r.stderr).decode('utf8', 'replace').strip()
    if r.returncode and not bad: raise SystemExit(f'adb {a}: {out}')
    return out
sh = lambda c, **k: adb('shell', c, **k)
def shot(name): open(f'shots/{name}.png', 'wb').write(adb('exec-out', 'screencap', '-p', raw=True))
def step(name, note=''): done.append(name + (f' ({note})' if note else '')); print('ok', done[-1], flush=True)
page = None
def must(ok, what):
    if ok: return
    shot('failed')
    if page: print('state:', page.look())
    print(adb('logcat', '-d', '-s', 'NewspaperReader:*', 'AndroidRuntime:E', 'chromium:E')[-6000:]); print('The app says: failed:', what, '| done:', ' | '.join(done)); sys.exit(1)

class Page:
    def __init__(self):
        for _ in range(60):
            try:
                pid = sh('pidof ' + APP, bad=True).split(); adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid[0]); tab = [t for t in json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5)) if 'reader.localhost' in t['url']][0]; break
            except Exception as e: why = e; time.sleep(1)
        else: must(False, f'the page did not open: {why}')
        self.w = websocket.create_connection(tab['webSocketDebuggerUrl'], timeout=300, suppress_origin=True); self.n = 0
    def __call__(self, code):
        self.n += 1; self.w.send(json.dumps({'id': self.n, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'awaitPromise': True, 'returnByValue': True}}))
        while True:
            m = json.loads(self.w.recv())
            if m.get('id') == self.n: break
        r = m['result']; must('exceptionDetails' not in r, code[:120] + ' -> ' + json.dumps(r.get('exceptionDetails'))[:600]); return r['result'].get('value')
    def until(self, code, what, t=60):
        end = time.time() + t
        while time.time() < end:
            if self(f'!!({code})'): return
            time.sleep(.3)
        must(False, what + ' | tip: ' + str(self("$('tip').textContent + ' | ' + $('lh').textContent")))
    def look(self):      # what the page thinks is going on, for the log
        self.w.send(json.dumps({'id': 1 << 20, 'method': 'Runtime.evaluate', 'params': {'returnByValue': True, 'expression': "JSON.stringify({selected:getSelection().toString(),menu:$('menu')?.innerText,card:$('card')?.innerText?.slice(0,200),story:$('dlg').open,open:NR.open,view:NR.view,page:NR.cur,windows:[...document.querySelectorAll('dialog[open]')].map(d=>d.innerText.slice(0,80)),lately:self.EV?.slice(-30).join(' ')})"}}))
        while True:
            m = json.loads(self.w.recv())
            if m.get('id') == 1 << 20: return m['result'].get('result', {}).get('value')
    def spot(self, where):      # the middle of an element, or of a function's rectangle, in pixels of the screen
        x, y, w, h, k = self(f"(()=>{{const e={where},b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height,devicePixelRatio]}})()"); return round((x + w / 2) * k), round((y + h / 2) * k)
    def tap(self, where, wait=.5): x, y = self.spot(where); sh(f'input tap {x} {y}'); time.sleep(wait)
    def hold(self, where, wait=1): x, y = self.spot(where); sh(f'input swipe {x} {y} {x} {y} 900'); time.sleep(wait)
def back(wait=.7): sh('input keyevent 4'); time.sleep(wait)
def swipe(p, d):      # a quick one, also right after another: none may get lost
    w, h = p('innerWidth*devicePixelRatio'), p('innerHeight*devicePixelRatio'); a, b = (.8, .2) if d > 0 else (.2, .8); sh(f'input swipe {int(w*a)} {int(h*.5)} {int(w*b)} {int(h*.5)} 160'); time.sleep(.8)
front = lambda: sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"', bad=True)
WORD = "(()=>{for(const p of $('art').querySelectorAll('p:not(.meta):not(.deck)')){const n=p.firstChild,i=n?.data?.search(/\\b[a-z]{6,}\\b/)??-1;if(i<0||!p.checkVisibility())continue;const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+n.data.slice(i).match(/^[a-z]+/)[0].length);return r}})()"

# the real, signed app first: it installs, opens and stays open
before = os.path.exists(BEFORE) and adb('install', BEFORE)      # the new app must install over the released one, which only works with the same key
adb('install', '-r', REAL); info = sh(f'dumpsys package {APP}'); must(f'versionName={VERSION}' in info, 'version: ' + str(re.findall(r'versionName=\S+', info))); sh(f'am start -W -n {APP}/reader.MainActivity'); time.sleep(6); must(sh('pidof ' + APP, bad=True), 'the signed app closed by itself'); must(APP in front(), 'not in front: ' + front()); shot('00-start'); step('signed app opens', 'over the version before' if before else 'no version before'); adb('uninstall', APP)

adb('install', '-r', TEST); adb('push', 'tests/sample.pdf', '/sdcard/Download/sample.pdf'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/sample.pdf >/dev/null', bad=True); time.sleep(2)
sh(f'am start -W -n {APP}/reader.MainActivity'); page = p = Page(); p.until("self.NR?.back && document.readyState==='complete'", 'the start page'); p("for(const w of ['touchstart','touchend','touchcancel','click','contextmenu','mousedown'])addEventListener(w,e=>(self.EV=self.EV||[]).push(w+':'+(e.target.id||e.target.tagName)),true)"); must(p('self.PHONE && self.APP') == VERSION, 'version in the page'); must(p("getComputedStyle(document.documentElement).getPropertyValue('--et')") not in ('', '0px'), 'the height of the status bar is not known'); shot('01-empty')
engine = p("navigator.userAgent.match(/Chrome\\/(\\d+)/)[1]"); step('start page', 'WebView ' + engine)

# a PDF opened from another app
rows = sh("content query --uri content://media/external/file --projection _id:_display_name --where \"_display_name='sample.pdf'\"", bad=True); ids = re.findall(r'_id=(\d+)', rows); must(ids, 'the sample paper is not on the phone: ' + rows)
print(sh(f'am start -W -a android.intent.action.VIEW -t application/pdf -d content://media/external/file/{ids[0]} --grant-read-uri-permission -n {APP}/reader.MainActivity', bad=True)); p.until("NR.pages[0] && $('ol').children.length>=3", 'stories on page 1'); must(p('NR.paper.file') == 'sample.pdf', 'name: ' + str(p('NR.paper.file'))); time.sleep(1); shot('02-stories'); step('PDF opened from another app', str(p("$('ol').children.length")) + ' stories')

p.tap("$('ol').querySelector('button')", 1.2); must(p("$('dlg').open && $('art').innerText.length>300"), 'a tap did not open the story'); shot('03-story'); step('tap opens a story')
p.hold(WORD); must(p("!!$('menu')"), 'press and hold: no menu. Selected: ' + str(p('getSelection().toString()'))); shot('04-hold'); word = p('getSelection().toString()'); p.tap("[...$('menu').children].find(b=>b.textContent==='Meaning')", 1); p.until("$('card')?.querySelector('ol,p')", 'the meaning', 20); time.sleep(1); shot('05-meaning'); step('press and hold, Meaning', word)
back(); must(p("!$('card') && $('dlg').open"), 'Back did not close only the meaning'); p.hold(WORD); p.tap("$('menu').querySelector('[title=Green]')", 1); must(p("NR.lights().length") == 1 and p("[...(CSS.highlights.get('hl-9be58b')||[])][0]?.toString()") == word, 'highlight: ' + str(p('JSON.stringify(NR.lights())'))); shot('06-highlight'); step('highlight')
p.tap("$('ai')", 1.2); must(p("/Copied/.test(document.querySelector('.snack')?.textContent)"), 'copy for AI: ' + str(p("document.querySelector('.snack')?.textContent"))); shot('07-copied')
p.tap("document.querySelector('.snack button')", 3); must('hooser' in front() or 'intentresolver' in front().lower(), 'no list of apps to send to: ' + front()); shot('08-send'); back(1.5); must(APP in front(), 'not back from sharing: ' + front()); step('copy for AI, and send to an app')
title = p("$('dt').textContent"); swipe(p, 1); must(p("$('dt').textContent") != title, 'a sideways swipe did not open the next story'); swipe(p, -1); must(p("$('dt').textContent") == title, 'swipe back'); step('swipe between stories')

# clipping files, saved where other apps can see them; saving again replaces them
p("$('clip').click()"); p.until("document.querySelector('.box textarea')", 'the clipping window'); p("document.querySelector('.box textarea').value='Test note ₹5';for(const i of document.querySelectorAll('.box .tick input'))i.checked=true"); shot('09-clip'); p.tap("[...document.querySelectorAll('.box>.row button')].at(-1)", 1); p.until("!document.querySelector('.box')", 'saving a clipping', 40)
files = lambda: sorted(sh('ls "/sdcard/Documents/Newspaper Clippings/"', bad=True).split('\n')); got = files(); must(len(got) == 3 and [f.rsplit('.', 1)[1] for f in got] == ['html', 'md', 'png'], 'files: ' + str(got)); must('Test note ₹5' in sh(f'cat "/sdcard/Documents/Newspaper Clippings/{got[1]}"'), 'the note is not in the file'); p("(async()=>{const c=(await DB.all('clips'))[0];c.note='Changed';await NR.writeClip(c,{md:true})})()"); must(files() == got and 'Changed' in sh(f'cat "/sdcard/Documents/Newspaper Clippings/{got[1]}"'), 'saving again: ' + str(files())); step('clipping files', got[1])

# an AI service with a key (tests/pretend-cloud.py), set up by hand and then used for this story
cloud = subprocess.Popen([sys.executable, 'tests/pretend-cloud.py']); adb('reverse', 'tcp:8443', 'tcp:8443'); time.sleep(1); W = "document.querySelector('.box')"; button = lambda t: f"[...{W}.querySelectorAll('button')].find(b=>b.textContent==='{t}')"
def put(n, v): p(f"(()=>{{const i=[...{W}.querySelectorAll('.field')].find(f=>f.textContent.startsWith('{n}')).querySelector('input,select');i.value='{v}';i.onchange?.()}})()")
def press(t): p(button(t) + ".scrollIntoView({block:'center'})"); time.sleep(.2); p.tap(button(t))
says = lambda re, what: p.until(f"{re}.test({W}.querySelector('[role=status]').textContent)", what, 30); key = lambda: p(f"{W}.querySelector('input[type=password]').scrollIntoView({{block:'center'}})") or time.sleep(.2) or p.tap(f"{W}.querySelector('input[type=password]')", 1.5)
p.tap("$('askBtn')", 1); p.tap("[...document.querySelectorAll('.bsheet button')].find(b=>/Write summaries in this app/.test(b.textContent))", 1); put('Where', 'other'); time.sleep(.3); put('Address', 'https://localhost:8443/v1')
key(); sh('input text wrong-key-0000'); time.sleep(.5); shot('09-ai-key'); press('Save key'); says('/didn’t accept the key/', 'a wrong key'); key(); sh('input text pretend-key-1234'); press('Save key'); says('/^3 models found/', 'the models'); back()
if not p(f'!!{W}'): p('NR.setupAI()'); time.sleep(.5)      # Back closed the keyboard, or the window if the keyboard was gone
put('Model', 'busy-model'); press('Test it'); says('/limit is reached/', 'a busy model'); put('Model', 'openai/gpt-oss-120b'); press('Test it'); says('/^It works/', 'the test'); shot('09-ai-models'); must(p(f"/ending in 1234/.test({W}.textContent)&&!JSON.stringify({{...localStorage}}).includes('key-1234')"), 'the key is not kept as it should be'); back(); must(p(f"!{W}&&$('dlg').open"), 'Back did not close only the window')
p.tap("$('askBtn')", 1); p.tap("[...document.querySelectorAll('.bsheet button')].find(b=>/Summarise here/.test(b.textContent))", 1); p.until("/Written by openai.gpt-oss-120b on localhost:8443. It reached/.test($('localOut').textContent)", 'the summary', 30); t = p("$('localOut').innerText"); shot('09-ai-summary'); must(re.search(r'The story has \d+ letters ₹\.', t) and 'Web: not asked' in t and 'A page (example.org)' in t, 'summary: ' + t)
p.tap("$('localOut').querySelector('.link')", 4); must(APP not in front(), 'a link did not open the browser: ' + front()); sh(f'am start -W -n {APP}/reader.MainActivity'); time.sleep(1); must(p("$('dlg').open"), 'the story was gone after the browser')
ai = lambda what, body: p(f"fetch('ai/{what}',{{method:'POST',body:JSON.stringify({json.dumps(body)})}}).then(r=>r.json())"); at = 'https://localhost:8443/v1'; ai('start', {'url': at, 'model': 'openai/gpt-oss-120b', 'prompt': 'insights from web', 'more': {'tools': [{'type': 'browser_search'}], 'tool_choice': 'required', 'temperature': 1}}); time.sleep(3); r = ai('progress', {}); must(r['done'] and 'Web: asked' in r['text'] and r['thinking'] and r['cut'], 'web: ' + str(r))
ai('start', {'url': at, 'model': 'slow-model', 'prompt': 'x'}); time.sleep(1); ai('stop', {}); r = ai('progress', {}); must(r['done'] and r['error'] == 'stopped', 'stop: ' + str(r)); k = sh(f'run-as {APP} sh -c "cat shared_prefs/*"'); must('localhost:8443' in k and 'key-1234' not in k, 'the kept keys: ' + k[:300]); ai('key', {'url': at, 'key': ''}); must(ai('models', {'url': at}).get('status') == 401 and 'localhost:8443' not in sh(f'run-as {APP} sh -c "cat shared_prefs/*"', bad=True), 'the key was not removed'); must(ai('models', {'url': 'http://localhost:8443/v1'}).get('error') == 'address', 'an address without https was not refused'); cloud.kill(); step('AI service: key, models, summary, web, stop')

# listening, also with the screen off
n = p('speechSynthesis.getVoices().length')
if n:
    p("(()=>{const r=$('voice').querySelector('select');r.value='0.7';r.onchange()})()"); p.tap("$('hear')", 1); p.until("NR.voice()?.playing", 'listening did not start', 20); shot('10-listen'); a = p('NR.voice().at'); sh('input keyevent 3'); time.sleep(1); sh('input keyevent 26'); time.sleep(25); b = p('NR.voice()?.at'); s = sh('dumpsys media_session', bad=True); sh('input keyevent 224'); sh('wm dismiss-keyguard', bad=True); time.sleep(1); sh('cmd statusbar expand-notifications', bad=True); time.sleep(2); shot('11-notification'); sh('cmd statusbar collapse', bad=True)
    must(b is not None and b > a, f'listening stopped with the screen off: sentence {a} -> {b}'); must('NewspaperReader' in s, 'no buttons on the lock screen'); sh('input keyevent 127'); time.sleep(1.5); must(p('!!NR.voice() && !NR.voice().playing'), 'the pause button: ' + str(p('JSON.stringify({at:NR.voice()?.at,of:NR.voice()?.list.length,playing:NR.voice()?.playing})'))); sh(f'am start -W -n {APP}/reader.MainActivity'); time.sleep(1); p.tap("$('hear')"); must(p('!NR.voice()'), 'stop listening'); step('listening', f'{n} voices, sentence {a} to {b} with the screen off')
else: step('listening', 'no voices on this emulator')

ms = p("(async()=>{const t=performance.now();$('asPhoto').click();let n=0;while(!document.querySelector('#shot canvas')&&n++<600)await new Promise(requestAnimationFrame);return Math.round(performance.now()-t)})()"); must(ms < 900, f'the photo took {ms} ms to show'); time.sleep(2); must(p("document.querySelector('#shot canvas').width>=$('shot').clientWidth*devicePixelRatio*.5"), 'the photo is not sharp'); r = p("(async()=>{const q=NR.showing,b=await NR.picture(q,[['Ask',true]],[]);return PhoneAsk.ask('copy-picture',{parcel:await PhoneAsk.parcel(b),text:'x'})})()"); must(r.get('ok'), 'copy a picture: ' + str(r)); shot('12-photo'); step('photo, copied as a picture', f'shown after {ms} ms')
# a photo on its side: the screen turns although turning is locked, the system's bars go away, Back puts it upright again
sh('settings put secure immersive_mode_confirmations confirmed')      # Android's own message "Viewing full screen", which it shows once
sh('settings put system accelerometer_rotation 0'); p("$('wideB').click()"); time.sleep(3); must(p("innerWidth>innerHeight&&$('dlg').open"), 'the photo did not turn'); w = p("[document.querySelector('#shot .cutout').offsetWidth,$('shot').clientWidth,innerWidth,innerHeight,getComputedStyle(document.documentElement).getPropertyValue('--et')]"); shot('12-side-photo'); must(w[4].strip() in ('0px', '0'), 'the status bar is still there: ' + str(w)); p("$('asText').click()"); time.sleep(1); shot('12-side-text'); back(2.5); must(p("innerWidth<innerHeight&&$('dlg').open"), 'Back did not put it upright'); step('a story on its side', str(w))
back(); must(p("!$('dlg').open"), 'Back did not close the story'); p.tap("$('asPage')", 2); shot('13-page')
# turning a page: it follows the finger, with the next one beside it; the page number shows and goes away again
W, H = (int(p(f'inner{x}*devicePixelRatio')) for x in ('Width', 'Height')); y = H // 2; time.sleep(3); must(p("getComputedStyle($('pager')).opacity") == '0', 'the page number does not go away'); sh(f'input motionevent DOWN {int(W*.8)} {y}'); [sh(f'input motionevent MOVE {int(W*k)} {y}') for k in (.74, .64, .52, .4, .3)]; time.sleep(.3); r = p("[document.querySelectorAll('.beside').length,$('desk').style.transform,getComputedStyle($('pager')).opacity]"); shot('13-turning'); sh(f'input motionevent UP {int(W*.3)} {y}'); time.sleep(1.2); must(r[0] == 1 and r[1] and r[2] == '1', 'turning: ' + str(r)); p.until("NR.cur===2&&!document.querySelector('.beside')&&!$('desk').style.transform", 'the page did not turn', 5); time.sleep(1); swipe(p, -1); p.until("NR.cur===1&&!document.querySelector('.beside')", 'the page did not turn back', 5); step('page turning', str(r))
z = p('NR.zoom'); x, y = p.spot("$('sheet')"); sh(f'input tap {x} {y} & sleep 0.12; input tap {x} {y}; wait'); time.sleep(1.5); shot('14-zoom'); step('printed page', f'zoom {z} to {p("NR.zoom")}')
p("NR.zoomAt(1,10,10)"); p("NR.go(2)"); p.until('NR.pages[1]', 'words on the photo page', 240); time.sleep(.5); must(p("$('ol').children.length") >= 2, 'too few stories on the photo page'); p.tap("$('asList')"); shot('15-photo-page'); step('photo page read', p("$('ol').children.length").__str__() + ' stories')

p.tap("document.querySelector('#rail [data-p=find]')", 1); p.tap("$('q')", 1); sh('input text library'); time.sleep(2); shot('16-search'); must(p("$('found').children.length") > 0 or p("$('q').value") == 'library', 'typing in search: ' + str(p("$('q').value"))); step('search', p("$('hits').textContent")); back(); 
p("NR.languages()"); time.sleep(.6); p("[...document.querySelectorAll('.box tr')].find(r=>/Hindi/.test(r.textContent)).querySelector('button').click()"); p.until("/ready|didn’t|damaged/.test(document.querySelector('.box [role=status]').textContent)", 'the language download', 90); t = p("document.querySelector('.box [role=status]').textContent"); must('ready' in t, t); step('language download'); back()
u = p("PhoneAsk.ask('update/check')"); must(u.get('current') == VERSION and (u.get('error') in (None, 'none')), 'update: ' + json.dumps(u)); s = p("fetch('storage').then(r=>r.json())"); must(s['bytes'] > 1e5, 'storage: ' + str(s)); step('update check and storage', f"{u.get('latest') or u.get('error')}, {s['bytes'] >> 20} MB")

# the phone's own settings: dark, large text, on its side
p.tap("document.querySelector('#rail [data-p=more-p]')", 1); shot('17-more'); sh('cmd uimode night yes'); time.sleep(2); must(p('document.documentElement.dataset.theme') == 'dark', 'dark theme'); p("NR.panel(null);NR.go(1)"); time.sleep(1.5); p("NR.setView('list')"); shot('18-dark'); p.tap("$('ol').querySelector('button')", 1); shot('19-dark-story'); sh('settings put system font_scale 1.3'); time.sleep(2); shot('20-large-text'); must(p("document.documentElement.scrollWidth<=innerWidth+1"), 'large text is wider than the screen'); back(); shot('21-large-list'); sh('settings put system font_scale 1.0'); sh('cmd uimode night no')
sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); sh('wm user-rotation lock 1', bad=True); time.sleep(3); shot('22-side'); must(p('innerWidth>innerHeight'), 'the screen did not turn: ' + sh('dumpsys window displays | grep -iE "rotation|orientation" | head -40', bad=True)); must(p('innerWidth>innerHeight') and p("NR.paper.file") == 'sample.pdf', 'turning the phone lost the paper'); sh('settings put system user_rotation 0'); sh('wm user-rotation lock 0', bad=True); time.sleep(2); step('dark, large text, on its side')

# Back, down to Android's home screen; the paper is there when the app is opened again
for _ in range(8):
    if not p('PH=!!NR.paper&&$("start").hidden'): break
    back()
time.sleep(1); shot('23-papers'); must(p("!$('start').hidden && document.querySelectorAll('.paperCard').length===1"), 'Back did not end at the papers'); back(1.5); must(APP not in front(), 'Back did not leave the app: ' + front()); sh('am force-stop ' + APP); sh(f'am start -W -n {APP}/reader.MainActivity'); page = p = Page(); p.until("document.querySelectorAll('.paperCard').length===1", 'the paper was not kept'); time.sleep(2); p.tap("document.querySelector('.paperCard button')", 1); p.until("NR.paper && NR.pages[0]", 'opening a kept paper'); must(p('NR.lights().length') == 1, 'the highlight was not kept'); step('Back, and papers kept')
log = adb('logcat', '-d', '-s', 'NewspaperReader:E', 'AndroidRuntime:E'); bad = [l for l in log.split('\n') if ' E ' in l]; must(not bad, 'errors: ' + '\n'.join(bad)[:2000])
print('The app says: ok', VERSION, '|', ' | '.join(done))
