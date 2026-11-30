// GENERATED from backend/Grades.gs by build.sh. Do not edit.
/**
 * Grade engine. PURE JavaScript: no Google services, so the exact same file also runs in the app
 * (what-if, needed score) and in the local tests. Keep it that way.
 *
 * gradeClass_(cls, work, scores, ctx) -> {
 *   pct, letter, partial, cats:[{name, weight, pct, earned, possible, n}], terms:[{name, pct}],
 *   items:[{...work item, catName, counted}], skills:[{key, name, value, n, latest}], projected
 * }
 */

var PRESETS = {
  'packer-spanish': {
    name: 'World Language department, standards-based',
    skills: ['Listening', 'Writing', 'Speaking', 'Reading'],
    levels: [['Exceeding+', 100], ['Exceeding', 96], ['Meeting', 90], ['Meeting/Approaches', 86], ['Approaches', 80],
      ['Approaches/Developing', 76], ['Developing', 70], ['Insufficient Evidence', 55], ['Not turned in', 0]],
    method: 'skill-average',
  },
  'packer-bio': {
    name: 'Bio department, standards-based',
    skills: ['Collaboration', 'Problem Solving', 'Investigation', 'Data Analysis'],
    levels: [['4', 97], ['3', 90], ['2', 80], ['1', 70]],
    method: 'skill-mode',
  },
  'average': { name: 'Standards-based, average of levels', skills: [], levels: [['4', 100], ['3', 85], ['2', 70], ['1', 55]], method: 'average' },
};
PRESETS['packer-language'] = PRESETS['packer-spanish'];   // every language class uses the same department system

function letterFor_(pct, scale) {
  if (pct == null || isNaN(pct)) return '';
  var p = Math.round(pct * 100) / 100;
  for (var i = 0; i < scale.length; i++) if (Math.round(p) >= scale[i][1]) return scale[i][0];
  return scale[scale.length - 1][0];
}
/** Middle of a letter's band, used as a % estimate for letter-only or rubric grades. */
function letterMid_(letter, scale) {
  for (var i = 0; i < scale.length; i++) if (scale[i][0] === letter) {
    var hi = i === 0 ? 100 : scale[i - 1][1];
    return (scale[i][1] + hi) / 2;
  }
  return null;
}
function gpaPoints_(letter, scale) {
  for (var i = 0; i < scale.length; i++) if (scale[i][0] === letter) return scale[i][2];
  return null;
}

/** Which category an item belongs to, or null if it doesn't count. */
function categorize_(cls, w) {
  var cats = cls.categories || [];
  var hay = ((w.cat || '') + ' ' + (w.title || '')).toLowerCase();
  for (var i = 0; i < cats.length; i++) {
    var m = cats[i].match || {}, any = false, hit = false;
    if (m.classroomCategory) { any = true; if ((w.cat || '').toLowerCase().indexOf(m.classroomCategory.toLowerCase()) >= 0) hit = true; }
    if (m.keywords && m.keywords.length) { any = true; for (var k = 0; k < m.keywords.length; k++) if (hay.indexOf(String(m.keywords[k]).toLowerCase()) >= 0) hit = true; }
    if (m.minPoints) { any = true; if ((w.max || 0) >= m.minPoints) hit = true; }
    if (!any && (w.cat || '').toLowerCase() === cats[i].name.toLowerCase()) hit = true;   // no rules: exact Classroom category
    if (hit) return cats[i].name;
  }
  if (!cats.length) return w.cat || 'All work';
  return null;
}

function inTerm_(t, ms) {
  if (ms == null) return false;
  var s = parseYmdPure_(t.start), e = parseYmdPure_(t.end);
  return (s == null || ms >= s) && (e == null || ms < e + 864e5);
}
function parseYmdPure_(s) { if (!s) return null; var p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); }

