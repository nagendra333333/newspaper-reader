/* The dictionaries that are built into the reader: finds a word, its basic form, and phrases around it.
   The files are made by dictionary/build.py, which also explains their format. No page elements here: see dictionary.js. */
const Words = (() => {
  const text = {}, loading = {};
  const load = async code => text[code] || (loading[code] = loading[code] || fetch('dict-' + code + '.txt').then(r => { if (!r.ok) throw Error('dictionary ' + code); return r.text(); }).then(t => text[code] = t).finally(() => { delete loading[code]; }));

  // the line of a word: the file is sorted, so halve it until the word is found
  function line(code, key) {
    const t = text[code]; if (!t || !key) return null; let a = 0, b = t.length - 1;      // a and b are line ends
    while (a < b) {
      const m = (a + b) >> 1, s = t.lastIndexOf('\n', m), e = t.indexOf('\n', s + 1); if (e < 0) return null; const k = t.slice(s + 1, t.indexOf('\t', s + 1));
      if (k === key) return t.slice(s + k.length + 2, e).split('\t'); if (k < key) a = e; else b = s - 1 < a ? a : s;
      if (s <= a && k > key && b <= a) return null; if (a >= t.length - 1) return null;
    }
    return null;
  }
  // -> { senses: [{ word, capital, kind, meaning, example, like }], of: [[base, kind]] }
  function read(code, key) {
    const L = line(code, key); if (!L) return null; const out = { senses: [], of: [] }; let word = key;
    for (const x of L) { if (x[0] === '=') word = x.slice(1); else if (x[0] === '>') { const i = x.lastIndexOf(' '); out.of.push([x.slice(1, i), x.slice(i + 1)]); } else { const [kind, meaning, a = '', b = ''] = x.split('|'); const r = t => code === 'en' ? t.replace(/¤/g, '₹') : t; out.senses.push({ word, capital: word !== key, kind, meaning: r(meaning), example: r(a), like: b }); } }
    return out;
  }

  const clean = w => w.normalize('NFC').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\u00ad/g, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '').replace(/'s?$/i, '');
  // basic forms of a word, likeliest first: [base, what the base must be: n noun, v verb, a adjective, r adverb]
  function bases(w) {
    const out = [], add = (b, k) => { if (b.length > 1 && !out.some(o => o[0] === b)) out.push([b, k]); }, two = b => /([b-df-hj-np-tv-z])\1$/.test(b) && b.slice(0, -1), end = n => w.slice(0, -n);
    if (/ies$/.test(w)) add(end(3) + 'y', 'nv'); if (/ves$/.test(w)) { add(end(3) + 'f', 'n'); add(end(3) + 'fe', 'n'); } if (/(s|x|z|ch|sh|o)es$/.test(w)) add(end(2), 'nv'); if (/[^s]s$/.test(w)) add(end(1), 'nvb'); if (/men$/.test(w)) add(end(2) + 'an', 'n');
    if (/ied$/.test(w)) add(end(3) + 'y', 'v'); if (/ed$/.test(w)) { add(end(1), 'v'); if (two(end(2))) add(two(end(2)), 'v'); add(end(2), 'v'); }
    if (/ying$/.test(w)) add(end(4) + 'ie', 'v'); if (/ing$/.test(w)) { if (two(end(3))) add(two(end(3)), 'v'); add(end(3) + 'e', 'v'); add(end(3), 'v'); }
    if (/i(er|est)$/.test(w)) add(w.replace(/i(er|est)$/, 'y'), 'ar'); if (/(er|est)$/.test(w)) { const b = w.replace(/(er|est)$/, ''); add(b + 'e', 'ar'); if (two(b)) add(two(b), 'ar'); add(b, 'ar'); }
    if (/ily$/.test(w)) add(end(3) + 'y', 'a'); if (/ly$/.test(w)) { add(end(2), 'a'); add(end(1) + 'e', 'a'); if (/ically$/.test(w)) add(end(4), 'a'); }
    if (/iness$/.test(w)) add(end(5) + 'y', 'a'); if (/ness$/.test(w)) add(end(4), 'a'); return out;
  }
  // British and American spellings of the same word
  function spellings(w) {
    const out = new Set(), R = [[/is(e|ed|es|ing|er|ers|ation|ations)$/, 'iz$1'], [/iz(e|ed|es|ing|er|ers|ation|ations)$/, 'is$1'], [/ys(e|ed|es|ing)$/, 'yz$1'], [/our(s|ed|ing|able|ful|ite|ites|hood)?$/, 'or$1'], [/or(s|ed|ing|able)?$/, 'our$1'], [/ll(ed|ing|er|ers|ation)$/, 'l$1'], [/l(ed|ing|er|ers)$/, 'll$1'], [/([bt])re(s)?$/, '$1er$2'], [/ence(s)?$/, 'ense$1'], [/ogue(s)?$/, 'og$1'], [/amme(s)?$/, 'am$1'], [/ae/, 'e'], [/oe/, 'e'], [/que(s)?$/, 'ck$1'], [/lment(s)?$/, 'llment$1'], [/ff(ee)?$/, 'ff$1']];
    for (const [a, b] of R) if (a.test(w)) { const v = w.replace(a, (_, x = '', y = '') => b.replace('$1', x).replace('$2', y)); if (v !== w) out.add(v); } return [...out];
  }
  // plurals with a meaning of their own; for others (costs, terms) the everyday word comes first
  const OWN = /^(goods|customs|arms|means|grounds|savings|earnings|proceeds|premises|minutes|odds|spirits|works|glasses|looks|manners|forces|stocks|securities|damages|remains|contents|thanks|results|authorities|futures|options)$/;

  // every dictionary word that the clicked word can be: [{ word, note }]
  function words(raw, codes = ['en']) {
    const w = clean(raw), key = w.toLowerCase(), big = /\p{Lu}/u.test(w), out = [], is = k => codes.some(c => read(c, k)?.senses.some(q => big || !q.capital)), add = (word, note = '') => { if (!out.some(o => o.word === word)) out.push({ word, note }); }; if (!key) return out;
    const short = key.match(/^(\w+?)(n't|'re|'ve|'ll|'d|'m)$/), full = { "n't": 'not', "'re": 'are', "'ve": 'have', "'ll": 'will', "'d": 'would or had', "'m": 'am' };
    if (short) { const a = { ca: 'can', wo: 'will', sha: 'shall' }[short[1]] || short[1], q = words(a, codes)[0]; if (q) add(q.word, '“' + w + '” is short for “' + a + ' ' + full[short[2]] + '”'); return out; }      // don't
    const spelt = k => is(k) ? k : spellings(k).find(is);
    const form = b => '“' + w + '” is a form of “' + b + '”', own = read('en', key), of = (own?.of || []).filter(o => is(o[0])); for (const [b, k] of of) if (k === 'v') add(b, form(b));      // rose: first rise, then the flower
    if (is(key)) add(key); else { const v = spelt(key); if (v) add(v, 'also written “' + v + '”'); }
    for (const [b] of of) add(b, form(b));
    for (const [b, kinds] of bases(key)) { if (/(ness|ly)$/.test(key) && is(key)) break; const v = spelt(b), ok = v && (read('en', v)?.senses.some(q => kinds.includes(q.kind)) || !read('en', v)); if (ok) { add(v, form(v)); if (/s$/.test(key) && !OWN.test(key) && out.length > 1 && out[0].word === key) out.reverse(); break; } }
    if (!out.length && key.includes('-')) { const j = key.replace(/-/g, ''), s = key.replace(/-/g, ' '); if (is(j)) add(j); else if (is(s)) add(s); else for (const p of key.split('-')) for (const q of words(p, codes).slice(0, 1)) if (p.length > 2) add(q.word, q.note || 'part of “' + w + '”'); }
    if (!out.length) { const m = key.match(/^(un|re|non|over|under|pre|anti|mis|sub|inter|co|multi|semi|super|out|de|dis)(.{4,})$/), v = m && words(m[2], codes)[0]; if (v) add(v.word, '“' + m[1] + '-” added to “' + v.word + '”'); }
    return out;
  }
  // the meanings of a dictionary word in another language, also under its other spelling
  function meaning(code, word) { for (const k of [word, ...spellings(word), word.replace(/-/g, ' '), word.replace(/-/g, '')]) { const r = read(code, k); if (r?.senses.length) return r.senses; } return []; }
  // the same for a clicked word. A short form (GDP) is looked up by what it stands for, and never as a small word (US, us)
  function other(code, word, raw) {
    const w = clean(raw), en = read('en', word)?.senses || [], S = meaning(code, word); if (!/^\p{Lu}[\p{Lu}&/.]+s?$/u.test(w) || !en.some(s => s.capital && s.kind === 'b')) return fit(S, raw);
    const full = en.find(s => s.capital && s.kind === 'b').meaning.split(/[:;,]/)[0].replace(/^the /, '').toLowerCase(), M = meaning(code, full).concat(full.includes(' of ') ? meaning(code, full.split(' of ')[0]) : []);
    return M.length ? M.slice(0, 2).map(s => ({ ...s, example: full })) : S.filter(s => s.capital && plain(s.example).includes(full.split(' ').slice(0, 2).join(' ')));
  }
  const plain = t => t.toLowerCase().replace(/-/g, ' '), one = w => w.replace(/^(\p{Lu}{2,})s$/u, '$1');      // IPOs -> IPO
  // "US" is not "us", and "it" is not "IT": keep the meanings that fit how the word was written
  function fit(senses, raw) {
    const w = one(clean(raw)), low = senses.filter(s => !s.capital), exact = senses.filter(s => s.capital && s.word === w), rest = senses.filter(s => s.capital && s.word !== w);
    if (!/\p{Lu}/u.test(w)) return low.length ? low : rest; return exact.length ? [...exact, ...(/^\p{Lu}[^\p{Lu}]/u.test(w) ? low : [])] : low.length ? low : rest;
  }
  // the longest phrase of the dictionary that holds the clicked word: before and after are the words next to it
  function phrase(before, raw, after, codes = ['en']) {
    const L = [...before.slice(-3), raw, ...after.slice(0, 3)].map(clean).map(t => t.toLowerCase()), at = Math.min(3, before.length), is = k => codes.some(c => read(c, k)?.senses.length);
    for (let n = 4; n > 1; n--) for (let i = Math.max(0, at - n + 1); i <= at && i + n <= L.length; i++) {
      const p = L.slice(i, i + n); if (p.some(t => !t) || p.every(t => t.length < 4)) continue; const base = t => [t, ...(read('en', t)?.of || []).map(o => o[0]), ...bases(t).map(b => b[0]).filter(b => line('en', b))].slice(0, 3);
      for (const a of base(p[0])) for (const b of base(p[n - 1])) { const k = [a, ...p.slice(1, -1), b].join(' '); if (is(k)) return k; }
    } return '';
  }
  // a word in an Indian script -> the English words it is a meaning of
  function back(code, raw) {
    const t = text[code], w = clean(raw), out = []; if (!t || w.length < 2) return out; const one = t => t.split(/[,;/]/).map(q => q.trim());
    for (let i = t.indexOf(w); i >= 0 && out.length < 8; i = t.indexOf(w, i + 1)) { const s = t.lastIndexOf('\n', i) + 1, e = t.indexOf('\n', i), l = t.slice(s, e).split('\t'); const k = l.slice(1).findIndex(x => one(x.split('|')[1] || '').includes(w)); if (k >= 0) { const e = read('en', l[0])?.senses; out.push([k + (l[0].includes(' ') ? 2 : 0) + (!e || e[0]?.kind === 'b' ? 3 : 0), l[0]]); } i = e; }
    return out.sort((a, b) => a[0] - b[0]).map(o => o[1]).slice(0, 6);
  }
  return { load, text, read, words, meaning, other, fit, phrase, back, clean, bases };
})();
if (typeof module !== 'undefined') module.exports = Words;
