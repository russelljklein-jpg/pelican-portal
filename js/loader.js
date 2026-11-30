// One loading screen for everything slow: opening the app, finishing setup, a full refresh.
// The icon, a progress line, and a short note on what's happening right now.
const A = () => window.PP_BASE || '';
let timer = null;

function fill(el) {
  if (el.querySelector('.ld-icon')) return;
  el.innerHTML = `<div class="ld"><span class="ld-icon" style="background-image:url(${A()}img/icon-192.png)"></span>
    <span class="ld-name">Pelican Portal</span><span class="ld-bar"><i></i></span><span class="ld-msg" aria-live="polite"></span></div>`;
}
function cycle(el, msgs) {
  clearInterval(timer); let i = 0;
  const m = el.querySelector('.ld-msg'); if (!m || !msgs || !msgs.length) return;
  const set = t => { m.classList.remove('in'); setTimeout(() => { m.textContent = t; m.classList.add('in'); }, 180); };
  set(msgs[0]);
  timer = setInterval(() => { i = Math.min(i + 1, msgs.length - 1); set(msgs[i]); if (i === msgs.length - 1) clearInterval(timer); }, 2200);
}

/** Dress up the boot splash and start its status notes (only seen if loading takes a while). */
export function splashStatus(msgs) {
  const el = document.getElementById('splash'); if (!el) return;
  fill(el); setTimeout(() => cycle(el, msgs), 900);
}

/** Cover the app while something slow runs. Returns hide(). */
export function showLoader(msgs) {
  const el = document.createElement('div'); el.className = 'splash'; el.id = 'loader';
  document.body.append(el); fill(el); cycle(el, msgs);
  return () => { clearInterval(timer); el.classList.add('out'); setTimeout(() => el.remove(), 450); };
}
