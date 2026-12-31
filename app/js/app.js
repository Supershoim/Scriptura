import { $, esc, norm, icon, store, toast, copyText, animate, slideIn } from './util.js';
import * as data from './data.js';
import { books, bookIndex, key, parseKey } from './data.js';
import { parseReference, search, approximate, warmFuzzy } from './search.js';
import { cellHtml } from './render.js';
import { setupNotes, hideNote, repositionNote } from './notes.js';
import { setupTips, hideTip } from './tips.js';
import { setupStudies, showStudies, cardTip, studyHash, studySearch, setStudySearch } from './studies.js';
import { watchPlace, leftPlace, returnTo } from './place.js';
import { setGo, setupPanel, closePanel } from './vizcore.js';
import { setupEditor } from './editor.js';
import { setupSummary } from './summary.js';
import { setupPublish } from './publish.js';
import { setupLock, isAuthor, onAuthorChange } from './lock.js';
import * as catalog from './catalog.js';
import { linkStudy } from './refs.js';
import { setupComments, openComments } from './comments.js';
import { setupCommentView, setTranslations } from './commentview.js';
import { setupImport, openImport } from './importer.js';
import { setupFootnotes, markRows } from './footnotes.js';
import { setupStudyNotes, bookExtras } from './studynotes.js';
import { setupInserts, showInserts, openInsert, closeInsert, insertOpen } from './inserts.js';
import { setupIntroduction, showIntroduction } from './introduction.js';

const PAGE = 50, FONT_DEFAULT = 19;
const state = {
  b: 'JHN', c: 3,
  picked: [],                 // the marked verses, in order; v and end are the first and the last of them
  get v() { return this.picked[0] || 0; },
  get end() { return this.picked.at(-1) || 0; },
  view: 'read',               // 'read' | 'search' | 'sumar' (the introduction of the book)
  sheet: '',                  // the open sheet of the introduction
  results: null,              // { keys, terms, whole, query, page }
  visible: [],                // translation ids in column order
  layout: store.get('layout', 'auto'),
  font: store.get('font', FONT_DEFAULT),
  theme: store.get('theme', 'auto'),
  tab: 'all',
  openBook: 'JHN',           // the book whose chapters are open in the list
  mode: 'bible',             // 'bible' | 'studies'
  footnotes: { refs: true, studies: true, comments: true, notes: true, ...store.get('footnotes', {}) }   // printed references in the text, and what follows each verse
};

const book = id => books[bookIndex.get(id)];
const shown = () => state.visible.map(data.get).filter(Boolean);

// ---------- Preferences ----------

function setFont(size) {
  const n = Number(size);
  state.font = Number.isFinite(n) ? Math.max(14, Math.min(30, Math.round(n))) : FONT_DEFAULT;
  document.documentElement.style.setProperty('--font', state.font + 'px');
  $('fontSize').value = state.font;
  $('fontValue').value = state.font + ' px';
  $('fontSize').setAttribute('aria-valuetext', state.font + ' pixeli');
  $('fontDown').disabled = state.font === 14;
  $('fontUp').disabled = state.font === 30;
  $('fontReset').disabled = state.font === FONT_DEFAULT;
  store.set('font', state.font);
  repositionNote();
}

const THEMES = ['auto', 'light', 'dark'];
function setTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : 'auto';
  if (state.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = state.theme;
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === state.theme)));
  paintBrowserBar();
  store.set('theme', state.theme);
}
// The browser's own bar (phones, the installed app) takes the colour of the top bar.
function paintBrowserBar() {
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintBrowserBar);

// ---------- Layout ----------

