// Keeps a space's tasks the same as a list in someone's Google Tasks, both ways. Google shows tasks that have a day
// in Google Calendar too.
//
// The app's own Google key (an OAuth client ID and secret) is typed in by the owner under Settings and kept in D1,
// like the push key, so there is no secret to deploy. Each person then connects their own Google account.
//
// Google has no way to tell us about a change, so a sync runs when tasks are read (at most once a minute) and right
// after a task changes here. A free Worker may make 50 requests per run, so one sync changes at most MAX_WRITES
// things at Google and leaves the rest for the next.
import { knownCar } from './cars.js';
import { withEmoji, withoutEmoji } from './emoji.js';
import { HttpError, body, cleanName, json } from './http.js';
import { bringBack, dayIn, knownZone, nextTime, startOf } from './repeat.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const API = 'https://tasks.googleapis.com/tasks/v1';
const CALENDAR = 'https://www.googleapis.com/calendar/v3';
// Tasks to read and change; calendar events only to read, to find appointments.
const SCOPE = 'https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/calendar.events.readonly';
const LIST_TITLE = 'Honeydew';
const MAX_WRITES = 25;
const MAX_PAGES = 5;
const STALE_MS = 60_000;
const WAIT_MS = 2500;
const STATE_MS = 15 * 60_000;

const now = () => new Date().toISOString();
// Tests put a stand-in for Google in env.GOOGLE.
const ask = (env, url, init) => (env.GOOGLE ?? fetch)(url, init);
const form = (fields) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

async function key(env) {
  const saved = await env.DB.prepare("SELECT value FROM settings WHERE key = 'google'").first('value');
  return saved ? JSON.parse(saved) : null;
}

const callback = (request) => `${new URL(request.url).origin}/api/google/callback`;

// ---------- routes ----------

export async function googleRoute(request, env, ctx, me, path) {
  const { method } = request;
  if (path === '/api/google' && method === 'GET') return json(await status(request, env, me));
  if (path === '/api/google' && method === 'DELETE') return disconnect(request, env, me);
  if (path === '/api/google/key' && method === 'PUT') return setKey(request, env, me);
  if (path === '/api/google/connect' && method === 'POST') return connect(request, env, me);
  if (path === '/api/google/callback' && method === 'GET') return connected(request, env, ctx, me);
  if (path === '/api/google/calendar' && method === 'GET') return json(await calendar(env, me));
  if (path === '/api/google/calendar' && method === 'POST') return takeAppointment(request, env, ctx, me);
  if (path === '/api/google/sync' && method === 'POST') {
    await syncSpace(env, me.space.id, true);
    return json(await status(request, env, me));
  }
  return undefined;
}

// What Settings shows. The secret is never sent back.
async function status(request, env, me) {
  const [saved, link] = await Promise.all([
    key(env),
    env.DB.prepare('SELECT synced_at, error FROM google_links WHERE person_id = ? AND space_id = ?').bind(me.id, me.space.id).first(),
  ]);
  return { ready: !!saved, mine: me.space.owner_id === me.id, callback: callback(request), connected: !!link, synced_at: link?.synced_at ?? null, error: link?.error ?? null };
}

// { client_id, client_secret }, from the Google Cloud console. Only a Honeydew's owner sets it, and it is for everyone.
async function setKey(request, env, me) {
  if (me.space.owner_id !== me.id) throw new HttpError(403, 'Only the owner can set the Google key');
  const { client_id: id, client_secret: secret } = await body(request);
  const ok = (v) => typeof v === 'string' && v.trim().length >= 10 && v.trim().length <= 300;
  if (!ok(id) || !ok(secret)) throw new HttpError(400, 'Paste the client ID and the client secret from Google');
  if (!id.trim().endsWith('.apps.googleusercontent.com')) throw new HttpError(400, 'The client ID ends with .apps.googleusercontent.com');
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('google', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1")
    .bind(JSON.stringify({ client_id: id.trim(), client_secret: secret.trim() })).run();
  return json(await status(request, env, me));
}

// The address at Google where the person allows Honeydew to see their tasks. Google sends them back to
// /api/google/callback with the state, which says who started it and for which Honeydew.
async function connect(request, env, me) {
  const saved = await key(env);
  if (!saved) throw new HttpError(409, 'The Google key is not set yet');
  const state = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM google_states WHERE person_id = ? OR created_at < ?').bind(me.id, new Date(Date.now() - STATE_MS).toISOString()),
    env.DB.prepare('INSERT INTO google_states (state, person_id, space_id) VALUES (?, ?, ?)').bind(state, me.id, me.space.id),
  ]);
  const url = `${AUTH}?${new URLSearchParams({
    client_id: saved.client_id, redirect_uri: callback(request), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state, // offline and consent: Google gives a token that lasts
  })}`;
  return json({ url });
}

