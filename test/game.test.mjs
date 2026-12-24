// Game mode: points for finished tasks, and rewards people set for each other.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './app.mjs';

let BASE, stop;
before(async () => { ({ base: BASE, stop } = await startApp(8792)); });
after(() => stop());

const as = (email) => async (path, method = 'GET', json) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-Test-User': email }, body: json && JSON.stringify(json) });
  return { status: res.status, data: await res.json() };
};
const ann = as('ann@example.com');
const bob = as('bob@example.com');
const cat = as('cat@example.com');
const join = async (who, own = false) => who(`/api/join/${(await ann('/api/invites', 'POST', { own })).data.token}`, 'POST');
const add = async (json) => (await ann('/api/tasks', 'POST', json)).data.task;
const done = (who, id, json = { done: true }) => who(`/api/tasks/${id}`, 'PUT', json);
const scores = async () => Object.fromEntries((await ann('/api/game')).data.scores.map((p) => [p.name, [p.earned, p.points]]));

test('finished tasks earn points while the mode is on', async () => {
  await ann('/api/items');
  await join(bob);
  await join(cat, true);
  const early = await add({ name: 'Before' });
  await done(bob, early.id);
  assert.equal((await ann('/api/game')).data.on, false);
  assert.equal((await bob('/api/game', 'PUT', { on: true })).data.on, true, 'anyone in the space can turn it on');
  assert.deepEqual(await scores(), { ann: [0, 0], bob: [0, 0] });
  await done(bob, early.id, { name: 'Renamed' });
  assert.deepEqual(await scores(), { ann: [0, 0], bob: [0, 0] }, 'nothing for what was done before');

  assert.equal((await ann('/api/tasks', 'POST', { name: 'x', points: 1000 })).status, 400);
  const big = await add({ name: 'Bathroom', points: 20 });
  await done(bob, big.id);
  await done(ann, big.id); // already done
  assert.deepEqual(await scores(), { bob: [20, 20], ann: [0, 0] });
  await done(ann, big.id, { done: false });
  assert.deepEqual(await scores(), { ann: [0, 0], bob: [0, 0] }, 'an undo takes them back');
  await done(bob, big.id);
  await ann(`/api/tasks/${big.id}`, 'DELETE');
  assert.deepEqual(await scores(), { bob: [20, 20], ann: [0, 0] }, 'a deleted task still counts');
});

test('a repeating task earns once a day', async () => {
  const litter = await add({ name: 'Cat litter', repeat_days: 1 });
  await done(ann, litter.id);
  for (const who of [ann, bob]) {
    await done(who, litter.id, { done: false });
    await done(who, litter.id);
  }
  assert.deepEqual(await scores(), { bob: [20, 20], ann: [10, 10] });
});

test('rewards are set for someone else, and unlocked with points', async () => {
  const { me: annId, scores: all } = (await ann('/api/game')).data;
  const bobId = all.find((p) => p.name === 'bob').id;
  const catId = (await cat('/api/game')).data.me;
  const set = (json) => ann('/api/rewards', 'POST', { name: 'Breakfast in bed', cost: 15, for: bobId, ...json });
  for (const [json, status] of [[{ for: annId }, 400], [{ for: catId }, 404], [{ cost: 0 }, 400], [{ cost: 1.5 }, 400], [{ name: ' ' }, 400]]) {
    assert.equal((await set(json)).status, status, JSON.stringify(json));
  }
  const [reward] = (await set()).data.rewards;
  await set({ name: 'Movie night' });
  const at = `/api/rewards/${reward.id}`;

  assert.equal((await ann(`${at}/unlock`, 'POST')).status, 403);
  assert.equal((await bob(`${at}/given`, 'POST')).status, 400, 'not unlocked yet');
  assert.equal((await bob(at, 'DELETE')).status, 403);
  for (const [path, method] of [[`${at}/unlock`, 'POST'], [`${at}/given`, 'POST'], [at, 'DELETE']]) {
    assert.equal((await cat(path, method)).status, 404, 'another household');
  }
  assert.deepEqual((await cat('/api/game')).data.rewards, []);

  // Points for one of the two: tapping both at once unlocks only one.
  const movie = (await bob('/api/game')).data.rewards.find((r) => r.name === 'Movie night');
  const both = await Promise.all([reward, movie].map((r) => bob(`/api/rewards/${r.id}/unlock`, 'POST')));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
  assert.deepEqual((await scores()).bob, [20, 5]);

  const unlocked = (await ann('/api/game')).data.rewards.find((r) => r.unlocked_at);
  await ann(`/api/rewards/${unlocked.id}`, 'DELETE');
  assert.deepEqual((await scores()).bob, [20, 20], 'taking it back returns the points');
  const [left] = (await ann('/api/game')).data.rewards;
  await bob(`/api/rewards/${left.id}/unlock`, 'POST');
  assert.deepEqual((await bob(`/api/rewards/${left.id}/given`, 'POST')).data.rewards, []);
  assert.deepEqual((await scores()).bob, [20, 5], 'what was given stays spent');
});

test('turning it off keeps the points', async () => {
  await ann('/api/game', 'PUT', { on: false });
  const { id } = await add({ name: 'Mow' });
  await done(ann, id);
  assert.deepEqual(await scores(), { bob: [20, 5], ann: [10, 10] });
  assert.equal((await ann('/api/game', 'PUT', { on: 'yes' })).status, 400);
});
