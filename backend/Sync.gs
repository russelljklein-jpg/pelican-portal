/**
 * Background jobs (installed as time triggers in the student's copy):
 *   syncJob     hourly : refresh from Classroom/Calendar, write the feed, keep reminders current
 *   recapJob    Sunday : weekly recap email (if turned on)
 */

function syncJob() {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return;
  try { sync_(); } finally { lock.releaseLock(); }
}

function sync_() {
  const snap = snapshot_(true);
  const S = settings_();
  diffFeed_(snap, S);
  recordHistory_(snap);
  if (S.features.reminders) { try { syncReminders_(snap); } catch (e) { console.log('reminders: ' + e); } }
  invalidate_(); cachePut_('snap', snapshot_(false), 6 * 3600);   // rebuild with the new feed rows
  return snap;
}

/** PURE-ish: compare snapshot to what we saw last time, produce feed entries. */
function diffEvents_(snap, last) {
  const ev = [], seenG = {}, seenW = {}, first = !last.seenWork || !last.seenWork.length;
  (last.seenGraded || []).forEach(id => seenG[id] = 1);
  (last.seenWork || []).forEach(id => seenW[id] = 1);
  snap.classes.forEach(c => {
    c.items.forEach(w => {
      if (!first && w.score != null && !seenG[w.id])
        ev.push(['grade', c.id, c.short + ': ' + w.title + ' graded ' + fmtScore_(w.score) + (w.max ? '/' + w.max + ' (' + Math.round(w.score / w.max * 1000) / 10 + '%)' : ''), w.id]);
      if (!first && !seenW[w.id] && w.status !== 'graded')
        ev.push(['new', c.id, c.short + ': new assignment, ' + w.title + (w.due ? ', due ' + fmt_(w.due, 'EEE M/d') : ''), w.id]);
    });
    const prev = (last.lastGrades || {})[c.id];
    if (prev && c.letter && prev.letter && prev.letter !== c.letter)
      ev.push(['change', c.id, c.short + ' went ' + prev.letter + ' → ' + c.letter + (c.pct != null && prev.pct != null ? ' (' + prev.pct.toFixed(1) + '% → ' + c.pct.toFixed(1) + '%)' : ''), '']);
  });
  const prevMissing = {}; (last.lastMissing || []).forEach(id => prevMissing[id] = 1);
  if (!first) snap.tasks.forEach(t => { if (t.missing && !prevMissing[t.id] && t.source === 'classroom') ev.push(['missing', t.cls, t.label + ' is now missing', t.id]); });
  return ev;
}
function fmtScore_(x) { return Math.round(x * 100) / 100; }

function diffFeed_(snap, S) {
  const ev = diffEvents_(snap, S);
  ev.forEach(e => feed_(e[0], e[1], e[2], e[3]));
  const lastGrades = {}; snap.classes.forEach(c => lastGrades[c.id] = { letter: c.letter, pct: c.pct });
  saveSettings_({
    seenGraded: [].concat.apply([], snap.classes.map(c => c.items.filter(w => w.score != null).map(w => w.id))),
    seenWork: [].concat.apply([], snap.classes.map(c => c.items.map(w => w.id))),
    lastMissing: snap.tasks.filter(t => t.missing).map(t => t.id),
    lastGrades,
  });
  if (S.features.recap && ev.some(e => e[0] === 'grade' || e[0] === 'change')) { /* included in the weekly recap */ }
}

function recordHistory_(snap) {
  const rows = rows_('History'), today = ymd_(Date.now());
  if (rows.length && rows[rows.length - 1][0] instanceof Date && ymd_(rows[rows.length - 1][0]) === today) return;
  const g = {}; snap.classes.forEach(c => g[c.id] = [c.pct == null ? null : Math.round(c.pct * 100) / 100, c.letter]);
  appendRows_('History', [[new Date(), JSON.stringify(g), snap.gpa.current == null ? '' : Math.round(snap.gpa.current * 100) / 100]]);
}

// ======================================================================
// Reminders: a "Pelican Portal" calendar the phone's calendar app alerts from
// ======================================================================
function reminderCal_() {
  const id = prop_('REMINDER_CAL', '');
  let cal = id ? CalendarApp.getCalendarById(id) : null;
  if (!cal) {
    cal = CalendarApp.createCalendar('Pelican Portal', { color: CalendarApp.Color.RED, summary: 'Due dates and test reminders from Pelican Portal. Managed automatically.' });
    props_().setProperty('REMINDER_CAL', cal.getId());
  }
  return cal;
}

