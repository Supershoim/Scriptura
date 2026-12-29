// Importing a study from any device: the .md files and the entry in data/studies/<BOOK>/studies.json go to
// GitHub in one commit (Git Data API), once the lock is open (lock.js); the Pages workflow then rebuilds the site.
// The visual and the atlas entries are made later, on the computer (/regenerate-visuals).
import { $, esc } from './util.js';
import { books } from './data.js';
import { github, requireUnlock, onLockChange, api } from './lock.js';
import { commitFiles, readFile } from './github.js';
import * as catalog from './catalog.js';

const today = () => new Date().toISOString().slice(0, 10);
const safeName = name => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-').replace(/[^\w.-]/g, '').toLowerCase();
let files = [];   // [{ name, text, label }]

// Adds the new study to the book's list. Returns the new list, or throws an Error whose message is shown.
// list: the current studies.json ([] for a book without studies); entry: { chapter, date, title, summary, themes, parts }.
// replace: the study of the same chapter is swapped for the new one (its visual, covers and summary page are kept). Without it,
// anything that would replace an existing study or file is refused. Returns { list, removed }: removed are the old
// part files the new study does not reuse (the build refuses .md files studies.json does not list; git keeps them).
function mergeEntry(list, entry, replace) {
  const taken = list.find(s => s.chapter === entry.chapter || s.covers?.includes(entry.chapter));
  if (taken && !(replace && taken.chapter === entry.chapter))
    throw new Error(taken.chapter === entry.chapter
      ? `capitolul ${entry.chapter} are deja studiul „${taken.title}”; bifează „Înlocuiește” ca să-l schimbi`
      : `capitolul ${entry.chapter} e acoperit de studiul „${taken.title}” (capitolul ${taken.chapter})`);
  const removed = taken ? taken.parts.map(p => p.file).filter(f => !entry.parts.some(p => p.file === f)) : [];
  if (taken) {
    list = list.filter(s => s !== taken);
    entry = { ...entry, ...taken.visual && { visual: taken.visual }, ...taken.covers && { covers: taken.covers }, ...taken.sumar && { sumar: taken.sumar } };
  }
  const used = new Set(list.flatMap(s => s.parts.map(p => p.file)));
  const clash = entry.parts.find(p => used.has(p.file));
  if (clash) throw new Error(`fișierul ${clash.file} există deja; redenumește-l`);
  return { list: [...list, entry].sort((a, b) => a.chapter - b.chapter), removed };
}

// One commit with the .md files and studies.json, merged into the list as it is on GitHub at that moment.
const commit = (b, entry, replace, message) => commitFiles(async read => {
  const { list, removed } = mergeEntry(JSON.parse(await read(`data/studies/${b}/studies.json`) ?? '[]'), entry, replace);
  return [
    ...files.map(f => ({ path: `data/studies/${b}/${f.name}`, text: f.text })),
    ...removed.map(name => ({ path: `data/studies/${b}/${name}`, text: null })),
    { path: `data/studies/${b}/studies.json`, text: JSON.stringify(list, null, 2) + '\n' }
  ];
}, message);

function status(html, kind = '') {
  $('importStatus').innerHTML = html;
  $('importStatus').className = 'edit-status ' + kind;
}

function renderFiles() {
  $('importFiles').innerHTML = files.map((f, i) =>
    `<li><code>${esc(f.name)}</code> <label class="field">Eticheta <input type="text" data-label="${i}" value="${esc(f.label)}"></label></li>`).join('');
}

function chapterLimit() {
  const book = books.find(b => b.id === $('importBook').value);
  $('importChapter').max = book?.chapters || 150;
}

// The study the form would replace ({ chapter, title, summary, themes, date, parts: [{ label, file }] }), or null.
let previous = null;
const FIELDS = ['importTitle', 'importSummary', 'importThemes'];

// A book's studies.json as it is where the commit will go: on GitHub once unlocked (a study imported from another
// device is there before this copy of the app is rebuilt), else on disk through serve.mjs, else the built catalog.
const lists = new Map();   // book -> Promise<studies.json>
function studiesOf(b) {
  if (!lists.has(b)) {
    const path = `data/studies/${b}/studies.json`;
    const fromCatalog = () => catalog.studies.filter(s => s.b === b).map(s => ({
      chapter: s.c, date: s.date, title: s.title, summary: s.summary, themes: s.themes,
      parts: s.parts.map(p => ({ label: p.label, file: p.src.split('/').pop() }))
    }));
    const local = () => api('file?path=' + encodeURIComponent(path))
      .then(r => r.ok ? r.json() : fromCatalog()).catch(fromCatalog);
    const list = github() ? readFile(path).then(f => f ? JSON.parse(f.text) : []).catch(local) : local();
    lists.set(b, list);
    list.catch(() => lists.delete(b));
  }
  return lists.get(b);
}

