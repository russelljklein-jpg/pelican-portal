// Today tab. Hierarchy: Week > Day > Folder > Task.
// Top: what to do today. Below: every day with work, grouped by week, each with a workload score.
import { store, classColor, CLASS_LIGHT } from '../store.js';
import { call, refresh } from '../api.js';
import { icon } from '../icons.js';
import { esc, day0, DAY, ymd, clockShort, relDay, weekday, mins, plural, ago, on, monthDay } from '../util.js';
import { flip } from '../motion.js';
import { makeAgendaSortable } from '../drag.js';
import { load } from '../lib/workload.js';
import * as T from '../tasks.js';
import { openEdit, openAdd } from './edit.js';
import { toast } from '../toast.js';
import { balance } from '../lib/balance.js';
import { demoBanner } from './setup.js';
import { openClass } from './grades.js';
import { gradesToEnter, dismissToEnter } from '../lib/toenter.js';
import { neededScore_ } from '../lib/grades.js';
import { startFocus } from './focus.js';
import { sheet, close } from '../sheet.js';
import { withSignIn } from '../google.js';

let introDone = false;
const shutMap = () => Object.assign({ done: 1, 'w:later': 1 }, store.prefs.hints.shut);

// ---------- filters (stackable: types OR'd, classes OR'd, then AND'd together) ----------
const TYPES = { tests: t => !!t.test, missing: t => !!t.missing, mine: t => t.source === 'custom' || t.source === 'study' };
function passes(t) {
  const f = store.prefs.filters || [];
  const types = f.filter(k => TYPES[k]), cls = f.filter(k => k.startsWith('c:')).map(k => k.slice(2));
  return (!types.length || types.some(k => TYPES[k](t))) && (!cls.length || cls.includes(t.cls));
}

// ---------- rows ----------
function dueText(t, now) {
  if (t.due == null) return 'No due date';
  if (t.missing) return 'Missing, was due ' + relDay(t.due, now);
  return 'Due ' + relDay(t.due, now) + (t.time ? ' at ' + t.time : '');
}
/** Sitting on a day you chose (Do tomorrow, Balance my week, dragging), not its due date. */
const moved = t => !t.done && /^\d{4}-/.test(t.plan || '') && t.due != null && t.plan !== ymd(t.due);

/** Phone version: as few words as possible. "Tmrw 8 AM", "Wed", "Missing". */
function dueShort(t, now) {
  if (t.due == null) return '';
  if (t.missing) return 'Missing';
  const r = relDay(t.due, now).replace(/^tomorrow$/i, 'Tmrw').replace(/^today$/i, 'Today').replace(/^(\w{3})\w*day$/i, '$1');
  const tm = t.time ? ' ' + t.time.replace(':00', '').replace(/\s?([AP])M/i, (m, a) => ' ' + a.toUpperCase() + 'M') : '';
  return r.charAt(0).toUpperCase() + r.slice(1) + tm;
}
const testFor = (t, s) => t.test ? s.tests.find(x => x.taskId === t.id) || null : null;
const tier = sc => sc >= 70 ? ['High', 3] : sc >= 40 ? ['Medium', 2] : ['Low', 1];

/** Priority = how urgent + important (due date, grade weight, tomorrow's classes). Time = how long it takes.
 *  Every task shows the same things in the same places; Settings picks which. */
const show = () => Object.assign({ priority: true, time: true, worth: true, countdown: true }, store.prefs.show);
function side(t) {
  if (t.done) return '';
  const sh = show(), out = [];
  if (sh.priority) { const [n, lv] = tier(t.score || 0); out.push(`<span class="prio" title="${n} priority"><span class="bars" data-l="${lv}" aria-hidden="true"><i></i><i></i><i></i></span>${n}</span>`); }
  if (sh.time) out.push(`<span class="time">${mins(t.mins)}</span>`);
  return out.join('');
}
function metaBits(t, test) {
  const sh = show(), out = [];
  if (test && sh.countdown && !t.done) out.push(`<span class="t-flag${test.days <= 2 ? ' soon' : ''}"><span class="long">Test ${test.days === 0 ? 'today' : test.days === 1 ? 'tomorrow' : 'in ' + test.days + ' days'}</span><span class="short">Test${test.days === 0 ? ' today' : test.days === 1 ? ' tmrw' : ' ' + test.days + 'd'}</span></span>`);
  else if (t.test) out.push('<span class="t-flag">Test</span>');
  if (sh.worth && t.worth != null && t.worth >= 0.005) out.push(`<span class="t-worth">${(t.worth * 100).toFixed(t.worth >= 0.1 ? 0 : 1)}% of grade</span>`);
  return out.join('');
}

