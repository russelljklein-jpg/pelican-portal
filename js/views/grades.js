// Grades: "Where do I stand?"  List of classes -> a full gradebook per class with what-if.
import { store } from '../store.js';
// Grade math needs Classroom's own category names (the list shows friendly names in .cat).
const raw = items => items.map(w => Object.assign({}, w, { cat: w.ccat != null ? w.ccat : w.cat }));
import { call, ask } from '../api.js';
import { gradesToEnter, dismissToEnter } from '../lib/toenter.js';
import { icon } from '../icons.js';
import { esc, monthDay, on, DAY, plural, ymd } from '../util.js';
import { whatIf_, neededScore_, gradeClass_, PRESETS } from '../lib/grades.js';
import { toast } from '../toast.js';

const pct = (x, d = 1) => x == null ? '–' : x.toFixed(d) + '%';
const ctx = () => ({ scale: store.snap.scale, terms: store.snap.terms || [], now: store.now() });
const cutoffs = () => store.snap.scale;
function trend(c) {
  const h = store.snap.history; if (!h.length || c.pct == null) return '';
  const old = h.find(x => x.t >= store.now() - 8 * DAY) || h[0], p = old.g[c.id] && old.g[c.id][0];
  if (p == null) return '';
  const d = c.pct - p; if (Math.abs(d) < 0.1) return '<span class="trend flat">no change this week</span>';
  return `<span class="trend ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} this week</span>`;
}
const typeNote = c => c.type === 'letter' && (c.items || []).some(w => w.score != null) ? 'From grades you added' : c.type === 'standards' ? ((PRESETS[(c.config?.standards || {}).preset] || {}).name || 'Standards-based') : c.type === 'letter' ? 'Letter from teacher' : c.type === 'points' ? 'Total points' : 'Weighted categories';

export function renderGrades(el) {
  const s = store.snap; if (!s) return;
  const open = store.prefs.hints.openClass;
  el.innerHTML = `
    <header class="hero"><div class="page-head"><h1>Grades</h1><div class="sub">${s.classes.length} classes</div></div></header>
    <div class="section first">
      <div class="gpa-row">
        <div class="gpa"><b>${s.gpa.current != null ? s.gpa.current.toFixed(2) : '–'}</b><span>This year GPA</span></div>
        ${s.gpa.overall != null && s.gpa.overall !== s.gpa.current ? `<div class="gpa"><b>${s.gpa.overall.toFixed(2)}</b><span>High school GPA</span></div>` : ''}
      </div>
      ${toEnterCard(s)}
      <div class="class-list">${s.classes.map(c => {
        const k = store.cls(c.id);
        return `<button class="class-row" data-class="${esc(c.id)}" style="--c:${esc(k.color)}">
          <span class="cr-main"><span class="cr-name">${esc(k.name)}${k.sem ? `<i class="sem">${k.sem}</i>` : ''}</span><span class="cr-sub">${c.pct != null || c.letter ? (c.pct != null ? pct(c.pct) + ', ' : '') + 'target ' + esc(store.target(c.id)) : esc(blankWhy(c, k))}</span>${trend(c)}</span>
          <span class="cr-letter">${esc(c.letter || '–')}</span>${icon('chevron', 'chev-r')}
        </button>`;
      }).join('')}</div>
    </div>`;
  if (open && !document.querySelector('.page')) openClass(open, true);
}

export function bindGrades(el) {
  on(el, 'click', '[data-class]', (e, b) => openClass(b.dataset.class));
  on(el, 'click', '[data-enter]', (e, b) => {
    const t = b.dataset.title; openClass(b.dataset.enter);
    setTimeout(() => { const i = document.querySelector('.page .add-score [name=a]'); if (i && t) { i.value = t; i.closest('form').scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 250);
  });
  on(el, 'click', '[data-noscore]', (e, b) => { e.preventDefault(); dismissToEnter(b.dataset.noscore); renderGrades(el); toast('Hidden. It won\'t ask about that one again.'); });
  el.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('enter-card')) store.savePrefsQuiet({ hints: Object.assign({}, store.prefs.hints, { enterOpen: e.target.open }) }); }, true);
}

