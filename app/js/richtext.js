// Editing a Markdown text as it looks, without rewriting what was not edited.
//
// The text is cut into blocks (a paragraph, a list, a table, a figure…), each remembering its exact source. The browser
// edits them on one page; a block that was not touched goes back as it was, byte for byte, and only an edited one is
// written again as Markdown. Every rewritten block is rendered once more and compared with what is on the page: Markdown
// marks first, HTML tags where marks cannot say it. A block that could not be written back faithfully (figures, styled HTML)
// is an island: shown, but edited in the source.
//
// Formatting beyond Markdown (font, size, colour, underline) is kept as <span style>, <u> and <mark> inside the Markdown.

const md = text => window.marked.parse(text);

// The Markdown library, loaded when something is edited (or a comment newer than the build is shown).
let markedLoaded = null;
export const loadMarked = () => (markedLoaded ??= window.marked ? Promise.resolve() : new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = 'js/marked.min.js';
  s.onload = ok; s.onerror = () => { markedLoaded = null; fail(new Error('js/marked.min.js')); };
  document.head.append(s);
}));

const INLINE = /^(a|abbr|b|br|cite|code|del|em|font|i|img|kbd|mark|q|s|small|span|strike|strong|sub|sup|u|input|label|svg|button)$/i;
const isInline = n => n.nodeType === 3 || (n.nodeType === 1 && INLINE.test(n.tagName));
const h = s => s.replace(/&(?=#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- Formatting offered by the toolbar ----------

// name: what execCommand receives and leaves in the page; css: what is written in the text (theme colours follow light and dark).
export const FONTS = [['', 'Font implicit'], ['Segoe UI', 'Fără serife', 'var(--sans)'], ['Georgia', 'Georgia', 'Georgia, serif'], ['Times New Roman', 'Times', "'Times New Roman', Times, serif"], ['Consolas', 'Monospațiat', 'ui-monospace, Consolas, monospace']];
export const SIZES = [['3', 'Mărime normală'], ['2', 'Mic', 'small', '.85em'], ['4', 'Mare', 'large', '1.2em'], ['5', 'Foarte mare', 'x-large', '1.5em'], ['6', 'Uriaș', 'xx-large', '2em']];
export const COLORS = [['#0a0a0b', 'Culoarea textului', ''], ['#0d6352', 'Verde', 'var(--green)'], ['#b3321f', 'Roșu', 'var(--vnum)'], ['#8a5f14', 'Ocru', 'var(--gold)'], ['#2f5a86', 'Albastru', 'var(--kjv)'], ['#75558a', 'Violet', 'var(--t-minor)'], ['#566662', 'Gri', 'var(--muted)']];
export const MARKS = [['', 'Fără evidențiere'], ['#fff7dc', 'Galben', ''], ['#e6f3ff', 'Albastru', 'background:#e6f3ff']];
const rgb = hex => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

// The formatting of an element made while editing: { style: 'color:…;font-size:…', mark: null or its style }. Anything the
// browser added on its own (sizes copied from a heading when two blocks are joined…) is not in the lists and is dropped.
function madeStyle(el) {
  const s = el.style, out = [];
  let mark = null;
  if (!s) return { style: '', mark };
  const family = (el.getAttribute('face') || s.fontFamily).split(',')[0].replace(/["']/g, '').trim();
  const font = FONTS.find(f => f[0] && f[0] === family), size = SIZES.find(x => x[2] && x[2] === s.fontSize);
  const color = COLORS.find(c => c[2] && rgb(c[0]) === s.color), back = MARKS.find(m => m[0] && rgb(m[0]) === s.backgroundColor);
  if (font) out.push(`font-family:${font[2]}`);
  if (size) out.push(`font-size:${size[3]}`);
  if (color) out.push(`color:${color[2]}`);
  if (back) mark = back[2];
  return { style: out.join(';'), mark };
}

// ---------- From the page to Markdown ----------

const attrs = el => [...el.attributes].filter(a => !/^(data-s|contenteditable|spellcheck)$/.test(a.name) && !(a.name === 'style' && !el.hasAttribute('data-s')))
  .map(a => ` ${a.name}="${(a.name === 'style' ? el.dataset.s : a.value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
const tag = (el, name, inner) => `<${name}${attrs(el)}>${inner}</${name}>`;

const lineStart = s => s.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|=+\s*$|-{3,}\s*$)/gm, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/gm, '$1\\$2');
function escapeText(s) {
  let t = s.replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\').replace(/[*`]/g, '\\$&')
    .replace(/_/g, (m, i, all) => /[\p{L}\p{N}]/u.test(all[i - 1] || '') && /[\p{L}\p{N}]/u.test(all[i + 1] || '') ? m : '\\_')
    .replace(/&(?=#?\w+;)/g, '&amp;').replace(/<(?=[a-z/!?])/gi, '&lt;').replace(/\[(?=[^\]]*\][([:])/g, '\\[');
  if ((t.match(/~/g) || []).length > 1) t = t.replace(/~/g, '\\~');
  return t;
}

// marks: ** and * for bold and italic, or tags. raw: inside an HTML block, where Markdown is not read. nbsp: the block had non-breaking spaces of its own.
function inline(node, o) {
  if (node.nodeType === 3) {
    const s = o.nbsp ? node.nodeValue : node.nodeValue.replace(/\u00a0/g, ' ');
    return o.raw ? h(s) : escapeText(s);
  }
  if (node.nodeType !== 1) return node.nodeType === 8 ? `<${"!--"}${node.data}-->` : '';
  const name = node.tagName.toLowerCase(), kids = () => [...node.childNodes].map(n => inline(n, o)).join('');
  if (name === 'br') return '<br>';
  if (/^(img|input|svg)$/.test(name)) return node.outerHTML.replace(/ data-s="[^"]*"/g, '');
  if (name === 'code') return node.attributes.length || !o.marks ? tag(node, 'code', [...node.childNodes].map(n => inline(n, { ...o, marks: false })).join('')) : codeSpan(node.textContent);
  const around = (inner, mark, html) => {   // spaces stay outside the marks: ** x** is not bold
    const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[2] ? m[1] + (o.marks && mark ? mark + m[2] + mark : `<${html}>${m[2]}</${html}>`) + m[3] : inner;
  };
  const wrap = (mark, html) => {
    const inner = kids(), m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!m[2]) return inner;
    return o.marks && !node.hasAttribute('data-s') && !node.hasAttribute('class') ? m[1] + mark + m[2] + mark + m[3] : m[1] + tag(node, html, m[2]) + m[3];
  };
  const styled = inner => {   // formatting made here, on whichever element the browser put it
    if (node.hasAttribute('data-s') || !inner.trim()) return inner;
    const { style, mark } = madeStyle(node);
    if (style) inner = `<span style="${style}">${inner}</span>`;
    if (mark !== null) inner = `<mark${mark ? ` style="${mark}"` : ''}>${inner}</mark>`;
    return inner;
  };
  if (name === 'strong' || name === 'b') return styled(/^(normal|400)$/.test(node.style.fontWeight) && !node.hasAttribute('data-s') ? kids() : wrap('**', 'strong'));
  if (name === 'em' || name === 'i') return styled(wrap('*', 'em'));
  if (name === 'del' || name === 's' || name === 'strike') return styled(wrap('~~', 'del'));
  if (name === 'a') {
    const href = node.getAttribute('href') || '', text = kids(), title = node.getAttribute('title');
    if (!text.trim()) return text;
    if (!o.marks || [...node.attributes].some(a => !/^(href|title|data-s|style)$/.test(a.name)) || node.hasAttribute('data-s')) return styled(tag(node, 'a', text));
    if (!title && /^https?:\/\//.test(href) && node.textContent === href) return styled(href);
    return styled(`[${text.replace(/(?<!\\)[[\]]/g, '\\$&')}](${/[\s()]/.test(href) ? `<${href}>` : href}${title ? ` "${title.replace(/"/g, '\\"')}"` : ''})`);
  }
  if (name === 'span' || name === 'font') {
    const inner = kids(), own = name === 'span' && [...node.attributes].some(a => a.name !== 'style' && !(a.name === 'class' && !a.value));
    // Bold, italic and underline may arrive as styles.
    let t = own ? tag(node, 'span', inner) : inner;
    if (!node.hasAttribute('data-s') && t.trim()) {
      if (/^(bold|[6-9]00)$/.test(node.style.fontWeight)) t = around(t, '**', 'strong');
      if (node.style.fontStyle === 'italic') t = around(t, '*', 'em');
      if (/underline/.test(node.style.textDecorationLine || node.style.textDecoration)) t = around(t, '', 'u');
      if (/line-through/.test(node.style.textDecorationLine || node.style.textDecoration)) t = around(t, '~~', 'del');
    }
    return styled(t);
  }
  const inner = kids();
  return inner || name === 'button' ? styled(tag(node, name, inner)) : '';
}
function codeSpan(s) {
  const run = Math.max(0, ...(s.match(/`+/g) || []).map(x => x.length)), fence = '`'.repeat(run + 1);
  return run || /^`|`$/.test(s) ? `${fence} ${s} ${fence}` : fence + s + fence;
}

const text = (nodes, o) => nodes.map(n => inline(n, o)).join('').replace(/^(?:\s|<br>)+(?=\S)|(?:\s|<br>)+$/g, m => /<br>/.test(m) && nodes.length > 1 && !/^\s*$/.test(m) ? '' : '').trim();
const indent = (s, by) => s.split('\n').map((l, i) => i && l ? ' '.repeat(by) + l : l).join('\n');

// The blocks inside an element, as Markdown; tight: a list item whose text is not in paragraphs.
function blocks(nodes, o, tight = false) {
  const out = [];
  let run = [];
  const flush = () => { const t = text(run, o); if (t) out.push(o.marks ? lineStart(t) : t); run = []; };
  for (const n of nodes) {
    if (isInline(n)) { run.push(n); continue; }
    flush();
    if (n.nodeType === 1) { const b = block(n, o); if (b) out.push(b); }
  }
  flush();
  return out.join(tight ? '\n' : '\n\n');
}

function list(el, o) {
  const ordered = el.tagName === 'OL', items = [];
  for (const n of el.children) {   // the browser nests a list directly in a list: it belongs to the item before
    if (/^(UL|OL)$/.test(n.tagName) && items.length) items.at(-1).push(n); else items.push(n.tagName === 'LI' ? [...n.childNodes] : [n]);
  }
  const loose = items.some(kids => kids.some(n => n.tagName === 'P'));
  let number = +(el.getAttribute('start') || 1);
  return items.map(kids => {
    const mark = ordered ? `${number++}. ` : `${o.bullet || '-'} `;
    return mark + indent(blocks(kids, o, !loose), mark.length);
  }).join(loose ? '\n\n' : '\n');
}

function table(el, o) {
  const cell = c => text([...c.childNodes], o).replace(/\n+/g, ' ').replace(/(?<!\\)\|/g, '\\|');
  const rows = [...el.querySelectorAll('tr')].map(tr => [...tr.children]);
  if (!rows.length) return '';
  const line = cells => `| ${cells.join(' | ')} |`, align = rows[0].map(c => ({ left: ':---', right: '---:', center: ':---:' }[c.getAttribute('align') || c.style.textAlign] || '---'));
  return [line(rows[0].map(cell)), line(align), ...rows.slice(1).map(r => line(r.map(cell)))].join('\n');
}

function block(el, o) {
  const name = el.tagName.toLowerCase(), kids = [...el.childNodes];
  if (/^h[1-6]$/.test(name)) { const t = text(kids, o).replace(/\n+/g, ' '); return t && (el.id || el.className ? tag(el, name, t) : '#'.repeat(+name[1]) + ' ' + t); }
  if (name === 'ul' || name === 'ol') return el.hasAttribute('data-s') || el.className ? el.outerHTML : list(el, o);
  if (name === 'table') return table(el, o);
  if (name === 'hr') return '---';
  if (name === 'blockquote') return blocks(kids, o).split('\n').map(l => l ? '> ' + l : '>').join('\n');
  if (name === 'pre') {
    const code = el.querySelector('code') || el, lang = (code.className.match(/language-(\S+)/) || [])[1] || '';
    const s = code.textContent.replace(/\n$/, ''), fence = '`'.repeat(Math.max(3, ...(s.match(/`{3,}/g) || []).map(x => x.length + 1)));
    return `${fence}${lang}\n${s}\n${fence}`;
  }
  if (name === 'p' && (el.hasAttribute('data-s') || el.className || el.hasAttribute('align'))) return tag(el, 'p', text(kids, { ...o, marks: false, raw: true }));
  if (name === 'p' || (name === 'div' && !el.className && !el.hasAttribute('data-s'))) return blocks(kids, o);
  return cleanHtml(el);
}

// An HTML block that was edited: its own tags as they were, new formatting written as elsewhere.
function cleanHtml(el) {
  const copy = el.cloneNode(true);
  for (const x of [copy, ...copy.querySelectorAll('*')]) {
    if (x.hasAttribute('data-s')) { x.setAttribute('style', x.dataset.s); x.removeAttribute('data-s'); }
    else if (x.hasAttribute('style')) { const { style } = madeStyle(x); if (style) x.setAttribute('style', style); else x.removeAttribute('style'); }
    x.removeAttribute('contenteditable');
  }
  copy.querySelectorAll('span:not([style]):not([class]):not([id])').forEach(s => s.replaceWith(...s.childNodes));
  return copy.outerHTML.replace(/\n{2,}/g, '\n');
}

// ---------- Do two pieces of HTML say the same thing? ----------

const SAME = { b: 'strong', i: 'em', s: 'del', strike: 'del' };
function canonical(node) {
  // The browser puts lists inside paragraphs and leaves quotes without one: text between blocks is a paragraph.
  const flow = n => {
    let out = '', run = '';
    const close = () => { if (run.replace(/<br>/g, '').trim()) out += `<p>${run}</p>`; run = ''; };
    for (const k of n.childNodes) if (isInline(k)) run += walk(k); else { close(); out += walk(k); }
    close();
    return out;
  };
  const walk = n => {
    if (n.nodeType === 3) return h(n.nodeValue.replace(/[\s\u00a0]+/g, ' '));
    if (n.nodeType !== 1) return '';
    let name = n.tagName.toLowerCase();
    if (name === 'br') return '<br>';
    name = SAME[name] || name;
    if (/^(p|div)$/.test(name) && !n.attributes.length && [...n.childNodes].some(k => k.nodeType === 1 && !isInline(k))) return flow(n);
    if (name === 'blockquote' && !n.attributes.length) return `<blockquote>${flow(n)}</blockquote>`;
    const own = n.hasAttribute('data-s'), made = !own && !!n.closest('[data-rich]');   // made: formatted while editing
    let style = own ? n.dataset.s : n.getAttribute('style') || '', mark = null, inner = [...n.childNodes].map(walk).join('');
    if (made) ({ style, mark } = madeStyle(n));
    const list = [...n.attributes].filter(a => !/^(data-s|style|contenteditable|face|color|size)$/.test(a.name)).map(a => ` ${a.name}="${a.value}"`).sort().join('');
    style = style.replace(/\s+/g, '').replace(/;$/, '');
    if (name === 'font' || name === 'span') {
      if (made && /^(bold|[6-9]00)$/.test(n.style.fontWeight)) inner = `<strong>${inner}</strong>`;
      if (made && n.style.fontStyle === 'italic') inner = `<em>${inner}</em>`;
      if (made && /underline/.test(n.style.textDecorationLine)) inner = `<u>${inner}</u>`;
      if (made && /line-through/.test(n.style.textDecorationLine)) inner = `<del>${inner}</del>`;
      inner = style || list ? `<span${list}${style ? ` style="${style}"` : ''}>${inner}</span>` : inner;
    } else if (style && made && INLINE.test(name)) inner = `<span style="${style}"><${name}${list}>${inner}</${name}></span>`;
    else inner = `<${name}${list}${style ? ` style="${style}"` : ''}>${inner}</${name}>`;
    if (mark !== null) inner = `<mark${mark ? ` style="${mark}"` : ''}>${inner}</mark>`;
    return inner;
  };
  const BLOCK = '(?:p|div|h[1-6]|ul|ol|li|blockquote|table|thead|tbody|tr|td|th|pre|hr|section|figure|figcaption|dl|dt|dd)';
  let s = flow(node);
  for (let last = ''; last !== s;) {
    last = s;
    s = s.replace(new RegExp(` *(</?${BLOCK}(?: [^>]*)?>) *`, 'g'), '$1')
      .replace(/<(strong|em|del|u|span|mark)((?: [^>]*)?)>( *)<\/\1>/g, '$3')
      .replace(/<(strong|em|del|u|span|mark|a)((?: [^>]*)?)> /g, ' <$1$2>').replace(/ <\/(strong|em|del|u|span|mark|a)>/g, '</$1> ')
      .replace(/<\/(strong|em|del|u)><\1>/g, '')
      .replace(new RegExp(`(?:<br>)+(</${BLOCK}>)`, 'g'), '$1').replace(/<(p|li|div|h[1-6]|ul|ol|blockquote|strong|em|del|u)><\/\1>/g, '').replace(/<\/(ul|ol)><\1>/g, '').replace(/ {2,}/g, ' ');
  }
  return s.trim().replace(/^<div>([\s\S]*)<\/div>$/, '$1');
}
const box = html => { const d = document.createElement('div'); d.innerHTML = html; return d; };
// Tight and loose lists say the same thing, and so does an address with or without its automatic link.
const tidyList = s => s.replace(/<li><p>([\s\S]*?)<\/p>/g, '<li>$1').replace(/<a href="([^"]*)">([^<]*)<\/a>/g, (all, href, t) => href === t || href === 'http://' + t || href === 'mailto:' + t ? t : all);

// ---------- Blocks ----------

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|path|rect|circle|line|polygon|polyline|ellipse|use)$/i;
function balance(raw) {
  let open = 0;
  for (const [all, close, name] of raw.replace(/<!-{2}[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^>"'])*>/gi))
    if (!VOID.test(name) && !/\/>$/.test(all)) open += close ? -1 : 1;
  return open;
}

// Cuts the text into [{ raw, gap }]: raw is the source of one block, gap the blank lines after it. Joined, they are the text.
export function cut(source) {
  const out = [];
  let open = 0;
  for (const t of window.marked.lexer(source)) {
    if (t.type === 'space' && !open && out.length) { out.at(-1).gap += t.raw; continue; }
    if (open) out.at(-1).raw += t.raw; else out.push({ raw: t.raw, gap: '', type: t.type });
    if (t.type === 'html') open = Math.max(0, open + balance(t.raw));
  }
  for (const b of out) { const tail = b.raw.match(/\n*$/)[0]; b.raw = b.raw.slice(0, b.raw.length - tail.length); b.gap = tail + b.gap; }
  return out;
}

const keepStyles = el => el.querySelectorAll('[style]').forEach(x => x.setAttribute('data-s', x.getAttribute('style')));

// The Markdown of an edited block. Returns { text, exact }: exact is false when no way of writing it renders the same.
function write(el, b) {
  const o = { marks: true, nbsp: !!b && /\u00a0|&nbsp;/.test(b.raw), bullet: b?.raw.match(/^\s*([-*+])\s/m)?.[1] };
  const kids = [...el.childNodes];
  if (b?.type === 'html') return { text: kids.map(n => n.nodeType === 1 ? isInline(n) ? inline(n, { ...o, marks: false, raw: true }) : cleanHtml(n) : n.nodeType === 3 ? h(n.nodeValue) : '').join('').trim(), exact: true };
  const want = tidyList(canonical(el));
  if (!want) return { text: '', exact: true };
  for (const marks of [true, false]) {
    const t = blocks(kids, { ...o, marks });
    if (tidyList(canonical(box(md(t)))) === want) return { text: t, exact: true };
  }
  return { text: blocks(kids, { ...o, marks: false }), exact: false };
}

// Can the block be edited on the page and written back? Tried before it is offered.
function editable(b, el) {
  if (el.querySelector('svg, script, style, iframe, form, button, video, details')) return false;
  if (b.type === 'html') return el.innerHTML.trim() === b.raw.trim() && !/\n\s*\n/.test(b.raw);
  if (b.type === 'def' || b.type === 'hr') return false;
  const probe = box(md(b.raw));
  keepStyles(probe);
  return write(probe, b).exact;
}

// Puts the text in root for editing. Returns { value(), dirty(), lossy(), offsetOf(element) }.
export function mount(root, source, onChange) {
  const list = cut(source), whole = list.map(b => b.raw + b.gap).join('') === source;
  if (!whole) return null;   // would not come back identical: only the source can be edited
  root.innerHTML = '';
  root.dataset.rich = '';
  list.forEach((b, i) => {
    const el = document.createElement('div');
    el.dataset.b = i;
    el.innerHTML = md(b.raw);
    b.open = editable(b, el);
    if (b.open) keepStyles(el);
    else {
      el.contentEditable = 'false';
      el.className = 'island';
      if (b.type !== 'hr') el.title = 'Clic: editează acest bloc în sursă';
    }
    b.shown = b.open ? canonical(el) : '';
    root.append(el);
  });
  root.contentEditable = 'true';
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, true); } catch {}
  const touched = new Set(), at = n => { while (n && n.parentNode !== root) n = n.parentNode; return n; };
  let moved = false;
  const watch = new MutationObserver(records => {
    for (const r of records) {
      restyled(r);
      if (r.target === root) { if ([...r.addedNodes, ...r.removedNodes].length) moved = true; }
      else { const el = at(r.target); if (el) touched.add(el); }
    }
    onChange?.();
  });
  const restyled = r => { if (r.attributeName === 'style' && r.target.dataset.s !== undefined && r.target.getAttribute('style') !== r.target.dataset.s) delete r.target.dataset.s; };   // no longer as in the source
  watch.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['style', 'href'] });
  const note = () => watch.takeRecords().forEach(r => { restyled(r); if (r.target === root) moved = true; else { const el = at(r.target); if (el) touched.add(el); } });

  // The text now. Blocks not touched, or touched and put back, keep their source.
  function parts() {
    note();
    const seen = new Set(), out = [];
    let run = [];
    const flush = () => { if (run.length) { const d = document.createElement('div'); d.dataset.rich = ''; d.append(...run.map(n => n.cloneNode(true))); const w = write(d, null); if (w.text) out.push({ el: null, text: w.text, gap: '\n\n', exact: w.exact }); run = []; } };
    for (const n of root.childNodes) {
      const i = n.nodeType === 1 ? n.dataset.b : undefined, b = i !== undefined && !seen.has(i) ? list[i] : null;
      if (!b) { run.push(...(n.nodeType === 1 && n.dataset.b !== undefined ? n.childNodes : [n])); continue; }   // typed between blocks, or split off one
      flush();
      seen.add(i);
      if (!b.open || !touched.has(n) || canonical(n) === b.shown) { out.push({ el: n, text: b.raw, gap: b.gap, exact: true }); continue; }
      const w = write(n, b);
      if (w.text) out.push({ el: n, text: w.text, gap: b.gap, exact: w.exact, changed: true });
      else out.push({ el: n, text: '', gap: '', exact: true, changed: true });
    }
    flush();
    // A new or edited block needs a blank line before the next one.
    out.forEach((p, i) => { if (p.text && i < out.length - 1 && !/\n\s*\n$/.test(p.gap) && (p.changed || !p.el || !out[i + 1].el || out[i + 1].changed)) p.gap = p.gap.replace(/\n*$/, '') + '\n\n'; });
    return out;
  }
  return {
    value: () => { const p = parts(); return !moved && !touched.size ? source : p.map((x, i) => x.text + (i === p.length - 1 && !x.el ? '\n' : x.gap)).join(''); },
    lossy: () => parts().filter(p => !p.exact).length,
    offsetOf: el => { let n = 0; for (const p of parts()) { if (p.el === el) return n; n += p.text.length + p.gap.length; } return 0; },
    islands: () => list.filter(b => !b.open && b.type !== 'hr').length,
    stop: () => watch.disconnect()
  };
}

// Moves the list item one level down (into the item before it) or up (after the item it is in). Done here because the
// browser turns some items into quotes. Returns whether it moved.
export function shiftItem(li, down) {
  const list = li.parentElement;
  if (down) {
    const before = li.previousElementSibling;
    if (!before) return false;
    let inner = before.lastElementChild;
    if (!inner || inner.tagName !== list.tagName) { inner = document.createElement(list.tagName); before.append(inner); }
    inner.append(li);
    return true;
  }
  const outer = list.parentElement.closest('li');
  if (!outer || list.parentElement !== outer) return false;
  const rest = [...list.children].slice([...list.children].indexOf(li) + 1);
  if (rest.length) { const inner = document.createElement(list.tagName); inner.append(...rest); li.append(inner); }
  outer.after(li);
  if (!list.children.length) list.remove();
  return true;
}

// A text written without formatting, as Markdown: its lines stay lines, and those that begin with "-", "•" or "1." become lists.
export function fromPlain(source) {
  const out = [];
  let lines = [], items = [], ordered = false;
  const close = () => {
    if (lines.length) out.push(lines.map(l => lineStart(escapeText(l))).join('<br>'));
    if (items.length) out.push(items.map((t, i) => `${ordered ? i + 1 + '.' : '-'} ${lineStart(escapeText(t))}`).join('\n'));
    lines = [];
    items = [];
  };
  for (const raw of source.replace(/\r/g, '').split('\n')) {
    const line = raw.trim(), m = line.match(/^(?:[-*•]|(\d+)[.)])\s+(\S.*)$/), number = +m?.[1] || 0;
    if (!line) { close(); continue; }
    // A number that does not follow the one before it is not a list: "2 Timotei", a date…
    const item = m && (!number || number === (items.length && ordered ? items.length + 1 : 1));
    if (item) { if (lines.length || (items.length && ordered !== !!number)) close(); ordered = !!number; items.push(m[2]); }
    else { if (items.length) close(); lines.push(line); }
  }
  close();
  return out.join('\n\n');
}

// What is pasted: only the text and its structure, without the look of the page it comes from.
export function cleanPaste(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style, meta, link, title, svg, img').forEach(x => x.remove());
  for (const x of d.body.querySelectorAll('*')) for (const a of [...x.attributes]) if (!/^(href|start|colspan|rowspan)$/.test(a.name)) {
    if (a.name === 'style' && /font-weight:\s*(bold|[6-9]00)|font-style:\s*italic|text-decoration[^;]*underline/i.test(a.value)) continue;
    x.removeAttribute(a.name);
  }
  const t = blocks([...d.body.childNodes], { marks: true });
  const inlineOnly = ![...d.body.querySelectorAll('p, div, ul, ol, h1, h2, h3, h4, table, blockquote, li')].length;
  const out = md(t).trim();
  return inlineOnly ? out.replace(/^<p>([\s\S]*)<\/p>$/, '$1') : out;
}
