// Nobody sees or changes another household's things.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './app.mjs';

let BASE, stop;
before(async () => { ({ base: BASE, stop } = await startApp(8794)); });
after(() => stop());

const as = (email, extra = {}) => async (path, method = 'GET', json, more = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-Test-User': email, ...extra, ...more }, body: json && JSON.stringify(json) });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const ann = as('ann@example.com');
const bob = as('bob@example.com');
const cat = as('cat@example.com');
const dan = as('dan@example.com');

const link = async (who, own = false) => `/api/join/${(await who('/api/invites', 'POST', { own })).data.token}`;

// One of everything, on a list, with a photo.
async function fill(who, name) {
  const { item } = (await who('/api/items', 'POST', { name, tags: [name] })).data;
  await who(`/api/items/${item.id}/need`, 'PUT', { needed: true });
  const { task } = (await who('/api/tasks', 'POST', { name })).data;
  const { list } = (await who('/api/lists', 'POST', { name: 'Today' })).data;
  const res = await fetch(`${BASE}/api/items/${item.id}/photo`, { method: 'PUT', body: name, headers: { 'Content-Type': 'image/jpeg', 'X-Test-User': `${name}@example.com` } });
  return { item: item.id, task: task.id, list: list.id, photo: (await res.json()).item.photo };
}
const everything = async (who) => {
  const { items, lists, places } = (await who('/api/items')).data;
  return { items, lists, places, tasks: (await who('/api/tasks')).data.tasks, outstanding: (await who('/api/outstanding')).data };
};

test('a person invited to their own Honeydew sees nothing of anyone else', async () => {
  assert.equal((await ann('/api/items')).status, 200, 'the first person has the first space');
  assert.equal((await bob('/api/items')).status, 403);
  const path = await link(ann, true);
  assert.deepEqual((await bob(path)).data, { space: 'Our Honeydew', by: 'ann', own: true, inside: false, email: 'bob@example.com' });
  assert.equal((await bob(path, 'POST')).status, 200);
  // A page sends several requests at once, and any of them can be the first after joining.
  const first = await Promise.all(['/api/items', '/api/tasks', '/api/people', '/api/items', '/api/outstanding'].map((path) => bob(path)));
  assert.deepEqual(first.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal((await bob('/api/people')).data.spaces.length, 1);
  const { space, people } = (await bob('/api/people')).data;
  assert.deepEqual([space.name, space.mine, space.places], ["bob's Honeydew", true, []]);
  assert.deepEqual(people.map((p) => p.name), ['bob']);
  assert.equal((await ann('/api/people')).data.people.length, 1);
  assert.deepEqual((await ann('/api/people')).data.invites, []);

  const mine = await fill(ann, 'ann');
  const theirs = await everything(bob);
  assert.deepEqual([theirs.items, theirs.tasks, theirs.outstanding.count], [[], [], 0]);
  assert.deepEqual(theirs.lists.map((l) => l.name), ['To get']);
  assert.equal((await fill(bob, 'bob')).list !== mine.list, true, 'both can have a list called Today');
  assert.deepEqual((await everything(bob)).items.map((i) => i.name), ['bob']);
  assert.deepEqual((await everything(ann)).items.map((i) => i.name), ['ann']);
});

test("another household's things can't be read, changed or deleted by id", async () => {
  const before = await everything(ann);
  const [item] = before.items;
  const [task] = before.tasks;
  const list = before.lists[1];
  const own = (await everything(bob));
  const bulk = (id, list_id) => bob('/api/items/bulk', 'POST', { items: [{ id, needed: true, list_id, places: [], tags: ['x'] }] });
  for (const [path, method, json, status = 404] of [
    [`/api/items/${item.id}`, 'PUT', { name: 'x' }],
    [`/api/items/${item.id}`, 'DELETE'],
    [`/api/items/${item.id}/need`, 'PUT', { needed: false, list_id: null }],
    [`/api/items/${own.items[0].id}/need`, 'PUT', { needed: true, list_id: list.id }],
    [`/api/lists/${list.id}`, 'PUT', { name: 'x' }],
    [`/api/lists/${list.id}`, 'DELETE'],
    [`/api/tasks/${task.id}`, 'PUT', { done: true }],
    [`/api/tasks/${task.id}`, 'DELETE'],
    ['/api/nudge', 'POST', { task: task.id }],
    ['/api/nudge', 'POST', { item: item.id }],
    [`/photos/${item.photo}`, 'GET'],
    ['/api/spaces/current', 'PUT', { id: 1 }],
    [`/api/people/1`, 'DELETE', undefined, 200], // takes nobody out of anything but their own space
    ['/api/items/delete', 'POST', { ids: [item.id] }, 200], // skipped, like one that was deleted
  ]) assert.equal((await bob(path, method, json)).status, status, `${method} ${path}`);
  assert.equal((await fetch(`${BASE}/api/items/${item.id}/photo`, { method: 'PUT', body: 'x', headers: { 'Content-Type': 'image/jpeg', 'X-Test-User': 'bob@example.com' } })).status, 404);
  assert.equal((await bulk(own.items[0].id, list.id)).status, 400);
  assert.equal((await bulk(item.id, own.lists[0].id)).status, 200); // skipped too
  assert.equal((await bob('/api/items', 'GET', undefined, { 'X-Space': '1' })).status, 403);
  assert.deepEqual(await everything(ann), before);
  assert.equal((await ann('/api/people')).data.people.length, 1);
  const photo = await fetch(`${BASE}/photos/${item.photo}`, { headers: { 'X-Test-User': 'ann@example.com' } });
  assert.equal(await photo.text(), 'ann');
});

test("a photo is matched only with the household's own items", async () => {
  const look = async (name) => (await (await fetch(`${BASE}/api/identify`, { method: 'POST', body: 'ann', headers: { 'Content-Type': 'image/jpeg', 'X-Test-User': `${name}@example.com` } })).json()).products[0].item_id;
  assert.ok(await look('ann'));
  assert.equal(await look('bob'), null);
});

test('only invited people get in, and only the owner invites', async () => {
  const refused = await cat('/api/items');
  assert.equal(refused.status, 403);
  assert.match(refused.data.error, /cat@example.com isn't invited/);
  const cancelled = await link(ann);
  const [{ id }] = (await ann('/api/people')).data.invites;
  await bob(`/api/invites/${id}`, 'DELETE');
  assert.equal((await ann('/api/people')).data.invites.length, 1, "someone else's invite stays");
  await ann(`/api/invites/${id}`, 'DELETE');
  assert.equal((await cat(cancelled, 'POST')).status, 404, 'the invite was taken back');
  assert.equal((await cat(`/api/join/${'x'.repeat(22)}`, 'POST')).status, 404);
  assert.equal((await cat('/api/items')).status, 403);

  const path = await link(ann);
  assert.equal((await ann(path)).data.inside, true);
  assert.equal((await ann(path, 'POST')).status, 409, 'opening your own link does not use it up');
  const both = await Promise.all([cat(path, 'POST'), dan(path, 'POST')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404], 'one person only');
  if (both[1].status === 200) { // either can win; the rest is about Cat
    const { me } = (await dan('/api/people')).data;
    await ann(`/api/people/${me}`, 'DELETE');
    await cat(await link(ann), 'POST');
  }
  assert.equal((await dan('/api/items')).status, 403);
  assert.deepEqual((await ann('/api/people')).data.invites, []);
  assert.deepEqual((await everything(cat)).items.map((i) => i.name), ['ann']);
  assert.equal((await cat('/api/invites', 'POST', {})).status, 403);
  assert.equal((await cat('/api/space', 'PUT', { name: 'x' })).status, 403);
});

test('someone in two spaces switches, and is taken out of one', async () => {
  const { space } = (await bob('/api/people')).data;
  await bob(await link(ann), 'POST');
  const joined = (await bob('/api/people')).data;
  assert.deepEqual([joined.space.id, joined.spaces.length], [1, 2], 'they see what they just joined');
  assert.equal((await everything(bob)).items[0].name, 'ann');
  // A page that still shows the other one keeps working on that one.
  const { item } = (await bob('/api/items', 'POST', { name: 'Tea' }, { 'X-Space': String(space.id) })).data;
  assert.ok(!(await everything(ann)).items.some((i) => i.id === item.id));

  const { people } = (await ann('/api/people')).data;
  await ann(`/api/people/${people.find((p) => p.name === 'bob').id}`, 'DELETE');
  assert.equal((await bob('/api/people')).data.space.id, space.id, 'back to their own');
  assert.equal((await bob('/api/items', 'GET', undefined, { 'X-Space': '1' })).status, 403);

  // Cat leaves, has nothing left, and starts nothing without an invite.
  await cat(`/api/people/${people.find((p) => p.name === 'cat').id}`, 'DELETE');
  assert.equal((await cat('/api/items')).status, 403);
  assert.equal((await cat('/api/spaces', 'POST')).status, 403);
});

test('each space has its own places', async () => {
  assert.equal((await bob('/api/space', 'PUT', { name: 'Cabin', places: [' Porch ', 'porch', '', 'Attic'] })).status, 200);
  const { space } = (await bob('/api/people')).data;
  assert.deepEqual([space.name, space.places], ['Cabin', ['Porch', 'Attic']]);
  assert.equal((await bob('/api/tasks', 'POST', { name: 'Sweep', places: ['Porch'] })).status, 201);
  assert.equal((await bob('/api/tasks', 'POST', { name: 'x', places: ['Home'] })).status, 400);
  assert.deepEqual((await ann('/api/items')).data.places, ['Home', 'Lake house']);
});

test('only a good sign-in token counts', async () => {
  for (const token of ['forged', 'expired', 'elsewhere']) {
    assert.equal((await ann('/api/items', 'GET', undefined, { 'X-Test-Token': token })).status, 403, token);
  }
  const plain = await fetch(`${BASE}/api/items`, { headers: { 'Cf-Access-Authenticated-User-Email': 'ann@example.com' } });
  assert.equal(plain.status, 403, 'the header that our own Workers send means nothing from outside');
});

test('waiting invites become links, and old links stop working', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) {
    if (file.startsWith('0009')) db.exec("INSERT INTO invites (email, space_id, own) VALUES ('sam@example.com', 1, 1), ('kim@example.com', 1, 0)");
    db.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  const rows = db.prepare('SELECT token, label, own FROM invites ORDER BY id').all();
  assert.deepEqual(rows.map((r) => [r.label, r.own]), [['sam@example.com', 1], ['kim@example.com', 0]]);
  assert.ok(rows.every((r) => /^[0-9a-f]{32}$/.test(r.token)) && rows[0].token !== rows[1].token);
  db.exec("UPDATE invites SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days') WHERE id = 1");
  const [, fresh] = readFileSync(new URL('../src/spaces.js', import.meta.url), 'utf8').match(/FRESH = `(.+)`/);
  assert.deepEqual(db.prepare(`SELECT label FROM invites WHERE ${fresh.replace('${LINK_DAYS}', '7')}`).all().map((r) => r.label), ['kim@example.com']);
});

test('the migration keeps what was there', () => {
  for (const people of [[], ['alex', 'sam']]) {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    const dir = new URL('../migrations/', import.meta.url);
    const run = (file) => db.exec(`BEGIN; ${readFileSync(new URL(file, dir), 'utf8')}; COMMIT`);
    const files = readdirSync(dir).sort();
    files.filter((f) => f < '0007').forEach(run);
    for (const name of people) db.prepare('INSERT INTO people (email, name) VALUES (?, ?)').run(`${name}@example.com`, name);
    db.exec(`INSERT INTO lists (name, places, tags) VALUES ('Today', '["Home"]', '["Weekly"]');
      INSERT INTO items (name, needed_at, list_id, places) VALUES ('Eggs', 'now', 2, '["Home"]'), ('Rice', NULL, NULL, '[]');
      INSERT INTO tasks (name) VALUES ('Mow')`);
    const items = 'SELECT id, name, needed_at, list_id, places FROM items';
    const lists = 'SELECT id, name, places, tags, created_at FROM lists';
    const before = [db.prepare(items).all(), db.prepare(lists).all()];
    run(files.find((f) => f.startsWith('0007')));
    assert.deepEqual([db.prepare(items).all(), db.prepare(lists).all()], before);
    for (const table of ['items', 'lists', 'tasks']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE space_id IS NOT 1`).get().n, 0);
    assert.equal(db.prepare('SELECT owner_id FROM spaces').get().owner_id, people.length ? 1 : null);
    assert.equal(db.prepare('SELECT count(*) AS n FROM members').get().n, people.length);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  }
});

test('each place has an icon and a color, which its owner can change', async () => {
  const looks = async (who) => (await who('/api/items')).data.looks;
  // Until one is chosen: a house, in a color of its own.
  assert.deepEqual(await looks(ann), { Home: { icon: 'home', color: 'green' }, 'Lake house': { icon: 'home', color: 'blue' } });
  assert.equal((await ann('/api/space', 'PUT', { looks: { 'Lake house': { icon: 'cabin', color: 'teal' } } })).status, 200);
  assert.deepEqual((await looks(ann))['Lake house'], { icon: 'cabin', color: 'teal' });
  for (const path of ['/api/tasks', '/api/outstanding']) assert.deepEqual((await ann(path)).data.looks, await looks(ann), path);
  assert.deepEqual((await ann('/api/people')).data.space.looks, await looks(ann));

  assert.equal((await ann('/api/space', 'PUT', { looks: { Mars: { icon: 'home', color: 'red' } } })).status, 400);
  assert.equal((await ann('/api/space', 'PUT', { looks: { Home: { icon: 'rocket', color: 'red' } } })).status, 400);
  assert.equal((await ann('/api/space', 'PUT', { looks: { Home: { icon: 'home', color: 'mauve' } } })).status, 400);

  // Taking a place away leaves the others as they look, and it comes back as a house.
  assert.equal((await ann('/api/space', 'PUT', { places: ['Lake house'] })).status, 200);
  assert.deepEqual(await looks(ann), { 'Lake house': { icon: 'cabin', color: 'teal' } });
  assert.equal((await ann('/api/space', 'PUT', { places: ['Home', 'Lake house'] })).status, 200);
  assert.deepEqual(await looks(ann), { Home: { icon: 'home', color: 'green' }, 'Lake house': { icon: 'cabin', color: 'teal' } });
});

test('every place icon and color is on the page and in the Android app', async () => {
  const { PLACE_COLORS, PLACE_ICONS } = await import('../src/places.js');
  const named = await import('../public/places.js');
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const page = read('../public/index.html');
  assert.deepEqual([...page.matchAll(/<symbol id="i-place-([a-z]+)"/g)].map((m) => m[1]), PLACE_ICONS);
  assert.deepEqual(Object.keys(named.PLACE_ICONS), PLACE_ICONS);
  assert.deepEqual(Object.keys(named.PLACE_COLORS), PLACE_COLORS);
  const styles = read('../public/styles.css');
  const android = read('../android/app/src/main/java/com/agentjpaz/honeydew/Places.java');
  for (const color of PLACE_COLORS) {
    const [, hex] = styles.match(new RegExp(`\\.pc-${color} \\{ color: #([0-9a-f]{6}); \\}`)) ?? [];
    assert.ok(hex, color);
    assert.ok(android.includes(`0xFF${hex.toUpperCase()}`), `${color} is the same color in the Android app`);
  }
  for (const icon of PLACE_ICONS) {
    assert.ok(existsSync(new URL(`../android/app/src/main/res/drawable/place_${icon}.xml`, import.meta.url)), icon);
    if (icon !== 'home') assert.ok(android.includes(`case "${icon}": return R.drawable.place_${icon};`), icon);
  }
});
