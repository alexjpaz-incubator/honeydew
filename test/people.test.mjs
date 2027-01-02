// Two people, with a stand-in for the push services of Google and Apple.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { startApp } from './app.mjs';

let BASE, stop, service;
const pushes = []; // { path, headers }
before(async () => {
  service = createServer((req, res) => {
    pushes.push({ path: req.url, headers: req.headers });
    req.resume().on('end', () => { res.statusCode = req.url === '/gone' ? 410 : 201; res.end(); });
  }).listen(8797, '127.0.0.1');
  ({ base: BASE, stop } = await startApp(8796));
});
after(() => { stop(); service.close(); });

const as = (email) => async (path, method = 'GET', json) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(email && { 'X-Test-User': email }) }, body: json && JSON.stringify(json) });
  return { status: res.status, data: await res.json() };
};
const ann = as('Ann@example.com');
const bob = as('bob@example.com');
const nobody = as();

// A browser's subscription, with a real key so the message can be encrypted for it.
async function phone(path) {
  const { publicKey } = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('base64url');
  return { endpoint: `https://push.test${path}`, keys: { p256dh, auth: randomBytes(16).toString('base64url') } };
}
const arrived = async (n) => {
  for (let i = 0; i < 40 && pushes.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 500)); // anything too many would show up now
  assert.equal(pushes.length, n);
  return pushes.splice(0);
};

test('people join by invite, and nudge each other', async () => {
  assert.equal((await nobody('/api/people')).status, 403);
  await ann('/api/people');
  assert.equal((await bob('/api/people')).status, 403, 'not invited yet');
  const { status, data: invite } = await ann('/api/invites', 'POST', { label: ' Bob ' });
  assert.equal(status, 201);
  assert.deepEqual((await ann('/api/people')).data.invites.map((i) => [i.label, i.token]), [['Bob', invite.token]]);
  assert.equal((await bob(`/api/join/${invite.token}`, 'POST')).status, 200);
  const { me, people, pushKey } = (await bob('/api/people')).data;
  assert.deepEqual(people.map((p) => [p.name, p.email, p.notified]), [['ann', 'ann@example.com', false], ['bob', 'bob@example.com', false]]);
  assert.equal(me, people[1].id);

  const { task } = (await ann('/api/tasks', 'POST', { name: 'Fix the bathroom', places: ['Home'] })).data;
  await arrived(0);
  assert.deepEqual((await ann('/api/nudge', 'POST', { task: task.id })).data, { sent: [], missed: ['bob'] });

  assert.equal((await bob('/api/push', 'PUT', { endpoint: 'http://push.test/bob', keys: {} })).status, 400);
  assert.equal((await bob('/api/push', 'PUT', await phone('/bob'))).data.people[1].notified, true);
  assert.deepEqual((await ann('/api/nudge', 'POST', { task: task.id })).data, { sent: ['bob'], missed: [] });
  const [push] = await arrived(1);
  assert.equal(push.path, '/bob');
  assert.equal(push.headers['content-encoding'], 'aes128gcm');

  // The signature has to match the key that browsers subscribe with.
  const [, token, key] = push.headers.authorization.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(key, pushKey);
  const raw = Buffer.from(key, 'base64url');
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  const [head, claims, signature] = token.split('.');
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://push.test');

  // One that repeats can be nudged about before it is due, which brings it back.
  const { id: litter } = (await bob('/api/tasks', 'POST', { name: 'Cat litter', repeat_days: 7 })).data.task;
  await bob(`/api/tasks/${litter}`, 'PUT', { done: true });
  assert.deepEqual((await ann('/api/nudge', 'POST', { task: litter })).data.sent, ['bob']);
  await arrived(1);
  assert.equal((await ann('/api/tasks')).data.tasks.find((t) => t.id === litter).done_at, null);
  await bob(`/api/tasks/${litter}`, 'DELETE');

  await ann(`/api/tasks/${task.id}`, 'PUT', { done: true });
  assert.equal((await ann('/api/nudge', 'POST', { task: task.id })).status, 404);
  assert.equal((await ann('/api/nudge', 'POST', {})).status, 400, 'nothing is left');
});

