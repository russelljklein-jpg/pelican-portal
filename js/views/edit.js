// Edit a task, or add one. Same form either way so nothing is learned twice.
import { store } from '../store.js';
import { sheet, close } from '../sheet.js';
import { esc, ymd, DAY, on } from '../util.js';
import { icon } from '../icons.js';
import * as T from '../tasks.js';
import { parseQuickAdd } from '../lib/quickadd.js';
import { startFocus } from './focus.js';

const MINS = [15, 30, 45, 60, 90, 120];
const label = m => m >= 60 ? (m / 60) + 'h' : m + 'm';

function planOptions(cur) {
  const now = store.now(), t = ymd(now), tm = ymd(now + DAY);
  const opts = [['', 'Auto'], [t, 'Today'], [tm, 'Tomorrow'], ['later', 'Not soon']];
  const other = cur && /^\d/.test(cur) && cur !== t && cur !== tm;
  return `<div class="seg" id="ePlan">${opts.map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${!other && (cur || '') === v}">${n}</button>`).join('')}</div>
    <div class="pick-day"><label for="ePlanDay">Or pick a day</label><input class="text-input" type="date" id="ePlanDay" min="${t}" value="${other ? cur : ''}"></div>`;
}

function form(t) {
  const classes = store.snap.classes;
  const mine = !t || /^my_/.test(t.id);
  const mins = t ? t.mins : 30;
  return `<form id="taskForm" autocomplete="off">
    ${t && t.link ? `<a class="btn quiet" style="width:100%;margin-top:4px" href="${esc(t.link)}" target="_blank" rel="noopener">${icon('out')} ${t.source === 'syllabus' ? 'Open the syllabus' : 'Open in Classroom'}</a>` : ''}
    <div class="field"><label for="eLabel">Task</label><input class="text-input" id="eLabel" value="${esc(t ? t.label : '')}" required></div>
    <div class="field"><label for="eCls">Class</label><select class="text-input" id="eCls" ${mine ? '' : 'disabled'}>
      <option value="">No class</option>${classes.map(c => `<option value="${esc(c.id)}" ${t && t.cls === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field two"><div><label for="eDate">Due date</label><input class="text-input" type="date" id="eDate" value="${t && t.due != null ? ymd(t.due) : ''}"></div>
      <div><label for="eTime">Due time</label><input class="text-input" type="time" id="eTime" value="${t ? T.to24(t.time) : ''}"></div></div>
    ${t && t.source === 'classroom' ? '<p class="hint" style="margin:6px 0 0">Changing the date here only changes it in Pelican Portal. Clear it to go back to Classroom\'s date.</p>' : ''}
    <div class="field"><div class="label">When will you do it?</div>${planOptions(t ? t.plan : '')}</div>
    <div class="field"><div class="label">Time it takes</div><div class="seg" id="eMins">${MINS.map(m => `<button type="button" data-v="${m}" aria-pressed="${m === mins}">${label(m)}</button>`).join('')}</div></div>
    <div class="field"><label for="eFolder">Folder</label><input class="text-input" id="eFolder" list="folders" value="${esc(t ? t.folder : '')}" placeholder="None"><datalist id="folders">${[...new Set(store.snap.tasks.map(x => x.folder).filter(Boolean))].map(f => `<option value="${esc(f)}">`).join('')}</datalist></div>
    <div class="field"><label for="eNotes">Notes</label><textarea class="text-input" id="eNotes" rows="2" style="height:auto;padding:10px 12px">${esc(t ? t.notes || '' : '')}</textarea></div>
    <div class="row-actions">
      <button class="btn" type="submit">${t ? 'Save' : 'Add task'}</button>
      ${t && store.snap.today.ids.includes(t.id) && store.snap.today.ids[0] !== t.id ? '<button class="btn quiet" type="button" data-top>Move to top of today</button>' : ''}
      ${t ? `<button class="btn text" type="button" data-remove style="margin-left:auto;color:var(--bad)">${mine ? 'Delete' : 'Hide'}</button>` : ''}
    </div>
  </form>`;
}

function read(root) {
  const v = id => root.querySelector(id).value.trim();
  const pressed = id => root.querySelector(`${id} [aria-pressed="true"]`)?.dataset.v ?? '';
  return { label: v('#eLabel'), cls: v('#eCls'), date: v('#eDate'), time: v('#eTime'), plan: v('#ePlanDay') || pressed('#ePlan'), mins: +pressed('#eMins') || 30, folder: v('#eFolder'), notes: v('#eNotes') };
}

function wire(root, onSubmit) {
  on(root, 'click', '.seg button', (e, b) => { b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); if (b.parentNode.id === 'ePlan') root.querySelector('#ePlanDay').value = ''; });
  on(root, 'change', '#ePlanDay', (e, i) => { if (i.value) root.querySelectorAll('#ePlan button').forEach(x => x.setAttribute('aria-pressed', 'false')); });
  root.querySelector('#taskForm').addEventListener('submit', e => { e.preventDefault(); const o = read(root); if (!o.label) return; onSubmit(o); close(); });
}

