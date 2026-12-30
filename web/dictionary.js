/* The dictionary you see: click a word in a story for its meaning, in English and in one more language, and hear it.
   The words themselves are found by words.js. Nothing here uses the internet. */
{
  const LANG = [['ta', 'Tamil', 'தமிழ்'], ['hi', 'Hindi', 'हिन्दी'], ['te', 'Telugu', 'తెలుగు'], ['ml', 'Malayalam', 'മലയാളം'], ['bn', 'Bengali', 'বাংলা'], ['mr', 'Marathi', 'मराठी'], ['ur', 'Urdu', 'اردو']], langName = c => LANG.find(l => l[0] === c)?.[1];
  const KIND = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb', p: 'preposition', c: 'conjunction', o: 'pronoun', d: 'determiner', x: 'helping verb', i: 'interjection', b: 'short form' };
  const set = () => ({ lang: '', open: 'click', aloud: false, ...store.get('nr:dict', {}) }), keep = o => store.set('nr:dict', { ...set(), ...o });
  const icon = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', true); p.setAttribute('d', 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11'); s.append(p); return s; };
  // the language of the paper's own script, for papers in Hindi, Tamil and so on
  const SCRIPT = [[/[\u0900-\u097f]/, 'hi'], [/[\u0b80-\u0bff]/, 'ta'], [/[\u0c00-\u0c7f]/, 'te'], [/[\u0d00-\u0d7f]/, 'ml'], [/[\u0980-\u09ff]/, 'bn'], [/[\u0600-\u06ff]/, 'ur']], script = w => { const c = SCRIPT.find(([re]) => re.test(w))?.[1]; return c === 'hi' && (set().lang === 'mr' || /^mar/.test(NR.fix?.lang || '')) ? 'mr' : c; };

  /* ---------- look a word up and show it in `host` ---------- */
  let turn = 0;
  async function show(host, raw, near = {}) {
    const me = ++turn, w = Words.clean(raw), own = script(w), lang = own || set().lang; host.classList.add('def'); if (!w) return host.replaceChildren(el('p', 'Type a word, or click one in a story.'));
    const slow = setTimeout(() => { if (me === turn) host.replaceChildren(el('p', 'Opening the dictionary…')); }, 120);
    try { await Promise.all(['en', lang].filter(Boolean).map(Words.load)); } catch (e) { console.error(e); clearTimeout(slow); if (me === turn) host.replaceChildren(el('p', 'The dictionary couldn’t be opened. Close the reader and open it again.')); return; }
    clearTimeout(slow); if (me !== turn) return; const out = [], again = (word, text, cls) => btn(text, () => host.look(word), cls);
    if (own) { const E = Words.back(own, w); out.push(say(w, own), el('h3', 'In English')); out.push(E.length ? put(el('p'), ...E.flatMap((e, i) => [i ? ', ' : null, again(e, e, 'quiet')])) : el('p', 'No meaning was found for “' + w + '”. Try its basic form.')); return host.replaceChildren(...out.filter(Boolean)); }
    const found = Words.words(w, lang ? ['en', lang] : ['en']); remember(w, found.length); out.push(say(w, 'en'));
    const p = near.after ? Words.phrase(near.before, w, near.after, lang ? ['en', lang] : ['en']) : ''; if (p) out.push(put(el('p'), 'In this sentence: ', again(p, p, 'chip')));
    if (!found.length) out.push(el('p', 'No meaning was found for “' + w + '”.' + (/^\p{Lu}/u.test(w) ? ' It may be a name.' : /^[a-z]{1,4}$/.test(w) ? ' It may be part of a longer word.' : '')));
    if (found.length) {      // English first, then the second language
      out.push(el('h3', 'English')); let room = lang ? 2 : 3; for (const f of found.slice(0, 3)) { out.push(...english(f, w, found.length > 1, room)); room = lang ? 1 : 3; }
      if (lang) { const got = found.map(f => [f, Words.other(lang, f.word, w)]).filter(g => g[1].length); const h = el('h3', langName(lang) + ' · ' + LANG.find(l => l[0] === lang)[2]), first = got[0]?.[1][0].meaning.split(/[,;]/)[0]; if (first && NR.canSay?.(lang)) { const b = btn(null, () => NR.sayWord(first, lang), 'quiet'); b.append(icon()); b.setAttribute('aria-label', 'Hear “' + first + '” in ' + langName(lang)); b.title = 'Hear it in ' + langName(lang); h.append(b); } out.push(h); if (!got.length) out.push(el('p', 'There is no ' + langName(lang) + ' meaning for this word.')); for (const [f, S] of got.slice(0, 2)) out.push(...own2(S, lang, got.length > 1 ? f : null)); }
    }
    if (!lang) out.push(chooser(() => host.look(raw, near)));
    out.push(put(el('p'), Object.assign(btn('Find “' + w + '” in my papers', () => { close(); if ($('dlg').open) $('dlg').close(); NR.panel('find'); $('q').value = w; NR.search(); }), { className: 'quiet' }))); host.replaceChildren(...out.filter(Boolean)); host.scrollTop = 0;
  }
  function english(f, w, named, room) {      // room: how many meanings to show before “More meanings”
    const S = Words.fit(Words.read('en', f.word)?.senses || [], w), out = [], list = el('ol'); if (f.note) out.push(el('p', f.note.replace('“' + f.word + '”', '“' + (S[0]?.word || f.word) + '”') + '.')); else if (named && f.word !== w.toLowerCase()) out.push(el('p', f.word)); let kind = ''; if (!S.length) return out;
    const items = S.map(s => { const li = el('li'); if (s.kind !== kind) li.append(el('em', (KIND[s.kind] || s.kind) + '  ')); kind = s.kind; li.append(s.meaning); if (s.example) li.append(el('div', '“' + s.example + '”', 'ex')); if (s.like) li.append(el('div', 'Similar: ' + s.like, 'ex')); return li; });
    list.append(...items.slice(0, room)); out.push(list); if (items.length > room) out.push(Object.assign(btn('More meanings', e => { list.append(...items.slice(room)); e.target.remove(); }), { className: 'quiet' })); return out;
  }
  function own2(S, lang, f) {
    const out = []; if (f) out.push(el('p', f.word, 'sub')); for (const s of S.slice(0, 5)) { const p = el('p'); if (s.kind) p.append(el('em', s.kind + '  ')); const o = el('span', s.meaning, 'own'); o.lang = lang; if (lang === 'ur') o.dir = 'rtl'; p.append(o); if (s.example) p.append(el('em', '  ' + s.example)); out.push(p); }
    return out;
  }
  // the speaker buttons
  function say(w, l) {
    const r = el('div', null, 'say'), go = slow => async () => { if (!await NR.sayWord(w, l, slow)) r.replaceChildren(el('p', 'This computer has no voice for ' + (l === 'en' ? 'English' : langName(l)) + '. In Windows, add one under Settings, Time & language, Speech.')); }, a = btn(null, go(false)), b = btn('Slowly', go(true)); a.append(icon(), 'Hear it'); r.append(a, b);
    if (l !== 'en' && !NR.canSay?.(l)) return null; return r;
  }
  function chooser(then) { const s = choice([['', 'Choose a language'], ...LANG.map(l => [l[0], l[1] + ' · ' + l[2]])], ''), l = field('Also show the meaning in', s); l.classList.add('add'); l.style.marginTop = '16px'; s.onchange = () => { keep({ lang: s.value }); then(); if (NR.open === 'words') panel(); }; return l; }

  /* ---------- the card beside the word ---------- */
  let card = null, from = null;
  const light = r => { if (!self.CSS?.highlights) return; CSS.highlights.delete('word'); if (r) CSS.highlights.set('word', new Highlight(r)); };
  function close() { if (!card) return; turn++; card.remove(); card = null; from = null; light(null); }
  function open(raw, near = {}, range = null) {
    close(); store.set('nr:dict-used', true); $('hint').hidden = true; card = el('div', null, 'paper'); card.id = 'card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Meaning'); card.dataset.bg = $('dlg').dataset.bg || 'white';
    const f = el('form'), i = input(raw ? Words.clean(raw) : ''), x = btn('Close', close), body = el('div'); i.setAttribute('aria-label', 'Word'); i.placeholder = 'Type a word'; i.spellcheck = false; i.autocomplete = 'off'; f.append(i, x); f.onsubmit = e => { e.preventDefault(); body.look(i.value); }; card.append(f, body);
    body.look = (w, n) => { i.value = Words.clean(w); show(body, w, n).then(place); }; ($('dlg').open ? $('dlg') : document.body).append(card); from = range; light(range); place(); if (raw) body.look(raw, near); else { show(body, ''); i.focus(); } if (raw && set().aloud) NR.sayWord(Words.clean(raw), script(raw) || 'en');
  }
  function place() {      // under the word if there is room, else above it; at the bottom on a phone
    if (!card) return; const s = card.style, w = card.offsetWidth, h = card.offsetHeight, r = from?.getClientRects()[0]; s.left = s.top = s.bottom = ''; if (innerWidth < 700) { s.left = (innerWidth - w) / 2 + 'px'; s.bottom = '8px'; return; }
    if (!r) { s.left = (innerWidth - w) / 2 + 'px'; s.top = Math.max(12, innerHeight * .18) + 'px'; return; }
    s.left = Math.max(10, Math.min(innerWidth - w - 10, r.left - 24)) + 'px'; const below = innerHeight - r.bottom - 14, above = r.top - 14; if (h <= below || below >= above) { s.top = r.bottom + 8 + 'px'; s.maxHeight = Math.max(200, below) + 'px'; } else { s.bottom = innerHeight - r.top + 8 + 'px'; s.maxHeight = Math.max(200, above) + 'px'; }
  }
  NR.dictionary = () => card ? close() : $('dlg').open ? open('') : (NR.panel('words'), $('words').querySelector('input')?.focus());

  // the word under the mouse, with the words around it
  const WORD = /[\p{L}\p{M}\p{N}]+(?:[’'&/.-][\p{L}\p{M}\p{N}]+)*/gu;
  function under(e) {
    const at = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : (q => q && { startContainer: q.offsetNode, startOffset: q.offset })(document.caretPositionFromPoint?.(e.clientX, e.clientY)); if (at?.startContainer?.nodeType !== 3) return null;
    const block = at.startContainer.parentElement.closest('p,h2,h3,h4,li,td,div'), w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), N = []; let len = 0, pos = 0; while (w.nextNode()) { if (w.currentNode === at.startContainer) pos = len + at.startOffset; N.push([w.currentNode, len]); len += w.currentNode.length; }
    const text = N.map(n => n[0].data).join(''), all = [...text.matchAll(WORD)], k = all.findIndex(m => m.index <= pos && pos <= m.index + m[0].length); if (k < 0) return null; const spot = i => { let q = N.length - 1; while (q > 0 && N[q][1] > i) q--; return [N[q][0], i - N[q][1]]; }, r = document.createRange(), a = all[k].index, z = a + all[k][0].length;
    r.setStart(...spot(a)); const end = spot(z - 1); r.setEnd(end[0], end[1] + 1); if (![...r.getClientRects()].some(b => e.clientX > b.left - 3 && e.clientX < b.right + 3 && e.clientY > b.top - 3 && e.clientY < b.bottom + 3)) return null;
    // words on either side, as long as only a space parts them
    const side = (d, n) => { const o = []; for (let i = k; o.length < n; i += d) { const p = all[Math.min(i, i + d)], q = all[Math.max(i, i + d)]; if (!p || !q || !/^[\s-]+$/.test(text.slice(p.index + p[0].length, q.index))) break; o.push(all[i + d][0]); } return d < 0 ? o.reverse() : o; }; return { word: all[k][0], range: r, before: side(-1, 3), after: side(1, 3) };
  }
  for (const host of [$('read'), $('flowScroll')]) {
    const look = e => { if (e.target.closest('button,summary,a,select,input')) return; const s = getSelection(); if (e.type === 'click' && !s.isCollapsed) return; const u = under(e); if (!u) return close(); open(u.word, u, u.range); };
    host.addEventListener('click', e => { if (e.detail > 1) return; set().open === 'click' ? look(e) : close(); }); host.addEventListener('dblclick', e => { if (set().open === 'double') look(e); });
    let y = 0; host.addEventListener('scroll', () => { if (!card || !from) { y = host.scrollTop; return; } const r = from.getClientRects()[0], b = host.getBoundingClientRect(); if (!r || r.bottom < b.top || r.top > b.bottom) close(); else place(); }, { passive: true });
  }
  addEventListener('keydown', e => { if (card && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }, true); addEventListener('resize', place);
  document.addEventListener('mousedown', e => { if (card && !card.contains(e.target) && !e.target.closest('#read,#flowScroll')) close(); });
  for (const w of ['closed', 'story', 'turn', 'mode', 'view']) NR.on(w, close); 
  const ready = self.requestIdleCallback || (f => setTimeout(f, 500));      // have the words at hand before the first click
  NR.on('story', () => { $('hint').hidden = store.get('nr:dict-used', false); ready(() => { for (const c of ['en', set().lang]) if (c) Words.load(c).catch(() => { }); }); });

  /* ---------- the Dictionary panel ---------- */
  const recent = () => store.get('nr:words', []), remember = (w, ok) => { if (ok) store.set('nr:words', [w, ...recent().filter(q => q.toLowerCase() !== w.toLowerCase())].slice(0, 40)); if (NR.open === 'words') list(); };
  let last = ''; const list = () => { const h = $('lately'), L = recent(); if (!h) return; h.replaceChildren(...(L.length ? [el('h3', 'Words you looked up'), put(el('div', null, 'chips'), ...L.map(w => btn(w, () => $('words').look(w)))), Object.assign(btn('Clear this list', () => { store.set('nr:words', []); list(); }), { className: 'quiet' })] : [])); };
  function panel() {
    const P = $('words'), i = input(last, 'search'), body = el('div'), s = choice([['', 'English only'], ...LANG.map(l => [l[0], l[1] + ' · ' + l[2]])], set().lang), o = choice([['click', 'One click'], ['double', 'A double-click']], set().open), l = el('div'); l.id = 'lately'; i.placeholder = 'Type a word'; i.setAttribute('aria-label', 'Word'); i.spellcheck = false; body.style.marginTop = '14px';
    body.look = P.look = (w, n) => { last = i.value = Words.clean(w); show(body, w, n); }; i.onkeydown = e => { if (e.key === 'Enter') body.look(i.value); }; let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { if (i.value.trim().length > 1) { last = i.value; show(body, i.value); } }, 450); }; i.onchange = null;
    s.onchange = () => { keep({ lang: s.value }); if (i.value) show(body, i.value); }; o.onchange = () => keep({ open: o.value });
    P.replaceChildren(el('h2', 'Dictionary'), i, body, l, el('h3', 'Settings'), field('Second language', s), field('Open a word in a story with', o), tick('Say the word when I open it', set().aloud, v => keep({ aloud: v })), Object.assign(btn('About these dictionaries', about), { className: 'quiet' })); if (last) show(body, last); else show(body, ''); list();
  }
  NR.on('panel', p => { if (p === 'words') panel(); });
  function about() {
    box('About these dictionaries', el('p', 'They are built in and work without the internet. A word can have a meaning that isn’t listed, so read the sentence too.'), el('p', 'English: WordNet 3.1, copyright 2011 by Princeton University, with extra words written for this app.'),
      el('p', 'Hindi, Tamil, Telugu, Bengali, Marathi and Urdu: the Langle dictionaries, made from Wiktionary and Wikidata. Some of their meanings were written by AI. Licence: CC BY-SA 4.0.'), el('p', 'Malayalam: the Olam English-Malayalam dictionary by Kailash Nadh and contributors. Licence: Open Database License (ODbL).'), el('p', 'Voices come from Windows. For more, open Windows Settings, then Time & language, then Speech.'));
  }
}
