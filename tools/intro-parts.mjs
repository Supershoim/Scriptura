// Takes apart the introduction of a book (study/<BOOK>.book.<lang>.json, one run of paragraphs, as printed) for the
// sheets of the app (app/js/introduction.js). Nothing is rewritten: the words are only sorted into
//   { sections: [{ t, html }],            the prose, by its headings; the first one has none
//     outline: [{ n?, t, r?, from?, to?, sub? }],   "I. … 2:4—7:28" with its "A. …"; from/to are [chapter, verse]
//     dates: [{ w, t, approx? }], notes: [text] }   the timeline; what the page printed beside the outline (credits)
// and `partsProblems` counts them, so a paragraph of an unknown form stops the build instead of getting lost.

const strip = h => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
const next = letter => String.fromCharCode(letter.charCodeAt(0) + 1);

// "2:4—7:28", "4:1–37", "(1:1–5)", "1:9, 10", "1–7" (verses in a book of one chapter, else chapters) at the end of a line.
const REF = /\s*\(?(\d+)(?::(\d+))?(?:\s?[–—,-]\s?(\d+)(?::(\d+))?)?\)?$/;
function reference(line, verses) {
  const m = REF.exec(line);
  if (!m) return { t: line };
  let [, a, b, c, d] = m.map(x => x === undefined ? 0 : +x);
  const last = ch => verses[ch - 1] || 0;
  let from, to;
  if (b) { from = [a, b]; to = d ? [c, d] : [a, c || b]; }
  else if (verses.length === 1) { from = [1, a]; to = [1, c || a]; }
  else { from = [a, 1]; to = [c || a, last(c || a)]; }
  const ok = ([ch, v]) => v >= 1 && v <= last(ch);
  const shown = { t: line.slice(0, m.index), r: m[0].trim().replace(/[()]/g, '').replace('—', '–') };
  // A verse that does not exist (Song 6:14, an error of the printed outline) is shown as printed, without a link.
  if (!ok(from) || !ok(to) || to[0] < from[0] || (to[0] === from[0] && to[1] < from[1])) return shown;
  return { ...shown, from, to };
}

export function introParts(html, verses) {
  const sections = [{ t: '', html: '' }], outline = [], dates = [], notes = [];
  let mode = 'text', heading = null, roman = 0, letter = '', carry = '';
  for (const [, tag, raw] of html.matchAll(/<(p|h3)>(.*?)<\/\1>/gs)) {
    const h = carry + raw, s = strip(h), lead = h.match(/^\s*<strong>(.*?)<\/strong>/s), title = lead ? strip(lead[1]) : '';
    if (!s) continue;
    carry = '';
    if (tag === 'h3') {
      // The first words of the text printed on the line of the heading ("Fundalul istoric Gnosti-" + "cismul…").
      if (title && title !== s) { carry = strip(h.slice(lead[0].length)).replace(/(-)?$/, (m, dash) => dash ? '' : ' '); sections.push(heading = { t: title, html: '' }); mode = 'text'; continue; }
      if (/^(Schița|Planul) cărții/.test(s)) { mode = 'outline'; heading = null; continue; }
      // A heading broken over two lines ("Hristos în" + "Scripturi").
      if (heading && !heading.html) heading.t += ' ' + s; else sections.push(heading = { t: s, html: '' });
      mode = 'text';
      continue;
    }
    const rest = lead ? h.slice(lead[0].length).trim() : h;
    if (title && /Hr\b|^nedatabile|^(cca|c\.)\s?\d/.test(title)) { dates.push({ w: title, t: strip(rest), ...(/^(cca|c\.)/.test(title) && { approx: true }) }); continue; }
    if (mode === 'text') {
      if (title) sections.push(heading = { t: title.replace(/[.:]$/, ''), html: `<p>${rest}</p>` });
      else (heading || sections[0]).html += `<p>${h}</p>`;
      continue;
    }
    const psalms = [...s.matchAll(/(Cartea [^:;]+): Psalmii (\d+)[–-](\d+)/g)];
    if (psalms.length > 1) {
      for (const [, t, a, b] of psalms) outline.push({ t, r: `${a}–${b}`, from: [+a, 1], to: [+b, verses[b - 1]] });
      continue;
    }
    const m = /^([IVX]+|[A-Z]|\d|[a-z])\. (.+)$/.exec(s);
    if (!m) { if (/\.com|©/.test(s)) notes.push(s); else { outline.push({ t: s, head: true }); roman = 0; } continue; }
    const item = reference(m[2], verses), n = m[1];
    // "C", "D", "I"… are letters when they follow the letter before them, else Roman numerals.
    const isLetter = /^[A-Z]$/.test(n) && (n === 'A' || (letter && n === next(letter)));
    const parent = outline.at(-1), sub = parent?.sub?.at(-1);
    if (!isLetter && ROMAN.includes(n) && /^[IVX]+$/.test(n)) { roman = ROMAN.indexOf(n); letter = ''; outline.push({ n, ...item, sub: [] }); }
    else if (/^[A-Z]$/.test(n) && parent && !parent.head) { letter = n; (parent.sub ||= []).push({ n, ...item }); }
    else if (/^[A-Z]$/.test(n)) { letter = n; outline.push({ n, ...item, sub: [] }); }
    else if (sub) (sub.sub ||= []).push({ n, ...item });
    else outline.push({ n, ...item, sub: [] });
  }
  return { sections: sections.filter(x => x.html), titles: sections.filter(x => !x.html && x.t).map(x => x.t), outline, dates, notes };
}

const letters = s => (s.match(/[\p{L}\p{N}]/gu) || []).length;

// Every letter of the introduction is in one of the parts (the heading of the outline and the numbering aside).
export function partsProblems(html, parts) {
  const out = [];
  const whole = [...html.matchAll(/<(p|h3)>(.*?)<\/\1>/gs)].map(m => strip(m[2])).filter(s => !/^(Schița|Planul) cărții/.test(s)).join('');
  const lines = list => list.map(o => (o.n || '') + o.t + (o.r || '') + lines(o.sub || [])).join('');
  const psalms = parts.outline.some(o => /^Cartea întâi$/.test(o.t)) ? 'Psalmii'.length * parts.outline.length : 0;
  const kept = parts.sections.map(x => x.t + strip(x.html)).join('') + parts.titles.join('') + lines(parts.outline) + parts.dates.map(d => d.w + d.t).join('') + parts.notes.join('');
  if (letters(whole) !== letters(kept) + psalms) out.push(`the introduction has ${letters(whole)} letters, its parts ${letters(kept) + psalms}`);
  return out;
}
