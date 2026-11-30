// GENERATED from backend/*.gs by build.sh. Do not edit.
// The same backend code, run in the browser against Google's APIs through the shims in local.js.
export function makeEngine(G) {
const { Classroom, CalendarApp, DocumentApp, SpreadsheetApp, CacheService, PropertiesService, Utilities, Session, LockService, ScriptApp, MailApp, HtmlService, ContentService } = G;
// ---- backend/Api.gs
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

// ---- backend/Classroom.gs
/**
 * Google Classroom access. Everything is normalized into plain objects with ms timestamps
 * so the rest of the backend (and the tests) never touch the API shapes.
 */

function listCourses_() {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.list({ studentId: 'me', courseStates: ['ACTIVE'], pageToken: tok, pageSize: 100 });
    (r.courses || []).forEach(c => out.push({ id: c.id, name: c.name, section: c.section || '', link: c.alternateLink || '' }));
    tok = r.nextPageToken;
  } while (tok);
  return out;
}

/** Due date/time from Classroom (stored in UTC) -> { due: local midnight ms, at: exact ms|null, time: '3:30 PM'|'' } */
function classroomDue_(w) {
  if (!w.dueDate) return { due: null, at: null, time: '' };
  const t = w.dueTime || {};
  if (t.hours != null || t.minutes != null) {
    const at = Date.UTC(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day, t.hours || 0, t.minutes || 0);
    return { due: day0_(parseYmd_(fmt_(at, 'yyyy-MM-dd'))), at, time: fmt_(at, 'h:mm a') };
  }
  return { due: new Date(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day).getTime(), at: null, time: '' };
}

/**
 * All coursework for a course with this student's submission state.
 * status: 'graded' | 'returned' | 'turned_in' | 'missing' | 'open'
 */
function courseWork_(courseId, fresh) {
  const key = 'cw_' + courseId;
  if (!fresh) { const hit = cacheGet_(key); if (hit) return hit; }
  const work = []; let tok;
  do {
    const r = Classroom.Courses.CourseWork.list(courseId, { pageToken: tok, pageSize: 100 });
    (r.courseWork || []).forEach(w => {
      const d = classroomDue_(w);
      work.push({ id: w.id, title: (w.title || '').trim(), text: w.description || '', created: new Date(w.creationTime).getTime(),
        due: d.due, at: d.at, time: d.time, max: w.maxPoints || 0,
        cat: (w.gradeCategory && w.gradeCategory.name) || '', topic: w.topicId || '', link: w.alternateLink || '', type: w.workType || '' });
    });
    tok = r.nextPageToken;
  } while (tok);
  const subs = {}; tok = null;
  do {
    const r = Classroom.Courses.CourseWork.StudentSubmissions.list(courseId, '-', { userId: 'me', pageToken: tok, pageSize: 100 });
    (r.studentSubmissions || []).forEach(x => subs[x.courseWorkId] = { g: x.assignedGrade != null ? x.assignedGrade : null, st: x.state || '', late: !!x.late });
    tok = r.nextPageToken;
  } while (tok);
  const today = day0_();
  work.forEach(w => {
    const s = subs[w.id] || {};
    w.score = s.g == null ? null : s.g;
    w.late = !!s.late;
    w.status = w.score != null ? 'graded' : s.st === 'RETURNED' ? 'returned' : s.st === 'TURNED_IN' ? 'turned_in'
      : (w.due != null && w.due < today) ? 'missing' : 'open';
  });
  cachePut_(key, work, 1800);
  return work;
}

/** Grade categories + weights if the teacher set them up in Classroom. */
function courseCategories_(courseId) {
  try {
    const c = Classroom.Courses.get(courseId);
    const gs = c.gradebookSettings || {};
    return (gs.gradeCategories || []).map(g => ({ name: g.name, weight: g.weight != null ? g.weight / 1e6 : null }));
  } catch (e) { return []; }
}

function courseMaterials_(courseId) {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.CourseWorkMaterials.list(courseId, { pageToken: tok, pageSize: 100 });
    (r.courseWorkMaterial || []).forEach(m => out.push(m)); tok = r.nextPageToken;
  } while (tok);
  return out;
}

function courseAnnouncements_(courseId, sinceMs) {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.Announcements.list(courseId, { pageToken: tok, pageSize: 50 });
    (r.announcements || []).forEach(a => out.push({ id: a.id, text: a.text || '', created: new Date(a.creationTime).getTime(), link: a.alternateLink || '' }));
    tok = r.nextPageToken;
    if (out.length && sinceMs && out[out.length - 1].created < sinceMs) break;
  } while (tok);
  return out;
}

// ---- backend/Core.gs
/**
 * Pelican Portal backend: core utilities and storage.
 * One copy of this project runs per student, as that student.
 */

const PP_VERSION = '2.0.0';
const DAY = 864e5;

