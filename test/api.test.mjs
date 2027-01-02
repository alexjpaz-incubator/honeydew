// End-to-end API test against a local `wrangler dev` (local D1 + R2, no Cloudflare account needed).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './app.mjs';

const ME = { 'X-Test-User': 'someone@example.com' }; // the first to sign in, so the first space is theirs
let BASE, stop;
before(async () => { ({ base: BASE, stop } = await startApp(8798)); });
after(() => stop());

const send = async (path, method = 'GET', json) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...ME }, body: json && JSON.stringify(json) });
  return { status: res.status, data: await res.json() };
};
const upload = async (path, method, text, type = 'image/jpeg') => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': type, ...ME }, body: text });
  return { status: res.status, data: await res.json() };
};
const add = async (name) => (await send('/api/items', 'POST', { name })).data.item;

test('add, rename and delete an item', async () => {
  const item = await add('  Oat milk ');
  assert.equal(item.name, 'Oat milk');
  assert.equal(item.needed_at, null);
  assert.deepEqual(item.places, []);
  assert.equal((await send('/api/items', 'POST', { name: ' ' })).status, 400);

  assert.equal((await send(`/api/items/${item.id}`, 'PUT', { name: 'Oatly' })).data.item.name, 'Oatly');
  const list = (await send('/api/items')).data;
  assert.deepEqual(list.places, ['Home', 'Lake house']);
  assert.ok(list.items.some((i) => i.name === 'Oatly'));

  await send(`/api/items/${item.id}`, 'DELETE');
  assert.equal((await send(`/api/items/${item.id}`, 'PUT', { name: 'x' })).status, 404);
});

test('get more, with and without a place', async () => {
  const { id } = await add('Eggs');
  const need = (json) => send(`/api/items/${id}/need`, 'PUT', json);

  const plain = (await need({ needed: true })).data.item;
  assert.ok(plain.needed_at);
  assert.deepEqual(plain.places, []);

  const both = (await need({ needed: true, places: ['Lake house', 'Home'] })).data.item;
  assert.deepEqual(both.places, ['Home', 'Lake house']);
  assert.equal(both.needed_at, plain.needed_at, 'picking a place keeps the time it was added');

  assert.equal((await need({ needed: true, places: ['Mars'] })).status, 400);
  assert.equal((await need({})).status, 400);

  const got = (await need({ needed: false })).data.item;
  assert.equal(got.needed_at, null);
  assert.deepEqual([got.list_id, got.places], [both.list_id, both.places], 'what was got stays on its list');
  assert.ok(!(await send('/api/outstanding')).data.food.some((i) => i.id === id), 'but it is not outstanding');

  const again = (await need({ needed: true })).data.item;
  assert.ok(again.needed_at);
  assert.deepEqual([again.list_id, again.places], [both.list_id, both.places]);

  const off = (await need({ needed: false, list_id: null })).data.item;
  assert.deepEqual([off.needed_at, off.list_id, off.places], [null, null, []]);
});

test('tasks, and everything outstanding', async () => {
  const before = (await send('/api/outstanding')).data;
  const { status, data: { task } } = await send('/api/tasks', 'POST', { name: ' Fix the gate ', places: ['Lake house'] });
  assert.equal(status, 201);
  assert.equal(task.name, 'Fix the gate');
  assert.deepEqual(task.places, ['Lake house']);
  assert.equal((await send('/api/tasks', 'POST', { name: '' })).status, 400);
  assert.equal((await send('/api/tasks', 'POST', { name: 'x', places: ['Mars'] })).status, 400);

  const update = async (json) => (await send(`/api/tasks/${task.id}`, 'PUT', json)).data.task;
  assert.deepEqual((await update({ places: [] })).places, []);
  const { id: food } = await add('Rice');
  await send(`/api/items/${food}/need`, 'PUT', { needed: true, places: ['Home'] });
  const now = (await send('/api/outstanding')).data;
  assert.deepEqual(now.places, ['Home', 'Lake house'], 'the places, for the Android widget to choose from');
  assert.equal(now.count, before.count + 2);
  assert.ok(now.tasks.some((t) => t.id === task.id));
  assert.deepEqual(now.food.find((i) => i.id === food).places, ['Home']);

  const done = await update({ done: true });
  assert.ok(done.done_at);
  assert.equal((await update({ name: 'Fix the back gate' })).done_at, done.done_at, 'renaming keeps it done');
  assert.equal((await send('/api/outstanding')).data.count, before.count + 1);
  assert.equal((await update({ done: false })).done_at, null);
  assert.equal((await send(`/api/tasks/${task.id}`, 'PUT', { done: 'yes' })).status, 400);

  await send(`/api/items/${food}`, 'DELETE');
  await send(`/api/tasks/${task.id}`, 'DELETE');
  assert.equal((await send(`/api/tasks/${task.id}`, 'PUT', { done: true })).status, 404);
});

