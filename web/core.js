/* Story finder: turns one PDF page into separate newspaper stories.
   Input  : text items, rules, boxes and pictures read from the page by pdf.js
   Output : [{title, deck, byline, paras:[{t,h}], notes:[], rects:[[x0,y0,x1,y1]], ...}] */
const Core = (() => {
  const med = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  const ovl = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const inside = (b, p, t = 3) => b.x0 >= p.x0 - t && b.x1 <= p.x1 + t && b.y0 >= p.y0 - t && b.y1 <= p.y1 + t;
  const END = /[.?!…।]["'”’)\]]*$|[:;]$/;
  const mul = (a, b) => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
  const box = (m, x0, y0, x1, y1) => { const X = [], Y = []; for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { X.push(m[0]*x+m[2]*y+m[4]); Y.push(m[1]*x+m[3]*y+m[5]); } return { x0: Math.min(...X), y0: Math.min(...Y), x1: Math.max(...X), y1: Math.max(...Y) }; };

  /* ---------- 1. read the page ---------- */
  async function read(page, OPS) {
    const vp = page.getViewport({ scale: 1 }), W = vp.width, H = vp.height;
    const [tc, ol] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    const fonts = {}, items = [], dots = [];
    const fname = id => { if (!(id in fonts)) { let n = ''; try { n = page.commonObjs.get(id).name || ''; } catch (e) {} fonts[id] = n.replace(/^[A-Z]{6}\+/, ''); } return fonts[id]; };
    const ids = [...new Set(tc.items.map(i => i.fontName))];
    if (typeof document !== 'undefined') await Promise.race([Promise.all(ids.map(id => new Promise(r => { try { page.commonObjs.get(id, r); } catch (e) { r(); } }))), new Promise(r => setTimeout(r, 2500))]);
    for (const i of tc.items) {
      if (!i.str || /^\s*(ISTOCKPHOTO|ISTOCK|GETTY IMAGES|GETTYIMAGES|SHUTTERSTOCK)\s*$/.test(i.str)) continue;
      const m = mul(vp.transform, i.transform), size = Math.hypot(m[2], m[3]);
      if (Math.abs(m[1]) > Math.abs(m[0]) * .2 || size < 2) continue;
      // dotted dividers are often typed as a row of one letter in a symbol font
      const row = i.str.replace(/\s/g, ''); if (/^([^\d.…_—–-])\1{11,}$/.test(row)) { dots.push({ x0: m[4], x1: m[4] + i.width, y0: m[5] - size * .3, y1: m[5] - size * .3 + 3, t: 3 }); continue; }
      const f = fname(i.fontName);
      items.push({ s: i.str, x0: m[4], x1: m[4] + i.width, base: m[5], y0: m[5] - size * .78, y1: m[5] + size * .22, size, font: f, bold: /bold|black|heavy|semi|demi/i.test(f) });
    }
    const hr = [...dots], vr = [], panels = [], pics = [];
    let st = { m: vp.transform, fill: '', clip: { x0: 0, y0: 0, x1: W, y1: H } }, stack = [], path = null, glyphs = '';
    const cut = b => ({ x0: Math.max(b.x0, st.clip.x0), y0: Math.max(b.y0, st.clip.y0), x1: Math.min(b.x1, st.clip.x1), y1: Math.min(b.y1, st.clip.y1) });
    const paint = stroke => {
      for (const r of path || []) {
        const b = cut(r), w = b.x1 - b.x0, h = b.y1 - b.y0; if (w < 0 || h < 0) continue;
        const white = !stroke && /^(255,255,255|#ffffff)$/.test(st.fill);
        if (white) continue;
        if (h <= 7 && w >= 30) hr.push({ ...b, t: h }); else if (w <= 4 && h >= 30) vr.push(b);
        else if (!stroke && r.rect && w > 60 && h > 40 && w * h < W * H * .6) panels.push(b);
      }
    };
    for (let k = 0; k < ol.fnArray.length; k++) {
      const f = ol.fnArray[k], a = ol.argsArray[k];
      if (f === OPS.save) stack.push({ ...st });
      else if (f === OPS.restore) st = stack.pop() || st;
      else if (f === OPS.transform) st.m = mul(st.m, a);
      else if (f === OPS.paintFormXObjectBegin) { stack.push({ ...st }); if (a[0]) st.m = mul(st.m, a[0]); if (a[1]) st.clip = cut(box(st.m, ...a[1])); }
      else if (f === OPS.paintFormXObjectEnd) st = stack.pop() || st;
      else if (f === OPS.setFillRGBColor) st.fill = [...(a.length ? a : [a])].join(',');
      else if (f === OPS.constructPath) {
        path = path || []; let j = 0, c = a[1], pts = [], n = 0;
        const flush = () => { if (pts.length > 1) { const X = pts.map(p => p[0]), Y = pts.map(p => p[1]); path.push({ ...box(st.m, Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)), rect: n === 0 && pts.length >= 4 && pts.length <= 5 }); } pts = []; n = 0; };
        for (const o of a[0]) {
          if (o === OPS.rectangle) { flush(); path.push({ ...box(st.m, c[j], c[j+1], c[j] + c[j+2], c[j+1] + c[j+3]), rect: true }); j += 4; }
          else if (o === OPS.moveTo) { flush(); pts = [[c[j], c[j+1]]]; j += 2; }
          else if (o === OPS.lineTo) { pts.push([c[j], c[j+1]]); j += 2; }
          else if (o === OPS.curveTo) { pts.push([c[j], c[j+1]], [c[j+4], c[j+5]]); n++; j += 6; }
          else if (o === OPS.curveTo2 || o === OPS.curveTo3) { pts.push([c[j+2], c[j+3]]); n++; j += 4; }
        }
        flush();
      }
      else if (f === OPS.clip || f === OPS.eoClip) { if (path && path.length) st.clip = cut({ x0: Math.min(...path.map(p => p.x0)), y0: Math.min(...path.map(p => p.y0)), x1: Math.max(...path.map(p => p.x1)), y1: Math.max(...path.map(p => p.y1)) }); }
      else if ([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke].includes(f)) { paint(false); path = null; }
      else if (f === OPS.stroke || f === OPS.closeStroke) { paint(true); path = null; }
      else if (f === OPS.endPath) path = null;
      else if ([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintJpegXObject].includes(f)) { const b = cut(box(st.m, 0, 0, 1, 1)); if (b.x1 - b.x0 > 25 && b.y1 - b.y0 > 25) pics.push(b); }
      else if (f === OPS.showText) { for (const g of a[0]) if (g && g.unicode) glyphs += g.unicode; glyphs += '\u0001'; }
    }
    joined(items, ol, OPS); tidy(items);
    return norm({ W, H, items, hr, vr, panels, pics, glyphs });
  }
  // Some fonts label the joined letters "fi", "fl", "ff" and "ffi" as a plain i, l or f. Their printed width gives them away.
  function joined(items, ol, OPS) {
    const F = {}, run = []; let id = ''; run.ends = new Set();
    for (let k = 0; k < ol.fnArray.length; k++) {
      if (ol.fnArray[k] === OPS.setFont) id = ol.argsArray[k][0]; else if (ol.fnArray[k] !== OPS.showText) continue;
      else for (const g of ol.argsArray[k][0]) if (!(g && g.unicode && !/^\s$/.test(g.unicode))) { if (run.length && (g && g.unicode || typeof g === 'number' && g < -180)) run.ends.add(run.length - 1); } else { run.push([g, id]); if (/^[filt]$/.test(g.unicode)) { const f = F[id] = F[id] || {}, m = f[g.unicode] = f[g.unicode] || {}; m[g.originalCharCode] = g.width; } }
    }
    const fix = {}; let any = false;
    for (const f in F) for (const u of ['f', 'i', 'l']) {
      const w = F[f][u]; if (!w) continue; const all = Object.values(w), base = Math.min(...all), wf = Math.min(...Object.values(F[f].f || F[f].t || { a: base })), two = Object.keys(w).length > 1;
      for (const k in w) { const r = w[k]; if (!base || (two ? r < base * 1.55 : r < wf * 1.55 || u === 'f')) continue; const one = two ? base : wf * .9; const set = u === 'f' ? ['ff'] : ['f' + u, 'ff' + u]; const z = set.length < 2 ? set[0] : Math.abs(r - (wf + one)) <= Math.abs(r - (2 * wf + one)) ? set[0] : set[1]; (fix[f] = fix[f] || {})[u + k] = z; any = true; }
    }
    if (!any) return;
    // a second, wider shape of a plain letter is not a joined pair: "fi" hardly ever ends a word, "fl" is always followed by a vowel
    const seen = {}; run.forEach(([g, f], k) => { const z = fix[f] && fix[f][g.unicode + g.originalCharCode]; if (!z) return; const n = run[k + 1], gap = run.ends && run.ends.has(k), next = n && !gap ? n[0].unicode : ''; const q = seen[f + '|' + g.unicode + g.originalCharCode] = seen[f + '|' + g.unicode + g.originalCharCode] || { n: 0, bad: 0 }; q.n++; if (z.endsWith('l') ? !/^[aeiouy]/.test(next) : z.endsWith('i') ? !/^[a-z]/.test(next) : false) q.bad++; });
    for (const f in fix) { const good = k => { const q = seen[f + '|' + k]; return q && q.bad <= q.n * .15; }; const i = Object.keys(fix[f]).filter(k => k[0] === 'i' && good(k)); for (const k in fix[f]) if (k[0] === 'i' ? !good(k) : !i.length || !good(k)) delete fix[f][k]; }
    let U = ''; const mark = {}; for (const [g, f] of run) { const z = fix[f] && fix[f][g.unicode + g.originalCharCode]; if (z) mark[U.length] = z; U += g.unicode; }
    let p = 0;
    for (const i of items) {
      const t = i.s.replace(/\s+/g, ''); if (!t) continue; let q = U.indexOf(t, p); if (q < 0 || q - p > 4000) { q = U.indexOf(t); if (q < 0) continue; if (t.length < 6) continue; } else p = q + t.length;
      let o = '', n = 0; for (const ch of i.s) { if (/\s/.test(ch)) { o += ch; continue; } o += mark[q + n] || ch; n += ch.length; } i.s = o;
    }
  }
  // the rupee sign is often typed as ` or ~ in an old rupee font; page-turn arrows come through as control marks
  function tidy(items) {
    const all = items.map(i => i.s).join(' '), rs = all.includes('₹'), ab = (all.match(/~\s?\d[\d.,–-]*\s?%/g) || []).length;
    items.forEach((i, k) => { if (/^\s*`+\s*$/.test(i.s) && /^\s*`/.test((items[k + 1] || { s: '' }).s)) { i.s = ''; return; } if (/`$/.test(i.s.trim()) && /^\s*\d/.test((items.slice(k + 1).find(q => q.s.trim()) || { s: '' }).s)) i.s = i.s.replace(/`{1,2}\s*$/, '₹'); });
    items.forEach(i => {                    // a bullet typed as a letter of a symbol font
      if (!/^\s*[nlqu]\s*$/.test(i.s)) return;
      if (items.some(q => q !== i && q.font !== i.font && Math.abs(q.base - i.base) < q.size * .5 && q.x0 - i.x1 > -1 && q.x0 - i.x1 < q.size * 2 && /^\s*[A-Z\d₹“‘"'~]/.test(q.s))) i.s = i.s.replace(/[nlqu]/, '•');
    });
    for (const i of items) {
      let s = i.s; if (s.includes('`')) s = s.replace(/`{1,2}\s?(?=\d)/g, '₹');
      if (!rs && !ab && s.includes('~')) s = s.replace(/~\s?(?=\d)/g, '₹').replace(/~(?=\s\p{L}{2})/gu, '₹');
      if (/[a-z][\u0000-\u0008\u000e-\u001f][a-z]/.test(s)) s = s.replace(/([a-z])[\u0000-\u0008\u000e-\u001f](?=[a-z])/g, '$1ti');      // the joined "ti" of some fonts
      if (/[\u0000-\u0008\u000e-\u001f]/.test(s)) s = s.replace(/[\u0000-\u0008\u000e-\u001f]+/g, '▶');
      if ((s.match(/▶/g) || []).length > 2 || /^[^\p{L}\p{N}]*▶[^\p{L}\p{N}]*$/u.test(s) && s.trim().length > 3) s = ' ';      // a symbol font nobody can read
      if (s.includes('Ï')) s = s.replace(/fÏ(?=[a-z])/g, 'ffi');      // "ofÏcials", in some fonts
      if (/ic|ia/.test(s)) s = s.replace(/\b([Oo])(?=ic(?:e|es|er|ers|ial|ials|ially)\b)|\b([Dd]i)(?=icult)|\b((?:[Cc]oe|[Ii]ne|[Ee]))(?=icien[ct])|\b((?:[Ii]n)?[Ss]u)(?=icien[ct])|\b([Tt]ra)(?=ic\b)|\b([Aa])(?=iliat)/g, m => m + 'ff');
      if (rs) s = s.replace(/▶(?=\d{1,3}(?:,\d|\.\d|\d{2}))/g, '₹');
      i.s = s;
    }
  }
  // some papers are saved on a smaller or larger sheet: bring the main text back to its usual size
  function norm(P) {
    const n = {}; for (const i of P.items) if (i.s.trim().length > 8) { const k = Math.round(i.size * 2) / 2; n[k] = (n[k] || 0) + i.s.length; }
    const m = +(Object.entries(n).sort((a, b) => b[1] - a[1])[0] || [8.6])[0]; const usual = Object.entries(n).reduce((t, [k, v]) => t + (k >= 7 && k <= 13 ? v : 0), 0), all = Object.values(n).reduce((t, v) => t + v, 0);
    if ((m >= 7 && m <= 12.5) || usual > 1500 || all < 600) return P;
    const k = 8.6 / m, f = b => { const o = { ...b }; for (const q of ['x0', 'x1', 'y0', 'y1', 'base', 'size', 't']) if (o[q] != null) o[q] *= k; return o; };
    return { ...P, W: P.W * k, H: P.H * k, items: P.items.map(f), hr: P.hr.map(f), vr: P.vr.map(f), panels: P.panels.map(f), pics: P.pics.map(f) };
  }
  // is there usable text on the page, or is it a photo (or text saved in a private code)?
  const COMMON = /^(the|of|to|and|in|a|is|for|on|that|with|as|by|it|at|from|was|are|has|be)$/i;
  function photo(P) {
    const s = P.items.map(i => i.s).join(' '), n = (s.match(/[\p{L}\p{N}]/gu) || []).length, big = P.pics.some(p => (p.x1 - p.x0) * (p.y1 - p.y0) > P.W * P.H * .5);
    if (n < 500 && big) return true;
    const w = s.match(/[A-Za-z]{2,}/g) || [], d = s.match(/\d[\d.,]*/g) || [], other = (s.match(/[^\x00-\u024f\u2000-\u22ff]/g) || []).length;
    return w.length > 300 && d.length < w.length * .4 && other < n * .1 && w.filter(q => COMMON.test(q)).length < w.length * .03;
  }

  /* ---------- 2. items -> lines ---------- */
  function unspacer(glyphs) {               // "E m b a s s y" -> "Embassy", using the real spaces in the file
    let flat = null, map;
    return s => {
      const t = s.replace(/\s+/g, '');
      if (!flat) { flat = ''; map = []; for (let i = 0; i < glyphs.length; i++) { const c = glyphs[i]; if (c !== '\u0001' && !/\s/.test(c)) { flat += c; for (let q = 0; q < c.length; q++) map.push(i); } } }
      const at = flat.indexOf(t); if (at < 0) return t;
      return glyphs.slice(map[at], map[at + t.length - 1] + 1).replace(/\u0001/g, '').replace(/\s+/g, ' ');
    };
  }
  function toLines(P) {
    const raw = [], fix = unspacer(P.glyphs); let cur = null, gapAt = null;
    for (const i of P.items) {
      const blank = !i.s.trim();
      if (cur && Math.abs(i.base - cur.base) < Math.max(1.5, cur.size * .12) && i.x0 - cur.x1 < cur.size * (P.scan ? .3 : .75) && i.x0 - cur.x1 > -cur.size * .6 && i.size / cur.size < 1.45 && i.size / cur.size > .45) {
        if (blank) { if (i.x1 - i.x0 < cur.size * .02) cur.thin = true; else cur.sp = true; cur.sx = i.x1; if (i.x1 - cur.x1 < cur.size * 1.6) cur.x1 = Math.max(cur.x1, i.x1); continue; }
        const gap = i.x0 - (cur.tx ?? cur.x1);
        cur.s += (cur.sp || gap > cur.size * (cur.thin ? .03 : .18) || /^\s/.test(i.s) ? ' ' : '') + i.s.trim(); cur.sp = /\s$/.test(i.s); cur.thin = false;      // thin: a space without any width, which some papers put inside a word
        cur.x1 = Math.max(cur.x1, i.x1); cur.tx = i.x1; cur.y0 = Math.min(cur.y0, i.y0); cur.y1 = Math.max(cur.y1, i.y1); cur.parts.push(i);
      } else if (!blank) {
        cur = { s: i.s.trim(), lead: /^\s/.test(i.s) || !!(gapAt && Math.abs(gapAt.base - i.base) < 1 && Math.abs(gapAt.x1 - i.x0) < 2), x0: i.x0, x1: i.x1, tx: i.x1, base: i.base, y0: i.y0, y1: i.y1, size: i.size, parts: [i], sp: /\s$/.test(i.s) }; raw.push(cur);
      } else { cur = null; gapAt = i; }
    }
    raw.sort((a, b) => a.base - b.base || a.x0 - b.x0);
    const out = [];
    for (const l of raw) {                 // stitch fragments of one line that were stored apart
      if (l.size > 14 && l.parts.length > 1) l.size = [...l.parts].sort((a, b) => b.s.length - a.s.length)[0].size;      // not the size of a sign in front of it
      const own = l.size > 14 && raw.some(q => q !== l && Math.abs(q.x0 - l.x0) < 2 && Math.abs(q.size - l.size) < .5 && Math.abs(q.base - l.base) < l.size * 1.7 && Math.abs(q.base - l.base) > 2);      // one of several lines under each other: another headline beside it
      const p = out.slice(-60).find(o => (Math.abs(o.base - l.base) < 1.2 || l.size > 14 && l.parts.some(q => Math.abs(o.base - q.base) < 1.2)) && !(own && Math.abs(l.size - o.size) > o.size * .2) && l.size / o.size < 1.3 && l.size / o.size > .5 && l.x0 - o.x1 < o.size * (o.size > 14 ? .36 : .55) && l.x0 - o.x1 > -o.size * .4 && !(l.x0 > o.x1 + 2 && P.vr.some(r => r.x0 > o.x1 - 1 && r.x1 < l.x0 + 1 && r.y0 < l.base && r.y1 > l.base - l.size * .5)));
      if (p) { p.s += (l.x0 - p.tx > p.size * .15 ? ' ' : '') + l.s; p.x1 = Math.max(p.x1, l.x1); p.tx = l.tx; p.parts.push(...l.parts); } else out.push(l);
    }
    for (const l of out) {
      l.x1 = l.tx;
      const by = {}; for (const p of l.parts) { const k = p.font + '|' + p.size.toFixed(1); by[k] = (by[k] || 0) + p.s.trim().length; }
      const [f, sz] = Object.entries(by).sort((a, b) => b[1] - a[1])[0][0].split('|');
      l.font = f; l.size = +sz; l.bold = l.parts.filter(p => p.bold).reduce((n, p) => n + p.s.length, 0) > l.s.length * .6;
      l.leadBold = l.parts[0].bold;
      const tk = l.s.split(/\s+/);
      const one = tk.filter(t => t.length === 1).length;
      if ((tk.length >= 4 && one >= tk.length * .75) || (tk.length >= 3 && one === tk.length)) l.s = fix(l.s).replace(/(^| )([b-hj-z]) ([a-z])(?= |$)/g, '$1$2$3').replace(/(^| )([b-hj-z]) (?=[a-z]{2})/g, '$1$2');
      else if (tk.length > 4 || /(^| )[b-zB-HJ-Z] [a-z]{2}/.test(l.s)) {
        const caps = tk.filter(t => /^[A-Z.]+$/.test(t)), odd = tk.filter(t => /^[b-zB-HJ-Z]$/.test(t)).length;
        if (caps.length > 4 && caps.filter(t => t.length < 4).length > caps.length * .7 && one > 1 || odd && /(^| )[b-zB-HJ-Z] [a-z]{1,2} [a-z](?= |$)/.test(l.s)) { const z = fix(l.s), zt = z.split(' '); if (zt.length < tk.length && zt.every(t => t.length < 19) && zt.length > 1) l.s = z.replace(/(\p{L})@ (?=\p{Lu})/u, '$1 @ '); }
      }
      l.s = l.s.replace(/ ?([♥❤]) ?/g, ' $1 ').replace(/\s+/g, ' ').replace(/(^| )([b-hj-z]) ([a-z])(?= |$)/g, (m, p, q, r, at) => !at && q === 'n' && r === 'a' ? m : p + q + r).replace(/ ([,.;:?!])/g, '$1').trim();
    }
    const once = []; for (const l of out) if (l.s && !once.some(o => o.s === l.s && Math.abs(o.x0 - l.x0) < l.size * .25 && Math.abs(o.base - l.base) < l.size * .25)) once.push(l);
    return P.scan ? once : spread(P, once);
  }
  // a line stretched to the width of its column, with wide gaps between the words, is still one line: its column shows how far it goes
  function spread(P, L) {
    const full = L.filter(l => l.s.length > 18 && l.size < 14 && l.x1 - l.x0 > l.size * 7), row = {}, gone = new Set();
    // where several lines end and several others start, two columns meet
    const near = (a, b) => b !== a && Math.abs(b.base - a.base) < a.size * 6 && Math.abs(b.size - a.size) < 1, meet = (a, b) => L.filter(l => near(a, l) && Math.abs(l.x1 - a.x1) < 1.5).length > 1 && L.filter(l => near(a, l) && Math.abs(l.x0 - b.x0) < 1.5).length > 1;
    for (const l of L) (row[Math.round(l.base)] = row[Math.round(l.base)] || []).push(l);
    for (const k in row) {
      const all = [...row[k], ...(row[+k + 1] || [])].filter(l => !gone.has(l) && l.size < 14).sort((a, b) => a.x0 - b.x0); if (all.length < 2) continue;
      for (let i = 0; i < all.length; i++) {
        const a = all[i]; if (gone.has(a) || a.s.length > 60) continue;
        const run = [a]; for (let j = i + 1; j < all.length; j++) { const z = run.at(-1), b = all[j]; if (gone.has(b) || b.x0 < z.x1 - 1 || Math.abs(b.size - a.size) > .3 || Math.abs(b.base - a.base) > 1) continue; if (b.x0 - z.x1 > a.size * 4 || P.vr.some(r => r.x0 > z.x1 - 1 && r.x1 < b.x0 + 1 && r.y0 < b.base && r.y1 > b.base - b.size * .5) || meet(z, b)) break; run.push(b); }
        for (let n = run.length; n > 1; n--) {
          const x1 = run[n - 1].x1, gap = run.slice(1, n).map((b, i) => b.x0 - run[i].x1); if (Math.max(...gap) > Math.max(a.size * 1.3, Math.min(...gap) * 2.2)) continue;
          if (!full.some(f => f !== a && Math.abs(f.size - a.size) < .3 && Math.abs(f.base - a.base) < a.size * 5 && Math.abs(f.base - a.base) > 2 && a.x0 - f.x0 > -2 && a.x0 - f.x0 < a.size * 2 && Math.abs(f.x1 - x1) < 2.5)) continue;
          for (const b of run.slice(1, n)) { a.s += ' ' + b.s; a.x1 = b.x1; a.tx = b.x1; a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); a.parts.push(...b.parts); gone.add(b); }
          break;
        }
      }
    }
    return L.filter(l => !gone.has(l));
  }

  /* ---------- 3. lines -> blocks ---------- */
  function analyse(P) {
    const lines = toLines(P), chars = {};
    // the line under an underlined headline or name (often a link) does not divide anything
    P.hr = P.hr.filter(r => { const l = r.t <= 2.2 && lines.find(l => r.y0 > l.base - 1 && r.y0 < l.base + l.size * .3 && Math.abs(r.x0 - l.x0) < 2.5 && Math.abs(r.x1 - l.x1) < 2.5); if (l) l.under = true; return !l; });
    for (const l of lines) if (l.size >= 7 && l.size <= 13.5 && l.s.length > 12) { const k = l.size.toFixed(1); chars[k] = (chars[k] || 0) + l.s.length; }
    const S = +(Object.entries(chars).sort((a, b) => b[1] - a[1])[0] || [9])[0];
    // drop caps
    const used = new Set();
    for (const d of lines) {
      if (d.s.length > 2 || d.size < S * 1.9 || !/[A-Za-z]$/.test(d.s)) continue;
      const fit = l => l.size > S * .85 && l.size < S * 1.45, room = S * (d.s === 'I' ? 2.3 : 1.6);      // a narrow letter can stand in a wide space
      const t = lines.filter(l => l !== d && fit(l) && l.x0 >= d.x1 - 4 && l.x0 - d.x1 < room && l.base > d.base - d.size * .8 && l.base < d.base + 3).sort((a, b) => a.base - b.base)[0];
      if (!t) continue;
      t.s = d.s + (t.lead && /[AIO]$/.test(d.s) ? ' ' : '') + t.s; t.drop = true; if (d.s === 'A') t.capA = true; t.x0 = d.x0; used.add(d);
      for (const l of lines) if (l !== d && l.x0 >= d.x1 - 4 && l.x0 - d.x1 < room && fit(l) && l.base > d.base - d.size * .8 && l.base < d.base + 3) { l.x0 = d.x0; l.wrap = true; }
    }
    const L = lines.filter(l => !used.has(l));
    const isHead = l => l.size >= S * 1.42 && /[A-Za-z]{2}|[\u0900-\u0dff]{2}/.test(l.s);
    const group = (ls, gapK, same) => {
      ls = [...ls].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0); const B = [];
      for (const l of ls) {
        let best = null;
        for (const b of B) {
          const z = b.lines[b.lines.length - 1], gap = l.base - z.base, w = Math.min(l.x1 - l.x0, b.x1 - b.x0);
          if (gap <= .5 || gap > Math.max(z.size, l.size) * gapK) continue;
          if (ovl(l.x0, l.x1, b.x0, b.x1) < w * .6 || !same(z, l, b)) continue;
          if (P.hr.some(r => r.y0 > z.base && r.y1 < l.y0 + 2 && ovl(r.x0, r.x1, l.x0, l.x1) > (l.x1 - l.x0) * .6)) continue;
          if (!best || gap < l.base - best.lines[best.lines.length - 1].base) best = b;
        }
        if (best) { best.lines.push(l); best.x0 = Math.min(best.x0, l.x0); best.x1 = Math.max(best.x1, l.x1); best.y1 = l.y1; }
        else B.push({ lines: [l], x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 });
      }
      for (const b of B) {
        const f = {}; for (const l of b.lines) { const k = l.font + '|' + l.size.toFixed(1); f[k] = (f[k] || 0) + l.s.length; }
        const [a, z] = Object.entries(f).sort((x, y) => y[1] - x[1])[0][0].split('|'); b.font = a; b.size = +z; b.text = b.lines.map(l => l.s).join(' '); b.n = b.text.length;
      }
      return B;
    };
    const heads = group(L.filter(isHead), 1.35, (z, l) => Math.abs(z.size - l.size) < z.size * .12 && !(z.font !== l.font && CAPS(z.s) && !CAPS(l.s) && /[a-z]/.test(l.s)));      // "NEWS IN NUMBERS" stands above a headline, it is not its first line
    const rest = group(L.filter(l => !isHead(l)), 1.75, (z, l, b) => !(z.under && l.under) && Math.abs(z.size - l.size) < .35 && Math.max(l.x1, b.x1) - Math.min(l.x0, b.x0) < Math.max(b.x1 - b.x0, l.x1 - l.x0) * 1.5);
    return { S, lines: L, heads, rest };
  }

  /* ---------- 4. blocks -> stories ---------- */
  const FURN = /(livemint\.com|businessline\.?|(?:^\W*|\|\s*)(mon|tues|wednes|thurs|fri|satur|sun)day\b.*\d{4})/i;
  const TURN = /\b(?:turn(?:ed)? to|continued on|contd\.? on|see)\s*[»>]{0,2}\s*(?:page|p\.?|pg\.?)\s*(\d+)\b|\b(?:continued|more) on\s*(?:page|p\.?|»)\s*(\d+)/i;
  const FROM = /^\W*(?:(?:continued |contd\.? )?from ?page\s*|from ?p ?)(\d+|one\b)\s*/i, NUM = t => /one/i.test(t) ? 1 : +t;
  const GOTO = /^([^.]{4,60}?)[\s,]*(?:(?:▶|►|»|>>|›)+\s*(?:P(?:age)?\s?)?|,\s*P(?:age)?\s)(\d{1,2})$/;
  const CREDIT = /\b(PTI|AFP|REUTERS|Reuters|BLOOMBERG|ANI|AP|IANS|MINT|HT|OUR BUREAU|AGENCIES|TNN|ENS|SNS)\.?$|\.com\.?$|[.”’] (?:pti|ani|ap|afp|ians|reuters|bloomberg|our bureau|Our Bureau|Our Correspondent|Bloomberg|Agencies|Bureau)$|(?:▶▶?|»)\s?\d{1,2}$|[.”’] P ?\d{1,2}$/;
  const SIGNED = /\b[A-Z][A-Z.]{2,}(?: [A-Z][A-Z.]+)+\s*\d{0,2}\s*▶?\s*$/;
  const DONE = s => END.test(s) || CREDIT.test(s) || SIGNED.test(s) || TURN.test(s.slice(-40));
  const NOTITLE = /\b(?:CITY EDITION|AI[- ]GENERATED|SPECIAL ARRANGEMENT|GETTY IMAGES|FILE PHOTO|PTI|AFP|REUTERS)\b|^photo/i;
  const STAT = /^[₹$~<>+-]?\s?\d[\d.,–-]*\s?(?:%|mt|gw|mw|kg|days?|crore|cr|lakh|lakh crore|trn|trillion|mn|bn|million|billion|years?|months?|hours?|per cent|times|x)?$/i;
  const CAPS = s => s === s.toUpperCase() && /[A-Z]{3}/.test(s);

  // columns, left to right
  function flow(L, S) {
    const w = b => b.x1 - b.x0;
    const span = L.find(b => { const u = L.filter(q => q !== b && q.n > 24 && q.x0 >= b.x0 - S && q.x1 <= b.x1 + S && w(q) < w(b) * .62); return u.some(p => u.some(q => p.x1 < q.x0)) && !L.some(q => q !== b && ovl(q.y0, q.y1, b.y0, b.y1) > S && ovl(q.x0, q.x1, b.x0, b.x1) > S); });
    if (span) { const up = L.filter(q => q !== span && q.y1 <= span.y0 + S), dn = L.filter(q => q !== span && !up.includes(q)); return [...flow(up, S), span, ...flow(dn, S)]; }
    const C = []; for (const b of [...L].sort((a, b) => w(b) - w(a))) { const c = C.find(c => ovl(c.x0, c.x1, b.x0, b.x1) > w(b) * .55); if (c) c.b.push(b); else C.push({ x0: b.x0, x1: b.x1, b: [b] }); }
    C.sort((a, b) => a.x0 - b.x0); return C.flatMap(c => c.b.sort((a, b) => a.y0 - b.y0));
  }
  // "Turn to page 6" and "from page 1"
  function turns(s) {
    const all = [...s.seq, ...s.notes, ...s.by].map(b => b.text);
    s.turn = null; s.from = null;
    if (s.goto) { s.turn = s.goto.n; s.turnName = s.goto.t; }
    for (const t of all) { const m = t.match(TURN); if (m && /turn|continued|contd/i.test(m[0])) s.turn = +(m[1] || m[2]); const f = t.match(FROM); if (f) s.from = NUM(f[1]); }
    if (!s.from) { const f = (s.kicker || '').match(FROM); if (f) s.from = NUM(f[1]); }
  }

  function stories(P) {
    const { S, lines, heads: H0, rest } = analyse(P), W = P.W, H = P.H;
    const cx = b => (b.x0 + b.x1) / 2, cy = b => (b.y0 + b.y1) / 2, w = b => b.x1 - b.x0;
    // page furniture: running header, date line, folio
    let top = 0;
    for (const l of lines) if (l.y1 < H * .075 && FURN.test(l.s) && !H0.some(h => h.size > S * 2.4 && h.text.split(' ').length > 2 && h.y0 < l.y1 + 2 && h.y1 > l.y1 + S * .5 && !h.lines.includes(l))) top = Math.max(top, l.y1 + 2);
    const live = b => b.y0 > top - 6 && cy(b) > top && b.y0 < H * .985;
    const SECT = /^(?:[A-Z][A-Za-z&’' ]{2,24}\s)?(\d{1,3})(?:\s[A-Z][A-Za-z&’' ]{2,24})?$/, running = l => l.y1 < H * .07 && l.size > S * 1.5 && SECT.test(l.s);
    let heads = H0.filter(live).filter(b => !(b.lines.length === 1 && running(b.lines[0]))), R = rest.filter(live);
    const SIGN = /^(?!.*(?:FROM|CONT|TURN|SEE)\b)[^A-Za-z]*(?:[A-Z][A-Z &]{2,16}[^A-Za-z]*)?P[Aa][CGcg][Ee]\s?\d{1,2}$/;      // "ECONOMY | Page 2"
    heads = heads.filter(h => !SIGN.test(h.text) && !/^(?:https?:\/\/|www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|in|org|net)\W*$|^\w{8,} com$/i.test(h.text)); if (P.scan) R = R.filter(b => !(b.lines.length < 2 && SIGN.test(b.text)));
    heads = heads.filter(h => !(h.text.split(' ').length < 2 && (h.size > S * 6 && h.y1 < H * .115 && (P.scan || !/[!]$/.test(h.text)) || h.y1 < H * .045 && CAPS(h.text)) && !/[.?]$/.test(h.text)));
    // "Yan Yujie and Hou Liqiang report", set larger than the text: the writers of the story, not a story of its own
    const NAMED = /^(?:By )?[A-Z][\p{L}.’'-]*(?: [A-Z][\p{L}.’'-]*){1,3}(?:(?:,| and| &) [A-Z][\p{L}.’'-]*(?: [A-Z][\p{L}.’'-]*){0,3})* (?:reports?|writes?)$/u;
    heads = heads.filter(h => { if (h.size > S * 2.2 || !NAMED.test(h.text)) return true; h.wrote = true; h.n = h.text.length; R.push(h); return false; });
    // a big number in a chart is not a headline
    heads = heads.filter(h => { if (!STAT.test(h.text)) return true; h.lines && R.push(h); h.stat = true; return false; });
    for (const h of R) if (h.size > S * 2 && h.lines.length < 2 && STAT.test(h.text)) {         // a big number set into the first lines of a text, like a first letter: "331 | As many as 331 workers..."
      const t = R.find(b => b !== h && b.lines.length > 2 && Math.abs(b.y0 - h.y0) < S && Math.abs(b.x0 - h.x0) < 3 && b.lines[0].x0 > h.x1 - 2 && b.lines[0].x0 - h.x1 < S * 1.6 && b.lines.some(l => l.x0 < h.x0 + 3));
      if (t) { t.lines[0].s = h.text + (/^[a-z]/.test(t.lines[0].s) ? ' ' : ' · ') + t.lines[0].s; h.gone = true; }
    }
    R = R.filter(b => !b.gone);
    for (const b of R) {                     // "Legal process, P 16": where the story goes on
      const l = b.lines[b.lines.length - 1], m = l.s.match(GOTO); if (!m || !(l.bold || b.lines.length === 1 || l.font !== b.lines[0].font)) continue;
      b.goto = { t: m[1], n: +m[2] }; if (b.lines.length > 1) { b.lines.pop(); b.y1 = b.lines[b.lines.length - 1].y1; b.text = b.lines.map(q => q.s).join(' '); b.n = b.text.length; } else b.only = true;
    }
    // stray words of a justified line go back into their column
    const cols = R.filter(b => b.lines.length > 1);
    R = R.filter(b => {
      if (b.lines.length > 1) return true;
      const l = b.lines[0];
      for (const c of cols) {
        if (l.x0 < c.x0 - 2 || l.x1 > c.x1 + 2) continue;
        const q = c.lines.find(z => Math.abs(z.base - l.base) < 1.5); if (!q) continue;
        q.s = q.x0 < l.x0 ? q.s + ' ' + l.s : l.s + ' ' + q.s; q.x0 = Math.min(q.x0, l.x0); q.x1 = Math.max(q.x1, l.x1); return false;
      }
      return true;
    });
    // ... also when several lines in a row have words in italics or bold, which then look like a narrow column of their own
    R = R.filter(b => {
      if (b.lines.length < 2 || b.lines.length > 30) return true;
      for (const c of cols) {
        if (c === b || c.lines.length < b.lines.length + 2 || b.x0 < c.x0 - 2 || b.x1 > c.x1 + 2 || w(b) > w(c) * .7) continue;
        const to = b.lines.map(l => c.lines.find(z => Math.abs(z.base - l.base) < 1.5 && Math.abs(z.size - l.size) < .4 && (l.x0 > z.x1 - 1 && l.x0 - z.x1 < S * 3 || z.x0 > l.x1 - 1 && z.x0 - l.x1 < S * 3)));
        if (to.some(z => !z)) continue;
        b.lines.forEach((l, i) => { const q = to[i]; q.s = q.x0 < l.x0 ? q.s + ' ' + l.s : l.s + ' ' + q.s; q.x0 = Math.min(q.x0, l.x0); q.x1 = Math.max(q.x1, l.x1); }); return false;
      }
      return true;
    });
    for (const b of R) { b.text = b.lines.map(l => l.s).join(' '); b.n = b.text.length; }
    const isBody = b => (Math.abs(b.size - S) < .36 && b.n > 3) || (b.lines.length >= 4 && b.size >= S * .78 && b.size <= S * 1.15 && b.n > 90) || (b.lines.length >= 5 && b.size > S && b.size < S * 1.42 && b.n > 260);
    const kind = {}; for (const b of R) if (b.lines.length > 3 && b.size > S * 1.05 && b.size < S * 1.42 && b.n > 120) { const k = b.font + b.size.toFixed(1); (kind[k] = kind[k] || []).push(b); }
    const short = b => (kind[b.font + b.size.toFixed(1)] || []).length > 4 && b.lines.length > 3 && b.n > 90;
    let body = R.filter(b => isBody(b) || short(b));
    const strong = P.hr.filter(r => r.t >= 2.6 && r.x1 - r.x0 > S * 9);
    const panels = P.panels.filter(p => (p.y1 > top + 20));
    const panelOf = b => panels.filter(p => cx(b) > p.x0 && cx(b) < p.x1 && cy(b) > p.y0 && cy(b) < p.y1 && ovl(b.y0, b.y1, p.y0, p.y1) > (b.y1 - b.y0) * .6 && ovl(b.x0, b.x1, p.x0, p.x1) > w(b) * .6).sort((a, c) => (w(a) * (a.y1 - a.y0)) - (w(c) * (c.y1 - c.y0)))[0] || null;
    const near = (h, list, below) => list.filter(b => ovl(h.x0, h.x1, b.x0, b.x1) > Math.min(w(h), w(b)) * .6 && (below ? b.y0 >= h.y1 - S * .6 : b.y1 <= h.y0 + S * .6));

    // small bold titles of news briefs (same size as the text). In an interview the same name answers again and again
    const says = {}; for (const b of R) { const m = b.text.match(/^([A-Z][A-Za-z .]{2,22}): /); if (m) says[m[1]] = (says[m[1]] || 0) + 1; }
    for (const k in says) if (says[k] < 3 || k === k.toUpperCase() || !k.includes(' ') && ![...heads, ...R].some(b => b.text.split(' ').length < 5 && b.text.endsWith(' ' + k) && /^[A-Z][^@,:|\d]+$/.test(b.text))) delete says[k];      // a place, not a person with a first name
    for (const b of R) {
      const big = b.size > S * 1.3 && heads.some(h => h.font === b.font && !h.minor), same1 = b.size > S * 1.1 ? R.filter(q => q.font === b.font && Math.abs(q.size - b.size) < .2 && q.lines.length < 4 && q.n < 90) : [], kin = same1.length > 2 && same1.every(q => q.text.split(' ').length > 3) && same1.map(q => R.filter(t => t.y0 > q.y1 - S * .5 && t.y0 - q.y1 < S * 1.6 && Math.abs(t.x0 - q.x0) < 3)[0]).filter(t => t && t.n > 100).filter((t, i, a) => a.every(z => DONE(z.text))).length > 2;
      if (!b.lines[0].bold && !big || b.lines.length > 5 || b.n > 130 || b.n < 8 || CAPS(b.text) || /[?.:]$/.test(b.text) || b.size < S * .85 || /@|\b(bureau|TNN|agencies|PTI|correspondent)\b/i.test(b.text)) continue;
      if (b.text.split(' ').length < 5 || /^(?:[A-Z][\w.’'-]*|and|&|,|\s)+$/.test(b.text) && /,| and | & /.test(b.text)) { const o = [...heads, ...R].filter(q => q !== b && ovl(q.x0, q.x1, b.x0, b.x1) > w(b) * .5 && q.y1 <= b.y0 + S * .6).sort((x, y) => y.y1 - x.y1)[0]; if (o && (o.size > S * 1.12 || heads.includes(o))) continue; }
      const nx = near(b, R, true).filter(q => q !== b).sort((x, y) => x.y0 - y.y0)[0];
      if (nx && (b.size > S * 1.22 || kin) && nx.y0 - b.y1 < S * 1.6 && Math.abs(nx.x0 - b.x0) < 3 && (big || kin || Math.abs(nx.size - S) > .3) && nx.size < S * 1.1 && nx.n > 140 && /^[A-Z“‘]/.test(nx.text)) { b.minor = true; b.own = nx; heads.push(b); continue; }      // set in the paper's type for short news
      if (nx && nx.y0 - b.y1 < S * 14 && /^[A-Z][A-Za-z .]{2,22}: /.test(nx.text) && !says[nx.text.split(':')[0]]) { b.own = nx; b.minor = true; heads.push(b); }
    }
    for (const b of R) {
      if (b.minor || b.lines.length > 4 || b.n > 130 || b.n < 20 || !b.lines[0].bold || b.text.split(' ').length < 5 || /[?.:]$/.test(b.text) || heads.filter(h => h.own && h.font === b.font && Math.abs(h.size - b.size) < .2 && Math.abs(h.x0 - b.x0) < 3).length < 2) continue;
      const nx = near(b, R, true).filter(q => q !== b && q.lines.length > 2).sort((x, y) => x.y0 - y.y0)[0]; if (nx && !nx.minor && nx.n > 100 && nx.y0 - b.y1 < S * 14 && /^[A-Z“‘]/.test(nx.text) && heads.some(h => h.own && h.own.font === nx.font && Math.abs(h.own.size - nx.size) < .2)) { b.own = nx; b.minor = true; heads.push(b); }
    }
    body = body.filter(b => !b.minor);

    heads.sort((a, b) => b.size - a.size);
    // one headline over two stories side by side, each with a headline and a text of its own
    for (const h of heads) {
      if (h.gone || h.minor || h.size < S * 3) continue;
      const u = heads.filter(d => d !== h && !d.gone && !d.minor && d.size > S * 2.6 && d.size < h.size * .95 && d.y0 > h.y1 - S && d.y0 - h.y1 < S * 5 && d.x0 > h.x0 - S && d.x0 < h.x1 && d.text.split(' ').length > 3).sort((a, b) => a.x0 - b.x0);
      if (u.length !== 2 || u[1].x0 < u[0].x1 + S || Math.abs(u[0].y0 - u[1].y0) > S || !u.every(d => body.some(b => b.n > 200 && b.y0 > d.y1 - S && Math.abs(b.x0 - d.x0) < S))) continue;
      for (const d of u) d.kicker = h.text; h.gone = true;
    }
    // decks and kickers belong to the headline they touch
    for (const h of heads) {
      if (h.gone) continue;
      h.label = h.text.split(' ').length < 4 && (CAPS(h.text) || /\.$/.test(h.text));
      if (h.label && h.size > S * 4 && heads.some(d => d !== h && d.size > S * 1.5 && d.y0 > h.y1 - S && d.y0 - h.y1 < S * 2.5 && w(d) > w(h) * .75 && d.text.split(' ').length > 6)) h.label = false;
      if (h.label) continue;
      for (const d of [...heads, ...R]) {
        if (d === h || d.gone || d.minor || short(d) || d.size > h.size * .9 || d.size < S * 1.12 || d.n > (h.size > S * 6 && d.size > S * 1.5 && w(d) > w(h) * .8 ? 800 : h.size > S * 4 ? 420 : 220) || h.minor) continue;
        const o = ovl(h.x0, h.x1, d.x0, d.x1) / Math.min(w(d), w(h)); if (o < .5) continue;
        if (d.x0 - h.x0 > S * 4 && Math.abs(cx(d) - cx(h)) > S * 4 && w(d) < w(h) * .7 && heads.includes(d) && R.some(b => (b.y0 > d.y1 - S && b.y0 - d.y1 < S * 4 && ovl(b.x0, b.x1, d.x0, d.x1) > w(d) * .5 && (b.lines[0].drop || /^[A-Z][\w .()/’'-]{2,30}: ?[A-Z“‘]/.test(b.text) || /^(?=[A-Z’'&() ]{9})[A-Z’'&]{2,} [A-Z’'&(]{2,}/.test(b.text))) || b.lines.length < 3 && b.text.split(' ').length < 9 && (b.lines[0].bold || CAPS(b.lines[0].s) || /\S @ ?\p{Lu}/u.test(b.text)) && b.y0 > d.y1 - S && b.y0 - d.y1 < S * 4 && ovl(b.x0, b.x1, d.x0, d.x1) > 5)) continue;      // starts further along: a story of its own
        if (h.size > S * 6 && d.size > S * 1.9 && w(d) < w(h) * .6 && Math.abs(cx(d) - cx(h)) > S * 4 && heads.includes(d) && d.text.split(' ').length > 3) continue;      // one of several stories under a poster headline
        const above = h.extra?.length && h.extra.every(q => q.y0 > d.y1 - S * .5), gap = d.y0 - (h.deckY && (above || (h.extra || []).every(q => ovl(q.x0, q.x1, d.x0, d.x1) < 5)) ? h.y1 : h.deckY || h.y1);      // above: it stands between the headline and what was already taken
        if (gap > -Math.max(S, h.size * .3) && gap < Math.max(S * 2.6, h.size * .85) && !(strong.some(r => r.y0 > h.y1 && r.y1 < d.y0 && r.x1 - r.x0 > w(h)))) { if (d.text.split(' ').length < 3 && d.size < h.size * .7) { h.kicker = d.text; h.deckY = h.deckY || h.y1; h.deck = h.deck || ''; d.gone = true; continue; } h.deck = above ? d.text + ' ' + h.deck : (h.deck ? h.deck + ' ' : '') + d.text; h.deckY = Math.max(h.deckY || 0, d.y1); (h.extra = h.extra || []).push(d); d.gone = true; }
        else if (h.y0 - d.y1 > -S && h.y0 - d.y1 < S * 2 && d.text.split(' ').length < 7 && d.size < h.size * .8) { h.kicker = d.text; d.gone = true; }
      }
    }
    for (const h of heads) for (const g of heads) if (g !== h && !g.gone && !h.gone && h.size > S * 5 && g.size > S * 4 && g.size / h.size > .5 && g.size / h.size < 1.9 && h.y0 > g.y0 && h.y0 - g.y1 < h.size * .35 && ovl(g.x0, g.x1, h.x0, h.x1) > w(g) * .6 && !body.some(b => b.y0 > g.y1 - S && b.y1 < h.y0 + S && ovl(b.x0, b.x1, h.x0, h.x1) > 5)) { if (!h.text.includes(g.text)) { h.text = g.text + ' ' + h.text; h.lines = [...g.lines, ...h.lines]; } h.label = false; h.y0 = g.y0; h.x0 = Math.min(h.x0, g.x0); h.x1 = Math.max(h.x1, g.x1); g.gone = true; }
    heads = heads.filter(h => !h.gone); R = R.filter(b => !b.gone && !b.minor); body = body.filter(b => !b.gone);
    // big quotes set inside a column are not headlines
    heads = heads.filter(h => {
      if (h.minor) return true;
      const line = b => b.n < 60 && b.lines.length < 3 && b.lines[0].bold, real = body.filter(b => !line(b));
      const under = near(h, real, true).sort((a, b) => a.y0 - b.y0)[0], over = near(h, real, false).filter(b => !(b.n < 300 && b.lines.length < 5 && P.pics.some(p => b.y0 - p.y1 > -S && b.y0 - p.y1 < S * 1.5 && ovl(p.x0, p.x1, b.x0, b.x1) > w(b) * .6))).sort((a, b) => b.y1 - a.y1)[0];      // not the words under a picture
      const words = h.text.split(' ').length;
      if (h.size > S * 2.6) return true;
      const c = under && under.y0 - h.y1 < S * 4 && /^[a-z]/.test(under.text) && w(h) < w(under) * 1.4;
      const signed = R.some(b => (!body.includes(b) || line(b)) && b.lines.length < 3 && b.y0 > h.y1 - S && b.y1 < h.y1 + S * 7 && ovl(b.x0, b.x1, h.x0, h.x1) > 5 && (/@/.test(b.text) || /^(our bureau|press trust|by )/i.test(b.text) || (b.lines[0].bold && b.text.split(' ').length < 5)));
      // the column above may simply run on into the next column, beside this headline
      const runsOn = over && under && /^[A-Z“‘"]/.test(under.text) && body.some(q => q !== under && q.x0 > over.x1 - 2 && q.x0 - over.x1 < S * 4 && q.y0 < over.y1 && q.y1 > over.y0 && /^[a-z]/.test(q.text));
      const u = over && (!under || over.font === under.font || over.lines.length > 4) && !runsOn && !signed && !h.label && h.size < S * 1.9 && h.y0 - over.y1 < S * 4 && !DONE(over.text) && w(h) < w(over) * 1.4;
      const q = words > 11 && w(h) < W * .3 && h.lines.length > 4 && !signed && h.size < S * 1.9;
      if (c || u || q) { h.quote = true; R.push(h); return false; }
      return true;
    });
    // how far the white space beside a headline runs: columns under it are part of the story
    const solid = [...lines.filter(live), ...P.pics, ...heads];
    for (const h of heads) {
      h.r0 = h.x0; h.r1 = h.x1; if (h.minor) continue;
      const y0 = h.y0 + h.size * .1, y1 = h.y1 - h.size * .1, pa = panelOf(h);
      let R1 = pa ? pa.x1 : W * .985, R0 = pa ? pa.x0 : W * .015;
      for (const o of [...solid, ...P.vr, ...panels.filter(p => p !== pa)]) {
        if (h.lines.includes(o) || o === h || ovl(o.y0, o.y1, y0, y1) <= 1) continue;
        if (o.x0 >= h.x1 - 2) R1 = Math.min(R1, o.x0); if (o.x1 <= h.x0 + 2) R0 = Math.max(R0, o.x1);
      }
      h.r1 = Math.max(h.x1, R1); h.r0 = Math.min(h.x0, R0);
    }
    for (const A of heads) {
      const strap = CAPS(A.text) && A.size < S * 2.2 && A.text.split(' ').length > 5; if (A.gone || A.minor || A.size > S * 4 || !strap && (A.text.split(' ').length > 3 || /\d/.test(A.text))) continue;
      const u = heads.filter(q => q !== A && !q.gone && !q.minor && q.y0 > A.y1 - S && q.y0 - A.y1 < H * .25 && cx(q) > A.r0 && cx(q) < A.r1 && !(A.y1 < q.y0 && P.hr.some(r => r.y0 > A.y1 + S * 2 && r.y1 < q.y0 && cx(q) > r.x0 && cx(q) < r.x1 && r.x1 - r.x0 > w(q)))), B = u.sort((a, b) => b.size - a.size)[0];
      if (!B || body.some(b => b.n > 90 && ovl(b.x0, b.x1, A.x0, A.x1) > S && b.y0 > A.y1 - S && b.y0 < B.y0 - S && b.y1 < B.y0 + S)) continue;      // it has a text of its own
      if (B.size < A.size * (strap ? 1.8 : 1.1) || B.label || u.some(q => q !== B && q.size > B.size * .6) || panelOf(A) !== panelOf(B)) continue;
      const beside = body.some(b => b.n > 200 && b.y0 > A.y1 - S && b.y0 < B.y0 && b.y1 > B.y1 && cx(b) > A.r0 && cx(b) < A.r1);      // its text starts higher than the headline
      if (!beside && !(B.y0 - A.y1 < S * 5 && Math.abs(A.x0 - B.x0) < S * 2) && !(strap && B.size > A.size * 2.5 && B.y0 - A.y1 < S * 3 && A.x0 < B.x0 && A.x1 > B.x1)) continue;
      B.kicker = B.kicker || A.text; B.top = A; B.r0 = Math.min(A.r0, B.r0); B.r1 = Math.max(A.r1, B.r1); A.gone = true;
    }
    heads = heads.filter(h => !h.gone);
    const covers = (A, h) => cx(h) > A.r0 && cx(h) < A.r1 && A.y1 <= h.y0 + S;
    for (const h of [...heads].sort((a, b) => a.size - b.size)) {
      if (h.minor) continue;
      const A = heads.filter(q => q !== h && !q.gone && !q.minor && !q.label && q.size > h.size * 1.3 && covers(q, h) && (!panelOf(q) || panelOf(q) === panelOf(h) || !panelOf(h))).sort((a, b) => b.y1 - a.y1)[0]; if (!A) continue;
      const between = body.some(b => ovl(b.x0, b.x1, h.x0, h.x1) > w(h) * .15 && b.y0 > A.y1 - S && b.y1 < h.y0 + S) || strong.some(r => r.y0 > A.y1 + S * 4 && r.y1 < h.y0 && cx(h) > r.x0 && cx(h) < r.x1);
      const ov = near(h, body, false).sort((a, b) => b.y1 - a.y1)[0], un = near(h, body, true).sort((a, b) => a.y0 - b.y0)[0];
      if ((cx(h) < A.x0 || cx(h) > A.x1) && un && un.y0 - h.y1 < S * 5 && un.n > 400 && (un.lines[0].drop || /^[A-Z“‘]/.test(un.text)) && w(un) < W * .3) continue;
      if (h.label && un && /^[a-z]/.test(un.text) && un.y0 - h.y1 < S * 5) { h.gone = true; continue; }      // "TOI EXCLUSIVE", over a column that runs on
      if (h.label && ov && un && ov.font === un.font && Math.abs(ov.size - un.size) < .2 && un.y0 - ov.y1 < S * 10) { h.gone = true; A.kicker = A.kicker || h.text; continue; }
      if (/\?$/.test(h.text) && h.size < A.size * .7 && heads.filter(q => Math.abs(q.size - h.size) < .3 && /\?$/.test(q.text) && covers(A, q)).length > 1) { h.sub = true; for (const l of h.lines) l.sub = true; }
      else if (h.text.split(' ').length < 5 && !/\d/.test(h.text) && h.size < S * 2 && A.size > S * 2.5 && heads.filter(q => q.font === h.font && Math.abs(q.size - h.size) < .3 && q.text.split(' ').length < 5 && covers(A, q)).length > 3) { h.sub = true; for (const l of h.lines) l.sub = true; }      // titles of the parts of one graphic
      else if (h.text.split(' ').length < 4 && (!between || Object.keys(says).some(k => h.text.includes(k))) && h.y0 - A.y1 < H * .35) { h.gone = true; A.kicker = A.kicker || h.text; }
    }
    for (const h of heads) if (h.sub) { h.gone = true; body.push(h); R.push(h); }
    heads = heads.filter(h => !h.gone);
    heads = heads.filter(h => { if (!STAT.test(h.text)) return true; if (!R.includes(h)) R.push(h); return false; });
    // a "From page 1" sign belongs to the headline under it
    heads = heads.filter(h => {
      if (h.size > S * 3 || !/^\W*(?:cont\w*\s)?from\s(?:the\s)?(?:front\s)?p(?:age|g)?\W?\s?\d*\W*$/i.test(h.text)) return true;
      const under = heads.filter(q => q !== h && q.y0 > h.y0 && q.y0 - h.y1 < S * 6 && q.size > S * 1.4).sort((a, b) => Math.abs(a.x0 - h.x0) - Math.abs(b.x0 - h.x0))[0];
      if (!under || Math.abs(under.x0 - h.x0) > W * .3) return true; if (!under.kicker) under.kicker = h.text;
      for (const r of P.hr) if (Math.abs(r.y0 - (h.y0 + h.y1) / 2) < S * 3 && r.x0 < h.x0 + S && r.x1 > h.x1 + S * 8) strong.push(r);      // its line starts a new part of the page
      return false;
    });
    const S_ = heads.map(h => ({ head: h, blocks: [], notes: [], panel: panelOf(h) })), of = new Map(S_.map(s => [s.head, s]));
    // the lower edge of a boxed chart or picture does not end a story
    const same = (q, r) => Math.abs(q.x0 - r.x0) < S * 1.5 && Math.abs(q.x1 - r.x1) < S * 1.5;
    const inBox = (r, s) => s.head.size < S * 2.2 && r.y0 - s.head.y1 > S * 8 && P.hr.some(q => q.y1 < s.head.y0 + S && s.head.y0 - q.y1 < S * 3 && same(q, r));
    const boxEnd = (r, s, b) => !inBox(r, s) && P.hr.some(q => q.y1 < r.y0 - S * 4 && q.y0 > s.head.y1 - S && same(q, r) && bare(q, s, b));
    // ... and neither does a line that has none of its text above it in this column
    const bare = (r, s, b) => !S_.some(o => o !== s && !o.head.minor && o.head.size > S * 1.4 && o.head.y0 > r.y0 - S && o.head.y0 < b.y0 + S && b.y0 - o.head.y1 < S * 14) && !body.some(q => q !== b && q.n > 90 && q.y0 > s.head.y1 - S && q.y1 < r.y0 + S && ovl(q.x0, q.x1, b.x0, b.x1) > S);
    // the title of a chart does not own the columns under the chart
    const chart = (s, b) => s.head.size < S * 1.9 && P.hr.some(r => r.y0 > s.head.y1 + S * 8 && r.y1 < b.y0 + 2 && cx(b) > r.x0 && cx(b) < r.x1 && r.x1 - r.x0 > w(b) * 1.5 && r.x1 - r.x0 > w(s.head) && r.x1 - r.x0 < W * .7 && !body.some(q => q.n > 200 && q.y0 > s.head.y1 - S && q.y1 < r.y0 + S && ovl(q.x0, q.x1, r.x0, r.x1) > S)) && S_.some(o => o.head.size > s.head.size * 1.5 && o.head.y1 < s.head.y0 && cx(b) > o.head.r0 && cx(b) < o.head.r1);
    // a line right under all the columns of a finished story ends it
    const closed = (s, b) => P.hr.some(r => {
      if (r.y0 < s.head.y1 + S * 8 || r.y1 > b.y0 + 2 || cx(b) < r.x0 || cx(b) > r.x1 || r.x0 > s.head.x0 + S * .6 || r.x1 < s.head.x1 - S * .6 || r.x1 - r.x0 > W * .6) return false;
      const up = body.filter(q => q.y0 > s.head.y1 - S && q.y1 < r.y0 + 2 && q.x0 > r.x0 - S && q.x1 < r.x1 + S), col = []; if (!up.length) return false;
      for (const q of up) { const c = col.find(c => ovl(c.x0, c.x1, q.x0, q.x1) > w(q) * .5); if (!c) col.push({ x0: q.x0, x1: q.x1, end: q }); else if (q.y1 > c.end.y1) c.end = q; }
      col.sort((a, c) => a.x0 - c.x0); return col.length > 1 && col.every(c => r.y0 - c.end.y1 < S * 3.5) && DONE(col.at(-1).end.text) && !/^[a-z]/.test(b.text);
    });
    const puzzles = lines.filter(l => l.s.length < 40 && /\b(?:sudoku|crossword)\b/i.test(l.s)), puzzle = (s, b) => puzzles.some(p => p.y0 > s.head.y1 && p.y1 <= b.y0 + 2 && cx(b) > p.x0 - S && cx(b) < p.x0 + S * 34);
    // a line across the page, right above another headline, ends what stands over it
    const floor = (s, b) => P.hr.some(r => r.y0 > s.head.y1 + S * 3 && r.y1 < b.y0 + 2 && r.x1 - r.x0 > W * .55 && r.x0 < s.head.x0 + S && r.x1 > s.head.x1 - S && cx(b) > r.x0 && cx(b) < r.x1 && S_.some(o => o !== s && !o.head.minor && o.head.size > S * 1.8 && o.head.y0 > r.y0 - 2 && o.head.y0 - r.y1 < S * 5 && o.head.y0 < b.y1 && o.head.x0 > r.x0 - S && o.head.x1 < r.x1 + S));
    const apart = (s, b) => floor(s, b) || chart(s, b) || puzzle(s, b) || closed(s, b) || P.hr.some(r => r.y0 > s.head.y1 + S && r.y1 < b.y0 + 2 && cx(b) > r.x0 && cx(b) < r.x1 && inBox(r, s)) || strong.some(r => !boxEnd(r, s, b) && !bare(r, s, b) && r.y0 > s.head.y1 + S && r.y1 < b.y0 + 2 && cx(b) > r.x0 && cx(b) < r.x1 && (r.x1 - r.x0 > w(b) * 1.3 || (r.y0 - s.head.y1 > S * 14 && r.x1 - r.x0 > w(b) * .9)))
      || P.hr.some(r => !bare(r, s, b) && r.y0 > s.head.y1 + S * 3 && r.y1 < b.y0 + 2 && cx(b) > r.x0 && cx(b) < r.x1 && r.x1 - r.x0 > Math.max(w(s.head) * 1.25, w(b) * 2.6) && r.x1 - r.x0 < W * 1.01);
    const pick = b => {
      const pb = panelOf(b);
      let c = S_.filter(s => (s.head.top || s.head).y1 <= b.y0 + S * .6 && !(s.head.top && ovl(s.head.x0, s.head.x1, b.x0, b.x1) > S && b.y1 < s.head.y0 + S && b.n < 90) && cx(b) > s.head.r0 && cx(b) < s.head.r1);
      if (pb) { const own = c.filter(s => s.panel === pb || (s.panel && inside(pb, s.panel) === false && inside(b, s.panel))); if (own.length) c = own; else return { s: c.sort((a, d) => d.head.y1 - a.head.y1)[0], boxed: true }; }
      else c = c.filter(s => !s.panel);
      const shut = c.filter(s => closed(s, b)); c = c.filter(s => !apart(s, b) && !shut.some(q => q !== s && q.head.y0 > s.head.y1));
      c.sort((a, d) => d.head.y1 - a.head.y1); const s = c[0];
      // left of a headline, under another one whose text runs on into it
      if (s && b.x1 < s.head.x0 - S * 1.5) { const q = c.find(q => q !== s && b.x0 > q.head.x0 - S && cx(b) < q.head.x1 + S && body.some(n => n !== b && n.x1 < b.x0 && b.x0 - n.x1 < S * 3 && Math.abs(n.size - b.size) < .3 && !DONE(n.text) && n.y1 > b.y0 && n.y0 > q.head.y1 - S)); if (q) return { s: q }; }
      return { s };
    };
    // a headline at the left of its text: nothing under it, and the columns beside it start at its height under no headline of their own
    const beside = new Map();
    for (const s of S_) {
      const h = s.head; if (h.minor || h.label || h.size < S * 1.8 || h.lines.length < 2 || w(h) > W * .3 || h.text.split(' ').length < 5 || body.some(b => ovl(b.x0, b.x1, h.x0, h.x1) > S && b.y0 > h.y1 - S && b.y0 < h.y1 + S * 6)) continue;
      const over = b => S_.some(o => o !== s && o.head.y1 <= b.y0 + S && o.head.y0 > h.y0 - S * 4 && ovl(o.head.x0, o.head.x1, b.x0, b.x1) > S), runs = b => body.some(q => q !== b && q.n > 60 && ovl(q.x0, q.x1, b.x0, b.x1) > w(b) * .5 && b.y0 - q.y1 > -S && b.y0 - q.y1 < S * 1.1);
      let x = h.x1; const got = []; for (const b of body.filter(b => b.n > 60 && b.x0 > h.x1 - S && b.y0 > h.y0 - S * 1.2 && b.y0 < h.y0 + S * 5).sort((a, b) => a.x0 - b.x0)) { if (b.x0 - x > S * 3 || over(b) || runs(b) || panelOf(b) !== s.panel) break; got.push(b); x = b.x1; }
      if (got.length && /^[A-Z“‘]/.test(got[0].text) && got.every(b => b.y1 > h.y1 - S * 5)) for (const b of got) if (!beside.has(b)) { beside.set(b, s); for (const q of R) if (q !== b && q.n < 60 && q.lines.length < 3 && b.y0 - q.y1 > -S && b.y0 - q.y1 < S * 2.5 && q.y0 > h.y0 - S * 2 && ovl(q.x0, q.x1, b.x0, b.x1) > 5) beside.set(q, s); }
    }
    const lost = [];
    // on photo pages: small print between the two lines of a chart box is a side note
    const frames = []; if (P.scan) for (const q of P.hr) { if (q.x1 - q.x0 < S * 12) continue; const r = P.hr.filter(r => r.y0 > q.y1 + S * 5 && r.y0 - q.y1 < H * .3 && same(q, r)).sort((a, b) => a.y0 - b.y0)[0]; if (!r) continue; const inn = R.filter(b => b.y0 > q.y0 - 2 && b.y1 < r.y1 + 2 && b.x0 > q.x0 - S && b.x1 < q.x1 + S); if (inn.length && inn.reduce((n, b) => n + b.n, 0) < 900 && !inn.some(b => b.n > 260)) frames.push({ x0: q.x0, x1: q.x1, y0: q.y0, y1: r.y1 }); }
    const framed = (b, s) => frames.some(f => inside(b, f, S) && s.head.y1 < f.y0 + S);
    for (const b of R.filter(b => !b.quote)) {
      if (beside.has(b)) { beside.get(b).blocks.push(b); continue; }
      const k = pick(b); if (!k.s) { if (body.includes(b)) lost.push(b); continue; }
      if (body.includes(b) && !k.boxed && !b.only && !framed(b, k.s)) k.s.blocks.push(b); else k.s.notes.push(b);
    }
    // a headline printed on a picture, with its text beside the picture
    for (const s of S_) {
      const h = s.head; if (s.blocks.length || h.minor || h.label || h.size < S * 2.2) continue;
      let x = h.x1, y = null; for (const b of lost.filter(b => b.n > 200 && b.x0 > h.x1 - S && b.y0 > h.y0 - S * 4 && b.y0 < h.y1 + S).sort((a, b) => a.x0 - b.x0)) {
        if (y == null ? b.x0 - x > S * 4 : b.x0 - x > W * .15 || Math.abs(b.y0 - y) > S * 2.5) break; if (S_.some(o => o !== s && o.head.y1 < b.y0 + S && b.y0 - o.head.y1 < H * .2 && ovl(o.head.x0, o.head.x1, b.x0, b.x1) > S)) break;
        s.blocks.push(b); lost.splice(lost.indexOf(b), 1); x = b.x1; y = b.y0;
      }
    }
    const cut = (n, q) => P.hr.some(r => r.y0 > n.y1 - S * .6 && r.y1 < q.y0 + S * .6 && cx(n) > r.x0 && cx(n) < r.x1 && r.x1 - r.x0 > w(n) * 1.8);
    // columns the headline does not reach: follow the neighbouring column
    for (let turn = 0; turn < 6 && lost.length; turn++) for (let i = lost.length - 1; i >= 0; i--) {
      const b = lost[i]; let best = null;
      for (const s of S_) { if (b.y1 < s.head.y0 && P.hr.some(r => r.y0 > b.y1 - S * .6 && r.y1 < s.head.y0 + S * .6 && cx(b) > r.x0 && cx(b) < r.x1 && r.x1 - r.x0 > w(b) * 1.8 && ovl(r.x0, r.x1, s.head.x0, s.head.x1) > w(s.head) * .5)) continue; for (const n of s.blocks) {
        const gap = Math.max(n.x0 - b.x1, b.x0 - n.x1); if (gap > S * 3 || Math.abs(n.size - b.size) > .4) continue;
        const sc = ovl(n.y0, n.y1, b.y0, b.y1) / Math.min(n.y1 - n.y0, b.y1 - b.y0) + (Math.abs(n.y0 - b.y0) < S * 1.5 ? 1 : 0) + (Math.abs(n.y1 - b.y1) < S * 1.5 ? .5 : 0) + (n.x1 < b.x0 && !DONE(n.text) ? .4 : 0) + (ovl(n.x0, n.x1, b.x0, b.x1) > w(b) * .8 && b.y0 - n.y1 > -S && b.y0 - n.y1 < S * 4 && !cut(n, b) ? 1.6 : 0) + (Math.abs(n.x0 - b.x0) < 3 && Math.abs(n.x1 - b.x1) < S && n.y0 - b.y1 > -2 && n.y0 - b.y1 < S * 3 && b.y1 > s.head.y0 && !cut(b, n) ? 1.6 : 0) + (s.head.size > S * 3 && b.y0 > s.head.y0 && b.y0 < s.head.y1 && b.n > 300 && b.x0 < s.head.x1 + w(b) * 1.3 && b.x0 > s.head.x0 + w(s.head) * .5 && b.font === n.font && !cut(b, n) && !cut(n, b) && !S_.some(o => o !== s && o.blocks.length && o.head.y0 > s.head.y0 && o.head.size < s.head.size * .6 && cx(o.head) > s.head.x0 && cx(o.head) < s.head.x1 && !DONE([...o.blocks].sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0).at(-1).text)) ? 1 : 0);
        const flow = n.x1 < b.x0 && b.y0 < n.y1 + S && /^[a-z]/.test(b.text) && !DONE(n.text) && !R.some(q => q !== n && body.includes(q) && q.y0 > n.y1 - S && ovl(q.x0, q.x1, n.x0, n.x1) > w(q) * .5 && !(b.y0 < n.y1 && (cut(n, q) || S_.some(h => h !== s && !h.head.minor && h.head.y0 > n.y1 - S && h.head.y1 < q.y0 + S && ovl(h.head.x0, h.head.x1, n.x0, n.x1) > w(n) * .8 && w(h.head) > w(n) * 1.8)))) ? 1.4 - Math.max(0, s.head.y0 - b.y1) / H : 0;
        if (sc + flow > .6 && (!best || sc + flow > best.sc)) best = { sc: sc + flow, s };
      } }
      if (best) { best.s.blocks.push(b); lost.splice(i, 1); }
    }
    // a column that starts mid-sentence belongs to the story that stopped mid-sentence
    const jump = s => [...s.blocks, ...s.notes].some(b => FROM.test(b.text));
    for (const s of S_) {
      const on = jump(s);
      const colsOf = []; for (const b of [...s.blocks].sort((a, b) => a.y0 - b.y0)) { const c = colsOf.find(c => ovl(c[0].x0, c[0].x1, b.x0, b.x1) > w(b) * .55); if (c) c.push(b); else colsOf.push([b]); }
      colsOf.sort((a, b) => a[0].x0 - b[0].x0);
      let prev = null;
      for (const c of colsOf) for (let i = 0; i < c.length; i++) {
        const b = c[i];
        if (/^[a-z]/.test(b.text) && !b.sub && !b.lines[0].parts?.some(p => p.start) && (!prev && !on || prev && DONE(prev.text) || prev && b.y0 - prev.y1 > S * 5 && Math.abs(b.x0 - prev.x0) > S || prev && (/^[•■]/.test(prev.text) && s.head.size < S * 2 && c.includes(prev)) || prev && cut(prev, b)) && b.n > 60) {
          const t = S_.filter(q => q !== s && q.blocks.length && (q.head.y1 <= b.y0 + S || b.x0 > q.head.x1 && b.y0 > q.head.y0 - S * 1.5 && b.y0 < q.head.y1 || b.x0 > q.head.x1 && b.y0 < q.head.y0 && b.y0 > q.head.y0 - S * 9 && q.blocks.some(z => b.font === z.font && Math.abs(z.y1 - b.y1) < S * 1.5 && !DONE(z.text) && b.x0 - z.x1 > 0 && b.x0 - z.x1 < S * 3)) && cx(b) > q.head.r0 && (cx(b) < q.head.r1 || q.blocks.some(z => !DONE(z.text) && z.n > (z.font === b.font && b.y0 < q.head.y0 ? 100 : 200) && b.x0 - z.x1 > -S && b.x0 - z.x1 < S * 3 && b.y1 < z.y1 + S * 2 && b.y1 > z.y0 && (z.y1 - b.y1 < S * 2 || DONE(b.text)))) && q.blocks.some(z => !DONE(z.text) && z.n > 60) && !apart(q, b) && q.blocks.some(z => b.x0 - z.x1 > -S && b.y0 < z.y1 + S * 2 && b.x0 - z.x1 < S * (P.scan ? 5 : 30))).sort((a, d) => d.head.y1 - a.head.y1)[0];
          if (t) { const mv = c.splice(i); if (prev && /^[•■]/.test(prev.text) && s.head.size < S * 2) for (const o of colsOf) if (o[0] && o[0].x0 > b.x1 && o[0].x0 > s.head.x1 - S) mv.push(...o.splice(0)); for (const z of mv) { s.blocks.splice(s.blocks.indexOf(z), 1); t.blocks.push(z); } break; }
        }
        if (b.n > 40 || !CAPS(b.text)) prev = b;
      }
    }
    // the title of a box does not own the columns of the big story that go on under the box
    for (const s of S_) {
      if (s.head.size > S * 2.2 || s.head.minor || s.blocks.length < 2) continue; const k = b => b.font + b.size.toFixed(1), a = s.blocks.filter(b => b.n > 40 && ovl(b.x0, b.x1, s.head.x0, s.head.x1) > S).sort((a, b) => a.y0 - b.y0)[0], rest = a ? s.blocks.filter(b => k(b) !== k(a) && b.n > 40) : [], sum = b => rest.reduce((n, z) => n + (k(z) === k(b) ? z.n : 0), 0), most = [...rest].sort((a, b) => sum(b) - sum(a))[0], o = most ? rest.filter(b => k(b) === k(most)) : []; const all = o.reduce((n, b) => n + b.n, 0); if (all < 400 || all < 600 && !(o.length > 1 && DONE(a.text)) || o.some(b => b.y0 < a.y1 && b.x0 < Math.max(a.x1, s.head.x1) - S)) continue;
      const over = t => t.head.y1 <= s.head.y0 + S && cx(s.head) > t.head.r0 && cx(s.head) < t.head.r1;
      const t = S_.filter(t => t !== s && t.head.size > s.head.size * 1.6 && t.blocks.some(z => k(z) === k(o[0]) && z.n > (over(t) ? 250 : 400) && o.some(b => Math.min(Math.abs(b.x0 - z.x1), Math.abs(z.x0 - b.x1)) < S * 4 || ovl(b.x0, b.x1, z.x0, z.x1) > w(b) * .8))).sort((a, b) => over(b) - over(a) || b.head.size - a.head.size)[0];
      if (t) { t.blocks.push(...o); s.blocks = s.blocks.filter(b => !o.includes(b)); s.box = true; }
    }
    // boxed summaries inside a bigger story become its side notes
    const area = s => { const b = [s.head, ...s.blocks]; return { x0: Math.min(...b.map(q => q.x0)), y0: Math.min(...b.map(q => q.y0)), x1: Math.max(...b.map(q => q.x1)), y1: Math.max(...b.map(q => q.y1)) }; };
    for (const s of [...S_].sort((a, b) => a.head.size - b.head.size)) {
      const n = s.blocks.reduce((k, b) => k + b.n, 0); if (n > 420 || s.head.minor || s.box && n > 150 && s.head.text.split(' ').length > 3 || n > 100 && s.head.size > S * 1.5 && s.head.text.split(' ').length > 3 && DONE([...s.blocks].sort((a, b) => a.y0 - b.y0).at(-1)?.text || '') && S_.filter(q => q !== s && q.blocks.length && q.head.font === s.head.font && Math.abs(q.head.size - s.head.size) < .3).length > 1) continue;
      const me = area(s), t = S_.filter(q => q !== s && q.blocks.length && q.head.size > s.head.size * 1.25 && q.blocks.reduce((k, b) => k + b.n, 0) > 900 && inside(me, area(q), S)).sort((a, d) => a.head.size - d.head.size)[0];
      if (t && (n < 280 || !/^[A-Z][A-Za-z ]+:/.test(s.blocks[0]?.text || ''))) { s.head.isNote = true; t.notes.push(s.head, ...(s.head.extra || []), ...s.blocks, ...s.notes); s.blocks = []; s.notes = []; }
      else if (!s.blocks.length && s.notes.length) { const u = S_.filter(q => q !== s && q.blocks.length && inside(me, area(q), S))[0]; if (u) { u.notes.push(s.head, ...s.notes); s.notes = []; } }
    }
    // text with no headline above it still gets a readable card
    const group2 = []; for (const b of lost.sort((a, b) => Math.abs(a.x0 - b.x0) < S * 1.5 ? a.y0 - b.y0 : a.x0 - b.x0)) {
      const cont = /^[a-z]/.test(b.text) && b.n > 60 && S_.filter(s => s.blocks.length && s.blocks.some(z => !DONE(z.text) && b.x0 - z.x1 < S * 4 && b.x0 > z.x1 - 2 && Math.abs(z.y0 - b.y0) < H * .15))[0];
      // the story may jump over a wide picture or chart, or go on under a sub-heading of the same column
      const far = !cont && (/^[a-z]/.test(b.text) && b.n > 200 ? S_.filter(s => s.head.size > S * 3 && s.head.y1 < b.y0 && !s.panel && s.blocks.some(z => !DONE(z.text) && z.n > 60 && b.x0 > z.x1 - 2 && b.x0 - z.x1 < W * .36 && b.y0 < z.y1 && !cut(s.head, b) && !body.some(q => q !== z && q !== b && q.n > 100 && q.x0 > z.x1 - S && q.x1 < b.x0 + S && ovl(q.y0, q.y1, Math.min(z.y0, b.y0), Math.max(z.y1, b.y1)) > S)))
        : S_.filter(s => s.head.size > S * 3 && s.far && s.blocks.some(z => s.far.includes(z) && ovl(z.x0, z.x1, b.x0, b.x1) > w(b) * .8 && b.y0 - z.y1 > -S && b.y0 - z.y1 < S * 4 && !cut(z, b) || s.far.includes(z) && /^[a-z]/.test(b.text) && !DONE(z.text) && b.x0 - z.x1 > -2 && b.x0 - z.x1 < S * 4)))[0];
      if (far) { far.blocks.push(b); (far.far = far.far || []).push(b); continue; }
      if (cont) { cont.blocks.push(b); continue; }
      const g = group2.find(g => g.some(q => Math.max(q.x0 - b.x1, b.x0 - q.x1) < S * 2.6 && Math.max(q.y0 - b.y1, b.y0 - q.y1) < S * 3 && Math.abs(q.size - b.size) < .5)); if (g) g.push(b); else group2.push([b]);
    }
    for (const g of group2) {
      if (g.reduce((n, b) => n + b.n, 0) < 160) continue;
      const x0 = Math.min(...g.map(b => b.x0)), x1 = Math.max(...g.map(b => b.x1)), y0 = Math.min(...g.map(b => b.y0));
      const t = R.filter(b => !g.includes(b) && b.n > 4 && b.n < 70 && b.y1 < y0 + S && y0 - b.y1 < S * 6 && /[A-Za-z]{3}|[\u0900-\u0dff]{2}/.test(b.text) && !STAT.test(b.text) && !/^\W*(?:mon|tues|wednes|thurs|fri|satur|sun)day\b[^]*20\d\d/i.test(b.text) && ovl(b.x0, b.x1, x0, x1) > w(b) * .5 && (b.lines[0].bold || CAPS(b.text) || b.size > S * 1.1) && !NOTITLE.test(b.text)).sort((a, b) => (y0 - a.y1 > S * 2) - (y0 - b.y1 > S * 2) || b.size - a.size)[0];
      const f = g.sort((a, b) => a.y0 - b.y0)[0], h = t || { x0: f.x0, x1: f.x1, y0: f.y0, y1: f.y0 + 1, size: S, lines: [], text: f.text.split(' ').slice(0, 9).join(' ') + '…', n: 0 };
      const cap = lines.filter(l => l.y1 < y0 + S && y0 - l.y1 < S * 5 && ovl(l.x0, l.x1, x0, x1) > (l.x1 - l.x0) * .5).map(l => (l.s.match(/[A-Z][A-Z’'&]+(?: [A-Z][A-Z’'&]+)+/) || [])[0]).filter(q => q && !NOTITLE.test(q))[0];
      if (cap && !(t && t.size > S * 1.3)) h.name = t && t.n > cap.length && t.n < 90 && t.text.includes(cap) ? t.text : cap;
      const bx = { x0, x1, y0: y0 - S * 2, y1: Math.max(...g.map(b => b.y1)) };
      S_.push({ head: h, blocks: g, notes: R.filter(b => b !== t && !g.includes(b) && !S_.some(s => s.blocks.includes(b)) && inside(b, bx, S)), loose: true });
    }
    // a big headline printed on a picture in the middle of its story: the text starts in the column at its left
    for (const s of S_.filter(s => s.head.size > S * 4 && !s.head.minor && !s.blocks.length)) {
      const t = S_.filter(t => t.loose && !t.head.lines.length && !t.head.name && t.blocks.every(b => b.x1 < s.head.x0 + S && s.head.x0 - b.x1 < S * 6) && Math.min(...t.blocks.map(b => b.y0)) < s.head.y0 && Math.max(...t.blocks.map(b => b.y1)) > s.head.y0); if (t.length !== 1 || t[0].blocks.reduce((n, b) => n + b.n, 0) < 600) continue;
      const k = b => b.font + b.size.toFixed(1), f = k(t[0].blocks[0]);
      for (const q of [t[0], ...S_.filter(q => q !== s && q.blocks.length && q.head.size < s.head.size * .5 && q.head.x0 > s.head.x1 - S && q.blocks.every(b => b.n > 200 && k(b) === f && b.y0 > s.head.y1 && b.y0 - q.head.y1 > S * 10))]) { s.blocks.push(...q.blocks); s.notes.push(...q.notes); if (q.head.lines.length) { q.head.isNote = true; s.notes.push(q.head); } q.blocks = []; q.notes = []; }
    }
    // a picture between a headline and its introduction: the text stands under the introduction
    for (const s of S_) {
      const h = s.head; if (h.minor || h.size < S * 2.2 || h.deck || s.panel || s.loose) continue; const n = s.blocks.reduce((k, b) => k + b.n, 0);
      const t = S_.filter(t => t !== s && !t.head.minor && !t.loose && t.head.size < h.size * .75 && t.head.size < S * 2 && t.head.y0 > h.y1 && t.head.y0 - h.y1 < H * .3 && Math.abs(t.head.x0 - h.x0) < S * 1.5 && t.head.x1 < h.r1 + S && t.head.text.split(' ').length > 6).sort((a, b) => a.head.y0 - b.head.y0)[0]; if (!t) continue;
      const tn = t.blocks.reduce((k, b) => k + b.n, 0); if (tn < 300 || P.hr.some(r => r.y0 > h.y1 && r.y1 < t.head.y0 && r.x1 - r.x0 > w(h) * .7 && ovl(r.x0, r.x1, h.x0, h.x1) > w(h) * .6) || !P.pics.some(p => p.y0 > h.y1 - S * 2 && p.y1 < t.head.y1 + S && ovl(p.x0, p.x1, h.x0, h.x1) > w(h) * .4 && p.y1 - p.y0 > S * 5) || S_.some(o => o !== s && o !== t && o.head.y0 > h.y1 - S && o.head.y0 < t.head.y0 && ovl(o.head.x0, o.head.x1, t.head.x0, t.head.x1) > S)) continue;
      const last = [...t.blocks].sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0).at(-1), goes = !DONE(last.text) && s.blocks.some(b => b.x0 > last.x1 - S && b.x0 - last.x1 < S * 4 && b.y0 < last.y1);
      if (n > 250 && !goes) continue;
      s.blocks.push(...t.blocks); s.notes.push(...t.notes); h.deck = t.head.text + (t.head.deck ? ' ' + t.head.deck : ''); (h.extra = h.extra || []).push(t.head, ...(t.head.extra || [])); t.blocks = []; t.notes = [];
    }
    const out = [], PHONE = /(?:^|\D)[6-9]\d{4}[ -]?\d{5}(?!\d)/;
    for (const s of S_) {
      if (s.head.size > S * 2.5) { const ph = s.blocks.filter(b => b.n < 420 && PHONE.test(b.text)); if (ph.length > 2) { const y0 = Math.min(...ph.map(b => b.y0)), y = ph.length > 6 || y0 - Math.max(s.head.y1, ...s.blocks.filter(b => b.y0 < y0 - S * 6).map(b => b.y1)) > S * 12 ? y0 - S * 6 : 1e9; s.blocks = s.blocks.filter(b => b.y0 < y); s.notes = s.notes.filter(b => b.y0 < y); } }      // small advertisements under it
      const own = s.head.own; if (own && s.blocks.includes(own)) { s.blocks = s.blocks.filter(b => Math.abs(b.size - own.size) < .3 && (b.font === own.font || b.lines.length < 2 || b.y1 < own.y1)); s.notes = s.notes.filter(b => b.y0 < own.y1 + S || Math.abs(b.size - own.size) < .3 && b.font === own.font); }      // a short news item, with an advertisement under it
      if (!s.blocks.length && s.head.size > S * 2.5) { const k = s.notes.filter(b => b.lines && (b.sub || b.lines.length > 3 && b.n > 90 && !b.isNote)); if (k.filter(b => !b.sub).length > 2) { s.blocks = k; s.notes = s.notes.filter(b => !k.includes(b)); } }      // a graphic with short texts on a coloured ground
      if (s.blocks.length) for (let i = s.notes.length - 1; i >= 0; i--) { const t = s.notes[i]; if (t.sub && t.lines && s.blocks.some(b => b.n > 90 && b.y0 - t.y1 > -S && b.y0 - t.y1 < S * 3 && ovl(b.x0, b.x1, t.x0, t.x1) > 5)) s.blocks.push(...s.notes.splice(i, 1)); }
      if (!s.blocks.length) continue;
      if (!s.panel) { const low = Math.max(...s.blocks.map(b => b.y1)); s.notes = s.notes.filter(b => !b.lines || b.goto || b.y0 < low + S * 5 || P.pics.some(p => p.y0 < low + S * 5 && b.y0 - p.y1 < S * 2 && b.y0 - p.y1 > -S * 3 && ovl(p.x0, p.x1, b.x0, b.x1) > w(b) * .5)); }
      const f = {}; for (const b of s.blocks) { const k = b.size.toFixed(1); f[k] = (f[k] || 0) + b.n; }
      const main = +Object.entries(f).sort((a, b) => b[1] - a[1])[0][0];
      const go = [...s.blocks, ...s.notes].filter(b => b.goto).pop()?.goto || null; s.notes = s.notes.filter(b => !b.only);
      const text = [], by = [];
      const mfa = {}; for (const b of s.blocks) mfa[b.font] = (mfa[b.font] || 0) + b.n; const mfA = Object.entries(mfa).sort((a, b) => b[1] - a[1])[0][0];
      s.notes = s.notes.filter(b => { if (b.font === mfA && Math.abs(b.size - main) < .1 && b.lines && b.lines.length > 3 && !b.isNote) { s.blocks.push(b); return false; } return true; });
      const mfo = {}; for (const b of s.blocks) mfo[b.font] = (mfo[b.font] || 0) + b.n; const mainF = Object.entries(mfo).sort((a, b) => b[1] - a[1])[0][0];
      for (const b of s.blocks) (b.sub || Math.abs(b.size - main) < .4 || (b.font === mainF && b.lines.length > 3 && Math.abs(b.size - main) < 1.3) ? text : s.notes).push(b);
      const first = Math.min(...text.map(b => b.y0)), left = Math.min(...text.map(b => b.x0));
      const fontN = {}; for (const b of text) fontN[b.font] = (fontN[b.font] || 0) + b.n; const mf = Object.entries(fontN).sort((a, b) => b[1] - a[1])[0][0];
      const T = [], num = [], figures = t => (t.match(/[\d.,%+*()-]/g) || []).length > (t.match(/\p{L}/gu) || []).length * .8 || !/\p{Ll}/u.test(t) && /\d/.test(t);
      const open = s.loose || s.head.label;
      for (let i = s.notes.length - 1; i >= 0; i--) if (s.notes[i].wrote) by.push(...s.notes.splice(i, 1));
      for (const b of text) {
        if (text.length > 1 && b.n < 420 && (b.text.match(/\S@\S+\.\w|\+\d[\d ()-]{7,}|\bwww\.|https?:|©|all rights reserved/gi) || []).length > 1) { s.notes.push(b); continue; }      // how to reach the publisher
        if (open && b.lines[0].bold && b.lines.length < 4 && !/^\w+ \d+, \d{4}$/.test(b.text)) { for (const l of b.lines) l.sub = true; T.push(b); continue; }
        if (b.font !== mf && !b.sub && b.lines.length < 5 && P.pics.some(p => b.y0 - p.y1 > -S && b.y0 - p.y1 < S * 1.5 && Math.abs(p.x0 - b.x0) < S * 1.5 && b.x1 < p.x1 + S && p.x1 - p.x0 > S * 9) && text.length > 2) { s.notes.push(b); continue; }      // the words under a picture
        if (!b.sub && (b.n < 42 && b.lines.length < 5 || b.n < 260 && !/\p{Ll}{3}/u.test(b.text)) && figures(b.text) && text.some(q => q.n > 200)) { s.notes.push(b); num.push(b); continue; }      // figures of a chart
        const small = !b.sub && b.lines.length <= 2 && b.text.split(' ').length < 8 && b.font !== mf && !CAPS(b.text) && b.y1 < text.filter(q => q !== b && q.font === mf && ovl(q.x0, q.x1, b.x0, b.x1) > 5).reduce((m, q) => Math.min(m, q.y0), 1e9) + S;
        if (small && !/\?$/.test(b.text) && !/@|\bby /i.test(b.text) && Math.min(...text.filter(q => q !== b && q.font === mf && ovl(q.x0, q.x1, b.x0, b.x1) > 5 && q.y0 > b.y0).map(q => q.y0)) - b.y1 > S * 5 && b.x0 > left + S * 11) { s.notes.push(b); continue; }      // a label in a chart
        ((small && !/\?$/.test(b.text)) || (/^by [A-Z]/i.test(b.text) && b.lines.length < 3 && b.n < 90) ? by : T).push(b);
      }
      // a name stands right over the text
      const signs = b => { const q = T.filter(q => q.n > 100 && q.y0 > b.y1 - S * .5 && ovl(q.x0, q.x1, b.x0, b.x1) > 5).sort((p, q) => p.y0 - q.y0)[0]; return !!q && q.y0 - b.y1 < S * 3 && b.x0 > q.x0 - S * 1.5; };
      s.notes = s.notes.filter(b => { if (!(open && b.lines[0].bold) && b.lines.length <= 3 && b.n < 90 && /[A-Za-z]{2}/.test(b.text) && (b.text.split(' ').length < 7 || /@/.test(b.text)) && b.size <= S * 1.12 && (b.y1 < first + S * 6 && ovl(b.x0, b.x1, left, left + S * 11) > 4 || b.lines[0].bold && signs(b) && !text.some(q => q.n > 60 && q.y1 < b.y0 + S && ovl(q.x0, q.x1, b.x0, b.x1) > 5) && ovl(b.x0, b.x1, left, left + S * 11) > 4) && !/[.]$/.test(b.text) && !/^(source|graphic|data)\b/i.test(b.text) && !P.pics.some(p => Math.abs(p.y1 - b.y0) < S * 2 && ovl(p.x0, p.x1, b.x0, b.x1) > 10)) { by.push(b); return false; } return true; });
      s.notes = s.notes.filter(b => {
        if (b.isNote || b.quote || b.lines.length > 3 || b.n > 90 || b.n < 4 || !(b.lines[0].bold || CAPS(b.text)) || b.size < main * .9 || b.size > main * 1.45 || /[.,:]$/.test(b.text)) return true;
        const under = T.find(t => t.y0 - b.y1 > -S * .5 && t.y0 - b.y1 < S * 1.3 && b.x0 > t.x0 - S && b.x1 < t.x1 + S && (b.x0 - t.x0 < S * 1.6 || /\?$/.test(b.text)));
        if (!under || /^[a-z]/.test(under.text) || (!/\?$/.test(b.text) && !open && !T.some(t => t.y0 < b.y0 && t !== under) && !T.some(t => t.x1 < b.x0))) return true;
        for (const l of b.lines) l.sub = true; T.push(b); return false;
      });
      // the labels of a chart are neither names nor text
      { const ok = new Set(by.filter(signs)); for (let k = 0; k < 3; k++) for (const b of by) if ([...ok].some(q => q !== b && q.y0 - b.y1 > -S && q.y0 - b.y1 < S * 2 && ovl(q.x0, q.x1, b.x0, b.x1) > 3)) ok.add(b);
        const good = new Set([...ok].map(b => b.font)), many = ok.size > 6 || by.length > 12 && ![...ok].some(b => b.lines[0].bold);
        if (ok.size || by.length > 3) for (let i = by.length - 1; i >= 0; i--) if ((many || !ok.has(by[i]) && !good.has(by[i].font)) && !by[i].wrote && !FROM.test(by[i].text) || /^(?:total|others?)$/i.test(by[i].text)) s.notes.push(...by.splice(i, 1)); }
      for (let i = by.length - 1; i >= 0; i--) if (/^[^\p{L}]*[\d%]/u.test(by[i].text) && !/@|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(by[i].text) || /\p{L}▶|▶\p{L}{2}.*▶/u.test(by[i].text)) s.notes.push(...by.splice(i, 1));
      const tiny = T.filter(b => b.n < 42 && b.lines.length < 3 && !b.lines[0].sub && !/[.?!:”’"]$/.test(b.text)); if (tiny.length > 5 && T.some(b => b.n > 200)) for (const b of tiny) s.notes.push(...T.splice(T.indexOf(b), 1));
      if (T.reduce((n, b) => n + b.n, 0) < 120) continue;
      { const share = L => { const tk = L.flatMap(b => b.text.split(/\s+/)); return tk.filter(t => /^[-+(₹$]*[\d.,/%KkHL()-]*\d[\d.,/%KkHL()-]*$/.test(t)).length / (tk.length || 1); }; if (share(T) > .45 || share([...T, ...num]) > .45 && !T.some(b => b.n > 200 && share([b]) < .25)) continue; }      // price tables
      // columns, left to right
      const order = L => flow(L, S);
      const seq = order(T);
      T.sort((a, b) => w(b) - w(a)); const C = [];
      for (const b of T) { const c = C.find(c => ovl(c.x0, c.x1, b.x0, b.x1) > w(b) * .55); if (c) c.b.push(b); else C.push({ x0: b.x0, x1: b.x1, b: [b] }); }
      C.sort((a, b) => a.x0 - b.x0); for (const c of C) c.b.sort((a, b) => a.y0 - b.y0);
      by.sort((a, b) => a.y0 - b.y0);
      let title = s.head.name || s.head.text, kicker = s.head.kicker || '';
      if (s.head.label) { const hs = T.filter(b => b.lines[0].sub), t = hs[0]; if (hs.length === 1 && seq[0] === t && t.text.split(' ').length > 3) { kicker = title; title = t.text; T.splice(T.indexOf(t), 1); seq.shift(); } }
      if (!/[A-Za-z]{2}/.test(title)) { const t = [...rest, ...H0].find(b => b !== s.head && b.n < 40 && /[A-Za-z]{3}/.test(b.text) && s.head.y0 - b.y1 > -S && s.head.y0 - b.y1 < S * 2 && ovl(b.x0, b.x1, s.head.x0, s.head.x1) > 5); if (t) title = t.text + ' ' + title; }
      s.notes.push(...by.filter(b => /^[•■]/.test(b.text))); for (let i = by.length - 1; i >= 0; i--) if (/^[•■]/.test(by[i].text)) by.splice(i, 1);
      out.push({ head: s.head, title, deck: s.head.deck || '', kicker, size: s.head.size, by, cols: C, seq, notes: s.notes, S, main, goto: go, photo: !!P.scan });
    }
    out.sort((a, b) => Math.abs(a.head.y0 - b.head.y0) < H * .06 ? a.head.x0 - b.head.x0 : a.head.y0 - b.head.y0);
    const words = {}; for (const b of [...rest, ...H0]) b.lines.forEach((l, i) => { const t = l.s.split(' '); if (i && /-$/.test(b.lines[i - 1].s)) t.shift(); if (/-$/.test(l.s)) t.pop(); for (const q of t) { const k = key(q); if (k.length > 1) words[k] = (words[k] || 0) + 1; } });
    const folio = lines.filter(l => l.y1 < H * .075 && /^\d{1,3}$/.test(l.s) && l.size > S * 1.5).map(l => +l.s)[0] || lines.filter(running).map(l => +l.s.match(SECT)[1])[0] || null;
    out.forEach(turns);
    return { list: out, lost, S, top, lines, words, folio, W, H };
  }

  /* ---------- 5. story -> readable paragraphs ---------- */
  const key = w => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const TAIL = /^(based|led|backed|owned|run|related|linked|term|year|old|only|driven|wide|like|style|free|level|friendly|focused|heavy|intensive|ready|scale|making|long|month|day|week|quarter|plus|run|strapped|ringed|hit|bound|grade|rate|time|class|party|off|out|up|in|to|of|and|the|on)$/;
  function glue(a, b, words) {              // join two lines, undoing end-of-line hyphens
    if (!a) return b; if (!b) return a;
    if (/[—–/]$/.test(a) || /^[—–]/.test(b)) return a + b;
    if (!/[-\u00ad]$/.test(a) || /\s-$/.test(a)) return a + ' ' + b;
    const head = a.replace(/[-\u00ad]$/, ''), x = key(head.split(/[\s—–“”"(]+/).pop()), y = key(b.split(/[\s—–”",.;:)?!’']/)[0]);
    if (/\u00ad$/.test(a) || words[x + y]) return head + b;
    if (words[x + '-' + y] || /^[\p{Lu}\p{N}₹$]/u.test(b) || /\p{N}$/u.test(head) || TAIL.test(y)) return a + b;
    if (x.includes('-') && (words[x.split('-').pop() + y] || (!words[y] && (!words[x.split('-').pop()] || x.split('-').pop().length < 4)))) return head + b;
    if (/^(able|ible|ments?|tions?|sions?|ness|ships?|fully?|ings?|ities|ity|ally|ances?|ences?|wards?)$/.test(y) && !x.includes('-')) return head + b;
    if (x.includes('-') || (x.length > 3 && y.length > 3 && words[x] && words[y])) return a + b;
    return head + b;
  }
  // "A" set big before "bench headed by…": a word of its own, unlike in "After"
  const AWORD = /^a(?:bout|broad|cross|do|drift|far|float|foot|gain(?:st)?|go|ground|head|ir\w*|like|live|lone|long(?:side)?|ll|mass\w*|mid(?:st)?|mount\w*|part\w*|pril|re|rise[ns]?|rou?nd|rt\w*|s|shore|side|sk|sleep|t|top|ugust|venue|void\w*|wait\w*|wake\w*|ward\w*|ware\w*|way|while)$/;
  function article(t, words) {
    const m = t.match(/^A([^\s,.;:]+)/); if (!m) return t; const k = key(m[1]);
    return /^\d/.test(m[1]) || /^\p{Lu}\p{Ll}/u.test(m[1]) || k.length > 1 && /^\p{Ll}/u.test(m[1]) && !AWORD.test('a' + k) && words[k] && !(words['a' + k] > 1) ? 'A ' + t.slice(1) : t;
  }
  const flat = (b, words) => b.lines.reduce((t, l) => glue(t, l.s, words), '');
  function compose(s, words) {
    const S = s.main, out = []; let cur = null;
    const mainFont = {}; for (const b of s.seq) for (const l of b.lines) mainFont[l.font] = (mainFont[l.font] || 0) + l.s.length;
    const mf = Object.entries(mainFont).sort((a, b) => b[1] - a[1])[0][0];
    let prev = null;
    for (const b of s.seq) {
      const X1 = Math.max(...b.lines.map(l => l.x1)), mid = b.lines.map(l => (l.x0 + l.x1) / 2), centred = b.lines.length > 2 && Math.max(...mid) - Math.min(...mid) < S * .35 && Math.max(...b.lines.map(l => l.x0)) - Math.min(...b.lines.map(l => l.x0)) > S * .5;
      const first = cur;
      b.lines.forEach((l, i) => {
        let t = l.capA ? article(l.s, words) : l.s; if (/^\S+@\S+\.\S+$/.test(t)) return; if (TURN.test(t) && t.length < 26 && /turn|contin|contd/i.test(t)) return; if (FROM.test(t)) { t = t.replace(FROM, ''); if (!t) return; }
        const h = !!l.sub || (l.bold && l.font !== mf && !(prev && cur && !cur.h && prev.bold === false && !DONE(cur.t) && !CAPS(t) && t.length > 40));
        const nb = [b.lines[i - 1], b.lines[i + 1]].filter(Boolean).filter(q => !q.drop).map(q => q.x0), ind = nb.length ? l.x0 - Math.min(...nb) : 0;
        const p = i ? b.lines[i - 1] : null, short = p && DONE(p.s) && p.x1 < X1 - S * 2.2 && l.x0 - p.x0 < S * .4;
        const fresh = !cur || h !== cur.h || (h && cur === first && /^[A-Z‘“₹]/.test(t) && (prev.base > l.base || l.base - prev.base > S * 1.7)) || l.drop || (!h && !centred && ind > S * .4 && ind < S * 3.4 && !l.wrap) || (!h && short && !l.wrap) || /^[•■●▪◆»l] (?=[A-Z])/.test(t);
        if (fresh) { cur = { t, h }; out.push(cur); } else cur.t = glue(cur.t, t, words);
        prev = l;
      });
    }
    for (let i = out.length - 2; i > 0; i--) if (out[i].h && !/\?$/.test(out[i].t) && !out[i - 1].h && !DONE(out[i - 1].t) && /^[a-z]/.test(out[i + 1].t)) out.splice(i, 1);
    for (let i = out.length - 1; i > 0; i--) if (!out[i].h && !out[i - 1].h && !DONE(out[i - 1].t) && /^[a-z]/.test(out[i].t)) { out[i - 1].t = glue(out[i - 1].t, out[i].t, words); out.splice(i, 1); }
    const clean = t => t.replace(/\s+/g, ' ').replace(/ ([,.;:?!’”)])/g, '$1').replace(/([“‘(]) /g, '$1').trim();
    if (out[0]) out[0].t = out[0].t.replace(/^\s*[:;,]\s+/, '');      // left over from "CHENNAI:" set in another font
    const paras = out.map(p => ({ t: clean(p.t), h: p.h && p.t.length < 260 })).filter(p => p.t && !/^\S+@\S+$/.test(p.t));
    const seen = new Set(), notes = [];
    for (const n of s.notes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
      const t = clean(flat(n, words)); if (n.size < S * .8 || t.length < 24 || !/[a-z]{3}.*\s.*[a-z]{3}/.test(t) || TURN.test(t) && t.length < 26 || seen.has(t)) continue;
      seen.add(t); notes.push(t);
    }
    const by = (s.photo ? s.by.filter(b => { const t = b.text; return t.split(' ').length < 9 && !/\d{3}|%|₹|[,(]$/.test(t.replace(/\b20\d\d\b/g, '')) && !(b.lines[0].bold && /[a-z]{4,}.*[a-z]{4,}.*[a-z]{4,}/.test(t) && !/^[A-Z]/.test(t)); }) : s.by).map(b => clean(flat(b, words))).filter(t => !FROM.test(t) && /[A-Za-z]{2}/.test(t)).map(t => t.replace(/\S+@\S+\s*/g, '').trim()).filter(Boolean);
    while (paras.length > 1 && paras[0].h && CAPS(paras[0].t) && paras[0].t.split(' ').length < 4 && !/[?:.]/.test(paras[0].t)) by.push(paras.shift().t);
    const title = s.head.none && paras[0] ? opening(paras[0].t) : clean(s.head.lines.length && !s.head.name && s.title === s.head.text ? flat(s.head, words) : s.title);
    const deck = s.head.extra && s.deck ? clean(s.head.extra.map(d => flat(d, words)).join(' ')) : '';
    return { title, deck, kicker: s.kicker, by: by.join(', ').replace(/&, /g, '& ').replace(/,,/g, ','), paras, notes };
  }
  /* "Turn to page 6" -> the other half of the story */
  function link(pages) {                    // pages: [{n, folio, list}]
    const bag = s => new Set(s.seq.flatMap(b => b.text.split(/[^\p{L}\p{N}&]+/u)).filter(w => w.length > 3 && /^\p{Lu}/u.test(w)));
    const wordsOf = t => new Set(t.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []), same = (a, b) => { const A = wordsOf(a), B = wordsOf(b); let k = 0; for (const w of A) if (B.has(w)) k++; return k > 2 ? k / Math.min(A.size, B.size) : 0; };
    const hints = (a, b) => { const A = [...wordsOf(a)].filter(w => w.length > 2).map(w => w.slice(0, 5)), B = [...wordsOf(b)].map(w => w.slice(0, 5)); return A.length > 1 && A.every(w => B.includes(w)); };
    const plain = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    // how much two halves have in common: a name in few stories of this paper says more than "Bank" or "India", and words in both headlines say most
    const bags = new Map(), heads = new Map(), seen = {}, inHeads = {}, STOP = /^(the|and|for|with|from|over|into|after|amid|says|will|that|are|has|its|out|new|not|but|may|can|how|why|who|was|this)$/;
    for (const p of pages) for (const q of p.list) { bags.set(q, bag(q)); heads.set(q, new Set([...wordsOf(q.title)].filter(w => !STOP.test(w)).map(w => w.replace(/(?:es|s|’s)$/, '').slice(0, 6)))); for (const w of bags.get(q)) seen[w] = (seen[w] || 0) + 1; for (const w of heads.get(q)) inHeads[w] = (inHeads[w] || 0) + 1; }
    const all = bags.size, near = (s, q) => { const A = bags.get(s), B = bags.get(q); let k = 0, sum = 0, top = 0; for (const w of A) if (B.has(w)) { k++; sum += Math.min(1, Math.log((all + 1) / seen[w]) / 3); } for (const w of heads.get(s)) if (heads.get(q).has(w)) top += Math.min(1, Math.log((all + 1) / inHeads[w]) / 3); return { k, top, sc: sum / Math.sqrt(Math.min(A.size, B.size) || 1) + top * .45 }; };
    for (const a of pages) for (const s of a.list) {
      if (!s.turn || s.next || s.noNext) continue; const here = a.folio || 1; let best = null; const name = s.turnName ? plain(s.turnName) : '';
      for (const b of pages) if (b !== a && (b.folio === s.turn || (!pages.some(q => q.folio === s.turn) && b.n === s.turn))) for (const q of b.list) {
        if (q.prev || q.noPrev || q === s || ring(s, q)) continue; const like = same(s.title, q.title); if (like > .59) { if (!best || 3 + like > best.sc) best = { sc: 3 + like, q, b }; continue; }
        if (name && ([q.title, q.kicker].some(t => t && plain(t).startsWith(name)) || hints(s.turnName, q.title + ' ' + q.kicker))) { best = { sc: 9, q, b }; continue; }
        if (!(q.from || /^[a-z]/.test(q.seq[0].text))) continue;
        const z = near(s, q), sc = z.sc + (q.from === here ? .5 : 0);
        if ((z.k > 2 || z.k && z.top > .9) && (!best || sc > best.sc)) best = { sc, q, b };
      }
      if (best) { s.next = best.q; best.q.prev = s; }
    }
    for (const b of pages) for (const q of b.list) {   // the "from page 1" half whose first half lost its marker
      if (!q.from || q.prev || q.noPrev) continue; let best = null;
      for (const a of pages) if (a !== b && (a.folio === q.from || (q.from === 1 && !a.folio && a.n < b.n))) for (const s of a.list) {
        if (s.next || s.noNext || ring(s, q) || DONE(s.seq[s.seq.length - 1].text) && !s.turn) continue; const { k, sc } = near(s, q);
        if (k > 2 && (!best || sc > best.sc)) best = { sc, s };
      }
      if (best) { best.s.next = q; q.prev = best.s; }
    }
  }
  function full(s, words) {
    while (s.prev) s = s.prev; const c = compose(s, words); c.pages = [s.page];
    for (let q = s.next; q; q = q.next) {
      const d = compose(q, words); c.pages.push(q.page);
      const z = c.paras[c.paras.length - 1], f = d.paras[0];
      if (z && f && !z.h && !f.h && (/^[a-z]/.test(f.t) || !END.test(z.t))) { z.t = glue(z.t, f.t, words); d.paras.shift(); }
      c.paras.push(...d.paras); c.notes.push(...d.notes.filter(n => !c.notes.includes(n)));
    }
    c.words = c.paras.reduce((n, p) => n + p.t.split(' ').length, 0); return c;
  }
  const ring = (s, q) => { for (let x = q; x; x = x.next) if (x === s) return true; return false; };      // would joining q to s go round in a circle?

  /* ---------- 6. corrections: stories the reader drew, resized, merged or split ---------- */
  const shapes = s => [[s.head, 1], ...(s.head.extra || []).map(b => [b, 0]), ...s.by.map(b => [b, 0]), ...s.seq.map(b => [b, 0]), ...s.notes.filter(b => b.x0 != null).map(b => [b, 0])].filter(([b]) => b.x1 > b.x0);
  const join = bs => bs.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: 0, y1: 0 });
  const boxOf = s => join(shapes(s).map(([b]) => b));
  const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
  const like = (a, b) => { const i = ovl(a.x0, a.x1, b.x0, b.x1) * ovl(a.y0, a.y1, b.y0, b.y1); return i / (area(a) + area(b) - i || 1); };      // 1 = the same box
  const midIn = (b, r) => { const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1; };
  const taken = (b, m) => midIn(b, m.clip) && m.rects.some(r => midIn(b, r));
  const reset = b => { const q = { ...b, text: b.lines.map(l => l.s).join(' ') }; q.n = q.text.length; if (b.lines.length) Object.assign(q, join(b.lines)); return q; };
  const opening = t => { const w = t.split(' '); return w.length > 9 ? w.slice(0, 9).join(' ') + '…' : t; };

  // m = { rects, clip }: the words whose middle is in one of the rects and inside the clip
  function build(P, m) {
    const Q = { ...P, items: P.items.filter(i => taken(i, m)) }, total = Q.items.reduce((n, i) => n + i.s.trim().length, 0); if (!total) return null;
    const count = s => shapes(s).reduce((n, [b]) => n + (b.text || '').length, 0);
    let L = []; try { L = stories(Q).list; } catch (e) { }
    const sub = b => ({ ...b, lines: b.lines.map(l => ({ ...l, sub: true })) });
    let s;
    if (L.length && L.reduce((n, q) => n + count(q), 0) > total * .8) {      // the finder can split these words itself: put its parts back together
      const most = Math.max(...L.map(q => q.size)), i = L.findIndex(q => q.size > most * .8); s = L[i];
      const rest = L.filter(q => q !== s), top = rest.filter(q => q.head.y1 < s.head.y0 && ovl(q.head.x0, q.head.x1, s.head.x0, s.head.x1) > 0);
      s = { ...s, seq: [...s.seq, ...[...top, ...rest.filter(q => !top.includes(q))].flatMap(q => [...(q.head.lines.length ? [sub(q.head)] : []), ...q.seq])], notes: [...s.notes, ...rest.flatMap(q => q.notes)] };
    } else {
      const A = analyse(Q), S = A.S, all = [...A.rest, ...A.heads]; if (!all.length) return null;
      const most = Math.max(0, ...A.heads.map(h => h.size)), head = A.heads.filter(h => h.size > most * .8).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)[0];
      const seq = flow(all.filter(b => b !== head).map(b => A.heads.includes(b) ? sub(b) : b), S), b0 = seq[0] || head;
      const h = head || { x0: b0.x0, x1: b0.x0, y0: b0.y0, y1: b0.y0, lines: [], text: opening(b0.text), size: S, none: true };
      s = { head: h, title: h.text, deck: '', kicker: '', size: h.size, by: [], cols: [], seq: seq.length ? seq : [{ ...head, lines: head.lines }], notes: [], S, main: S, photo: !!P.scan };
    }
    turns(s); s.made = m; return s;
  }
  /* the page's stories after the corrections kept for this paper: fix = { made: [m], gone: [box] } */
  function correct(R, fix) {
    const auto = R.auto = R.auto || R.list, made = fix?.made || [], gone = fix?.gone || []; if (!R.P) return R.list;
    const kept = [];
    for (const s of auto) {
      s.next = s.prev = null; const box = boxOf(s); if (gone.some(g => like(g, box) > .8)) continue;
      if (!made.some(m => shapes(s).some(([b]) => (b.lines || []).some(l => taken(l, m))))) { kept.push(s); continue; }
      const cut = bs => bs.map(b => b.lines ? reset({ ...b, lines: b.lines.filter(l => !made.some(m => taken(l, m))) }) : b).filter(b => !b.lines || b.lines.length);
      const seq = cut(s.seq), left = seq.reduce((n, b) => n + b.n, 0), was = s.seq.reduce((n, b) => n + b.n, 0); if (!seq.length || left < Math.max(120, was * .25)) continue;      // its words now belong to a corrected story
      const [head] = cut([s.head]), lost = !head && s.head.lines.length, x = seq[0];
      const h = lost ? { x0: x.x0, x1: x.x0, y0: x.y0, y1: x.y0, lines: [], text: opening(x.text), size: s.size, none: true } : { ...s.head, ...(head || {}), extra: s.head.extra && cut(s.head.extra) };
      kept.push({ ...s, head: h, title: lost ? h.text : s.title === s.head.text ? h.text : s.title, deck: s.head.extra ? s.deck : lost ? '' : s.deck, seq, by: cut(s.by), notes: cut(s.notes) });
    }
    const out = [...kept, ...made.map(m => build(R.P, m)).filter(Boolean)], H = R.P.H;
    out.sort((a, b) => Math.abs(a.head.y0 - b.head.y0) < H * .06 ? a.head.x0 - b.head.x0 : a.head.y0 - b.head.y0);
    for (const s of out) s.page = R.n; return R.list = out;
  }
  const seek = (pages, at) => { let best = null, k = .45; for (const s of pages.find(R => R?.n === at.n)?.list || []) { const q = like(boxOf(s), at.box); if (q > k) { k = q; best = s; } } return best; };
  /* join the parts of every story again: the reader's own links first, then what the paper itself says */
  function relink(pages, fix) {
    pages = pages.filter(Boolean); for (const R of pages) for (const s of R.list) { s.next = s.prev = null; s.noNext = s.noPrev = s.byHand = false; }
    for (const c of fix?.cuts || []) { const a = seek(pages, c.a), b = seek(pages, c.b); if (a) a.noNext = true; if (b) b.noPrev = true; }
    for (const c of fix?.links || []) { const a = seek(pages, c.a), b = seek(pages, c.b); if (a && b && a !== b && !a.next && !b.prev && !ring(a, b)) { a.next = b; b.prev = a; a.byHand = true; } }
    link(pages);
  }

  /* ---------- 7. words the photo reader wasn't sure of ---------- */
  // gives, for each paragraph, { index of the word: how sure in % }
  function unsure(s, paras, pageOf) {
    const F = []; let any = false; while (s.prev) s = s.prev;
    for (let q = s; q; q = q.next) {
      const low = pageOf(q.page)?.low || [];
      for (const b of q.seq) for (const l of b.lines) {
        const tk = l.s.split(' ').map(t => ({ t, c: 0 }));
        for (const w of low) { const x = (w.x0 + w.x1) / 2, y = (w.y0 + w.y1) / 2; if (x < l.x0 - 1 || x > l.x1 + 1 || y < l.y0 - 1 || y > l.y1 + 1) continue; const k = tk.find(t => !t.c && t.t === w.s) || tk.find(t => !t.c && w.s.length > 1 && t.t.includes(w.s)); if (k) { k.c = w.c; any = true; } }
        F.push(...tk);
      }
    }
    if (!any) return []; let j = 0;
    return paras.map(p => {
      const out = {}; p.t.split(' ').forEach((t, i) => {
        for (let k = j; k < Math.min(F.length, j + 30); k++) {
          const f = F[k], bare = f.t.replace(/-$/, ''), two = f.t !== t && bare.length > 1 && t.startsWith(bare) && F[k + 1] && t.endsWith(F[k + 1].t.slice(-3));
          if (f.t !== t && !two) continue; const c = two ? Math.min(f.c || 101, F[k + 1].c || 101) % 101 : f.c; if (c) out[i] = c; j = k + (two ? 2 : 1); return;
        }
      }); return out;
    });
  }

  /* ---------- 8. what kind of page is it, and which day's paper? ---------- */
  const KINDS = [
    ['Classifieds', /\b(classifieds?|tenders?|public notices?|matrimonials?|obituar(?:y|ies)|situations? vacant)\b/i, /\b(e-?tender|e-?auction|auction|undersigned|hereby|notice inviting|public notice|authori[sz]ed officer|sealed bids?|borrower|secured creditor|sarfaesi|corrigendum|bidders?|possession notice|earnest money)\b/gi],
    ['Editorial', /\b(opinions?|editorials?|edit ?page|op-?ed|comment(?:ary)?|perspectives?|views?|think|letters to the editor|columns?)\b/i, null],
    ['Sports', /\b(sports?|cricket|football|the game)\b/i, /\b(cricket|wickets?|innings|batters?|bowlers?|test match|odi|t20|ipl|goals?|midfielder|striker|coach|tournament|semi-?finals?|grand slam|premier league|olympics?|badminton|tennis|hockey|quarter-?finals?)\b/gi],
    ['Business', /\b(business|econom(?:y|ics)|markets?|money|compan(?:y|ies)|corporate|financ(?:e|ial)|banking|commodit(?:y|ies)|industry|invest(?:ing|ment|or)s?|stocks?|start-?ups?|mint money|personal finance)\b/i, /\b(crore|shares?|sensex|nifty|rbi|sebi|investors?|profit|revenue|ipo|fiscal|inflation|gdp|equity|bonds?|stocks?|quarter|market)\b/gi]];
  function section(R, first) {
    if (first) return 'Front'; if (!R?.P) return 'Other';
    const H = R.P.H, head = R.P.items.filter(i => i.y1 < H * .085 && i.s.trim().length < 40).map(i => i.s).join(' '), body = R.P.items.filter(i => i.y1 >= H * .085).map(i => i.s).join(' '), n = body.split(/\s+/).length || 1;
    const hits = re => re ? (body.match(re) || []).length / n * 1000 : 0, [cl, , sp, bu] = KINDS;
    if (n > 200 && hits(cl[2]) > 7) return 'Classifieds';
    for (const [name, top] of KINDS) if (top.test(head)) return name;
    if (n > 200 && hits(sp[2]) > 9 && hits(sp[2]) > hits(bu[2])) return 'Sports'; if (n > 200 && hits(bu[2]) > 11) return 'Business';
    return R.list.length ? 'News' : 'Other';
  }
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function dated(t) {                       // "30_12_2026", "20261210", "30 Dec 2026", "December 30, 2026" -> "2026-12-30"
    const ok = (y, m, d) => { y = +y; m = +m; d = +d; if (y < 100) y += 2000; return y > 1900 && y < 2100 && m > 0 && m < 13 && d > 0 && d < 32 ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : ''; }, mon = m => MON.indexOf(m.slice(0, 3).toLowerCase()) + 1;
    const all = [
      [/(?<!\d)(20\d\d)[-_. /]?([01]\d)[-_. /]?([0-3]\d)(?!\d)/, m => ok(m[1], m[2], m[3])], [/(?<!\d)([0-3]?\d)[-_. /]([01]?\d)[-_. /]((?:20)?\d\d)(?!\d)/, m => ok(m[3], m[2], m[1])], [/(?<!\d)([0-3]\d)([01]\d)(20\d\d)(?!\d)/, m => ok(m[3], m[2], m[1])],
      [/(?<!\d)([0-3]?\d)(?:st|nd|rd|th)?[-_., ]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_., ]*(20\d\d)/i, m => ok(m[3], mon(m[2]), m[1])], [/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_., ]+([0-3]?\d)(?:st|nd|rd|th)?[-_., ]+(20\d\d)/i, m => ok(m[3], mon(m[1]), m[2])]];
    for (const [re, f] of all) { const m = t.match(re), d = m && f(m); if (d) return d; } return '';
  }

  /* any rectangle the reader drags over */
  function region(P, r, words) {
    const hit = i => (i.x0 + i.x1) / 2 > r.x0 && (i.x0 + i.x1) / 2 < r.x1 && (i.y0 + i.y1) / 2 > r.y0 && (i.y0 + i.y1) / 2 < r.y1;
    const Q = { ...P, items: P.items.filter(hit), panels: [] }; if (!Q.items.some(i => i.s.trim())) return null;
    const A = analyse(Q), all = [...A.rest, ...A.heads], big = A.heads.sort((a, b) => b.size - a.size)[0];
    const blocks = all.filter(b => b !== big), loose = blocks.filter(b => b.lines.length < 3).reduce((n, b) => n + b.n, 0), total = blocks.reduce((n, b) => n + b.n, 0) || 1;
    const tok = A.lines.flatMap(l => l.s.split(/\s+/)).filter(Boolean), nums = tok.filter(t => /^[-+₹$(]?[\d.,]*\d[\d.,%)]*$/.test(t)).length;
    if (loose / total > .6 || nums / (tok.length || 1) > .4) {                // tables: keep the rows
      const rows = []; for (const l of [...A.lines].sort((a, b) => a.base - b.base || a.x0 - b.x0)) { const z = rows[rows.length - 1]; if (z && Math.abs(z.base - l.base) < A.S * .4) z.c.push(l); else rows.push({ base: l.base, c: [l] }); }
      return { title: 'Selected area', deck: '', kicker: '', by: '', notes: [], pages: [], rows: rows.map(z => z.c.sort((a, b) => a.x0 - b.x0).map(l => l.s)), paras: [], words: 0 };
    }
    const C = []; for (const b of [...blocks].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))) { const c = C.find(c => ovl(c.x0, c.x1, b.x0, b.x1) > (b.x1 - b.x0) * .55); if (c) c.b.push(b); else C.push({ x0: b.x0, x1: b.x1, b: [b] }); }
    const seq = C.sort((a, b) => a.x0 - b.x0).flatMap(c => c.b.sort((a, b) => a.y0 - b.y0));
    const c = compose({ head: big || { lines: [], text: 'Selected area' }, title: big ? big.text : 'Selected area', deck: '', kicker: '', seq, notes: [], by: [], main: A.S }, words);
    c.pages = []; c.words = c.paras.reduce((n, p) => n + p.t.split(' ').length, 0); return c;
  }
  return { shapes, boxOf, like, build, correct, relink, seek, unsure, section, dated, read, photo, region, toLines, analyse, stories, compose, link, full, glue, ovl, inside, END, DONE, TURN, FROM, CAPS, med };
})();
if (typeof module !== 'undefined') module.exports = Core;
