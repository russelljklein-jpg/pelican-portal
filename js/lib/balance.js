// Balance my week: only touches days that are over your nightly goal. It moves work from those days
// to the lightest earlier day (never after it's due, never back into today). Pure.
// Pinned (stay put): tasks you placed on a day yourself, today's list, tests, tasks with a planned time.
const DAY = 864e5;
const ymd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day0 = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function balance(tasks, todayIds, now, budget, horizon = 10) {
  const t0 = day0(now), inToday = new Set(todayIds), days = [];
  for (let i = 1; i <= horizon; i++) days.push(t0 + i * DAY);
  const cap = d => { const w = new Date(d).getDay(); return (w === 0 || w === 6 ? 0.6 : 1) * budget; };   // lighter weekends
  const where = {}, load = {}, movable = [];
  days.forEach(d => load[ymd(d)] = 0);
  tasks.filter(t => !t.done && !t.missing && !inToday.has(t.id)).forEach(t => {
    const k = /^\d{4}-/.test(t.plan) ? t.plan : t.due != null ? ymd(t.due) : null;
    if (!(k in load)) return;
    load[k] += t.mins; where[t.id] = k;
    if (!(/^\d{4}-/.test(t.plan) || t.plan === 'later' || t.test || t.block)) movable.push(t);
  });
  const moves = [];
  for (let pass = 0; pass < 40; pass++) {
    const over = days.map(d => ymd(d)).filter(k => load[k] > cap(new Date(k + 'T12:00').getTime()) + 10)
      .sort((a, b) => load[b] / cap(new Date(b + 'T12:00').getTime()) - load[a] / cap(new Date(a + 'T12:00').getTime()))[0];
    if (!over) break;
    const cands = movable.filter(t => where[t.id] === over).sort((a, b) => b.mins - a.mins);
    let moved = false;
    for (const t of cands) {
      const opts = days.filter(d => d <= t.due && ymd(d) !== over && d < new Date(over + 'T12:00').getTime());
      if (!opts.length) continue;
      const best = opts.reduce((a, d) => load[ymd(d)] / cap(d) < load[ymd(a)] / cap(a) ? d : a, opts[0]);
      if ((load[ymd(best)] + t.mins) / cap(best) >= load[over] / cap(new Date(over + 'T12:00').getTime())) continue;   // only if it actually helps
      load[over] -= t.mins; load[ymd(best)] += t.mins; where[t.id] = ymd(best);
      const prev = moves.find(m => m.id === t.id);
      if (prev) { prev.day = ymd(best); prev.to = best; } else moves.push({ id: t.id, day: ymd(best), prev: t.plan || '', label: t.label, cls: t.cls, from: t.due, to: best, mins: t.mins });
      moved = true; break;
    }
    if (!moved) break;
  }
  return { moves, load };
}