export function openEdit(id) {
  const t = store.snap.tasks.find(x => x.id === id); if (!t) return;
  const c = store.cls(t.cls);
  const s = sheet(c.short ? esc(c.short) : 'Task', form(t), { label: 'Edit task' });
  wire(s.el, o => {
    const patch = {}, before = { label: t.label, cls: t.cls, date: t.due != null ? ymd(t.due) : '', time: T.to24(t.time), plan: t.plan || '', mins: t.mins, folder: t.folder || '', notes: t.notes || '' };
    Object.keys(o).forEach(k => { if (String(o[k]) !== String(before[k])) patch[k] = o[k]; });
    if (Object.keys(patch).length) T.update(id, patch);
  });
  s.el.querySelector('[data-top]')?.addEventListener('click', () => { T.moveToTop(id); close(); });
  s.el.querySelector('[data-focus]')?.addEventListener('click', () => { close(); startFocus(id); });
  s.el.querySelector('[data-remove]')?.addEventListener('click', () => { close(); T.hideOrDelete(id); });
}

/** Quick add: one line that fills the form as you type; the form stays editable. */
export function openAdd(defaults = {}) {
  const body = `<div class="field" style="margin-top:4px"><label for="qa">Type it the way you'd say it</label>
      <input class="text-input" id="qa" placeholder="bio lab thurs 3pm 30m #lab" enterkeyhint="done">
      <p class="hint" style="margin:8px 0 0" id="qaHint">Class, day, time, how long, and #folder are picked up automatically.</p></div>
    ${form(null)}`;
  const s = sheet('Add a task', body);
  const root = s.el;
  if (defaults.date) root.querySelector('#eDate').value = defaults.date;
  if (defaults.time) root.querySelector('#eTime').value = defaults.time;
  if (defaults.plan) root.querySelectorAll('#ePlan button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === defaults.plan));
  root.querySelector('#qa').addEventListener('input', e => {
    const p = parseQuickAdd(e.target.value, store.snap.classes, store.now());
    root.querySelector('#eLabel').value = p.label === e.target.value.trim() && !p.found.length ? e.target.value : p.label;
    if (p.cls) root.querySelector('#eCls').value = p.cls;
    root.querySelector('#eDate').value = p.date || defaults.date || ''; root.querySelector('#eTime').value = p.time || defaults.time || '';
    if (p.folder) root.querySelector('#eFolder').value = p.folder;
    if (p.mins) root.querySelectorAll('#eMins button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === MINS.reduce((a, m) => Math.abs(m - p.mins) < Math.abs(a - p.mins) ? m : a)));
    const names = { class: 'class', date: 'day', time: 'time', mins: 'length', folder: 'folder' };
    root.querySelector('#qaHint').textContent = p.found.length ? 'Picked up: ' + p.found.map(f => names[f]).join(', ') + '. Check below and add.' : 'Class, day, time, how long, and #folder are picked up automatically.';
  });
  root.querySelector('#qa').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); root.querySelector('#taskForm').requestSubmit(); } });
  wire(root, o => T.add(defaults.block ? Object.assign(o, { block: o.time && o.date ? new Date(o.date + 'T' + o.time).getTime() : defaults.block }) : o));
  setTimeout(() => root.querySelector('#qa').focus(), 350);
}
