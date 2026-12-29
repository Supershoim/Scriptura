// Editing studies and visuals, and asking for a visual to be regenerated. Everything here is for the author: the buttons
// that lead to it are shown only in the author's mode (lock.js), and saving needs the author's password.
//
// A text (.md) opens as it looks in the study, with a formatting bar (richtext.js), or as its source; a visual opens as
// JSON. The title, summary, themes and label (from data/studies/<BOOK>/studies.json) are above the text. Saving goes:
//  1. through the local server (node tools/serve.mjs): it writes the files into data/, rebuilds, and puts the
//     old ones back if the build finds a problem;
//  2. through GitHub, once the lock is open (lock.js): one commit with the changed files; the Pages workflow
//     rebuilds the site and publishes it only if the build passes, which the editor follows to the end.
// What is not saved yet is kept on this device ("scriptura:draft") and offered back when the same file is opened again.
// "Regenerează" adds the study to data/studies/regenerate.json; Claude Code redoes the queued visuals with
// /regenerate-visuals.
import { $, esc, store, toast, copyText } from './util.js';
import { github, requireUnlock, openLock, hasServer, api } from './lock.js';
import { mount, cleanPaste, shiftItem, FONTS, SIZES, COLORS, MARKS } from './richtext.js';
import { readFile, commitFiles, buildOf } from './github.js';

// The bar above a visual: out-of-date notice, edit and regenerate.
export function toolbar({ id, visual, label }) {
  return `<div class="vis-tools">` +
    (visual.stale ? `<p class="stale"><strong>Neactualizat.</strong> Textul studiului s-a schimbat după ce a fost făcută ${esc(label)}. Părțile calculate (trasee, trimiteri) sunt la zi; ideea, legăturile și rezumatele trebuie refăcute.</p>` : '') +
    `<span class="spacer"></span><button type="button" class="ghost small author-only" data-edit="${esc(visual.src)}" data-edit-title="Editează ${esc(label)}">Editează</button>` +
    `<button type="button" class="ghost small author-only${visual.stale ? ' primary' : ''}" data-regen="${esc(id)}">Regenerează</button></div>`;
}

// current: { src, original, isNew, where: 'local' | 'github', study?: { list: path of studies.json, chapter, file, sumar, meta } }
// where meta is { title, summary, themes, label } as it was when the editor opened (label null for the summary page).
let current = null, rich = null, view = 'rich';
const META = { title: 'editStudyTitle', summary: 'editSummary', themes: 'editThemes', label: 'editLabel' };
class Conflict extends Error {}

function showStatus(html, kind = '') {
  $('editStatus').innerHTML = html;
  $('editStatus').className = 'edit-status ' + kind;
}

// Reads a project file from wherever this editor saves.
async function load(path) {
  if (current.where === 'local') {
    const r = await api('file?path=' + encodeURIComponent(path));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(await r.text());
    return r.text();
  }
  return (await readFile(path))?.text ?? null;
}

const metaOf = (entry, file) => ({ title: entry.title, summary: entry.summary, themes: entry.themes.join(', '), label: entry.parts.find(p => p.file === file)?.label ?? null });
const metaNow = () => Object.fromEntries(Object.entries(META).map(([k, id]) => [k, k === 'label' && current.study.meta.label === null ? null : $(id).value.trim()]));
const metaChanged = () => !!current.study && Object.keys(META).some(k => metaNow()[k] !== current.study.meta[k]);

// ---------- The two views: as it looks, and the source ----------

const textNow = () => view === 'rich' && rich ? rich.value() : $('editText').value;