/** "Need 47% to keep your A": what this assignment needs for the class target. Memoized per snapshot. */
let needMemo = new WeakMap();
function needLine(t) {
  if (t.source !== 'classroom' || !t.ref || t.done) return '';
  const s = store.snap, c = s.classes.find(x => x.id === t.cls); if (!c || (c.type !== 'weighted' && c.type !== 'points')) return '';
  let m = needMemo.get(s); if (!m) { m = {}; needMemo.set(s, m); }
  if (!(t.id in m)) {
    const w = c.items.find(x => x.id === t.ref);
    if (!w || !(w.max > 0) || !w.counted) m[t.id] = '';
    else {
      const items = c.items.map(x => Object.assign({}, x, { cat: x.ccat != null ? x.ccat : x.cat })), tg = store.target(c.id);
      const n = neededScore_(Object.assign({ type: c.type }, c.config), items, { scale: s.scale, terms: s.terms || [], now: store.now() }, w.id, store.targetPct(tg));
      m[t.id] = n == null ? `Your ${tg} isn't reachable on this alone` : n === 0 ? '' : `${Math.ceil(n / w.max * 100)}% or better keeps your ${tg}`;
    }
  }
  return m[t.id];
}

export function taskRow(t, o = {}) {
  const c = store.cls(t.cls), now = store.now(), s = store.snap, test = testFor(t, s);
  const why = (t.why || '').split(', ').slice(1).filter(x => !/% of grade$/.test(x)).join(', ');
  const offer = test && test.offer && test.plan.length && s.features.studyPlans !== 'never' && !t.done;
  const need = needLine(t), open = expanded === t.id;
  return `<div class="task${t.done ? ' done' : ''}${open ? ' open' : ''}${o.drag ? ' has-handle' : ''}" data-task="${esc(t.id)}"${o.group ? ` data-group="${esc(o.group)}"` : ''} style="--c:${esc(c.color || 'var(--line)')}${o.i != null ? ';--i:' + o.i : ''}">
    <button class="check" data-act="toggle" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.label)}" ${t.turnedIn ? 'disabled' : ''}>${icon('check')}</button>
    <button class="t-body" data-act="expand" aria-expanded="${open}" aria-label="${esc(t.label)}, show details">
      <span class="t-title">${esc(t.label)}</span>
      <span class="t-meta">${c.short ? `<span class="t-cls">${esc(c.short)}</span>` : ''}${moved(t) ? `<span class="t-moved">Moved here</span>` : ''}<span class="t-due${t.missing ? ' urgent' : ''}"><span class="long">${esc(dueText(t, now))}</span><span class="short">${esc(dueShort(t, now))}</span></span>${metaBits(t, test)}${t.link ? `<a class="t-link" href="${esc(t.link)}" target="_blank" rel="noopener" aria-label="Open ${esc(t.label)}"><span>Open</span> ${icon('out')}</a>` : ''}</span>
      ${need ? `<span class="t-need">${esc(need)}</span>` : ''}
    </button>
    <span class="t-side">${side(t)}</span>
    ${o.drag ? '<span class="handle" data-handle aria-label="Drag to move" role="button"><i></i><i></i><i></i></span>' : ''}
    ${offer ? `<div class="row-extra">${store.prefs.hints.testOpen === test.id ? planBox(test) : `<button class="link" data-act="plan" data-test="${esc(test.id)}">Plan studying for this</button>`}</div>` : ''}
    <div class="t-more"><div class="t-more-in">${open ? details(t, why) : ''}</div></div>
  </div>`;
}

let expanded = null;
function details(t, why) {
  const plan = /^\d{4}-/.test(t.plan) ? `Planned for ${relDay(new Date(t.plan + 'T12:00').getTime(), store.now())}` : '';
  return `${why || t.notes || plan ? `<p class="t-notes">${[why && why.charAt(0).toUpperCase() + why.slice(1), plan, t.notes].filter(Boolean).map(esc).join('. ')}</p>` : ''}
    <div class="t-acts">
      ${!t.done && !(t.plan === ymd(store.now() + DAY)) ? '<button class="btn quiet small" data-act="tomorrow">Do tomorrow</button>' : ''}
      ${moved(t) ? '<button class="btn quiet small" data-act="unplan">Back to its due date</button>' : ''}
      ${t.missing && t.source !== 'custom' ? '<button class="btn quiet small" data-act="notmissing">Not missing</button>' : ''}
      <button class="btn quiet small" data-act="open">Edit</button></div>`;
}