// Fills the form from the study already on that chapter, so replacing it needs only the new file. When the chapter
// has none, fields filled earlier from another study are cleared; what the user typed is left alone.
let asked = 0;
async function prefill() {
  const b = $('importBook').value, c = +$('importChapter').value, ask = ++asked;
  const list = await studiesOf(b);
  if (ask !== asked) return;   // the book or chapter changed again meanwhile
  const s = list.find(s => s.chapter === c) || null;
  if (s === previous) return;
  if (previous && !s) { for (const id of FIELDS) $(id).value = ''; $('importDate').value = today(); }
  previous = s;
  $('importReplace').checked = !!s;
  if (s) {
    $('importTitle').value = s.title;
    $('importSummary').value = s.summary;
    $('importThemes').value = s.themes.join(', ');
    $('importDate').value = s.date || today();
  }
  $('importPrevious').innerHTML = s
    ? `Capitolul are deja studiul „${esc(s.title)}” (${s.parts.map(p => `<code>${esc(p.file)}</code>`).join(', ')}). Câmpurile sunt cele ale lui; alege fișierul nou și trimite.`
    : '';
  $('importPrevious').hidden = !s;
  files.forEach((f, i) => { f.label = labelFor(f.name, i); });
  renderFiles();
}

// The label of the i-th picked file (name: its safe file name). Defaults: the first is the main part, the others
// are named after their file.
function labelFor(name, i) {
  // TODO(human): when replacing (previous is the old studies.json entry, previous.parts = [{ label, file }]),
  // reuse the old part's label.
  return i ? name.replace(/\.md$/i, '') : 'Studiu complet';
}

// Opens the dialog; at: { b, c } preselects a book and chapter (the chapter being read).
export async function openImport(at = {}) {
  await catalog.load();
  $('importBook').innerHTML = books.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  if (at.b) $('importBook').value = at.b;
  if (at.c != null) $('importChapter').value = at.c;
  $('importDate').value = today();
  files = [];
  previous = null;
  lists.clear();   // read again each time: studies may have been added since
  for (const id of FIELDS) $(id).value = '';
  $('importReplace').checked = false;
  $('importPick').value = '';
  $('importPrevious').hidden = true;
  chapterLimit();
  renderFiles();
  prefill();
  status(github() ? '' : 'La trimitere se cere parola pentru GitHub. Până la deblocare, câmpurile se completează din copia locală, care poate să nu aibă studiile trimise de pe alte dispozitive.');
  $('importDialog').showModal();
}

async function pick(e) {
  files = await Promise.all([...e.target.files].map(async (f, i) => {
    const name = safeName(f.name);
    return { name, text: (await f.text()).replace(/\r\n/g, '\n'), label: labelFor(name, i) };
  }));
  renderFiles();
}

// A title has no quotation marks, even when it is a verse.
const bare = title => title.replace(/["„”“«»]/g, '').trim();

async function submit() {
  const b = $('importBook').value, chapter = +$('importChapter').value;
  const entry = {
    chapter, date: $('importDate').value, title: bare($('importTitle').value), summary: $('importSummary').value.trim(),
    themes: $('importThemes').value.split(',').map(t => t.trim()).filter(Boolean),
    parts: files.map(f => ({ label: f.label.trim() || f.name, file: f.name }))
  };
  if (!files.length) { status('Alege cel puțin un fișier .md.', 'error'); return; }
  if (files.some(f => !/^[\w.-]+\.md$/.test(f.name))) { status('Fișierele trebuie să fie .md.', 'error'); return; }
  if (!entry.title || !entry.summary) { status('Completează titlul și rezumatul.', 'error'); return; }
  if (!Number.isInteger(chapter) || chapter < 0 || chapter > +$('importChapter').max) { status('Capitolul nu există în această carte (0 = privire de ansamblu).', 'error'); return; }
  if (!await requireUnlock()) { status('Trimiterea are nevoie de deblocare (parola pentru GitHub).', 'error'); return; }
  $('importSave').disabled = true;
  status('Se trimite pe GitHub…');
  try {
    const replace = $('importReplace').checked;
    await commit(b, entry, replace, `Studiu ${replace ? 'înlocuit' : 'importat'}: ${b} ${chapter}, ${entry.title}`);
    status('Trimis pe GitHub. Apare în aplicație după reconstruire (în jur de un minut); vizualizarea se face apoi pe calculator.', 'ok');
  } catch (e) {
    status('Nu s-a trimis: ' + esc(e.message), 'error');
  } finally {
    $('importSave').disabled = false;
  }
}

export function setupImport() {
  $('importOpen').addEventListener('click', () => openImport());
  $('importBook').addEventListener('change', () => { chapterLimit(); prefill(); });
  $('importChapter').addEventListener('input', prefill);
  // Unlocked while the dialog is open: read the list again from GitHub, which may hold studies this copy lacks.
  onLockChange(() => { lists.clear(); if ($('importDialog').open) prefill(); });
  $('importPick').addEventListener('change', pick);
  $('importFiles').addEventListener('input', e => { const i = e.target.dataset.label; if (i != null) files[+i].label = e.target.value; });
  $('importSave').addEventListener('click', submit);
}
