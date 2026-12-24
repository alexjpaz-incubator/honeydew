// Finds photos on the web for items: Open Food Facts for groceries by brand, and Pexels if there is a key.
// The page itself asks Wikimedia Commons (public/commons.js).
import { HttpError, body, json } from './http.js';

const PER_SOURCE = 18;
const TIMEOUT_MS = 8000;
const MAX_BYTES = 10 * 1024 * 1024;
const HEADERS = { 'User-Agent': 'photo-search/1.0' };
const PEXELS_KEY = 'pexels_key'; // in the settings table. It is never sent to a browser.

// The only places that `fetchPhoto` gets a file from, and that a saved credit may link to.
const FILES = ['https://images.pexels.com/', 'https://images.openfoodfacts.org/'];
const PAGES = ['https://commons.wikimedia.org/', 'https://www.pexels.com/', 'https://world.openfoodfacts.org/'];
const under = (bases, url) => typeof url === 'string' && URL.canParse(url) && bases.some((base) => new URL(url).href.startsWith(base));

// Answers a request about finding photos, or undefined if it is about something else.
export async function photosRoute(request, env, me, path) {
  const { method } = request;
  if (path === '/api/photo-search' && method === 'POST') return search(request, env, me);
  if (path === '/api/photo-search/file' && method === 'POST') return fetchPhoto(request);
  if (path === '/api/photo-search/pexels-key' && method === 'PUT') return setKey(request, env, me);
}

// { query } answers { pexels, food, mayAddKey }. Each source is { photos } or { error }, so one still works
// when the other is down; pexels is null until there is a key.
// A photo is { thumb, file, title, credit, page }.
async function search(request, env, me) {
  const { query } = await body(request);
  const words = typeof query === 'string' ? query.trim().slice(0, 100) : '';
  if (!words) throw new HttpError(400, 'Type what to look for');
  const key = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(PEXELS_KEY).first('value');
  const [pexels, food, mayAddKey] = await Promise.all([
    key ? attempt(() => searchPexels(key, words)) : null,
    attempt(() => searchFood(words)),
    !key && runsTheApp(env, me),
  ]);
  return json({ pexels, food, mayAddKey });
}

async function attempt(find) {
  try {
    return { photos: await find() };
  } catch (err) {
    console.error('Photo search failed', err);
    return { error: err instanceof HttpError ? err.message : 'No answer just now. Try again in a minute.' };
  }
}

// Redirects count as failures, so nothing is fetched from anywhere but the places above.
const get = (url, headers) => fetch(url, { headers: { ...HEADERS, ...headers }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });

async function searchPexels(key, words) {
  const res = await get(`https://api.pexels.com/v1/search?${new URLSearchParams({ query: words, per_page: PER_SOURCE })}`, { Authorization: key });
  if (res.status === 401 || res.status === 403) throw new HttpError(400, "Pexels didn't accept the key");
  if (res.status === 429) throw new HttpError(429, 'Pexels has had too many searches. Try again later.');
  if (!res.ok) throw new Error(`Pexels answered ${res.status}`);
  const { photos } = await res.json();
  return photos.map((p) => ({ thumb: p.src.medium, file: p.src.large2x, title: p.alt || words, credit: `${p.photographer} on Pexels`, page: p.url }));
}

async function searchFood(words) {
  // The search has its own syntax, where punctuation and capital AND, OR and NOT mean something.
  const plain = words.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  if (!plain) return [];
  const res = await get(`https://search.openfoodfacts.org/search?${new URLSearchParams({
    q: `${plain} states_tags:"en:front-photo-selected"`, langs: 'en', page_size: PER_SOURCE, fields: 'code,product_name,image_front_url',
  })}`);
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`);
  const { hits } = await res.json();
  if (!hits) throw new Error('Open Food Facts answered without results');
  return hits.filter((h) => h.image_front_url).map((h) => ({
    thumb: h.image_front_url, file: h.image_front_url.replace(/\.400\.jpg$/, '.full.jpg'), title: h.product_name || words,
    credit: 'Open Food Facts', page: `https://world.openfoodfacts.org/product/${encodeURIComponent(h.code)}`,
  }));
}

// { url } answers the file. The page can't read it from there itself, and it needs to, to show and save it like any other photo.
async function fetchPhoto(request) {
  const { url } = await body(request);
  if (!under(FILES, url)) throw new HttpError(400, 'Pick one of the photos found');
  const failed = () => new HttpError(502, "Couldn't get that photo. Try another one.");
  const res = await get(url).catch(() => { throw failed(); });
  const type = (res.headers.get('Content-Type') || '').split(';')[0].trim();
  if (!res.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw failed();
  if (Number(res.headers.get('Content-Length')) > MAX_BYTES) throw new HttpError(413, 'That photo is too large. Try another one.');
  return new Response(res.body, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

// From the address of an upload: ?credit=…&credit_url=…, both or neither.
export function creditOf(request) {
  const params = new URL(request.url).searchParams;
  const credit = params.get('credit')?.trim().slice(0, 100);
  const page = params.get('credit_url');
  if (!credit && !page) return [null, null];
  if (!credit || !under(PAGES, page)) throw new HttpError(400, 'Unknown photo source');
  return [credit, page];
}

// The key serves every household, so only the owner of the first one, who runs the app, may set it.
const runsTheApp = async (env, me) => !!await env.DB.prepare('SELECT 1 FROM spaces WHERE id = 1 AND owner_id = ?').bind(me.id).first();

async function setKey(request, env, me) {
  if (!await runsTheApp(env, me)) throw new HttpError(403, 'Only the person who runs Honeydew can do that');
  const { key } = await body(request);
  if (typeof key !== 'string' || !/^[\w-]{20,200}$/.test(key.trim())) throw new HttpError(400, "That doesn't look like a Pexels key");
  await searchPexels(key.trim(), 'apple').catch((err) => {
    throw err instanceof HttpError ? err : new HttpError(502, "Can't reach Pexels to check the key. Try again in a minute.");
  });
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2').bind(PEXELS_KEY, key.trim()).run();
  return json({ ok: true });
}