function planBox(test) {
  const now = store.now();
  return `<div class="plan" data-test="${esc(test.id)}"><p>Add these to your list?</p>
    <ol>${test.plan.map(p => `<li><b>${esc(relDay(p.due, now).replace(/^./, m => m.toUpperCase()))}</b> ${esc(p.label.replace(' for ' + test.title, ''))}</li>`).join('')}</ol>
    <div class="actions"><button class="btn" data-act="study-yes">Add ${plural(test.plan.length, 'task')}</button><button class="btn quiet" data-act="study-no">Not for this one</button></div></div>`;
}
function testRow(x) {
  const c = store.cls(x.cls);
  return `<div class="task test-only" style="--c:${esc(c.color)}"><span class="check ghost">${icon('book')}</span>
    <span class="t-body"><span class="t-title">${esc(x.title)}</span><span class="t-meta"><span class="t-cls"><i class="dot"></i>${esc(c.short)}</span><span>${x.at ? 'At ' + clockShort(x.at) : 'From your ' + (x.source === 'calendar' ? 'calendar' : 'syllabus')}</span><span class="t-flag${x.days <= 2 ? ' soon' : ''}">Test ${x.days === 0 ? 'today' : x.days === 1 ? 'tomorrow' : 'in ' + x.days + ' days'}</span></span></span>
    <span class="t-side"><span class="prio"><span class="bars" data-l="${x.days <= 2 ? 3 : x.days <= 5 ? 2 : 1}"><i></i><i></i><i></i></span>${x.days <= 2 ? 'High' : x.days <= 5 ? 'Medium' : 'Low'}</span></span>
    ${x.offer && x.plan.length ? `<div class="row-extra">${store.prefs.hints.testOpen === x.id ? planBox(x) : `<button class="link" data-act="plan" data-test="${esc(x.id)}">Plan studying for this</button>`}</div>` : ''}</div>`;
}

/** A folder's color: the one you picked, else its class color when every task shares a class. */
function folderColor(name, tasks) {
  const set = (store.prefs.folderColors || {})[name];
  if (set) return classColor(set);
  const c = [...new Set(tasks.map(t => t.cls).filter(Boolean))];
  return c.length === 1 ? store.cls(c[0]).color : 'var(--ink-3)';
}
function pickFolderColor(name) {
  const cur = (store.prefs.folderColors || {})[name] || '';
  const s = sheet(`Color for “${esc(name)}”`, `<div class="swatches">
    <button class="swatch none" data-fc="" aria-pressed="${!cur}" aria-label="Match its class"></button>
    ${CLASS_LIGHT.map(x => `<button class="swatch" style="--sw:${classColor(x)}" data-fc="${x}" aria-pressed="${cur === x}" aria-label="${x}"></button>`).join('')}</div>
    <p class="note">Gray circle: use the class color when every task in the folder is from one class.</p>`);
  s.el.addEventListener('click', e => {
    const b = e.target.closest('[data-fc]'); if (!b) return;
    const fc = Object.assign({}, store.prefs.folderColors); if (b.dataset.fc) fc[name] = b.dataset.fc; else delete fc[name];
    store.savePrefsQuiet({ folderColors: fc });
    document.querySelectorAll('.folder').forEach(f => { if (f.dataset.folder === name) f.style.setProperty('--fc', b.dataset.fc ? classColor(b.dataset.fc) : folderColor(name, (store.snap?.tasks || []).filter(t => t.folder === name))); });
    close();
  });
}