function setView(next, at) {
  if (next === 'rich') {
    rich?.stop();
    rich = mount($('editRich'), $('editText').value, changed);
    if (!rich) { next = 'source'; showStatus('Textul acesta se poate edita numai ca sursă.', 'info'); }
    else $('editRich').scrollTop = 0;
  } else if (rich) {
    $('editText').value = rich.value();
    rich.stop();
    rich = null;
  }
  view = next;
  $('editRich').hidden = $('editBar').hidden = next !== 'rich';
  $('editText').hidden = next === 'rich';
  $('editTabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === next)));
  if (next === 'source' && at != null) {
    const box = $('editText');
    box.focus();
    box.setSelectionRange(at, at);
    box.scrollTop = Math.max(0, box.scrollHeight * at / Math.max(1, box.value.length) - box.clientHeight / 3);
  }
}

// ---------- Formatting ----------

let range = null;   // the last selection in the text: a list or a colour picked from the bar applies to it
const inRich = () => { const s = getSelection(); return s.rangeCount && $('editRich').contains(s.getRangeAt(0).commonAncestorContainer); };
function remember() { if (inRich()) { range = getSelection().getRangeAt(0).cloneRange(); showState(); } }
function restoreRange() {
  $('editRich').focus();
  if (range && !inRich()) { getSelection().removeAllRanges(); getSelection().addRange(range); }
}
const run = (command, value) => { restoreRange(); document.execCommand(command, false, value); remember(); };
const around = selector => { const s = getSelection(), n = s.rangeCount && s.getRangeAt(0).commonAncestorContainer; return (n && (n.nodeType === 1 ? n : n.parentElement))?.closest(selector); };

function showState() {
  for (const b of $('editBar').querySelectorAll('[data-cmd]')) if (/^(bold|italic|underline|strikeThrough|superscript|insert(Un)?[oO]rderedList)$/.test(b.dataset.cmd)) b.setAttribute('aria-pressed', String(document.queryCommandState(b.dataset.cmd)));
  $('editBlock').value = (around('h1, h2, h3, h4, blockquote')?.tagName || 'P').toLowerCase();
  const font = document.queryCommandValue('fontName').split(',')[0].replace(/["']/g, '').trim(), span = around('span[style*="font-family"]');
  $('editFont').value = span && FONTS.some(f => f[0] === font) ? font : '';
  const size = around('span[style*="font-size"]')?.style.fontSize;
  $('editSize').value = SIZES.find(s => s[2] === size)?.[0] || '3';
}

function shift(down) {
  restoreRange();
  const li = around('li'), kept = getSelection().rangeCount && getSelection().getRangeAt(0).cloneRange();
  if (!li || !shiftItem(li, down)) return;
  getSelection().removeAllRanges();
  getSelection().addRange(kept);
  remember();
}

const COMMANDS = {
  link() {
    const a = around('a'), href = prompt('Adresa legăturii (gol: fără legătură)', a?.getAttribute('href') || 'https://');
    if (href === null) return;
    if (a) { const r = document.createRange(); r.selectNodeContents(a); range = r; getSelection().removeAllRanges(); getSelection().addRange(r); }
    if (!href.trim() || href.trim() === 'https://') run('unlink');
    else if (!/^(https?:|mailto:|#)/i.test(href.trim())) toast('Adresa trebuie să înceapă cu https://');
    else if (getSelection().isCollapsed) run('insertHTML', `<a href="${esc(href.trim())}">${esc(href.trim())}</a>`);
    else run('createLink', href.trim());
  },
  clear() {
    run('removeFormat');
    unmark();
  },
  indent: () => shift(true),
  outdent: () => shift(false),
  block(tag) {
    if (around('li, table')) { toast('Titlurile și citatele nu intră în liste sau tabele.'); showState(); return; }
    if (tag === 'blockquote') { if (!around('blockquote')) run('formatBlock', '<blockquote>'); return; }
    if (around('blockquote')) run('outdent');
    run('formatBlock', `<${tag}>`);
  },
  color: hex => run('foreColor', hex),
  mark(hex) { unmark(); if (hex) run('hiliteColor', hex); }
};

// Takes the highlight off the selection (execCommand does not know <mark>).
function unmark() {
  restoreRange();
  run('hiliteColor', 'transparent');
  const r = getSelection().getRangeAt(0);
  for (const m of [...$('editRich').querySelectorAll('mark')]) if (r.intersectsNode(m) && (!r.collapsed || m.contains(r.startContainer))) m.replaceWith(...m.childNodes);
}

function buildBar() {
  const options = list => list.map(([v, name]) => `<option value="${esc(v)}">${esc(name)}</option>`).join('');
  $('editFont').innerHTML = options(FONTS);
  $('editSize').innerHTML = options([SIZES[1], SIZES[0], ...SIZES.slice(2)]);
  $('editSize').value = '3';
  const dots = (list, cmd) => list.map(([hex, name]) => `<button type="button" data-${cmd}="${hex}" title="${esc(name)}" aria-label="${esc(name)}"${hex ? ` style="--dot:${hex}"` : ''}></button>`).join('');
  $('editColors').innerHTML = dots(COLORS, 'color');
  $('editMarks').innerHTML = dots(MARKS, 'mark');
  const bar = $('editBar');
  bar.addEventListener('mousedown', e => { if (!e.target.closest('select, summary')) e.preventDefault(); });   // the selection stays in the text
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { cmd, color, mark } = b.dataset;
    if (color !== undefined) COMMANDS.color(color);
    else if (mark !== undefined) COMMANDS.mark(mark);
    else if (COMMANDS[cmd]) COMMANDS[cmd]();
    else run(cmd);
    b.closest('details')?.removeAttribute('open');
  });
  $('editBlock').addEventListener('change', e => COMMANDS.block(e.target.value));
  $('editFont').addEventListener('change', e => run('fontName', e.target.value || 'inherit'));
  $('editSize').addEventListener('change', e => run('fontSize', e.target.value));
  document.addEventListener('selectionchange', () => { if (view === 'rich' && $('editDialog').open) remember(); });
  const text = $('editRich');
  text.addEventListener('paste', e => {
    const html = e.clipboardData.getData('text/html'), plain = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (html) document.execCommand('insertHTML', false, cleanPaste(html));
    else document.execCommand('insertText', false, plain);
  });
  text.addEventListener('keydown', e => {
    if (e.key === 'Tab') { if (around('li')) { e.preventDefault(); COMMANDS[e.shiftKey ? 'outdent' : 'indent'](); } }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); COMMANDS.link(); }
  });
  text.addEventListener('click', e => {
    if (e.target.closest('a')) e.preventDefault();
    const island = e.target.closest('.island');
    if (island && !island.querySelector(':scope > hr')) setView('source', rich.offsetOf(island));
  });
}

// ---------- Drafts ----------

let draftTimer = 0;
function changed() {
  if (!current?.where) return;
  $('editState').textContent = 'Modificat, nesalvat';
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (!$('editDialog').open || !current?.where) return;
    if (unsaved()) store.set('draft', { src: current.src, original: current.original.length, text: textNow(), at: Date.now() });
    else dropDraft();
  }, 1500);
}
function dropDraft() { clearTimeout(draftTimer); store.set('draft', null); $('editState').textContent = ''; }

