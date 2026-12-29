export const $ = id => document.getElementById(id);

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Case- and diacritic-insensitive form. Keeps string length equal to the input for highlight offsets.
export const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ş/g, 's').replace(/ţ/g, 't');

// An icon of the sprite at the top of index.html.
export const icon = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Motion that shows what changed (a new chapter, an opened study). Nothing moves when the system asks for less motion.
export function animate(el, frames, options) {
  if (el && !matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate(frames, { duration: 320, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards', ...options });
}
export const slideIn = (el, x, y, options) => animate(el, [{ opacity: 0, translate: `${x}px ${y}px` }, { opacity: 1, translate: '0 0' }], options);

// A change of the page that the browser draws as one movement: what has the same name before and after (view-transition-name
// in styles.css, under [data-move="<kind>"]) travels to its new place. Elsewhere the change is simply made. Resolves when it is made.
let moving = null;
export async function transition(kind, change, after = () => {}) {
  const root = document.documentElement;
  if (!document.startViewTransition || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { await change(); after(); return; }
  root.dataset.move = kind;
  const move = moving = document.startViewTransition(change);
  move.ready.catch(() => {});   // skipped: the change is made all the same
  move.finished.catch(() => {}).then(() => { after(); if (moving === move) delete root.dataset.move; });
  await move.updateCallbackDone;
}

export const store = {
  get(key, fallback) { try { const v = localStorage.getItem('scriptura:' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('scriptura:' + key, JSON.stringify(value)); } catch {} }
};

export function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3000);
}

export async function copyText(text) {
  let copied = false;
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  }
  if (!copied) {
    // Fallback for file:// pages and browsers that refuse the clipboard API.
    const previous = document.activeElement, area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.append(area);
    try { area.focus(); area.select(); area.setSelectionRange(0, text.length); copied = document.execCommand('copy'); } catch {}
    finally { area.remove(); previous?.focus({ preventScroll: true }); }
  }
  toast(copied ? 'Text copiat în clipboard.' : 'Copierea nu este disponibilă. Poți selecta textul manual.');
  return copied;
}
