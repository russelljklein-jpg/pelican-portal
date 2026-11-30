// The backend, running inside the app. Same code as backend/*.gs (built into lib/engine.js), with
// Apps Script's services swapped for Google's web APIs:
//   - Classroom, Calendar and Docs data is fetched with the student's own sign-in and kept on the device
//     (so the app works offline and opens instantly);
//   - the student's own data (task states, scores, settings, history) lives in one hidden file in their
//     Google Drive ("app data", invisible in Drive, readable only by Pelican Portal), plus a copy on the device.
// The engine is synchronous like Apps Script. When it asks for something not on the device yet, the
// shim notes it, we fetch everything noted in parallel, and run it again.
import { makeEngine } from './lib/engine.js';
import { gfetch, gall, tokenValid, NeedSignIn } from './google.js';
import { md5 } from './lib/md5.js';

const CR = 'https://classroom.googleapis.com/v1', CAL = 'https://www.googleapis.com/calendar/v3', DOCS = 'https://docs.googleapis.com/v1/documents/';
const DRIVE = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE = 'pelican-portal-data.json';
const DAY = 864e5;

// ---------- JSON with dates ----------
const rep = function (k, v) { const o = this[k]; return o instanceof Date ? { $d: o.getTime() } : v; };
const rev = (k, v) => v && typeof v === 'object' && '$d' in v && Object.keys(v).length === 1 ? new Date(v.$d) : v;
const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null', rev); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v, rep)); } catch {} }, del(k) { localStorage.removeItem(k); } };

// ---------- state ----------
let user = ls.get('pp.g.user');                       // { email }
const K = () => 'pp.g.' + (user ? user.email : 'anon');
let db = null;                                        // { sheets: {name: rows[][]}, props: {}, saved: ms }
let remote = null;                                    // { key: { t, v } | { t, err } }
const memCache = new Map();
const missing = new Set();
class Miss extends Error { constructor(k) { super('Loading ' + k); this.miss = k; } }

function loadLocal() {
  db = ls.get(K() + '.db') || { sheets: {}, props: {}, saved: 0 };
  remote = ls.get(K() + '.remote') || {};
}
function saveLocal() { ls.set(K() + '.db', db); }
function saveRemoteCache() { ls.set(K() + '.remote', remote); }

function need(key) {
  const hit = remote[key];
  if (hit) { if (hit.err) throw new Error(hit.err); return hit.v; }
  missing.add(key); throw new Miss(key);
}

// ---------- loaders: one per kind of remote data ----------
const W0 = () => Date.now() - 30 * DAY, W1 = () => Date.now() + 75 * DAY;
const LOADERS = {
  courses: () => gall(CR + '/courses?studentId=me&courseStates=ACTIVE&pageSize=100', 'courses'),
  course: id => gfetch(CR + '/courses/' + id),
  cw: id => gall(CR + '/courses/' + id + '/courseWork?pageSize=100', 'courseWork'),
  subs: id => gall(CR + '/courses/' + id + '/courseWork/-/studentSubmissions?userId=me&pageSize=100', 'studentSubmissions'),
  mat: id => gall(CR + '/courses/' + id + '/courseWorkMaterials?pageSize=100', 'courseWorkMaterial'),
  ann: id => gfetch(CR + '/courses/' + id + '/announcements?pageSize=50').then(r => r.announcements || []),
  cals: () => gall(CAL + '/users/me/calendarList?minAccessRole=reader', 'items'),
  ev: id => gall(CAL + '/calendars/' + encodeURIComponent(id) + '/events?singleEvents=true&maxResults=2500&timeMin=' + new Date(W0()).toISOString() + '&timeMax=' + new Date(W1()).toISOString(), 'items'),
  doc: id => gfetch(DOCS + id),
};
async function fetchKey(key) {
  const i = key.indexOf(':'), kind = i < 0 ? key : key.slice(0, i), arg = i < 0 ? null : key.slice(i + 1);
  try { remote[key] = { t: Date.now(), v: await LOADERS[kind](arg) }; }
  catch (e) { if (e.needSignIn) throw e; remote[key] = { t: Date.now(), err: e.message || String(e) }; }
}
async function fetchKeys(keys) { await Promise.all([...new Set(keys)].map(fetchKey)); saveRemoteCache(); }