// ---------- time ----------
function tz_() { return Session.getScriptTimeZone() || 'America/New_York'; }
function fmt_(d, pattern) { return Utilities.formatDate(new Date(d), tz_(), pattern); }
/** Midnight (local) of the given date, as ms. */
function day0_(d) { const x = new Date(d === undefined ? Date.now() : d); x.setHours(0, 0, 0, 0); return x.getTime(); }
function ymd_(d) { return fmt_(d, 'yyyy-MM-dd'); }
function parseYmd_(s) { if (!s) return null; const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); }
/** "15:30" -> "3:30 PM" */
function to12_(hhmm) {
  if (!hhmm) return '';
  const p = String(hhmm).split(':').map(Number); if (p.length < 2 || isNaN(p[0])) return '';
  return ((p[0] % 12) || 12) + ':' + ('0' + p[1]).slice(-2) + ' ' + (p[0] < 12 ? 'AM' : 'PM');
}
/** "3:30 PM" -> minutes after midnight, or null */
function minutesOf_(t) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(String(t || '').trim()); if (!m) return null;
  return ((+m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + (+m[2]);
}

// ---------- misc ----------
function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s))).slice(0, 12);
}
function uid_(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function clamp_(x, a, b) { return Math.max(a, Math.min(b, x)); }
function sum_(a) { return a.reduce((t, x) => t + x, 0); }
function by_(f) { return (a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; }; }

// ---------- properties ----------
function props_() { return PropertiesService.getUserProperties(); }      // per student: the web app runs as whoever opens it
function prop_(k, def) { const v = props_().getProperty(k); return v === null ? def : v; }

// ---------- chunked cache (CacheService values cap at 100KB) ----------
function cacheGet_(key) {
  const c = CacheService.getUserCache(), n = c.get(key + ':n'); if (!n) return null;
  const keys = []; for (let i = 0; i < +n; i++) keys.push(key + ':' + i);
  const parts = c.getAll(keys); let s = '';
  for (let i = 0; i < keys.length; i++) { if (parts[keys[i]] == null) return null; s += parts[keys[i]]; }
  try { return JSON.parse(s); } catch (e) { return null; }
}
function cachePut_(key, obj, secs) {
  const c = CacheService.getUserCache(), s = JSON.stringify(obj), size = 90000, map = {};
  const n = Math.ceil(s.length / size) || 1;
  for (let i = 0; i < n; i++) map[key + ':' + i] = s.slice(i * size, (i + 1) * size);
  map[key + ':n'] = String(n);
  c.putAll(map, secs || 3600);
}
function cacheDrop_(key) { CacheService.getUserCache().remove(key + ':n'); }

// ======================================================================
// STORAGE: the "Pelican Portal Data" spreadsheet in the student's Drive
// ======================================================================
const TABS = {
  Settings: ['Key', 'Value'],
  Tasks: ['Id', 'Source', 'Class', 'Label', 'Due', 'Time', 'Folder', 'Effort', 'Minutes', 'Notes', 'Done', 'Hidden', 'Study for', 'Updated', 'Do on', 'Order', 'Block', 'Not missing'],
  Scores: ['Id', 'Class', 'Assessment', 'Date', 'Skill', 'Value', 'Ref'],
  History: ['Date', 'Grades', 'GPA'],
  Feed: ['Time', 'Type', 'Class', 'Text', 'Ref'],
};

let SS_ = null;
function book_() {
  if (SS_) return SS_;
  const id = prop_('DATA_ID', '');
  if (id) { try { SS_ = SpreadsheetApp.openById(id); } catch (e) { SS_ = null; } }
  if (!SS_) {                                    // first visit: make this student's data sheet in their own Drive
    SS_ = SpreadsheetApp.create('Pelican Portal Data');
    props_().setProperty('DATA_ID', SS_.getId());
  }
  return SS_;
}
function tab_(name) {
  const ss = book_(); let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold').setBackground('#f1ece4');
    s.setFrozenRows(1);
  }
  return s;
}
/** All data rows of a tab as arrays (no header). */
function rows_(name) {
  const s = tab_(name), n = s.getLastRow() - 1;
  return n > 0 ? s.getRange(2, 1, n, TABS[name].length).getValues() : [];
}
function writeRows_(name, rows) {
  const s = tab_(name), w = TABS[name].length, n = s.getLastRow() - 1;
  if (n > 0) s.getRange(2, 1, n, w).clearContent();
  if (rows.length) s.getRange(2, 1, rows.length, w).setValues(rows);
}
function appendRows_(name, rows) {
  if (!rows.length) return;
  const s = tab_(name); s.getRange(s.getLastRow() + 1, 1, rows.length, TABS[name].length).setValues(rows);
}

// ---------- settings (key -> JSON) ----------
let SETTINGS_ = null;
function settings_() {
  if (SETTINGS_) return SETTINGS_;
  const o = {};
  rows_('Settings').forEach(r => { if (r[0]) { try { o[r[0]] = JSON.parse(r[1]); } catch (e) { o[r[0]] = r[1]; } } });
  SETTINGS_ = Object.assign(defaultSettings_(), o);
  return SETTINGS_;
}
function saveSettings_(patch) {
  const cur = settings_();
  Object.keys(patch).forEach(k => cur[k] = patch[k]);
  writeRows_('Settings', Object.keys(cur).sort().map(k => [k, JSON.stringify(cur[k])]));
  SETTINGS_ = cur;
}
function defaultSettings_() {
  return {
    profile: { name: '', year: '' },
    target: 'A',                     // default target letter; each class can override with class.target
    classes: [],
    scale: [['A', 93, 4], ['A-', 90, 3.67], ['B+', 87, 3.33], ['B', 83, 3], ['B-', 80, 2.67], ['C+', 77, 2.33], ['C', 73, 2], ['C-', 70, 1.67], ['D', 60, 1], ['F', 0, 0]],
    terms: [],                       // [{name, start:'yyyy-mm-dd', end}]
    priorGpa: null,                  // {gpa, credits} from earlier years
    school: { start: '08:15', end: '15:30' },
    effortMins: { Low: 15, Medium: 40, High: 90 },
    nightBudget: 180,                // minutes of homework to plan per night
    features: { radar: true, studyPlans: 'ask', reminders: false, recap: false, freePeriods: false, feed: true },
    reminderLead: 60,                // minutes before a due time
    scheduleCalendars: [],           // calendar ids to read class blocks from
    lastGrades: {}, seenGraded: [], tests: {},
    calibration: {},                 // { classId: factor } learned from 'how hard was it?' answers
  };
}

// ---------- feed ----------
function feed_(type, cls, text, ref) { appendRows_('Feed', [[new Date(), type, cls || '', text, ref || '']]); }
function recentFeed_(days) {
  const since = Date.now() - (days || 14) * DAY;
  return rows_('Feed').filter(r => r[0] instanceof Date && r[0].getTime() >= since)
    .map(r => ({ t: r[0].getTime(), type: r[1], cls: r[2], text: r[3], ref: r[4] })).sort(by_(x => -x.t)).slice(0, 80);
}

// ---- backend/Grades.gs
/**
 * Grade engine. PURE JavaScript: no Google services, so the exact same file also runs in the app
 * (what-if, needed score) and in the local tests. Keep it that way.
 *
 * gradeClass_(cls, work, scores, ctx) -> {
 *   pct, letter, partial, cats:[{name, weight, pct, earned, possible, n}], terms:[{name, pct}],
 *   items:[{...work item, catName, counted}], skills:[{key, name, value, n, latest}], projected
 * }
 */

var PRESETS = {
  'packer-spanish': {
    name: 'World Language department, standards-based',
    skills: ['Listening', 'Writing', 'Speaking', 'Reading'],
    levels: [['Exceeding+', 100], ['Exceeding', 96], ['Meeting', 90], ['Meeting/Approaches', 86], ['Approaches', 80],
      ['Approaches/Developing', 76], ['Developing', 70], ['Insufficient Evidence', 55], ['Not turned in', 0]],
    method: 'skill-average',
  },
  'packer-bio': {
    name: 'Bio department, standards-based',
    skills: ['Collaboration', 'Problem Solving', 'Investigation', 'Data Analysis'],
    levels: [['4', 97], ['3', 90], ['2', 80], ['1', 70]],
    method: 'skill-mode',
  },
  'average': { name: 'Standards-based, average of levels', skills: [], levels: [['4', 100], ['3', 85], ['2', 70], ['1', 55]], method: 'average' },
};
PRESETS['packer-language'] = PRESETS['packer-spanish'];   // every language class uses the same department system

function letterFor_(pct, scale) {
  if (pct == null || isNaN(pct)) return '';
  var p = Math.round(pct * 100) / 100;
  for (var i = 0; i < scale.length; i++) if (Math.round(p) >= scale[i][1]) return scale[i][0];
  return scale[scale.length - 1][0];
}
/** Middle of a letter's band, used as a % estimate for letter-only or rubric grades. */
function letterMid_(letter, scale) {
  for (var i = 0; i < scale.length; i++) if (scale[i][0] === letter) {
    var hi = i === 0 ? 100 : scale[i - 1][1];
    return (scale[i][1] + hi) / 2;
  }
  return null;
}
function gpaPoints_(letter, scale) {
  for (var i = 0; i < scale.length; i++) if (scale[i][0] === letter) return scale[i][2];
  return null;
}

