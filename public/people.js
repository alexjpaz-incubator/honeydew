// The people who share a space: nudges, notifications on this phone, and the Settings pages.
import { APP_FILE, appState } from './updates.js';
import { fillGestures, summary } from './gestures.js';
import { googleSummary, loadGoogle, showGoogle, startGoogle } from './google.js';
import { PLACE_COLORS, PLACE_ICONS, placeIco } from './places.js';
import { api, esc, ico, showSpace, toast } from './util.js';

const $ = (id) => document.getElementById(id);

let me = 0;
let people = [];
let pushKey = '';
let space = null; // { id, name, places, mine }
let spaces = []; // { id, name, mine }: all of theirs
let invites = []; // { id, token, label, own }: links nobody has used yet
let subscription = null; // this browser's, when notifications are on
let redraw = () => {};
let reload = async () => {};

const others = () => people.filter((p) => p.id !== me);
const names = (list) => new Intl.ListFormat('en').format(list);

// ---------- nudges ----------

// Nothing until someone else has joined.
export const canNudge = () => others().length > 0;
export const nudgeButton = (name) => (others().length
  ? `<button type="button" class="nudge" data-act="nudge" aria-label="Nudge ${esc(names(others().map((p) => p.name)))} about ${esc(name)}">${ico('bell')}</button>` : '');

// about: { task: id }, { item: id }, or {} for everything left.
export async function nudge(about) {
  try {
    const { sent, missed } = await api('/api/nudge', { method: 'POST', json: about });
    toast([sent.length && `Nudged ${names(sent)}.`, missed.length && `${names(missed)} can't get notifications yet.`].filter(Boolean).join(' '));
  } catch (err) { toast(`Not sent: ${err.message}`); }
}

// ---------- notifications on this phone ----------

const IPHONE = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const INSTALLED = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const IN_APP = /HoneydewAndroid\//.test(navigator.userAgent); // the Android app, from the version with its own notifications
const APP = appState(navigator.userAgent); // the Android app's own Settings page
const SUPPORTED = !IN_APP && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function notifyState() {
  if (!SUPPORTED) {
    if (IPHONE && !INSTALLED) return { text: 'On an iPhone, first add Honeydew to your Home Screen: in Safari tap Share, then “Add to Home Screen”. Open it from there and come back here.' };
    if (IN_APP) return { text: 'The app shows them itself: when someone nudges you or adds something. Choose which ones in its settings.', button: 'Notification settings' };
    if (/; wv\)/.test(navigator.userAgent)) return { text: 'This version of the app can\'t show nudges. Update it to get them.', button: 'Get the update' };
    return { text: 'This browser can\'t show notifications.' };
  }
  if (Notification.permission === 'denied') return { text: 'Notifications are blocked for Honeydew. Allow them in your phone\'s settings, then come back here.' };
  if (subscription) return { text: 'On. You hear when someone nudges you or adds something.', button: 'Turn off' };
  return { text: 'Off. Turn them on to hear when someone nudges you or adds something.', button: 'Turn on' };
}

async function turnOn() {
  if ((await Notification.requestPermission()) !== 'granted') return;
  const { pushManager } = await navigator.serviceWorker.ready;
  subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey });
  await saveSubscription();
  toast('Notifications are on');
}

const saveSubscription = async () => take(await api('/api/push', { method: 'PUT', json: subscription }));

async function turnOff() {
  const old = subscription;
  await old.unsubscribe();
  subscription = null;
  take(await api('/api/push', { method: 'DELETE', json: { endpoint: old.endpoint } }));
}

async function toggle(button) {
  if (!SUPPORTED) { // only the Android app has the button then
    location.href = IN_APP ? 'honeydew:notifications' : '/android/honeydew.apk';
    return;
  }
  button.disabled = true;
  try { await (subscription ? turnOff() : turnOn()); }
  catch (err) { toast(`That didn't work: ${err.message}`); }
  button.disabled = false;
  draw();
}

// ---------- the Settings pages ----------

// "#settings" is the menu and "#settings/people" one of its pages. Anything else is the lists (app.js).
const page = () => /^#settings(?:\/(\w+))?$/.exec(location.hash)?.[1] ?? '';
export const inSettings = () => location.hash.startsWith('#settings');

