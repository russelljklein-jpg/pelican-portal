// Getting a student set up: their own backend copy (data stays in their Google account), then their classes.
import { store, applyLook, cleanName, semOf } from '../store.js';
import { sheet, close } from '../sheet.js';
import { esc, on } from '../util.js';
import { toast } from '../toast.js';
import { signIn, signInReady, loadGis, signOut } from '../google.js';

export const TEMPLATE_URL = 'https://docs.google.com/spreadsheets/d/TEMPLATE_ID/copy';   // set at hosting time

/** Handles links like https://app/#connect=<base64 {u,k}> sent from the sheet's "Connect phone" menu. */
export function readConnectLink(hash = location.hash) {
  const m = /#connect=([A-Za-z0-9_\-=]+)/.exec(hash); if (!m) return false;
  try {
    const j = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(j.u) || !j.k) throw new Error('bad link');
    store.conn = { u: j.u, k: j.k }; localStorage.setItem('pp.conn', JSON.stringify(store.conn));
    history.replaceState(null, '', location.pathname + '#today');
    return true;
  } catch { toast('That connect link didn\'t work. Open it again from your sheet.'); return false; }
}

export function demoBanner() {
  if (store.conn) return '';
  return `<div class="demo"><span><b>This is sample data</b>See your own classes in about 5 minutes.</span><button class="btn small" data-act="setup">Set up</button></div>`;
}