/** Grades the app can't read from Classroom. Folded up by default; open it to see every one. */
function toEnterCard(s) {
  const list = gradesToEnter(s); if (!list.length || store.dev) return '';
  return `<details class="enter-card"${store.prefs.hints.enterOpen ? ' open' : ''}><summary><b>Grades to enter</b><span class="ec-n">${list.length}</span>${icon('down', 'chev')}</summary>
    <p>These don't come through from Classroom. Add them so your grade stays right.</p>
    ${list.map(x => { const c = store.cls(x.cls); return `<div class="ec-row" style="--c:${esc(c.color)}"><button data-enter="${esc(x.cls)}" data-title="${esc(x.kind === 'level' ? x.title : '')}"><b>${esc(c.short)}</b> ${esc(x.title)}</button><button class="ec-x" data-noscore="${esc(x.key)}" aria-label="Not graded, hide this">${icon('close')}</button></div>`; }).join('')}</details>`;
}

const STATUS = { graded: 'Graded', returned: 'Returned', turned_in: 'Turned in', missing: 'Missing', open: 'Not turned in' };
/** One piece of Classroom work, with a way to type in the grade when Classroom doesn't show one. */
function workRow(w, canAdd) {
  const sc = w.score != null ? `<b>${+(+w.score).toFixed(2)} / ${w.max}</b>${w.manual ? '<small>you entered</small>' : ''}` : '';
  return `<div class="g gw" data-w="${esc(w.id)}"><span class="g-t">${w.link ? `<a href="${esc(w.link)}" target="_blank" rel="noopener">${esc(w.title)}</a>` : esc(w.title)}
      <small>${esc(STATUS[w.status] || '')}${w.due ? (STATUS[w.status] ? ', due ' : 'Due ') + monthDay(w.due) : ''}</small></span>
    <span class="g-s">${sc}${canAdd && (w.score == null || w.manual) ? `<button class="btn quiet small" data-addgrade="${esc(w.id)}">${w.manual ? 'Edit' : 'Add grade'}</button>` : ''}</span></div>`;
}
const waiting = w => w.score == null && /turned_in|returned|graded/.test(w.status || '');

// ---------------------------------------------------------------- class page
let page = null;
export function openClass(id, instant) {
  const c = store.snap.classes.find(x => x.id === id); if (!c) return;
  store.prefs.hints.openClass = id;
  page?.remove();
  page = document.createElement('section'); page.className = 'page' + (instant ? ' in' : ''); page.setAttribute('aria-label', c.name + ' gradebook');
  page.innerHTML = classPage(c);
  document.body.append(page);
  document.body.classList.add('page-open');
  if (!instant) requestAnimationFrame(() => page.classList.add('in'));
  wire(page, c);
}
function closeClass() {
  if (!page) return; const p = page; page = null;
  p.classList.remove('in'); document.body.classList.remove('page-open');
  setTimeout(() => p.remove(), 350);
  store.savePrefs({ hints: Object.assign({}, store.prefs.hints, { openClass: null }) });
}

/** Why a class has no grade yet, in plain words. */
function blankWhy(c, k) {
  const graded = (c.items || []).some(w => w.score != null);
  if (k.sem === 'S2' && !graded && new Date().getMonth() >= 7) return 'Second semester. Starts in January';
  if (c.type === 'standards') return 'Grades come from skill levels. Tap to add yours';
  if (c.type === 'letter') return 'Letter from your teacher. Tap to enter it';
  return graded ? 'Not enough graded work yet' : 'No grades posted in Classroom yet';
}

