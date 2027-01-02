// Whose Honeydew a request is about. A space is one household's; people see only the spaces they are in.
import { Buffer } from 'node:buffer';
import { HttpError, body, cleanName, json } from './http.js';
import { PLACE_COLORS, PLACE_ICONS, looksOf } from './places.js';

const MAX_PEOPLE = 30; // in a space, with invites
const LINK_DAYS = 7;
const MAX_OWN = 5;
const MAX_PLACES = 20;

const NOT_INVITED = (email) => new HttpError(403, `${email} isn't invited to Honeydew yet. If someone sent you an invite link, open that. If not, ask them for one.`);

// The person with this address and the space they are looking at: { id, name, email, space: { id, name, places, looks, owner_id } }.
// looks says how each place is drawn: { place: { icon, color } }. viewer is the person again, for the names they see.
// Every query about items, lists and tasks takes its space from here. wanted: the space that the page shows, if it said.
export async function enter(env, email, wanted) {
  const find = () => env.DB.prepare(`SELECT p.id, p.name, p.email, s.id AS space_id, s.name AS space_name, s.places, s.place_looks, s.owner_id
    FROM people p JOIN members m ON m.person_id = p.id JOIN spaces s ON s.id = m.space_id
    WHERE p.email = ?1 AND s.id = coalesce(?2, p.space_id)`).bind(email, wanted ?? null).first();
  let row = await find();
  if (!row) {
    if (wanted != null) throw new HttpError(403, "You're not in this Honeydew any more. Open the app again.");
    await arrive(env, email);
    row = await find();
  }
  return {
    id: row.id, name: row.name, email: row.email,
    space: { id: row.space_id, name: row.space_name, places: JSON.parse(row.places), looks: looksOf(JSON.parse(row.places), JSON.parse(row.place_looks)), owner_id: row.owner_id, viewer: row.id },
  };
}

// The first person ever, or someone who left the space they were looking at. Everyone else needs an invite link first.
async function arrive(env, email) {
  // One batch, which D1 runs as a transaction: a page sends several requests at once, so all of them may be the first.
  await env.DB.batch([
    env.DB.prepare('INSERT INTO people (email, name) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM people)').bind(email, firstName(email)),
    // The first person ever gets the space that was there before there were people.
    env.DB.prepare(`UPDATE spaces SET owner_id = (SELECT id FROM people WHERE email = ?)
      WHERE id = 1 AND owner_id IS NULL AND (SELECT count(*) FROM people) = 1`).bind(email),
    ...furnish(env, email),
  ]);
  const there = await env.DB.prepare(`SELECT id, (SELECT min(space_id) FROM members WHERE person_id = id) AS space
    FROM people WHERE email = ?`).bind(email).first();
  if (!there?.space) throw NOT_INVITED(email);
  await look(env, there.id, there.space);
}

const firstName = (email) => email.split('@')[0].slice(0, 40);

// What a new space needs: its owner in it, and a first list, because an item that is needed is always on one.
const furnish = (env, email) => [
  env.DB.prepare('INSERT OR IGNORE INTO members (space_id, person_id) SELECT id, owner_id FROM spaces WHERE owner_id = (SELECT id FROM people WHERE email = ?)').bind(email),
  env.DB.prepare(`INSERT INTO lists (space_id, name) SELECT id, 'To get' FROM spaces
    WHERE owner_id = (SELECT id FROM people WHERE email = ?) AND NOT EXISTS (SELECT 1 FROM lists WHERE space_id = spaces.id)`).bind(email),
];

// ---------- invite links ----------

const FRESH = `created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${LINK_DAYS} days')`;

