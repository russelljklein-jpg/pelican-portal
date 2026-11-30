// Focus: a full-screen timer for one task. When you finish, the real time teaches the estimates.
import { store } from '../store.js';
import { esc, mins } from '../util.js';
import * as T from '../tasks.js';

let el = null, started = 0, paused = 0, pausedAt = 0, tick = 0;
const KEY = 'pp.focus';
export function startFocus(id) {
  const t = store.snap.tasks.find(x => x.id === id); if (!t) return;
  started = Date.now(); paused = 0; pausedAt = 0;
  try { localStorage.setItem(KEY, JSON.stringify({ id, started })); } catch {}
  show(t);
}
export function resumeFocus() {
  let f; try { f = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  const t = f && store.snap?.tasks.find(x => x.id === f.id && !x.done);
  if (t) { started = f.started; paused = f.paused || 0; show(t); }
}
function show(t) {
  el?.remove();
  const c = store.cls(t.cls);
  el = document.createElement('section'); el.className = 'focus'; el.setAttribute('aria-label', 'Focus timer');
  el.style.setProperty('--c', c.color);
  el.innerHTML = `<div class="focus-in">
    <p class="focus-cls"><i class="dot"></i>${esc(c.short || 'Task')}</p>
    <h2>${esc(t.label)}</h2>
    <div class="focus-clock" aria-live="off">0:00</div>
    <div class="focus-est"><span class="focus-bar"><i></i></span><small>Estimate ${mins(t.mins)}</small></div>
    <div class="focus-acts"><button class="btn big" data-done>I'm done</button><button class="btn quiet" data-pause>Pause</button><button class="btn text" data-stop>Stop without saving</button></div>
  </div>`;
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  const clock = el.querySelector('.focus-clock'), bar = el.querySelector('.focus-bar i');
  const elapsed = () => (pausedAt ? pausedAt : Date.now()) - started - paused;
  const draw = () => { const s = Math.floor(elapsed() / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    clock.textContent = (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
    const r = elapsed() / (t.mins * 60000); bar.style.width = Math.min(100, r * 100) + '%'; bar.classList.toggle('over', r > 1); };
  clearInterval(tick); tick = setInterval(draw, 500); draw();
  el.querySelector('[data-pause]').onclick = e => {
    if (pausedAt) { paused += Date.now() - pausedAt; pausedAt = 0; e.target.textContent = 'Pause'; }
    else { pausedAt = Date.now(); e.target.textContent = 'Resume'; }
    try { localStorage.setItem(KEY, JSON.stringify({ id: t.id, started, paused })); } catch {}
  };
  el.querySelector('[data-done]').onclick = () => { const m = Math.max(1, Math.round(elapsed() / 60000)); end(); T.finishTimed(t.id, m); };
  el.querySelector('[data-stop]').onclick = end;
}
function end() { clearInterval(tick); try { localStorage.removeItem(KEY); } catch {} if (!el) return; const e = el; el = null; e.classList.remove('in'); setTimeout(() => e.remove(), 350); }