/** Combine per-term results by weight, renormalized over terms that have data. */
function combineTerms_(terms, fn) {
  var out = [], tw = 0, tot = 0;
  for (var i = 0; i < terms.length; i++) {
    var pct = fn(terms[i]);
    out.push({ name: terms[i].name, pct: pct });
    if (pct != null) { var w = terms[i].weight == null ? 1 : terms[i].weight; tw += w; tot += w * pct; }
  }
  return { terms: out, pct: tw ? tot / tw : null };
}

function weightedPct_(cls, items) {
  var cats = (cls.categories && cls.categories.length) ? cls.categories : [{ name: 'All work', weight: 1 }];
  var res = cats.map(function (c) { return { name: c.name, weight: c.weight == null ? 1 : c.weight, earned: 0, possible: 0, n: 0 }; });
  items.forEach(function (w) {
    if (!w.counted || w.score == null || !(w.max > 0)) return;
    for (var i = 0; i < res.length; i++) if (res[i].name === w.catName) { res[i].earned += w.score; res[i].possible += w.max; res[i].n++; }
  });
  var tw = 0, tot = 0;
  res.forEach(function (c) { c.pct = c.possible ? c.earned / c.possible * 100 : null; if (c.pct != null) { tw += c.weight; tot += c.weight * c.pct; } });
  if (cls.type === 'points') {
    var e = 0, p = 0; res.forEach(function (c) { e += c.earned; p += c.possible; });
    return { pct: p ? e / p * 100 : null, cats: res };
  }
  return { pct: tw ? tot / tw : null, cats: res };
}

function levelPct_(preset, v) {
  if (typeof v === 'number') {
    for (var i = 0; i < preset.levels.length; i++) if (String(preset.levels[i][0]) === String(v)) return preset.levels[i][1];
    return null;
  }
  var s = String(v || '').trim().toLowerCase();
  for (var j = 0; j < preset.levels.length; j++) if (String(preset.levels[j][0]).toLowerCase() === s) return preset.levels[j][1];
  return null;
}

/** Packer Bio rule: mode of each skill (ties -> most recent), then letter by count of 1s/2s/4s. */
function bioLetter_(modes) {
  var c = function (x) { return modes.filter(function (y) { return y === x; }).length; };
  var ones = c(1), twos = c(2), fours = c(4);
  if (ones === 0) return twos === 0 ? (fours >= 3 ? 'A' : 'A-') : twos === 1 ? 'B+' : twos < 4 ? 'B' : 'B-';
  return ones === 1 ? 'C+' : ones < 4 ? 'C' : 'C-';
}
function modeRecent_(entries) {   // entries: [{v, d}]
  var count = {}, last = {};
  entries.forEach(function (e) { count[e.v] = (count[e.v] || 0) + 1; if (last[e.v] == null || (e.d || 0) >= last[e.v]) last[e.v] = e.d || 0; });
  var best = null;
  Object.keys(count).forEach(function (k) {
    if (best == null || count[k] > count[best] || (count[k] === count[best] && last[k] > last[best])) best = k;
  });
  return best == null ? null : Number(best);
}

