// Insights: "Where am I heading?"  Trends, cushion above each cutoff, projections, workload ahead.
import { store } from '../store.js';
// Grade math needs Classroom's own category names (the list shows friendly names in .cat).
const raw = items => items.map(w => Object.assign({}, w, { cat: w.ccat != null ? w.ccat : w.cat }));
import { esc, DAY, day0, mins, monthDay, ymd } from '../util.js';
import { lineChart, barRows, bindBarTips } from '../lib/charts.js';
import { load } from '../lib/workload.js';
import { whatIf_, neededScore_, gradeClass_ } from '../lib/grades.js';
import { icon } from '../icons.js';

/** A class's grade on each day something was due or scored, rebuilt from the work itself,
 *  so the chart goes back to the start of the year instead of only to when the app was set up. */
function pastGrades(c, ctx, H, now) {
  const cls = Object.assign({ type: c.type }, c.config), when = w => w.due != null ? w.due : w.created;
  const items = raw(c.items), rows = (c.rows || []).map(r => ({ assessment: r.a, date: r.d, skill: r.key, value: r.v }));
  const days = new Set();
  items.forEach(w => { if (w.score != null && when(w)) days.add(day0(when(w))); });
  rows.forEach(r => { if (r.date) days.add(day0(r.date)); });
  const pts = [...days].filter(d => d < now).sort((a, b) => a - b).map(d => {
    const its = items.map(w => w.score != null && when(w) > d + DAY - 1 ? Object.assign({}, w, { score: null }) : w);
    const g = gradeClass_(cls, its, rows.filter(r => r.date <= d + DAY - 1), Object.assign({}, ctx, { now: d + DAY - 1 }));
    return g.pct != null ? [d + 15 * 36e5, +g.pct.toFixed(2)] : null;
  }).filter(Boolean);
  if (!pts.length) H.filter(h => h.g[c.id] && h.g[c.id][0] != null).forEach(h => pts.push([h.t, +h.g[c.id][0]]));
  return pts.concat([[now, c.pct]]);
}