// One line each: what it is, and how it stands now.
function menu() {
  const notified = subscription ? 'On' : IN_APP ? 'Shown by the app'
    : !SUPPORTED ? 'Not on this device yet' : Notification.permission === 'denied' ? 'Blocked' : 'Off';
  const rows = [
    ['people', 'people', 'People', [names(people.map((p) => p.name)), invites.length && `${invites.length} invited`].filter(Boolean).join('. ')],
    ['you', 'person', 'Your name', people.find((p) => p.id === me)?.name],
    ['space', 'home', 'This Honeydew', [space?.name, space?.places.length ? names(space.places) : 'No places'].filter(Boolean).join('. ')],
    ['game', 'trophy', 'Game mode', $('game-on').checked ? 'On' : 'Off'],
    ['gestures', 'swipe', 'Gestures', summary()],
    ['notifications', 'bell', 'Notifications', notified],
    ['google', 'tasks', 'Google Tasks', googleSummary()],
    APP && ['app', 'repeat', 'The Android app', APP.old ? 'Needs one install by hand' : APP.text.split('. ')[0]],
  ];
  $('settings-menu').innerHTML = rows.filter(Boolean).map(([to, icon, title, now]) => `<a href="#settings/${to}">${ico(icon)}
    <span class="text"><span class="name">${title}</span><span class="where">${esc(now ?? '')}</span></span>${ico('next')}</a>`).join('');
}

// Shows the page the address names. moved: the address just changed, so start at its top.
function showPage(moved) {
  const on = inSettings();
  document.body.classList.toggle('in-settings', on);
  $('settings').hidden = !on;
  $('people-open').toggleAttribute('aria-current', on);
  if (!on) return;
  const sections = [...$('settings').querySelectorAll('section')];
  const shown = sections.find((s) => s.dataset.page === page() && (s.id !== 'app-part' || APP)) ?? sections[0];
  for (const s of sections) s.hidden = s !== shown;
  $('settings-back').hidden = shown === sections[0];
  $('people-title').textContent = shown.dataset.title ?? space?.name ?? 'Settings';
  if (shown.dataset.page === 'google') showGoogle();
  if (moved) {
    fill();
    $('people-error').textContent = '';
    scrollTo(0, 0);
  }
}

const actionFor = (p) => {
  if (p.owner || (p.id !== me && !space.mine)) return '';
  const label = p.id === me ? 'Leave' : 'Remove';
  return `<button type="button" class="btn danger" data-person="${p.id}" aria-label="${label}${p.id === me ? '' : ` ${esc(p.name)}`}">${label}</button>`;
};

function draw() {
  $('spaces').hidden = spaces.length < 2;
  $('spaces').innerHTML = spaces.map((s) => `<button type="button" class="chip" aria-pressed="${s.id === space.id}" data-space="${s.id}">${esc(s.name)}</button>`).join('');
  $('people-list').innerHTML = people.map((p) => (p.id === naming ? `<li><form class="row" data-nickname="${p.id}">
      <input maxlength="40" autocomplete="off" enterkeyhint="done" value="${esc(p.real ? p.name : '')}" placeholder="What you call ${esc(p.real ?? p.name)}" aria-label="Your nickname for ${esc(p.real ?? p.name)}">
      <button type="submit" class="btn primary">Save</button>
    </form></li>` : `<li>
    <span><span class="name">${esc(p.name)}${p.id === me ? ' (you)' : ''}</span><span class="where">${p.real ? `${esc(p.real)}, ` : ''}${esc(p.email)}</span>
    <span class="where">${p.owner ? 'Owner. ' : ''}${p.notified ? 'Gets notifications' : 'Notifications are off'}</span></span>
    ${p.id === me ? '' : `<button type="button" class="icon-btn" data-name="${p.id}" aria-label="Your nickname for ${esc(p.name)}" title="Nickname">${ico('edit')}</button>`}
    ${actionFor(p)}
  </li>`)).join('') + invites.map((i) => `<li>
    <span><span class="name">${esc(i.label || 'Someone')}</span><span class="where">Invited${i.own ? ' to their own Honeydew' : ''}. The link isn't used yet.</span>
    <button type="button" class="link" data-send="${i.id}">Send the link</button></span>
    <button type="button" class="btn danger" data-invite="${i.id}" aria-label="Cancel the invite for ${esc(i.label || 'someone')}">Cancel</button>
  </li>`).join('');
  $('nudge-all').hidden = !others().length;
  $('invite-form').hidden = $('space-form').hidden = !space?.mine;
  $('space-theirs').hidden = !space || space.mine;
  drawLooks();
  $('own-start').hidden = !space || spaces.some((s) => s.mine);
  const { text, button } = notifyState();
  $('notify-status').textContent = text;
  $('notify-toggle').hidden = !button;
  $('notify-toggle').textContent = button ?? '';
  $('app-status').textContent = APP?.text ?? '';
  $('app-update').hidden = !APP?.button;
  $('app-update').textContent = APP?.button ?? '';

  const ask = $('ask-notify');
  ask.hidden = !others().length || !!subscription || !!localStorage.notifyLater
    || (SUPPORTED ? Notification.permission === 'denied' : !IPHONE || INSTALLED);
  ask.querySelector('span').textContent = `Turn on notifications to hear from ${names(others().map((p) => p.name))}.`;
  menu();
  showPage(false);
  redraw();
}

