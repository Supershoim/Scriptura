// The introduction of a book (#/DAN/sumar), from the study Bible, as sheets: one thing on the page at a time. The sheets
// come from the parts the build makes of the printed text (tools/intro-parts.mjs); a book without an outline or a
// timeline has no such sheet. The sheet is kept in the address (#/DAN/sumar/schita).
import { $, esc, icon, animate, slideIn, transition } from './util.js';
import { books, bookIndex, get, available } from './data.js';
import { bookExtras, figureHtml, sourceHtml } from './studynotes.js';
import { insertCards } from './inserts.js';
import { linkBook } from './refs.js';
import { toneOf } from './studies.js';

let shown = null;   // { b, c, sheets, i, onSheet }

const verseLink = (b, x) => `#/${b}/${x.from[0]}/${x.from[1]}${x.to[0] === x.from[0] && x.to[1] > x.from[1] ? '-' + x.to[1] : ''}`;
const line = (b, x, inner) => x.from
  ? `<a class="ol-line" href="${verseLink(b, x)}" data-from="${x.from}" data-to="${x.to}">${inner}</a>`
  : `<span class="ol-line">${inner}</span>`;

// ---------- The sheets ----------

function brief({ b, intro, meta }) {
  const f = intro.facts, n = books[bookIndex.get(b)].chapters, first = intro.parts.sections.find(s => !s.t);
  const fact = (what, value) => `<div data-rise><dt>${esc(what)}</dt><dd${value.length > 22 ? ' class="long"' : ''}>${esc(value)}</dd></div>`;
  return (f ? `<dl class="sh-facts">${fact('Autorul', f.author)}${fact(f.what, f.date)}${fact(n === 1 ? 'Capitol' : 'Capitole', String(n))}</dl>` : '') +
    `<div class="sh-text" data-rise>${(intro.figures || []).slice(0, 1).map(x => figureHtml(meta, x)).join('')}${first?.html || ''}</div>`;
}

function about({ intro, meta }) {
  const list = intro.parts.sections.filter(s => s.t), more = (intro.figures || []).slice(1);
  return `<div class="sh-text">${list.map((s, i) => `<section data-rise><h3>${esc(s.t)}</h3>${i === list.length - 1 ? more.map(x => figureHtml(meta, x)).join('') : ''}${s.html}</section>`).join('')}</div>`;
}

// The book drawn to scale: its parts over its chapters (over the verses, in a book of one chapter).
function scale(b, outline) {
  const n = books[bookIndex.get(b)].chapters, t = get(available[0].id), length = c => t?.ownVersesInChapter(b, c).length || 1;
  const units = n > 1 ? n : length(1), at = ([c, v], end) => (n > 1 ? c - 1 + (v - (end ? 0 : 1)) / length(c) : v - (end ? 0 : 1)) / units * 100;
  const parts = outline.filter(o => o.from), step = units > 60 ? 10 : units > 24 ? 5 : 1;
  if (!parts.length) return '';
  const ticks = Array.from({ length: units }, (_, i) => i + 1).filter(i => i === 1 || i % step === 0);
  return `<div class="ol-map" aria-hidden="true" data-units="${units}"><div class="ol-parts">${parts.map(o =>
    `<i data-from="${o.from}" data-to="${o.to}" style="left:${at(o.from).toFixed(2)}%;width:${Math.max(.6, at(o.to, true) - at(o.from)).toFixed(2)}%"><b>${esc(o.n || '')}</b></i>`).join('')}<em></em></div>` +
    `<div class="ol-ticks">${ticks.map(i => `<span style="left:${((i - .5) / units * 100).toFixed(2)}%">${i}</span>`).join('')}</div></div>`;
}

function outline({ b, intro }) {
  const { outline: list, notes } = intro.parts;
  const ref = x => x.r ? `<b>${esc(x.r)}</b>` : '';
  const subs = o => (o.sub || []).map(s => `<li data-rise>${line(b, s, `<span>${esc(s.t)}</span>${ref(s)}`)}${s.sub ? `<ol>${subs(s)}</ol>` : ''}</li>`).join('');
  return scale(b, list) + `<div class="ol">${list.map(o => o.head ? `<h3 class="ol-head">${esc(o.t)}</h3>`
    : `<section><h3 data-rise>${line(b, o, `<span>${esc(o.t)}</span>${ref(o)}`)}</h3>${o.sub?.length ? `<ol>${subs(o)}</ol>` : ''}</section>`).join('')}</div>` +
    notes.map(n => `<p class="sn-about">${esc(n)}</p>`).join('');
}

