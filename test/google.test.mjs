// Tasks and a list in Google Tasks stay the same, both ways. Google is a stand-in inside test/worker.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './app.mjs';

let BASE, stop;
before(async () => { ({ base: BASE, stop } = await startApp(8806)); });
after(() => stop());

const as = (email) => async (path, method = 'GET', json) => {
  const res = await fetch(BASE + path, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Test-User': email }, body: json && JSON.stringify(json) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
const ann = as('ann@example.com');
const bob = as('bob@example.com');
const zone = 'America/New_York';
const KEY = { client_id: '1234-abc.apps.googleusercontent.com', client_secret: 'a-secret-for-tests' };

const google = async (json) => (await (await fetch(`${BASE}/api/test/google`, json && { method: 'POST', body: JSON.stringify(json) })).json());
const theirs = async () => (await google()).tasks.filter((t) => !t.deleted);
const twin = async (title) => (await theirs()).find((t) => t.title === title);
const sync = async () => (await ann('/api/google/sync', 'POST')).data;
const tasks = async () => (await ann('/api/tasks')).data.tasks;
const task = async (name) => (await tasks()).find((t) => t.name === name);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// What follows a change here happens after the answer, so wait for it.
async function until(check, what) {
  for (let i = 0; i < 40; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`never happened: ${what}`);
}

test('the owner sets the Google key, and the secret never comes back', async () => {
  assert.deepEqual((({ ready, mine, connected }) => [ready, mine, connected])((await ann('/api/google')).data), [false, true, false]);
  assert.equal((await ann('/api/google/connect', 'POST')).status, 409);
  const invite = (await ann('/api/invites', 'POST', { label: 'Bob' })).data;
  await bob(`/api/join/${invite.token}`, 'POST');
  assert.equal((await bob('/api/google/key', 'PUT', KEY)).status, 403);
  assert.equal((await ann('/api/google/key', 'PUT', { client_id: 'nonsense-nonsense', client_secret: 'a-secret-for-tests' })).status, 400);
  const saved = await ann('/api/google/key', 'PUT', KEY);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.ready, true);
  assert.ok(saved.data.callback.endsWith('/api/google/callback'));
  assert.ok(!JSON.stringify(saved.data).includes('secret'));
});

test('connecting makes a list at Google and fills it with what is left to do', async () => {
  await ann('/api/tasks', 'POST', { name: 'Fix the gate', zone });
  await ann('/api/tasks', 'POST', { name: 'See the doctor', repeat_months: 3, due: day(20), zone });
  const old = (await ann('/api/tasks', 'POST', { name: 'Long done', zone })).data.task;
  await ann(`/api/tasks/${old.id}`, 'PUT', { done: true, zone });

  const { url } = (await ann('/api/google/connect', 'POST')).data;
  const asked = new URL(url);
  assert.equal(asked.origin + asked.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual([asked.searchParams.get('client_id'), asked.searchParams.get('scope'), asked.searchParams.get('access_type')],
    [KEY.client_id, 'https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/calendar.events.readonly', 'offline']);
  const state = asked.searchParams.get('state');

  // Someone else can't finish it, and a refusal at Google changes nothing.
  assert.match((await bob(`/api/google/callback?state=${state}&code=good-code`)).data, /didn't work/);
  const again = new URL((await ann('/api/google/connect', 'POST')).data.url).searchParams.get('state');
  assert.match((await ann(`/api/google/callback?state=${again}&error=access_denied`)).data, /Not connected/);
  const third = new URL((await ann('/api/google/connect', 'POST')).data.url).searchParams.get('state');
  assert.match((await ann(`/api/google/callback?state=${third}&code=good-code`)).data, /Connected/);
  assert.match((await ann(`/api/google/callback?state=${third}&code=good-code`)).data, /didn't work/, 'a state works once');

  await sync();
  assert.deepEqual((await google()).lists.map((l) => l.title), ['Honeydew']);
  const there = await theirs();
  assert.deepEqual(there.map((t) => [t.title, t.status, t.due?.slice(0, 10)]).sort(), [['Fix the gate', 'needsAction', undefined], ['See the doctor', 'needsAction', day(20)]]);
  assert.deepEqual((({ connected, error }) => [connected, error])((await ann('/api/google')).data), [true, null]);
  assert.equal((await bob('/api/google')).data.connected, false, 'each person connects their own Google');

  const before = (await google()).calls;
  await sync();
  assert.equal((await google()).calls, before + 1, 'nothing changed: one read, no writes');
});

test('what changes in Honeydew changes at Google', async () => {
  const gate = await task('Fix the gate');
  await ann(`/api/tasks/${gate.id}`, 'PUT', { name: 'Fix the garden gate', zone });
  await until(async () => !!(await twin('Fix the garden gate')), 'the new name at Google');
  await ann(`/api/tasks/${gate.id}`, 'PUT', { done: true, zone });
  await until(async () => (await twin('Fix the garden gate')).status === 'completed', 'ticked at Google');
  await ann(`/api/tasks/${gate.id}`, 'PUT', { done: false, undo: true, zone });
  await until(async () => (await twin('Fix the garden gate')).status === 'needsAction', 'open again at Google');

  const { task: made } = (await ann('/api/tasks', 'POST', { name: 'Water the plants', repeat_days: 7, zone })).data;
  await until(async () => !!(await twin('Water the plants')), 'a new task at Google');
  // A repeating task that was done stays open at Google, with the day it comes back.
  const done = (await ann(`/api/tasks/${made.id}`, 'PUT', { done: true, zone })).data.task;
  await until(async () => !!(await twin('Water the plants')).due, 'its next day at Google');
  const next = await twin('Water the plants');
  assert.deepEqual([next.status, next.due.slice(0, 10)], ['needsAction', new Date(Date.parse(done.due_at) - 5 * 3600e3).toISOString().slice(0, 10)]);

  await ann(`/api/tasks/${made.id}`, 'DELETE');
  await until(async () => !(await twin('Water the plants')), 'deleted at Google');
});

test('what changes at Google changes in Honeydew', async () => {
  const gate = await twin('Fix the garden gate');
  await google({ change: gate.id, title: 'Fix the gate at last' });
  await sync();
  assert.ok(await task('Fix the gate at last'));

  await google({ change: gate.id, status: 'completed' });
  await sync();
  const done = await task('Fix the gate at last');
  assert.ok(done.done_at);
  assert.deepEqual([done.due_at, done.last_done_by], [null, 'ann']);
  await google({ change: gate.id, status: 'needsAction' });
  await sync();
  assert.equal((await task('Fix the gate at last')).done_at, null);

  // Ticking an appointment that repeats: it waits for its next time, and Google shows that day.
  const visit = await twin('See the doctor');
  await google({ change: visit.id, status: 'completed' });
  await sync();
  const waiting = await task('See the doctor');
  const months = (Date.parse(waiting.due_at) - Date.now()) / 864e5;
  assert.ok(waiting.done_at && months > 88 && months < 93, `about three months: ${months}`);
  const shown = await twin('See the doctor');
  assert.equal(shown.status, 'needsAction');
  assert.notEqual(shown.due.slice(0, 10), day(20));

  // Moved to another day at Google.
  await google({ change: visit.id, due: `${day(40)}T00:00:00.000Z` });
  await sync();
  assert.equal(new Date(Date.parse((await task('See the doctor')).due_at) - 5 * 3600e3).toISOString().slice(0, 10), day(40));

  // Added at Google, with and without a day.
  await google({ add: { title: 'Buy a ladder' } });
  await google({ add: { title: 'Renew the passport', due: `${day(10)}T00:00:00.000Z` } });
  await google({ add: { title: 'Done elsewhere', status: 'completed' } });
  await sync();
  const all = await tasks();
  assert.equal(all.find((t) => t.name === 'Buy a ladder').done_at, null);
  assert.ok(all.find((t) => t.name === 'Renew the passport').done_at, 'it waits for its day');
  assert.ok(!all.some((t) => t.name === 'Done elsewhere'));
  const count = all.length;
  await sync();
  assert.equal((await tasks()).length, count, 'added once');

  // Both sides changed: Honeydew wins.
  const ladder = await task('Buy a ladder');
  await google({ change: (await twin('Buy a ladder')).id, title: 'Buy a stool' });
  await ann(`/api/tasks/${ladder.id}`, 'PUT', { name: 'Buy a tall ladder', zone });
  await sync();
  assert.ok(await twin('Buy a tall ladder'));
  assert.ok(await task('Buy a tall ladder'));

  // Deleted at Google: it comes back there, because tasks are deleted in Honeydew.
  await google({ change: (await twin('Buy a tall ladder')).id, deleted: true });
  await sync();
  assert.ok(await twin('Buy a tall ladder'));
  assert.ok(await task('Buy a tall ladder'));
});

test('a first sync of many tasks is spread over several runs', async () => {
  for (let i = 1; i <= 30; i++) await ann('/api/tasks', 'POST', { name: `Chore ${i}`, zone });
  await until(async () => (await theirs()).filter((t) => t.title.startsWith('Chore')).length === 30, 'all thirty at Google');
  const names = (await theirs()).map((t) => t.title);
  assert.equal(new Set(names).size, names.length, 'none twice');
});

test('a badge is an emoji in front of the title at Google, and never part of the name', async () => {
  const { task: made } = (await ann('/api/tasks', 'POST', { name: 'Feed the cat', icon: 'cat', zone })).data;
  await until(async () => !!(await twin('🐱 Feed the cat')), 'the emoji at Google');
  // Another badge, another emoji; no badge, no emoji.
  await ann(`/api/tasks/${made.id}`, 'PUT', { icon: 'paw', zone });
  await until(async () => !!(await twin('🐾 Feed the cat')), 'the new emoji at Google');
  // Renamed at Google, with the emoji still there or swapped for another: only the words come back.
  const there = await twin('🐾 Feed the cat');
  await google({ change: there.id, title: '🐾 Feed both cats' });
  await sync();
  assert.ok(await task('Feed both cats'));
  await google({ change: there.id, title: '❤️‍🔥 Feed all the cats' });
  await sync();
  assert.ok(await task('Feed all the cats'));
  await until(async () => !!(await twin('🐾 Feed all the cats')), 'the badge\'s emoji again');
  await ann(`/api/tasks/${made.id}`, 'PUT', { icon: null, zone });
  await until(async () => !!(await twin('Feed all the cats')), 'no emoji without a badge');
  // Made at Google with an emoji: the task here has the words only.
  await google({ add: { title: '🎉 Plan the party' } });
  await sync();
  assert.ok(await task('Plan the party'));
  await ann(`/api/tasks/${made.id}`, 'DELETE');
});

test('appointments in the calendar are offered for the Health page, once', async () => {
  const at = (n) => ({ dateTime: `${day(n)}T14:30:00-05:00` });
  await fetch(`${BASE}/api/test/google`, { method: 'POST', body: JSON.stringify({ events: [
    { id: 'e1', summary: 'Return Patient Visit', start: at(12) },
    { id: 'e2', summary: 'Dental Appointment', start: { date: day(30) } },
    { id: 'e3', summary: 'Lunch with Sam', start: at(3) },
    { id: 'e4-a', recurringEventId: 'e4', summary: 'Physical therapy', start: at(5) },
    { id: 'e4-b', recurringEventId: 'e4', summary: 'Physical therapy', start: at(12) },
    { id: 'e5', summary: 'Eye exam', status: 'cancelled', start: at(8) },
  ] }) });
  const found = async () => (await ann('/api/google/calendar')).data.found;
  assert.deepEqual(await found(), [
    { event: 'e4', title: 'Physical therapy', day: day(5), area: 'medical' },
    { event: 'e1', title: 'Return Patient Visit', day: day(12), area: 'medical' },
    { event: 'e2', title: 'Dental Appointment', day: day(30), area: 'dental' },
  ]);
  assert.deepEqual((await bob('/api/google/calendar')).data.found, [], 'only from your own Google');

  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e1', area: 'medical', zone })).status, 201);
  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e4', skip: true })).status, 200);
  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e3', area: 'medical', zone })).status, 404);
  assert.deepEqual((await found()).map((a) => a.event), ['e2']);
  const visit = await task('Return Patient Visit');
  assert.deepEqual([visit.area, visit.icon, !!visit.done_at], ['medical', 'doctor', true]);
  assert.equal(new Date(Date.parse(visit.due_at) - 5 * 3600e3).toISOString().slice(0, 10), day(12));

  // The Calendar page manages them: what was added, what was left out, and back again.
  const page = async () => (await ann('/api/google/calendar')).data;
  assert.deepEqual((({ connected, added, skipped }) => [connected, added.map((a) => [a.event, a.task]), skipped.map((a) => a.event)])(await page()), [true, [['e1', visit.id]], ['e4']]);
  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e4', again: true })).status, 200);
  assert.deepEqual((await found()).map((a) => a.event), ['e4', 'e2']);
  assert.deepEqual((await page()).skipped, []);
  assert.equal((await bob('/api/google/calendar')).data.connected, false);

  // A car's appointment is offered too, and goes to the car that is picked.
  await fetch(`${BASE}/api/test/google`, { method: 'POST', body: JSON.stringify({ events: [{ id: 'e6', summary: 'Oil change', start: at(7) }, { id: 'e7', summary: 'Haircut', start: at(9) }, { id: 'e1', summary: 'Return Patient Visit', start: at(12) }] }) });
  assert.deepEqual((await found()).map((a) => [a.event, a.area]), [['e6', 'car'], ['e7', 'hair']]);
  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e7', area: 'hair', zone })).status, 201);
  assert.deepEqual((({ area, icon }) => [area, icon])(await task('Haircut')), ['hair', 'scissors']);
  const car = (await ann('/api/cars', 'POST', { name: 'Blue hatchback' })).data.cars[0];
  assert.equal((await ann('/api/google/calendar', 'POST', { event: 'e6', area: 'car', car: car.id, zone })).status, 201);
  const oil = await task('Oil change');
  assert.deepEqual([oil.area, oil.car_id, oil.icon], ['car', car.id, 'repair']);
  await ann(`/api/cars/${car.id}`, 'DELETE');

  // The event moves in the calendar, and the appointment with it.
  await fetch(`${BASE}/api/test/google`, { method: 'POST', body: JSON.stringify({ events: [{ id: 'e1', summary: 'Return Patient Visit', start: at(15) }] }) });
  await found();
  assert.equal(new Date(Date.parse((await task('Return Patient Visit')).due_at) - 5 * 3600e3).toISOString().slice(0, 10), day(15));
});

test('a sign-in that Google ended is said, and disconnecting stops it all', async () => {
  assert.equal((await sync()).error, null);
  assert.deepEqual((({ connected }) => connected)((await ann('/api/google', 'DELETE')).data), false);
  assert.equal((await google()).revoked, 'refresh-1');
  const before = (await google()).calls;
  await ann('/api/tasks', 'POST', { name: 'After leaving', zone });
  await sync();
  assert.equal((await google()).calls, before);
  assert.ok(!(await twin('After leaving')));

  // Connected again, then Google takes the access away: the page says so instead of failing quietly.
  const state = new URL((await ann('/api/google/connect', 'POST')).data.url).searchParams.get('state');
  await ann(`/api/google/callback?state=${state}&code=good-code`);
  await sync();
  await fetch(`${BASE}/api/test/google`, { method: 'POST', body: JSON.stringify({ expire: true, refused: true }) });
  assert.match((await sync()).error, /Connect again/);
});
