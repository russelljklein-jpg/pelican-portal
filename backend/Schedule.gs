/**
 * Schedule from the student's Google Calendar (Packer puts class blocks there).
 * Each class can list title fragments (calendarMatch) that identify its blocks, e.g. ["Precalc", "D Band"].
 */

function scheduleCalendars_() {
  const ids = settings_().scheduleCalendars || [];
  const cals = ids.length ? ids.map(id => CalendarApp.getCalendarById(id)).filter(Boolean) : [CalendarApp.getDefaultCalendar()];
  return cals;
}

/** PURE: which class does an event title belong to? */
function matchClass_(title, classes) {
  const t = String(title || '').toLowerCase();
  for (let i = 0; i < classes.length; i++) {
    const ms = classes[i].calendarMatch || [];
    for (let k = 0; k < ms.length; k++) if (ms[k] && t.indexOf(String(ms[k]).toLowerCase()) >= 0) return classes[i].id;
  }
  return null;
}

/** Calendar blocks between two times, tagged with class ids. Cached 30 min. */
function blocks_(startMs, endMs, fresh) {
  const key = 'blk_' + ymd_(startMs) + '_' + ymd_(endMs);
  if (!fresh) { const hit = cacheGet_(key); if (hit) return hit; }
  const classes = settings_().classes.filter(c => c.include !== false);
  const own = prop_('REMINDER_CAL', '');
  const out = [];
  scheduleCalendars_().forEach(cal => {
    if (cal.getId() === own) return;
    cal.getEvents(new Date(startMs), new Date(endMs)).forEach(e => {
      if (e.getMyStatus && e.getMyStatus() === CalendarApp.GuestStatus.NO) return;
      out.push({ title: e.getTitle(), start: e.getStartTime().getTime(), end: e.getEndTime().getTime(), allDay: e.isAllDayEvent(),
        location: e.getLocation() || '', cls: matchClass_(e.getTitle(), classes) });
    });
  });
  out.sort(by_(b => b.start));
  cachePut_(key, out, 1800);
  return out;
}

/**
 * PURE: free periods during the school day.
 * blocks: today's timed blocks; school: {start:'08:15', end:'15:30'}; returns [{start, end, mins}]
 */
function freePeriods_(blocks, school, dayStartMs, nowMs) {
  const at = hhmm => { const p = hhmm.split(':').map(Number); return dayStartMs + (p[0] * 60 + p[1]) * 60000; };
  const s = at(school.start), e = at(school.end);
  const busy = blocks.filter(b => !b.allDay && b.end > s && b.start < e).map(b => [Math.max(b.start, s), Math.min(b.end, e)]).sort((a, b) => a[0] - b[0]);
  if (!busy.length) return [];                       // no schedule today (weekend, break): don't invent free periods
  const out = []; let cur = s;
  busy.forEach(b => { if (b[0] - cur >= 20 * 60000) out.push([cur, b[0]]); cur = Math.max(cur, b[1]); });
  if (e - cur >= 20 * 60000) out.push([cur, e]);
  return out.filter(g => g[1] > (nowMs || 0)).map(g => ({ start: g[0], end: g[1], mins: Math.round((g[1] - g[0]) / 60000) }));
}

/** PURE: { 'yyyy-mm-dd': [classId,...] } meeting days. */
function classDays_(blocks, ymdFn) {
  const out = {};
  blocks.forEach(b => { if (!b.cls) return; const k = ymdFn(b.start); (out[k] = out[k] || []); if (out[k].indexOf(b.cls) < 0) out[k].push(b.cls); });
  return out;
}

/** Setup helper: calendars + the distinct event titles over the next 2 weeks, with suggested class matches. */
function scheduleScan_() {
  const cals = CalendarApp.getAllCalendars().map(c => ({ id: c.getId(), name: c.getName(), primary: c.getId() === CalendarApp.getDefaultCalendar().getId() }));
  const titles = {};
  const now = Date.now();
  scheduleCalendars_().forEach(cal => cal.getEvents(new Date(now), new Date(now + 14 * DAY)).forEach(e => {
    if (e.isAllDayEvent()) return;
    const t = e.getTitle(); titles[t] = (titles[t] || 0) + 1;
  }));
  return { calendars: cals, titles: Object.keys(titles).map(t => ({ title: t, count: titles[t] })).sort(by_(x => -x.count)) };
}
