// Settings > Google Tasks: the owner sets the app's Google key once, then each person connects their own Google.
import { api, esc, toast } from './util.js';

const $ = (id) => document.getElementById(id);
let state = null; // { ready, mine, callback, connected, synced_at, error }, from /api/google
let link = ''; // where at Google to allow it

export const googleSummary = () => (!state ? '' : state.connected ? (state.error ? 'Needs a look' : 'Connected') : state.ready ? 'Not connected' : 'Not set up');

const ago = (time) => {
  const min = Math.round((Date.now() - Date.parse(time)) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

function draw() {
  const box = $('google-body');
  if (!state) { box.innerHTML = ''; return; }
  if (state.connected) {
    box.innerHTML = `<p><strong>Connected.</strong> ${state.synced_at ? `Last synced ${esc(ago(state.synced_at))}.` : 'Syncing…'}</p>
      ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ''}
      <div class="row"><button type="button" class="btn primary" data-google="sync">Sync now</button><button type="button" class="btn danger" data-google="leave">Disconnect</button></div>
      <p class="hint">Changes made here reach Google in a moment. Changes made in Google arrive when Honeydew is opened, or within about half an hour on a phone with the app. Delete a task here, not in Google, or it comes back.</p>`;
  } else if (state.ready) {
    box.innerHTML = `<a class="btn primary" id="google-go" href="${esc(link)}" target="_blank" rel="noopener">Connect Google Tasks</a>
      <p class="hint">Google opens in your browser and asks to let Honeydew see and change your tasks and read your calendar. You may see "Google hasn't verified this app": choose Advanced, then continue. Come back here afterwards.</p>`;
  } else if (state.mine) {
    box.innerHTML = `<form id="google-key">
        <p class="hint">One time only: Google wants every app to have its own key. Make one in the Google Cloud console: turn on the Google Tasks API and the Google Calendar API, publish the app under Audience, and create an OAuth client of the type Web application with this address as its redirect URI:</p>
        <input readonly value="${esc(state.callback)}" aria-label="Address to give Google" onfocus="this.select()">
        <label for="google-id">Client ID</label>
        <input id="google-id" autocomplete="off" required placeholder="…apps.googleusercontent.com">
        <label for="google-secret">Client secret</label>
        <input id="google-secret" type="password" autocomplete="off" required>
        <button type="submit" class="btn primary">Save the key</button>
      </form>`;
  } else {
    box.innerHTML = '<p class="hint">The owner of this Honeydew needs to set it up first, under Settings, Google Tasks.</p>';
  }
}

async function take(next) {
  state = next;
  if (state.ready && !state.connected) ({ url: link } = await api('/api/google/connect', { method: 'POST' }));
  draw();
}

// Called when the page is shown, and again when coming back from Google.
export async function showGoogle() {
  try { await take(await api('/api/google')); } catch (err) { $('people-error').textContent = err.message; }
}

// For the Settings menu's line. Quiet: the line just stays empty when it can't be read.
export async function loadGoogle() {
  try { state = await api('/api/google'); } catch { /* offline */ }
}

export function startGoogle(reload) {
  $('google-body').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await take(await api('/api/google/key', { method: 'PUT', json: { client_id: $('google-id').value, client_secret: $('google-secret').value } }));
      toast('Saved');
    } catch (err) { $('people-error').textContent = err.message; }
  });
  $('google-body').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-google]')?.dataset.google;
    if (!act) return;
    if (act === 'leave' && !confirm('Disconnect Google Tasks? The Honeydew list stays in Google, but stops following.')) return;
    try {
      await take(await api(act === 'sync' ? '/api/google/sync' : '/api/google', { method: act === 'sync' ? 'POST' : 'DELETE' }));
      if (act === 'sync') { toast(state.error ? 'Google needs a look' : 'Synced'); await reload(); }
    } catch (err) { $('people-error').textContent = err.message; }
  });
  // Back from Google's page in the browser: see whether it worked.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && location.hash === '#settings/google' && state && !state.connected) showGoogle().then(() => { if (state?.connected) reload(); });
  });
}
