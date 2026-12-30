/* Background reader for page photos: loads the recognition engine once, then answers one page at a time.
   Languages: English is built in; others are kept in this browser's storage and joined as "tam+eng". */
importScripts('scan.js');
let ready = null, api = null, using = ''; const have = new Set(['eng']);
const simd = () => WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
async function start(rupee) {
  Scan.model = rupee;
  importScripts(simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js');
  importScripts('eng.js'); const M = await TesseractCore({ print() {}, printErr() {}, TesseractProgress(p) { postMessage({ id: now, part: p }); } });
  const t = atob(self.ENG), lang = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) lang[i] = t.charCodeAt(i); self.ENG = null;
  M.FS.writeFile('eng.traineddata', lang); return M;
}
const pack = code => new Promise((ok, no) => {
  const bad = () => no(Error('language ' + code)), r = indexedDB.open('newspaper-reader'); r.onerror = bad;
  r.onsuccess = () => { try { const q = r.result.transaction('langs').objectStore('langs').get(code); q.onsuccess = () => { r.result.close(); q.result ? ok(new Uint8Array(q.result.data)) : bad(); }; q.onerror = bad; } catch (e) { bad(); } };
});
async function speak(M, lang) {              // switch to another language
  if (using === lang) return; for (const c of lang.split('+')) if (!have.has(c)) { M.FS.writeFile(c + '.traineddata', await pack(c)); have.add(c); }
  if (api) api.End(); api = new M.TessBaseAPI(); using = ''; if (api.Init('.', lang, 1)) { api = null; throw Error('language ' + lang); } api.SetPageSegMode(3); using = lang;
}
let now = 0;
onmessage = async e => {
  const { id, W, H, rupee, lang = 'eng', clean } = e.data; let { g } = e.data; now = id;
  try {
    ready = ready || start(rupee); const M = await ready; await speak(M, lang);
    if (!g) return postMessage({ id, ok: true });
    let skew = 0; if (clean) ({ g, skew } = Scan.clean(g, W, H));
    const head = 'P5\n' + W + ' ' + H + '\n255\n', file = new Uint8Array(head.length + g.length);
    for (let i = 0; i < head.length; i++) file[i] = head.charCodeAt(i); file.set(g, head.length);
    M.FS.writeFile('/input', file); if (api.SetImageFile(1, 0) === 1) throw Error('page picture could not be read'); api.Recognize(null);
    const blocks = JSON.parse(api.GetJSONText()).blocks || [];
    const P = Scan.page(blocks, g, W, H, b => Scan.letter(M, api, g, W, H, b), b => Scan.rowText(api, b));
    if (clean) { P.clean = true; if (skew) P.skew = skew; } if (lang !== 'eng') P.lang = lang;
    postMessage({ id, P });
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};
