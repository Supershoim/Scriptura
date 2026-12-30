// The formatting bar over a text edited as it looks (richtext.js): of the studies (editor.js) and of the comments (comments.js).
// The bar is one piece of HTML (#editBar in index.html); its lists are found by data-part, its buttons by data-cmd.
import { esc, toast } from './util.js';
import { cleanPaste, shiftItem, FONTS, SIZES, COLORS, MARKS } from './richtext.js';

// bar works on root, or on the one of several that was last written in. on(): whether they are being edited now; island(el): a block that is edited only in the source was clicked;
// typed: "- " and "1. " at the beginning of a line start a list.
export function richBar(bar, roots, { on = () => true, island = null, typed = false } = {}) {
  const part = name => bar.querySelector(`[data-part="${name}"]`);
  roots = [].concat(roots);
  let range = null, root = roots[0];   // the last selection in the text: a list or a colour picked from the bar applies to it
  const rootOf = n => roots.find(r => r.contains(n));
  const inRoot = () => { const s = getSelection(); return s.rangeCount && root.contains(s.getRangeAt(0).commonAncestorContainer); };
  function remember() {
    const s = getSelection();
    root = (s.rangeCount && rootOf(s.getRangeAt(0).commonAncestorContainer)) || root;
    if (inRoot()) { range = getSelection().getRangeAt(0).cloneRange(); showState(); }
  }
  function restoreRange() {
    root.focus();
    if (range && !inRoot()) { getSelection().removeAllRanges(); getSelection().addRange(range); }
  }
  const run = (command, value) => { restoreRange(); document.execCommand(command, false, value); remember(); };
  const around = selector => { const s = getSelection(), n = s.rangeCount && s.getRangeAt(0).commonAncestorContainer; return (n && (n.nodeType === 1 ? n : n.parentElement))?.closest(selector); };

  function showState() {
    for (const b of bar.querySelectorAll('[data-cmd]')) if (/^(bold|italic|underline|strikeThrough|superscript|insert(Un)?[oO]rderedList)$/.test(b.dataset.cmd)) b.setAttribute('aria-pressed', String(document.queryCommandState(b.dataset.cmd)));
    part('block').value = (around('h1, h2, h3, h4, blockquote')?.tagName || 'P').toLowerCase();
    const font = document.queryCommandValue('fontName').split(',')[0].replace(/["']/g, '').trim(), span = around('span[style*="font-family"]');
    part('font').value = span && FONTS.some(f => f[0] === font) ? font : '';
    const size = around('span[style*="font-size"]')?.style.fontSize;
    part('size').value = SIZES.find(s => s[2] === size)?.[0] || '3';
  }

  function shift(down) {
    restoreRange();
    const li = around('li'), kept = getSelection().rangeCount && getSelection().getRangeAt(0).cloneRange();
    if (!li || !shiftItem(li, down)) return;
    getSelection().removeAllRanges();
    getSelection().addRange(kept);
    remember();
  }

  const COMMANDS = {
    link() {
      const a = around('a'), href = prompt('Adresa legăturii (gol: fără legătură)', a?.getAttribute('href') || 'https://');
      if (href === null) return;
      if (a) { const r = document.createRange(); r.selectNodeContents(a); range = r; getSelection().removeAllRanges(); getSelection().addRange(r); }
      if (!href.trim() || href.trim() === 'https://') run('unlink');
      else if (!/^(https?:|mailto:|#)/i.test(href.trim())) toast('Adresa trebuie să înceapă cu https://');
      else if (getSelection().isCollapsed) run('insertHTML', `<a href="${esc(href.trim())}">${esc(href.trim())}</a>`);
      else run('createLink', href.trim());
    },
    clear() {
      run('removeFormat');
      unmark();
    },
    indent: () => shift(true),
    outdent: () => shift(false),
    block(tag) {
      if (around('li, table')) { toast('Titlurile și citatele nu intră în liste sau tabele.'); showState(); return; }
      if (tag === 'blockquote') { if (!around('blockquote')) run('formatBlock', '<blockquote>'); return; }
      if (around('blockquote')) run('outdent');
      run('formatBlock', `<${tag}>`);
    },
    color: hex => run('foreColor', hex),
    mark(hex) { unmark(); if (hex) run('hiliteColor', hex); }
  };

  // Takes the highlight off the selection (execCommand does not know <mark>).
  function unmark() {
    restoreRange();
    run('hiliteColor', 'transparent');
    if (!getSelection().rangeCount) return;
    const r = getSelection().getRangeAt(0);
    for (const m of [...root.querySelectorAll('mark')]) if (r.intersectsNode(m) && (!r.collapsed || m.contains(r.startContainer))) m.replaceWith(...m.childNodes);
  }

  // A line that so far is only "-", "*", "•" or "1.": the space after it makes a list of it.
  function startList(e) {
    const s = getSelection(), n = s.anchorNode;
    if (!s.isCollapsed || n?.nodeType !== 3 || around('li, h1, h2, h3, h4, pre')) return;
    const begun = n.nodeValue.slice(0, s.anchorOffset), line = n.parentNode === root ? n.nodeValue : n.parentElement.closest('p, div').textContent;
    if (!/^([-*•]|1[.)])$/.test(begun) || line.trim() !== begun) return;
    e.preventDefault();
    s.setBaseAndExtent(n, 0, n, s.anchorOffset);
    document.execCommand('delete');
    run(begun[0] === '1' ? 'insertOrderedList' : 'insertUnorderedList');
  }

  const options = list => list.map(([v, name]) => `<option value="${esc(v)}">${esc(name)}</option>`).join('');
  part('font').innerHTML = options(FONTS);
  part('size').innerHTML = options([SIZES[1], SIZES[0], ...SIZES.slice(2)]);
  part('size').value = '3';
  const dots = (list, cmd) => list.map(([hex, name]) => `<button type="button" data-${cmd}="${hex}" title="${esc(name)}" aria-label="${esc(name)}"${hex ? ` style="--dot:${hex}"` : ''}></button>`).join('');
  part('color').innerHTML = dots(COLORS, 'color');
  part('mark').innerHTML = dots(MARKS, 'mark');
  bar.addEventListener('mousedown', e => { if (!e.target.closest('select, summary')) e.preventDefault(); });   // the selection stays in the text
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { cmd, color, mark } = b.dataset;
    if (color !== undefined) COMMANDS.color(color);
    else if (mark !== undefined) COMMANDS.mark(mark);
    else if (COMMANDS[cmd]) COMMANDS[cmd]();
    else run(cmd);
    b.closest('details')?.removeAttribute('open');
  });
  part('block').addEventListener('change', e => COMMANDS.block(e.target.value));
  part('font').addEventListener('change', e => run('fontName', e.target.value || 'inherit'));
  part('size').addEventListener('change', e => run('fontSize', e.target.value));
  document.addEventListener('selectionchange', () => { if (on()) remember(); });
  for (const el of roots) el.addEventListener('paste', e => {
    const html = e.clipboardData.getData('text/html'), plain = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (html) document.execCommand('insertHTML', false, cleanPaste(html));
    else document.execCommand('insertText', false, plain);
  });
  for (const el of roots) el.addEventListener('keydown', e => {
    if (e.key === 'Tab') { if (around('li')) { e.preventDefault(); COMMANDS[e.shiftKey ? 'outdent' : 'indent'](); } }
    else if (e.key === ' ' && typed) startList(e);
    else if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); COMMANDS.link(); }
  });
  for (const el of roots) el.addEventListener('click', e => {
    if (e.target.closest('a')) e.preventDefault();
    const block = e.target.closest('.island');
    if (block && island && !block.querySelector(':scope > hr')) island(block);
  });
  return { forget: () => { range = null; root = roots[0]; } };
}
