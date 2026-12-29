// "Informații suplimentare": the articles, maps and pictures the study Bible prints beside a chapter. Their names stand
// over the chapter and after the verse they speak about; they open beside the text (on a phone, in a sheet from below), so the
// place in the chapter is not lost. Address: #/ROM/1/info/2 (the second insert of the chapter).
import { $, esc, icon, animate, slideIn, transition } from './util.js';
import { books, bookIndex } from './data.js';
import { bookExtras, figureHtml, sourceHtml } from './studynotes.js';
import { imageUrl } from './catalog.js';
import { linkBook, findReferences } from './refs.js';
import { hideNote } from './notes.js';

const KIND = { chart: 'hartă sau schemă', article: 'articol', culture: 'vremuri și cultură', figure: 'imagine' };
const plain = html => (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const pictureOf = item => item.k === 'figure' ? item : item.figures?.[0];
const titleOf = item => item.title || plain(item.caption) || 'Imagine';
const srcOf = (meta, f) => imageUrl(`data/translations/${meta.id}/study/${f.src}`);
const minutes = item => { const n = plain(item.html).split(' ').length; return n > 150 ? `, ${Math.max(1, Math.round(n / 200))} min` : ''; };

// The inserts of a chapter: [{ meta, lang, item }].
const ofChapter = (list, c) => list.flatMap(x => (x.chapters?.[c] || []).map(item => ({ meta: x.meta, lang: x.lang, item })));

// One name for the pages of one chart (Harmony of the Gospels, seven of them): [{ i, n, x }], from insert i, n in a row.
const grouped = list => list.reduce((out, x, i) => {
  const last = out.at(-1);
  if (last && x.item.k === 'figure' && last.x.item.k === 'figure' && x.item.title && x.item.title === last.x.item.title) last.n++; else out.push({ i, n: 1, x });
  return out;
}, []);
const about = ({ n, x }) => (KIND[x.item.kind] || KIND.figure) + (n > 1 ? `, ${n} planșe` : minutes(x.item));

let open = null;      // { b, c, i, list } while the panel is open
let options = { address() {}, relayout() {}, rowOf: () => null };
const narrow = () => matchMedia('(max-width: 760px)').matches;

// ---------- Where the inserts are announced ----------

const thumb = ({ meta, item }) => { const f = pictureOf(item); return f ? `<img src="${esc(srcOf(meta, f))}" alt="" loading="lazy" decoding="async">` : `<i aria-hidden="true">${esc(titleOf(item)[0])}</i>`; };

export async function showInserts(b, c, still) {
  const list = ofChapter(await bookExtras(b), c);
  if (!still()) return;
  $('inserts').innerHTML = grouped(list).map(g => `<a class="insert-chip" href="#/${b}/${c}/info/${g.i + 1}" data-insert="${g.i}" data-n="${g.n}">${thumb(g.x)}<span><strong>${esc(titleOf(g.x.item))}</strong><small>${about(g)}</small></span></a>`).join('');
  $('inserts').hidden = !list.length;
  markOpen();
  // After the first verse of this chapter that the text of the insert speaks about.
  document.querySelectorAll('#columns .insert-mark').forEach(el => el.remove());
  list.forEach((x, i) => {
    const v = firstVerse(x.item, b, c), text = v && options.rowOf(v)?.querySelector('.vtext:not(.missing)');
    if (!text) return;
    const mark = `<button type="button" class="insert-mark" data-insert="${i}" aria-label="Din Biblia de studiu: ${esc(titleOf(x.item))}">${esc(titleOf(x.item))}</button>`;
    const notes = text.querySelector('.fns');
    if (notes) notes.insertAdjacentHTML('beforebegin', mark); else text.insertAdjacentHTML('beforeend', mark);
  });
}

function firstVerse(item, b, c) {
  for (const p of (item.html || '').split('</p>')) for (const { ref } of findReferences(plain(p), b)) {
    const m = ref.match(/^(\S+) (\d+):(\d+)/);
    if (m[1] === b && +m[2] === c) return +m[3];
  }
  return 0;
}

// All the inserts of a book, on the last sheet of its introduction.
export function insertCards(b, x) {
  const name = books[bookIndex.get(b)].name;
  return `<div class="insert-cards">${Object.keys(x.chapters).map(Number).sort((p, q) => p - q).flatMap(c => grouped(ofChapter([x], c)).map(g => {
    const { i, x: e } = g, f = pictureOf(e.item);
    return `<a class="insert-card" data-rise href="#/${b}/${c}/info/${i + 1}" data-insert="${i}" data-of="${b}" data-at="${c}">${f ? thumb(e) : `<span class="insert-x" aria-hidden="true">${esc(plain(e.item.html).slice(0, 170))}</span>`}` +
      `<span class="insert-t"><strong>${esc(titleOf(e.item))}</strong><small><b>${esc(name)} ${c}</b>, ${about(g)}</small></span></a>`;
  })).join('')}</div>`;
}

// ---------- The panel ----------

function draw() {
  const { b, c, i, list } = open, { meta, lang, item } = list[i], f = pictureOf(item);
  $('insertCount').textContent = `${list.length > 1 ? `${i + 1} din ${list.length}, ` : ''}${books[bookIndex.get(b)].name} ${c}`;
  $('insertPrev').hidden = $('insertNext').hidden = list.length < 2;
  $('insertPrev').disabled = i === 0;
  $('insertNext').disabled = i === list.length - 1;
  const body = $('insertBody');
  const pending = lang && item.untranslated ? '<span class="sn-pending">netradus încă, în engleză</span>' : '';
  body.innerHTML = `${pending}<h2>${esc(titleOf(item))}</h2>${f ? figureHtml(meta, f) : ''}<div class="sh-text">${item.html || ''}</div>` +
    `${(item.figures || []).slice(1).map(x => figureHtml(meta, x)).join('')}${sourceHtml({ meta, lang })}`;
  linkBook(body, b);
  // The verses of this very chapter are on the page: they are shown there instead of in a pop-up.
  body.querySelectorAll('.ref-link').forEach(a => {
    const m = a.dataset.ref.match(/^(\S+) (\d+):(\d+)(?:-(\d+))?$/);
    if (m[1] !== b || +m[2] !== c || !options.rowOf(+m[3])) return;
    a.className = 'verse-jump';
    a.removeAttribute('aria-haspopup');
    a.removeAttribute('aria-expanded');
    a.dataset.from = m[3];
    a.dataset.to = m[4] || m[3];
  });
  $('insertScroll').scrollTop = 0;
  markOpen();
}

const chipOf = i => [...document.querySelectorAll('#inserts .insert-chip')].find(el => i >= +el.dataset.insert && i < +el.dataset.insert + +el.dataset.n);

// The name of the open insert, over the chapter. (The names may come after the panel, when both open with the page.)
function markOpen() {
  const now = open && chipOf(open.i);
  document.querySelectorAll('#inserts .insert-chip').forEach(el => el.toggleAttribute('data-open-now', el === now));
}

// Runs a change of the layout with the verse being read kept where it is on the screen.
function keepPlace(change, row) {
  const top = document.querySelector('.topbar').offsetHeight + 60;
  row ||= [...document.querySelectorAll('#columns .row')].find(r => r.getBoundingClientRect().bottom > top);
  const atTop = scrollY < 40, before = row?.getBoundingClientRect().top;
  change();
  if (row?.isConnected && !atTop) scrollBy(0, row.getBoundingClientRect().top - before);
}

function place(on) {
  $('bibleView').classList.toggle('with-panel', on);
  $('insertPanel').classList.toggle('open', on);
  $('insertPanel').inert = !on;
  $('insertScrim').classList.toggle('open', on);
  options.relayout();
}

const pictureIn = el => { const img = el?.querySelector?.('img'), r = img?.getBoundingClientRect(); return r && r.width && r.bottom > 0 && r.top < innerHeight ? img : null; };
const named = (el, name) => { if (el) el.style.viewTransitionName = name; };
// The picture of the panel, ready to be drawn, so that the small one can grow into it.
const ready = img => img ? Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 250))]) : null;

