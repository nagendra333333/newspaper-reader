/* Run by the GitHub workflow with tests/sample.pdf: page 1 is text, page 2 is a photo of a page.
   Goes through the app the way a reader would and reports "ok ..." or what went wrong.
   A pretend AI program (tests/pretend-ai.py) listens on port 11434 during the test. */
addEventListener('load', async () => {
  const say = t => window.ipc.postMessage(t), wait = ms => new Promise(r => setTimeout(r, ms)), errors = [], done = [], text = n => n.innerText;
  addEventListener('error', e => errors.push(String(e.message))); addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
  let now = '';
  const until = async (f, ms, what) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw Error('timed out: ' + what + ' | ' + $('lh').textContent + ' | ' + $('tip').textContent + ' | ' + $('msg').textContent); await wait(100); } };
  const must = (ok, what) => { if (!ok) throw Error(what); }, step = async (name, f) => { now = name; const r = await f(); done.push(name + (r ? ' (' + r + ')' : '')); };
  const inBox = (words, tag = 'button') => { const b = [...document.querySelectorAll('.box ' + tag)].find(b => b.textContent.includes(words)); must(b, 'no "' + words + '" in the window'); return b; }, closeBox = async () => { for (const d of document.querySelectorAll('.box')) d.close(); await wait(50); };
  try {
    must($('upd'), 'no update button');
    await step('page 1', async () => { await until(() => $('ol').children.length >= 3, 60000, 'stories on page 1'); return $('ol').children.length + ' stories'; });
    await step('popup', async () => { $('ol').querySelector('button').click(); await wait(300); must(text($('art')).length > 300, 'story text is short: ' + text($('art'))); must(/^Copy for AI Summary/.test($('ai').textContent), 'no Copy for AI Summary button'); $('asPhoto').click(); await until(() => document.querySelector('#shot img'), 30000, 'photo view'); $('asText').click(); });
    await step('source stamp', () => { const t = NR.aiText(); must(/Gather additional insights from web/.test(t) && /Source: sample\.pdf, .*page 1, read from PDF text$/.test(t), 'no stamp: ' + t.slice(-160)); });
    await step('clipping files', async () => { $('clip').click(); await until(() => document.querySelector('.box textarea'), 5000, 'clipping window'); document.querySelector('.box textarea').value = 'Test note ₹5'; for (const i of document.querySelectorAll('.box .tick input')) i.checked = true; inBox('Save').click(); await until(() => !document.querySelector('.box'), 30000, 'saving a clipping'); return $('clip').textContent; });
    await step('bookmark', async () => { await NR.bookmark(NR.showing.s); must((await DB.all('marks')).length === 1, 'the bookmark was not kept'); });
    await step('voices', async () => { if (!self.speechSynthesis) return 'none here'; $('hear').click(); await wait(1200); const n = speechSynthesis.getVoices().length; if ($('voice').hidden === false) $('hear').click(); return n + ' found'; });
    await step('AI on this computer', async () => {
      const r = await (await fetch('ai/models', { method: 'POST', body: JSON.stringify({ url: 'http://localhost:11434/v1' }) })).json(); must(r.models?.[0] === 'pretend', 'models: ' + JSON.stringify(r)); store.set('nr:local', { on: true, url: 'http://localhost:11434/v1', model: 'pretend' });
      $('local').click(); await until(() => /Written by pretend/.test(text($('localOut'))), 20000, 'the summary: ' + text($('localOut'))); must(/The story has \d+ letters ₹/.test(text($('localOut'))), 'summary: ' + text($('localOut')));
      const far = await (await fetch('ai/models', { method: 'POST', body: JSON.stringify({ url: 'http://example.com/v1' }) })).json(); must(far.error === 'address', 'an outside address was not refused'); });
    $('close').click();
    await step('page 2 (photo)', async () => { $('page').value = 2; $('page').dispatchEvent(new Event('change')); await until(() => NR.pages[1], 240000, 'stories on the photo page'); await wait(300); must($('ol').children.length >= 2, 'too few stories'); $('ol').querySelector('button').click(); await wait(300); must(text($('art')).length > 200, 'photo text is short: ' + text($('art'))); must(/page photo \(OCR\)$/.test(NR.cite(NR.story())), 'stamp: ' + NR.cite(NR.story())); $('close').click(); return $('ol').children.length + ' stories'; });
    await step('story editor', async () => {
      await NR.go(1); const R = NR.pages[0], n = R.list.length, a = Core.boxOf(R.list[0]); NR.fix.gone[1] = [a]; NR.correct(1); must(R.list.length === n - 1, 'removing a story'); NR.fix.made[1] = [{ rects: [a], clip: a }]; NR.saveFix(); NR.correct(1); must(R.list.length === n, 'drawing a story'); await wait(400); must((await DB.get('fixes', NR.paper.key))?.made[1], 'the correction was not kept');
      $('edit').click(); await wait(100); must($('ed').querySelectorAll('rect').length >= n, 'no boxes on the page'); $('edit').click(); });
    await step('reader view', async () => { NR.setView('flow'); await wait(200); must($('flowArt').querySelectorAll('article').length === NR.pages[0].list.length, 'stories in the reader view'); NR.setView('page'); });
    await step('clean-up', async () => { const r = await NR.reread(2, { clean: true }); must(r === 'done' || r === 'kept', 'clean-up: ' + r); return r; });
    await step('search', async () => { NR.panel('find'); const w = NR.pages[1].list[0].title.match(/[A-Za-z]{5,}/)[0]; $('q').value = w; await NR.search(); must($('found').children.length, 'nothing found for ' + w + ': ' + $('hits').textContent); return $('hits').textContent; });
    await step('language download', async () => { NR.languages(); await wait(400); const row = [...document.querySelectorAll('.box tr')].find(r => /Hindi/.test(r.textContent)); row.querySelector('button').click(); await until(() => /ready|didn’t|damaged/.test(text(document.querySelector('.box [role=status]'))), 60000, 'the download'); const t = text(document.querySelector('.box [role=status]')); must(/ready/.test(t), t); must((await DB.get('langs', 'hin')).data.byteLength === 1651097, 'wrong size'); await closeBox(); });
    await step('storage and backup', async () => { const s = await (await fetch('storage')).json(); must(/NewspaperReader$/.test(s.folder) && s.bytes > 1e5, 'storage: ' + JSON.stringify(s)); const p = await NR.backup(); must(/Newspaper Clippings/.test(p.path), 'backup: ' + JSON.stringify(p)); return bytes(s.bytes); });
    if (errors.length) throw Error(errors.join(' ; '));
    say('ok ' + window.APP + ' | ' + done.join(' | '));
  } catch (e) { say('failed at ' + now + ': ' + e.message + ' | done: ' + done.join(' | ') + ' | ' + errors.join(' ; ')); }
});