test('repeating tasks', async () => {
  const { data: { task } } = await send('/api/tasks', 'POST', { name: 'Cat litter', repeat_days: 2, zone: 'America/New_York' });
  assert.deepEqual([task.repeat_days, task.due_at, task.last_done_at], [2, null, null]);
  for (const repeat_days of [0, 1.5, 366, '2']) assert.equal((await send('/api/tasks', 'POST', { name: 'x', repeat_days })).status, 400);
  const update = async (json) => (await send(`/api/tasks/${task.id}`, 'PUT', json)).data.task;
  const listed = async () => (await send('/api/tasks')).data.tasks.find((t) => t.id === task.id);
  const isOut = async () => (await send('/api/outstanding')).data.tasks.some((t) => t.id === task.id);
  const days = (t) => (Date.parse(t.due_at) - Date.parse(t.done_at)) / 864e5;

  const done = await update({ done: true });
  assert.ok(days(done) > 0.9 && days(done) <= 2.1);
  assert.deepEqual([done.last_done_at, done.last_done_by], [done.done_at, 'someone']);
  assert.equal(await isOut(), false);
  assert.equal((await update({ done: true })).done_at, done.done_at, 'done once');
  assert.ok(days(await update({ repeat_days: 7 })) > 5.9, 'a new rhythm counts from when it was done');

  await send('/api/test/overdue');
  assert.equal(await isOut(), true, 'it comes back');
  const back = await listed();
  assert.deepEqual([back.done_at, back.last_done_by], [null, 'someone']);

  const again = await update({ done: true });
  assert.equal((await update({ done: false, undo: true })).last_done_at, done.done_at, 'undo forgets only the last time');
  await update({ done: true });
  const early = await update({ done: false });
  assert.deepEqual([early.done_at, early.due_at], [null, null], 'needed again early');
  assert.ok(early.last_done_at >= again.done_at, 'and still counted as done before');

  await update({ done: true });
  assert.equal((await update({ repeat_days: null })).due_at, null);
  await send('/api/test/overdue');
  assert.equal(await isOut(), false, 'it stays done');
  await send(`/api/tasks/${task.id}`, 'DELETE');
});

test('lists', async () => {
  const lists = async () => (await send('/api/items')).data.lists;
  const [first] = await lists();
  assert.equal(first.name, 'To get');
  const { status, data: { list } } = await send('/api/lists', 'POST', { name: 'Today', places: ['Home'] });
  assert.equal(status, 201);
  assert.deepEqual(list.places, ['Home']);
  assert.equal((await send('/api/lists', 'POST', { name: 'today' })).status, 409);

  const { id } = await add('Soap');
  const need = async (json) => send(`/api/items/${id}/need`, 'PUT', json);
  assert.equal((await need({ needed: true })).data.item.list_id, first.id, 'the first list is the default');
  assert.equal((await need({ needed: true, list_id: list.id })).data.item.list_id, list.id);
  assert.equal((await need({ needed: true, places: ['Home'] })).data.item.list_id, list.id, 'it stays on its list');
  assert.equal((await need({ needed: true, list_id: 999 })).status, 404);
  assert.equal((await send('/api/outstanding')).data.food.find((i) => i.id === id).list, 'Today');

  const change = async (json) => (await send(`/api/lists/${list.id}`, 'PUT', json)).data.list;
  assert.deepEqual(list.tags, []);
  assert.deepEqual((await change({ tags: [' Weekly ', 'weekly'] })).tags, ['Weekly']);
  const renamed = await change({ name: 'One day' });
  assert.deepEqual([renamed.name, renamed.places, renamed.tags], ['One day', ['Home'], ['Weekly']], 'what is left out stays');
  assert.equal((await send(`/api/lists/${list.id}`, 'DELETE')).status, 200);
  assert.equal((await send('/api/items')).data.items.find((i) => i.id === id).list_id, first.id, 'its items move');
  assert.equal((await send(`/api/lists/${first.id}`, 'DELETE')).status, 400, 'the last list stays');
  const { data: { list: brief } } = await send('/api/lists', 'POST', { name: 'Brief' });
  await need({ needed: true, list_id: brief.id });
  await need({ needed: false });
  await send(`/api/lists/${brief.id}`, 'DELETE');
  assert.equal((await send('/api/items')).data.items.find((i) => i.id === id).list_id, null, 'what was got comes off');
  await send(`/api/items/${id}`, 'DELETE');
});

