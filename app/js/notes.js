// Reference pop-up: hover (mouse), focus (keyboard) or tap (touch) on a reference inside a printed note
// (data-t/k/g/l) or inside a study (data-ref="ROM 2:13-16", in canonical numbering).
// There are two: #notePopup, and #refPopup for the references inside the first one (the comments of a verse) and inside
// the dialog where comments are written; it stands over them, so what is read stays open.
import { $, esc } from './util.js';
import { books, bookIndex, get, key, parseKey } from './data.js';

let lastShown = null, onOpen = () => {}, visible = () => [];

const bookName = id => books[bookIndex.get(id)]?.name || id;

// A wide pop-up (study notes with pictures, comments) on a narrow screen is a sheet along the bottom edge.
const SHEET = 700;

// Verses referenced by a link, in the numbering of the translation that printed the note.
function targetVerses(owner, link) {
  return link.to.map(([b, c, vs]) => {
    const exists = c >= 1 && c <= (books[bookIndex.get(b)]?.chapters || 0);
    const numbers = vs.length ? vs : owner.ownVersesInChapter(b, c);
    return { b, c, vs, exists, keys: exists ? numbers.map(v => key(b, c, v)) : [] };
  });
}

// A study reference: "ROM 2:13-16" -> canonical verse keys (at most 30, as long passages are only quoted).
const MAX_VERSES = 30;
function studyTargets(ref) {
  const m = ref.match(/^([1-3A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/);
  const [b, c, from] = [m[1], +m[2], +m[3]], to = Math.max(from, +m[4] || from);
  const exists = c >= 1 && c <= (books[bookIndex.get(b)]?.chapters || 0);
  const numbers = [];
  for (let v = from; v <= Math.min(to, from + MAX_VERSES - 1); v++) if (visible().some(t => t.versesAt(key(b, c, v)).length || t.coveredBy.has(key(b, c, v)))) numbers.push(v);
  return { targets: [{ b, c, exists, keys: numbers.map(v => key(b, c, v)) }], truncated: to - from + 1 > MAX_VERSES, title: `${bookName(b)} ${c}:${from}${to > from ? '–' + to : ''}` };
}

// One pop-up on the elements <name>Popup, <name>Title, …; inner: the pop-up that may stand over it.
function popup(name, inner = null) {
  const el = part => $(name + part), box = () => el('Popup');
  let anchor = null, closeTimer = 0, current = null;

  function hide() {
    clearTimeout(closeTimer);
    inner?.hide();
    box().hidden = true;
    anchor?.setAttribute('aria-expanded', 'false');
    anchor = null;
    current = null;
  }
  // Not while the pop-up over it is being read.
  const scheduleClose = () => { clearTimeout(closeTimer); closeTimer = setTimeout(() => { if (inner?.isOpen()) scheduleClose(); else hide(); }, 220); };

  function position() {
    const p = box();
    if (!anchor?.isConnected) return hide();
    if (p.classList.contains('wide') && window.innerWidth < SHEET) {
      p.dataset.side = 'below';
      p.style.left = '0px';
      p.style.top = (window.innerHeight - p.offsetHeight) + 'px';
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) return hide();
    const width = p.offsetWidth, height = p.offsetHeight;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const below = window.innerHeight - rect.bottom - 10, above = rect.top - 10;
    const top = below >= Math.min(height, 240) || below >= above
      ? Math.min(rect.bottom + 8, window.innerHeight - height - 12)
      : Math.max(12, rect.top - height - 8);
    p.dataset.side = top < rect.top ? 'above' : 'below';   // the opening animation moves away from the anchor
    p.style.left = left + 'px';
    p.style.top = Math.max(12, top) + 'px';
  }

  function renderBody() {
    const { targets, canonical, shown } = current;
    const display = get(shown);
    let html = '';
    current.first = null;
    for (const target of targets) {
      if (!target.exists) { html += '<p class="ref-empty">Referința apare astfel în text, dar capitolul nu există.</p>'; continue; }
      if (!target.keys.length) html += '<p class="ref-empty">Versetul nu există în traducerile afișate.</p>';
      for (const ownerKey of target.keys) {
        const canon = canonical(ownerKey);
        const own = display.resolve(canon);
        const text = own && display.verse(own);
        if (text && !current.first) current.first = canon;
        const label = parseKey(own || ownerKey).v;
        html += `<p><sup>${esc(label)}</sup>${text ? esc(text) : `<span class="ref-empty">${esc(display.gapNote(canon))}</span>`}</p>`;
      }
    }
    if (current.truncated) html += `<p class="ref-empty">Pasaj lung: sunt afișate primele ${MAX_VERSES} de versete.</p>`;
    el('Text').innerHTML = html;
    el('Open').hidden = !current.first || !!anchor?.closest('dialog');   // writing a comment is not left for another chapter
    el('Tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.show === shown)));
  }

  function open(button, wide) {
    clearTimeout(closeTimer);
    inner?.hide();
    anchor?.setAttribute('aria-expanded', 'false');
    anchor = button;
    button.setAttribute('aria-expanded', 'true');
    const p = box(), host = button.closest('dialog') || document.body;   // over an open dialog only what is inside it can be used
    if (p.parentNode !== host) host.append(p);
    p.classList.toggle('wide', wide);
  }
  function reveal() {
    box().hidden = false;
    box().scrollTop = 0;
    position();
  }

  // Any other content in the same pop-up (the footnotes under a verse): { title, source, html, wide }. A second
  // click on the same button closes it. Wide: a larger pop-up, as tall as the window allows.
  function showInfo(button, { title, source, html, wide = false }) {
    if (button === anchor) { hide(); return; }
    open(button, wide);
    current = null;
    el('Title').textContent = title;
    el('Source').textContent = source;
    el('Tabs').innerHTML = '';
    el('Text').innerHTML = html;
    el('Open').hidden = true;
    reveal();
  }

  function show(button) {
    if (button === anchor) { clearTimeout(closeTimer); return; }
    open(button, false);
    const tabs = visible();
    if (button.dataset.ref) {
      const { targets, truncated, title } = studyTargets(button.dataset.ref);
      const shown = tabs.some(t => t.id === lastShown) ? lastShown : tabs[0].id;
      current = { targets, truncated, canonical: k => k, shown };
      el('Title').textContent = title;
      el('Source').textContent = button.dataset.source || 'Trimitere din studiu · ' + button.textContent;
    } else {
      const owner = get(button.dataset.t);
      const group = owner.notes[button.dataset.k][+button.dataset.g];
      const link = group.links[+button.dataset.l];
      current = { targets: targetVerses(owner, link), canonical: k => owner.canonical(k), shown: owner.id };
      el('Title').textContent = link.to.map(([b, c, vs]) => `${bookName(b)} ${c}${vs.length ? ':' + vs.join(', ') : ''}`).join('; ');
      el('Source').textContent = `Trimitere ${owner.meta.abbreviation} · ${group.text.slice(link.s, link.e)}`;
    }
    el('Tabs').innerHTML = tabs.length > 1
      ? tabs.map(t => `<button type="button" data-show="${t.id}">${esc(t.meta.abbreviation)}</button>`).join('')
      : '';
    renderBody();
    reveal();
  }

  // The references in the containers open it. .ref-link: by hover, focus or click; .ref-verse (a line of a list): by click only.
  function setup(containers) {
    const p = box(), trigger = e => e.target.closest?.('.ref-link'), pressed = e => e.target.closest?.('.ref-link, .ref-verse');
    for (const container of containers) {
      container.addEventListener('pointerover', e => { if (e.pointerType !== 'touch' && trigger(e)) show(trigger(e)); });
      container.addEventListener('pointerout', e => { if (trigger(e) && !trigger(e).contains(e.relatedTarget) && !p.contains(e.relatedTarget)) scheduleClose(); });
      container.addEventListener('focusin', e => { if (trigger(e)) show(trigger(e)); });
      container.addEventListener('focusout', e => { if (trigger(e) && !p.contains(e.relatedTarget)) scheduleClose(); });
      container.addEventListener('click', e => { const b = pressed(e); if (!b) return; e.preventDefault(); if (b === anchor && b.matches('.ref-verse')) hide(); else show(b); });
    }
    p.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    p.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') scheduleClose(); });
    p.addEventListener('focusin', () => clearTimeout(closeTimer));
    p.addEventListener('focusout', e => { if (!p.contains(e.relatedTarget) && e.relatedTarget !== anchor) scheduleClose(); });
    el('Tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-show]');
      if (b && current) { current.shown = lastShown = b.dataset.show; renderBody(); position(); }
    });
    const back = () => { const a = anchor; hide(); a?.focus({ preventScroll: true }); };
    el('Close').onclick = back;
    el('Open').onclick = () => { const target = current?.first; hide(); if (target) onOpen(target); };
    const covered = () => inner?.isOpen() || (document.querySelector('dialog[open]') && !p.closest('dialog'));   // Escape and clicks belong to what stands over it
    // Before the dialog under it takes the same key (capture); prevented, it does not close.
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !p.hidden && !covered()) { e.preventDefault(); e.stopImmediatePropagation(); back(); } }, true);
    document.addEventListener('click', e => { if (!p.hidden && !covered() && !e.target.closest?.('.ref-link, .ref-verse, .fn, .note-popup') && !(e.target.closest?.('dialog') && !p.closest('dialog'))) hide(); });
    window.addEventListener('resize', () => { if (!p.hidden) position(); });
    // Content that grows after opening (an introduction expanded, pictures loaded) moves the pop-up back into the window.
    const refit = () => { if (!p.hidden) position(); };
    new ResizeObserver(refit).observe(p);
    p.addEventListener('toggle', refit, true);
    p.addEventListener('load', refit, true);
    window.addEventListener('scroll', e => { if (!p.hidden && !p.contains(e.target)) position(); }, { passive: true, capture: true });
  }

  return { setup, hide, showInfo, isOpen: () => !box().hidden, reposition: () => { if (!box().hidden) position(); } };
}

const inner = popup('ref'), main = popup('note', inner);

export const showInfo = main.showInfo;
export const hideNote = main.hide;
export const repositionNote = () => { main.reposition(); inner.reposition(); };

// containers: where references open the pop-up; over: where they open the one that stands over it.
export function setupNotes(containers, options) {
  onOpen = target => { main.hide(); options.onOpen(target); };
  visible = options.visible;
  inner.setup([$('noteText'), ...options.over || []]);
  main.setup(containers);
}
