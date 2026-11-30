// Quick add: turns "bio lab thurs 3pm 30m #lab" into a task. Pure; tested in test/quickadd.test.js.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const pad = n => String(n).padStart(2, '0');
const ymdOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseQuickAdd(text, classes, now = Date.now()) {
  let s = ' ' + String(text || '') + ' ';
  const out = { label: '', cls: '', date: '', time: '', mins: null, folder: '', found: [] };
  const take = (re, fn) => { const m = re.exec(s); if (!m) return; if (fn(m) !== false) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); };
  const base = new Date(now); base.setHours(0, 0, 0, 0);
  const at = n => { const d = new Date(base); d.setDate(d.getDate() + n); return ymdOf(d); };

  take(/\s#([\w-]+)/i, m => { out.folder = m[1].replace(/-/g, ' '); out.found.push('folder'); });
  take(/\s(\d+(?:\.\d+)?)\s?(h|hr|hrs|hours?|m|min|mins|minutes?)(?=\s)/i, m => { out.mins = Math.round(/^h/i.test(m[2]) ? +m[1] * 60 : +m[1]); out.found.push('mins'); });
  take(/\s(?:at\s)?(\d{1,2})(?::(\d{2}))?\s?(am|pm|a|p)(?=\s)/i, m => {
    let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; if (+m[1] > 12) return false;
    out.time = `${pad(h)}:${m[2] || '00'}`; out.found.push('time');
  });
  if (!out.time) take(/\sat\s(\d{1,2}):(\d{2})(?=\s)/i, m => { out.time = `${pad(+m[1])}:${m[2]}`; out.found.push('time'); });
  take(/\s(today|tonight|tod)(?=\s)/i, m => { out.date = at(0); if (/tonight/i.test(m[1]) && !out.time) out.time = '20:00'; out.found.push('date'); });
  if (!out.date) take(/\s(tomorrow|tmrw|tmr|tomo)(?=\s)/i, () => { out.date = at(1); out.found.push('date'); });
  if (!out.date) take(/\s(?:due\s)?(\d{1,2})\/(\d{1,2})(?=\s)/i, m => {
    let d = new Date(base.getFullYear(), +m[1] - 1, +m[2]); if (d < base - 60 * 864e5) d = new Date(base.getFullYear() + 1, +m[1] - 1, +m[2]);
    out.date = ymdOf(d); out.found.push('date');
  });
  if (!out.date) take(/\s(next\s)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\.?(?=\s)/i, m => {
    const want = DAYS.indexOf(m[2].slice(0, 3).toLowerCase()); let n = (want - base.getDay() + 7) % 7 || 7; if (m[1]) n += n < 7 ? 7 : 0;
    out.date = at(n); out.found.push('date');
  });

  const words = s.trim().split(/\s+/);
  for (const c of classes || []) {
    const keys = [c.short, c.name, ...(c.aliases || [])].filter(Boolean).map(k => k.toLowerCase());
    const i = words.findIndex(w => keys.some(k => k === w.toLowerCase() || (w.length >= 3 && k.split(/\s+/)[0].startsWith(w.toLowerCase()))));
    if (i >= 0) { out.cls = c.id; words.splice(i, 1); out.found.push('class'); break; }
  }
  out.label = words.join(' ').replace(/^(due|for)\s+/i, '').trim();
  if (!out.label) out.label = String(text || '').trim();
  out.label = out.label.charAt(0).toUpperCase() + out.label.slice(1);
  return out;
}