// study: "ROM:4" for a part of the study of Romans 4, empty for a visual. A summary page that does not exist yet opens empty.
async function openEditor(src, title, study) {
  current = { src, original: '' };
  rich?.stop();
  rich = null;
  $('editTitle').textContent = title || 'Editează';
  $('editPath').textContent = src;
  $('editWhere').textContent = $('editState').textContent = '';
  $('editText').value = '';
  $('editRich').innerHTML = '';
  $('editMeta').hidden = $('editTabs').hidden = $('editBar').hidden = $('editRich').hidden = true;
  $('editText').hidden = false;
  view = 'source';
  $('editSave').disabled = true;
  showStatus('');
  $('editDialog').showModal();
  if (await hasServer()) current.where = 'local';
  else if (github() || await requireUnlock()) current.where = 'github';
  else { $('editDialog').close(); return; }
  $('editWhere').textContent = current.where === 'local' ? 'se salvează pe acest calculator' : `se salvează pe GitHub (${github().repo})`;
  showStatus('Se încarcă…');
  try {
    const text = await load(src);
    current.isNew = text === null;
    if (current.isNew && !/-sumar\.md$/.test(src)) throw new Error('nu există ' + src);
    current.original = text ?? '';
    if (study) {
      const [b, c] = study.split(':'), list = `data/studies/${b}/studies.json`, file = src.split('/').pop();
      const entry = JSON.parse(await load(list) ?? '[]').find(s => s.chapter === +c);
      if (entry) {
        current.study = { list, chapter: +c, file, sumar: /-sumar\.md$/.test(file), meta: metaOf(entry, file) };
        for (const [k, id] of Object.entries(META)) $(id).value = current.study.meta[k] ?? '';
        $('editLabelRow').hidden = current.study.meta.label === null;
        $('editMeta').open = false;
        $('editMeta').hidden = false;
      }
    }
    $('editText').value = current.original;
    const draft = store.get('draft', null);
    if (draft?.src === src && draft.text !== current.original && draft.original === current.original.length
      && confirm(`Ai modificări nesalvate la acest text, din ${new Date(draft.at).toLocaleString('ro-RO')}. Le recuperezi?`)) $('editText').value = draft.text;
    if (src.endsWith('.md')) {
      await loadMarked();
      $('editTabs').hidden = false;
      setView('rich');
      if (rich) showStatus(rich.islands() ? 'Figurile și blocurile complexe au contur punctat: un clic le deschide în sursă. Trimiterile biblice devin automat ferestre cu versetul.' : 'Trimiterile biblice devin automat ferestre cu versetul.');
      if (rich && current.isNew && !$('editRich').childNodes.length) { $('editRich').innerHTML = '<p><br></p>'; $('editRich').focus(); }
    } else showStatus('JSON: verificat la salvare, împreună cu toate trimiterile și legăturile.');
    $('editSave').disabled = false;
    $('editState').textContent = $('editText').value !== current.original ? 'Modificat, nesalvat' : '';
  } catch (e) {
    showStatus('Fișierul nu s-a putut deschide: ' + esc(e.message), 'error');
  }
}