test('tags, and changing several items at once', async () => {
  const created = (await send('/api/items', 'POST', { name: 'Duck treats', tags: [' Pets ', 'pets', ''] })).data.item;
  assert.deepEqual(created.tags, ['Pets']);
  const other = await add('Seltzer');
  assert.deepEqual(other.tags, []);
  assert.deepEqual((await send(`/api/items/${created.id}`, 'PUT', { name: 'Treats' })).data.item.tags, ['Pets'], 'renaming keeps them');

  const list_id = (await send('/api/items')).data.lists[0].id;
  const bulk = (items) => send('/api/items/bulk', 'POST', { items: items.map((i) => ({ list_id, ...i })) });
  const get = async (id) => (await send('/api/items')).data.items.find((i) => i.id === id);
  assert.equal((await bulk([
    { id: created.id, needed: true, places: ['Lake house'], tags: [] },
    { id: other.id, needed: true, places: [], tags: ['Drinks', 'Party'] },
    { id: 999999, needed: true, places: [], tags: [] },
  ])).status, 200);
  const treats = await get(created.id);
  assert.ok(treats.needed_at);
  assert.deepEqual([treats.places, treats.tags], [['Lake house'], []]);
  assert.deepEqual((await get(other.id)).tags, ['Drinks', 'Party']);

  await bulk([{ id: created.id, needed: false, places: ['Home'], tags: ['Pets'] }]);
  const off = await get(created.id);
  assert.deepEqual([off.needed_at, off.list_id, off.places, off.tags], [null, list_id, ['Home'], ['Pets']]);
  await bulk([{ id: created.id, needed: false, list_id: null, places: ['Home'], tags: ['Pets'] }]);
  assert.deepEqual([(await get(created.id)).list_id, (await get(created.id)).places], [null, []]);
  assert.ok((await get(other.id)).needed_at, 'items left out stay as they are');

  assert.equal((await bulk([])).status, 400);
  assert.equal((await bulk([{ id: created.id, needed: true, list_id: 999, places: [], tags: [] }])).status, 400);
  assert.equal((await bulk([{ id: created.id, needed: true, places: ['Mars'], tags: [] }])).status, 400);
  assert.equal((await bulk([{ id: created.id, needed: true, places: [], tags: 'Pets' }])).status, 400);

  const { photo } = (await upload(`/api/items/${created.id}/photo`, 'PUT', 'one')).data.item;
  assert.equal((await send('/api/items/delete', 'POST', { ids: [created.id, other.id] })).status, 200);
  assert.equal(await get(created.id), undefined);
  assert.equal((await fetch(`${BASE}/photos/${photo}`, { headers: ME })).status, 404, 'its photo is removed');
});

test('photo upload, replace and delete', async () => {
  const { id } = await add('Bananas');
  const first = (await upload(`/api/items/${id}/photo`, 'PUT', 'one')).data.item.photo;
  const res = await fetch(`${BASE}/photos/${first}`, { headers: ME });
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.equal(await res.text(), 'one');

  const second = (await upload(`/api/items/${id}/photo`, 'PUT', 'two')).data.item.photo;
  assert.equal((await fetch(`${BASE}/photos/${first}`, { headers: ME })).status, 404, 'the old photo is removed');
  assert.equal((await upload(`/api/items/${id}/photo`, 'PUT', 'x', 'text/plain')).status, 415);

  await send(`/api/items/${id}`, 'DELETE');
  assert.equal((await fetch(`${BASE}/photos/${second}`, { headers: ME })).status, 404);
});

test('name suggestion, and no suggestion when the AI is down', async () => {
  assert.equal((await upload('/api/suggest-name', 'POST', 'Penne')).data.name, 'Penne');
  assert.deepEqual(await upload('/api/suggest-name', 'POST', 'down'), { status: 200, data: { name: '' } });
});

