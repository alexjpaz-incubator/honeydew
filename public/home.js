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

// scores: [{ name, earned }] while game mode is on, or []. health: the refills and appointments, soonest first.
export function dashboard({ items, lists, tasks, places, looks, listOf, scores, health }) {
  const needed = items.filter((i) => i.needed_at).sort((a, b) => a.needed_at.localeCompare(b.needed_at));
  const todo = tasks.filter((t) => !t.done_at);
  const doneToday = tasks.filter((t) => t.last_done_at && daysAgo(t.last_done_at) === 0);
  const back = tasks.filter((t) => t.done_at && t.due_at).sort((a, b) => a.due_at.localeCompare(b.due_at));
  const lately = tasks.filter((t) => t.last_done_at).sort((a, b) => b.last_done_at.localeCompare(a.last_done_at));
  const at = (list, p) => list.filter((x) => !x.places.length || x.places.includes(p)).length;

  if (!items.length && !tasks.length) return `<p class="empty">${ico('items')}Nothing here yet. Add an item or a task and this page fills in.</p>`;
  return `<div class="tiles">
      ${tile('list', 'list', needed.length, 'to get')}
      ${tile('tasks', 'tasks', todo.length, 'to do')}
      ${tile('tasks', 'check', doneToday.length, 'done today')}
      ${tile('all', 'items', items.length, 'items')}
    </div>
    ${scores.length ? `<a class="scoreboard" href="#tasks">${ico('trophy')}${scores.map((p) => `<span>${esc(p.name)} <strong>${p.earned}</strong></span>`).join('')}</a>` : ''}
    ${block('Places', places.map((p) => line('list', placeIco(looks, p), p, `${at(needed, p)} to get, ${at(todo, p)} to do`, `data-place="${esc(p)}"`)))}
    ${block('Lists', lists.length > 1 ? lists.map((l) => line('list', ico('list'), l.name, `${needed.filter((i) => listOf(i) === l).length} to get`)) : [])}
    ${block('Health', health.slice(0, TOP).map((t) => line('health', badge(t), t.name, !t.done_at ? 'due now' : t.due_at ? ahead(t.due_at) : 'no day set')))}
    ${block('Waiting longest', needed.slice(0, TOP).map((i) => line('list', ico('items'), i.name, `since ${ago(i.needed_at)}`)))}
    ${block('Next to do', todo.slice(0, TOP).map((t) => line('tasks', badge(t), t.name, t.places.join(', '))))}
    ${block('Coming back', back.slice(0, TOP).map((t) => line('tasks', badge(t), t.name, ahead(t.due_at))))}
    ${block('Done lately', lately.slice(0, TOP).map((t) => line('tasks', ico('check'), t.name, `${ago(t.last_done_at)} by ${t.last_done_by}`)))}`;
}
