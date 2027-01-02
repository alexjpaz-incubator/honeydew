// The dashboard behind the melon: what is left, where, and what happened lately. Everything on it leads to
// the page that shows more.
import { placeIco } from './places.js';
import { esc, ico } from './util.js';

const day = (time) => new Date(time).setHours(0, 0, 0, 0);
const daysAgo = (time) => Math.round((day(Date.now()) - day(time)) / 864e5);
const ago = (time) => { const n = daysAgo(time); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
const ahead = (time) => { const n = -daysAgo(time); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };

const tile = (to, icon, n, label) => `<a class="tile" href="#${to}">${ico(icon)}<strong>${n}</strong><span>${label}</span></a>`;
const line = (to, lead, name, note, data = '') => `<a href="#${to}" ${data}>${lead}<span class="text"><span class="name">${esc(name)}</span></span><span class="where">${esc(note)}</span></a>`;
const block = (title, rows) => (rows.length ? `<h3>${title}</h3><div class="rows">${rows.join('')}</div>` : '');
const badge = (t) => (t.icon ? `<span class="badge">${ico(`badge-${t.icon}`)}</span>` : ico('tasks'));
const TOP = 4;

// ---------- the calendar ----------

const localDay = (time) => new Date(time).toLocaleDateString('en-CA'); // yyyy-mm-dd, here
let month = 0; // months from this one
let picked = ''; // the day whose tasks are listed, as yyyy-mm-dd; today until one is tapped

// A task's day: the one it waits for or came up on. A task without one that needs doing counts for today.
const dayOf = (t, today) => (t.due_at ? (t.done_at ? localDay(t.due_at) : localDay(t.due_at) < today ? today : localDay(t.due_at)) : t.done_at ? '' : today);

// A tap on the calendar: another month, or a day. Answers whether it was one, so the page is drawn again.
export function calendarTap(e) {
  const step = e.target.closest('[data-month]')?.dataset.month;
  const day = e.target.closest('[data-day]')?.dataset.day;
  if (step) { month = step === '0' ? 0 : month + Number(step); picked = ''; }
  if (day) picked = day;
  return !!(step || day);
}

// One month as a grid, a dot on each day that has something (up to three), and the chosen day's tasks under it.
function calendar(tasks) {
  const today = localDay(Date.now());
  const first = new Date(new Date().getFullYear(), new Date().getMonth() + month, 1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const on = new Map();
  for (const t of tasks) {
    const day = dayOf(t, today);
    if (day) on.set(day, [...(on.get(day) ?? []), t]);
  }
  const key = (d) => localDay(new Date(first.getFullYear(), first.getMonth(), d));
  const chosen = picked || (month === 0 ? today : '');
  const names = [...Array(7)].map((_, i) => new Date(2023, 0, i + 1).toLocaleDateString(undefined, { weekday: 'narrow' })); // 1 Jan 2023 was a Sunday
  const cells = [...Array(first.getDay())].map(() => '<span></span>').concat([...Array(days)].map((_, i) => {
    const day = key(i + 1);
    const list = on.get(day) ?? [];
    const label = `${new Date(first.getFullYear(), first.getMonth(), i + 1).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${list.length ? `${list.length} to do` : 'nothing'}`;
    return `<button type="button" data-day="${day}" class="${day === today ? 'today' : ''}${day < today ? ' past' : ''}" aria-pressed="${day === chosen}" aria-label="${label}">${i + 1}<span class="dots">${list.slice(0, 3).map((t) => `<i class="${t.area ? 'health' : ''}"></i>`).join('')}</span></button>`;
  }));
  const list = on.get(chosen) ?? [];
  return `<div class="cal">
      <div class="cal-head">
        <button type="button" data-month="-1" aria-label="The month before">${ico('back')}</button>
        <button type="button" data-month="0" class="cal-title">${first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</button>
        <button type="button" data-month="1" aria-label="The month after">${ico('next')}</button>
      </div>
      <div class="cal-grid" role="group" aria-label="Days">${names.map((n) => `<b aria-hidden="true">${n}</b>`).join('')}${cells.join('')}</div>
    </div>
    ${chosen ? `<div class="rows">${list.length ? list.map((t) => line(t.area ? 'health' : 'tasks', badge(t), t.name, t.done_at ? 'waiting' : chosen === today ? 'to do' : '')).join('')
    : `<p class="none">Nothing on ${chosen === today ? 'today' : new Date(`${chosen}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}.</p>`}</div>` : ''}`;
}

// scores: [{ name, earned }] while game mode is on, or []. health: the refills and appointments, soonest first.
// found: how many appointments in their Google Calendar wait to be added (calendar.js).
export function dashboard({ items, lists, tasks, places, looks, listOf, scores, health, found = 0 }) {
  const needed = items.filter((i) => i.needed_at).sort((a, b) => a.needed_at.localeCompare(b.needed_at));
  const todo = tasks.filter((t) => !t.done_at);
  const doneToday = tasks.filter((t) => t.last_done_at && daysAgo(t.last_done_at) === 0);
  const back = tasks.filter((t) => t.done_at && t.due_at).sort((a, b) => a.due_at.localeCompare(b.due_at));
  const lately = tasks.filter((t) => t.last_done_at).sort((a, b) => b.last_done_at.localeCompare(a.last_done_at));
  const at = (list, p) => list.filter((x) => !x.places.length || x.places.includes(p)).length;

  if (!items.length && !tasks.length && !found) return `<p class="empty">${ico('items')}Nothing here yet. Add an item or a task and this page fills in.</p>`;
  return `${found ? `<a class="btn primary cal-link" href="#calendar">${ico('badge-calendar')}${found} in your calendar to add</a>` : ''}<div class="tiles">
      ${tile('list', 'list', needed.length, 'to get')}
      ${tile('tasks', 'tasks', todo.length, 'to do')}
      ${tile('tasks', 'check', doneToday.length, 'done today')}
      ${tile('all', 'items', items.length, 'items')}
    </div>
    ${calendar(tasks)}
    ${scores.length ? `<a class="scoreboard" href="#tasks">${ico('trophy')}${scores.map((p) => `<span>${esc(p.name)} <strong>${p.earned}</strong></span>`).join('')}</a>` : ''}
    ${block('Places', places.map((p) => line('list', placeIco(looks, p), p, `${at(needed, p)} to get, ${at(todo, p)} to do`, `data-place="${esc(p)}"`)))}
    ${block('Lists', lists.length > 1 ? lists.map((l) => line('list', ico('list'), l.name, `${needed.filter((i) => listOf(i) === l).length} to get`)) : [])}
    ${block('Health', health.slice(0, TOP).map((t) => line('health', badge(t), t.name, !t.done_at ? 'due now' : t.due_at ? ahead(t.due_at) : 'no day set')))}
    ${block('Waiting longest', needed.slice(0, TOP).map((i) => line('list', ico('items'), i.name, `since ${ago(i.needed_at)}`)))}
    ${block('Next to do', todo.slice(0, TOP).map((t) => line('tasks', badge(t), t.name, t.places.join(', '))))}
    ${block('Coming back', back.slice(0, TOP).map((t) => line('tasks', badge(t), t.name, ahead(t.due_at))))}
    ${block('Done lately', lately.slice(0, TOP).map((t) => line('tasks', ico('check'), t.name, `${ago(t.last_done_at)} by ${t.last_done_by}`)))}`;
}