/** Which category an item belongs to, or null if it doesn't count. */
function categorize_(cls, w) {
  var cats = cls.categories || [];
  var hay = ((w.cat || '') + ' ' + (w.title || '')).toLowerCase();
  for (var i = 0; i < cats.length; i++) {
    var m = cats[i].match || {}, any = false, hit = false;
    if (m.classroomCategory) { any = true; if ((w.cat || '').toLowerCase().indexOf(m.classroomCategory.toLowerCase()) >= 0) hit = true; }
    if (m.keywords && m.keywords.length) { any = true; for (var k = 0; k < m.keywords.length; k++) if (hay.indexOf(String(m.keywords[k]).toLowerCase()) >= 0) hit = true; }
    if (m.minPoints) { any = true; if ((w.max || 0) >= m.minPoints) hit = true; }
    if (!any && (w.cat || '').toLowerCase() === cats[i].name.toLowerCase()) hit = true;   // no rules: exact Classroom category
    if (hit) return cats[i].name;
  }
  if (!cats.length) return w.cat || 'All work';
  return null;
}

function inTerm_(t, ms) {
  if (ms == null) return false;
  var s = parseYmdPure_(t.start), e = parseYmdPure_(t.end);
  return (s == null || ms >= s) && (e == null || ms < e + 864e5);
}
function parseYmdPure_(s) { if (!s) return null; var p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); }

/** Combine per-term results by weight, renormalized over terms that have data. */
function combineTerms_(terms, fn) {
  var out = [], tw = 0, tot = 0;
  for (var i = 0; i < terms.length; i++) {
    var pct = fn(terms[i]);
    out.push({ name: terms[i].name, pct: pct });
    if (pct != null) { var w = terms[i].weight == null ? 1 : terms[i].weight; tw += w; tot += w * pct; }
  }
  return { terms: out, pct: tw ? tot / tw : null };
}

function weightedPct_(cls, items) {
  var cats = (cls.categories && cls.categories.length) ? cls.categories : [{ name: 'All work', weight: 1 }];
  var res = cats.map(function (c) { return { name: c.name, weight: c.weight == null ? 1 : c.weight, earned: 0, possible: 0, n: 0 }; });
  items.forEach(function (w) {
    if (!w.counted || w.score == null || !(w.max > 0)) return;
    for (var i = 0; i < res.length; i++) if (res[i].name === w.catName) { res[i].earned += w.score; res[i].possible += w.max; res[i].n++; }
  });
  var tw = 0, tot = 0;
  res.forEach(function (c) { c.pct = c.possible ? c.earned / c.possible * 100 : null; if (c.pct != null) { tw += c.weight; tot += c.weight * c.pct; } });
  if (cls.type === 'points') {
    var e = 0, p = 0; res.forEach(function (c) { e += c.earned; p += c.possible; });
    return { pct: p ? e / p * 100 : null, cats: res };
  }
  return { pct: tw ? tot / tw : null, cats: res };
}

function levelPct_(preset, v) {
  if (typeof v === 'number') {
    for (var i = 0; i < preset.levels.length; i++) if (String(preset.levels[i][0]) === String(v)) return preset.levels[i][1];
    return null;
  }
  var s = String(v || '').trim().toLowerCase();
  for (var j = 0; j < preset.levels.length; j++) if (String(preset.levels[j][0]).toLowerCase() === s) return preset.levels[j][1];
  return null;
}

/** Packer Bio rule: mode of each skill (ties -> most recent), then letter by count of 1s/2s/4s. */
function bioLetter_(modes) {
  var c = function (x) { return modes.filter(function (y) { return y === x; }).length; };
  var ones = c(1), twos = c(2), fours = c(4);
  if (ones === 0) return twos === 0 ? (fours >= 3 ? 'A' : 'A-') : twos === 1 ? 'B+' : twos < 4 ? 'B' : 'B-';
  return ones === 1 ? 'C+' : ones < 4 ? 'C' : 'C-';
}
function modeRecent_(entries) {   // entries: [{v, d}]
  var count = {}, last = {};
  entries.forEach(function (e) { count[e.v] = (count[e.v] || 0) + 1; if (last[e.v] == null || (e.d || 0) >= last[e.v]) last[e.v] = e.d || 0; });
  var best = null;
  Object.keys(count).forEach(function (k) {
    if (best == null || count[k] > count[best] || (count[k] === count[best] && last[k] > last[best])) best = k;
  });
  return best == null ? null : Number(best);
}

function standardsResult_(cls, scores, ctx) {
  var st = cls.standards || {}, preset = PRESETS[st.preset] || PRESETS.average;
  var skills = (st.skills && st.skills.length) ? st.skills : preset.skills;
  var skillOf = function (s) {
    var m = /^(\d+)(?:\.\d+)?$/.exec(String(s.skill));          // "2.1" -> skill #2
    if (m && skills[+m[1] - 1]) return skills[+m[1] - 1];
    return s.skill;
  };
  var rows = scores.map(function (s) { return { a: s.assessment, d: s.date, key: String(s.skill), skill: skillOf(s), v: s.value, pct: levelPct_(preset, s.value) }; });

  if (preset.method === 'skill-mode') {
    var sk = skills.map(function (name) {
      var es = rows.filter(function (r) { return r.skill === name && typeof r.v === 'number'; });
      var latest = es.slice().sort(function (a, b) { return (b.d || 0) - (a.d || 0); })[0];
      return { name: name, value: es.length ? modeRecent_(es.map(function (e) { return { v: e.v, d: e.d }; })) : null, n: es.length, latest: latest ? latest.v : null };
    });
    var modes = sk.filter(function (s) { return s.value != null; }).map(function (s) { return s.value; });
    var letter = modes.length ? bioLetter_(modes) : '';
    return { pct: letter ? letterMid_(letter, ctx.scale) : null, letter: letter, partial: modes.length < skills.length, skills: sk, rows: rows, terms: [] };
  }

  var calc = function (rs) {
    if (preset.method === 'average') {
      var ps = rs.filter(function (r) { return r.pct != null; }).map(function (r) { return r.pct; });
      return ps.length ? ps.reduce(function (a, b) { return a + b; }, 0) / ps.length : null;
    }
    var per = skills.map(function (name) {
      var ps = rs.filter(function (r) { return r.skill === name && r.pct != null; }).map(function (r) { return r.pct; });
      return ps.length ? ps.reduce(function (a, b) { return a + b; }, 0) / ps.length : null;
    }).filter(function (x) { return x != null; });
    return per.length ? per.reduce(function (a, b) { return a + b; }, 0) / per.length : null;
  };
  var terms = cls.terms && cls.terms.length ? cls.terms : (ctx.terms || []);
  var comb = terms.length ? combineTerms_(terms, function (t) { return calc(rows.filter(function (r) { return inTerm_(t, r.d); })); }) : { terms: [], pct: calc(rows) };
  var skillsOut = skills.map(function (name) {
    var es = rows.filter(function (r) { return r.skill === name && r.pct != null; });
    var latest = es.slice().sort(function (a, b) { return (b.d || 0) - (a.d || 0); })[0];
    return { name: name, value: es.length ? es.reduce(function (t, e) { return t + e.pct; }, 0) / es.length : null, n: es.length, latest: latest ? latest.v : null };
  });
  return { pct: comb.pct, letter: letterFor_(comb.pct, ctx.scale), partial: false, skills: skillsOut, rows: rows, terms: comb.terms };
}

