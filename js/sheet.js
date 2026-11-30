// One bottom-sheet component for every panel (look, edit task, quick add, settings).
import { icon } from './icons.js';

let openSheet = null;
export function sheet(title, bodyHTML, { onClose, label } = {}) {
  close();
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const el = document.createElement('section'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', label || title);
  el.innerHTML = `<div class="grab"></div><div class="sheet-head"><h2>${title}</h2><button class="iconbtn" data-close aria-label="Close">${icon('close')}</button></div><div class="sheet-body">${bodyHTML}</div>`;
  document.body.append(scrim, el);
  lockScroll(true);
  requestAnimationFrame(() => { scrim.classList.add('open'); el.classList.add('open'); });
  const done = () => { el.classList.remove('open'); scrim.classList.remove('open'); setTimeout(() => { el.remove(); scrim.remove(); }, 380); openSheet = null; lockScroll(false); onClose?.(); removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') done(); };
  scrim.onclick = done; el.querySelector('[data-close]').onclick = done; addEventListener('keydown', esc);
  openSheet = { el, close: done };
  return openSheet;
}
export function close() { openSheet?.close(); }

// Freeze the page behind a sheet so it can't scroll or jump (iOS needs the fixed-body trick).
let savedY = 0;
function lockScroll(on) {
  const b = document.body;
  if (on) { savedY = scrollY; Object.assign(b.style, { position: 'fixed', top: -savedY + 'px', left: '0', right: '0', overflow: 'hidden' }); }
  else { Object.assign(b.style, { position: '', top: '', left: '', right: '', overflow: '' }); scrollTo(0, savedY); }
}
