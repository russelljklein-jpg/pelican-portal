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

function body() {
  const s = store.snap || {}, p = s.profile || {}, email = (store.conn && store.conn.email) || '';
  const classes = (s.classes || []).length, done = (s.tasks || []).filter(t => t.done && t.doneAt && Date.now() - t.doneAt < 7 * 864e5).length;
  const yr = new Date().getFullYear(), years = [yr + 1, yr + 2, yr + 3, yr + 4];
  const demo = store.dev;
  return `<div class="pf-head"><span class="pf-av">${esc(initials())}</span>
      <div><b>${esc(p.name || (demo ? 'Sample student' : email.replace(/@.*/, '')))}</b><span>${esc(demo ? 'Sample data' : email)}</span></div></div>
    <div class="pf-stats"><div><b>${classes}</b><span>classes</span></div><div><b>${esc(s.target || 'A')}</b><span>usual target</span></div><div><b>${done}</b><span>done this week</span></div></div>
    ${demo ? `<div class="row-actions"><button class="btn" data-act="setup">Set up with your classes</button></div>` : `
    <div class="field"><label for="pf-name">Name</label><input class="text-input" id="pf-name" value="${esc(p.name || '')}" placeholder="What should we call you?"></div>
    <div class="field"><div class="label">Class of</div><div class="seg" id="pf-yr">${years.map(y => `<button data-y="${y}" aria-pressed="${String(p.year) === String(y)}">${y}</button>`).join('')}</div></div>
    <div class="pf-actions">
      <button class="btn quiet" data-pf="sync">Sync with Google now</button>
      <button class="btn quiet" data-pf="classes">Change my classes</button>
      <button class="btn quiet" data-pf="settings">Look and settings</button>
      ${store.conn && store.conn.mode === 'gas' ? `<a class="btn quiet" href="https://accounts.google.com/AccountChooser?continue=${encodeURIComponent(SCRIPT_URL)}" target="_blank" rel="noopener">Use a different Google account</a>` : ''}
    </div>`}`;
}

export function openProfile() {
  const sh = sheet('Profile', body()), el = sh.el;
  const save = patch => { const p = Object.assign({}, (store.snap && store.snap.profile) || {}, patch); call('settings.save', { patch: { profile: p } }).then(() => toast('Saved')).catch(e => toast(e.message)); };
  const nm = el.querySelector('#pf-name'); if (nm) nm.addEventListener('change', () => save({ name: nm.value.trim() }));
  on(el, 'click', '#pf-yr button', (e, b) => { el.querySelectorAll('#pf-yr button').forEach(x => x.setAttribute('aria-pressed', x === b)); save({ year: b.dataset.y }); });
  on(el, 'click', '[data-pf]', async (e, b) => {
    const a = b.dataset.pf;
    if (a === 'settings') { close(); const m = await import('./look.js'); setTimeout(m.openLook, 300); }
    if (a === 'classes') { close(); const m = await import('./setup.js'); setTimeout(() => m.openClassWizard(ask), 300); }
    if (a === 'sync') { b.textContent = 'Syncing…'; refresh(true).then(() => toast('Up to date')).catch(e => toast(e.message)).finally(() => b.textContent = 'Sync with Google now'); }
  });
}
