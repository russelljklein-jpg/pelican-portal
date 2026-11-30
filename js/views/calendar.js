// Calendar: "What's due when, and when will I do it?"
// One flow: pick a day (a week strip, or the month grid), then that day's panel shows what's due and the
// hour-by-hour plan: classes, due times, your planned work, and suggested work times you can add.
import { withSignIn } from '../google.js';
import { store } from '../store.js';
import { call } from '../api.js';
import { icon } from '../icons.js';
import { esc, day0, DAY, ymd, relDay, clockShort, clock, on, plural, weekday, mins } from '../util.js';
import { load } from '../lib/workload.js';
import { suggestTimes } from '../lib/suggest.js';
import { openEdit, openAdd } from './edit.js';
import * as T from '../tasks.js';
import { toast } from '../toast.js';
import { openClass } from './grades.js';

let sel = null, month = null;
let H0 = 7, H1 = 23; const PX = 64;
let fresh = null;
const mode = () => store.prefs.calMode || 'week';

/** What's DUE on a day (by due date, not by when you plan to do it). */
function dueOn(s, k) {
  return {
    tasks: s.tasks.filter(t => !t.done && t.due != null && ymd(t.due) === k).sort((a, b) => (a.at || a.due) - (b.at || b.due)),
    tests: s.tests.filter(x => ymd(x.day) === k && !x.taskId),
  };
}
function classesWithWork(s, k) {
  const d = dueOn(s, k), by = {};
  d.tasks.forEach(t => { const c = by[t.cls] = by[t.cls] || { cls: t.cls, n: 0, test: false, mins: 0 }; c.n++; c.mins += t.mins; if (t.test) c.test = true; });
  d.tests.forEach(x => { const c = by[x.cls] = by[x.cls] || { cls: x.cls, n: 0, test: false, mins: 0 }; c.test = true; });
  return Object.values(by).sort((a, b) => b.test - a.test || b.mins - a.mins);
}

/** Small dots under a date: one per class with something due (up to 4), red when there's a test. */
function dots(s, k) {
  const cw = classesWithWork(s, k);
  return `<span class="cd-dots">${cw.slice(0, 4).map(c => `<i class="${c.test ? 'test' : ''}" style="--c:${esc(store.cls(c.cls).color)}"></i>`).join('')}</span>`;
}
function dayCell(s, ms, now, extra = '') {
  const k = ymd(ms), cw = classesWithWork(s, k), test = cw.some(c => c.test);
  return `<button class="cd${k === sel ? ' sel' : ''}${k === ymd(now) ? ' today' : ''}${ms < day0(now) ? ' past' : ''}${extra}" data-day="${k}" aria-pressed="${k === sel}"
    aria-label="${weekday(ms)} ${new Date(ms).getDate()}: ${cw.length ? cw.map(c => store.cls(c.cls).short + (c.test ? ' test' : '')).join(', ') : 'nothing due'}">
    <b>${new Date(ms).getDate()}</b>${dots(s, k)}${test ? '<span class="sr">test</span>' : ''}</button>`;
}
const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** One row of seven days. */
function weekStrip(s, now) {
  const base = day0(new Date(sel + 'T12:00').getTime()), dow = (new Date(base).getDay() + 6) % 7, mon = base - dow * DAY;
  let h = ''; for (let i = 0; i < 7; i++) h += dayCell(s, mon + i * DAY, now);
  return `<div class="cd-grid">${WD.map(d => `<span class="cd-wd">${d}</span>`).join('')}${h}</div>`;
}

function monthView(s, now) {
  const m = new Date(month), first = (m.getDay() + 6) % 7, days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  let h = ''; for (let i = 0; i < first; i++) h += '<span></span>';
  for (let d = 1; d <= days; d++) h += dayCell(s, new Date(m.getFullYear(), m.getMonth(), d).getTime(), now);
  return `<div class="cd-grid month">${WD.map(d => `<span class="cd-wd">${d}</span>`).join('')}${h}</div>`;
}

/** Side-by-side lanes for things that overlap in time, like any calendar app.
 *  Items: {s, e} in ms. Uses the height an item will actually take on screen, so short ones never hide each other. */
function lanes(items, minMs) {
  const L = items.map(x => Object.assign(x, { ve: Math.max(x.e, x.s + minMs) })).sort((a, b) => a.s - b.s || b.ve - a.ve);
  let cluster = [], end = -Infinity;
  const flush = () => { const cols = []; cluster.forEach(x => { let c = cols.findIndex(t => t <= x.s); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = x.ve; x.col = c; }); cluster.forEach(x => x.cols = cols.length); cluster = []; };
  L.forEach(x => { if (x.s >= end) { flush(); end = -Infinity; } cluster.push(x); end = Math.max(end, x.ve); });
  flush();
  return L;
}