// ---------- Apps Script service shims ----------
function sheetFor(name) {
  const data = () => db.sheets[name] || (db.sheets[name] = []);
  const s = {
    getLastRow: () => { const d = data(); let n = d.length; while (n && (d[n - 1] || []).every(v => v === '' || v == null)) n--; return n; },
    getRange: (r, c, nr, nc) => {
      nr = nr || 1; nc = nc || 1;
      const rng = {
        getValues: () => { const d = data(), out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(((d[r - 1 + i] || [])[c - 1 + j]) ?? ''); out.push(row); } return out; },
        setValues: v => { const d = data(); v.forEach((row, i) => { d[r - 1 + i] = d[r - 1 + i] || []; row.forEach((x, j) => d[r - 1 + i][c - 1 + j] = x); }); return rng; },
        clearContent: () => { const d = data(); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (d[r - 1 + i]) d[r - 1 + i][c - 1 + j] = ''; return rng; },
        setFontWeight: () => rng, setBackground: () => rng,
      };
      return rng;
    },
    deleteRow: r => data().splice(r - 1, 1),
    setFrozenRows() {},
  };
  return s;
}
const book = {
  getId: () => 'device', getSheetByName: n => db.sheets[n] ? sheetFor(n) : null,
  insertSheet: n => { db.sheets[n] = db.sheets[n] || []; return sheetFor(n); }, getSheets: () => Object.keys(db.sheets).map(sheetFor), deleteSheet() {},
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function fmt(d, p) {
  d = new Date(d); const h = d.getHours();
  return p.replace(/yyyy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|h|mm|a/g, t => ({
    yyyy: d.getFullYear(), MMMM: MONTHS[d.getMonth()], MMM: MONTHS[d.getMonth()].slice(0, 3), MM: String(d.getMonth() + 1).padStart(2, '0'), M: d.getMonth() + 1,
    dd: String(d.getDate()).padStart(2, '0'), d: d.getDate(), EEEE: WDAYS[d.getDay()], EEE: WDAYS[d.getDay()].slice(0, 3),
    HH: String(h).padStart(2, '0'), h: (h % 12) || 12, mm: String(d.getMinutes()).padStart(2, '0'), a: h < 12 ? 'AM' : 'PM' })[t]);
}
const b64ws = bytes => btoa(String.fromCharCode(...bytes.map(b => (b + 256) % 256))).replace(/\+/g, '-').replace(/\//g, '_');

/** Calendar event (API shape) -> the CalendarEvent methods the backend uses. */
function eventObj(e) {
  const t = x => x.dateTime ? Date.parse(x.dateTime) : (p => new Date(p[0], p[1] - 1, p[2]).getTime())(x.date.split('-').map(Number));
  const start = t(e.start), end = t(e.end), me = (e.attendees || []).find(a => a.self);
  return { getTitle: () => e.summary || '', getStartTime: () => new Date(start), getEndTime: () => new Date(end), isAllDayEvent: () => !e.start.dateTime,
    getLocation: () => e.location || '', getMyStatus: () => me && me.responseStatus === 'declined' ? 'NO' : 'YES' };
}
function calObj(c) {
  return { getId: () => c.id, getName: () => c.summaryOverride || c.summary || c.id,
    getEvents: (a, b) => need('ev:' + c.id).filter(e => e.status !== 'cancelled' && e.start && e.end).map(eventObj).filter(e => e.getStartTime() < b && e.getEndTime() > a) };
}
const calendars = () => need('cals');
const CalendarApp = {
  getDefaultCalendar: () => calObj(calendars().find(c => c.primary) || { id: 'primary', summary: 'Calendar' }),
  getCalendarById: id => { const c = calendars().find(x => x.id === id); return c ? calObj(c) : null; },
  getAllCalendars: () => calendars().map(calObj),
  createCalendar: () => { throw new Error('Calendar changes happen through Update Google Calendar.'); },
  Color: { RED: 'red' }, GuestStatus: { NO: 'NO' },
};

/** Docs API JSON -> the small part of DocumentApp the syllabus reader uses. */
const T = { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE' };
function docText(content) { return (content || []).map(el => el.paragraph ? (el.paragraph.elements || []).map(x => x.textRun ? x.textRun.content : '').join('') : '').join('').replace(/\n$/, ''); }
function docEl(el, lists) {
  if (el.table) {
    const rows = el.table.tableRows || [];
    const cellObj = cell => { const kids = (cell.content || []).filter(x => x.paragraph).map(x => docEl(x, lists)); return { getText: () => docText(cell.content), getNumChildren: () => kids.length, getChild: k => kids[k] }; };
    const tbl = { getNumRows: () => rows.length, getRow: r => { const cells = rows[r].tableCells || []; return { getNumCells: () => cells.length, getCell: c => cellObj(cells[c]) }; } };
    return { getType: () => T.TABLE, asTable: () => tbl };
  }
  const p = el.paragraph || {}, text = (p.elements || []).map(x => x.textRun ? x.textRun.content : '').join('').replace(/\n$/, '');
  const b = p.bullet, kind = b ? T.LIST_ITEM : T.PARAGRAPH;
  const glyph = () => { const lv = ((((lists || {})[b.listId] || {}).listProperties || {}).nestingLevels || [])[b.nestingLevel || 0] || {}; return lv.glyphSymbol ? 'BULLET' : (lv.glyphType || 'NUMBER'); };
  const self = { getType: () => kind, asText: () => ({ getText: () => text }), getText: () => text,
    asListItem: () => ({ getNestingLevel: () => (b && b.nestingLevel) || 0, getGlyphType: glyph }) };
  return self;
}
const DocumentApp = {
  ElementType: T,
  openById: id => { const d = need('doc:' + id), lists = d.lists || {}, kids = ((d.body || {}).content || []).filter(x => x.paragraph || x.table).map(x => docEl(x, lists));
    return { getBody: () => ({ getNumChildren: () => kids.length, getChild: i => kids[i] }) }; },
};

const Classroom = { Courses: {
  list: () => ({ courses: need('courses') }),
  get: id => need('course:' + id),
  CourseWork: { list: id => ({ courseWork: need('cw:' + id) }), StudentSubmissions: { list: id => ({ studentSubmissions: need('subs:' + id) }) } },
  CourseWorkMaterials: { list: id => ({ courseWorkMaterial: need('mat:' + id) }) },
  Announcements: { list: id => ({ announcements: need('ann:' + id) }) },
} };

const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop });
const G = {
  Classroom, CalendarApp, DocumentApp,
  SpreadsheetApp: { openById: () => book, getActiveSpreadsheet: () => book, create: () => book, getUi: () => { throw new Error('No sheet menus here'); } },
  CacheService: { getUserCache: () => G.CacheService.getScriptCache(), getScriptCache: () => ({ get: k => memCache.get(k) ?? null, getAll: ks => { const o = {}; ks.forEach(k => { if (memCache.has(k)) o[k] = memCache.get(k); }); return o; },
    putAll: m => Object.keys(m).forEach(k => memCache.set(k, m[k])), put: (k, v) => memCache.set(k, v), remove: k => memCache.delete(k) }) },
  PropertiesService: { getUserProperties: () => G.PropertiesService.getScriptProperties(), getScriptProperties: () => ({ getProperty: k => db.props[k] ?? null, setProperty: (k, v) => { db.props[k] = String(v); } }) },
  Utilities: {
    formatDate: (d, tz, p) => fmt(d, p), DigestAlgorithm: { MD5: 'MD5', SHA_256: 'SHA_256' },
    computeDigest: (alg, s) => md5(String(s)).map(b => b > 127 ? b - 256 : b),
    base64EncodeWebSafe: x => Array.isArray(x) ? b64ws(x) : btoa(unescape(encodeURIComponent(String(x)))).replace(/\+/g, '-').replace(/\//g, '_'),
    getUuid: () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)),
  },
  Session: { getScriptTimeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York', getEffectiveUser: () => ({ getEmail: () => user ? user.email : '' }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }), getUserLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  ScriptApp: noop, MailApp: noop, HtmlService: noop, ContentService: noop,
};
const E = makeEngine(G);

/** Run engine code until it has everything it asked for. Changes from an incomplete run are undone. */
async function run(fn) {
  for (let pass = 0; pass < 10; pass++) {
    const before = JSON.stringify(db, rep);
    missing.clear(); E.__reset();
    let out, err;
    try { out = fn(E); } catch (e) { err = e; }
    if (missing.size) {
      db = JSON.parse(before, rev); memCache.clear(); E.__reset();
      if (!tokenValid()) throw new NeedSignIn('Sign in with Google to load your classes.');
      await fetchKeys([...missing]);
      continue;
    }
    if (err) throw err;
    return out;
  }
  throw new Error('Google took too long to answer. Try again.');
}

// ---------- your data file in Drive ----------
let driveId = null, saveTimer = null, saving = null;
async function findFile() {
  if (driveId) return driveId;
  const r = await gfetch(DRIVE + '?spaces=appDataFolder&fields=files(id,modifiedTime)&q=' + encodeURIComponent(`name='${FILE}'`));
  driveId = (r.files && r.files[0] && r.files[0].id) || null;
  return driveId;
}
async function pullDrive() {
  const id = await findFile(); if (!id) return false;
  const txt = await gfetch(DRIVE + '/' + id + '?alt=media');
  const theirs = typeof txt === 'string' ? JSON.parse(txt, rev) : JSON.parse(JSON.stringify(txt), rev);
  if (theirs && (theirs.saved || 0) > (db.saved || 0)) { db = theirs; saveLocal(); E.__reset(); memCache.clear(); return true; }
  return false;
}
async function pushDrive() {
  if (!tokenValid()) return;                                        // saved on the device; goes up next time you're signed in
  const body = JSON.stringify(db, rep), id = await findFile();
  if (id) await gfetch(UPLOAD + '/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  else {
    const fd = new FormData();
    fd.append('meta', new Blob([JSON.stringify({ name: FILE, parents: ['appDataFolder'] })], { type: 'application/json' }));
    fd.append('file', new Blob([body], { type: 'application/json' }));
    const r = await gfetch(UPLOAD + '?uploadType=multipart&fields=id', { method: 'POST', body: fd });
    driveId = r.id;
  }
  db.dirty = false; saveLocal();
}
function changed() {
  db.saved = Date.now(); db.dirty = true; saveLocal();
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { saving = pushDrive().catch(() => {}); }, 1500);
}

