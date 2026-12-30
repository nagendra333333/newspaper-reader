/* Android app only. Gives the pages what a browser or the Windows program gives them: copying, saving, the phone's voices and updates.
   `Phone` is the program's side (android/src/reader/Bridge.java); small things are called on it directly. */
{
  const N = self.Phone, waiting = new Map(); let last = 0;
  // ask the program something and wait for its answer
  const ask = (what, body = {}) => new Promise(ok => { const id = ++last; waiting.set(id, ok); N.ask(id, what, JSON.stringify(body)); });
  self.phoneAnswer = (id, r) => { waiting.get(id)?.(r); waiting.delete(id); };

  // a file on its way to the program, in pieces of 384 KB
  let parcels = 0;
  async function parcel(data) {
    const id = ++parcels, a = new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data);
    for (let i = 0; i < a.length; i += 393216) { let s = ''; const p = a.subarray(i, i + 393216); for (let k = 0; k < p.length; k += 8192) s += String.fromCharCode.apply(null, p.subarray(k, k + 8192)); N.add(id, btoa(s)); }
    return id;
  }

  /* ---------- the addresses the Windows program answers ---------- */
  const real = self.fetch.bind(self), json = o => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  self.fetch = async (u, o = {}) => {
    if (u === 'files/save') return json(await ask(u, { name: decodeURIComponent(o.headers['x-name']), over: o.headers['x-over'] === '1', parcel: await parcel(o.body) }));
    if (u === 'files/open' || u === 'storage' || /^update\//.test(u)) return json(await ask(u));
    if (/^ai\//.test(u) || u === 'browse') return json(await ask(u, JSON.parse(o.body || '{}'))); return real(u, o);
  };

  /* ---------- copying ---------- */
  self.ClipboardItem = class { constructor(o) { this.o = o; } };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    async writeText(text) { const r = await ask('copy', { text }); if (r.error) throw Error(r.error); },
    async write([item]) { const png = await item.o['image/png'], t = await item.o['text/plain'], r = await ask('copy-picture', { parcel: await parcel(png), text: t ? await t.text() : '' }); if (r.error) throw Error(r.error); },
  } });

  self.PhoneAsk = { ask, parcel };

  /* ---------- the phone's voices, as the browser's speechSynthesis ---------- */
  const names = (() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { return null; } })();
  let list = [], now = null, said = 0; const S = new EventTarget();
  function voices(all) {
    const n = {}; list = all.map(v => { const [l, r] = v.lang.split('-'), name = names?.of(r ? l + '-' + r : l) || v.lang; n[v.lang] = (n[v.lang] || 0) + 1; return { voiceURI: v.id, lang: v.lang, localService: !v.net, default: false, name: name + ' ' + n[v.lang] + (v.net ? ', online' : '') }; });
  }
  voices(self.PHONE_VOICES || []); self.phoneVoices = all => { voices(all); S.dispatchEvent(new Event('voiceschanged')); };
  S.getVoices = () => list; S.pause = S.resume = () => { };
  S.speak = u => { now = u; u.id = ++said; N.say(u.id, u.text, u.voice?.voiceURI || '', u.lang || '', u.rate || 1); };
  S.cancel = () => { now = null; N.hush(); };
  self.phoneSpoken = (id, what) => { const u = now; if (!u || u.id !== id) return; if (what === 'start') return u.onstart?.({}); now = null; if (what === 'done') u.onend?.({}); else u.onerror?.({ error: 'synthesis-failed' }); };
  Object.defineProperty(self, 'speechSynthesis', { configurable: true, value: S });
  self.SpeechSynthesisUtterance = class { constructor(text = '') { this.text = text; this.rate = 1; this.lang = ''; this.voice = null; } };

  /* ---------- edges, light and dark ---------- */
  const root = document.documentElement;
  self.phoneEdges = (t = 0, r = 0, b = 0, l = 0, keys = false) => { root.classList.toggle('keys', keys); for (const [k, v] of [['--et', t], ['--er', r], ['--eb', b], ['--el', l]]) root.style.setProperty(k, v + 'px'); };
  phoneEdges(...(self.PHONE_EDGES || []));
  self.phoneTheme = dark => { root.dataset.theme = dark ? 'dark' : 'light'; self.NR?.phoneBars?.(); }; phoneTheme(!!self.PHONE_DARK);
}
