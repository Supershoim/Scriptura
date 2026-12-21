// Imports The NKJV Study Bible (PDF, Thomas Nelson, 2nd ed. 2014) into data/translations/nkjv/:
//   text.json             the NKJV verses (plain text; the italics of supplied words are not kept)
//   notes.json            the centre-column references (letters) and word notes (numbers), at the marked word
//   study/<BOOK>.json     per verse: the study notes and the word studies (format: tools/study-notes.mjs)
//   study/<BOOK>.book.json  the book introduction ("Sumar") and, per chapter, the inserts not tied to a verse
//                         (Bible Times & Culture Notes, charts, maps, pictures): "Informații suplimentare"
//   study/index.json      the index of every note and insert, with its verses (see the end of this file)
//   study/images/         maps, charts and pictures cut from the pages
// Usage: node tools/import-nkjv.mjs "D:/Biblia PDF/The New King James Version Study Bible.pdf" [GEN EXO …]
// Without books, every book is imported; the books not named keep their earlier import.
// --text imports only the verses and the centre-column notes (text.json, notes.json); the study notes, inserts,
// images and index entries of those books are left as they were.
// Needs MuPDF for Node: `npm install --no-save --no-package-lock mupdf@1.28.1` in the project (node_modules/ is
// not in git), or install it in any folder and set MUPDF=<that folder>/node_modules/mupdf/dist/mupdf.js.
// The New Testament books need more memory: node --max-old-space-size=8192 tools/import-nkjv.mjs …
//
// The page is sorted by font, not by position: verses in Esprit (9 pt; verse numbers Esprit Medium ~6 pt,
// reference letters Esprit Italic ~6 pt, chapter numbers ~23 pt), the reference column in Myriad ~6 pt, the
// notes in Myriad ~7 pt (labels bold blue, headwords bold), the running header in Gotham Medium 8 pt. Inserts
// are the coloured fills and the images; what is printed inside them belongs to them. Each stream is read
// column by column (left, then right), top to bottom.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { byName, BOOK_RE } from './english-books.mjs';

const textOnly = process.argv.includes('--text');
const [pdfPath, ...only] = process.argv.slice(2).filter(a => a !== '--text');
if (!pdfPath) { console.error('Usage: node tools/import-nkjv.mjs <NKJV Study Bible.pdf> [--text] [BOOK …]'); process.exit(1); }
const mupdf = await import(process.env.MUPDF ? pathToFileURL(process.env.MUPDF).href : 'mupdf');

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'data/translations/nkjv'), studyDir = path.join(outDir, 'study'), imageDir = path.join(studyDir, 'images');
const doc = mupdf.Document.openDocument(fs.readFileSync(pdfPath), 'application/pdf');

// ---------- Page reading ----------

const STRIP = [0.08, 0, 0, 0.12], CULTURE = [0.10, 0, 0.55, 0.10], WORD = [0.11, 0, 0.05, 0.10], ARTICLE = [0.06, 0.06, 0.16, 0], BAR = [0, 0, 0, 0.70];
const area = r => (r[2] - r[0]) * (r[3] - r[1]);
const near = (a, b, d = 0.02) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= d);
const inside = (r, x, y, pad = 1) => x >= r[0] - pad && x <= r[2] + pad && y >= r[1] - pad && y <= r[3] + pad;
const overlaps = (a, b, pad = 0) => a[0] < b[2] + pad && b[0] < a[2] + pad && a[1] < b[3] + pad && b[1] < a[3] + pad;
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

function pathBounds(p, m) {
  let r = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x, y) => { const X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5]; r = [Math.min(r[0], X), Math.min(r[1], Y), Math.max(r[2], X), Math.max(r[3], Y)]; };
  p.walk({ moveTo: add, lineTo: add, curveTo: (a, b, c, d, e, f) => { add(a, b); add(c, d); add(e, f); }, closePath() {} });
  return r;
}

// Characters grouped in lines; a line is cut where a gap wider than 12 pt separates two columns.
function readPage(page) {
  const lines = [], images = [], groups = [];
  let chars = null;
  // inhibit-spaces: MuPDF otherwise adds a space of its own wherever a glyph starts further on than the font's
  // width table says. In Proverbs–Song of Songs (pdf pages ~1011–1090) the capitals of the notes' font have
  // narrow widths, which made "T he", "L ev.", "R om.", "O ne"; the spaces printed in the PDF are kept.
  // Freed at once: MuPDF keeps its pages in WASM memory (4 GB at most), which a whole-Bible scan fills.
  const stext = page.toStructuredText('preserve-whitespace,preserve-images,inhibit-spaces');
  stext.walk({
    onImageBlock(bbox) { images.push(bbox); },
    beginLine() { chars = []; },
    onChar(c, origin, font, size, quad, color) {
      const name = font.getName().replace(/^\w+\+/, '');
      chars.push({ c, x: origin[0], y: origin[1], x1: Math.max(quad[2], quad[6]), top: Math.min(quad[1], quad[3]), size, font: name,
        es: /Esprit/.test(name), bold: /Bold|Semibold|Black/.test(name), italic: /It/.test(name), medium: /Medium/.test(name),
        blue: !!color && color[2] > 0.45 && color[0] < 0.2, white: !!color && color.every(v => v > 0.9) });
    },
    endLine() {
      let cur = [];
      for (const ch of chars) {
        if (cur.length && ch.x - cur.at(-1).x1 > 12) { push(cur); cur = []; }
        cur.push(ch);
      }
      if (cur.length) push(cur);
    }
  });
  stext.destroy();
  // MuPDF can return each word of a justified line as a line of its own (Ex. 2, pdf page 130: "bordered", "by",
  // "the", "Sahara"); read apart, the words right of a box's middle were taken for a second column.
  // Words on the same baseline, closer than the 12 pt of a column gap, are one line when the first ends in its
  // space; a table cell ends without one (Acts 13, "Formal religious training" beside "A disciple of Christ").
  function push(cs) {
    const last = groups.at(-1)?.at(-1);
    if (last && /\s/.test(last.c) && Math.abs(cs[0].y - last.y) < 0.5 && cs[0].x - last.x1 >= -1 && cs[0].x - last.x1 <= 12) groups.at(-1).push(...cs);
    else groups.push(cs);
  }
  for (const g of groups) lines.push(makeLine(g));
  // A fill is only what its clip lets through: the sea of a vector map is drawn far wider than the map
  // (Acts 21, pdf page 1814; Rev. 2, page 2107) and, unclipped, would cover the notes and verses beside it.
  const fills = [], strokes = [], clips = [[-Infinity, -Infinity, Infinity, Infinity]];
  const clip = r => { const c = clips.at(-1); clips.push([Math.max(c[0], r[0]), Math.max(c[1], r[1]), Math.min(c[2], r[2]), Math.min(c[3], r[3])]); };
  const keep = () => clips.push(clips.at(-1));
  // A soft mask is a clip too: what is drawn after endMask shows only inside its area, until the popClip that ends
  // it. Left out, that popClip took off the clip of the map instead, and a sea fill of "Ptolemies and Seleucids"
  // (Dan. 11, pdf page 1405) ran up over vv. 2–6 and their notes. What is drawn to make the mask is not a fill.
  const masks = [];
  page.run(new mupdf.Device({
    fillPath(p, evenOdd, ctm, cs, color) {
      if (masks.length) return;
      const b = pathBounds(p, ctm), c = clips.at(-1);
      const r = [Math.max(b[0], c[0]), Math.max(b[1], c[1]), Math.min(b[2], c[2]), Math.min(b[3], c[3])];
      if (r[2] > r[0] && r[3] > r[1] && (r[2] - r[0]) * (r[3] - r[1]) > 400) fills.push({ r, color: color.map(v => +v.toFixed(2)) });
    },
    strokePath(p, stroke, ctm) {
      if (masks.length) return;
      const b = pathBounds(p, ctm), c = clips.at(-1);
      const r = [Math.max(b[0], c[0]), Math.max(b[1], c[1]), Math.min(b[2], c[2]), Math.min(b[3], c[3])];
      if (r[2] - r[0] > 100 && r[3] - r[1] > 40) strokes.push(r);
    },
    clipPath(p, evenOdd, ctm) { clip(pathBounds(p, ctm)); },
    clipStrokePath(p, stroke, ctm) { clip(pathBounds(p, ctm)); },
    clipImageMask(image, m) { const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]], ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]]; clip([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]); },
    clipText: keep, clipStrokeText: keep,
    beginMask(area) { masks.push(area); },
    endMask() { clip(masks.pop()); },
    popClip() { if (clips.length > 1) clips.pop(); }
  }), mupdf.Matrix.identity);
  const [, , width, height] = page.getBounds();
  return { lines: lines.filter(l => l.text.trim()), images, fills, strokes, width, height };
}

