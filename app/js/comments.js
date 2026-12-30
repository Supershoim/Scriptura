// Comments on verses: right click on a verse, or a long press on a touch screen, opens them for writing. That is the
// author's (lock.js); everyone else reads them in the footnotes (footnotes.js).
//
// They live in data/comments/<BOOK>.json ({ "c:v": [{ date, text, format?, refs?, t? }] }, canonical rows; see tools/comments.mjs).
// Without "t" a comment applies to all translations (shown after the leftmost column); with "t", to that one only.
// Saving goes, in this order:
//  1. through the local server (node tools/serve.mjs): the file is written into data/ and the app rebuilt;
//  2. through the GitHub API, once the lock is open (lock.js: the token, encrypted with a password). Each save
//     is a commit to data/comments/; the Pages workflow then rebuilds the site.
// While unlocked, comments are also read from GitHub, so a device sees the latest ones before the site is rebuilt.
import { $, esc, store, toast, animate } from './util.js';
import { parseKey, key, get, fetchJson, embeddedComments } from './data.js';
import { parseReferences } from './refs.js';
import { mount, fromPlain, loadMarked } from './richtext.js';
import { richBar } from './richbar.js';
import { commentHtml, refName, refText, refsIn } from './commentview.js';
import { github, requireUnlock, openLock, onLockChange, hasServer, api, isAuthor, onAuthorChange } from './lock.js';
import { readFile, writeFile } from './github.js';
import { hideNote } from './notes.js';

const MAX = 12000, PRESS_MS = 550;
const cache = new Map();   // book -> Promise<{ "c:v": [...] }>
let listed = null;         // Promise<Set>: books with comments in this build
let options = { verse: () => null, translations: () => [], onChange: () => {}, enabled: () => true };
let current = null;        // { canon, editing: index or -1 }

const today = () => new Date().toISOString().slice(0, 10);
const fileOf = b => `data/comments/${b}.json`;
const sortVerses = data => Object.fromEntries(Object.entries(data).sort(([x], [y]) => {
  const [a, b] = x.split(':').map(Number), [c, d] = y.split(':').map(Number);
  return a - c || b - d;
}));
// The translation a comment applies to, as shown in the dialog.
export const scopeLabel = t => t ? (options.translations().find(m => m.id === t)?.abbreviation || t) : 'toate traducerile';
const json = data => JSON.stringify(sortVerses(data), null, 2) + '\n';

// ---------- Reading and saving ----------

function fromBuild(b) {
  const embedded = embeddedComments();
  if (embedded) return Promise.resolve(embedded[b] || {});
  listed ??= fetchJson('data/comments/index.json').then(list => new Set(list)).catch(() => new Set());
  return listed.then(set => set.has(b) ? fetchJson(fileOf(b)) : {});
}

export function forBook(b) {
  if (!cache.has(b)) {
    const p = github() ? readFile(fileOf(b)).then(f => f ? JSON.parse(f.text) : {}).catch(() => fromBuild(b)) : fromBuild(b);
    cache.set(b, p);
    p.catch(() => cache.delete(b));
  }
  return cache.get(b);
}

export async function forVerse(canon) {
  const { b, c, v } = parseKey(canon);
  return (await forBook(b))[`${c}:${v}`] || [];
}

class NoStorage extends Error {}

// Applies edit(list) -> list to the verse's comments, on the freshest copy of the file. Returns where it was saved.
async function change(canon, edit, message) {
  const { b, c, v } = parseKey(canon), k = `${c}:${v}`;
  const apply = data => {
    const list = edit([...(data[k] || [])]);
    if (list.length) data[k] = list; else delete data[k];
    return sortVerses(data);
  };
  let saved, where;
  if (await hasServer()) {
    const url = 'file?path=' + encodeURIComponent(fileOf(b));
    const r = await api(url);
    saved = apply(r.ok ? JSON.parse(await r.text()) : {});
    const res = await (await api(url, { method: 'PUT', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: json(saved) })).json();
    if (!res.ok) throw new Error(res.problems || res.error || 'build-ul a refuzat fișierul');
    where = 'local';
  } else if (await requireUnlock()) {
    saved = JSON.parse((await writeFile(fileOf(b), text => json(apply(text ? JSON.parse(text) : {})), message)).text);
    where = 'github';
  } else throw new NoStorage();
  cache.set(b, Promise.resolve(saved));
  options.onChange();
  return where;
}