/**
 * Main entry. ctx: { scale, terms, now }
 */
function gradeClass_(cls, work, scores, ctx) {
  var items = (work || []).map(function (w) {
    var c = cls.type === 'standards' || cls.type === 'letter' ? null : categorize_(cls, w);
    var o = {}; for (var k in w) o[k] = w[k];
    o.catName = c; o.counted = !!c && !w.excused;
    return o;
  });
  var out = { items: items, cats: [], terms: [], skills: [], pct: null, letter: '', partial: false, projected: null };

  if (cls.type === 'letter') {
    // Letter classes: your letter, unless you've typed in grades for returned work; then those points.
    var got = items.filter(function (w) { return w.score != null && w.max > 0 && !w.excused; });
    if (got.length) {
      var e = 0, p = 0; got.forEach(function (w) { e += w.score; p += w.max; });
      out.pct = Math.round(e / p * 10000) / 100; out.letter = letterFor_(out.pct, ctx.scale); out.fromWork = true;
    } else out.letter = cls.manualLetter || '';
    return out;
  }
  if (cls.type === 'standards') {
    var r = standardsResult_(cls, scores || [], ctx);
    out.pct = r.pct; out.letter = r.letter; out.partial = r.partial; out.skills = r.skills; out.rows = r.rows; out.terms = r.terms;
    return out;
  }
  var terms = cls.terms && cls.terms.length ? cls.terms : (ctx.terms || []);
  var dateOf = function (w) { return w.due != null ? w.due : w.created; };
  if (terms.length) {
    var comb = combineTerms_(terms, function (t) { return weightedPct_(cls, items.filter(function (w) { return inTerm_(t, dateOf(w)); })).pct; });
    out.terms = comb.terms; out.pct = comb.pct;
    var cur = terms.filter(function (t) { return inTerm_(t, ctx.now || Date.now()); })[0];
    out.cats = weightedPct_(cls, cur ? items.filter(function (w) { return inTerm_(cur, dateOf(w)); }) : items).cats;
  } else {
    var all = weightedPct_(cls, items); out.pct = all.pct; out.cats = all.cats;
  }
  out.letter = letterFor_(out.pct, ctx.scale);
  out.projected = projectPct_(cls, items, ctx);
  return out;
}

/**
 * Projection: assume you keep scoring your recent average (last 5 graded) in each category
 * on work that's posted but not graded yet.
 */
function projectPct_(cls, items, ctx) {
  var pending = items.filter(function (w) { return w.counted && w.score == null && w.max > 0 && w.status !== 'excused'; });
  if (!pending.length) return null;
  var byCat = {};
  items.filter(function (w) { return w.counted && w.score != null && w.max > 0; })
    .sort(function (a, b) { return (b.due || b.created) - (a.due || a.created); })
    .forEach(function (w) { (byCat[w.catName] = byCat[w.catName] || []).push(w); });
  var future = items.map(function (w) {
    if (pending.indexOf(w) < 0) return w;
    var recent = (byCat[w.catName] || []).slice(0, 5);
    if (!recent.length) return w;
    var r = recent.reduce(function (t, x) { return t + x.score / x.max; }, 0) / recent.length;
    var o = {}; for (var k in w) o[k] = w[k]; o.score = r * w.max; return o;
  });
  return weightedPct_(cls, future).pct;
}

/** What-if: grade if item `id` gets `score` (and any other hypothetical items in extra[]). */
function whatIf_(cls, work, ctx, edits, extra) {
  var w2 = (work || []).map(function (w) {
    var o = {}; for (var k in w) o[k] = w[k];
    if (edits && edits[w.id] != null) o.score = edits[w.id];
    return o;
  }).concat(extra || []);
  var c2 = {}; for (var k in cls) c2[k] = cls[k];
  return gradeClass_(c2, w2, [], ctx);
}

/** Lowest score on item `id` that keeps the class at or above `targetPct`. null = can't reach, 0 = already safe. */
function neededScore_(cls, work, ctx, id, targetPct) {
  var item = (work || []).filter(function (w) { return w.id === id; })[0]; if (!item || !(item.max > 0)) return null;
  var at = function (s) { var e = {}; e[id] = s; return whatIf_(cls, work, ctx, e).pct; };
  if (at(item.max) == null || at(item.max) < targetPct - 1e-9) return null;
  if (at(0) >= targetPct) return 0;
  var lo = 0, hi = item.max;
  for (var i = 0; i < 30; i++) { var mid = (lo + hi) / 2; if (at(mid) >= targetPct) hi = mid; else lo = mid; }
  return Math.ceil(hi * 10) / 10;
}

/** GPA across classes with letters. prior = {gpa, credits} */
function gpa_(letters, scale, prior) {
  var pts = letters.map(function (l) { return gpaPoints_(l, scale); }).filter(function (x) { return x != null; });
  var cur = pts.length ? pts.reduce(function (a, b) { return a + b; }, 0) / pts.length : null;
  var overall = cur;
  if (cur != null && prior && prior.gpa && prior.credits) overall = (prior.gpa * prior.credits + cur * pts.length) / (prior.credits + pts.length);
  return { current: cur, overall: overall };
}

if (typeof module !== 'undefined') module.exports = { gradeClass_: gradeClass_, whatIf_: whatIf_, neededScore_: neededScore_, gpa_: gpa_, letterFor_: letterFor_, bioLetter_: bioLetter_, PRESETS: PRESETS };

// ---- backend/Radar.gs
/**
 * Test radar: finds upcoming tests/quizzes from Classroom, syllabi and your calendar,
 * and (only if you say yes) adds a short study plan before each one.
 */

/**
 * PURE: tests in the next `horizon` days.
 * sources: { tasks, sessions: {clsId: [{date,title}]}, blocks: [{title,start,cls}] }
 * stateTests: { testId: 'accepted' | 'dismissed' }
 */
