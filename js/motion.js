// FLIP: rows that move between renders glide to their new place instead of jumping.
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function flip(root, mutate) {
  if (reduce()) { mutate(); return; }
  const before = new Map();
  root.querySelectorAll('[data-task]').forEach(n => { const r = n.getBoundingClientRect(); if (r.bottom > -200 && r.top < innerHeight + 200) before.set(n.dataset.task + '|' + (n.closest('[data-list]')?.dataset.list || ''), r.top); });
  mutate();
  root.querySelectorAll('[data-task]').forEach(n => {
    const k = n.dataset.task + '|' + (n.closest('[data-list]')?.dataset.list || ''), top = before.get(k);
    if (top == null) return;
    const dy = top - n.getBoundingClientRect().top; if (Math.abs(dy) < 1) return;
    n.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

// Big numbers tick up to their value when a page opens. Keeps the exact text it ends on.
export function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('.headline > b, .gpa > b, .big-grade > span, .stat-n').forEach(el => {
    const txt = el.textContent, m = txt.match(/-?\d+(\.\d+)?/); if (!m) return;
    const end = parseFloat(m[0]), dec = (m[1] || '').length - (m[1] ? 1 : 0), t0 = performance.now(), dur = 650;
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = k < 1 ? txt.replace(m[0], (end * e).toFixed(dec)) : txt; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