// Opens insert i of the chapter on the page. from: the chip, mark or card it is opened from. before(): what else changes at once.
export async function openInsert(b, c, i, { from = null, before = null } = {}) {
  hideNote();
  const list = ofChapter(await bookExtras(b), c);
  if (!list[i]) { await before?.(); return; }
  if (open && open.b === b && open.c === c && !before) { turn(i); return; }
  const small = pictureIn(from), sheet = narrow();
  const change = async () => {
    await before?.();
    open = { b, c, i, list };
    draw();
    if (sheet) { place(true); return; }
    named(small, '');
    keepPlace(() => place(true), from?.closest?.('.row'));
    const big = small && $('insertBody').querySelector('.sn-fig img');
    if (big) { big.loading = 'eager'; await ready(big); named(big, 'insert-picture'); }
  };
  if (sheet && !before) await change();
  else { if (!sheet) named(small, 'insert-picture'); await transition(sheet ? 'page' : 'panel', change, () => document.querySelectorAll('#insertBody img').forEach(x => named(x, ''))); }
  $('insertPanel').focus({ preventScroll: true });
  if (!small) slideIn($('insertBody'), sheet ? 0 : 24, sheet ? 24 : 0, { duration: 480, delay: 60 });
}

// The insert before or after, in the open panel.
function turn(i) {
  if (!open?.list[i] || i === open.i) return;
  const side = i > open.i ? 1 : -1;
  open.i = i;
  hideNote();
  draw();
  slideIn($('insertBody'), 44 * side, 0, { duration: 420 });
}

