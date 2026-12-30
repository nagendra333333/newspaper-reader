/* Corrections: the story-box editor on the page, and joining a story to the part that continues elsewhere.
   They are kept for each paper and used every time it is opened. The rules are in core.js (build, correct, relink). */
{
  const NS = 'http://www.w3.org/2000/svg', bar = $('bar'), ed = $('ed'), sheet = $('sheet');
  const copy = o => structuredClone(o || []), R = () => NR.pages[NR.cur - 1], bound = bs => bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
  const boxOf = s => s.made ? s.made.clip : Core.boxOf(s), round = b => ({ x0: +b.x0.toFixed(1), y0: +b.y0.toFixed(1), x1: +b.x1.toFixed(1), y1: +b.y1.toFixed(1) });
  const place = s => ({ n: s.page, box: round(Core.boxOf(s)) });      // how a story is found again later

  const Tap = ON_PHONE ? 'Tap' : 'Click', tap = Tap.toLowerCase();

  /* ---------- the bar above the page ---------- */
  function say(text, ...buttons) { bar.hidden = !text; bar.replaceChildren(el('span', text), ...buttons); }

  /* ---------- editing ---------- */
  let on = false, picked = new Set(), tool = '', undo = [], act = null, flash = '';
  function start() { if (NR.view !== 'page') NR.setView('page'); NR.pickMode(false); stopLink(); on = true; undo = []; picked.clear(); tool = ''; $('edit').setAttribute('aria-pressed', true); ed.toggleAttribute('hidden', false); $('ov').style.visibility = 'hidden'; paint(); }
  function stop() { if (!on) return; on = false; $('edit').setAttribute('aria-pressed', false); ed.toggleAttribute('hidden', true); $('ov').style.visibility = ''; say(''); NR.mark(); }
  $('edit').onclick = () => on ? stop() : start();
  NR.on('closing', () => { stop(); stopLink(); }); NR.on('view', v => { if (v !== 'page') stop(); });
  NR.on('turn', () => { if (on) { picked.clear(); undo = []; tool = ''; ed.replaceChildren(); } }); NR.on('page', () => { if (on) paint(); });

  // every change goes through here: f gets the page's own copies of made and gone
  function change(f) {
    const n = NR.cur, was = { made: copy(NR.fix.made[n]), gone: copy(NR.fix.gone[n]) }, now = { made: NR.fix.made[n] || [], gone: NR.fix.gone[n] || [] }; now.made = [...now.made]; now.gone = [...now.gone];
    if (f(now) === false) return; undo.push(was); set(n, now);
  }
  function set(n, v) { for (const k of ['made', 'gone']) if (v[k].length) NR.fix[k][n] = v[k]; else delete NR.fix[k][n]; NR.saveFix(); NR.correct(n); picked.clear(); tool = ''; paint(); }
  // a found story as a drawn one: its own words only, inside its outline
  const drawn = s => s.made ? copy(s.made) : { rects: Core.shapes(s).map(([b]) => round({ x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 })), clip: round(Core.boxOf(s)) };
  const drop = (now, s) => { if (s.made) now.made = now.made.filter(m => m !== s.made); else now.gone.push(round(Core.boxOf(s))); };
  const fits = m => !!Core.build(R().P, m);

  function resize(s, b) {
    const m = drawn(s), c = m.clip, P = R().P; b = round({ x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(P.W, b.x1), y1: Math.min(P.H, b.y1) });
    if (b.y0 < c.y0) m.rects.push({ ...b, y1: c.y0 }); if (b.y1 > c.y1) m.rects.push({ ...b, y0: c.y1 }); if (b.x0 < c.x0) m.rects.push({ ...b, x1: c.x0 }); if (b.x1 > c.x1) m.rects.push({ ...b, x0: c.x1 });      // the new strips take every word in them
    m.clip = b; if (!fits(m)) return miss('There are no words left in that box.'); change(now => { drop(now, s); now.made.push(m); });
  }
  function draw(b) { const m = { rects: [round(b)], clip: round(b) }; if (!fits(m)) return miss('There are no words in that box.'); change(now => { now.made.push(m); }); }
  function merge() {
    const L = [...picked]; if (L.length < 2) { tool = 'merge'; return paint(); }
    const cut = (r, c) => ({ x0: Math.max(r.x0, c.x0), y0: Math.max(r.y0, c.y0), x1: Math.min(r.x1, c.x1), y1: Math.min(r.y1, c.y1) }), ms = L.map(drawn), rects = ms.flatMap(m => m.rects.map(r => cut(r, m.clip)).filter(r => r.x1 > r.x0 && r.y1 > r.y0));
    change(now => { for (const s of L) drop(now, s); now.made.push({ rects, clip: round(bound(ms.map(m => m.clip))) }); });
  }
  function split(s, dir, v) {
    const m = drawn(s), a = copy(m), b = copy(m); if (dir === 'across') { a.clip.y1 = v; b.clip.y0 = v; } else { a.clip.x1 = v; b.clip.x0 = v; }
    if (!fits(a) || !fits(b)) return miss('One side of that line has no words. ' + Tap + ' between two parts of the story.'); change(now => { drop(now, s); now.made.push(a, b); });
  }
  const remove = () => { const L = [...picked]; change(now => { for (const s of L) drop(now, s); }); };
  const miss = t => { flash = t; tool = ''; paint(); flash = ''; };

  function paint() {
    if (!on) return; const Q = R(); ed.replaceChildren(); if (!Q?.P) return say('This page is still being read. Editing starts when it’s ready.', btn('Done', stop, 'main'));
    const { W, H } = Q.P; ed.setAttribute('viewBox', `0 0 ${W} ${H}`); ed.setAttribute('preserveAspectRatio', 'none'); for (const s of [...picked]) if (!Q.list.includes(s)) picked.delete(s);
    for (const s of Q.list) rect(boxOf(s), (s.made ? 'made ' : '') + (picked.has(s) ? 'on' : ''));
    const one = picked.size === 1 ? [...picked][0] : null; if (one && !tool) handles(boxOf(one));
    const n = picked.size, tools = [btn(n > 1 ? 'Merge ' + n + ' stories' : 'Merge with…', merge), btn('Split across', () => { tool = 'across'; paint(); }), btn('Split down', () => { tool = 'down'; paint(); }), btn('Remove', remove)];
    tools.forEach((b, i) => { b.disabled = i === 0 || i === 3 ? !n : n !== 1; }); if (tool) tools[{ merge: 0, across: 1, down: 2 }[tool]].setAttribute('aria-pressed', true);
    const undoB = btn('Undo', () => { const w = undo.pop(); if (w) set(NR.cur, w); }), all = btn('Reset page', () => change(now => { now.made = []; now.gone = []; })); undoB.disabled = !undo.length; all.disabled = !(NR.fix.made[NR.cur] || NR.fix.gone[NR.cur]);
    say(flash || (tool === 'merge' ? 'Now ' + tap + ' the story to merge it with.' : tool === 'across' ? Tap + ' where the story should be cut from left to right.' : tool === 'down' ? Tap + ' where the story should be cut from top to bottom.' : n > 1 ? n + ' stories chosen.' : n ? 'Drag the squares to resize it.' + (ON_PHONE ? '' : ' Press Shift and click to choose more stories.') : Tap + ' a story to change it, or drag over a story that was missed.'), ...tools, undoB, all, btn('Done', stop, 'main'));
  }
  const shape = (tag, o, cls) => { const r = document.createElementNS(NS, tag); for (const k in o) r.setAttribute(k, o[k]); if (cls) r.setAttribute('class', cls); ed.append(r); return r; };
  const rect = (b, cls) => shape('rect', { x: b.x0, y: b.y0, width: Math.max(0, b.x1 - b.x0), height: Math.max(0, b.y1 - b.y0) }, cls);
  const unit = () => R().P.W / sheet.clientWidth;      // page units in one pixel of the screen
  const spots = b => { const X = (b.x0 + b.x1) / 2, Y = (b.y0 + b.y1) / 2; return { nw: [b.x0, b.y0], n: [X, b.y0], ne: [b.x1, b.y0], e: [b.x1, Y], se: [b.x1, b.y1], s: [X, b.y1], sw: [b.x0, b.y1], w: [b.x0, Y] }; };
  function handles(b) { const k = (ON_PHONE ? 9 : 6) * unit(); for (const [d, [x, y]] of Object.entries(spots(b))) shape('rect', { x: x - k, y: y - k, width: k * 2, height: k * 2 }, 'h').style.cursor = d + '-resize'; }

  const under = p => { let best = null, a = 1e12; for (const s of R()?.list || []) { const b = boxOf(s), z = (b.x1 - b.x0) * (b.y1 - b.y0), exact = Core.shapes(s).some(([q]) => p.x > q.x0 - 3 && p.x < q.x1 + 3 && p.y > q.y0 - 3 && p.y < q.y1 + 3); if (p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1 && (exact ? 0 : z) < a) { a = exact ? 0 : z; best = s; } } return best; };
  const px = e => { const r = sheet.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  ed.onpointerdown = e => {
    const p = NR.at(e); if (!p || e.button) return; e.preventDefault(); ed.setPointerCapture(e.pointerId); const one = picked.size === 1 && !tool ? [...picked][0] : null; act = { p, ...px(e), grab: '', s: one };
    if (one) { const k = (e.pointerType === 'mouse' ? 9 : 24) * unit(); for (const [d, [x, y]] of Object.entries(spots(boxOf(one)))) if (Math.abs(p.x - x) < k && Math.abs(p.y - y) < k) act.grab = d; }
  };
  const moved = (b, d, p) => ({ x0: d.includes('w') ? Math.min(p.x, b.x1 - 8) : b.x0, x1: d.includes('e') ? Math.max(p.x, b.x0 + 8) : b.x1, y0: d.includes('n') ? Math.min(p.y, b.y1 - 8) : b.y0, y1: d.includes('s') ? Math.max(p.y, b.y0 + 8) : b.y1 });
  ed.onpointermove = e => {
    const p = NR.at(e); if (!p) return;
    if (!act) { if ((tool === 'across' || tool === 'down') && picked.size === 1) { const b = boxOf([...picked][0]); ed.querySelector('line')?.remove(); shape('line', tool === 'across' ? { x1: b.x0, x2: b.x1, y1: p.y, y2: p.y } : { x1: p.x, x2: p.x, y1: b.y0, y2: b.y1 }); } return; }
    const q = px(e); act.moved = act.moved || Math.hypot(q.px - act.px, q.py - act.py) > 7; if (!act.moved || tool) return;
    if (act.grab) { ed.querySelectorAll('.h,.live').forEach(n => n.remove()); rect(moved(boxOf(act.s), act.grab, p), 'live on'); return; }
    const d = $('drag').style; d.left = Math.min(q.px, act.px) + 'px'; d.top = Math.min(q.py, act.py) + 'px'; d.width = Math.abs(q.px - act.px) + 'px'; d.height = Math.abs(q.py - act.py) + 'px'; $('drag').hidden = false;
  };
  ed.onpointercancel = () => { act = null; $('drag').hidden = true; paint(); };
  NR.twoFingers = start => { act = null; $('drag').hidden = true; if (on && !start) paint(); };      // the phone: two fingers zoom, so what one finger began is dropped
  ed.onpointerup = e => {
    const a = act, p = NR.at(e); act = null; $('drag').hidden = true; if (!a || !p) return;
    if (a.moved && a.grab) return resize(a.s, moved(boxOf(a.s), a.grab, p));
    if (a.moved && !tool) { const b = { x0: Math.min(a.p.x, p.x), y0: Math.min(a.p.y, p.y), x1: Math.max(a.p.x, p.x), y1: Math.max(a.p.y, p.y) }; return b.x1 - b.x0 < 12 || b.y1 - b.y0 < 8 ? paint() : draw(b); }
    if (a.grab) return; if (tool === 'across' || tool === 'down') { const [s] = picked, b = boxOf(s), v = tool === 'across' ? p.y : p.x, ok = tool === 'across' ? v > b.y0 && v < b.y1 : v > b.x0 && v < b.x1; return ok ? split(s, tool, +v.toFixed(1)) : miss(Tap + ' inside the chosen story.'); }
    const s = under(p); if (tool === 'merge') { if (!s || picked.has(s)) return; picked.add(s); return merge(); }
    if (!e.shiftKey && !e.ctrlKey) { const only = picked.size === 1 && picked.has(s); picked.clear(); if (s && !only) picked.add(s); } else if (s) picked.has(s) ? picked.delete(s) : picked.add(s); paint();
  };

  /* ---------- link continuation ---------- */
  let linking = null;
  const short = t => t.length > 60 ? t.slice(0, 57) + '…' : t;
  function link() {
    const c = NR.chain(NR.showing.s), tail = c.at(-1), head = c[0]; $('dlg').close(); stop(); if (NR.view !== 'page') NR.setView('page'); linking = { at: place(tail), head, title: Core.compose(head, NR.words).title };
    say(Tap + ' the part where “' + short(linking.title) + '” continues. Change the page first if it’s on another page.', btn('Cancel', stopLink)); const n = tail.turn && NR.pages.findIndex(q => q?.folio === tail.turn) + 1; if (n && n !== NR.cur) NR.go(n);
  }
  function stopLink() { if (!linking) return; linking = null; if (!on) say(''); }
  const same = (a, b) => a.n === b.n && Core.like(a.box, b.box) > .8, pair = (x, a, b) => same(x.a, a) && same(x.b, b);
  NR.tapped = s => {                                 // a story was clicked while linking
    if (!linking) return false; if (!s) { NR.tip('No story there. ' + Tap + ' a column of text, or draw the story with “Edit stories” first.', 5000); return true; }
    const F = NR.fix, tail = Core.seek(NR.pages.filter(Boolean), linking.at); if (!tail) { stopLink(); NR.tip('The first part of the story has changed. Open it and try again.'); return true; }
    if (NR.chain(tail).includes(s)) { NR.tip('That part already belongs to this story. ' + Tap + ' the part that comes next.', 4000); return true; }
    const a = linking.at, b = place(s); if (s.prev) unlink(s.prev, s, true); F.cuts = F.cuts.filter(x => !pair(x, a, b)); F.links = F.links.filter(x => !same(x.a, a) && !same(x.b, b)); F.links.push({ a, b }); NR.saveFix(); stopLink(); NR.relink(); NR.show(tail); NR.mark(); return true;
  };
  function unlink(a, b, quiet) { const F = NR.fix, x = place(a), y = place(b); F.links = F.links.filter(q => !pair(q, x, y)); F.cuts = [...F.cuts.filter(q => !pair(q, x, y)), { a: x, b: y }]; NR.saveFix(); if (!quiet) { NR.relink(); NR.show(a); NR.mark(); } }
  $('link').onclick = link; NR.busyBar = () => on || !!linking;      // a job on the page is waiting for a tap
  $('cut').onclick = () => { const c = NR.chain(NR.showing.s), a = c.at(-2), b = c.at(-1); if (a) unlink(a, b); };
  for (const what of ['story', 'parts']) NR.on(what, q => { const c = q.s ? NR.chain(q.s) : []; $('link').hidden = !q.s; $('cut').hidden = c.length < 2; if (c.length > 1) $('cut').textContent = 'Unlink page ' + c.at(-1).page; });

  NR.keyed = (k) => {
    if (linking && k === 'Escape') { stopLink(); return true; } if (!on) return false;
    if (k === 'Escape') { if (tool || picked.size) { tool = ''; picked.clear(); paint(); } else stop(); return true; }
    if ((k === 'Delete' || k === 'Backspace') && picked.size) { remove(); return true; } if (k === 'z' && undo.length) { set(NR.cur, undo.pop()); return true; } return ['j', 'k', 'b', 'c', 'Enter'].includes(k);
  };
}
