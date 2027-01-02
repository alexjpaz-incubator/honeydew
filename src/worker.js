import { WorkerEntrypoint } from 'cloudflare:workers';
import { signedInAs } from './access.js';
import { BADGES } from './badges.js';
import { WORTH, gameRoute } from './game.js';
import { HttpError, body, cleanName, json } from './http.js';
import { nameFor } from './names.js';
import { peopleRoute, tellAdded } from './people.js';
import { activityRoute, log, logged, unlogged } from './activity.js';
import { carsRoute, knownCar, listCars } from './cars.js';
import { googleRoute, syncSoon, syncSpace } from './google.js';
import { bringBack, comesBack, knownZone, nextTime, startOf } from './repeat.js';
import { creditOf, photosRoute } from './photos.js';
import { enter, joinRoute, spacesRoute } from './spaces.js';
import { findProducts, suggestName } from './vision.js';

const MAX_BULK_ITEMS = 500;
const MAX_KNOWN_ITEMS = 500; // that a photo is compared with
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// From outside. Cloudflare Access has signed the person in before a request gets here; see the README.
export default {
  fetch: (request, env, ctx) => answer(request, env, ctx, signedInAs),
};

// For our other Workers, through a service binding: they say who is asking. Nothing outside can reach this.
export class OurWorkers extends WorkerEntrypoint {
  fetch(request) {
    return answer(request, this.env, this.ctx, async ({ headers }) => {
      const email = headers.get('Cf-Access-Authenticated-User-Email');
      if (!email) throw new HttpError(403, "Can't tell who is signed in");
      return email.toLowerCase();
    });
  }
}

async function answer(request, env, ctx, who) {
  try {
    const email = await who(request, env);
    const link = new URL(request.url).pathname.match(/^\/api\/join\/([\w-]{22,32})$/);
    if (link) return await joinRoute(request, env, email, link[1]);
    const wanted = request.headers.get('X-Space');
    return await route(request, env, ctx, await enter(env, email, wanted && Number(wanted)));
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Internal error' }, 500);
  }
}

// me: who is asking, and me.space: whose things they see. Every query below is limited to that space.
async function route(request, env, ctx, me) {
  const { space } = me;
  const path = new URL(request.url).pathname;
  const method = request.method;

  let m;
  if (path === '/api/items') {
    if (method === 'GET') return listItems(env, space);
    if (method === 'POST') return addItem(request, env, space);
  }
  if ((m = path.match(/^\/api\/items\/(\d+)$/))) {
    if (method === 'PUT') return updateItem(request, env, space, Number(m[1]));
    if (method === 'DELETE') return deleteItem(env, space, Number(m[1]));
  }
  if (path === '/api/items/bulk' && method === 'POST') return setItems(request, env, ctx, me);
  if (path === '/api/items/delete' && method === 'POST') return deleteItems(request, env, space);
  if ((m = path.match(/^\/api\/items\/(\d+)\/need$/)) && method === 'PUT') return setNeed(request, env, ctx, me, Number(m[1]));
  if ((m = path.match(/^\/api\/items\/(\d+)\/photo$/)) && method === 'PUT') return setPhoto(request, env, space, Number(m[1]));
  if (path === '/api/lists' && method === 'POST') return addList(request, env, space);
  if ((m = path.match(/^\/api\/lists\/(\d+)$/))) {
    if (method === 'PUT') return updateList(request, env, space, Number(m[1]));
    if (method === 'DELETE') return deleteList(env, space, Number(m[1]));
  }
  if (path === '/api/tasks') {
    if (method === 'GET') return listTasks(env, ctx, space);
    if (method === 'POST') return toGoogle(env, ctx, space, await addTask(request, env, ctx, me));
  }
  if ((m = path.match(/^\/api\/tasks\/(\d+)$/))) {
    if (method === 'PUT') return toGoogle(env, ctx, space, await updateTask(request, env, me, Number(m[1])));
    if (method === 'DELETE') return toGoogle(env, ctx, space, await deleteTask(env, space, Number(m[1])));
  }
  if (path === '/api/outstanding' && method === 'GET') return outstanding(env, ctx, space);
  if (path === '/api/suggest-name' && method === 'POST') return suggest(request, env);
  if (path === '/api/identify' && method === 'POST') return identify(request, env, space);
  if ((m = path.match(/^\/photos\/([\w.-]+)$/)) && method === 'GET') return servePhoto(env, space, m[1]);

  const other = await spacesRoute(request, env, me, path) ?? await peopleRoute(request, env, me, path) ?? await photosRoute(request, env, me, path)
    ?? await gameRoute(request, env, ctx, me, path) ?? await googleRoute(request, env, ctx, me, path) ?? await activityRoute(request, env, me, path) ?? await carsRoute(request, env, me, path);
  if (other) return other;

  throw new HttpError(404, 'Not found');
}