const page = (title, text) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><body style="font: 18px/1.5 system-ui, sans-serif; max-width: 28em; margin: 15vh auto; padding: 0 20px; background: #141812; color: #ebf0e6">
<h1 style="font-size: 1.4rem">${title}</h1><p>${text}</p><p><a style="color: #a8d48f" href="/#settings/google">Back to Honeydew</a></p>`,
{ headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

// Back from Google. Makes the list there and remembers the link; the first sync fills it.
async function connected(request, env, ctx, me) {
  const query = new URL(request.url).searchParams;
  const started = await env.DB.prepare('DELETE FROM google_states WHERE state = ? RETURNING *').bind(query.get('state') ?? '').first();
  if (!started || started.person_id !== me.id || Date.now() - Date.parse(started.created_at) > STATE_MS) {
    return page('That didn\'t work', 'This sign-in is too old, or was started by someone else. Open Settings in Honeydew and connect again.');
  }
  if (!query.get('code')) return page('Not connected', 'Google didn\'t give Honeydew access. Nothing was changed.');
  const saved = await key(env);
  const res = await ask(env, TOKEN, form({ code: query.get('code'), client_id: saved.client_id, client_secret: saved.client_secret, redirect_uri: callback(request), grant_type: 'authorization_code' }));
  const token = await res.json().catch(() => ({}));
  if (!res.ok || !token.refresh_token) return page('That didn\'t work', 'Google refused the key. Check the client ID and secret under Settings, then connect again.');
  const old = await env.DB.prepare('SELECT id FROM google_links WHERE person_id = ? AND space_id = ?').bind(me.id, started.space_id).first();
  if (old) await forget(env, old.id);
  const made = await ask(env, `${API}/users/@me/lists`, { method: 'POST', headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: LIST_TITLE }) });
  const list = await made.json().catch(() => ({}));
  if (!made.ok || !list.id) return page('That didn\'t work', 'Google Tasks didn\'t answer. Is the Google Tasks API turned on for the key? Then connect again.');
  await env.DB.prepare('INSERT INTO google_links (person_id, space_id, refresh_token, access_token, expires_at, list_id) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(me.id, started.space_id, token.refresh_token, token.access_token, new Date(Date.now() + (token.expires_in ?? 0) * 1000).toISOString(), list.id).run();
  ctx.waitUntil(syncSpace(env, started.space_id, true));
  return page('Connected', `Your tasks are on their way to a list called ${LIST_TITLE} in Google Tasks. Tasks with a day show in Google Calendar too.`);
}

const forget = (env, link) => env.DB.batch([
  env.DB.prepare('DELETE FROM google_tasks WHERE link_id = ?').bind(link),
  env.DB.prepare('DELETE FROM google_links WHERE id = ?').bind(link),
]);

// Stops syncing and takes Honeydew's access away. The list stays in Google Tasks, for the person to keep or delete.
async function disconnect(request, env, me) {
  const link = await env.DB.prepare('SELECT id, refresh_token FROM google_links WHERE person_id = ? AND space_id = ?').bind(me.id, me.space.id).first();
  if (link) {
    await forget(env, link.id);
    await ask(env, REVOKE, form({ token: link.refresh_token })).catch(() => {});
  }
  return json(await status(request, env, me));
}

// ---------- appointments from Google Calendar ----------

// What an event's name says it is. Dental is looked for first: "Dental appointment" is both.
const DENTAL = /\b(dent\w*|orthodont\w*|hygienist|teeth|tooth|root canal|braces)\b/i;
const MEDICAL = /\b(doctor|dr|md|physician|patient|clinic|medical|hospital|check-?up|physical|exam|appointment|appt|visit|follow-?up|consult\w*|therap\w*|derm\w*|cardio\w*|optom\w*|ophthal\w*|eye|vision|lab|labs|blood|x-?ray|mri|scan|vaccin\w*|shot|surgery|pediatric\w*|ob-?gyn|urolog\w*|neuro\w*|ortho\w*|chiro\w*|podiatr\w*|allerg\w*|ent)\b/i;
// A car is looked for before the rest: "Car inspection appointment" is a car's.
const CAR = /\b(car|auto|vehicle|truck|suv|oil change|tires?|tyres?|brakes?|inspection|emissions|smog|mechanic|garage|dealership|alignment|tune-?up|mot|dmv|registration|detailing|car ?wash)\b/i;
const HAIR = /\b(hair|haircut|barber|salon|stylist|trim|colou?r appointment)\b/i;
export const areaOf = (title) => (HAIR.test(title) ? 'hair' : CAR.test(title) ? 'car' : DENTAL.test(title) ? 'dental' : MEDICAL.test(title) ? 'medical' : null);

// The coming year's events on their main calendar that look like appointments: [{ event, title, day, area }], the
// next one of each. A repeating event counts once. Ones already taken follow their event's day.
const appointments = async (env, me) => (await calendar(env, me)).found;

// { connected, found, added, skipped }: found are offered; added are on the Health page already, [{ ..., task }];
// skipped are the ones they said no to. All three only hold events that are still in the calendar.
async function calendar(env, me) {
  const none = { connected: false, found: [], added: [], skipped: [] };
  const link = await env.DB.prepare('SELECT * FROM google_links WHERE person_id = ? AND space_id = ?').bind(me.id, me.space.id).first();
  if (!link) return none;
  let items;
  try {
    const call = await caller(env, link);
    ({ items = [] } = await call('GET', `${CALENDAR}/calendars/primary/events?${new URLSearchParams({
      timeMin: now(), timeMax: new Date(Date.now() + 366 * 864e5).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250',
    })}`));
  } catch (err) {
    if (err instanceof GoogleError) return { ...none, connected: true }; // said on the Settings page by the next sync
    throw err;
  }
  const next = new Map();
  for (const e of items) {
    const event = e.recurringEventId ?? e.id;
    const day = (e.start?.date ?? e.start?.dateTime ?? '').slice(0, 10);
    const area = areaOf(e.summary ?? '');
    if (e.status !== 'cancelled' && area && day && !next.has(event)) next.set(event, { event, title: e.summary.trim().slice(0, 100), day, area });
  }
  const [{ results: taken }, { results: skipped }] = await env.DB.batch([
    env.DB.prepare('SELECT id, google_event, done_at, due_at, zone FROM tasks WHERE space_id = ? AND google_event IS NOT NULL').bind(me.space.id),
    env.DB.prepare('SELECT event FROM google_skipped WHERE person_id = ?').bind(me.id),
  ]);
  // The event was moved in the calendar: the appointment here moves with it, while it still waits for its day.
  const moved = taken.filter((t) => next.has(t.google_event) && t.done_at && t.due_at && dayIn(t.due_at, t.zone ?? 'UTC') !== next.get(t.google_event).day)
    .map((t) => env.DB.prepare('UPDATE tasks SET due_at = ? WHERE id = ?').bind(startOf(next.get(t.google_event).day, t.zone ?? 'UTC'), t.id));
  if (moved.length) await env.DB.batch(moved);
  const tasks = new Map(taken.map((t) => [t.google_event, t.id]));
  const no = new Set(skipped.map((s) => s.event));
  const all = [...next.values()].sort((a, b) => a.day.localeCompare(b.day));
  return {
    connected: true,
    found: all.filter((a) => !tasks.has(a.event) && !no.has(a.event)),
    added: all.filter((a) => tasks.has(a.event)).map((a) => ({ ...a, task: tasks.get(a.event) })),
    skipped: all.filter((a) => !tasks.has(a.event) && no.has(a.event)),
  };
}

// { event, area } makes the appointment on the Health page, with { car } for a car's; { event, skip: true } stops offering it;
// { event, again: true } offers it again.
async function takeAppointment(request, env, ctx, me) {
  const { event, area, car, skip, again, zone } = await body(request);
  if (again) {
    // Said no before: offer it again.
    await env.DB.prepare('DELETE FROM google_skipped WHERE person_id = ? AND event = ?').bind(me.id, String(event)).run();
    return json({ ok: true });
  }
  const found = (await appointments(env, me)).find((a) => a.event === event);
  if (!found) throw new HttpError(404, 'That event is no longer in your calendar');
  if (skip) {
    await env.DB.prepare('INSERT OR IGNORE INTO google_skipped (person_id, event) VALUES (?, ?)').bind(me.id, event).run();
    return json({ ok: true });
  }
  if (!['medical', 'dental', 'car', 'hair'].includes(area)) throw new HttpError(400, 'area must be medical, dental, car or hair');
  const carId = area === 'car' ? await knownCar(env, me.space, car) : null;
  const where = knownZone(zone) ?? 'UTC';
  const at = startOf(found.day, where);
  await env.DB.prepare('INSERT INTO tasks (space_id, name, area, car_id, icon, done_at, due_at, zone, google_event) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(me.space.id, found.title, area, carId, { dental: 'tooth', car: 'repair', hair: 'scissors' }[area] ?? 'doctor', at > now() ? now() : null, at, where, event).run();
  ctx.waitUntil(syncSpace(env, me.space.id, true));
  return json({ ok: true }, 201);
}

// ---------- sync ----------

// Before tasks are read: brings in what changed at Google, but doesn't keep the reader waiting long.
export async function syncSoon(env, ctx, space) {
  const running = syncSpace(env, space, false);
  ctx.waitUntil(running);
  await Promise.race([running, new Promise((done) => { setTimeout(done, WAIT_MS); })]);
}

// force: something changed here just now, so don't wait for the minute to pass. Never throws.
export async function syncSpace(env, space, force) {
  try {
    const { results: links } = await env.DB.prepare('SELECT * FROM google_links WHERE space_id = ?').bind(space).all();
    for (const link of links) {
      if (!force && link.synced_at && Date.now() - Date.parse(link.synced_at) < STALE_MS) continue;
      const claimed = await env.DB.prepare('UPDATE google_links SET syncing_at = ?1 WHERE id = ?2 AND (syncing_at IS NULL OR syncing_at < ?3)')
        .bind(now(), link.id, new Date(Date.now() - STALE_MS).toISOString()).run();
      if (!claimed.meta.changes) {
        // Another sync is running and may have read the tasks before this change, so there is more to do after it.
        if (force) await env.DB.prepare('UPDATE google_links SET synced_at = NULL WHERE id = ?').bind(link.id).run();
        continue;
      }
      try {
        await syncLink(env, link);
      } catch (err) {
        if (!(err instanceof GoogleError)) console.error(err);
        await env.DB.prepare('UPDATE google_links SET syncing_at = NULL, synced_at = ?, error = ? WHERE id = ?')
          .bind(now(), err instanceof GoogleError ? err.message : 'Something went wrong while syncing. It will try again.', link.id).run();
      }
    }
  } catch (err) {
    console.error(err);
  }
}

class GoogleError extends Error {}

// A function that calls the Tasks API as the person, and answers the JSON (or null when there is none).
async function caller(env, link) {
  let token = link.access_token;
  if (!token || !link.expires_at || Date.parse(link.expires_at) - Date.now() < 60_000) {
    const saved = await key(env);
    if (!saved) throw new GoogleError('The Google key is missing. The owner sets it under Settings.');
    const res = await ask(env, TOKEN, form({ client_id: saved.client_id, client_secret: saved.client_secret, refresh_token: link.refresh_token, grant_type: 'refresh_token' }));
    const fresh = await res.json().catch(() => ({}));
    if (!res.ok || !fresh.access_token) {
      throw new GoogleError(fresh.error === 'invalid_grant' ? 'Google ended the sign-in. Connect again under Settings.' : 'Google didn\'t accept the key. It will try again.');
    }
    token = fresh.access_token;
    await env.DB.prepare('UPDATE google_links SET access_token = ?, expires_at = ? WHERE id = ?')
      .bind(token, new Date(Date.now() + (fresh.expires_in ?? 3600) * 1000).toISOString(), link.id).run();
  }
  return async (method, path, data) => {
    const res = await ask(env, path.startsWith('https:') ? path : `${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) });
    if (res.status === 404 && method !== 'GET') return null; // already gone there
    if (res.status === 404) throw new GoogleError('The Honeydew list was deleted in Google Tasks. Disconnect and connect again to make a new one.');
    if (!res.ok) throw new GoogleError(res.status === 401 || res.status === 403 ? 'Google refused. Connect again under Settings.' : 'Google Tasks didn\'t answer. It will try again.');
    return res.status === 204 ? null : res.json();
  };
}