function applyLayout() {
  const el = $('columns'), n = state.visible.length;
  el.style.setProperty('--n', n);
  const stacked = state.layout === 'stacked' || (state.layout === 'auto' && n > 1 && el.clientWidth / n < 290);
  el.classList.toggle('stacked', stacked);
  el.classList.toggle('single', n === 1);
  $('bibleView').dataset.n = n;   // the width of the reader
  document.querySelectorAll('[data-layout-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layoutSet === state.layout)));
}
new ResizeObserver(() => applyLayout()).observe($('columns'));

// ---------- Navigation lists ----------

const studied = (b, c) => catalog.studiedChapters(b).has(c);
const chapterButtons = (b, attrs) => Array.from({ length: b.chapters }, (_, i) => i + 1).map(c => {
  const here = b.id === state.b && c === state.c, has = studied(b.id, c);
  return `<button type="button" ${attrs(c)} class="${here ? 'active' : ''}${has ? ' has-study' : ''}"${here ? ' aria-current="page"' : ''} aria-label="${esc(b.name)} ${c}${has ? ', are studiu' : ''}">${c}</button>`;
}).join('');

// The books; the open one shows its chapters, so any chapter is two clicks away.
function bookList() {
  const filter = norm($('bookFilter').value.trim()), focused = document.activeElement?.closest?.('#booklist [data-book]')?.dataset.book;
  $('booklist').innerHTML = books
    .filter(b => (state.tab === 'all' || b.testament === state.tab) && (!filter || norm(b.name).includes(filter) || b.aliases.some(a => a.startsWith(filter))))
    .map(b => {
      const open = b.id === state.openBook && b.chapters > 1;
      return `<button type="button" data-book="${b.id}" class="${b.id === state.b ? 'active' : ''}"${b.chapters > 1 ? ` aria-expanded="${open}"` : ''}>${esc(b.name)}<span>${b.chapters}</span></button>` +
        (open ? `<div class="chapters" role="group" aria-label="Capitolele din ${esc(b.name)}">${chapterButtons(b, c => `data-chapter="${c}" data-of="${b.id}"`)}</div>` : '');
    }).join('');
  if (focused) $('booklist').querySelector(`[data-book="${focused}"]`)?.focus({ preventScroll: true });
}

// Brings the open book into view, moving only the list (scrollIntoView could also move the page).
function revealBook() {
  const side = $('booklist').closest('.sidebar'), el = $('booklist').querySelector(`[data-book="${state.openBook}"]`);
  if (!el || !side.clientHeight) return;
  const top = el.getBoundingClientRect().top - side.getBoundingClientRect().top, head = side.querySelector('.sidetop').offsetHeight;
  if (top < head || top > side.clientHeight - 160) side.scrollTop += top - head - 60;
}

function pickerBooks() {
  $('pickerTitle').textContent = 'Alege cartea';
  $('pickerBack').hidden = true;
  const group = (t, label) => `<h3>${label}</h3><div class="grid books">` + books.filter(b => b.testament === t)
    .map(b => `<button type="button" data-pick-book="${b.id}" class="${b.id === state.b ? 'active' : ''}" aria-label="${esc(b.name)}"><span class="long">${esc(b.name)}</span><span class="short">${esc(b.abbr || b.name)}</span></button>`).join('') + '</div>';
  $('pickerBody').innerHTML = group('ot', 'Vechiul Testament') + group('nt', 'Noul Testament');
}

function pickerChapters(id) {
  const b = book(id);
  $('pickerTitle').textContent = b.name;
  $('pickerBack').hidden = false;
  $('pickerBody').innerHTML = `<div class="grid chapters">${chapterButtons(b, c => `data-pick-chapter="${c}" data-book-id="${id}"`)}</div>` +
    (catalog.studiedChapters(id).size ? '<p class="study-key">capitolul are studiu</p>' : '');
}

function openPicker() {
  hideNote();
  if (book(state.b).chapters > 1) pickerChapters(state.b); else pickerBooks();
  $('pickerDialog').showModal();
}

// ---------- Rendering ----------

function headHtml() {
  return '<div class="colhead">' + shown().map(t =>
    `<div class="head" style="--accent:${esc(t.meta.color || '')}">` +
    `<div class="head-text"><strong>${esc(t.meta.abbreviation)}</strong><small>${esc(t.meta.description || t.meta.name)}</small></div>` +
    (state.view === 'read' ? `<button type="button" class="head-copy icon" data-copy="${t.id}" title="Copiază capitolul în ${esc(t.meta.abbreviation)}" aria-label="Copiază capitolul în ${esc(t.meta.abbreviation)}">${icon('copy')}</button>` : '') +
    '</div>').join('') + '</div>';
}

function rowHtml(canon, searchInfo) {
  const { b, c, v } = parseKey(canon);
  const selected = state.view === 'read' && state.picked.includes(v);
  const score = searchInfo?.approx?.get(canon);
  const ref = searchInfo ? `<div class="resultref"><button type="button" data-open="${canon}">${esc(book(b).name)} ${c}:${v}</button>${score ? `<span class="match" title="Cât de aproape e versetul de căutare">potrivire ${Math.round(score * 100)}%</span>` : ''}</div>` : '';
  return `<article class="row${selected ? ' selected' : ''}" id="v-${b}-${c}-${v}" data-k="${canon}">${ref}${shown().map(t => cellHtml(t, canon, searchInfo)).join('')}</article>`;
}

// Studies of the chapter being read, and the overview of its book.
function studyLinks() {
  const list = [...catalog.forChapter(state.b, state.c), ...catalog.studies.filter(s => s.b === state.b && s.c === 0)];
  $('studyLink').innerHTML = list.map(s =>
    `<a href="${studyHash(s)}" data-tipcard="${s.id}">${icon('study')}<span>${s.c ? 'Studiu: ' : ''}${esc(s.title)}</span></a>`).join('');
  $('studyLink').hidden = !list.length;
}

function setStatus(text) {
  $('meta').textContent = text;
}

// The heading of the page. In the chapter the number is set apart (rubric red, as in old Bibles).
function updateTitle(html, chapter = false) {
  $('title').innerHTML = html;
  $('reader').classList.toggle('other', !chapter);
  $('chapterNow').textContent = book(state.b).chapters > 1 ? `${book(state.b).name} ${state.c}` : book(state.b).name;
}

const toTop = () => scrollTo(0, 0);

// A new chapter comes in from the side it lies on, and the colon of the logo beats.
let chapterAt = null;
function turnPage() {
  const at = bookIndex.get(state.b) * 1000 + state.c, from = chapterAt;
  chapterAt = at;
  if (from === null || from === at) return;
  const side = at > from ? 1 : -1;
  slideIn($('columns'), 36 * side, 0);
  slideIn(document.querySelector('.chapnum'), 0, 22 * side, { duration: 420 });
  document.querySelectorAll('.colon').forEach((dot, i) => animate(dot, [{ scale: 1 }, { scale: 1.6 }, { scale: 1 }], { delay: i % 2 * 110, easing: 'ease-out' }));
}

function renderRead(scroll = true) {
  const b = book(state.b), translations = shown();
  const rows = data.chapterRows(translations, state.b, state.c);
  updateTitle(`${esc(b.name)} <span class="chapnum">${state.c}</span>`, true);
  setStatus(`${rows.length} versete`);
  const messages = data.notices(translations, state.b, state.c);
  $('notice').innerHTML = messages.map(esc).join('<br>');
  $('notice').hidden = !messages.length;
  studyLinks();
  if (!insertOpen(state.b, state.c)) closeInsert(false);
  extrasLinks();
  $('columns').innerHTML = headHtml() + rows.map(v => rowHtml(key(state.b, state.c, v))).join('');
  markRows($('columns'), state.footnotes);
  $('pagination').hidden = true;
  $('back').hidden = true;
  $('copyAll').hidden = $('share').hidden = $('addStudy').hidden = false;
  $('prev').disabled = state.b === books[0].id && state.c === 1;
  $('next').disabled = state.b === books.at(-1).id && state.c === books.at(-1).chapters;
  chapterEnd();
  applyLayout();
  bookList();
  revealBook();
  turnPage();
  if (scroll) {
    const target = state.v && $(`v-${state.b}-${state.c}-${state.v}`);
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
    else toTop();
  }
}

// After the last verse: the neighbouring chapters, by name.
function neighbour(delta) {
  let i = bookIndex.get(state.b), c = state.c + delta;
  if (c < 1) c = books[--i]?.chapters;
  else if (c > books[i].chapters) { i++; c = 1; }
  return books[i] ? { b: books[i], c } : null;
}
function chapterEnd() {
  const link = (n, delta) => n ? `<button type="button" data-move="${delta}">${delta < 0 ? icon('prev') : ''}${esc(n.b.name)} ${n.c}${delta > 0 ? icon('next') : ''}</button>` : '';
  $('chapterEnd').innerHTML = link(neighbour(-1), -1) + link(neighbour(1), 1);
  $('chapterEnd').hidden = false;
}

function renderResults() {
  const r = state.results, total = r.keys.length, start = r.page * PAGE;
  const slice = r.keys.slice(start, start + PAGE);
  updateTitle(`Rezultate pentru „${esc(r.query)}”`);
  const where = `${$('searchIn').selectedOptions[0].textContent}, ${$('scope').selectedOptions[0].textContent}`;
  setStatus(r.approx
    ? `${r.exact ? `${r.exact.toLocaleString('ro-RO')} potriviri exacte` : 'Nicio potrivire exactă'} · ${total} potriviri apropiate${total ? ` (${start + 1}–${Math.min(start + PAGE, total)})` : ''} · ${where}`
    : `${total.toLocaleString('ro-RO')} versete găsite${total ? ` (${start + 1}–${Math.min(start + PAGE, total)})` : ''} · ${where}`);
  $('notice').hidden = $('studyLink').hidden = $('bookExtras').hidden = $('inserts').hidden = $('chapterEnd').hidden = true;
  closeInsert(false);
  // Approximate matches are shown apart, ordered by score; exact results offer them on request.
  const bar = r.approx
    ? `<div class="approx-bar"><strong>Potriviri apropiate</strong> ordonate după cât de aproape sunt de „${esc(r.query)}”: aceleași cuvinte sau rădăcini, altă ordine, o greșeală de tipar.${r.exact ? ' <button type="button" data-exact>Înapoi la potrivirile exacte</button>' : ''}</div>`
    : total && r.page === 0 ? '<div class="approx-bar"><button type="button" data-approx>Caută și potriviri apropiate</button></div>' : '';
  $('columns').innerHTML = slice.length
    ? bar + headHtml() + slice.map(k => rowHtml(k, r)).join('')
    : '<div class="empty"><strong>Niciun verset găsit</strong>Nici potriviri apropiate. Încearcă alte cuvinte sau extinde căutarea la toată Biblia.</div>';
  markRows($('columns'), state.footnotes);
  $('back').hidden = false;
  $('copyAll').hidden = $('share').hidden = $('addStudy').hidden = true;
  const pages = Math.ceil(total / PAGE);
  $('pagination').hidden = pages <= 1;
  $('pagination').innerHTML = `<button type="button" data-page="-1"${r.page === 0 ? ' disabled' : ''}>Înapoi</button><span>Pagina ${r.page + 1} din ${Math.max(1, pages)}</span><button type="button" data-page="1"${r.page + 1 >= pages ? ' disabled' : ''}>Mai departe</button>`;
  applyLayout();
}

// The introduction of the book ("sumar" in the address) and the inserts of the chapter, from the study Bible, shown under
// the title when the book or the chapter has them.
const reading = (b, c) => state.mode === 'bible' && state.view === 'read' && state.b === b && state.c === c;
async function extrasLinks() {
  const { b, c } = state, list = await bookExtras(b);
  if (!reading(b, c)) return;
  $('bookExtras').hidden = !list.some(x => x.intro);
  $('summaryLink').href = `#/${b}/sumar`;
  await showInserts(b, c, () => reading(b, c));
}

async function renderIntroduction() {
  const { b, c } = state;
  closeInsert(false);
  updateTitle(`${esc(book(b).name)}: introducere`);
  $('reader').classList.add('intro');
  $('notice').hidden = $('studyLink').hidden = $('bookExtras').hidden = $('inserts').hidden = $('pagination').hidden = $('chapterEnd').hidden = true;
  $('back').hidden = $('copyAll').hidden = $('share').hidden = $('addStudy').hidden = true;
  setStatus('');
  bookList();
  revealBook();
  const still = () => state.view === 'sumar' && state.b === b;
  const onSheet = id => { state.sheet = id; shownHash = `#/${b}/sumar/${id}`; history.replaceState(null, '', shownHash); };
  if (await showIntroduction($('columns'), { b, c, sheet: state.sheet, onSheet, still })) toTop();
}

function render(scroll) {
  hideNote();
  $('reader').classList.remove('intro');
  if (state.view === 'sumar') renderIntroduction();
  else if (state.view === 'search' && state.results) renderResults(); else renderRead(scroll);
  verseBar();
}

// ---------- Routing ----------

// Where each section was left, so that going to a study and back returns to the same line.
const left = {};
let shownHash = '', undone = false;   // undone: the step back that closing an insert takes, already on the page

function setMode(mode) {
  const changed = mode !== state.mode;
  if (changed) { left[state.mode] = { hash: shownHash, y: scrollY }; scrollTo(0, 0); }
  state.mode = mode;
  document.body.dataset.section = mode;
  closeOverlays();
  $('bibleView').hidden = mode !== 'bible';
  $('studiesView').hidden = mode !== 'studies';
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  if (changed) slideIn($(mode === 'bible' ? 'bibleView' : 'studiesView').querySelector('main'), 0, 12);
  store.set('mode', mode);
  hideNote();
  hideTip();
  if (mode === 'bible') closePanel(); else closeInsert(false);
  verseBar();
}

// Pushes a new address (so Back returns here) and shows it.
function go(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}

async function route() {
  if (undone) { undone = false; shownHash = location.hash; return; }
  const before = state.mode;
  await showRoute();
  shownHash = location.hash;
  if (state.mode !== before && left[state.mode]?.hash === shownHash) scrollTo(0, left[state.mode].y);
}

async function showRoute() {
  if (location.hash.startsWith('#/studii')) {
    setMode('studies');
    await showStudies(location.hash.slice('#/studii'.length));
    return;
  }
  const r = readHash();
  if (state.mode !== 'bible') { setMode('bible'); if (!r) { readPicked(state.b, state.c, state.picked); return; } }
  if (r?.page === 'info') await showInsert(r.b, r.c, r.i);
  else if (r?.page) showIntro(r.b, r.sheet);
  // Back from an open insert: the chapter is still there.
  else if (r && insertOpen(r.b, r.c) && reading(r.b, r.c) && String(r.picked) === String(state.picked)) closeInsert();
  else if (r) readPicked(r.b, r.c, r.picked);
}

function showIntro(b, sheet) {
  if (state.b !== b) Object.assign(state, { b, c: 1 });
  Object.assign(state, { openBook: b, picked: [], view: 'sumar', sheet });
  store.set('last', { b, c: state.c, v: 0 });
  render(true);
}

// The chapter with its insert i open. from: the picture on the page that is left (a card of the introduction).
async function showInsert(b, c, i, from = null) {
  c = Math.max(1, Math.min(book(b).chapters, c));
  const page = reading(b, c) ? null : () => {
    Object.assign(state, { b, c, openBook: b, picked: [], view: 'read' });
    store.set('last', { b, c, v: 0 });
    render(true);
  };
  await openInsert(b, c, i, { from, before: page });
}

// Verse numbers as a list and as text: 16, 18 -> [16, 17, 18]; [16, 17, 18, 20] -> "16-18, 20".
const span = (v, end = v) => v ? Array.from({ length: Math.min(Math.max(end - v, 0), 200) + 1 }, (_, i) => v + i) : [];
function ranges(list, separator = ', ') {
  const runs = [];
  for (const n of list) if (runs.at(-1)?.[1] === n - 1) runs.at(-1)[1] = n; else runs.push([n, n]);
  return runs.map(([from, to]) => from === to ? from : `${from}-${to}`).join(separator);
}

function writeHash() {
  const hash = `#/${state.b}/${state.c}${state.v ? '/' + ranges(state.picked, ',') : ''}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  shownHash = hash;
  store.set('last', { b: state.b, c: state.c, v: state.v });
}

function readHash() {
  let m = location.hash.match(/^#\/([1-3A-Z]{3})\/(\d+)(?:\/(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*))?$/);   // #/JHN/3/16-18,20
  if (m && bookIndex.has(m[1])) {
    const picked = (m[3] || '').split(',').flatMap(part => span(...part.split('-').map(Number)));
    return { b: m[1], c: +m[2], picked: [...new Set(picked)].sort((x, y) => x - y) };
  }
  m = location.hash.match(/^#\/([1-3A-Z]{3})\/sumar(?:\/([a-z-]+))?$/);   // the introduction of the book, at a sheet
  if (m && bookIndex.has(m[1])) return { b: m[1], c: 0, page: 'sumar', sheet: m[2] || '' };
  m = location.hash.match(/^#\/([1-3A-Z]{3})\/(\d+)\/info(?:\/(\d+))?$/);   // the chapter with an insert open
  if (m && bookIndex.has(m[1])) return { b: m[1], c: +m[2], page: 'info', i: Math.max(1, +m[3] || 1) - 1 };
  m = location.hash.match(/^#(\d+)\/(\d+)(?:\/(\d+))?$/); // links from the previous app: #43/3/16
  if (m && books[+m[1] - 1]) return { b: books[+m[1] - 1].id, c: +m[2], picked: span(+m[3]) };
  return null;
}

const read = (b, c, v = 0, end = v) => readPicked(b, c, span(v, end));
function readPicked(b, c, picked) {
  const target = book(b);
  if (!target) return;
  state.b = state.openBook = b;
  state.c = Math.max(1, Math.min(target.chapters, c));
  state.picked = picked;
  state.view = 'read';
  $('query').value = '';
  writeHash();
  render(true);
}

function move(delta) {
  const n = neighbour(delta);
  if (n) read(n.b.id, n.c);
}

// ---------- The marked verses ----------

function verseBar() {
  const on = state.mode === 'bible' && state.view === 'read' && state.v > 0;
  $('verseBar').hidden = !on;
  if (!on) return;
  $('verseRef').textContent = `${book(state.b).name} ${state.c}:${ranges(state.picked)}`;
  // One button for each translation shown, so that a passage is copied from the one it is quoted from.
  const list = shown(), many = list.length > 1;
  $('verseBar').classList.toggle('many', many);
  $('verseCopy').innerHTML = many
    ? icon('copy') + list.map(t => `<button type="button" data-copy-verses="${t.id}" title="Copiază în ${esc(t.meta.abbreviation)}" aria-label="Copiază în ${esc(t.meta.abbreviation)}"${passage(t) ? '' : ' disabled'}>${esc(t.meta.abbreviation)}</button>`).join('') +
      '<button type="button" data-copy-verses="" title="Copiază în toate traducerile afișate" aria-label="Copiază în toate traducerile afișate">Toate</button>'
    : `<button type="button" data-copy-verses="" title="Copiază versetele marcate">${icon('copy')}<span>Copiază</span></button>`;
  $('verseComment').hidden = !isAuthor() || !state.footnotes.comments;
}

// Marks a verse next to those already marked, or unmarks it. With `extend` (Shift + click) it marks the whole passage
// from the verse touched last to this one.
let touched = 0;
function markVerse(v, extend = false) {
  const has = state.picked.includes(v), from = state.picked.includes(touched) ? touched : state.v;
  const add = extend && from ? span(Math.min(from, v), Math.max(from, v)) : [v];
  touched = v;
  setPicked(has && !extend ? state.picked.filter(n => n !== v) : [...new Set([...state.picked, ...add])].sort((x, y) => x - y));
}
function setPicked(picked) {
  state.picked = picked;
  document.querySelectorAll('#columns .row').forEach(r => r.classList.toggle('selected', picked.includes(parseKey(r.dataset.k).v)));
  writeHash();
  verseBar();
}

// The marked verses in one translation, ready to be pasted into a text; '' where it has none of them. The verses and
// the reference follow the numbering of that edition, which may differ from the rows (NTR at 2 Corinteni 13).
function passage(t) {
  const own = state.picked.flatMap(v => { const canon = key(state.b, state.c, v), at = t.versesAt(canon); return at.length ? at : t.resolve(canon) || []; });
  const verses = [...new Set(own)].map(k => ({ ...parseKey(k), text: t.verse(k).trim() }));
  if (!verses.length) return '';
  const chapters = [...new Set(verses.map(x => x.c))].map(c => `${c}:${ranges(verses.filter(x => x.c === c).map(x => x.v))}`);
  return formatPassage(verses, `${book(state.b).name} ${chapters.join('; ')}`, t.meta.abbreviation);
}

// How a copied passage looks: "16 … 17 … […] 20 … (Ioan 3:16-17, 20, VDCC)", with "[…]" where verses were skipped.
// A single verse has no number before it: the reference already says it. verses: [{ c, v, text }], in order.
function formatPassage(verses, reference, abbr) {
  const follows = (x, before) => x.c !== before.c || x.v === before.v + 1;
  const text = verses.map((x, i) => (i && !follows(x, verses[i - 1]) ? '[…] ' : '') + (verses.length > 1 ? x.v + ' ' : '') + x.text).join(' ');
  return `${text} (${reference}, ${abbr})`;
}

// Text selected by dragging stays in the translation it began in: the cells of the others cannot be selected meanwhile.
function selectInColumn() {
  const only = id => document.querySelectorAll('#columns .cell').forEach(el => el.classList.toggle('aside', !!id && el.dataset.t !== id));
  document.addEventListener('pointerdown', e => only(e.target.closest?.('#columns .cell')?.dataset.t));
  document.addEventListener('pointerup', () => { if (getSelection().isCollapsed) only(null); });
  // A click on a number marks verses: a text selected before goes away, and Shift does not stretch it up to there.
  $('columns').addEventListener('mousedown', e => { if (e.button === 0 && e.target.closest('.vnum')) { e.preventDefault(); getSelection().removeAllRanges(); } });
}

// ---------- Panels and bars ----------

function showSearch() {
  $('topbar').classList.add('searching');   // only matters where the search is folded into a button
  $(state.mode === 'studies' ? 'studyQuery' : 'query').focus({ preventScroll: true });
}
function closeSearch() {
  $('searchPanel').hidden = true;
  $('topbar').classList.remove('searching');
}
function toggleView(open = $('viewPanel').hidden) {
  $('viewPanel').hidden = !open;
  $('viewButton').setAttribute('aria-expanded', String(open));
}
function closeOverlays() {
  closeSearch();
  toggleView(false);
}

// On a phone the two bars slide away while reading on and come back on the first scroll up, near the top and at
// the end of the page. Small movements (a resting finger, the bounce of iOS) change nothing.
function watchScroll() {
  let last = scrollY, turn = scrollY, down = false;
  addEventListener('scroll', () => {
    const y = Math.max(0, scrollY), end = document.documentElement.scrollHeight - innerHeight;
    if (y > last !== down) { down = y > last; turn = last; }
    last = y;
    const bars = document.body.classList;
    if (y < 80 || y > end - 40 || !$('viewPanel').hidden || $('topbar').classList.contains('searching')) bars.remove('bars-hidden');
    else if (Math.abs(y - turn) > 24) bars.toggle('bars-hidden', down);
  }, { passive: true });
}

// ---------- Search ----------

async function runSearch(approx = false) {
  closeSearch();
  $('query').blur();
  const query = $('query').value.trim();
  if (!query) { read(state.b, state.c); return; }
  const reference = parseReference(query);
  if (reference) {
    let { b, c, v, end } = reference;
    if (c < 1 || c > book(b).chapters) { toast(`${book(b).name} nu are capitolul ${c}.`); return; }
    const inId = $('searchIn').value;
    if (v && inId !== 'visible') {
      // A reference typed in one translation's own numbering.
      const canon = parseKey(data.get(inId).canonical(key(b, c, v)));
      ({ b, c, v } = canon);
      end = Math.max(v, end);
    }
    $('query').value = '';
    read(b, c, v, end);
    return;
  }
  const inId = $('searchIn').value;
  const translations = inId === 'visible' ? shown() : [data.get(inId)];
  const started = performance.now();
  const whole = $('whole').checked;
  const { keys, terms } = search(translations, { query, mode: $('mode').value, whole, scope: $('scope').value, currentBook: state.b });
  state.results = { keys, terms, whole, query, page: 0, ms: Math.round(performance.now() - started) };
  if (!keys.length || approx) {
    // Nothing exact (or asked for): the closest verses.
    const near = approximate(translations, { query, scope: $('scope').value, currentBook: state.b });
    state.results = { keys: near.hits.map(h => h.key), terms: near.terms, whole: true, query, page: 0, exact: keys.length,
      approx: new Map(near.hits.map(h => [h.key, h.score])), ms: Math.round(performance.now() - started) };
  }
  state.view = 'search';
  render();
  toTop();
}

function fillSearchIn() {
  const previous = $('searchIn').value;
  const list = shown();
  $('searchIn').innerHTML = (list.length > 1 ? '<option value="visible">Toate traducerile afișate</option>' : '') +
    list.map(t => `<option value="${t.id}">Doar ${esc(t.meta.abbreviation)}</option>`).join('');
  if ([...$('searchIn').options].some(o => o.value === previous)) $('searchIn').value = previous;
}

// ---------- Copy ----------

function chapterText(ids) {
  const b = book(state.b);
  const parts = ids.map(id => {
    const t = data.get(id);
    const lines = t.ownVersesInChapter(state.b, state.c).map(v => `${v}. ${t.verse(key(state.b, state.c, v))}`);
    return t.meta.abbreviation + '\n' + lines.join('\n');
  });
  return `${b.name} ${state.c}\n\n` + parts.join('\n\n');
}

// ---------- Translations ----------

function translationList() {
  const order = [...state.visible, ...data.available.map(t => t.id).filter(id => !state.visible.includes(id))];
  $('translationList').innerHTML = order.map(id => {
    const t = data.available.find(x => x.id === id), on = state.visible.includes(id), i = state.visible.indexOf(id);
    return `<li style="--accent:${esc(t.color || '')}"><label><input type="checkbox" data-toggle="${id}"${on ? ' checked' : ''}${on && state.visible.length === 1 ? ' disabled' : ''}>` +
      `<span><strong>${esc(t.abbreviation)}</strong><small>${esc(t.name)}</small></span></label>` +
      (on ? `<span class="order"><button type="button" class="icon" data-up="${id}" aria-label="Mută ${esc(t.abbreviation)} spre stânga"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="icon" data-down="${id}" aria-label="Mută ${esc(t.abbreviation)} spre dreapta"${i === state.visible.length - 1 ? ' disabled' : ''}>↓</button></span>` : '') +
      '</li>';
  }).join('');
  document.querySelectorAll('[data-count]').forEach(el => { el.textContent = state.visible.length; });
}

async function setVisible(ids, rerender = true) {
  const list = ids.filter(id => data.available.some(t => t.id === id));
  state.visible = list.length ? list : [data.available[0].id];
  store.set('visible', state.visible);
  setStatus('Se încarcă…');
  await Promise.all(state.visible.map(data.load));
  warmFuzzy(shown());   // the index for approximate search, built while the page is idle
  translationList();
  fillSearchIn();
  if (!rerender) return;
  if (state.view === 'search' && state.results) await runSearch(); else render(false);
}

function sources() {
  $('sources').innerHTML = data.available.map(t =>
    `<h4>${esc(t.abbreviation)} — ${esc(t.name)}</h4><p>${esc(t.source || '')}</p>${t.notes ? `<p>${esc(t.notes)}</p>` : ''}<p class="hint">${esc(t.copyright || '')}</p>`).join('');
}

// ---------- Events ----------

// Switches read by the styles: printed references, and the long press of the comments.
function showKinds() {
  $('columns').classList.toggle('no-refs', !state.footnotes.refs);
  $('columns').classList.toggle('no-comments', !state.footnotes.comments);
}

function wire() {
  $('searchForm').addEventListener('submit', e => { e.preventDefault(); runSearch(); });
  $('bookFilter').addEventListener('input', bookList);
  const tabs = document.querySelectorAll('#bibleView [data-tab]');
  tabs.forEach(b => b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    tabs.forEach(x => x.classList.toggle('active', x === b));
    bookList();
  }));
  $('booklist').addEventListener('click', e => {
    const c = e.target.closest('[data-chapter]'), b = e.target.closest('[data-book]')?.dataset.book;
    if (c) read(c.dataset.of, +c.dataset.chapter);
    else if (b && book(b).chapters === 1) read(b, 1);
    else if (b) { state.openBook = state.openBook === b ? null : b; bookList(); }
  });
  $('chapterButton').addEventListener('click', openPicker);
  $('chapterEnd').addEventListener('click', e => { const b = e.target.closest('[data-move]'); if (b) move(+b.dataset.move); });
  $('pickerBack').addEventListener('click', pickerBooks);
  $('pickerBody').addEventListener('click', e => {
    const b = e.target.closest('[data-pick-book]');
    if (b) { if (book(b.dataset.pickBook).chapters === 1) { $('pickerDialog').close(); read(b.dataset.pickBook, 1); } else pickerChapters(b.dataset.pickBook); return; }
    const c = e.target.closest('[data-pick-chapter]');
    if (c) { $('pickerDialog').close(); read(c.dataset.bookId, +c.dataset.pickChapter); }
  });
  $('prev').addEventListener('click', () => move(-1));
  $('next').addEventListener('click', () => move(1));
  $('back').addEventListener('click', () => { if (state.view !== 'search') { read(state.b, state.c); return; } state.view = 'read'; $('query').value = ''; render(true); });
  $('home').addEventListener('click', e => { e.preventDefault(); $('query').value = ''; if (state.mode === 'bible') read(state.b, state.c); else go(`#/${state.b}/${state.c}`); });
  $('share').addEventListener('click', () => copyText(location.href));
  $('copyAll').addEventListener('click', () => copyText(chapterText(state.visible)));
  $('columns').addEventListener('click', e => {
    if (e.target.closest('.ref-link, .fn')) return;
    if (e.target.closest('[data-approx]')) { runSearch(true); return; }
    if (e.target.closest('[data-exact]')) { runSearch(); return; }
    const copy = e.target.closest('[data-copy]');
    if (copy) { copyText(chapterText([copy.dataset.copy])); return; }
    const open = e.target.closest('[data-open]');
    if (open) { const { b, c, v } = parseKey(open.dataset.open); read(b, c, v); return; }
    const num = e.target.closest('.vnum');
    if (num && state.view === 'read') {
      markVerse(parseKey(num.closest('.row').dataset.k).v, e.shiftKey);
    }
  });
  $('pagination').addEventListener('click', e => {
    const b = e.target.closest('[data-page]');
    if (!b) return;
    state.results.page += +b.dataset.page;
    render();
    toTop();
  });
  $('fontDown').addEventListener('click', () => setFont(state.font - 1));
  $('fontUp').addEventListener('click', () => setFont(state.font + 1));
  $('fontSize').addEventListener('input', () => setFont($('fontSize').value));
  $('fontReset').addEventListener('click', () => setFont(FONT_DEFAULT));
  document.querySelectorAll('[data-theme-set]').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
  document.querySelectorAll('[data-layout-set]').forEach(b => b.addEventListener('click', () => { state.layout = b.dataset.layoutSet; store.set('layout', state.layout); applyLayout(); }));
  document.querySelectorAll('[data-dialog]').forEach(b => b.addEventListener('click', () => { closeOverlays(); translationList(); $(b.dataset.dialog).showModal(); }));
  $('viewButton').addEventListener('click', () => { closeSearch(); toggleView(); });
  $('viewClose').addEventListener('click', () => { toggleView(false); $('viewButton').focus(); });
  $('searchOpen').addEventListener('click', () => { toggleView(false); showSearch(); });
  document.querySelectorAll('.search-close').forEach(b => b.addEventListener('click', closeSearch));
  $('searchForm').addEventListener('focusin', e => { if (!e.target.closest('.search-close')) { toggleView(false); $('searchPanel').hidden = false; } });
  // Changing an option while the results are shown searches again.
  for (const id of ['searchIn', 'scope', 'mode', 'whole']) $(id).addEventListener('change', () => { if (state.view === 'search' && $('query').value.trim()) runSearch(); });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.search, #searchOpen')) closeSearch();
    if (!e.target.closest('#viewPanel, #viewButton')) toggleView(false);
  });
  $('verseCopy').addEventListener('click', e => {
    const id = e.target.closest('[data-copy-verses]')?.dataset.copyVerses;
    if (id !== undefined) copyText((id ? [data.get(id)] : shown()).map(passage).filter(Boolean).join('\n\n'));
  });
  selectInColumn();
  $('verseLink').addEventListener('click', () => copyText(location.href));
  $('verseComment').addEventListener('click', () => openComments(key(state.b, state.c, state.v)));
  $('verseClear').addEventListener('click', () => setPicked([]));
  watchScroll();
  $('translationList').addEventListener('change', e => {
    const id = e.target.dataset.toggle;
    if (!id) return;
    setVisible(e.target.checked ? [...state.visible, id] : state.visible.filter(x => x !== id));
  });
  $('translationList').addEventListener('click', e => {
    const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]');
    const id = (up || down)?.dataset[up ? 'up' : 'down'];
    if (!id) return;
    const list = [...state.visible], i = list.indexOf(id), j = i + (up ? -1 : 1);
    [list[i], list[j]] = [list[j], list[i]];
    setVisible(list).then(() => $('translationList').querySelector(`[data-${up ? 'up' : 'down'}="${id}"]:not(:disabled)`)?.focus());
  });
  for (const [id, kind] of [['fnRefs', 'refs'], ['fnStudies', 'studies'], ['fnComments', 'comments'], ['fnNotes', 'notes']]) {
    $(id).checked = state.footnotes[kind];
    $(id).addEventListener('change', () => {
      state.footnotes[kind] = $(id).checked;
      store.set('footnotes', state.footnotes);
      showKinds();
      verseBar();
      hideNote();
      markRows($('columns'), state.footnotes);
    });
  }
  showKinds();
  document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { d.close(); return; }
    if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); }
  }));
  window.addEventListener('hashchange', route);
  // From the Bible, "Studii" returns to where you were; pressed again there, it goes to the first page of the section.
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.mode === 'bible') go(`#/${state.b}/${state.c}`);
    else if (state.mode === 'studies') { go('#/studii'); scrollTo(0, 0); }
    else go(store.get('studiesHash', '#/studii'));
  }));
  document.addEventListener('keydown', e => {
    const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.querySelector('dialog[open]');
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      const inSearch = document.activeElement?.closest?.('.search'), inView = !$('viewPanel').hidden;
      closeOverlays();
      if (inSearch) document.activeElement.blur();
      else if (inView) $('viewButton').focus();
    }
    if (typing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === '/') { e.preventDefault(); showSearch(); }
    else if (state.mode !== 'bible') return;
    else if (state.view === 'read' && e.key === 'ArrowLeft') move(-1);
    else if (state.view === 'read' && e.key === 'ArrowRight') move(1);
  });
  setupTips(cardTip);
  setupStudies({ go, decorate: linkStudy });
  setGo(go);
  setupPanel();
  setupLock();
  onAuthorChange(verseBar);
  setupEditor();
  setupSummary();
  setupPublish();
  setupFootnotes($('columns'));
  setTranslations(() => shown().map(t => t.meta));
  setupCommentView();
  setupStudyNotes();
  setupIntroduction($('columns'));
  setupInserts({
    here: () => [state.b, state.c],
    rowOf: v => $(`v-${state.b}-${state.c}-${v}`),
    relayout: applyLayout,
    // Opening an insert is a step (Back closes it); turning to the next one, or closing, is not.
    address(i, stay = i === null) {
      if (i === null) {
        if (history.state?.insert) { undone = true; history.back(); } else writeHash();
        return;
      }
      shownHash = `#/${state.b}/${state.c}/info/${i + 1}`;
      if (stay) { history.replaceState(history.state, '', shownHash); return; }
      // Going back from here only closes the panel, which keeps the place in the text itself.
      history.scrollRestoration = 'manual';
      history.pushState({ insert: true }, '', shownHash);
      history.scrollRestoration = 'auto';
    },
    go(b, c, i, card) { shownHash = `#/${b}/${c}/info/${i + 1}`; history.pushState(null, '', shownHash); showInsert(b, c, i, card); }
  });
  setupImport();
  $('addStudy').addEventListener('click', () => openImport({ b: state.b, c: state.c }));
  setupComments($('columns'), {
    // The verse as shown in the first displayed translation that has it.
    verse: canon => {
      const { b, c, v } = parseKey(canon);
      for (const t of shown()) {
        const own = t.resolve(canon), text = own && t.verse(own);
        if (text) return { title: `${book(b).name} ${c}:${v}`, text, abbr: t.meta.abbreviation };
      }
      return null;
    },
    translations: () => shown().map(t => t.meta),
    onChange: () => markRows($('columns'), state.footnotes),
    enabled: () => state.footnotes.comments
  });
  setupNotes([$('columns'), $('insertBody'), $('studyDoc'), $('studyLead'), $('studyVisual'), $('studyBookVisual'), $('vizPanel')], {
    visible: shown,
    over: [$('commentDialog')],
    onOpen: canon => { const { b, c, v } = parseKey(canon); if (state.mode === 'bible') read(b, c, v); else go(`#/${b}/${c}/${v}`); }
  });
}

