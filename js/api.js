// Talks to the student's Apps Script backend. Mutations are optimistic: the view updates first,
// the call goes out, and the returned snapshot replaces local state. Offline calls wait in a queue.
import { store } from './store.js';

const QKEY = 'pp.queue';
const queue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const saveQ = q => localStorage.setItem(QKEY, JSON.stringify(q));

const google = () => store.conn && store.conn.mode === 'google';
const gas = () => store.conn && store.conn.mode === 'gas';
/** Inside the Packer (Apps Script) page: call the backend directly as the signed-in student. */
function runGas(fn, args) {
  return new Promise((res, rej) => google_script().withSuccessHandler(t => { const j = JSON.parse(t); j.ok ? res(j) : rej(new Error(j.error || 'Request failed')); })
    .withFailureHandler(e => rej(new Error((e && e.message) || 'Couldn\'t reach Google. Check your connection.'))).api(fn, JSON.stringify(args || {})));
}
const google_script = () => window.google.script.run;
let localMod = null;
const L = () => localMod || (localMod = import('./local.js'));

async function post(fn, args) {
  if (store.dev) return { ok: true, result: {}, dev: true };
  if (!store.conn) throw new Error('Not connected');
  if (google()) return (await L()).local(fn, args);
  if (gas()) return runGas(fn, args);
  const r = await fetch(store.conn.u, { method: 'POST', body: JSON.stringify({ key: store.conn.k, fn, args }), redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Request failed');
  return j;
}

let later = null;
/** After a burst of changes, pull one fresh snapshot (the Packer version answers changes without one, to stay fast). */
function refreshSoon() { clearTimeout(later); later = setTimeout(() => refresh(false).catch(() => {}), 2500); }

export async function call(fn, args = {}) {
  try {
    const j = await post(fn, args);
    if (j.snapshot) store.setSnap(j.snapshot);
    else if (j.stale) refreshSoon();
    return j.result;
  } catch (e) {
    if (!google() && !gas() && (!navigator.onLine || e instanceof TypeError)) { const q = queue(); q.push({ fn, args, t: Date.now() }); saveQ(q); return { queued: true }; }
    throw e;
  }
}

export async function refresh(fresh) {
  if (store.dev) return store.snap;
  if (google() && !fresh) {                 // open fast from what's on the device, then fetch new data if signed in and it's been a while
    const m = await L(); const { tokenValid } = await import('./google.js');
    const stale = Date.now() - m.lastFetch() > 30 * 60e3;
    const j = await post(stale && tokenValid() ? 'sync' : 'snapshot', {});
    store.setSnap(j.result); store.stale = stale && !tokenValid();
    return j.result;
  }
  const j = await post('snapshot', { fresh: !!fresh });
  store.stale = false;
  store.setSnap(j.result);
  return j.result;
}

export async function flushQueue() {
  const q = queue(); if (!q.length || !navigator.onLine) return;
  saveQ([]);
  for (const op of q) { try { await post(op.fn, op.args); } catch { const r = queue(); r.push(op); saveQ(r); } }
  await refresh(false).catch(() => {});
}
addEventListener('online', flushQueue);

/** Plain call that returns the result or throws (for setup screens). */
export async function ask(fn, args = {}) { const j = await post(fn, args); return j.result; }