// ---------- Dialog ----------

// The text is edited as it looks (richtext.js) and kept as Markdown; a comment written before there was any formatting stays
// plain until it is changed. Under the text, "Alte referințe": the verses that go with it, typed or taken from the suggestions.
let rich = null, bar = null, was = null, refs = [], draftTimer = 0;
const textNow = () => rich ? rich.value().trim() : '';
const untouched = () => !!was && textNow() === was.source;
const dirty = () => was ? !untouched() || refs.join() !== was.refs.join() || $('commentScope').value !== was.t : !!textNow() || !!refs.length;

function status(html, kind = '') {
  $('commentStatus').innerHTML = html;
  $('commentStatus').className = 'edit-status ' + kind;
}

async function renderList() {
  const { canon } = current, list = await forVerse(canon);
  const html = await Promise.all(list.map(async (c, i) =>
    `<li${i === current.editing ? ' class="editing"' : ''}><div class="comment-head"><span class="comment-date">${esc(c.date)} · ${esc(scopeLabel(c.t))}</span>` +
    `<span class="comment-actions"><button type="button" class="ghost small" data-cedit="${i}">Editează</button><button type="button" class="ghost small" data-cdel="${i}">Șterge</button></span></div>${await commentHtml(canon, c)}</li>`));
  if (current?.canon !== canon) return;
  $('commentList').innerHTML = html.join('');
  $('commentList').hidden = !list.length;
}

// The choices of "Se aplică la": all translations, or one of those shown (plus the comment's own, if hidden).
function fillScope(t = '') {
  const list = options.translations();
  const extra = t && !list.some(m => m.id === t) ? [{ id: t, abbreviation: t }] : [];
  $('commentScope').innerHTML = '<option value="">Toate traducerile</option>' +
    [...list, ...extra].map(m => `<option value="${esc(m.id)}">Doar ${esc(m.abbreviation)}</option>`).join('');
  $('commentScope').value = t;
}

// i: the comment being edited, or -1 for a new one; draft: { source, refs, t } left unsaved earlier.
function setEditing(i, c = null, draft = null) {
  current.editing = i;
  was = c && { c, source: (c.format === 'md' ? c.text : fromPlain(c.text)).trim(), refs: c.refs || [], t: c.t || '' };
  rich?.stop();
  rich = mount($('commentRich'), draft?.source ?? was?.source ?? '', changed);
  bar.forget();
  refs = [...(draft?.refs || was?.refs || [])];
  fillScope(draft?.t ?? was?.t ?? '');
  $('commentLabel').textContent = i < 0 ? 'Comentariu nou' : 'Editezi comentariul din ' + c.date;
  $('commentSave').textContent = i < 0 ? 'Adaugă' : 'Salvează';
  $('commentCancel').hidden = i < 0;
  $('commentRefInput').value = '';
  $('commentRefNote').textContent = '';
  drawRefs();
  suggest();
  renderList();
}

// What is being written is kept on the device until it is saved or given up: { "ROM 8:28": { source, refs, t, of } }.
function changed() {
  $('commentRich').toggleAttribute('data-empty', !$('commentRich').textContent.trim() && !$('commentRich').querySelector('li'));
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if ($('commentDialog').open && current) { keepDraft(); suggest(); } }, 700);
}
function keepDraft() {
  const all = store.get('commentDrafts', {});
  if (dirty()) all[current.canon] = { source: textNow(), refs, t: $('commentScope').value, ...was && { of: { date: was.c.date, text: was.c.text } } };
  else delete all[current.canon];
  store.set('commentDrafts', all);
}
function dropDraft() {
  clearTimeout(draftTimer);
  const all = store.get('commentDrafts', {});
  delete all[current.canon];
  store.set('commentDrafts', all);
}

function syncHint() {
  const g = github();
  $('commentWhere').textContent = g ? `Se salvează în ${g.repo} pe GitHub (sau local, cu node tools/serve.mjs).` : 'Se salvează local, cu node tools/serve.mjs, sau pe GitHub după deblocare (cu parola).';
  $('commentLock').textContent = g ? 'Salvare pe GitHub: deblocat' : 'Deblochează salvarea pe GitHub';
}