// Problems to show before anything is saved: [{ level: 'error' | 'warn', text }]. An error stops the save;
// warnings are shown and the save goes ahead. meta is null for a visual.
function checkEdit({ src, text, meta }) {
  const problems = [];
  if (src.endsWith('.md') && !text.trim()) problems.push({ level: 'error', text: 'Textul este gol.' });
  const names = { title: 'Titlul', summary: 'Rezumatul', label: 'Eticheta părții' };
  for (const [k, name] of Object.entries(names)) if (meta && meta[k] !== null && !meta[k]) problems.push({ level: 'error', text: `${name} nu poate fi gol.` });
  return problems;
}

// studies.json with this study's title, summary, themes and part label replaced, and its summary page listed once it is
// written; everything else as it is on disk.
function withMeta(listText, meta) {
  const list = JSON.parse(listText), entry = list.find(s => s.chapter === current.study.chapter);
  if (!entry) throw new Error('studiul nu mai există în ' + current.study.list);
  Object.assign(entry, { title: meta.title, summary: meta.summary, themes: meta.themes.split(',').map(t => t.trim()).filter(Boolean) });
  if (current.study.sumar) entry.sumar = current.study.file;
  const part = entry.parts.find(p => p.file === current.study.file);
  if (part) part.label = meta.label;
  return JSON.stringify(list, null, 2) + '\n';
}

