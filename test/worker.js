// The real Worker with a stand-in for Workers AI, so tests need no Cloudflare account.
// Test "images" are text: "down" makes the AI fail, anything else is echoed back as the name.
// To match items, the text is the names of the products, with commas between them.
import worker, { OurWorkers } from '../src/worker.js';

const AI = {
  async run(model, { messages }) {
    const prompt = messages[0].content.find((c) => c.type === 'text').text;
    const seen = atob(messages[0].content.find((c) => c.type === 'image_url').image_url.url.split(',')[1]);
    if (seen === 'down') throw new Error('AI unavailable');
    if (prompt.includes('"products"')) {
      const known = [...prompt.matchAll(/^(\d+)\. (".*")$/gm)].map(([, n, name]) => [JSON.parse(name), Number(n)]);
      const products = seen.split(',').filter(Boolean).map((name) => ({ name, item: new Map(known).get(name) ?? null }));
      return { choices: [{ message: { content: JSON.stringify({ products }) } }] };
    }
    return { choices: [{ message: { content: `\`\`\`json\n${JSON.stringify({ name: seen })}\n\`\`\`` } }] };
  },
};

const RS256 = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const TEAM = 'team.test';
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');
const b64json = (value) => b64(new TextEncoder().encode(JSON.stringify(value)));
let pair, forger;

// Adds the token that Cloudflare Access sends in production, for the address in X-Test-User.
// X-Test-Token makes it a bad one: forged, expired or elsewhere.
async function signedIn(request) {
  const email = request.headers.get('X-Test-User');
  if (!email) return request;
  const bad = request.headers.get('X-Test-Token');
  pair ??= await crypto.subtle.generateKey(RS256, true, ['sign', 'verify']);
  forger ??= await crypto.subtle.generateKey(RS256, true, ['sign', 'verify']);
  const unsigned = `${b64json({ alg: 'RS256', kid: 'k1' })}.${b64json({
    email, iss: `https://${bad === 'elsewhere' ? 'other.test' : TEAM}`, exp: Math.floor(Date.now() / 1000) + (bad === 'expired' ? -60 : 60),
  })}`;
  const signature = await crypto.subtle.sign(RS256.name, (bad === 'forged' ? forger : pair).privateKey, new TextEncoder().encode(unsigned));
  const headers = new Headers(request.headers);
  headers.set('Cf-Access-Jwt-Assertion', `${unsigned}.${b64(signature)}`);
  return new Request(request, { headers });
}

// Stand-ins for Pexels and Open Food Facts. Searching for "down" makes both fail.
const PEXELS_KEY = 'good-key-good-key-good-key';
function photoSites(url, init) {
  const photo = (body, type = 'image/jpeg') => new Response(body, { headers: { 'Content-Type': type } });
  if (url.host === 'api.pexels.com') {
    const query = url.searchParams.get('query');
    if (init.headers.Authorization !== PEXELS_KEY) return new Response('', { status: 401 });
    if (query === 'down') return new Response('', { status: 500 });
    return Response.json({ photos: [{
      url: 'https://www.pexels.com/photo/1/', photographer: 'Ann Lee', alt: query,
      src: { medium: 'https://images.pexels.com/1.jpeg?h=350', large2x: 'https://images.pexels.com/1.jpeg?w=940' },
    }] });
  }
  if (url.host === 'search.openfoodfacts.org') {
    const q = url.searchParams.get('q');
    if (q.startsWith('down ')) return new Response('', { status: 502 });
    return Response.json({ hits: [
      { code: '123', product_name: q, image_front_url: 'https://images.openfoodfacts.org/images/products/123/front_en.3.400.jpg' },
      { code: '124', product_name: 'No photo' },
    ] });
  }
  if (url.host === 'images.pexels.com') return url.pathname === '/page.jpeg' ? photo('<html>', 'text/html') : photo('a found photo');
  if (url.host === 'images.openfoodfacts.org') return new Response('', { status: 302, headers: { Location: 'https://example.com/' } });
}

// https://push.test is the push service that test/people.test.mjs runs.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === `https://${TEAM}/cdn-cgi/access/certs`) {
    return Response.json({ keys: [{ ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'k1' }] });
  }
  const answer = photoSites(new URL(url), init);
  if (answer) return answer;
  return realFetch(String(url).replace('https://push.test', 'http://127.0.0.1:8797'), init);
};

