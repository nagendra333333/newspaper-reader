/* Small helpers used by every part of the reader, and its storage on this computer.
   In the Windows app everything here is kept inside %LOCALAPPDATA%\NewspaperReader. */
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const btn = (text, act, cls) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = act; return b; };
const put = (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const IN_APP = !!self.APP;      // true in the Windows and Android apps, where the program can save files
const ON_PHONE = !!self.PHONE, HERE = ON_PHONE ? 'phone' : 'computer';      // the Android app: see android/

/* ---------- small settings ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
};

/* ---------- papers, words, bookmarks and clippings ---------- */
const DB = (() => {
  // f: the last paper of version 1 · photo: words read from page photos · papers: PDFs · shelf: their names and dates
  // index: the text of every paper, for search · fixes: story corrections · lights: highlighted text · langs: extra languages
  const STORES = ['f', 'photo', 'papers', 'shelf', 'index', 'marks', 'clips', 'follow', 'fixes', 'langs', 'lights'], mem = {};
  let opening = null;
  const open = () => opening = opening || new Promise(ok => {
    let r; try { r = indexedDB.open('newspaper-reader', 4); } catch (e) { return ok(null); }
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); };
    r.onerror = r.onblocked = () => ok(null);      // storage is off: everything still works until the window closes
  });
  const run = async (s, how, f) => { const d = await open(); if (!d) return null; return new Promise((ok, no) => { const t = d.transaction(s, how), q = f(t.objectStore(s)); let v; if (q) q.onsuccess = () => { v = q.result; }; t.oncomplete = () => ok(v); t.onerror = t.onabort = () => no(t.error || Error('storage')); }); };
  const M = s => mem[s] = mem[s] || new Map();
  return {
    async get(s, k) { if (!await open()) return M(s).get(k); return run(s, 'readonly', o => o.get(k)); },
    async put(s, k, v) { if (!await open()) return void M(s).set(k, v); return run(s, 'readwrite', o => o.put(v, k)); },
    async del(s, k) { if (!await open()) return void M(s).delete(k); return run(s, 'readwrite', o => o.delete(k)); },
    async clear(s) { if (!await open()) return M(s).clear(); return run(s, 'readwrite', o => o.clear()); },
    async all(s) { if (!await open()) return [...M(s).values()]; return run(s, 'readonly', o => o.getAll()); },
    async keys(s) { if (!await open()) return [...M(s).keys()]; return run(s, 'readonly', o => o.getAllKeys()); },
    async walk(s, f) { const d = await open(); if (!d) { for (const [k, v] of M(s)) f(v, k); return; } return new Promise((ok, no) => { const t = d.transaction(s); t.objectStore(s).openCursor().onsuccess = e => { const c = e.target.result; if (c) { f(c.value, c.key); c.continue(); } }; t.oncomplete = ok; t.onerror = () => no(t.error); }); },
  };
})();

/* ---------- messages between the parts: NR.on('page', n => ...) ---------- */
const NR = { subs: {}, on(what, f) { (this.subs[what] = this.subs[what] || []).push(f); }, tell(what, v) { for (const f of this.subs[what] || []) try { f(v); } catch (e) { console.error(e); } } };

/* ---------- a small window with a title, some content and buttons ---------- */
function box(title, ...content) {
  const d = el('dialog', null, 'box'), h = el('h2', title), body = el('div', null, 'body'), row = el('div', null, 'row'); h.id = 'bx' + Date.now().toString(36);
  d.setAttribute('aria-labelledby', h.id); d.dataset.bg = NR.dark?.() ? 'night' : 'white'; if (ON_PHONE) { h.tabIndex = -1; h.autofocus = true; } put(body, ...content); d.append(h, body, row); document.body.append(d);
  d.body = body; d.row = row; d.title2 = h; d.buttons = (...b) => row.replaceChildren(...b); d.buttons(btn('Close', () => d.close()));
  d.addEventListener('close', () => d.remove()); d.addEventListener('mousedown', e => { if (e.target === d) d.close(); }); d.showModal(); return d;
}
const field = (label, input, hint) => { const l = el('label', null, 'field'); l.append(el('span', label), input); if (hint) l.append(el('small', hint)); return l; };
const input = (value = '', type = 'text') => { const i = el('input'); i.type = type; i.value = value; return i; };
const choice = (options, value) => { const s = el('select'); for (const [v, t] of options) s.append(new Option(t, v)); if (value != null) s.value = value; return s; };
const tick = (text, on, act) => { const l = el('label', null, 'tick'), i = input('', 'checkbox'); i.checked = on; if (act) i.onchange = () => act(i.checked); l.append(i, el('span', text)); l.input = i; return l; };

/* ---------- dates, sizes, words ---------- */
const longDate = d => { if (!d) return ''; const [y, m, k] = d.split('-').map(Number); return k + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1] + ' ' + y; };
const shortDate = d => longDate(d).replace(/([A-Z][a-z]{2})[a-z]*/, '$1');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const bytes = n => n < 1024 * 100 ? Math.round(n / 1024) + ' KB' : n < 1024 ** 3 ? (n / 1024 ** 2).toFixed(n < 1024 ** 2 * 10 ? 1 : 0) + ' MB' : (n / 1024 ** 3).toFixed(1) + ' GB';
const plain = t => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').toLowerCase();
const many = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more);

/* ---------- copying and saving ---------- */
async function putText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  const n = el('textarea'); n.value = t; n.style.cssText = 'position:fixed;top:0;opacity:0'; (document.querySelector('dialog[open]') || document.body).append(n); n.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } n.remove(); return ok;
}
// In the Windows and Android apps files go to Documents, Newspaper Clippings; in a browser they are downloaded.
// Gives back { name, path }. over: replace a file that was saved before.
async function saveFile(name, data, type = 'text/plain', over = false) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  if (IN_APP) { const r = await (await fetch('files/save', { method: 'POST', headers: { 'x-name': encodeURIComponent(name), 'x-over': over ? '1' : '0' }, body: await blob.arrayBuffer() })).json(); if (r.error) throw Error(r.error); return r; }
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); return { name, path: name };
}