// ---------- Offline ----------

function offlineSetup() {
  const embedded = !!document.getElementById('embedded-data');
  const status = text => { $('status').hidden = false; $('statusText').textContent = text; };
  if (embedded) { status('Fișier offline'); return; }
  $('offlineFile').hidden = false;
  // Local previews skip the service worker (stale caches while editing) unless ?sw is added.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !new URLSearchParams(location.search).has('sw');
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !local)
    navigator.serviceWorker.register('sw.js').then(reg => {
      // The browser looks for a new sw.js only on a full page load; an app left open (or resumed on a phone) asks again.
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      return navigator.serviceWorker.ready;
    }).then(() => status('Disponibil offline')).catch(() => {});
  // The page came from the previous version's cache; a new service worker takes over once a new build is
  // published. Reload into it, unless something is being written in a dialog: then offer the reload.
  const updating = !!navigator.serviceWorker?.controller;
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (!updating) return;
    if (!document.querySelector('dialog[open]')) { location.reload(); return; }
    $('buildInfo').innerHTML = 'Versiune nouă publicată. <button type="button" class="small" data-reload>Reîncarcă</button>';
  });
  $('buildInfo').addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload(); });
}

// ---------- Start ----------

const SEARCH_FIELDS = ['searchIn', 'scope', 'mode'];
// What the address does not say about the page: the searches.
function searches() {
  const r = state.mode === 'bible' && state.view === 'search' && state.results;
  return { studies: studySearch(), ...r && { search: { query: r.query, approx: !!r.approx, page: r.page, whole: $('whole').checked, fields: SEARCH_FIELDS.map(id => $(id).value) } } };
}
async function searchAgain({ query, approx, page, whole, fields }) {
  SEARCH_FIELDS.forEach((id, i) => { if ([...$(id).options].some(o => o.value === fields[i])) $(id).value = fields[i]; });
  $('whole').checked = whole;
  $('query').value = query;
  await runSearch(approx);
  if (page && state.results?.keys.length > page * PAGE) { state.results.page = page; render(); }
}