test('adding something tells the others once, and not the one who added it', async () => {
  await ann('/api/push', 'PUT', await phone('/ann'));
  await ann('/api/tasks', 'POST', { name: 'Mow' });
  assert.deepEqual((await arrived(1)).map((p) => p.path), ['/bob']);

  const { item } = (await bob('/api/items', 'POST', { name: 'Eggs' })).data;
  const need = (json) => bob(`/api/items/${item.id}/need`, 'PUT', json);
  await need({ needed: true });
  await need({ needed: true, places: ['Home'] });
  assert.deepEqual((await arrived(1)).map((p) => p.path), ['/ann']);
  await need({ needed: false });
  await need({ needed: true, quiet: true });
  // Taken off again right away.
  const { id: rice } = (await bob('/api/items', 'POST', { name: 'Rice' })).data.item;
  await bob(`/api/items/${rice}/need`, 'PUT', { needed: true });
  await bob(`/api/items/${rice}/need`, 'PUT', { needed: false });
  await arrived(0);

  // Several at once are one notification, and changing their place isn't news.
  const [list] = (await bob('/api/items')).data.lists;
  const bulk = (places) => bob('/api/items/bulk', 'POST', { items: [item.id, rice].map((id) => ({ id, needed: true, list_id: list.id, places, tags: [] })) });
  await need({ needed: false });
  await bulk([]);
  await arrived(1);
  await bulk(['Home']);
  await arrived(0);

  assert.deepEqual((await bob('/api/nudge', 'POST', { item: item.id })).data.sent, ['ann']);
  assert.deepEqual((await bob('/api/nudge', 'POST', {})).data.sent, ['ann']);
  await arrived(2);
});

test('names, dead subscriptions, turning off and removing someone', async () => {
  assert.equal((await ann('/api/people/me', 'PUT', { name: ' Annie ' })).data.people[0].name, 'Annie');
  const sub = await phone('/gone');
  await bob('/api/push', 'DELETE', { endpoint: 'https://push.test/bob' });
  await bob('/api/push', 'PUT', sub);
  assert.deepEqual((await ann('/api/nudge', 'POST', {})).data, { sent: [], missed: ['bob'] });
  assert.equal((await ann('/api/people')).data.people[1].notified, false, 'a dead subscription is dropped');
  await arrived(1);

  const { me, people } = (await ann('/api/people')).data;
  assert.equal((await ann(`/api/people/${me}`, 'DELETE')).status, 400, 'the owner stays');
  assert.equal((await bob(`/api/people/${me}`, 'DELETE')).status, 400);
  await bob('/api/push', 'PUT', await phone('/bob'));
  await ann(`/api/people/${people[1].id}`, 'DELETE');
  assert.deepEqual((await ann('/api/nudge', 'POST', {})).data, { sent: [], missed: [] }, 'nobody left to tell');
  assert.equal((await bob('/api/items')).status, 403);
  await arrived(0);
});

