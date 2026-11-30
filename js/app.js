// Boot, routing, and the app shell (app bar, tab bar, quick-add button).
import { store, applyLook } from './store.js';
import { SCRIPT_URL } from './config.js';
import { toast } from './toast.js';
import { countUp } from './motion.js';
import { refresh, flushQueue } from './api.js';
import { icon } from './icons.js';
import { $, on } from './util.js';
import { renderToday, bindToday } from './views/today.js';
import { openLook } from './views/look.js';
import { initials } from './views/profile.js';
import { gradesToEnter } from './lib/toenter.js';
const toEnterN = s => store.dev ? 0 : gradesToEnter(s).length;
import { splashStatus, showLoader } from './loader.js';
import { openAdd } from './views/edit.js';
import { resumeFocus } from './views/focus.js';
import { readConnectLink, openSetup, openClassWizard } from './views/setup.js';
import { ask } from './api.js';
import { renderCalendar, bindCalendar } from './views/calendar.js';
import { renderGrades, bindGrades } from './views/grades.js';
import { renderInsights, bindInsights } from './views/insights.js';

const TABS = [
  { id: 'today', label: 'Today', icon: 'today', render: renderToday, bind: bindToday },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', render: renderCalendar, bind: bindCalendar },
  { id: 'grades', label: 'Grades', icon: 'grades', render: renderGrades, bind: bindGrades },
  { id: 'insights', label: 'Insights', icon: 'insights', render: renderInsights, bind: bindInsights },
];
let current = 'today', lastTab = 'today';
const bound = new Set();

function shell() {
  document.body.innerHTML = `
    <div class="backdrop" aria-hidden="true"></div>
    <div class="shell">
      <header class="appbar" id="appbar">
        <span class="mark" role="img" aria-label="Pelican Portal"></span>
        <span class="where" id="where"></span>
        <button class="iconbtn" aria-label="Search">${icon('search')}</button>
        <button class="avatar" aria-label="Profile and settings" id="me"><span></span></button>
      </header>
      <main id="view"></main>
    </div>
    <button class="fab" aria-label="Add a task">${icon('plus')}</button>
    <nav class="tabbar" aria-label="Sections"><div class="tabs-in"><span class="tab-ind" aria-hidden="true"></span>${TABS.map(t => `<a class="tab" href="#${t.id}" data-tab="${t.id}"><b>${t.label}</b><small data-meta="${t.id}">&nbsp;</small></a>`).join('')}</div></nav>`;
  addEventListener('scroll', onScroll, { passive: true });
  $('#me').onclick = () => openLook();
  const paint = () => { const a = document.querySelector('#me span'); if (a) a.textContent = initials(); };
  paint(); store.on(paint);
  document.querySelector('.fab').onclick = () => openAdd();
}