function take(answer) {
  ({ me, people, pushKey, space, spaces, invites } = answer);
  showSpace(space.id);
  draw();
}

// A notification opens the space it is about.
export async function openSpace() {
  const id = Number(new URLSearchParams(location.search).get('space'));
  if (!id) return;
  history.replaceState(null, '', `/${location.hash}`);
  await api('/api/spaces/current', { method: 'PUT', json: { id } }).catch(() => {}); // they may have left it
}

export async function startPeople(redrawLists, reloadLists) {
  redraw = redrawLists;
  reload = reloadLists;
  startGoogle(() => reload());
  loadGoogle().then(() => { if (inSettings()) menu(); });
  await refresh();
}

async function refresh() {
  try {
    take(await api('/api/people'));
    if (!SUPPORTED) { $('people-error').textContent = ''; return; }
    subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    // Saved again each time, in case the server lost it or someone else signed in here.
    if (subscription) await saveSubscription();
  } catch (err) { $('people-error').textContent = err.message; return; }
  $('people-error').textContent = '';
}

function fill() {
  fillGestures();
  $('me-name').value = people.find((p) => p.id === me)?.name ?? '';
  $('space-name').value = space?.name ?? '';
  $('space-places').value = space?.places.join(', ') ?? '';
  drawLooks();
}

// One line per place, showing its icon. Tapping it opens the shapes and colors right under it; each tap saves.
let looking = ''; // the place whose shapes and colors are open
function drawLooks() {
  const box = $('space-looks');
  box.hidden = !space?.mine || !space.places.length;
  if (box.hidden) return;
  if (!space.places.includes(looking)) looking = '';
  box.innerHTML = `<h3>Icon for each place</h3>${space.places.map((p) => {
    const open = p === looking;
    const now = space.looks[p];
    return `<button type="button" class="look" data-look="${esc(p)}" aria-expanded="${open}">${placeIco(space.looks, p)}${esc(p)}<span class="hint">${open ? 'Close' : 'Change'}</span></button>${open ? `<div class="look-pick">
      <div class="grid">${Object.entries(PLACE_ICONS).map(([icon, label]) => `<button type="button" data-icon="${icon}" aria-pressed="${icon === now.icon}" aria-label="${label}" title="${label}">${placeIco({ x: { icon, color: now.color } }, 'x')}</button>`).join('')}</div>
      <div class="grid">${Object.entries(PLACE_COLORS).map(([color, label]) => `<button type="button" class="pc-${color}" data-color="${color}" aria-pressed="${color === now.color}" aria-label="${label}" title="${label}"><span class="dot"></span></button>`).join('')}</div>
    </div>` : ''}`;
  }).join('')}`;
}

$('space-looks').addEventListener('click', async (e) => {
  const line = e.target.closest('[data-look]');
  if (line) {
    looking = looking === line.dataset.look ? '' : line.dataset.look;
    return drawLooks();
  }
  const pick = e.target.closest('[data-icon], [data-color]');
  if (!pick) return;
  const look = { ...space.looks[looking], ...pick.dataset };
  space.looks = { ...space.looks, [looking]: look }; // shown at once
  drawLooks();
  if (await run(() => api('/api/space', { method: 'PUT', json: { looks: { [looking]: look } } }))) {
    drawLooks();
    await reload();
  }
});

$('people-open').addEventListener('click', () => { location.hash = '#settings'; });
addEventListener('hashchange', () => {
  showPage(true);
  if (!inSettings()) return;
  $('people-title').focus({ preventScroll: true }); // so a screen reader says where this is
  // Someone may have joined or left meanwhile. What is being typed stays.
  refresh().then(() => { if (!document.activeElement?.matches('#settings input')) fill(); });
});
showPage(true);
$('game-on').addEventListener('change', () => setTimeout(menu, 600)); // after game.js has saved it
$('nudge-all').addEventListener('click', () => nudge({}));
$('notify-toggle').addEventListener('click', (e) => toggle(e.currentTarget));
// The app answers "honeydew:update" itself: it looks for a newer version and installs it. An older one opens the file.
$('app-update').addEventListener('click', () => { location.href = APP.old ? APP_FILE : 'honeydew:update'; });

