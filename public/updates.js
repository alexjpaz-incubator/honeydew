// Keeps the page, and the Android app around it, from staying on an old version.

// The first version of the Android app that updates itself, and the first with "Update now".
const SELF_UPDATING = 102;
const UPDATE_NOW = 103;
// The newest app, signed like every one before it. It is public, so it needs no sign-in.
export const APP_FILE = 'https://github.com/alexjpaz-incubator/honeydew/releases/latest/download/honeydew.apk';

// What to say about the Android app this page runs in, or null in a browser.
// old: it can't update itself, and has to be installed once more by hand.
export function appState(userAgent) {
  const version = Number(/HoneydewAndroid\/(\d+)/.exec(userAgent)?.[1] ?? 0);
  if (!version && !/; wv\)/.test(userAgent)) return null;
  if (version < SELF_UPDATING) {
    return { old: true, text: 'This version of the app can\'t update itself. Install the new one once, over this one. After that it stays up to date.', button: 'Get the new app' };
  }
  return {
    old: false,
    text: `Version 1.${version}. The app updates itself while you aren't using it.`,
    button: version >= UPDATE_NOW ? 'Update now' : undefined,
  };
}

// before, after: { '/app.js': 'its ETag', … }. A file that gave no answer says nothing.
export const changed = (before, after) => Object.keys(before).some((file) => before[file] && after[file] && before[file] !== after[file]);

// The page and what it loaded: its scripts and styles.
function files() {
  const mine = performance.getEntriesByType('resource').map((entry) => new URL(entry.name))
    .filter((url) => url.origin === location.origin && /\.(js|css)$/.test(url.pathname) && url.pathname !== '/sw.js')
    .map((url) => url.pathname);
  return [...new Set(['/', ...mine])];
}

// HEAD goes past the service worker and the browser's own copy, so it is what the server has now.
async function versions(list) {
  const found = {};
  await Promise.all(list.map(async (file) => {
    try {
      const res = await fetch(file, { method: 'HEAD', cache: 'no-store', redirect: 'error' });
      if (res.ok) found[file] = res.headers.get('etag');
    } catch { /* offline, or signed out: no answer */ }
  }));
  return found;
}

const EVERY = 5 * 60 * 1000;

// An installed app, and the Android app most of all, can stay open for weeks. Whenever it comes back to the
// front, this looks whether a newer page is out and loads it. busy(): something is open that a reload would lose.
export async function stayFresh(busy) {
  const loaded = await versions(files());
  let looked = Date.now();
  let stale = false;
  const look = async () => {
    if (document.hidden || !navigator.onLine) return;
    if (!stale && Date.now() - looked > EVERY) {
      looked = Date.now();
      stale = changed(loaded, await versions(Object.keys(loaded)));
    }
    if (!stale || busy() || document.hidden) return;
    // Never twice in a row, whatever the server says.
    if (Date.now() - Number(sessionStorage.getItem('reloaded') ?? 0) < EVERY) return;
    sessionStorage.setItem('reloaded', Date.now());
    location.reload();
  };
  document.addEventListener('visibilitychange', look);
  // Something was open the last time: try again when they are done with it.
  document.addEventListener('close', look, true);
}