export const insertOpen = (b, c) => !!open && (!b || (open.b === b && open.c === c));

// moving: false when the page changes anyway (another chapter, the studies).
export function closeInsert(moving = true) {
  if (!open) return;
  const chip = chipOf(open.i), hadFocus = $('insertPanel').contains(document.activeElement);
  open = null;
  hideNote();
  $('insertPanel').style.translate = '';
  markOpen();
  if (!moving || narrow()) place(false);
  else {
    const small = pictureIn(chip), big = small && pictureIn($('insertBody'));
    if (big) named(big, 'insert-picture');
    transition('panel', () => { named(big, ''); keepPlace(() => place(false)); if (big) named(small, 'insert-picture'); }, () => named(small, ''));
  }
  if (hadFocus) chip?.focus({ preventScroll: true });
}

function jump(from, to) {
  const rows = [];
  for (let v = from; v <= Math.min(to, from + 60); v++) { const r = options.rowOf(v); if (r) rows.push(r); }
  if (!rows.length) return;
  if (narrow()) close();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  rows[0].scrollIntoView({ block: rows.length > 3 ? 'start' : 'center', behavior: calm ? 'auto' : 'smooth' });
  rows.forEach(r => { r.classList.remove('lit'); void r.offsetWidth; r.classList.add('lit'); });
}

function close() { closeInsert(); options.address(null); }

// ---------- Events ----------

// A sheet opened from below is closed by pulling it down by its head.
function setupPull() {
  const panel = $('insertPanel'), head = $('insertTop');
  let y0 = 0, t0 = 0, dy = 0, pulling = false;
  head.addEventListener('pointerdown', e => { if (narrow() && open) { y0 = e.clientY; t0 = e.timeStamp; dy = 0; pulling = true; } });
  head.addEventListener('pointermove', e => {
    if (!pulling) return;
    dy = Math.max(0, e.clientY - y0);
    if (dy < 6) return;
    if (!head.hasPointerCapture(e.pointerId)) head.setPointerCapture(e.pointerId);
    panel.classList.add('pulled');
    panel.style.translate = `0 ${dy}px`;
  });
  const end = e => {
    if (!pulling) return;
    pulling = false;
    panel.classList.remove('pulled');
    if (dy > 110 || (dy > 24 && dy / (e.timeStamp - t0) > .6)) close();
    else panel.style.translate = '';
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}

// opts: address(i | null) puts the open insert (or the chapter) in the address bar; relayout() after the text got another
// width; rowOf(v) the row of a verse of the chapter shown; go(b, c, i, card) opens an insert of another page.
export function setupInserts(opts) {
  options = opts;
  document.addEventListener('click', e => {
    const x = e.target.closest?.('[data-insert]');
    if (!x || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    const i = +x.dataset.insert;
    if (x.dataset.of) { options.go(x.dataset.of, +x.dataset.at, i, x); return; }
    if (open && (open.i === i || x.hasAttribute('data-open-now'))) { close(); return; }
    options.address(i, !!open);
    openInsert(...options.here(), i, { from: x });
  });
  $('insertClose').addEventListener('click', close);
  $('insertScrim').addEventListener('click', close);
  $('insertPrev').addEventListener('click', () => { turn(open.i - 1); options.address(open.i, true); });
  $('insertNext').addEventListener('click', () => { turn(open.i + 1); options.address(open.i, true); });
  $('insertBody').addEventListener('click', e => { const a = e.target.closest('.verse-jump'); if (a) jump(+a.dataset.from, +a.dataset.to); });
  // Before the pop-up's own Escape: that one closes first, the panel at the next press.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open && $('notePopup').hidden && !document.querySelector('dialog[open]')) close(); }, true);
  setupPull();
}
