/**
 * Google Classroom access. Everything is normalized into plain objects with ms timestamps
 * so the rest of the backend (and the tests) never touch the API shapes.
 */

function listCourses_() {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.list({ studentId: 'me', courseStates: ['ACTIVE'], pageToken: tok, pageSize: 100 });
    (r.courses || []).forEach(c => out.push({ id: c.id, name: c.name, section: c.section || '', link: c.alternateLink || '' }));
    tok = r.nextPageToken;
  } while (tok);
  return out;
}

/** Due date/time from Classroom (stored in UTC) -> { due: local midnight ms, at: exact ms|null, time: '3:30 PM'|'' } */
function classroomDue_(w) {
  if (!w.dueDate) return { due: null, at: null, time: '' };
  const t = w.dueTime || {};
  if (t.hours != null || t.minutes != null) {
    const at = Date.UTC(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day, t.hours || 0, t.minutes || 0);
    return { due: day0_(parseYmd_(fmt_(at, 'yyyy-MM-dd'))), at, time: fmt_(at, 'h:mm a') };
  }
  return { due: new Date(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day).getTime(), at: null, time: '' };
}

/**
 * All coursework for a course with this student's submission state.
 * status: 'graded' | 'returned' | 'turned_in' | 'missing' | 'open'
 */
function courseWork_(courseId, fresh) {
  const key = 'cw_' + courseId;
  if (!fresh) { const hit = cacheGet_(key); if (hit) return hit; }
  const work = []; let tok;
  do {
    const r = Classroom.Courses.CourseWork.list(courseId, { pageToken: tok, pageSize: 100 });
    (r.courseWork || []).forEach(w => {
      const d = classroomDue_(w);
      work.push({ id: w.id, title: (w.title || '').trim(), text: w.description || '', created: new Date(w.creationTime).getTime(),
        due: d.due, at: d.at, time: d.time, max: w.maxPoints || 0,
        cat: (w.gradeCategory && w.gradeCategory.name) || '', topic: w.topicId || '', link: w.alternateLink || '', type: w.workType || '' });
    });
    tok = r.nextPageToken;
  } while (tok);
  const subs = {}; tok = null;
  do {
    const r = Classroom.Courses.CourseWork.StudentSubmissions.list(courseId, '-', { userId: 'me', pageToken: tok, pageSize: 100 });
    (r.studentSubmissions || []).forEach(x => subs[x.courseWorkId] = { g: x.assignedGrade != null ? x.assignedGrade : null, st: x.state || '', late: !!x.late });
    tok = r.nextPageToken;
  } while (tok);
  const today = day0_();
  work.forEach(w => {
    const s = subs[w.id] || {};
    w.score = s.g == null ? null : s.g;
    w.late = !!s.late;
    w.status = w.score != null ? 'graded' : s.st === 'RETURNED' ? 'returned' : s.st === 'TURNED_IN' ? 'turned_in'
      : (w.due != null && w.due < today) ? 'missing' : 'open';
  });
  cachePut_(key, work, 1800);
  return work;
}

/** Grade categories + weights if the teacher set them up in Classroom. */
function courseCategories_(courseId) {
  try {
    const c = Classroom.Courses.get(courseId);
    const gs = c.gradebookSettings || {};
    return (gs.gradeCategories || []).map(g => ({ name: g.name, weight: g.weight != null ? g.weight / 1e6 : null }));
  } catch (e) { return []; }
}

function courseMaterials_(courseId) {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.CourseWorkMaterials.list(courseId, { pageToken: tok, pageSize: 100 });
    (r.courseWorkMaterial || []).forEach(m => out.push(m)); tok = r.nextPageToken;
  } while (tok);
  return out;
}

function courseAnnouncements_(courseId, sinceMs) {
  const out = []; let tok;
  do {
    const r = Classroom.Courses.Announcements.list(courseId, { pageToken: tok, pageSize: 50 });
    (r.announcements || []).forEach(a => out.push({ id: a.id, text: a.text || '', created: new Date(a.creationTime).getTime(), link: a.alternateLink || '' }));
    tok = r.nextPageToken;
    if (out.length && sinceMs && out[out.length - 1].created < sinceMs) break;
  } while (tok);
  return out;
}