function planner(s, now) {
  const k = sel, ms0 = new Date(k + 'T00:00').getTime();
  const blocks = s.blocks.filter(b => !b.a && ymd(b.s) === k).sort((a, b) => a.s - b.s);
  const planned = s.tasks.filter(t => !t.done && t.block && ymd(t.block) === k);
  const due = dueOn(s, k).tasks, dueTimed = due.filter(t => t.at || t.time);
  const skip = (store.prefs.dismissSug || {})[k] || [];
  const sug = ms0 + DAY > now ? suggestTimes(s.tasks, blocks.map(b => ({ s: b.s, e: b.e })).concat(planned.map(t => ({ s: t.block, e: t.block + Math.max(t.mins, 30) * 6e4 }))), ms0, now, { skip }) : [];
  const byId = Object.fromEntries(s.tasks.map(t => [t.id, t]));

  const items = [];
  blocks.forEach(b => items.push({ kind: 'cls', s: b.s, e: b.e, b }));
  dueTimed.forEach(t => { const at = t.at || (t.due + minutesOf(t.time) * 6e4); items.push({ kind: 'due', s: at, e: at + 20 * 6e4, t }); });
  planned.forEach(t => items.push({ kind: 'task', s: t.block, e: t.block + Math.max(15, t.mins) * 6e4, t }));
  sug.forEach(g => byId[g.id] && items.push({ kind: 'sug', s: g.start, e: g.start + g.mins * 6e4, g, t: byId[g.id] }));

  // Hours shown: 7 AM to 11 PM, stretched to fit anything earlier or later.
  const hrs = items.map(x => (x.s - ms0) / 36e5).concat(items.map(x => (x.e - ms0) / 36e5));
  H0 = Math.max(0, Math.min(7, Math.floor(Math.min(...hrs, 7)))); H1 = Math.min(24, Math.max(23, Math.ceil(Math.max(...hrs, 23))));
  const top = ms => ((ms - ms0) / 36e5 - H0) * PX;
  lanes(items, 26 / PX * 36e5);

  const hours = []; for (let h = H0; h <= H1; h++) hours.push(`<div class="pl-h" style="top:${(h - H0) * PX}px"><span>${h === 24 ? '' : (h % 12 || 12) + (h < 12 ? ' AM' : ' PM')}</span></div>`);
  const pos = x => { const hh = Math.max(24, (x.e - x.s) / 36e5 * PX - 2), w = 100 / x.cols;
    return { hh, st: `top:${top(x.s)}px;height:${hh}px;left:calc(${x.col * w}% + 3px);width:calc(${w}% - 5px)`, cl: hh < 44 ? ' short' : '' }; };
  const ev = items.map(x => {
    const p = pos(x);
    if (x.kind === 'cls') { const b = x.b, c = b.c ? store.cls(b.c) : null;
      return `<button class="pl-ev cls${p.cl}" data-cls="${esc(b.c || '')}" style="${p.st};--c:${esc(c ? c.color : 'var(--ink-3)')}"><b>${esc(c ? c.name : b.t)}</b><small>${clockShort(b.s)}–${clockShort(b.e)}</small></button>`; }
    if (x.kind === 'due') { const t = x.t;
      return `<button class="pl-ev pl-due short" data-open="${esc(t.id)}" style="${p.st};height:24px;--c:${esc(store.cls(t.cls).color)}"><b>${esc(t.label)}</b><small>due ${clockShort(x.s)}</small></button>`; }
    if (x.kind === 'task') { const t = x.t, c = store.cls(t.cls);
      return `<div class="pl-ev pl-task${p.cl}${fresh === t.id ? ' fresh' : ''}" data-plan="${esc(t.id)}" style="${p.st};--c:${esc(c.color)}"><span class="pl-grab" data-move></span><b>${esc(t.label)}</b><small>${clockShort(t.block)}, ${mins(t.mins)}</small><button class="pl-x" data-unplan aria-label="Take ${esc(t.label)} off the calendar">${icon('close')}</button><span class="pl-resize" data-resize aria-label="Drag to change how long"></span></div>`; }
    const g = x.g, t = x.t, c = store.cls(t.cls);
    return `<div class="pl-ev pl-sug${p.cl}" style="${p.st};--c:${esc(c.color)}"><b>${esc(t.label)}</b><small>Suggested ${clockShort(g.start)}, ${mins(g.mins)}</small>
      <span class="sug-acts"><button data-sug-add="${esc(g.id)}" data-at="${g.start}" data-m="${g.mins}">Add</button><button data-sug-no="${esc(g.id)}" aria-label="Don't suggest this today">${icon('close')}</button></span></div>`;
  });
  const nowLine = k === ymd(now) ? `<div class="pl-now" style="top:${top(now)}px"></div>` : '';
  return `<div class="planner" style="height:${(H1 - H0) * PX + 10}px">${hours.join('')}<div class="pl-lanes">${ev.join('')}</div>${nowLine}</div>`;
}
/** 3-4 letters that still read as the class: Precalc -> Prec, History -> Hist, ISR -> ISR. */
const SHORT = { precalc: 'Prec', history: 'Hist', english: 'Eng', spanish: 'Span', french: 'Fren', video: 'Vid', biology: 'Bio', chemistry: 'Chem', chem: 'Chem', physics: 'Phys', calc: 'Calc', algebra: 'Alg', 'sci research': 'ISR' };
const abbr = s => s.length <= 4 ? s : SHORT[s.toLowerCase()] || s.slice(0, 4);
const minutesOf = t => { const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t || ''); return m ? ((+m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : 0; };

/** The selected day: what's due, what still needs a time, then the hour-by-hour plan. */
function dayPanel(s, now) {
  const selMs = new Date(sel + 'T12:00').getTime(), ms0 = day0(selMs), cyc = s.cycle && s.cycle[sel], d = dueOn(s, sel);
  const m = d.tasks.reduce((a, t) => a + t.mins, 0), L = load(m, s.today.budget || 180);
  const toPlan = ms0 + DAY > now ? s.tasks.filter(t => !t.done && !t.block && t.due != null && t.due >= ms0 && t.due <= ms0 + 7 * DAY).sort((a, b) => a.due - b.due).slice(0, 12) : [];
  const dueRows = d.tests.map(x => `<div class="dl-row test" style="--c:${esc(store.cls(x.cls).color)}"><i></i><span><b>Test</b> ${esc(x.title)}</span><time>${esc(store.cls(x.cls).short)}${x.at ? ', ' + clockShort(x.at) : ''}</time></div>`).join('')
    + d.tasks.map(t => `<button class="dl-row${t.test ? ' test' : ''}" data-open="${esc(t.id)}" style="--c:${esc(store.cls(t.cls).color)}"><i></i><span>${t.test ? '<b>Test</b> ' : ''}${esc(t.label)}</span><time>${esc(store.cls(t.cls).short)}${t.time ? ', ' + esc(t.time.replace(':00 ', ' ')) : ''}</time></button>`).join('');
  const isToday = sel === ymd(now);
  return `<section class="day-panel">
    <div class="dp-head">
      <h2>${isToday ? 'Today' : relDay(selMs, now) === 'tomorrow' ? 'Tomorrow' : weekday(selMs)}</h2>
      <span class="dp-sub">${[new Date(selMs).toLocaleDateString('en-US', { weekday: isToday ? 'long' : undefined, month: 'short', day: 'numeric' }), cyc ? 'Day ' + cyc : ''].filter(Boolean).join(', ')}${m ? `, about ${mins(m)} due` : ''}</span>
    </div>
    ${dueRows ? `<div class="dl">${dueRows}</div>` : ''}
    ${toPlan.length ? `<div class="tray"><p class="tray-h">Not on your calendar yet. Tap one to fit it in${isToday ? '' : ' this day'}.</p>
      <div class="tray-row">${toPlan.map(t => `<button class="pchip" data-pick="${esc(t.id)}" style="--c:${esc(store.cls(t.cls).color)}"><span>${esc(t.label)}</span><small>${esc(store.cls(t.cls).short)}, due ${esc(relDay(t.due, now).replace(/^(\w{3})\w*day$/i, '$1'))}, ${mins(t.mins)}</small></button>`).join('')}</div></div>` : ''}
    ${planner(s, now)}
    <div class="push"><button class="btn quiet small" data-push>${icon('sync')} Copy plan to Google Calendar</button></div>
  </section>`;
}

/** Next free 15-minute slot on the selected day that fits the task (after school, before 11 PM). */
function nextFree(s, t, now) {
  const ms0 = new Date(sel + 'T00:00').getTime(), len = (t.mins || 30) * 6e4;
  const busy = s.blocks.filter(b => !b.a && ymd(b.s) === sel).map(b => [b.s, b.e])
    .concat(s.tasks.filter(x => !x.done && x.block && ymd(x.block) === sel).map(x => [x.block, x.block + (x.mins || 30) * 6e4])).sort((a, b) => a[0] - b[0]);
  const lastClass = busy.length ? Math.max(...s.blocks.filter(b => !b.a && ymd(b.s) === sel).map(b => b.e).concat(ms0 + 15.5 * 36e5)) : ms0 + 15.5 * 36e5;
  let at = Math.max(lastClass, sel === ymd(now) ? Math.ceil(now / 9e5) * 9e5 : 0, ms0 + 7 * 36e5);
  for (let i = 0; i < 80 && at + len <= ms0 + 23 * 36e5; i++) {
    const hit = busy.find(b => b[0] < at + len && b[1] > at);
    if (!hit) return at;
    at = Math.ceil(hit[1] / 9e5) * 9e5;
  }
  return ms0 + 19 * 36e5;
}

export function renderCalendar(el) {
  const s = store.snap; if (!s) return;
  const now = store.now();
  sel = sel || ymd(now);
  if (mode() === 'week' || !month) { const d = new Date(sel + 'T12:00'); month = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
  const wk = mode() === 'week';
  el.innerHTML = `
    <header class="hero"><div class="page-head"><h1>Calendar</h1><div class="sub">What's due, and when you'll do it</div></div></header>
    <div class="section first cal-top">
      <div class="cal-bar">
        <button class="iconbtn" data-step="-1" aria-label="${wk ? 'Previous week' : 'Previous month'}">${icon('chevron', 'back')}</button>
        <button class="cal-month" data-mode="${wk ? 'month' : 'week'}" aria-label="${wk ? 'Show the whole month' : 'Show one week'}">${new Date(month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${icon('down', 'chev' + (wk ? '' : ' up'))}</button>
        <button class="iconbtn" data-step="1" aria-label="${wk ? 'Next week' : 'Next month'}">${icon('chevron')}</button>
        ${sel !== ymd(now) ? '<button class="btn quiet small cal-today" data-goto-today>Today</button>' : ''}
      </div>
      ${wk ? weekStrip(s, now) : monthView(s, now)}
    </div>
    ${dayPanel(s, now)}`;
}

function placeAt(el, clientY, id) {
  const r = el.querySelector('.planner').getBoundingClientRect();
  let h = H0 + (clientY - r.top) / PX; h = Math.max(H0, Math.min(H1 - 0.25, Math.round(h * 4) / 4));
  const ms = new Date(sel + 'T00:00').getTime() + h * 36e5;
  fresh = id; T.update(id, { block: ms }); toast(`Planned for ${clock(ms)}`); setTimeout(() => fresh = null, 600);
}

export function bindCalendar(el) {
  on(el, 'click', '[data-day], [data-step], [data-goto-today], [data-mode], [data-pick], [data-unplan], [data-push], [data-open], [data-sug-add], [data-sug-no], .pl-ev.cls, .pl-ev.pl-task, .planner', (e, b) => {
    if (b.dataset.mode) { store.savePrefs({ calMode: b.dataset.mode }); return; }
    if (b.dataset.day) { sel = b.dataset.day; const y = scrollY; renderCalendar(el); scrollTo(0, y); el.querySelector('.day-panel').classList.add('swap'); return; }
    if (b.hasAttribute('data-goto-today')) { sel = ymd(store.now()); const y = scrollY; renderCalendar(el); scrollTo(0, y); return; }
    if (b.dataset.step) {
      const n = +b.dataset.step;
      if (mode() === 'week') sel = ymd(new Date(sel + 'T12:00').getTime() + n * 7 * DAY);
      else { const d = new Date(month); month = new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); sel = ymd(store.now()).slice(0, 7) === ymd(month).slice(0, 7) ? ymd(store.now()) : ymd(month + 12 * 36e5); }
      const y = scrollY; renderCalendar(el); scrollTo(0, y); return;
    }
    if (b.dataset.open) { openEdit(b.dataset.open); return; }
    if (b.dataset.sugAdd) { fresh = b.dataset.sugAdd; T.update(b.dataset.sugAdd, { block: +b.dataset.at, mins: +b.dataset.m }); toast(`Planned for ${clock(+b.dataset.at)}`); setTimeout(() => fresh = null, 600); return; }
    if (b.dataset.sugNo) { const d = Object.assign({}, store.prefs.dismissSug); d[sel] = (d[sel] || []).concat(b.dataset.sugNo); store.savePrefs({ dismissSug: d }); return; }
    if (b.dataset.pick) {
      const t = store.snap.tasks.find(x => x.id === b.dataset.pick), at = nextFree(store.snap, t, store.now());
      fresh = t.id; T.update(t.id, { block: at }); toast(`Planned ${clock(at)}. Drag it to change.`); setTimeout(() => fresh = null, 600); return;
    }
    if (b.hasAttribute('data-unplan')) { e.stopPropagation(); T.update(b.closest('[data-plan]').dataset.plan, { block: null }); return; }
    if (b.hasAttribute('data-push')) {
      b.disabled = true;
      const g = store.conn && store.conn.mode === 'google';
      (g ? withSignIn(store.conn.email) : Promise.resolve()).then(() => call('calendar.push')).then(r => toast(store.dev ? 'In the preview nothing is sent. With your account, this updates Google Calendar.' : r && r.total != null ? `Google Calendar updated: ${r.total} planned` : 'Saved. It will sync when you\'re online.')).catch(e => toast(e.message)).finally(() => b.disabled = false);
      return;
    }
    if (b.classList.contains('cls')) { if (b.dataset.cls) { location.hash = '#grades'; setTimeout(() => openClass(b.dataset.cls), 50); } return; }
    if (b.classList.contains('pl-task')) return;
    if (b.classList.contains('planner') && !e.target.closest('.pl-ev')) {     // empty time: add something new right here
      const r = b.getBoundingClientRect(); let h = H0 + (e.clientY - r.top) / PX; h = Math.max(H0, Math.min(H1 - 0.5, Math.floor(h * 4) / 4));
      const ms = new Date(sel + 'T00:00').getTime() + h * 36e5, d = new Date(ms);
      openAdd({ date: sel, time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), block: ms });
    }

  });
  let sx = null, sy = 0;
  el.addEventListener('touchstart', e => { if (e.target.closest('.planner') && !e.target.closest('[data-move],[data-resize]')) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
  el.addEventListener('touchend', e => {
    if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) < 60 || Math.abs(dy) > 40) return;
    sel = ymd(new Date(sel + 'T12:00').getTime() + (dx < 0 ? DAY : -DAY)); const y = scrollY; renderCalendar(el); scrollTo(0, y);
    const p = el.querySelector('.day-panel'); p.classList.add(dx < 0 ? 'from-r' : 'from-l');
  });
  el.addEventListener('pointerdown', e => {
    const rz = e.target.closest('[data-resize]');
    if (rz) {                                     // drag the bottom edge to change how long it takes (15 min steps)
      const ev = rz.closest('.pl-ev'), id = ev.dataset.plan, y0 = e.clientY, h0 = ev.offsetHeight + 2, lab = ev.querySelector('small');
      e.preventDefault(); e.stopPropagation(); rz.setPointerCapture(e.pointerId); ev.classList.add('lifted');
      const t = store.snap.tasks.find(x => x.id === id); let m = t.mins;
      const mv = p => { m = Math.max(15, Math.round((h0 + p.clientY - y0) / (PX / 4)) * 15); ev.style.height = (m / 60 * PX - 2) + 'px'; lab.textContent = `${clockShort(t.block)}, ${mins(m)}`; };
      const up = () => { rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); ev.classList.remove('lifted'); if (m !== t.mins) { T.update(id, { mins: m }); toast(`Now ${mins(m)}`); } };
      rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up); return;
    }
    const g = e.target.closest('[data-move]'); if (!g) return;
    const ev = g.closest('.pl-ev'), id = ev.dataset.plan, y0 = e.clientY, top0 = parseFloat(ev.style.top);
    e.preventDefault(); g.setPointerCapture(e.pointerId); ev.classList.add('lifted');
    const move = m => { ev.style.top = Math.round((top0 + m.clientY - y0) / (PX / 4)) * (PX / 4) + 'px'; };
    const up = m => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); ev.classList.remove('lifted');
      if (Math.abs(m.clientY - y0) <= 4) { openEdit(id); return; }
      const ms = new Date(sel + 'T00:00').getTime() + (H0 + parseFloat(ev.style.top) / PX) * 36e5;
      T.update(id, { block: ms }); toast(`Moved to ${clock(ms)}`); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
  });
}
