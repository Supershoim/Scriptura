// "Generează sumar": Claude writes the summary page of a study, with the model chosen here (tools/summary.mjs does the work,
// on the local server). The result opens in the editor as unsaved text: the author reads it, changes it and saves it.
import { $, esc, store, toast } from './util.js';
import { api, hasServer, isLocalPage } from './lock.js';
import { openEditor } from './editor.js';

const HERE = 'http://localhost:8080/';   // the app on the author's computer (tools/autostart.ps1)
const EFFORTS = { low: 'mic', medium: 'mediu', high: 'mare' };
let study = null;     // { key: "ROM:4", src, title, exists } of the study the dialog is open for
let engine = null;    // what the server can run: { found, logged, plan, models, efforts, implicit }
let timer = 0, waiting = null;   // waiting: the study whose summary is being written

const query = key => { const [b, c] = key.split(':'); return `summary?b=${b}&c=${c}`; };
async function call(path, init) {
  const r = await api(path, init), answer = await r.json().catch(() => ({}));
  // A server started before this function existed answers 404.
  if (!r.ok) throw new Error(r.status === 404 ? 'serverul local rulează o versiune mai veche; repornește-l' : answer.error || 'serverul local a răspuns ' + r.status);
  return answer;
}

function status(html, kind = '') {
  $('summaryStatus').innerHTML = html;
  $('summaryStatus').className = 'edit-status ' + kind;
}

const paid = () => !/max|ultra/.test(engine?.plan || '');
const choice = () => {
  const kept = store.get('summaryModel', null) ?? {}, { models, efforts, implicit } = engine;
  return { model: models.some(m => m.id === kept.model) ? kept.model : implicit.model, effort: efforts.includes(kept.effort) ? kept.effort : implicit.effort };
};

function showEngine() {
  const { model, effort } = choice(), fill = (id, options, value) => {
    $(id).innerHTML = options.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('');
    $(id).value = value;
  };
  fill('summaryModel', engine.models.map(m => [m.id, m.label + (m.id === engine.implicit.model ? ' (implicit)' : m.id === 'fable' && paid() ? ' (poate consuma credite)' : '')]), model);
  fill('summaryEffort', engine.efforts.map(e => [e, EFFORTS[e] || e]), effort);
  $('summaryAccount').textContent = !engine.found ? 'Nu am găsit Claude Code pe acest calculator.'
    : engine.logged === false ? 'Claude Code nu e conectat la contul tău. Rulează în terminal: claude auth login'
      : `Rulează prin Claude Code, cu abonamentul tău${engine.plan ? ` (${engine.plan})` : ''}.`;
}

// The controls while Claude writes, and when it does not.
function setRunning(on) {
  $('summaryModel').disabled = $('summaryEffort').disabled = on || !engine?.found;
  $('summaryStart').hidden = on;
  $('summaryStart').disabled = !engine?.found || engine.logged === false;
  $('summaryStop').hidden = !on;
  $('summaryTime').hidden = !on;
}

function choose() {
  const model = $('summaryModel').value, before = choice();
  if (model === 'fable' && before.model !== 'fable' && paid() && !confirm('Abonamentul tău nu pare să includă Fable. Dacă ai credite activate, le consumă fără să mai întrebe. Continui?')) $('summaryModel').value = before.model;
  store.set('summaryModel', { model: $('summaryModel').value, effort: $('summaryEffort').value });
}

// Claude runs only on the author's computer: the published site leads to the same study there.
function showElsewhere() {
  $('summaryEngine').hidden = $('summaryStart').hidden = true;
  status(isLocalPage() ? 'Serverul local nu răspunde sau editarea s-a închis. Reîncarcă pagina și deschide din nou editarea.'
    : `<p>Ești pe site-ul publicat, iar Claude rulează numai pe calculatorul tău. Deschide studiul în aplicația de acolo, intră cu parola și generează sumarul.</p>
      <p><a class="summary-here" href="${HERE}${esc(location.hash)}" target="_blank" rel="noopener">Deschide pe calculator</a></p>
      <p class="hint">Merge numai de pe calculatorul pe care e pornit serverul. Ce salvezi acolo ajunge pe site după commit și push.</p>`);
}

