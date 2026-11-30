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
