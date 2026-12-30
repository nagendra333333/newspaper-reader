/* What you can do with selected text: select words in a story and right-click them for Meaning, Copy and Highlight.
   Highlights are kept by their words, so they are found again whenever the same story is opened. */
{
  const COLOURS = [['Yellow', '#ffdf3d'], ['Green', '#9be58b'], ['Blue', '#9fd0ff'], ['Pink', '#ffb0d0'], ['Orange', '#ffc078'], ['Purple', '#d3b5ff']], MOST = 5;
  const WORD = /[\p{L}\p{M}\p{N}]+(?:[’'&/.-][\p{L}\p{M}\p{N}]+)*/gu, hosts = [$('read'), $('flowScroll')];

  /* ---------- text and places in it ---------- */
  const nodes = block => { const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), N = []; let len = 0; while (w.nextNode()) { N.push([w.currentNode, len]); len += w.currentNode.length; } return N; };
  // letters a to z of a block, as a range
  function part(block, a, z) { const N = nodes(block), spot = i => { let q = N.length - 1; while (q > 0 && N[q][1] > i) q--; return [N[q][0], i - N[q][1]]; }, r = document.createRange(), e = spot(z - 1); r.setStart(...spot(a)); r.setEnd(e[0], e[1] + 1); return r; }
  const offset = (block, node, at) => { const r = document.createRange(); r.selectNodeContents(block); r.setEnd(node, at); return r.toString().length; };
  const articleOf = node => { const e = node.nodeType === 1 ? node : node.parentElement; return e.closest('#art,#flowArt article'); }, blocks = art => [...art.querySelectorAll('h2,h3,p,td')].filter(b => !b.matches('.meta,.photo'));
  const selected = host => { const s = getSelection(); if (!s.rangeCount || s.isCollapsed || !s.toString().trim()) return null; const r = s.getRangeAt(0); return host.contains(r.commonAncestorContainer) ? r : null; };

  // for Meaning: the selected words, made whole, with the words around them
  function words(r) {
    const node = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer, block = node.closest('p,h2,h3,h4,li,td,div'), text = block.textContent, from = offset(block, r.startContainer, r.startOffset), to = from + r.toString().length;
    const all = [...text.matchAll(WORD)], got = all.map((m, i) => i).filter(i => all[i].index < to && all[i].index + all[i][0].length > from); if (!got.length || got.length > MOST || to > text.length) return null;
    const a = got[0], z = got.at(-1), start = all[a].index, end = all[z].index + all[z][0].length;
    const side = (k, d) => { const o = []; for (let i = k; o.length < 3; i += d) { const p = all[Math.min(i, i + d)], q = all[Math.max(i, i + d)]; if (!p || !q || !/^[\s-]+$/.test(text.slice(p.index + p[0].length, q.index))) break; o.push(all[i + d][0]); } return d < 0 ? o.reverse() : o; };
    return { word: text.slice(start, end).replace(/\s+/g, ' '), range: part(block, start, end), near: got.length === 1 ? { before: side(a, -1), after: side(z, 1) } : {} };
  }
  // for Highlight: the selected letters of each paragraph
  function pieces(r) {
    const art = articleOf(r.startContainer); if (!art) return null; const out = [];
    for (const b of blocks(art)) { if (!r.intersectsNode(b)) continue; const t = b.textContent; let a = b.contains(r.startContainer) ? offset(b, r.startContainer, r.startOffset) : 0, z = b.contains(r.endContainer) ? offset(b, r.endContainer, r.endOffset) : t.length; while (a < z && /\s/.test(t[a])) a++; while (z > a && /\s/.test(t[z - 1])) z--; if (z > a) out.push({ b, a, z }); }
    return out.length ? { art, list: out } : null;
  }

  /* ---------- highlights ---------- */
  let lights = []; const load = async () => { lights = (await DB.all('lights') || []).filter(l => l?.q && typeof l.q === 'string' && typeof l.p === 'string' && /^#[0-9a-f]{6}$/i.test(l.c)); }, ready = load().catch(() => { });
  // which story an article on the screen is
  function story(art) {
    const c = art.id === 'art' ? NR.story() : (s => s && Core.full(s, NR.words))(NR.pages[NR.cur - 1]?.list[[...$('flowArt').children].indexOf(art)]); if (!c) return null;
    const p = c.paper || NR.paper, n = c.pages?.[0] || NR.showing?.n || NR.cur; return p?.key ? { key: p.key, file: p.file, paper: p.title, date: p.date, n, title: c.title, sid: n + '|' + c.title.slice(0, 60) } : null;
  }
  // where a highlight is now: its words with the letters around them; if they are there twice, the place nearest to where it was
  function find(l, art, own) {
    let best = null, low = Infinity; const add = (b, a, k, near) => { const v = near + Math.abs(k * 1e4 + a - l.o); if (v < low) { low = v; best = { l, b, a, z: a + l.q.length }; } };
    blocks(art).forEach((b, k) => { const t = b.textContent, w = l.p + l.q; for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) { const a = i + l.p.length; add(b, a, k, l.p || !i ? t.startsWith(l.e, a + l.q.length) ? 0 : 1e8 : 2e8); } if (own && l.q.length > 12) { const i = t.indexOf(l.q); if (i >= 0) add(b, i, k, 3e8); } }); return best;
  }
  // the highlights in an article; a story whose headline or box was corrected keeps those whose words it still has
  const here = art => { const s = story(art); return s ? lights.filter(l => l.key === s.key && (l.sid === s.sid || l.n === s.n && (l.p + l.q).length > 24)).map(l => find(l, art, l.sid === s.sid)).filter(Boolean) : []; };
  const nameOf = c => 'hl-' + c.slice(1), rules = el('style'), known = new Set(); document.head.append(rules);
  const dark = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return r * .3 + g * .59 + b * .11 < 130; };
  function rule(c) { if (known.has(c)) return; known.add(c); rules.append('::highlight(' + nameOf(c) + '){background-color:' + c + ';color:' + (dark(c) ? '#fff' : '#161816') + '}\n'); }
  function paint() {
    if (!self.CSS?.highlights) return; const by = {}; for (const art of [NR.showing && $('art'), ...(NR.view === 'flow' ? $('flowArt').children : [])]) if (art) for (const f of here(art)) (by[f.l.c] = by[f.l.c] || []).push(part(f.b, f.a, f.z));
    for (const c of known) if (!by[c]) CSS.highlights.delete(nameOf(c)); for (const c in by) { rule(c); CSS.highlights.set(nameOf(c), new Highlight(...by[c])); }
  }
  // colour the pieces, or clear them when c is empty; an older highlight keeps the parts that stick out
  async function colour(sel, c) {
    const s = story(sel.art); if (!s) return; const old = here(sel.art), all = blocks(sel.art), add = (b, a, z, k) => { const t = b.textContent; if (!t.slice(a, z).trim()) return; const l = { ...s, id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), q: t.slice(a, z), p: t.slice(Math.max(0, a - 24), a), e: t.slice(z, z + 24), o: all.indexOf(b) * 1e4 + a, c: k, at: Date.now() }; lights.push(l); return DB.put('lights', l.id, l); }, jobs = [];
    for (const { b, a, z } of sel.list) { for (const o of old) if (o.b === b && o.a < z && o.z > a && lights.includes(o.l)) { lights = lights.filter(l => l !== o.l); jobs.push(DB.del('lights', o.l.id)); if (o.a < a) jobs.push(add(b, o.a, a, o.l.c)); if (o.z > z) jobs.push(add(b, z, o.z, o.l.c)); } if (c) jobs.push(add(b, a, z, c)); }
    paint(); await Promise.all(jobs); NR.tell('saved');
  }
  Object.assign(NR, { lights: () => lights, dropLights: async ids => { lights = lights.filter(l => !ids.includes(l.id)); for (const i of ids) await DB.del('lights', i); paint(); NR.tell('saved'); }, loadLights: async () => { await load(); paint(); } });
  for (const w of ['story', 'parts', 'flowed', 'closed']) NR.on(w, () => ready.then(paint));

  /* ---------- the right-click menu ---------- */
  let menu = null, choosing = false; const shut = () => { choosing = false; menu?.remove(); menu = null; };
  const picking = () => { if (!choosing) return false; try { return menu.querySelector('input').matches(':open'); } catch (e) { return true; } };      // the colour window is open
  function under(e, host) {                            // a highlight under the mouse when nothing is selected
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY), art = at && host.contains(at.startContainer) && articleOf(at.startContainer); if (!art) return null;
    for (const f of here(art)) if ([...part(f.b, f.a, f.z).getClientRects()].some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return { art, list: [f], on: f.l }; return null;
  }
  // e: the right-click, or on a phone nothing: there the menu is a panel at the bottom, shown when a finger has selected something
  function ask(e, host) {
    shut(); const r = selected(host), sel = r ? pieces(r) : under(e, host); if (!r && !sel) return; e.preventDefault(); NR.closeMeaning?.(); store.set('nr:meaning-used', true); $('hint').hidden = true; const text = r ? getSelection().toString().trim() : sel.on.q, w = r && words(r);
    menu = el('div', null, 'paper'); menu.id = 'menu'; menu.setAttribute('role', 'menu'); menu.dataset.bg = $('dlg').dataset.bg || 'white';
    const item = (t, act) => { const b = btn(t, () => { shut(); act(); }); b.setAttribute('role', 'menuitem'); menu.append(b); return b; };
    if (r) { const m = item('Meaning', () => { getSelection().removeAllRanges(); NR.meaning(w.word, w.near, w.range); }); if (!w) { m.disabled = true; m.append(el('small', 'Select one word or a short phrase')); } } item('Copy', () => putText(text).then(() => NR.copied?.())); if (ON_PHONE) item('Share', () => NR.share(text));
    if (sel) {
      const row = el('div', null, 'colours'), go = c => { shut(); getSelection().removeAllRanges(); colour(sel, c); }, had = here(sel.art).filter(f => sel.list.some(q => q.b === f.b && q.a < f.z && q.z > f.a)); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Highlight');
      for (const [name, c] of COLOURS) { const b = btn(null, () => go(c)); b.style.background = c; b.title = name; b.setAttribute('aria-label', 'Highlight in ' + name.toLowerCase()); b.setAttribute('role', 'menuitem'); if (had.some(f => f.l.c === c)) b.setAttribute('aria-pressed', true); row.append(b); }
      const any = input(store.get('nr:colour', '#7fe3d8'), 'color'); any.title = 'Any other colour'; any.setAttribute('aria-label', 'Highlight in any other colour'); any.onclick = k => { if (NR.pickColour) { k.preventDefault(); shut(); return NR.pickColour(store.get('nr:colour', '#7fe3d8'), c => { store.set('nr:colour', c); go(c); }); } choosing = true; }; any.onchange = () => { store.set('nr:colour', any.value); go(any.value); }; row.append(any); menu.append(el('span', 'Highlight', 'label'), row); if (had.length) item('Remove highlight', () => { getSelection().removeAllRanges(); colour(sel, ''); });
    }
    menu.onkeydown = k => { if (k.key === 'Escape') return; k.stopPropagation(); const L = [...menu.querySelectorAll('button:not(:disabled),input')], i = L.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[k.key]; if (d) { k.preventDefault(); L[i < 0 && d < 0 ? L.length - 1 : (i + d + L.length) % L.length].focus(); } };
    // one row is lit at a time: the one under the mouse, or the one reached with the arrow keys
    menu.tabIndex = -1; const lit = t => { if (!picking() && document.activeElement !== t) t.focus({ preventScroll: true }); }; menu.onpointermove = k => lit(k.target.closest('button,input') || menu); menu.onpointerleave = () => lit(menu); menu.oncontextmenu = k => k.preventDefault();
    ($('dlg').open ? $('dlg') : document.body).append(menu); const q = (r || part(sel.list[0].b, sel.list[0].a, sel.list[0].z)).getBoundingClientRect(), x = e.clientX || q.left, y = e.clientY || q.bottom; if (ON_PHONE) { menu.on = !r; menu.onmousedown = k => k.preventDefault(); return NR.tell('menu', q); } menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px'; menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px'; (e.button === 2 ? menu : menu.querySelector('button:not(:disabled)')).focus({ preventScroll: true });
  }
  if (!ON_PHONE) for (const host of hosts) { host.addEventListener('contextmenu', e => ask(e, host)); host.addEventListener('scroll', shut, { passive: true }); }
  else {      // press and hold selects a word; the menu comes when the finger is lifted, and again when the ends of the selection were moved
    let t = 0, down = false; const none = { preventDefault() { } }, later = () => { clearTimeout(t); t = setTimeout(() => { if (down) return; const host = hosts.find(h => h.offsetParent && selected(h)); if (host) ask(none, host); else if (menu && !menu.on) shut(); }, 200); };
    document.addEventListener('selectionchange', later); addEventListener('touchstart', e => { down = true; }, { capture: true, passive: true }); for (const w of ['touchend', 'touchcancel']) addEventListener(w, () => { down = false; later(); }, { capture: true, passive: true });
    for (const host of hosts) { host.addEventListener('contextmenu', e => { if (selected(host)) later(); }); host.addEventListener('scroll', () => { if (menu?.on) shut(); else later(); }, { passive: true }); host.addEventListener('click', e => { if (getSelection().isCollapsed && !e.target.closest('button,summary') && under(e, host)) ask(e, host); }); }
  }
  NR.closeMenu = () => { if (!menu) return false; getSelection().removeAllRanges(); shut(); return true; };
  addEventListener('keydown', e => { if (menu && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } }, true); addEventListener('resize', shut); addEventListener('blur', () => { if (!choosing) shut(); }); document.addEventListener('mousedown', e => { if (menu && !menu.contains(e.target)) shut(); });
  for (const w of ['closed', 'story', 'turn', 'mode', 'view']) NR.on(w, shut);
}