// ---------- public ----------
export const localUser = () => user;

/** After Google sign-in: who is this, and bring their data file down. */
export async function startSession() {
  const me = await gfetch('https://openidconnect.googleapis.com/v1/userinfo');
  user = { email: me.email, name: me.name || '' }; ls.set('pp.g.user', user);
  loadLocal();
  try { await pullDrive(); } catch (e) { if (e.needSignIn) throw e; }
  if (db.dirty) pushDrive().catch(() => {});
  return user;
}

/** Send any unsaved changes to Drive now (on sign-out, and when the app goes to the background). */
export async function flush() {
  clearTimeout(saveTimer);
  if (saving) await saving.catch(() => {});
  if (db && db.dirty) await pushDrive().catch(() => {});
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

export async function endSession(forget) {
  await flush();
  if (forget && user) { ls.del(K() + '.db'); ls.del(K() + '.remote'); }
  ls.del('pp.g.user'); user = null; db = null; remote = null; driveId = null; memCache.clear();
}

/** Fetch fresh Classroom and Calendar data for the classes you track (needs a valid sign-in). */
export async function refreshRemote() {
  if (!tokenValid()) throw new NeedSignIn();
  try { await pullDrive(); } catch (e) { if (e.needSignIn) throw e; }
  remote = {}; memCache.clear(); E.__reset();
  const S = E.settings_(), keys = ['courses', 'cals'];
  (S.classes || []).filter(c => c.include !== false && c.courseId).forEach(c => {
    keys.push('cw:' + c.courseId, 'subs:' + c.courseId);
    if (c.syllabus === 'auto') keys.push('mat:' + c.courseId);
  });
  (S.scheduleCalendars && S.scheduleCalendars.length ? S.scheduleCalendars : []).forEach(id => keys.push('ev:' + id));
  await fetchKeys(keys);
  if (!(S.scheduleCalendars || []).length) { const p = (remote.cals && remote.cals.v || []).find(c => c.primary); if (p) await fetchKeys(['ev:' + p.id]); }
  db.props.LAST_FETCH = String(Date.now());
}
export const lastFetch = () => db ? +(db.props.LAST_FETCH || 0) : 0;

/** Same contract as the Apps Script API: { ok, result, snapshot? }. */
export async function local(fn, args = {}) {
  if (!user) throw new NeedSignIn('Sign in with Google first.');
  if (!db) loadLocal();
  if (fn === 'snapshot' && args.fresh) { await refreshRemote(); const snap = await run(E => E.sync_()); changed(); return { ok: true, result: snap }; }
  if (fn === 'sync') { if (tokenValid()) await refreshRemote(); const snap = await run(E => E.sync_()); changed(); return { ok: true, result: snap }; }
  if (fn === 'calendar.push') return { ok: true, result: await pushPlan(), snapshot: await run(E => E.snapshot_(false)) };
  if (fn === 'setup.calendar') await fetchKeys(['cals']);
  const mut = !!E.MUTATIONS[fn];
  const r = await run(E => { const result = E.route_(fn, args); if (mut) { E.invalidate_(); return { result, snapshot: E.snapshot_(false) }; } return { result }; });
  if (mut) changed();
  return Object.assign({ ok: true }, r);
}

/** "Update Google Calendar": planned work blocks -> a "Pelican Portal" calendar you own. */
async function pushPlan() {
  if (!tokenValid()) throw new NeedSignIn('Sign in with Google to update your calendar.');
  const snap = await run(E => E.snapshot_(false));
  let calId = db.props.REMINDER_CAL || '';
  if (calId) { try { await gfetch(CAL + '/calendars/' + encodeURIComponent(calId)); } catch (e) { if (e.needSignIn) throw e; calId = ''; } }
  if (!calId) {
    const c = await gfetch(CAL + '/calendars', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: 'Pelican Portal', description: 'Work you planned in Pelican Portal. Managed by the app.' }) });
    calId = c.id; db.props.REMINDER_CAL = calId;
  }
  const S = E.settings_(), map = S.planEvents || {}, next = {}, names = {};
  snap.classes.forEach(c => names[c.id] = c.short);
  let made = 0, moved = 0, removed = 0;
  const base = CAL + '/calendars/' + encodeURIComponent(calId) + '/events';
  for (const t of snap.tasks.filter(t => t.block && !t.done)) {
    const end = t.block + (t.mins || 30) * 60000, title = (names[t.cls] ? names[t.cls] + ': ' : '') + t.label, sig = E.hash_(title + t.block + end), old = map[t.id];
    if (old && old.sig === sig) { next[t.id] = old; continue; }
    if (old) { try { await gfetch(base + '/' + old.id, { method: 'DELETE' }); } catch {} moved++; } else made++;
    const ev = await gfetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      summary: title, description: 'Planned in Pelican Portal' + (t.link ? '\n' + t.link : ''),
      start: { dateTime: new Date(t.block).toISOString() }, end: { dateTime: new Date(end).toISOString() },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 5 }] } }) });
    next[t.id] = { id: ev.id, sig };
  }
  for (const k of Object.keys(map)) if (!next[k]) { try { await gfetch(base + '/' + map[k].id, { method: 'DELETE' }); removed++; } catch {} }
  await run(E => E.saveSettings_({ planEvents: next }));
  changed();
  return { made, moved, removed, total: Object.keys(next).length };
}

export const __test = { get db() { return db; }, get remote() { return remote; }, E };