// ---------- items ----------

// Leaves out places that were removed.
const view = (space, { space_id: _, ...row }) => ({
  ...row,
  places: space.places.filter((p) => JSON.parse(row.places).includes(p)),
  ...(row.tags && { tags: JSON.parse(row.tags) }),
});

async function listItems(env, space) {
  const [items, lists] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM items WHERE space_id = ? ORDER BY name COLLATE NOCASE, id').bind(space.id),
    env.DB.prepare('SELECT * FROM lists WHERE space_id = ? ORDER BY id').bind(space.id),
  ]);
  return json({ items: items.results.map((row) => view(space, row)), lists: lists.results.map((row) => view(space, row)), places: space.places, looks: space.looks, space: space.id });
}

async function requireItem(env, space, id) {
  const item = await env.DB.prepare('SELECT * FROM items WHERE id = ? AND space_id = ?').bind(id, space.id).first();
  if (!item) throw new HttpError(404, 'That item was deleted');
  return item;
}

async function addItem(request, env, space) {
  const { name, tags = [] } = await body(request);
  const item = await env.DB.prepare('INSERT INTO items (space_id, name, tags) VALUES (?, ?, ?) RETURNING *')
    .bind(space.id, cleanName(name), JSON.stringify(tagList(tags))).first();
  return json({ item: view(space, item) }, 201);
}

// Either of { name, tags }. What is left out stays as it is.
async function updateItem(request, env, space, id) {
  const { name, tags } = await body(request);
  const old = await requireItem(env, space, id);
  const item = await env.DB.prepare('UPDATE items SET name = ?, tags = ? WHERE id = ? RETURNING *')
    .bind(name === undefined ? old.name : cleanName(name),
      tags === undefined ? old.tags : JSON.stringify(tagList(tags)), id).first();
  return json({ item: view(space, item) });
}

// { needed: true, places: ['Home'], list_id: 2 } puts it on a list. { needed: false } marks it as got: it stays
// on its list with its places, ready to be needed again. { needed: false, list_id: null } takes it off the list.
// Places and list that are left out stay as they are; an item that is on no list goes on the first one.
// The others are told about something new on a list, unless quiet is true (an undo).
async function setNeed(request, env, ctx, me, id) {
  const { space } = me;
  const { needed, places, list_id: list, quiet } = await body(request);
  if (typeof needed !== 'boolean') throw new HttpError(400, 'needed must be true or false');
  const old = await requireItem(env, space, id);
  const where = places === undefined ? old.places : placeList(space, places);
  const wanted = list === undefined || needed ? list ?? old.list_id : list;
  const listId = needed || wanted !== null ? await knownList(env, space, wanted) : null;
  const item = await env.DB.prepare(`UPDATE items SET places = ?2, list_id = ?4,
      needed_at = CASE WHEN ?3 THEN coalesce(needed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) END WHERE id = ?1 RETURNING *`)
    .bind(id, listId === null ? '[]' : where, needed ? 1 : 0, listId).first();
  if (needed && !old.needed_at && !quiet) tellAdded(request, env, ctx, me, 'items', [id]);
  // For the log behind the bell. Putting it back within a minute is an undo, and takes the line away again.
  if (!needed && old.needed_at) await log(env, me, { verb: 'ticked off', what: old.name, hash: '#list', ref: `item-${id}` });
  if (needed && !old.needed_at) await env.DB.batch([unlogged(env, space, 'ticked off', [`item-${id}`], new Date(Date.now() - 60_000).toISOString())]).catch(() => {});
  return json({ item: view(space, item) });
}

