/**
 * JSON API for the app.  POST body (text/plain): {"key": "...", "fn": "task.update", "args": {...}}
 * Deployed as: Execute as me · Anyone. Every call must carry the secret key from setup.
 */

function doPost(e) {
  let req = {};
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Bad request' }); }
  return json_(handle_(req.key, req.fn, req.args || {}));
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.key && p.fn) { let args = {}; try { args = JSON.parse(p.args || '{}'); } catch (x) {} return json_(handle_(p.key, p.fn, args)); }
  // The app itself. Its code and images load from GitHub Pages; this page runs it as the student who opened it.
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('Pelican Portal')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setFaviconUrl(APP_URL + 'img/icon-192.png')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** For the app page (google.script.run): runs as the signed-in student, so no key is needed. Returns JSON text. */
function api(fn, argsJson) {
  let a = {}; try { a = JSON.parse(argsJson || '{}'); } catch (x) {}
  const lock = MUTATIONS[fn] ? LockService.getUserLock() : null;
  if (lock && !lock.tryLock(25000)) return JSON.stringify({ ok: false, error: 'Busy, try again' });
  try {
    if (fn === 'setup.finish') { try { installTriggers_(); } catch (e) { console.log('triggers: ' + e); } }   // hourly sync + Sunday recap, as this student
    const r = route_(fn, a);
    // Changes answer right away; the app already shows them and asks for a fresh snapshot a moment later.
    if (MUTATIONS[fn]) { invalidate_(); return JSON.stringify({ ok: true, result: r, stale: fn !== 'setup.finish' }); }
    return JSON.stringify({ ok: true, result: r });
  } catch (e) {
    console.error(fn + ': ' + e.stack);
    return JSON.stringify({ ok: false, error: String(e.message || e) });
  } finally { if (lock) lock.releaseLock(); }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function keyOk_(k) {
  const real = prop_('API_KEY', '');
  if (!real || !k || String(k).length !== real.length) return false;
  let d = 0; for (let i = 0; i < real.length; i++) d |= real.charCodeAt(i) ^ String(k).charCodeAt(i);
  return d === 0;
}

const MUTATIONS = { 'calendar.push': 1, 'task.rate': 1, 'today.reorder': 1, 'day.order': 1, 'task.add': 1, 'task.update': 1, 'task.toggle': 1, 'task.hide': 1, 'task.delete': 1, 'folder.toggle': 1, 'score.set': 1, 'score.delete': 1, 'study.accept': 1, 'study.dismiss': 1, 'settings.save': 1, 'setup.finish': 1, 'calibration.reset': 1 };

function handle_(key, fn, a) {
  if (!keyOk_(key)) return { ok: false, error: 'Not connected. Re-link the app from your Pelican Portal sheet.' };
  const lock = MUTATIONS[fn] ? LockService.getUserLock() : null;
  if (lock && !lock.tryLock(25000)) return { ok: false, error: 'Busy, try again' };
  try {
    const r = route_(fn, a);
    if (MUTATIONS[fn]) { invalidate_(); return { ok: true, result: r, snapshot: snapshot_(false) }; }
    return { ok: true, result: r };
  } catch (e) {
    console.error(fn + ': ' + e.stack);
    return { ok: false, error: String(e.message || e) };
  } finally { if (lock) lock.releaseLock(); }
}

function route_(fn, a) {
  switch (fn) {
    case 'ping': return { v: PP_VERSION, email: Session.getEffectiveUser().getEmail(), setup: !!settings_().classes.length, uiPrefs: settings_().uiPrefs || null };
    case 'snapshot': return snapshot_(!!a.fresh);
    case 'sync': return sync_();

    case 'task.add': {
      const id = uid_('my');
      saveTaskState_(id, { source: a.studyFor ? 'study' : 'custom', cls: a.cls || '', label: String(a.label || '').trim(), due: parseYmd_(a.date),
        time: to12_(a.time), folder: a.folder || '', effort: a.effort || 'Medium', mins: a.mins || '', notes: a.notes || '', studyFor: a.studyFor || '', plan: a.plan || '', block: a.block ? +a.block : '' });
      return { id };
    }
    case 'task.update': {
      const p = a.patch || {}, out = {};
      ['label', 'folder', 'effort', 'notes', 'mins', 'cls', 'plan', 'order', 'block', 'ok'].forEach(k => { if (k in p) out[k] = p[k] == null ? '' : p[k]; });
      if ('date' in p) out.due = parseYmd_(p.date);
      if ('time' in p) out.time = to12_(p.time);
      const isMine = /^my_/.test(a.id);
      if (!isMine) { delete out.cls; }
      if (!isMine && 'date' in p && !p.date) { out.due = ''; out.time = 'time' in p ? to12_(p.time) : ''; }
      out.source = isMine ? undefined : (/^syl_/.test(a.id) ? 'syllabus' : 'classroom');
      if (out.source === undefined) delete out.source;
      saveTaskState_(a.id, out);
      return {};
    }
    case 'today.reorder': {
      const day = ymd_(Date.now()), patches = {};
      (a.ids || []).forEach((id, i) => { patches[id] = Object.assign({ plan: day, order: i }, /^my_/.test(id) ? {} : { source: /^syl_/.test(id) ? 'syllabus' : 'classroom' }); });
      saveTaskStates_(patches);
      return {};
    }
    case 'day.order': {      // move/reorder within any day. day: 'yyyy-mm-dd' | 'later'
      const patches = {};
      (a.ids || []).forEach((id, i) => { patches[id] = Object.assign({ plan: a.day, order: a.day === 'later' ? '' : i }, /^my_/.test(id) ? {} : { source: /^syl_/.test(id) ? 'syllabus' : 'classroom' }); });
      saveTaskStates_(patches);
      return {};
    }
    case 'task.rate': {        // optional answer after finishing: easy | right | hard
      const cal = Object.assign({}, settings_().calibration || {});
      cal[a.cls || '_'] = calibrate_(cal[a.cls || '_'], a.rating, a.actual, a.est);
      saveSettings_({ calibration: cal });
      return { factor: cal[a.cls || '_'] };
    }
    case 'calendar.push': return pushPlan_(snapshot_(false));
    case 'calibration.reset': saveSettings_({ calibration: {} }); return {};
    case 'task.toggle': saveTaskState_(a.id, Object.assign({ done: !!a.done }, /^my_/.test(a.id) ? {} : { source: /^syl_/.test(a.id) ? 'syllabus' : 'classroom' })); return {};
    case 'task.hide': saveTaskState_(a.id, { hidden: a.hidden !== false, source: /^syl_/.test(a.id) ? 'syllabus' : 'classroom' }); return {};
    case 'task.delete': if (/^my_/.test(a.id)) deleteTaskState_(a.id); return {};
    case 'folder.toggle': {
      const snap = snapshot_(false);
      snap.tasks.filter(t => t.folder === a.name && !t.turnedIn).forEach(t => saveTaskState_(t.id, Object.assign({ done: !!a.done }, /^my_/.test(t.id) ? {} : { source: t.source })));
      return {};
    }

    case 'score.set': {
      const id = a.id || uid_('sc');
      const row = [id, a.cls, a.assessment || '', a.date ? new Date(parseYmd_(a.date)) : new Date(), String(a.skill || ''), a.value, a.ref || ''];
      const data = rows_('Scores'), i = data.findIndex(r => r[0] === id);
      if (i >= 0) tab_('Scores').getRange(i + 2, 1, 1, row.length).setValues([row]); else appendRows_('Scores', [row]);
      return { id };
    }
    case 'score.delete': { const data = rows_('Scores'), i = data.findIndex(r => r[0] === a.id); if (i >= 0) tab_('Scores').deleteRow(i + 2); return {}; }

    case 'study.accept': {
      (a.steps || []).forEach(s => saveTaskState_(uid_('my'), { source: 'study', cls: a.cls || '', label: s.label, due: s.due, effort: s.effort || 'Medium', studyFor: a.testId }));
      const t = settings_().tests || {}; t[a.testId] = 'accepted'; saveSettings_({ tests: t });
      return {};
    }
    case 'study.dismiss': { const t = settings_().tests || {}; t[a.testId] = 'dismissed'; saveSettings_({ tests: t }); return {}; }

    case 'prefs.save': { const l = LockService.getUserLock(); l.waitLock(10000); try { SETTINGS_ = null; saveSettings_({ uiPrefs: a.prefs || {} }); } finally { l.releaseLock(); } return {}; }
    case 'settings.get': { const S = settings_(); return { target: S.target, profile: S.profile, classes: S.classes, scale: S.scale, terms: S.terms, priorGpa: S.priorGpa, school: S.school, effortMins: S.effortMins, nightBudget: S.nightBudget, features: S.features, reminderLead: S.reminderLead, scheduleCalendars: S.scheduleCalendars, itemScores: S.itemScores || {} }; }
    case 'settings.save': {
      const allowed = ['target', 'profile', 'classes', 'scale', 'terms', 'priorGpa', 'school', 'effortMins', 'nightBudget', 'features', 'reminderLead', 'scheduleCalendars', 'itemScores'];
      const patch = {}; allowed.forEach(k => { if (k in (a.patch || {})) patch[k] = a.patch[k]; });
      const wasRem = settings_().features.reminders;
      saveSettings_(patch);
      if (patch.features && wasRem && !patch.features.reminders) clearReminders_();
      return {};
    }

    case 'setup.courses': return listCourses_().map((c, i) => suggestClass_(c, i));
    case 'setup.calendar': return scheduleScan_();
    case 'setup.finish': { saveSettings_({ classes: a.classes || [], target: a.target || 'A', profile: a.profile || settings_().profile, terms: a.terms || [], priorGpa: a.priorGpa || null, scheduleCalendars: a.scheduleCalendars || [] }); return sync_(); }

    default: throw new Error('Unknown function ' + fn);
  }
}
