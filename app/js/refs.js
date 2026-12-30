// Turns Bible references in a study's text into pop-up triggers (.ref-link with data-ref="ROM 2:13-16").
// Recognized: "Fapte 17:31", "1 Cor 15:21-22", "2:16" (book of the study, or the book named just before),
// and inside a chapter study "v. 4-5", "vv. 1-3" (verses of that chapter).
// findReferences/findVerses do not touch the DOM: tools/mentions.mjs uses them to index the verses each study mentions.
import { norm } from './util.js';
import { books, bookIndex } from './data.js';

// Abbreviations used in the studies, besides the names and aliases in books.json.
const EXTRA = {
  ex: 'EXO', exod: 'EXO', levitic: 'LEV', deuteronom: 'DEU', ios: 'JOS', jud: 'JDG', judecatori: 'JDG', 'psalmul': 'PSA', psalmii: 'PSA', psalm: 'PSA',
  proverbe: 'PRO', cant: 'SNG', cantarilor: 'SNG', is: 'ISA', ier: 'JER', plang: 'LAM', ez: 'EZK', ezec: 'EZK', os: 'HOS', obad: 'OBA', hab: 'HAB', tef: 'ZEP',
  hag: 'HAG', zah: 'ZEC', mal: 'MAL', mc: 'MRK', lc: 'LUK', luc: 'LUK', faptele: 'ACT', apostolilor: 'ACT', efes: 'EPH', fil: 'PHP', filip: 'PHP',
  tit: 'TIT', filim: 'PHM', evr: 'HEB', iac: 'JAS', apoc: 'REV'
};

let names = null;
function bookFor(text) {
  if (!names) {
    names = new Map(Object.entries(EXTRA));
    for (const b of books) for (const a of [b.name, b.abbr || '', ...b.aliases]) if (a) names.set(norm(a).replace(/\./g, ''), b.id);
  }
  const k = norm(text.replace(/\./g, '').trim()).replace(/\s+/g, ' ');
  return names.get(k) || names.get(k.replace(/^(\d)(\S)/, '$1 $2')) || null;
}

const chaptersOf = b => books[bookIndex.get(b)]?.chapters || 0;

const SVG = 'http://www.w3.org/2000/svg';

// Inside an SVG text an HTML button is not drawn, so there the trigger is a <tspan>.
function trigger(ref, text, inSvg) {
  const el = inSvg ? document.createElementNS(SVG, 'tspan') : document.createElement('button');
  if (inSvg) {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
  } else el.type = 'button';
  el.setAttribute('class', 'ref-link');
  el.dataset.ref = ref;
  el.setAttribute('aria-haspopup', 'dialog');
  el.setAttribute('aria-expanded', 'false');
  el.textContent = text;
  return el;
}

function textNodes(root, skip) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

