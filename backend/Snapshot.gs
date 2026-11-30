/**
 * Snapshot: everything the app needs in one object. Built by sync (hourly) and on demand.
 * The app caches it for offline use, so it must be self-contained.
 */

function scoresByClass_() {
  const o = {};
  rows_('Scores').forEach(r => {
    if (!r[0]) return;
    (o[r[1]] = o[r[1]] || []).push({ id: r[0], cls: r[1], assessment: r[2], date: r[3] instanceof Date ? r[3].getTime() : null,
      skill: String(r[4]), value: typeof r[5] === 'number' ? r[5] : String(r[5]), ref: r[6] });
  });
  return o;
}

function buildSnapshot_(fresh) {
  const S = settings_(), now = Date.now(), today = day0_(now);
  const classes = S.classes.filter(c => c.include !== false);
  const ctx = { scale: S.scale, terms: S.terms, now };
  const scores = scoresByClass_();
  const graded = {}, syllabus = {}, sessions = {}, docs = {}, errors = [];

  classes.forEach(c => {
    let work = [];
    if (c.courseId) { try { work = courseWork_(c.courseId, fresh); } catch (e) { errors.push(c.short + ': ' + e.message); } }
    const mine = S.itemScores || {};           // grades you typed in for work Classroom shows no score for
    work = work.map(w => w.score == null && mine[w.id] ? Object.assign({}, w, { score: +mine[w.id].score, max: +mine[w.id].max || w.max || 100, manual: true }) : w);
    graded[c.id] = gradeClass_(c, work, scores[c.id] || [], ctx);
    if (c.courseId && c.syllabus) {
      try { const sy = syllabusFor_(c, c.courseId, fresh); syllabus[c.id] = sy.items; sessions[c.id] = sy.sessions; docs[c.id] = sy.doc; }
      catch (e) { errors.push(c.short + ' syllabus: ' + e.message); }
    }
  });

  let blocks = [];
  try { blocks = blocks_(today - 7 * DAY, today + 35 * DAY, fresh); } catch (e) { errors.push('Calendar: ' + e.message); }
  const days = classDays_(blocks, ymd_);
  const names = {}; classes.forEach(c => names[c.id] = c.short);

  const tasks = buildTasks_({ classes, graded, syllabus, state: taskState_(), effortMins: S.effortMins, calibration: S.calibration, now });
  const tests = S.features.radar ? findTests_({ tasks, sessions, blocks }, now, 28, S.tests) : [];
  const ranked = rankTasks_(tasks, { now, classDays: days, ymd: ymd_, names, tests });
  const tonight = planTonight_(ranked, S.nightBudget);
  const free = S.features.freePeriods ? fitFree_(freePeriods_(blocks.filter(b => b.start >= today && b.start < today + DAY), S.school, today, now), ranked) : [];

  const letters = classes.map(c => graded[c.id].letter).filter(Boolean);
  const gpa = gpa_(letters, S.scale, S.priorGpa);

  return {
    v: PP_VERSION, at: now, errors,
    profile: S.profile, target: S.target || 'A', scale: S.scale, terms: S.terms, features: S.features, effortMins: S.effortMins, nightBudget: S.nightBudget,
    gpa,
    classes: classes.map(c => {
      const g = graded[c.id];
      return {
        id: c.id, name: c.name, short: c.short, color: c.color, type: c.type, link: c.link || '', target: c.target || '', syllabus: docs[c.id] || null,
        config: { categories: c.categories || [], terms: c.terms || [], standards: c.standards || null },
        pct: g.pct, letter: g.letter, partial: g.partial, projected: g.projected, cats: g.cats, terms: g.terms, skills: g.skills,
        rows: g.rows || [],
        items: g.items.map(w => ({ id: w.id, title: w.title, cat: w.catName, ccat: w.cat || '', counted: w.counted, due: w.due, at: w.at, created: w.created,
          score: w.score, max: w.max, manual: !!w.manual, status: w.status, late: w.late, link: w.link })),
      };
    }),
    tasks: ranked.concat(tasks.filter(t => t.done)).map(t => {
      const o = Object.assign({}, t); delete o.text; return o;
    }),
    today: Object.assign(todayList_(ranked, tasks, tonight.plan.map(t => t.id), ymd_(now), today), { budget: S.nightBudget }),
    free,
    tests: tests.map(t => Object.assign(t, { plan: t.offer ? studyPlan_(t, now) : [] })),
    cycle: cycleDays_(blocks, ymd_), calibration: S.calibration || {},
    blocks: blocks.filter(b => !b.allDay || b.cls).map(b => ({ t: b.title, s: b.start, e: b.end, c: b.cls, a: b.allDay, l: b.location })),
    feed: S.features.feed ? recentFeed_(14) : [],
    history: rows_('History').filter(r => r[0] instanceof Date).map(r => { let g = {}; try { g = JSON.parse(r[1]); } catch (e) {} return { t: r[0].getTime(), g, gpa: r[2] === '' ? null : +r[2] }; }),
  };
}

/** Cached snapshot (fast path for app opens). */
function snapshot_(fresh) {
  if (!fresh) { const hit = cacheGet_('snap'); if (hit) return hit; }
  const s = buildSnapshot_(fresh);
  cachePut_('snap', s, 6 * 3600);
  return s;
}
function invalidate_() { cacheDrop_('snap'); }
