// Talks to the student's Apps Script backend. Mutations are optimistic: the view updates first,
// the call goes out, and the returned snapshot replaces local state. Offline calls wait in a queue.
import { store } from './store.js';

const QKEY = 'pp.queue';
const queue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const saveQ = q => localStorage.setItem(QKEY, JSON.stringify(q));

async function post(fn, args) {
  if (store.dev) return { ok: true, result: {}, dev: true };
  if (!store.conn) throw new Error('Not connected');
  const r = await fetch(store.conn.u, { method: 'POST', body: JSON.stringify({ key: store.conn.k, fn, args }), redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Request failed');
  return j;
}

export async function call(fn, args = {}) {
  try {
    const j = await post(fn, args);
    if (j.snapshot) store.setSnap(j.snapshot);
    return j.result;
  } catch (e) {
    if (!navigator.onLine || e instanceof TypeError) { const q = queue(); q.push({ fn, args, t: Date.now() }); saveQ(q); return { queued: true }; }
    throw e;
  }
}

export async function refresh(fresh) {
  if (store.dev) return store.snap;
  const j = await post('snapshot', { fresh: !!fresh });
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