export function renderInsights(el) {
  const s = store.snap; if (!s) return;
  const now = store.now(), H = s.history || [];
  const pctClasses = s.classes.filter(c => c.pct != null && c.type !== 'letter');
  const gpaPts = H.filter(h => h.gpa != null).map(h => [h.t, h.gpa]);
  const gpaNow = s.gpa.current, gpaThen = gpaPts.length ? gpaPts.find(p => p[0] >= now - 15 * DAY) : null;
  const dGpa = gpaNow != null && gpaThen ? gpaNow - gpaThen[1] : null;

  // cushion above current letter's cutoff (rounded grades: cutoff - 0.5)
  const cush = pctClasses.map(c => ({ c, tg: store.target(c.id), v: c.pct - store.targetPct(store.target(c.id)) })).sort((a, b) => a.v - b.v);
  // biggest swings: ungraded work that can move a grade the most, and what you need on it
  const ctx = { scale: s.scale, terms: s.terms || [], now };
  const swings = [];
  s.classes.filter(c => c.type === 'weighted' || c.type === 'points').forEach(c => {
    const cls = Object.assign({ type: c.type }, c.config);
    c.items.filter(w => w.counted && w.score == null && w.max > 0 && w.status !== 'missing').forEach(w => {
      const hi = whatIf_(cls, raw(c.items), ctx, { [w.id]: w.max }).pct, lo = whatIf_(cls, raw(c.items), ctx, { [w.id]: 0 }).pct;
      if (hi == null || lo == null) return;
      const tg = store.target(c.id);
      swings.push({ c, w, swing: hi - lo, tg, need: neededScore_(cls, raw(c.items), ctx, w.id, store.targetPct(tg)) });
    });
  });
  swings.sort((a, b) => b.swing - a.swing);

  // workload ahead, by week (Mon-Sun)
  const t0 = day0(now), dow = (new Date(now).getDay() + 6) % 7, wk0 = t0 - dow * DAY, budget = s.today.budget || 180;
  const weeks = [0, 1, 2].map(i => {
    const a = wk0 + i * 7 * DAY, b = a + 7 * DAY;
    const m = s.tasks.filter(t => !t.done).filter(t => { const k = /^\d{4}-/.test(t.plan) ? new Date(t.plan + 'T12:00').getTime() : t.due; return k != null && k >= Math.max(a, t0) && k < b; }).reduce((x, t) => x + t.mins, 0);
    return { label: i === 0 ? 'This week' : i === 1 ? 'Next week' : 'Week of ' + monthDay(a), m, L: load(m, budget, 5) };
  });
  const tests = s.tests.filter(x => x.days <= 14);

  el.innerHTML = `
    <header class="hero"><div class="page-head"><h1>Insights</h1><div class="sub">Where your grades are heading</div></div></header>
    <div class="section first">
      <div class="headline"><b>${gpaNow != null ? gpaNow.toFixed(2) : '–'}</b><div><span>GPA this year</span>${dGpa != null ? `<small class="${dGpa >= 0 ? 'up' : 'down'}">${dGpa >= 0 ? '▲' : '▼'} ${Math.abs(dGpa).toFixed(2)} in 2 weeks</small>` : ''}</div></div>
    </div>
    <section class="section"><div class="section-head"><h2>Grades over time</h2></div>
      <div class="legend">${pctClasses.map(c => `<span><i style="background:${esc(store.cls(c.id).color)}"></i>${esc(c.short)}</span>`).join('')}</div>
      <div class="fig" id="trend" style="height:230px"></div>
      <details class="table-view"><summary>Show as a table</summary><table><thead><tr><th>Class</th><th>Now</th><th>2 weeks ago</th></tr></thead><tbody>${pctClasses.map(c => { const o = H.find(h => h.t >= now - 15 * DAY); const p = o && o.g[c.id] ? o.g[c.id][0] : null; return `<tr><td>${esc(c.short)}</td><td>${c.pct.toFixed(1)}%</td><td>${p != null ? p.toFixed(1) + '%' : '–'}</td></tr>`; }).join('')}</tbody></table></details>
    </section>
    <section class="section"><div class="section-head"><h2>Biggest grade swings ahead</h2></div>
      <p class="note">Work that's posted but not graded, ranked by how far it could move your grade. The score shown is what you need for your target.</p>
      <div class="swings">${swings.slice(0, 6).map(x => `<a class="sw-row" ${x.w.link ? `href="${esc(x.w.link)}" target="_blank" rel="noopener"` : ''} style="--c:${esc(store.cls(x.c.id).color)}">
        <b class="sw-n">${x.swing.toFixed(1)}</b><span class="sw-t">${esc(x.w.title)}<small>${esc(x.c.short)}, ${x.w.due ? 'due ' + monthDay(x.w.due) : 'no due date'}</small></span>
        <span class="sw-need">${x.need == null ? `${esc(x.tg)} out of reach` : x.need === 0 ? `${esc(x.tg)} is safe` : `Need ${x.need}/${x.w.max} for ${esc(x.tg)}`}</span>${x.w.link ? icon('out', 'g-out') : ''}</a>`).join('') || '<p class="empty">Nothing ungraded right now.</p>'}</div>
      <p class="note">The big number is how many grade points separate a perfect score from a zero.</p>
    </section>
    <section class="section"><div class="section-head"><h2>Room above your target</h2></div>
      <p class="note">How many points you could drop before falling below your target in each class. Smallest first. Change targets in a class's gradebook.</p>
      ${barRows(cush.map(({ c, v, tg }) => ({ label: c.short, dot: store.cls(c.id).color, value: Math.max(0, v), text: v >= 0 ? `${v.toFixed(1)} above ${tg}` : `${(-v).toFixed(1)} below ${tg}`, color: v < 0 ? 'var(--bad)' : 'var(--ink)', tip: `${c.name}: ${c.pct.toFixed(2)}%. ${tg} starts at ${store.targetPct(tg) + 0.5}%` })), { max: Math.max(4, ...cush.map(x => x.v)) })}
    </section>
    <section class="section"><div class="section-head"><h2>Workload ahead</h2></div>
      <p class="note">Estimated time for what's due or planned, against your ${mins(budget)} a night goal. Estimates learn from your “how was it?” answers.</p>
      ${barRows(weeks.map(w => ({ label: w.label, value: w.m, text: `${mins(w.m)}, ${w.L.label.toLowerCase()}`, color: w.L.level >= 4 ? 'var(--bad)' : 'var(--ink)', tip: `Score ${w.L.score} of 10` })), { max: Math.max(budget * 5, ...weeks.map(w => w.m)), mark: budget * 5 })}
      <p class="note">The line is your goal for 5 school nights.</p>
    </section>
    ${tests.length ? `<section class="section"><div class="section-head"><h2>Tests in the next 2 weeks</h2></div>
      <div class="tests-mini">${tests.map(x => `<div><b>${x.days}</b><span>${esc(store.cls(x.cls).short)}<small>${esc(x.title)}</small></span></div>`).join('')}</div></section>` : ''}`;

  const series = s.classes.filter(c => c.pct != null).map(c => ({ name: store.cls(c.id).short, color: store.cls(c.id).color, pts: pastGrades(c, ctx, H, now) }));
  lineChart(el.querySelector('#trend'), series, { label: 'Class grades over time', xFmt: v => monthDay(v), yFmt: v => v + '%', tipFmt: v => (+v).toFixed(1) + '%',
    zones: s.scale.slice(0, 6).map((x, i) => ({ from: x[1] - 0.5, to: i ? s.scale[i - 1][1] - 0.5 : 101, label: x[0] })) });
  bindBarTips(el);
}
export function bindInsights() {}
