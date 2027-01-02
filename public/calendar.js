// The Calendar page, at "#calendar": appointments found in their Google Calendar, to put on the Health page, take
// off it again, or leave out. Opened from the Health page and from Settings > Google Tasks.
import { api, esc, ico } from './util.js';
import { AREAS } from './health.js';

let state = { connected: false, found: [], added: [], skipped: [] };
let lookedAt = 0;
let asked = false;

export const foundCount = () => state.found.length;

// Asked for when a page that shows it is drawn, at most every few minutes; `draw` runs when the answer differs.
export function lookInCalendar(draw, now = false) {
  if (now || Date.now() - lookedAt > 3 * 60_000) {
    lookedAt = Date.now();
    api('/api/google/calendar').then((answer) => {
      const changed = !asked || JSON.stringify(answer) !== JSON.stringify(state);
      asked = true;
      state = { found: [], added: [], skipped: [], ...answer };
      if (changed) draw();
    }).catch(() => {});
  }
}

const day = (d) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const line = (a, buttons) => `<li><span class="text"><span class="name">${esc(a.title)}</span><span class="where">${esc(day(a.day))}</span></span>${buttons}</li>`;
const part = (title, list, buttons, none) => `<h3>${title}</h3>${list.length ? `<ul class="rows">${list.map((a) => line(a, buttons(a))).join('')}</ul>` : `<p class="none">${none}</p>`}`;

export function calendarPage() {
  const head = `<a class="back" href="#health">${ico('back')}Health</a><h2>Calendar</h2>`;
  if (!asked) return `${head}<p class="none">Looking in your calendar…</p>`;
  if (!state.connected) return `${head}<p class="none">Google isn't connected yet. Appointments in your Google Calendar can be brought in once it is.</p><a class="btn primary" href="#settings/google">Connect Google</a>`;
  return `${head}
    ${part('Found in your calendar', state.found, (a) => Object.entries(AREAS).map(([area, title]) => `<button type="button" class="btn ${area === a.area ? 'primary' : ''}" data-take="${esc(a.event)}" data-area="${area}" aria-label="Add ${esc(a.title)} to ${title}">${title}</button>`).join('')
      + `<button type="button" class="btn" data-skip="${esc(a.event)}" aria-label="Don't add ${esc(a.title)}">No</button>`, 'Nothing new that looks like an appointment.')}
    ${part('On the Health page', state.added, (a) => `<button type="button" class="btn" data-drop="${a.task}" aria-label="Take ${esc(a.title)} off the Health page">Remove</button>`, 'None yet.')}
    ${state.skipped.length ? part('Left out', state.skipped, (a) => `<button type="button" class="btn" data-again="${esc(a.event)}" aria-label="Offer ${esc(a.title)} again">Offer again</button>`, '') : ''}
    <div class="row"><button type="button" class="btn" data-look>Look again</button><a class="btn" href="#settings/google">Google settings</a></div>
    <p class="hint">Honeydew reads the coming year of your main Google Calendar and picks out what looks like a medical or dental appointment. One that you add follows its event when the day moves. Nothing is changed in your calendar.</p>`;
}

// A tap on the page. zone: the time zone for a new appointment. changed: tasks were added or removed.
export async function calendarTap(e, zone, draw, changed) {
  const b = e.target.closest('[data-take], [data-skip], [data-again], [data-drop], [data-look]');
  if (!b) return;
  if ('look' in b.dataset) { asked = false; draw(); lookInCalendar(draw, true); return; }
  b.disabled = true;
  const { take, skip, again, drop, area } = b.dataset;
  if (drop) await api(`/api/tasks/${drop}`, { method: 'DELETE' });
  else await api('/api/google/calendar', { method: 'POST', json: take ? { event: take, area, zone } : skip ? { event: skip, skip: true } : { event: again, again: true } });
  lookInCalendar(draw, true);
  if (take || drop) await changed();
}
