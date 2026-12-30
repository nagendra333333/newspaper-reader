/* Android app only: "Check for updates". The program (Update.java) asks GitHub, downloads and checks the file; Android asks before it installs. */
{
  const ask = what => PhoneAsk.ask('update/' + what), mb = n => (n / 1048576).toFixed(1);
  const WHY = { offline: 'GitHub couldn’t be reached. Check your internet connection, then try again.', none: 'There is no released version for Android on GitHub yet.', damaged: 'The download was damaged, so it wasn’t installed. Try again.', disk: 'The update couldn’t be saved. Check that the phone has free space, then try again.' };
  NR.checkUpdates = () => {
    const p = el('p'), h = el('h3', 'What changed'), ul = el('ul'), bar = el('progress'), d = box('Check for updates', p, h, ul, bar); let live = true, waiting = false; p.setAttribute('role', 'status'); bar.setAttribute('aria-label', 'Download'); d.addEventListener('close', () => { live = false; });
    self.phoneBack = () => { if (live && waiting) { waiting = false; install(); } };      // back from Android’s settings: carry on
    const show = (text, o = {}) => { p.textContent = text; h.hidden = ul.hidden = !o.notes?.length; ul.replaceChildren(...(o.notes || []).map(t => el('li', t))); bar.hidden = !o.bar; d.buttons(...[btn(o.no || 'Close', () => d.close()), o.yes && btn(o.yes, o.act, 'main')].filter(Boolean)); };
    const fail = (e, act) => show(WHY[e] || WHY.offline, { yes: 'Try again', act });
    async function check() {
      show('Looking for a newer version…'); const r = await ask('check'); if (!live) return; if (r.error) return fail(r.error, check); if (!r.newer) return show('You have the latest version, ' + r.current + '.');
      show('Version ' + r.latest + ' is ready. You have ' + r.current + '. It’s a ' + mb(r.size) + ' MB download.', { notes: r.notes.split('\n').map(t => t.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 12), yes: 'Download', act: download, no: 'Not now' });
    }
    async function download() {
      show('Downloading…', { bar: true, no: 'Hide' }); bar.removeAttribute('value'); let r = await ask('download');
      while (!r.ready && !r.error) { if (r.got) { bar.max = r.size; bar.value = r.got; p.textContent = 'Downloading… ' + mb(r.got) + ' of ' + mb(r.size) + ' MB'; } await pause(200); r = await ask('progress'); }
      if (!live) return; if (r.error) return fail(r.error, download); install();
    }
    async function install() {
      const r = await ask('install'); if (r.error === 'allow') return show('The update is ready. Android asks for your permission once: on the next screen switch on “Allow from this source”, then come back.', { yes: 'Open the setting', act: () => { waiting = true; ask('allow'); } });
      if (r.error) return fail(r.error, download); show('Android will now ask you to confirm. Your papers, bookmarks and highlights are kept.', { yes: 'Install', act: install });
    }
    check();
  };
  // back from Android's settings or from its installer
  if (self.APP) { const was = store.get('nr:version', ''); store.set('nr:version', self.APP); if (was && was !== self.APP) setTimeout(() => NR.snack('Updated to version ' + self.APP), 800); }
}
