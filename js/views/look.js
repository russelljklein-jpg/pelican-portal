// Look: pick a personality, then tune it. Everything here is stored on this device.
import { store, THEMES } from '../store.js';
import { sheet } from '../sheet.js';
import { on, esc } from '../util.js';
import { SCRIPT_URL } from '../config.js';
import { profileHTML, bindProfile } from './profile.js';

const ACCENTS = ['#7a1a30', '#9e1631', '#b3253b', '#c56a1d', '#b08a12', '#2f7d4f', '#137a7f', '#2252c9', '#3a3fa8', '#6b3fa0', '#3b3b3b'];
import { CLASS_LIGHT as CLASS_COLORS } from '../store.js';
const FONTS = [['Theme', null], ['Sans', '"Inter", system-ui, sans-serif'], ['Serif', '"Source Serif", Georgia, serif'], ['Condensed', '"Barlow Condensed", sans-serif']];
const DENS = [['Compact', .8], ['Regular', null], ['Roomy', 1.18]];

const PREVIEW = {
  classic: 'background:linear-gradient(180deg,rgba(0,0,0,.05),rgba(70,10,26,.85)),url(img/school.jpg) center 35%/cover;filter:grayscale(1)',
  glass: 'background:url(img/school-color.jpg) center/cover;filter:blur(3px) saturate(1.2)',
  data: 'background:repeating-linear-gradient(#fff 0 13px,#e3e6ea 13px 14px);border:1px solid #e3e6ea',
  bold: 'background:linear-gradient(#9e1631 0 55%,#000 55% 100%)',
};

