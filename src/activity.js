// The log behind the bell: what people in a space did, newest first. Every notification that is sent is a line
// here too, so someone whose phone missed it can still read it.
import { json } from './http.js';
import { nameFor } from './names.js';

const KEEP = 300; // lines in a space, roughly: ids are shared by all spaces
const SHOWN = 60;

// Statements for a batch: the line, and the oldest ones out.
export const logged = (env, me, { verb, what = '', hash = '', ref = null, only = null }) => [
  env.DB.prepare('INSERT INTO activity (space_id, person_id, for_id, verb, what, hash, ref) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(me.space.id, me.id, only, verb, String(what).slice(0, 200), hash, ref),
  env.DB.prepare('DELETE FROM activity WHERE space_id = ?1 AND id IN (SELECT id FROM activity WHERE space_id = ?1 ORDER BY id DESC LIMIT -1 OFFSET ?2)').bind(me.space.id, KEEP),
];

// Never makes what it is about fail.
export const log = (env, me, line) => env.DB.batch(logged(env, me, line)).catch((err) => console.error('Log failed', err));

// Takes back lines that an undo made untrue: the latest `verb` about each ref, if it is newer than `since` (ISO time).
export const unlogged = (env, space, verb, refs, since = '') => env.DB.prepare(`DELETE FROM activity WHERE space_id = ?1 AND verb = ?2 AND at >= ?4
  AND id IN (SELECT max(id) FROM activity WHERE space_id = ?1 AND verb = ?2 AND ref IN (SELECT value FROM json_each(?3)) GROUP BY ref)`).bind(space.id, verb, JSON.stringify(refs), since);

// [{ id, who, mine, verb, what, hash, at }]: who is what the reader calls that person. A line about one person
// is shown to that person and the one who did it.
async function list(env, me) {
  const { results } = await env.DB.prepare(`SELECT a.id, a.person_id, ${nameFor(me.id)} AS who, ${nameFor(me.id, 'them.id', 'them.name')} AS whom, a.verb, a.what, a.hash, a.at
    FROM activity a JOIN people ON people.id = a.person_id LEFT JOIN people them ON them.id = a.for_id
    WHERE a.space_id = ?1 AND (a.for_id IS NULL OR a.for_id = ?2 OR a.person_id = ?2) ORDER BY a.id DESC LIMIT ?3`).bind(me.space.id, me.id, SHOWN).all();
  return json({ activity: results.map(({ person_id: by, whom, verb, ...line }) => {
    const mine = by === me.id;
    // "Sam nudged you" reads "You nudged the others" to Sam.
    return { ...line, mine, verb: mine ? verb.replace(/\byou$/, whom ?? 'the others') : verb };
  }) });
}

export function activityRoute(request, env, me, path) {
  if (path === '/api/activity' && request.method === 'GET') return list(env, me);
  return null;
}
