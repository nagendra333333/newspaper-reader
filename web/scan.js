/* Page photos: turns recognised words + the page image into the same page description that Core.read gives.
   Runs beside the recognition engine (in a Web Worker) and in Node for tests. */
const Scan = (() => {
  const med = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  const XL = /[acemnorsuvwxz]/, AL = /[bdfhklA-Z0-9]/, INDIC = /[\u0900-\u0dff]/;

  const SURE = 70, at = (b, f) => ({ x0: +(b.x0 * f).toFixed(1), y0: +(b.y0 * f).toFixed(1), x1: +(b.x1 * f).toFixed(1), y1: +(b.y1 * f).toFixed(1) });      // below 70% a word is marked as unsure

  /* ---- clean-up before reading: straighten, even out the paper, blank the margins ---- */
  function tilt(g, W, H) {                   // how far the page leans, in degrees
    const k = Math.max(1, Math.round(W / 900)), w = Math.floor(W / k), h = Math.floor(H / k), pt = [], row = new Float32Array(w), r = 14;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 0; x < w; x++) { let n = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) n += g[(y * k + j) * W + x * k + i]; row[x] = n / (k * k); }
      let sum = 0; for (let x = 0; x < Math.min(r, w); x++) sum += row[x];      // darker than its neighbours on the line = ink
      for (let x = 0; x < w; x++) { if (x + r < w) sum += row[x + r]; if (x - r - 1 >= 0) sum -= row[x - r - 1]; const m = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1); if (row[x] < m * .82) pt.push(x - w / 2, y); }
    }
    if (pt.length < 4000) return 0; const step = Math.max(2, Math.ceil(pt.length / 240000) * 2);
    const score = a => { const t = Math.tan(a * Math.PI / 180), b = new Float32Array(h * 2 + 8); for (let i = 0; i < pt.length; i += step) { const y = pt[i + 1] - pt[i] * t + h * .1 + 2, q = y | 0, f = y - q; if (q >= 0 && q < b.length - 1) { b[q] += 1 - f; b[q + 1] += f; } } let s = 0; for (let i = 1; i < b.length; i++) { const d = b[i] - b[i - 1]; s += d * d; } return s; };
    let best = 0, top = score(0); const zero = top; for (let a = -4; a <= 4.001; a += .2) { const s = score(a); if (s > top) { top = s; best = a; } }
    const c = best; for (let a = c - .2; a <= c + .2001; a += .04) { const s = score(a); if (s > top) { top = s; best = a; } }
    return top > zero * 1.04 && Math.abs(best) >= .08 ? +best.toFixed(2) : 0;
  }
  function turn(g, W, H, deg) {              // rotate about the middle; new corners are paper-white
    const o = new Uint8Array(W * H).fill(255), a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), X = W / 2, Y = H / 2;
    for (let y = 0; y < H; y++) { let u = -X * c - (y - Y) * s + X, v = -X * s + (y - Y) * c + Y, k = y * W; for (let x = 0; x < W; x++, k++, u += c, v += s) {
      const i = u | 0, j = v | 0; if (u < 0 || v < 0 || i >= W - 1 || j >= H - 1) continue; const p = j * W + i, fx = u - i, fy = v - j;
      o[k] = (g[p] * (1 - fx) + g[p + 1] * fx) * (1 - fy) + (g[p + W] * (1 - fx) + g[p + W + 1] * fx) * fy;
    } } return o;
  }
  function even(g, W, H) {                   // divide by the colour of the paper around each spot, then sharpen the ink
    const B = Math.max(24, Math.round(W / 60)), w = Math.ceil(W / B), h = Math.ceil(H / B), bg = new Float32Array(w * h), all = new Uint32Array(256);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = new Uint32Array(256); let n = 0; for (let y = j * B; y < Math.min(H, j * B + B); y += 2) for (let x = i * B; x < Math.min(W, i * B + B); x += 2) { q[g[y * W + x]]++; n++; } let t = 0, v = 255; while (v > 0 && (t += q[v]) < n * .12) v--; bg[j * w + i] = v; all[v]++; }
    let t = 0, paper = 255; while (paper > 0 && (t += all[paper]) < w * h * .35) paper--; const least = paper * .5, m = new Float32Array(w * h);      // dark panels stay dark
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = bg[j * w + i]; if (v < least) { m[j * w + i] = paper; continue; } let n = 0, s = 0; for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) if (bg[y * w + x] >= least) { n++; s += bg[y * w + x]; } m[j * w + i] = s / n; }
    const dark = new Uint32Array(256), o = new Uint8Array(W * H); let k = 0;
    for (let y = 0; y < H; y++) { const v = Math.max(0, Math.min(h - 1.001, (y + .5) / B - .5)), j = v | 0, fy = v - j, j1 = Math.min(h - 1, j + 1); for (let x = 0; x < W; x++, k++) { const u = Math.max(0, Math.min(w - 1.001, (x + .5) / B - .5)), i = u | 0, fx = u - i, i1 = Math.min(w - 1, i + 1), b = (m[j * w + i] * (1 - fx) + m[j * w + i1] * fx) * (1 - fy) + (m[j1 * w + i] * (1 - fx) + m[j1 * w + i1] * fx) * fy, z = Math.min(255, g[k] / b * 255); o[k] = z; if (!(x & 3 || y & 3)) dark[z | 0]++; } }
    let n = 0, lo = 0; const total = dark.reduce((a, b) => a + b, 0); while (lo < 120 && (n += dark[lo]) < total * .02) lo++;
    const map = new Uint8Array(256); for (let v = 0; v < 256; v++) { map[v] = 255 * Math.max(0, Math.min(1, (v - lo) / (250 - lo))); }      // gentle: a harder black and white loses thin letters
    for (let i = 0; i < o.length; i++) o[i] = map[o[i]]; return o;
  }
  function margins(g, W, H) {                // dark scan edges, and specks outside the printed area, become paper
    const dark = (x0, y0, x1, y1) => { let n = 0, d = 0; const sx = Math.max(1, (x1 - x0) >> 9), sy = Math.max(1, (y1 - y0) >> 9); for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) { n++; if (g[y * W + x] < 110) d++; } return d / n; };
    const s = Math.max(4, Math.round(W / 250)), e = { x0: 0, y0: 0, x1: W, y1: H }, far = .12, empty = .0025;
    while (e.y0 < H * far && dark(0, e.y0, W, e.y0 + s) > .55) e.y0 += s; while (e.y1 > H * (1 - far) && dark(0, e.y1 - s, W, e.y1) > .55) e.y1 -= s;
    while (e.x0 < W * far && dark(e.x0, 0, e.x0 + s, H) > .55) e.x0 += s; while (e.x1 > W * (1 - far) && dark(e.x1 - s, 0, e.x1, H) > .55) e.x1 -= s;
    let { x0, y0, x1, y1 } = e;
    while (y0 < H * .1 && dark(e.x0, y0, e.x1, y0 + s) < empty) y0 += s; while (y1 > H * .9 && dark(e.x0, y1 - s, e.x1, y1) < empty) y1 -= s; while (x0 < W * .1 && dark(x0, e.y0, x0 + s, e.y1) < empty) x0 += s; while (x1 > W * .9 && dark(x1 - s, e.y0, x1, e.y1) < empty) x1 -= s;
    const p = s * 2, r = { x0: Math.max(e.x0, x0 - p), y0: Math.max(e.y0, y0 - p), x1: Math.min(e.x1, x1 + p), y1: Math.min(e.y1, y1 + p) };
    for (let y = 0; y < H; y++) { if (y < r.y0 || y >= r.y1) g.fill(255, y * W, y * W + W); else { g.fill(255, y * W, y * W + r.x0); g.fill(255, y * W + r.x1, y * W + W); } } return r;
  }
  function clean(g, W, H) { const e = even(g, W, H), skew = tilt(e, W, H); g = skew ? turn(e, W, H, skew) : e; margins(g, W, H); return { g, skew }; }

  /* ---- small image helpers (g = grey bytes, W wide) ---- */
  function otsu(g, W, x0, y0, x1, y1) {
    const h = new Uint32Array(256); let n = 0, sum = 0;
    for (let y = y0; y < y1; y++) for (let x = x0, k = y * W + x0; x < x1; x++, k++) { h[g[k]]++; n++; sum += g[k]; }
    let wB = 0, sB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) { wB += h[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * h[i]; const d = sB / wB - (sum - sB) / wF, v = wB * wF * d * d; if (v > best) { best = v; t = i; } }
    let dark = 0; for (let i = 0; i <= t; i++) dark += h[i];
    return { t, inv: dark > n * .6 };
  }
  // separate ink shapes in a box
  function shapes(g, W, H, b, bin) {
    const x0 = Math.max(0, b.x0 | 0), y0 = Math.max(0, b.y0 | 0), x1 = Math.min(W, Math.ceil(b.x1)), y1 = Math.min(H, Math.ceil(b.y1)), w = x1 - x0, h = y1 - y0; if (w < 2 || h < 2) return [];
    const { t, inv } = bin || otsu(g, W, x0, y0, x1, y1), m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = (g[(y + y0) * W + x + x0] <= t) !== inv ? 1 : 0;
    const out = [], st = [];
    for (let s = 0; s < m.length; s++) {
      if (m[s] !== 1) continue; const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0 }; st.push(s); m[s] = 2;
      while (st.length) { const k = st.pop(), x = k % w, y = (k - x) / w; c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = Y * w + X; if (m[q] === 1) { m[q] = 2; st.push(q); } } }
      out.push({ x0: c.x0 + x0, y0: c.y0 + y0, x1: c.x1 + x0 + 1, y1: c.y1 + y0 + 1, n: c.n });
    }
    return out;
  }

  /* ---- the rupee sign: the recognition engine has no such letter, so its picture is checked ---- */
  const GX = 12, GY = 16;
  function patch(g, W, b) {                 // glyph picture squeezed to 12x16, ink = 1
    const w = b.x1 - b.x0, h = b.y1 - b.y0, v = new Float32Array(GX * GY + 1); let lo = 255, hi = 0;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { const p = g[y * W + x]; if (p < lo) lo = p; if (p > hi) hi = p; }
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const ya = b.y0 + j * h / GY, yb = b.y0 + (j + 1) * h / GY, xa = b.x0 + i * w / GX, xb = b.x0 + (i + 1) * w / GX; let s = 0, n = 0;
      for (let y = Math.floor(ya); y < Math.ceil(yb); y++) for (let x = Math.floor(xa); x < Math.ceil(xb); x++) { const f = (Math.min(x + 1, xb) - Math.max(x, xa)) * (Math.min(y + 1, yb) - Math.max(y, ya)); s += f * (hi - g[Math.min(y, b.y1 - 1) * W + Math.min(x, b.x1 - 1)]); n += f; }
      v[j * GX + i] = s / n / Math.max(1, hi - lo);
    }
    v[GX * GY] = w / h; return v;
  }
  // the first real shape of a word that may be a price
  function lead(g, W, H, word) {
    const y = word.symbols, k = y.findIndex(s => /[^\s("'“‘\[]/.test(s.text)); if (k < 0) return null;
    const first = y[k].bbox, h = word.bbox.y1 - word.bbox.y0, all = shapes(g, W, H, { x0: word.bbox.x0 - 3, y0: word.bbox.y0 - 2, x1: word.bbox.x1 + 3, y1: word.bbox.y1 + 2 }).filter(c => c.n > 6 && c.y1 - c.y0 > h * .1).sort((a, b) => a.x0 - b.x0);
    const tall = Math.max(0, ...all.map(c => c.y1 - c.y0)); if (!tall) return null;
    const at = all.findIndex(c => c.y1 - c.y0 > tall * .55 && c.x1 > first.x0 - tall * .1); if (at < 0) return null;
    const c = { ...all[at] }; for (const d of all) if (d.x0 < c.x1 - 1 && d.x1 <= c.x1 + tall * .12 && d !== all[at] && d.x0 >= c.x0 - tall * .12) { c.x0 = Math.min(c.x0, d.x0); c.x1 = Math.max(c.x1, d.x1); c.y0 = Math.min(c.y0, d.y0); c.y1 = Math.max(c.y1, d.y1); }
    const rest = all.filter(d => d.x0 >= c.x1 - 2), big = rest.filter(d => d.y1 - d.y0 > tall * .55).length;
    return { box: c, k, big, tall };
  }

  const rupee = v => { if (!Scan.model) return -9; let z = Scan.model.b; for (let i = 0; i < v.length; i++) z += v[i] * Scan.model.w[i]; return z; };
  const units = t => { let n = 0; for (const c of t) n += c === '1' ? .78 : /[.,'’)]/.test(c) ? .5 : /[-–]/.test(c) ? .62 : /[A-Zm%]/.test(c) ? 1.25 : 1; return n; };
  function pitch(g, W, H, words) {          // how wide a printed digit is on this page, compared with its height
    const v = []; for (const w of words) { if (!/^\d[\d,.]{2,}$/.test(w.text) || v.length > 60) continue; const r = lead(g, W, H, w); if (r && rupee(patch(g, W, r.box)) < -1) v.push((w.symbols[w.symbols.length - 1].bbox.x1 - w.symbols[0].bbox.x0) / units([...w.text]) / r.tall); }
    return v.length > 5 ? med(v) : 0;
  }
  function fixPrice(g, W, H, w) {           // "37,280" -> "₹7,280"
    if (!/\d/.test(w.text) || w.text.length > 24) return w.text;
    const r = lead(g, W, H, w); if (!r) return w.text;
    const T = [...w.text], first = T[r.k], z = rupee(patch(g, W, r.box)), num = /\d/.test(T[r.k + 1] || '') || /\d/.test(first);
    if (!num || /[$£]/.test(first) && z < 2 || z < (first === '%' ? -99 : first === '€' ? -3 : /\d/.test(first) ? 1.2 : 0)) return w.text;
    if (/\d/.test(first)) {                 // was this digit really the sign (replace it) or was the sign skipped (add it)?
      const span = w.symbols[w.symbols.length - 1].bbox.x1 - r.box.x1, fit = t => Math.abs(Math.log(Math.max(.05, span / units(t) / r.tall) / (Scan.pitch || .62)));
      const keep = fit(T.slice(r.k)), drop = T.length > r.k + 1 ? fit(T.slice(r.k + 1)) : 9, n = T.slice(r.k).filter(c => /[\dA-Za-z%]/.test(c)).length;
      let add = keep < drop; if (Math.abs(keep - drop) < .06) add = r.big >= n;
      const over = (w.symbols[r.k].bbox.x1 - r.box.x1) / r.tall; if (over < .22 && w.symbols[r.k].bbox.x0 > r.box.x0 - r.tall * .3) add = false; else if (over > .32) add = true;
      if (add) { T.splice(r.k, 0, '₹'); return T.join(''); }
    }
    T[r.k] = '₹'; return T.join('');
  }

  /* ---- words that ran together: "Weare" -> "We are" ---- */
  const SMALL = new Set('a an the of to in is it and for on at by as we be or not no was has had have with that this these those from are were will would its he she they his her their our you your who what which when where how why can could may might must should than then but if so do does did been being also said says more most all any some such one two both into over under after before between about against out up down off per only just new last first now still while until since through during each other many much very own same because however there here them him us i'.split(' '));
  const bare = t => t.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '').replace(/['’]s$/, '');
  const WHOLE = new Set('about abroad accord account across adept adopt afar afford afloat afoot again against aground ahead alike align alive aloud alone along alight allow aloft amid amiss among amount amuse another anymore anyone anyway apart appoint apt arise around arouse arrest array ascent aside asleep aspire assent asset assign assist assort assume assure astute atone atop attend attest attire attune award aware away awhile awoke beat become befall before began behalf behave behind behold belong below beset beside besides besiege bestow betray beware beyond cannot forbear forbid force forego foresee forest forever forge forget forgive forgo form format former forsake forth forum forward hereby herein hereto himself herself however income increase indeed indent index indoor infer inform infuse inhale inhibit injure inlet inn inner input inroad insane inset inside insight insist inspect inspire install instance instant instead instil intact intake intend intent intern interest into intone invent inverse invest invite inward island isle item itself maybe meant nobody none nonetheless nothing notice notion notable nowhere often offend offer offhand office offline offset offshore offspring once oneself ongoing online only onset onshore onto onward orange order outbreak outcome outdo outfit outflow outgoing outlay outlet outline outlook output outright outrage outreach outset outside outsource outstanding outward overall overcome overhaul overhead overlap overlook overnight override overrule overrun oversee overseas overtake overtime overturn overview perform perhaps period permit person soap social sofa soil sole solid some somebody somehow someone something sometime somewhat somewhere sort source south theft theme theory therapy thereby therefore therein thesis theater theatre toast today together tomorrow tonight tool torn total touch tour toward towards tower town toxic undercut underlying undergo undermine underneath understand undertake undertaken underway underwrite undo update upbeat upcoming updated upfront upgrade upheld uphold upkeep uplift upon upper upright uproar upset upside upstream upturn upward usage used useful user whatever whenever wherever whereas whereby whether whole within without withdraw withdrawn withhold withstand yearly yourself butter button canal candid cancer candidate candle canon capital hero heroine hence hers heat heel hisses thenceforth isolate isotope itch wear weary weather weave web weed week weekend weigh weird permission permissions arising moreover noon wean anand welcome well west wet wept information informal informed informing areas area incoming forthwith indirect inactive inadequate incorrect independent independence inability infection inequality inflation insurance investment investments investor investors involved involve internal international industry industrial forecast forecasts formal formation answer nonstop tomato soccer notice notable orbit ordeal organ origin hospital hospitals history isolated itself asean assessment assessments assets association assumption atlanta onions onion butler buttons forbes formula fortune fortunes forests foreign foreigner attack attacks attention attempt attempts innovation innovations inventory anupam anup animal announce announced annual antique another\'s wealth weapon weapons wedding weekly weight western sofas sober social solar solution solutions soon sorted southern someday together tobacco toll tone topic topics towns toys'.split(' '));
  function vocab(blocks) {                  // whole words seen on the page, without the halves left at line ends
    const m = new Map(); for (const b of blocks) for (const p of b.paragraphs || []) { let cut = false; for (const l of p.lines) l.words.forEach((w, i) => { const half = (i === 0 && cut) || (i === l.words.length - 1 && /[-\u00ad]$/.test(w.text)); if (i === l.words.length - 1) cut = /[-\u00ad]$/.test(w.text); const k = bare(w.text); if (k && !half) m.set(k, (m.get(k) || 0) + 1); }); }
    return m;
  }
  function split(w, voc) {
    const s = w.symbols; if (s.length < 3 || s.length > 34 || /[-\u00ad]$/.test(w.text) || /[@\d]|\.\w|www/.test(w.text)) return w.text;
    const whole = bare(w.text); if (SMALL.has(whole) || WHOLE.has(whole)) return w.text;
    const seen = (voc.get(whole) || 0) > 1; if (seen && /^[A-Z]/.test(w.text)) return w.text;
    const h = w.bbox.y1 - w.bbox.y0, gap = s.slice(1).map((z, i) => z.bbox.x0 - s[i].bbox.x1), ch = s.map(z => z.text), small = t => SMALL.has(bare(t)), known = t => small(t) || (bare(t).length === 3 && (voc.get(bare(t)) || 0) > 2) || (bare(t).length > 3 && voc.has(bare(t)) && (voc.get(bare(t)) > 1 || bare(t).length > 5)) || WHOLE.has(bare(t));
    let best = null;
    const go = (from, parts, cuts) => {
      const rest = ch.slice(from).join('');
      if (parts.length && known(rest) && [...parts, rest].some(small)) { const z = Math.min(...cuts.map(i => gap[i])), o = Math.max(0, ...gap.filter((_, i) => !cuts.includes(i))); const plain = [...parts, rest].every(small); if ((plain || !seen) && (z >= o * .85 || (plain && z >= -h * .12) || (z >= o * .6 && z > h * .07)) && (!best || z / h - parts.length * .02 > best.z)) best = { z: z / h - parts.length * .02, p: [...parts, rest] }; }
      if (parts.length > 3) return;
      for (let i = from + 1; i < ch.length; i++) { if (gap[i - 1] < -h * .12 || /[-–—]/.test(ch[i - 1] + ch[i])) continue; const a = ch.slice(from, i).join(''); if (known(a) && (a.length > 1 || /^[aAI“‘]$/.test(a)) && !/^[“‘]$/.test(a)) go(i, [...parts, a], [...cuts, i - 1]); }
    };
    go(0, [], []); return best ? best.p.join(' ') : w.text;
  }

  /* ---- rules, pictures and tinted boxes ---- */
  function rules(g, W, H, u) {              // u = pixels per point
    const hr = [], vr = [], ink = 212;
    const scan = (A, B, at, minLen, maxT, out, vert) => {
      let open = [];
      for (let a = 0; a < A; a++) {
        const runs = []; let s = -1, miss = 0;
        for (let b = 0; b <= B; b++) { const on = b < B && g[at(a, b)] < ink; if (on) { if (s < 0) s = b; miss = 0; } else if (s >= 0 && (++miss > 2 || b === B)) { if (b - miss + 1 - s >= minLen) runs.push([s, b - miss + 1]); s = -1; miss = 0; } }
        const next = [];
        for (const r of runs) { const o = open.find(o => Math.min(o.b1, r[1]) - Math.max(o.b0, r[0]) > (r[1] - r[0]) * .8 && r[1] - r[0] < (o.b1 - o.b0) * 1.3); if (o && o.last === a - 1) { o.last = a; o.b0 = Math.min(o.b0, r[0]); o.b1 = Math.max(o.b1, r[1]); next.push(o); } else next.push({ a0: a, last: a, b0: r[0], b1: r[1] }); }
        for (const o of open) if (o.last < a) out.push(o);
        open = [...new Set(next)];
      }
      out.push(...open);
    };
    const h = [], v = [];
    scan(H, W, (a, b) => a * W + b, 30 * u, 7, h); scan(W, H, (a, b) => b * W + a, 45 * u, 4, v, true);
    const clear = (o, at, B, A) => {        // solid ink with white on both sides, unlike a row of letter feet
      const mid = (o.a0 + o.last) >> 1; let k = 0, z = 0; for (let b = o.b0; b < o.b1; b++) { z++; if (g[at(mid, b)] < ink) k++; } if (k / z < .975) return false;
      for (const a of [o.a0 - Math.ceil(u), o.last + Math.ceil(u)]) { let n = 0, c = 0; if (a < 0 || a >= A) continue; for (let b = o.b0; b < o.b1; b += 2) { n++; if (g[at(a, b)] >= ink || g[at(a, b)] > g[at(mid, b)] + 60) c++; } if (c / n < .72) return false; }
      return true;
    };
    for (const o of h) if (o.last - o.a0 + 1 <= 7 * u && clear(o, (a, b) => a * W + b, W, H)) hr.push({ x0: o.b0, x1: o.b1, y0: o.a0, y1: o.last + 1, t: Math.max(.3, (o.last + 1 - o.a0) / u - 1) });      // edges are soft in a photo
    for (const o of v) if (o.last - o.a0 + 1 <= 4 * u && clear(o, (a, b) => b * W + a, H, W)) vr.push({ x0: o.a0, x1: o.last + 1, y0: o.b0, y1: o.b1 });
    return { hr, vr };
  }
  function areas(g, W, H, u) {
    const T = Math.max(8, Math.round(5 * u)), w = Math.floor(W / T), h = Math.floor(H / T), kind = new Int16Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const c = new Uint16Array(32); let n = 0, mid = 0;
      for (let y = 0; y < T; y += 2) for (let x = 0; x < T; x += 2) { const p = g[(j * T + y) * W + i * T + x]; c[p >> 3]++; n++; if (p > 40 && p < 200) mid++; }
      let m = 0; for (let q = 1; q < 32; q++) if (c[q] > c[m]) m = q; const near = c[m] + (c[m - 1] || 0) + (c[m + 1] || 0);
      kind[j * w + i] = near > n * .45 && m >= 31 ? 0 : near > n * .5 && m >= 22 ? m : mid > n * .5 || (near > n * .6 && m < 20) ? -1 : 0;
    }
    const pics = [], panels = [], seen = new Uint8Array(w * h);
    for (let s = 0; s < kind.length; s++) {
      if (seen[s] || !kind[s]) continue; const k = kind[s], st = [s], b = { x0: w, y0: h, x1: 0, y1: 0, n: 0 }; seen[s] = 1;
      while (st.length) { const q = st.pop(), x = q % w, y = (q - x) / w; b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + 1);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const z = Y * w + X; if (!seen[z] && (k < 0 ? kind[z] < 0 : Math.abs(kind[z] - k) <= 1 && kind[z] > 0)) { seen[z] = 1; st.push(z); } } }
      const r = { x0: b.x0 * T, y0: b.y0 * T, x1: b.x1 * T, y1: b.y1 * T }, W1 = r.x1 - r.x0, H1 = r.y1 - r.y0, fill = b.n / ((b.x1 - b.x0) * (b.y1 - b.y0));
      if (k < 0) { if (W1 > 25 * u && H1 > 25 * u && fill > .45) pics.push(r); }
      else if (W1 > 60 * u && H1 > 40 * u && fill > .55 && W1 * H1 < W * H * .6) panels.push(r);
    }
    return { pics, panels };
  }
  function weight(g, W, H, b) {             // average stroke thickness of a line of text, in pixels
    const x0 = b.x0 | 0, y0 = b.y0 | 0, x1 = Math.min(W, b.x1 | 0), y1 = Math.min(H, b.y1 | 0), { t, inv } = otsu(g, W, x0, y0, x1, y1); let A = 0, E = 0;
    const on = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 && (g[y * W + x] <= t) !== inv;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (on(x, y)) { A++; if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) E++; }
    return E ? 2 * A / E : 0;
  }

  // read one big first letter: cut it out, set it on white, and ask the engine for a single character
  function letter(M, api, g, W, H, b) {
    const w = b.x1 - b.x0, h = b.y1 - b.y0, k = Math.max(1, Math.round(h / 60)), p = 24, w2 = Math.ceil(w / k) + 2 * p, h2 = Math.ceil(h / k) + 2 * p, { inv } = otsu(g, W, b.x0, b.y0, b.x1, b.y1);
    if (w / h < .34) return 'I';
    const head = 'P5\n' + w2 + ' ' + h2 + '\n255\n', o = new Uint8Array(head.length + w2 * h2).fill(255); for (let i = 0; i < head.length; i++) o[i] = head.charCodeAt(i);
    for (let y = 0; y < Math.floor(h / k); y++) for (let x = 0; x < Math.floor(w / k); x++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += g[(b.y0 + y * k + j) * W + b.x0 + x * k + i]; s = s / k / k; o[head.length + (y + p) * w2 + x + p] = inv ? 255 - s : s; }
    M.FS.writeFile('/letter', o); M.FS.rename('/letter', '/input'); api.SetPageSegMode(10); api.SetImageFile(1, 0); api.Recognize(null);
    const c = (api.GetUTF8Text() || '').trim(); api.SetPageSegMode(3);
    const fix = { 0: 'O', 1: 'I', l: 'I', '|': 'I', 5: 'S', 8: 'B', 4: 'A', '(': 'C', '[': 'I', '£': 'E', '€': 'C', '@': 'O', '©': 'O' }, z = fix[c[0]] || c[0] || '';
    return /[A-Za-z]/.test(z) ? z.toUpperCase() : '';
  }

  // rows of large letters that the engine passed over (it sometimes skips a headline)
  // (big lines that were read badly are tried again, one at a time)
  function unread(blocks, g, W, H, pics, vr = []) {
    const k = 4, w = Math.floor(W / k), h = Math.floor(H / k), s = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let j = 0; j < k; j += 2) for (let i = 0; i < k; i += 2) v += g[(y * k + j) * W + x * k + i]; s[y * w + x] = v / 4; }
    const unit = W / 1050, all = blocks.flatMap(b => (b.paragraphs || []).flatMap(p => p.lines)), have = all.filter(l => l.confidence > 40 && !weak(l, W)).map(l => l.bbox), tall = all.filter(l => l.confidence > 72 && l.bbox.y1 - l.bbox.y0 > 14 * unit).map(l => l.bbox);
    const big = shapes(s, w, h, { x0: 0, y0: 0, x1: w, y1: h }, { t: 120, inv: false }).map(c => ({ x0: c.x0 * k, y0: c.y0 * k, x1: c.x1 * k, y1: c.y1 * k, n: c.n * k * k }))
      .filter(c => { const a = c.x1 - c.x0, b = c.y1 - c.y0, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2; return b > 10 * unit && b < 60 * unit && a < b * 3.2 && c.n > a * b * .12 && cy > H * .04 && !pics.some(p => cx > p.x0 && cx < p.x1 && cy > p.y0 && cy < p.y1 && (p.x1 - p.x0) * (p.y1 - p.y0) > a * b * 40) && !have.some(q => cx > q.x0 - 4 && cx < q.x1 + 4 && cy > q.y0 && cy < q.y1); });
    const rows = []; for (const c of big.sort((a, b) => a.x0 - b.x0)) { const r = rows.find(r => Math.min(r.y1, c.y1) - Math.max(r.y0, c.y0) > (c.y1 - c.y0) * .5 && c.x0 - r.x1 < (r.y1 - r.y0) * 1.1 && !vr.some(v => v.x0 > r.x1 - 2 && v.x1 < c.x0 + 2 && v.y0 < c.y1 && v.y1 > c.y0) && !(c.x0 - r.x1 > (c.y1 - c.y0) * .5 && channel(g, W, H, r.x1, c.x0, Math.min(r.y0, c.y0), Math.max(r.y1, c.y1), c.y1 - c.y0))); if (r) { r.x1 = Math.max(r.x1, c.x1); r.y0 = Math.min(r.y0, c.y0); r.y1 = Math.max(r.y1, c.y1); r.n++; } else rows.push({ ...c, n: 1 }); }
    const under = r => tall.some(q => Math.abs(q.x0 - r.x0) < 8 * unit && r.y0 > q.y1 - 8 * unit && r.y0 - q.y1 < (q.y1 - q.y0) * .9 && (r.y1 - r.y0) / (q.y1 - q.y0) > .6 && (r.y1 - r.y0) / (q.y1 - q.y0) < 1.3);
    return rows.filter(r => (r.n > 5 && r.x1 - r.x0 > (r.y1 - r.y0) * 3) || (r.n > 2 && r.x1 - r.x0 > (r.y1 - r.y0) * 1.3 && under(r))).slice(0, 20).map(r => { const p = Math.round((r.y1 - r.y0) * .25); return { x0: Math.max(0, r.x0 - p), y0: Math.max(0, r.y0 - p), x1: Math.min(W, r.x1 + p), y1: Math.min(H, r.y1 + p) }; });
  }
  function rowText(api, b) { api.SetPageSegMode(7); api.SetRectangle(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); api.Recognize(null); const r = JSON.parse(api.GetJSONText()).blocks || []; api.SetPageSegMode(3); return r.filter(q => q.confidence > 55); }

  // is the gap between two words really the white channel between two columns or beside a box?
  function channel(g, W, H, xa, xb, y0, y1, h) { return [.3, .05, .55].some(f => strip(g, W, H, Math.round(xa + (xb - xa) * f), Math.round(xa + (xb - xa) * (f + .4)), y0, y1, h)); }
  // long words leave wide gaps in Indian scripts, so there the white must run on through about six lines
  function gutter(g, W, H, xa, xb, y0, y1, h) {
    const row = (a, b, y) => { let lo = 255, hi = 0; for (let x = a; x < b; x++) { const v = g[y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; } return lo < 170 && hi - lo > 30; };
    return [.3, .05, .55].some(f => { const a = Math.round(xa + (xb - xa) * f), b = Math.round(xa + (xb - xa) * (f + .4)); if (b - a < 4) return false; let up = 0, dn = 0, bad = 0; for (let y = y0 | 0; y > 0 && bad < 3 && up < h * 12; y--) { row(a, b, y) ? bad++ : (up++, bad = 0); } bad = 0; for (let y = y0 | 0; y < H && bad < 3 && dn < h * 12; y++) { row(a, b, y) ? bad++ : (dn++, bad = 0); } return dn > (y1 - y0) * .8 && up + dn > h * 7; });
  }
  function strip(g, W, H, a, b, y0, y1, h) {
    if (b - a < 4) return false;
    const clean = (p, q) => { let n = 0, bad = 0; for (let y = Math.max(0, p | 0); y < Math.min(H, q); y++) { n++; let lo = 255, hi = 0; for (let x = a; x < b; x++) { const v = g[y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; } if (lo < 170 && hi - lo > 30) bad++; } return n > h * 5 && bad / n < .03; };
    return clean(y0 - h * 6.5, y1) || clean(y0, y1 + h * 6.5);
  }

  /* ---- recognised page -> page description ---- */
  // measure each letter of a line from its ink
  function snug(g, W, H, l) {
    const b = l.bbox, C = shapes(g, W, H, { x0: b.x0 - 2, y0: b.y0 - 2, x1: b.x1 + 2, y1: b.y1 + 2 }).filter(c => c.n > 6 && c.x1 - c.x0 < (b.y1 - b.y0) * 2.5 && !(c.y1 >= b.y1 && c.y0 > b.y0 + (b.y1 - b.y0) * .55) && !(c.y0 <= b.y0 && c.y1 < b.y0 + (b.y1 - b.y0) * .4));      // not the tips of the lines above and below
    for (const w of l.words) for (const s of w.symbols) { const q = s.bbox, c = C.filter(c => (c.x0 + c.x1) / 2 > q.x0 - 1 && (c.x0 + c.x1) / 2 < q.x1 + 1); if (!c.length) continue; const y0 = Math.min(...c.map(c => c.y0)), y1 = Math.max(...c.map(c => c.y1)); if (y1 - y0 > 4 && y1 - y0 <= (b.y1 - b.y0) * 1.1) s.bbox = { ...q, y0, y1 }; }
  }
  // four ruled lines that make a box
  function boxes(rl, u) {
    const out = [], hs = rl.hr.filter(r => r.x1 - r.x0 > 70 * u).sort((a, b) => a.y0 - b.y0), side = (x, y0, y1) => { let n = 0; for (const v of rl.vr) if (Math.abs((v.x0 + v.x1) / 2 - x) < 7 * u) n += Math.max(0, Math.min(v.y1, y1) - Math.max(v.y0, y0)); return n > (y1 - y0) * .6; };
    for (const t of hs) for (const b of hs) if (b.y0 - t.y1 > 50 * u && Math.abs(b.x0 - t.x0) < 7 * u && Math.abs(b.x1 - t.x1) < 7 * u && side(t.x0, t.y1, b.y0) && side(t.x1, t.y1, b.y0)) { out.push({ x0: t.x0, y0: t.y0, x1: t.x1, y1: b.y1 }); break; }
    return out;
  }
  const weak = (l, W) => l.confidence < 72 && l.bbox.y1 - l.bbox.y0 > W / 1050 * 18 && l.bbox.x1 - l.bbox.x0 > W / 1050 * 30;
  const TALL = /[A-Zbdfhklt0-9]/;
  function page(blocks, g, W, H, read, line) {
    for (const b of blocks) for (const p of b.paragraphs || []) for (const l of p.lines) for (const w of l.words) if (/[\u200b-\u200d]/.test(w.text)) w.text = w.text.replace(/\u200b|\u200c(?![\u0900-\u097f])|[\u200c\u200d]$/g, '');      // invisible joiners the engine adds in Tamil and Malayalam
    const voc = vocab(blocks);
    Scan.pitch = pitch(g, W, H, blocks.flatMap(b => (b.paragraphs || []).flatMap(p => p.lines.flatMap(l => l.words))));
    const L = [], u0 = W / 1050, rl = rules(g, W, H, u0), ar = areas(g, W, H, u0);
    const inPic = b => ar.pics.some(p => (b.x0 + b.x1) / 2 > p.x0 && (b.x0 + b.x1) / 2 < p.x1 && (b.y0 + b.y1) / 2 > p.y0 && (b.y0 + b.y1) / 2 < p.y1);
    if (line) {
      const got = unread(blocks, g, W, H, ar.pics, rl.vr).flatMap(line), gl = got.flatMap(b => (b.paragraphs || []).flatMap(p => p.lines)); for (const l of gl) snug(g, W, H, l);
      const again = l => weak(l, W) && gl.reduce((n, q) => { const c = (q.bbox.y0 + q.bbox.y1) / 2; return n + (q.confidence > l.confidence && c > l.bbox.y0 && c < l.bbox.y1 ? Math.max(0, Math.min(l.bbox.x1, q.bbox.x1) - Math.max(l.bbox.x0, q.bbox.x0)) : 0); }, 0) > (l.bbox.x1 - l.bbox.x0) * .6;
      if (gl.length) blocks = [...blocks.map(b => ({ ...b, paragraphs: (b.paragraphs || []).map(p => ({ ...p, lines: p.lines.filter(l => !again(l)) })) })), ...got];
    }
    blocks.forEach((bl, bi) => { let dash = false; for (const pa of bl.paragraphs || []) for (const l of pa.lines) {
      const half = dash ? l.words[0] : null; dash = /[-\u00ad]\s*$/.test(l.text);
      let ws = l.words.filter(w => w.text.trim() && !/^[^A-Za-z0-9\u0900-\u0dff&₹$€£%–—‘’“”'"(-]$/.test(w.text) && !(w.confidence < 45 && !/[A-Za-z0-9\u0900-\u0dff]{2}/.test(w.text)) && !/^[|\\_~—\-=.:;'‘’"“”*•]{1,3}$/.test(w.text.replace(/^[—–-]$/, 'x')));
      if (!ws.length) continue;
      // a big first letter read as part of a line of small text
      const hs = ws.map(w => w.bbox.y1 - w.bbox.y0), mh = med(hs);
      if (ws.length > 1) for (let i = 0; i < Math.min(2, ws.length); i++) if (/^[A-Z0|l]$/.test(ws[i].text) && hs[i] > mh * 1.7) { const q = ws[i].bbox; L.push({ b: q, base: q.y1, ah: hs[i], xh: 0, nt: 1, bi: -1 - bi, conf: 90, s: ws[i].text.replace(/[|l]/, 'I').replace('0', 'O'), drop: true }); ws = ws.filter((_, k) => k !== i); break; }
      const cut = []; let cur = [ws[0]];
      const h = med(ws.map(w => w.bbox.y1 - w.bbox.y0));
      for (let i = 1; i < ws.length; i++) { const a = ws[i - 1].bbox, b = ws[i].bbox, gap = b.x0 - a.x1; if (gap > h * (h > W / 105 && !INDIC.test(l.text) ? 1.05 : 3.2) || (INDIC.test(l.text) ? gap > h * .7 && gutter(g, W, H, a.x1, b.x0, Math.min(a.y0, b.y0), Math.max(a.y1, b.y1), h) : gap > h * (h > W / 105 ? .42 : .55) && channel(g, W, H, a.x1, b.x0, Math.min(a.y0, b.y0), Math.max(a.y1, b.y1), h)) || (gap > 2 && rl.vr.some(r => r.x0 > a.x1 - 2 && r.x1 < b.x0 + 2 && r.y0 < b.y1 && r.y1 > b.y0))) { cut.push(cur); cur = []; } cur.push(ws[i]); }
      cut.push(cur);
      for (const c of cut) {
        const conf = c.reduce((n, w) => n + w.confidence * w.text.length, 0) / c.reduce((n, w) => n + w.text.length, 0), sy = c.flatMap(w => w.symbols);
        const tall = sy.filter(s => AL.test(s.text)).map(s => s.bbox.y1 - s.bbox.y0), low = sy.filter(s => XL.test(s.text)).map(s => s.bbox.y1 - s.bbox.y0);
        const own = sy.filter(s => INDIC.test(s.text)).map(s => s.bbox.y1 - s.bbox.y0);      // letters of an Indian script
        const row = l.rowAttributes || {}, mid = row.rowHeight - row.ascenders - row.descenders;
        const ah = own.length ? (mid > 0 ? mid * 1.42 : med(own)) : tall.length > 1 ? med(tall) : low.length ? med(low) * 1.42 : tall[0] || 0; if (!ah) continue; const xh = low.length > 3 && !own.length ? med(low) : 0;
        const b = { x0: Math.min(...c.map(w => w.bbox.x0)), x1: Math.max(...c.map(w => w.bbox.x1)), y0: Math.min(...c.map(w => w.bbox.y0)), y1: Math.max(...c.map(w => w.bbox.y1)) };
        const sure = c.some(w => w.confidence > 85 && /[A-Za-z]{4}|[\u0900-\u0dff]{4}/.test(w.text)); if ((conf < 50 && !sure) || (conf < 70 && !sure && inPic(b))) continue;
        const e = own.length && l.baseline, base = e && e.x1 > e.x0 ? e.y0 + (e.y1 - e.y0) * ((b.x0 + b.x1) / 2 - e.x0) / (e.x1 - e.x0) : med(sy.filter(s => /[A-Za-z0-9]/.test(s.text) && !/[gjpqyQJ]/.test(s.text)).map(s => s.bbox.y1)) || b.y1;
        L.push({ b, base, ah, xh, nt: tall.length, indic: own.length > 0, bi, conf, s: c.map(w => /\d/.test(w.text) ? fixPrice(g, W, H, w) : w === half ? w.text : split(w, voc)).join(' ').replace(/\bAl\b(?![ -](?:Jazeera|Qaeda|Qaida|Arabiya|Nahyan|Maktoum|Thani|Saud|Gore|Pacino|Shabaab|Aqsa|Sharaa)|\.)/g, 'AI'), words: c });
      }
    } });
    if (!L.length) return { W, H, items: [], hr: [], vr: [], panels: [], pics: ar.pics, glyphs: '', scan: true };
    // bullets are read as letters: "m Funds rose", "e Regulator eases"
    for (const l of L) l.s = l.s.replace(/^(?:[em@©®°*=§»>]|™|mm|ee|lm) (?=[A-Z‘“₹])/, '• ').replace(/^m(?=(?:In|Re|Pr|Un|Mo|Su|Th|Fi|Cr|Di|Ch|Tr|Pa|Go)[a-z]{2,} )/, '• ');
    // letter sizes jitter by a pixel: snap them to the sizes really used on the page
    const vote = {}; for (const l of L) if (l.s.length > 12) for (let q = -1; q <= 1; q++) { const k = Math.round(l.ah) + q; vote[k] = (vote[k] || 0) + Math.min(l.s.length, 45) * (q ? .5 : 1); }
    const A = +(Object.entries(vote).filter(([k]) => k < H / 90).sort((a, b) => b[1] - a[1])[0] || [20])[0], u = A / 6.35;      // 6.35pt tall letters = 8.6pt type
    const ratio = med(L.filter(l => l.xh && l.nt > 3 && Math.abs(l.ah - A) < 2).map(l => l.xh / l.ah)) || .7;
    for (const l of L) l.raw = l.ah;
    for (const l of L) if (l.xh && (l.nt < 4 || l.ah > l.xh / ratio * 1.25)) l.ah = l.nt < 3 ? l.xh / ratio : (l.ah + l.xh / ratio) / 2;
    for (const l of L) if (l.xh && l.ah > A * 1.2 && l.s !== l.s.toUpperCase()) l.ah = l.xh / .72;      // headlines: small letters are the steadier measure
    // ... unless they come out taller than small letters can be: then ask the line itself
    for (const l of L) if (l.xh && l.raw && l.ah > A * 1.2 && l.s !== l.s.toUpperCase() && (l.xh > l.raw * .84 || l.raw > l.xh * 1.75) && TALL.test(l.s)) l.ah = med([l.raw, l.xh / .72, l.base - l.b.y0]);
    for (const l of L) l.th = weight(g, W, H, l.b);
    const bodyTh = med(L.filter(l => Math.abs(l.ah - A) < 1.5 && l.s.length > 15).map(l => l.th));
    // two lines of ordinary text read as one tall one: the strokes are too thin for that size
    for (const l of L) if (l.ah > A * 1.2 && l.th < bodyTh * (l.ah > A * 1.7 ? 1.35 : 1.12) && L.some(z => z !== l && Math.abs(z.ah - A) < 1.5 && Math.abs(z.b.x0 - l.b.x0) < A * 1.2 && Math.abs(z.base - l.base) < A * 3.2 && Math.abs(z.th - l.th) < bodyTh * .22)) l.ah = A;
    for (const l of L) l.bold = l.th > bodyTh * (l.ah / A) * 1.24;
    const by = {}; for (const l of L) (by[l.bi] = by[l.bi] || []).push(l);
    const near = (l, k) => Math.abs(l.ah - A) <= A * k;
    for (const k in by) {
      const ls = by[k], main = ls.filter(l => near(l, .09)).length > ls.length * .5;
      for (const l of ls) {
        const m = med(ls.filter(z => Math.abs(z.ah - l.ah) <= Math.max(1.5, l.ah * .12)).map(z => z.ah));
        // one odd line in a column of body text is body text; a bold run keeps its own size
        const odd = l.indic ? near(l, .6) && (main || l.words.length < 4) : main && !l.bold && near(l, .3) && l.s.length > 3; if (l.indic && odd) l.bold = false;
        const run = l.bold && ls.filter(z => z.bold && Math.abs(z.ah - l.ah) <= 2).length > 3;
        l.a = odd || (near(l, l.bold ? .06 : .1) && !run) || Math.abs(m - A) <= 1 ? A : m;
      }
      // a column set a little smaller than the rest of the page keeps one size too
      if (!main && ls.length > 4) { const t = ls.filter(l => l.s.length > 12), m0 = med(t.map(l => l.ah)), ok = ls.filter(l => Math.abs(l.ah - m0) <= m0 * .17); if (t.length > 4 && m0 < A * 1.12 && ok.length > ls.length * .75) { const a = Math.abs(m0 - A) <= A * .05 ? A : Math.round(m0); for (const l of ok) l.a = a; } }
      for (const l of ls) if (l.bold && l.a === A && ls.length > 3) { const i = ls.indexOf(l), p = ls[i - 1], n = ls[i + 1]; if (p && n && !p.bold && !n.bold && l.b.x1 - l.b.x0 > (Math.max(p.b.x1, n.b.x1) - Math.min(p.b.x0, n.b.x0)) * .9) l.bold = false; }
    }
    for (const l of L) {      // ... also when the capitals were pulled apart to fill the line
      if (!/^[A-Z&'’.,-]{4,}(?:\s[A-Z&'’.,-]+)*$/.test(l.s) || Math.abs(l.ah - A) > A * .22) continue;
      const n = L.find(z => z !== l && Math.abs(z.ah - A) < A * .22 && z.base > l.base + A * .8 && z.base < l.base + A * 2.3 && l.b.x0 > z.b.x0 - A * 1.6 && l.b.x1 < z.b.x1 + A * 1.6 && /^[A-Z][A-Z'’.,-]+\s.*[a-z]{4}/.test(z.s) && z.s.length > 16);
      if (n) { l.a = n.a = A; l.bold = n.bold = false; }
    }
    // the lines of one headline share one size
    { const big = L.filter(l => l.a > A * 1.2 && l.s.length > 3).sort((p, q) => p.base - q.base), used = new Set();
      for (const l of big) {
        if (used.has(l)) continue; const g = [l]; used.add(l);
        for (const z of big) { const e = g[g.length - 1], d = z.base - e.base; if (used.has(z) || d < e.ah * .9 || d > Math.max(e.ah, z.ah) * 1.95) continue; if ((Math.abs(z.b.x0 - e.b.x0) < A * .8 || Math.abs(z.b.x0 + z.b.x1 - e.b.x0 - e.b.x1) < A * 1.2) && z.ah / e.ah < 1.2 && z.ah / e.ah > .83 && Math.abs(z.th - e.th) < e.th * .2 && !rl.hr.some(r => r.y0 > e.base && r.y1 < z.b.y0 + 2 && r.x0 < z.b.x1 && r.x1 > z.b.x0)) { g.push(z); used.add(z); } }
        if (g.length > 1) { const m = med(g.map(z => z.ah)), bold = g.filter(z => z.bold).length > g.length / 2; for (const z of g) { z.a = m; z.bold = bold; } }
      } }
    // stories that open with a few words in bold capitals: the line belongs to the text under it
    for (const l of L) {
      if (!/^(?:[A-Z0-9][A-Z0-9&'’.,-]*\s?){2,}/.test(l.s) || l.s.length < 12 || Math.abs(l.ah - A) > A * .22) continue;
      const n = L.filter(z => z !== l && (z.a === A && !z.bold || Math.abs(z.ah - A) < A * .22 && /^(?:[A-Z][A-Z'’.,-]*\s)+.*[a-z]{4}/.test(z.s) && z.s.length > 14) && z.base > l.base + A * .8 && z.base < l.base + A * 2.3 && Math.abs(z.b.x0 - l.b.x0) < A * 1.6).sort((a, b) => a.base - b.base)[0];
      if (n && l.b.x1 - l.b.x0 > (n.b.x1 - n.b.x0) * .82 && l.b.x1 - l.b.x0 < (n.b.x1 - n.b.x0) * 1.15 && (/-$/.test(l.s) || /[a-z]{2}/.test(l.s) || /^[A-Z]{2,}\b/.test(n.s)|| /^[a-z]/.test(n.s))) { l.a = n.a = A; l.bold = n.bold = false; }
    }
    // words under a picture are its caption
    for (const p of ar.pics) {
      if (p.y1 - p.y0 < A * 4) continue; let y = p.y1, n = 0;
      for (const l of [...L].sort((a, b) => a.base - b.base)) { if (l.b.y0 < p.y1 - A || l.b.x0 < p.x0 - A * 1.2 || l.b.x1 > p.x1 + A * 1.2 || l.a > A * 1.4 || n > 4) continue; if (l.b.y0 - y > A * 1.05) break; y = l.b.y1; n++; l.cap = true; }
    }
    // a masthead or logo set into the middle of a column is not a headline
    for (const l of L) {
      if (l.a < A * 1.25 || l.s.split(' ').length > 5 || l.s !== l.s.toUpperCase()) continue;
      const side = q => L.some(z => z !== l && z.a === A && z.base > l.b.y0 - A && z.b.y0 < l.b.y1 + A && (q < 0 ? z.b.x1 <= l.b.x0 + A && l.b.x0 - z.b.x1 < A * 4 : z.b.x0 >= l.b.x1 - A && z.b.x0 - l.b.x1 < A * 4));
      if (/^THE WALL STREET|^THE ECONOMIST|STREET JOURNAL/.test(l.s) || (side(-1) && side(1))) l.logo = true;
    }
    for (let i = L.length - 1; i >= 0; i--) if (L[i].logo) L.splice(i, 1);
    // big first letters: ink left of the first lines of a column that nobody read
    if (read) {
      const T = L.filter(l => l.a === A && !l.cap && !l.drop).sort((p, q) => p.base - q.base), done = new Set();
      for (const l of T) {
        if (done.has(l)) continue;
        const wide = l.b.x1 - l.b.x0, next = T.filter(z => z.base > l.base + A * .5 && z.base < l.base + A * 13 && Math.min(z.b.x1, l.b.x1) - Math.max(z.b.x0, l.b.x0) > Math.min(wide, z.b.x1 - z.b.x0) * .7);
        const n = []; for (const z of next) { if (n.length && z.base - n[n.length - 1].base > A * 2.6) break; n.push(z); }
        const k = n.findIndex(z => l.b.x0 - z.b.x0 > A * 1.1); if (k < 1 || k > 6 || n[0].base - l.base > A * 2.6) continue;
        const left = Math.min(...n.slice(k, k + 3).map(z => z.b.x0)), wrap = [l, ...n.slice(0, k)]; if (l.b.x0 - left > A * 7 || wrap.some(z => Math.abs(z.b.x0 - l.b.x0) > A * 1.3)) continue;
        wrap.forEach(z => done.add(z));
        const r = { x0: left - 3, x1: Math.min(...wrap.map(z => z.b.x0)) - 1, y0: l.b.y0 - A * .6, y1: wrap[k].base + A * .4 };
        const got = L.find(z => z.drop && z.b.x0 >= r.x0 - 8 && z.b.x1 <= r.x1 + 8 && z.b.y1 > r.y0 && z.b.y0 < r.y1); const apart = c => { const q = l.s.split(' ')[0]; if (c === 'A' && /^[a-z]{2,}/.test(q) && (SMALL.has(bare(q)) || (voc.get(bare(q)) || 0) > 1)) l.s = ' ' + l.s; };
        if (got) { l.start = true; apart(got.s); continue; }
        const ink = shapes(g, W, H, r).filter(z => z.y1 - z.y0 > (r.y1 - r.y0) * .5).sort((a, b) => b.n - a.n)[0]; if (!ink) continue;
        l.start = true; const ch = read(ink); if (!ch) continue; apart(ch);
        for (let q = L.length - 1; q >= 0; q--) if (L[q] !== l && L[q].s.length <= 2 && L[q].b.x0 >= r.x0 - 8 && L[q].b.x1 <= r.x1 + 8 && L[q].b.y1 > r.y0 && L[q].b.y0 < r.y1) L.splice(q, 1);
        L.push({ b: ink, base: ink.y1, ah: ink.y1 - ink.y0, a: ink.y1 - ink.y0, s: ch, bold: false, drop: true });
      }
    }
    const f = 1 / u, sz = l => +(l.a * f / .738).toFixed(1), P = { W: W * f, H: H * f, scan: true, glyphs: '' }, sc = r => ({ ...r, x0: r.x0 * f, x1: r.x1 * f, y0: r.y0 * f, y1: r.y1 * f });
    P.items = L.map(l => { const size = +(sz(l) * (l.cap ? .93 : 1)).toFixed(1), base = l.base * f; return { s: l.s, x0: l.b.x0 * f, x1: l.b.x1 * f, base, y0: base - size * .78, y1: base + size * .22, size, font: l.cap ? 'caption' : l.bold ? 'bold' : 'text', bold: l.bold && !l.cap, start: !!l.start }; });
    P.low = L.flatMap(l => (l.words || []).filter(w => w.confidence < SURE && /[\p{L}\p{N}]/u.test(w.text)).map(w => ({ s: w.text, c: Math.max(1, Math.round(w.confidence)), ...at(w.bbox, f) })));
    P.clear = L.reduce((n, l) => n + (l.words || []).reduce((k, w) => k + (w.confidence >= SURE ? w.text.length : 0), 0), 0);      // letters read clearly: tells the better of two readings
    P.hr = rl.hr.map(sc); P.vr = rl.vr.map(sc); P.pics = ar.pics.map(sc); P.panels = [...ar.panels, ...boxes(rl, u0).filter(p => L.filter(l => l.ah < A * 1.15 && l.b.y0 > p.y0 && l.b.y1 < p.y1 && l.b.x0 > p.x0 - 4 && l.b.x1 < p.x1 + 4).length > 4 && (p.x1 - p.x0) * (p.y1 - p.y0) < W * H * .6 && !ar.panels.some(q => Math.abs(q.x0 - p.x0) + Math.abs(q.x1 - p.x1) + Math.abs(q.y0 - p.y0) + Math.abs(q.y1 - p.y1) < 40 * u0))].map(sc); return P;
  }
  return { clean, tilt, turn, even, margins, med, XL, AL, otsu, shapes, patch, lead, GX, GY, fixPrice, split, vocab, unread, rowText, pitch: 0, findPitch: pitch, letter, page, rules, areas, model: null };
})();
if (typeof module !== 'undefined') module.exports = Scan;
