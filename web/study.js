/* Working with a story: AI requests, a summary written inside the app, clippings, bookmarks and reading aloud. */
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

  /* ---------- a summary written inside the app: by a model on this computer, or by a service on the internet with your own key ----------
     The program does the asking and keeps the keys (ai.rs and keys.rs on Windows, Ai.java and Keys.java on Android). */
  // best: the models to suggest, first match wins · web(model): what makes the service search the web, or nothing if it can't · more: always sent along
  const PLACES = {
    here: { name: 'This computer', url: 'http://localhost:11434/v1' },
    groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1', key: 'https://console.groq.com/keys', best: [/gpt-oss-120b$/, /gpt-oss-20b$/], web: m => /^openai\/gpt-oss-(20|120)b$/.test(m) && { tools: [{ type: 'browser_search' }], tool_choice: 'required' }, webNote: 'Works with the GPT-OSS models. It uses much more of your Groq limit.' },
    nvidia: { name: 'NVIDIA NIM', url: 'https://integrate.api.nvidia.com/v1', key: 'https://build.nvidia.com/settings', best: [/nemotron-3.*super/, /gpt-oss-120b$/, /nemotron-3.*(ultra|lightning|nano)/, /llama-3\.3-70b/, /deepseek-v/], more: { max_tokens: 4096 } },
    gemini: { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'https://aistudio.google.com/apikey', best: [/gemini-[\d.]+-flash$/, /flash/] },
    openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', key: 'https://openrouter.ai/settings/keys', best: [/^openrouter\/free$/, /:free$/], web: () => ({ tools: [{ type: 'openrouter:web_search' }] }), webNote: 'OpenRouter charges for searches, even with free models.' },
    openai: { name: 'OpenAI', url: 'https://api.openai.com/v1', key: 'https://platform.openai.com/api-keys', best: [/^gpt-[\d.]+-mini$/, /mini$/] },
    other: { name: 'Another service', url: '' },
  };
  const NOT_CHAT = /whisper|tts|embed|rerank|guard|moderation|orpheus|dall-e|imagen|image|sora|veo|audio|realtime|transcri|parakeet|canary|clip|detector|reward|retriev|bge|similarity|lyria|robotics|computer-use|translate|gliner|starcoder|calibration|decision|decider|toolcall|bodybuilder/i;
  const kept = () => { const old = store.get('nr:local', null); return { on: false, at: ON_PHONE ? 'groq' : 'here', models: {}, here: PLACES.here.url, other: '', web: false, ...(old && { on: old.on, here: old.url || PLACES.here.url, models: { here: old.model || '' } }), ...store.get('nr:ai', {}) }; };      // nr:local: from before there were services
  function AI() { const o = kept(); if (!PLACES[o.at] || ON_PHONE && o.at === 'here') o.at = 'groq'; const p = PLACES[o.at], url = o.at === 'here' ? o.here : o.at === 'other' ? o.other : p.url; let host = ''; try { host = new URL(url).host; } catch (e) { } return { ...o, p, url, far: o.at !== 'here', name: o.at === 'other' ? host || p.name : p.name, model: o.models[o.at] || '' }; }
  const keepAI = c => { const o = kept(); store.set('nr:ai', { ...o, ...c }); shown(); }, call = async (what, body) => (await fetch('ai/' + what, { method: 'POST', body: JSON.stringify(body || {}) })).json();
  const browse = url => fetch('browse', { method: 'POST', body: JSON.stringify({ url }) }).catch(() => { });
  // what went wrong, in plain words; `r` is the program's answer
  function why(r, o = AI()) {
    const e = String(r.error), said = /^error \d+$/.test(e) ? '' : ' It said: “' + e.slice(0, 260) + '”';
    if (e === 'off') return o.far ? o.name + ' couldn’t be reached. Check your internet connection, then try again.' : 'Nothing answered at that address. Start your AI program, then try again.';
    if (e === 'address') return o.far ? 'That address doesn’t look right. It should start with https:// and usually ends with /v1.' : 'Only an address on this computer works here, such as http://localhost:11434/v1.';
    if (e === 'model') return 'Choose a model first.'; if (e === 'stopped') return 'Stopped.'; if (e === 'key') return 'That doesn’t look like a key. Copy it again, without spaces.'; if (e === 'disk') return 'The key couldn’t be saved on this ' + HERE + '.';
    if (r.status === 401 || r.status === 400 && /api.?key/i.test(e)) return o.name + ' didn’t accept the key. Check it in “AI models”, or make a new one.'; if (r.status === 404 || r.status === 410) return o.name + ' can’t use ' + (o.model || 'this address') + ' now. Choose another model in “AI models”.' + said; if (r.status === 403) return o.name + ' refused this. Check the key in “AI models”, and that your account may use ' + (o.model || 'this service') + '.' + said; const less = o.web && o.p.web?.(o.model) ? ' Searching the web uses a lot of it, so switching that off can help too.' : '';
    if (r.status === 429) return o.name + '’s limit is reached for now. Wait a minute, or choose another model.' + less + said; if (r.status === 413) return 'This is more than ' + o.name + ' allows in one go.' + less + said; if (r.status >= 500) return o.name + ' has a problem right now. Try again in a few minutes.';
    return (o.far ? o.name : 'The AI program') + ' couldn’t do this.' + said;
  }
  let running = 0;
  const clean = t => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/【[^】]*】/g, '').trim();
  // simple text from the model as page elements: headings, bullets, bold and links. A link opens in the browser, and always shows where it leads
  function link(url, text) { let host = url; try { host = new URL(url).host.replace(/^www\./, ''); } catch (e) { } const a = el('a', text && text !== url ? text + ' (' + host + ')' : url.length > 60 ? url.slice(8, 60) + '…' : url.replace(/^https:\/\//, ''), 'link'); a.title = url; a.tabIndex = 0; a.setAttribute('role', 'link'); a.onclick = () => browse(url); a.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); browse(url); } }; return a; }
  function rich(t) {
    const out = el('div'); let list = null; const fill = (n, s) => { for (const p of s.split(/(\*\*.+?\*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<>()\[\]"“”*]*[^\s<>()\[\]"“”*.,;:!?])/g)) { const b = p.match(/^\*\*(.+?)\*\*$/), l = p.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/); if (b) n.append(fill(el('strong'), b[1])); else if (l) n.append(link(l[2], l[1])); else if (/^https:\/\//.test(p)) n.append(link(p)); else if (p) n.append(p); } return n; };
    for (const l of clean(t).split('\n')) { const b = l.match(/^\s*(?:[-*•])\s+(.*)/), h = l.match(/^\s*#{1,6}\s+(.*)/); if (b) { if (!list) out.append(list = el('ul')); list.append(fill(el('li'), b[1])); continue; } list = null; if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) continue; if (h) out.append(fill(el('p'), '**' + h[1].replace(/\*\*/g, '') + '**')); else if (l.trim()) out.append(fill(el('p'), l)); } return out;
  }
  // asks and shows the words as they come; `show` gets the text so far
  async function talk(o, prompt, more, live, show) {
    let r = await call('start', { url: o.url, model: o.model, prompt, more }).catch(() => ({ error: 'off' })), was = '';
    while (live() && !r.error && !r.done) { if (r.text !== was || r.thinking) show(was = r.text || '', r.thinking); await pause(200); r = await call('progress').catch(() => ({ error: 'off' })); } return r;
  }
  async function summarise() {
    const o = AI(), me = ++running, c = NR.story(), out = $('localOut'), body = el('div'), row = el('div', null, 'row'), who = o.model + ' on ' + (o.far ? o.name : 'this computer'), note = el('small', 'Asking ' + who + '…'); if (!o.model) return setupAI(); if (NR.mode === 'photo') NR.showMode('text');
    // Without web search the web steps are left out of the request. The request comes last: small models forget the start of a long text.
    const web = o.web && o.p.web?.(o.model) || null, lines = NR.request().text.split('\n'), ask = '--- STORY ---\n' + NR.storyText(c).slice(0, 20000) + '\n--- END OF STORY ---\n\n' + (web ? lines : lines.filter(l => !/\b(web|links?)\b/i.test(l))).join('\n') + '\n\n' + (web ? 'The story above is the main source. Search the web where the request asks for it, keep what you find there apart from what the story says, and give the full address of each page you used.' : 'Use only the story above. You have no internet access, so don’t add facts from memory.');
    out.hidden = false; out.replaceChildren(el('h3', NR.request().name), note, body, row); $('read').scrollTop = 0; const stop = btn('Stop', () => { call('stop'); }), close = btn('Close', () => { running++; call('stop'); out.hidden = true; }); row.append(stop, close);
    const r = await talk(o, ask, { ...o.p.more, ...web }, () => me === running, (t, thinking) => { if (clean(t)) { body.replaceChildren(rich(t)); note.textContent = 'Written by ' + who + '…'; } else if (thinking) note.textContent = o.model + (web ? ' is searching and thinking…' : ' is thinking…'); });
    if (me !== running) return; const text = clean(r.text || ''); if (text) body.replaceChildren(rich(text)); stop.remove(); const bad = r.error && r.error !== 'stopped', links = (r.links || []).filter(l => /^https:\/\//.test(l.url));
    if (links.length) { const ul = el('ul'); for (const l of links) { const li = el('li'); li.append(link(l.url, l.title)); ul.append(li); } body.append(el('p', 'Pages it used'), ul); }
    note.textContent = bad ? why(r, o) : !text ? (r.error ? 'Stopped.' : o.model + ' gave no answer. Try again, or choose another model.') : (r.error ? 'Stopped early. ' : '') + 'Written by ' + who + '. ' + (r.cut ? 'It reached the model’s length limit, so the end is missing. ' : '') + 'It can be wrong, so check important facts in the story.';
    if (text) row.prepend(btn('Copy', async e => { e.target.textContent = await putText(text + (links.length ? '\n\nPages it used:\n' + links.map(l => l.url).join('\n') : '') + '\n\nWritten by ' + who + '\n' + NR.cite(c)) ? 'Copied' : 'Copy blocked'; })); if (bad || !text) row.prepend(btn('Try again', summarise), btn('AI models', setupAI));
  }
  function setupAI() {
    const where = choice(Object.entries(PLACES).filter(([k]) => !ON_PHONE || k !== 'here').map(([k, p]) => [k, k === 'here' ? 'This computer (Ollama, LM Studio)' : p.name]), AI().at), part = el('div', null, 'aiPart'), msg = el('p'); msg.setAttribute('role', 'status'); let list = [], turn = 0, hasKey = async () => false;
    const d = box('AI models', el('p', 'Optional. Choose an AI model, and “Summarise here” writes the summary next to the story. “Copy for AI” keeps working as before.'), field('Where the model runs', where), part); if (ON_PHONE) d.classList.add('full'); where.onchange = () => { keepAI({ at: where.value }); draw(); };
    async function draw() {
      const o = AI(), me = ++turn, out = []; list = []; msg.textContent = ''; const url = input(o.url), key = input('', 'password'), models = choice([]), filter = input('', 'search'), look = btn('Find models', find), test = btn('Test it', tryIt), pickOne = field('Model', models), narrow = field('Show models with', filter);
      const on = tick('Show “Summarise here” with every story', o.on, v => keepAI({ on: v })), web = o.p.web && tick('Search the web for more context', o.web, v => { keepAI({ web: v }); }); url.placeholder = 'https://api.example.com/v1'; url.spellcheck = key.spellcheck = false; url.autocapitalize = 'none'; key.autocomplete = 'off'; key.placeholder = 'Paste your key here'; key.setAttribute('aria-label', 'API key');
      url.onchange = () => { keepAI(o.at === 'here' ? { here: url.value.trim() } : { other: url.value.trim() }); if (o.far) hasKey(); }; filter.oninput = fill; models.onchange = () => { keepAI({ models: { ...kept().models, [o.at]: models.value } }); ready(); };
      if (o.far) {
        const save = btn('Save key', async () => { if (!key.value.trim()) return key.focus(); const r = await call('key', { url: AI().url, key: key.value }).catch(() => ({ error: 'disk' })); if (r.error) return void (msg.textContent = why(r)); key.value = ''; await hasKey(); find(); }), state = el('div', null, 'keyState'), line = el('div', null, 'keyLine'); key.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } };
        hasKey = async () => { const r = await call('has-key', { url: AI().url }).catch(() => ({})); if (me !== turn) return; state.replaceChildren(r.saved ? el('span', 'A key is saved' + (r.end ? ', ending in ' + r.end : '') + '.') : el('span', 'No key yet.'), ...[r.saved && Object.assign(btn('Remove key', async () => { await call('key', { url: AI().url, key: '' }); hasKey(); }), { className: 'quiet' }), !r.saved && o.p.key && Object.assign(btn('Get a key from ' + o.p.name, () => browse(o.p.key)), { className: 'quiet' })].filter(Boolean)); key.placeholder = r.saved ? 'Paste a new key to replace it' : 'Paste your key here'; return r.saved; };
        line.append(key, save); const k = el('div', null, 'field'); k.append(el('span', 'API key'), line, state, el('small', 'It’s kept encrypted on this ' + HERE + ', sent only to ' + (o.at === 'other' ? 'this address' : o.p.name) + ', and never part of a backup.'));
        out.push(el('p', 'When you press “Summarise here”, the words of that story are sent over the internet to ' + (o.at === 'other' ? 'this service' : o.p.name) + ', under its own terms and prices. Nothing is sent before that.', 'far')); if (o.at === 'other') out.push(field('Address', url, 'Any service that works like OpenAI’s API. The address usually ends with /v1.')); out.push(k); hasKey().then(s => { if (s && me === turn) find(); });
      } else out.push(el('p', 'For a model you run yourself, for example with Ollama or LM Studio. Nothing leaves the computer.'), field('Address', url, 'Ollama: http://localhost:11434/v1. LM Studio: http://localhost:1234/v1.'));
      const row = el('div', null, 'row'); row.append(look, test); out.push(row, msg, narrow, pickOne, ...[web && put(el('div'), web, el('small', o.p.webNote))].filter(Boolean), on); part.replaceChildren(...out); fill(); ready();
      function fill() { const m = AI().model, q = filter.value.trim().toLowerCase(), L = list.filter(n => n.toLowerCase().includes(q)); narrow.hidden = list.length < 15; models.replaceChildren(...(L.length || m ? [...(m && !L.includes(m) ? [m] : []), ...L] : ['']).map(n => new Option(n || (list.length ? 'No model has these letters' : 'Press “Find models”'), n))); models.value = m; }
      function ready() { const m = AI().model; test.disabled = !m; if (web) { const can = !m || !!o.p.web(m); web.input.disabled = !can; web.classList.toggle('off', !can); } }
      async function find() {
        if (o.p.key && !await hasKey()) return void (msg.textContent = 'Paste your ' + o.name + ' key and press “Save key” first.'); msg.textContent = 'Looking for models…'; look.disabled = true; const r = await call('models', { url: AI().url }).catch(() => ({ error: 'off' })); look.disabled = false; if (me !== turn) return; if (r.error) return void (msg.textContent = why(r)); list = r.models.filter(n => !NOT_CHAT.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); if (!list.length) return void (msg.textContent = 'It answered, but it has no models that can write a summary.');
        let m = AI().model; const chose = m && list.includes(m); if (!chose) { m = o.p.best?.map(b => list.filter(n => b.test(n)).at(-1)).find(Boolean) || list[0]; keepAI({ on: true, models: { ...kept().models, [o.at]: m } }); on.input.checked = true; } fill(); ready(); msg.textContent = many(list.length, 'model') + ' found.' + (chose ? '' : ' ' + m + ' is chosen. Press “Test it” to try it.');
      }
      async function tryIt() { const a = AI(), run = ++running; msg.textContent = 'Asking ' + a.model + '…'; test.disabled = true; const r = await talk(a, 'Reply with one short sentence that says you are ready to summarise newspaper stories.', { ...a.p.more }, () => d.open && run === running, () => { }); test.disabled = false; if (me !== turn || run !== running) return; const t = clean(r.text || ''); msg.textContent = r.error ? why(r, a) : t ? 'It works. ' + a.model + ' says: “' + t.replace(/[*#`]+/g, '').replace(/\s+/g, ' ').slice(0, 160).trim() + '”' : a.model + ' gave no answer. Try another model.'; if (t && !r.error) { keepAI({ on: true }); on.input.checked = true; } }
    }
    draw();
  }
  const shown = () => { const o = AI(); $('local').hidden = !(IN_APP && o.on && o.model); $('local').title = o.model + ' on ' + (o.far ? o.name : 'this computer'); }; shown(); $('local').onclick = summarise; Object.assign(NR, { setupAI, summarise, browse, ai: AI, aiReady: () => !$('local').hidden });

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
