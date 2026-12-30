/* Background reader for page photos: loads the recognition engine once, then answers one page at a time. */
importScripts('scan.js');
let ready = null;
const simd = () => WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
async function start(rupee) {
  Scan.model = rupee;
  importScripts(simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js');
  importScripts('eng.js'); const M = await TesseractCore({ print() {}, printErr() {}, TesseractProgress(p) { postMessage({ id: now, part: p }); } });
  const t = atob(self.ENG), lang = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) lang[i] = t.charCodeAt(i); self.ENG = null;
  M.FS.writeFile('eng.traineddata', lang);
  const api = new M.TessBaseAPI(); if (api.Init('.', 'eng', 1)) throw Error('engine did not start'); api.SetPageSegMode(3); return { M, api };
}
let now = 0;
onmessage = async e => {
  const { id, g, W, H, rupee } = e.data; now = id;
  try {
    ready = ready || start(rupee); const { M, api } = await ready;
    if (!g) return postMessage({ id, ok: true });
    const head = 'P5\n' + W + ' ' + H + '\n255\n', file = new Uint8Array(head.length + g.length);
    for (let i = 0; i < head.length; i++) file[i] = head.charCodeAt(i); file.set(g, head.length);
    M.FS.writeFile('/input', file); if (api.SetImageFile(1, 0) === 1) throw Error('page picture could not be read'); api.Recognize(null);
    const blocks = JSON.parse(api.GetJSONText()).blocks || [];
    const P = Scan.page(blocks, g, W, H, b => Scan.letter(M, api, g, W, H, b), b => Scan.rowText(api, b));
    postMessage({ id, P });
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};