// What both sides compare: the name with its badge's emoji in front, the day (or ''), and whether it is done for good. A task that waits for its
// day, like a repeating one that was done, is open at Google with that day: its next time.
const ours = (t) => ({ title: withEmoji(t.name, t.icon), due: t.due_at ? dayIn(t.due_at, t.zone ?? 'UTC') : '', done: t.done_at !== null && t.due_at === null });
const theirsOf = (g) => ({ title: (g.title ?? '').trim(), due: (g.due ?? '').slice(0, 10), done: g.status === 'completed' });
const same = (a, b) => a.title === b.title && a.due === b.due && a.done === b.done;
// completed: null takes the check mark off again; due: null takes the day off.
const forGoogle = (s) => ({ title: s.title, due: s.due ? `${s.due}T00:00:00.000Z` : null, status: s.done ? 'completed' : 'needsAction', ...(!s.done && { completed: null }) });

// Changes a task the way Google's side asks. Answers the task as it is then.
function takeFromGoogle(task, base, mine, theirs) {
  const t = { ...task };
  const zone = t.zone ?? 'UTC';
  let finished = false;
  // Renamed at Google. The emoji in front is the badge's, put there by Honeydew, and stays out of the name.
  if (theirs.title && theirs.title !== base.title && mine.title === base.title) t.name = cleanName(withoutEmoji(theirs.title));
  if (theirs.done !== base.done && mine.done === base.done) {
    if (theirs.done) {
      // Ticked at Google. One that was waiting for its day is done early; a repeating one waits for its next time.
      finished = t.done_at === null;
      const at = now();
      t.due_at = nextTime(at, t.repeat_days, t.repeat_months, zone);
      t.done_at = t.done_at ?? at;
    } else {
      [t.done_at, t.due_at] = [null, null];
    }
  } else if (!theirs.done && theirs.due !== base.due && mine.due === base.due) {
    // Moved to another day at Google, or its day taken off.
    const at = theirs.due ? startOf(theirs.due, zone) : null;
    t.due_at = at;
    t.done_at = at && at > now() ? t.done_at ?? now() : null;
  }
  return { t, finished };
}

