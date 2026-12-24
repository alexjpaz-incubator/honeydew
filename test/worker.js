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

export { OurWorkers };
export default {
  fetch: async (request, env, ctx) => (new URL(request.url).pathname === '/api/test/overdue' ? overdue(env) : worker.fetch(await signedIn(request), { ...env, AI, TELL_AFTER_MS: 300, ACCESS_TEAM: TEAM }, ctx)),
};