test('match a photo with the items there are', async () => {
  const milk = await add('Soy "extra" milk');
  const before = (await send('/api/items')).data.items.length;
  const { status, data } = await upload('/api/identify', 'POST', 'Soy "extra" milk,Dish soap,dish soap,Soy "extra" milk');
  assert.equal(status, 200);
  assert.deepEqual(data.products, [{ name: milk.name, item_id: milk.id }, { name: 'Dish soap', item_id: null }], 'each once');
  assert.deepEqual((await upload('/api/identify', 'POST', 'SOY "EXTRA" MILK')).data.products, [{ name: milk.name, item_id: milk.id }], 'the same name is the same item');
  assert.deepEqual((await upload('/api/identify', 'POST', ',')).data.products, []);
  assert.equal((await upload('/api/identify', 'POST', 'down')).status, 502);
  assert.equal((await upload('/api/identify', 'POST', 'x', 'text/plain')).status, 415);
  assert.equal((await send('/api/items')).data.items.length, before, 'it only looks');
});

test('a task can have a badge', async () => {
  const { data: { task } } = await send('/api/tasks', 'POST', { name: 'Change the bulb', icon: 'bulb' });
  assert.equal(task.icon, 'bulb');
  assert.equal((await send('/api/tasks', 'POST', { name: 'x', icon: 'rocket' })).status, 400);
  const update = async (json) => (await send(`/api/tasks/${task.id}`, 'PUT', json)).data.task;
  assert.equal((await update({ name: 'Change the hall bulb' })).icon, 'bulb', 'what is left out stays');
  assert.equal((await send('/api/outstanding')).data.tasks.find((t) => t.id === task.id).icon, 'bulb');
  assert.equal((await update({ icon: 'star' })).icon, 'star');
  assert.equal((await update({ icon: null })).icon, null);
  assert.equal((await send('/api/tasks', 'POST', { name: 'Plain' })).data.task.icon, null);
  await send(`/api/tasks/${task.id}`, 'DELETE');
});

test('a task can wait for a day, and belong to the Health page', async () => {
  const ahead = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  const zone = 'America/New_York';
  const made = await send('/api/tasks', 'POST', { name: 'Refill the vitamins', repeat_days: 30, area: 'medical', icon: 'pill', due: ahead(10), zone });
  assert.equal(made.status, 201);
  const { task } = made.data;
  assert.equal(task.area, 'medical');
  assert.ok(task.done_at, 'it waits');
  assert.equal(new Date(task.due_at).toLocaleDateString('en-CA', { timeZone: zone }), ahead(10), 'until that day starts there');
  assert.ok(!(await send('/api/outstanding')).data.tasks.some((t) => t.id === task.id), 'so it is not outstanding yet');

  // Switching to 90 days counts from when it was last set going, and the day can be moved after.
  const longer = (await send(`/api/tasks/${task.id}`, 'PUT', { repeat_days: 90, zone })).data.task;
  assert.equal(longer.repeat_days, 90);
  assert.ok(longer.due_at > task.due_at);
  const moved = (await send(`/api/tasks/${task.id}`, 'PUT', { due: ahead(45), zone })).data.task;
  assert.equal(new Date(moved.due_at).toLocaleDateString('en-CA', { timeZone: zone }), ahead(45));
  assert.equal(moved.done_at, task.done_at);
  assert.equal(moved.last_done_at, null, 'nobody did it');

  // A day that has come makes it need doing, and doing it sets the next one by the rotation.
  const now = (await send(`/api/tasks/${task.id}`, 'PUT', { due: ahead(-1), zone })).data.task;
  assert.equal(now.done_at, null);
  assert.ok((await send('/api/outstanding')).data.tasks.some((t) => t.id === task.id));
  const done = (await send(`/api/tasks/${task.id}`, 'PUT', { done: true, zone })).data.task;
  assert.ok(Math.abs(Date.parse(done.due_at) - Date.now() - 90 * 864e5) < 2 * 864e5);

  // An appointment: no rotation, only a day. An ordinary task has no area.
  const visit = (await send('/api/tasks', 'POST', { name: 'Dentist', area: 'dental', due: ahead(3), zone })).data.task;
  assert.deepEqual([visit.area, visit.repeat_days, !!visit.done_at], ['dental', null, true]);
  assert.equal((await send(`/api/tasks/${visit.id}`, 'PUT', { area: null })).data.task.area, null);
  assert.equal((await send('/api/tasks', 'POST', { name: 'x', area: 'legal' })).status, 400);
  assert.equal((await send('/api/tasks', 'POST', { name: 'x', due: '2027-02-31' })).status, 400);
  assert.equal((await send(`/api/tasks/${visit.id}`, 'PUT', { due: 'soon' })).status, 400);
  for (const id of [task.id, visit.id]) await send(`/api/tasks/${id}`, 'DELETE');
});

