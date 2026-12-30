// How a comment is shown, in the pop-up of a verse (footnotes.js) and in the dialog where it is written (comments.js): its text,
// then "Alte referințe", a text of its own (verses, and how each goes with the comment), folded under a button. The verses named
// in both open in a pop-up, as in the reader.
//
// A comment is { date, text, format?, references?, t? }: "format": "md" when the text has formatting (Markdown, as the studies
// keep it); "references" is always Markdown.
import { $, esc, icon, slideIn } from './util.js';
import { books, bookIndex, get, parseKey, key } from './data.js';
import { linkStudy, findReferences, findVerses } from './refs.js';
import { loadMarked } from './richtext.js';

const REF = /^([1-3A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/;
export const refName = ref => { const [, b, c, v, to] = ref.match(REF); return `${books[bookIndex.get(b)]?.name || b} ${c}:${v}${to ? '–' + to : ''}`; };
let shown = () => [];   // the translations displayed
export const setTranslations = list => { shown = list; };

// The words of a reference in the first displayed translation that has them.
export function refText(ref) {
  const [, b, c, v, to] = ref.match(REF);
  for (const m of shown()) {
    const t = get(m.id), out = [];
    for (let n = +v; t && n <= Math.min(+(to || v), +v + 2); n++) { const own = t.resolve(key(b, +c, n)), s = own && t.verse(own); if (s && !out.includes(s)) out.push(s); }
    if (out.length) return out.join(' ').replace(/\s[–-]$/, '');   // the dash the VDCC prints before its next heading
  }
  return '';
}

// ---------- The text ----------

// Only what the formatting bar makes: other elements leave their text, other attributes go.
const TAGS = /^(P|BR|STRONG|B|EM|I|U|S|DEL|SUP|SUB|MARK|SPAN|UL|OL|LI|BLOCKQUOTE|A|H[1-6]|CODE|PRE|HR|TABLE|THEAD|TBODY|TR|TH|TD)$/;
const STYLES = ['color', 'font-family', 'font-size', 'background', 'background-color'];
function safe(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style, template, iframe, object, svg, math').forEach(x => x.remove());
  for (const el of [...d.body.querySelectorAll('*')]) {
    if (!TAGS.test(el.tagName)) { el.replaceWith(...el.childNodes); continue; }
    for (const a of [...el.attributes]) {
      if (a.name === 'href' && /^(https?:|mailto:|#)/i.test(a.value)) continue;
      if (a.name === 'start' && el.tagName === 'OL') continue;
      if (a.name === 'style') {
        const kept = a.value.split(';').map(s => s.trim()).filter(s => STYLES.includes(s.split(':')[0].trim().toLowerCase()) && !/url\(|expression/i.test(s));
        if (kept.length) { el.setAttribute('style', kept.join(';')); continue; }
      }
      el.removeAttribute(a.name);
    }
    if (el.tagName === 'A' && /^https?:/i.test(el.getAttribute('href') || '')) { el.target = '_blank'; el.rel = 'noopener'; }
  }
  return d.body.innerHTML;
}

// html: made by the build; missing in a comment saved after it.
async function body(canon, text, formatted, html) {
  const el = document.createElement('div'), { b, c: chapter } = parseKey(canon);
  el.className = 'comment-text';
  if (formatted) {
    html ??= await loadMarked().then(() => window.marked.parse(text), () => null);
    if (html !== null) { el.innerHTML = safe(html); el.classList.add('formatted'); }
  }
  if (!el.innerHTML) el.textContent = text;
  linkStudy(el, { b, c: chapter });
  el.querySelectorAll('.ref-link').forEach(a => { a.dataset.source = 'Trimitere din comentariu'; });
  return el;
}

// The verses a text names, without the verse it is about: ["JHN 20:28", …].
export function refsIn(text, canon) {
  const { b, c } = parseKey(canon);
  return [...new Set([...findReferences(text, b), ...findVerses(text, b, c)].sort((x, y) => x.start - y.start).map(r => r.ref))].filter(r => r !== canon && refText(r));
}

// ---------- "Alte referințe" ----------

export async function commentHtml(canon, c) {
  const text = await body(canon, c.text, c.format === 'md', c.html);
  if (!c.references) return text.outerHTML;
  const more = await body(canon, c.references, true, c.referencesHtml), n = refsIn(more.textContent, canon).length;
  return text.outerHTML + `<div class="cr"><button type="button" class="cr-toggle" aria-expanded="false">${icon('link')}<span>Alte referințe</span>${n ? `<b>${n}</b>` : ''}${icon('down')}</button>` +
    `<div class="cr-fold" inert><div class="cr-text">${more.outerHTML}</div></div></div>`;
}

// The button unfolds the text; its lines come in one after the other.
export function setupCommentView() {
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.cr-toggle');
    if (!b) return;
    const fold = b.nextElementSibling, open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    b.parentElement.classList.toggle('open', open);
    fold.inert = !open;
    if (open) [...fold.querySelectorAll('.comment-text > *')].slice(0, 12).forEach((li, i) => slideIn(li, 0, -10, { delay: 60 + i * 45, duration: 380 }));
  });
}
