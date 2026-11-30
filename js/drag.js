// Drag a task by its handle anywhere in the list, including into another day.
// A line shows where it will land. onDrop({ id, group, ids }) gets the target group's new order.
export function makeAgendaSortable(root, onDrop) {
  root.addEventListener('pointerdown', e => {
    const handle = e.target.closest('[data-handle]'); if (!handle || !root.contains(handle)) return;
    const row = handle.closest('[data-task], .folder'); if (!row) return;
    const isFolder = row.classList.contains('folder');
    const movingIds = isFolder ? [...row.querySelectorAll('[data-task]')].map(n => n.dataset.task) : [row.dataset.task];
    e.preventDefault(); handle.setPointerCapture(e.pointerId);
    const startY = e.clientY, line = document.createElement('div'); line.className = 'drop-line'; document.body.append(line);
    row.classList.add('lifted'); navigator.vibrate?.(10);
    let target = null, lastY = startY, raf = 0;
    const hidden = n => { for (let p = n.parentElement; p && p !== root; p = p.parentElement) if (p.classList.contains('collapse') && p.parentElement.classList.contains('shut')) return true; return false; };
    const visible = () => [...root.querySelectorAll('[data-task][data-group], [data-drop]')].filter(n => n !== row && !row.contains(n) && n.offsetParent !== null && !hidden(n));
    const place = y => {
      const items = visible(); if (!items.length) return;
      let k = items.findIndex(n => { const b = n.getBoundingClientRect(); return y < b.top + b.height / 2; });
      // the drop goes after items[k-1] (or after the last item)
      const prev = k === -1 ? items[items.length - 1] : items[k - 1];
      target = null; line.style.opacity = 0;
      if (!prev) return;
      const group = prev.dataset.drop || prev.dataset.group;
      const head = root.querySelector(`[data-drop="${group}"]`);
      if (!head || head.dataset.accept !== '1') return;
      const b = prev.getBoundingClientRect();
      line.style.cssText = `opacity:1;top:${b.bottom + scrollY + 1}px;left:${b.left + 8}px;width:${b.width - 16}px`;
      target = prev.dataset.drop ? { group, first: true } : { group, after: prev.dataset.task };
    };
    const prevTask = n => { let p = n.previousElementSibling; while (p && !p.dataset.task) p = p.previousElementSibling; return p && p.dataset.group === n.dataset.group ? p.dataset.task : null; };
    const move = ev => {
      lastY = ev.clientY; row.style.transform = `translateY(${ev.clientY - startY}px) scale(1.02)`;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => place(lastY));
      if (ev.clientY < 90) scrollBy(0, -12); if (ev.clientY > innerHeight - 120) scrollBy(0, 12);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      row.style.transform = ''; row.classList.remove('lifted'); line.remove();
      if (!target) return;
      const id = movingIds[0];
      const ids = [...root.querySelectorAll(`[data-task][data-group="${target.group}"]`)].map(n => n.dataset.task).filter(x => !movingIds.includes(x));
      const at = target.first || !target.after ? 0 : ids.indexOf(target.after) + 1;
      ids.splice(at, 0, ...movingIds);
      // move the row in the page right away so nothing jumps when the list re-renders
      const anchor = target.first || !target.after ? root.querySelector(`[data-drop="${target.group}"]`) : root.querySelector(`[data-task="${target.after}"]`);
      if (anchor) { const host = target.first || !target.after ? anchor.closest('.day').querySelector('.day-body') : null; if (host) host.prepend(row); else anchor.after(row); }
      onDrop({ id, group: target.group, ids });
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}
