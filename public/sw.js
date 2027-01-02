// Service worker: makes the app installable and keeps the lists readable offline.
const SHELL = 'shell-v1';
const DATA = 'data-v1';
const PHOTOS = 'photos-v1';
const SHELL_FILES = ['/', '/app.js', '/motion.js', '/util.js', '/people.js', '/activity.js', '/calendar.js', '/places.js', '/join.js', '/finder.js', '/commons.js', '/dialogs.js', '/badges.js', '/batch.js', '/camera.js', '/game.js', '/gestures.js', '/google.js', '/health.js', '/home.js', '/updates.js', '/styles.css', '/manifest.webmanifest', '/icons/icon.svg', '/icons/melon.svg', '/icons/icon-192.png'];
const MAX_PHOTOS = 300;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (![SHELL, DATA, PHOTOS].includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/android/')) return; // the Android app's file: large, and always wanted fresh
  if (url.pathname.startsWith('/photos/')) event.respondWith(cacheFirst(req));
  else event.respondWith(networkFirst(req, url.pathname.startsWith('/api/') ? DATA : SHELL));
});

// Notifications from the other people (src/people.js). iPhones insist that each one is shown.
self.addEventListener('push', (event) => {
  const { title, body, url, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, renotify: tag !== 'added', icon: '/icons/icon-192.png', data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.url, location.origin).href;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url);
  })());
});

// Network first, so the page, scripts and styles always come from the same version.
async function networkFirst(req, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    // A page load can be redirected to the sign-in; don't keep that.
    if (res.ok && !res.redirected) await cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || (req.mode === 'navigate' && (await cache.match('/'))) || Response.error();
  }
}

// Photo names are never reused, so a saved copy is always right.
async function cacheFirst(req) {
  const cache = await caches.open(PHOTOS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_PHOTOS))) await cache.delete(old);
  }
  return res;
}
