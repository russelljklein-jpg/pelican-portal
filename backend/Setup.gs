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