function standardsResult_(cls, scores, ctx) {
  var st = cls.standards || {}, preset = PRESETS[st.preset] || PRESETS.average;
  var skills = (st.skills && st.skills.length) ? st.skills : preset.skills;
  var skillOf = function (s) {
    var m = /^(\d+)(?:\.\d+)?$/.exec(String(s.skill));          // "2.1" -> skill #2
    if (m && skills[+m[1] - 1]) return skills[+m[1] - 1];
    return s.skill;
  };
  var rows = scores.map(function (s) { return { a: s.assessment, d: s.date, key: String(s.skill), skill: skillOf(s), v: s.value, pct: levelPct_(preset, s.value) }; });

  if (preset.method === 'skill-mode') {
    var sk = skills.map(function (name) {
      var es = rows.filter(function (r) { return r.skill === name && typeof r.v === 'number'; });
      var latest = es.slice().sort(function (a, b) { return (b.d || 0) - (a.d || 0); })[0];
      return { name: name, value: es.length ? modeRecent_(es.map(function (e) { return { v: e.v, d: e.d }; })) : null, n: es.length, latest: latest ? latest.v : null };
    });
    var modes = sk.filter(function (s) { return s.value != null; }).map(function (s) { return s.value; });
    var letter = modes.length ? bioLetter_(modes) : '';
    return { pct: letter ? letterMid_(letter, ctx.scale) : null, letter: letter, partial: modes.length < skills.length, skills: sk, rows: rows, terms: [] };
  }

  var calc = function (rs) {
    if (preset.method === 'average') {
      var ps = rs.filter(function (r) { return r.pct != null; }).map(function (r) { return r.pct; });
      return ps.length ? ps.reduce(function (a, b) { return a + b; }, 0) / ps.length : null;
    }
    var per = skills.map(function (name) {
      var ps = rs.filter(function (r) { return r.skill === name && r.pct != null; }).map(function (r) { return r.pct; });
      return ps.length ? ps.reduce(function (a, b) { return a + b; }, 0) / ps.length : null;
    }).filter(function (x) { return x != null; });
    return per.length ? per.reduce(function (a, b) { return a + b; }, 0) / per.length : null;
  };
  var terms = cls.terms && cls.terms.length ? cls.terms : (ctx.terms || []);
  var comb = terms.length ? combineTerms_(terms, function (t) { return calc(rows.filter(function (r) { return inTerm_(t, r.d); })); }) : { terms: [], pct: calc(rows) };
  var skillsOut = skills.map(function (name) {
    var es = rows.filter(function (r) { return r.skill === name && r.pct != null; });
    var latest = es.slice().sort(function (a, b) { return (b.d || 0) - (a.d || 0); })[0];
    return { name: name, value: es.length ? es.reduce(function (t, e) { return t + e.pct; }, 0) / es.length : null, n: es.length, latest: latest ? latest.v : null };
  });
  return { pct: comb.pct, letter: letterFor_(comb.pct, ctx.scale), partial: false, skills: skillsOut, rows: rows, terms: comb.terms };
}

/**
 * Main entry. ctx: { scale, terms, now }
 */
function gradeClass_(cls, work, scores, ctx) {
  var items = (work || []).map(function (w) {
    var c = cls.type === 'standards' || cls.type === 'letter' ? null : categorize_(cls, w);
    var o = {}; for (var k in w) o[k] = w[k];
    o.catName = c; o.counted = !!c && !w.excused;
    return o;
  });
  var out = { items: items, cats: [], terms: [], skills: [], pct: null, letter: '', partial: false, projected: null };

  if (cls.type === 'letter') {
    // Letter classes: your letter, unless you've typed in grades for returned work; then those points.
    var got = items.filter(function (w) { return w.score != null && w.max > 0 && !w.excused; });
    if (got.length) {
      var e = 0, p = 0; got.forEach(function (w) { e += w.score; p += w.max; });
      out.pct = Math.round(e / p * 10000) / 100; out.letter = letterFor_(out.pct, ctx.scale); out.fromWork = true;
    } else out.letter = cls.manualLetter || '';
    return out;
  }
  if (cls.type === 'standards') {
    var r = standardsResult_(cls, scores || [], ctx);
    out.pct = r.pct; out.letter = r.letter; out.partial = r.partial; out.skills = r.skills; out.rows = r.rows; out.terms = r.terms;
    return out;
  }
  var terms = cls.terms && cls.terms.length ? cls.terms : (ctx.terms || []);
  var dateOf = function (w) { return w.due != null ? w.due : w.created; };
  if (terms.length) {
    var comb = combineTerms_(terms, function (t) { return weightedPct_(cls, items.filter(function (w) { return inTerm_(t, dateOf(w)); })).pct; });
    out.terms = comb.terms; out.pct = comb.pct;
    var cur = terms.filter(function (t) { return inTerm_(t, ctx.now || Date.now()); })[0];
    out.cats = weightedPct_(cls, cur ? items.filter(function (w) { return inTerm_(cur, dateOf(w)); }) : items).cats;
  } else {
    var all = weightedPct_(cls, items); out.pct = all.pct; out.cats = all.cats;
  }
  out.letter = letterFor_(out.pct, ctx.scale);
  out.projected = projectPct_(cls, items, ctx);
  return out;
}