export function openSetup() {
  loadGis().catch(() => {});
  const sh0 = sheet('Set up Pelican Portal', `
    <p class="note">Sign in with your Packer Google account. Pelican Portal reads your Google Classroom work and grades and your school calendar, then helps you plan.</p>
    <ul class="setup-facts">
      <li><b>Your data stays yours.</b> It's saved in a hidden spot in your own Google Drive. Nobody else can see it, including whoever made this app.</li>
      <li><b>Read-only for school stuff.</b> It never changes anything in Classroom. The only thing it ever adds is a "Pelican Portal" calendar, and only when you tap Update Google Calendar.</li>
      <li><b>Takes about 2 minutes.</b> Sign in, check your classes, done.</li>
    </ul>
    ${signInReady() ? `<button class="btn g-btn" data-google><svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>Sign in with Google</button>`
      : `<p class="note"><b>Sign-in isn't switched on yet.</b> It will be soon. For now you can look around with sample data.</p>`}
    <p class="note small-print">On a phone: after signing in, tap Share, then Add to Home Screen, so it opens like an app.</p>`);
  const el = sh0.el;
  const b = el.querySelector('[data-google]'); if (!b) return;
  b.onclick = () => {
    b.disabled = true; b.lastChild.textContent = 'Signing in…';
    signIn().then(async () => {                      // signIn() runs first, inside the tap, so Google's popup can open
      const L = await import('../local.js');
      const u = await L.startSession();
      store.conn = { mode: 'google', email: u.email }; store.dev = false; localStorage.setItem('pp.conn', JSON.stringify(store.conn));
      const { ask } = await import('../api.js');
      const p = await ask('ping');
      close();
      if (p.setup) { toast('Welcome back. Loading your classes.'); setTimeout(() => location.reload(), 600); }
      else setTimeout(() => openClassWizard(ask), 350);
    }).catch(e => { toast(e.message); b.disabled = false; b.lastChild.textContent = 'Sign in with Google'; });
  };
}

/** Signs out on this device. Your data stays in your Google Drive for next time. */
export async function signOutHere() {
  try { const L = await import('../local.js'); await L.endSession(true); } catch {}
  signOut(); localStorage.removeItem('pp.conn'); localStorage.removeItem('pp.snap'); location.reload();
}

/** After connecting: confirm classes, how each is graded, and targets. */
export async function openClassWizard(api) {
  // Open right away; fill in when Classroom answers (it can take a few seconds).
  const sh = sheet('Set up your classes', `<div class="wz-wait"><span class="dots"><i></i><i></i><i></i></span><p>Getting your classes from Google Classroom</p>${'<div class="skel"></div>'.repeat(5)}</div>`);
  let list = [], cur = {};
  try { [list, cur] = await Promise.all([api('setup.courses'), api('settings.get').catch(() => ({}))]); }
  catch (e) { toast('Couldn\'t load your classes: ' + e.message); close(); return; }
  if (!document.body.contains(sh.el)) return;
  const types = [['weighted', 'Weighted categories'], ['points', 'Total points'], ['standards:packer-language', 'World Language dept. standards (all languages)'], ['standards:packer-bio', 'Bio dept. standards'], ['standards:average', 'Other standards (average of levels)'], ['letter', 'Letter from teacher']];
  const letters = ['A', 'A-', 'B+', 'B', 'B-', 'C+'];
  list = list.map(c => { const old = (cur.classes || []).find(x => x.courseId === c.courseId); return old ? Object.assign({}, c, old, { name: c.name }) : c; });
  const pf = cur.profile || {}, pg = cur.priorGpa || {}, yr = new Date().getFullYear();
  sh.el.querySelector('.sheet-body').innerHTML = `
    <h3 class="set-h">About you</h3>
    <div class="field"><label for="w-name">Your name</label><input class="text-input" id="w-name" value="${esc(pf.name || '')}" placeholder="First name is fine"></div>
    <div class="field"><div class="label">Class of</div><div class="seg" id="w-yr">${[yr + 1, yr + 2, yr + 3, yr + 4].map(y => `<button data-v="${y}" aria-pressed="${String(pf.year) === String(y)}">${y}</button>`).join('')}</div></div>
    <div class="field"><div class="label">GPA from earlier years <span class="opt">optional</span></div>
      <div class="two"><input class="text-input" id="w-gpa" inputmode="decimal" placeholder="e.g. 3.85" value="${pg.gpa != null ? pg.gpa : ''}" aria-label="GPA before this year"><input class="text-input" id="w-cr" inputmode="numeric" placeholder="classes it covers" value="${pg.credits || ''}" aria-label="Number of classes that GPA covers"></div>
      <p class="note" style="margin:6px 0 0">Your transcript GPA before this year, and about how many full-year classes it covers (around 5 a year). Used for your overall GPA.</p></div>
    <div class="field"><div class="label">Homework on a normal night</div><div class="seg" id="w-hw">${[[60, '1 hr'], [120, '2 hrs'], [180, '3 hrs'], [240, '4 hrs']].map(([m, l]) => `<button data-v="${m}" aria-pressed="${(cur.nightBudget || 180) === m}">${l}</button>`).join('')}</div>
      <p class="note" style="margin:6px 0 0">Sets what counts as a light or heavy day.</p></div>
    <div class="field"><div class="label">Usual target grade</div><div class="seg" id="tg">${letters.map(l => `<button data-v="${l}" aria-pressed="${l === (cur.target || 'A')}">${l}</button>`).join('')}</div></div>
    <h3 class="set-h">Your classes</h3>
    <p class="note">We found these in Google Classroom. Turn off anything that isn't a class, and check how each one is graded.</p>
    <div class="field">${list.map((c, i) => `<div class="setup-class" data-i="${i}">
      <label class="row1"><input type="checkbox" ${c.include ? 'checked' : ''}><span>${esc(cleanName(c.name))}${semOf(c.name) ? `<i class="sem">${semOf(c.name)}</i>` : ''}</span></label>
      <div class="two"><input class="text-input" value="${esc(c.short)}" aria-label="Short name"><select class="text-input" aria-label="How it's graded">${types.map(([v, n]) => `<option value="${v}" ${(c.type === 'standards' ? 'standards:' + (c.standards.preset === 'packer-spanish' ? 'packer-language' : c.standards.preset) : c.type) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${c.detectedCategories && c.detectedCategories.length ? `<p class="note" style="margin:0">Categories from Classroom: ${c.detectedCategories.map(x => esc(x.name) + (x.weight ? ' ' + Math.round(x.weight * 100) + '%' : '')).join(', ')}</p>` : ''}
    </div>`).join('')}</div>
    <div class="row-actions"><button class="btn" data-finish>Finish setup</button></div>`;
  sh.el.querySelector('.sheet-body').classList.add('wz-in');

  const el = sh.el;
  on(el, 'click', '#tg button, #w-yr button, #w-hw button', (e, b) => b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)));
  el.querySelector('[data-finish]').onclick = async () => {
    const classes = [...el.querySelectorAll('.setup-class')].map(box => {
      const c = list[+box.dataset.i], [type, preset] = box.querySelector('select').value.split(':');
      return Object.assign({}, c, { include: box.querySelector('input[type=checkbox]').checked, short: box.querySelector('.two input').value.trim() || c.short, type, standards: preset ? { preset } : null });
    });
    const target = el.querySelector('#tg [aria-pressed="true"]').dataset.v;
    const yrB = el.querySelector('#w-yr [aria-pressed="true"]'), hwB = el.querySelector('#w-hw [aria-pressed="true"]');
    const profile = Object.assign({}, pf, { name: el.querySelector('#w-name').value.trim(), year: yrB ? yrB.dataset.v : (pf.year || '') });
    const g = parseFloat(el.querySelector('#w-gpa').value), cr = parseInt(el.querySelector('#w-cr').value, 10);
    const priorGpa = g > 0 && g <= 5 ? { gpa: g, credits: cr > 0 ? cr : 5 } : null;
    el.querySelector('[data-finish]').textContent = 'Setting up…';
    const { showLoader } = await import('../loader.js');
    const hide = showLoader(['Saving your classes', 'Reading assignments from Classroom', 'Reading your syllabi', 'Working out your grades', 'Finding tests on the way', 'Almost done']);
    try {
      await api('settings.save', { patch: { nightBudget: hwB ? +hwB.dataset.v : 180 } });
      await api('setup.finish', { classes, target, profile, priorGpa, terms: cur.terms || [], scheduleCalendars: cur.scheduleCalendars || [] });
      close(); location.reload();
    }
    catch (e) { hide(); toast('Setup failed: ' + e.message); el.querySelector('[data-finish]').textContent = 'Try again'; }
  };
}