/** Tasks in a day, folders gathered together (in the position of their first task). */
function dayItems(list, group, o = {}) {
  const shut = shutMap(), out = [], seen = {};
  list.forEach((t, i) => {
    if (!t.folder) { out.push(taskRow(t, Object.assign({ drag: !t.done, group, i }, o.why ? { why: true } : {}))); return; }
    if (seen[t.folder]) return; seen[t.folder] = 1;
    const inF = list.filter(x => x.folder === t.folder), k = `f:${group}:${t.folder}`, done = inF.every(x => x.done);
    out.push(`<div class="folder${shut[k] ? ' shut' : ''}" data-folder="${esc(t.folder)}" style="--fc:${folderColor(t.folder, inF)}">
      <div class="folder-head"><button class="check sq${done ? ' on' : ''}" data-act="folder" data-name="${esc(t.folder)}" data-ids="${esc(inF.map(x => x.id).join(','))}" aria-label="Mark the whole folder ${done ? 'not done' : 'done'}">${icon('check')}</button>
        <button class="folder-title" data-act="collapse" data-k="${esc(k)}" aria-expanded="${!shut[k]}">${icon('folder')}<span>${esc(t.folder)}</span><span class="n">${inF.filter(x => !x.done).length} left</span>${icon('down', 'chev')}</button>
        <button class="f-sw" data-act="fcolor" data-name="${esc(t.folder)}" aria-label="Folder color"></button>
        <span class="handle" data-handle aria-label="Drag the whole folder" role="button"><i></i><i></i><i></i></span></div>
      <div class="collapse"><div class="folder-body">${inF.map(x => taskRow(x, { drag: !x.done, group, why: o.why })).join('')}</div></div>
    </div>`);
  });
  return out.join('');
}

function meter(L, small) {
  return `<span class="meter${small ? ' sm' : ''}" data-l="${L.level}" title="Workload ${L.score} of 10"><i></i><i></i><i></i><i></i></span>`;
}

// ---------- build the structure ----------
function build(s, now) {
  const t0 = day0(now), todayKey = ymd(now), byId = Object.fromEntries(s.tasks.map(t => [t.id, t]));
  const inToday = new Set(s.today.ids), G = {};
  const put = (k, t) => (G[k] = G[k] || []).push(t);
  s.tasks.filter(t => !t.done && !inToday.has(t.id)).forEach(t => {
    if (t.plan === 'later') return put('later', t);
    if (/^\d{4}-/.test(t.plan) && t.plan >= todayKey) return put(t.plan === todayKey ? 'today' : t.plan, t);
    if (t.missing || (t.due != null && t.due < t0)) return put('missing', t);
    if (t.due == null) return put('nodate', t);
    if (t.due >= t0 + 15 * DAY) return put('later', t);
    put(ymd(t.due), t);
  });
  const rank = {}; s.tasks.forEach((t, i) => rank[t.id] = i);
  const sortDay = (k, l) => l.sort((a, b) => {
    const ao = a.order != null && a.plan === k, bo = b.order != null && b.plan === k;
    if (ao && bo) return a.order - b.order; if (ao !== bo) return ao ? -1 : 1;
    return (a.at || a.due || 9e15) - (b.at || b.due || 9e15) || rank[a.id] - rank[b.id];
  });
  Object.keys(G).forEach(k => k !== 'today' && sortDay(k, G[k]));
  const today = s.today.ids.map(id => byId[id]).filter(t => t && !t.done).concat(G.today || []);
  const todayDone = s.today.done.map(id => byId[id]).filter(Boolean);
  const tests = {}; s.tests.filter(x => !x.taskId).forEach(x => (tests[ymd(x.day)] = tests[ymd(x.day)] || []).push(x));
  const dow = (new Date(now).getDay() + 6) % 7;            // Monday = 0
  const endThis = t0 + (7 - dow) * DAY, endNext = endThis + 7 * DAY;
  const days = [];
  for (let d = t0 + DAY; d < t0 + 15 * DAY; d += DAY) days.push({ k: ymd(d), ms: d, list: (G[ymd(d)] || []), tests: tests[ymd(d)] || [] });
  return { today, todayDone, missing: G.missing || [], days, later: G.later || [], nodate: G.nodate || [], endThis, endNext,
    done: s.tasks.filter(t => t.done).slice(0, 25) };
}

function dayBlock(k, head, bodyHTML, opts = {}) {
  const shut = shutMap()[k];
  return `<div class="day${shut ? ' shut' : ''}${opts.cls ? ' ' + opts.cls : ''}" data-day="${esc(k)}">
    <div class="day-head" data-drop="${esc(k)}" data-accept="${opts.accept ? 1 : 0}">
      <button class="day-title" data-act="collapse" data-k="${esc(k)}" aria-expanded="${!shut}">
        <span class="dinfo">
          <span class="dline"><span class="d1">${head.title || (head.tile ? head.tile.long : '')}</span>${head.tile ? `<span class="ddate">${head.tile.md}</span>` : ''}</span>
          <span class="d2 sub">${[head.tile && head.tile.cyc ? `Day ${head.tile.cyc}` : '', head.sub || ''].filter(Boolean).join(', ')}</span>
          ${head.preview ? `<span class="d2 preview">${head.preview}</span>` : ''}
        </span>
      </button>
      <span class="day-load">${head.load || ''}</span>${icon('down', 'chev')}
    </div>
    <div class="collapse"${shut ? ' inert' : ''}><div class="day-body">${bodyHTML}</div></div>
  </div>`;
}
const tileFor = (s, ms) => ({ long: new Date(ms).toLocaleDateString('en-US', { weekday: 'long' }), md: new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), cyc: s.cycle && s.cycle[ymd(ms)] });
const cycleText = (s, k) => s.cycle && s.cycle[k] ? `Day ${s.cycle[k]}` : '';