// Lets the time of every task that waits to come back pass.
async function overdue(env) {
  await env.DB.prepare("UPDATE tasks SET due_at = '2020-01-01T00:00:00.000Z' WHERE due_at IS NOT NULL").run();
  return Response.json({});
}

// A stand-in for Google's sign-in and Tasks API (src/google.js), kept in memory. test/google.test.mjs looks at it
// and changes it through /api/test/google, as someone would in the Google Tasks app.
const google = { lists: [], tasks: [], events: [], calls: 0, next: 1, refused: false };
async function GOOGLE(url, init = {}) {
  const { pathname, searchParams } = new URL(url);
  const sent = init.body && !String(init.body).startsWith('{') ? Object.fromEntries(new URLSearchParams(init.body)) : init.body ? JSON.parse(init.body) : {};
  google.calls += 1;
  if (pathname === '/token') {
    if (google.refused) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    if (sent.client_secret !== 'a-secret-for-tests') return Response.json({ error: 'invalid_client' }, { status: 401 });
    if (sent.grant_type === 'authorization_code') return sent.code === 'good-code' ? Response.json({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
    return sent.refresh_token === 'refresh-1' ? Response.json({ access_token: 'access-1', expires_in: 3600 }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
  }
  if (pathname === '/revoke') { google.revoked = sent.token; return Response.json({}); }
  if (init.headers?.Authorization !== 'Bearer access-1') return Response.json({}, { status: 401 });
  let m;
  if (pathname === '/calendar/v3/calendars/primary/events') return Response.json({ items: google.events });
  if (pathname === '/tasks/v1/users/@me/lists') {
    const list = { id: `list-${google.next++}`, title: sent.title };
    google.lists.push(list);
    return Response.json(list);
  }
  if ((m = pathname.match(/^\/tasks\/v1\/lists\/([\w-]+)\/tasks$/))) {
    if (!google.lists.some((l) => l.id === m[1])) return Response.json({}, { status: 404 });
    if ((init.method ?? 'GET') === 'GET') {
      const from = Number(searchParams.get('pageToken') ?? 0);
      const all = google.tasks.filter((t) => t.list === m[1]);
      return Response.json({ items: all.slice(from, from + 100), ...(all.length > from + 100 && { nextPageToken: String(from + 100) }) });
    }
    const task = { id: `g-${google.next++}`, list: m[1], status: 'needsAction', ...sent };
    if (task.due === null) delete task.due;
    google.tasks.push(task);
    return Response.json(task);
  }
  if ((m = pathname.match(/^\/tasks\/v1\/lists\/([\w-]+)\/tasks\/([\w-]+)$/))) {
    const task = google.tasks.find((t) => t.id === m[2] && t.list === m[1]);
    if (!task) return Response.json({}, { status: 404 });
    if (init.method === 'DELETE') { task.deleted = true; return new Response(null, { status: 204 }); }
    Object.assign(task, sent);
    for (const k of Object.keys(task)) if (task[k] === null) delete task[k];
    return Response.json(task);
  }
  return Response.json({}, { status: 400 });
}

// GET: what Google holds. POST { add }, { change: id, ...fields }, { refused }: what someone does over there.
async function googleSide(request, env) {
  if (request.method === 'POST') {
    const { add, change, refused, ...fields } = await request.json();
    if (add) google.tasks.push({ id: `g-${google.next++}`, list: google.lists.at(-1).id, status: 'needsAction', ...add });
    if (change) Object.assign(google.tasks.find((t) => t.id === change), fields);
    if (refused !== undefined) google.refused = refused;
    if (fields.events) google.events = fields.events;
    if (fields.expire) await env.DB.prepare('UPDATE google_links SET expires_at = NULL').run();
  }
  return Response.json(google);
}

export { OurWorkers };
export default {
  fetch: async (request, env, ctx) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/test/overdue') return overdue(env);
    if (pathname === '/api/test/google') return googleSide(request, env);
    return worker.fetch(await signedIn(request), { ...env, AI, GOOGLE, TELL_AFTER_MS: 300, ACCESS_TEAM: TEAM }, ctx);
  },
};
