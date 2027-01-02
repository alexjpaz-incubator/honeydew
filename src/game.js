// Game mode, for each space that turns it on: finished tasks earn points, and people spend them on rewards
// that they set for each other. The points of a finished task are in completions.points (src/worker.js).
import { nameFor } from './names.js';
import { HttpError, body, cleanName, json } from './http.js';
import { tellOthers } from './people.js';

export const WORTH = [5, 10, 20]; // what a task can earn: quick, normal, big
const MAX_COST = 10_000;
const MAX_REWARDS = 100; // in a space, not counting those that were given

// What someone has left: all they earned, less what they unlocked. Both ids are SQL.
const EARNED = (space, person) => `(SELECT coalesce(sum(points), 0) FROM completions WHERE space_id = ${space} AND person_id = ${person})`;
const SPENT = (space, person) => `(SELECT coalesce(sum(cost), 0) FROM rewards WHERE space_id = ${space} AND for_id = ${person} AND unlocked_at IS NOT NULL)`;

// Answers a request about the game, or undefined if it is about something else.
export async function gameRoute(request, env, ctx, me, path) {
  const { method } = request;
  let m;
  if (path === '/api/game' && method === 'GET') return show(env, me);
  if (path === '/api/game' && method === 'PUT') return turn(request, env, me);
  if (path === '/api/rewards' && method === 'POST') return addReward(request, env, ctx, me);
  if ((m = path.match(/^\/api\/rewards\/(\d+)$/)) && method === 'DELETE') return removeReward(env, me, Number(m[1]));
  if ((m = path.match(/^\/api\/rewards\/(\d+)\/unlock$/)) && method === 'POST') return unlock(request, env, ctx, me, Number(m[1]));
  if ((m = path.match(/^\/api\/rewards\/(\d+)\/given$/)) && method === 'POST') return given(env, me, Number(m[1]));
}

// Everyone's score, and the rewards between people who are still here. Those that were given are left out.
async function show(env, me) {
  const [{ results: [{ game }] }, { results: scores }, { results: rewards }] = await env.DB.batch([
    env.DB.prepare('SELECT game FROM spaces WHERE id = ?').bind(me.space.id),
    env.DB.prepare(`SELECT id, ${nameFor(me.id)} AS name, ${EARNED('?1', 'people.id')} AS earned, ${EARNED('?1', 'people.id')} - ${SPENT('?1', 'people.id')} AS points
      FROM people JOIN members ON person_id = id WHERE members.space_id = ?1 ORDER BY earned DESC, id`).bind(me.space.id),
    env.DB.prepare(`SELECT id, name, cost, from_id, for_id, unlocked_at FROM rewards WHERE space_id = ?1 AND given_at IS NULL
      AND from_id IN (SELECT person_id FROM members WHERE space_id = ?1) AND for_id IN (SELECT person_id FROM members WHERE space_id = ?1)
      ORDER BY cost, id`).bind(me.space.id),
  ]);
  return json({ on: !!game, me: me.id, space: me.space.id, scores, rewards });
}

// Turning it off keeps the points and rewards for when it is turned on again.
async function turn(request, env, me) {
  const { on } = await body(request);
  if (typeof on !== 'boolean') throw new HttpError(400, 'on must be true or false');
  await env.DB.prepare('UPDATE spaces SET game = ? WHERE id = ?').bind(on ? 1 : 0, me.space.id).run();
  return show(env, me);
}

// { name, cost, for: the id of someone else in the space }
async function addReward(request, env, ctx, me) {
  const { name: typed, cost, for: person } = await body(request);
  const name = cleanName(typed);
  if (!Number.isInteger(cost) || cost < 1 || cost > MAX_COST) throw new HttpError(400, `The cost must be from 1 to ${MAX_COST} points`);
  if (person === me.id) throw new HttpError(400, 'Rewards are for each other. Pick someone else');
  const { there, n } = await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM members WHERE space_id = ?1 AND person_id = ?2) AS there,
    (SELECT count(*) FROM rewards WHERE space_id = ?1 AND given_at IS NULL) AS n`).bind(me.space.id, Number(person)).first();
  if (!there) throw new HttpError(404, "They don't share this Honeydew");
  if (n >= MAX_REWARDS) throw new HttpError(400, `At most ${MAX_REWARDS} rewards at a time`);
  await env.DB.prepare('INSERT INTO rewards (space_id, name, cost, from_id, for_id) VALUES (?, ?, ?, ?, ?)')
    .bind(me.space.id, name, cost, me.id, person).run();
  tell(request, env, ctx, me, person, { title: `${me.name} set a reward for you`, body: `${name} (${cost} points)` });
  return show(env, me);
}

async function requireReward(env, me, id) {
  const reward = await env.DB.prepare('SELECT * FROM rewards WHERE id = ? AND space_id = ? AND given_at IS NULL').bind(id, me.space.id).first();
  if (!reward) throw new HttpError(404, 'That reward is gone');
  return reward;
}

// Only by whoever set it. If it was unlocked, the points go back.
async function removeReward(env, me, id) {
  const { from_id: from } = await requireReward(env, me, id);
  if (from !== me.id) throw new HttpError(403, 'Only the person who set a reward can take it back');
  await env.DB.prepare('DELETE FROM rewards WHERE id = ?').bind(id).run();
  return show(env, me);
}

async function unlock(request, env, ctx, me, id) {
  const reward = await requireReward(env, me, id);
  if (reward.for_id !== me.id) throw new HttpError(403, 'That reward is for someone else');
  if (reward.unlocked_at) return show(env, me);
  // Checked and spent in one statement, so two taps can't spend the same points twice.
  const { meta } = await env.DB.prepare(`UPDATE rewards SET unlocked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?1 AND unlocked_at IS NULL AND cost <= ${EARNED('?2', '?3')} - ${SPENT('?2', '?3')}`).bind(id, me.space.id, me.id).run();
  if (!meta.changes) throw new HttpError(400, 'Not enough points yet');
  tell(request, env, ctx, me, reward.from_id, { title: `${me.name} unlocked a reward`, body: reward.name });
  return show(env, me);
}

// Either of the two can say that it happened.
async function given(env, me, id) {
  const reward = await requireReward(env, me, id);
  if (![reward.from_id, reward.for_id].includes(me.id)) throw new HttpError(403, 'That reward is for someone else');
  if (!reward.unlocked_at) throw new HttpError(400, "That reward isn't unlocked yet");
  await env.DB.prepare("UPDATE rewards SET given_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").bind(id).run();
  return show(env, me);
}

const tell = (request, env, ctx, me, person, message) => ctx.waitUntil(
  tellOthers(env, me, new URL(request.url).origin, { ...message, hash: '#rewards', tag: 'reward' }, 'normal', person)
    .catch((err) => console.error('Notification failed', err)),
);
