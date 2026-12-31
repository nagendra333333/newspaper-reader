/* The reader itself: opens a paper, shows its pages, finds the stories and shows them as text or as a photo.
   Other files add to it through NR (see base.js): edit.js, study.js and panels.js. */
{
  const OPS = pdfjsLib.OPS;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  let doc = null, job = 0, cur = 1, zoom = 1, pages = [], words = {}, key = '', seen = new Set(), picking = false, showing = null, allDone = false, view = store.get('nr:view', ON_PHONE ? 'list' : 'page');
  let paper = null, fix = null, hotAt = -1;
  const blank = () => ({ made: {}, gone: {}, links: [], cuts: [], tag: {}, photo: {}, clean: {}, lang: '', date: '' });      // corrections and choices kept for each paper

  /* ---------- papers kept on this computer ---------- */
  const KEEP = () => store.get('nr:keep', 5);
  async function shelve(name, buf) {
    try {
      const old = await DB.get('shelf', key); await DB.put('papers', key, { name, buf }); await DB.put('shelf', key, { ...old, key, name, size: buf.byteLength, at: Date.now(), date: paper.date, family: paper.family, pages: doc?.numPages || old?.pages || 0, pdf: true }); await DB.del('f', 'last'); await trim();
    } catch (e) { console.warn('paper not kept', e); }
  }
  async function trim() {
    const all = (await DB.all('shelf')).filter(p => p.pdf).sort((a, b) => b.at - a.at);
    for (const p of all.slice(KEEP())) { await DB.del('papers', p.key); await DB.put('shelf', p.key, { ...p, pdf: false }); }
  }
  const familyOf = name => name.replace(/\.pdf$/i, '').toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 1 && !/^(the|epaper|paper|pdf|page|edition|new)$/.test(w))[0] || 'paper';

  // words already read from page photos, so a paper is only read once (the last few papers are kept)
  let read = {}, readT;
  const recall = async k => { try { const r = await DB.get('photo', k); return r && r.v >= 2 ? r.pages : {}; } catch (e) { return {}; } };
  const remember = () => { clearTimeout(readT); const k = key, p = read; readT = setTimeout(async () => { try {
    await DB.put('photo', k, { v: 3, at: Date.now(), pages: p }); const all = []; await DB.walk('photo', (v, q) => all.push([v.at, q]));
    for (const [, q] of all.sort((a, b) => b[0] - a[0]).slice(Math.max(6, KEEP()))) await DB.del('photo', q);
  } catch (e) { } }, 400); };
  let fixT; const saveFix = () => { clearTimeout(fixT); const k = key, f = fix; fixT = setTimeout(() => DB.put('fixes', k, f).catch(() => { }), 150); };

  /* ---------- page photos: read the words from the picture ---------- */
  let held = false; const reach = () => store.get('nr:ahead', null) || (ON_PHONE && snaps ? 'near' : 'all');      // how much to read in the background: all | near | off. A phone reads only nearby pages of a photo paper, to spare the battery
  const photo = (() => {
    const phone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 900;
    const most = phone || (navigator.deviceMemory || 8) <= 4 ? 1 : Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
    let queue = [], team = [], model = null, id = 0; const part = {};
    const may = j => j.now || j.n === cur || !held && (reach() === 'all' || reach() === 'near' && Math.abs(j.n - cur) <= 2);
    const hire = () => { const w = { w: new Worker('ocr.js'), busy: null }; w.w.onmessage = e => { const j = w.busy; if (!j || e.data.id !== j.id) return; if (e.data.part) { part[j.n] = e.data.part.percent || 0; j.tell(); return; } w.busy = null; delete part[j.n]; e.data.error ? j.no(Error(e.data.error)) : j.ok(e.data.P); next(); }; w.w.onerror = e => { const j = w.busy; w.busy = null; w.dead = true; team = team.filter(q => q !== w); if (j) j.no(Error(e.message || 'reader stopped')); next(); }; team.push(w); return w; };
    async function picture(d, n) {
      const pg = await d.getPage(n), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.sqrt(1.6e7 / (v.width * v.height)) }), c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const x = c.getContext('2d', { alpha: false, willReadFrequently: true }); await pg.render({ canvasContext: x, viewport: vp }).promise;
      const W = c.width, H = c.height, g = new Uint8Array(W * H); for (let y = 0; y < H; y += 512) { const h = Math.min(512, H - y), p = x.getImageData(0, y, W, h).data; for (let i = 0, k = y * W; i < p.length; i += 4, k++) g[k] = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; }
      c.width = c.height = 0; if (n !== cur) pg.cleanup(); return { g, W, H };
    }
    const far = j => j.now ? -2 : j.n === cur ? -1 : j.n > cur ? j.n - cur : 100 + cur - j.n;
    async function next() {
      queue.sort((a, b) => far(a) - far(b)); const at = queue.findIndex(may); if (at < 0) return;
      const w = team.find(q => !q.busy) || (team.length < most ? hire() : null); if (!w) return;
      const [j] = queue.splice(at, 1); w.busy = j; j.id = ++id; part[j.n] = 0; j.tell(); next();
      try { model = model || await (await fetch('rupee.json')).json(); const p = await picture(j.d, j.n); if (w.busy === j) w.w.postMessage({ id: j.id, ...p, rupee: model, lang: j.lang, clean: j.clean }, [p.g.buffer]); } catch (e) { if (w.busy === j) { w.busy = null; j.no(e); next(); } }
    }
    const stop = w => { w.w.terminate(); w.dead = true; team = team.filter(q => q !== w); };
    // a phone reads one page at a time: the open page goes first, and the page that was being read waits
    function front() {
      if (ON_PHONE && queue.some(j => j.n === cur) && team.length >= most && team.every(w => w.busy && w.busy.n !== cur && !w.busy.now)) { const w = team.reduce((a, b) => far(b.busy) > far(a.busy) ? b : a), j = w.busy; stop(w); delete part[j.n]; queue.push(j); }
      next();
    }
    return {
      part, next, front, waiting: () => queue.length, working: () => team.filter(w => w.busy).length,
      read: (d, n, tell, o) => new Promise((ok, no) => { queue.push({ d, n, ok, no, tell, ...o }); front(); }),
      hurry(n) { const j = queue.find(q => q.n === n); if (j) j.now = true; next(); },
      rest() { for (const w of [...team]) if (w.busy && !may(w.busy)) { const j = w.busy; stop(w); delete part[j.n]; queue.push(j); } next(); },      // stop pages that may no longer be read; they wait
      clear() { queue = []; for (const w of [...team]) if (w.busy) stop(w); for (const k in part) delete part[k]; }
    };
  })();

  /* ---------- open a PDF ---------- */
  const say = t => { $('msg').textContent = t; NR.saying?.(t); };
  let tipT; const tip = (t, ms = 5000) => { $('tip').textContent = t; $('tip').hidden = !t; clearTimeout(tipT); if (t && ms) tipT = setTimeout(() => $('tip').hidden = true, ms); };
  async function openFile(name, buf, save, at) {
    const me = ++job; say('Opening ' + name + '…'); tip('Opening ' + name + '…', 0);
    let d;
    try { d = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise; }
    catch (e) {
      const t = e.name === 'PasswordException' ? 'This PDF is locked with a password. Save an unlocked copy, then open that.' : 'This file couldn’t be opened. Check that it’s a PDF and that the download finished.';
      say(t); tip(doc ? t : '', 8000); return false;
    }
    if (me !== job) return false;
    if ($('dlg').open) $('dlg').close(); NR.tell('closing'); photo.clear(); wipe(); if (doc) doc.destroy(); doc = d; left = new Set(); photos = before = 0; began = 0; snaps = false; held = false; pages = []; words = {}; allDone = false; $('desk').classList.remove('zoomed'); key = 'nr:' + name + ':' + buf.byteLength;
    const st = store.get(key, {}); seen = new Set(st.seen || []); zoom = 1;
    fix = { ...blank(), ...await DB.get('fixes', key).catch(() => null) }; read = await recall(key); if (me !== job) return false;
    paper = { key, file: name, title: name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(), date: fix.date || Core.dated(name), family: familyOf(name), pages: d.numPages };
    if (save) shelve(name, buf); else DB.get('shelf', key).then(s => s && DB.put('shelf', key, { ...s, at: Date.now() })).catch(() => { });
    $('name').textContent = paper.title; document.title = 'Newspaper reader';
    $('page').replaceChildren(...Array.from({ length: d.numPages }, (_, i) => new Option('Page ' + (i + 1) + ' of ' + d.numPages, i + 1)));
    $('start').hidden = true; $('open').hidden = false; $('open').textContent = 'Open another'; document.body.classList.add('doc'); for (const i of ['nav', 'zoom', 'tools', 'listBtn', 'stripBtn']) $(i).hidden = false;
    if (innerWidth <= 900 || ON_PHONE) panel(null); else if (!open || open === 'more-p') panel('list'); tip('');
    setView(view, true); NR.tell('open', paper);
    const first = go(at?.n || Math.min(st.page || 1, d.numPages)); explore(me); await first; return me === job;
  }
  let left = new Set(), photos = 0, snaps = false, looked = false, began = 0, exploring = 0;      // left: pages still being read from their picture
  // look through the paper in the background: every page, or only the ones near the open page
  async function explore(me = job) {
    if (!doc) return; const run = ++exploring, N = doc.numPages, all = [], live = () => me === job && run === exploring; let later = []; looked = false;
    const near = reach() === 'all' ? Array.from({ length: N }, (_, i) => i + 1) : reach() === 'near' ? [cur, cur + 1, cur + 2, cur - 1, cur - 2].filter(n => n > 0 && n <= N) : [cur];
    for (const n of near) {
      while (held && live()) await pause(250); if (!live()) return; if (pages[n - 1]) continue;
      progress(n, N); const { scan } = await peek(n, me); if (!live()) return;
      // a paper made of page photos is read in the background; the odd full-page ad in a normal paper only when it's opened
      if ((scan || fix.photo[n]) && !known(n)) later.push(n); else all.push(find(n, me));
      if (!snaps && later.length > 2 && later.length > n * .5) { snaps = true; began = Date.now(); }
      if (snaps || reach() !== 'all') { snaps = snaps || later.length > 0; const next = later.splice(0).filter(q => reach() === 'all' || Math.abs(q - cur) <= 2); photos = Math.max(photos, left.size + next.length); if (!began) began = Date.now(); for (const q of next) all.push(find(q, me)); }
      do await pause(still ? 60 : 15); while (still && live());      // not while a finger moves the page
    }
    looked = true; progress(); await Promise.all(all); if (!live()) return;
    allDone = reach() === 'all'; join(); progress(); NR.tell('done');
  }
  let before = 0; const eta = () => { const done = photos - left.size - before, t = done > 1 && looked && !held ? (Date.now() - began) / done * left.size / 60000 : 0; return t ? ', about ' + Math.max(1, Math.round(t)) + ' min left' : ''; };
  let step1 = '';
  function progress(n, of) {
    if (n) step1 = 'Finding stories: page ' + n + ' of ' + of; else if (looked) step1 = '';
    const near = reach() === 'near', wait = near ? [...left].filter(q => Math.abs(q - cur) <= 2).length : left.size, busy = wait && snaps, text = busy && near ? 'This paper is saved as page photos. The pages next to yours are being read, ' + many(wait, 'page') + ' left.' : busy ? 'This paper is saved as page photos. Words read on ' + (photos - left.size) + ' of ' + photos + ' pages' + eta() + '. You can start with any page that’s ready.' : step1;
    $('prog').textContent = held && (busy || step1) ? 'Background reading is paused' + (busy ? ', with ' + many(wait, 'page') + ' left' : '') + '. The page you open is still read.' : text;
    $('hold').hidden = !(busy || step1); $('hold').textContent = held ? 'Carry on reading' : 'Pause reading';
    if (left.has(cur)) { const p = Math.round(photo.part[cur] || 0); $('lh').textContent = 'Reading this page… ' + (p ? p + '%' : ''); if (!again) tip('This page is a photo, so its words are being read first. This usually takes under a minute.', 0); }
  }
  function hold(on) { held = on; if (on) photo.rest(); else { began = Date.now(); before = photos - left.size; photo.next(); } progress(); NR.tell('hold', on); }
  $('hold').onclick = () => hold(!held);

  const looks = {}, finding = {};
  const peek = (n, me) => looks[me + ':' + n] = looks[me + ':' + n] || (async () => {
    const pg = await doc.getPage(n), P = await Core.read(pg, OPS); if (n !== cur) pg.cleanup();
    return { P, scan: Core.photo(P) };
  })();
  const lang = () => fix?.lang || 'eng', known = n => read[n] && (read[n].lang || 'eng') === lang() ? read[n] : null;
  async function find(n, me = job, now = false) {                       // read one page and split it into stories
    if (pages[n - 1]) return pages[n - 1];
    const k = me + ':' + n; if (finding[k]) { if (now) photo.hurry(n); return finding[k]; }
    return finding[k] = (async () => {
      let R;
      try {
        let { P, scan } = await peek(n, me); if (me !== job) return; scan = scan || !!fix.photo[n];
        if (scan) {
          if (!known(n)) { left.add(n); photos = Math.max(photos, left.size); progress(); P = await photo.read(doc, n, () => { if (me === job) progress(); }, { lang: lang(), clean: !!fix.clean[n], now }); if (me !== job) return; read[n] = P; remember(); } else P = known(n);
          left.delete(n); if (n === cur) tip(''); progress();
        }
        R = sort(n, P, scan);
      } catch (e) {
        console.error(e); if (me !== job) return; left.delete(n); progress(); R = { n, failed: /^language/.test(e.message) ? 'lang' : 'yes', list: [], words: {}, text: false, folio: null, P: null };
      }
      if (me !== job) return R;
      delete finding[k]; keepPage(n, R); return R;
    })();
  }
  function sort(n, P, scan) {
    const R = Core.stories(P); R.P = { W: P.W, H: P.H, items: P.items, hr: P.hr, vr: P.vr, pics: P.pics, panels: P.panels, glyphs: P.glyphs, scan, low: P.low, skew: P.skew, clean: P.clean, clear: P.clear }; R.text = P.items.some(i => i.s.trim()); R.n = n; return R;
  }
  function keepPage(n, R) {
    R.n = n; for (const s of R.list) s.page = n; for (const w in R.words) words[w] = (words[w] || 0) + R.words[w];
    Core.correct(R, { made: fix.made[n], gone: fix.gone[n] }); pages[n - 1] = R;
    if (!paper.date && n < 4 && R.P) { const d = Core.dated(R.P.items.filter(i => i.y1 < R.P.H * .25).map(i => i.s).join(' ')); if (d) { paper.date = d; DB.get('shelf', key).then(s => s && DB.put('shelf', key, { ...s, date: d })).catch(() => { }); } }
    NR.tell('found', n); joinSoon();
  }
  let joinT; const joinSoon = () => { clearTimeout(joinT); joinT = setTimeout(join, allDone ? 0 : 150); };
  function join() {                                    // put the two halves of continued stories together
    clearTimeout(joinT); if (!doc) return; const was = showing?.s && $('dlg').open ? chain(showing.s).length : 0; Core.relink(pages, fix);
    if (was && (chain(showing.s).length !== was || waiting)) show(showing.s, true);
  }
  const chain = s => { while (s.prev) s = s.prev; const o = []; for (; s; s = s.next) o.push(s); return o; };

  /* ---------- read a page again: cleaned up, in another language, or as a photo ---------- */
  let again = 0;
  async function reread(n, o = {}) {
    if (again) return 'busy'; const me = job, old = pages[n - 1], wasClean = !!fix.clean[n]; again = n; const s0 = () => { const p = Math.round(photo.part[n] || 0); tip((o.clean ? 'Cleaning up page ' : 'Reading page ') + n + ' again' + (p ? '… ' + p + '%' : '…'), 0); }; s0();
    try {
      const P = await photo.read(doc, n, () => { if (me === job) s0(); }, { lang: lang(), clean: o.clean ?? wasClean, now: true }); if (me !== job) return;
      if (o.clean && !o.force && old?.P?.scan && P.clear < (old.P.clear ?? score(old.P)) * 1.004) return 'kept';      // the first reading was as good or better
      fix.photo[n] = true; if (o.clean) fix.clean[n] = true; saveFix(); read[n] = P; remember(); const R = sort(n, P, true);
      for (const w in old?.words || {}) words[w] -= old.words[w]; keepPage(n, R); if (n === cur) { await draw(); if (cur === n) mark(R); } return 'done';
    } catch (e) { console.error(e); return 'failed'; }
    finally { again = 0; if (me === job) tip(''); }
  }
  const score = P => P.items.reduce((n, i) => n + i.s.replace(/\s/g, '').length, 0) - (P.low || []).reduce((n, w) => n + w.s.length, 0);
  function forget() {                                  // another language was chosen: the photo pages must be read again
    for (let n = 1; n <= doc.numPages; n++) if (pages[n - 1]?.P?.scan || pages[n - 1]?.failed || left.has(n)) { pages[n - 1] = undefined; delete finding[job + ':' + n]; }
    job++; photo.clear(); left = new Set(); photos = before = 0; began = Date.now(); words = {}; pages = []; allDone = false; for (const k in finding) delete finding[k]; go(cur); explore();
  }

  /* ---------- show a page ---------- */
  let hinted = 0;
  async function go(n, top = true) {
    if (n !== cur) { dir = n > cur ? 1 : -1; if (zoom > 1.02 && ON_PHONE) { zoom = 1; $('desk').classList.remove('zoomed'); } } cur = n; if (!$('tip').hidden && !again) tip(''); $('page').value = n; $('prev').disabled = n < 2; $('next').disabled = n >= doc.numPages; save(); hotAt = -1;
    $('ov').replaceChildren(); $('ol').replaceChildren(); $('flowArt').replaceChildren(); $('flowName').textContent = 'Page ' + n; if (top) { $('desk').scrollTo(0, 0); $('flowScroll').scrollTo(0, 0); }
    NR.tell('turn', n); photo.front(); if (reach() !== 'all' && !pages[n - 1]) explore();
    const me = job; $('lh').textContent = 'Finding stories…'; const wait = find(n, me); NR.drawn = view === 'page' ? draw() : Promise.resolve(near()); await NR.drawn; progress(); const R = await wait; if (me !== job || cur !== n || !R) return R;
    if (allDone) join(); mark(R); NR.tell('page', n); if (view === 'page' && R.list.length && hinted !== me) { hinted = me; tip('Tap any story to read it as text.', 6000); } return R;
  }
  // a page that was straightened is shown straight: x, y = middle of the page on the canvas
  const lean = (deg, x, y) => { if (!deg) return undefined; const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, -s, s, c, x - x * c - y * s, y + x * s - y * c]; };
  /* Pictures of pages. The open page and its neighbours are kept ready, so turning a page shows it at once, and so is a large
     picture of the open page to cut stories from. Drawing takes time on a phone: one thing is drawn at a time, the most wanted first,
     and nothing while a finger is moving the page. */
  const pics = new Map(), sizes = {}, line = [], gates = [], loaded = new Set(); let drawing = null, big = null, still = false, dir = 1, shown = 0;
  function want(pri, key, start) {                    // start() gives { page, how } for pdf.js; the answer is the canvas, or null if it is no longer wanted
    const old = line.find(q => q.key === key); if (old) { old.pri = Math.min(old.pri, pri); return old.done; }
    const q = { pri, key, start }; q.done = new Promise(ok => { q.ok = ok; }); line.push(q); if (drawing && drawing.pri > pri) drawing.stop?.(); next(); return q.done;
  }
  const unwant = test => { for (const q of line.filter(test)) { line.splice(line.indexOf(q), 1); q.gone = true; if (q === drawing) q.stop?.(); q.ok(null); } };
  async function next() {
    if (drawing || !line.length) return; const q = drawing = line.sort((a, b) => a.pri - b.pri)[0]; let t = null, off = false, c = null; q.stop = () => { off = true; t?.cancel(); };
    try { const s = await q.start(); if (s && !off) { t = s.page.render(s.how); t.onContinue = go => still ? gates.push(go) : go(); await t.promise; c = s.how.canvasContext.canvas; if (s.free) s.page.cleanup(); } } catch (e) { if (e.name !== 'RenderingCancelledException') { console.error(e); off = false; } }
    drawing = null; if (!q.gone && !(off && !c)) { line.splice(line.indexOf(q), 1); q.ok(c); } next();      // stopped for something more urgent: it stays in the line
  }
  NR.still = on => { still = on; if (!on) for (const go of gates.splice(0)) go(); };
  const sizeOf = async n => { if (sizes[n]) return sizes[n]; const me = job, v = (await doc.getPage(n)).getViewport({ scale: 1 }); if (me === job) sizes[n] = { w: v.width, h: v.height }; return { w: v.width, h: v.height }; };
  const fit = (z, by) => { const w = Math.max(280, Math.min($('desk').clientWidth - (innerWidth > 900 ? 32 : 16), 1500)) * by; return { w, h: w * z.h / z.w, px: Math.round(Math.min(Math.min(devicePixelRatio || 1, 2.5) * w, Math.sqrt(1.6e7 * z.w / z.h))) }; };
  const whole = async (n, px, free) => { const me = job, pg = await doc.getPage(n); if (me !== job) return null; if (!free) loaded.add(n); const vp = pg.getViewport({ scale: px / pg.getViewport({ scale: 1 }).width }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; return { page: pg, free, how: { canvasContext: c.getContext('2d', { alpha: false }), viewport: vp, transform: lean(known(n)?.skew, vp.width / 2, vp.height / 2) } }; };
  const skewOf = n => known(n)?.skew || 0, picOf = n => { const p = pics.get(n); return p && p.skew === skewOf(n) ? p : null; };
  const showPic = c => { const o = $('cv'); if (o === c) return; o.removeAttribute('id'); c.id = 'cv'; o.replaceWith(c); };
  function wipe() { unwant(() => true); for (const p of pics.values()) p.c.width = 0; pics.clear(); if (big) big.c.width = 0; big = null; shown = 0; loaded.clear(); for (const n in sizes) delete sizes[n]; }
  async function draw() {
    if (!doc) return; const n = cur, me = job, z = sizes[n] || await sizeOf(n); if (me !== job || n !== cur) return; const { w, h, px } = fit(z, zoom), S = $('sheet').style, have = picOf(n); S.width = w + 'px'; S.height = h + 'px'; unwant(q => q.key === 'page');
    if (shown !== n) { showPic(have ? have.c : document.createElement('canvas')); shown = n; } if (have && have.px >= px * .98) { showPic(have.c); return near(); }
    const skew = skewOf(n), c = await want(0, 'page', () => whole(n, px)); if (!c || me !== job || n !== cur || shown !== n) return; if (zoom <= 1.02) pics.set(n, { c, px, skew }); showPic(c); near();
  }
  // the pages beside this one, and then the large picture of this one
  function near() {
    if (!doc) return; const me = job, on = cur, L = [on + dir, on - dir, on + 2 * dir].filter(n => n > 0 && n <= doc.numPages);
    for (const [n, p] of pics) if (n !== on && !L.includes(n)) { pics.delete(n); if (p.c.id !== 'cv') p.c.width = 0; } if (big && big.n !== on) { big.c.width = 0; big = null; } unwant(q => /^(near|big)/.test(q.key) && q.key !== 'big' + on && !L.some(n => q.key === 'near' + n)); for (const n of loaded) if (n !== on) { loaded.delete(n); doc.getPage(n).then(p => p.cleanup()).catch(() => { }); }
    if (view === 'page') L.forEach((n, i) => { const p = picOf(n); if (p && (!sizes[n] || p.px >= fit(sizes[n], 1).px * .98)) return; const skew = skewOf(n); let px = 0; want(2 + i / 10, 'near' + n, async () => { const z = await sizeOf(n); return me === job ? whole(n, px = fit(z, 1).px, true) : null; }).then(c => { if (c && me === job && Math.abs(n - cur) < 3) pics.set(n, { c, px, skew }); }); });
    if (big?.n === on && big.skew === skewOf(on) || picOf(on)?.px > (ON_PHONE ? 2200 : 3000)) return; const skew = skewOf(on); let px = 0; clearTimeout(bigT); bigT = setTimeout(() => { if (me !== job || cur !== on) return; want(3, 'big' + on, async () => { const z = await sizeOf(on); px = Math.round(Math.sqrt((ON_PHONE ? 9e6 : 1.6e7) * z.w / z.h)); return me === job && cur === on ? whole(on, px) : null; }).then(c => { if (c && me === job && cur === on) big = { n: on, c, px, skew }; }); }, view === 'page' ? 400 : 0);
  }
  let bigT = 0;
  // the best picture there is of a page, now
  const best = n => [big?.n === n && big.skew === skewOf(n) ? big : null, picOf(n), shown === n && $('cv').width > 400 ? { c: $('cv') } : null].filter(Boolean).sort((a, b) => b.c.width - a.c.width)[0];
  const NS = 'http://www.w3.org/2000/svg', id = s => s.page + '|' + s.title.slice(0, 60), shapes = Core.shapes;
  const isRead = s => seen.has(id(s)), unread = () => store.get('nr:unread', false);
  // the marks on the page, and the stories as a list: also for the page that comes into view beside this one
  const boxes = R => R.list.map((s, i) => {
    const g = document.createElementNS(NS, 'g'); g.dataset.i = i; if (isRead(s)) g.classList.add('read');
    for (const [b, t] of shapes(s)) { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', b.x0 - 3); r.setAttribute('y', b.y0 - 2); r.setAttribute('width', b.x1 - b.x0 + 6); r.setAttribute('height', b.y1 - b.y0 + 4); r.setAttribute('rx', 2); if (t) r.classList.add('t'); g.append(r); }
    s.box = Core.boxOf(s); return g;
  });
  const board = (sv, R) => { sv.setAttribute('viewBox', `0 0 ${R.P?.W || 1} ${R.P?.H || 1}`); sv.setAttribute('preserveAspectRatio', 'none'); sv.replaceChildren(...boxes(R)); return sv; };
  const rows = R => { const top = Math.max(0, ...R.list.map(s => s.size)) * .62, only = unread(); return R.list.map((s, i) => {
    const li = document.createElement('li'), b = document.createElement('button'), m = document.createElement('span'), n = Core.full(s, words);
    if (s.size >= top) li.className = 'big'; b.textContent = Core.compose(s, words).title; m.textContent = mins(n.words) + (isRead(s) ? ' · read' : '') + (NR.isMarked?.(s) ? ' · bookmarked' : ''); b.append(m); li.hidden = only && isRead(s);
    b.onclick = () => { if (innerWidth <= 900) panel(null); show(s); }; b.onmouseenter = b.onfocus = () => hot(i); b.onmouseleave = b.onblur = () => hot(-1); li.append(b); return li;
  }); };
  const counted = R => { const n = R.list.length, u = R.list.filter(s => !isRead(s)).length; return n ? many(n, 'story', 'stories') + ' on this page' + (unread() && u < n ? ', ' + u + ' unread' : '') : 'No stories found on this page'; };
  function mark(R = pages[cur - 1]) {
    if (!R) return; board($('ov'), R); $('ol').replaceChildren(...rows(R)); $('lh').textContent = counted(R);
    if (!R.list.length) tip(R.failed === 'lang' ? 'This paper’s language isn’t on this ' + HERE + ' yet. Open ' + (ON_PHONE ? 'More' : 'Settings') + ', then “Get more languages”.' : R.failed ? 'This page’s words couldn’t be read. Close and open the reader, then try again.' : R.text ? 'No separate stories found here. Use “Select area” and drag over the part you want to read, or “Edit stories” to draw one.' : 'No words were found on this page.', 8000);
    if (view === 'flow') flow(R); NR.tell('marked', cur);
  }
  const mins = n => Math.max(1, Math.round(n / 220)) + ' min read';
  function hot(i) { hotAt = i; for (const g of $('ov').children) g.classList.toggle('hot', +g.dataset.i === i); [...$('ol').children].forEach((l, k) => l.firstChild.classList.toggle('hot', k === i)); [...$('flowArt').children].forEach((a, k) => a.classList.toggle('now', k === i)); }
  const at = e => { const r = $('sheet').getBoundingClientRect(), P = pages[cur - 1]?.P; return P ? { x: (e.clientX - r.left) / r.width * P.W, y: (e.clientY - r.top) / r.height * P.H } : null; };
  function hit(p) {
    const L = pages[cur - 1]?.list || [], on = (b, t) => p.x > b.x0 - t && p.x < b.x1 + t && p.y > b.y0 - t && p.y < b.y1 + t;
    let k = L.findIndex(s => shapes(s).some(([b]) => on(b, 4))); if (k >= 0) return k;
    let best = 1e12; L.forEach((s, i) => { if (s.box && on(s.box, 0)) { const a = (s.box.x1 - s.box.x0) * (s.box.y1 - s.box.y0); if (a < best) { best = a; k = i; } } }); return k;
  }

  /* ---------- Reader view: the whole page as one column of text. On the phone there is also 'list', the stories as a list ---------- */
  function setView(v, quiet) {
    view = v; store.set('nr:view', v); const f = v === 'flow', p = v === 'page'; if (!p && picking) pickMode(false);
    $('asPage').setAttribute('aria-pressed', p); $('asFlow').setAttribute('aria-pressed', f); $('desk').hidden = !p; $('flow').hidden = !f; $('zoom').hidden = !p; tip('');
    if (f) $('flow').insertBefore($('adj'), $('flowScroll')); $('adj').hidden = true; for (const b of ['adjBtn', 'adjBtn2']) { $(b).setAttribute('aria-expanded', false); $(b).setAttribute('aria-pressed', false); }
    dress(false); if (quiet) return; NR.tell('view', v); if (f) { const R = pages[cur - 1]; if (R) flow(R); $('flowScroll').focus({ preventScroll: true }); } else if (p) draw();
  }
  const headed = R => R.list.filter(s => !s.prev || s.prev.page !== R.n);
  const articles = R => { const L = headed(R); return R.list.length ? R.list.map((s, i) => {
    const a = el('article'), c = Core.full(s, words), h = el('h2'), b = btn(Core.compose(s, words).title, () => show(s)); b.title = 'Open this story on its own'; h.append(b); a.append(h); a.hidden = !L.includes(s) || unread() && isRead(s);
    a.append(...prose(c, s).slice(1)); a.onmouseenter = () => hot(i); return a;
  }) : [el('p', R.failed ? 'This page’s words couldn’t be read.' : 'No separate stories were found on this page. Choose Page to see it as printed.', 'meta')]; };
  function flow(R) {
    const top = $('flowScroll').scrollTop, L = headed(R); $('flowArt').replaceChildren(...articles(R));
    $('flowName').textContent = 'Page ' + R.n + (R.list.length ? ' · ' + many(L.length, 'story', 'stories') : ''); $('flowScroll').scrollTop = top; NR.tell('flowed');
  }
  $('asPage').onclick = () => setView('page'); $('asFlow').onclick = () => setView('flow');

  /* ---------- clicking and dragging on the page ---------- */
  let from = null, dragged = 0;
  const lasso = e => { const r = $('sheet').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, d = $('drag').style; d.left = Math.min(x, from.px) + 'px'; d.top = Math.min(y, from.py) + 'px'; d.width = Math.abs(x - from.px) + 'px'; d.height = Math.abs(y - from.py) + 'px'; $('drag').hidden = false; };
  $('ov').onpointermove = e => { const p = at(e); if (!p) return; if (from) return lasso(e); if (!picking && e.pointerType === 'mouse') { const k = hit(p); if (k !== hotAt) hot(k); } };
  $('ov').onpointerleave = () => { if (!picking) hot(-1); };
  $('ov').onpointerdown = e => { if (!picking) return; const p = at(e); if (!p) return; const r = $('sheet').getBoundingClientRect(); from = { ...p, px: e.clientX - r.left, py: e.clientY - r.top }; $('ov').setPointerCapture(e.pointerId); e.preventDefault(); };
  $('ov').onpointercancel = () => { from = null; $('drag').hidden = true; };
  $('ov').onpointerup = e => {
    if (!from) return; const p = at(e), a = from; from = null; dragged = Date.now(); $('drag').hidden = true;
    const r = { x0: Math.min(a.x, p.x), y0: Math.min(a.y, p.y), x1: Math.max(a.x, p.x), y1: Math.max(a.y, p.y) }; if (r.x1 - r.x0 < 12 || r.y1 - r.y0 < 8) return;
    const got = Core.region(pages[cur - 1].P, r, words), c = got || { title: 'Selected area', deck: '', by: '', paras: [{ t: 'There are no words in this area. Choose Photo to see it.' }], notes: [], pages: [], words: 0 };
    pickMode(false); waiting = false; showing = { c, n: cur, r }; paintStory(c); openDlg(); NR.tell('story', showing);
  };
  $('ov').onclick = e => {
    if (picking || Date.now() - dragged < 400) return; const p = at(e); if (!p) return; const k = hit(p), s = pages[cur - 1].list[k];
    if (NR.tapped?.(s)) return;      // edit.js is waiting for a story to link
    if (s) show(s); else tip('No story there. Tap a headline or a column of text.', 3000);
  };
  function pickMode(on) { if (on && view !== 'page') setView('page'); if (on) NR.tell('closing'); picking = on; $('pick').setAttribute('aria-pressed', on); $('sheet').classList.toggle('pick', on); hot(-1); tip(on ? 'Drag over any part of the page. It opens as text or as a photo.' : '', on ? 0 : 1); }

  /* ---------- the side panels ---------- */
  let open = null;
  function panel(p) {
    const wide = innerWidth > 900, was = !!open; open = p; $('side').hidden = !p; for (const s of $('side').querySelectorAll('.panel')) s.hidden = s.id !== p;
    for (const b of $('rail').children) b.setAttribute('aria-pressed', b.dataset.p === p); if (p) NR.tell('panel', p); if (doc && wide && was !== !!p && view === 'page') draw();
  }
  for (const b of $('rail').children) b.onclick = () => { if (!again) tip(''); panel(open === b.dataset.p ? null : b.dataset.p); };
  $('sideClose').onclick = () => panel(null);
  for (const u of ['unreadA', 'unreadB']) { const i = $(u).firstElementChild; i.checked = unread(); i.onchange = () => { store.set('nr:unread', i.checked); for (const q of ['unreadA', 'unreadB']) $(q).firstElementChild.checked = i.checked; mark(); NR.tell('unread'); }; }

  /* ---------- the reading popup ---------- */
  let waiting = false;
  function show(s, repaint) {
    waiting = !s.next && chain(s).at(-1).turn && !allDone ? chain(s).at(-1).turn : 0; showing = { s }; const c = Core.full(s, words); c.wait = waiting; paintStory(c, repaint); if (!repaint) openDlg(); else if (mode === 'photo' && shotOf !== shotKey()) photoView();
    let fresh = false; for (const q of chain(s)) if (!isRead(q)) { seen.add(id(q)); fresh = true; } save();
    if (fresh) { [...$('ov').children].forEach(g => { if (isRead(pages[cur - 1].list[g.dataset.i])) g.classList.add('read'); }); [...$('ol').children].forEach((l, i) => { const q = pages[cur - 1].list[i], m = l.querySelector('span'); if (q && isRead(q) && !/· read/.test(m.textContent)) m.textContent = m.textContent.replace(/( min read)/, '$1 · read'); }); NR.tell('seen', cur); }
    NR.tell(repaint ? 'parts' : 'story', showing);
  }
  // the words of a story as page elements: title first
  function prose(c, s) {
    const h = el('h2', c.title), out = [h], src = c.paper; if (c.deck) out.push(el('p', c.deck, 'deck'));
    const pg = [...new Set(c.pages)], meta = [c.by, src ? src.title + (src.date ? ', ' + longDate(src.date) : '') : '', pg.length > 1 ? 'Pages ' + pg.join(' and ') + ', joined' : 'Page ' + (pg[0] || showing?.n || cur), c.words ? mins(c.words) : ''].filter(Boolean).join(' · ');
    out.push(el('p', meta, 'meta'));
    if (isScan(c)) out.push(el('p', 'Read from a page photo, so a letter or figure may be wrong. Check important numbers on the page.', 'photo'));
    if (c.rows) { const d = el('div', null, 'rows'), t = el('table'); for (const r of c.rows) { const tr = el('tr'); for (const x of r) tr.append(el('td', x)); t.append(tr); } d.append(t); out.push(d); }
    const low = s ? Core.unsure(s, c.paras, n => pages[n - 1]?.P) : [];
    c.paras.forEach((p, i) => {
      const n = el(p.h ? 'h3' : 'p'), L = low[i], ks = L && Object.keys(L); if (!ks?.length) n.textContent = p.t;
      else { let run = ''; p.t.split(' ').forEach((w, k) => { if (k) run += ' '; if (L[k]) { if (run) n.append(run); run = ''; const m = el('span', w, 'low'); m.title = 'The photo reader was only ' + L[k] + '% sure of this word'; n.append(m); } else run += w; }); if (run) n.append(run); }
      out.push(n);
    });
    if (c.notes?.length) { const d = el('details'); d.append(el('summary', 'Captions and boxes (' + c.notes.length + ')'), ...c.notes.map(n => el('p', n))); out.push(d); }
    return out;
  }
  function paintStory(c, keepScroll) {
    const y = $('read').scrollTop, out = prose(c, showing.s); out[0].id = 'dt';
    if (c.wait) {
      const p = el('p', 'This story continues on page ' + c.wait + '. ', 'meta'), n = pageOf(c.wait), R = pages[n - 1]; if (R || !n) p.append('If that part isn’t added here, choose “Link continuation”.'); else if (left.has(n) || !held && reach() === 'all') { p.append('Looking for the rest…'); find(n, job, true); } else p.append(btn('Read page ' + c.wait + ' now', e => { e.target.replaceWith('Reading it…'); readPrinted(c.wait).then(() => { join(); if (waiting && $('dlg').open) show(showing.s, true); }); }));
      out.splice(out.at(-1).tagName === 'DETAILS' ? -1 : out.length, 0, p);
    }
    $('art').replaceChildren(...out); $('read').scrollTop = keepScroll ? y : 0;
    const L = pages[cur - 1]?.list || [], i = showing.s ? L.indexOf(showing.s) : -1;
    $('foot').hidden = i < 0; $('pos').textContent = i < 0 ? '' : (i + 1) + ' of ' + L.length; $('ps').disabled = i < 1; $('ns').disabled = i >= L.length - 1; $('copy').textContent = 'Copy'; $('asPhoto').disabled = !showing.s && !showing.r; aiSay();
  }
  // the PDF page that carries a printed page number: known, or worked out from the nearest page that is known
  function pageOf(folio) {
    const L = pages.filter(R => R?.folio), hit = L.find(R => R.folio === folio); if (hit) return hit.n;
    const by = L.sort((a, b) => Math.abs(a.folio - folio) - Math.abs(b.folio - folio))[0], n = folio + (by ? by.n - by.folio : 0); return n > 0 && n <= (doc?.numPages || 0) ? n : 0;
  }
  async function readPrinted(folio) { const me = job; for (let i = 0; i < 4 && me === job; i++) { const n = pageOf(folio); if (!n || pages[n - 1]) return; await find(n, me, true); } }

  /* ---------- the same story as it was printed ---------- */
  let mode = 'text', shotOf = null, shotRun = 0, shots = [], scale = 1, sharpT = 0;
  const joinBoxes = bs => bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
  function frame(s) {                                // the story's place on its page, with its pictures
    const R = pages[s.page - 1], P = R.P, body = shapes(s).map(([b]) => b), others = R.list.filter(o => o !== s).flatMap(o => shapes(o).map(([b]) => b));
    if (s.made) { const f = joinBoxes([...body, s.made.clip]); return { x0: Math.max(0, f.x0 - 4), y0: Math.max(0, f.y0 - 4), x1: Math.min(P.W, f.x1 + 4), y1: Math.min(P.H, f.y1 + 4) }; }      // drawn by hand: exactly that box
    let f = joinBoxes(body); const S = s.S || 9, big = b => (b.x1 - b.x0) * (b.y1 - b.y0), on = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (let k = 0; k < 2; k++) for (const p of [...P.pics, ...P.panels]) {
      if (big(p) > P.W * P.H * .5 || (p.y0 < P.H * .068 && p.y1 < f.y0 + S * 2) || (p.x0 >= f.x0 && p.x1 <= f.x1 && p.y0 >= f.y0 && p.y1 <= f.y1)) continue;
      const near = Math.min(p.x1, f.x1) - Math.max(p.x0, f.x0) > (p.x1 - p.x0) * .7 && p.y0 - f.y1 < S * 2.5 && f.y0 - p.y1 < S * 2.5, g = joinBoxes([f, p]);
      if ((on(p, f) > big(p) * .3 || near) && !others.some(o => on(o, g) > on(o, f) + big(o) * .2)) f = g;
    }
    const m = S * .9; return { x0: Math.max(0, f.x0 - m), y0: Math.max(0, f.y0 - m), x1: Math.min(P.W, f.x1 + m), y1: Math.min(P.H, f.y1 + m) };
  }
  const parts = q => !q ? [] : q.s ? chain(q.s).map(s => ({ n: s.page, r: frame(s) })) : q.r ? [{ n: q.n, r: q.r }] : [];
  const shotKey = () => showing.s ? chain(showing.s).map(id).join() + JSON.stringify(showing.s.made || '') : showing.c;
  async function shoot(n, r) {                       // cut the area out of the page, sharp enough to enlarge
    const P = pages[n - 1].P, pg = await doc.getPage(n), v = pg.getViewport({ scale: 1 }), k = v.width / P.W, w = (r.x1 - r.x0) * k, h = (r.y1 - r.y0) * k;
    const z = Math.min(2600 / w, Math.sqrt(1.2e7 / (w * h)), 6), c = document.createElement('canvas'), ox = -r.x0 * k * z, oy = -r.y0 * k * z; c.width = Math.round(w * z); c.height = Math.round(h * z);
    await pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: pg.getViewport({ scale: z, offsetX: ox, offsetY: oy }), transform: lean(P.skew, v.width * z / 2 + ox, v.height * z / 2 + oy) }).promise;
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .92)); c.width = c.height = 0; return { url: URL.createObjectURL(b), b, w: w / k, h: h / k, n };
  }
  // It shows at once, cut from the picture of the page that is already there, and is then drawn again as sharp as the screen can show.
  const free = () => { clearTimeout(sharpT); unwant(q => /^cut/.test(q.key)); for (const q of shots) if (q.c) q.c.width = 0; shots = []; shotOf = null; };
  const oneTo = L => { const D = $('shot'), y = getComputedStyle(D), wide = Math.max(1, ...L.map(q => q.w)); return Math.min(D.clientWidth - parseFloat(y.paddingLeft) - parseFloat(y.paddingRight), ON_PHONE ? Math.max(260, wide * 2.5) : Math.max(360, wide * 1.7)) / wide; };
  const cutting = q => { q.f = el('figure'); q.d = el('div', null, 'cutout'); q.d.setAttribute('role', 'img'); q.d.setAttribute('aria-label', 'The story as printed on page ' + q.n); q.f.append(q.d); return q; };
  const putCut = (q, c) => { if (q.c && q.c !== c) q.c.width = 0; q.c = c; q.d.replaceChildren(c); };
  function fromPage(q) {                              // cut out of a picture we have
    const P = pages[q.n - 1]?.P, b = P && best(q.n); if (!b) return null; const k = b.c.width / P.W, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(q.w * k)); c.height = Math.max(1, Math.round(q.h * k)); c.getContext('2d', { alpha: false }).drawImage(b.c, q.r.x0 * k, q.r.y0 * k, q.w * k, q.h * k, 0, 0, c.width, c.height); return c;
  }
  async function fromPdf(q, px) {                     // or drawn from the PDF, px wide
    loaded.add(q.n); const P = pages[q.n - 1].P, pg = await doc.getPage(q.n), v = pg.getViewport({ scale: 1 }), k = v.width / P.W, z = px / (q.w * k), c = document.createElement('canvas'), ox = -q.r.x0 * k * z, oy = -q.r.y0 * k * z; c.width = Math.round(q.w * k * z); c.height = Math.round(q.h * k * z);
    return { page: pg, how: { canvasContext: c.getContext('2d', { alpha: false }), viewport: pg.getViewport({ scale: z, offsetX: ox, offsetY: oy }), transform: lean(P.skew, v.width * z / 2 + ox, v.height * z / 2 + oy) } };
  }
  const cuts = q => parts(q).map(p => ({ ...p, w: p.r.x1 - p.r.x0, h: p.r.y1 - p.r.y0, c: null }));
  function fitShots() {
    const one = oneTo(shots); for (const q of shots) { q.d.style.width = Math.round(q.w * one * scale) + 'px'; q.d.style.height = Math.round(q.h * one * scale) + 'px'; }
    $('size').textContent = Math.round(scale * 100) + '%'; $('less').disabled = scale <= .5; $('more').disabled = scale >= 5; sharpen(250);
  }
  function sharpen(ms) {
    clearTimeout(sharpT); sharpT = setTimeout(async () => {
      const run = shotRun, one = oneTo(shots); for (const q of shots) {
        const most = Math.min(3200, Math.sqrt(1.2e7 * q.w / q.h)), need = Math.min(most, q.w * one * scale * Math.min(devicePixelRatio || 1, 3)); if (q.c && q.c.width >= need * .92) continue;
        const near = fromPage(q); if (near && near.width >= need * .92) { putCut(q, near); continue; } const px = Math.min(most, Math.round(need * 1.25)), c = await want(1, 'cut' + q.n + ':' + Math.round(q.r.x0) + ',' + Math.round(q.r.y0) + ':' + Math.round(px), () => fromPdf(q, px)); if (run !== shotRun) return;
        if (c) putCut(q, c); else if (!q.c && near) putCut(q, near); else if (!q.c) q.d.replaceWith(el('p', 'This part of the page couldn’t be shown as a photo. The Text view still works.'));
      }
    }, ms);
  }
  const mount = L => L.map(q => { cutting(q); if (L.length > 1) q.f.prepend(el('figcaption', 'Page ' + q.n)); const c = fromPage(q); if (c) putCut(q, c); else q.d.append(el('p', 'Getting page ' + q.n + '…')); return q.f; });
  function photoView() {
    const k = shotKey(); if (shotOf === k) return fitShots(); shotRun++; free(); scale = 1; const L = cuts(showing);
    if (!L.length) return void $('shot').replaceChildren(el('p', 'This part of the page couldn’t be shown as a photo. The Text view still works.'));
    shots = L; shotOf = k; $('shot').replaceChildren(...mount(L)); $('shot').scrollTo(0, 0); fitShots(); sharpen(0);
  }
  // the same for the story that comes into view beside this one
  const photoOf = s => { const L = cuts({ s }), f = mount(L), one = oneTo(L); for (const q of L) { q.d.style.width = Math.round(q.w * one) + 'px'; q.d.style.height = Math.round(q.h * one) + 'px'; } return f; };
  // zoom the photo to z and keep the point that was at fx, fy under x, y
  function photoAt(z, fx, fy, x = fx, y = fy) {
    const D = $('shot'), f = shots.length && $('shot').querySelector('figure'); if (!f) return; const a = f.getBoundingClientRect(), u = (fx - a.left) / a.width, v = (fy - a.top) / a.height; scale = Math.max(.5, Math.min(6, z)); fitShots(); const b = f.getBoundingClientRect(); D.scrollLeft += b.left + u * b.width - x; D.scrollTop += b.top + v * b.height - y;
  }
  function setMode(m, write) {
    if (m === 'photo' && $('asPhoto').disabled) m = 'text';
    aiSay(); mode = m; if (write) store.set(showing && !showing.s ? 'nr:area' : 'nr:mode', m); const ph = m === 'photo';
    $('asText').setAttribute('aria-pressed', !ph); $('asPhoto').setAttribute('aria-pressed', ph); $('read').hidden = ph; $('shot').hidden = !ph; $('adjBtn').hidden = $('copy').hidden = ph; if (ph) adjust(false);
    $('less').setAttribute('aria-label', ph ? 'Smaller photo' : 'Smaller text'); $('more').setAttribute('aria-label', ph ? 'Bigger photo' : 'Bigger text');
    if (!showing) return; if (ph) photoView(); else dress(false); NR.tell('mode', m);
  }
  $('asText').onclick = () => setMode('text', true); $('asPhoto').onclick = () => setMode('photo', true);
  $('dlg').addEventListener('close', () => { shotRun++; free(); $('shot').replaceChildren(); waiting = false; NR.tell('closed'); if (view === 'flow') { $('flow').insertBefore($('adj'), $('flowScroll')); adjust(false); if (pages[cur - 1]) flow(pages[cur - 1]); } if (unread()) mark(); });
  { let p = null; const D = $('shot');                // drag the photo around with the mouse
    D.onpointerdown = e => { if (e.pointerType === 'mouse' && !e.button) { p = { x: e.clientX + D.scrollLeft, y: e.clientY + D.scrollTop }; D.classList.add('pan'); D.setPointerCapture(e.pointerId); } };
    D.onpointermove = e => { if (p) { D.scrollLeft = p.x - e.clientX; D.scrollTop = p.y - e.clientY; } }; D.onpointerup = D.onpointercancel = () => { p = null; D.classList.remove('pan'); }; }
  function openDlg() { if (!$('dlg').open) { $('dlg').insertBefore($('adj'), $('shot')); adjust(false); $('dlg').showModal(); } setMode(showing.s ? store.get('nr:mode', 'text') : showing.r ? store.get('nr:area', 'photo') : 'text'); $(mode === 'photo' ? 'shot' : 'read').focus({ preventScroll: true }); }
  // the story that step(d) would open; { page } if that page isn't read yet; null if there is none
  function beside(d) {
    const L = pages[cur - 1]?.list || [], i = L.indexOf(showing?.s); if (i < 0) return null; if (L[i + d]) return L[i + d];
    for (let p = cur + d; p > 0 && p <= doc.numPages; p += d) { const R = pages[p - 1]; if (!R) return { page: p }; if (R.list.length) return R.list[d > 0 ? 0 : R.list.length - 1]; } return null;
  }
  async function step(d) {                            // next or previous story, on to the next page at the end
    const L = pages[cur - 1]?.list || [], n = showing?.s ? L[L.indexOf(showing.s) + d] : null; if (n) return show(n);
    for (let p = cur + d; p > 0 && p <= doc.numPages; p += d) { const R = await go(p); if (cur !== p) return; if (R?.list.length) { if ($('dlg').open) show(R.list[d > 0 ? 0 : R.list.length - 1]); return; } }
  }

  /* ---------- text settings, for the popup and the Reader view ---------- */
  const base = { fs: ON_PHONE ? 18 : 20, lh: 1.6, w: '34em', ff: 'serif', fw: '400', bg: '', tint: true }; let T = { ...base, ...store.get('nr:text', {}) };
  const FF = { serif: '"Source Serif 4",Georgia,"Noto Serif",serif', sans: '"Atkinson Hyperlegible",Verdana,"Noto Sans",sans-serif', system: 'system-ui,Arial,sans-serif' };
  const dark = NR.dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; };
  function dress(write) {
    const bg = T.bg || (dark() ? 'night' : 'white');
    for (const n of ['read', 'flowScroll']) { const a = $(n).style; a.setProperty('--fs', T.fs + 'px'); a.setProperty('--lh', T.lh); a.setProperty('--w', T.w); a.setProperty('--fw', T.fw); a.setProperty('--ff', FF[T.ff]); $(n).classList.toggle('plainlow', !T.tint); }
    $('dlg').dataset.bg = $('flow').dataset.bg = bg; if (write) store.set('nr:text', T);
    $('less2').disabled = T.fs <= 14; $('more2').disabled = T.fs >= 44; $('fs').value = T.fs; $('lh2').value = T.lh; $('tint').firstElementChild.checked = T.tint;
    for (const r of document.querySelectorAll('#adj .row')) for (const b of r.children) b.setAttribute('aria-pressed', b.dataset.v === (r.dataset.k === 'bg' ? bg : T[r.dataset.k]));
    if (mode === 'photo' && $('dlg').open) return; $('size').textContent = T.fs; $('less').disabled = T.fs <= 14; $('more').disabled = T.fs >= 44;
  }
  const bigger = d => { T.fs = Math.max(14, Math.min(44, T.fs + d)); dress(true); };
  const size = d => { if (mode === 'photo') { scale = Math.max(.5, Math.min(5, scale * (d > 0 ? 1.25 : .8))); const D = $('shot'), a = (D.scrollLeft + D.clientWidth / 2) / D.scrollWidth, b = (D.scrollTop + D.clientHeight / 2) / D.scrollHeight; fitShots(); D.scrollLeft = a * D.scrollWidth - D.clientWidth / 2; D.scrollTop = b * D.scrollHeight - D.clientHeight / 2; return; } bigger(d); };
  $('less').onclick = () => size(-2); $('more').onclick = () => size(2); $('less2').onclick = () => bigger(-2); $('more2').onclick = () => bigger(2);
  $('fs').oninput = e => { T.fs = +e.target.value; dress(true); }; $('lh2').oninput = e => { T.lh = +e.target.value; dress(true); }; $('tint').firstElementChild.onchange = e => { T.tint = e.target.checked; dress(true); };
  for (const r of document.querySelectorAll('#adj .row')) r.onclick = e => { const b = e.target.closest('button'); if (b) { T[r.dataset.k] = b.dataset.v; dress(true); } };
  $('reset').onclick = () => { T = { ...base }; dress(true); };
  function adjust(on) { $('adj').hidden = !on; for (const b of ['adjBtn', 'adjBtn2']) { $(b).setAttribute('aria-expanded', on); $(b).setAttribute('aria-pressed', on); } }
  $('adjBtn').onclick = $('adjBtn2').onclick = () => adjust($('adj').hidden);

  /* ---------- where a story comes from: added to everything that is copied, clipped or exported ---------- */
  const isScan = c => c.paper ? !!c.paper.scan : (c.pages?.length ? c.pages : [showing?.n || cur]).some(n => pages[n - 1]?.P?.scan);
  function cite(c, n = showing?.n || cur) {
    const p = c.paper || paper, pg = [...new Set(c.pages?.length ? c.pages : [c.paper?.n || n])], scan = c.paper ? [!!c.paper.scan] : pg.map(k => !!pages[k - 1]?.P?.scan);
    const tag = scan.every(Boolean) ? 'page photo (OCR)' : scan.some(Boolean) ? 'PDF text and page photo (OCR)' : 'PDF text';
    const printed = c.paper ? [] : pg.map(k => pages[k - 1]?.folio), other = printed.length && printed.every(Boolean) && printed.some((f, i) => f !== pg[i]) ? ' (printed page ' + printed.join(' and ') + ')' : '';      // the PDF's page 5 can be the paper's page 3
    return 'Source: ' + [p.file, p.date ? longDate(p.date) : 'date not known', (pg.length > 1 ? 'pages ' : 'page ') + pg.join(' and ') + other, 'read from ' + tag].join(', ');
  }
  const story = () => !showing ? null : showing.s ? Core.full(showing.s, words) : showing.c;
  const storyText = c => [c.title === 'Selected area' ? '' : c.title, c.deck, c.by, ...(c.rows ? c.rows.map(r => r.join(' | ')) : c.words || c.pages?.length ? c.paras.map(p => p.t) : [])].filter(Boolean).join('\n\n');
  $('copy').onclick = async () => { const c = story(); $('copy').textContent = await putText(storyText(c) + '\n\n' + cite(c)) ? 'Copied' : 'Copy blocked'; };

  /* ---------- copy for an AI tool: the request plus the story, as text or as a picture ---------- */
  let aiT = 0;
  function aiSay(t, ms = 5000) { clearTimeout(aiT); $('ai').textContent = t || (NR.request?.().first === false || NR.narrow?.() ? 'Copy for AI' : 'Copy for AI Summary'); if (t && ms) aiT = setTimeout(aiSay, ms); }
  NR.aiSay = aiSay;
  function aiText(ask = NR.request().text) {
    const c = story(), body = c.rows ? c.rows.map(r => r.join(' | ')) : showing.s || c.words ? c.paras.map(p => p.t) : [], out = [ask];
    if (isScan(c)) out.push('Note: the text was read from a photo of the page, so a letter or figure may be wrong. Check the figures against other sources.');
    if (body.length) out.push('--- STORY ---', [c.title === 'Selected area' ? '' : c.title, c.deck, c.by].filter(Boolean).join('\n'), body.join('\n\n'));
    if (c.notes?.length) out.push('Captions and boxes printed with the story:\n' + c.notes.join('\n').slice(0, 3000));
    out.push('--- END OF STORY ---\n' + cite(c)); return out.filter(Boolean).join('\n\n');
  }
  // the printed story as one picture, with text above and below it; lines: [text, bold]
  async function picture(q, above, below) {
    const cuts = []; for (const p of parts(q)) cuts.push(await shoot(p.n, p.r)); if (!cuts.length) throw Error('no photo');
    const ims = await Promise.all(cuts.map(c => createImageBitmap(c.b))), most = Math.max(...cuts.map(c => c.w)), W = Math.max(1000, Math.min(1700, Math.max(...ims.map(i => i.width)))), pad = 28;
    const k = Math.min((W - pad * 2) / most, 3.2, 7000 / cuts.reduce((n, c) => n + c.h, 0)), cv = document.createElement('canvas'), x = cv.getContext('2d'), fs = Math.round(W / 58), lh = Math.round(fs * 1.38), font = b => (b ? '700 ' : '400 ') + fs + 'px Arial, Helvetica, sans-serif';
    const wrap = L => { const out = []; for (const [t, b] of L) { x.font = font(b); let l = ''; for (const w of t.split(' ')) { if (l && x.measureText(l + ' ' + w).width > W - pad * 2) { out.push([l, b]); l = w; } else l = l ? l + ' ' + w : w; } out.push([l, b]); } return out; }, up = wrap(above), dn = wrap(below);
    const top = up.length ? pad + up.length * lh + 14 : 0; cv.width = W; cv.height = Math.round(top + cuts.reduce((n, c) => n + c.h * k + pad, 0) + pad + dn.length * lh + (dn.length ? pad : 0));
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#111'; x.textBaseline = 'top';
    up.forEach(([t, b], i) => { x.font = font(b); x.fillText(t, pad, pad + i * lh); }); if (up.length) x.fillRect(pad, top - 6, W - pad * 2, 3);
    let y = top + pad * .6; x.imageSmoothingQuality = 'high'; ims.forEach((im, i) => { const w = cuts[i].w * k, h = cuts[i].h * k; x.drawImage(im, (W - w) / 2, y, w, h); y += h + pad; im.close(); URL.revokeObjectURL(cuts[i].url); });
    dn.forEach(([t, b], i) => { x.font = font(b); x.fillText(t, pad, y + i * lh); });
    const b = await new Promise(ok => cv.toBlob(ok, 'image/png')); cv.width = cv.height = 0; if (!b) throw Error('no photo'); return b;
  }
  async function copyAI(say = aiSay) {
    if (!showing) return; const t = aiText();
    if (mode === 'photo' && $('dlg').open) {
      say('Preparing the photo…', 0); const c = story(), ask = NR.request().text.split('\n').filter(Boolean).map((l, i) => [l, !i]);
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture(showing, ask, [[cite(c), false]]), 'text/plain': new Blob([t], { type: 'text/plain' }) })]); return say('Photo copied. Now paste it in your AI tool', 7000); }
      catch (e) { console.warn('photo copy', e); return say(await putText(t) ? 'Copied as text. Photo copy isn’t allowed here' : 'Copy blocked by the browser', 7000); }
    }
    say(await putText(t) ? 'Copied. Now paste it in your AI tool' : 'Copy blocked by the browser', 7000);
  }
  $('ai').onclick = () => copyAI();
  $('close').onclick = () => $('dlg').close(); $('dlg').addEventListener('mousedown', e => { if (e.target === $('dlg')) $('dlg').close(); });
  $('ps').onclick = () => step(-1); $('ns').onclick = () => step(1);

  /* ---------- buttons, keys, files ---------- */
  const save = () => store.set(key, { page: cur, seen: [...seen].slice(-600) });
  const pickFile = async f => { if (f) return openFile(f.name, await f.arrayBuffer(), true); };
  $('open').onclick = $('open2').onclick = () => $('file').click(); $('file').onchange = e => { pickFile(e.target.files[0]); e.target.value = ''; };
  $('prev').onclick = () => go(cur - 1); $('next').onclick = () => go(cur + 1); $('page').onchange = e => go(+e.target.value);
  const zoomTo = async z => { const D = $('desk'), a = (D.scrollLeft + D.clientWidth / 2) / D.scrollWidth, b = (D.scrollTop + D.clientHeight / 2) / D.scrollHeight; zoom = Math.max(.5, Math.min(6, z)); const p = draw(); D.scrollLeft = a * D.scrollWidth - D.clientWidth / 2; D.scrollTop = b * D.scrollHeight - D.clientHeight / 2; await p; };
  // two fingers: zoom to z and keep the point of the page that was at fx, fy under x, y (all on the screen)
  async function zoomAt(z, fx, fy, x = fx, y = fy, later = 0) {
    const D = $('desk'), S = $('sheet'), r = S.getBoundingClientRect(), u = (fx - r.left) / r.width, v = (fy - r.top) / r.height, was = zoom; zoom = Math.max(ON_PHONE ? 1 : .5, Math.min(6, z)); const k = zoom / was, w = S.offsetWidth * k, h = S.offsetHeight * k;
    S.style.width = w + 'px'; S.style.height = h + 'px'; D.classList.toggle('zoomed', zoom > 1.02); const q = S.getBoundingClientRect(); D.scrollLeft += q.left + u * w - x; D.scrollTop += q.top + v * h - y; clearTimeout(zoomT); if (later) zoomT = setTimeout(draw, later); else await draw();
  }
  // Ctrl and the wheel, or two fingers on a touchpad: the page and the photo zoom at the pointer, text gets bigger or smaller
  let zoomT = 0, turned = 0;
  addEventListener('wheel', e => {
    if (!e.ctrlKey) return; e.preventDefault(); let at = e.target.closest?.('#desk,#shot,#read,#flowScroll'), x = e.clientX, y = e.clientY; const box = e.target.closest?.('dialog'), d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; if (!at && (!box || box === $('dlg'))) {        // beside it, such as over the buttons: what is open, at its middle
      at = $($('dlg').open ? mode === 'photo' ? 'shot' : 'read' : view === 'flow' ? 'flowScroll' : 'desk'); const q = at.getBoundingClientRect(); x = q.x + q.width / 2; y = q.y + q.height / 2;
    }
    if (!at || !d) return; const k = Math.exp(-Math.sign(d) * (Math.abs(d) < 50 ? Math.abs(d) * .01 : .16));
    if (at.id === 'desk') { if (doc) zoomAt(zoom * k, x, y, x, y, 160); } else if (at.id === 'shot') photoAt(scale * k, x, y); else { turned += -d; if (Math.abs(turned) >= 40) { bigger(Math.sign(turned)); turned = 0; } }
  }, { passive: false });
  addEventListener('keydown', e => {                   // Ctrl with +, - and 0, as in a browser
    if (!e.ctrlKey || e.altKey || !/^[-+=0]$/.test(e.key) || ON_PHONE) return; e.preventDefault(); const d = e.key === '0' ? 0 : e.key === '-' ? -1 : 1, pop = $('dlg').open; if (!doc && !pop) return;
    if (pop && mode === 'photo') { if (d) size(d * 2); else { scale = 1; fitShots(); } } else if (pop || view === 'flow') { if (d) bigger(d * 2); else { T.fs = base.fs; dress(true); } } else zoomTo(d ? zoom * (d > 0 ? 1.3 : 1 / 1.3) : 1);
  });
  $('in').onclick = () => zoomTo(zoom * 1.3); $('out').onclick = () => zoomTo(zoom / 1.3);
  $('pick').onclick = () => pickMode(!picking);
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); pickFile([...e.dataTransfer.files].find(f => /pdf$/i.test(f.type || f.name))); });
  // the Windows app hands over a PDF chosen with "Open with"
  if (self.APP_FILE) fetch('open-file').then(async r => { if (r.ok) openFile(decodeURIComponent(r.headers.get('x-name')), await r.arrayBuffer(), true); }).catch(e => console.error(e));

  const KEYS = NR.keys = [['J or K', 'Next or previous story'], ['← or →', 'Previous or next story in the popup, previous or next page outside it'], ['Enter', 'Open the marked story'], ['Space', 'Scroll down, Shift and Space to scroll up'], ['P', 'Photo or Text in the popup, Page or Reader outside it'], ['B', 'Bookmark the story'], ['C', 'Copy for AI'], ['L', 'Listen, or stop listening'], ['+ or −', 'Bigger or smaller text, or page'], ['Ctrl and the mouse wheel', 'Zoom the page or the photo at the pointer, or make the text bigger or smaller'], ['D', 'Dictionary panel, outside the popup'], ['/', 'Search your papers'], ['?', 'This list'], ['Esc', 'Close or cancel']];
  // the story the keys act on: the open one, or the marked one on the page
  const target = () => $('dlg').open ? showing?.s : pages[cur - 1]?.list[hotAt];
  async function move(d) {                             // J and K on the page: mark the next story without opening it
    const L = pages[cur - 1]?.list || [], ok = i => !(unread() && isRead(L[i])); let i = hotAt < 0 ? (d > 0 ? 0 : L.length - 1) : hotAt + d; while (L[i] && !ok(i)) i += d;
    if (!L[i]) { const p = cur + d; if (p < 1 || p > doc.numPages) return; const R = await go(p); if (cur !== p) return; if (R?.list.length) { hotAt = -1; move(d); } return; }
    hot(i); $('tip').hidden = true; $('ol').children[i]?.scrollIntoView({ block: 'nearest' });
    if (view === 'flow') $('flowArt').children[i]?.scrollIntoView({ block: 'start' }); else { const b = L[i].box || Core.boxOf(L[i]), D = $('desk'), k = $('sheet').clientHeight / pages[cur - 1].P.H, y = b.y0 * k + $('sheet').offsetTop; if (y < D.scrollTop + 20 || y > D.scrollTop + D.clientHeight - 160) D.scrollTo({ top: y - 60 }); }
  }
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /SELECT|INPUT|TEXTAREA/.test(e.target.tagName) || e.defaultPrevented) return;
    const other = [...document.querySelectorAll('dialog[open]')].some(d => d !== $('dlg')); if (other) return; const pop = $('dlg').open, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, onButton = e.target.closest?.('button,summary,a'), done = () => e.preventDefault();
    if (k === '?') { done(); return NR.showKeys?.(); } if (k === '/' && !pop) { done(); panel('find'); return $('q').focus(); }
    if (k === 'd' && !pop) { done(); return NR.dictionary?.(); }
    if (!doc && !pop) return;
    if (NR.keyed?.(k, e)) return done();                // edit.js: keys while stories are being edited
    if (k === 'j' || k === 'k') { done(); const d = k === 'j' ? 1 : -1; return pop ? showing?.s && step(d) : move(d); }
    if (k === 'p') { done(); return pop ? setMode(mode === 'photo' ? 'text' : 'photo', true) : setView(view === 'flow' ? 'page' : 'flow'); }
    if (k === 'b') { done(); const s = target(); return s ? NR.bookmark?.(s) : pop ? null : tip('Mark a story first: point at it, or press J.', 4000); }
    if (k === 'c') { done(); const s = target(); if (pop) return copyAI(); if (!s) return tip('Mark a story first: point at it, or press J.', 4000); const was = showing; showing = { s }; return copyAI((t, ms) => tip(t, ms || 5000)).finally(() => { if (!$('dlg').open) showing = was; }); }
    if (k === 'l' && pop) { done(); return $('hear').click(); }
    if (k === ' ' && !onButton) {
      const D = pop ? $(mode === 'photo' ? 'shot' : 'read') : $(view === 'flow' ? 'flowScroll' : 'desk'), d = e.shiftKey ? -1 : 1, y = D.scrollTop; done(); D.scrollBy({ top: d * D.clientHeight * .86 });
      if (!pop && D.scrollTop === y && d > 0 && y + D.clientHeight > D.scrollHeight - 4 && cur < doc.numPages) go(cur + 1); return;      // at the bottom: the next page
    }
    if (pop) { if (k === '+' || k === '=') size(2); else if (k === '-') size(-2); else if (showing?.s && k === 'ArrowRight') step(1); else if (showing?.s && k === 'ArrowLeft') step(-1); return; }
    if (k === 'Enter' && !onButton && target()) { done(); return show(target()); }
    if (k === '+' || k === '=') view === 'flow' ? bigger(2) : zoomTo(zoom * 1.3); else if (k === '-') view === 'flow' ? bigger(-2) : zoomTo(zoom / 1.3);
    else if (k === 'ArrowRight' && cur < doc.numPages) go(cur + 1); else if (k === 'ArrowLeft' && cur > 1) go(cur - 1); else if (k === 'Escape' && picking) pickMode(false);
  });
  let rs, lastW = innerWidth; addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rs); rs = setTimeout(() => { if (!doc) return; if (view === 'page') draw(); }, 200); });
  dress(false); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => dress(false)); new MutationObserver(() => dress(false)).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  /* ---------- the start page: papers opened before ---------- */
  async function openKept(k, at) { const f = await DB.get('papers', k).catch(() => null); if (!f) return false; return openFile(f.name, f.buf, false, at); }
  async function shelf() {
    const L = (await DB.all('shelf').catch(() => []) || []).filter(p => p.pdf).sort((a, b) => b.at - a.at); $('again').hidden = true; $('recent').hidden = !L.length;
    if (L.length) { $('recent').replaceChildren(el('h3', 'Papers you opened before'), ...L.slice(0, 6).map(p => { const b = btn(null, () => openKept(p.key)); b.append(el('span', p.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')), el('span', shortDate(p.date))); return b; })); return; }
    const f = await DB.get('f', 'last').catch(() => null); if (f && !doc) { $('again').hidden = false; $('again').textContent = 'Continue with ' + f.name; $('again').onclick = () => openFile(f.name, f.buf, true); }      // kept by version 1
  }

  Object.defineProperties(NR, Object.getOwnPropertyDescriptors({      // live values: NR.cur is always the open page
    go, show, find, openFile, openKept, tip, panel, setView, pickMode, reread, forget, explore, hold, saveFix, relink: join, mark, draw, at, story, storyText, cite, isScan, picture, aiText, copyAI, prose, chain, trim, KEEP, reach, hit, lean, frame, step, beside, zoomAt, photoAt, photoOf, picOf, rows, board, counted, articles, bigger, hot, chosenFile: f => pickFile(f),
    get doc() { return doc; }, get cur() { return cur; }, get pages() { return pages; }, get words() { return words; }, get paper() { return paper; }, get fix() { return fix; }, get showing() { return showing; }, get view() { return view; }, get mode() { return mode; }, get held() { return held; }, get busy() { return left.size > 0 || !!step1; }, get open() { return open; }, get zoom() { return zoom; }, get photoScale() { return scale; }, set photoScale(v) { scale = Math.max(.5, Math.min(6, v)); fitShots(); }, isRead, id,
    showMode: m => setMode(m), rest: () => photo.rest(), hurry: n => photo.hurry(n),
    // show a story that is only kept as text: a search result or clipping from another paper
    showText(c) { waiting = false; showing = { c }; paintStory(c); openDlg(); NR.tell('story', showing); },
    correct(n) { const R = pages[n - 1]; if (!R) return; Core.correct(R, { made: fix.made[n], gone: fix.gone[n] }); join(); if (n === cur) mark(R); NR.tell('found', n); },
  }));
  shelf();
}