export async function openComments(canon) {
  const verse = isAuthor() && options.verse(canon);
  if (!verse) return;
  try { await loadMarked(); } catch { toast('Editorul nu s-a putut încărca. Verifică conexiunea și încearcă din nou.'); return; }
  current = { canon, editing: -1 };
  $('commentTitle').textContent = verse.title;
  $('commentVerse').innerHTML = `${esc(verse.text)} <cite>${esc(verse.abbr)}</cite>`;
  status('');
  syncHint();
  $('commentDialog').showModal();
  $('commentDialog').scrollTop = 0;
  const draft = store.get('commentDrafts', {})[canon], list = draft?.of ? await forVerse(canon) : [];
  const i = draft?.of ? list.findIndex(c => same(c, draft.of)) : -1;
  setEditing(i, list[i] || null, draft);
  changed();
  if (draft) status('Am păstrat ce scriai aici și n-ai salvat.');
  // On phones the keyboard would cover the verse; focus the field only with a mouse or keyboard.
  if (matchMedia('(pointer: fine)').matches) toEnd();
}

function toEnd() {
  const page = $('commentRich'), r = document.createRange();
  page.focus({ preventScroll: true });
  r.selectNodeContents(page);
  while (r.endContainer.lastChild?.nodeType === 1 && r.endContainer.lastChild.tagName !== 'BR') r.selectNodeContents(r.endContainer.lastChild);
  r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

const same = (x, y) => x.date === y.date && x.text === y.text;

async function save() {
  if (!rich || $('commentSave').disabled) return;
  if ($('commentRefInput').value.trim() && !addTyped()) return;   // references typed but not added yet
  const text = untouched() ? was.c.text : textNow();
  if (!text.trim()) { status('Scrie comentariul înainte de a-l salva.', 'error'); return; }
  if (text.length > MAX) { status(`Comentariul are ${text.length} de caractere, cu tot cu formatare; cel mult ${MAX}.`, 'error'); return; }
  if (!untouched() && rich.lossy() && !confirm('O parte din formatare nu se poate scrie exact în text. Salvezi oricum?')) return;
  const old = was?.c, verse = options.verse(current.canon), t = $('commentScope').value;
  const made = { date: old?.date || today(), text, ...(untouched() ? old.format && { format: old.format } : { format: 'md' }), ...refs.length && { refs: [...refs] }, ...t && { t } };
  $('commentSave').disabled = true;
  status('Se salvează…');
  try {
    const where = await change(current.canon, list => {
      if (!old) return [...list, made];
      const at = list.findIndex(c => same(c, old));   // the list may have changed since it was shown
      if (at < 0) throw new Error('comentariul a fost schimbat sau șters de pe alt dispozitiv. Textul a rămas în câmp.');
      list[at] = made;
      return list;
    }, `${old ? 'Comentariu modificat' : 'Comentariu nou'}: ${verse?.title || current.canon}`);
    dropDraft();
    setEditing(-1);
    changed();
    status(where === 'github' ? 'Salvat pe GitHub. Site-ul publicat îl arată după reconstruire (în jur de un minut).' : 'Salvat în data/comments.', 'ok');
  } catch (e) {
    if (e instanceof NoStorage) status('Comentariul nu s-a salvat: deblochează salvarea pe GitHub sau deschide aplicația cu <code>node tools/serve.mjs</code>. Textul a rămas în câmp.', 'error');
    else status('Nu s-a salvat: ' + esc(e.message), 'error');
  } finally {
    $('commentSave').disabled = false;
  }
}

async function remove(i) {
  const list = await forVerse(current.canon);
  if (!list[i] || !confirm('Ștergi comentariul?')) return;
  const target = list[i], verse = options.verse(current.canon), editing = was && same(was.c, target);
  status('Se șterge…');
  try {
    // By content, not by position: the list on disk may have changed since it was shown.
    await change(current.canon, all => all.filter(c => !same(c, target)), `Comentariu șters: ${verse?.title || current.canon}`);
    if (editing) { dropDraft(); setEditing(-1); } else renderList();
    status('Șters.', 'ok');
  } catch (e) {
    status(e instanceof NoStorage ? 'Nu se poate șterge fără deblocare sau server local.' : 'Nu s-a șters: ' + esc(e.message), 'error');
  }
}

// ---------- "Alte referințe" ----------

function drawRefs() {
  $('commentRefs').innerHTML = refs.map((r, i) => `<li><button type="button" class="ref-verse" data-ref="${esc(r)}" data-source="Din „Alte referințe”" aria-haspopup="dialog" aria-expanded="false">${esc(refName(r))}</button>` +
    `<button type="button" class="vref-x" data-refdel="${i}" aria-label="Scoate ${esc(refName(r))}">×</button></li>`).join('');
  $('commentRefs').hidden = !refs.length;
}

function addRefs(list) {
  const fresh = list.filter(r => !refs.includes(r) && r !== current.canon);
  refs.push(...fresh);
  drawRefs();
  [...$('commentRefs').children].slice(refs.length - fresh.length).forEach(li => animate(li, [{ opacity: 0, scale: .8 }, { opacity: 1, scale: 1 }], { duration: 260 }));
  suggest();
  changed();
}

// What was typed in the field. Returns false when something in it was not understood.
function addTyped() {
  const { refs: found, unknown } = parseReferences($('commentRefInput').value, parseKey(current.canon).b);
  const real = found.filter(refText), missing = found.filter(r => !refText(r)).map(refName);
  addRefs(real);
  $('commentRefInput').value = unknown.join('; ');
  const bad = [...unknown, ...missing];
  $('commentRefNote').textContent = bad.length ? `Nu am găsit: ${bad.join('; ')}. Scrie, de exemplu, Rom 8:28; Isaia 29:14.` : '';
  return !bad.length;
}

// Verses printed as references at this verse in a translation: [["JHN", 1, [1, 2]]] -> "JHN 1:1-2" (canonical numbering).
function printed(t) {
  const out = [];
  for (const own of t.versesAt(current.canon)) for (const g of t.notes?.[own] || []) for (const link of g.links || []) for (const [b, c, vs] of link.to) {
    for (let i = 0; i < vs.length; i++) {
      const from = parseKey(t.canonical(key(b, c, vs[i])));
      let to = from.v;
      while (vs[i + 1] === vs[i] + 1) to = parseKey(t.canonical(key(b, c, vs[++i]))).v;
      out.push(`${from.b} ${from.c}:${from.v}${to > from.v ? '-' + to : ''}`);
    }
  }
  return out;
}

const FEW = 8;
function suggest() {
  const named = refsIn($('commentRich').textContent, current.canon).filter(r => !refs.includes(r)), seen = new Set([...refs, ...named, current.canon]);
  const groups = options.translations().map(m => get(m.id)).filter(t => t?.notes).map(t => [`Sugestii, din trimiterile ${t.meta.abbreviation}`, printed(t)]);
  const own = named.length ? `<div class="vref-group" role="group" aria-label="Din text"><span>Numite în comentariu, apar singure</span>${named.map(r => `<button type="button" class="ref-verse" data-ref="${esc(r)}" data-source="Trimitere din comentariu" aria-haspopup="dialog" aria-expanded="false">${esc(refName(r))}</button>`).join('')}</div>` : '';
  $('commentSuggest').innerHTML = own + groups.map(([name, list], g) => {
    const fresh = [...new Set(list)].filter(r => !seen.has(r) && refText(r));
    fresh.forEach(r => seen.add(r));
    if (!fresh.length) return '';
    const few = current.more?.has(g) ? fresh : fresh.slice(0, FEW);
    return `<div class="vref-group" role="group" aria-label="${esc(name)}"><span>${esc(name)}</span>${few.map(r => `<button type="button" data-refadd="${esc(r)}" data-tip-t="${esc(refName(r))}" data-tip="${esc(refText(r).slice(0, 220))}" aria-label="Adaugă ${esc(refName(r))}">${esc(refName(r))}</button>`).join('')}` +
      `${fresh.length > few.length ? `<button type="button" class="ghost" data-refmore="${g}">încă ${fresh.length - few.length}</button>` : ''}</div>`;
  }).join('');
}

// ---------- Gestures ----------

// Right click (mouse), the context-menu key, or a long press (touch) on a verse row. With comments switched
// off (options.enabled), the browser keeps its own menu.
function gestures(container) {
  const rowOf = target => target.closest?.('.row[data-k]');
  let timer = 0, start = null, pressed = false;
  const cancel = () => { clearTimeout(timer); start = null; };
  container.addEventListener('pointerdown', e => {
    pressed = false;
    if (e.pointerType !== 'touch' || !isAuthor() || !options.enabled() || !rowOf(e.target) || e.target.closest('button, a')) return;
    start = { x: e.clientX, y: e.clientY, row: rowOf(e.target) };
    timer = setTimeout(() => {
      pressed = true;
      getSelection()?.removeAllRanges();
      navigator.vibrate?.(12);
      openComments(start.row.dataset.k);
      start = null;
    }, PRESS_MS);
  });
  container.addEventListener('pointermove', e => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel(); });
  for (const type of ['pointerup', 'pointercancel']) container.addEventListener(type, cancel);
  // The click that ends a long press must not also select the verse or open a reference.
  container.addEventListener('click', e => { if (pressed) { pressed = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  container.addEventListener('contextmenu', e => {
    const row = rowOf(e.target);
    if (!row || !isAuthor() || !options.enabled()) return;
    // Touch: the long press above handles it; the browser's own menu would compete with it.
    if (start || pressed) { e.preventDefault(); return; }
    // With text selected in the verse, the browser's menu stays (to copy it).
    const sel = getSelection();
    if (sel && !sel.isCollapsed && row.contains(sel.anchorNode)) return;
    e.preventDefault();
    openComments(row.dataset.k);
  });
}

export function setupComments(container, opts) {
  options = { ...options, ...opts };
  gestures(container);
  // The bar of the study editor, without the headings of a whole study.
  $('commentBar').innerHTML = $('editBar').innerHTML;
  $('commentBar').querySelectorAll('[data-part="block"] option').forEach(o => { if (/^h[12]$/.test(o.value)) o.remove(); });
  bar = richBar($('commentBar'), $('commentRich'), { on: () => $('commentDialog').open, typed: true });
  $('commentSave').addEventListener('click', save);
  $('commentCancel').addEventListener('click', () => { dropDraft(); setEditing(-1); changed(); status(''); });
  $('commentDialog').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === 's')) { e.preventDefault(); save(); } });
  $('commentScope').addEventListener('change', changed);
  $('commentList').addEventListener('click', async e => {
    const ed = e.target.closest('[data-cedit]'), del = e.target.closest('[data-cdel]');
    if (ed) {
      if (dirty() && !confirm('Renunți la ce ai scris și n-ai salvat?')) return;
      dropDraft();
      const i = +ed.dataset.cedit;
      setEditing(i, (await forVerse(current.canon))[i]);
      changed();
      status('');
      $('commentLabel').scrollIntoView({ block: 'start', behavior: 'smooth' });
      toEnd();
    }
    if (del) remove(+del.dataset.cdel);
  });
  $('commentRefAdd').addEventListener('click', () => { addTyped(); $('commentRefInput').focus(); });
  $('commentRefInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addTyped(); } });
  $('commentRefs').addEventListener('click', e => { const x = e.target.closest('[data-refdel]'); if (x) { refs.splice(+x.dataset.refdel, 1); drawRefs(); suggest(); changed(); } });
  $('commentSuggest').addEventListener('click', e => {
    const add = e.target.closest('[data-refadd]'), more = e.target.closest('[data-refmore]');
    if (add) addRefs([add.dataset.refadd]);
    if (more) { (current.more ||= new Set()).add(+more.dataset.refmore); suggest(); }
  });
  $('commentLock').addEventListener('click', () => openLock());
  // Unlocking switches reading to GitHub (fresher than the build); locking back to the build.
  onLockChange(() => { cache.clear(); if ($('commentDialog').open) { syncHint(); renderList(); } options.onChange(); });
  addEventListener('pagehide', () => { if ($('commentDialog').open && current && rich) keepDraft(); });
  // Closed with something unsaved: it waits on this device for the next time.
  $('commentDialog').addEventListener('close', () => {
    hideNote();
    clearTimeout(draftTimer);
    keepDraft();
    if (dirty()) toast('Comentariul nesalvat te așteaptă la acest verset.');
    rich?.stop();
    rich = null;
  });
}
