// Bring scores in from a link: ...?import=<base64 JSON>. Used to move data over from the old Grade Calculator.
// Shows exactly what will be added and adds nothing until you tap Add.
import { store, cleanName } from './store.js';
import { sheet, close } from './sheet.js';
import { esc } from './util.js';
import { toast } from './toast.js';
import { call, ask } from './api.js';

async function params() {
  if (window.PP_HOST === 'gas' && window.google && google.script && google.script.url) return new Promise(r => google.script.url.getLocation(l => r(l.parameter || {})));
  return Object.fromEntries(new URLSearchParams(location.search));
}
const decode = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));

/** Which of your classes a word like "bio", "spanish", "english" or "video" means. */
function findClass(key) {
  const cs = (store.snap && store.snap.classes) || [], k = key.toLowerCase();
  const by = f => cs.find(f);
  if (k === 'bio') return by(c => c.config && c.config.standards && c.config.standards.preset === 'packer-bio') || by(c => /bio/i.test(c.name));
  if (k === 'spanish' || k === 'language') return by(c => c.config && c.config.standards && /packer-(language|spanish)/.test(c.config.standards.preset)) || by(c => /spanish|french|latin|chinese/i.test(c.name));
  return by(c => new RegExp(k, 'i').test(cleanName(c.name)) && !/_S2|S2\b/.test(c.name)) || by(c => new RegExp(k, 'i').test(c.name));
}

export async function checkImport() {
  const p = await params(); if (!p.import || store.dev) return;
  let d; try { d = decode(p.import); } catch { return; }
  const have = new Set(); ((store.snap && store.snap.classes) || []).forEach(c => (c.rows || []).forEach(r => have.add(c.id + '|' + String(r.a).toLowerCase() + '|' + r.key)));
  const scores = (d.scores || []).map(x => Object.assign({}, x, { c: findClass(x.cls) })).filter(x => x.c && !have.has(x.c.id + '|' + x.a.toLowerCase() + '|' + x.sk));
  const letters = Object.entries(d.letters || {}).map(([k, v]) => ({ c: findClass(k), v })).filter(x => x.c && x.c.letter !== x.v);
  const gpa = d.priorGpa;
  if (!scores.length && !letters.length && !gpa) { toast('Those scores are already in.'); return; }
  const sh = sheet('Bring in your scores', `<p class="note">From your old Grade Calculator. Nothing is added until you tap Add.</p>
    ${scores.length ? `<h3 class="set-h">Scores (${scores.length})</h3><div class="glist">${scores.map(x => `<div class="g"><span class="g-t">${esc(x.a)}<small>${esc(x.c.short)}, ${esc(x.sk)}, ${esc(x.d)}</small></span><span class="g-s"><b>${esc(x.v)}</b></span></div>`).join('')}</div>` : ''}
    ${letters.length ? `<h3 class="set-h">Letters</h3><div class="glist">${letters.map(x => `<div class="g"><span class="g-t">${esc(cleanName(x.c.name))}</span><span class="g-s"><b>${esc(x.v)}</b></span></div>`).join('')}</div>` : ''}
    ${gpa ? `<h3 class="set-h">Before this year</h3><p class="note">GPA ${gpa.gpa.toFixed(2)} over ${gpa.credits} classes</p>` : ''}
    <div class="row-actions"><button class="btn" data-go>Add ${scores.length + letters.length + (gpa ? 1 : 0)} things</button></div>`);
  sh.el.querySelector('[data-go]').onclick = async e => {
    const b = e.currentTarget; b.classList.add('busy');
    try {
      for (let i = 0; i < scores.length; i++) {
        const x = scores[i]; b.textContent = `Adding ${i + 1} of ${scores.length}…`;
        await call('score.set', { cls: x.c.id, assessment: x.a, date: x.d, skill: x.sk, value: x.v });
      }
      if (letters.length || gpa) {
        b.textContent = 'Saving…';
        const cur = await ask('settings.get'), patch = {};
        if (letters.length) patch.classes = cur.classes.map(c => { const l = letters.find(x => x.c.id === c.id); return l ? Object.assign({}, c, { manualLetter: l.v }) : c; });
        if (gpa) patch.priorGpa = gpa;
        await call('settings.save', { patch });
      }
      close(); toast('All added.');
    } catch (err) { toast('Stopped: ' + err.message); b.classList.remove('busy'); b.textContent = 'Try again'; }
  };
}
