// Your profile: who's signed in, a couple of details, and the account actions in one place.
import { store } from '../store.js';
import { sheet, close } from '../sheet.js';
import { esc, on } from '../util.js';
import { toast } from '../toast.js';
import { call, ask, refresh } from '../api.js';
import { SCRIPT_URL } from '../config.js';

export function initials() {
  const p = (store.snap && store.snap.profile) || {}, name = p.name || (store.conn && store.conn.email) || '';
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

/** The top of the one "You" sheet: who you are, a few numbers, your details, and class actions. */
export function profileHTML() {
  const s = store.snap || {}, p = s.profile || {}, email = (store.conn && store.conn.email) || '';
  const classes = (s.classes || []).length, done = (s.tasks || []).filter(t => t.done).length;
  const yr = new Date().getFullYear(), years = [yr + 1, yr + 2, yr + 3, yr + 4];
  const demo = store.dev;
  return `<div class="pf-head"><span class="pf-av">${esc(initials())}</span>
      <div><b>${esc(p.name || (demo ? 'Sample student' : email.replace(/@.*/, '')))}</b><span>${esc(demo ? 'Sample data. Sign in to see yours.' : email)}</span></div></div>
    <div class="pf-stats"><div><b>${classes}</b><span>classes</span></div><div><b>${esc(s.target || 'A')}</b><span>usual target</span></div><div><b>${done}</b><span>tasks done</span></div></div>
    ${demo ? `<div class="row-actions"><button class="btn" data-act="setup">Set up with your classes</button></div>` : `
    <div class="field"><label for="pf-name">Name</label><input class="text-input" id="pf-name" value="${esc(p.name || '')}" placeholder="What should we call you?"></div>
    <div class="field"><div class="label">Class of</div><div class="seg" id="pf-yr">${years.map(y => `<button data-y="${y}" aria-pressed="${String(p.year) === String(y)}">${y}</button>`).join('')}</div></div>
    <div class="pf-actions">
      <button class="btn quiet" data-pf="classes">Change classes, grading and past GPA</button>
      <button class="btn quiet" data-pf="sync">Sync with Google now</button>
    </div>`}`;
}

export function bindProfile(root) {
  const save = patch => {
    const p = Object.assign({}, (store.snap && store.snap.profile) || {}, patch);
    if (store.snap) { store.snap.profile = p; store.emit(); }                       // show it now; save in the background
    call('settings.save', { patch: { profile: p } }).catch(e => toast('Couldn\'t save: ' + e.message));
  };
  on(root, 'change', '#pf-name', (e, i) => save({ name: i.value.trim() }));
  on(root, 'click', '#pf-yr button', (e, b) => { root.querySelectorAll('#pf-yr button').forEach(x => x.setAttribute('aria-pressed', x === b)); save({ year: b.dataset.y }); });
  on(root, 'click', '[data-pf]', async (e, b) => {
    const a = b.dataset.pf;
    if (a === 'classes') { const m = await import('./setup.js'); m.openClassWizard(ask); }
    if (a === 'sync') { b.classList.add('busy'); b.textContent = 'Syncing…'; refresh(true).then(() => toast('Up to date')).catch(e => toast(e.message)).finally(() => { b.classList.remove('busy'); b.textContent = 'Sync with Google now'; }); }
  });
}

export async function openProfile() { const m = await import('./look.js'); m.openLook(); }