function render(s, now) {
  const B = build(s, now), budget = s.today.budget || 180, shut = shutMap();
  const F = l => l.filter(passes);
  const filtered = (store.prefs.filters || []).length > 0;

  // Today
  const tl = F(B.today), td = F(B.todayDone), total = tl.length + td.length, left = tl.reduce((a, t) => a + t.mins, 0), Lt = load(left, budget);
  const todayBody = `${total ? `<div class="progress" aria-label="${td.length} of ${total} done"><i style="width:${td.length / total * 100}%"></i></div>` : ''}
    ${dayItems(tl, 'today', { first: !filtered, why: true })}
    ${!tl.length ? `<p class="empty">${td.length ? `All ${td.length} done for today. Nice.` : 'Nothing planned for today.'} Drag something here from below, or add a task.</p>` : ''}
    <button class="add-row" data-act="add-today">${icon('plus')} Add a task for today</button>`;
  const todayHead = { tile: tileFor(s, now), title: 'Today', sub: total ? `${td.length} of ${total} done` : 'Nothing planned',
    load: tl.length ? `${meter(Lt, true)}<span>${Lt.label}</span>` : '' };

  const dayHTML = d => {
    const l = F(d.list), tests = d.tests.filter(x => passes({ test: true, cls: x.cls, source: 'test' }));
    if (!l.length && !tests.length) return '';                       // empty days stay out of the way
    const L = load(l.reduce((a, t) => a + t.mins, 0), budget), rel = relDay(d.ms, now);
    const n = l.length + tests.length;
    const names = tests.map(x => x.title).concat(l.map(t => t.label)), preview = esc(names.slice(0, 2).join(', ')) + (names.length > 2 ? ` and ${names.length - 2} more` : '');
    return dayBlock(d.k, { tile: tileFor(s, d.ms), title: rel === 'tomorrow' ? 'Tomorrow' : '', preview, sub: plural(n, 'item'),
      load: l.length ? `${meter(L, true)}<span>${L.label}</span>` : '' }, tests.map(testRow).join('') + dayItems(l, d.k), { accept: true });
  };
  const weekBlock = (k, title, days, extra = '', action = '') => {
    const inner = days.map(dayHTML).join('') + extra;
    if (!inner.trim()) return '';
    const m = days.reduce((a, d) => a + F(d.list).reduce((x, t) => x + t.mins, 0), 0);
    const nDays = Math.max(1, days.filter(d => new Date(d.ms).getDay() % 6).length);
    const L = load(m, budget, nDays);
    return `<section class="week${shut[k] ? ' shut' : ''}" data-week="${k}">
      <div class="week-head"><button class="week-title" data-act="collapse" data-k="${k}" aria-expanded="${!shut[k]}"><span>${title}</span>${icon('down', 'chev')}</button>${action}
        ${m ? `<span class="week-load">${meter(L)}<span><b>${L.score.toFixed(1)}</b> ${L.label.toLowerCase()}, about ${mins(m)}</span></span>` : ''}</div>
      <div class="collapse"><div class="week-body">${inner}</div></div></section>`;
  };

  const thisDays = B.days.filter(d => d.ms < B.endThis), nextDays = B.days.filter(d => d.ms >= B.endThis && d.ms < B.endNext), restDays = B.days.filter(d => d.ms >= B.endNext);
  const missing = F(B.missing);
  let h = '';
  if (missing.length) h += dayBlock('missing', { title: 'Missing', sub: 'Past due and not turned in' }, dayItems(missing, 'missing'), { cls: 'bad' });
  // Today stands on its own: the one list that matters now. The rest of the week sits below it, quieter.
  const tile = tileFor(s, now), shutT = shut.today;
  h += `<section class="day today today-block${shutT ? ' shut' : ''}" data-week="today">
      <div class="tb-head day-head" data-drop="today" data-accept="1">
        <button class="tb-title" data-act="collapse" data-k="today" aria-expanded="${!shutT}"><span>Today</span>${icon('down', 'chev')}</button>
        <span class="tb-sub">${[tile.md, tile.cyc ? 'Day ' + tile.cyc : '', total ? `${td.length} of ${total} done` : ''].filter(Boolean).join(', ')}</span>
        ${tl.length ? `<span class="tb-load">${meter(Lt, true)}<span>${Lt.label}</span></span>` : ''}
      </div>
      <div class="collapse"${shutT ? ' inert' : ''}><div class="day-body tb-body">${todayBody}</div></div></section>`;
  h += weekBlock('w:this', 'Rest of this week', thisDays, '', '<button class="link small-link" data-act="balance">Balance my week</button>');
  h += weekBlock('w:next', 'Next week', nextDays);
  h += weekBlock('w:later', 'Later', restDays, (() => {
    const l = F(B.later), n = F(B.nodate);
    return (l.length ? dayBlock('later', { title: 'Set aside or far off', sub: plural(l.length, 'task') }, dayItems(l, 'later'), { accept: true }) : '') +
      (n.length ? dayBlock('nodate', { title: 'No due date', sub: plural(n.length, 'task') }, dayItems(n, 'nodate')) : '');
  })());
  const dn = F(B.done);
  if (dn.length) h += `<section class="week${shut.done ? ' shut' : ''}" data-week="done"><div class="week-head"><button class="week-title" data-act="collapse" data-k="done" aria-expanded="${!shut.done}"><span>Completed</span><span class="n">${dn.length}</span>${icon('down', 'chev')}</button></div>
    <div class="collapse"><div class="week-body">${dn.map(t => taskRow(t)).join('')}</div></div></section>`;
  return h;
}