function syncReminders_(snap) {
  const S = settings_(), cal = reminderCal_(), now = Date.now(), horizon = now + 14 * DAY;
  const names = {}; snap.classes.forEach(c => names[c.id] = c.short);
  const want = {};
  snap.tasks.forEach(t => {
    if (t.done || t.due == null || t.due > horizon || t.missing) return;
    const at = t.at ? t.at : t.due - 4 * 3600000;                // no due time: remind at 8 PM the night before
    want['t:' + t.id] = { title: '📌 ' + t.label + (names[t.cls] ? ' · ' + names[t.cls] : ''), start: at, mins: t.at ? S.reminderLead : 0, desc: (t.why || '') + (t.link ? '\n' + t.link : '') };
  });
  snap.tests.forEach(t => {
    want['x:' + t.id] = { title: '📝 ' + (names[t.cls] || '') + ' test: ' + t.title, allDay: t.day, mins: 0, desc: 'Test radar. ' + (t.link || '') };
  });
  const map = settings_().remEvents || {}, next = {};
  Object.keys(want).forEach(k => {
    const w = want[k], sig = hash_(JSON.stringify(w)), old = map[k];
    if (old && old.sig === sig) { next[k] = old; return; }
    if (old) { try { cal.getEventById(old.id).deleteEvent(); } catch (e) {} }
    let ev;
    if (w.allDay) { ev = cal.createAllDayEvent(w.title, new Date(w.allDay), { description: w.desc }); ev.removeAllReminders(); ev.addPopupReminder(15 * 60 + 24 * 60 * 2); }
    else { ev = cal.createEvent(w.title, new Date(w.start), new Date(w.start + 15 * 60000), { description: w.desc }); ev.removeAllReminders(); ev.addPopupReminder(w.mins || 0); }
    next[k] = { id: ev.getId(), sig };
  });
  Object.keys(map).forEach(k => { if (!next[k]) { try { cal.getEventById(map[k].id).deleteEvent(); } catch (e) {} } });
  saveSettings_({ remEvents: next });
}

function clearReminders_() {
  const map = settings_().remEvents || {}, id = prop_('REMINDER_CAL', '');
  if (!id) return;
  const cal = CalendarApp.getCalendarById(id); if (!cal) return;
  Object.keys(map).forEach(k => { try { cal.getEventById(map[k].id).deleteEvent(); } catch (e) {} });
  saveSettings_({ remEvents: {} });
}

// ======================================================================
// Weekly recap email
// ======================================================================
function recapJob() {
  const S = settings_(); if (!S.features.recap) return;
  const snap = snapshot_(true), now = Date.now(), wk = now + 7 * DAY;
  const names = {}; snap.classes.forEach(c => names[c.id] = c.short);
  const due = snap.tasks.filter(t => !t.done && t.due != null && t.due <= wk).sort(by_(t => t.at || t.due));
  const missing = snap.tasks.filter(t => t.missing);
  const changes = recentFeed_(7).filter(f => f.type === 'grade' || f.type === 'change');
  const li = a => a.map(x => '<li>' + x + '</li>').join('');
  const html = '<div style="font:15px -apple-system,Helvetica,Arial;color:#1d1d1f;max-width:560px">' +
    '<h2 style="color:#7a1a30;margin:0 0 4px">Your week ahead</h2><p style="color:#666;margin:0 0 16px">' + fmt_(now, 'EEEE, MMMM d') + '</p>' +
    '<p><b>GPA</b> ' + (snap.gpa.current != null ? snap.gpa.current.toFixed(2) : '–') + ' &nbsp; ' + snap.classes.filter(c => c.letter).map(c => c.short + ' ' + c.letter).join(' · ') + '</p>' +
    (missing.length ? '<h3 style="color:#b3122b">Missing (' + missing.length + ')</h3><ul>' + li(missing.map(t => names[t.cls] + ': ' + t.label)) + '</ul>' : '') +
    (snap.tests.length ? '<h3>Tests coming up</h3><ul>' + li(snap.tests.filter(t => t.days <= 10).map(t => names[t.cls] + ': ' + t.title + ' · ' + fmt_(t.day, 'EEE M/d'))) + '</ul>' : '') +
    '<h3>Due this week (' + due.length + ')</h3><ul>' + li(due.map(t => fmt_(t.due, 'EEE') + ' · ' + names[t.cls] + ': ' + t.label + (t.time ? ' (' + t.time + ')' : ''))) + '</ul>' +
    (changes.length ? '<h3>Grades this week</h3><ul>' + li(changes.map(f => f.text)) + '</ul>' : '') +
    '</div>';
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'Pelican Portal · week of ' + fmt_(now, 'MMM d'), htmlBody: html });
}

// ======================================================================
// Your planned work blocks -> the "Pelican Portal" Google Calendar (on demand, from the app's button)
// ======================================================================
function pushPlan_(snap) {
  const cal = reminderCal_(), map = settings_().planEvents || {}, next = {}, names = {};
  snap.classes.forEach(c => names[c.id] = c.short);
  let made = 0, moved = 0, removed = 0;
  snap.tasks.filter(t => t.block && !t.done).forEach(t => {
    const end = t.block + (t.mins || 30) * 60000, title = (names[t.cls] ? names[t.cls] + ': ' : '') + t.label, sig = hash_(title + t.block + end);
    const old = map[t.id];
    if (old && old.sig === sig) { next[t.id] = old; return; }
    if (old) { try { cal.getEventById(old.id).deleteEvent(); } catch (e) {} moved++; } else made++;
    const ev = cal.createEvent(title, new Date(t.block), new Date(end), { description: 'Planned in Pelican Portal' + (t.link ? '\n' + t.link : '') });
    ev.removeAllReminders(); ev.addPopupReminder(5);
    next[t.id] = { id: ev.getId(), sig };
  });
  Object.keys(map).forEach(k => { if (!next[k]) { try { cal.getEventById(map[k].id).deleteEvent(); removed++; } catch (e) {} } });
  saveSettings_({ planEvents: next });
  return { made, moved, removed, total: Object.keys(next).length };
}