function makeLine(chars) {
  const visible = chars.filter(c => c.c.trim());
  const sizes = visible.map(c => c.size).sort((a, b) => a - b);
  const share = f => visible.filter(f).length / (visible.length || 1);
  // textSize leaves out small capitals (lowercase letters and their full stops set smaller than the line's
  // capitals and figures): a note's last line "681 b.c." (Is. 37:38, pdf page 1144) has a median of 5.4 pt and was
  // read as the reference column. Small italic reference letters are left out too, which keeps that column at ~6 pt.
  const full = Math.max(0, ...visible.filter(c => !/[a-z.]/.test(c.c)).map(c => c.size));
  const body = visible.filter(c => !(/[a-z.]/.test(c.c) && c.size < 0.85 * full)).map(c => c.size).sort((a, b) => a - b);
  return { chars, text: chars.map(c => c.c).join(''), x0: Math.min(...chars.map(c => c.x)), x1: Math.max(...chars.map(c => c.x1)),
    y: Math.max(...chars.map(c => c.y)), top: Math.min(...visible.map(c => c.top)), size: sizes[sizes.length >> 1] || 0, max: sizes.at(-1) || 0,
    textSize: body[body.length >> 1] || sizes[sizes.length >> 1] || 0,
    es: share(c => c.es) > 0.5, gotham: share(c => /Gotham/.test(c.font)) > 0.5, bold: share(c => c.bold) > 0.5, white: share(c => c.white) > 0.5 };
}

// ---------- Text helpers ----------

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const words = new Set();           // every word printed whole, for joining the words cut by a hyphen
const learn = s => { for (const w of s.replace(/\u00AD/g, '').toLowerCase().match(/[a-z’']+(?:-[a-z’']+)*/g) || []) words.add(w); };

// A run of characters as HTML: bold and italic kept.
function charsHtml(chars) {
  let out = '', open = '';
  for (const ch of chars) {
    const want = ch.c.trim() ? (ch.bold ? 'strong' : ch.italic ? 'em' : '') : open;
    if (want !== open) { out += (open ? `</${open}>` : '') + (want ? `<${want}>` : ''); open = want; }
    out += esc(ch.c);
  }
  return out + (open ? `</${open}>` : '');
}