const REF = /((?:[1-3]\s?)?[A-Za-zĂÂÎȘȚăâîșțŞŢşţ]{2,}\.?\s+)?(\d{1,3}):(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?/g;

// References in one text node: [{ start, end, ref: "ROM 2:13-16" }].
export function findReferences(text, defaultBook) {
  const found = [];
  if (!/\d:\d/.test(text)) return found;
  let m, lastBook = null, lastEnd = -1;
  REF.lastIndex = 0;
  while ((m = REF.exec(text))) {
    // "în 9:25" is the preposition, not Ioan ("In 9:25").
    let start = m.index, book = m[1] && !/^[iî]n\s/.test(m[1]) ? bookFor(m[1]) : null;
    if (book === 'JER' && /pl[aâ]ngerile\s+lui\s*$/i.test(text.slice(0, start))) book = 'LAM';
    if (m[1] && !book) start += m[1].length;
    // "Rom 8:28; 9:5" -> the second reference keeps the book named before it.
    if (!book) book = lastBook && /^[\s,;și]*$/.test(text.slice(lastEnd, start)) ? lastBook : defaultBook;
    const c = +m[2], from = +m[3], to = m[4] ? +m[4] : null;
    if ((to !== null && to < from) || c < 1 || c > chaptersOf(book)) continue;
    found.push({ start, end: REF.lastIndex, ref: `${book} ${c}:${from}${to ? '-' + to : ''}` });
    lastEnd = REF.lastIndex;
    lastBook = book;
  }
  return found;
}

// References typed in a field: "Rom 8:28; Is 29:14, 15; 1 Cor 3:19-20", also "Rom. 8.28" as the VDCC prints them. A book holds
// until the next one; without any, it is defaultBook. Returns { refs, unknown }, unknown being the pieces not understood.
export function parseReferences(input, defaultBook) {
  const refs = [], unknown = [];
  let book = defaultBook;
  for (const piece of input.split(/[;\n]/).map(s => s.trim().replace(/[.,]$/, '')).filter(Boolean)) {
    const m = piece.match(/^((?:[1-3]\s?)?\p{L}[\p{L}\s.]*?)?\s*(\d[\d\s:.,–—-]*)$/u), named = m?.[1] && bookFor(m[1]);
    if (!m || (m[1] && !named)) { unknown.push(piece); continue; }
    if (named) book = named;
    const found = [];
    let c = chaptersOf(book) === 1 && !/[:.]/.test(m[2]) ? 1 : 0, bad = false;
    for (const part of m[2].split(',')) {
      const p = part.trim().match(/^(?:(\d+)\s?[:.]\s?)?(\d+)(?:\s?[–—-]\s?(\d+))?$/);
      if (p?.[1]) c = +p[1];
      if (!p || !c || c > chaptersOf(book) || (p[3] && +p[3] <= +p[2])) { bad = true; break; }
      const last = found.at(-1);   // "5:12, 13" is one passage
      if (!p[1] && last && +p[2] === +last.match(/\d+$/)[0] + 1) found[found.length - 1] = last.replace(/(:\d+)(-\d+)?$/, `$1-${p[3] || p[2]}`);
      else found.push(`${book} ${c}:${p[2]}${p[3] ? '-' + p[3] : ''}`);
    }
    if (bad) unknown.push(piece); else refs.push(...found);
  }
  return { refs, unknown };
}

const VERSES = /\b(vv?\.\s?|v\s)(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?(?![\d:])/g;

// "v. 4-5" in a chapter study: [{ start, end, ref: "ROM 2:4-5" }].
export function findVerses(text, book, c) {
  const found = [];
  if (!/\bvv?[.\s]\s?\d/.test(text)) return found;
  let m;
  VERSES.lastIndex = 0;
  while ((m = VERSES.exec(text))) {
    const from = +m[2], to = m[3] ? +m[3] : null;
    if (!from || (to !== null && to < from)) continue;
    found.push({ start: m.index, end: VERSES.lastIndex, ref: `${book} ${c}:${from}${to ? '-' + to : ''}` });
  }
  return found;
}

function linkText(root, skip, find) {
  for (const node of textNodes(root, skip)) {
    const text = node.nodeValue, found = find(text);
    if (!found.length) continue;
    const inSvg = node.parentNode.namespaceURI === SVG;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const { start, end, ref } of found) {
      frag.append(text.slice(last, start), trigger(ref, text.slice(start, end), inSvg));
      last = end;
    }
    frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

const SKIP = 'a, code, pre, .ref-link, svg title, svg desc';
const linkReferences = (root, defaultBook) => linkText(root, SKIP, text => findReferences(text, defaultBook));
const linkVerses = (root, book, c) => linkText(root, SKIP + ', h1, h2, h3', text => findVerses(text, book, c));

// The introduction and the inserts of the study Bible: references without a book are to the book itself.
export const linkBook = linkReferences;

export function linkStudy(root, study) {
  linkReferences(root, study.b);
  if (study.c > 0) linkVerses(root, study.b, study.c);
}
