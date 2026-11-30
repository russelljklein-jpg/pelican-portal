// Calendar: "What's due when, and when will I do it?"
// One flow: pick a day (a week strip, or the month grid), then that day's panel shows what's due and the
// hour-by-hour plan: classes, due times, your planned work, and suggested work times you can add.
import { withSignIn } from '../google.js';
import { store } from '../store.js';
import { call } from '../api.js';
import { icon } from '../icons.js';
import { esc, day0, DAY, ymd, clockShort, clock, on, plural, weekday, mins } from '../util.js';
import { load } from '../lib/workload.js';
import { suggestTimes } from '../lib/suggest.js';
import { openEdit, openAdd } from './edit.js';
import * as T from '../tasks.js';
import { toast } from '../toast.js';
import { openClass } from './grades.js';

let sel = null, month = null, picking = null;
const H0 = 7, H1 = 23, PX = 64;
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

/** One row of seven days: how busy each is, and what's due. Tap a day to see it below. */
function weekStrip(s, now) {
  const base = day0(new Date(sel + 'T12:00').getTime()), dow = (new Date(base).getDay() + 6) % 7, mon = base - dow * DAY, budget = s.today.budget || 180;
  let h = '';
  for (let i = 0; i < 7; i++) {
    const ms = mon + i * DAY, k = ymd(ms), d = dueOn(s, k), m = d.tasks.reduce((a, t) => a + t.mins, 0), L = load(m, budget);
    const n = d.tasks.length, test = d.tests.length || d.tasks.some(t => t.test), cyc = s.cycle && s.cycle[k];
    h += `<button class="ws-day${k === sel ? ' sel' : ''}${k === ymd(now) ? ' today' : ''}${ms < day0(now) ? ' past' : ''}" data-day="${k}" aria-pressed="${k === sel}" aria-label="${weekday(ms)}: ${n ? plural(n, 'thing') + ' due' : 'nothing due'}${test ? ', test' : ''}">
      <span class="ws-wd">${new Date(ms).toLocaleDateString('en-US', { weekday: 'short' })}</span><b>${new Date(ms).getDate()}</b>
      <span class="ws-cyc">${cyc ? 'D' + cyc : '&nbsp;'}</span>
      <span class="ws-bar" data-l="${m ? L.level : 0}"></span>
      <span class="ws-n${test ? ' test' : ''}">${test ? 'Test' : n ? n + ' due' : '&nbsp;'}</span></button>`;
  }
  return `<div class="cal-nav"><button class="iconbtn" data-wk="-1" aria-label="Previous week">${icon('chevron', 'back')}</button><span>Week of ${new Date(mon).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><button class="iconbtn" data-wk="1" aria-label="Next week">${icon('chevron')}</button></div>
    <div class="ws" role="group" aria-label="Days this week">${h}</div>`;
}