function filtersBar(s) {
  const f = store.prefs.filters || [];
  const chips = [['tests', 'Tests'], ['missing', 'Missing'], ['mine', 'My tasks'], ...s.classes.map(c => ['c:' + c.id, c.short])];
  return `<div class="filters" role="toolbar" aria-label="Filter the list">
    <button class="chip" data-filter="" aria-pressed="${!f.length}">All</button>
    ${chips.map(([k, n]) => { const c = k.startsWith('c:') ? store.cls(k.slice(2)) : null; return `<button class="chip" data-filter="${esc(k)}" aria-pressed="${f.includes(k)}">${c ? `<i class="dot" style="--c:${esc(c.color)}"></i>` : ''}${esc(n)}</button>`; }).join('')}
  </div>`;
}

function updates(s, now) {
  const l = s.feed.slice(0, 6);
  if (!l.length) return '';
  return `<section class="section" aria-labelledby="h-feed"><div class="section-head"><h2 id="h-feed">Grade updates</h2></div>
    <div class="feed">${l.map(f => `<button class="feed-row ${esc(f.type)}" data-feed="${esc(f.cls || '')}">${icon(f.type)}<span>${esc(f.text)}</span><time>${ago(f.t, now)}</time></button>`).join('')}</div></section>`;
}

function hero(s, now) {
  const byId = Object.fromEntries(s.tasks.map(t => [t.id, t]));
  const open = s.today.ids.map(id => byId[id]).filter(t => t && !t.done);
  const missing = s.tasks.filter(t => t.missing && !t.done).length;
  const test = s.tests.find(t => t.days >= 0 && t.days <= 2);
  let line = open.length ? `${plural(open.length, 'thing')} to do today` : 'Nothing left to do today';
  if (missing) line += `, <b class="bad">${missing} missing</b>`;
  line += '.';
  if (test) line += ` ${esc(store.cls(test.cls).short)} test ${test.days === 0 ? 'today' : test.days === 1 ? 'tomorrow' : weekday(test.day)}.`;
  const cyc = cycleText(s, ymd(now));
  return `<header class="hero"><div class="page-head"><h1>${weekday(now)}</h1>
      <div class="sub">${new Date(now).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}${cyc ? `, ${cyc}` : ''}</div></div>
    <p class="summary">${line}</p>
    <button class="updated" data-act="sync" aria-label="Check for updates">${icon('sync')}<span>${store.stale ? 'Updated ' + ago(s.at, Date.now()) + '. Tap to update' : s.at ? 'Updated ' + ago(s.at, store.dev ? s.at : Date.now()) : 'Not synced yet'}</span></button>
  </header>`;
}