async function syncLink(env, link) {
  const call = await caller(env, link);
  const listed = new Map();
  let pageToken = '';
  let whole = false;
  for (let i = 0; i < MAX_PAGES && !whole; i++) {
    const got = await call('GET', `/lists/${link.list_id}/tasks?maxResults=100&showCompleted=true&showHidden=true&showDeleted=true${pageToken && `&pageToken=${encodeURIComponent(pageToken)}`}`);
    for (const g of got.items ?? []) listed.set(g.id, g);
    pageToken = got.nextPageToken ?? '';
    whole = !pageToken;
  }
  await bringBack(env, { id: link.space_id });
  const [{ results: tasks }, { results: maps }] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM tasks WHERE space_id = ? ORDER BY id').bind(link.space_id),
    env.DB.prepare('SELECT * FROM google_tasks WHERE link_id = ?').bind(link.id),
  ]);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const changes = [];
  let writes = 0;
  let more = false;
  const room = () => { if (writes < MAX_WRITES) { writes += 1; return true; } more = true; return false; };
  const remember = (task, google, s) => changes.push(env.DB.prepare(`INSERT INTO google_tasks (link_id, task_id, google_id, title, due, done) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT (link_id, task_id) DO UPDATE SET google_id = ?3, title = ?4, due = ?5, done = ?6`).bind(link.id, task, google, s.title, s.due, s.done ? 1 : 0));
  const add = (s) => call('POST', `/lists/${link.list_id}/tasks`, { ...forGoogle(s), notes: 'From Honeydew' });

  for (const map of maps) {
    const task = byId.get(map.task_id);
    const g = listed.get(map.google_id);
    const gone = !g || g.deleted;
    if (!task) {
      // Deleted here, so its twin goes too.
      if (!gone && !room()) continue;
      if (!gone) await call('DELETE', `/lists/${link.list_id}/tasks/${map.google_id}`);
      changes.push(env.DB.prepare('DELETE FROM google_tasks WHERE link_id = ? AND task_id = ?').bind(link.id, map.task_id));
      continue;
    }
    const base = { title: map.title, due: map.due, done: !!map.done };
    let mine = ours(task);
    if (gone) {
      // Deleted at Google (or the list is too long to see it). Honeydew is where a task is deleted, so it comes back.
      if (!whole || mine.done) continue;
      if (room()) remember(task.id, (await add(mine)).id, mine);
      continue;
    }
    const theirs = theirsOf(g);
    const { t, finished } = takeFromGoogle(task, base, mine, theirs);
    if (t.name !== task.name || t.done_at !== task.done_at || t.due_at !== task.due_at) {
      changes.push(env.DB.prepare('UPDATE tasks SET name = ?, done_at = ?, due_at = ? WHERE id = ?').bind(t.name, t.done_at, t.due_at, t.id));
      // Counted for the one whose Google it is. Points are for doing it in Honeydew.
      if (finished) changes.push(env.DB.prepare('INSERT INTO completions (space_id, task_id, person_id, done_at, points) VALUES (?, ?, ?, ?, 0)').bind(link.space_id, t.id, link.person_id, t.done_at));
      mine = ours(t);
    }
    if (same(mine, theirs)) {
      if (!same(mine, base)) remember(task.id, g.id, mine);
    } else if (room()) {
      await call('PATCH', `/lists/${link.list_id}/tasks/${g.id}`, forGoogle(mine));
      remember(task.id, g.id, mine);
    } else if (!same(theirs, base)) {
      remember(task.id, g.id, theirs); // what was taken from Google is agreed; the rest goes there next time
    }
  }

  // New here: a twin at Google. What was done for good before connecting stays out.
  const known = new Set(maps.map((m) => m.task_id));
  for (const task of tasks) {
    const mine = ours(task);
    if (known.has(task.id) || mine.done || !room()) continue;
    remember(task.id, (await add(mine)).id, mine);
  }

  // New at Google, in the Honeydew list: a task here. The row for the twin takes the id the task just got.
  const twins = new Set(maps.map((m) => m.google_id));
  for (const g of listed.values()) {
    const theirs = theirsOf(g);
    if (twins.has(g.id) || g.deleted || g.hidden || theirs.done || !theirs.title) continue;
    const at = theirs.due ? startOf(theirs.due, 'UTC') : null;
    const waits = at && at > now();
    changes.push(env.DB.prepare('INSERT INTO tasks (space_id, name, done_at, due_at) VALUES (?, ?, ?, ?)').bind(link.space_id, cleanName(withoutEmoji(theirs.title)), waits ? now() : null, at));
    changes.push(env.DB.prepare('INSERT INTO google_tasks (link_id, task_id, google_id, title, due, done) VALUES (?, last_insert_rowid(), ?, ?, ?, 0)')
      .bind(link.id, g.id, cleanName(theirs.title), theirs.due));
  }

  changes.push(env.DB.prepare('UPDATE google_links SET syncing_at = NULL, synced_at = ?, error = NULL WHERE id = ?').bind(more ? null : now(), link.id));
  await env.DB.batch(changes);
}
