// The Health page: refills that come round every 30 or 90 days, and appointments, medical and dental.
// Each is a task with an area, so it shows on the Tasks page, the widget and the daily reminder once its day comes.
import { esc, ico } from './util.js';

export const AREAS = { medical: 'Medical', dental: 'Dental' };
// What a new one starts with: its badge, and the words of the form.
export const KINDS = {
  refill: { repeat: 30, icons: { medical: 'pill', dental: 'tooth' }, add: 'Add refill', title: 'Refills', none: 'No refills yet.' },
  visit: { repeat: null, icons: { medical: 'doctor', dental: 'tooth' }, add: 'Add appointment', title: 'Appointments', none: 'No appointment set.' },
};

export const localDay = (time) => new Date(time).toLocaleDateString('en-CA'); // yyyy-mm-dd, here
const daysTo = (time) => Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
const when = (time) => {
  const n = daysTo(time);
  const day = new Date(time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day}, ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`;
};

// open: it needs doing now. Otherwise it waits for its day, or was done and has no day. One line each: a tap opens
// the popup to change its name, day and how often.
const every = (t) => (t.repeat_days ? `every ${t.repeat_days} days` : t.repeat_months ? `every ${t.repeat_months === 1 ? 'month' : `${t.repeat_months} months`}` : '');
function row(t) {
  const refill = !!t.repeat_days;
  const open = !t.done_at;
  const state = [open ? '<strong class="due">Due now</strong>' : t.due_at ? esc(when(t.due_at)) : 'No day set', every(t)].filter(Boolean).join(', ');
  return `<li data-id="${t.id}" class="${open ? 'due' : ''}">
    <button type="button" class="open task" data-act="edit-task" aria-label="Edit ${esc(t.name)}">${t.icon ? `<span class="badge">${ico(`badge-${t.icon}`)}</span>` : ''}<span class="text"><span class="name">${esc(t.name)}</span>
      <span class="where">${state}</span></span></button>
    ${open ? `<button type="button" class="tick" data-act="done" aria-label="${refill ? 'Refilled' : 'Done'}: ${esc(t.name)}" title="${refill ? 'Refilled' : 'Done'}">${ico('tick')}</button>` : ''}
  </li>`;
}

const byDay = (a, b) => (a.done_at ? a.due_at ?? '9' : '0').localeCompare(b.done_at ? b.due_at ?? '9' : '0');

export const healthTasks = (tasks) => tasks.filter((t) => AREAS[t.area]).sort(byDay);

// found: how many appointments in their Google Calendar could be added. They are on the Calendar page (calendar.js),
// and the dashboard says so in words.
export function healthPage(tasks, found = 0) {
  return `<a class="btn cal-link" href="#calendar">${ico('badge-calendar')}Calendar${found ? ` <span class="count">${found}</span>` : ''}</a>` + Object.entries(AREAS).map(([area, title]) => {
    const mine = healthTasks(tasks).filter((t) => t.area === area);
    return `<div class="list-head"><h2>${title}</h2>${Object.entries(KINDS).map(([kind, k]) => `<button type="button" data-add="${area}:${kind}" aria-label="${k.add}: ${title}">+ ${kind === 'refill' ? 'Refill' : 'Appointment'}</button>`).join('')}</div>
      ${mine.length ? `<ul class="rows">${mine.map(row).join('')}</ul>` : '<p class="none">Nothing yet.</p>'}`;
  }).join('') + '<p class="hint">Tap one to change its day or how often it comes round. Each comes up on the Tasks page, the widget and the daily reminder on its day. Everyone in this Honeydew can see them.</p>';
}
