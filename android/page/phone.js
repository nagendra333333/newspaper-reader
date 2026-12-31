/* Android app only: the phone's layout. The same reader as on Windows, arranged for a hand: a bar at the bottom for the main places,
   stories that fill the screen, the buttons of a story under the thumb, and sheets that slide up from the bottom.
   It follows Material Design: places to touch are 48 units or more, Back closes the topmost thing, light and dark follow the phone. */
{
  self.NR = NR;                                         // so the program can reach it: MainActivity, Speech and Listening call NR
  const N = self.Phone, B = document.body, at = q => document.querySelector(q), dlg = $('dlg'), side = $('side'), work = $('work'), main = at('main'), ask = PhoneAsk.ask; B.classList.add('phone');
  const tone = () => dlg.open ? dlg.dataset.bg : NR.dark() ? 'night' : 'white';

  /* ---------- icons ---------- */
  const ICON = {
    papers: 'M5 4h10v16H5zM15 8h4v10a2 2 0 0 1-2 2H7M8 8h4M8 11.5h4M8 15h4', read: 'M4 6.5C6.5 5 9.500 5 12 6.500c2.500-1.500 5.500-1.500 8 0V19c-2.500-1.300-5.500-1.300-8 0-2.500-1.300-5.500-1.300-8 0zM12 6.500V19', back: 'M20 12H5M11 6l-6 6 6 6', dots: 'M12 5v.01M12 12v.01M12 19v.01', aa: 'M3.500 8V5.500h10V8M8.500 5.500v13M6.500 18.500h4M13.500 12.500V11h7v1.500M17 11v7.500M15.500 18.500h3',
    wide: 'M4 9V5h4M20 15v4h-4M4 5l6 6M20 19l-6-6', listen: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14.500a1.500 1.500 0 0 1 3 0v3a1.500 1.500 0 0 1-3 0zM17 14.500a1.500 1.500 0 0 1 3 0v3a1.500 1.500 0 0 1-3 0z', mark: 'M6.500 4h11v16L12 16l-5.500 4z', down: 'M6 9.500l6 6 6-6', up: 'M6 14.500l6-6 6 6', copy: 'M9 8h11v12H9zM15 8V4H4v12h5', share: 'M7 12v.01M17 6v.01M17 18v.01M8.700 11l6.600-4M8.700 13l6.600 4M5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    clip: 'M6 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8 8l12 9M8 16l12-9', link: 'M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1', cut: 'M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700M4 4l16 16', follow: 'M12 5v14M5 12h14',
    close: 'M6 6l12 12M18 6L6 18', prev: 'M14.500 6l-6 6 6 6', next: 'M9.500 6l6 6-6 6', page: 'M5 4h14v16H5zM8 8h8M8 12h3M8 15.500h3M14 12h2M14 15.500h2', area: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z', edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', compare: 'M12 4v16M4 6h5v12H4zM15 6h5v12h-5z', unread: 'M4 6h9M4 12h9M4 18h9M18 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    play: 'M8 5.500v13l10.500-6.500z', pause: 'M8.500 6v12M15.500 6v12', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.500v5M8 14.500v5', book: 'M5 4.500h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8.500h6', update: 'M12 4v11M7.500 10.500L12 15l4.500-4.500M5 19.500h14', trash: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13', check: 'M5 12.500l4.500 4.500L19 7.500', spark: 'M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800zM19 16v4M17 18h4', help: 'M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.700M12 16.500v.01M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17z', pages: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', stop: 'M7 7h10v10H7z', voice: 'M12 4a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v3',
  };
  // an icon in front of a button's words, whatever the other files write into the button
  const icon = (b, n) => { b.style.setProperty('--i', 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="' + (n === 'dots' ? 3.4 : 1.9) + '" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICON[n] + '"/></svg>') + '")'); b.classList.add('ic'); return b; };
  const only = (b, n, label) => { icon(b, n).classList.add('only'); if (label) { b.textContent = ''; b.setAttribute('aria-label', label); } return b; };      // just the icon; the words stay for TalkBack
  const parked = el('div'); parked.hidden = true; B.append(parked);      // buttons that are used through a sheet

  /* ---------- a sheet from the bottom, and a short message ---------- */
  function sheet(title, rows, ...more) {
    const d = el('dialog', null, 'bsheet'), h = el('h2', title); d.dataset.bg = tone(); d.setAttribute('aria-label', title); h.tabIndex = -1; h.autofocus = true; d.append(el('i', null, 'grip'), h, ...more);
    for (const r of rows.filter(Boolean)) { const b = icon(btn(null, () => { if (!r.stay) d.close(); r.act(b); }, 'line'), r.icon); b.append(el('span', r.text)); if (r.note) b.lastChild.append(el('small', r.note)); if (r.on != null) { b.setAttribute('aria-pressed', !!r.on); b.append(el('i', null, 'switch')); } b.disabled = !!r.off; d.append(b); }
    B.append(d); d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.showModal(); return d;
  }
  // pull a sheet down to close it; a window with a form in it stays
  let pull = null;
  addEventListener('touchstart', e => { const d = e.target.closest?.('dialog.bsheet,dialog.box'); pull = null; if (!d || e.touches.length > 1 || d.classList.contains('full') || e.target.closest('input,select,textarea')) return; const s = e.target.closest('.body') || d; if (s.scrollTop > 0) return; pull = { d, y: e.touches[0].clientY, x: e.touches[0].clientX, by: 0 }; }, { passive: true });
  addEventListener('touchmove', e => { if (!pull) return; const t = e.touches[0]; if (Math.abs(t.clientX - pull.x) > 30 && !pull.by || t.clientY < pull.y - 8 && !pull.by) return void (pull = null); pull.by = Math.max(0, t.clientY - pull.y); if (pull.by > 8) { pull.d.style.transition = 'none'; pull.d.style.translate = '0 ' + pull.by + 'px'; } }, { passive: true });
  addEventListener('touchend', () => { const p = pull; pull = null; if (!p || !p.by) return; p.d.style.transition = ''; p.d.style.translate = ''; if (p.by > 110) p.d.close(); }, { passive: true });

  const topmost = () => [...document.querySelectorAll('dialog[open]')].at(-1); let snackT = 0, snackN = null;
  NR.snack = (text, label, act) => { snackN?.remove(); clearTimeout(snackT); if (!text) return; const s = snackN = el('div', null, 'snack'); s.setAttribute('role', 'status'); s.append(el('span', text)); if (label) s.append(btn(label, () => { s.remove(); act(); })); (topmost() || B).append(s); snackT = setTimeout(() => s.remove(), label ? 9000 : 4500); };
  NR.copied = () => { if (self.PHONE_SDK < 33) NR.snack('Copied'); };      // newer Android shows this itself
  NR.share = (text, title = '') => ask('share', { text, title }).then(r => r.error && NR.snack('No app on this phone can take this.'));
  NR.saying = t => { if (!$('start').hidden && $('start').classList.contains('has')) NR.snack(t); };

  /* ---------- the bar at the bottom: Papers, Read, Search, Saved, More ---------- */
  const rail = $('rail'), place = (id, text, n, act) => { const b = el('button'); b.type = 'button'; b.id = id; b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[n] + '"/></svg>'; b.append(text); b.onclick = act; return b; };
  parked.append($('listBtn'), $('stripBtn'), at('#rail [data-p=words]')); const goPapers = place('goPapers', 'Papers', 'papers', papers), goRead = place('goRead', 'Read', 'read', read); rail.prepend(goPapers, goRead); at('#rail [data-p=more-p]').lastChild.data = 'More'; rail.setAttribute('aria-label', 'Main');
  for (const b of rail.children) if (b.dataset.p) b.onclick = () => { if (NR.open !== b.dataset.p) NR.panel(b.dataset.p); else side.scrollTo({ top: 0, behavior: 'smooth' }); };
  function papers() { NR.panel(null); if (!$('start').hidden) $('start').scrollTo({ top: 0, behavior: 'smooth' }); $('start').hidden = false; library(); }
  function read() { NR.panel(null); if (!NR.doc) { $('start').hidden = false; return NR.snack('Open a paper first.'); } const was = $('start').hidden; $('start').hidden = true; if (!was && NR.view === 'page') NR.draw(); }
  const nice = t => t.replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim() || t;
  function here() {                                    // mark the place we are in, and write the title above it
    const p = NR.open && !side.hidden ? NR.open : '', now = p ? rail.querySelector('[data-p="' + (p === 'words' ? 'more-p' : p) + '"]') || goRead : $('start').hidden ? goRead : goPapers; for (const b of rail.children) { b.removeAttribute('aria-pressed'); b === now ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
    side.dataset.p = p; B.classList.toggle('sub', p === 'words' || p === 'strip'); const inPaper = $('start').hidden && NR.paper; B.classList.toggle('reading-now', !!inPaper); const t = el('b', inPaper ? nice(NR.paper.title) : 'Newspaper Reader'), s = inPaper && el('small', [shortDate(NR.paper.date), NR.tagOf(NR.cur).replace(/^Front$/, 'Front page')].filter(Boolean).join(' · ')); $('name').replaceChildren(...[t, s].filter(Boolean));
  }

  /* ---------- the top of a paper: title, three ways to look at a page, and turning pages ---------- */
  const over = only(btn(null, pageMenu), 'dots', 'More for this paper'); over.id = 'over'; at('header').append(over); parked.append($('nav'), $('zoom'), $('open'), $('pick'), $('edit'));
  const views = el('div', null, 'seg'), asList = btn('Stories', () => NR.setView('list')); views.id = 'views'; views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'Show the page as'); asList.id = 'asList'; views.append(asList, $('asPage'), $('asFlow')); work.prepend(views); parked.append($('tools'));
  const list = $('list'); work.append(list); list.hidden = false; const showView = () => { work.dataset.view = NR.view; asList.setAttribute('aria-pressed', NR.view === 'list'); }; NR.on('view', showView); NR.on('open', showView); showView();
  // the page number: a small label that shows while the page is touched, moved or turned. The two buttons are there for TalkBack.
  const pager = el('div'), before = btn('Previous page', () => pageTurn.fling(-1)), after = btn('Next page', () => pageTurn.fling(1)), which = btn('1', () => NR.panel('strip')); pager.id = 'pager'; which.id = 'which'; pager.append(before, which, after); work.append(pager); let pagerT = 0;
  const showPager = (ms = 1700) => { pager.classList.add('on'); clearTimeout(pagerT); pagerT = setTimeout(() => pager.classList.remove('on'), ms); }; work.addEventListener('touchstart', () => showPager(), { passive: true }); work.addEventListener('scroll', () => showPager(), { passive: true, capture: true }); pager.addEventListener('focusin', () => showPager(6000));
  NR.on('turn', n => { which.replaceChildren(el('b', n), ' / ' + NR.doc.numPages); showPager(2600); which.setAttribute('aria-label', 'Page ' + n + ' of ' + NR.doc.numPages + '. Show all pages'); before.disabled = n < 2; after.disabled = n >= NR.doc.numPages; here(); });
  NR.on('found', n => { if (n === NR.cur) here(); }); NR.on('panel', here);
  // each story in the list with its first lines
  function lines(R = NR.pages[NR.cur - 1], ol = $('ol')) { const L = R?.list || []; [...ol.children].forEach((li, i) => { const s = L[i], b = li.firstChild; if (!s) return; li.classList.toggle('done', NR.isRead(s)); if (b.querySelector('em')) return; const c = Core.compose(s, NR.words), t = c.deck || c.paras.find(p => !p.h)?.t || ''; if (t) b.insertBefore(el('em', t.length > 300 ? t.slice(0, 300).replace(/\s\S*$/, '…') : t), b.querySelector('span')); }); }
  NR.on('marked', () => lines()); NR.on('seen', () => lines());
  function pageMenu() {
    const page = NR.view === 'page', un = store.get('nr:unread', false), box = $('unreadA').firstElementChild;
    sheet('This paper', [{ icon: 'pages', text: 'All pages', note: 'You are on page ' + NR.cur + ' of ' + NR.doc.numPages, act: () => NR.panel('strip') }, { icon: 'papers', text: 'Open another PDF', act: () => $('file').click() }, { icon: 'unread', text: 'Unread stories only', on: un, act: () => { box.checked = !un; box.onchange(); } },
      page && { icon: 'plus', text: 'Make the page bigger', note: 'Or spread two fingers on the page', act: () => zoomMid(1.5) }, page && NR.zoom > 1 && { icon: 'minus', text: 'Make the page smaller', act: () => zoomMid(1 / 1.5) },
      { icon: 'area', text: 'Select an area of the page', note: 'Read any part as text or as a photo', act: () => NR.pickMode(true) }, { icon: 'edit', text: 'Edit story boxes', note: 'Merge, split or draw a story that was missed', act: () => $('edit').click() },
      { icon: 'compare', text: 'Compare with another edition', act: NR.compare }, NR.busy || NR.held ? { icon: NR.held ? 'play' : 'pause', text: NR.held ? 'Carry on reading in the background' : 'Pause reading in the background', act: () => NR.hold(!NR.held) } : null,
      { icon: 'settings', text: 'Page and paper settings', note: 'Clean up a page, section, language, date', act: () => NR.panel('more-p') }]);
  }

  /* ---------- papers: the start page ---------- */
  const lib = el('div'), add = icon(btn('Open PDF', () => $('file').click()), 'plus'); lib.id = 'lib'; add.id = 'fab'; $('start').append(lib, add); at('#start p').textContent = 'Open any newspaper PDF. Tap a story and it fills the screen as text, at the size you choose, or as a photo of the printed story.'; $('msg').textContent = 'The PDF stays on this phone; it isn’t uploaded. You can also share a PDF to this app from WhatsApp, Gmail or Files.'; let covers = [];
  async function library() {
    const L = (await DB.all('shelf').catch(() => []) || []).filter(p => p.pdf).sort((a, b) => b.at - a.at); $('start').classList.toggle('has', L.length > 0); for (const u of covers.splice(0)) URL.revokeObjectURL(u);
    lib.replaceChildren(el('h2', 'Your papers'), ...L.map(p => {
      const c = el('div', null, 'paperCard'), b = btn(null, () => NR.paper?.key === p.key ? read() : NR.openKept(p.key)), i = el('i'), name = nice(p.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ')), seen = store.get(p.key, {}), note = [p.pages && (seen.page > 1 ? 'Page ' + seen.page + ' of ' + p.pages : many(p.pages, 'page'))].filter(Boolean).join(' · ');
      if (p.cover) { const u = URL.createObjectURL(p.cover); covers.push(u); i.style.backgroundImage = 'url(' + u + ')'; } b.append(i, el('b', name), el('small', [shortDate(p.date), note].filter(Boolean).join(' · '))); const m = only(btn(null, () => sheet(name, [{ icon: 'read', text: 'Open', act: () => b.click() }, { icon: 'trash', text: 'Remove from this phone', note: 'Bookmarks, highlights and clippings are kept', act: () => drop(p, name) }])), 'dots', 'More for ' + name); c.append(b, m); return c;
    }));
  }
  async function drop(p, name) { const kept = await DB.get('papers', p.key); await DB.del('papers', p.key); await DB.put('shelf', p.key, { ...p, pdf: false }); library(); NR.snack('Removed ' + name, 'Undo', async () => { if (kept) await DB.put('papers', p.key, kept); await DB.put('shelf', p.key, p); library(); }); }
  async function cover(p) {                            // a small picture of the front page
    try { const s = await DB.get('shelf', p.key); if (!s || s.cover || NR.paper?.key !== p.key) return; const pg = await NR.doc.getPage(1), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 420 / v.width }), c = el('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp }).promise; const j = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .82)), now = await DB.get('shelf', p.key); if (now) await DB.put('shelf', p.key, { ...now, cover: j }); if (!$('start').hidden) library(); } catch (e) { console.warn('no cover', e); }
  }
  NR.on('open', p => { NR.snack(''); setTimeout(cover, 1500, p); here(); }); NR.incoming = () => fetch('open-file').then(async r => { if (r.ok) NR.openFile(decodeURIComponent(r.headers.get('x-name')), await r.arrayBuffer(), true); }).catch(e => console.error(e));

  /* ---------- a story: it fills the screen; its buttons are at the bottom ---------- */
  const top = at('#dlg .top'), acts = at('#dlg .acts'), sizes = el('div', null, 'sizes'), more = only(btn(null, storyMenu), 'dots', 'More for this story'), askB = only(btn(null, requests), 'down', 'Choose what to ask the AI'); only($('close'), 'back', 'Back'); $('adjBtn').textContent = ''; only($('adjBtn'), 'aa', 'Text settings'); more.id = 'moreBtn'; askB.id = 'askBtn';
  sizes.append(el('span', 'Text size'), $('less'), $('size'), $('more')); $('adj').prepend(sizes); $('fs').parentElement.hidden = true; const doneB = only(btn(null, () => $('adjBtn').click()), 'close', 'Close text settings'); doneB.id = 'adjDone'; $('adj').prepend(el('h2', 'Text'), doneB); at('#adj [data-k=w]').parentElement.classList.add('width');
  parked.append($('clip'), $('copy'), $('link'), $('cut'), $('follow'), $('local'), $('hint'), $('ask'), $('ai'), $('less2'), $('more2')); top.replaceChildren($('close'), at('#dlg .mode'), $('adjBtn'), more); icon($('hear'), 'listen'); icon($('mark'), 'mark'); acts.replaceChildren($('hear'), $('mark'), $('ai'), askB); dlg.append($('voice'), acts); only($('adjBtn2'), 'aa', 'Text settings'); parked.append($('flowName')); over.before($('adjBtn2')); at('#flowTop').remove();
  function storyMenu() {
    const q = NR.showing, use = (b, n, note) => b.hidden ? null : { icon: n, text: b.textContent, note, act: () => b.click() }, c = NR.story(); if (!q) return;
    sheet('This story', [{ icon: 'share', text: 'Share', act: () => NR.share(NR.storyText(c) + '\n\n' + NR.cite(c), c.title) }, { icon: 'copy', text: 'Copy the text', act: async () => { await putText(NR.storyText(c) + '\n\n' + NR.cite(c)); NR.copied(); } }, { icon: 'clip', text: 'Save clipping', note: 'With your tags and notes', act: () => $('clip').click() }, onSide() && { icon: 'spark', text: 'Ask the AI for…', note: 'Other requests, or send the story to an app', act: requests },
      use($('local'), 'spark', $('local').title), use($('follow'), 'follow', 'Find this column in every new edition'), use($('link'), 'link', 'Join the part printed on another page'), use($('cut'), 'cut'), NR.mode === 'text' && { icon: 'aa', text: 'Text settings', act: () => $('adjBtn').click() }]);
  }
  // the yellow button copies at once; the arrow beside it chooses another request
  const askLines = () => NR.request().text.split('\n').filter(Boolean).map((l, i) => [l, !i]);
  $('ai').onclick = () => NR.copyAI((t, ms) => { const ok = /copied/i.test(t || ''); NR.snack((t || '').replace('AI tool', 'AI app'), ok ? 'Open app' : '', sendAI); if (ok && self.PHONE_SDK > 32) snackN?.classList.add('high'); });      // newer Android shows what was copied at the bottom left, so this goes to the top
  async function sendAI() {
    const q = NR.showing, c = NR.story(); if (!q) return; if (NR.mode !== 'photo') return NR.share(NR.aiText(), c.title);
    const png = await NR.picture(q, askLines(), [[NR.cite(c), false]]), r = await ask('share', { parcel: await PhoneAsk.parcel(png), name: 'Story.png', text: NR.aiText(), title: c.title }); if (r.error) NR.snack('No app on this phone can take this.');
  }
  function requests() {
    const S = $('ask'), pick = v => { S.value = v; S.onchange({ target: S }); };
    const m = NR.ai(); sheet('Ask the AI for', [NR.aiReady() ? { icon: 'spark', text: 'Summarise here: ' + S.selectedOptions[0].text, note: $('local').title, act: NR.summarise } : { icon: 'settings', text: 'Write summaries in this app', note: 'With Groq, NVIDIA NIM, Gemini or another service and your own key', act: NR.setupAI }, ...[...S.options].filter(o => o.value !== '*').map(o => ({ icon: o.value === S.value ? 'check' : 'spark', text: o.text, act: () => { pick(o.value); $('ai').click(); } })), { icon: 'share', text: 'Send to an app', note: 'Opens ChatGPT, Claude, Gemini or another app with “' + S.selectedOptions[0].text + '”', act: sendAI }, { icon: 'edit', text: 'Edit requests', act: NR.editAsks }, NR.aiReady() && { icon: 'settings', text: 'AI models', note: 'Now: ' + m.model, act: NR.setupAI }]);
  }
  // what comes after the story
  const nextUp = el('nav'); nextUp.id = 'nextUp'; nextUp.setAttribute('aria-label', 'Other stories'); $('read').append(nextUp);
  function upNext(q) {
    const L = NR.pages[NR.cur - 1]?.list || [], i = q.s ? L.indexOf(q.s) : -1, out = [], go = (d, small, t) => { const b = icon(btn(null, () => NR.step(d)), d > 0 ? 'next' : 'prev'), s = el('span', t); s.prepend(el('small', small)); b.append(s); out.push(b); }; if (i >= 0) { const n = NR.cur; if (L[i + 1]) go(1, 'Next story', Core.compose(L[i + 1], NR.words).title); else if (n < NR.doc.numPages) go(1, 'Next page', 'Page ' + (n + 1)); if (L[i - 1]) go(-1, 'Previous story', Core.compose(L[i - 1], NR.words).title); else if (n > 1) go(-1, 'Previous page', 'Page ' + (n - 1)); } nextUp.replaceChildren(...out);
  }
  NR.on('story', q => { upNext(q); if (!store.get('nr:held', false)) { store.set('nr:held', true); setTimeout(() => dlg.open && NR.snack('Press and hold a word for its meaning, or to highlight it. Swipe sideways for the next story.'), 900); } }); NR.on('parts', upNext);

  /* ---------- listening: a small player, also on the lock screen ---------- */
  { const [play, back, fwd] = $('voice').children, stop = $('voice').lastElementChild; only(play, 'pause'); only(back, 'prev'); only(fwd, 'next'); only(stop, 'close'); back.setAttribute('aria-label', 'Previous sentence'); fwd.setAttribute('aria-label', 'Next sentence'); stop.setAttribute('aria-label', 'Stop listening'); $('voice').append(at('#voice span')); let on = false;
    NR.on('voice', how => { icon(play, how === 'play' ? 'pause' : 'play'); if (how === 'stop' && !on) return; on = how !== 'stop'; const c = on && NR.story(); N.listening(how, c ? c.title : '', c ? (c.paper || NR.paper).title : ''); }); }

  /* ---------- the menu for selected words: a panel at the bottom ---------- */
  NR.on('menu', q => { NR.snack(''); const m = $('menu'), host = $('read').offsetParent ? $('read') : $('flowScroll'), low = innerHeight - m.offsetHeight - 12; if (q.bottom > low) host.scrollBy({ top: Math.min(q.bottom - low, q.top - host.getBoundingClientRect().top - 20) }); });
  NR.pickColour = (was, done) => {
    const grid = el('div', null, 'swatches'), hue = input(48, 'range'), light = input(75, 'range'), show = el('div', 'A word in this colour', 'sample'); hue.max = 359; light.min = 30; light.max = 92; hue.className = 'hue'; let c = was;
    const hex = (h, l) => { const f = n => { const k = (n + h / 30) % 12, a = .85 * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); }, set = v => { c = v; const [r, g, b] = [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)); show.style.background = v; show.style.color = r * .3 + g * .59 + b * .11 < 130 ? '#fff' : '#161816'; };
    for (const h of [0, 25, 48, 75, 110, 150, 178, 200, 220, 255, 285, 325]) for (const l of [.86, .7]) { const b = btn(null, () => { set(hex(h, l)); hue.value = h; light.value = l * 100; }); b.style.background = hex(h, l); b.setAttribute('aria-label', 'Colour ' + hex(h, l)); grid.append(b); } hue.oninput = light.oninput = () => set(hex(+hue.value, light.value / 100)); set(was);
    const d = sheet('Highlight colour', [], show, grid, field('Colour', hue), field('Lightness', light)), row = el('div', null, 'row'); row.append(btn('Cancel', () => d.close()), btn('Highlight', () => { d.close(); done(c); }, 'main')); d.append(row);
  };

  /* ---------- fingers: two to zoom, one sideways to turn ---------- */
  const mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2], gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); let pinched = 0;
  // o: { box, inside, most, now(), end(zoom, from, to) }
  function pinch(o) {
    let p = null; const stop = () => { if (!p) return; const q = p, S = o.inside(); p = null; pinched = Date.now(); if (S) S.style.transform = S.style.transformOrigin = ''; o.end(q.z, q.from, q.to); };
    o.box.addEventListener('touchstart', e => { if (e.touches.length !== 2) return; const S = o.inside(); if (!S) return; o.begin?.(); const r = S.getBoundingClientRect(), m = mid(e.touches); p = { d: gap(e.touches), from: m, to: m, z: o.now(), z0: o.now() }; S.style.transformOrigin = m[0] - r.left + 'px ' + (m[1] - r.top) + 'px'; }, { passive: true });
    o.box.addEventListener('touchmove', e => { if (!p || e.touches.length < 2) return; e.preventDefault(); const S = o.inside(), m = mid(e.touches); p.to = m; p.z = Math.max(o.least, Math.min(o.most, p.z0 * gap(e.touches) / p.d)); S.style.transform = 'translate(' + (m[0] - p.from[0]) + 'px,' + (m[1] - p.from[1]) + 'px) scale(' + p.z / p.z0 + ')'; }, { passive: false });
    for (const w of ['touchend', 'touchcancel']) o.box.addEventListener(w, e => { if (e.touches.length < 2) stop(); });
  }
  const desk = $('desk'), sheetEl = $('sheet'), ov = $('ov'), ed = $('ed'), zoomMid = k => { const r = desk.getBoundingClientRect(); NR.zoomAt(NR.zoom * k, r.left + r.width / 2, r.top + r.height / 2); };
  pinch({ box: desk, inside: () => sheetEl, least: 1, most: 6, now: () => NR.zoom, begin: () => { ov.onpointercancel(); NR.twoFingers(true); clearTimeout(tapT); NR.hot(-1); }, end: (z, a, b) => { NR.zoomAt(z, a[0], a[1], b[0], b[1]); NR.twoFingers(false); } });
  pinch({ box: $('shot'), inside: () => at('#shot figure'), least: .5, most: 6, now: () => NR.photoScale, end: (z, a, b) => NR.photoAt(z, a[0], a[1], b[0], b[1]) });
  // one tap opens the story, two taps zoom in and out
  const openAt = ov.onclick; let tapT = 0, tapAt = 0; ov.onclick = e => {
    if (Date.now() - pinched < 400) return; if (NR.busyBar()) return openAt(e); clearTimeout(tapT); const p = NR.at(e); if (Date.now() - tapAt < 320) { tapAt = 0; NR.hot(-1); return NR.zoomAt(NR.zoom > 1.3 ? 1 : 2.6, e.clientX, e.clientY, desk.clientWidth / 2, e.clientY); }
    tapAt = Date.now(); if (p) NR.hot(NR.hit(p)); tapT = setTimeout(() => { openAt(e); NR.hot(-1); }, 260);
  };
  // one tap on the photo hides the buttons, or brings them back; two taps zoom in and out
  { const D = $('shot'); let t = 0, last = 0; D.addEventListener('click', e => { if (Date.now() - pinched < 400 || turning || !e.target.closest('figure') && NR.photoScale > 1.02) return; clearTimeout(t); if (Date.now() - last < 320) { last = 0; return NR.photoAt(NR.photoScale > 1.3 ? 1 : 2.4, e.clientX, e.clientY, D.clientWidth / 2 + D.getBoundingClientRect().left, e.clientY); } last = Date.now(); t = setTimeout(() => { dlg.classList.toggle('bare'); requestAnimationFrame(NR.refit); }, 330); }); }

  /* ---------- turning: the page, the list or the story follows the finger, with the next one beside it ---------- */
  const calm = matchMedia('(prefers-reduced-motion:reduce)'), GAP = 12, clear = e => !$('menu') && getSelection().isCollapsed && !e?.target.closest?.('.rows,input,select,textarea'); let turning = null;
  // o: { box, may(), beside(d): what the box will hold next, null if there is nothing, go(d): show it }
  function turner(o) {
    const box = o.box; let first = null, s = null;
    const put = (n, x) => { n.style.transform = 'translate3d(' + x + 'px,0,0)'; }, begin = x0 => { s = turning = { w: box.offsetWidth + GAP, x: 0, x0, side: {}, path: [] }; NR.still(true); box.style.willChange = 'transform'; };
    const next = d => { if (d in s.side) return s.side[d]; const inside = o.beside(d); s.side[d] = null; if (!inside) return null; const g = box.cloneNode(false); g.classList.add('beside'); g.setAttribute('aria-hidden', 'true'); g.removeAttribute('tabindex'); g.style.transform = ''; Object.assign(g.style, { left: box.offsetLeft + 'px', top: box.offsetTop + 'px', width: box.offsetWidth + 'px', height: box.offsetHeight + 'px' }); g.append(...inside); box.parentElement.append(g); put(g, d * s.w); return s.side[d] = g; };
    const end = () => { for (const d in s.side) s.side[d]?.remove(); for (const a of s.anims || []) a.cancel(); box.style.transform = box.style.willChange = ''; s = turning = null; NR.still(false); };
    async function settle(d, v = 0) {                  // d: 1 or -1 turns, 0 goes back
      const q = s; q.going = true; const to = -d * q.w, ms = calm.matches ? 0 : Math.max(130, Math.min(300, Math.abs(to - q.x) / Math.max(Math.abs(v), 1.15))), glide = (n, k) => n.animate([{ transform: 'translate3d(' + (q.x + k) + 'px,0,0)' }, { transform: 'translate3d(' + (to + k) + 'px,0,0)' }], { duration: ms, easing: 'cubic-bezier(.22,.7,.25,1)', fill: 'forwards' });
      q.anims = [glide(box, 0), ...[1, -1].filter(k => q.side[k]).map(k => glide(q.side[k], k * q.w))]; await Promise.all(q.anims.map(a => a.finished)).catch(() => { }); try { if (d) await o.go(d); } finally { if (s === q) end(); if (q.then) turn(Math.sign(q.then), q.then - Math.sign(q.then)); }      // then: quick swipes that came before the last one was done
    }
    const down = e => { if (!s?.going && !box.contains(e.target)) return void (first = null); if (e.touches.length === 1) loose(e.target); const t = e.touches[0]; if (s?.going) for (const a of s.anims || []) a.finish(); first = e.touches.length === 1 && t.clientX > 24 && t.clientX < innerWidth - 24 && clear(e) && o.may() ? { x: t.clientX, y: t.clientY, t: e.timeStamp } : null; if (e.touches.length > 1 && s && !s.going) settle(0); };
    const move = e => {
      if (!first || e.touches.length > 1) return; const t = e.touches[0], dx = t.clientX - first.x, dy = t.clientY - first.y;
      if (!s) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * .75) return void (first = null); if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.4) return; if (first.dx && !e.cancelable) return void (first.dx = dx); if (!e.cancelable || turning || !clear()) return void (first = null); begin(first.dx ? first.x : first.x + Math.sign(dx) * Math.min(12, Math.abs(dx))); s.path.push([0, first.t]); }      // a busy phone reports a quick swipe in one or two big steps, so it counts from where the finger came down
      if (s.going) return void (first.dx = dx);
      e.preventDefault(); const raw = t.clientX - s.x0, now = e.timeStamp; s.x = raw && next(raw < 0 ? 1 : -1) ? raw : raw * .22; put(box, s.x); for (const d in s.side) if (s.side[d]) put(s.side[d], s.x + d * s.w); s.path.push([raw, now]); while (s.path.length > 2 && now - s.path[0][1] > 90) s.path.shift(); s.raw = raw;
    };
    const up = e => { const q = e.type === 'touchend' && first && e.changedTouches[0], far = q ? q.clientX - first.x : 0, more = first?.dx || (Math.abs(far) > Math.abs(q ? q.clientY - first.y : 0) * 1.4 && e.timeStamp - first.t < 700 && clear() ? far : 0); first = null; if (!s) return void (Math.abs(more) > 40 && turn(more < 0 ? 1 : -1)); if (s.going) { if (Math.abs(more) > 40) s.then = (s.then || 0) + (more < 0 ? 1 : -1); return; } if (e.cancelable) e.preventDefault(); const z = e.type === 'touchend' && e.changedTouches[0]; if (z && Math.abs(z.clientX - s.x0 - (s.raw || 0)) > 6) { s.raw = z.clientX - s.x0; next(s.raw < 0 ? 1 : -1); s.path.push([s.raw, e.timeStamp]); } const [a, b] = [s.path[0], s.path.at(-1)], v = b && b[1] > a[1] ? (b[0] - a[0]) / (b[1] - a[1]) : 0, d = s.raw < 0 ? 1 : -1, f = -d * v; settle(e.type === 'touchend' && s.side[d] && (Math.abs(s.raw) > s.w * .33 && f > -.2 || f > .3 && Math.abs(s.raw) > 18) ? d : 0, v); };
    // heard on what is around the box, because a quick next swipe may start on the story that is still coming in or on the gap;
    // and on the touched words themselves once they have left the page, which is when their touches stop travelling up
    const loose = n => { const m = e => { if (!n.isConnected) move(e); }, u = e => { if (!n.isConnected) up(e); if (!e.touches.length) { n.removeEventListener('touchmove', m); for (const k of ['touchend', 'touchcancel']) n.removeEventListener(k, u); } }; n.addEventListener('touchmove', m, { passive: false }); for (const k of ['touchend', 'touchcancel']) n.addEventListener(k, u, { passive: false }); };
    const all = box.parentElement; all.addEventListener('touchstart', down, { passive: true }); all.addEventListener('touchmove', move, { passive: false }); all.addEventListener('touchend', up, { passive: false }); all.addEventListener('touchcancel', up);
    const turn = (d, then = 0) => { if (turning || !o.may()) return; begin(0); if (next(d)) { s.then = then; settle(d); } else end(); }; return { fling: turn };
  }
  const there = d => { const n = NR.cur + d; return NR.doc && n > 0 && n <= NR.doc.numPages && !NR.busyBar() ? n : 0; }, soonPage = n => [el('p', 'Page ' + n, 'soonPage')];
  // the new page is there at once if its picture and stories are ready; if not, its place holder stays for a moment
  const goPage = async d => { const n = NR.cur + d, done = NR.go(n); list.scrollTop = 0; await Promise.race([NR.pages[n - 1] ? done : NR.drawn, pause(900)]); };
  const turnPage = turner({ box: desk, go: goPage, may: () => NR.zoom <= 1.02 && !sheetEl.classList.contains('pick') && ed.hasAttribute('hidden'), beside(d) {
    const n = there(d); if (!n) return null; const p = NR.picOf(n), R = NR.pages[n - 1], g = sheetEl.cloneNode(false), c = el('canvas'); if (p) { c.width = p.c.width; c.height = p.c.height; c.getContext('2d', { alpha: false }).drawImage(p.c, 0, 0); g.style.height = sheetEl.offsetWidth * p.c.height / p.c.width + 'px'; g.append(c); } else g.append(...soonPage(n));
    if (p && R?.list.length) g.append(NR.board(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), R)); return [g]; } });
  const turnList = turner({ box: list, go: goPage, may: () => true, beside(d) { const n = there(d), R = NR.pages[n - 1]; if (!n) return null; if (!R) return soonPage(n); const ol = el('ol'); ol.append(...NR.rows(R)); lines(R, ol); return [el('h2', NR.counted(R)), ol]; } });
  const turnFlow = turner({ box: $('flowScroll'), go: goPage, may: () => true, beside(d) { const n = there(d), R = NR.pages[n - 1]; if (!n) return null; if (!R) return soonPage(n); const a = el('div', null, 'reading'); a.id = 'flowArt'; a.append(...NR.articles(R)); return [a]; } });
  const pageTurn = { fling: d => (NR.view === 'page' ? turnPage : NR.view === 'list' ? turnList : turnFlow).fling(d) };
  const goStory = d => Promise.race([NR.step(d), pause(1200)]), soonStory = s => s.page && !s.head ? soonPage(s.page) : null;
  turner({ box: $('read'), go: goStory, may: () => !!NR.showing?.s, beside(d) { const s = NR.beside(d); if (!s) return null; const a = el('div', null, 'reading'); a.append(...(soonStory(s) || NR.prose(Core.full(s, NR.words), s))); return [a]; } });
  turner({ box: $('shot'), go: goStory, may: () => !!NR.showing?.s && $('shot').scrollWidth <= $('shot').clientWidth + 2, beside(d) { const s = NR.beside(d); return s && (soonStory(s) || NR.photoOf(s)); } });

  /* ---------- a phone on its side: the story gets the whole screen and its buttons stand at the left ---------- */
  const lying = matchMedia('(orientation:landscape) and (max-height:520px)'), onSide = () => lying.matches; let forced = false;
  const upright = () => { forced = false; N.turn('free'); }, wideB = only(btn(null, () => { if (forced) return upright(); if (onSide()) return; forced = true; N.turn('side'); }), 'wide'); wideB.classList.remove('only'); wideB.textContent = 'Full screen'; wideB.id = 'wideB'; dlg.append(wideB);
  const roomy = () => { const full = dlg.open && onSide(); N.whole(full); dlg.classList.toggle('side', full); const f = !$('shot').hidden && at('#shot .cutout'); wideB.hidden = !dlg.open || onSide() || !f || f.offsetWidth < f.offsetHeight * 1.05; };
  NR.refit = () => { if (dlg.open && NR.mode === 'photo') NR.photoScale = NR.photoScale; }; NR.narrow = onSide; lying.addEventListener('change', () => { roomy(); NR.aiSay(); setTimeout(() => { NR.refit(); roomy(); }, 60); }); addEventListener('resize', () => { clearTimeout(roomT); roomT = setTimeout(() => { NR.refit(); roomy(); }, 120); }); let roomT = 0;
  NR.on('story', () => setTimeout(roomy)); NR.on('mode', () => { dlg.classList.remove('bare'); setTimeout(roomy); }); dlg.addEventListener('close', () => { dlg.classList.remove('bare'); if (forced) upright(); roomy(); });

  /* ---------- More: settings, with the dictionary, updates and help on top ---------- */
  NR.on('settings', P => {
    P.firstChild.textContent = 'More'; const row = (n, t, note, f) => { const b = icon(btn(null, f, 'line'), n), s = el('span', t); if (note) s.append(el('small', note)); b.append(s); return b; }, g = el('div'); g.id = 'moreTop';
    g.append(row('book', 'Dictionary', 'English and one more language', () => NR.panel('words')), row('update', 'Check for updates', 'You have version ' + self.APP, () => NR.checkUpdates()), row('voice', 'Voices for listening', 'Opens your phone’s text-to-speech settings', () => ask('voices').then(r => r.error && NR.snack('Open Settings on your phone and search for text-to-speech.'))), row('help', 'How to use', '', help), row('papers', 'Open-source parts', '', async () => { const t = el('pre', await (await fetch('Licences.txt')).text()); box('Open-source parts', t); })); P.firstChild.after(g);
  });
  const help = () => { const t = el('dl'); for (const [a, b] of [['Tap a story', 'It fills the screen as text. Choose Photo to see it as printed.'], ['Swipe sideways', 'Next or previous story, or page. The page number shows while you touch the page; tap it to see all pages.'], ['Turn the phone on its side', 'A story fills the whole screen. For a wide photo, the button in its corner does the same. Tap the photo to hide the buttons.'], ['Press and hold a word', 'Its meaning, Copy, Share and highlight colours. Drag the ends to select more.'], ['Tap a highlight', 'Change its colour or remove it.'], ['Spread two fingers, or tap twice', 'Zoom the printed page or a photo.'], ['Copy for AI Summary', 'Copies the story with a request. The arrow beside it has other requests, and sends it straight to an AI app.'], ['Summarise here', 'Writes the summary next to the story, with an AI service and your own key. Set it up under More, AI models.'], ['Listen', 'Goes on with the screen off. The buttons are on the lock screen.'], ['Share a PDF to this app', 'From WhatsApp, Gmail, Telegram or Files, and it opens here.']]) t.append(el('dt', a), el('dd', b)); box('How to use', t); };
  const sideBack = only(btn(null, () => NR.back()), 'back', 'Back'); sideBack.id = 'sideBack'; side.prepend(sideBack);

  /* ---------- Back, from the top down: what is open is closed, one at a time ---------- */
  function layer() {
    if ($('menu')) return NR.closeMenu; if ($('card')) return NR.closeMeaning; const d = [...document.querySelectorAll('dialog[open]')].filter(x => x !== dlg).at(-1); if (d) return () => d.close();
    if (dlg.open) return !$('adj').hidden ? () => $('adjBtn').click() : dlg.classList.contains('bare') && NR.mode === 'photo' && !onSide() ? () => { dlg.classList.remove('bare'); NR.refit(); } : forced ? upright : () => dlg.close(); if (sheetEl.classList.contains('pick')) return () => NR.pickMode(false); if (NR.busyBar()) return () => NR.keyed('Escape'); if (NR.open === 'words') return () => NR.panel('more-p'); if (NR.open) return () => NR.panel(null); if (NR.doc && $('start').hidden) return papers; return null;
  }
  NR.back = () => { const f = layer(); if (f) f(); return !!f; };
  let was = null, soon = 0; NR.phoneBars = () => N.bars(dlg.open ? dlg.dataset.bg === 'night' : NR.dark());
  const settle = () => { soon = 0; const can = !!layer(); if (can !== was) N.canGoBack(was = can); here(); B.classList.toggle('job', NR.busyBar() || sheetEl.classList.contains('pick')); NR.phoneBars(); }, watch = new MutationObserver(() => { soon = soon || setTimeout(settle, 30); });
  for (const n of [side, $('start'), $('adj'), $('bar')]) watch.observe(n, { attributeFilter: ['hidden'] }); watch.observe(dlg, { attributeFilter: ['open', 'data-bg'], childList: true }); watch.observe(B, { childList: true }); watch.observe(sheetEl, { attributeFilter: ['class'] });
  new MutationObserver(L => { for (const m of L) for (const d of m.addedNodes) if (d.matches?.('dialog.box') && d.querySelector('textarea')) d.classList.add('full'); }).observe(B, { childList: true });      // a long form uses the whole screen
  addEventListener('focusin', e => N.typing(/INPUT|TEXTAREA/.test(e.target.tagName))); addEventListener('focusout', () => N.typing(false));

  library(); settle();
}
