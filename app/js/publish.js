// "Trimite pe site": commit and push of the content, from the app on the author's computer (tools/publish.mjs does the work).
// The published site does not need it: what is saved there goes to GitHub directly.
import { $, esc, toast } from './util.js';
import { callLocal, isLocalPage, isAuthor, onAuthorChange, requireUnlock } from './lock.js';

let state = null, sending = false;   // state: { branch, files, others, message, commits }

function status(html, kind = '') {
  $('publishStatus').innerHTML = html;
  $('publishStatus').className = 'edit-status ' + kind;
}

const count = () => state ? state.files.length + state.commits.length : 0;

// The button in the top bar, with how many things wait to be sent.
async function refresh() {
  const on = isLocalPage() && isAuthor();
  $('publishButton').hidden = !on;
  if (!on) return;
  try { state = await callLocal('publish'); } catch (e) { state = null; throw e; } finally {
    const n = count(), label = n ? `Trimite pe site: ${n} ${n === 1 ? 'modificare' : 'modificări'}` : 'Trimite pe site: totul este trimis';
    $('publishCount').textContent = n || '';
    $('publishButton').title = label;
    $('publishButton').setAttribute('aria-label', label);
  }
}

const items = (title, rows) => rows.length ? `<h3>${title}</h3><ul class="publish-list">${rows.join('')}</ul>` : '';
function showState() {
  const { files, commits, others } = state;
  $('publishWhat').innerHTML = items('Modificări salvate', files.map(f => `<li><span>${esc(f.name)}</span> <small title="${esc(f.path)}">${esc(f.state)}</small></li>`)) +
    items('Commituri netrimise', commits.map(c => `<li><span>${esc(c.subject)}</span> <small>${esc(c.hash)}</small></li>`)) +
    (count() ? '' : '<p>Nu e nimic de trimis. Poți aduce de pe GitHub ce s-a salvat de pe site.</p>') +
    (others ? `<p class="hint">${others === 1 ? 'Un fișier modificat nu este conținut (cod, unelte) și rămâne' : others + ' fișiere modificate nu sunt conținut (cod, unelte) și rămân'} pe calculator.</p>` : '');
  $('publishMessageRow').hidden = !files.length;
  $('publishMessage').value = state.message;
  $('publishGo').textContent = files.length ? 'Commit și push' : commits.length ? 'Push' : 'Actualizează';
  $('publishGo').disabled = false;
}

async function openPublish() {
  $('publishDialog').showModal();
  if (sending) return;
  $('publishWhat').innerHTML = '<p>Se caută modificările…</p>';
  $('publishMessageRow').hidden = true;
  $('publishGo').disabled = true;
  status('');
  try { await refresh(); showState(); } catch (e) { $('publishWhat').innerHTML = ''; status('Nu se poate trimite: ' + esc(e.message) + '.', 'error'); }
}

const post = token => callLocal('publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: $('publishMessage').value, ...token && { token } }) });

async function send() {
  sending = true;
  $('publishGo').disabled = $('publishMessage').disabled = true;
  status('Se verifică și se trimite pe GitHub…');
  try {
    let r = await post();
    if (r.auth) {
      status('Git de pe serverul local nu e conectat la GitHub. Folosesc tokenul tău, păstrat criptat pe acest dispozitiv.');
      const creds = await requireUnlock();
      if (!creds) { status('Nu s-a trimis: lipsește accesul la GitHub.', 'error'); return; }
      status('Se trimite pe GitHub…');
      r = await post(creds.token);
    }
    if (!r.ok) { status(`<strong>Nu s-a trimis.</strong> ${esc(r.error)}` + (r.details ? `<pre>${esc(r.details)}</pre>` : ''), 'error'); return; }
    await refresh().then(showState, () => {});
    const got = r.received ? ` Am adus și ${r.received === 1 ? 'un commit salvat' : r.received + ' commituri salvate'} pe GitHub; <button type="button" class="small" data-reload>reîncarcă pagina</button> ca să le vezi.` : '';
    status((r.sent ? `Trimis (commit <code>${esc(r.commit)}</code>). Site-ul se reconstruiește, de obicei în jur de un minut` + (r.repo ? `: <a href="https://github.com/${esc(r.repo)}/actions" target="_blank" rel="noopener">vezi starea</a>.` : '.') : 'Ești la zi cu GitHub.') + got, 'ok');
    if (!$('publishDialog').open) toast(r.sent ? 'Trimis pe GitHub.' : 'Ești la zi cu GitHub.');
  } catch (e) { status('Nu s-a trimis: ' + esc(e.message) + '.', 'error'); } finally {
    sending = false;
    $('publishGo').disabled = $('publishMessage').disabled = false;
  }
}

export function setupPublish() {
  onAuthorChange(() => refresh().catch(() => {}));
  $('publishButton').addEventListener('click', openPublish);
  $('publishGo').addEventListener('click', send);
  $('publishMessage').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('publishGo').disabled) { e.preventDefault(); send(); } });
  $('publishStatus').addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload(); });
}
