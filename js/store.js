// App state: the latest snapshot, your look preferences, and the connection to your backend.

const LS = {
  get(k, d) { try { const v = localStorage.getItem('pp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pp.' + k, JSON.stringify(v)); } catch {} },
};

// Class colors: light set validated on white, dark set validated on near-black (dataviz palette checks).
export const CLASS_LIGHT = ['#2f7d4f', '#2b4f9e', '#a8780a', '#b3253b', '#c56a1d', '#6b3fa0', '#008f9e', '#7a1a30', '#4d6b2a'];
export const CLASS_DARK = ['#3ea866', '#5f8ff0', '#b8890c', '#e2477e', '#d9741c', '#9d78e6', '#13a3a8', '#c4466a', '#8fb24e'];
export function classColor(c) {
  if (document.documentElement.dataset.mode !== 'dark') return c;
  const i = CLASS_LIGHT.indexOf(String(c).toLowerCase());
  return i >= 0 ? CLASS_DARK[i] : `color-mix(in oklab, ${c} 70%, white)`;
}

export const THEMES = {
  classic: { name: 'Classic', blurb: 'The school photo, serif headings, Packer maroon.', accent: '#7a1a30' },
  glass: { name: 'Glass', blurb: 'Frosted layers over a soft color photo.', accent: '#8c1d3a' },
  data: { name: 'Data', blurb: 'Dense tables, more on screen, quiet color.', accent: '#2252c9' },
  bold: { name: 'Bold', blurb: 'Big condensed type and solid color blocks.', accent: '#9e1631' },
};

const DEFAULT_PREFS = { checkShape: 'square', targets: {}, targetDefault: null, classColors: {}, filters: [], show: {}, askRating: true, theme: 'bold', mode: 'auto', accent: null, radius: null, density: null, font: null, photo: 'school', hints: {}, lastSeen: 0 };

/** Semester from a Classroom name: "…Literature_S1-- (26-27)" -> 'S1'. */
export function semOf(n) {
  n = String(n || '');
  if (/(^|[_\s-])S1(?![a-z0-9])|semester\s*1|\bfall\b/i.test(n)) return 'S1';
  if (/(^|[_\s-])S2(?![a-z0-9])|semester\s*2|\bspring\b/i.test(n)) return 'S2';
  return '';
}
/** Readable class name without Packer's section codes: "196-1: Adv-Eng: Modern Journeys_S2-- (26-27)" -> "Modern Journeys". */
export function cleanName(n) {
  const out = String(n || '')
    .replace(/^\s*[\w-]*\d[\w-]*\s*:\s*/, '')
    .replace(/^\s*[A-Za-z]{2,5}-[A-Za-z]{2,6}\s*:\s*/, '')
    .replace(/\(\s*\d{2,4}\s*-\s*\d{2,4}\s*\)/g, '')
    .replace(/[_\s-]+S[12](?![A-Za-z0-9])/g, '')
    .replace(/--+/g, ' ').replace(/[_]+/g, ' ')
    .replace(/^\s*[A-H]\s*-\s*Band\s+/i, '').replace(/^\s*[A-H]\s*-\s+/, '').replace(/\s+[A-H]\s*band\b/i, '')
    .replace(/\s+/g, ' ').trim();
  return out || String(n || '');
}

let prefTimer = null;
function pushPrefs(wait = 1500) {
  clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    if (store.dev || !store.conn) return;
    import('./api.js').then(m => m.ask('prefs.save', { prefs: store.prefs })).catch(() => {});
  }, wait);
}

export const store = {
  snap: null,
  prefs: Object.assign({}, DEFAULT_PREFS, LS.get('prefs', {})),
  conn: LS.get('conn', null),           // { u: backend url, k: key }
  dev: false,
  devNow: null,
  listeners: new Set(),

  now() { return this.devNow ?? Date.now(); },
  setSnap(s) { this.snap = s; if (!this.dev) LS.set('snap', s); this.emit(); },
  /** Save without redrawing (for things the page already shows, like a group you just collapsed). */
  savePrefsQuiet(p) { Object.assign(this.prefs, p, { _t: Date.now() }); LS.set('prefs', this.prefs); pushPrefs(); },
  savePrefs(p) { Object.assign(this.prefs, p, { _t: Date.now() }); LS.set('prefs', this.prefs); applyLook(); this.emit(); pushPrefs(); },
  /** Your look, colors and layout choices are kept in your account too, so they survive the browser clearing its storage
   *  and follow you to other devices. Newest copy wins. */
  mergePrefs(remote) {
    if (remote && (remote._t || 0) > (this.prefs._t || 0)) {
      this.prefs = Object.assign({}, DEFAULT_PREFS, remote); LS.set('prefs', this.prefs); applyLook(); this.emit();
    } else if (!remote || (this.prefs._t || 0) > (remote._t || 0) || !this.prefs._t) { if (!this.prefs._t) this.prefs._t = 1; pushPrefs(0); }
  },
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit() { this.listeners.forEach(f => f()); },
  cls(id) {
    const all = this.snap?.classes || [], c = all.find(c => c.id === id); if (!c) return { id, short: '', name: '', color: 'var(--ink-3)' };
    const mine = this.prefs.classColors && this.prefs.classColors[id];
    const sem = semOf(c.name), twin = sem && all.some(x => x.id !== c.id && x.short === c.short);
    return Object.assign({}, c, { color: classColor(mine || c.color), base: mine || c.color, name: cleanName(c.name), sem, short: twin ? c.short + ' ' + sem : c.short });
  },
  /** Target letter for a class: your per-class choice, else your default, else what setup saved, else A. */
  target(id) {
    const c = (this.snap?.classes || []).find(x => x.id === id) || {};
    return (this.prefs.targets || {})[id] || c.target || this.prefs.targetDefault || this.snap?.target || 'A';
  },
  /** Lowest % that rounds to that letter (A = 92.5 when the cutoff is 93). */
  targetPct(letter) { const r = (this.snap?.scale || []).find(x => x[0] === letter); return r ? r[1] - 0.5 : 92.5; },
  hintSeen(k) { return !!this.prefs.hints[k]; },
  dismissHint(k) { this.savePrefs({ hints: Object.assign({}, this.prefs.hints, { [k]: 1 }) }); },
  cachedSnap() { return LS.get('snap', null); },
};

/** Apply theme + customizations to <html>. Safe to call any time. */
export function applyLook() {
  const p = store.prefs, root = document.documentElement;
  const dark = p.mode === 'dark' || (p.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.look = p.theme in THEMES ? p.theme : 'classic';
  root.dataset.mode = dark ? 'dark' : 'light';
  const set = (k, v) => v == null ? root.style.removeProperty(k) : root.style.setProperty(k, v);
  set('--accent', p.accent && !dark ? p.accent : p.accent && dark ? `color-mix(in oklab, ${p.accent} 55%, white)` : null);
  set('--radius', p.radius == null ? null : p.radius + 'px');
  set('--check-r', p.checkShape === 'round' ? '50%' : null);
  set('--density', p.density);
  set('--font-display', p.font);
  const photo = p.photo === 'none' ? 'none' : p.photo && p.photo.startsWith('data:') ? `url(${p.photo})` : null;
  set('--photo', photo); set('--photo-color', photo);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue(root.dataset.look === 'bold' ? '--accent' : '--bg').trim() || '#000';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => store.prefs.mode === 'auto' && applyLook());
