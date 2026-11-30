// Brief confirmation with optional actions (Undo, or a quick question). One at a time.
let el = null, timer = null;
export function toast(text, opts = {}) {
  if (typeof opts === 'function') opts = { undo: opts };
  el?.remove(); clearTimeout(timer);
  el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
  const acts = (opts.actions || []).concat(opts.undo ? [{ label: 'Undo', fn: opts.undo, quiet: true }] : []);
  el.innerHTML = `<span class="toast-text"></span>${acts.length ? `<span class="toast-acts">${acts.map((a, i) => `<button data-i="${i}" class="${a.quiet ? 'q' : ''}">${a.label}</button>`).join('')}</span>` : ''}`;
  el.querySelector('.toast-text').textContent = text;
  el.querySelectorAll('button').forEach(b => b.onclick = () => { acts[+b.dataset.i].fn(); hide(); });
  document.body.append(el);
  const me = el; requestAnimationFrame(() => me.classList.add('in'));
  timer = setTimeout(hide, opts.ms || 4200);
}
export function hide() { const e = el; if (!e) return; e.classList.remove('in'); setTimeout(() => e.remove(), 300); el = null; }
