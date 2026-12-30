{
  const $ = id => document.getElementById(id), OPS = pdfjsLib.OPS;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  let doc = null, job = 0, cur = 1, zoom = 1, pages = [], words = {}, key = '', seen = new Set(), picking = false, showing = null, allDone = false, task = null;

  /* ---------- keep the last paper on this device ---------- */
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('newspaper-reader', 2); r.onupgradeneeded = () => { for (const s of ['f', 'photo']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }; r.onsuccess = () => ok(r.result); r.onerror = no; });
  const keep = async (name, buf) => { try { const d = await db(); d.transaction('f', 'readwrite').objectStore('f').put({ name, buf }, 'last'); } catch (e) {} };
  const last = async () => { try { const d = await db(); return await new Promise(ok => { const r = d.transaction('f').objectStore('f').get('last'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch (e) { return null; } };

  // words already read from page photos, so a paper is only read once (the last few papers are kept)
  const VER = 2; let read = {}, readT;
  const recall = async k => { try { const d = await db(); return await new Promise(ok => { const r = d.transaction('photo').objectStore('photo').get(k); r.onsuccess = () => ok(r.result?.v === VER ? r.result.pages : {}); r.onerror = () => ok({}); }); } catch (e) { return {}; } };
  const remember = () => { clearTimeout(readT); const k = key, p = read; readT = setTimeout(async () => { try {
    const d = await db(), t = d.transaction('photo', 'readwrite').objectStore('photo'); t.put({ v: VER, at: Date.now(), pages: p }, k);
    const all = []; t.openCursor().onsuccess = e => { const c = e.target.result; if (c) { all.push([c.value.at, c.key]); c.continue(); } else for (const [, q] of all.sort((a, b) => b[0] - a[0]).slice(6)) t.delete(q); };
  } catch (e) {} }, 400); };

  /* ---------- page photos: read the words from the picture ---------- */
  const photo = (() => {
    const phone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 900;
    const most = phone || (navigator.deviceMemory || 8) <= 4 ? 1 : Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
    let queue = [], team = [], model = null, id = 0; const part = {};
    const hire = () => { const w = { w: new Worker('ocr.js'), busy: null }; w.w.onmessage = e => { const j = w.busy; if (!j || e.data.id !== j.id) return; if (e.data.part) { part[j.n] = e.data.part.percent || 0; j.tell(); return; } w.busy = null; e.data.error ? j.no(Error(e.data.error)) : j.ok(e.data.P); next(); }; w.w.onerror = e => { const j = w.busy; w.busy = null; w.dead = true; team = team.filter(q => q !== w); if (j) j.no(Error(e.message || 'reader stopped')); next(); }; team.push(w); return w; };
    async function picture(d, n) {
      const pg = await d.getPage(n), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.sqrt(1.6e7 / (v.width * v.height)) }), c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const x = c.getContext('2d', { alpha: false, willReadFrequently: true }); await pg.render({ canvasContext: x, viewport: vp }).promise;
      const W = c.width, H = c.height, g = new Uint8Array(W * H); for (let y = 0; y < H; y += 512) { const h = Math.min(512, H - y), p = x.getImageData(0, y, W, h).data; for (let i = 0, k = y * W; i < p.length; i += 4, k++) g[k] = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; }
      c.width = c.height = 0; if (n !== cur) pg.cleanup(); return { g, W, H };
    }
    async function next() {
      const w = team.find(q => !q.busy) || (team.length < most && queue.length ? hire() : null); if (!w || !queue.length) return;
      queue.sort((a, b) => far(a.n) - far(b.n)); const j = queue.shift(); w.busy = j; j.id = ++id; part[j.n] = 0; j.tell(); next();
      try { model = model || await (await fetch('rupee.json')).json(); const p = await picture(j.d, j.n); if (w.busy === j) w.w.postMessage({ id: j.id, ...p, rupee: model }, [p.g.buffer]); } catch (e) { if (w.busy === j) { w.busy = null; j.no(e); next(); } }
    }
    const far = n => n === cur ? -1 : n > cur ? n - cur : 100 + cur - n;
    return { part, read: (d, n, tell) => new Promise((ok, no) => { queue.push({ d, n, ok, no, tell }); next(); }), clear() { queue = []; for (const w of team) { if (w.busy) { w.w.terminate(); w.dead = true; } } team = team.filter(w => !w.dead); for (const k in part) delete part[k]; } };
  })();

  /* ---------- open a PDF ---------- */
  const say = t => { $('msg').textContent = t; };
  let tipT; const tip = (t, ms = 5000) => { $('tip').textContent = t; $('tip').hidden = !t; clearTimeout(tipT); if (t && ms) tipT = setTimeout(() => $('tip').hidden = true, ms); };
  async function openFile(name, buf, save) {
    const me = ++job; say('Opening ' + name + '…'); tip('Opening ' + name + '…', 0);
    let d;
    try { d = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise; }
    catch (e) {
      const t = e.name === 'PasswordException' ? 'This PDF is locked with a password. Save an unlocked copy, then open that.' : 'This file couldn’t be opened. Check that it’s a PDF and that the download finished.';
      say(t); tip(doc ? t : '', 8000); return;
    }
    if (me !== job) return;
    photo.clear(); if (doc) doc.destroy(); doc = d; left = new Set(); photos = 0; snaps = false; pages = []; words = {}; allDone = false; key = 'nr:' + name + ':' + buf.byteLength;
    const st = store.get(key, {}); seen = new Set(st.seen || []); zoom = 1;
    if (save) keep(name, buf);
    read = await recall(key); if (me !== job) return;
    $('name').textContent = name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '); document.title = 'Newspaper reader';
    $('page').replaceChildren(...Array.from({ length: d.numPages }, (_, i) => new Option('Page ' + (i + 1) + ' of ' + d.numPages, i + 1)));
    $('start').hidden = true; $('open').hidden = false; $('open').textContent = 'Open another'; document.body.classList.add('doc'); for (const i of ['nav', 'zoom', 'tools', 'desk']) $(i).hidden = false;
    toggleList(innerWidth > 900); tip('');
    const first = go(Math.min(st.page || 1, d.numPages)), all = []; let later = [];
    for (let n = 1; n <= d.numPages && me === job; n++) {
      progress(n, d.numPages); const { scan } = await peek(n, me);
      // a paper made of page photos is read in the background; the odd full-page ad in a normal paper only when it's opened
      if (scan && !read[n]) later.push(n); else all.push(find(n, me));
      if (!snaps && later.length > 2 && later.length > n * .5) { snaps = true; began = Date.now(); photos = later.length; }
      if (snaps) { photos = Math.max(photos, all.length + later.length); for (const q of later.splice(0)) all.push(find(q, me)); }
      await new Promise(r => setTimeout(r, 15));
    }
    looked = true; progress(); await first; await Promise.all(all);
    if (me !== job) return;
    allDone = true; Core.link(pages.filter(Boolean)); $('prog').textContent = '';
    if (showing && showing.s && $('dlg').open) show(showing.s, true);
  }
  let left = new Set(), photos = 0, snaps = false, looked = false, began = 0;      // pages still being read from their picture
  function progress(n, of) {
    if (left.size && snaps) { const done = photos - left.size, t = done > 1 && looked ? (Date.now() - began) / done * left.size / 60000 : 0; $('prog').textContent = 'This paper is saved as page photos. Words read on ' + done + ' of ' + photos + ' pages' + (t ? ', about ' + Math.max(1, Math.round(t)) + ' min left' : '') + '. You can start with any page that’s ready.'; }
    else $('prog').textContent = n ? 'Finding stories: page ' + n + ' of ' + of : '';
    if (left.has(cur)) { const p = Math.round(photo.part[cur] || 0); $('lh').textContent = 'Reading this page… ' + (p ? p + '%' : ''); tip('This page is a photo, so its words are being read first. This usually takes under a minute.', 0); }
  }
  const looks = {};
  const peek = (n, me) => looks[me + ':' + n] = looks[me + ':' + n] || (async () => {
    const pg = await doc.getPage(n), P = await Core.read(pg, OPS); if (n !== cur) pg.cleanup();
    return { P, scan: Core.photo(P) };
  })();
  const finding = {};
  async function find(n, me) {                       // read one page and split it into stories
    if (pages[n - 1]) return pages[n - 1];
    const k = me + ':' + n; if (finding[k]) return finding[k];
    return finding[k] = (async () => {
      let R;
      try {
        let { P, scan } = await peek(n, me); if (me !== job) return;
        if (scan) { if (!read[n]) { left.add(n); progress(); P = await photo.read(doc, n, () => { if (me === job) progress(); }); if (me !== job) return; read[n] = P; remember(); } else P = read[n]; left.delete(n); if (n === cur) tip(''); progress(); }
        R = Core.stories(P); R.P = { W: P.W, H: P.H, items: P.items, hr: P.hr, vr: P.vr, pics: P.pics, panels: P.panels, glyphs: P.glyphs, scan }; R.text = P.items.some(i => i.s.trim()); }
      catch (e) { console.error(e); if (me !== job) return; left.delete(n); progress(); R = { failed: true,  list: [], words: {}, text: false, folio: null, P: null }; }
      if (me !== job) return R;
      R.n = n; for (const s of R.list) s.page = n; for (const w in R.words) words[w] = (words[w] || 0) + R.words[w];
      pages[n - 1] = R; return R;
    })();
  }

  /* ---------- show a page ---------- */
  let hinted = 0;
  async function go(n, top = true) {
    cur = n; if (!$('tip').hidden) tip(''); $('page').value = n; $('prev').disabled = n < 2; $('next').disabled = n >= doc.numPages; save();
    $('ov').replaceChildren(); $('ol').replaceChildren(); if (top) $('desk').scrollTo(0, 0);
    await draw(); const me = job; $('lh').textContent = 'Finding stories…'; progress(); const R = await find(n, me); if (me !== job || cur !== n || !R) return; if (allDone) Core.link(pages.filter(Boolean)); mark(R); if (R.list.length && hinted !== me) { hinted = me; tip('Tap any story to read it as text.', 6000); }
  }
  async function draw() {
    const pg = await doc.getPage(cur), v = pg.getViewport({ scale: 1 }), wide = $('desk').clientWidth - (innerWidth > 900 ? 32 : 16);
    const w = Math.max(280, Math.min(wide, 1500)) * zoom, k = w / v.width;
    $('sheet').style.width = w + 'px'; $('sheet').style.height = v.height * k + 'px';
    let dpr = Math.min(devicePixelRatio || 1, 2.5) * k; dpr = Math.min(dpr, Math.sqrt(1.6e7 / (v.width * v.height)));
    const vp = pg.getViewport({ scale: dpr }), c = document.createElement('canvas'); c.id = 'cv'; c.width = vp.width; c.height = vp.height;
    if (task) task.cancel(); const mine = task = pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp });
    try { await mine.promise; if (task === mine) $('cv').replaceWith(c); } catch (e) { if (e.name !== 'RenderingCancelledException') console.error(e); }
  }
  const NS = 'http://www.w3.org/2000/svg', id = s => s.page + '|' + s.title.slice(0, 60);
  const shapes = s => [[s.head, 1], ...(s.head.extra || []).map(b => [b, 0]), ...s.by.map(b => [b, 0]), ...s.seq.map(b => [b, 0]), ...s.notes.filter(b => b.x0 != null).map(b => [b, 0])].filter(([b]) => b.x1 > b.x0);
  function mark(R) {
    const sv = $('ov'); sv.setAttribute('viewBox', `0 0 ${R.P?.W || 1} ${R.P?.H || 1}`); sv.setAttribute('preserveAspectRatio', 'none');
    sv.replaceChildren(...R.list.map((s, i) => {
      const g = document.createElementNS(NS, 'g'); g.dataset.i = i; if (seen.has(id(s))) g.classList.add('read');
      for (const [b, t] of shapes(s)) { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', b.x0 - 3); r.setAttribute('y', b.y0 - 2); r.setAttribute('width', b.x1 - b.x0 + 6); r.setAttribute('height', b.y1 - b.y0 + 4); r.setAttribute('rx', 2); if (t) r.classList.add('t'); g.append(r); }
      s.box = shapes(s).reduce((a, [b]) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
      return g;
    }));
    const big = Math.max(0, ...R.list.map(s => s.size)) * .62;
    $('ol').replaceChildren(...R.list.map((s, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), m = document.createElement('span'), n = Core.full(s, words);
      if (s.size >= big) li.className = 'big'; b.textContent = Core.compose(s, words).title; m.textContent = mins(n.words) + (seen.has(id(s)) ? ' · read' : ''); b.append(m);
      b.onclick = () => { if (innerWidth <= 900) toggleList(false); show(s); }; b.onmouseenter = b.onfocus = () => hot(i, false); b.onmouseleave = b.onblur = () => hot(-1); li.append(b); return li;
    }));
    $('lh').textContent = R.list.length ? R.list.length + (R.list.length === 1 ? ' story' : ' stories') + ' on this page' : 'No stories found on this page';
    if (!R.list.length) tip(R.text ? 'No separate stories found here. Use “Select area” and drag over the part you want to read.' : R.failed ? 'This page’s words couldn’t be read. Reload the reader and try again.' : 'No words were found on this page.', 8000);
  }
  const mins = n => Math.max(1, Math.round(n / 220)) + ' min read';
  function hot(i) { for (const g of $('ov').children) g.classList.toggle('hot', +g.dataset.i === i); [...$('ol').children].forEach((l, k) => l.firstChild.classList.toggle('hot', k === i)); }
  const at = e => { const r = $('ov').getBoundingClientRect(), P = pages[cur - 1]?.P; return P ? { x: (e.clientX - r.left) / r.width * P.W, y: (e.clientY - r.top) / r.height * P.H } : null; };
  function hit(p) {
    const L = pages[cur - 1]?.list || [], on = (b, t) => p.x > b.x0 - t && p.x < b.x1 + t && p.y > b.y0 - t && p.y < b.y1 + t;
    let k = L.findIndex(s => shapes(s).some(([b]) => on(b, 4))); if (k >= 0) return k;
    let best = 1e12; L.forEach((s, i) => { if (s.box && on(s.box, 0)) { const a = (s.box.x1 - s.box.x0) * (s.box.y1 - s.box.y0); if (a < best) { best = a; k = i; } } }); return k;
  }

  /* ---------- clicking and dragging on the page ---------- */
  let from = null, dragged = 0;
  $('ov').onpointermove = e => {
    const p = at(e); if (!p) return;
    if (from) { const r = $('sheet').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, d = $('drag').style; d.left = Math.min(x, from.px) + 'px'; d.top = Math.min(y, from.py) + 'px'; d.width = Math.abs(x - from.px) + 'px'; d.height = Math.abs(y - from.py) + 'px'; $('drag').hidden = false; return; }
    if (!picking && e.pointerType === 'mouse') hot(hit(p));
  };
  $('ov').onpointerleave = () => { if (!picking) hot(-1); };
  $('ov').onpointerdown = e => { if (!picking) return; const p = at(e); if (!p) return; const r = $('sheet').getBoundingClientRect(); from = { ...p, px: e.clientX - r.left, py: e.clientY - r.top }; $('ov').setPointerCapture(e.pointerId); e.preventDefault(); };
  $('ov').onpointercancel = () => { from = null; $('drag').hidden = true; };
  $('ov').onpointerup = e => {
    if (!from) return; const p = at(e), a = from; from = null; dragged = Date.now(); $('drag').hidden = true;
    const r = { x0: Math.min(a.x, p.x), y0: Math.min(a.y, p.y), x1: Math.max(a.x, p.x), y1: Math.max(a.y, p.y) }; if (r.x1 - r.x0 < 12 || r.y1 - r.y0 < 8) return;
    const got = Core.region(pages[cur - 1].P, r, words), c = got || { title: 'Selected area', deck: '', by: '', paras: [{ t: 'There are no words in this area. Choose Photo to see it.' }], notes: [], pages: [], words: 0 };
    
    pickMode(false); showing = { c, n: cur, r }; paintStory(c); openDlg();
  };
  $('ov').onclick = e => { if (picking || Date.now() - dragged < 400) return; const p = at(e); if (!p) return; const k = hit(p); if (k >= 0) show(pages[cur - 1].list[k]); else tip('No story there. Tap a headline or a column of text.', 3000); };
  function pickMode(on) { picking = on; $('pick').setAttribute('aria-pressed', on); $('sheet').classList.toggle('pick', on); hot(-1); tip(on ? 'Drag over any part of the page. It opens as text or as a photo.' : '', on ? 0 : 1); }
  function toggleList(on) { $('list').hidden = !on; $('listBtn').setAttribute('aria-pressed', on); }

  /* ---------- the reading popup ---------- */
  const el = (t, x, c) => { const n = document.createElement(t); if (x != null) n.textContent = x; if (c) n.className = c; return n; };
  function show(s, again) {
    showing = { s }; const c = Core.full(s, words); c.wait = !allDone && s.turn && !s.next ? s.turn : 0; paintStory(c, again); if (!again) openDlg(); else if (mode === 'photo' && s.next) { shotOf = null; photoView(); }
    let h = s; while (h.prev) h = h.prev; for (let q = h; q; q = q.next) seen.add(id(q)); save();
    [...$('ov').children].forEach(g => { if (seen.has(id(pages[cur - 1].list[g.dataset.i]))) g.classList.add('read'); });
    [...$('ol').children].forEach((l, i) => { const m = l.querySelector('span'); if (seen.has(id(pages[cur - 1].list[i])) && !/read$/.test(m.textContent.replace(/min read$/, ''))) m.textContent = m.textContent.replace(/ · read$/, '') + ' · read'; });
  }
  function paintStory(c, keepScroll) {
    const A = $('art'), y = $('read').scrollTop, h = el('h2', c.title); h.id = 'dt'; const out = [h];
    if (c.deck) out.push(el('p', c.deck, 'deck'));
    const pg = [...new Set(c.pages)], meta = [c.by, pg.length > 1 ? 'Pages ' + pg.join(' and ') + ', joined' : pg.length ? 'Page ' + pg[0] : 'Page ' + cur, c.words ? mins(c.words) : ''].filter(Boolean).join(' · ');
    out.push(el('p', meta, 'meta'));
    if (pg.some(n => pages[n - 1]?.P?.scan) || (!pg.length && pages[cur - 1]?.P?.scan)) out.push(el('p', 'Read from a page photo, so a letter or figure may be wrong. Check important numbers on the page.', 'photo'));
    if (c.rows) { const d = el('div', null, 'rows'), t = el('table'); for (const r of c.rows) { const tr = el('tr'); for (const x of r) tr.append(el('td', x)); t.append(tr); } d.append(t); out.push(d); }
    for (const p of c.paras) out.push(el(p.h ? 'h3' : 'p', p.t));
    if (c.wait) out.push(el('p', 'Looking for the rest of this story on page ' + c.wait + '…', 'meta'));
    if (c.notes.length) { const d = el('details'); d.append(el('summary', 'Captions and boxes (' + c.notes.length + ')'), ...c.notes.map(n => el('p', n))); out.push(d); }
    A.replaceChildren(...out); $('read').scrollTop = keepScroll ? y : 0;
    const L = pages[cur - 1]?.list || [], i = showing.s ? L.indexOf(showing.s) : -1;
    $('foot').hidden = i < 0; $('pos').textContent = i < 0 ? '' : (i + 1) + ' of ' + L.length; $('ps').disabled = i < 1; $('ns').disabled = i >= L.length - 1; $('copy').textContent = 'Copy'; aiSay();
  }
  /* ---------- the same story as it was printed ---------- */
  let mode = 'text', shotOf = null, shotRun = 0, shots = [], scale = 1;
  const join = bs => bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
  function frame(s) {                                // the story's place on its page, with its pictures
    const R = pages[s.page - 1], P = R.P, body = shapes(s).map(([b]) => b), others = R.list.filter(o => o !== s).flatMap(o => shapes(o).map(([b]) => b));
    let f = join(body); const S = s.S || 9, big = b => (b.x1 - b.x0) * (b.y1 - b.y0), on = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (let k = 0; k < 2; k++) for (const p of [...P.pics, ...P.panels]) {
      if (big(p) > P.W * P.H * .5 || (p.y0 < P.H * .068 && p.y1 < f.y0 + S * 2) || (p.x0 >= f.x0 && p.x1 <= f.x1 && p.y0 >= f.y0 && p.y1 <= f.y1)) continue;
      const near = Math.min(p.x1, f.x1) - Math.max(p.x0, f.x0) > (p.x1 - p.x0) * .7 && p.y0 - f.y1 < S * 2.5 && f.y0 - p.y1 < S * 2.5, g = join([f, p]);
      if ((on(p, f) > big(p) * .3 || near) && !others.some(o => on(o, g) > on(o, f) + big(o) * .2)) f = g;
    }
    const m = S * .9; return { x0: Math.max(0, f.x0 - m), y0: Math.max(0, f.y0 - m), x1: Math.min(P.W, f.x1 + m), y1: Math.min(P.H, f.y1 + m) };
  }
  const parts = () => { if (!showing) return []; if (!showing.s) return [{ n: showing.n, r: showing.r }]; let q = showing.s; while (q.prev) q = q.prev; const o = []; for (; q; q = q.next) o.push({ n: q.page, r: frame(q) }); return o; };
  async function shoot(n, r) {                       // cut the area out of the page, sharp enough to enlarge
    const P = pages[n - 1].P, pg = await doc.getPage(n), v = pg.getViewport({ scale: 1 }), k = v.width / P.W, w = (r.x1 - r.x0) * k, h = (r.y1 - r.y0) * k;
    const z = Math.min(2600 / w, Math.sqrt(1.2e7 / (w * h)), 6), c = document.createElement('canvas'); c.width = Math.round(w * z); c.height = Math.round(h * z);
    await pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: pg.getViewport({ scale: z, offsetX: -r.x0 * k * z, offsetY: -r.y0 * k * z }) }).promise;
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .92)); c.width = c.height = 0; return { url: URL.createObjectURL(b), b, w: w / k, h: h / k, n };
  }
  const free = () => { for (const q of shots) URL.revokeObjectURL(q.url); shots = []; shotOf = null; };
  function fitShots() {
    const box = $('shot').clientWidth - 40, wide = Math.max(1, ...shots.map(q => q.w)), one = Math.min(box, Math.max(360, wide * 1.7)) / wide;
    [...$('shot').querySelectorAll('img')].forEach((im, i) => { im.style.width = Math.round(shots[i].w * one * scale) + 'px'; im.style.height = Math.round(shots[i].h * one * scale) + 'px'; }); $('size').textContent = Math.round(scale * 100) + '%'; $('less').disabled = scale <= .5; $('more').disabled = scale >= 5;
  }
  async function photoView() {
    const key = showing.s || showing.c; if (shotOf === key) return fitShots();
    const run = ++shotRun; free(); scale = 1; $('shot').replaceChildren(el('p', 'Cutting this out of the page…'));
    try {
      const got = []; for (const p of parts()) { got.push(await shoot(p.n, p.r)); if (run !== shotRun) { got.forEach(q => URL.revokeObjectURL(q.url)); return; } }
      shots = got; shotOf = key;
      $('shot').replaceChildren(...got.map(q => { const f = el('figure'), im = el('img'); im.src = q.url; im.draggable = false; im.alt = $('dt').textContent + ', as printed on page ' + q.n; if (got.length > 1) f.append(el('figcaption', 'Page ' + q.n)); f.append(im); return f; })); $('shot').scrollTo(0, 0); fitShots();
    } catch (e) { console.error(e); if (run === shotRun) $('shot').replaceChildren(el('p', 'This part of the page couldn’t be shown as a photo. The Text view still works.')); }
  }
  function setMode(m, write) {
    aiSay(); mode = m; if (write) store.set(showing && !showing.s ? 'nr:area' : 'nr:mode', m); const ph = m === 'photo';
    $('asText').setAttribute('aria-pressed', !ph); $('asPhoto').setAttribute('aria-pressed', ph); $('read').hidden = ph; $('shot').hidden = !ph; $('adjBtn').hidden = $('copy').hidden = ph; if (ph) { $('adj').hidden = true; $('adjBtn').setAttribute('aria-expanded', false); $('adjBtn').setAttribute('aria-pressed', false); }
    $('less').setAttribute('aria-label', ph ? 'Smaller photo' : 'Smaller text'); $('more').setAttribute('aria-label', ph ? 'Bigger photo' : 'Bigger text');
    if (!showing) return; if (ph) photoView(); else dress(false);
  }
  $('asText').onclick = () => setMode('text', true); $('asPhoto').onclick = () => setMode('photo', true);
  $('dlg').addEventListener('close', () => { shotRun++; free(); $('shot').replaceChildren(); });
  { let p = null; const D = $('shot');                // drag the photo around with the mouse
    D.onpointerdown = e => { if (e.pointerType === 'mouse' && !e.button) { p = { x: e.clientX + D.scrollLeft, y: e.clientY + D.scrollTop }; D.classList.add('pan'); D.setPointerCapture(e.pointerId); } };
    D.onpointermove = e => { if (p) { D.scrollLeft = p.x - e.clientX; D.scrollTop = p.y - e.clientY; } }; D.onpointerup = D.onpointercancel = () => { p = null; D.classList.remove('pan'); }; }
  function openDlg() { if (!$('dlg').open) $('dlg').showModal(); setMode(showing.s ? store.get('nr:mode', 'text') : store.get('nr:area', 'photo')); $(mode === 'photo' ? 'shot' : 'read').focus({ preventScroll: true }); }
  const step = d => { const L = pages[cur - 1].list, n = L[L.indexOf(showing.s) + d]; if (n) show(n); };

  /* ---------- text settings ---------- */
  const base = { fs: 20, lh: 1.6, w: '34em', ff: 'serif', fw: '400', bg: '' }; let T = { ...base, ...store.get('nr:text', {}) };
  const FF = { serif: '"Source Serif 4",Georgia,serif', sans: '"Atkinson Hyperlegible",Verdana,sans-serif', system: 'system-ui,Arial,sans-serif' };
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; };
  function dress(write) {
    const a = $('art').style, bg = T.bg || (dark() ? 'night' : 'white');
    a.setProperty('--fs', T.fs + 'px'); a.setProperty('--lh', T.lh); a.setProperty('--w', T.w); a.setProperty('--fw', T.fw); a.setProperty('--ff', FF[T.ff]); $('dlg').dataset.bg = bg; if (mode === 'photo') return;
    $('size').textContent = T.fs; $('fs').value = T.fs; $('lh2').value = T.lh; $('less').disabled = T.fs <= 14; $('more').disabled = T.fs >= 44;
    for (const r of document.querySelectorAll('#adj .row')) for (const b of r.children) b.setAttribute('aria-pressed', b.dataset.v === (r.dataset.k === 'bg' ? bg : T[r.dataset.k]));
    if (write) store.set('nr:text', T);
  }
  const size = d => { if (mode === 'photo') { scale = Math.max(.5, Math.min(5, scale * (d > 0 ? 1.25 : .8))); const D = $('shot'), a = (D.scrollLeft + D.clientWidth / 2) / D.scrollWidth, b = (D.scrollTop + D.clientHeight / 2) / D.scrollHeight; fitShots(); D.scrollLeft = a * D.scrollWidth - D.clientWidth / 2; D.scrollTop = b * D.scrollHeight - D.clientHeight / 2; return; } T.fs = Math.max(14, Math.min(44, T.fs + d)); dress(true); };
  $('less').onclick = () => size(-2); $('more').onclick = () => size(2);
  $('fs').oninput = e => { T.fs = +e.target.value; dress(true); }; $('lh2').oninput = e => { T.lh = +e.target.value; dress(true); };
  for (const r of document.querySelectorAll('#adj .row')) r.onclick = e => { const b = e.target.closest('button'); if (b) { T[r.dataset.k] = b.dataset.v; dress(true); } };
  $('reset').onclick = () => { T = { ...base }; dress(true); };
  $('adjBtn').onclick = () => { const on = $('adj').hidden; $('adj').hidden = !on; $('adjBtn').setAttribute('aria-expanded', on); $('adjBtn').setAttribute('aria-pressed', on); };
  $('copy').onclick = async () => { const t = [...$('art').children].filter(n => n.tagName !== 'DETAILS').map(n => n.innerText).join('\n\n'); try { await navigator.clipboard.writeText(t); $('copy').textContent = 'Copied'; } catch (e) { $('copy').textContent = 'Copy blocked'; } };

  /* ---------- copy for an AI tool: the request plus the story, as text or as a picture ---------- */
  const ASK = [
    'Summarise this newspaper story for me in simple, clear English.',
    '1. Summary: the main point in 3 to 4 sentences.',
    '2. Key facts: who, what, when, where and every important number, as short bullets.',
    '3. Why it matters: the likely effect on companies, sectors, investors or ordinary people, if any.',
    '4. Gather additional insights from web to get more context of this news as well. Give the links, and keep what you found on the web separate from what the newspaper says.',
    '5. Point out anything that is unclear, disputed or has changed since the story was printed.'];
  let aiT = 0;
  function aiSay(t, ms = 5000) { clearTimeout(aiT); $('ai').textContent = t || 'Copy for AI Summary'; if (t && ms) aiT = setTimeout(aiSay, ms); }
  const source = c => { const pg = [...new Set(c.pages || [])]; return 'Newspaper: ' + $('name').textContent.trim() + (pg.length > 1 ? ', pages ' : ', page ') + (pg.length ? pg.join(' and ') : showing.n || cur); };
  const isScan = c => { const pg = c.pages?.length ? c.pages : [cur]; return pg.some(n => pages[n - 1]?.P?.scan); };
  function aiText() {
    const c = showing.s ? Core.full(showing.s, words) : showing.c, body = c.rows ? c.rows.map(r => r.join(' | ')) : showing.s || c.words ? c.paras.map(p => p.t) : [], out = [ASK.join('\n'), source(c)];
    if (isScan(c)) out.push('Note: the text was read from a photo of the page, so a letter or figure may be wrong. Check the figures against other sources.');
    if (body.length) out.push('--- STORY ---', [c.title === 'Selected area' ? '' : c.title, c.deck, c.by].filter(Boolean).join('\n'), body.join('\n\n'));
    if (c.notes?.length) out.push('Captions and boxes printed with the story:\n' + c.notes.join('\n').slice(0, 3000));
    return out.filter(Boolean).join('\n\n');
  }
  async function aiPicture() {                       // the request is written above the story, so one paste carries both
    const key = showing.s || showing.c, c = showing.s ? Core.full(showing.s, words) : showing.c, end = Date.now() + 40000;
    while (shotOf !== key) { if (Date.now() > end || !showing || (showing.s || showing.c) !== key) throw Error('no photo'); await new Promise(r => setTimeout(r, 60)); }
    const ims = await Promise.all(shots.map(q => createImageBitmap(q.b))), most = Math.max(...shots.map(q => q.w)), W = Math.max(1000, Math.min(1700, Math.max(...ims.map(i => i.width)))), pad = 28;
    let k = Math.min((W - pad * 2) / most, 3.2); const tall = shots.reduce((n, q) => n + q.h, 0); k = Math.min(k, 7000 / tall);
    const cv = document.createElement('canvas'), x = cv.getContext('2d'), fs = Math.round(W / 58), font = b => (b ? '700 ' : '400 ') + fs + 'px Arial, Helvetica, sans-serif', lines = [];
    for (const [i, t] of [...ASK, source(c)].entries()) { x.font = font(!i); let l = ''; for (const w of t.split(' ')) { if (l && x.measureText(l + ' ' + w).width > W - pad * 2) { lines.push([l, !i]); l = w; } else l = l ? l + ' ' + w : w; } lines.push([l, !i]); }
    const lh = Math.round(fs * 1.38), top = pad + lines.length * lh + 14; cv.width = W; cv.height = Math.round(top + shots.reduce((n, q) => n + q.h * k + pad, 0) + pad);
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#111'; x.textBaseline = 'top';
    lines.forEach(([t, b], i) => { x.font = font(b); x.fillText(t, pad, pad + i * lh); }); x.fillRect(pad, top - 6, W - pad * 2, 3);
    let y = top + pad * .6; x.imageSmoothingQuality = 'high'; ims.forEach((im, i) => { const w = shots[i].w * k, h = shots[i].h * k; x.drawImage(im, (W - w) / 2, y, w, h); y += h + pad; im.close(); });
    const b = await new Promise(ok => cv.toBlob(ok, 'image/png')); cv.width = cv.height = 0; if (!b) throw Error('no photo'); return b;
  }
  async function putText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
    const n = el('textarea', null); n.value = t; n.style.cssText = 'position:fixed;top:0;opacity:0'; $('dlg').append(n); n.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } n.remove(); return ok;
  }
  $('ai').onclick = async () => {
    if (!showing) return; const t = aiText();
    if (mode === 'photo') {
      aiSay('Preparing the photo…', 0);
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': aiPicture(), 'text/plain': new Blob([t], { type: 'text/plain' }) })]); return aiSay('Photo copied. Now paste it in your AI tool', 7000); }
      catch (e) { console.warn('photo copy', e); return aiSay(await putText(t) ? 'Copied as text. Photo copy isn’t allowed here' : 'Copy blocked by the browser', 7000); }
    }
    aiSay(await putText(t) ? 'Copied. Now paste it in your AI tool' : 'Copy blocked by the browser', 7000);
  };
  $('close').onclick = () => $('dlg').close(); $('dlg').onclick = e => { if (e.target === $('dlg')) $('dlg').close(); };
  $('ps').onclick = () => step(-1); $('ns').onclick = () => step(1);

  /* ---------- buttons, keys, files ---------- */
  const save = () => store.set(key, { page: cur, seen: [...seen].slice(-400) });
  const pickFile = async f => { if (f) openFile(f.name, await f.arrayBuffer(), true); };
  $('open').onclick = $('open2').onclick = () => $('file').click(); $('file').onchange = e => { pickFile(e.target.files[0]); e.target.value = ''; };
  $('prev').onclick = () => go(cur - 1); $('next').onclick = () => go(cur + 1); $('page').onchange = e => go(+e.target.value);
  const zoomTo = async z => { const D = $('desk'), a = (D.scrollLeft + D.clientWidth / 2) / D.scrollWidth, b = (D.scrollTop + D.clientHeight / 2) / D.scrollHeight; zoom = Math.max(.5, Math.min(4, z)); const p = draw(); D.scrollLeft = a * D.scrollWidth - D.clientWidth / 2; D.scrollTop = b * D.scrollHeight - D.clientHeight / 2; await p; };
  $('in').onclick = () => zoomTo(zoom * 1.3); $('out').onclick = () => zoomTo(zoom / 1.3);
  $('pick').onclick = () => pickMode(!picking); $('listBtn').onclick = () => { tip(''); toggleList($('list').hidden); if (innerWidth > 900) draw(); };
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  // the Windows app hands over a PDF chosen with "Open with"
  if (self.APP_FILE) fetch('open-file').then(async r => { if (r.ok) openFile(decodeURIComponent(r.headers.get('x-name')), await r.arrayBuffer(), true); }).catch(e => console.error(e));
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); pickFile([...e.dataTransfer.files].find(f => /pdf$/i.test(f.type || f.name))); });
  addEventListener('keydown', e => {
    if (!doc || e.ctrlKey || e.metaKey || e.altKey || /SELECT|INPUT/.test(e.target.tagName)) return;
    if ($('dlg').open) { if (e.key === '+' || e.key === '=') size(2); else if (e.key === '-') size(-2); else if (showing?.s && e.key === 'ArrowRight') step(1); else if (showing?.s && e.key === 'ArrowLeft') step(-1); }
    else if (e.key === 'ArrowRight' && cur < doc.numPages) go(cur + 1); else if (e.key === 'ArrowLeft' && cur > 1) go(cur - 1); else if (e.key === 'Escape' && picking) pickMode(false);
  });
  let rs, lastW = innerWidth; addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rs); rs = setTimeout(() => doc && draw(), 200); });
  dress(false); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => dress(false)); new MutationObserver(() => dress(false)).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  last().then(f => { if (!f || doc) return; $('again').hidden = false; $('again').textContent = 'Continue with ' + f.name; $('again').onclick = () => openFile(f.name, f.buf, false); });
}