/** "Grades to enter": things Classroom can't tell us (skill levels, letters). Tapping one opens that class's gradebook. */
function toEnter(s) {
  const list = gradesToEnter(s); if (!list.length || store.dev) return '';
  return `<section class="enter-card"><div class="ec-head"><b>Grades to enter</b><span>${list.length}</span></div>
    <p>These don't come through from Classroom. Add them so your grade stays right.</p>
    ${list.slice(0, 4).map(x => { const c = store.cls(x.cls); return `<div class="ec-row" style="--c:${esc(c.color)}"><button data-enter="${esc(x.cls)}" data-title="${esc(x.kind === 'level' ? x.title : '')}"><b>${esc(c.short)}</b> ${esc(x.title)}</button><button class="ec-x" data-noscore="${esc(x.key)}" aria-label="Not graded, hide this">${icon('close')}</button></div>`; }).join('')}
    ${list.length > 4 ? `<p class="ec-more">and ${list.length - 4} more in Grades</p>` : ''}</section>`;
}

export function renderToday(el) {
  const s = store.snap, now = store.now();
  if (!s) { el.innerHTML = '<p class="empty">Loading your classes…</p>'; return; }
  if (!el.querySelector('#t-hero')) el.innerHTML = '<div id="t-hero"></div><div id="t-demo"></div><div class="section first"><div id="t-filters"></div><div class="agenda" id="agenda"></div></div><div id="t-feed"></div>';
  const parts = { '#t-demo': demoBanner(), '#t-hero': hero(s, now), '#t-filters': filtersBar(s), '#agenda': render(s, now), '#t-feed': updates(s, now) };
  flip(el, () => { for (const k in parts) { const n = el.querySelector(k); if (n._html !== parts[k]) { n.innerHTML = parts[k]; n._html = parts[k]; } } });
  if (!introDone) { el.classList.add('intro'); introDone = true; setTimeout(() => el.classList.remove('intro'), 1100); }
}

/** Collapse/expand: the page flips a class and CSS animates it; nothing redraws. */
function toggleCollapse(btn) {
  const k = btn.dataset.k, box = btn.closest('.day, .week, .folder'); if (!box) return;
  const shut = shutMap(), closing = !shut[k];
  box.classList.toggle('shut', closing); btn.setAttribute('aria-expanded', String(!closing));
  const body = box.querySelector(':scope > .collapse'); if (body) body.inert = closing;
  shut[k] = closing ? 1 : 0;
  store.savePrefsQuiet({ hints: Object.assign({}, store.prefs.hints, { shut }) });
}