// For someone who opened an invite link, who may not be in any space yet. GET says what it is for, POST joins.
export async function joinRoute(request, env, email, token) {
  // `inside`: they already have what the link gives, so it is kept for the person it is meant for.
  const link = await env.DB.prepare(`SELECT s.name AS space, o.name AS by, i.own, CASE WHEN i.own
      THEN EXISTS (SELECT 1 FROM spaces JOIN people ON people.id = owner_id WHERE email = ?2)
      ELSE EXISTS (SELECT 1 FROM members JOIN people ON people.id = person_id WHERE members.space_id = i.space_id AND email = ?2) END AS inside
    FROM invites i JOIN spaces s ON s.id = i.space_id JOIN people o ON o.id = s.owner_id
    WHERE i.token = ?1 AND i.${FRESH}`).bind(token, email).first();
  const used = () => new HttpError(404, 'This invite link was already used, or is too old. Ask for a new one.');
  if (!link) throw used();
  if (request.method === 'GET') return json({ ...link, own: !!link.own, inside: !!link.inside, email });
  if (request.method !== 'POST') throw new HttpError(404, 'Not found');
  if (link.inside) throw new HttpError(409, "You're already in");

  const open = `FROM invites WHERE token = ?1 AND ${FRESH}`;
  // One transaction, and the link goes in it, so it works for one person only.
  const results = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO people (email, name) SELECT ?2, ?3 ${open}`).bind(token, email, firstName(email)),
    env.DB.prepare(`INSERT INTO spaces (name, owner_id) SELECT name || '''s Honeydew', id FROM people
      WHERE email = ?2 AND EXISTS (SELECT 1 ${open} AND own) AND NOT EXISTS (SELECT 1 FROM spaces WHERE owner_id = people.id)`).bind(token, email),
    ...furnish(env, email),
    env.DB.prepare(`INSERT OR IGNORE INTO members (space_id, person_id)
      SELECT space_id, (SELECT id FROM people WHERE email = ?2) ${open} AND NOT own`).bind(token, email),
    env.DB.prepare(`UPDATE people SET space_id = (SELECT CASE WHEN own THEN (SELECT min(id) FROM spaces WHERE owner_id = people.id) ELSE invites.space_id END ${open})
      WHERE email = ?2 AND EXISTS (SELECT 1 ${open})`).bind(token, email),
    env.DB.prepare(`DELETE ${open} RETURNING id`).bind(token),
  ]);
  if (!results.at(-1).results.length) throw used();
  return json({ ok: true });
}

const look = (env, id, space) => env.DB.prepare('UPDATE people SET space_id = ? WHERE id = ?').bind(space, id).run();

const ownerOnly = (me) => {
  if (me.space.owner_id !== me.id) throw new HttpError(403, 'Only the owner of this Honeydew can do that');
};

// Answers a request about spaces and invites, or undefined if it is about something else.
export async function spacesRoute(request, env, me, path) {
  const { method } = request;
  let m;
  if (path === '/api/spaces' && method === 'POST') return startOwn(env, me);
  if (path === '/api/spaces/current' && method === 'PUT') return change(request, env, me);
  if (path === '/api/space' && method === 'PUT') return editSpace(request, env, me);
  if (path === '/api/invites' && method === 'POST') return invite(request, env, me);
  if ((m = path.match(/^\/api\/invites\/(\d+)$/)) && method === 'DELETE') return uninvite(env, me, Number(m[1]));
}

async function startOwn(env, me) {
  const own = await env.DB.prepare('SELECT count(*) AS n FROM spaces WHERE owner_id = ?').bind(me.id).first('n');
  if (own >= MAX_OWN) throw new HttpError(400, `You can have at most ${MAX_OWN} of your own`);
  const [{ results: [{ id }] }] = await env.DB.batch([
    env.DB.prepare("INSERT INTO spaces (name, owner_id) SELECT name || '''s Honeydew', id FROM people WHERE id = ? RETURNING id").bind(me.id),
    ...furnish(env, me.email),
  ]);
  await look(env, me.id, id);
  return json({ id }, 201);
}

async function change(request, env, me) {
  const { id } = await body(request);
  const there = await env.DB.prepare('SELECT 1 FROM members WHERE space_id = ? AND person_id = ?').bind(Number(id), me.id).first();
  if (!there) throw new HttpError(404, "You're not in that Honeydew");
  await look(env, me.id, Number(id));
  return json({ id: Number(id) });
}

// Any of { name, places, looks }. Items and tasks with a place that is removed stay, without it. looks gives some
// places a shape and a color: { Home: { icon: 'cabin', color: 'blue' } }. A place that is left out keeps its look.
async function editSpace(request, env, me) {
  ownerOnly(me);
  const { name, places, looks = {} } = await body(request);
  if (places !== undefined && (!Array.isArray(places) || places.some((p) => typeof p !== 'string'))) throw new HttpError(400, 'places must be a list of names');
  const names = (places ?? me.space.places).map((p) => p.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean);
  const unique = names.filter((n, i) => names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
  if (unique.length > MAX_PLACES) throw new HttpError(400, `At most ${MAX_PLACES} places`);
  if (!looks || typeof looks !== 'object' || Array.isArray(looks)) throw new HttpError(400, 'looks must be an object');
  for (const [place, look] of Object.entries(looks)) {
    if (!unique.includes(place)) throw new HttpError(400, 'Unknown place');
    if (!PLACE_ICONS.includes(look?.icon) || !PLACE_COLORS.includes(look?.color)) throw new HttpError(400, 'Unknown icon or color');
  }
  // Saved whole, so a place keeps the color it shows now when another place is removed.
  const drawn = looksOf(unique, { ...me.space.looks, ...looks });
  await env.DB.prepare('UPDATE spaces SET name = ?, places = ?, place_looks = ? WHERE id = ?')
    .bind(name === undefined ? me.space.name : cleanName(name).slice(0, 40), JSON.stringify(unique), JSON.stringify(drawn), me.space.id).run();
  return json({ ok: true });
}

// { label, own }: who it is for, and whether they start a Honeydew of their own instead of sharing this one.
async function invite(request, env, me) {
  ownerOnly(me);
  const { label = '', own = false } = await body(request);
  if (typeof label !== 'string') throw new HttpError(400, 'label must be text');
  await env.DB.prepare(`DELETE FROM invites WHERE space_id = ? AND NOT ${FRESH}`).bind(me.space.id).run();
  const n = await env.DB.prepare('SELECT (SELECT count(*) FROM members WHERE space_id = ?1) + (SELECT count(*) FROM invites WHERE space_id = ?1) AS n')
    .bind(me.space.id).first('n');
  if (n >= MAX_PEOPLE) throw new HttpError(400, `At most ${MAX_PEOPLE} people and invites`);
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
  await env.DB.prepare('INSERT INTO invites (token, label, space_id, own) VALUES (?, ?, ?, ?)')
    .bind(token, label.trim().slice(0, 40), me.space.id, own === true ? 1 : 0).run();
  return json({ token }, 201);
}

export const invitesOf = (env, space) => env.DB.prepare(`SELECT id, token, label, own FROM invites WHERE space_id = ? AND ${FRESH} ORDER BY id`).bind(space);

async function uninvite(env, me, id) {
  ownerOnly(me);
  await env.DB.prepare('DELETE FROM invites WHERE id = ? AND space_id = ?').bind(id, me.space.id).run();
  return json({ ok: true });
}