// Sets several items at once: { items: [{ id, needed, list_id, places, tags }] }, all five for each.
// As in setNeed, one that isn't needed is on its list as got, or on none when list_id is null.
// Items deleted meanwhile are skipped. One statement, because D1 limits how many a request may run.
async function setItems(request, env, ctx, me) {
  const { space } = me;
  const { items, quiet } = await body(request);
  checkBulk(items);
  const lists = new Set((await env.DB.prepare('SELECT id FROM lists WHERE space_id = ?').bind(space.id).all()).results.map((l) => l.id));
  const rows = items.map((i) => {
    if (typeof i?.needed !== 'boolean' || !Number.isInteger(i.id)) throw new HttpError(400, 'Each item needs an id and needed');
    if (i.needed && !lists.has(i.list_id)) throw new HttpError(400, 'That list was deleted');
    const places = JSON.parse(placeList(space, i.places));
    const list = lists.has(i.list_id) ? i.list_id : null;
    return { id: i.id, needed: i.needed, list_id: list, places: list === null ? [] : places, tags: tagList(i.tags) };
  });
  const wanted = JSON.stringify(rows.filter((r) => r.needed).map((r) => r.id));
  const { results: fresh } = await env.DB.prepare('SELECT id FROM items WHERE space_id = ? AND needed_at IS NULL AND id IN (SELECT value FROM json_each(?))').bind(space.id, wanted).all();
  const { results: off } = await env.DB.prepare('SELECT id, name FROM items WHERE space_id = ? AND needed_at IS NOT NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY id')
    .bind(space.id, JSON.stringify(rows.filter((r) => !r.needed).map((r) => r.id))).all();
  await env.DB.prepare(`UPDATE items SET
      needed_at = CASE WHEN json_extract(r.value, '$.needed') THEN coalesce(needed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) END,
      list_id = json_extract(r.value, '$.list_id'), places = json_extract(r.value, '$.places'), tags = json_extract(r.value, '$.tags')
      FROM json_each(?) r WHERE items.id = json_extract(r.value, '$.id') AND items.space_id = ?`).bind(JSON.stringify(rows), space.id).run();
  if (fresh.length && !quiet) tellAdded(request, env, ctx, me, 'items', fresh.map((i) => i.id));
  // For the log behind the bell: one line however many, and an undo within a minute takes it away.
  if (off.length) await log(env, me, { verb: 'ticked off', what: off[0].name + (off.length > 1 ? ` and ${off.length - 1} more` : ''), hash: '#list', ref: `item-${off[0].id}` });
  if (fresh.length) await env.DB.batch([unlogged(env, space, 'ticked off', fresh.map((i) => `item-${i.id}`), new Date(Date.now() - 60_000).toISOString())]).catch(() => {});
  return json({ ok: true });
}

async function deleteItems(request, env, space) {
  const { ids } = await body(request);
  checkBulk(ids);
  const { results } = await env.DB.prepare('DELETE FROM items WHERE space_id = ? AND id IN (SELECT value FROM json_each(?)) RETURNING photo')
    .bind(space.id, JSON.stringify(ids)).all();
  const photos = results.map((r) => r.photo).filter(Boolean);
  if (photos.length) await env.PHOTOS.delete(photos);
  return json({ ok: true });
}

function checkBulk(list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Pick at least one item');
  if (list.length > MAX_BULK_ITEMS) throw new HttpError(400, `Change at most ${MAX_BULK_ITEMS} items at a time`);
}

async function deleteItem(env, space, id) {
  const item = await requireItem(env, space, id);
  await env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
  if (item.photo) await env.PHOTOS.delete(item.photo);
  return json({ ok: true });
}

// ---------- lists ----------

async function requireList(env, space, id) {
  const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ? AND space_id = ?').bind(id, space.id).first();
  if (!list) throw new HttpError(404, 'That list was deleted');
  return list;
}

// The id if there is such a list, or the first list's when none is given.
async function knownList(env, space, id) {
  if (id != null) return (await requireList(env, space, id)).id;
  return (await env.DB.prepare('SELECT id FROM lists WHERE space_id = ? ORDER BY id LIMIT 1').bind(space.id).first()).id;
}

const sameName = (err) => {
  if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'There is already a list with that name');
  throw err;
};

async function addList(request, env, space) {
  const { name, places = [], tags = [] } = await body(request);
  const list = await env.DB.prepare('INSERT INTO lists (space_id, name, places, tags) VALUES (?, ?, ?, ?) RETURNING *')
    .bind(space.id, cleanName(name), placeList(space, places), JSON.stringify(tagList(tags))).first().catch(sameName);
  return json({ list: view(space, list) }, 201);
}

