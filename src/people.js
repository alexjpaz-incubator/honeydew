// The people who share a space, and the notifications they send each other.
import { log } from './activity.js';
import { nameFor } from './names.js';
import { HttpError, body, cleanName, json } from './http.js';
import { send, vapid } from './push.js';
import { bringBack } from './repeat.js';
import { invitesOf } from './spaces.js';

const MAX_SUBSCRIPTIONS = 10; // for each person; the oldest go first

// Answers a request about people, or undefined if it is about something else.
export async function peopleRoute(request, env, me, path) {
  const { method } = request;
  let m;
  if (path === '/api/people' && method === 'GET') return listPeople(env, me);
  if (path === '/api/people/me' && method === 'PUT') return rename(request, env, me);
  if ((m = path.match(/^\/api\/people\/(\d+)$/)) && method === 'DELETE') return remove(env, me, Number(m[1]));
  if ((m = path.match(/^\/api\/people\/(\d+)\/nickname$/)) && method === 'PUT') return nickname(request, env, me, Number(m[1]));
  if (path === '/api/push' && method === 'PUT') return subscribe(request, env, me);
  if (path === '/api/push' && method === 'DELETE') return unsubscribe(request, env, me);
  if (path === '/api/nudge' && method === 'POST') return nudge(request, env, me);
}

async function listPeople(env, me) {
  const mine = me.space.owner_id === me.id;
  const [[{ results: people }, { results: spaces }, { results: invites }], { publicKey }] = await Promise.all([
    env.DB.batch([
      // name is what the one asking calls them; real is the name they gave themselves, when that differs.
      env.DB.prepare(`SELECT id, ${nameFor(me.id)} AS name, name AS real, email, EXISTS (SELECT 1 FROM push_subscriptions WHERE person_id = people.id) AS notified
        FROM people JOIN members ON members.person_id = people.id WHERE members.space_id = ? ORDER BY id`).bind(me.space.id),
      env.DB.prepare('SELECT id, name, owner_id FROM spaces JOIN members ON space_id = id WHERE person_id = ? ORDER BY id').bind(me.id),
      invitesOf(env, me.space.id),
    ]),
    vapid(env),
  ]);
  return json({
    me: me.id,
    space: { id: me.space.id, name: me.space.name, places: me.space.places, looks: me.space.looks, mine },
    spaces: spaces.map((s) => ({ id: s.id, name: s.name, mine: s.owner_id === me.id })),
    people: people.map(({ real, ...p }) => ({ ...p, ...(real !== p.name && { real }), notified: !!p.notified, owner: p.id === me.space.owner_id })),
    invites: mine ? invites.map((i) => ({ ...i, own: !!i.own })) : [],
    pushKey: publicKey,
  });
}

// { name } is what the one asking calls this person from now on, in every Honeydew they share. Empty takes it off.
// Nobody else sees it, and it doesn't change what the person calls themselves.
async function nickname(request, env, me, id) {
  const { name } = await body(request);
  if (name != null && typeof name !== 'string') throw new HttpError(400, 'name must be text');
  if (id === me.id) throw new HttpError(400, 'Change your own name under Your name');
  const there = await env.DB.prepare('SELECT 1 FROM members WHERE space_id = ? AND person_id = ?').bind(me.space.id, id).first();
  if (!there) throw new HttpError(404, "They're not in this Honeydew");
  const clean = (name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  await (clean
    ? env.DB.prepare('INSERT INTO nicknames (owner_id, person_id, name) VALUES (?1, ?2, ?3) ON CONFLICT (owner_id, person_id) DO UPDATE SET name = ?3').bind(me.id, id, clean)
    : env.DB.prepare('DELETE FROM nicknames WHERE owner_id = ? AND person_id = ?').bind(me.id, id)).run();
  return listPeople(env, me);
}

async function rename(request, env, me) {
  const { name } = await body(request);
  await env.DB.prepare('UPDATE people SET name = ? WHERE id = ?').bind(cleanName(name).slice(0, 40), me.id).run();
  return listPeople(env, me);
}

// The owner can take anyone else out of the space, and anyone but the owner can leave.
async function remove(env, me, id) {
  const { owner_id: owner, id: space } = me.space;
  if (id === owner) throw new HttpError(400, "The owner can't leave");
  if (me.id !== owner && me.id !== id) throw new HttpError(403, 'Only the owner of this Honeydew can do that');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM members WHERE space_id = ? AND person_id = ?').bind(space, id),
    // Those who were looking at it see another of theirs, if they have one.
    env.DB.prepare('UPDATE people SET space_id = (SELECT min(space_id) FROM members WHERE person_id = ?1) WHERE id = ?1 AND space_id = ?2').bind(id, space),
  ]);
  return json({ ok: true });
}

