// The "Studii" section: the whole Bible by coverage, books (their visual first, then the list of studies),
// search, and the study reader (its visual first, then the text parts).
// Routes: #/studii, #/studii/ROM (one book), #/studii/ROM/2 (a study: its visual, or its text when it has none),
// #/studii/ROM/2/vizual, #/studii/ROM/2/sumar (the summary page), #/studii/ROM/2/1 (first text part), #/studii/ROM/2/2 …
import { $, esc, norm, icon, store, animate, slideIn } from './util.js';
import { books, parseKey } from './data.js';
import * as catalog from './catalog.js';
import { studies, study, chapters, bookOf, visualOf, bookVisual } from './catalog.js';
import { hideTip } from './tips.js';
import { showVisual, visualClick } from './visual.js';
import { closePanel, zoomFigures } from './vizcore.js';
import { toolbar } from './editor.js';

const PAGE = 30;
const state = { book: null, theme: null, query: '', shown: PAGE, all: false, picked: false, current: null, part: 0, seq: 0 };
let options = { decorate: () => {}, go: hash => { location.hash = hash; } };

const EMOJI = /[\u{1F000}-\u{1FAFF}☀-➿️⃣]/gu;
const plural = (n, one, many) => `${n.toLocaleString('ro-RO')} ${n === 1 ? one : many}`;
const kwords = n => `${String(Math.round(n / 100) / 10).replace('.', ',')}k cuvinte`;
const when = date => /^\d{4}-\d\d-\d\d$/.test(date) ? new Date(date + 'T12:00').toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' }) : date;
const chapterLabel = s => s.c === 0 ? 'ansamblu' : s.covers ? s.covers.join(s.covers.length === 2 && s.covers[1] - s.covers[0] > 1 ? ', ' : '–') : String(s.c);
// "Ioan 21:15-17: restaurarea lui Petru" -> "Restaurarea lui Petru" (the card already shows the reference).
const shortTitle = s => {
  const t = s.c === 0 ? s.title : s.title.replace(/^.*?:\s+/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const VISUAL = 'visual', SUMMARY = 'sumar';   // state.part when the "Vizual" or the "Sumar" tab is open
// Without a part: the study's first view (its visual when it has one).
export const studyHash = (s, part) => `#/studii/${s.b}/${s.c}${part === VISUAL ? '/vizual' : part === SUMMARY ? '/sumar' : typeof part === 'number' ? '/' + (part + 1) : ''}`;

// ---------- Filters ----------

function selects() {
  const count = new Map();
  for (const s of studies) count.set(s.b, (count.get(s.b) || 0) + 1);
  $('studyBook').innerHTML = '<option value="">Toate cărțile</option>' + books.filter(b => count.has(b.id))
    .map(b => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)} (${count.get(b.id)})</option>`).join('');
  const themes = new Map();
  for (const s of studies) if (!state.book || s.b === state.book) for (const t of s.themes) themes.set(t, (themes.get(t) || 0) + 1);
  if (state.theme && !themes.has(state.theme)) state.theme = null;
  $('studyTheme').innerHTML = '<option value="">Toate temele</option>' + [...themes].sort((a, b) => a[0].localeCompare(b[0], 'ro'))
    .map(([t, n]) => `<option value="${esc(t)}"${t === state.theme ? ' selected' : ''}>${esc(t)} (${n})</option>`).join('');
  $('studyReset').hidden = !state.theme && !state.query;
}

// ---------- Catalog ----------

const studied = b => catalog.studiedChapters(b.id).size;
const coverage = b => `${studied(b)} din ${b.chapters} capitole au studiu`;

// The shelf: every book of the Bible is a spine, as wide and as tall as it has chapters, filled by how many have a study.
const GROUPS = [['Pentateuhul', 'GEN', 'DEU', 'law'], ['Cărțile istorice', 'JOS', 'EST', 'history'], ['Cărțile poetice', 'JOB', 'SNG', 'poetry'],
  ['Profeții mari', 'ISA', 'DAN', 'major'], ['Profeții mici', 'HOS', 'MAL', 'minor'], ['Evangheliile', 'MAT', 'JHN', 'history'], ['Faptele Apostolilor', 'ACT', 'ACT', 'minor'],
  ['Epistolele lui Pavel', 'ROM', 'PHM', 'major'], ['Epistolele generale', 'HEB', 'JUD', 'poetry'], ['Apocalipsa', 'REV', 'REV', 'law']];
const SHELVES = [[0, 1, 2], [3, 4], [5, 6, 7, 8, 9]];
const booksOf = ([, from, to]) => books.slice(books.findIndex(b => b.id === from), books.findIndex(b => b.id === to) + 1);
export const toneOf = b => GROUPS.find(g => booksOf(g).includes(b))[3];

function buildShelf() {
  let n = 0;
  const spine = b => {
    const label = esc(b.name.length > 13 || (b.chapters < 4 && b.name.length > 9) ? b.abbr : b.name);
    return `<button type="button" class="spine" data-study-book="${b.id}" aria-label="${esc(b.name)}: ${coverage(b)}" data-tip-t="${esc(b.name)}" data-tip="${coverage(b)}${bookVisual(b.id) ? '\nAre vizualizarea cărții' : ''}"` +
      ` style="--w:${(9 + b.chapters ** .8).toFixed(1)};--h:${Math.round(84 + 42 * Math.sqrt(Math.min(1, b.chapters / 60)))}px;--fill:${(studied(b) / b.chapters * 100).toFixed(1)}%;--n:${n++}">` +
      `<span class="spine-fill" aria-hidden="true"><span class="spine-t">${label}</span></span><span class="spine-t" aria-hidden="true">${label}</span></button>`;
  };
  $('studyShelf').innerHTML = SHELVES.map(row => '<div class="shelf">' + row.map(i => {
    const list = booksOf(GROUPS[i]);
    return `<div class="shelf-group tone-${GROUPS[i][3]}" role="group" aria-label="${esc(GROUPS[i][0])}" style="--w:${list.reduce((w, b) => w + 9 + b.chapters ** .8, 0).toFixed(1)}">` +
      `<div class="spines">${list.map(spine).join('')}</div><div class="shelf-label">${list.length > 1 ? esc(GROUPS[i][0]) : ''}</div></div>`;
  }).join('') + '</div>').join('');
  $('studyShelf').classList.add('rise');   // the books go up on the shelf once, the first time it is shown
  setTimeout(() => $('studyShelf').classList.remove('rise'), 2200);
}

// The open book under the shelf: the chosen one, or, with none chosen, the coverage of the Bible and the newest studies.
const FIRST = 6;
const itemHtml = (s, ref) => `<li><button type="button" class="sitem" data-open="${s.id}" data-tipcard="outline:${s.id}"><span class="si-ref">${ref}</span>` +
  `<span class="si-body"><strong>${esc(shortTitle(s))}</strong><span class="si-sum">${esc(s.summary)}</span></span></button></li>`;

function homePages() {
  const done = new Set(studies.flatMap(s => chapters(s).map(c => s.b + c))).size;
  const recent = [...studies].sort((x, y) => y.date.localeCompare(x.date) || y.n - x.n).slice(0, FIRST);
  return [`<h2 class="cover"><strong>${done.toLocaleString('ro-RO')}</strong> din cele ${catalog.totalChapters().toLocaleString("ro-RO")} de capitole au studiu</h2><ul class="cover-groups">` + GROUPS.map(g => {
    const list = booksOf(g), have = list.reduce((n, b) => n + studied(b), 0), all = list.reduce((n, b) => n + b.chapters, 0);
    return `<li class="tone-${g[3]}"><span>${esc(g[0])}</span><span class="cover-bar"><i style="width:${(have / all * 100).toFixed(1)}%"></i></span><span>${have}/${all}</span></li>`;
  }).join('') + '</ul>', `<h2>Adăugate recent</h2><ul class="slist">${recent.map(s => itemHtml(s, `<small>${esc(bookOf(s.b).abbr)}</small>${s.c ? esc(chapterLabel(s)) : ''}`)).join('')}</ul>`];
}

function bookPages(b) {
  const list = studies.filter(s => s.b === b.id && s.c), overview = studies.find(s => s.b === b.id && s.c === 0), have = catalog.studiedChapters(b.id);
  const cell = c => {
    const s = have.has(c) && catalog.forChapter(b.id, c)[0];
    return s ? `<button type="button" class="chc has" data-open="${s.id}" data-tipcard="${s.id}" aria-label="${esc(b.name)} ${c}: ${esc(shortTitle(s))}">${c}</button>`
      : `<span class="chc" title="${esc(b.name)} ${c}: urmează">${c}</span>`;
  };
  const shown = state.all ? list : list.slice(0, FIRST);
  return [`<div class="page-head"><h2>${esc(b.name)}</h2><button type="button" class="ghost icon" data-close-book title="Închide cartea" aria-label="Închide cartea ${esc(b.name)}">×</button></div>` +
    `<p class="meta">${coverage(b)}</p><div class="chgrid">${Array.from({ length: b.chapters }, (_, i) => cell(i + 1)).join('')}</div>` +
    `<div class="page-links">${overview ? `<button type="button" data-open="${overview.id}">${icon('study')}Privire de ansamblu</button>` : ''}<button type="button" data-read>${icon('book')}Citește în Biblie</button></div>`,
  list.length ? `<h2>${plural(list.length, 'studiu', 'studii')}</h2><ul class="slist">${shown.map(s => itemHtml(s, esc(chapterLabel(s)))).join('')}</ul>` +
    (shown.length < list.length ? `<button type="button" class="more" data-all>Arată toate cele ${list.length} studii</button>` : '')
    : `<div class="empty"><strong>Încă niciun studiu</strong>Primul studiu din ${esc(b.name)} va apărea aici.</div>`];
}

let shownBookVisual = null, openBook;
function showSpread() {
  const b = state.book ? bookOf(state.book) : null, visual = b && bookVisual(b.id), turn = openBook !== state.book;
  const [left, right] = b ? bookPages(b) : homePages();
  $('studySpread').className = `spread${b ? ' tone-' + toneOf(b) : ''}`;
  $('studySpread').innerHTML = `<div class="page page-l"><div class="page-in">${left}</div></div><div class="page page-r">${right}</div>`;
  $('studyShelf').querySelectorAll('.spine').forEach(el => {
    const on = el.dataset.studyBook === state.book;
    el.classList.toggle('on', on);
    el.setAttribute('aria-expanded', String(on));
  });
  if (turn) {   // the pages open from the middle, then the studies come in one by one
    const [l, r] = $('studySpread').children, open = deg => [{ transform: `perspective(1800px) rotateY(${deg}deg)`, opacity: .3 }, { transform: 'perspective(1800px) rotateY(0deg)', opacity: 1 }];
    animate(l, open(80), { duration: 650 });
    animate(r, open(-80), { duration: 650 });
    r.querySelectorAll('li').forEach((el, i) => slideIn(el, 18, 0, { duration: 420, delay: 180 + i * 45 }));
  }
  openBook = state.book;
  if (!visual) { $('studyBookVisual').innerHTML = ''; shownBookVisual = null; }
  else if (shownBookVisual !== b.id) {
    shownBookVisual = b.id;
    showVisual($('studyBookVisual'), { b: b.id }, visual, toolbar({ id: b.id, visual, label: `vizualizarea cărții ${b.name}` }));
  }
}

function cardHtml(s) {
  const b = bookOf(s.b);
  return `<button type="button" class="card" data-open="${s.id}" data-tipcard="outline:${s.id}">` +
    `<span class="cref"><span class="cb">${esc(b.abbr || b.name)}</span><span class="cc${s.c === 0 ? ' sm' : ''}"${chapterLabel(s).length > 3 ? ' data-long' : ''}>${esc(chapterLabel(s))}</span></span>` +
    `<span class="cbody"><span class="ctitle">${esc(shortTitle(s))}</span><span class="csum">${esc(s.summary)}</span>` +
    `<span class="snips" data-snip="${s.id}"></span>` +
    `<span class="cmeta">${s.parts.map(p => `<span class="tag">${esc(p.label)}</span>`).join('')}${s.visual ? '<span class="tag vis">Vizual</span>' : ''}<span>${esc(when(s.date))}</span><span>${kwords(s.words)}</span></span>` +
    `<span class="ctags">${esc(s.themes.slice(0, 6).join(', '))}</span></span></button>`;
}

async function results() {
  const seq = ++state.seq, out = $('studyResults');
  const filtered = !!(state.theme || state.query.trim());   // a search shows its results in place of the shelf
  $('studyShelf').hidden = $('studySpread').hidden = filtered;
  $('studyBookVisual').hidden = filtered || !shownBookVisual;
  $('catalogMeta').textContent = filtered ? '' : 'Apasă pe o carte ca să o deschizi. Culoarea arată cât din ea are studiu.';
  if (!filtered) { out.innerHTML = ''; return; }
  const { list, terms } = await catalog.search(state.query, { book: state.book, theme: state.theme });
  if (seq !== state.seq) return;
  const where = [state.book && bookOf(state.book).name, state.theme && `tema „${state.theme}”`].filter(Boolean).join(', ');
  const everywhere = state.book ? ' <button type="button" class="ghost small" data-everywhere>Caută în toate cărțile</button>' : '';
  if (!list.length) {
    out.innerHTML = `<p class="meta">Niciun studiu${where ? ' în ' + esc(where) : ''}${everywhere}</p><div class="empty"><strong>Niciun studiu găsit</strong>Încearcă un cuvânt mai scurt sau scoate un filtru.</div>`;
    return;
  }
  const page = list.slice(0, state.shown);
  out.innerHTML = `<p class="meta">${plural(list.length, 'studiu', 'studii')}${where ? ' în ' + esc(where) : ''}${everywhere}</p>` + page.map(r => cardHtml(r.s)).join('') +
    (list.length > state.shown ? `<button type="button" class="more" data-more>Arată mai multe (${list.length - state.shown})</button>` : '');
  for (const { s } of page) catalog.snippets(s, terms).then(found => {
    const el = seq === state.seq && out.querySelector(`[data-snip="${s.id}"]`);
    if (el) el.innerHTML = found.map(x => `<span class="snip">${x}</span>`).join('');
  });
}

function renderCatalog() {
  if (!$('studyShelf').innerHTML) buildShelf();
  selects();
  showSpread();
  return results();
}

// Tooltip for a study: its summary (or, on a card that shows it already, only the contents) and outline.
export function cardTip(key) {
  const outlineOnly = key.startsWith('outline:'), s = study(key.replace('outline:', ''));
  if (!s) return '';
  const first = s.parts[0], b = bookOf(s.b);
  const sum = outlineOnly ? [] : s.summary.split(/(?<=[.!?…])\s+(?=[A-ZĂÂÎȘȚ„«])/).slice(0, 3);
  const cut = (t, n) => t.length > n ? t.slice(0, n - 2) + '…' : t;
  return `<b>${esc(outlineOnly ? 'Ce conține studiul' : s.c ? `${b.name} ${chapterLabel(s)}: ${shortTitle(s)}` : s.title)}</b>` +
    (sum.length ? `<ul>${sum.map(x => `<li>${esc(cut(x, 170))}</li>`).join('')}</ul>` : '') +
    (first.outline.length ? `<div class="tip-foot">Cuprins:</div><ul>${first.outline.map(h => `<li>${esc(cut(h, 70))}</li>`).join('')}${first.sections > 8 ? `<li>… încă ${first.sections - 8}</li>` : ''}</ul>` : '') +
    `<div class="tip-foot">${s.parts.map(p => esc(p.label)).join(' · ')} · ${kwords(s.words)}</div>`;
}

// ---------- Reader ----------

// The headings of the text (not the parts of the drawings inside it, whose ids may start the same way).
const headings = () => [...$('studyDoc').querySelectorAll(':is(h1, h2, h3, h4, h5, h6)[id^="s"]')].filter(h => h.textContent.trim());

// Follows the reading: the line under the top bar, the current section in the contents, and the place to return to.
let readTimer = 0;
const placeKey = () => studyHash(state.current, state.part);
function follow() {
  const on = state.current && state.part !== VISUAL && !$('studyReader').hidden && !$('studiesView').hidden;
  const doc = $('studyDoc').getBoundingClientRect(), bar = $('topbar').offsetHeight;
  const read = on ? Math.max(0, Math.min(1, (bar - doc.top) / Math.max(1, doc.height - innerHeight + bar))) : 0;
  $('topbar').style.setProperty('--read', read.toFixed(4));
  if (!on) return;
  const heads = headings(), at = heads.findLastIndex(h => h.getBoundingClientRect().top < innerHeight * .35);
  $('studyToc').querySelectorAll('a').forEach((link, i) => {
    link.classList.toggle('past', i < at);
    link.setAttribute('aria-current', String(i === Math.max(0, at)));
  });
  clearTimeout(readTimer);
  if (at < 0 || read < .02) return;   // back at the top: the old place is kept
  const key = placeKey();
  readTimer = setTimeout(() => {
    if (!state.current || placeKey() !== key) return;
    const top = i => heads[i] ? heads[i].getBoundingClientRect().top : $('studyDoc').getBoundingClientRect().bottom;
    const { [key]: _, ...others } = store.get('places', {});
    const kept = Object.entries(others).slice(-60);
    if (read < .985) kept.push([key, { s: at, f: +((bar - top(at)) / (top(at + 1) - top(at))).toFixed(3) }]);   // read to the end: nothing to return to
    store.set('places', Object.fromEntries(kept));
  }, 400);
}

function showResume() {
  const place = store.get('places', {})[placeKey()], head = place && headings()[place.s], b = $('studyResume');
  b.hidden = !head || (place.s === 0 && place.f < .1);
  if (b.hidden) return;
  b.textContent = `Continuă de la „${sectionName(head)}”`;
  b.onclick = () => {
    const next = headings()[place.s + 1], top = head.getBoundingClientRect().top;
    const height = (next ? next.getBoundingClientRect().top : $('studyDoc').getBoundingClientRect().bottom) - top;
    scrollBy(0, top + Math.max(0, place.f) * height - $('topbar').offsetHeight - (place.f > 0 ? 0 : 20));
  };
}

const sectionName = h => {
  const t = h.textContent.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  return t.length > 58 ? t.slice(0, 56) + '…' : t;
};

const SVG = 'http://www.w3.org/2000/svg';

// Marks the matches in the opening and in the text; Enter goes on to the next one.
let hits = [], hit = 0;
function find(term) {
  const t = norm(term.trim());
  for (const root of [$('studyLead'), $('studyDoc')]) {
    root.innerHTML = root.dataset.raw ?? root.innerHTML;
    if (t.length < 2) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const text = node.nodeValue, n = norm(text);
      let i = n.indexOf(t);
      if (i < 0 || n.length !== text.length) continue;
      const svg = node.parentNode.namespaceURI === SVG;   // an HTML <mark> is not drawn inside an SVG text
      const frag = document.createDocumentFragment();
      let last = 0;
      while (i > -1) {
        frag.append(text.slice(last, i));
        const m = svg ? document.createElementNS(SVG, 'tspan') : document.createElement('mark');
        m.setAttribute('class', svg ? 'match find-hit' : 'match');   // not every <mark> is a match: the studies have their own
        m.textContent = text.slice(i, i + t.length);
        frag.append(m);
        last = i + t.length;
        i = n.indexOf(t, last);
      }
      frag.append(text.slice(last));
      node.replaceWith(frag);
    }
  }
  // The text was just written anew: its figures need their buttons and their size again.
  zoomFigures($('studyDoc'));
  fitted = '';
  fitDiagrams();
  hits = t.length < 2 ? [] : [...$('studyLead').querySelectorAll('.match'), ...$('studyDoc').querySelectorAll('.match')];
  hit = 0;
  $('studyFindCount').textContent = t.length < 2 ? '' : 'nicio potrivire';
  if (hits.length) showHit(0);
  else follow();
}

function showHit(step) {
  if (!hits.length) return;
  hits[hit].classList.remove('now');
  hit = (hit + step + hits.length) % hits.length;
  hits[hit].classList.add('now');
  hits[hit].scrollIntoView({ block: 'center' });
  $('studyFindCount').textContent = `${hit + 1} din ${hits.length}`;
}

// The way up from a study: "Toate studiile / Matei" (the top bar has "Înapoi").
function crumbs() {
  const s = state.current, nav = $('studyCrumbs');
  nav.hidden = !s;
  nav.innerHTML = s ? `<a href="#/studii">Toate studiile</a><a href="#/studii/${s.b}">${esc(bookOf(s.b).name)}</a>` : '';
}

const minutes = words => {
  const m = Math.max(1, Math.round(words / 200)), h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
};

// What the opening takes over from the text, so that it does not stand twice on the page: the title, the thesis and the
// thematic index. The words stay as they are in the study; only their place changes.
function liftOpening(doc, s, first) {
  let lead = null, themes = s.themes;
  if (first) {
    const h1 = doc.querySelector(':scope > h1:first-child'), quote = doc.querySelector(':scope > blockquote'), index = [...doc.querySelectorAll(':scope > h3')].find(h => /^index tematic$/i.test(h.textContent.trim()));
    if (h1 && norm(h1.textContent.replace(EMOJI, '')).includes(norm(shortTitle(s)))) h1.remove();
    if (quote && /^tez[ăa]:/i.test(quote.textContent.trim()) && !quote.previousElementSibling) { lead = quote.innerHTML; quote.remove(); }
    const list = index?.nextElementSibling;
    if (list?.tagName === 'P') { themes = list.textContent.split('·').map(t => t.trim()).filter(Boolean); index.remove(); list.remove(); }
    while (doc.firstElementChild?.tagName === 'HR') doc.firstElementChild.remove();
  }
  $('studyLead').innerHTML = lead || `<p>${esc(s.summary)}</p>`;
  $('studyLead').dataset.raw = $('studyLead').innerHTML;
  showThemes(themes);
}
const showThemes = themes => { $('studyThemes').innerHTML = themes.map(t => `<button type="button" data-theme="${esc(t)}" title="Studii pe această temă">${esc(t)}</button>`).join(''); };

// The number of a section stands in the margin; the icons in front of the headings are left out.
function dressHeadings() {
  for (const h of headings()) {
    h.classList.add('sec');
    const node = document.createTreeWalker(h, NodeFilter.SHOW_TEXT).nextNode();
    const m = node?.nodeValue.replace(EMOJI, '').match(/^\s*(\d+\.)?\s*([\s\S]*)$/u);
    if (!m) continue;
    node.nodeValue = m[2];
    if (m[1]) node.before(Object.assign(document.createElement('span'), { className: 'sec-n', textContent: m[1] }), ' ');
  }
}

// Diagrams drawn with characters: the text shrinks until the longest line fits the page. Only the width of the page
// and the text size matter; the height changes with the result.
let fitted = '';
function fitDiagrams() {
  const doc = $('studyDoc'), key = doc.clientWidth + ' ' + getComputedStyle(doc).fontSize;
  if (!doc.clientWidth || key === fitted) return;
  fitted = key;
  for (const pre of doc.querySelectorAll('pre')) {
    pre.style.fontSize = '';
    const css = getComputedStyle(pre), pad = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
    const k = (pre.clientWidth - pad) / (pre.scrollWidth - pad);
    if (k < 1) pre.style.fontSize = parseFloat(css.fontSize) * k * .99 + 'px';
  }
}
new ResizeObserver(fitDiagrams).observe($('studyDoc'));

// Figures, tables and verse cards come in once, as they are reached.
let arrivals = null;
function watchArrivals() {
  arrivals?.disconnect();
  arrivals = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    arrivals.unobserve(e.target);
    if (e.boundingClientRect.top > innerHeight * .5) slideIn(e.target, 0, 26, { duration: 520 });
  }));
  $('studyDoc').querySelectorAll(':scope > :is(.kcard, .visbox, .tablebox)').forEach(el => arrivals.observe(el));
}

function showEnd(s) {
  const card = (n, label) => {
    const x = studies[n];
    return x ? `<button type="button" class="endcard tone-${toneOf(bookOf(x.b))}${n < s.n ? ' before' : ''}" data-open="${x.id}"><span class="end-n">${x.c ? esc(chapterLabel(x)) : esc(bookOf(x.b).abbr)}</span><span><small>${label}: ${esc(bookOf(x.b).name)}</small><strong>${esc(shortTitle(x))}</strong></span></button>` : '';
  };
  $('studyEnd').innerHTML = card(s.n - 1, 'Înainte') + card(s.n + 1, 'Urmează');
}

// The contents: beside the text when there is room, otherwise a sheet opened from the name of the chapter.
const roomy = () => matchMedia('(min-width: 1100px)').matches;
function toggleContents(open) {
  $('studySide').classList.toggle('open', open);
  $('studyContents').setAttribute('aria-expanded', String(open));
}

// The summary page of a study, before it is written: visitors are told so, the author gets the button that starts it.
const summarySrc = s => s.sumar?.src ?? `data/studies/${s.b}/${s.parts[0].src.split('/').pop().replace(/\.md$/, '').replace(/-+(studiu-complet|r\d+-\d{4}).*$/, '')}-sumar.md`;
function showMissingSummary(s) {
  const doc = $('studyDoc'), src = esc(summarySrc(s)), name = esc(`${bookOf(s.b).name} ${s.c || ''}`.trim()), key = `${s.b}:${s.c}`;
  $('studyEdit').hidden = true;
  doc.innerHTML = `<div class="empty"><strong>Sumarul este în lucru</strong>Pe scurt, capitolul este prezentat mai sus, pe copertă. Studiul întreg este în fila „${esc(s.parts[0].label)}”.` +
    `<p class="author-only"><button type="button" class="primary" data-summarize="${key}" data-src="${src}" data-title="${name}">Generează sumar</button> <button type="button" data-edit="${src}" data-edit-title="Sumar nou: ${name}" data-study="${key}">Scrie sumarul</button></p></div>`;
  doc.dataset.raw = doc.innerHTML;
  follow();
}

async function openStudy(s, part, term) {
  const same = state.current === s;
  state.current = s;
  const vis = visualOf(s);
  state.part = part === SUMMARY || (part === VISUAL && vis) ? part : Math.max(0, Math.min(s.parts.length - 1, +part || 0));
  const b = bookOf(s.b), visual = state.part === VISUAL, label = s.c ? chapterLabel(s) : b.abbr;
  closePanel();
  toggleContents(false);
  $('studyCatalog').hidden = true;
  $('studyReader').hidden = false;
  $('studiesView').classList.add('reading');
  $('studyReader').className = `studyreader tone-${toneOf(b)}${visual ? '' : ' text'}`;
  $('studyNav').hidden = false;
  crumbs();
  const ref = s.c ? `${b.name} ${chapterLabel(s)}` : b.name;
  $('studyNow').innerHTML = `<span class="long">${esc(ref)}</span><span class="short">${esc(b.name.length > 12 ? b.abbr : b.name)}${s.c ? ' ' + esc(chapterLabel(s)) : ''}</span>`;
  $('studyBack').title = `Înapoi la studiile din ${b.name}`;
  $('studyNumber').innerHTML = `<small>${esc(b.name)}</small><span${label.length > 2 ? ' data-long' : ''}>${esc(label)}</span>`;
  $('studyTitle').innerHTML = `${s.c ? `<span class="sr">${esc(ref)}: </span>` : ''}${esc(shortTitle(s))}`;
  $('studyMeta').textContent = [when(s.date), kwords(s.words), `cam ${minutes(s.words)} de citit`].filter(Boolean).join(', ');
  $('studyBible').innerHTML = `${icon('book')}Citește ${esc(b.name)} ${s.c || 1}`;
  $('studyPrev').disabled = s.n === 0;
  $('studyNext').disabled = s.n === studies.length - 1;
  $('studyPrev').title = s.n ? 'Studiul anterior: ' + studies[s.n - 1].title : '';
  $('studyNext').title = s.n < studies.length - 1 ? 'Studiul următor: ' + studies[s.n + 1].title : '';
  const tabs = [...vis ? [[VISUAL, s.c ? 'Vizual' : 'Vizualul cărții']] : [], ...s.parts.map((x, i) => [i, x.label]), [SUMMARY, 'Sumar']];
  $('studyParts').innerHTML = tabs.map(([i, label]) =>
    `<button type="button" role="tab" data-part="${i}" aria-selected="${i === state.part}"${i === SUMMARY && !s.sumar ? ' class="soon" title="Sumarul este în lucru"' : ''}>${esc(label)}</button>`).join('');
  $('studyEdit').hidden = visual;
  $('studySummarize').hidden = state.part !== SUMMARY || !s.sumar;
  Object.assign($('studySummarize').dataset, { summarize: `${s.b}:${s.c}`, src: summarySrc(s), title: ref });
  $('studyResume').hidden = true;
  if (!same) {
    $('studyLead').innerHTML = $('studyLead').dataset.raw = `<p>${esc(s.summary)}</p>`;
    showThemes(s.themes);
  }
  showEnd(s);
  const doc = $('studyDoc');
  delete doc.dataset.raw;
  doc.innerHTML = '<div class="loading">Se încarcă studiul…</div>';
  $('studyToc').innerHTML = '';
  document.querySelector('.studygrid').hidden = visual;
  $('studyVisual').hidden = !visual;
  store.set('studiesHash', studyHash(s, state.part));
  if (same) scrollTo(0, Math.min(scrollY, $('studyOpening').offsetHeight - 60));   // another part: the tabs stay in view
  else {
    scrollTo(0, 0);
    animate($('studyOpening'), [{ clipPath: 'inset(0 88% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 700 });   // the spine opens into the cover
    slideIn($('studyNumber'), 0, 46, { duration: 700, delay: 90 });
    slideIn(document.querySelector('.op-main'), 28, 0, { duration: 620, delay: 170 });
  }
  follow();
  if (visual) {
    const id = s.c ? s.id : s.b;
    await showVisual($('studyVisual'), s, vis, toolbar({ id, visual: vis, label: s.c ? 'vizualizarea' : 'vizualizarea cărții' }));
    return;
  }
  const summary = state.part === SUMMARY, p = summary ? s.sumar && { ...s.sumar, label: 'Sumar' } : s.parts[state.part];
  if (!p) { showMissingSummary(s); return; }
  $('studyEdit').dataset.edit = p.src;
  $('studyEdit').dataset.editTitle = `Editează: ${p.label}`;
  $('studyEdit').dataset.study = `${s.b}:${s.c}`;
  let html;
  try { html = await catalog.text(p.path); } catch { html = '<div class="empty"><strong>Studiul nu s-a putut încărca</strong>Verifică conexiunea și încearcă din nou.</div>'; }
  if (state.current !== s || (summary ? state.part !== SUMMARY : state.part !== s.parts.indexOf(p))) return;
  doc.innerHTML = html;
  options.decorate(doc, s);
  liftOpening(doc, s, state.part === 0);
  dressHeadings();
  doc.dataset.raw = doc.innerHTML;
  $('studyToc').innerHTML = headings().map(h => `<a href="#${h.id}" data-goto="${h.id}">${esc(sectionName(h))}</a>`).join('');
  slideIn(doc, 0, 22, { duration: 420 });
  $('studyFind').value = term || '';
  find(term || '');
  watchArrivals();
  showResume();
  showReveal();
}

// A verse to scroll to once the study text is shown (from a footnote under a verse in the reader).
let reveal = null;
export const revealVerse = canon => { reveal = canon; };
function showReveal() {
  if (!reveal) return;
  const { b, c, v } = parseKey(reveal);
  reveal = null;
  const hit = [...$('studyReader').querySelectorAll(':is(#studyLead, #studyDoc) .ref-link[data-ref]')].find(el => {
    const m = el.dataset.ref.match(/^(\S+) (\d+):(\d+)(?:-(\d+))?$/);
    return m && m[1] === b && +m[2] === c && v >= +m[3] && v <= +(m[4] || m[3]);
  });
  if (!hit) return;
  hit.scrollIntoView({ block: 'center' });
  hit.classList.add('flash');
  setTimeout(() => hit.classList.remove('flash'), 2400);
}

function showCatalog() {
  state.current = null;
  follow();
  $('studyReader').hidden = $('studyNav').hidden = true;
  $('studiesView').classList.remove('reading');
  $('studyCatalog').hidden = false;
  crumbs();
  return renderCatalog();
}

// ---------- Routing and events ----------

// path: what follows "#/studii" in the address.
// The search of the section, which is not in the address (place.js keeps it over a reload).
export const studySearch = () => ({ query: state.query, theme: state.theme, shown: state.shown, all: state.all });
export function setStudySearch(s) {
  Object.assign(state, s);
  $('studyQuery').value = state.query;
}

export async function showStudies(path) {
  hideTip();
  await catalog.load();
  const [b, c, part] = path.split('/').filter(Boolean);
  const s = b && c !== undefined && studies.find(x => x.b === b && x.c === +c);
  if (s) {
    const term = state.query && !catalog.parseRef(state.query) ? state.query : catalog.parseRef(state.query)?.rest || '';
    const target = part === 'sumar' ? SUMMARY : part === 'vizual' || (part === undefined && visualOf(s)) ? VISUAL : (+part || 1) - 1;
    if (state.current !== s || state.part !== target) await openStudy(s, target, term);
    else showReveal();
    return;
  }
  const book = b && bookOf(b) ? b : null, changed = book !== state.book, from = state.current;
  if (changed) { state.shown = PAGE; state.all = false; }
  if (from && studies.filter(x => x.b === from.b && x.c).indexOf(from) >= FIRST) state.all = true;   // its place in the list must be there
  state.book = book;
  store.set('studiesHash', book ? '#/studii/' + book : '#/studii');
  await showCatalog();
  // From an open study: back to its place in the list. A book taken from the shelf: the shelf stays, the pages come into view.
  const item = from && $('studyCatalog').querySelector(`:is(.sitem, .card)[data-open="${from.id}"]`), picked = state.picked;
  state.picked = false;
  if (item) { item.scrollIntoView({ block: 'center' }); return; }
  if (!picked && (changed || from)) scrollTo(0, 0);
  if (!book && !picked) return;
  const y = $('studySpread').getBoundingClientRect().top - innerHeight * .45, narrow = matchMedia('(max-width: 760px)').matches;
  if (y > 0 && (picked || narrow)) scrollBy({ top: y, behavior: picked && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  const spine = $('studyShelf').querySelector('.on'), row = spine?.closest('.shelf');   // on a phone the shelf scrolls sideways
  if (!row) return;
  const at = spine.getBoundingClientRect(), box = row.getBoundingClientRect();
  if (at.left < box.left || at.right > box.right) row.scrollLeft += at.left - box.left - row.clientWidth / 2;
}

export function setupStudies(opts) {
  options = { ...options, ...opts };
  const go = options.go;
  let timer = 0;
  // In the catalog the list follows what is typed; from an open study, Enter goes to the results.
  $('studySearchForm').addEventListener('submit', e => {
    e.preventDefault();
    $('studyQuery').blur();
    if (!state.current) return;
    state.query = $('studyQuery').value;
    state.shown = PAGE;
    go('#/studii');
  });
  $('studyQuery').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.query = $('studyQuery').value; state.shown = PAGE; if (!state.current) { selects(); results(); } }, 140);
  });
  $('studyTheme').addEventListener('change', () => { state.theme = $('studyTheme').value || null; state.shown = PAGE; selects(); results(); });
  $('studyBook').addEventListener('change', () => { state.picked = true; go($('studyBook').value ? '#/studii/' + $('studyBook').value : '#/studii'); });
  $('studyReset').addEventListener('click', () => {
    Object.assign(state, { theme: null, query: '', shown: PAGE });
    $('studyQuery').value = '';
    renderCatalog();
  });
  $('studyCatalog').addEventListener('click', e => {
    if (e.target.closest('#studyBookVisual')) return;
    const open = e.target.closest('[data-open]');
    if (open) { go(studyHash(study(open.dataset.open))); return; }
    const spine = e.target.closest('[data-study-book]');
    if (spine || e.target.closest('[data-close-book]')) {   // the open book pressed again goes back on the shelf
      state.picked = true;
      go(spine && spine.dataset.studyBook !== state.book ? '#/studii/' + spine.dataset.studyBook : '#/studii');
    } else if (e.target.closest('[data-read]')) go(`#/${state.book}/1`);
    else if (e.target.closest('[data-everywhere]')) go('#/studii');
    else if (e.target.closest('[data-all]')) {
      state.all = true;
      showSpread();
      $('studySpread').querySelectorAll('.sitem')[FIRST]?.focus({ preventScroll: true });
    } else if (e.target.closest('[data-more]')) { state.shown += PAGE; results(); }
  });
  $('studyBack').addEventListener('click', () => go(state.current ? '#/studii/' + state.current.b : '#/studii'));
  $('studyBible').addEventListener('click', () => { const s = state.current; if (s) go(`#/${s.b}/${s.c || 1}`); });
  $('studyPrev').addEventListener('click', () => { const s = state.current; if (s?.n) go(studyHash(studies[s.n - 1])); });
  $('studyNext').addEventListener('click', () => { const s = state.current; if (s && s.n < studies.length - 1) go(studyHash(studies[s.n + 1])); });
  $('studyParts').addEventListener('click', e => {
    const t = e.target.closest('[data-part]');
    if (t && state.current) go(studyHash(state.current, /^\d+$/.test(t.dataset.part) ? +t.dataset.part : t.dataset.part));
  });
  for (const box of [$('studyVisual'), $('studyBookVisual')]) {
    box.addEventListener('click', e => {
      const jump = e.target.closest('[data-jump]');
      if (jump) { e.preventDefault(); document.getElementById(jump.dataset.jump)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      if (visualClick(e)) return;
      const open = e.target.closest('[data-open]');
      if (open) go(studyHash(study(open.dataset.open)));
    });
    // Diagram elements marked role="button" answer to Enter and Space like buttons.
    box.addEventListener('keydown', e => {
      const el = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[role="button"]');
      if (el) { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    });
  }
  $('studyToc').addEventListener('click', e => {
    const a = e.target.closest('[data-goto]');
    if (!a) return;
    e.preventDefault();
    toggleContents(false);
    document.getElementById(a.dataset.goto)?.scrollIntoView({ block: 'start' });
  });
  $('studyContents').addEventListener('click', () => {
    if (roomy() || state.part === VISUAL) scrollTo({ top: 0, behavior: 'smooth' });
    else toggleContents(!$('studySide').classList.contains('open'));
  });
  document.addEventListener('click', e => { if (!e.target.closest('#studySide, #studyContents')) toggleContents(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleContents(false); });
  $('studyThemes').addEventListener('click', e => {
    const t = e.target.closest('[data-theme]')?.dataset.theme;
    if (!t) return;
    const known = studies.some(s => s.themes.includes(t));   // a theme of the catalog filters it; any other is searched for
    Object.assign(state, { theme: known ? t : null, query: known ? '' : t, shown: PAGE });
    $('studyQuery').value = state.query;
    go('#/studii');
  });
  $('studyEnd').addEventListener('click', e => { const x = e.target.closest('[data-open]'); if (x) go(studyHash(study(x.dataset.open))); });
  let frame = 0;
  for (const type of ['scroll', 'resize']) addEventListener(type, () => { frame ||= requestAnimationFrame(() => { frame = 0; follow(); }); }, { passive: true });
  let findTimer = 0;
  $('studyFind').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => find($('studyFind').value), 200); });
  $('studyFind').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); showHit(e.shiftKey ? -1 : 1); } });
}