test('a nickname is seen only by the one who gave it', async () => {
  const names = async (who) => (await who('/api/people')).data.people.map((p) => [p.name, p.real]);
  // Bob left earlier, so he is invited again.
  const again = (await ann('/api/invites', 'POST', { label: 'Bob' })).data;
  await bob(`/api/join/${again.token}`, 'POST');
  const [annie, bobby] = (await ann('/api/people')).data.people;
  assert.equal((await ann(`/api/people/${annie.id}/nickname`, 'PUT', { name: 'Me' })).status, 400);
  assert.equal((await ann('/api/people/999/nickname', 'PUT', { name: 'Ghost' })).status, 404);
  const named = await ann(`/api/people/${bobby.id}/nickname`, 'PUT', { name: '  The   Boss ' });
  assert.deepEqual(named.data.people.map((p) => [p.name, p.real]), [['Annie', undefined], ['The Boss', 'bob']]);
  assert.deepEqual(await names(bob), [['Annie', undefined], ['bob', undefined]], 'Bob sees nothing of it');

  // It shows wherever his name does for her: who did a task, and the scores.
  const { task } = (await ann('/api/tasks', 'POST', { name: 'Sweep the porch' })).data;
  await bob(`/api/tasks/${task.id}`, 'PUT', { done: true });
  const doneBy = async (who) => (await who('/api/tasks')).data.tasks.find((t) => t.id === task.id).last_done_by;
  assert.deepEqual([await doneBy(ann), await doneBy(bob)], ['The Boss', 'bob']);
  assert.ok((await ann('/api/game')).data.scores.some((p) => p.name === 'The Boss'));
  assert.ok(!(await bob('/api/game')).data.scores.some((p) => p.name === 'The Boss'));
  const { task: other } = (await ann('/api/tasks', 'POST', { name: 'Rake the leaves' })).data;
  const told = (await ann('/api/nudge', 'POST', { task: other.id })).data;
  assert.deepEqual([...told.sent, ...told.missed], ['The Boss']);

  assert.deepEqual((await ann(`/api/people/${bobby.id}/nickname`, 'PUT', { name: '' })).data.people.map((p) => p.name), ['Annie', 'bob']);
});

test('the log behind the bell says who did what, in the reader\'s words', async () => {
  const log = async (who) => (await who('/api/activity')).data.activity;
  const from = (await log(ann))[0]?.id ?? 0;
  const news = async (who) => (await log(who)).filter((l) => l.id > from && !l.verb.startsWith('added')).map((l) => [l.mine ? 'You' : l.who, l.verb, l.what]).reverse();
  const people = (await ann('/api/people')).data.people;
  const bobId = people.find((p) => p.email === 'bob@example.com').id;
  await ann(`/api/people/${bobId}/nickname`, 'PUT', { name: 'Bo' });

  const { data: { task } } = await bob('/api/tasks', 'POST', { name: 'Water the plants' });
  await bob(`/api/tasks/${task.id}`, 'PUT', { done: true });
  const { data: { item } } = await bob('/api/items', 'POST', { name: 'Oat milk' });
  const list = (await bob('/api/items')).data.lists[0].id;
  await bob(`/api/items/${item.id}/need`, 'PUT', { needed: true, list_id: list, quiet: true });
  await new Promise((r) => setTimeout(r, 1100));
  await bob(`/api/items/${item.id}/need`, 'PUT', { needed: false });
  assert.deepEqual(await news(ann), [['Bo', 'did', 'Water the plants'], ['Bo', 'ticked off', 'Oat milk']]);
  assert.deepEqual(await news(bob), [['You', 'did', 'Water the plants'], ['You', 'ticked off', 'Oat milk']]);

  // An undo takes the line away again.
  await bob(`/api/tasks/${task.id}`, 'PUT', { done: false, undo: true });
  await bob(`/api/items/${item.id}/need`, 'PUT', { needed: true, list_id: list, quiet: true });
  assert.deepEqual(await news(ann), []);

  // A nudge is a line too, whether or not a phone got it.
  await ann('/api/nudge', 'POST', { task: task.id });
  assert.deepEqual(await news(bob), [[(await log(bob))[0].who, 'nudged you', 'Water the plants']]);
  assert.deepEqual(await news(ann), [['You', 'nudged the others', 'Water the plants']]);
  assert.equal((await nobody('/api/activity')).status, 403);
  assert.ok((await log(ann)).some((l) => l.verb === 'added a task'), 'what was told to the others is in the log');
  pushes.splice(0);
  await ann(`/api/people/${bobId}/nickname`, 'PUT', { name: '' });
});
