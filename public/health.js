// The Health page: refills that come round every 30 or 90 days, and appointments, medical and dental.
// Each is a task with an area, so it shows on the Tasks page, the widget and the daily reminder once its day comes.
import { esc, ico } from './util.js';

export const AREAS = { medical: 'Medical', dental: 'Dental' };
// What a new one starts with: its badge, and the words of the form.
export const KINDS = {
  refill: { repeat: 30, icons: { medical: 'pill', dental: 'tooth' }, add: 'Add refill', title: 'Refills', none: 'No refills yet.' },
  visit: { repeat: null, icons: { medical: 'doctor', dental: 'tooth' }, add: 'Add appointment', title: 'Appointments', none: 'No appointment set.' },
};
const ROTATIONS = [30, 90];

export const localDay = (time) => new Date(time).toLocaleDateString('en-CA'); // yyyy-mm-dd, here
const daysTo = (time) => Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
const when = (time) => {
  const n = daysTo(time);
  const day = new Date(time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day}, ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`;
};

// open: it needs doing now. Otherwise it waits for its day, or was done and has no day.
function row(t) {
  const refill = !!t.repeat_days;
  const open = !t.done_at;
  const state = `${open ? '<strong class="due">Due now</strong>' : t.due_at ? esc(when(t.due_at)) : 'No day set'}${t.repeat_months ? `, every ${t.repeat_months === 1 ? 'month' : `${t.repeat_months} months`}` : ''}`;
  return `<li data-id="${t.id}" class="${open ? 'due' : ''}">
    <button type="button" class="open task" data-act="edit-task" aria-label="Edit ${esc(t.name)}">${t.icon ? `<span class="badge">${ico(`badge-${t.icon}`)}</span>` : ''}<span><span class="name">${esc(t.name)}</span>
      <span class="where">${state}</span></span></button>
    ${open ? `<button type="button" class="btn primary" data-act="done" aria-label="${refill ? 'Refilled' : 'Done'}: ${esc(t.name)}">${refill ? 'Refilled' : 'Done'}</button>` : ''}
    <div class="plan">
      ${refill ? `<span class="chips" role="group" aria-label="How often ${esc(t.name)} is refilled">${[...new Set([...ROTATIONS, t.repeat_days])].sort((a, b) => a - b).map((n) => `<button type="button" class="chip" data-rotation="${n}" aria-pressed="${n === t.repeat_days}">${n} days</button>`).join('')}</span>` : ''}
      <label>${refill ? 'Next' : 'On'} <input type="date" data-day value="${!open && t.due_at ? localDay(t.due_at) : ''}" aria-label="${refill ? 'Next refill of' : 'Day of'} ${esc(t.name)}"></label>
    </div>
  </li>`;
}

const byDay = (a, b) => (a.done_at ? a.due_at ?? '9' : '0').localeCompare(b.done_at ? b.due_at ?? '9' : '0');

export const healthTasks = (tasks) => tasks.filter((t) => AREAS[t.area]).sort(byDay);

// found: appointments seen in their Google Calendar that aren't here yet, [{ event, title, day, area }].
const offers = (found) => (found.length ? `<h2>From your Google Calendar</h2><ul class="rows offers">${found.map((a) => `<li>
    <span class="text"><span class="name">${esc(a.title)}</span><span class="where">${esc(when(`${a.day}T12:00`))}</span></span>
    ${Object.entries(AREAS).map(([area, title]) => `<button type="button" class="btn ${area === a.area ? 'primary' : ''}" data-take="${esc(a.event)}" data-area="${area}" aria-label="Add ${esc(a.title)} to ${title}">${title}</button>`).join('')}
    <button type="button" class="btn" data-skip="${esc(a.event)}" aria-label="Don't add ${esc(a.title)}">No</button>
  </li>`).join('')}</ul>` : '');

export function healthPage(tasks, found = []) {
  return offers(found) + Object.entries(AREAS).map(([area, title]) => {
    const mine = healthTasks(tasks).filter((t) => t.area === area);
    return `<h2>${title}</h2>${Object.entries(KINDS).map(([kind, k]) => {
      const list = mine.filter((t) => !!t.repeat_days === (kind === 'refill'));
      return `<div class="list-head"><h3>${k.title}</h3><button type="button" data-add="${area}:${kind}">${k.add}</button></div>
        ${list.length ? `<ul class="rows">${list.map(row).join('')}</ul>` : `<p class="none">${k.none}</p>`}`;
    }).join('')}`;
  }).join('') + '<p class="hint">Each one comes up on the Tasks page, the widget and the daily reminder on its day. An appointment can come round every few months: open it and set Repeats. Everyone in this Honeydew can see them.</p>';
}
