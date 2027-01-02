// The page behind the bell, at "#activity": what people here did and the notifications that were sent, newest first.
// The bell shows a dot while there is something from someone else that this device hasn't shown yet.
import { api, esc, ico } from './util.js';

let lines = null; // [{ id, who, mine, verb, what, hash, at }], or null before the first answer
let space = null;
const key = () => `honeydew-seen-${space}`;
const seen = () => Number(localStorage.getItem(key()) ?? 0);

const ICONS = { did: 'check', 'ticked off': 'check', 'added a task': 'tasks', 'added to the list': 'list', 'nudged you': 'badge-bell' };
function ago(at) {
  const min = Math.round((Date.now() - Date.parse(at)) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const unread = () => (lines ?? []).filter((l) => !l.mine && l.id > seen()).length;

// id: the space being shown. Asked with every load of the lists, so the dot is as fresh as they are.
export async function loadActivity(id) {
  space = id;
  try { ({ activity: lines } = await api('/api/activity')); } catch { /* offline: keep what there is */ }
}

// Drawing the page counts as having seen it. New lines are marked once.
export function activityPage() {
  if (!lines) return '<p class="none">Loading…</p>';
  const before = seen();
  if (lines.length) localStorage.setItem(key(), String(lines[0].id));
  return `<h2>Activity</h2>${lines.length ? `<ul class="rows log">${lines.map((l) => `<li class="${!l.mine && l.id > before ? 'fresh' : ''}">
    <a class="open" href="${esc(l.hash || '#activity')}">${ico(ICONS[l.verb] ?? 'badge-bell')}<span class="text"><span class="name">${esc(l.mine ? 'You' : l.who)} ${esc(l.verb)}${l.what ? `${/^(did|ticked off)$/.test(l.verb) ? '' : ':'} <b>${esc(l.what)}</b>` : ''}</span></span><span class="where">${esc(ago(l.at))}</span></a>
  </li>`).join('')}</ul>` : '<p class="none">Nothing yet. What you and the others add, tick off, do and nudge shows here.</p>'}`;
}
