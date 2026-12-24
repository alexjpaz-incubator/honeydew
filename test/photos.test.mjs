// Find a photo, with stand-ins for Pexels and Open Food Facts (test/worker.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './app.mjs';

let BASE, stop;
before(async () => { ({ base: BASE, stop } = await startApp(8792)); });
after(() => stop());

const as = (email) => (path, method, json) => fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-Test-User': email }, body: json && JSON.stringify(json) });
const ann = as('ann@example.com'); // runs the app
const bob = as('bob@example.com');
const search = async (who, query) => (await who('/api/photo-search', 'POST', { query })).json();
const setKey = (who, key) => who('/api/photo-search/pexels-key', 'PUT', { key });
const KEY = 'good-key-good-key-good-key';

test('Open Food Facts works without a Pexels key', async () => {
  const { pexels, food, mayAddKey } = await search(ann, 'Barilla "penne" (AND) 50%');
  assert.equal(pexels, null);
  assert.equal(mayAddKey, true);
  assert.deepEqual(food.photos, [{
    thumb: 'https://images.openfoodfacts.org/images/products/123/front_en.3.400.jpg',
    file: 'https://images.openfoodfacts.org/images/products/123/front_en.3.full.jpg',
    title: 'barilla penne and 50 states_tags:"en:front-photo-selected"', // the stand-in answers what it was asked
    credit: 'Open Food Facts', page: 'https://world.openfoodfacts.org/product/123',
  }]);
  assert.equal((await ann('/api/photo-search', 'POST', { query: ' ' })).status, 400);
});

test('only the person who runs the app sets the key, and it is checked first', async () => {
  const { token } = await (await ann('/api/invites', 'POST', { own: true })).json();
  await bob(`/api/join/${token}`, 'POST');
  assert.equal((await search(bob, 'milk')).mayAddKey, false);
  assert.equal((await setKey(bob, KEY)).status, 403);
  assert.equal((await setKey(ann, 'nonsense')).status, 400);
  assert.equal((await setKey(ann, 'wrong-key-wrong-key-wrong-key')).status, 400);
  assert.equal((await search(ann, 'milk')).pexels, null, 'a refused key is not kept');

  assert.equal((await setKey(ann, ` ${KEY} `)).status, 200);
  const found = await search(bob, 'milk');
  assert.deepEqual(found.pexels.photos, [{
    thumb: 'https://images.pexels.com/1.jpeg?h=350', file: 'https://images.pexels.com/1.jpeg?w=940',
    title: 'milk', credit: 'Ann Lee on Pexels', page: 'https://www.pexels.com/photo/1/',
  }]);
  assert.equal(found.mayAddKey, false);
  assert.ok(!JSON.stringify(found).includes(KEY));
});

test('a source that is down says so', async () => {
  const { pexels, food } = await search(ann, 'down');
  assert.ok(pexels.error && food.error);
});

test('files come only from the two sources', async () => {
  const file = (url) => ann('/api/photo-search/file', 'POST', { url });
  const res = await file('https://images.pexels.com/1.jpeg?w=940');
  assert.equal(res.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(await res.text(), 'a found photo');
  for (const url of ['https://example.com/1.jpeg', 'http://images.pexels.com/1.jpeg', 'https://images.pexels.com.example.com/1.jpeg', 'https://images.pexels.com@example.com/1.jpeg', 'nonsense', null]) {
    assert.equal((await file(url)).status, 400, String(url));
  }
  assert.equal((await file('https://images.pexels.com/page.jpeg')).status, 502, 'not a photo');
  assert.equal((await file('https://images.openfoodfacts.org/moved.jpg')).status, 502, 'sent elsewhere');
});

test('a found photo keeps its credit until the photo is replaced', async () => {
  const { item: { id } } = await (await ann('/api/items', 'POST', { name: 'Milk' })).json();
  const upload = (params) => fetch(`${BASE}/api/items/${id}/photo?${new URLSearchParams(params)}`, { method: 'PUT', body: 'x', headers: { 'Content-Type': 'image/jpeg', 'X-Test-User': 'ann@example.com' } });
  const page = 'https://www.pexels.com/photo/1/';
  const { item } = await (await upload({ credit: 'Ann Lee on Pexels', credit_url: page })).json();
  assert.deepEqual([item.photo_credit, item.photo_credit_url], ['Ann Lee on Pexels', page]);
  assert.equal((await upload({ credit: 'x', credit_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await upload({ credit: 'x' })).status, 400);
  const own = (await (await upload({})).json()).item;
  assert.deepEqual([own.photo_credit, own.photo_credit_url], [null, null]);
});