// Joins a line to the text before it. A soft hyphen (U+00AD) at the end joins without a space; a word cut by a
// real hyphen is put back together unless the hyphenated form is the one printed elsewhere ("Beer-sheba").
// The line can end in a space after its hyphen ("Jebu- " / "sites", Gen. 15:21; "Obed- " / "Edom", 2 Sam. 6:12): it
// was joined with a space, in 61 places. A capital after the hyphen keeps it ("Obed-Edom", "Tiglath-Pileser"); a
// suspended hyphen before a short word keeps its space ("the mid- to late fifteenth century", Ex. 2:8).
function joinLine(text, next) {
  next = next.trimStart();
  if (!text) return next;
  if (!next) return text;
  if (/\u00AD(<\/\w+>)?$/.test(text)) return text.replace(/\u00AD(<\/\w+>)?$/, '$1') + next;
  const m = text.match(/([A-Za-z’']+)-(<\/\w+>)?\s*$/);
  const right = next.replace(/^<\w+>/, '').match(/^[A-Za-z’']+/);
  if (m && right) {
    const whole = (m[1] + right[0]).toLowerCase(), hyphened = (m[1] + '-' + right[0]).toLowerCase();
    const bare = text.replace(/\s+$/, '');
    if (/^[A-Z]/.test(right[0])) return bare + next;
    if (/^(to|and|or|through)$/.test(right[0]) && !words.has(whole) && !words.has(hyphened)) return bare + ' ' + next;
    // with a space after it the hyphen is the word's own unless only the joined word is printed elsewhere
    // ("thirty- " / "seventh", Jer. 52:31; "fortune- " / "telling", Acts 16:16)
    const keep = bare !== text ? !(words.has(whole) && !words.has(hyphened)) : words.has(hyphened) && !words.has(whole);
    return bare.replace(/-(<\/\w+>)?$/, (_, tag) => (keep ? '-' : '') + (tag || '')) + next;
  }
  if (/[–—](<\/\w+>)?$/.test(text)) return text + next;
  return text.replace(/\s+$/, '') + ' ' + next;
}
// The opening quote of a poetry line hangs in the margin, a tab before the word ("\u201C\tEntreat"): no space is kept.
// Control characters are spacing in the PDF (a backspace before each "Selah" in Psalms, pdf page 873); \u0001\u2013\u0003
// are this importer's own markers (a reference letter's position, a verse number, a chapter number) and stay.
// A hyphen and a space inside one line ("Jebu- sites", Gen. 15:21; "man- drakes", Gen. 30:15; "God- With-Us",
// Is. 8:8; 17 books): the printed word is the joined one when only it is printed elsewhere, else the hyphened one; a
// suspended hyphen before a short word stays ("the mid- to late fifteenth century", Ex. 2:8). Figures: "Gen. 22:14- 16".
const mend = s => s.replace(/(\d)- (?=\d)/g, '$1-').replace(/([A-Za-z’']+)- (?=([A-Za-z’']+))/g, (all, a, b) => {
  if (/^(to|and|or|nor|through)$/.test(b)) return all;
  const whole = (a + b).toLowerCase(), hyphened = (a + '-' + b).toLowerCase();
  return /^[a-z]/.test(b) && words.has(whole) && !words.has(hyphened) ? a : a + '-';
});
const tidy = s => mend(s.replace(/\u00AD/g, '').replace(/[\u0004-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').replace(/([\u201C\u2018(])\s+(?=\p{L})/gu, '$1').replace(/\s+/g, ' ').replace(/([–—])\s+(\d)/g, '$1$2').replace(/\s+([,;:.!?)\]])/g, '$1')
  .replace(/<(strong|em)>(\s*)<\/\1>/g, '$2').replace(/<\/(strong|em)>(\s*)<\1>/g, '$2').replace(/ {2,}/g, ' ').replace(/ ([,;:.!?)\]])/g, '$1').trim());
const plain = html => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const slug = s => plain(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// ---------- References ----------

// "Ps. 33:6, 9; 104:20" -> [{ s, e, to: [[BOOK, c, [verses]]] }]; a reference without a book continues the previous one.
const REF = new RegExp(`(?:\\b(${BOOK_RE})\\.?\\s+)?(\\d{1,3}):(\\d{1,3}(?:\\s*[–-]\\s*\\d{1,3}(?![:\\d]))?(?:,\\s*\\d{1,3}(?:\\s*[–-]\\s*\\d{1,3})?(?![:\\d]))*)`, 'gi');
// After a parenthesis or the end of a sentence a reference without a book is again in the book of the note.
function findLinks(text, home) {
  const links = [];
  let book = home, last = 0;
  for (const m of text.matchAll(REF)) {
    if (/[()]|\.\s/.test(text.slice(last, m.index))) book = home;
    last = m.index + m[0].length;
    if (m[1]) book = byName.get(m[1].replace(/\s+/g, ' ').toUpperCase());
    const verses = [];
    for (const part of m[3].split(',')) {
      const [a, b = a] = part.split(/[–-]/).map(n => +n.trim());
      for (let v = a; v <= Math.min(b, a + 175); v++) verses.push(v);
    }
    links.push({ s: m.index, e: m.index + m[0].length, to: [[book, +m[2], verses]] });
  }
  return links;
}
// The verses a text cites, as "BOOK c:v" (a range keeps its first and last verse only).
const cites = (text, book) => [...new Set(findLinks(text, book).flatMap(l => l.to.map(([b, c, vs]) => `${b} ${c}:${vs[0]}${vs.length > 1 ? '-' + vs.at(-1) : ''}`)))];

// A note label: "12:5", "11:10–25", "12:1–3, 7", "6:8—10:1" -> { ref, from: "c:v", to: "c:v" }.
// The books of one chapter print the verse alone ("1, 2", "4"): it is read as chapter 1.
const ONE_CHAPTER = new Set(['OBA', 'PHM', '2JN', '3JN', 'JUD']);
function parseLabel(s, single = false) {
  if (single && /^\s*\d/.test(s) && !s.includes(':')) s = '1:' + s.trim();
  const m = s.trim().match(/^(\d+):(\d+)(?:\s*[–—-]\s*(\d+)(?::(\d+))?)?((?:,\s*\d+(?:\s*[–—-]\s*\d+)?)*)$/);
  if (!m) return null;
  const c = +m[1], v = +m[2];
  let to = m[4] ? `${m[3]}:${m[4]}` : m[3] ? `${c}:${m[3]}` : `${c}:${v}`;
  const extra = m[5].match(/\d+(?=\s*$)/);
  if (extra && +extra[0] > +to.split(':')[1] && to.startsWith(c + ':')) to = `${c}:${extra[0]}`;
  return { ref: s.trim().replace(/\s+/g, ''), from: `${c}:${v}`, to };
}

// ---------- Figures ----------

// The rectangles of the lines printed on a page that are not an insert's own: left out of its picture.
const lineBox = l => [l.x0 - 0.5, l.top - 0.5, l.x1 + 0.5, l.y + 0.5];
const notOwn = (P, x) => P.lines.filter(l => l.insert !== x).map(lineBox);

// skip: the text of the page left out of the picture. true: all of it. A cut-out photo in a culture box ("Tin",
// Ezek. 27, pdf page 1343) has an irregular edge, and its rectangle took in the ends of the box's lines and caption
// ("used", "than", "fied"); that text is already the box's own HTML and caption. A list of rectangles: the glyphs
// printed in them (the lines that are not the picture's own). A photo in a book introduction stands in the column of
// its text, and its rectangle took in the ends of the lines beside it (Gen., pdf page 37: "will for them. H",
// "sinfulness from"); a map keeps its labels. The clips are still passed on, so that popClip stays paired.
const DEVICE_CALLS = ['fillPath', 'strokePath', 'clipPath', 'clipStrokePath', 'clipText', 'clipStrokeText', 'ignoreText', 'fillShade', 'fillImage', 'fillImageMask',
  'clipImageMask', 'popClip', 'beginMask', 'endMask', 'beginGroup', 'endGroup', 'beginTile', 'endTile', 'beginLayer', 'endLayer'];
function renderClip(page, rect, scale, file, skip = null) {
  const box = [Math.floor(rect[0] * scale), Math.floor(rect[1] * scale), Math.ceil(rect[2] * scale), Math.ceil(rect[3] * scale)];
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, box, false);
  pix.clear(255);
  const draw = new mupdf.DrawDevice(mupdf.Matrix.scale(scale, scale), pix);
  skip = Array.isArray(skip) ? skip.filter(r => overlaps(r, rect)) : skip;
  let dev = draw;
  if (skip === true || skip?.length) {
    const calls = Object.fromEntries(DEVICE_CALLS.map(m => [m, (...a) => draw[m](...a)]));
    if (skip !== true) {
      // The text without the glyphs whose origin is in a skipped line; null when none is left.
      const keep = (text, m) => {
        const out = new mupdf.Text();
        let all = 0, kept = 0;
        text.walk({ showGlyph(font, trm, gid, uni, wmode) {
          all++;
          const x = m[0] * trm[4] + m[2] * trm[5] + m[4], y = m[1] * trm[4] + m[3] * trm[5] + m[5];
          if (!skip.some(r => inside(r, x, y, 0.5))) { out.showGlyph(font, trm, gid, uni, wmode); kept++; }
        } });
        return kept === all ? text : kept ? out : null;
      };
      calls.fillText = (text, m, ...a) => { const t = keep(text, m); if (t) draw.fillText(t, m, ...a); };
      calls.strokeText = (text, st, m, ...a) => { const t = keep(text, m); if (t) draw.strokeText(t, st, m, ...a); };
    }
    dev = new mupdf.Device(calls);
  }
  page.run(dev, mupdf.Matrix.identity);
  dev.close();
  if (dev !== draw) draw.close();
  if (!textOnly) fs.writeFileSync(path.join(imageDir, file), pix.asJPEG(80));
  return { w: box[2] - box[0], h: box[3] - box[1] };
}

// The inserts of a page: coloured boxes (culture notes, word studies, charts) and images (maps, pictures).
function inserts(P, intro = false) {
  const list = [];
  // A tinted block holding only reference-column text is the column itself, run on beside its narrow strip
  // when the page is full (Rom. 1, pdf page 1831), not a chart.
  const refsOnly = r => {
    const ls = P.lines.filter(l => inside(r, (l.x0 + l.x1) / 2, (l.top + l.y) / 2));
    return ls.length && ls.every(l => !l.es && !l.gotham && l.size < 6.6);
  };
  for (const f of [...P.fills].sort((a, b) => area(b.r) - area(a.r))) {
    const w = f.r[2] - f.r[0], h = f.r[3] - f.r[1];
    // A fill running far off the page is clipped artwork, not a box (Rev. 2, pdf page 2107: x from -162, over vv. 8-10);
    // the articles bleed only a few points past the edge.
    if (f.r[0] < -20 || f.r[2] > P.width + 20) continue;
    // An article can fill most of the page ("The Signs of Jesus in the Gospel of John", John 9, pdf page 1741: 76%).
    if (w < 100 || h < 40 || area(f.r) > P.width * P.height * (near(f.color, ARTICLE) ? 0.9 : 0.7) || f.color.every(v => v < 0.03) || f.color.every(v => v > 0.97) || near(f.color, STRIP) && (w < 120 || h < 60 || refsOnly(f.r))) continue;
    list.push({ kind: near(f.color, CULTURE) ? 'culture' : near(f.color, WORD) ? 'word' : near(f.color, ARTICLE) ? 'article' : 'chart', r: f.r });
  }
  // A chart drawn as stacked bands of one width: the thin ones (a header row, a line of introduction) join the box
  // they touch, one after another up to the title bar ("A Chronology of the Second Year of the Exodus", Num. 10,
  // pdf page 265: title 47–79, introduction 79–101, header 101–115, body 115–283).
  const thin = P.fills.filter(f => f.r[3] - f.r[1] < 40 && f.r[2] - f.r[0] >= 100 && !f.color.every(v => v > 0.97));
  for (let grown = true; grown;) {
    grown = false;
    for (const x of list) for (const f of thin) {
      if (Math.abs(f.r[0] - x.r[0]) > 2 || Math.abs(f.r[2] - x.r[2]) > 2 || !overlaps(x.r, f.r, 1)) continue;
      const u = union(x.r, f.r);
      if (u.some((v, i) => v !== x.r[i])) { x.r = u; grown = true; }
    }
  }
  for (const r of P.images) if ((r[2] - r[0]) * (r[3] - r[1]) > 2500 && r[3] - r[1] > 30) list.push({ kind: 'figure', r: [...r] });
  for (const bar of P.fills.filter(f => near(f.color, BAR, 0.05))) {
    const i = list.findIndex(x => overlaps(x.r, bar.r, 2));
    if (i < 0) continue;
    const x = list[i];
    // An article in a white frame under the bar ("Capernaum Synagogue", Luke 4, pdf page 1664; "Roman Damascus", Acts 9,
    // page 1790): a picture, then two columns of text (8.2 and 7.3 pt) that the picture's rectangle runs over. Read
    // as a picture, the text was lost but for the lines cut in the picture. Prose lines, not a map's labels, make it one.
    const frame = x.kind === 'figure' && P.strokes.find(s => Math.abs(s[0] - bar.r[0]) < 2 && Math.abs(s[2] - bar.r[2]) < 2 && s[1] >= bar.r[1] - 2 && s[1] <= bar.r[3] + 2 && s[3] > x.r[3] + 20);
    const prose = frame ? P.lines.filter(l => inside(frame, (l.x0 + l.x1) / 2, (l.top + l.y) / 2) && !l.gotham && !l.es && l.size >= 7 && l.size < 8.6 && l.text.trim().length > 25) : [];
    // (in an introduction the box is pictured whole, its text beside the map: "Corinth in the Time of Paul", pdf page 1862)
    const top = Math.min(...prose.map(l => l.top));
    if (!intro && prose.length >= 3 && top > bar.r[3] + 100) {
      Object.assign(x, { kind: 'article', framed: true, pics: [[x.r[0], bar.r[3], x.r[2], Math.min(x.r[3], top - 2)]], r: union(union(x.r, bar.r), frame) });
    } else x.r = union(x.r, bar.r);
  }
  // Overlapping inserts become one: a picture inside a box stays a picture of that box.
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      if (!overlaps(list[i].r, list[j].r, 1)) continue;
      // (a framed article takes in the tinted areas of its picture: Luke 4, pdf page 1664)
      const [keep, drop] = list[j].framed || list[i].kind === 'figure' && !list[i].framed ? [list[j], list[i]] : [list[i], list[j]];
      // (the pictures laid over a framed article's picture are part of it)
      if (drop.kind === 'figure' && keep.kind !== 'figure' && !(keep.framed && keep.pics.some(p => overlaps(p, drop.r)))) keep.pics = [...keep.pics || [], drop.r];
      keep.r = union(keep.r, drop.r);
      list.splice(list.indexOf(drop), 1);
      merged = true;
      break outer;
    }
  }
  return list.map(x => ({ ...x, r: [Math.max(x.r[0], 20), Math.max(x.r[1], 40), Math.min(x.r[2], P.width - 15), Math.min(x.r[3], P.height - 15)], lines: [], caption: [], credit: [] }));
}

// The chapter an insert not tied to a verse is shown with ("Informații suplimentare"): the chapter being read
// where the insert is printed, in reading order (left column, then right; a full-width insert by its top edge).
// Page 49 of the PDF ends Genesis 5 and starts 6; "Ages of the Patriarchs", at the top, goes with chapter 5.
// start: the chapter read at the top of the page; starts: the chapters that begin on it, [{ c, col, y }].
// The user's own placements, which win over the rule: "<BOOK> <pdf page>" -> chapter. Each was an insert on a page
// that ends one chapter and starts the next, whose subject and citations belong with the next one.
const PLACED = {
  'NUM 300': 31,    // Gold: the Midianite spoil (31:50); the box's centre is in the column that starts ch. 32
  '2CH 728': 12,    // Shishak: his invasion is 2 Chr. 12 (cites 1 Kin. 14:25); the column rule would give 13
  'ISA 1096': 5,    // Grapes and Vineyards: full width at the top, cites 5:2 (the song of the vineyard)
  'ISA 1110': 13,   // The Festivals of Babylon: right column, wider than it; the left column starts ch. 13
  'ISA 1116': 17,   // Damascus: full width at the top, cites 17:1 (the burden against Damascus)
  'JER 1215': 9,    // "Sin Is Sin": full width at the bottom, under ch. 10:1–2; cites 9:25–26
  'JER 1231': 19,   // The Valley of Slaughter: full width, under ch. 20:1–6; cites 19:6–14 (Topheth)
  'JER 1252': 31,   // The New Covenant: full width at the bottom, under ch. 32:1–3; cites 31:34
  'EZK 1343': 27,   // Tin: full width at the top, over 26:20 and the start of ch. 27; cites 27:12 (Tarshish's tin)
  'HOS 1419': 6,    // The Morning Dew: top of the left column (5:11–13); ch. 6 starts on the right; cites 6:4
  'JON 1463': 3,    // Nineveh: full width at the top, over 2:5–10 and the start of ch. 3 ("Jonah Preaches at Nineveh"); no Jonah verse cited
  'MIC 1475': 1,    // Nations and Cities In Micah: map atop the page of ch. 6, no verse cited; its towns are those of 1:10–15 (user's choice, topic)
  'MAL 1525': 1,    // Blemished Sacrifices: full width at the bottom, under 1:12–2:5; no verse cited; the flawed offerings of 1:7–14 (user's choice, topic)
};
// Tables set in body-sized type whose fill has the culture notes' olive, so they read as a culture box and their
// cells run together; the user chose to picture them like a chart: "<BOOK> <pdf page>". The 13 older ones (LEV 219,
// JDG 436, ACT 1797, 2CO 1896…; no "Bible Times & Culture Notes" label either) stay text: they are translated.
const PICTURED = new Set([
  'EZK 1360',       // The Visions of Ezekiel: Vision | Reference | Significance
  'AMO 1447',       // Pagan Gods of Bible Times: Pagan God | Description | Reference (cells 7 pt, past the size test)
]);
function insertChapter(start, starts, insert, P) {
  // The column is the one holding the box's centre: a right-column box often starts over the reference column, left of
  // the middle of the page ("The Potter's Wheel", Jer. 18, pdf page 1228: x 208–428 on a 459-pt page).
  const [x0, y0, x1] = insert.r, wide = x1 - x0 > P.width * 0.6, col = (x0 + x1) / 2 > P.width / 2 ? 1 : 0;
  const before = starts.filter(s => wide ? s.y < y0 : s.col < col || s.col === col && s.y < y0);
  return before.length ? Math.max(...before.map(s => s.c)) : start;
}

// ---------- Pass 1: find the books, read their pages ----------

const header = l => l.gotham && l.y < 45 && l.size < 9;
// The title prints the name alone ("Corinthians"); the ordinal is in the line above ("The First Epistle of … to the").
// An ordinal that makes no book name ("The First Book of Moses" over "Genesis") is ignored.
const ORDINAL = { FIRST: '1 ', SECOND: '2 ', THIRD: '3 ' };
const titleOf = P => {
  const l = P.lines.find(l => l.gotham && l.max > 30);
  if (!l) return;
  const name = l.text.trim().toUpperCase().replace(/^THE\s+/, '');   // "THE ACTS", "THE REVELATION"
  const above = P.lines.filter(s => s.gotham && s !== l && s.y < l.y && l.top - s.y < 20).at(-1);
  const ord = above?.text.toUpperCase().match(/\b(FIRST|SECOND|THIRD)\b/);
  return ord && byName.get(ORDINAL[ord[1]] + name) || byName.get(name);
};
const bookPages = new Map();       // BOOK -> [pdf page index]
// Pages printed between two books that belong with the next one, pictured under its chapter 1: the "Harmony of the
// Gospels" (pdf pages 1534–1540, its own running header) after Malachi goes with Matthew (user's choice).
const PREFACE = { MAT: [] };
let current = null;
for (let pn = 0; pn < doc.countPages(); pn++) {
  const page = doc.loadPage(pn), P = readPage(page);
  page.destroy();
  const t = titleOf(P);
  if (P.lines.some(l => header(l) && /HARMONY OF THE GOSPELS/.test(l.text))) { PREFACE.MAT.push({ pn, P }); continue; }
  // The title page of a Testament ("The NEW TESTAMENT", pdf page 1532) belongs to no book.
  if (!t && P.lines.some(l => l.gotham && l.max > 30 && /TESTAMENT/i.test(l.text))) continue;
  if (t) current = t;
  if (P.lines.some(l => /^\s*CONCORDANCE/.test(l.text) && l.gotham)) break;
  // After Revelation come the articles ("Table of Monies, Weights, and Measures"): the first running header
  // that no longer names Revelation ends the Bible.
  if (current === 'REV' && !t && P.lines.some(l => header(l) && /\p{L}{3}/u.test(l.text) && !/REVELATION/.test(l.text))) break;
  if (!current) continue;
  if (only.length && !only.includes(current)) { if (only.every(b => bookPages.has(b))) break; continue; }
  (bookPages.get(current) || bookPages.set(current, []).get(current)).push({ pn, P });
  for (const l of P.lines) learn(l.text);
}
if (!bookPages.size) { console.error('No book found.'); process.exit(1); }

// ---------- Pass 2: each book ----------

fs.mkdirSync(imageDir, { recursive: true });
const readJson = (f, d) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d;
const text = readJson(path.join(outDir, 'text.json'), {});
const notes = readJson(path.join(outDir, 'notes.json'), {});
const index = readJson(path.join(studyDir, 'index.json'), { items: {}, verses: {} });
const warnings = [];

for (const [book, pages] of bookPages) {
  if (!textOnly) for (const f of fs.readdirSync(imageDir)) if (f.startsWith(book + '-')) fs.rmSync(path.join(imageDir, f));
  for (const k of Object.keys(notes)) if (k.startsWith(book + ' ')) delete notes[k];
  if (!textOnly) for (const [id, item] of Object.entries(index.items)) if (item.b === book) delete index.items[id];
  const verses = (text[book] = []), study = {}, extra = { intro: null, chapters: {} };
  const ids = new Set();
  const uid = base => { let id = base, n = 1; while (ids.has(id)) id = `${base}~${++n}`; ids.add(id); return id; };
  const record = (id, entry) => { if (!textOnly) index.items[id] = { b: book, ...entry }; };

  // Streams over the whole book: verse characters, note lines, the reference entries of each page.
  let chapter = 0, verse = 0, buf = null, drop = '';
  const marks = {};                // "c:v" -> [{ m, pos, after, pn }]
  const entries = {};              // pn -> marker -> [entry text]
  let note = null;
  const noteList = [];
  const intro = { title: '', sub: '', parts: [], side: [], figures: [] };   // side: the timeline at the page edge
  let introDone = false;

  const flush = () => {
    if (!buf || !chapter) return;
    const t = tidy(buf.text);
    const ch = (verses[chapter - 1] ||= []);
    if (ch[verse - 1] != null) warnings.push(`${book} ${chapter}:${verse} printed twice`);
    ch[verse - 1] = t;
    marks[`${chapter}:${verse}`] = buf.marks.map(({ m, pos, after, pn }) => {
      const at = tidy(buf.text.slice(0, pos) + '\u0001').length - 1;
      return { m, pn, at: after ? at : at + t.slice(at).match(/^\s*[\p{L}’'-]*/u)[0].length };
    });
    buf = null;
  };
  const startVerse = v => { flush(); verse = v; buf = { text: '', marks: [] }; };

  let page = null;
  for (const { pn, P } of pages) {
    page?.destroy();
    page = doc.loadPage(pn);
    const head = P.lines.find(header);
    const printed = head && +(head.text.match(/(?:^\s*(\d+)\s*\|)|(?:\|\s*(\d+)\s*$)/) || []).slice(1).find(Boolean);
    const lines = P.lines.filter(l => !header(l));
    const startChapter = chapter || 1, starts = [];
    const firstChapter = lines.some(l => l.es && l.max > 20);
    const isIntro = !introDone && !firstChapter;
    if (firstChapter) introDone = true;
    // In the introduction only the pictures are inserts; its text (Myriad, 8.5 pt and more) is never part of one.
    // The labels of a map are in the map's own font (Garamond, 10 pt: "SAMSON", "M e d i t e r r a n e a n", Judg.,
    // pdf page 411) and stay with the picture.
    // A tinted background can be read as one box holding the page's pictures (Lam., pdf page 1289: the bands behind
    // the introduction hold the sarcophagus of Ahiram); there each picture is a figure of its own, except the title
    // banner at the top edge of the page.
    const ins = isIntro
      ? inserts(P, true).flatMap(x => x.kind === 'figure' ? [x] : (x.pics || [])
        // a picture lying inside another is part of it (label plates on the plan of Philippi, pdf page 1938)
        .filter((r, i, all) => r[1] > 60 && !all.some((o, j) => j !== i && o[0] <= r[0] + 2 && o[1] <= r[1] + 2 && o[2] >= r[2] - 2 && o[3] >= r[3] - 2 && (o[2] - o[0]) * (o[3] - o[1]) > (r[2] - r[0]) * (r[3] - r[1])))
        .map(r => ({ kind: 'figure', r: [...r], lines: [], caption: [], credit: [] })))
      : inserts(P);
    for (const l of lines) {
      const cx = (l.x0 + l.x1) / 2, cy = (l.top + l.y) / 2;
      // (a label printed on a picture in the text's own font stays with the picture: "Acropolis", Phil., pdf page 1938)
      const introText = isIntro && !l.gotham && l.size >= 8.5 && l.chars.some(c => c.c.trim() && /Myriad/.test(c.font)) && !ins.some(x => inside(x.r, cx, cy));
      l.insert = introText ? null : ins.find(x => inside(x.r, cx, cy));
      if (l.insert) l.insert.lines.push(l);
    }
    // Captions and credits printed under or beside a picture.
    // A line that starts at the same x as the caption line just above it, right under it, goes on that caption: a short
    // last line or a credit can end far from the picture (Josh., pdf page 367: "to meet Joshua at Gilgal (Josh. 9:4).")
    // or fall past the 40 pt reach under a long caption (Lam., pdf page 1290: "© William D. Mounce").
    let last = null;
    const attach = (l, x) => { l.insert = x; (l.gotham ? x.caption : x.credit).push(l); last = l; };
    for (const l of lines.filter(l => !l.insert && (l.gotham && l.size < 7.5 || l.es && l.size < 7 && !l.chars.some(c => c.size > 8)))) {
      if (last && Math.abs(l.x0 - last.x0) < 2 && l.top - last.y > -1 && l.top - last.y < 12) { attach(l, last.insert); continue; }
      const x = ins.filter(i => i.kind !== 'word').sort((a, b) => Math.abs(l.top - a.r[3]) - Math.abs(l.top - b.r[3]))[0];
      if (x && l.top - x.r[3] < 40 && l.top > x.r[1] - 10 && l.x0 < x.r[2] + 4 && l.x1 > x.r[0] - 4) { attach(l, x); continue; }
      // In an introduction a caption may stand beside its picture, level with it (Jer., pdf page 1194: the brick of
      // Nebuchadnezzar, caption and credit to its left). Chapter pages are left alone: beside a picture there is the
      // reference column.
      const side = isIntro && ins.find(i => l.top > i.r[1] - 4 && l.y < i.r[3] + 4 && (i.r[0] - l.x1 > -2 && i.r[0] - l.x1 < 30 || l.x0 - i.r[2] > -2 && l.x0 - i.r[2] < 30));
      if (side) attach(l, side);
    }
    const byCol = (list, rows = false) => {
      if (!list.length) return [];
      const mid = (Math.min(...list.map(l => l.x0)) + Math.max(...list.map(l => l.x1))) / 2;
      // A chapter number (or drop cap) is read from the visible top of its figure (baseline less the cap height): the
      // top of its glyph box takes in the font's ascent and can reach above the last line of the chapter before
      // (1 Pet. 1:25 → 2:1, pdf page 2058: "pel was preached to you." was read after the "2").
      for (const l of list) { l.col = l.x0 >= mid - 2 ? 1 : 0; l.key = l.max > 20 ? l.y - 0.72 * l.max - 0.5 : l.y; }
      list.sort((a, b) => a.col - b.col || a.key - b.key || a.x0 - b.x0);
      if (!rows) return list;
      // In the Bible text, pieces of one printed row whose baselines differ by a fraction of a point are one row, read
      // left to right (1 Chr. 1:21–22, pdf page 668: "Diklah," and "²²Ebal, Abimael, Sheba," were read in reverse).
      // Tables in inserts keep the plain order their translations were made from.
      let row = null;
      for (const l of list) { if (!row || row.col !== l.col || l.key - row.key >= 1) row = l; l.row = row.key; }
      return list.sort((a, b) => a.col - b.col || a.row - b.row || a.x0 - b.x0);
    };

    if (isIntro) {
      // The title page and the introduction: headings (Gotham bold) and paragraphs (Myriad).
      for (const l of lines.filter(l => l.gotham && !l.bold && l.size > 10)) {
        if (l.max > 30) intro.title = l.text.trim(); else intro.sub = l.text.trim();
        if (l.insert) l.insert.lines.splice(l.insert.lines.indexOf(l), 1);
        l.insert = 'title';
      }
      // One text column (wrapped around the pictures) and, at the right edge, the timeline: read apart, the
      // timeline after the text of its page. A line opening with an outline mark ("II.", "B.") or a bold date
      // starts its own paragraph.
      const free = lines.filter(l => !l.insert).sort((a, b) => a.y - b.y || a.x0 - b.x0);
      // A narrow column beside a picture can start near the timeline's edge; the indented first line of its paragraph
      // then passes it ("When God establishes a bind-", x 321, over "ing relationship", x 309: Hos., pdf page 1412),
      // and was read with the timeline. Such a line has, right under it, a line 4–20 pt further left.
      const indented = l => free.some(n => n.y > l.y && n.y - l.y < l.size * 1.6 && l.x0 - n.x0 > 4 && l.x0 - n.x0 < 20);
      // The timeline is printed on narrow white cards; where it stands further left (x 290 of 459, under 0.68: Amos,
      // pdf page 1439) its lines were read into the outline beside it. A line on such a card is timeline wherever it is.
      const paper = c => c.length === 4 ? c.every(v => v < 0.03) : c.every(v => v > 0.97);
      const cards = P.fills.filter(f => paper(f.color) && f.r[2] - f.r[0] < P.width * 0.3);
      const onCard = l => cards.some(f => l.x0 >= f.r[0] - 1 && l.x0 < f.r[2] && l.y > f.r[1] && l.y < f.r[3]);
      const side = free.filter(l => l.x0 > P.width * 0.68 && !indented(l) || onCard(l)), main = free.filter(l => !side.includes(l));
      const margin = Math.min(...main.map(l => l.x0));
      for (const [list, parts] of [[main, intro.parts], [side, intro.side]]) {
        let prev = null;
        for (const l of list) {
          const html = charsHtml(l.chars);
          if (l.gotham && l.bold) parts.push({ h: html });
          else {
            const lead = l.chars.filter(c => c.c.trim()).slice(0, 3);
            const mark = /^\s*(?:[IVX]+|[A-Z])\.\s/.test(l.text) || lead.length && lead.every(c => c.bold);
            // Indented from the margin, or, in a narrow column beside a picture, from the lines above and below it, after
            // a line that ends a sentence (in a numbered list a turnover can be indented too: 1 Sam., "who typically
            // assassinated" / "the former king").
            const indent = prev && (l.x0 - margin > 4 && l.x0 - margin < 20 && prev.x0 - margin < 2
              || indented(l) && l.x0 - prev.x0 > 4 && /[.!?:”’)]\s*$/.test(prev.text));
            const gap = prev && l.y - prev.y > l.size * 2.2;
            if (!parts.length || parts.at(-1).h != null || mark || indent || gap) parts.push({ p: [] });
            parts.at(-1).p.push(html);
          }
          prev = l;
        }
      }
    } else {
      // Verses.
      // A turnover holding only small capitals ("LORD?": L 9 pt, ORD 6 pt) is a verse line too, though its median size is small.
      // A cross-reference letter before it is still such a line ("ʲLORD.", Lam. 3:66, pdf page 1298).
      const smallCaps = l => l.max >= 8.5 && l.chars.every(c => !c.c.trim() || c.size >= 8.5 || /[A-Z]/.test(c.c) || c.size < 7.5 && c.italic && /[a-z0-9]/.test(c.c));
      // Psalms: each psalm opens with a bold "PSALM 3" line (no chapter number), its title in 8 pt (left out, as in
      // VDCC, whose verse 1 is the first line of the psalm) and a 23 pt initial for the first letter (pdf page 873).
      const psalm = l => l.es && l.bold && l.max < 20 && /^\s*PSALM \d+\s*$/.test(l.text);
      // A verse number standing alone at the margin, beside an indented turnover (Ps. 96:13, pdf page 964: "13" beside
      // "before the LORD", more than 12 pt away, so read as a line of its own).
      const loneNumber = l => l.es && /^\s*\d+\s*$/.test(l.text) && l.chars.every(c => !c.c.trim() || c.medium && c.size < 7.5);
      for (const l of byCol(lines.filter(l => !l.insert && l.es && (l.size >= 8.5 || smallCaps(l) || loneNumber(l)) && (!(l.bold && l.max < 20) || psalm(l))), true)) {
        if (psalm(l)) { flush(); chapter = +l.text.match(/\d+/)[0]; startVerse(1); continue; }
        let s = '';
        for (const ch of l.chars) {
          if (ch.size > 40) { flush(); chapter = chapter + 1 || 1; drop = ch.c; startVerse(1); continue; }
          if (ch.size > 15 && /\p{L}/u.test(ch.c)) { drop = ch.c; continue; }   // a psalm's initial
          if (ch.size > 15) {
            if (/\d/.test(ch.c)) { if (!s.startsWith('\u0003')) { if (buf) buf.text = joinLine(buf.text, s); flush(); s = '\u0003'; } s += ch.c; }
            continue;
          }
          if (s.startsWith('\u0003')) { chapter = +s.slice(1); s = ''; startVerse(1); }
          if (ch.size < 7.5 && ch.medium && /\d/.test(ch.c)) {
            if (!s.startsWith('\u0002')) { if (buf) buf.text = joinLine(buf.text, s); s = '\u0002'; }
            s += ch.c;
            continue;
          }
          if (s.startsWith('\u0002')) { const v = +s.slice(1); if (v !== verse + 1) warnings.push(`${book} ${chapter}: verse ${v} after ${verse} (pdf page ${pn + 1})`); startVerse(v); s = ''; }
          if (ch.size < 7.5 && ch.italic && /[a-z0-9]/.test(ch.c)) {
            if (!buf) continue;
            buf.text = joinLine(buf.text, s); s = '';
            buf.marks.push({ m: ch.c, pos: buf.text.replace(/\s+$/, '').length, after: /\S$/.test(buf.text), pn });
            continue;
          }
          if (drop && ch.c.trim()) { s += drop; drop = ''; }
          s += ch.c;
        }
        if (s.startsWith('\u0003')) { chapter = +s.slice(1); startVerse(1); s = ''; }
        if (s.startsWith('\u0002')) { startVerse(+s.slice(1)); s = ''; }
        if (buf) buf.text = joinLine(buf.text, s);
        if (l.max > 20) starts.push({ c: chapter, col: l.col, y: l.top });   // a chapter number, or the drop cap of chapter 1
      }
      // The reference column: a bold verse number, then entries opened by a very small italic letter or number.
      // Where the column runs on into a wide block beside its narrow strip, the strip is read first, then the block.
      let entry = null;
      const refLines = lines.filter(l => !l.insert && !l.es && !l.gotham && l.textSize < 6.6);
      const left = Math.min(...refLines.map(l => l.x0)), runOn = l => l.x0 > left + 30;
      // The heading "CHAPTER 13" closes the entry above it; its word was appended to that entry ("i Is. 47:3 CHAPTER",
      // 748 entries in GEN–ISA and the NT), its number already ended it.
      for (const l of [...byCol(refLines.filter(l => !runOn(l))), ...byCol(refLines.filter(runOn))]) {
        for (let i = 0; i < l.chars.length; i++) {
          const ch = l.chars[i];
          if (ch.c === 'C' && /^CHAPTER\s*\d/.test(l.chars.slice(i, i + 10).map(c => c.c).join(''))) { entry = null; i += 6; continue; }
          // A small capital of an italic gloss ("Lit. hand with which the LORD", Ex. 14:31) is as small and italic as a
          // letter that opens an entry: after a capital or another small capital it is the word's ("ORD"). Read as
          // letters, "o", "r", "d" opened empty entries that took the place of the real ones (20 verses) and the gloss
          // ended in "the L" (44).
          const before = l.chars[i - 1];
          if (ch.size < 5 && /[a-z]/.test(ch.c) && before && (before.sc || /[A-Z]/.test(before.c) && before.size >= 5)) {
            ch.sc = true;
            if (entry) entry.text += ch.c.toUpperCase();
            continue;
          }
          if (ch.size < 5 && ch.italic && /[a-z0-9]/.test(ch.c)) {
            entry = { m: ch.c, text: '' };
            ((entries[pn] ||= {})[ch.c] ||= []).push(entry);
            continue;
          }
          if (ch.bold && /\d/.test(ch.c)) { entry = null; continue; }
          if (entry) entry.text += ch.c;
        }
        if (entry) entry.text += ' ';
      }
      // Notes: a bold blue label opens a note; the bold words after it are the headwords.
      // Justified lines vary in size (6.96-7.35 pt), and so do the captions printed beside a picture, outside its box:
      // a line beside or under a picture or box that does not start where a note label starts (a column edge) is
      // its caption (Luke 4, pdf page 1664: caption at x 328 under the picture, notes at 227).
      const noteSized = lines.filter(l => !l.insert && !l.es && !l.gotham && l.textSize >= 6.7 && l.textSize < 7.4);
      const edges = noteSized.filter(l => { const c = l.chars.find(c => c.c.trim()); return c?.blue && c.bold && /\d/.test(c.c); }).map(l => l.x0);
      const caption = l => !edges.some(e => Math.abs(l.x0 - e) <= 3)
        && ins.some(x => l.top < x.r[3] + 60 && l.y > x.r[1] - 5 && l.x1 > x.r[0] - 30 && l.x0 < x.r[2] + 30);
      for (const l of byCol(noteSized.filter(l => !caption(l)))) {
        let run = [];
        const push = () => { if (run.length && note) note.lines.at(-1).push(...run); run = []; };
        note?.lines.push([]);
        for (let i = 0; i < l.chars.length; i++) {
          const ch = l.chars[i];
          // Each psalm's introduction opens with "Psalm 2," in the labels' blue (pdf page 871): a note on the whole psalm.
          // It was read as the end of the note before it (the last verse of the psalm before), Psalm 1's was lost.
          const psalmIntro = book === 'PSA' && ch.blue && ch.bold && ch.c === 'P' && !l.chars[i - 1]?.blue && l.chars.slice(i, i + 12).map(c => c.c).join('').match(/^Psalms? (\d+)/);
          if (psalmIntro) {
            push();
            note = { ref: `Psalm ${psalmIntro[1]}`, from: `${psalmIntro[1]}:1`, to: 'psalm', pn, page: printed, lines: [[]] };
            noteList.push(note);
            run.push(...l.chars.slice(i, i + psalmIntro[0].length));
            i += psalmIntro[0].length - 1;
            continue;
          }
          if (ch.blue && ch.bold && /\d/.test(ch.c) && !l.chars[i - 1]?.blue) {
            let j = i; while (l.chars[j] && (l.chars[j].blue || l.chars[j].c === ' ' && l.chars[j + 1]?.blue)) j++;
            // The headword can be blue too ("1 Vision,", Obad. 1, pdf page 1455): the label is its figures.
            let label = parseLabel(l.chars.slice(i, j).map(c => c.c).join(''), ONE_CHAPTER.has(book));
            const figures = !label && l.chars.slice(i, j).map(c => c.c).join('').match(/^[\d:,–—\s-]*\d/);
            if (figures && (label = parseLabel(figures[0], ONE_CHAPTER.has(book)))) j = i + figures[0].length;
            if (label) {
              push();
              note = { ...label, pn, page: printed, lines: [[]] };
              noteList.push(note);
              note.lines[0].push(...l.chars.slice(i, j));
              i = j - 1;
              continue;
            }
          }
          run.push(ch);
        }
        push();
      }
    }

    // Inserts: word studies go with their verse; the others with the chapter being read.
    const at = chapter || 1;
    let n = 0;
    for (const x of ins) {
      const sorted = byCol([...x.lines]);
      // A chart may print its title just above its box ("The Christian Life", Rom. 13, pdf page 1852).
      const titleLine = sorted.find(l => l.gotham && l.bold && (l.white || l.size >= 8.5))
        || lines.find(l => !l.insert && l.gotham && l.bold && l.size >= 8.5 && l.y <= x.r[1] + 2 && x.r[1] - l.y < 25 && l.x0 < x.r[2] && l.x1 > x.r[0]);
      // The picture then takes the title in, as the charts that print it inside their box do.
      if (titleLine && !titleLine.insert) { titleLine.insert = x; x.r = union(x.r, [x.r[0], titleLine.top - 4, x.r[2], x.r[1]]); }
      const label = sorted.find(l => l.gotham && !l.bold && l.white);
      const body = sorted.filter(l => l !== titleLine && l !== label && !l.gotham && l.size >= 7 && l.size < (x.framed ? 8.6 : 8.2) && !(x.framed && (x.pics || []).some(r => inside(r, (l.x0 + l.x1) / 2, (l.top + l.y) / 2))));
      // A title on two lines ("A Chronology of the Second Year" / "of the Exodus", Num. 10): the lines of the same
      // style right under it; not a dating line ("c. a.d. 46–48 (Acts 13:4—14:28)" under a map's title, Acts 14).
      const titleLines = titleLine ? [titleLine] : [];
      for (let more = true; more && titleLine;) {
        const last = titleLines.at(-1);
        const nx = sorted.find(l => !titleLines.includes(l) && l.gotham && l.bold && l.white === titleLine.white && Math.abs(l.size - titleLine.size) < 0.5 && l.top > last.top && l.top - last.y < 8 && !/\d/.test(l.text));
        if (nx) titleLines.push(nx); else more = false;
      }
      const title = titleLines.length ? tidy(titleLines.map(l => l.text.trim()).join(' ')) : '';
      const paras = [];
      let prev = null;
      for (const l of body) {
        if (!paras.length || prev && l.col === prev.col && l.x0 - prev.x0 > 6 && l.x0 - prev.x0 < 20 || x.framed && prev && Math.abs(l.size - prev.size) > 0.5) paras.push('');
        paras[paras.length - 1] = joinLine(paras.at(-1), charsHtml(l.chars));
        prev = l;
      }
      const html = paras.map(tidy).filter(Boolean).map(p => `<p>${p}</p>`).join('');
      const caption = tidy(x.caption.map(l => charsHtml(l.chars)).reduce(joinLine, '')), credit = tidy(x.credit.map(l => l.text).reduce(joinLine, ''));
      const allText = tidy(sorted.map(l => l.text).reduce(joinLine, ''));
      if (isIntro) {
        const file = `${book}-${String(pn + 1).padStart(4, '0')}-${++n}.jpg`;
        intro.figures.push({ k: 'figure', ...(title && { title }), src: `images/${file}`, ...renderClip(page, x.r, 2.5, file, notOwn(P, x)), ...(caption && { caption }), ...(credit && { credit }) });
        continue;
      }
      if (x.kind === 'word' && title) {
        const ref = (plain(html).match(/\((\d+:\d+)[,;)\s]/) || [])[1] || `${at}:1`;
        const id = uid(`${book}.${ref.replace(':', '.')}.word.${slug(title)}`);
        const item = { k: 'box', kind: 'word', id, ref, title, label: 'Word Study', html };
        (study[ref] ||= []).push(item);
        record(id, { k: 'word', title, from: ref, to: ref, pdf: pn + 1, page: printed, refs: cites(plain(html), book) });
        continue;
      }
      // A table set in cell-sized type in a tinted box ("The Kings and Prophets of Israel and Judah", 2 Kin. 8, pdf
      // pages 625–626): only its headers are body-sized and the cells would be lost, so it is pictured like a chart.
      const cells = sorted.filter(l => !l.gotham && l.size < 6.6).length;
      const table = (x.kind === 'culture' || x.kind === 'article') && (cells >= 12 && cells > 3 * body.length || PICTURED.has(`${book} ${pn + 1}`));
      const kind = x.kind === 'word' || table ? 'chart' : x.kind;
      const atc = PLACED[`${book} ${pn + 1}`] ?? insertChapter(startChapter, starts, x, P);
      const id = uid(`${book}.c${atc}.${kind}.${slug(title || caption || 'insert')}`);
      const clip = (r, more = {}, skip = notOwn(P, x)) => { const file = `${book}-${String(pn + 1).padStart(4, '0')}-${++n}.jpg`; return { k: 'figure', src: `images/${file}`, ...renderClip(page, r, 2.5, file, skip), ...more }; };
      let item;
      if ((kind === 'culture' || kind === 'article') && html) {
        // The text of the box, and its pictures with the captions printed inside the box.
        const inner = tidy(sorted.filter(l => l.gotham && !l.bold && !l.white && l.size < 7.5).map(l => charsHtml(l.chars)).reduce(joinLine, ''));
        // The photo credit printed in the box (Esprit 6 pt: "Todd Bolen/www.BiblePlaces.com", 1 Cor. 9, pdf page 1874):
        // the picture is drawn without text, so it goes with the first picture, as a figure's credit does.
        const credit = tidy(sorted.filter(l => l.es && !l.gotham && l.size < 6.6).map(l => l.text).reduce(joinLine, ''));
        const pics = (x.pics || []).map((r, i) => clip(r, i === 0 ? { ...(inner && { caption: inner }), ...(credit && { credit }) } : {}, x.framed ? body.map(lineBox) : true));
        // A footnote under the box's text ("1 Walter Ferguson, Living Animals of the Bible …", "Goats", Lev. 15, pdf page 223), 6 pt.
        const notes = sorted.filter(l => !l.gotham && !l.es && l.size < 6.6 && l.size > 5).reduce((list, l) => { if (/^\s*\d+\s+\p{Lu}/u.test(l.text) || !list.length) list.push(''); list[list.length - 1] = joinLine(list.at(-1), charsHtml(l.chars)); return list; }, []).filter(t => /^\s*\d+\s+\p{Lu}/u.test(plain(t)));
        item = { k: 'box', kind, id, title, ...(label && { label: tidy(label.text) }), html: html + notes.map(t => `<p>${tidy(t)}</p>`).join(''), ...(pics.length && { figures: pics }) };
      } else item = { ...clip(x.r, { ...(title && { title }), ...(caption && { caption }), ...(credit && { credit }) }), kind, id };
      (extra.chapters[atc] ||= []).push(item);
      record(id, { k: kind, title: title || plain(caption).slice(0, 80), chapter: atc, pdf: pn + 1, page: printed, refs: cites(allText + ' ' + plain(caption), book), text: allText.slice(0, 400) });
    }
  }
  flush();

  // Notes, now that every verse is known: HTML, headwords found in their verses, the verses they cite.
  const verseText = cv => { const [c, v] = cv.split(':').map(Number); return verses[c - 1]?.[v - 1]; };
  for (const nt of noteList) {
    if (nt.to === 'psalm') nt.to = `${nt.from.split(':')[0]}:${verses[+nt.from.split(':')[0] - 1]?.length || 1}`;
    const html = `<p>${tidy(nt.lines.map(charsHtml).reduce(joinLine, ''))}</p>`;
    const id = uid(`${book}.${nt.from.replace(':', '.')}${nt.to !== nt.from ? '-' + (nt.to.split(':')[0] === nt.from.split(':')[0] ? nt.to.split(':')[1] : nt.to.replace(':', '.')) : ''}`);
    const lemmas = [...html.matchAll(/<strong>([^<]+?)<\/strong>/g)].map(m => m[1].replace(/^[\d:–—, -]+(?=\D)/, '').replace(/\s+/g, ' ').trim().replace(/[:,;.]$/, ''))
      .filter(w => w.length > 1 && !/^\d/.test(w))
      .map(w => {
        const [c0, v0] = nt.from.split(':').map(Number), [c1, v1] = nt.to.split(':').map(Number);
        for (let c = c0; c <= c1; c++) for (let v = c === c0 ? v0 : 1; v <= (c === c1 ? v1 : verses[c - 1]?.length || 0); v++) {
          const t = verseText(`${c}:${v}`), i = t ? t.toLowerCase().indexOf(w.toLowerCase()) : -1;
          if (i >= 0) return { w, v: `${c}:${v}`, at: i };
        }
        return { w };
      });
    if (!verseText(nt.from)) { warnings.push(`${book} note ${nt.ref}: verse ${nt.from} not found`); continue; }
    (study[nt.from] ||= []).push({ k: 'note', id, ref: nt.ref, ...(nt.to !== nt.from && { to: nt.to }), html });
    record(id, { k: 'note', from: nt.from, to: nt.to, pdf: nt.pn + 1, page: nt.page, ...(lemmas.length && { lemmas }), refs: cites(plain(html).replace(/^\S+/, ''), book) });
  }

  // References at the marked words.
  for (const [cv, list] of Object.entries(marks)) {
    const groups = [];
    for (const { m, at, pn } of list) {
      // A marker in the last lines of a page may have its entry at the top of the next page's column
      // (Deut. 4:7, pdf page 317: "f" in the verse, "7 f [Ps. 46:1; Is. 55:6]" first on page 318).
      const entry = (entries[pn]?.[m] || []).find(e => !e.taken) || entries[pn]?.[m]?.[0]
        || (entries[pn + 1]?.[m] || []).find(e => !e.taken);
      if (!entry) { warnings.push(`${book} ${cv}: marker "${m}" without an entry (pdf page ${pn + 1})`); continue; }
      entry.taken = true;
      const group = { at, text: `${m} ${tidy(entry.text)}` };
      const links = findLinks(group.text, book).filter(x => x.s > m.length);
      if (/^[a-z]$/.test(m) && links.length) group.links = links;
      groups.push(group);
    }
    if (groups.length) notes[`${book} ${cv}`] = groups.sort((a, b) => a.at - b.at);
  }

  // The introduction ("Sumar").
  if (intro.parts.length) {
    const html = [...intro.parts, ...intro.side].map(p => p.h != null ? `<h3>${tidy(p.h)}</h3>` : `<p>${tidy(p.p.reduce(joinLine, ''))}</p>`).filter(s => !/^<(p|h3)><\/\1>$/.test(s)).join('');
    extra.intro = { id: `${book}.intro`, title: intro.title, ...(intro.sub && { sub: intro.sub }), html, ...(intro.figures.length && { figures: intro.figures }) };
    record(`${book}.intro`, { k: 'intro', title: intro.title, pdf: pages[0].pn + 1 });
  }

  // Pages printed before the book that go with it (PREFACE): each pictured whole, under chapter 1, after its own inserts.
  for (const { pn, P } of PREFACE[book] || []) {
    const pg = doc.loadPage(pn);
    const wide = P.fills.filter(f => f.r[2] - f.r[0] > P.width * 0.5).map(f => f.r);
    const r = wide.length ? wide.reduce(union) : [20, 40, P.width - 15, P.height - 15];
    const title = 'Harmony of the Gospels';   // printed on the first page only; the others continue the table
    const file = `${book}-${String(pn + 1).padStart(4, '0')}-1.jpg`;
    const id = uid(`${book}.c1.chart.${slug(title)}`);
    (extra.chapters[1] ||= []).push({ k: 'figure', src: `images/${file}`, ...renderClip(pg, [Math.max(r[0], 20), Math.max(r[1], 40), Math.min(r[2], P.width - 15), Math.min(r[3], P.height - 15)], 2.5, file), title, kind: 'chart', id });
    pg.destroy();
    record(id, { k: 'chart', title, chapter: 1, pdf: pn + 1, refs: [], text: '' });
  }

  if (!textOnly) {
    fs.writeFileSync(path.join(studyDir, `${book}.json`), JSON.stringify(study, null, 1) + '\n');
    fs.writeFileSync(path.join(studyDir, `${book}.book.json`), JSON.stringify(extra, null, 1) + '\n');
  }
  const all = Object.values(study).flat(), ex = Object.values(extra.chapters).flat();
  console.log(`${book}: pdf pages ${pages[0].pn + 1}–${pages.at(-1).pn + 1} · ${verses.flat().filter(v => v != null).length} verses in ${verses.length} chapters · ${all.filter(i => i.k === 'note').length} notes · ${all.filter(i => i.kind === 'word').length} word studies · ${ex.length} chapter inserts · intro ${extra.intro ? extra.intro.html.length + ' chars' : 'missing'}`);
}

// ---------- The index ----------
// study/index.json: { items: { id: { b, k, from?, to?, chapter?, title?, lemmas?, refs, pdf, page } },
//   verses: { "GEN 12:6": { own: [ids], covers: [ids], cited: [ids] } } }
// own: notes and word studies printed for the verse; covers: notes on a range that includes it; cited: notes
// and inserts elsewhere that cite it. The text of each item is in study/<BOOK>.json or <BOOK>.book.json by id.
index.verses = {};
const add = (k, field, id) => { const e = (index.verses[k] ||= {}); (e[field] ||= []).includes(id) || e[field].push(id); };
for (const [id, it] of Object.entries(index.items)) {
  if (it.from) {
    const [c0, v0] = it.from.split(':').map(Number), [c1, v1] = it.to.split(':').map(Number);
    add(`${it.b} ${it.from}`, 'own', id);
    for (let c = c0; c <= c1; c++) for (let v = c === c0 ? v0 + 1 : 1; v <= (c === c1 ? v1 : text[it.b]?.[c - 1]?.length || 0); v++) add(`${it.b} ${c}:${v}`, 'covers', id);
  }
  for (const r of it.refs || []) {
    const [b, cv] = r.split(' '), [c, vs] = cv.split(':'), [a, z = a] = vs.split('-').map(Number);
    for (let v = a; v <= z; v++) if (!(it.from === `${c}:${v}` && it.b === b)) add(`${b} ${c}:${v}`, 'cited', id);
  }
}

const meta = {
  id: 'nkjv',
  abbreviation: 'NKJV',
  name: 'New King James Version',
  description: 'NKJV Study Bible · cu note de studiu',
  language: 'en',
  color: '#3b5a7a',
  order: 3,
  source: `The NKJV Study Bible, Second Edition, Full-Color Edition (Thomas Nelson, 2014). Text extras automat din PDF-ul utilizatorului (${path.basename(pdfPath)}) cu tools/import-nkjv.mjs; cuvintele despărțite la capăt de rând au fost reunite, iar italicele cuvintelor adăugate de traducători nu sunt păstrate.`,
  copyright: 'New King James Version © 1982 Thomas Nelson. The NKJV Study Bible: notele, articolele, schițele și tabelele © 1997, 2007, 2014 Thomas Nelson; hărțile și fotografiile au sursa sub fiecare. Doar pentru uz personal: nu se publică fără acordul titularilor.',
  notes: 'Trimiterile din coloana centrală (litere) și notele de traducere (cifre), la cuvântul marcat. Notele de studiu și studiile de cuvinte se deschid din eticheta „NKJV” de după verset; introducerea cărții din „Sumar”, articolele și hărțile capitolului din „Informații suplimentare”.',
  study: Object.keys(text).filter(b => fs.existsSync(path.join(studyDir, `${b}.json`))),
  alignment: { map: {}, spans: {}, gaps: {} }
};
fs.writeFileSync(path.join(outDir, 'translation.json'), JSON.stringify(meta, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'text.json'), JSON.stringify(text));
fs.writeFileSync(path.join(outDir, 'notes.json'), JSON.stringify(notes));
fs.writeFileSync(path.join(studyDir, 'index.json'), JSON.stringify(index, null, 1) + '\n');
console.log(`index: ${Object.keys(index.items).length} items · ${Object.keys(index.verses).length} verses`);
if (warnings.length) console.warn(`${warnings.length} warning(s):\n  ` + warnings.slice(0, +(process.env.WARN || 25)).join('\n  '));