function timeline({ intro }) {
  const { dates } = intro.parts;
  return `<ol class="tl-list">${dates.map(d => `<li${d.approx ? ' class="approx"' : ''}><b>${esc(d.w.replace(/^c\. /, 'cca '))}</b><span>${esc(d.t)}</span></li>`).join('')}</ol>` +
    (dates.some(d => d.approx) ? '<p class="sn-about">Cerc gol: dată aproximativă.</p>' : '');
}

function sheetsOf(x) {
  const { intro, chapters } = x, parts = intro.parts, count = Object.values(chapters || {}).flat().length;
  return [
    { id: 'pe-scurt', t: 'Pe scurt', html: () => brief(x) },
    parts.sections.some(s => s.t) && { id: 'despre', t: 'Despre carte', html: () => about(x) },
    parts.outline.length && { id: 'schita', t: 'Schița', html: () => outline(x) },
    parts.dates.length && { id: 'cronologia', t: 'Cronologia', html: () => timeline(x) },
    count && { id: 'articole', t: 'Articole și hărți', html: () => insertCards(x.b, x) }
  ].filter(Boolean);
}

// ---------- The page ----------

function drawSheet() {
  const { b, sheets, i, source } = shown, pane = $('sheetPane');
  pane.setAttribute('aria-labelledby', 'sheet-' + sheets[i].id);
  pane.innerHTML = `<h2>${esc(sheets[i].t)}</h2>${sheets[i].html()}${source}`;
  linkBook(pane, b);
  $('sheetTabs').querySelectorAll('[role="tab"]').forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
  placePill();
}

// The white tab under the name of the open sheet; it travels to the next one (styles.css).
function placePill() {
  const tab = $('sheetTabs')?.querySelector('[aria-selected="true"]'), pill = $('sheetTabs')?.querySelector('.sh-pill');
  if (tab) Object.assign(pill.style, { translate: `${tab.offsetLeft}px ${tab.offsetTop}px`, width: tab.offsetWidth + 'px', height: tab.offsetHeight + 'px' });
}

// What a sheet holds comes in after it: line by line, the parts of the book growing from their beginning, the
// timeline drawn from its first date to the last.
function enter() {
  const pane = $('sheetPane');
  [...pane.querySelectorAll('[data-rise]')].slice(0, 16).forEach((el, k) => slideIn(el, 0, 14, { delay: 70 + k * 32, duration: 460 }));
  pane.querySelectorAll('.ol-parts i').forEach((el, k) => animate(el, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { delay: 90 + k * 70, duration: 620 }));
  const dates = [...pane.querySelectorAll('.tl-list li')];
  dates.forEach((el, k) => slideIn(el, 0, 12, { delay: 90 + k * 60, duration: 420 }));
  if (dates.length) animate(pane.querySelector('.tl-list'), [{ '--drawn': 0 }, { '--drawn': 1 }], { duration: 300 + dates.length * 70, easing: 'ease-out' });
}