function findTests_(sources, now, horizon, stateTests) {
  const today = day0Pure_(now), end = today + (horizon || 21) * 864e5, out = [];
  const add = t => {
    if (t.day < today || t.day > end) return;
    const dup = out.filter(o => o.cls === t.cls && o.day === t.day)[0];
    if (dup) { if (!dup.link && t.link) dup.link = t.link; if (t.source === 'classroom') { dup.title = t.title; dup.source = t.source; } return; }
    out.push(t);
  };
  (sources.tasks || []).forEach(t => { if (t.test && t.due != null && !t.studyFor) add({ cls: t.cls, title: t.label, day: t.due, at: t.at, source: t.source, link: t.link, taskId: t.id }); });
  Object.keys(sources.sessions || {}).forEach(c => (sources.sessions[c] || []).forEach(s => {
    if (isTest_(s.title)) add({ cls: c, title: s.title, day: day0Pure_(s.date), at: null, source: 'syllabus', link: '' });
  }));
  (sources.blocks || []).forEach(b => { if (b.cls && isTest_(b.title)) add({ cls: b.cls, title: b.title, day: day0Pure_(b.start), at: b.start, source: 'calendar', link: '' }); });
  return out.map(t => {
    t.id = 'test_' + t.cls + '_' + t.day;
    t.days = Math.round((t.day - today) / 864e5);
    t.study = (stateTests || {})[t.id] || '';
    t.offer = !t.study && t.days >= 1 && t.days <= 3;
    return t;
  }).sort((a, b) => a.day - b.day);
}

/** PURE: the study tasks we'd suggest for a test (shown to the user before anything is added). */
function studyPlan_(test, now) {
  const today = day0Pure_(now), n = Math.max(1, Math.min(3, test.days));
  const steps = n === 1 ? [['Review notes + practice for ' + test.title, 'High']]
    : n === 2 ? [['Review notes for ' + test.title, 'Medium'], ['Practice problems + final review for ' + test.title, 'Medium']]
      : [['Gather notes, list what\'s on ' + test.title, 'Low'], ['Practice problems for ' + test.title, 'Medium'], ['Final review for ' + test.title, 'Medium']];
  return steps.map((s, i) => ({ label: s[0], effort: s[1], due: test.day - (steps.length - i) * 864e5 })).filter(s => s.due >= today);
}

// ---- backend/Schedule.gs
/**
 * Schedule from the student's Google Calendar (Packer puts class blocks there).
 * Each class can list title fragments (calendarMatch) that identify its blocks, e.g. ["Precalc", "D Band"].
 */

function scheduleCalendars_() {
  const ids = settings_().scheduleCalendars || [];
  const cals = ids.length ? ids.map(id => CalendarApp.getCalendarById(id)).filter(Boolean) : [CalendarApp.getDefaultCalendar()];
  return cals;
}

/** PURE: which class does an event title belong to? */
function matchClass_(title, classes) {
  const t = String(title || '').toLowerCase();
  for (let i = 0; i < classes.length; i++) {
    const ms = classes[i].calendarMatch || [];
    for (let k = 0; k < ms.length; k++) if (ms[k] && t.indexOf(String(ms[k]).toLowerCase()) >= 0) return classes[i].id;
  }
  return null;
}

/** Calendar blocks between two times, tagged with class ids. Cached 30 min. */
function blocks_(startMs, endMs, fresh) {
  const key = 'blk_' + ymd_(startMs) + '_' + ymd_(endMs);
  if (!fresh) { const hit = cacheGet_(key); if (hit) return hit; }
  const classes = settings_().classes.filter(c => c.include !== false);
  const own = prop_('REMINDER_CAL', '');
  const out = [];
  scheduleCalendars_().forEach(cal => {
    if (cal.getId() === own) return;
    cal.getEvents(new Date(startMs), new Date(endMs)).forEach(e => {
      if (e.getMyStatus && e.getMyStatus() === CalendarApp.GuestStatus.NO) return;
      out.push({ title: e.getTitle(), start: e.getStartTime().getTime(), end: e.getEndTime().getTime(), allDay: e.isAllDayEvent(),
        location: e.getLocation() || '', cls: matchClass_(e.getTitle(), classes) });
    });
  });
  out.sort(by_(b => b.start));
  cachePut_(key, out, 1800);
  return out;
}

/**
 * PURE: free periods during the school day.
 * blocks: today's timed blocks; school: {start:'08:15', end:'15:30'}; returns [{start, end, mins}]
 */
function freePeriods_(blocks, school, dayStartMs, nowMs) {
  const at = hhmm => { const p = hhmm.split(':').map(Number); return dayStartMs + (p[0] * 60 + p[1]) * 60000; };
  const s = at(school.start), e = at(school.end);
  const busy = blocks.filter(b => !b.allDay && b.end > s && b.start < e).map(b => [Math.max(b.start, s), Math.min(b.end, e)]).sort((a, b) => a[0] - b[0]);
  if (!busy.length) return [];                       // no schedule today (weekend, break): don't invent free periods
  const out = []; let cur = s;
  busy.forEach(b => { if (b[0] - cur >= 20 * 60000) out.push([cur, b[0]]); cur = Math.max(cur, b[1]); });
  if (e - cur >= 20 * 60000) out.push([cur, e]);
  return out.filter(g => g[1] > (nowMs || 0)).map(g => ({ start: g[0], end: g[1], mins: Math.round((g[1] - g[0]) / 60000) }));
}

/** PURE: { 'yyyy-mm-dd': [classId,...] } meeting days. */
function classDays_(blocks, ymdFn) {
  const out = {};
  blocks.forEach(b => { if (!b.cls) return; const k = ymdFn(b.start); (out[k] = out[k] || []); if (out[k].indexOf(b.cls) < 0) out[k].push(b.cls); });
  return out;
}

/** Setup helper: calendars + the distinct event titles over the next 2 weeks, with suggested class matches. */
function scheduleScan_() {
  const cals = CalendarApp.getAllCalendars().map(c => ({ id: c.getId(), name: c.getName(), primary: c.getId() === CalendarApp.getDefaultCalendar().getId() }));
  const titles = {};
  const now = Date.now();
  scheduleCalendars_().forEach(cal => cal.getEvents(new Date(now), new Date(now + 14 * DAY)).forEach(e => {
    if (e.isAllDayEvent()) return;
    const t = e.getTitle(); titles[t] = (titles[t] || 0) + 1;
  }));
  return { calendars: cals, titles: Object.keys(titles).map(t => ({ title: t, count: titles[t] })).sort(by_(x => -x.count)) };
}

// ---- backend/Setup.gs
/**
 * Setup lives in the student's copy of the "Pelican Portal Data" sheet:
 *   Pelican Portal > 1. Set up        (authorize, create the key, install background jobs)
 *   Pelican Portal > 2. Connect phone (after deploying: shows/emails the link that connects the app)
 */

const APP_URL = 'https://russelljklein-jpg.github.io/pelican-portal/';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Pelican Portal')
    .addItem('1. Set up', 'setupMenu')
    .addItem('2. Connect phone', 'connectMenu')
    .addSeparator()
    .addItem('Sync now', 'syncJob')
    .addToUi();
}