async function openSummary(data) {
  study = { key: data.summarize, src: data.src, title: data.title, exists: 'exists' in data };
  $('summaryFor').textContent = study.title;
  $('summaryExists').hidden = !study.exists;
  $('summaryAccount').textContent = '';
  $('summaryEngine').hidden = false;
  status('');
  setRunning(false);
  $('summaryStart').disabled = true;
  $('summaryDialog').showModal();
  const mine = study;
  try {
    if (!await hasServer()) { if (study === mine) showElsewhere(); return; }
    engine = await call('summary/engine');
    const job = await call(query(mine.key));
    if (study !== mine) return;
    showEngine();
    setRunning(false);
    if (job.state === 'running') follow(mine);
    else if (job.state === 'done') status(`Ultimul sumar generat (${esc(job.model)}) este încă aici. <button type="button" class="small" data-summary-open>Deschide-l</button>`);
  } catch (e) { if (study === mine) status('Nu se poate genera: ' + esc(e.message) + '.', 'error'); }
}

async function start() {
  const mine = study, [b, c] = mine.key.split(':');
  status('');
  setRunning(true);
  try {
    await call('summary', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b, c: +c, model: $('summaryModel').value, effort: $('summaryEffort').value }) });
    follow(mine);
  } catch (e) { setRunning(false); status('Nu a pornit: ' + esc(e.message) + '.', 'error'); }
}

const here = s => $('summaryDialog').open && study?.key === s.key;

// Asks the server how far it is, until it ends. Closing the dialog leaves it working; a message tells when it is ready.
function follow(s) {
  waiting = s;
  clearTimeout(timer);
  let missed = 0;
  const step = async () => {
    let job;
    try { job = await call(query(s.key)); missed = 0; } catch (e) { if (++missed < 5) { timer = setTimeout(step, 3000); return; } job = { state: 'error', error: e.message }; }
    if (waiting !== s) return;
    if (job.state === 'running') {
      if (here(s)) {
        setRunning(true);
        if (!$('summaryStatus').textContent) status(`${esc(job.asked)} citește studiul și scrie sumarul. Poate dura câteva minute; poți închide fereastra.`);
        $('summaryTime').textContent = `${Math.floor(job.seconds / 60)}:${String(job.seconds % 60).padStart(2, '0')}`;
      }
      timer = setTimeout(step, 1500);
      return;
    }
    waiting = null;
    if (here(s)) setRunning(false);
    if (job.state === 'done') { if (here(s)) openResult(s, job); else toast(`Sumarul e gata: ${s.title}. Îl deschizi din „Generează sumar”.`); }
    else if (job.state === 'stopped' || job.state === 'none') { if (here(s)) status('Oprit.'); }
    else if (here(s)) status('Nu s-a generat: ' + esc(job.error), 'error');
    else toast('Sumarul nu s-a generat: ' + job.error);
  };
  step();
}

function openResult(s, job) {
  $('summaryDialog').close();
  const notes = job.notes.map(n => `<li>${esc(n)}</li>`).join('');
  openEditor(s.src, 'Sumar generat: ' + s.title, s.key, { text: job.text,
    message: `Scris de ${esc(job.model)} din textul studiului. Nu este salvat: citește-l, corectează-l și apasă „Salvează”.` + (notes ? `<ul>${notes}</ul>` : '') });
}

export function setupSummary() {
  document.addEventListener('click', e => { const b = e.target.closest('[data-summarize]'); if (b) openSummary(b.dataset); });
  $('summaryModel').addEventListener('change', choose);
  $('summaryEffort').addEventListener('change', choose);
  $('summaryStart').addEventListener('click', start);
  $('summaryStop').addEventListener('click', () => call(query(study.key), { method: 'DELETE' }).catch(e => status(esc(e.message), 'error')));
  $('summaryStatus').addEventListener('click', async e => {
    if (!e.target.closest('[data-summary-open]')) return;
    try { openResult(study, await call(query(study.key))); } catch (x) { status(esc(x.message), 'error'); }
  });
}
