// Every change to a task goes through here: update the screen first, then tell the backend.
import { store } from './store.js';
import { call } from './api.js';
import { toast } from './toast.js';
import { ymd, day0 } from './util.js';

const find = id => store.snap.tasks.find(t => t.id === id);
const todayYmd = () => ymd(store.now());

export function toggle(id) {
  const t = find(id); if (!t || t.turnedIn) return;
  t.done = !t.done; t.doneAt = t.done ? store.now() : null;
  const T = store.snap.today;
  if (t.done) { T.ids = T.ids.filter(x => x !== id); if (!T.done.includes(id)) T.done.unshift(id); }
  else { T.done = T.done.filter(x => x !== id); if (t.plan === todayYmd() || !t.plan) T.ids.push(id); }
  navigator.vibrate?.(8);
  store.emit();
  call('task.toggle', { id, done: t.done });
  if (!t.done) return;
  if (store.prefs.askRating !== false && t.estimated !== false) {
    const rate = r => { call('task.rate', { id, cls: t.cls, rating: r }); toast(r === 'right' ? 'Got it' : r === 'hard' ? 'Noted. Estimates for this class will grow a little.' : 'Noted. Estimates for this class will shrink a little.', { ms: 2200 }); };
    toast('Done. How was it?', { actions: [{ label: 'Easy', fn: () => rate('easy') }, { label: 'About right', fn: () => rate('right') }, { label: 'Hard', fn: () => rate('hard') }], undo: () => toggle(id), ms: 6000 });
  } else toast('Marked done', () => toggle(id));
}

export function reorderToday(ids) {
  const T = store.snap.today; T.ids = ids;
  ids.forEach((id, i) => { const t = find(id); if (t) { t.plan = todayYmd(); t.order = i; } });
  store.emit();
  call('today.reorder', { ids });
}

/** Drop into a day group. group: 'today' | 'yyyy-mm-dd' | 'later' */
export function moveToGroup(id, group, ids) {
  if (group === 'today') { reorderToday(ids); return; }
  const T = store.snap.today; T.ids = T.ids.filter(x => !ids.includes(x));
  ids.forEach((x, i) => { const t = find(x); if (t) { t.plan = group; t.order = group === 'later' ? null : i; } });
  store.emit();
  call('day.order', { day: group, ids });
}

/** Finished with the focus timer: real minutes teach the estimates more than a feeling does. */
export function finishTimed(id, actualMins) {
  const t = find(id); if (!t) return;
  const est = t.mins;
  if (!t.done) { t.done = true; t.doneAt = store.now(); const T = store.snap.today; T.ids = T.ids.filter(x => x !== id); if (!T.done.includes(id)) T.done.unshift(id); }
  store.emit();
  call('task.toggle', { id, done: true });
  if (actualMins < Math.max(3, est * 0.2)) { toast(`Done in ${actualMins}m. That's too short to learn from, so estimates stay the same.`, { undo: () => toggle(id) }); return; }
  call('task.rate', { id, cls: t.cls, rating: 'right', actual: actualMins, est });
  toast(`Took ${actualMins}m (estimate was ${est}m). ${store.cls(t.cls).short || 'Task'} estimates updated.`, { undo: () => toggle(id) });
}

/** Apply many day moves at once (from Balance my week). moves: [{ id, day }] */
export function applyMoves(moves) {
  const byDay = {};
  moves.forEach(m => { const t = find(m.id); if (t) { t.plan = m.day; (byDay[m.day] = byDay[m.day] || []).push(m.id); } });
  store.emit();
  Object.keys(byDay).forEach(day => call('day.order', { day, ids: byDay[day] }));
  toast(`Moved ${moves.length} task${moves.length === 1 ? '' : 's'}`, () => { moves.forEach(m => { const t = find(m.id); if (t) t.plan = m.prev || ''; }); store.emit(); moves.forEach(m => call('task.update', { id: m.id, patch: { plan: m.prev || '' } })); });
}

export function toggleFolder(name, ids, done) {
  ids.forEach(id => { const t = find(id); if (t && !t.turnedIn) { t.done = done; t.doneAt = done ? store.now() : null; } });
  const T = store.snap.today;
  if (done) { T.ids = T.ids.filter(x => !ids.includes(x)); ids.forEach(x => { if (!T.done.includes(x)) T.done.push(x); }); }
  store.emit();
  call('folder.toggle', { name, done });
  toast(done ? `Finished ${name}` : `Reopened ${name}`, () => toggleFolder(name, ids, !done));
}

export function moveToTop(id) {
  const ids = [id, ...store.snap.today.ids.filter(x => x !== id)];
  reorderToday(ids);
}

/** patch keys: label, cls, date (yyyy-mm-dd|''), time (HH:MM|''), plan, mins, folder, notes */
export function update(id, patch) {
  const t = find(id); if (!t) return;
  const prev = Object.assign({}, t);
  if ('label' in patch) t.label = patch.label;
  if ('cls' in patch && /^my_/.test(id)) t.cls = patch.cls;
  if ('folder' in patch) t.folder = patch.folder;
  if ('notes' in patch) t.notes = patch.notes;
  if ('mins' in patch) { t.mins = +patch.mins || t.mins; t.estimated = false; }
  if ('date' in patch) { t.due = patch.date ? day0(new Date(patch.date + 'T00:00').getTime()) : (prev.source === 'classroom' ? prev.due : null); t.edited = !!patch.date; }
  if ('time' in patch) { t.time = patch.time ? to12(patch.time) : ''; t.at = null; }
  if ('block' in patch) t.block = patch.block;
  if ('plan' in patch) {
    t.plan = patch.plan; const T = store.snap.today;
    if (patch.plan === todayYmd()) { if (!T.ids.includes(id)) T.ids.push(id); }
    else if (patch.plan) T.ids = T.ids.filter(x => x !== id);
  }
  store.emit();
  call('task.update', { id, patch });
}

export function hideOrDelete(id) {
  const t = find(id); if (!t) return;
  const mine = /^my_/.test(id), list = store.snap.tasks, i = list.indexOf(t);
  list.splice(i, 1); store.snap.today.ids = store.snap.today.ids.filter(x => x !== id);
  store.emit();
  call(mine ? 'task.delete' : 'task.hide', { id });
  toast(mine ? 'Deleted' : 'Hidden from your lists', mine ? null : () => { list.splice(i, 0, t); store.emit(); call('task.hide', { id, hidden: false }); });
}

export function add(o) {
  const id = 'my_local' + Date.now();
  const t = { id, source: 'custom', cls: o.cls || '', label: o.label, due: o.date ? day0(new Date(o.date + 'T00:00').getTime()) : null, time: o.time ? to12(o.time) : '',
    mins: o.mins || 40, effort: 'Medium', folder: o.folder || '', notes: '', done: false, plan: o.plan || '', block: o.block || null, why: '', worth: null, missing: false };
  store.snap.tasks.unshift(t);
  if (o.plan === todayYmd()) store.snap.today.ids.push(id);
  store.emit();
  call('task.add', o);
  toast('Added');
}

function to12(hhmm) { const [h, m] = hhmm.split(':').map(Number); return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; }
export const to24 = t => { const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t || ''); if (!m) return ''; const h = (+m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0); return `${String(h).padStart(2, '0')}:${m[2]}`; };