function setupMenu() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  props_().setProperty('DATA_ID', ss.getId());
  if (!prop_('API_KEY', '')) props_().setProperty('API_KEY', randomKey_(32));
  Object.keys(TABS).forEach(tab_);
  const def = ss.getSheetByName('Sheet1'); if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  installTriggers_();
  listCourses_();                        // forces the Classroom permission prompt now, not later
  CalendarApp.getDefaultCalendar();
  SpreadsheetApp.getUi().alert('Set up done',
    'Next: Extensions > Apps Script > Deploy > New deployment > Web app.\n' +
    'Execute as: Me.  Who has access: Anyone.  Then come back and choose Pelican Portal > 2. Connect phone.',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

function randomKey_(n) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; let s = '';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random());
  const more = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid());
  const all = bytes.concat(more);
  for (let i = 0; i < n; i++) s += chars[(all[i] + 256) % chars.length];
  return s;
}

function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (['syncJob', 'recapJob'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncJob').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('recapJob').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(17).create();
}

function connectLink_() {
  const url = ScriptApp.getService().getUrl();
  if (!url) return null;
  return APP_URL + '#connect=' + Utilities.base64EncodeWebSafe(JSON.stringify({ u: url, k: prop_('API_KEY', '') }));
}

function connectMenu() {
  const link = connectLink_();
  const ui = SpreadsheetApp.getUi();
  if (!link) { ui.alert('Deploy first', 'Deploy the script as a Web app (Execute as: Me, Who has access: Anyone), then try again.', ui.ButtonSet.OK); return; }
  const html = HtmlService.createHtmlOutput(
    '<div style="font:14px -apple-system,Helvetica,Arial;color:#222">' +
    '<p>Open this link <b>on your phone</b> to connect the app. It contains your private key, so don\'t share it.</p>' +
    '<p><a href="' + link + '" target="_blank" style="word-break:break-all">' + link.slice(0, 60) + '…</a></p>' +
    '<button onclick="google.script.run.withSuccessHandler(function(){document.getElementById(\'m\').textContent=\'Sent! Check your email on your phone.\'}).emailConnectLink()" ' +
    'style="background:#7a1a30;color:#fff;border:0;border-radius:8px;padding:10px 14px;font-weight:600">Email it to me</button> <span id="m"></span></div>'
  ).setWidth(420).setHeight(200);
  ui.showModalDialog(html, 'Connect Pelican Portal');
}

function emailConnectLink() {
  const link = connectLink_();
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'Connect Pelican Portal',
    htmlBody: '<p style="font:16px -apple-system,Helvetica">Tap on your phone to connect:</p><p><a href="' + link + '" style="font:600 18px -apple-system,Helvetica;color:#7a1a30">Open Pelican Portal</a></p><p style="color:#888;font-size:12px">This link contains your private key. Don\'t forward it.</p>' });
}

// ---------- class suggestions for the setup wizard ----------
// Validated for color-blind separation (light surface); dark mode uses the paired set in the app.
const PALETTE = ['#2f7d4f', '#2b4f9e', '#a8780a', '#b3253b', '#c56a1d', '#6b3fa0', '#008f9e'];

function shortName_(name) {
  let s = String(name)
    .replace(/^\s*[\w-]*\d[\w-]*\s*:\s*/, '')          // "633-1: "
    .replace(/\(\s*\d{2,4}\s*-\s*\d{2,4}\s*\)/g, '')     // "(26-27)"
    .replace(/[_-]+S[12]\b/gi, '').replace(/--+/g, ' ')
    .replace(/\b[A-H]\s*-?\s*band\b/gi, '').replace(/^\s*[A-H]\s*-\s+/, '')
    .replace(/\b(Adv\.?|Advanced|Accelerated|AT|Honors|Foundations of)\b\s*/gi, '')
    .replace(/\s+/g, ' ').trim();
  const known = [[/precalc/i, 'Precalc'], [/calc/i, 'Calc'], [/spanish/i, 'Spanish'], [/french/i, 'French'], [/bio/i, 'Bio'], [/chem/i, 'Chem'], [/physics/i, 'Physics'],
    [/hist/i, 'History'], [/\bISR\b|science research/i, 'Sci Research'], [/eng|lit(erature)?\b/i, 'English'], [/video/i, 'Video'], [/algebra/i, 'Algebra']];
  for (let i = 0; i < known.length; i++) if (known[i][0].test(name)) return known[i][1];
  return s.length > 14 ? s.split(' ').slice(0, 2).join(' ') : s;
}