function monthView(s, now) {
  const m = new Date(month), first = (m.getDay() + 6) % 7, days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), budget = s.today.budget || 180;
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<span class="cal-cell blank"></span>');
  for (let d = 1; d <= days; d++) {
    const ms = new Date(m.getFullYear(), m.getMonth(), d).getTime(), k = ymd(ms), cw = classesWithWork(s, k);
    const L = load(dueOn(s, k).tasks.reduce((a, t) => a + t.mins, 0), budget);
    cells.push(`<button class="cal-cell${k === ymd(now) ? ' today' : ''}${k === sel ? ' sel' : ''}${ms < day0(now) ? ' past' : ''}" data-day="${k}" aria-label="${weekday(ms)} ${d}: ${cw.map(c => store.cls(c.cls).short + (c.test ? ' test' : '')).join(', ') || 'nothing due'}">
      <span class="cc-top"><b>${d}</b>${s.cycle && s.cycle[k] ? `<em>D${s.cycle[k]}</em>` : ''}</span>
      ${cw.slice(0, 3).map(c => `<span class="cc-cls${c.test ? ' test' : ''}" style="--c:${esc(store.cls(c.cls).color)}">${esc(abbr(store.cls(c.cls).short))}${c.test ? '' : c.n > 1 ? ' ×' + c.n : ''}</span>`).join('')}
      ${cw.length > 3 ? `<span class="cc-more">${cw.length - 3} more</span>` : ''}
      <span class="cc-load" data-l="${L.level}"></span></button>`);
  }
  return `<div class="cal-nav"><button class="iconbtn" data-mo="-1" aria-label="Previous month">${icon('chevron', 'back')}</button><span>${m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span><button class="iconbtn" data-mo="1" aria-label="Next month">${icon('chevron')}</button></div>
    <div class="cal-grid" role="grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span class="cal-wd">${d}</span>`).join('')}${cells.join('')}</div>
    <p class="note">Each day lists the classes with something due (red means a test). The bar along the bottom shows how much time is due that day.</p>`;
}

function planner(s, now) {
  const k = sel, ms0 = new Date(k + 'T00:00').getTime(), top = ms => ((ms - ms0) / 36e5 - H0) * PX;
  const blocks = s.blocks.filter(b => !b.a && ymd(b.s) === k).sort((a, b) => a.s - b.s);
  const planned = s.tasks.filter(t => !t.done && t.block && ymd(t.block) === k);
  const due = dueOn(s, k).tasks, dueTimed = due.filter(t => t.at || t.time);
  const skip = (store.prefs.dismissSug || {})[k] || [];
  const sug = ms0 + DAY > now ? suggestTimes(s.tasks, blocks.map(b => ({ s: b.s, e: b.e })).concat(planned.map(t => ({ s: t.block, e: t.block + Math.max(t.mins, 30) * 6e4 }))), ms0, now, { skip }) : [];
  const byId = Object.fromEntries(s.tasks.map(t => [t.id, t]));
  const hours = []; for (let h = H0; h <= H1; h++) hours.push(`<div class="pl-h" style="top:${(h - H0) * PX}px"><span>${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}</span></div>`);
  const ev = [];
  const short = h => h < 50 ? ' short' : '';
  const wide = (a, b) => blocks.some(x => x.s < b && x.e > a) ? '' : ' wide';   // full width when no class sits beside it
  blocks.forEach(b => { const c = b.c ? store.cls(b.c) : null, hh = Math.max(24, (b.e - b.s) / 36e5 * PX - 2); ev.push(`<button class="pl-ev cls${short(hh)}" data-cls="${esc(b.c || '')}" style="top:${top(b.s)}px;height:${hh}px;--c:${esc(c ? c.color : 'var(--ink-3)')}"><b>${esc(c ? c.name : b.t)}</b><small>${clockShort(b.s)} to ${clockShort(b.e)}</small></button>`); });
  dueTimed.forEach(t => { const at = t.at || (t.due + minutesOf(t.time) * 6e4); ev.push(`<button class="pl-due" data-open="${esc(t.id)}" style="top:${top(at)}px;--c:${esc(store.cls(t.cls).color)}"><span>Due ${clockShort(at)}: ${esc(t.label)}</span></button>`); });
  planned.forEach(t => { const c = store.cls(t.cls), hh = Math.max(28, t.mins / 60 * PX - 2); ev.push(`<div class="pl-ev pl-task${short(hh)}${wide(t.block, t.block + t.mins * 6e4)}${fresh === t.id ? ' fresh' : ''}" data-plan="${esc(t.id)}" style="top:${top(t.block)}px;height:${hh}px;--c:${esc(c.color)}"><span class="pl-grab" data-move></span><b>${esc(t.label)}</b><small>${clockShort(t.block)}, ${mins(t.mins)}</small><button class="pl-x" data-unplan aria-label="Take ${esc(t.label)} off the calendar">${icon('close')}</button><span class="pl-resize" data-resize aria-label="Drag to change how long"></span></div>`); });
  sug.forEach(g => { const t = byId[g.id], c = store.cls(t.cls), hh = g.mins / 60 * PX - 2; ev.push(`<div class="pl-ev pl-sug${short(hh)}${wide(g.start, g.start + g.mins * 6e4)}" style="top:${top(g.start)}px;height:${hh}px;--c:${esc(c.color)}"><b>${esc(t.label)}</b><small>${clockShort(g.start)}, ${mins(g.mins)}</small>
    <span class="sug-acts"><button data-sug-add="${esc(g.id)}" data-at="${g.start}" data-m="${g.mins}">Add</button><button data-sug-no="${esc(g.id)}" aria-label="Don't suggest this today">${icon('close')}</button></span></div>`); });
  const nowLine = k === ymd(now) ? `<div class="pl-now" style="top:${top(now)}px"></div>` : '';
  return `<div class="planner" style="height:${(H1 - H0) * PX + 10}px">${hours.join('')}${ev.join('')}${nowLine}</div>`;
}
/** 3-4 letters that still read as the class: Precalc -> Prec, History -> Hist, ISR -> ISR. */
const SHORT = { precalc: 'Prec', history: 'Hist', english: 'Eng', spanish: 'Span', french: 'Fren', video: 'Vid', biology: 'Bio', chemistry: 'Chem', chem: 'Chem', physics: 'Phys', calc: 'Calc', algebra: 'Alg', 'sci research': 'ISR' };
const abbr = s => s.length <= 4 ? s : SHORT[s.toLowerCase()] || s.slice(0, 4);
const minutesOf = t => { const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t || ''); return m ? ((+m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : 0; };

/** The selected day: everything due, then the hour-by-hour plan. */
function dayPanel(s, now) {
  const selMs = new Date(sel + 'T12:00').getTime(), ms0 = day0(selMs), cyc = s.cycle && s.cycle[sel], d = dueOn(s, sel);
  const m = d.tasks.reduce((a, t) => a + t.mins, 0);
  const unplanned = s.tasks.filter(t => !t.done && !t.block && t.due != null && t.due >= ms0 && t.due <= ms0 + 7 * DAY).slice(0, 10);
  const dueRows = d.tests.map(x => `<div class="dl-row test" style="--c:${esc(store.cls(x.cls).color)}"><b>${esc(store.cls(x.cls).short)}</b><span>Test: ${esc(x.title)}</span><time>${x.at ? clockShort(x.at) : ''}</time></div>`).join('')
    + d.tasks.map(t => `<button class="dl-row${t.test ? ' test' : ''}" data-open="${esc(t.id)}" style="--c:${esc(store.cls(t.cls).color)}"><b>${esc(store.cls(t.cls).short)}</b><span>${esc(t.label)}</span><time>${t.time ? t.time.replace(':00 ', ' ') : mins(t.mins)}</time></button>`).join('');
  return `<section class="day-panel">
    <div class="dp-head"><h2>${sel === ymd(now) ? 'Today' : weekday(selMs)}<span class="ddate"> ${new Date(selMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${cyc ? ', Day ' + cyc : ''}</span></h2>
      ${sel !== ymd(now) ? '<button class="btn quiet small" data-mo="0">Today</button>' : ''}</div>
    <h3 class="dp-h">Due${m ? ` <span>about ${mins(m)} of work</span>` : ''}</h3>
    <div class="dl">${dueRows || '<p class="wk-none">Nothing due this day.</p>'}</div>
    <div class="dp-plan"><h3 class="dp-h">Plan</h3>
      <button class="btn quiet small" data-plan-open aria-expanded="${!!picking}">${icon('plus')} Plan work</button></div>
    ${picking ? `<div class="plan-pick"><p class="note">Tap a task. It goes into the next free time on this day, and you can drag it from there.</p>
      <div class="chips">${unplanned.map(t => `<button class="pchip" data-pick="${esc(t.id)}" style="--c:${esc(store.cls(t.cls).color)}"><i class="dot"></i>${esc(t.label)}<small>${mins(t.mins)}</small></button>`).join('') || '<span class="note">Everything due this week is already planned.</span>'}</div></div>` : ''}
    ${planner(s, now)}
    <p class="note pl-tip">Tap an empty time to add something there; it goes on your to-do list too. Drag a block to move it, drag its bottom edge to change how long. Swipe for the next day.</p>
    <div class="push"><button class="btn" data-push>${icon('sync')} Update Google Calendar</button><p class="note">Copies your planned work into a "Pelican Portal" calendar in your Google account, with a 5 minute alert.</p></div>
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
  if (!month) { const d = new Date(now); month = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
  el.innerHTML = `
    <header class="hero"><div class="page-head"><h1>Calendar</h1><div class="sub">What's due, and when you'll do it</div></div></header>
    <div class="section first cal-top">
      <div class="seg view-seg" role="group" aria-label="View"><button data-mode="week" aria-pressed="${mode() === 'week'}">Week</button><button data-mode="month" aria-pressed="${mode() === 'month'}">Month</button></div>
      ${mode() === 'week' ? weekStrip(s, now) : monthView(s, now)}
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
  on(el, 'click', '[data-day], [data-mo], [data-wk], [data-mode], [data-pick], [data-plan-open], [data-unplan], [data-push], [data-open], [data-sug-add], [data-sug-no], .pl-ev.cls, .pl-ev.pl-task, .planner', (e, b) => {
    if (b.dataset.mode) { store.savePrefs({ calMode: b.dataset.mode }); return; }
    if (b.dataset.day) { sel = b.dataset.day; picking = null; const y = scrollY; renderCalendar(el); scrollTo(0, y); el.querySelector('.day-panel').classList.add('swap'); return; }
    if (b.dataset.wk) { sel = ymd(new Date(sel + 'T12:00').getTime() + +b.dataset.wk * 7 * DAY); renderCalendar(el); return; }
    if (b.dataset.mo != null) {
      const d = new Date(month);
      if (b.dataset.mo === '0') { const n = new Date(store.now()); month = new Date(n.getFullYear(), n.getMonth(), 1).getTime(); sel = ymd(store.now()); const y = scrollY; renderCalendar(el); scrollTo(0, y); return; }
      else month = new Date(d.getFullYear(), d.getMonth() + +b.dataset.mo, 1).getTime();
      renderCalendar(el); return;
    }
    if (b.dataset.open) { openEdit(b.dataset.open); return; }
    if (b.dataset.sugAdd) { fresh = b.dataset.sugAdd; T.update(b.dataset.sugAdd, { block: +b.dataset.at, mins: +b.dataset.m }); toast(`Planned for ${clock(+b.dataset.at)}`); setTimeout(() => fresh = null, 600); return; }
    if (b.dataset.sugNo) { const d = Object.assign({}, store.prefs.dismissSug); d[sel] = (d[sel] || []).concat(b.dataset.sugNo); store.savePrefs({ dismissSug: d }); return; }
    if (b.dataset.pick) {
      const t = store.snap.tasks.find(x => x.id === b.dataset.pick), at = nextFree(store.snap, t, store.now());
      picking = null; fresh = t.id; T.update(t.id, { block: at }); toast(`Planned ${clock(at)}. Drag it to change.`); setTimeout(() => fresh = null, 600); return;
    }
    if (b.hasAttribute('data-plan-open')) { picking = !picking; const y = scrollY; renderCalendar(el); scrollTo(0, y); return; }
    if (b.hasAttribute('data-unplan')) { e.stopPropagation(); T.update(b.closest('[data-plan]').dataset.plan, { block: null }); return; }
    if (b.hasAttribute('data-push')) {
      b.disabled = true;
      const g = store.conn && store.conn.mode === 'google';
      (g ? withSignIn(store.conn.email) : Promise.resolve()).then(() => call('calendar.push')).then(r => toast(store.dev ? 'In the preview nothing is sent. With your account, this updates Google Calendar.' : r && r.total != null ? `Google Calendar updated: ${r.total} planned` : 'Saved. It will sync when you\'re online.')).catch(e => toast(e.message)).finally(() => b.disabled = false);
      return;
    }
    if (b.classList.contains('cls')) { if (b.dataset.cls) { location.hash = '#grades'; setTimeout(() => openClass(b.dataset.cls), 50); } return; }
    if (b.classList.contains('pl-task')) return;
    if (b.classList.contains('planner') && !e.target.closest('.pl-ev, .pl-due')) {     // empty time: add something new right here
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