function classPage(c) {
  const k = store.cls(c.id);
  const head = `<div class="page-bar"><button class="iconbtn" data-back aria-label="Back to grades">${icon('chevron', 'back')}</button><span>${esc(c.short)}</span>
    ${c.link ? `<a class="iconbtn" href="${esc(c.link)}" target="_blank" rel="noopener" aria-label="Open in Classroom">${icon('out')}</a>` : ''}</div>
    <header class="class-hero" style="--c:${esc(k.color)}"><div><h1>${esc(k.name)}${k.sem ? `<i class="sem">${k.sem === 'S1' ? 'Semester 1' : 'Semester 2'}</i>` : ''}</h1><p>${esc(typeNote(c))}</p>
      <label class="target-pick">Target <select data-target>${store.snap.scale.slice(0, 7).map(x => `<option ${x[0] === store.target(c.id) ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></label></div>
      <div class="big-grade"><b>${esc(c.letter || '–')}</b>${c.pct != null ? `<span>${pct(c.pct, 2)}</span>` : ''}</div></header>`;
  if (c.type === 'standards') return head + standardsBody(c);
  if (c.type === 'letter') return head + letterBody(c);
  return head + pointsBody(c);
}

function cushion(c) {
  if (c.pct == null) return '';
  const tg = store.target(c.id), tp = store.targetPct(tg), sc = cutoffs(), i = sc.findIndex(x => x[0] === c.letter), up = i > 0 ? sc[i - 1] : null;
  const diff = c.pct - tp;
  return `<div class="facts">
    <div class="${diff < 0 ? 'short' : ''}"><b>${Math.abs(diff).toFixed(1)}</b><span>points ${diff >= 0 ? 'above' : 'below'} your ${esc(tg)} target</span></div>
    ${up && up[0] !== tg ? `<div><b>${(up[1] - 0.5 - c.pct).toFixed(1)}</b><span>points to an ${esc(up[0])}</span></div>` : ''}
    ${c.projected != null ? `<div><b>${pct(c.projected)}</b><span>if you keep your recent pace</span></div>` : ''}
  </div>`;
}

function pointsBody(c) {
  const pending = c.items.filter(w => w.counted && w.score == null && w.max > 0 && w.status !== 'missing');
  const graded = c.items.filter(w => w.score != null).sort((a, b) => (b.due || b.created) - (a.due || a.created));
  const cats = (c.cats || []).filter(x => x.n || x.weight);
  return `${cushion(c)}
    ${cats.length > 1 ? `<section class="block"><h2>Categories</h2><div class="cats">${cats.map(x => `<div class="cat">
      <span class="cat-n">${esc(x.name)}<small>${Math.round(x.weight * 100)}% of grade</small></span>
      <span class="bh-track"><span class="bh-fill" style="width:${x.pct == null ? 0 : Math.max(2, (x.pct - 50) * 2)}%;background:var(--ink)"></span><span class="bh-mark" style="left:${(93 - 50) * 2}%"></span></span>
      <b>${pct(x.pct)}</b></div>`).join('')}</div><p class="note">The line marks 93%, the A cutoff.</p></section>` : ''}
    ${pending.length ? `<section class="block"><h2>What if</h2><p class="note">Drag to try a score on work that isn't graded yet. Your real grade doesn't change.</p>
      <div class="whatif">${pending.map(w => {
        const tg = store.target(c.id), need = neededScore_(c.config ? Object.assign({ type: c.type }, c.config) : c, raw(c.items), ctx(), w.id, store.targetPct(tg));
        return `<div class="wi" data-w="${esc(w.id)}"><div class="wi-top"><span>${esc(w.title)}</span><b class="wi-out">${w.max} / ${w.max}</b></div>
          <input type="range" min="0" max="${w.max}" step="${w.max > 20 ? 1 : 0.5}" value="${w.max}" aria-label="Score on ${esc(w.title)}">
          <div class="wi-res">Grade would be <b class="wi-grade">…</b>${need == null ? `. Your ${tg} target isn't reachable on this alone.` : need === 0 ? `. You stay at ${tg} or better even with a 0.` : `. You need <b>${need} / ${w.max}</b> (${Math.round(need / w.max * 100)}%) for your ${tg} target.`}</div></div>`;
      }).join('')}</div></section>` : ''}
    ${c.items.some(w => waiting(w) || w.manual) ? `<section class="block"><h2>Turned in, no grade in Classroom</h2><p class="note">Got it back? Add the score and it counts toward your grade here.</p>
      <div class="glist">${c.items.filter(w => waiting(w) || w.manual).map(w => workRow(w, true)).join('')}</div></section>` : ''}
    <section class="block"><h2>Every grade</h2>
      ${cats.length > 1 ? `<div class="filters in-page" role="toolbar" aria-label="Filter by category"><button class="chip" data-cat="" aria-pressed="true">All</button>${cats.map(x => `<button class="chip" data-cat="${esc(x.name)}" aria-pressed="false">${esc(x.name)} <span class="n">${x.n}</span></button>`).join('')}</div>` : ''}
      ${graded.length ? `<div class="glist">${graded.map(w => `<a class="g" data-cat="${esc(w.cat || '')}" ${w.link ? `href="${esc(w.link)}" target="_blank" rel="noopener"` : ''}>
      <span class="g-t">${esc(w.title)}<small>${esc(w.cat || 'Not counted')}${w.due ? ', ' + monthDay(w.due) : ''}${w.late ? ', late' : ''}</small></span>
      <span class="g-s"><b>${+w.score.toFixed(2)} / ${w.max}</b><small>${w.max ? (w.score / w.max * 100).toFixed(1) + '%' : ''}</small></span>${w.link ? icon('out', 'g-out') : ''}</a>`).join('')}</div>` : '<p class="empty">No grades posted yet.</p>'}</section>`;
}

function standardsBody(c) {
  const preset = PRESETS[(c.config.standards || {}).preset] || PRESETS.average;
  const rows = (c.rows || []).slice().sort((a, b) => (b.d || 0) - (a.d || 0));
  const skillVal = s => s.value == null ? '–' : preset.method === 'skill-mode' ? s.value : s.value.toFixed(0) + '%';
  return `${cushion(c)}
    <section class="block"><h2>Skills</h2><div class="skills">${c.skills.map(s => `<div class="skill"><b>${skillVal(s)}</b><span>${esc(s.name)}</span><small>${plural(s.n, 'score')}${s.latest != null ? ', latest ' + esc(s.latest) : ''}</small></div>`).join('')}</div>
      <p class="note">${preset.method === 'skill-mode' ? 'Each skill uses your most common score (a tie goes to the most recent). Your letter comes from how many 1s, 2s and 4s you have.' : 'Each skill is the average of your levels. Skills count equally.'}</p></section>
    <section class="block"><h2>Add a score</h2><form class="add-score">
      <input class="text-input" name="a" placeholder="Assessment, like Learning check 5" required>
      <div class="two"><select class="text-input" name="sk">${preset.method === 'skill-mode' ? preset.skills.map((n, i) => [1, 2, 3, 4].map(j => `<option value="${i + 1}.${j}">${i + 1}.${j} ${esc(n)}</option>`).join('')).join('') : preset.skills.map(n => `<option>${esc(n)}</option>`).join('')}</select>
        <select class="text-input" name="v">${preset.levels.map(l => `<option>${esc(l[0])}</option>`).join('')}</select></div>
      <div class="two"><input class="text-input" type="date" name="d" value="${ymd(store.now())}"><button class="btn" type="submit">Add score</button></div></form></section>
    <section class="block"><h2>Every score</h2>${rows.length ? `<div class="glist">${rows.map(r => `<div class="g"><span class="g-t">${esc(r.a)}<small>${esc(r.key)}${r.key !== r.skill ? ' ' + esc(r.skill) : ''}${r.d ? ', ' + monthDay(r.d) : ''}</small></span>
      <span class="g-s"><b>${esc(r.v)}</b>${r.pct != null ? `<small>about ${r.pct}%</small>` : ''}</span></div>`).join('')}</div>` : '<p class="empty">No scores yet. Add them above as they come back.</p>'}</section>`;
}

function letterBody(c) {
  const list = c.items.slice().sort((a, b) => (b.due || b.created) - (a.due || a.created));
  const L = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C'], fromWork = list.some(w => w.score != null);
  return `<section class="block"><h2>Your letter</h2>${fromWork
      ? `<p class="note">Worked out from the grades you've added below. Pick a letter only if your teacher gave you one directly.</p>`
      : `<p class="note">Classroom doesn't show grades for this class. Add scores to work you got back, or pick the letter your teacher gave you.</p>`}
      <div class="seg letter-pick">${L.map(l => `<button data-letter="${l}" aria-pressed="${!fromWork && c.letter === l}">${l}</button>`).join('')}</div></section>
    <section class="block"><h2>Classroom work</h2>${list.length ? `<div class="glist">${list.map(w => workRow(w, true)).join('')}</div>` : '<p class="empty">Nothing posted yet.</p>'}</section>`;
}

function wire(p, c) {
  p.querySelector('[data-back]').onclick = closeClass;
  p.querySelectorAll('[data-addgrade]').forEach(b => b.onclick = () => {
    const w = c.items.find(x => x.id === b.dataset.addgrade), box = b.closest('.g-s');
    box.innerHTML = `<form class="ag"><input class="text-input" name="s" inputmode="decimal" placeholder="score" value="${w.manual ? w.score : ''}" aria-label="Your score">
      <span>/</span><input class="text-input" name="m" inputmode="decimal" value="${w.max || 100}" aria-label="Out of"><button class="btn small" type="submit">Save</button></form>`;
    const f = box.querySelector('form'); f.s.focus();
    f.onsubmit = async e => {
      e.preventDefault();
      const sc = f.s.value.trim() === '' ? null : parseFloat(f.s.value), mx = parseFloat(f.m.value) || w.max || 100;
      Object.assign(w, sc == null ? { score: null, manual: false } : { score: sc, max: mx, manual: true });
      const cls = Object.assign({ type: c.type }, c.config, { manualLetter: c.type === 'letter' ? '' : undefined });
      const res = gradeClass_(cls, raw(c.items), (c.rows || []).map(r => ({ assessment: r.a, date: r.d, skill: r.key, value: r.v })), ctx());
      Object.assign(c, { pct: res.pct, letter: res.letter || c.letter });
      p.innerHTML = classPage(c); wire(p, c); store.emit();
      toast(sc == null ? 'Removed' : `Saved. ${c.short} is ${c.letter || '–'}${c.pct != null ? ' (' + c.pct.toFixed(1) + '%)' : ''}`);
      try {
        const cur = await ask('settings.get'), mine = Object.assign({}, cur.itemScores || {});
        if (sc == null) delete mine[w.id]; else mine[w.id] = { score: sc, max: mx };
        await call('settings.save', { patch: { itemScores: mine } });
      } catch (err) { toast('Couldn\'t save: ' + err.message); }
    };
  });
  p.querySelectorAll('[data-letter]').forEach(b => b.onclick = async () => {
    const v = b.dataset.letter; c.letter = v; p.innerHTML = classPage(c); wire(p, c); store.emit();      // show it now
    try { const cur = await ask('settings.get'); await call('settings.save', { patch: { classes: cur.classes.map(x => x.id === c.id ? Object.assign({}, x, { manualLetter: v }) : x) } }); toast(`${c.short} set to ${v}`); }
    catch (e) { toast('Couldn\'t save: ' + e.message); }
  });
  let x0 = null; p.addEventListener('touchstart', e => { x0 = e.touches[0].clientX < 30 ? e.touches[0].clientX : null; }, { passive: true });
  p.addEventListener('touchend', e => { if (x0 != null && e.changedTouches[0].clientX - x0 > 80) closeClass(); x0 = null; });
  const cls = Object.assign({ type: c.type }, c.config);
  p.querySelector('[data-target]').onchange = e => { store.savePrefs({ targets: Object.assign({}, store.prefs.targets, { [c.id]: e.target.value }) }); p.innerHTML = classPage(c); wire(p, c); };
  p.querySelectorAll('[data-cat]').forEach(b => { if (b.tagName !== 'BUTTON') return; b.onclick = () => {
    p.querySelectorAll('button[data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b));
    p.querySelectorAll('.glist .g').forEach(r => { r.hidden = !!b.dataset.cat && r.dataset.cat !== b.dataset.cat; });
  }; });
  p.querySelectorAll('.wi').forEach(box => {
    const r = box.querySelector('input'), id = box.dataset.w, w = c.items.find(x => x.id === id);
    const upd = () => {
      const res = whatIf_(cls, raw(c.items), ctx(), { [id]: +r.value });
      box.querySelector('.wi-out').textContent = `${r.value} / ${w.max}`;
      box.querySelector('.wi-grade').textContent = res.pct == null ? 'not enough data' : `${res.letter} (${res.pct.toFixed(1)}%)`;
      box.querySelector('.wi-grade').className = 'wi-grade' + (res.letter !== c.letter ? ' changed' : '');
    };
    r.addEventListener('input', upd); upd();
  });
  const f = p.querySelector('.add-score');
  if (f) f.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(f), preset = PRESETS[(c.config.standards || {}).preset] || PRESETS.average;
    const lv = fd.get('v'), value = /^\d+$/.test(lv) ? +lv : lv;
    const row = { id: 'local' + Date.now(), assessment: fd.get('a'), date: new Date(fd.get('d') + 'T12:00').getTime(), skill: fd.get('sk'), value };
    const allRows = (c.rows || []).map(r => ({ assessment: r.a, date: r.d, skill: r.key, value: r.v })).concat([row]);
    const res = gradeClass_(cls, raw(c.items), allRows, ctx());
    Object.assign(c, { pct: res.pct, letter: res.letter, skills: res.skills, rows: res.rows });
    call('score.set', { cls: c.id, assessment: row.assessment, date: fd.get('d'), skill: row.skill, value });
    toast(`Added. ${c.short} is ${res.letter || '–'}${res.pct != null ? ' (' + res.pct.toFixed(1) + '%)' : ''}`);
    p.innerHTML = classPage(c); wire(p, c);
  });
}
