// Grades the app can't read from Classroom and you need to type in:
//  - skill-level classes (Bio, languages): graded assessments with no level entered yet
//  - letter classes: no letter entered yet
import { store } from '../store.js';

const ASSESS = /learning check|test|quiz|exam|lab\b|project|assessment|evaluaci|essay|presentation|write-?up/i;
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function gradesToEnter(s = store.snap) {
  if (!s || !s.classes) return [];
  const skip = (store.prefs.hints && store.prefs.hints.noScore) || {}, now = store.now(), out = [];
  s.classes.forEach(c => {
    if (c.type === 'letter' && !c.letter && !skip['L:' + c.id]) out.push({ key: 'L:' + c.id, cls: c.id, kind: 'letter', title: 'Your current letter' });
    if (c.type !== 'standards') return;
    const have = (c.rows || []).map(r => norm(r.a));
    (c.items || []).forEach(w => {
      if (skip[w.id] || !ASSESS.test(w.title)) return;
      const done = w.status === 'returned' || w.status === 'graded' || (w.due != null && w.due < now - 2 * 864e5 && w.status !== 'open' && w.status !== 'missing');
      if (!done) return;
      const t = norm(w.title);
      if (have.some(a => a && (a === t || t.includes(a) || a.includes(t)))) return;
      out.push({ key: w.id, cls: c.id, kind: 'level', title: w.title, item: w.id });
    });
  });
  return out;
}

export function dismissToEnter(key) {
  const h = Object.assign({}, store.prefs.hints), n = Object.assign({}, h.noScore || {}); n[key] = 1; h.noScore = n;
  store.savePrefsQuiet({ hints: h });
}
