// Small, dependency-free helpers shared by every view.

export const DAY = 864e5;
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

export const day0 = ms => { const d = new Date(ms ?? Date.now()); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const ymd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const clock = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', ' ');
export const clockShort = ms => { const d = new Date(ms); const h = d.getHours() % 12 || 12, m = d.getMinutes(); return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}:00`; };
export const weekday = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'long' });
export const monthDay = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** "today", "tomorrow", "Wednesday", "Dec 14" */
export function relDay(ms, now = Date.now()) {
  if (ms == null) return 'no due date';
  const d = Math.round((day0(ms) - day0(now)) / DAY);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  if (d > 1 && d < 7) return weekday(ms);
  return monthDay(ms);
}
export function ago(ms, now = Date.now()) {
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return relDay(ms, now) === 'yesterday' ? 'yesterday' : monthDay(ms);
}
export const mins = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : `${m}m`;
export const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
export const pct = (x, d = 1) => x == null ? '–' : `${x.toFixed(d)}%`;

/** Event delegation: on(root, 'click', '[data-act]', fn) */
export function on(root, type, sel, fn) {
  root.addEventListener(type, e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); });
}