const [turnOnNow, notNow] = $('ask-notify').querySelectorAll('button');
turnOnNow.addEventListener('click', () => { if (SUPPORTED) toggle(turnOnNow); else location.hash = '#settings/notifications'; });
notNow.addEventListener('click', () => { localStorage.notifyLater = '1'; draw(); });

$('me-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    take(await api('/api/people/me', { method: 'PUT', json: { name: $('me-name').value } }));
    toast('Saved your name');
  } catch (err) { toast(`Not saved: ${err.message}`); }
});

// Runs a change from this screen, then shows how things are now.
async function run(change, done) {
  try {
    await change();
    await refresh();
    if (done) toast(done);
    return true;
  } catch (err) { $('people-error').textContent = err.message; return false; }
}

async function show(id) {
  if (await run(async () => { await api('/api/spaces/current', { method: 'PUT', json: { id } }); showSpace(id); })) {
    fill();
    await reload();
  }
}

$('spaces').addEventListener('click', (e) => {
  const id = Number(e.target.closest('[data-space]')?.dataset.space);
  if (id && id !== space.id) show(id);
});

$('own-start').addEventListener('click', () => run(async () => {
  const { id } = await api('/api/spaces', { method: 'POST' });
  showSpace(id);
}).then(async (ok) => { if (ok) { fill(); await reload(); } }));

$('space-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const places = $('space-places').value.split(',');
  const kept = places.map((p) => p.trim().toLowerCase());
  const gone = space.places.filter((p) => !kept.includes(p.toLowerCase()));
  if (gone.length && !confirm(`Remove ${names(gone)}? Items and tasks for ${gone.length === 1 ? 'it' : 'them'} stay, without the place.`)) return;
  if (await run(() => api('/api/space', { method: 'PUT', json: { name: $('space-name').value, places } }), 'Saved')) {
    fill();
    await reload();
  }
});

$('invite-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  let token;
  try { ({ token } = await api('/api/invites', { method: 'POST', json: { label: $('invite-label').value, own: $('invite-own').checked } })); }
  catch (err) { $('people-error').textContent = err.message; return; }
  $('invite-form').reset();
  refresh(); // not waited for: phones open the share sheet only right after a tap
  await sendLink(token);
});

// The phone's own share sheet, or the clipboard. The link stays in the list above, to send again.
async function sendLink(token) {
  const url = `${location.origin}/?join=${token}`;
  const text = 'Join me on Honeydew. The link works for one person, for 7 days.';
  try {
    if (navigator.share) await navigator.share({ text, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied. Paste it in a message to them.'); }
  } catch (err) { if (err.name !== 'AbortError') $('people-error').textContent = `Send them this link: ${url}`; }
}

// A nickname is saved when its field is sent, empty to take it off. Only the one who set it sees it.
let naming = 0; // the person whose nickname is being typed
$('people-list').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Number(e.target.dataset.nickname);
  const name = e.target.querySelector('input').value;
  naming = 0;
  if (await run(() => api(`/api/people/${id}/nickname`, { method: 'PUT', json: { name } }).then(take), name.trim() ? 'Saved. Only you see this name' : undefined)) await reload();
});

$('people-list').addEventListener('click', async (e) => {
  const { person, invite, send, name: named } = e.target.closest('button')?.dataset ?? {};
  if (named) {
    naming = Number(named);
    draw();
    $('people-list').querySelector('input').focus();
    return;
  }
  if (send) return sendLink(invites.find((i) => i.id === Number(send)).token);
  if (invite) return run(() => api(`/api/invites/${invite}`, { method: 'DELETE' }));
  if (!person) return;
  const { id, name } = people.find((p) => p.id === Number(person));
  if (!confirm(id === me ? `Leave ${space.name}? You won't see its lists any more.` : `Remove ${name}? They won't see ${space.name} any more.`)) return;
  if (id !== me) { await run(() => api(`/api/people/${id}`, { method: 'DELETE' })); return; }
  try { await api(`/api/people/${id}`, { method: 'DELETE' }); location.reload(); }
  catch (err) { $('people-error').textContent = err.message; }
});