async function start() {
  setTheme(state.theme);
  setFont(state.font);
  try {
    await data.init();
    sources();
    wire();
    const place = leftPlace();   // where this page was before a reload
    if (place && !location.hash) history.replaceState(null, '', place.hash);
    if (place?.studies) setStudySearch(place.studies);
    const initial = readHash() || store.get('last', null);
    if (initial && bookIndex.has(initial.b)) Object.assign(state, { b: initial.b, c: initial.c || 1, picked: initial.picked || span(initial.v) });
    const saved = store.get('visible', null);
    await Promise.all([
      setVisible(Array.isArray(saved) && saved.length ? saved : data.available.map(t => t.id), false),
      catalog.load().catch(error => console.warn('Studiile nu au putut fi încărcate', error))
    ]);
    if (!location.hash && store.get('mode', 'bible') === 'studies') history.replaceState(null, '', store.get('studiesHash', '#/studii'));
    if (location.hash.startsWith('#/studii') || initial?.page) { renderRead(false); await route(); }
    else readPicked(state.b, state.c, state.picked);
    if (place?.search) await searchAgain(place.search);
    watchPlace(searches);
    returnTo(place);
    $('footInfo').textContent = `${books.length} cărți · ${data.available.length} traduceri disponibile · căutarea rămâne pe dispozitivul tău`;
    offlineSetup();
    window.scriptura = { state, data, read, runSearch, go };
  } catch (error) {
    console.error(error);
    $('columns').innerHTML = '<div class="empty"><strong>Textele nu au putut fi încărcate</strong>Verifică conexiunea sau deschide aplicația într-un browser actualizat (Chrome, Edge, Firefox, Safari).</div>';
    setStatus('Eroare la încărcare');
  }
}

start();
