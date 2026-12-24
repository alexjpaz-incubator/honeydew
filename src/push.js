// Web Push with WebCrypto: message encryption (RFC 8291) and the sender's signature (VAPID, RFC 8292).
import { Buffer } from 'node:buffer';

const EC = { name: 'ECDH', namedCurve: 'P-256' };
const text = (s) => new TextEncoder().encode(s);
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const join = (...parts) => new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p))));

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// salt and pair are only given by the test, which checks the example in RFC 8291.
export async function encrypt(message, { p256dh, auth }, salt = crypto.getRandomValues(new Uint8Array(16)), pair) {
  pair ??= await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const theirs = unb64(p256dh);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, EC, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(unb64(auth), shared, join(text('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(message), [2]));
  // Header: salt, record size 4096, key length, key.
  return join(salt, [0, 0, 16, 0, ours.length], ours, new Uint8Array(sealed));
}

// The key pair that identifies this app to the push services. Made on first use and kept in D1, so
// there is no secret to set. Changing it would silence every phone until notifications are turned on again.
export async function vapid(env) {
  const read = () => env.DB.prepare("SELECT value FROM settings WHERE key = 'vapid'").first('value');
  let saved = await read();
  if (!saved) {
    const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
    await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)").bind(JSON.stringify({ kty, crv, x, y, d })).run();
    saved = await read(); // another request may have been first
  }
  const jwk = JSON.parse(saved);
  return { jwk, publicKey: b64(join([4], unb64(jwk.x), unb64(jwk.y))) };
}

// Answers the push service's status. 404 and 410 mean the subscription is gone.
export async function send({ jwk, publicKey }, subscription, message, { subject, urgency, topic }) {
  const claims = { aud: new URL(subscription.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const unsigned = `${b64(text('{"typ":"JWT","alg":"ES256"}'))}.${b64(text(JSON.stringify(claims)))}`;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(unsigned));
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${unsigned}.${b64(signature)}, k=${publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: urgency,
      ...(topic && { Topic: topic }),
    },
    body: await encrypt(message, subscription),
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  return res.status;
}
