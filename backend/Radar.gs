/**
 * Test radar: finds upcoming tests/quizzes from Classroom, syllabi and your calendar,
 * and (only if you say yes) adds a short study plan before each one.
 */

/**
 * PURE: tests in the next `horizon` days.
 * sources: { tasks, sessions: {clsId: [{date,title}]}, blocks: [{title,start,cls}] }
 * stateTests: { testId: 'accepted' | 'dismissed' }
 */
function findTests_(sources, now, horizon, stateTests) {
  const today = day0Pure_(now), end = today + (horizon || 21) * 864e5, out = [];
  const add = t => {
    if (t.day < today || t.day > end) return;
    const dup = out.filter(o => o.cls === t.cls && o.day === t.day)[0];
    if (dup) { if (!dup.link && t.link) dup.link = t.link; if (t.source === 'classroom') { dup.title = t.title; dup.source = t.source; } return; }
    out.push(t);
  };
  (sources.tasks || []).forEach(t => { if (t.test && t.due != null && !t.studyFor) add({ cls: t.cls, title: t.label, day: t.due, at: t.at, source: t.source, link: t.link, taskId: t.id }); });
  Object.keys(sources.sessions || {}).forEach(c => (sources.sessions[c] || []).forEach(s => {
    if (isTest_(s.title)) add({ cls: c, title: s.title, day: day0Pure_(s.date), at: null, source: 'syllabus', link: '' });
  }));
  (sources.blocks || []).forEach(b => { if (b.cls && isTest_(b.title)) add({ cls: b.cls, title: b.title, day: day0Pure_(b.start), at: b.start, source: 'calendar', link: '' }); });
  return out.map(t => {
    t.id = 'test_' + t.cls + '_' + t.day;
    t.days = Math.round((t.day - today) / 864e5);
    t.study = (stateTests || {})[t.id] || '';
    t.offer = !t.study && t.days >= 1 && t.days <= 3;
    return t;
  }).sort((a, b) => a.day - b.day);
}

/** PURE: the study tasks we'd suggest for a test (shown to the user before anything is added). */
function studyPlan_(test, now) {
  const today = day0Pure_(now), n = Math.max(1, Math.min(3, test.days));
  const steps = n === 1 ? [['Review notes + practice for ' + test.title, 'High']]
    : n === 2 ? [['Review notes for ' + test.title, 'Medium'], ['Practice problems + final review for ' + test.title, 'Medium']]
      : [['Gather notes, list what\'s on ' + test.title, 'Low'], ['Practice problems for ' + test.title, 'Medium'], ['Final review for ' + test.title, 'Medium']];
  return steps.map((s, i) => ({ label: s[0], effort: s[1], due: test.day - (steps.length - i) * 864e5 })).filter(s => s.due >= today);
}