/**
 * Projection: assume you keep scoring your recent average (last 5 graded) in each category
 * on work that's posted but not graded yet.
 */
function projectPct_(cls, items, ctx) {
  var pending = items.filter(function (w) { return w.counted && w.score == null && w.max > 0 && w.status !== 'excused'; });
  if (!pending.length) return null;
  var byCat = {};
  items.filter(function (w) { return w.counted && w.score != null && w.max > 0; })
    .sort(function (a, b) { return (b.due || b.created) - (a.due || a.created); })
    .forEach(function (w) { (byCat[w.catName] = byCat[w.catName] || []).push(w); });
  var future = items.map(function (w) {
    if (pending.indexOf(w) < 0) return w;
    var recent = (byCat[w.catName] || []).slice(0, 5);
    if (!recent.length) return w;
    var r = recent.reduce(function (t, x) { return t + x.score / x.max; }, 0) / recent.length;
    var o = {}; for (var k in w) o[k] = w[k]; o.score = r * w.max; return o;
  });
  return weightedPct_(cls, future).pct;
}

/** What-if: grade if item `id` gets `score` (and any other hypothetical items in extra[]). */
function whatIf_(cls, work, ctx, edits, extra) {
  var w2 = (work || []).map(function (w) {
    var o = {}; for (var k in w) o[k] = w[k];
    if (edits && edits[w.id] != null) o.score = edits[w.id];
    return o;
  }).concat(extra || []);
  var c2 = {}; for (var k in cls) c2[k] = cls[k];
  return gradeClass_(c2, w2, [], ctx);
}

/** Lowest score on item `id` that keeps the class at or above `targetPct`. null = can't reach, 0 = already safe. */
function neededScore_(cls, work, ctx, id, targetPct) {
  var item = (work || []).filter(function (w) { return w.id === id; })[0]; if (!item || !(item.max > 0)) return null;
  var at = function (s) { var e = {}; e[id] = s; return whatIf_(cls, work, ctx, e).pct; };
  if (at(item.max) == null || at(item.max) < targetPct - 1e-9) return null;
  if (at(0) >= targetPct) return 0;
  var lo = 0, hi = item.max;
  for (var i = 0; i < 30; i++) { var mid = (lo + hi) / 2; if (at(mid) >= targetPct) hi = mid; else lo = mid; }
  return Math.ceil(hi * 10) / 10;
}

/** GPA across classes with letters. prior = {gpa, credits} */
function gpa_(letters, scale, prior) {
  var pts = letters.map(function (l) { return gpaPoints_(l, scale); }).filter(function (x) { return x != null; });
  var cur = pts.length ? pts.reduce(function (a, b) { return a + b; }, 0) / pts.length : null;
  var overall = cur;
  if (cur != null && prior && prior.gpa && prior.credits) overall = (prior.gpa * prior.credits + cur * pts.length) / (prior.credits + pts.length);
  return { current: cur, overall: overall };
}

if (typeof module !== 'undefined') module.exports = { gradeClass_: gradeClass_, whatIf_: whatIf_, neededScore_: neededScore_, gpa_: gpa_, letterFor_: letterFor_, bioLetter_: bioLetter_, PRESETS: PRESETS };

export { gradeClass_, whatIf_, neededScore_, gpa_, letterFor_, letterMid_, PRESETS };