async function saveLocal(text, meta) {
  const files = [];
  if (text !== current.original) files.push({ path: current.src, text });
  if (meta) files.push({ path: current.study.list, text: withMeta(await load(current.study.list), meta) });
  const r = await api('files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) });
  const res = await r.json();
  if (r.status === 401) throw new Error('editarea s-a închis; deschide-o din nou cu parola');
  if (!res.ok) throw Object.assign(new Error('build'), { res });
  dropDraft();
  showStatus(res.stale ? 'Salvat. Vizualizarea acestui studiu este acum neactualizată: o poți regenera.' : 'Salvat.', 'ok');
  setTimeout(() => location.reload(), 900);
}

async function saveGitHub(text, meta) {
  const label = current.study ? `${current.study.list.split('/')[2]} ${current.study.chapter}` : current.src;
  const { commit } = await commitFiles(async read => {
    const files = [];
    if (text !== current.original) {
      // Someone saved this file from another device since it was opened: do not overwrite their text.
      if ((await read(current.src) ?? '') !== current.original) throw new Conflict();
      files.push({ path: current.src, text });
    }
    if (meta) files.push({ path: current.study.list, text: withMeta(await read(current.study.list), meta) });
    return files;
  }, `Editare: ${label}${meta ? ' (titlu, rezumat, etichetă)' : ''}`);
  current.original = text;
  current.isNew = false;
  dropDraft();
  if (current.study && meta) current.study.meta = meta;
  watchBuild(commit);
}

// Follows the Pages build of the commit until it is published or fails (at most ~6 minutes).
async function watchBuild(commit) {
  const short = commit.slice(0, 7), actions = `https://github.com/${github().repo}/actions`;
  showStatus(`Salvat pe GitHub (commit <code>${short}</code>). Site-ul se reconstruiește…`, 'ok');
  for (let i = 0, seen = false; i < 36; i++) {
    await new Promise(ok => setTimeout(ok, 10000));
    const state = await buildOf(commit);
    seen ||= !!state;
    if (state === 'success') {
      showStatus(`Publicat (commit <code>${short}</code>). <button type="button" class="small" data-reload>Reîncarcă pagina</button>`, 'ok');
      return;
    }
    if (state === 'failure') {
      showStatus(`Salvat pe GitHub, dar build-ul a găsit probleme, așa că site-ul a rămas la versiunea anterioară. Detaliile: <a href="${actions}" target="_blank" rel="noopener">GitHub Actions</a>.`, 'error');
      return;
    }
    // Without Actions: read the run is never visible; say what to expect and stop asking.
    if (!seen && i === 5) {
      showStatus(`Salvat pe GitHub (commit <code>${short}</code>). Site-ul publicat îl arată după reconstruire, în jur de un minut.`, 'ok');
      return;
    }
  }
}

async function save() {
  if (!current?.where || $('editSave').disabled) return;
  const lost = view === 'rich' && rich ? rich.lossy() : 0, text = textNow(), meta = current.study ? metaNow() : null;
  if (current.src.endsWith('.json')) {
    try { JSON.parse(text); } catch (e) { showStatus('JSON invalid: ' + esc(e.message), 'error'); return; }
  }
  const listed = metaChanged() || (current.isNew && current.study?.sumar);
  if (text === current.original && !listed) { $('editDialog').close(); return; }
  if (lost && !confirm(`${lost === 1 ? 'Un bloc are' : lost + ' blocuri au'} o formatare care nu se poate scrie exact în text. Salvezi oricum?`)) return;
  const problems = checkEdit({ src: current.src, text, meta });
  const list = problems.map(p => `<li>${esc(p.text)}</li>`).join('');
  if (problems.some(p => p.level === 'error')) { showStatus(`<strong>Nu s-a salvat:</strong><ul>${list}</ul>`, 'error'); return; }
  $('editSave').disabled = true;
  showStatus((list ? `<ul>${list}</ul>` : '') + (current.where === 'local' ? 'Se salvează și se reconstruiește aplicația…' : 'Se trimite pe GitHub…'));
  try {
    if (current.where === 'local') await saveLocal(text, listed ? meta : null);
    else await saveGitHub(text, listed ? meta : null);
  } catch (e) {
    if (e.res) showStatus(`<strong>Nu s-a salvat:</strong> build-ul a găsit probleme (fișierul a rămas cum era).<pre>${esc(e.res.problems || e.res.error || '')}</pre>`, 'error');
    else if (e instanceof Conflict) showStatus('<strong>Nu s-a salvat:</strong> fișierul a fost modificat de pe alt dispozitiv după ce l-ai deschis. Copiază-ți textul, închide și deschide din nou editorul.', 'error');
    else showStatus('Salvarea a eșuat: ' + esc(e.message), 'error');
  } finally {
    $('editSave').disabled = false;
  }
}

let markedLoaded = null;
const loadMarked = () => (markedLoaded ??= window.marked ? Promise.resolve() : new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = 'js/marked.min.js';
  s.onload = ok; s.onerror = fail;
  document.head.append(s);
}));

async function regenerate(id) {
  const command = `node tools/visuals.mjs queue add ${id}`;
  if (await hasServer()) {
    const r = await api('regenerate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
    if (r?.ok) { toast(`${id} a fost pus în coada de regenerare. În Claude Code: /regenerate-visuals`); return; }
  }
  copyText(command);
  toast(`Comanda pentru coada de regenerare a fost copiată: ${command}. Apoi, în Claude Code: /regenerate-visuals`);
}

const unsaved = () => !!current?.where && (textNow() !== current.original || metaChanged());
const leave = () => { if (unsaved() && !confirm('Renunți la modificări?')) return false; dropDraft(); return true; };

export function setupEditor() {
  document.addEventListener('click', e => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { openEditor(ed.dataset.edit, ed.dataset.editTitle, ed.dataset.study); return; }
    const rg = e.target.closest('[data-regen]');
    if (rg) regenerate(rg.dataset.regen);
  });
  $('editSave').addEventListener('click', save);
  $('editLock').addEventListener('click', () => openLock());
  $('editClose').addEventListener('click', () => { if (leave()) $('editDialog').close(); });
  $('editText').addEventListener('input', changed);
  $('editMeta').addEventListener('input', changed);
  addEventListener('beforeunload', e => { if ($('editDialog').open && $('editState').textContent && unsaved()) e.preventDefault(); });
  $('editStatus').addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload(); });
  $('editTabs').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b && b.dataset.view !== view) setView(b.dataset.view); });
  buildBar();
  $('editDialog').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } });
  $('editText').addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey && current?.src.endsWith('.json')) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  });
  $('editDialog').addEventListener('cancel', e => { if (!leave()) e.preventDefault(); });
}
