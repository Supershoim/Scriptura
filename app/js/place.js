// The place on the page, kept over a reload: the line at the top of the screen (a verse, a paragraph of a study, a row of a list),
// not a number of pixels, so it is found again when the window, the size of the text or the translations shown have changed.
// Kept for the tab (sessionStorage), and for the next start of the app without an address (localStorage).
import { $, store } from './util.js';

// What the pages are made of, the first that is on the screen counts.
const LINES = ['#columns .row', '#sheetPane :is(p, li, section, .insert-card, .sh-facts)', '#studyDoc > *', '#studyVisual .visblock > *', '#studyCatalog :is(.sitem, .card)', '#studyBookVisual .visblock > *'];
const KEY = 'scriptura:place';
const top = () => ($('topbar').offsetHeight || 0) + 60;
const linesOf = sel => [...document.querySelectorAll(sel)].filter(el => el.offsetParent);

let extra = () => ({}), ready = false, timer = 0;

function now() {
  const place = { hash: location.hash, y: Math.round(scrollY), panel: Math.round($('insertScroll').scrollTop), ...extra() };
  if (scrollY < 8) return place;
  for (const sel of LINES) {
    const list = linesOf(sel), i = list.findIndex(el => el.getBoundingClientRect().bottom > top());
    if (i < 0) continue;
    const r = list[i].getBoundingClientRect();
    return { ...place, sel, i, f: (top() - r.top) / Math.max(1, r.height) };
  }
  return place;
}

function keep() {
  clearTimeout(timer);
  if (!ready) return;
  const place = now();
  try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch {}
  store.set('place', place);
}

// more(): what else describes the page and is not in the address (a search). Called once, at the start.
export function watchPlace(more) {
  extra = more;
  addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(keep, 300); }, { passive: true });
  addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
}

// The place this page was left at, if it is the one the address asks for; without an address, the last one.
export function leftPlace() {
  let place = null;
  try { place = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
  if (!location.hash) place = store.get('place', null);
  return place && (!location.hash || place.hash === location.hash) ? place : null;
}

// Goes there, and stays there while the page is still being filled (notes after verses, pictures, visuals), until the reader moves.
export function returnTo(place) {
  if (!place || place.hash !== location.hash) { ready = true; return; }
  history.scrollRestoration = 'manual';
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'hashchange'], started = performance.now();
  let settled = 0, height = 0, done = false;
  const stop = () => {
    if (done) return;
    done = ready = true;
    inputs.forEach(t => removeEventListener(t, stop, true));
    history.scrollRestoration = 'auto';
  };
  inputs.forEach(t => addEventListener(t, stop, { capture: true, passive: true }));
  const step = () => {
    if (done) return;
    const el = place.sel && linesOf(place.sel)[place.i], tall = document.documentElement.scrollHeight;
    if (el) { const r = el.getBoundingClientRect(), by = r.top + place.f * r.height - top(); if (Math.abs(by) > 1) scrollBy({ top: by, behavior: 'instant' }); }
    else if (!place.sel) scrollTo({ top: place.y, behavior: 'instant' });
    if (place.panel && $('insertScroll').offsetParent) $('insertScroll').scrollTop = place.panel;
    settled = (el || !place.sel) && tall === height ? settled + 1 : 0;
    height = tall;
    // Still for a second and a half, or eight seconds in all.
    if (settled > 25 || performance.now() - started > 8000) stop(); else setTimeout(step, 60);
  };
  step();
}
