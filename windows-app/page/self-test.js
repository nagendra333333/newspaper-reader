/* Run by the GitHub workflow with tests/sample.pdf: page 1 is text, page 2 is a photo of a page. */
addEventListener('load', async () => {
  const say = t => window.ipc.postMessage(t), $ = i => document.getElementById(i), wait = ms => new Promise(r => setTimeout(r, ms)), errors = [];
  addEventListener('error', e => errors.push(String(e.message))); addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
  const until = async (f, ms, what) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw Error('timed out: ' + what + ' | ' + $('lh').textContent + ' | ' + $('tip').textContent + ' | ' + $('msg').textContent); await wait(100); } };
  const done = [];
  try {
    if (!$('upd')) throw Error('no update button');
    await until(() => $('ol').children.length >= 3, 60000, 'stories on page 1');
    done.push('page 1: ' + $('ol').children.length + ' stories');
    $('ol').querySelector('button').click(); await wait(300);
    if ($('art').innerText.length < 300) throw Error('story text is short: ' + $('art').innerText);
    if (!$('ai')) throw Error('no Copy for AI Summary button');
    $('asPhoto').click(); await until(() => document.querySelector('#shot img'), 30000, 'photo view'); $('asText').click(); $('close').click();
    $('lh').textContent = ''; $('page').value = 2; $('page').dispatchEvent(new Event('change'));
    await until(() => /stor/i.test($('lh').textContent) && !/Finding|Reading/.test($('lh').textContent) && $('ol').children.length >= 2, 240000, 'stories on the photo page');
    done.push('page 2 (photo): ' + $('ol').children.length + ' stories'); $('ol').querySelector('button').click(); await wait(300);
    if ($('art').innerText.length < 200) throw Error('photo text is short: ' + $('art').innerText);
    if (errors.length) throw Error(errors.join(' ; '));
    say('ok ' + window.APP + ' | ' + done.join(' | '));
  } catch (e) { say('failed: ' + e.message + ' | ' + done.join(' | ') + ' | ' + errors.join(' ; ')); }
});
