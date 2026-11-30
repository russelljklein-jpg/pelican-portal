// Suggested work times: for bigger assignments due soon, find open time after classes on a given day.
// Pure. Returns [{ id, start, mins }]. Nothing is planned until you tap Add.
const DAY = 864e5;
export function suggestTimes(tasks, busy, dayStart, now, opts = {}) {
  const from = Math.max(dayStart + (opts.from ?? 15.5) * 36e5, Math.ceil(now / 9e5) * 9e5), to = dayStart + (opts.to ?? 22) * 36e5;
  const taken = busy.map(b => [b.s, b.e]).sort((a, b) => a[0] - b[0]);
  const cands = tasks.filter(t => !t.done && !t.block && t.due != null && t.due >= dayStart && t.due <= dayStart + 7 * DAY
      && (t.mins >= 40 || t.test || t.studyFor) && !(opts.skip || []).includes(t.id))
    .sort((a, b) => a.due - b.due || (b.score || 0) - (a.score || 0));
  const out = [];
  for (const t of cands) {
    if (out.length >= (opts.max ?? 3)) break;
    const len = Math.min(60, Math.max(30, Math.round(t.mins / 15) * 15));
    let s = from;
    for (const [a, b] of taken.concat(out.map(o => [o.start, o.start + o.mins * 6e4 + 6e5])).sort((x, y) => x[0] - y[0])) {
      if (s + len * 6e4 <= a) break;
      if (b > s) s = Math.ceil(b / 9e5) * 9e5;
    }
    if (s + len * 6e4 <= to) out.push({ id: t.id, start: s, mins: len });
  }
  return out;
}