test('a task can repeat every few months, like an appointment', async () => {
  const zone = 'America/New_York';
  const { data: { task } } = await send('/api/tasks', 'POST', { name: 'See the doctor', repeat_months: 3, area: 'medical', icon: 'doctor', zone });
  assert.deepEqual([task.repeat_months, task.repeat_days], [3, null]);
  for (const repeat_months of [0, 1.5, 25, '3']) assert.equal((await send('/api/tasks', 'POST', { name: 'x', repeat_months })).status, 400);
  assert.equal((await send('/api/tasks', 'POST', { name: 'x', repeat_months: 3, repeat_days: 7 })).status, 400);
  const update = async (json) => (await send(`/api/tasks/${task.id}`, 'PUT', { ...json, zone })).data.task;

  const done = await update({ done: true });
  const days = (Date.parse(done.due_at) - Date.parse(done.done_at)) / 864e5;
  assert.ok(days > 88 && days < 93, `about three months: ${days}`);
  assert.equal((await send('/api/outstanding')).data.tasks.some((t) => t.id === task.id), false);

  // Days take the place of months, and months of days.
  assert.deepEqual(((t) => [t.repeat_days, t.repeat_months])(await update({ repeat_days: 90 })), [90, null]);
  assert.deepEqual(((t) => [t.repeat_days, t.repeat_months])(await update({ repeat_months: 6 })), [null, 6]);
  assert.deepEqual(((t) => [t.repeat_days, t.repeat_months, t.due_at])(await update({ repeat_months: null })), [null, null, null]);
});

test('cars, each with appointments of its own', async () => {
  const zone = 'America/New_York';
  assert.deepEqual((await send('/api/tasks')).data.cars, []);
  const { data: { cars: [blue] } } = await send('/api/cars', 'POST', { name: ' Blue hatchback ' });
  assert.equal(blue.name, 'Blue hatchback');
  assert.equal((await send('/api/cars', 'POST', { name: 'blue hatchback' })).status, 409);
  const van = (await send('/api/cars', 'POST', { name: 'Van' })).data.cars[1];
  const day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const { data: { task: oil } } = await send('/api/tasks', 'POST', { name: 'Oil change', area: 'car', car: blue.id, icon: 'repair', due: day, repeat_months: 6, zone });
  assert.deepEqual([oil.area, oil.car_id, oil.repeat_months, !!oil.done_at], ['car', blue.id, 6, true]);
  assert.equal((await send('/api/tasks', 'POST', { name: 'Inspection', area: 'car', car: 9999, zone })).status, 400);
  const { data: { task: check } } = await send('/api/tasks', 'POST', { name: 'Inspection', area: 'car', car: van.id, zone });
  // Moved to the other car; a car goes away with another area.
  assert.equal((await send(`/api/tasks/${check.id}`, 'PUT', { car: blue.id })).data.task.car_id, blue.id);
  assert.equal((await send(`/api/tasks/${check.id}`, 'PUT', { name: 'State inspection' })).data.task.car_id, blue.id);
  assert.equal((await send(`/api/tasks/${check.id}`, 'PUT', { area: 'medical' })).data.task.car_id, null);
  assert.equal((await send(`/api/tasks/${check.id}`, 'PUT', { area: 'car', car: van.id })).data.task.car_id, van.id);

  assert.deepEqual((await send(`/api/cars/${van.id}`, 'PUT', { name: 'Camper van' })).data.cars.map((c) => c.name), ['Blue hatchback', 'Camper van']);
  // Removing a car takes its appointments, and no others.
  assert.deepEqual((await send(`/api/cars/${van.id}`, 'DELETE')).data.cars.map((c) => c.name), ['Blue hatchback']);
  const left = (await send('/api/tasks')).data.tasks.filter((t) => t.area === 'car').map((t) => t.name);
  assert.deepEqual(left, ['Oil change']);
  assert.equal((await send(`/api/cars/${van.id}`, 'PUT', { name: 'Gone' })).status, 404);
  await send(`/api/cars/${blue.id}`, 'DELETE');
});