// Any of { name, places, tags }. What is left out stays as it is.
async function updateList(request, env, space, id) {
  const { name, places, tags } = await body(request);
  const old = await requireList(env, space, id);
  const list = await env.DB.prepare('UPDATE lists SET name = ?, places = ?, tags = ? WHERE id = ? RETURNING *')
    .bind(name === undefined ? old.name : cleanName(name), places === undefined ? old.places : placeList(space, places),
      tags === undefined ? old.tags : JSON.stringify(tagList(tags)), id).first().catch(sameName);
  return json({ list: view(space, list) });
}

// What is still needed moves to the first list left, so nothing is forgotten. What was got comes off.
async function deleteList(env, space, id) {
  await requireList(env, space, id);
  const next = await env.DB.prepare('SELECT id FROM lists WHERE space_id = ? AND id <> ? ORDER BY id LIMIT 1').bind(space.id, id).first();
  if (!next) throw new HttpError(400, 'Keep at least one list');
  await env.DB.batch([
    env.DB.prepare('UPDATE items SET list_id = ? WHERE list_id = ? AND needed_at IS NOT NULL').bind(next.id, id),
    env.DB.prepare("UPDATE items SET list_id = NULL, places = '[]' WHERE list_id = ?").bind(id),
    env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}

// ---------- tasks ----------

const MAX_REPEAT_DAYS = 365;
const MAX_REPEAT_MONTHS = 24;

function badge(v) {
  if (v !== null && !BADGES.includes(v)) throw new HttpError(400, `icon must be one of ${BADGES.join(', ')}, or null`);
  return v;
}

// With when it was last done, and by whom.
// last_done_by is what the one looking calls that person.
const TASKS = (space) => `SELECT tasks.*, c.done_at AS last_done_at, ${nameFor(space.viewer)} AS last_done_by FROM tasks
  LEFT JOIN completions c ON c.id = (SELECT max(id) FROM completions WHERE task_id = tasks.id)
  LEFT JOIN people ON people.id = c.person_id`;

const AREAS = ['medical', 'dental', 'car', 'hair'];
function area(v) {
  if (v !== null && !AREAS.includes(v)) throw new HttpError(400, `area must be one of ${AREAS.join(', ')}, or null`);
  return v;
}

// A day as yyyy-mm-dd that exists, within ten years either way.
function day(v) {
  const time = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== v || Math.abs(time - Date.now()) > 3660 * 864e5) throw new HttpError(400, 'due must be a day, as yyyy-mm-dd');
  return v;
}

// A task with a day set waits until that day starts, like a repeating task that was done: { done_at, due_at }.
// A day that has come needs doing now.
function waitFor(due, zone, doneAt) {
  const at = startOf(day(due), zone ?? 'UTC');
  return at > new Date().toISOString() ? { done_at: doneAt ?? new Date().toISOString(), due_at: at } : { done_at: null, due_at: at };
}

// After a task changed here, its twin in Google Tasks follows, without holding up the answer.
function toGoogle(env, ctx, space, response) {
  ctx.waitUntil(syncSpace(env, space.id, true));
  return response;
}

async function listTasks(env, ctx, space) {
  await syncSoon(env, ctx, space.id);
  await bringBack(env, space);
  const { results } = await env.DB.prepare(`${TASKS(space)} WHERE tasks.space_id = ? ORDER BY tasks.created_at, tasks.id`).bind(space.id).all();
  return json({ tasks: results.map((row) => view(space, row)), cars: await listCars(env, space), places: space.places, looks: space.looks, space: space.id });
}

async function requireTask(env, space, id) {
  const task = await env.DB.prepare(`${TASKS(space)} WHERE tasks.id = ? AND tasks.space_id = ?`).bind(id, space.id).first();
  if (!task) throw new HttpError(404, 'That task was deleted');
  return task;
}

function repeatDays(v) {
  if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= MAX_REPEAT_DAYS)) throw new HttpError(400, `repeat_days must be 1 to ${MAX_REPEAT_DAYS}, or null`);
  return v;
}

function repeatMonths(v) {
  if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= MAX_REPEAT_MONTHS)) throw new HttpError(400, `repeat_months must be 1 to ${MAX_REPEAT_MONTHS}, or null`);
  return v;
}

function worth(v) {
  if (!WORTH.includes(v)) throw new HttpError(400, `points must be one of ${WORTH.join(', ')}`);
  return v;
}

