/* The side panels: pages, search across papers, saved things, followed columns, comparing editions, settings and storage. */
{
  const TAGS = ['Front', 'Editorial', 'Business', 'Sports', 'Classifieds', 'News', 'Other'];

  /* ---------- pages: small pictures with a section name ---------- */
  let thumbs = new Map(), shown = 'All', eye = null, drawing = false; const want = new Set();
  const first = () => { if (!NR.pages[0]) return 1; for (let i = 0; i < NR.pages.length; i++) if (NR.pages[i]?.list.length) return i + 1; return 1; };      // a wrap-around ad may come before the front page
  const tagOf = n => NR.fix.tag[n] || (NR.pages[n - 1] ? Core.section(NR.pages[n - 1], n < 6 && n === first()) : n === 1 ? 'Front' : '');
  const fresh = n => { const R = NR.pages[n - 1]; return R ? R.list.filter(s => !NR.isRead(s)).length : null; };
  function strip() {
    if (!NR.doc || NR.open !== 'strip') return; const N = NR.doc.numPages, tags = Array.from({ length: N }, (_, i) => tagOf(i + 1)), have = TAGS.filter(t => tags.includes(t)); if (shown !== 'All' && !have.includes(shown)) shown = 'All';
    $('tags').replaceChildren(...['All', ...have].map(t => { const b = btn(t, () => { shown = t; strip(); }); b.setAttribute('aria-pressed', t === shown); return b; }));
    const only = store.get('nr:unread', false); eye?.disconnect(); eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) want.add(+e.target.dataset.n); else want.delete(+e.target.dataset.n); paintThumbs(); }, { root: $('side'), rootMargin: '300px' });
    const cards = []; for (let n = 1; n <= N; n++) {
      const u = fresh(n), t = tags[n - 1]; if (shown !== 'All' && t !== shown || only && u === 0) continue; const b = btn(null, () => { if (innerWidth <= 900) NR.panel(null); NR.go(n); }), i = el('i'), s = NR.pages[n - 1]?.list.length; b.dataset.n = n; if (thumbs.get(n)) i.style.backgroundImage = 'url(' + thumbs.get(n) + ')';
      b.append(i, el('span', n + (t ? ' · ' + t : '')), el('small', u === null ? 'Not read yet' : !s ? 'No stories' : u ? u + ' unread' : 'All read')); b.setAttribute('aria-label', 'Page ' + n + ', ' + (t || '') + ', ' + b.lastChild.textContent); if (n === NR.cur) b.setAttribute('aria-current', true); cards.push(b);
    }
    $('thumbs').replaceChildren(...cards); if (!cards.length) $('thumbs').append(el('p', only ? 'You’ve read every story on these pages.' : 'No pages.')); for (const c of cards) eye.observe(c);
  }
  async function paintThumbs() {
    if (drawing) return; drawing = true; const d = NR.doc;
    try { for (;;) { const n = [...want].filter(q => !thumbs.has(q)).sort((a, b) => a - b)[0]; if (!n || NR.doc !== d || NR.open !== 'strip') break; thumbs.set(n, ''); const pg = await d.getPage(n), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 280 / v.width }), c = el('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp }).promise; const u = URL.createObjectURL(await new Promise(ok => c.toBlob(ok, 'image/jpeg', .8))); if (NR.doc !== d) { URL.revokeObjectURL(u); break; } thumbs.set(n, u); if (n !== NR.cur && NR.pages[n - 1]) pg.cleanup(); const i = document.querySelector('#thumbs [data-n="' + n + '"] i'); if (i) i.style.backgroundImage = 'url(' + u + ')'; await pause(20); } } catch (e) { console.warn('small picture', e); }
    drawing = false;
  }
  let stripT; const stripSoon = () => { clearTimeout(stripT); stripT = setTimeout(strip, 250); };
  NR.on('open', () => { for (const u of thumbs.values()) if (u) URL.revokeObjectURL(u); thumbs = new Map(); want.clear(); shown = 'All'; }); for (const w of ['found', 'seen', 'unread', 'page']) NR.on(w, stripSoon);

  /* ---------- the text of every paper, kept for search ---------- */
  let saveT; const keepText = () => { clearTimeout(saveT); saveT = setTimeout(writeIndex, 1500); };
  async function writeIndex() {
    clearTimeout(saveT); const p = NR.paper; if (!p) return; const items = [], part = NR.pages.filter(Boolean).length < NR.doc.numPages; for (const R of NR.pages) if (R) for (const s of R.list) { const c = Core.compose(s, NR.words); items.push({ n: R.n, t: c.title, d: c.deck, b: c.by, k: c.kicker || '', x: c.paras.map(q => q.t).join('\n'), o: !!R.P?.scan }); }
    if (!items.length) return; try { const old = await DB.get('index', p.key); if (old && part && old.items.length > items.length) return; await DB.put('index', p.key, { key: p.key, file: p.file, paper: p.title, date: p.date, family: p.family, at: Date.now(), items }); } catch (e) { console.warn('not indexed', e); }
  }
  NR.on('found', keepText); NR.on('done', writeIndex); NR.on('closing', () => { if (NR.pages.length) writeIndex(); });

  /* ---------- search ---------- */
  let searchT, searchRun = 0; $('q').oninput = () => { clearTimeout(searchT); searchT = setTimeout(search, 220); }; $('q').onkeydown = e => { if (e.key === 'Enter') { clearTimeout(searchT); search(); } }; $('scope').onchange = () => search();
  const terms = q => [...plain(q).matchAll(/"([^"]+)"|(\S+)/g)].map(m => (m[1] || m[2]).trim()).filter(Boolean);
  const shortWord = t => t.length < 5 && /^[a-z0-9]+$/.test(t);      // short words must match whole: "repo" isn't "report"
  const has = (text, t) => { if (!shortWord(t)) return text.indexOf(t); const m = text.match(new RegExp('(?<![\\p{L}\\p{N}])' + t + '(?![\\p{L}\\p{N}])', 'u')); return m ? m.index : -1; };
  async function search() {
    const run = ++searchRun, T = terms($('q').value), box = $('found'); if (!T.length || T.join('').length < 2) { box.replaceChildren(); $('hits').textContent = 'Every paper you open is kept as text on this ' + HERE + ', so older papers are searched too.'; return; }
    if (NR.paper) await writeIndex(); const mine = $('scope').value === 'this', got = []; let papers = 0;
    await DB.walk('index', v => { if (mine && v.key !== NR.paper?.key) return; papers++; for (const [i, it] of v.items.entries()) { const head = plain(it.t + ' ' + it.d + ' ' + it.k + ' ' + it.b), all = head + '\n' + plain(it.x); if (T.every(t => has(all, t) >= 0)) got.push({ v: { key: v.key, file: v.file, paper: v.paper, date: v.date }, it, top: T.every(t => has(head, t) >= 0), i }); } }).catch(() => { });
    if (run !== searchRun) return; got.sort((a, b) => (b.v.date || '').localeCompare(a.v.date || '') || a.v.key.localeCompare(b.v.key) || b.top - a.top || a.it.n - b.it.n);
    const from = new Set(got.map(g => g.v.key)).size; $('hits').textContent = got.length ? many(got.length, 'story', 'stories') + (mine ? ' in this paper' : ' in ' + many(from, 'paper')) + (got.length > 150 ? ', the first 150 are shown' : '') : 'Nothing found in ' + (mine ? 'this paper' : many(papers, 'paper')) + '. Try fewer words.';
    box.replaceChildren(...got.slice(0, 150).map(g => { const c = el('div', null, 'card'), b = btn(null, () => openHit(g)); b.className = 'open'; marked(b, g.it.t, T); c.append(b, marked(el('div', null, 'sub'), snippet(g.it, T), T), el('small', [g.v.paper.split(' ')[0], shortDate(g.v.date), 'page ' + g.it.n].filter(Boolean).join(' · '))); return c; }));
  }
  const snippet = (it, T) => { const x = it.x.replace(/\s+/g, ' '), p = plain(x), i = Math.max(0, ...T.map(t => has(p, t)).filter(k => k >= 0).slice(0, 1)), a = i < 60 ? 0 : x.lastIndexOf(' ', i - 50) + 1; return (a ? '…' : '') + x.slice(a, a + 170) + (x.length > a + 170 ? '…' : ''); };
  function marked(n, text, T) { const p = plain(text); if (p.length !== text.length) { n.textContent = text; return n; } const spots = []; for (const t of T) for (let i = 0; (i = p.indexOf(t, i)) >= 0; i += t.length) if (!shortWord(t) || !/[\p{L}\p{N}]/u.test((p[i - 1] || ' ') + (p[i + t.length] || ' '))) spots.push([i, i + t.length]); spots.sort((a, b) => a[0] - b[0]); let k = 0; for (const [a, b] of spots) { if (a < k) continue; n.append(text.slice(k, a), el('mark', text.slice(a, b))); k = b; } n.append(text.slice(k)); return n; }
  const openHit = g => openStory({ ...g.v, n: g.it.n, title: g.it.t }, g.it);
  // open a story from any paper: on its page if the PDF is here, else as the kept text
  async function openStory(w, it) {
    if (NR.paper?.key === w.key || await NR.openKept(w.key, { n: w.n })) {
      if (NR.cur !== w.n) await NR.go(w.n); const R = await NR.find(w.n), same = s => plain(Core.compose(s, NR.words).title) === plain(w.title), s = R?.list.find(same) || R?.list.find(q => plain(q.title).slice(0, 24) === plain(w.title).slice(0, 24)); if (innerWidth <= 900) NR.panel(null); if (s) return NR.show(s); if (R?.P && !it) return NR.tip('That story isn’t marked on this page any more, but this is its page.', 6000);
    }
    it = it || (await DB.get('index', w.key).catch(() => null))?.items.find(q => q.n === w.n && q.t === w.title); if (!it) return NR.tip('That paper’s PDF isn’t kept on this ' + HERE + ' any more. Open the PDF again to read it.', 7000);
    NR.showText({ title: it.t, deck: it.d, by: it.b, paras: it.x.split('\n').map(t => ({ t })), notes: [], pages: [it.n], words: it.x.split(/\s+/).length, paper: { file: w.file, title: w.paper, date: w.date, key: w.key, scan: it.o } });
  }

  /* ---------- columns to follow: found again in every new edition ---------- */
  let follows = []; const ready = DB.all('follow').then(f => { follows = f || []; }).catch(() => { });
  const bare = t => plain(t).replace(/^by\s+/, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(), family = f => f.family === '*' || f.family === NR.paper?.family;
  function locate(f) {                                // -> { n, s } a story, { n } a page with those words, or its usual page
    const w = bare(f.words), re = w && new RegExp('(?<![\\p{L}\\p{N}])' + w.replace(/ /g, '[^\\p{L}\\p{N}]+') + '(?![\\p{L}\\p{N}])', 'u'), in_ = t => t && re.test(bare(t)); let best = null, line = null; if (!w) return null;
    for (const R of NR.pages) if (R?.P) {
      for (const s of R.list) { const by = s.by.map(b => b.text).join(' '), sc = (in_(by) ? 4 : 0) + (in_(s.kicker) ? 4 : 0) + (in_(s.title) ? (bare(s.title).startsWith(w) ? 4 : 2) : 0) + (in_(s.deck) ? 1 : 0), near = Math.max(0, 1 - Math.abs(R.n - f.n) / 4); if (sc > 1 && (!best || sc + near > best.sc)) best = { sc: sc + near, n: R.n, s }; }
      for (const l of R.lines || []) if (l.s.length < 90 && in_(l.s)) { const near = Math.max(0, 1 - Math.abs(R.n - f.n) / 4), sc = l.size / 10 + near * 2 - l.s.length / 90; if (!line || sc > line.sc) line = { sc, n: R.n, y: l.y0 }; }
    }
    if (best) return best; if (line) { const s = NR.pages[line.n - 1].list.find(q => { const b = Core.boxOf(q); return line.y > b.y0 - 60 && line.y < b.y1 && q.head.y0 - line.y < 60 && q.head.y0 > line.y - 8; }); return { n: line.n, s, y: line.y }; } return { n: Math.min(f.n, NR.doc.numPages), usual: true };
  }
  async function jump(f) { const at = locate(f); if (!at) return; if (innerWidth <= 900) NR.panel(null); await NR.go(at.n); if (at.s) return NR.show(at.s); if (at.y && NR.view === 'page') $('desk').scrollTo({ top: at.y / NR.pages[at.n - 1].P.H * $('sheet').clientHeight - 60 }); NR.tip(at.usual ? '“' + f.name + '” wasn’t found by name today. This is its usual page.' : '“' + f.name + '” is on this page.', 6000); }
  const status = f => { const at = locate(f); return at?.s ? Core.compose(at.s, NR.words).title + ' · page ' + at.n : at?.usual ? 'Not found by name yet. Usual page: ' + at.n : 'Page ' + at?.n; };
  function mine() {
    const L = NR.paper ? follows.filter(family) : []; $('mine').hidden = !L.length; if (!L.length) return;
    $('mine').replaceChildren(el('h3', 'Your columns'), ...L.map(f => { const c = el('div', null, 'card'), b = btn(f.name, () => jump(f)); b.className = 'open'; c.append(b, el('small', status(f))); return c; }));
  }
  let mineT; const mineSoon = () => { clearTimeout(mineT); mineT = setTimeout(mine, 300); }; for (const w of ['open', 'found', 'done']) NR.on(w, () => ready.then(mineSoon));
  $('follow').onclick = () => {
    const s = NR.showing?.s; if (!s) return; const c = Core.compose(s, NR.words), by = c.by.replace(/^by\s+/i, '').split(/,|\s@|\s\S+@/)[0].trim(), old = follows.find(f => f.id === followed(s));
    const cap = t => /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase()), corner = (c.kicker || '').split('|').pop().trim(), guess = corner && corner.length < 40 ? corner : c.title === c.title.toUpperCase() && c.title.split(' ').length < 6 ? c.title : by && by.split(' ').length < 6 ? cap(by) : c.title, name = input(old?.name || cap(guess)), find = input(old?.words || guess), where = choice([[NR.paper.family, 'Only in this paper'], ['*', 'In any paper']], old?.family || NR.paper.family);
    const picks = el('div', null, 'chips'); for (const t of [...new Set([by, corner, c.title].filter(t => t && t.length < 90))]) picks.append(btn(t.length > 44 ? t.slice(0, 42) + '…' : t, () => { find.value = t; name.value = cap(t).slice(0, 50); }));
    const d = box(old ? 'Followed column' : 'Follow this column', el('p', 'In each new edition the app looks for these words and puts the column at the top of the Stories panel. Use a writer’s name, or a title that stays the same, such as a market report or a puzzle.'), field('Look for these words', find), picks, field('Call it', name), field('Look for it', where));
    d.buttons(...[old && btn('Stop following', async () => { follows = follows.filter(f => f !== old); await DB.del('follow', old.id); d.close(); mine(); label(); NR.tell('saved'); }), btn('Cancel', () => d.close()), btn('Save', async () => { if (!bare(find.value)) return find.focus(); const f = { id: old?.id || 'f' + Date.now().toString(36), name: name.value.trim() || find.value.trim(), words: find.value.trim(), family: where.value, n: s.page, at: Date.now() }; follows = [...follows.filter(q => q.id !== f.id), f]; await DB.put('follow', f.id, f); d.close(); mine(); label(); NR.tell('saved'); }, 'main')].filter(Boolean)); if (!ON_PHONE) find.focus();
  };
  const followed = s => follows.find(f => family(f) && locate(f)?.s === s)?.id, label = () => { const s = NR.showing?.s, on = s && followed(s); $('follow').hidden = !s; $('follow').textContent = on ? 'Following' : 'Follow column'; $('follow').setAttribute('aria-pressed', !!on); }; NR.on('story', label);

  /* ---------- saved: bookmarks, clippings, columns ---------- */
  let tab = 'marks', only = ''; for (const b of $('savedTabs').children) b.onclick = () => { tab = b.dataset.t; saved(); };
  async function saved() {
    if (NR.open !== 'saved') return; for (const b of $('savedTabs').children) b.setAttribute('aria-pressed', b.dataset.t === tab); const out = [], small = (...t) => el('small', t.filter(Boolean).join(' · ')), acts = (...b) => { const r = el('div', null, 'acts2'); for (const q of b) if (q) { q.classList.add('quiet'); r.append(q); } return r; };
    if (tab === 'marks') { const L = (await DB.all('marks') || []).sort((a, b) => b.at - a.at); if (!L.length) out.push(el('p', 'No bookmarks yet. Open a story and choose Bookmark' + (ON_PHONE ? '.' : ', or press B.'))); for (const m of L) { const c = el('div', null, 'card'), b = btn(m.title, () => openStory({ key: m.key, file: m.file, paper: m.paper, date: m.date, n: m.n, title: m.title })); b.className = 'open'; c.append(b, el('div', m.text.slice(0, 130) + (m.text.length > 130 ? '…' : ''), 'sub'), small(m.paper.split(' ')[0], shortDate(m.date), 'page ' + m.n), acts(btn('Remove', async () => { await DB.del('marks', m.id); await NR.loadMarks(); if (NR.doc) NR.mark(); saved(); }))); out.push(c); } }
    if (tab === 'lights') {      // one card for each story, newest first
      const by = new Map(); for (const l of [...NR.lights()].sort((a, b) => a.at - b.at)) { const k = l.key + l.sid; by.set(k, [...(by.get(k) || []), l]); } if (!by.size) out.push(el('p', 'No highlights yet. ' + (ON_PHONE ? 'Press and hold a word in a story, then choose a colour.' : 'Select text in a story, right-click it and choose a colour.')));
      for (const L of [...by.values()].sort((a, b) => b.at(-1).at - a.at(-1).at).map(L => L.sort((a, b) => a.o - b.o))) { const m = L[0], c = el('div', null, 'card'), b = btn(m.title, () => openStory({ key: m.key, file: m.file, paper: m.paper, date: m.date, n: m.n, title: m.title })); b.className = 'open'; c.append(b); for (const l of L) { const q = el('div', l.q.length > 260 ? l.q.slice(0, 258) + '…' : l.q, 'quote'); q.style.borderColor = l.c; c.append(q); }
        c.append(small(m.paper.split(' ')[0], shortDate(m.date), 'page ' + m.n), acts(btn('Copy', async e => { e.target.textContent = await putText(L.map(l => l.q.trim()).join('\n\n') + '\n\nSource: ' + [m.title, m.file, m.date ? longDate(m.date) : 'date not known', 'page ' + m.n].join(', ')) ? 'Copied' : 'Copy blocked'; }), btn('Remove', e => { if (e.target.dataset.sure) NR.dropLights(L.map(l => l.id)); else { e.target.dataset.sure = 1; e.target.textContent = 'Remove ' + many(L.length, 'highlight') + '?'; } }))); out.push(c); }
    }
    if (tab === 'clips') {
      const all = (await DB.all('clips') || []).sort((a, b) => b.at - a.at), tags = [...new Set(all.flatMap(c => c.tags))].sort(); if (only && !tags.includes(only)) only = ''; if (!all.length) out.push(el('p', 'No clippings yet. Open a story and choose Save clipping to keep it with your tags and notes.'));
      if (IN_APP) out.push(Object.assign(btn('Open the clippings folder', () => fetch('files/open', { method: 'POST' })), { className: 'wide' })); if (tags.length) { const r = el('div', null, 'chips'); for (const t of ['', ...tags]) { const b = btn(t ? '#' + t : 'All', () => { only = t; saved(); }); b.setAttribute('aria-pressed', t === only); r.append(b); } out.push(r); }
      for (const m of all.filter(c => !only || c.tags.includes(only))) { const c = el('div', null, 'card'), b = btn(m.title, () => NR.showClip(m)); b.className = 'open'; c.append(b); if (m.note) c.append(el('div', m.note.slice(0, 160), 'sub')); c.append(small(m.paper.split(' ')[0], shortDate(m.date), 'page ' + m.n, m.tags.map(t => '#' + t).join(' ')), acts(btn('Edit', () => NR.clipForm(m)), NR.paper?.key === m.key || m.key ? btn('Open the page', () => openStory({ key: m.key, file: m.src, paper: m.paper, date: m.date, n: m.n, title: m.title })) : null, btn('Remove', async e => { if (e.target.dataset.sure) { await DB.del('clips', m.id); saved(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Remove for good?'; } }))); out.push(c); }
    }
    if (tab === 'follow') { if (!follows.length) out.push(el('p', 'No columns yet. Open a column you read often and choose Follow column. Each new edition will show where it is.')); for (const f of follows) { const c = el('div', null, 'card'), ok = NR.paper && family(f), b = btn(f.name, () => ok ? jump(f) : NR.tip('Open a newer edition of that paper first.')); b.className = 'open'; c.append(b, small(ok ? status(f) : f.family === '*' ? 'In any paper' : 'Paper: ' + f.family), acts(btn('Stop following', async () => { follows = follows.filter(q => q !== f); await DB.del('follow', f.id); mine(); saved(); }))); out.push(c); } }
    $('savedList').replaceChildren(...out);
  }
  NR.on('saved', saved); NR.on('found', () => { if (tab === 'follow') saved(); });

  /* ---------- compare two editions ---------- */
  const STOP = new Set('about above after again against also among because been before being between both could does down during each even every from further have having here however into itself just like made make many more most much must near never next only other over said same says should since some such than that their them then there these they this those through under until very were what when where which while will with within without would year years india indian company companies government percent lakh crore million billion rupees according people business market country monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december'.split(' '));
  const bag = it => { const m = new Map(), add = (t, k) => { for (const w of plain(t).match(/[\p{L}\p{N}]{4,}/gu) || []) if (!STOP.has(w)) m.set(w, Math.min(4, (m.get(w) || 0) + k)); }; add(it.t, 2); add(it.d || '', 1); add(it.x.slice(0, 1500), .5); return m; };
  function pairs(A, B) {                               // stories about the same thing in both papers
    const a = A.filter(i => i.x.length > 250).map(i => ({ i, m: bag(i) })), b = B.filter(i => i.x.length > 250).map(i => ({ i, m: bag(i) })), df = new Map(); for (const q of [...a, ...b]) for (const w of q.m.keys()) df.set(w, (df.get(w) || 0) + 1); const N = a.length + b.length;
    for (const q of [...a, ...b]) { let n = 0; for (const [w, c] of q.m) { const v = c * Math.log(N / df.get(w)); q.m.set(w, v); n += v * v; } q.l = Math.sqrt(n) || 1; } const all = [], ads = new Set();
    for (const p of a) for (const q of b) { let s = 0, k = 0; for (const [w, v] of p.m) { const z = q.m.get(w); if (z) { s += v * z; k++; } } s /= p.l * q.l; if (s > .95) { ads.add(p.i); ads.add(q.i); } else if (s > .2 && k > 5 && bare(p.i.t) !== bare(q.i.t)) all.push([s, p.i, q.i]); }      // the same text twice is an advertisement, the same title a regular corner
    all.sort((x, y) => y[0] - x[0]); const out = [], ua = new Set(), ub = new Set(); for (const x of all) if (!ua.has(x[1]) && !ub.has(x[2]) && !ads.has(x[1]) && !ads.has(x[2])) { ua.add(x[1]); ub.add(x[2]); out.push(x); } return out;
  }
  async function compare() {
    await writeIndex(); const list = []; await DB.walk('index', v => { list.push({ key: v.key, paper: v.paper, date: v.date, family: v.family, file: v.file }); }); const me = NR.paper, rest = list.filter(v => v.key !== me.key).sort((a, b) => (b.family === me.family) - (a.family === me.family) || (b.date || '').localeCompare(a.date || ''));
    if (!rest.length) return box('Compare editions', el('p', 'Open another paper first. Every paper you open can be compared later, even after its PDF is gone.'));
    const pick = choice(rest.map(v => [v.key, v.paper])), out = el('div'), d = box('Compare editions', field('Compare ' + me.title + ' with', pick), out); d.style.width = 'min(860px,94vw)'; out.style.cssText = 'display:grid;gap:12px'; pick.onchange = run; run();
    async function run() {
      const other = await DB.get('index', pick.value), here = (await DB.get('index', me.key))?.items || [], P = pairs(here, other.items), w = { key: other.key, file: other.file, paper: other.paper, date: other.date }, nice = n => n.date ? shortDate(n.date) : n.paper; out.replaceChildren();
      const link = (it, f) => { const b = btn(it.t, () => { d.close(); f(); }); b.className = 'quiet'; b.style.cssText = 'text-align:left;padding:0;min-height:0'; return b; }, mineL = follows.filter(family);
      if (mineL.length) { const t = el('table'), h = el('tr'); h.append(el('th', 'Your columns'), el('th', 'This paper'), el('th', nice(other))); t.append(h); for (const f of mineL) { const r = el('tr'), W = bare(f.words), hit = other.items.find(i => bare(i.b).includes(W) || bare(i.k).includes(W) || bare(i.t).startsWith(W)), a = el('td'); const at = locate(f); a.append(at?.s ? link({ t: Core.compose(at.s, NR.words).title }, () => jump(f)) : 'Not found today'); const b = el('td'); b.style.textAlign = 'left'; b.append(hit ? link(hit, () => openStory({ ...w, n: hit.n, title: hit.t }, hit)) : 'Not found'); r.append(el('td', f.name), a, b); t.append(r); } out.append(t); }
      out.append(el('h3', P.length ? many(P.length, 'subject') + ' in both papers' : 'No subject was found in both papers.')); if (P.length) { const t = el('table'), h = el('tr'); h.append(el('th', 'This paper'), el('th', nice(other))); t.append(h); for (const [, a, b] of P.slice(0, 40)) { const r = el('tr'), x = el('td'), y = el('td'); y.style.textAlign = 'left'; x.append(link(a, () => openStory({ ...me, paper: me.title, n: a.n, title: a.t }, a)), el('div', 'Page ' + a.n, 'sub')); y.append(link(b, () => openStory({ ...w, n: b.n, title: b.t }, b)), el('div', 'Page ' + b.n, 'sub')); r.append(x, y); t.append(r); } out.append(t); }
      out.append(el('p', (here.length - P.length) + ' other stories are only in this paper. Subjects are matched by the words they share, so a pair can be wrong.', 'sub'));
    }
  }

  /* ---------- settings ---------- */
  const LANGS = [['eng', 'English'], ['hin', 'Hindi'], ['tam', 'Tamil'], ['tel', 'Telugu'], ['kan', 'Kannada'], ['mal', 'Malayalam'], ['ben', 'Bengali'], ['mar', 'Marathi'], ['guj', 'Gujarati'], ['pan', 'Punjabi'], ['ori', 'Odia']], langName = c => c.split('+').map(q => LANGS.find(l => l[0] === q)?.[1] || q).join(' and ');
  async function settings() {
    if (NR.open !== 'more-p') return; const P = $('more-p'), have = await DB.keys('langs').catch(() => []) || [], out = [el('h2', 'Settings')], h = t => out.push(el('h3', t)), add = (...n) => out.push(...n.filter(Boolean)), wide = (t, f) => Object.assign(btn(t, f), { className: 'wide' });
    if (NR.doc) {
      const n = NR.cur, R = NR.pages[n - 1]; h('This page');
      const tag = choice([['', 'Automatic' + (tagOf(n) && !NR.fix.tag[n] ? ' (' + tagOf(n) + ')' : '')], ...TAGS.map(t => [t, t])], NR.fix.tag[n] || ''); tag.onchange = () => { if (tag.value) NR.fix.tag[n] = tag.value; else delete NR.fix.tag[n]; NR.saveFix(); stripSoon(); }; add(field('Section of page ' + n, tag));
      add(wide('Clean up and read this page again', () => cleanUp(n)), el('p', R?.P?.clean ? 'This page was cleaned up' + (R.P.skew ? ' and straightened by ' + Math.abs(R.P.skew) + '°' : '') + '.' : 'For a grey, crooked or badly scanned page: straightens it, evens out the paper and ignores the margins.')); if (R?.P && !R.P.scan) add(wide('Read this page as a photo', () => cleanUp(n, true)), el('p', 'For a page whose text opens as strange letters.'));
      h('This paper'); const l = choice([...LANGS.filter(([c]) => c === 'eng' || have.includes(c)).flatMap(([c, t]) => c === 'eng' ? [[c, t]] : [[c + '+eng', t + ' and English'], [c, t + ' only']]), ...have.filter(c => !LANGS.some(q => q[0] === c)).map(c => [c + '+eng', c + ' and English'])], NR.fix.lang || 'eng'); if (!l.value) l.append(new Option(langName(NR.fix.lang) + ' (not on this ' + HERE + ')', NR.fix.lang)), l.value = NR.fix.lang;
      l.onchange = () => { NR.fix.lang = l.value === 'eng' ? '' : l.value; NR.saveFix(); NR.forget(); }; add(field('Language of page photos', l), wide('Get more languages', languages));
      const day = input(NR.paper.date, 'date'); day.onchange = () => { NR.fix.date = NR.paper.date = day.value; NR.saveFix(); DB.get('shelf', NR.paper.key).then(s => s && DB.put('shelf', NR.paper.key, { ...s, date: day.value })); keepText(); }; add(field('Date of this paper', day)); const m = Object.values(NR.fix.made).flat().length + Object.values(NR.fix.gone).flat().length + NR.fix.links.length + NR.fix.cuts.length;
      add(wide('Compare with another edition', compare)); if (m) add(wide('Remove all my story corrections', async e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Remove ' + many(m, 'correction') + ' in this paper?'; return; } const ps = [...new Set([...Object.keys(NR.fix.made), ...Object.keys(NR.fix.gone)].map(Number))]; Object.assign(NR.fix, { made: {}, gone: {}, links: [], cuts: [] }); NR.saveFix(); ps.forEach(NR.correct); NR.relink(); NR.mark(); settings(); }));
    }
    h('Reading in the background'); const a = choice([['all', 'The whole paper'], ['near', 'Only the pages next to mine'], ['off', 'Only the page I open']], NR.reach()); a.onchange = () => { store.set('nr:ahead', a.value); NR.rest(); if (NR.doc) NR.explore(); }; add(field('Read ahead', a, (ON_PHONE ? 'Choose less to save battery.' : 'Choose less on a slow computer.') + ' Search and joined stories only cover pages that were read.')); if (NR.doc && (NR.busy || NR.held)) add(wide(NR.held ? 'Carry on reading' : 'Pause reading', () => { NR.hold(!NR.held); settings(); }));
    h('AI'); add(wide('AI requests', NR.editAsks)); if (IN_APP) add(wide('AI models', NR.setupAI), el('p', NR.aiReady() ? 'Now: ' + $('local').title + '.' : 'Groq, NVIDIA NIM, Gemini and others with your own key' + (ON_PHONE ? '.' : ', or a model on this computer.')));
    h('This ' + HERE); add(wide('Storage and backup', storage), !ON_PHONE && wide('Keyboard shortcuts', NR.showKeys)); P.replaceChildren(...out); NR.tell('settings', P);
  }
  NR.on('panel', p => { if (p === 'strip') strip(); if (p === 'saved') saved(); if (p === 'more-p') settings(); if (p === 'find') { search(); if (!ON_PHONE || !$('q').value) $('q').focus(); } }); NR.on('page', () => settings()); NR.on('hold', () => settings());
  async function cleanUp(n, plainRead) { const r = await NR.reread(n, plainRead ? { clean: false } : { clean: true }); NR.tip({ kept: 'The first reading was already as clear, so it was kept.', done: plainRead ? 'The page was read from its picture.' : 'The page was cleaned up and read again.', failed: 'The page couldn’t be read again. Try once more.', busy: 'Another page is being read again. Try in a moment.' }[r] || '', 6000); settings(); }

  NR.showKeys = () => { const t = el('table'); for (const [k, w] of NR.keys) { const r = el('tr'), a = el('td'), b = el('td', w); k.split(/ (or) /).forEach(x => a.append(x === 'or' ? ' or ' : el('kbd', x))); b.style.textAlign = 'left'; r.append(a, b); t.append(r); } box('Keyboard shortcuts', t); };

  /* ---------- languages for page photos ---------- */
  async function unpack(buf) { const a = new Uint8Array(buf); if (a[0] !== 0x1f || a[1] !== 0x8b) return buf; return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
  async function languages() {
    const t = el('table'), msg = el('p'), file = input('', 'file'); msg.setAttribute('role', 'status'); file.accept = '.traineddata,.gz'; file.hidden = true;
    const d = box('Languages for page photos', el('p', 'These are only needed for papers saved as page photos. English is built in.' + (IN_APP ? ' Each language is a download of 1 to 3 MB and is then kept on this ' + HERE + '.' : ' In a browser, add a Tesseract language file, such as hin.traineddata. The Windows app can download them for you.')), t, msg, file);
    async function fill() { const have = await DB.keys('langs') || []; t.replaceChildren(...LANGS.filter(l => IN_APP || l[0] === 'eng' || have.includes(l[0])).map(([c, name]) => { const r = el('tr'), z = el('td'); r.append(el('td', name), z); if (c === 'eng') z.textContent = 'Built in'; else if (have.includes(c)) z.append(btn('Remove', async () => { await DB.del('langs', c); fill(); settings(); })); else z.append(btn('Download', async e => { const b = e.target; b.disabled = true; b.textContent = 'Downloading…'; msg.textContent = ''; try { const q = await fetch('lang/' + c); if (!q.ok) throw Error(await q.text()); await DB.put('langs', c, { data: await unpack(await q.arrayBuffer()), at: Date.now() }); msg.textContent = name + ' is ready. Choose it under “Language of page photos”.'; } catch (x) { console.warn(x); msg.textContent = x.message === 'damaged' ? 'The download was damaged. Try again.' : 'The download didn’t work. Check your internet connection, then try again.'; } fill(); settings(); })); return r; })); }
    file.onchange = async () => { const f = file.files[0]; if (!f) return; const c = f.name.split('.')[0].toLowerCase(); if (!/^[a-z_]{3,12}$/.test(c) || !/\.traineddata(\.gz)?$/i.test(f.name)) { msg.textContent = 'That isn’t a Tesseract language file. Its name should look like hin.traineddata.'; return; } await DB.put('langs', c, { data: await unpack(await f.arrayBuffer()), at: Date.now() }); msg.textContent = langName(c) + ' was added.'; fill(); settings(); };
    d.buttons(btn('Add a language file', () => file.click()), btn('Close', () => d.close(), 'main')); fill();
  }

  /* ---------- storage and backup ---------- */
  const weigh = v => { let n = 0; const go = o => { if (o == null) return; if (typeof o === 'string') n += o.length; else if (typeof o === 'number') n += 8; else if (o instanceof ArrayBuffer) n += o.byteLength; else if (o instanceof Blob) n += o.size; else if (ArrayBuffer.isView(o)) n += o.byteLength; else if (typeof o === 'object') for (const k in o) go(o[k]); }; go(v); return n; };
  async function weighAll(s) { let n = 0, c = 0; await DB.walk(s, v => { n += weigh(v); c++; }).catch(() => { }); return { n, c }; }
  async function storage() {
    const t = el('table'), top = el('p', 'Measuring…'), msg = el('p'); msg.setAttribute('role', 'status'); const keep = choice([[1, 'The last paper'], [3, 'The last 3 papers'], [5, 'The last 5 papers'], [15, 'The last 15 papers'], [1000, 'Every paper']], NR.KEEP()); keep.onchange = async () => { store.set('nr:keep', +keep.value); await NR.trim(); fill(); };
    const file = input('', 'file'); file.accept = '.json,application/json'; file.hidden = true; file.onchange = async () => { const f = file.files[0]; if (!f) return; const t = await f.text(); file.value = ''; try { msg.textContent = await restore(JSON.parse(t)); } catch (e) { console.warn(e); msg.textContent = 'That file isn’t a Newspaper Reader backup.'; } fill(); }; const row = el('div', null, 'row');
    row.append(btn('Export a backup', async e => { e.target.disabled = true; try { const p = await backup(); msg.textContent = IN_APP ? 'Saved as ' + p.path : 'The backup was downloaded.'; } catch (x) { console.error(x); msg.textContent = 'The backup couldn’t be saved.'; } e.target.disabled = false; }), btn('Import a backup', () => file.click()));
    const d = box('Storage and backup', top, t, field('Keep the PDFs of', keep, 'Kept PDFs open from the start page and from search. The text of older papers stays searchable.'), el('h3', 'Backup'), el('p', 'Bookmarks, highlights, clippings, columns, AI requests and story corrections go into one file. Importing adds to what is here and removes nothing.'), row, msg, file); d.style.width = 'min(680px,94vw)'; fill();
    async function fill() {
      const [photo, papers, index, clips, langs] = await Promise.all(['photo', 'papers', 'index', 'clips', 'langs'].map(weighAll)); let total = null; if (IN_APP) try { total = await (await fetch('storage')).json(); } catch (e) { } const est = total ? total.bytes : (await navigator.storage?.estimate?.().catch(() => null))?.usage;
      top.textContent = est ? 'The reader uses ' + bytes(est) + (total ? ' in ' + total.folder : ' in this browser') + '.' : 'Sizes are approximate.';
      const line = (name, w, note, label, act) => { const r = el('tr'), a = el('td', name), z = el('td'); a.append(el('div', note, 'sub')); if (act && w.c) { const b = btn(label, async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Sure?'; return; } b.disabled = true; await act(); await fill(); }); z.append(b); } r.append(a, el('td', bytes(w.n)), z); return r; };
      t.replaceChildren(line('Words read from page photos', photo, many(photo.c, 'paper') + '. Without them a photo paper is read again when you open it.', 'Clear OCR cache', async () => { await DB.clear('photo'); msg.textContent = 'The OCR cache is empty.'; }), line('Kept PDFs', papers, many(papers.c, 'paper'), 'Remove', async () => { await DB.clear('papers'); for (const s of await DB.all('shelf')) await DB.put('shelf', s.key, { ...s, pdf: false }); }), line('Text for search', index, many(index.c, 'paper'), 'Clear', () => DB.clear('index')), line('Clippings', clips, many(clips.c, 'clipping')), line('Extra languages', langs, many(langs.c, 'language')));
      if (total?.engine > 1e6) { const r = el('tr'), a = el('td', ON_PHONE ? 'Display engine' : 'Window engine'); a.append(el('div', 'Working files of ' + (ON_PHONE ? 'Android WebView' : 'Microsoft WebView2'), 'sub')); r.append(a, el('td', bytes(total.engine)), el('td')); t.append(r); }
    }
  }
  const text64 = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }), from64 = u => { const [h, d] = u.split(','), s = atob(d), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type: h.match(/^data:([^;]+)/)?.[1] || 'image/png' }); };
  async function backup() {
    const clips = []; for (const c of await DB.all('clips') || []) clips.push({ ...c, png: c.png ? await text64(c.png) : undefined }); const fixes = {}; await DB.walk('fixes', (v, k) => { fixes[k] = v; });
    return saveFile('Newspaper Reader backup ' + today() + '.json', JSON.stringify({ app: 'newspaper-reader', v: 1, at: new Date().toISOString(), marks: await DB.all('marks') || [], clips, follow: await DB.all('follow') || [], lights: await DB.all('lights') || [], asks: store.get('nr:asks', null), fixes }), 'application/json');
  }
  async function restore(b) {
    if (b?.app !== 'newspaper-reader' || !Array.isArray(b.marks) || !Array.isArray(b.clips)) throw Error('not a backup'); const n = { marks: 0, clips: 0, follow: 0, lights: 0 };
    for (const s of ['marks', 'follow', 'lights']) for (const m of b[s] || []) if (m && typeof m.id === 'string' && !await DB.get(s, m.id)) { await DB.put(s, m.id, m); n[s]++; }
    for (const c of b.clips) if (c && typeof c.id === 'string' && Array.isArray(c.paras) && !await DB.get('clips', c.id)) { await DB.put('clips', c.id, { ...c, tags: c.tags || [], png: c.png ? from64(c.png) : undefined }); n.clips++; }
    for (const [k, v] of Object.entries(b.fixes || {})) if (!await DB.get('fixes', k)) await DB.put('fixes', k, v); NR.mergeAsks(b.asks); follows = await DB.all('follow') || []; await NR.loadMarks(); await NR.loadLights(); mine(); saved(); if (NR.doc) NR.mark();
    return n.marks + n.clips + n.follow + n.lights ? 'Added ' + [many(n.marks, 'bookmark'), many(n.lights, 'highlight'), many(n.clips, 'clipping'), many(n.follow, 'column')].join(', ').replace(/, ([^,]*)$/, ' and $1') + '.' : 'Everything in that backup is already here.';
  }
  Object.assign(NR, { storage, backup, restore, search, compare, languages, tagOf, locate, pairs, openStory });
}