function openSheet(i) {
  if (!shown || i === shown.i || !shown.sheets[i]) return;
  const forward = i > shown.i;
  shown.i = i;
  shown.onSheet(shown.sheets[i].id);
  transition(forward ? 'sheet-next' : 'sheet-back', () => {
    drawSheet();
    // A long sheet left half way: the next one is read from its beginning.
    const top = $('sheetPane').getBoundingClientRect().top - parseFloat(getComputedStyle($('sheetPane')).scrollMarginTop);
    if (top < 0) scrollBy(0, top);
    const tabs = $('sheetTabs'), tab = tabs.querySelector('[aria-selected="true"]');
    tabs.scrollTo({ left: tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
    enter();
  });
}

// Draws the introduction of b in host. c: the chapter to go back to; sheet: the id in the address; onSheet(id) keeps it there.
export async function showIntroduction(host, { b, c, sheet, onSheet, still }) {
  const list = await bookExtras(b), x = list.find(e => e.intro);
  if (!still()) return false;
  if (!x) { shown = null; host.innerHTML = '<div class="empty"><strong>Nimic aici</strong>Cartea nu are încă o introducere importată.</div>'; return true; }
  const name = books[bookIndex.get(b)].name, longest = Math.max(...name.split(' ').map(w => w.length));
  // Without a translation there are no parts: the printed text as it is, on one sheet.
  const sheets = x.intro.parts ? sheetsOf({ ...x, b }) : [{ id: 'pe-scurt', t: 'Introducere', html: () => `<div class="sh-text" lang="en">${(x.intro.figures || []).map(f => figureHtml(x.meta, f)).join('')}${x.intro.html}</div>` }];
  shown = { b, sheets, i: Math.max(0, sheets.findIndex(s => s.id === sheet)), onSheet, source: sourceHtml(x) };
  host.innerHTML = `<div class="sheets tone-${toneOf(books[bookIndex.get(b)])}">
    <div class="sh-rail"><div class="sh-rail-in">
      <div class="sh-head"><a class="sh-back" href="#/${b}/${c}">${icon('back')}${esc(name)} ${c}</a><p class="sh-name" data-size="${longest > 10 ? 3 : longest > 7 ? 2 : 1}" aria-hidden="true">${esc(name)}</p></div>
      <div class="sh-tabs" id="sheetTabs" role="tablist" aria-label="Fișele introducerii"><span class="sh-pill"></span>${sheets.map((s, i) =>
        `<button type="button" role="tab" id="sheet-${s.id}" data-sheet="${i}" aria-controls="sheetPane">${esc(s.t)}</button>`).join('')}</div>
    </div></div>
    <div class="sh-pane" id="sheetPane" role="tabpanel"></div></div>`;
  $('sheetTabs').classList.add('still');   // the first placing of the white tab is not a journey
  drawSheet();
  requestAnimationFrame(() => $('sheetTabs')?.classList.remove('still'));
  slideIn(host.querySelector('.sh-rail'), -26, 0, { duration: 480 });
  slideIn($('sheetPane'), 0, 20, { duration: 480 });
  enter();
  return true;
}

export function setupIntroduction(host) {
  host.addEventListener('click', e => { const tab = e.target.closest('[data-sheet]'); if (tab) openSheet(+tab.dataset.sheet); });
  host.addEventListener('keydown', e => {
    if (!e.target.closest('#sheetTabs')) return;
    const n = shown.sheets.length, to = { ArrowDown: shown.i + 1, ArrowRight: shown.i + 1, ArrowUp: shown.i - 1, ArrowLeft: shown.i - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    openSheet((to + n) % n);
    $('sheet-' + shown.sheets[shown.i].id).focus({ preventScroll: true });
  });
  // The line under the pointer (or in focus) shows its place in the book.
  const place = e => {
    const x = e.target.closest?.('.ol-line[data-from], .ol-parts i'), map = host.querySelector('.ol-map');
    if (!map) return;
    const em = map.querySelector('em');
    map.classList.toggle('on', !!x);
    if (!x) return;
    const at = (s, end) => { const [c, v] = s.split(',').map(Number), one = books[bookIndex.get(shown.b)].chapters === 1, t = get(available[0].id); return one ? v - (end ? 0 : 1) : c - 1 + (v - (end ? 0 : 1)) / (t?.ownVersesInChapter(shown.b, c).length || 1); };
    const from = at(x.dataset.from), to = at(x.dataset.to, true), units = +map.dataset.units;
    Object.assign(em.style, { left: from / units * 100 + '%', width: Math.max(.6, (to - from) / units * 100) + '%' });
  };
  for (const type of ['pointerover', 'focusin']) host.addEventListener(type, place);
  // On a touch screen a stroke to the side turns to the next sheet (from the very edge it belongs to the phone: "back").
  let start = null;
  host.addEventListener('touchstart', e => { const t = e.touches[0]; start = e.touches.length === 1 && e.target.closest('.sh-pane') && t.clientX > 28 && t.clientX < innerWidth - 28 ? t : null; }, { passive: true });
  host.addEventListener('touchend', e => {
    if (!start) return;
    const x = e.changedTouches[0].clientX - start.clientX, y = e.changedTouches[0].clientY - start.clientY;
    if (Math.abs(x) > 64 && Math.abs(x) > Math.abs(y) * 2) openSheet(shown.i + (x < 0 ? 1 : -1));
    start = null;
  });
  new ResizeObserver(placePill).observe(host);
}