function suggestClass_(c, i) {
  const short = shortName_(c.name), lower = c.name.toLowerCase();
  const isClub = /athletic|advisory|festival|class of|hub|trip|club/i.test(c.name);
  let type = 'points', standards = null, categories = [];
  const cats = courseCategories_(c.id);
  if (cats.length && cats.some(x => x.weight)) { type = 'weighted'; categories = cats.map(x => ({ name: x.name, weight: x.weight || 0, match: { classroomCategory: x.name } })); }
  if (/spanish|french|latin|chinese|mandarin|italian|german|japanese|arabic|espa|fran|world lang/.test(lower) && !/english/.test(lower)) { type = 'standards'; standards = { preset: 'packer-language' }; }
  if (/\bbio/.test(lower)) { type = 'standards'; standards = { preset: 'packer-bio' }; }
  if (/eng|lit|video|film|art/.test(lower) && type === 'points') type = 'letter';
  const band = /\b([A-H])\s*-?\s*band\b/i.exec(c.name) || /^\s*([A-H])\s*-/.exec(c.name);
  return {
    id: 'c_' + c.id, courseId: c.id, name: c.name, short, link: c.link, include: !isClub,
    color: PALETTE[(i || 0) % PALETTE.length], type, categories, standards,
    syllabus: 'auto', calendarMatch: [short].concat(band ? [band[1] + ' Band', band[1] + '-Band'] : []), detectedCategories: cats,
  };
}
function hashInt_(s) { let h = 0; s = String(s); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

// ---- backend/Snapshot.gs
/**
 * Snapshot: everything the app needs in one object. Built by sync (hourly) and on demand.
 * The app caches it for offline use, so it must be self-contained.
 */

function scoresByClass_() {
  const o = {};
  rows_('Scores').forEach(r => {
    if (!r[0]) return;
    (o[r[1]] = o[r[1]] || []).push({ id: r[0], cls: r[1], assessment: r[2], date: r[3] instanceof Date ? r[3].getTime() : null,
      skill: String(r[4]), value: typeof r[5] === 'number' ? r[5] : String(r[5]), ref: r[6] });
  });
  return o;
}

function buildSnapshot_(fresh) {
  const S = settings_(), now = Date.now(), today = day0_(now);
  const classes = S.classes.filter(c => c.include !== false);
  const ctx = { scale: S.scale, terms: S.terms, now };
  const scores = scoresByClass_();
  const graded = {}, syllabus = {}, sessions = {}, docs = {}, errors = [];

  classes.forEach(c => {
    let work = [];
    if (c.courseId) { try { work = courseWork_(c.courseId, fresh); } catch (e) { errors.push(c.short + ': ' + e.message); } }
    const mine = S.itemScores || {};           // grades you typed in for work Classroom shows no score for
    work = work.map(w => w.score == null && mine[w.id] ? Object.assign({}, w, { score: +mine[w.id].score, max: +mine[w.id].max || w.max || 100, manual: true }) : w);
    graded[c.id] = gradeClass_(c, work, scores[c.id] || [], ctx);
    if (c.courseId && c.syllabus) {
      try { const sy = syllabusFor_(c, c.courseId, fresh); syllabus[c.id] = sy.items; sessions[c.id] = sy.sessions; docs[c.id] = sy.doc; }
      catch (e) { errors.push(c.short + ' syllabus: ' + e.message); }
    }
  });

  let blocks = [];
  try { blocks = blocks_(today - 7 * DAY, today + 35 * DAY, fresh); } catch (e) { errors.push('Calendar: ' + e.message); }
  const days = classDays_(blocks, ymd_);
  const names = {}; classes.forEach(c => names[c.id] = c.short);

  const tasks = buildTasks_({ classes, graded, syllabus, state: taskState_(), effortMins: S.effortMins, calibration: S.calibration, now });
  const tests = S.features.radar ? findTests_({ tasks, sessions, blocks }, now, 28, S.tests) : [];
  const ranked = rankTasks_(tasks, { now, classDays: days, ymd: ymd_, names, tests });
  const tonight = planTonight_(ranked, S.nightBudget);
  const free = S.features.freePeriods ? fitFree_(freePeriods_(blocks.filter(b => b.start >= today && b.start < today + DAY), S.school, today, now), ranked) : [];

  const letters = classes.map(c => graded[c.id].letter).filter(Boolean);
  const gpa = gpa_(letters, S.scale, S.priorGpa);

  return {
    v: PP_VERSION, at: now, errors,
    profile: S.profile, target: S.target || 'A', scale: S.scale, terms: S.terms, features: S.features, effortMins: S.effortMins, nightBudget: S.nightBudget,
    gpa,
    classes: classes.map(c => {
      const g = graded[c.id];
      return {
        id: c.id, name: c.name, short: c.short, color: c.color, type: c.type, link: c.link || '', target: c.target || '', syllabus: docs[c.id] || null,
        config: { categories: c.categories || [], terms: c.terms || [], standards: c.standards || null },
        pct: g.pct, letter: g.letter, partial: g.partial, projected: g.projected, cats: g.cats, terms: g.terms, skills: g.skills,
        rows: g.rows || [],
        items: g.items.map(w => ({ id: w.id, title: w.title, cat: w.catName, ccat: w.cat || '', counted: w.counted, due: w.due, at: w.at, created: w.created,
          score: w.score, max: w.max, manual: !!w.manual, status: w.status, late: w.late, link: w.link })),
      };
    }),
    tasks: ranked.concat(tasks.filter(t => t.done)).map(t => {
      const o = Object.assign({}, t); delete o.text; return o;
    }),
    today: Object.assign(todayList_(ranked, tasks, tonight.plan.map(t => t.id), ymd_(now), today), { budget: S.nightBudget }),
    free,
    tests: tests.map(t => Object.assign(t, { plan: t.offer ? studyPlan_(t, now) : [] })),
    cycle: cycleDays_(blocks, ymd_), calibration: S.calibration || {},
    blocks: blocks.filter(b => !b.allDay || b.cls).map(b => ({ t: b.title, s: b.start, e: b.end, c: b.cls, a: b.allDay, l: b.location })),
    feed: S.features.feed ? recentFeed_(14) : [],
    history: rows_('History').filter(r => r[0] instanceof Date).map(r => { let g = {}; try { g = JSON.parse(r[1]); } catch (e) {} return { t: r[0].getTime(), g, gpa: r[2] === '' ? null : +r[2] }; }),
  };
}

/** Cached snapshot (fast path for app opens). */
function snapshot_(fresh) {
  if (!fresh) { const hit = cacheGet_('snap'); if (hit) return hit; }
  const s = buildSnapshot_(fresh);
  cachePut_('snap', s, 6 * 3600);
  return s;
}
function invalidate_() { cacheDrop_('snap'); }

// ---- backend/Syllabus.gs
/**
 * Syllabus reader. Finds the newest "syllabus" Google Doc posted in a class and turns its
 * homework lines into tasks. Understands two layouts seen at Packer:
 *   - Table: Date | Classwork | Homework rows (English style)
 *   - Headings: "11/17: Title" then "Homework" + a numbered list (History style)
 * Lines like "11/20 Memo due" become deadlines.
 */

/** Syllabus-like topic names in a course ({topicId: true}). Needs classroom.topics.readonly; empty if not granted. */
function syllabusTopics_(courseId) {
  const out = {};
  try {
    let tok;
    do {
      const r = Classroom.Courses.Topics.list(courseId, { pageToken: tok, pageSize: 100 });
      (r.topic || []).forEach(t => { if (/syllab|unit plan|calendar|schedule/i.test(t.name || '')) out[t.topicId] = 1; });
      tok = r.nextPageToken;
    } while (tok);
  } catch (e) {}
  return out;
}

/** PURE: rank candidate syllabus Docs, best first. A material counts if its title says "syllabus"
 *  or it sits under a syllabus topic (teachers often title the doc after the unit). Docs only. */
function rankSyllabi_(materials, topics) {
  const out = [], seen = {};
  (materials || []).forEach(m => (m.materials || []).forEach(x => {
    const f = x.driveFile && x.driveFile.driveFile;
    if (!f || seen[f.id]) return;
    const link = f.alternateLink || '';
    if (link && !/docs\.google\.com\/document/.test(link)) return;   // PDFs, Slides, Word files can't be read
    const named = /syllab/i.test((m.title || '') + ' ' + (f.title || ''));
    const filed = !!(topics && topics[m.topicId]);
    if (!named && !filed) return;
    seen[f.id] = 1;
    const u = /unit\s*(\d+)/i.exec(m.title || '');
    out.push({ rank: (u ? +u[1] * 1e13 : 0) + new Date(m.updateTime || m.creationTime).getTime(), id: f.id, title: m.title || f.title });
  }));
  return out.sort((a, b) => b.rank - a.rank);
}

function findSyllabi_(courseId) { return rankSyllabi_(courseMaterials_(courseId), syllabusTopics_(courseId)); }
function findSyllabus_(courseId) { return findSyllabi_(courseId)[0] || null; }

/** Year-less "m/d" -> the date nearest to today (handles Dec/Jan wrap). */
function nearDate_(m, d, now) {
  const today = new Date(now || Date.now());
  let dt = new Date(today.getFullYear(), m - 1, d);
  if (dt - today > 200 * DAY) dt = new Date(today.getFullYear() - 1, m - 1, d);
  if (today - dt > 200 * DAY) dt = new Date(today.getFullYear() + 1, m - 1, d);
  return dt.getTime();
}

/** Read a Doc into a simple outline the pure parser understands. */
function docOutline_(docId) {
  const body = DocumentApp.openById(docId).getBody(), T = DocumentApp.ElementType, out = [];
  const clean = el => el.asText().getText().replace(/\s+/g, ' ').trim();
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i), t = el.getType();
    if (t === T.TABLE) {
      const tb = el.asTable();
      for (let r = 0; r < tb.getNumRows(); r++) {
        const row = tb.getRow(r); if (row.getNumCells() < 3) continue;
        const cell = row.getCell(row.getNumCells() - 1), lines = [];
        for (let k = 0; k < cell.getNumChildren(); k++) {
          const c = cell.getChild(k), ct = c.getType();
          if (ct === T.PARAGRAPH) lines.push({ text: clean(c), list: false, level: 0 });
          if (ct === T.LIST_ITEM) lines.push({ text: clean(c), list: true, level: c.asListItem().getNestingLevel() });
        }
        out.push({ kind: 'row', date: row.getCell(0).getText(), title: row.getCell(1).getText().split('\n')[0].trim(), lines });
      }
    } else if (t === T.PARAGRAPH || t === T.LIST_ITEM) {
      const li = t === T.LIST_ITEM ? el.asListItem() : null;
      out.push({ kind: 'line', text: clean(el), list: !!li, level: li ? li.getNestingLevel() : 0, bullet: li ? /BULLET/.test(String(li.getGlyphType() || '')) : false });
    }
  }
  return out;
}

