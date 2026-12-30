/* Working with a story: AI requests, a summary from an AI on this computer, clippings, bookmarks and reading aloud. */
{
  /* ---------- AI requests: the first one is what "Copy for AI Summary" uses until another is chosen ---------- */
  const WEB = 'Gather additional insights from web to get more context of this news as well.';
  const ASK = [
    { id: 'summary', name: 'Summary', text: ['Summarise this newspaper story for me in simple, clear English.', '1. Summary: the main point in 3 to 4 sentences.', '2. Key facts: who, what, when, where and every important number, as short bullets.', '3. Why it matters: the likely effect on companies, sectors, investors or ordinary people, if any.', '4. ' + WEB + ' Give the links, and keep what you found on the web separate from what the newspaper says.', '5. Point out anything that is unclear, disputed or has changed since the story was printed.'].join('\n') },
    { id: 'brief', name: '3-bullet brief', text: ['Give me this newspaper story in exactly 3 short bullets, in simple English.', '1. What happened, with the most important number.', '2. Why it matters.', '3. What to watch next.', WEB + ' Add that as one extra line under the bullets, with the link.'].join('\n') },
    { id: 'facts', name: 'Fact-check claims', text: ['Check the claims in this newspaper story.', '1. List every claim that can be checked: numbers, dates, quotes, rankings and who said what.', '2. ' + WEB + ' Look for the original source of each claim.', '3. For each claim say: supported, not supported, or couldn’t be checked. Give the link you used.', '4. Point out anything missing or one-sided that a careful reader should know.'].join('\n') },
    { id: 'jargon', name: 'Explain jargon', text: ['Explain the difficult words in this newspaper story to someone new to the subject.', '1. List every technical term, short form, law, body and scheme it uses.', '2. Explain each one in one or two plain sentences, with a small everyday example where it helps.', '3. Then retell the story in plain words, without those terms.', '4. ' + WEB].join('\n') },
    { id: 'exam', name: 'Exam notes', text: ['Turn this newspaper story into exam revision notes.', '1. The topic, and which part of a general studies or current affairs syllabus it fits.', '2. Background in 3 to 4 lines.', '3. Key facts, figures, names, laws and bodies, as bullets to memorise.', '4. Arguments for and against, or causes and effects.', '5. ' + WEB + ' Give the links.', '6. Five short questions with answers, and one long-answer question to practise.'].join('\n') }];
  let asks = store.get('nr:asks', null) || ASK.map(a => ({ ...a })), now = store.get('nr:ask', 'summary');
  const chosen = () => asks.find(a => a.id === now) || asks[0];
  NR.request = () => ({ ...chosen(), first: chosen().id === 'summary' });
  function listAsks() { const s = $('ask'); s.replaceChildren(...asks.map(a => new Option(a.name, a.id)), new Option('Edit requests…', '*')); s.value = chosen().id; const b = $('ai'); if (/^Copy for AI/.test(b.textContent)) b.textContent = NR.request().first ? 'Copy for AI Summary' : 'Copy for AI'; }
  const keepAsks = () => { store.set('nr:asks', asks); store.set('nr:ask', now); listAsks(); };
  $('ask').onchange = e => { if (e.target.value === '*') { e.target.value = chosen().id; return editAsks(); } now = e.target.value; keepAsks(); };
  function editAsks() {
    let at = Math.max(0, asks.indexOf(chosen())); const names = el('div', null, 'names'), name = input(''), text = el('textarea'), del = btn('Delete', () => { asks.splice(at, 1); at = 0; fill(); keepAsks(); }), back = btn('Put back the original', () => { const o = ASK.find(q => q.id === asks[at].id); asks[at] = { ...o }; fill(); keepAsks(); }), left = el('div');
    text.rows = 13; name.oninput = () => { asks[at].name = name.value || 'No name'; names.children[at].textContent = asks[at].name; keepAsks(); }; text.oninput = () => { asks[at].text = text.value; keepAsks(); buttons(); };
    const buttons = () => { const o = ASK.find(q => q.id === asks[at].id); back.hidden = !o; back.disabled = o && o.text === asks[at].text && o.name === asks[at].name; del.disabled = asks.length < 2; };
    const fill = () => { names.replaceChildren(...asks.map((a, i) => { const b = btn(a.name, () => { at = i; fill(); }); b.setAttribute('aria-pressed', i === at); return b; })); name.value = asks[at].name; text.value = asks[at].text; buttons(); };
    const add = btn('Add a request', () => { asks.push({ id: 'my' + Date.now().toString(36), name: 'My request', text: 'Read this newspaper story and ' }); at = asks.length - 1; fill(); keepAsks(); name.focus(); name.select(); }), two = el('div', null, 'two'), right = el('div'), row = el('div', null, 'row'), missing = ASK.filter(o => !asks.some(a => a.id === o.id));
    left.append(names); const f1 = field('Name', name), f2 = field('What to ask', text, 'The story and its source are added under this text.'); f2.style.marginTop = '12px'; row.style.marginTop = '12px'; row.append(back, del); right.append(f1, f2, row); two.append(left, right);
    const d = box('AI requests', el('p', 'These are copied with the story when you press the yellow button. Changes are saved as you type.'), two); d.style.width = 'min(860px,94vw)';
    d.buttons(...[missing.length && btn('Bring back deleted ones', e => { asks.push(...missing.map(a => ({ ...a }))); fill(); keepAsks(); e.target.remove(); }), add, btn('Done', () => d.close(), 'main')].filter(Boolean)); fill();
  }
  NR.editAsks = editAsks; listAsks();
  NR.mergeAsks = L => { if (!Array.isArray(L)) return; for (const a of L) if (a && a.id && a.name && typeof a.text === 'string') { const i = asks.findIndex(q => q.id === a.id); if (i < 0) asks.push(a); else if (ASK.some(o => o.id === a.id && o.text === asks[i].text)) asks[i] = a; } keepAsks(); };      // from a backup: changed requests here are kept

  /* ---------- a summary from an AI model that runs on this computer (Windows app only) ---------- */
  const AI = () => ({ on: false, url: 'http://localhost:11434/v1', model: '', ...store.get('nr:local', {}) }), call = async (what, body) => (await fetch('ai/' + what, { method: 'POST', body: JSON.stringify(body || {}) })).json();
  const WHY = { off: 'Nothing answered at that address. Start your AI program, then try again.', address: 'Only an address on this computer works here, such as http://localhost:11434/v1.', model: 'Choose a model first.', stopped: 'Stopped.' };
  const why = e => WHY[e] || 'The AI program answered: ' + String(e).slice(0, 300);
  let running = 0;
  // simple text from the model as page elements: headings, bullets and bold
  function rich(t) {
    const out = el('div'); let list = null; const bold = (n, s) => { s.split(/\*\*(.+?)\*\*/g).forEach((p, i) => { if (p) n.append(i % 2 ? el('strong', p) : p); }); return n; };
    for (const l of t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').split('\n')) { const b = l.match(/^\s*(?:[-*•])\s+(.*)/), h = l.match(/^\s*#{1,6}\s+(.*)/); if (b) { if (!list) out.append(list = el('ul')); list.append(bold(el('li'), b[1])); continue; } list = null; if (h) out.append(bold(el('p'), '**' + h[1].replace(/\*\*/g, '') + '**')); else if (l.trim()) out.append(bold(el('p'), l)); } return out;
  }
  async function summarise() {
    const o = AI(), me = ++running, c = NR.story(), out = $('localOut'), body = el('div'), row = el('div', null, 'row'), note = el('small', 'Asking ' + o.model + ' on this computer…'); if (!o.model) return setupAI(); if (NR.mode === 'photo') NR.showMode('text');
    // a local model has no internet, so the web steps are left out of the request
    // The request comes last: small models forget the start of a long text.
    const ask = '--- STORY ---\n' + NR.storyText(c).slice(0, 20000) + '\n--- END OF STORY ---\n\n' + NR.request().text.split('\n').filter(l => !/\b(web|links?)\b/i.test(l)).join('\n') + '\n\nUse only the story above. You have no internet access, so don’t add facts from memory.';
    out.hidden = false; out.replaceChildren(el('h3', NR.request().name), note, body, row); $('read').scrollTop = 0; const stop = btn('Stop', () => { call('stop'); }), close = btn('Close', () => { running++; call('stop'); out.hidden = true; }); row.append(stop, close);
    let r = await call('start', { url: o.url, model: o.model, prompt: ask }).catch(() => ({ error: 'off' })); let text = '';
    while (me === running && !r.error && !r.done) { if (r.text && r.text !== text) { text = r.text; body.replaceChildren(rich(text)); } await pause(200); r = await call('progress').catch(() => ({ error: 'off' })); }
    if (me !== running) return; text = r.text || text; if (text) body.replaceChildren(rich(text)); stop.remove();
    if (r.error && r.error !== 'stopped') note.textContent = why(r.error); else note.textContent = (r.error ? 'Stopped early. ' : '') + 'Written by ' + o.model + ' on this computer. It can be wrong, so check important facts in the story.';
    if (text) row.prepend(btn('Copy', async e => { e.target.textContent = await putText(text.replace(/<think>[\s\S]*?<\/think>/g, '').trim() + '\n\nSummary by ' + o.model + ', a local AI model\n' + NR.cite(c)) ? 'Copied' : 'Copy blocked'; })); else row.prepend(btn('Try again', summarise), btn('Settings', setupAI));
  }
  function setupAI() {
    const o = AI(), url = input(o.url), models = choice(o.model ? [[o.model, o.model]] : [['', 'Press “Find models”']], o.model), msg = el('p'); msg.setAttribute('role', 'status');
    const save = () => { store.set('nr:local', { on: on.input.checked, url: url.value.trim(), model: models.value }); shown(); }, on = tick('Show “Summarise here” in the story popup', o.on, save); url.onchange = models.onchange = save;
    const look = btn('Find models', async () => { save(); msg.textContent = 'Looking…'; const r = await call('models', { url: url.value.trim() }).catch(() => ({ error: 'off' })); if (r.error || !r.models?.length) { msg.textContent = r.error ? why(r.error) : 'The program answered, but it has no models yet.'; return; } const was = models.value; models.replaceChildren(...r.models.map(m => new Option(m, m))); if (r.models.includes(was)) models.value = was; on.input.checked = true; save(); msg.textContent = 'Found ' + many(r.models.length, 'model') + '. “Summarise here” is now in the story popup.'; });
    box('AI on this computer', el('p', 'Optional. If you run an AI model on this computer, for example with Ollama or LM Studio, the app can ask it for a summary directly. Nothing leaves the computer. “Copy for AI” keeps working as before.'), field('Address', url, 'Ollama: http://localhost:11434/v1. LM Studio: http://localhost:1234/v1.'), look, field('Model', models), on, msg);
  }
  const shown = () => { $('local').hidden = !(IN_APP && !ON_PHONE && AI().on && AI().model); }; shown(); $('local').onclick = summarise; NR.setupAI = setupAI;

  /* ---------- bookmarks ---------- */
  let marks = []; const ready = DB.all('marks').then(m => { marks = m || []; }).catch(() => { });
  NR.loadMarks = async () => { marks = await DB.all('marks') || []; markButton(); };
  const markId = s => NR.paper.key + '|' + NR.id(s), found = s => marks.find(m => m.id === markId(s)); NR.isMarked = s => NR.paper && !!found(s);
  NR.bookmark = async s => {
    const old = found(s), c = Core.full(s, NR.words), p = NR.paper; if (old) { marks = marks.filter(m => m !== old); await DB.del('marks', old.id); }
    else { const m = { id: markId(s), key: p.key, file: p.file, paper: p.title, date: p.date, n: s.page, title: c.title, text: c.paras.map(q => q.t).join(' ').slice(0, 220), at: Date.now() }; marks.push(m); await DB.put('marks', m.id, m); }
    if (!$('dlg').open) NR.tip(old ? 'Bookmark removed' : 'Bookmarked: ' + c.title, 2500); markButton(); NR.mark(); NR.tell('saved');
  };
  const markButton = () => { const s = NR.showing?.s, on = s && NR.isMarked(s); $('mark').hidden = !s; $('mark').setAttribute('aria-pressed', !!on); $('mark').textContent = on ? 'Bookmarked' : 'Bookmark'; };
  $('mark').onclick = () => NR.showing?.s && NR.bookmark(NR.showing.s);

  /* ---------- clippings ---------- */
  const words = t => [...new Set(t.split(/[,\s]+/).map(q => q.replace(/^#/, '').trim().toLowerCase()).filter(Boolean))];
  const fileName = c => [c.date || today(), (c.paper || '').split(' ')[0], c.title.replace(/(?<=\d)[.](?=\d)/g, '\u0001').replace(/[^\p{L}\p{M}\p{N}\s\u0001-]+/gu, '').replace(/\u0001/g, '.').split(/\s+/).slice(0, 9).join(' ')].filter(Boolean).join(' ').slice(0, 110).trim();
  const md = c => ['# ' + c.title, c.deck && '*' + c.deck + '*', c.by && 'By ' + c.by.replace(/^by\s+/i, ''), ...c.paras.map(p => (p.h ? '### ' : '') + p.t), c.rows && c.rows.map(r => '| ' + r.map(x => x.replace(/\|/g, '\\|')).join(' | ') + ' |').join('\n'), c.note && '## My notes\n\n' + c.note, c.tags.length && 'Tags: ' + c.tags.map(t => '#' + t).join(' '), '---', c.cite].filter(Boolean).join('\n\n') + '\n';
  function html(c) {
    const d = document.implementation.createHTMLDocument(c.title), a = d.createElement('article'), add = (t, x, k) => { if (!x) return; const n = d.createElement(t); n.textContent = x; if (k) n.className = k; a.append(n); }; const st = d.createElement('style'), mt = d.createElement('meta'); mt.setAttribute('charset', 'utf-8'); d.head.prepend(mt);
    st.textContent = 'body{margin:0;background:#fbf7ee;color:#1f1c16;font:19px/1.6 Georgia,serif}article{max-width:36em;margin:0 auto;padding:40px 24px 80px}h1{line-height:1.15}.deck{font-size:1.1em}.by,.cite,.tags{color:#655c4a;font:15px/1.5 Verdana,sans-serif}.note{border-left:6px solid #ffdf3d;padding:.4em 1em;white-space:pre-wrap}.cite{border-top:1px solid #dcd3bf;padding-top:1em;margin-top:2em}td{padding:.2em 1em .2em 0;border-bottom:1px solid #dcd3bf}'; d.head.append(st);
    add('h1', c.title); add('p', c.deck, 'deck'); add('p', c.by, 'by'); for (const p of c.paras) add(p.h ? 'h3' : 'p', p.t); if (c.rows) { const t = d.createElement('table'); for (const r of c.rows) { const tr = t.insertRow(); for (const x of r) tr.insertCell().textContent = x; } a.append(t); }
    if (c.note) { add('h2', 'My notes'); add('p', c.note, 'note'); } add('p', c.tags.map(t => '#' + t).join(' '), 'tags'); add('p', c.cite, 'cite'); d.body.append(a); return '<!DOCTYPE html>\n' + d.documentElement.outerHTML;
  }
  // writes the chosen kinds of file; a file saved before is replaced, so an edited note reaches it
  async function write(c, kinds) {
    const had = c.files = { ...c.files }, base = fileName(c); let n = 0;
    for (const [k, data, type] of [['md', md(c), 'text/markdown'], ['html', html(c), 'text/html'], ['png', c.png, 'image/png']]) if (kinds[k] && data) { had[k] = (await saveFile(had[k] || base + '.' + k, data, type, !!had[k])).name; n++; } return n;
  }
  async function clipForm(old) {
    const q = NR.showing, s = NR.story(), kinds = { md: true, html: false, png: false, ...store.get('nr:clip', {}) }, can = old ? !!old.png : !!(q.s || q.r);
    const c = old || { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: s.title, deck: s.deck || '', by: s.by || '', paras: s.paras, rows: s.rows, cite: NR.cite(s), paper: (s.paper || NR.paper).title, date: (s.paper || NR.paper).date, key: (s.paper || NR.paper).key, src: (s.paper || NR.paper).file, scan: NR.isScan(s), n: s.pages?.[0] || q.n || NR.cur, at: Date.now(), tags: [], note: '' };
    const title = input(c.title), tags = input(c.tags.join(', ')), note = el('textarea'), msg = el('p'); note.rows = 5; note.value = c.note; msg.setAttribute('role', 'status'); const known = [...new Set((await DB.all('clips').catch(() => []) || []).flatMap(x => x.tags))].slice(0, 12), pick = el('div', null, 'chips');
    for (const t of known) pick.append(btn('#' + t, () => { tags.value = [...new Set([...words(tags.value), t])].join(', '); }));
    const T = { md: tick('Markdown (.md), for Obsidian, Notion or any text editor', kinds.md), html: tick('Web page (.html)', kinds.html), png: tick('Picture of the printed story (.png)', kinds.png && can) }; T.png.input.disabled = !can;
    const files = el('div'); files.append(...Object.values(T)); const d = box(old ? 'Edit clipping' : 'Save clipping', field('Title', title), field('Tags', tags, 'Separate them with commas, for example: banking, rbi'), ...(known.length ? [pick] : []), field('My notes', note), el('h3', IN_APP ? 'Also save as a file in Documents, Newspaper Clippings' : 'Also download as'), files, msg);
    const ok = btn('Save', async () => {
      ok.disabled = true; const want = Object.fromEntries(Object.entries(T).map(([k, t]) => [k, t.input.checked])); if (!old) store.set('nr:clip', want); Object.assign(c, { title: title.value.trim() || c.title, tags: words(tags.value), note: note.value.trim() });
      try {
        if (!old && (want.png || can)) { msg.textContent = 'Cutting out the printed story…'; try { c.png = await NR.picture(q, [], [[c.cite, false]]); } catch (e) { console.warn(e); if (want.png) throw Error('png'); } }
        const got = await write(c, want); await DB.put('clips', c.id, c); NR.tell('saved'); d.close(); if ($('dlg').open) { $('clip').textContent = got ? 'Clipped, ' + many(got, 'file') + ' saved' : 'Clipped'; } else NR.tip('Saved', 2500);
      } catch (e) { console.error(e); ok.disabled = false; msg.textContent = e.message === 'png' ? 'The picture couldn’t be made. Untick it and save again.' : ON_PHONE ? 'The file couldn’t be saved. Check that the phone has free space, then try again.' : 'The file couldn’t be saved. Close it if it’s open in another program, then try again.'; }
    }, 'main'); d.buttons(btn('Cancel', () => d.close()), ok); if (!ON_PHONE) (old ? note : tags).focus();
  }
  $('clip').onclick = () => clipForm(); Object.assign(NR, { clipForm, writeClip: write });
  NR.showClip = c => NR.showText({ title: c.title, deck: c.deck, by: c.by, rows: c.rows, paras: [...c.paras, ...(c.note ? [{ t: 'My notes', h: true }, ...c.note.split(/\n+/).map(t => ({ t }))] : [])], notes: [], pages: [c.n], words: c.paras.reduce((n, p) => n + p.t.split(' ').length, 0), paper: { file: c.src, title: c.paper, date: c.date, key: c.key, scan: c.scan } });

  /* ---------- read aloud ---------- */
  NR.voiceHelp = ON_PHONE ? 'Add one in your phone’s Settings: search there for “text-to-speech”.' : 'In Windows, add one under Settings, Time & language, Speech.';
  const V = self.speechSynthesis, vb = $('voice'); let say = null;      // say = { list: [range], at, playing }
  const playB = btn('Pause', () => say.playing ? halt() : speak()), prevB = btn('‹ Sentence', () => jump(-1)), nextB = btn('Sentence ›', () => jump(1)), rate = choice([[.7, '0.7×'], [.85, '0.85×'], [1, '1×'], [1.15, '1.15×'], [1.3, '1.3×'], [1.5, '1.5×'], [1.75, '1.75×'], [2, '2×']], store.get('nr:rate', 1)), voices = choice([], ''), note = el('span');
  rate.setAttribute('aria-label', 'Speed'); voices.setAttribute('aria-label', 'Voice'); vb.append(playB, prevB, nextB, rate, voices, note, btn('Stop', quit));
  const code = () => ({ hin: 'hi', tam: 'ta', tel: 'te', kan: 'kn', mal: 'ml', ben: 'bn', mar: 'mr', guj: 'gu', pan: 'pa', ori: 'or' })[(NR.fix?.lang || 'eng').split('+')[0]] || 'en';
  function listVoices() {
    const all = V?.getVoices() || [], l = code(), fit = all.filter(v => v.lang.toLowerCase().startsWith(l)), L = fit.length ? fit : all, order = v => (/en-IN/i.test(v.lang) ? 0 : /en-GB/i.test(v.lang) ? 1 : 2) + (v.localService ? 0 : .5), was = store.get('nr:voice:' + l, '');
    L.sort((a, b) => order(a) - order(b)); voices.replaceChildren(...L.map(v => new Option(v.name.replace(/^Microsoft /, '').replace(/ - .*/, '') + ' (' + v.lang + ')', v.voiceURI))); voices.hidden = !L.length; if (L.some(v => v.voiceURI === was)) voices.value = was; note.textContent = !all.length ? 'No voices were found. ' + NR.voiceHelp : l !== 'en' && !fit.length ? 'No voice for this language is installed, so it may sound wrong.' : ''; return all.length;
  }
  // sentences as ranges of the text on screen, so the one being read can be marked
  function sentences() {
    const out = [], cut = self.Intl?.Segmenter ? t => [...new Intl.Segmenter(code(), { granularity: 'sentence' }).segment(t)].map(s => [s.index, s.index + s.segment.length]) : t => [...t.matchAll(/[^.!?।]+[.!?।]*["”’)]*\s*/g)].map(m => [m.index, m.index + m[0].length]);
    for (const n of $('art').children) {
      if (!/^(H2|H3|P)$/.test(n.tagName) || /\b(meta|photo)\b/.test(n.className)) continue; const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), N = []; let len = 0; while (w.nextNode()) { N.push([w.currentNode, len]); len += w.currentNode.length; }
      const spot = i => { let k = N.length - 1; while (k > 0 && N[k][1] > i) k--; return [N[k][0], i - N[k][1]]; };
      const S = cut(n.textContent); for (let i = S.length - 2; i >= 0; i--) if (/(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Rs|No|Nos|vs|St|Lt|Col|Gen|Capt|Ltd|Co|Inc|Jr|Sr|approx)|\b[A-Z])\.\s*$/.test(n.textContent.slice(...S[i]))) { S[i][1] = S[i + 1][1]; S.splice(i + 1, 1); }      // "Dr. Rao" is one sentence
      for (const [a, b] of S) { if (!/[\p{L}\p{N}]/u.test(n.textContent.slice(a, b))) continue; const r = document.createRange(); r.setStart(...spot(a)); r.setEnd(...spot(b)); out.push(r); }
    } return out;
  }
  const light = r => { if (!self.CSS?.highlights) return; CSS.highlights.delete('voice'); if (r) { const h = new Highlight(r); h.priority = 2; CSS.highlights.set('voice', h); } };
  function follow(r) { const b = r.getBoundingClientRect(), D = $('read'), d = D.getBoundingClientRect(); if (b.top < d.top + 20 || b.bottom > d.bottom - 60) D.scrollBy({ top: b.top - d.top - d.height * .3, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
  function speak() {
    if (!say) return; const me = say, r = me.list[me.at]; if (!r) return quit(); V.cancel(); me.playing = true; playB.textContent = 'Pause'; light(r); follow(r);
    const u = new SpeechSynthesisUtterance(r.toString().trim().replace(/₹\s?/g, code() === 'en' ? 'rupees ' : '₹')), v = V.getVoices().find(q => q.voiceURI === voices.value); if (v) { u.voice = v; u.lang = v.lang; } u.rate = +rate.value; me.u = u; prevB.disabled = me.at < 1; nextB.disabled = me.at >= me.list.length - 1;
    u.onend = () => { if (say === me && me.u === u && me.playing) { me.at++; speak(); } }; u.onerror = e => { if (say === me && me.u === u && !/interrupted|canceled/.test(e.error)) { halt(); note.textContent = 'This voice stopped working. Choose another one.'; } }; V.speak(u); NR.tell('voice', 'play');
  }
  function halt() { if (!say) return; say.playing = false; say.u = null; V.cancel(); playB.textContent = 'Play'; NR.tell('voice', 'pause'); }
  function jump(d) { if (!say) return; say.at = Math.max(0, Math.min(say.list.length - 1, say.at + d)); if (say.playing) speak(); else { light(say.list[say.at]); follow(say.list[say.at]); prevB.disabled = say.at < 1; nextB.disabled = say.at >= say.list.length - 1; } }
  function quit() { if (say) { say.playing = false; say = null; NR.tell('voice', 'stop'); } V?.cancel(); light(null); vb.hidden = true; $('hear').setAttribute('aria-pressed', false); $('hear').textContent = 'Listen'; }
  rate.onchange = () => { store.set('nr:rate', +rate.value); if (say?.playing) speak(); }; voices.onchange = () => { store.set('nr:voice:' + code(), voices.value); if (say?.playing) speak(); }; V?.addEventListener?.('voiceschanged', () => { if (say && voices.options.length !== V.getVoices().length) listVoices(); });
  $('hear').hidden = !V;
  $('hear').onclick = () => {
    if (say) return quit(); if (NR.mode === 'photo') NR.showMode('text'); vb.hidden = false; $('hear').setAttribute('aria-pressed', true); $('hear').textContent = 'Stop listening'; const n = listVoices(); say = { list: sentences(), at: 0, playing: false };
    if (n) speak(); else { playB.textContent = 'Play'; setTimeout(() => { if (say && !say.playing && listVoices()) speak(); }, 600); }
  };
  NR.voice = () => say; NR.listen = { toggle: () => say && (say.playing ? halt() : speak()), pause: () => say?.playing && halt(), play: () => say && !say.playing && speak(), next: () => jump(1), prev: () => jump(-1), stop: quit };      // for the phone’s lock screen
  /* ---------- one word, for the dictionary: the voice chosen for Listen, or the best one for the language ---------- */
  const voicesFor = l => (V?.getVoices() || []).filter(v => v.lang.toLowerCase().startsWith(l)).sort((a, b) => { const o = v => (v.voiceURI === store.get('nr:voice:' + l, '') ? -5 : 0) + (/en-IN/i.test(v.lang) ? 0 : /en-GB/i.test(v.lang) ? 1 : 2) + (v.localService ? 0 : .5); return o(a) - o(b); });
  NR.canSay = l => voicesFor(l).length > 0;
  NR.sayWord = async (text, l = 'en', slow = false) => {      // false: this computer has no voice for it
    if (!V) return false; for (let i = 0; i < 10 && !V.getVoices().length; i++) await pause(100); const v = voicesFor(l)[0]; if (!v) return false; if (say?.playing) halt(); V.cancel();
    const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = slow ? .55 : .9; NR.said = u; V.speak(u); return true;
  };

  /* ---------- keep the popup's buttons right ---------- */
  NR.on('story', q => { quit(); running++; $('localOut').hidden = true; markButton(); $('clip').textContent = 'Save clipping'; $('hear').disabled = !!q.c?.rows; });
  NR.on('parts', () => { if (say) { const at = say.at, on = say.playing; say.list = sentences(); say.at = Math.min(at, say.list.length - 1); if (!on) light(say.list[say.at]); } }); NR.on('mode', m => { if (m === 'photo') quit(); }); NR.on('closed', () => { quit(); if (IN_APP && !$('localOut').hidden) call('stop').catch(() => { }); running++; });
  NR.on('open', () => ready.then(() => NR.mark()));
}