// ---------- notifications ----------

async function subscribe(request, env, me) {
  const { endpoint, keys } = await body(request);
  if (typeof endpoint !== 'string' || !URL.canParse(endpoint) || new URL(endpoint).protocol !== 'https:'
    || !/^[\w-]{87}$/.test(keys?.p256dh) || !/^[\w-]{22}$/.test(keys?.auth)) throw new HttpError(400, 'Not a push subscription');
  await env.DB.batch([
    // The same browser may have been someone else's before.
    env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, person_id, p256dh, auth) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT (endpoint) DO UPDATE SET person_id = ?2, p256dh = ?3, auth = ?4`).bind(endpoint, me.id, keys.p256dh, keys.auth),
    env.DB.prepare(`DELETE FROM push_subscriptions WHERE person_id = ?1 AND endpoint NOT IN
      (SELECT endpoint FROM push_subscriptions WHERE person_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2)`).bind(me.id, MAX_SUBSCRIPTIONS),
  ]);
  return listPeople(env, me);
}

async function unsubscribe(request, env, me) {
  const { endpoint } = await body(request);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND person_id = ?').bind(String(endpoint), me.id).run();
  return listPeople(env, me);
}

// Sends to every phone of everyone in the space but `me`, or of one of them if `only` is that person's id. Answers the names it reached and the names it didn't.
export async function tellOthers(env, me, origin, { hash, ...rest }, urgency, only = null) {
  // Opens the space it is about, whichever one they were looking at.
  const message = { ...rest, url: `/?space=${me.space.id}${hash}` };
  // The same words go in the log behind the bell, without the sender's name: each reader has their own name for them.
  if (rest.title) await log(env, me, { verb: rest.title.startsWith(`${me.name} `) ? rest.title.slice(me.name.length + 1) : rest.title, what: rest.body, hash, only });
  // name: what the sender calls them, for the sender's answer. calls_me: what they call the sender, for the message.
  const { results } = await env.DB.prepare(`SELECT people.id, ${nameFor(me.id)} AS name, endpoint, p256dh, auth,
      (SELECT name FROM nicknames WHERE owner_id = people.id AND person_id = ?2) AS calls_me FROM people
    JOIN members ON members.person_id = people.id
    LEFT JOIN push_subscriptions ON push_subscriptions.person_id = people.id
    WHERE members.space_id = ?1 AND people.id <> ?2 AND (?3 IS NULL OR people.id = ?3) ORDER BY people.id`).bind(me.space.id, me.id, only).all();
  const reached = new Set();
  if (results.some((r) => r.endpoint)) {
    const keys = await vapid(env);
    await Promise.all(results.filter((r) => r.endpoint).map(async (r) => {
      try {
        // A title begins with the sender's name ("Sam nudged you"): each person reads their own name for the sender.
        const named = r.calls_me && message.title?.startsWith(me.name) ? { ...message, title: r.calls_me + message.title.slice(me.name.length) } : message;
        const status = await send(keys, r, JSON.stringify(named), { subject: origin, urgency });
        if (status >= 200 && status < 300) reached.add(r.id);
        else if (status === 404 || status === 410) await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(r.endpoint).run();
        else console.error(`Push service answered ${status}`);
      } catch (err) { console.error('Push failed', err); }
    }));
  }
  const names = new Map(results.map((r) => [r.id, r.name]));
  return {
    sent: [...names].filter(([id]) => reached.has(id)).map(([, name]) => name),
    missed: [...names].filter(([id]) => !reached.has(id)).map(([, name]) => name),
  };
}

const at = (places) => (places.length ? ` (${places.join(', ')})` : '');

// After tasks were added or items put on a list. It never makes the adding fail. It waits a little first,
// because the place is often picked right after, and what is taken off again needs no notification.
export function tellAdded(request, env, ctx, me, table, ids) {
  ctx.waitUntil((async () => {
    await new Promise((resolve) => setTimeout(resolve, env.TELL_AFTER_MS ?? 10_000)); // Workers get at most 30 s
    const { results: [first, ...rest] } = await env.DB.prepare(`SELECT name, places FROM ${table}
      WHERE space_id = ? AND ${table === 'tasks' ? 'done_at IS NULL' : 'needed_at IS NOT NULL'} AND id IN (SELECT value FROM json_each(?)) ORDER BY id`)
      .bind(me.space.id, JSON.stringify(ids)).all();
    if (!first) return;
    await tellOthers(env, me, new URL(request.url).origin, {
      title: `${me.name} added ${table === 'tasks' ? 'a task' : 'to the list'}`,
      body: first.name + at(JSON.parse(first.places)) + (rest.length ? ` and ${rest.length} more` : ''),
      hash: table === 'tasks' ? '#tasks' : '#list',
      tag: 'added', // one for all, so adding several things in a row shows one notification, the latest
    }, 'normal');
  })().catch((err) => console.error('Notification failed', err)));
}

// { task: 3 }, { item: 5 }, or {} for everything that is left. A repeating task that was done is needed again early.
async function nudge(request, env, me) {
  const { task, item } = await body(request);
  await bringBack(env, me.space);
  if (task !== undefined) {
    await env.DB.prepare('UPDATE tasks SET done_at = NULL, due_at = NULL WHERE id = ? AND space_id = ? AND done_at IS NOT NULL AND (repeat_days IS NOT NULL OR repeat_months IS NOT NULL)')
      .bind(Number(task), me.space.id).run();
  }
  let message;
  if (task !== undefined || item !== undefined) {
    const row = task !== undefined
      ? await env.DB.prepare('SELECT name, places FROM tasks WHERE id = ? AND space_id = ? AND done_at IS NULL').bind(Number(task), me.space.id).first()
      : await env.DB.prepare('SELECT name, places FROM items WHERE id = ? AND space_id = ? AND needed_at IS NOT NULL').bind(Number(item), me.space.id).first();
    if (!row) throw new HttpError(404, "That isn't left to do any more");
    const what = row.name + at(JSON.parse(row.places));
    message = task !== undefined
      ? { body: what, hash: '#tasks', tag: `task-${Number(task)}` }
      : { body: `Get ${what}`, hash: '#list', tag: `item-${Number(item)}` };
  } else {
    const left = await env.DB.prepare(`SELECT (SELECT count(*) FROM tasks WHERE space_id = ?1 AND done_at IS NULL) AS tasks,
      (SELECT count(*) FROM items WHERE space_id = ?1 AND needed_at IS NOT NULL) AS items`).bind(me.space.id).first();
    if (!left.tasks && !left.items) throw new HttpError(400, 'Nothing is left to do');
    const parts = [left.tasks && `${left.tasks} to do`, left.items && `${left.items} to get`].filter(Boolean);
    message = { body: parts.join(', '), hash: left.tasks ? '#tasks' : '#list', tag: 'all' };
  }
  return json(await tellOthers(env, me, new URL(request.url).origin, { title: `${me.name} nudged you`, ...message }, 'high'));
}
