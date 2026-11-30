// Getting a student set up: their own backend copy (data stays in their Google account), then their classes.
import { store, applyLook } from '../store.js';
import { sheet, close } from '../sheet.js';
import { esc, on } from '../util.js';
import { toast } from '../toast.js';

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
  sheet('Set up Pelican Portal', `
    <p class="note">Pelican Portal runs on your own copy, inside your Packer Google account. Your grades never go anywhere else, and nobody else can see them.</p>
    <ol class="steps">
      <li><span><b>Copy the Pelican Portal sheet.</b> <a href="${TEMPLATE_URL}" target="_blank" rel="noopener">Open the template</a> and choose Make a copy.</span></li>
      <li><span><b>In your copy, choose Pelican Portal, then 1. Set up.</b> Google asks you to allow access to Classroom, Calendar and Docs. That's what lets it read your assignments, grades and schedule.</span></li>
      <li><span><b>Choose Extensions, then Apps Script, then Deploy, then New deployment.</b> Pick Web app. Set Execute as to Me and Who has access to Anyone, then Deploy. "Anyone" only means the app can reach it; it still needs your private key.</span></li>
      <li><span><b>Back in the sheet, choose Pelican Portal, then 2. Connect phone.</b> Tap Email it to me, then open that email on your phone.</span></li>
      <li><span><b>On your phone, tap Share, then Add to Home Screen.</b> That makes it an app with its own icon that works offline.</span></li>
    </ol>
    <div class="field"><label for="cl">Or paste your connect link here</label><input class="text-input" id="cl" placeholder="https://…#connect=…"></div>
    <div class="row-actions"><button class="btn" data-go>Connect</button></div>`);
  const el = document.querySelector('.sheet');
  el.querySelector('[data-go]').onclick = () => { const v = el.querySelector('#cl').value.trim(); if (readConnectLink(v.slice(v.indexOf('#')))) { close(); location.reload(); } };
}

/** After connecting: confirm classes, how each is graded, and targets. */
export async function openClassWizard(api) {
  let list = [];
  try { list = await api('setup.courses'); } catch (e) { toast('Couldn\'t load your classes: ' + e.message); return; }
  const types = [['weighted', 'Weighted categories'], ['points', 'Total points'], ['standards:packer-language', 'World Language dept. standards (all languages)'], ['standards:packer-bio', 'Bio dept. standards'], ['standards:average', 'Other standards (average of levels)'], ['letter', 'Letter from teacher']];
  const letters = ['A', 'A-', 'B+', 'B', 'B-', 'C+'];
  sheet('Your classes', `<p class="note">We found these in Google Classroom. Turn off anything that isn't a class, and check how each one is graded.</p>
    <div class="field"><div class="label">Usual target grade</div><div class="seg" id="tg">${letters.map(l => `<button data-v="${l}" aria-pressed="${l === 'A'}">${l}</button>`).join('')}</div></div>
    <div class="field">${list.map((c, i) => `<div class="setup-class" data-i="${i}">
      <label class="row1"><input type="checkbox" ${c.include ? 'checked' : ''}><span>${esc(c.name)}</span></label>
      <div class="two"><input class="text-input" value="${esc(c.short)}" aria-label="Short name"><select class="text-input" aria-label="How it's graded">${types.map(([v, n]) => `<option value="${v}" ${(c.type === 'standards' ? 'standards:' + (c.standards.preset === 'packer-spanish' ? 'packer-language' : c.standards.preset) : c.type) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${c.detectedCategories && c.detectedCategories.length ? `<p class="note" style="margin:0">Categories from Classroom: ${c.detectedCategories.map(x => esc(x.name) + (x.weight ? ' ' + Math.round(x.weight * 100) + '%' : '')).join(', ')}</p>` : ''}
    </div>`).join('')}</div>
    <div class="row-actions"><button class="btn" data-finish>Finish setup</button></div>`);
  const el = document.querySelector('.sheet');
  on(el, 'click', '#tg button', (e, b) => el.querySelectorAll('#tg button').forEach(x => x.setAttribute('aria-pressed', x === b)));
  el.querySelector('[data-finish]').onclick = async () => {
    const classes = [...el.querySelectorAll('.setup-class')].map(box => {
      const c = list[+box.dataset.i], [type, preset] = box.querySelector('select').value.split(':');
      return Object.assign({}, c, { include: box.querySelector('input[type=checkbox]').checked, short: box.querySelector('.two input').value.trim() || c.short, type, standards: preset ? { preset } : null });
    });
    const target = el.querySelector('#tg [aria-pressed="true"]').dataset.v;
    el.querySelector('[data-finish]').textContent = 'Setting up…';
    try { await api('setup.finish', { classes, target }); close(); toast('All set. Your classes are loading.'); location.reload(); }
    catch (e) { toast('Setup failed: ' + e.message); el.querySelector('[data-finish]').textContent = 'Try again'; }
  };
}
