// Who is asking. Cloudflare Access signs a token for each person it lets through; it is checked here too,
// because the address in it decides whose things someone sees.
import { Buffer } from 'node:buffer';
import { HttpError } from './http.js';

const part = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const keys = new Map(); // key id to key. Access makes new ones every few weeks

async function publicKey(team, kid) {
  if (!keys.has(kid)) {
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error(`Access answered ${res.status} for its keys`);
    for (const jwk of (await res.json()).keys) keys.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, RS256, false, ['verify']));
  }
  return keys.get(kid);
}

// The address of the person, in lower case. Any app of ours may have signed them in: the address is as good.
export async function signedInAs(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? request.headers.get('Cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  const refuse = () => new HttpError(403, "Can't tell who is signed in");
  if (!token) throw refuse();
  const [head, claims, signature] = token.split('.');
  let kid, email, iss, exp;
  try { ({ kid } = part(head)); ({ email, iss, exp } = part(claims)); } catch { throw refuse(); }
  const key = await publicKey(env.ACCESS_TEAM, kid);
  const good = key && await crypto.subtle.verify(RS256, key, Buffer.from(signature ?? '', 'base64url'), new TextEncoder().encode(`${head}.${claims}`));
  if (!good || iss !== `https://${env.ACCESS_TEAM}` || !(exp > Date.now() / 1000) || !email) throw refuse();
  return email.toLowerCase();
}
