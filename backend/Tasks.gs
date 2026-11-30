/**
 * Tasks: one list built from Classroom work, syllabus homework, and your own to-dos,
 * with your edits (overrides) layered on top. Ranking explains itself with a reason.
 */

const TEST_RE = /\b(test|quiz|exam|midterm|final exam|assessment|learning check|evaluaci[oó]n|unit check)\b/i;
const NOT_TEST_RE = /\b(practice|review sheet|study guide|retake form|corrections?)\b/i;

// ---------- state rows (Tasks tab) ----------
const TCOL = { id: 0, source: 1, cls: 2, label: 3, due: 4, time: 5, folder: 6, effort: 7, mins: 8, notes: 9, done: 10, hidden: 11, studyFor: 12, updated: 13, plan: 14, order: 15, block: 16, ok: 17 };
function taskState_() {
  const o = {};
  rows_('Tasks').forEach(r => {
    if (!r[0]) return;
    o[r[0]] = { id: r[0], source: r[1], cls: r[2], label: r[3], due: r[4] instanceof Date ? day0_(r[4]) : (r[4] === '' ? null : r[4]),
      time: r[5], folder: r[6], effort: r[7], mins: r[8] === '' ? null : +r[8], notes: r[9], done: r[10] === true, hidden: r[11] === true, studyFor: r[12],
      updated: r[13] instanceof Date ? r[13].getTime() : null, plan: r[14] instanceof Date ? ymd_(r[14]) : String(r[14] || ''), order: r[15] === '' || r[15] == null ? null : +r[15],
      block: r[16] instanceof Date ? r[16].getTime() : (r[16] === '' || r[16] == null ? null : +r[16]), ok: r[17] === true || r[17] === 'TRUE' || r[17] === 1 };
  });
  return o;
}
function saveTaskState_(id, patch) {
  const s = tab_('Tasks'), data = rows_('Tasks');
  let i = data.findIndex(r => r[0] === id);
  const row = i >= 0 ? data[i] : TABS.Tasks.map(() => '');
  row[0] = id;
  Object.keys(patch).forEach(k => {
    if (!(k in TCOL)) return;
    let v = patch[k];
    if (k === 'due') v = v == null || v === '' ? '' : new Date(v);
    if (v == null) v = '';
    row[TCOL[k]] = v;
  });
  row[TCOL.updated] = new Date();
  if (i >= 0) s.getRange(i + 2, 1, 1, row.length).setValues([row]); else appendRows_('Tasks', [row]);
}
/** Write many task patches with one read and one write. patches: { id: patch } */
function saveTaskStates_(patches) {
  const s = tab_('Tasks'), data = rows_('Tasks'), idx = {};
  data.forEach((r, i) => { if (r[0]) idx[r[0]] = i; });
  const add = [];
  Object.keys(patches).forEach(id => {
    const row = idx[id] != null ? data[idx[id]] : TABS.Tasks.map(() => '');
    row[0] = id;
    Object.keys(patches[id]).forEach(k => { if (k in TCOL) { let v = patches[id][k]; if (k === 'due') v = v == null || v === '' ? '' : new Date(v); row[TCOL[k]] = v == null ? '' : v; } });
    row[TCOL.updated] = new Date();
    if (idx[id] == null) add.push(row);
  });
  if (data.length) s.getRange(2, 1, data.length, TABS.Tasks.length).setValues(data);
  appendRows_('Tasks', add);
}
function deleteTaskState_(id) {
  const data = rows_('Tasks'), i = data.findIndex(r => r[0] === id);
  if (i >= 0) tab_('Tasks').deleteRow(i + 2);
}

// ---------- PURE pieces ----------
function effortFromWorth_(w) { return w == null ? 'Medium' : w >= 0.05 ? 'High' : w >= 0.01 ? 'Medium' : 'Low'; }
function isTest_(label, text) { const s = (label || '') + ' ' + (text || ''); return TEST_RE.test(s) && !NOT_TEST_RE.test(label || ''); }
function cleanTitle_(s) { return String(s || '').replace(/^\s*(anuncio|announcement)\s*:\s*/i, '').trim(); }
function words_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2); }
function similar_(a, b) {
  const A = words_(a), B = words_(b); if (!A.length || !B.length) return false;
  const hit = A.filter(w => B.indexOf(w) >= 0).length;
  return hit / Math.min(A.length, B.length) >= 0.5;
}

/** Share of the class grade a single item carries (0..1), or null when unknown. */
function worthOf_(cls, graded, item) {
  if (cls.type === 'letter' || cls.type === 'standards' || !(item.max > 0)) return null;
  const same = graded.filter(w => w.catName === item.catName && w.counted && w.max > 0);
  const tot = same.reduce((t, w) => t + w.max, 0) + (same.indexOf(item) < 0 ? item.max : 0);
  if (!tot) return null;
  if (cls.type === 'points') { const all = graded.filter(w => w.counted && w.max > 0).reduce((t, w) => t + w.max, 0) || item.max; return item.max / all; }
  const cats = cls.categories || []; const c = cats.filter(x => x.name === item.catName)[0];
  const tw = cats.reduce((t, x) => t + (x.weight || 0), 0) || 1;
  return c ? (c.weight / tw) * (item.max / tot) : null;
}

