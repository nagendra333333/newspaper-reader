/* Windows app only: the "Check for updates" button and its window. The work itself is done by the program (app/src/update.rs). */
if (self.APP) {
  const make = (t, x, id) => { const n = document.createElement(t); if (x != null) n.textContent = x; if (id) n.id = id; return n; };
  const css = make('style', `
#upd{white-space:nowrap}#upd b{font-weight:400;display:none}@media(max-width:1180px){.doc #upd b{display:inline}.doc #upd i{display:none}}#upd i{font-style:normal}
#ud{width:min(480px,92vw);height:fit-content;max-height:86vh;margin:auto;border-radius:14px}
#ud form{padding:24px 26px;display:grid;gap:14px;overflow:auto}
#ud h2{font:600 24px/1.2 "Source Serif 4",Georgia,serif;margin:0}#ud p{margin:0;font-size:17px}
#ud h3{font-size:16px;margin:4px 0 0}#ud ul{margin:0;padding-left:20px;display:grid;gap:4px;max-height:30vh;overflow:auto}
#ud progress{width:100%;height:14px;accent-color:#b08e00}
#ud .row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:6px}`);
  document.head.append(css);

  const open = make('button', null, 'upd'), box = make('dialog', null, 'ud'), form = make('form'), h = make('h2', 'Check for updates', 'uh'), p = make('p'), h3 = make('h3', 'What changed'), ul = make('ul'), bar = make('progress'), row = make('div'), yes = make('button', 'Download and install'), no = make('button', 'Close');
  open.append(make('i', 'Check for updates'), make('b', 'Updates')); open.setAttribute('aria-label', 'Check for updates');      // the short name is for small windows
  box.setAttribute('aria-labelledby', 'uh'); p.setAttribute('role', 'status'); bar.setAttribute('aria-label', 'Download'); row.className = 'row'; yes.className = 'main'; yes.type = no.type = 'button';
  row.append(no, yes); form.append(h, p, h3, ul, bar, row); box.append(form); document.body.append(box); document.querySelector('header').append(open);

  const ask = async what => (await fetch('update/' + what, { method: 'POST' })).json(), mb = n => (n / 1048576).toFixed(1), wait = ms => new Promise(r => setTimeout(r, ms));
  const WHY = { offline: 'GitHub couldn’t be reached. Check your internet connection, then try again.', none: 'There is no released version on GitHub yet.', damaged: 'The download was damaged, so it wasn’t installed. Try again.', disk: 'The update couldn’t be saved. Check that there is free space on your C: drive, then try again.' };
  let busy = false;
  const show = (text, o = {}) => { p.textContent = text; h3.hidden = ul.hidden = !o.notes?.length; ul.replaceChildren(...(o.notes || []).map(t => make('li', t))); bar.hidden = !o.bar; yes.hidden = !o.yes; yes.textContent = o.yes || ''; yes.onclick = o.act || null; no.hidden = !!o.stay; no.textContent = o.no || 'Close'; busy = !!o.stay; };
  const fail = (e, act) => show(WHY[e] || WHY.offline, { yes: 'Try again', act });

  async function check() {
    show('Looking for a newer version…');
    let r; try { r = await ask('check'); } catch (e) { r = { error: 'offline' }; }
    if (r.error) return fail(r.error, check), r;
    if (!r.newer) return show('You have the latest version, ' + r.current + '.'), r;
    const notes = r.notes.split('\n').map(t => t.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 12);
    show('Version ' + r.latest + ' is ready. You have ' + r.current + '. It’s a ' + mb(r.size) + ' MB download, and the app will close and open again by itself.', { notes, yes: 'Download and install', act: install, no: 'Not now' });
    return r;
  }
  async function install() {
    show('Downloading…', { bar: true, stay: true }); bar.removeAttribute('value');
    try {
      let r = await ask('download');
      while (!r.ready && !r.error) { if (r.size) { bar.max = r.size; bar.value = r.got; p.textContent = 'Downloading… ' + mb(r.got) + ' of ' + mb(r.size) + ' MB'; } await wait(150); r = await ask('progress'); }
      if (r.error) return fail(r.error, install);
      show('Installing. The app will close and open again by itself.', { bar: true, stay: true }); bar.removeAttribute('value'); await wait(700);
      if (!(await ask('install')).started) fail('disk', install);
    } catch (e) { console.error(e); fail('offline', install); }
  }
  open.onclick = () => { box.dataset.bg = matchMedia('(prefers-color-scheme:dark)').matches ? 'night' : 'white'; if (!box.open) box.showModal(); check(); };
  no.onclick = () => box.close(); box.addEventListener('cancel', e => { if (busy) e.preventDefault(); }); box.onclick = e => { if (e.target === box && !busy) box.close(); };

  const msg = document.getElementById('msg'), v = make('small', 'Version ' + self.APP); msg.after(v);
  if (self.APP_UPDATED) { const t = make('p', 'Updated. You now have version ' + self.APP + '.', 'updated'); t.setAttribute('role', 'status'); t.style.fontWeight = 700; document.querySelector('#start h2').after(t); }
  // the workflow's test: update without anyone pressing the button
  if (self.APP_TEST_UPDATE) { box.showModal(); check().then(async r => { if (!r.newer) return ipc.postMessage('no update: ' + JSON.stringify(r)); await install(); }); setTimeout(() => ipc.postMessage('too slow: ' + p.textContent), 120000); }
}