export function bindToday(el) {
  makeAgendaSortable(el, ({ id, group, ids }) => T.moveToGroup(id, group, ids));
  on(el, 'click', '[data-enter]', (e, b) => {
    const t = b.dataset.title; location.hash = '#grades';
    setTimeout(() => { openClass(b.dataset.enter); setTimeout(() => { const i = document.querySelector('.page .add-score [name=a]'); if (i && t) { i.value = t; i.closest('form').scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 250); }, 60);
  });
  on(el, 'click', '[data-noscore]', (e, b) => { dismissToEnter(b.dataset.noscore); store.emit(); toast('Hidden. It won\'t ask about that one again.'); });
  on(el, 'click', '[data-feed]', (e, b) => { if (b.dataset.feed) { location.hash = '#grades'; setTimeout(() => openClass(b.dataset.feed), 60); } });
  on(el, 'click', '[data-act], [data-filter]', (e, b) => {
    if (b.dataset.filter !== undefined) {
      const k = b.dataset.filter, f = new Set(store.prefs.filters || []);
      if (!k) f.clear(); else f.has(k) ? f.delete(k) : f.add(k);
      store.savePrefs({ filters: [...f] }); return;
    }
    const act = b.dataset.act, row = b.closest('[data-task]'), id = row && row.dataset.task;
    if (act === 'toggle' && id) {
      b.classList.add('pop'); row.classList.toggle('done');
      const leaving = row.classList.contains('done') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (leaving) setTimeout(() => { const h = row.offsetHeight; row.animate([{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0, marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 300, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }); }, 320);
      setTimeout(() => T.toggle(id), leaving ? 620 : 300);
    }
    if (act === 'expand' && id) {
      if (e.target.closest('a')) return;
      const was = expanded === id; expanded = was ? null : id;
      el.querySelectorAll('.task.open').forEach(r => { r.classList.remove('open'); r.querySelector('.t-body').setAttribute('aria-expanded', 'false'); });
      if (!was) { const t = store.snap.tasks.find(x => x.id === id); const why = (t.why || '').split(', ').slice(1).filter(x => !/% of grade$/.test(x)).join(', ');
        row.querySelector('.t-more-in').innerHTML = details(t, why); requestAnimationFrame(() => row.classList.add('open')); b.setAttribute('aria-expanded', 'true'); }
      return;
    }
    if (act === 'focus' && id) { expanded = null; startFocus(id); }
    if (act === 'notmissing' && id) { const t = store.snap.tasks.find(x => x.id === id); if (t) { t.missing = false; t.ok = true; } expanded = null; T.update(id, { ok: true }); toast('Marked as not missing'); }
    if (act === 'unplan' && id) { expanded = null; T.update(id, { plan: '' }); toast('Back on its due date'); }
    if (act === 'tomorrow' && id) { expanded = null; T.update(id, { plan: ymd(store.now() + DAY) }); toast('Moved to tomorrow'); }
    if (act === 'open' && id) openEdit(id);
    if (act === 'folder') { const ids = b.dataset.ids.split(','); b.classList.add('pop'); setTimeout(() => T.toggleFolder(b.dataset.name, ids, !b.classList.contains('on')), 250); }
    if (act === 'add-today') openAdd({ plan: ymd(store.now()) });
    if (act === 'balance') openBalance();
    if (act === 'collapse') toggleCollapse(b);
    if (act === 'fcolor') pickFolderColor(b.dataset.name);
    if (act === 'sync') {
      const g = store.conn && store.conn.mode === 'google';
      const auth = g ? withSignIn(store.conn.email) : Promise.resolve();      // a tap, so Google's popup is allowed
      b.classList.add('spin');
      auth.then(() => refresh(true)).then(() => toast('Up to date'))
        .catch(e => toast(store.dev ? 'Preview uses sample data' : g ? e.message : 'Couldn\'t reach your backend. Showing the last copy.'))
        .finally(() => b.classList.remove('spin'));
    }
    if (act === 'plan') store.savePrefs({ hints: Object.assign({}, store.prefs.hints, { testOpen: b.dataset.test }) });
    if (act === 'study-yes' || act === 'study-no') {
      const tid = b.closest('[data-test]').dataset.test, test = store.snap.tests.find(t => t.id === tid);
      test.offer = false; test.study = act === 'study-yes' ? 'accepted' : 'dismissed';
      if (act === 'study-yes') {
        test.plan.forEach((p, i) => store.snap.tasks.push({ id: 'my_study' + Date.now() + i, source: 'study', cls: test.cls, label: p.label, due: p.due, time: '', mins: 40, effort: p.effort, done: false, plan: '', why: '', studyFor: tid, estimated: true }));
        call('study.accept', { testId: tid, cls: test.cls, steps: test.plan });
      } else call('study.dismiss', { testId: tid });
      store.emit();
    }
  });
}

function openBalance() {
  const s = store.snap, now = store.now(), { moves } = balance(s.tasks, s.today.ids, now, s.today.budget || 180);
  if (!moves.length) { toast('Your week is already balanced'); return; }
  const day = ms => relDay(ms, now).replace(/^./, m => m.toUpperCase());
  const sh = sheet('Balance my week', `<p class="note">These moves spread your work so no night goes far over your ${mins(s.today.budget || 180)} goal. Nothing moves past its due date, and tasks you placed yourself stay put. Due dates don't change.</p>
    <div class="moves">${moves.map(m => `<label class="mv"><input type="checkbox" checked data-id="${esc(m.id)}"><span class="mv-t">${esc(m.label)}<small><i class="dot" style="--c:${esc(store.cls(m.cls).color)}"></i>${esc(store.cls(m.cls).short)}, ${mins(m.mins)}</small></span><span class="mv-d">${day(m.from)}<b>${day(m.to)}</b></span></label>`).join('')}</div>
    <div class="row-actions"><button class="btn" data-apply>Move ${plural(moves.length, 'task')}</button><button class="btn quiet" data-close-b>Not now</button></div>`);
  const btn = sh.el.querySelector('[data-apply]');
  sh.el.addEventListener('change', () => { const n = sh.el.querySelectorAll('.mv input:checked').length; btn.textContent = n ? `Move ${plural(n, 'task')}` : 'Nothing selected'; btn.disabled = !n; });
  btn.onclick = () => { const keep = new Set([...sh.el.querySelectorAll('.mv input:checked')].map(i => i.dataset.id)); close(); T.applyMoves(moves.filter(m => keep.has(m.id))); };
  sh.el.querySelector('[data-close-b]').onclick = close;
}
