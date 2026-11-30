/**
 * Syllabus reader. Finds the newest "syllabus" Google Doc posted in a class and turns its
 * homework lines into tasks. Understands two layouts seen at Packer:
 *   - Table: Date | Classwork | Homework rows (English style)
 *   - Headings: "11/17: Title" then "Homework" + a numbered list (History style)
 * Lines like "11/20 Memo due" become deadlines.
 */

function findSyllabus_(courseId) {
  let best = null;
  courseMaterials_(courseId).forEach(m => (m.materials || []).forEach(x => {
    const f = x.driveFile && x.driveFile.driveFile;
    if (!f || !/syllab/i.test((m.title || '') + ' ' + (f.title || ''))) return;
    const u = /unit\s*(\d+)/i.exec(m.title || '');
    const rank = (u ? +u[1] * 1e13 : 0) + new Date(m.creationTime).getTime();
    if (!best || rank > best.rank) best = { rank, id: f.id, title: m.title || f.title };
  }));
  return best;
}

/** Year-less "m/d" -> the date nearest to today (handles Dec/Jan wrap). */
function nearDate_(m, d, now) {
  const today = new Date(now || Date.now());
  let dt = new Date(today.getFullYear(), m - 1, d);
  if (dt - today > 200 * DAY) dt = new Date(today.getFullYear() - 1, m - 1, d);
  if (today - dt > 200 * DAY) dt = new Date(today.getFullYear() + 1, m - 1, d);
  return dt.getTime();
}

/** Read a Doc into a simple outline the pure parser understands. */
function docOutline_(docId) {
  const body = DocumentApp.openById(docId).getBody(), T = DocumentApp.ElementType, out = [];
  const clean = el => el.asText().getText().replace(/\s+/g, ' ').trim();
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i), t = el.getType();
    if (t === T.TABLE) {
      const tb = el.asTable();
      for (let r = 0; r < tb.getNumRows(); r++) {
        const row = tb.getRow(r); if (row.getNumCells() < 3) continue;
        const cell = row.getCell(row.getNumCells() - 1), lines = [];
        for (let k = 0; k < cell.getNumChildren(); k++) {
          const c = cell.getChild(k), ct = c.getType();
          if (ct === T.PARAGRAPH) lines.push({ text: clean(c), list: false, level: 0 });
          if (ct === T.LIST_ITEM) lines.push({ text: clean(c), list: true, level: c.asListItem().getNestingLevel() });
        }
        out.push({ kind: 'row', date: row.getCell(0).getText(), title: row.getCell(1).getText().split('\n')[0].trim(), lines });
      }
    } else if (t === T.PARAGRAPH || t === T.LIST_ITEM) {
      const li = t === T.LIST_ITEM ? el.asListItem() : null;
      out.push({ kind: 'line', text: clean(el), list: !!li, level: li ? li.getNestingLevel() : 0, bullet: li ? /BULLET/.test(String(li.getGlyphType() || '')) : false });
    }
  }
  return out;
}

/** PURE: outline -> tasks. */
function parseSyllabusOutline_(outline, cls, now) {
  const sessions = [], deadlines = [];
  const hwLines = lines => {
    const top = lines.filter(l => l.list && l.level === 0);
    return (top.length ? top : lines.filter(l => !l.list)).map(l => l.text)
      .filter(t => t && !/^(tbd\.?|challenging content)$/i.test(t) && !/\bno hw\b/i.test(t));
  };
  let cur = null, mode = '';
  outline.forEach(el => {
    if (el.kind === 'row') {
      const m = /(\d{1,2})\/(\d{1,2})/.exec(el.date); if (!m) return;
      sessions.push({ date: nearDate_(+m[1], +m[2], now), title: el.title, hw: hwLines(el.lines) });
      return;
    }
    const txt = el.text; if (!txt) return;
    let m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\s+(.*\bdue\b.*)$/i.exec(txt))) { deadlines.push({ due: nearDate_(+m[1], +m[2], now), text: m[3] }); return; }
    if ((m = /^(\d{1,2})\/(\d{1,2})\s*:\s*(.*)$/.exec(txt))) { cur = { date: nearDate_(+m[1], +m[2], now), title: m[3], hw: [] }; sessions.push(cur); mode = ''; return; }
    if (/^-{3,}/.test(txt)) { mode = ''; return; }
    if (/^homework/i.test(txt)) { mode = 'hw'; return; }
    if (/^in class/i.test(txt)) { mode = 'class'; return; }
    if (mode === 'hw' && cur && el.list && el.level === 0 && !(el.bullet && cur.hw.length) && !/^tbd\.?$/i.test(txt)) cur.hw.push(txt);
  });

  const out = [], seen = {};
  const short = s => s.length > 90 ? s.slice(0, 87).replace(/\s+\S*$/, '') + '…' : s;
  const add = it => { const k = it.label + '|' + it.due; if (seen[k]) return; seen[k] = 1; out.push(it); };
  sessions.sort((a, b) => a.date - b.date);
  sessions.forEach((s, i) => {
    if (/\bvisit\b|field trip|walking tour/i.test(s.title))
      add({ key: 'ev|' + s.date + '|' + s.title, due: s.date, cls, label: short(s.title.replace(/\s*\/.*$/, '')), kind: 'event', effort: 'Low', notes: 'Class event (from syllabus)' });
    const next = sessions.slice(i + 1).find(n => n.date > s.date);
    (s.hw || []).forEach(h => {
      const d = /due[^0-9]{0,15}(\d{1,2})\/(\d{1,2})/i.exec(h);
      const due = d ? nearDate_(+d[1], +d[2], now) : next && next.date;
      if (!due) return;
      const big = /\bmemo\b|\bpaper\b|essay|project|present|lightning talk|write|journal/i.test(h);
      add({ key: cls + '|' + s.date + '|' + h, due, cls, label: short(h), kind: big ? 'graded' : 'homework', effort: big ? 'Medium' : 'Low',
        notes: 'From syllabus (assigned ' + new Date(s.date).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) + ')' });
    });
  });
  deadlines.forEach(d => add({ key: cls + '|dl|' + d.due + '|' + d.text, due: d.due, cls, label: short(d.text), kind: 'deadline', effort: 'High', notes: 'Deadline (from syllabus)' }));
  return { items: out, sessions: sessions.map(s => ({ date: s.date, title: s.title })) };
}

/** Tasks from a class's syllabus, cached 6h per doc. */
function syllabusFor_(cls, courseId, fresh) {
  if (!cls.syllabus) return { items: [], sessions: [], doc: null };
  const doc = cls.syllabus === 'auto' ? findSyllabus_(courseId) : { id: cls.syllabus, title: 'Syllabus' };
  if (!doc) return { items: [], sessions: [], doc: null };
  const key = 'syl_' + doc.id;
  let parsed = fresh ? null : cacheGet_(key);
  if (!parsed) { parsed = parseSyllabusOutline_(docOutline_(doc.id), cls.id, Date.now()); cachePut_(key, parsed, 6 * 3600); }
  const link = 'https://docs.google.com/document/d/' + doc.id + '/edit';
  parsed.items.forEach(x => { x.id = 'syl_' + hash_(x.key); x.link = link; x.source = 'syllabus'; });
  return { items: parsed.items, sessions: parsed.sessions, doc: { id: doc.id, title: doc.title, link } };
}