function body() {
  const p = store.prefs;
  const pressed = c => `aria-pressed="${c}"`;
  return `${profileHTML()}
    ${(store.snap && store.snap.errors || []).length ? `<div class="sync-problems"><b>Couldn't read everything last sync</b><ul>${store.snap.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
    <h3 class="set-h">Look</h3>
    <p class="hint" style="margin:0">Each look changes layout, type and color. Then make it yours below.</p>
    <div class="field"><div class="label">Look</div><div class="theme-cards">${Object.entries(THEMES).map(([k, t]) =>
      `<button class="theme-card" data-theme-pick="${k}" ${pressed(p.theme === k)}><div class="pv" style="${PREVIEW[k]}"></div><b>${t.name}</b><small>${t.blurb}</small></button>`).join('')}</div></div>
    <div class="field"><div class="label">Appearance</div><div class="seg" role="group">${['auto', 'light', 'dark'].map(m =>
      `<button data-mode-pick="${m}" ${pressed(p.mode === m)}>${m === 'auto' ? 'Match device' : m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div></div>
    <div class="field"><div class="label">Accent color</div><div class="swatches">
      <button class="swatch" style="--sw:${THEMES[p.theme].accent}" data-accent="" ${pressed(!p.accent)} aria-label="Theme default"></button>
      ${ACCENTS.filter(a => a !== THEMES[p.theme].accent).map(a => `<button class="swatch" style="--sw:${a}" data-accent="${a}" ${pressed(p.accent === a)} aria-label="${a}"></button>`).join('')}</div></div>
    <div class="field"><div class="label">Headings</div><div class="seg">${FONTS.map(([n, v]) => `<button data-font="${n}" ${pressed((p.font || null) === v)}>${n}</button>`).join('')}</div></div>
    <div class="field"><div class="label">Spacing</div><div class="seg">${DENS.map(([n, v]) => `<button data-dens="${n}" ${pressed((p.density ?? null) === v)}>${n}</button>`).join('')}</div></div>
    <div class="field"><label for="rad">Corner roundness</label><input id="rad" class="range" type="range" min="0" max="26" step="1" value="${p.radius ?? parseInt(getComputedStyle(document.documentElement).getPropertyValue('--radius'))}"></div>
    <div class="field"><div class="label">Background photo</div><div class="seg">
      <button data-photo="school" ${pressed(!p.photo || p.photo === 'school')}>Packer campus</button>
      <button data-photo="pick" ${pressed(p.photo && p.photo.startsWith('data:'))}>Your photo</button>
      <button data-photo="none" ${pressed(p.photo === 'none')}>None</button></div>
      <input type="file" accept="image/*" id="photoIn" hidden></div>
    <h3 class="set-h">Task list</h3>
    <div class="field"><div class="label">Show on every task</div><div class="toggles">${[['priority', 'Priority', 'How urgent and important it is: due date, grade weight, tomorrow\'s classes'], ['time', 'Time', 'How long it should take. Adds up into each day\'s workload'], ['worth', 'Grade weight', 'The share of your class grade it\'s worth'], ['countdown', 'Test countdown', 'Days until a test']].map(([k, n, d]) => { const on = (p.show || {})[k] !== false; return `<button class="toggle" data-show="${k}" aria-pressed="${on}"><span><b>${n}</b><small>${d}</small></span><i></i></button>`; }).join('')}</div></div>
    <div class="field"><div class="label">Ask "how was it?" after finishing a task</div><div class="seg">
      <button data-ask="1" aria-pressed="${p.askRating !== false}">Ask</button><button data-ask="0" aria-pressed="${p.askRating === false}">Don't ask</button></div>
      <p class="hint" style="margin:8px 0 0">Your answers nudge time estimates for that class, which makes the workload scores closer to reality.${store.snap && Object.keys(store.snap.calibration || {}).length ? ' Right now: ' + Object.entries(store.snap.calibration).map(([k, v]) => `${store.cls(k).short || 'Other'} ${v > 1 ? 'takes you longer' : v < 1 ? 'goes quicker' : 'is on target'} (${v}x)`).join(', ') + '.' : ''}</p></div>
    <div class="field"><div class="label">Checkboxes</div><div class="seg"><button data-chk="square" ${pressed(p.checkShape !== 'round')}>Square</button><button data-chk="round" ${pressed(p.checkShape === 'round')}>Round</button></div></div>
    <h3 class="set-h">Goals</h3>
    <div class="field"><div class="label">Usual target grade</div><div class="seg">${['A', 'A-', 'B+', 'B', 'B-'].map(x => `<button data-tdef="${x}" aria-pressed="${(p.targetDefault || (store.snap && store.snap.target) || 'A') === x}">${x}</button>`).join('')}</div>
      <p class="hint" style="margin:8px 0 0">Used for "what you need" scores and the room-above-target chart. Set a different one for any class in its gradebook.</p></div>
    <h3 class="set-h">Classes</h3>
    <div class="field"><div class="label">What the colors mean</div><ul class="color-key">
      <li><i class="outline"></i><span><b>Maroon outline</b> opens the real thing: the assignment, doc, or grade.</span></li>
      <li><i style="--k:var(--accent)"></i><span><b>Your accent</b> (Packer maroon unless you change it) marks buttons, links, and today.</span></li>
      <li><i style="--k:var(--bad)"></i><span><b>Bright red</b> needs attention: missing work, a test within 2 days, a heavy day.</span></li>
      <li><i style="--k:var(--good)"></i><span><b>Green</b> is done, or a grade going up.</span></li>
      <li><i style="--k:linear-gradient(90deg,#2f7d4f 0 25%,#2b4f9e 0 50%,#a8780a 0 75%,#6b3fa0 0)"></i><span><b>Class colors</b> only tell you which class. Folders use their class color unless you pick one.</span></li></ul></div>
    ${store.snap ? `<div class="field"><div class="label">Class colors</div><div class="class-colors">${store.snap.classes.map(c => { const cur = store.cls(c.id).base; return `<div class="cc"><span class="cc-name"><i class="dot" style="--c:${cur}"></i>${c.short}</span><div class="swatches small">${CLASS_COLORS.map(x => `<button class="swatch" style="--sw:${x}" data-cc="${c.id}" data-col="${x}" aria-pressed="${cur.toLowerCase() === x}" aria-label="${c.short} ${x}"></button>`).join('')}</div></div>`; }).join('')}</div></div>` : ''}
    <h3 class="set-h">Account</h3>
    <div class="field">${store.conn && store.conn.mode === 'gas' ? `<p class="note" style="margin:0">Signed in with your Packer Google account${store.conn.email ? ` (<b>${store.conn.email}</b>)` : ''}. Your data is in a "Pelican Portal Data" sheet in your own Google Drive. Nobody else can see it.</p><a class="btn quiet" href="https://accounts.google.com/AccountChooser?continue=${encodeURIComponent(SCRIPT_URL)}" target="_blank" rel="noopener">Use a different Google account</a>`
      : store.conn && store.conn.mode === 'google' ? `<p class="note" style="margin:0 0 10px">Signed in as <b>${store.conn.email}</b>. Your data is saved in your own Google Drive, hidden from everyone else.</p><button class="btn quiet" data-signout>Sign out on this device</button>`
      : store.conn ? `<p class="note" style="margin:0 0 10px">Connected to your Pelican Portal sheet. Your data lives in your Google account.</p><button class="btn quiet" data-disconnect>Disconnect this phone</button>` : `<p class="note" style="margin:0 0 10px">You're seeing sample data.</p><button class="btn" data-act="setup">Set up with your classes</button>`}</div>
    <div class="row-actions"><button class="btn quiet" data-reset>Reset to ${THEMES[p.theme].name} defaults</button></div>`;
}

export function openLook() {
  const s = sheet('You', body(), { label: 'Profile and settings' });
  const redraw = () => { const b = s.el.querySelector('.sheet-body'); const y = s.el.scrollTop; b.innerHTML = body(); s.el.scrollTop = y; };
  const root = s.el;
  bindProfile(root);
  on(root, 'click', '[data-theme-pick]', (e, b) => { store.savePrefs({ theme: b.dataset.themePick, accent: null, radius: null }); redraw(); });
  on(root, 'click', '[data-mode-pick]', (e, b) => { store.savePrefs({ mode: b.dataset.modePick }); redraw(); });
  on(root, 'click', '[data-accent]', (e, b) => { store.savePrefs({ accent: b.dataset.accent || null }); redraw(); });
  on(root, 'click', '[data-font]', (e, b) => { const f = FONTS.find(x => x[0] === b.dataset.font); store.savePrefs({ font: f[1] }); redraw(); });
  on(root, 'click', '[data-dens]', (e, b) => { const d = DENS.find(x => x[0] === b.dataset.dens); store.savePrefs({ density: d[1] }); redraw(); });
  on(root, 'input', '#rad', (e, i) => store.savePrefs({ radius: +i.value }));
  on(root, 'click', '[data-show]', (e, b) => { const sh = Object.assign({}, store.prefs.show); sh[b.dataset.show] = b.getAttribute('aria-pressed') === 'true' ? false : true; store.savePrefs({ show: sh }); redraw(); });
  on(root, 'click', '[data-ask]', (e, b) => { store.savePrefs({ askRating: b.dataset.ask === '1' }); redraw(); });
  on(root, 'click', '[data-chk]', (e, b) => { store.savePrefs({ checkShape: b.dataset.chk }); redraw(); });
  on(root, 'click', '[data-tdef]', (e, b) => { store.savePrefs({ targetDefault: b.dataset.tdef }); redraw(); });
  on(root, 'click', '[data-signout]', () => import('./setup.js').then(m => m.signOutHere()));
  on(root, 'click', '[data-disconnect]', () => { localStorage.removeItem('pp.conn'); localStorage.removeItem('pp.snap'); location.reload(); });
  on(root, 'click', '[data-cc]', (e, b) => { store.savePrefs({ classColors: Object.assign({}, store.prefs.classColors, { [b.dataset.cc]: b.dataset.col }) }); redraw(); });
  on(root, 'click', '[data-reset]', () => { store.savePrefs({ accent: null, radius: null, density: null, font: null, photo: 'school' }); redraw(); });
  on(root, 'click', '[data-photo]', (e, b) => {
    const v = b.dataset.photo;
    if (v === 'pick') { root.querySelector('#photoIn').click(); return; }
    store.savePrefs({ photo: v }); redraw();
  });
  on(root, 'change', '#photoIn', async (e, inp) => {
    const f = inp.files[0]; if (!f) return;
    const img = await createImageBitmap(f), w = 1200, h = Math.round(img.height * w / img.width);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    store.savePrefs({ photo: c.toDataURL('image/jpeg', .8) }); redraw();
  });
}