// Each tab carries one live fact, so the bar tells you something before you tap.
function navMeta() {
  const s = store.snap; if (!s) return;
  const now = store.now(), k = new Date(now - new Date(now).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const done = new Set(s.today?.done || []), left = (s.today?.ids || []).filter(id => !done.has(id) && !(s.tasks || []).find(t => t.id === id && t.done)).length;
  const t = (s.tests || []).filter(x => x.days >= 0).sort((a, b) => a.days - b.days)[0];
  const when = d => d === 0 ? 'today' : d === 1 ? 'tmrw' : new Date(now + d * 864e5).toLocaleDateString('en-US', { weekday: 'short' });
  const meta = {
    today: left ? `${left} left` : 'All done',
    calendar: s.cycle && s.cycle[k] ? `Day ${s.cycle[k]}` : new Date(now).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    grades: toEnterN(s) ? `${toEnterN(s)} to enter` : `${(s.classes || []).length} classes`,
    insights: t ? `${store.cls(t.cls).short} test, ${when(t.days)}` : 'No tests soon',
  };
  document.querySelectorAll('[data-meta]').forEach(el => { const v = meta[el.dataset.meta]; if (v && el.textContent !== v) el.textContent = v; });
}

// Layered blur under the hero title (used by Glass): each layer blurs a bit more, lower down.
function addHeroFx(view) {
  const h = view.querySelector('.hero'); if (!h || h.querySelector('.hero-fx')) return;
  h.insertAdjacentHTML('afterbegin', '<div class="hero-fx" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>');
}
store.on(() => addHeroFx(document.getElementById('view') || document.body));

function onScroll() {
  const bar = $('#appbar'), y = scrollY;
  bar.classList.toggle('scrolled', y > 60);
  bar.classList.toggle('over', y < 60 && current === 'today');
}

function render() {
  const tab = TABS.find(t => t.id === current) || TABS[0];
  const view = $('#view');
  $('#where').textContent = tab.label;
  document.querySelectorAll('.tab').forEach(a => a.dataset.tab === tab.id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.querySelector('.tabs-in')?.style.setProperty('--i', Math.max(0, TABS.findIndex(t => t.id === tab.id)));
  document.documentElement.dataset.page = tab.id;          // each page gets its own campus photo
  navMeta();
  if (tab.render) { tab.render(view); if (current !== lastTab) { view.classList.remove('view-enter'); void view.offsetWidth; view.classList.add('view-enter'); setTimeout(() => view.classList.remove('view-enter'), 600); countUp(view); lastTab = current; } } else view.innerHTML = `<div class="page-head"><h1>${tab.label}</h1><div class="sub">Coming in the next step.</div></div>`;
  addHeroFx(view);
  if (tab.bind && !bound.has(tab.id)) { tab.bind(view); bound.add(tab.id); }
  onScroll();
}

function route() { current = (location.hash || '#today').slice(1).split('?')[0] || 'today'; bound.clear(); const v = $('#view'); const n = v.cloneNode(false); v.replaceWith(n); render(); }

function hideSplashNow() { const sp = document.getElementById('splash'); if (sp) { sp.classList.add('out'); setTimeout(() => sp.remove(), 450); } }

async function boot() {
  const q = new URLSearchParams(location.search);
  if (q.has('theme')) store.prefs.theme = q.get('theme');
  if (q.has('mode')) store.prefs.mode = q.get('mode');
  applyLook();
  splashStatus(['Getting your classes from Google', 'Checking assignments and due dates', 'Working out your grades', 'Almost there']);
  const keep = document.getElementById('splash');
  shell();
  if (keep) document.body.prepend(keep);
  store.on(render);
  addEventListener('hashchange', route);
  const HOST = window.PP_HOST, A = window.PP_BASE || '';
  if (HOST === 'gas') store.conn = { mode: 'gas' };                 // running inside the Packer Apps Script page
  else if (SCRIPT_URL && !q.has('dev') && !(store.conn && store.conn.mode === 'google')) { location.replace(SCRIPT_URL); return; }
  if (HOST === 'gas') document.addEventListener('click', e => { const a = e.target.closest('a[target="_blank"]'); if (a) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); } });
  const justConnected = readConnectLink();
  store.dev = q.has('dev') || !store.conn;
  if (store.dev) {
    const s = await fetch(A + (q.get('dev') === 'fixture' ? 'dev/fixture.json' : 'dev/demo.json')).then(r => r.json());
    store.devNow = s.at;
    store.setSnap(s);
  } else {
    const cached = store.cachedSnap(); if (cached) store.setSnap(cached);
    if (store.conn.mode === 'google') import('./google.js').then(g => g.loadGis()).catch(() => {});
    if (HOST === 'gas') refresh(false).then(snap => {     // one call: your saved copy shows instantly, this brings it up to date
      if (!snap.classes || !snap.classes.length) { hideSplashNow(); openClassWizard(ask); }
      ask('ping').then(p => { store.conn.email = p.email; store.mergePrefs(p.uiPrefs); store.emit(); }).catch(() => {});
      if (snap.classes && snap.classes.length) import('./import.js').then(m => m.checkImport()).catch(() => {});
    }).catch(e => { hideSplashNow(); toast(e.message); });
    else refresh(false).then(() => flushQueue()).catch(e => {
      if (e && e.needSignIn && !store.snap) { store.conn = null; store.dev = true; fetch(A + (q.get('dev') === 'fixture' ? 'dev/fixture.json' : 'dev/demo.json')).then(r => r.json()).then(s => { store.devNow = s.at; store.setSnap(s); openSetup(); }); }
      else if (e && e.needSignIn) { store.stale = true; store.emit(); }
    });
  }
  route();
  const hideSplash = () => { const sp = document.getElementById('splash'); if (sp && store.snap) { sp.classList.add('out'); setTimeout(() => sp.remove(), 450); } };
  hideSplash(); store.on(hideSplash); store.on(navMeta);          // first-ever load waits for real data; later loads open instantly from the saved copy
  resumeFocus();
  if (justConnected) ask('ping').then(p => { store.mergePrefs(p.uiPrefs); if (!p.setup) openClassWizard(ask); }).catch(() => {});
  if ('serviceWorker' in navigator && !store.dev && !HOST && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  document.addEventListener('click', e => { if (e.target.closest('[data-act="setup"]')) openSetup(); });
}
boot();