// due: a day, as yyyy-mm-dd. The task waits until then, such as the next refill or an appointment.
async function addTask(request, env, ctx, me) {
  const { space } = me;
  const { name, places = [], repeat_days: repeat = null, repeat_months: monthly = null, points = 10, icon = null, area: part = null, car = null, due = null, zone } = await body(request);
  const where = knownZone(zone) ?? null;
  const carId = area(part) === 'car' ? await knownCar(env, space, car) : null;
  const wait = due === null ? { done_at: null, due_at: null } : waitFor(due, where);
  if (repeat !== null && monthly !== null) throw new HttpError(400, 'Set repeat_days or repeat_months, not both');
  const { id } = await env.DB.prepare('INSERT INTO tasks (space_id, name, places, repeat_days, repeat_months, points, icon, area, car_id, done_at, due_at, zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(space.id, cleanName(name), placeList(space, places), repeatDays(repeat), repeatMonths(monthly), worth(points), badge(icon), area(part), carId, wait.done_at, wait.due_at, where).first();
  tellAdded(request, env, ctx, me, 'tasks', [id]);
  return json({ task: view(space, await requireTask(env, space, id)) }, 201);
}

// Any of { name, places, repeat_days, repeat_months, points, icon, area, car, due, done }. What is left out stays as it is.
// Setting one of repeat_days and repeat_months clears the other. due moves the day
// a waiting task comes back, or makes it wait until that day. zone is the time zone of the one asking.
// { done: false, undo: true } takes back that it was done. Without undo, a repeating task is only needed again early.
async function updateTask(request, env, me, id) {
  const { space } = me;
  const { name, places, repeat_days: repeat, repeat_months: monthly, points, icon, area: part, car, due: on, done, undo, zone } = await body(request);
  if (done !== undefined && typeof done !== 'boolean') throw new HttpError(400, 'done must be true or false');
  await bringBack(env, space);
  const old = await requireTask(env, space, id);
  if (repeat != null && monthly != null) throw new HttpError(400, 'Set repeat_days or repeat_months, not both');
  const days = repeat === undefined ? (monthly != null ? null : old.repeat_days) : repeatDays(repeat);
  const months = monthly === undefined ? (repeat != null ? null : old.repeat_months) : repeatMonths(monthly);
  const where = knownZone(zone) ?? old.zone;
  const wasDone = old.done_at !== null;
  const isDone = done ?? wasDone;
  let doneAt = isDone ? old.done_at ?? new Date().toISOString() : null;
  let due = isDone === wasDone ? old.due_at : null;
  if (isDone && (!wasDone || days !== old.repeat_days || months !== old.repeat_months)) due = nextTime(doneAt, days, months, where);
  if (on !== undefined && on !== null && done === undefined) ({ done_at: doneAt, due_at: due } = waitFor(on, where, old.done_at));
  // A car goes with the area 'car' only.
  const section = part === undefined ? old.area : area(part);
  const carId = section !== 'car' ? null : car === undefined ? old.car_id : await knownCar(env, space, car);
  const changes = [env.DB.prepare('UPDATE tasks SET name = ?, places = ?, repeat_days = ?, repeat_months = ?, points = ?, icon = ?, area = ?, car_id = ?, done_at = ?, due_at = ?, zone = ? WHERE id = ?')
    .bind(name === undefined ? old.name : cleanName(name), places === undefined ? old.places : placeList(space, places), days, months,
      points === undefined ? old.points : worth(points), icon === undefined ? old.icon : badge(icon), section, carId, doneAt, due, where, id)];
  if (isDone && !wasDone) {
    // In game mode it earns the task's points, but once a day, so doing it over and over doesn't add up.
    changes.push(env.DB.prepare(`INSERT INTO completions (space_id, task_id, person_id, done_at, points)
      SELECT ?1, id, ?3, ?4, CASE WHEN (SELECT game FROM spaces WHERE id = ?1)
        AND NOT EXISTS (SELECT 1 FROM completions WHERE task_id = ?2 AND points > 0 AND done_at >= ?5) THEN points ELSE 0 END FROM tasks WHERE id = ?2`)
      .bind(space.id, id, me.id, doneAt, comesBack(doneAt, 0, where ?? 'UTC')));
    changes.push(...logged(env, me, { verb: 'did', what: old.name, hash: old.area ? '#health' : '#tasks', ref: `task-${id}` }));
  } else if (!isDone && wasDone && (undo || !(old.repeat_days || old.repeat_months))) {
    changes.push(env.DB.prepare('DELETE FROM completions WHERE task_id = ? AND done_at = ?').bind(id, old.done_at));
    changes.push(unlogged(env, space, 'did', [`task-${id}`], old.done_at));
  }
  await env.DB.batch(changes);
  return json({ task: view(space, await requireTask(env, space, id)) });
}

async function deleteTask(env, space, id) {
  await requireTask(env, space, id);
  await env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

// Everything still to get or do, oldest first, in one small answer for the Android widget and reminders.
// "food" is any item; the installed Android app reads it by that name.
async function outstanding(env, ctx, space) {
  await syncSoon(env, ctx, space.id);
  await bringBack(env, space);
  const [food, tasks] = await env.DB.batch([
    env.DB.prepare(`SELECT i.id, i.name, i.photo, i.places, i.needed_at, l.name AS list FROM items i LEFT JOIN lists l ON l.id = i.list_id
      WHERE i.space_id = ? AND i.needed_at IS NOT NULL ORDER BY i.needed_at, i.id`).bind(space.id),
    env.DB.prepare('SELECT id, name, places, created_at, repeat_days, due_at, icon FROM tasks WHERE space_id = ? AND done_at IS NULL ORDER BY created_at, id').bind(space.id),
  ]);
  return json({ count: food.results.length + tasks.results.length, places: space.places, looks: space.looks, food: food.results.map((row) => view(space, row)), tasks: tasks.results.map((row) => view(space, row)) });
}

// ---------- photos ----------

async function readImage(request) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim();
  if (!EXTENSIONS[type]) throw new HttpError(415, 'Upload a JPEG, PNG or WebP image');
  const data = await request.arrayBuffer();
  if (!data.byteLength) throw new HttpError(400, 'Empty upload');
  if (data.byteLength > MAX_PHOTO_BYTES) throw new HttpError(413, 'Photo is larger than 10 MB');
  return { type, data };
}

async function setPhoto(request, env, space, id) {
  const old = await requireItem(env, space, id);
  const credit = creditOf(request);
  const { type, data } = await readImage(request);
  const key = `${id}-${crypto.randomUUID()}.${EXTENSIONS[type]}`;
  await env.PHOTOS.put(key, data, { httpMetadata: { contentType: type } });
  const item = await env.DB.prepare('UPDATE items SET photo = ?, photo_credit = ?, photo_credit_url = ? WHERE id = ? RETURNING *').bind(key, ...credit, id).first();
  if (old.photo) await env.PHOTOS.delete(old.photo);
  return json({ item: view(space, item) });
}

async function servePhoto(env, space, key) {
  const mine = await env.DB.prepare('SELECT 1 FROM items WHERE photo = ? AND space_id = ?').bind(key, space.id).first();
  const obj = mine && await env.PHOTOS.get(key);
  if (!obj) throw new HttpError(404, 'No such photo');
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  // Photo keys are unique and never overwritten, so they can be cached forever.
  headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  return new Response(obj.body, { headers });
}

// The suggestion is a bonus: without Workers AI the name is typed by hand.
async function suggest(request, env) {
  const { type, data } = await readImage(request);
  try {
    return json({ name: await suggestName(env, data, type) });
  } catch (err) {
    console.error('Name suggestion failed', err);
    return json({ name: '' });
  }
}

// Which items a photo shows: { products: [{ name, item_id }] }, with item_id null for something new. It saves nothing.
async function identify(request, env, space) {
  const { type, data } = await readImage(request);
  const { results } = await env.DB.prepare('SELECT id, name FROM items WHERE space_id = ? ORDER BY needed_at IS NULL, id DESC LIMIT ?').bind(space.id, MAX_KNOWN_ITEMS).all();
  try {
    return json({ products: await findProducts(env, data, type, results) });
  } catch (err) {
    console.error('Matching a photo failed', err);
    throw new HttpError(502, "Couldn't check this photo");
  }
}

// ---------- helpers ----------

// As stored: a JSON array, in the order of the space's places.
function placeList({ places }, v) {
  if (!Array.isArray(v) || v.some((p) => !places.includes(p))) throw new HttpError(400, 'Unknown place');
  return JSON.stringify(places.filter((p) => v.includes(p)));
}

// Trimmed, without repeats.
function tagList(v) {
  if (!Array.isArray(v) || v.some((n) => typeof n !== 'string')) throw new HttpError(400, 'tags must be a list of names');
  const names = v.map((n) => n.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean);
  return names.filter((n, i) => names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i).slice(0, 20);
}