/** PURE: outline -> tasks. */
function parseSyllabusOutline_(outline, cls, now) {
  const sessions = [], deadlines = [];
  const hwLines = lines => {
    const top = lines.filter(l => l.list && l.level === 0);
    return (top.length ? top : lines.filter(l => !l.list)).map(l => l.text)
      .filter(t => t && !/^(tbd\.?|challenging content)$/i.test(t) && !/\bno hw\b/i.test(t));
  };
  let cur = null, mode = '';
  outline.forEach(el => {
    if (el.kind === 'row') {
      const m = /(\d{1,2})\/(\d{1,2})/.exec(el.date); if (!m) return;
      sessions.push({ date: nearDate_(+m[1], +m[2], now), title: el.title, hw: hwLines(el.lines) });
      return;
    }
    const txt = el.text; if (!txt) return;
    let m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\s+(.*\bdue\b.*)$/i.exec(txt))) { deadlines.push({ due: nearDate_(+m[1], +m[2], now), text: m[3] }); return; }
    if ((m = /^(\d{1,2})\/(\d{1,2})\s*:\s*(.*)$/.exec(txt))) { cur = { date: nearDate_(+m[1], +m[2], now), title: m[3], hw: [] }; sessions.push(cur); mode = ''; return; }
    if (/^-{3,}/.test(txt)) { mode = ''; return; }
    if (/^homework/i.test(txt)) { mode = 'hw'; return; }
    if (/^in class/i.test(txt)) { mode = 'class'; return; }
    if (mode === 'hw' && cur && el.list && el.level === 0 && !(el.bullet && cur.hw.length) && !/^tbd\.?$/i.test(txt)) cur.hw.push(txt);
  });

  const out = [], seen = {};
  const short = s => s.length > 90 ? s.slice(0, 87).replace(/\s+\S*$/, '') + '…' : s;
  const add = it => { const k = it.label + '|' + it.due; if (seen[k]) return; seen[k] = 1; out.push(it); };
  sessions.sort((a, b) => a.date - b.date);
  sessions.forEach((s, i) => {
    if (/\bvisit\b|field trip|walking tour/i.test(s.title))
      add({ key: 'ev|' + s.date + '|' + s.title, due: s.date, cls, label: short(s.title.replace(/\s*\/.*$/, '')), kind: 'event', effort: 'Low', notes: 'Class event (from syllabus)' });
    const next = sessions.slice(i + 1).find(n => n.date > s.date);
    (s.hw || []).forEach(h => {
      const d = /due[^0-9]{0,15}(\d{1,2})\/(\d{1,2})/i.exec(h);
      const due = d ? nearDate_(+d[1], +d[2], now) : next && next.date;
      if (!due) return;
      const big = /\bmemo\b|\bpaper\b|essay|project|present|lightning talk|write|journal/i.test(h);
      add({ key: cls + '|' + s.date + '|' + h, due, cls, label: short(h), kind: big ? 'graded' : 'homework', effort: big ? 'Medium' : 'Low',
        notes: 'From syllabus (assigned ' + new Date(s.date).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) + ')' });
    });
  });
  deadlines.forEach(d => add({ key: cls + '|dl|' + d.due + '|' + d.text, due: d.due, cls, label: short(d.text), kind: 'deadline', effort: 'High', notes: 'Deadline (from syllabus)' }));
  return { items: out, sessions: sessions.map(s => ({ date: s.date, title: s.title })) };
}

/** Tasks from a class's syllabus, cached 6h per doc. With 'auto', tries the newest few candidates until one has homework. */
function syllabusFor_(cls, courseId, fresh) {
  const none = { items: [], sessions: [], doc: null };
  if (!cls.syllabus) return none;
  const cands = cls.syllabus === 'auto' ? findSyllabi_(courseId).slice(0, 4) : [{ id: cls.syllabus, title: 'Syllabus' }];
  let lastErr = null;
  for (let i = 0; i < cands.length; i++) {
    const doc = cands[i], key = 'syl_' + doc.id;
    let parsed = fresh ? null : cacheGet_(key);
    if (!parsed) {
      try { parsed = parseSyllabusOutline_(docOutline_(doc.id), cls.id, Date.now()); }
      catch (e) { lastErr = e; continue; }
      cachePut_(key, parsed, 6 * 3600);
    }
    if (!parsed.items.length && cls.syllabus === 'auto') continue;
    const link = 'https://docs.google.com/document/d/' + doc.id + '/edit';
    parsed.items.forEach(x => { x.id = 'syl_' + hash_(x.key); x.link = link; x.source = 'syllabus'; });
    return { items: parsed.items, sessions: parsed.sessions, doc: { id: doc.id, title: doc.title, link } };
  }
  if (lastErr && cls.syllabus !== 'auto') throw lastErr;   // only complain about a doc you picked yourself
  return none;
}

// ---- backend/Sync.gs
/**
 * Background jobs (installed as time triggers in the student's copy):
 *   syncJob     hourly : refresh from Classroom/Calendar, write the feed, keep reminders current
 *   recapJob    Sunday : weekly recap email (if turned on)
 */

function syncJob() {
  const lock = LockService.getUserLock(); if (!lock.tryLock(20000)) return;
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

// ---- backend/Tasks.gs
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

function __reset() { SS_ = null; SETTINGS_ = null; }
return { route_, snapshot_, sync_, invalidate_, settings_, saveSettings_, hash_, prop_, props_, MUTATIONS, __reset };
}