/**
 * PURE: merge sources into the task list the app shows.
 * input: { classes, graded: {clsId: gradeResult}, syllabus: {clsId: items}, state, effortMins, now }
 */
function buildTasks_(input) {
  const now = input.now, today = day0Pure_(now), out = [], state = input.state || {};
  const keep = w => (w.due == null ? (now - w.created < 21 * 864e5) : w.due >= today - 14 * 864e5 || w.status === 'missing') && w.due !== undefined;

  input.classes.forEach(cls => {
    const g = input.graded[cls.id]; if (!g) return;
    g.items.forEach(w => {
      if (!keep(w)) return;
      if (w.status === 'missing' && w.due < today - 60 * 864e5) return;
      const worth = worthOf_(cls, g.items, w);
      out.push({ id: 'cw_' + w.id, source: 'classroom', ref: w.id, cls: cls.id, label: cleanTitle_(w.title), due: w.due, at: w.at, time: w.time,
        worth: worth, effort: effortFromWorth_(worth), link: w.link, turnedIn: w.status === 'turned_in' || w.status === 'returned' || w.status === 'graded',
        missing: w.status === 'missing', test: isTest_(w.title, w.text), notes: '', folder: '' });
    });
    (input.syllabus[cls.id] || []).forEach(s => {
      const dup = out.some(t => t.cls === cls.id && t.source === 'classroom' && t.due != null && Math.abs(t.due - s.due) <= 864e5 && similar_(t.label, s.label));
      if (dup) return;
      if (s.due < today - 14 * 864e5) return;
      out.push({ id: s.id, source: 'syllabus', cls: cls.id, label: s.label, due: s.due, at: null, time: '', worth: null,
        effort: s.effort, link: s.link, turnedIn: false, missing: false, test: isTest_(s.label) || s.kind === 'deadline' && /test|quiz|exam/i.test(s.label),
        kind: s.kind, notes: s.notes, folder: '' });
    });
  });

  // your own tasks
  Object.keys(state).forEach(id => {
    const s = state[id];
    if (s.source !== 'custom' && s.source !== 'study') return;
    if (s.done && s.due != null && s.due < today - 14 * 864e5) return;
    out.push({ id, source: s.source, cls: s.cls || '', label: s.label, due: s.due, at: null, time: s.time || '', worth: null,
      effort: s.effort || 'Medium', link: '', turnedIn: false, missing: false, test: false, notes: s.notes || '', folder: s.folder || '', studyFor: s.studyFor || '' });
  });

  // overrides + derived fields
  const mins = input.effortMins || { Low: 15, Medium: 40, High: 90 };
  return out.map(t => {
    const s = state[t.id];
    if (s && t.source !== 'custom' && t.source !== 'study') {
      if (s.label) t.label = s.label;
      if (s.effort) t.effort = s.effort;
      if (s.notes) t.notes = s.notes;
      if (s.folder) t.folder = s.folder;
      if (s.due != null && s.due !== '') { t.due = s.due; t.at = null; t.time = s.time || ''; t.edited = true; }
      else if (s.time) { t.time = s.time; t.at = null; t.edited = true; }
      if (s.hidden) t.hidden = true;
    }
    t.done = !!(s && s.done) || t.turnedIn;
    t.plan = s ? s.plan || '' : '';
    t.order = s && s.order != null ? s.order : null;
    t.block = s && s.block ? s.block : null;          // planned start time on your calendar
    t.doneAt = s && s.done && s.updated ? s.updated : null;
    const f = (input.calibration || {})[t.cls] || 1;
    t.mins = s && s.mins ? s.mins : Math.round((mins[t.effort] || 40) * f / 5) * 5 || 5;
    t.estimated = !(s && s.mins);
    if (t.at == null && t.due != null && t.time) { const m = minutesOfPure_(t.time); if (m != null) t.at = t.due + m * 60000; }
    t.ok = !!(s && s.ok);                              // you said it isn't missing (turned in on paper, excused, teacher's mistake)
    t.missing = t.source !== 'syllabus' && !t.done && !t.ok && t.due != null && (t.at != null ? t.at < now : t.due < today);
    return t;
  }).filter(t => !t.hidden && !(t.source === 'syllabus' && !t.done && !t.plan && !t.block && t.due != null && t.due < today));
}

