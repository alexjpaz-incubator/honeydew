// When a repeating task comes back: at the start of a day, where the people are.

// How far ahead of UTC a time zone is at a moment, in ms.
function offset(zone, time) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(time);
  const part = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - Math.floor(time / 1000) * 1000;
}

/**
 * The midnight that starts the day `days` after `from`, both ISO times. With `months`, that many calendar months
 * later instead, on the same day of the month, or its last day when it is shorter (31 January, then 28 February).
 */
export function comesBack(from, days, zone, months = 0) {
  const local = new Date(Date.parse(from) + offset(zone, Date.parse(from)));
  const [y, m] = [local.getUTCFullYear(), local.getUTCMonth() + months];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const midnight = Date.UTC(y, m, Math.min(local.getUTCDate(), last) + days);
  const guess = midnight - offset(zone, midnight);
  return new Date(midnight - offset(zone, guess)).toISOString(); // again, as the clocks may change that day
}

/** When a task that was done at `doneAt` comes back, or null if it doesn't repeat. */
export const nextTime = (doneAt, days, months, zone) => (days ? comesBack(doneAt, days, zone ?? 'UTC') : months ? comesBack(doneAt, 0, zone ?? 'UTC', months) : null);

/** The day, as yyyy-mm-dd, that an ISO time falls on in a time zone. */
export const dayIn = (time, zone) => new Date(Date.parse(time) + offset(zone, Date.parse(time))).toISOString().slice(0, 10);

/** The midnight that starts a day given as yyyy-mm-dd, in a time zone, as an ISO time. */
export function startOf(day, zone) {
  const [y, m, d] = day.split('-').map(Number);
  const midnight = Date.UTC(y, m - 1, d);
  const guess = midnight - offset(zone, midnight);
  return new Date(midnight - offset(zone, guess)).toISOString();
}

/** The zone if it is one, or undefined. */
export function knownZone(zone) {
  if (typeof zone !== 'string') return undefined;
  try { return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone; } catch { return undefined; }
}

// Repeating tasks whose time has come need doing again. Run before anything that looks at tasks.
export async function bringBack(env, space) {
  await env.DB.prepare("UPDATE tasks SET done_at = NULL WHERE space_id = ? AND done_at IS NOT NULL AND due_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").bind(space.id).run();
}