function day0Pure_(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function minutesOfPure_(t) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(String(t || '').trim()); if (!m) return null;
  return ((+m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + (+m[2]);
}

/**
 * PURE: rank open tasks. ctx: { now, classDays: {ymd: [clsId]}, ymd: fn, names: {clsId: short}, tests: [{cls, at|due}] }
 * Each task gets .score and .why (one short reason the user can read).
 */
function rankTasks_(tasks, ctx) {
  const now = ctx.now, today = day0Pure_(now), tmr = today + 864e5;
  const tomorrowClasses = (ctx.classDays && ctx.classDays[ctx.ymd(tmr)]) || [];
  const name = id => (ctx.names && ctx.names[id]) || '';
  const fmtT = t => t.time ? ' ' + t.time : '';
  return tasks.filter(t => !t.done).map(t => {
    let score = 0, why = '';
    const days = t.due == null ? null : Math.round((t.due - today) / 864e5);
    if (t.missing) { score += 100; why = 'Missing' + (t.due != null ? ' since ' + new Date(t.due).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''); }
    else if (days === 0) { score += 70; why = 'Due today' + fmtT(t); }
    else if (days === 1) { score += 55; why = 'Due tomorrow' + fmtT(t); }
    else if (days != null && days <= 7) { score += 40 - days * 4; why = 'Due ' + new Date(t.due).toLocaleDateString('en-US', { weekday: 'long' }); }
    else if (days == null) { score += 8; why = 'No due date'; }
    else { score += 4; }
    if (!t.missing && days != null && days >= 2 && tomorrowClasses.indexOf(t.cls) >= 0) { score += 12; why += ', ' + name(t.cls) + ' meets tomorrow'; }
    if (t.worth != null) { score += Math.min(25, t.worth * 250); if (t.worth >= 0.05) why += ', ' + Math.round(t.worth * 1000) / 10 + '% of grade'; }
    if (t.test) score += 10;
    if (t.studyFor) score += 8;
    if (t.effort === 'High' && days != null && days >= 2) score += 6;     // start big things early
    return Object.assign({}, t, { score: Math.round(score), why: why.replace(/^, /, '') });
  }).sort((a, b) => b.score - a.score || (a.at || a.due || 9e15) - (b.at || b.due || 9e15));
}

/** PURE: split ranked tasks into tonight's plan (fits the minute budget) and the rest. */
function planTonight_(ranked, budget) {
  const plan = [], later = []; let used = 0;
  ranked.forEach(t => {
    const urgent = t.missing || t.why.indexOf('Due today') === 0 || t.why.indexOf('Due tomorrow') === 0;
    if (urgent || used + t.mins <= budget) { plan.push(t); used += t.mins; } else later.push(t);
  });
  return { plan, later, minutes: used };
}

/** PURE: which tasks fit in each free period (greedy by rank, shortest-fit). */
function fitFree_(free, ranked) {
  const used = {};
  return free.map(f => {
    let left = f.mins - 5; const picks = [];
    ranked.forEach(t => { if (!used[t.id] && t.mins <= left) { picks.push(t.id); used[t.id] = 1; left -= t.mins; } });
    return Object.assign({}, f, { tasks: picks });
  });
}

/**
 * PURE: the "Do today" list. Your own choices win:
 *   plan = today      -> in the list
 *   plan = other date / 'later' -> out
 *   no plan           -> suggested if it's missing, or fits tonight's plan
 * Order: your drag order first, then rank. Done-today items stay so progress is visible.
 */
function todayList_(ranked, allTasks, plannedIds, todayYmd, todayStart) {
  const pick = ranked.filter(t => t.plan === todayYmd || (!t.plan && (t.missing || plannedIds.indexOf(t.id) >= 0)));
  const rank = {}; ranked.forEach((t, i) => rank[t.id] = i);
  pick.sort((a, b) => {
    const ao = a.order != null && a.plan === todayYmd, bo = b.order != null && b.plan === todayYmd;
    if (ao && bo) return a.order - b.order;
    if (ao !== bo) return ao ? -1 : 1;
    return rank[a.id] - rank[b.id];
  });
  const done = allTasks.filter(t => t.done && t.doneAt != null && t.doneAt >= todayStart && (t.plan === todayYmd || !t.plan)).map(t => t.id);
  return { ids: pick.map(t => t.id), done: done, minutes: pick.reduce((m, t) => m + t.mins, 0) };
}

/** PURE: blend a 'how hard was it?' answer into the class factor (slowly, so one answer can't swing it). */
function calibrate_(cur, rating, actualMins, estMins) {
  let target = { easy: 0.7, right: 1, hard: 1.45 }[rating];
  if (actualMins && estMins) target = Math.max(0.4, Math.min(2.5, (actualMins / estMins) * (cur || 1)));   // timed: real minutes beat feelings
  if (!target) return cur || 1;
  const f = (cur || 1) * 0.75 + target * 0.25;
  return Math.round(Math.max(0.5, Math.min(2, f)) * 100) / 100;
}

/** PURE: cycle day numbers from all-day calendar events like "Day 3" or "Day 3 (B)". */
function cycleDays_(blocks, ymdFn) {
  const out = {};
  blocks.forEach(b => { if (!b.allDay) return; const m = /\bday\s*([1-9])\b/i.exec(b.title); if (m) out[ymdFn(b.start)] = +m[1]; });
  return out;
}
