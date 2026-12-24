// Several photos at once: take or choose them, check which items they show, then do one thing with all of them.
import { openCamera } from './camera.js';
import { api, downscale, esc, ico } from './util.js';

const $ = (id) => document.getElementById(id);
const CHECK_EDGE = 1024; // long edge of the copy sent for matching; the saved photo is larger
const AT_ONCE = 3; // photos checked at the same time

let app = null; // { items, keep, tags, act }, see startBatch
let shots = []; // { blob, url, state, error, finds }: state is 'waiting', 'working', 'failed' or 'done'
let shown = []; // the rows on the screen, see rows()
let camera = null;
let turn = 0; // goes up when the camera is opened or closed, so one that starts too late is stopped
let noCamera = false; // no live camera here, so the phone's camera app takes the photos, one at a time
let saving = false;
let entry = false; // whether the history has an entry for this screen, for Android's back button to take away

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- photos ----------

async function addPhotos(files) {
  showReview();
  for (const file of files) addPhoto(await downscale(file));
}

function addPhoto(blob) {
  if (!$('batch').open) return; // closed meanwhile
  shots.push({ blob, url: URL.createObjectURL(blob), state: 'waiting', finds: [] });
  draw();
  checkNext();
}

async function checkNext() {
  if (shots.filter((s) => s.state === 'working').length >= AT_ONCE) return;
  const shot = shots.find((s) => s.state === 'waiting');
  if (!shot) return;
  shot.state = 'working';
  checkNext();
  try {
    const small = await downscale(shot.blob, CHECK_EDGE);
    const { products } = await api('/api/identify', { method: 'POST', body: small, headers: { 'Content-Type': small.type } });
    shot.finds = products.map((p) => ({ ...p, on: true }));
    shot.state = 'done';
  } catch (err) {
    shot.error = err.message;
    shot.state = 'failed';
  }
  // One it couldn't name still gets a row, to name by hand.
  if (!shot.finds.length) shot.finds = [{ name: '', item_id: null, on: true }];
  if (shots.includes(shot)) draw();
  checkNext();
}

// One row for each item found: { find, shot, item, photos }. item is missing for a new one. The same item in
// several photos is one row, with the first photo.
function rows() {
  const items = app.items();
  const list = [];
  for (const shot of shots) {
    for (const find of shot.finds) {
      const item = items.find((i) => i.id === find.item_id) ?? items.find((i) => same(i.name, find.name));
      const twin = find.name && list.find((r) => (item ? r.item === item : !r.item && same(r.find.name, find.name)));
      if (twin) twin.photos++;
      else list.push({ find, shot, item, photos: 1 });
    }
    if (!shot.finds.length) list.push({ shot, photos: 1 });
  }
  return list;
}

const named = (r) => !!r.find?.name;
const ticked = () => shown.filter((r) => named(r) && r.find.on);

// ---------- drawing ----------

function row(r, n) {
  const { find, shot, item } = r;
  const img = `<img class="photo" src="${shot.url}" alt="">`;
  if (!find) return `<li>${img}<span class="text where">Looking…</span></li>`;
  if (!find.name) {
    return `<li class="${shot.state}">${img}<span class="text"><span class="name">${shot.state === 'failed' ? esc(shot.error) : 'Not recognized'}</span></span>
      ${shot.state === 'failed' ? `<button type="button" class="btn" data-retry="${n}">Try again</button>` : ''}
      <button type="button" class="btn" data-fix="${n}">Name it</button></li>`;
  }
  const what = [item ? (item.needed_at ? 'On a list' : 'In your items') : 'New item', r.photos > 1 && plural(r.photos, 'photo')].filter(Boolean).join(', ');
  return `<li class="${find.on ? '' : 'skipped'}">
    <button type="button" class="open" role="checkbox" aria-checked="${find.on}" data-pick="${n}"><span class="box" aria-hidden="true">✓</span>${img}
      <span class="text"><span class="name">${esc(item?.name ?? find.name)}</span><span class="where${item ? '' : ' fresh'}">${what}</span></span></button>
    <button type="button" class="btn" data-fix="${n}" aria-label="Change ${esc(item?.name ?? find.name)}">Change</button></li>`;
}

function draw() {
  shown = rows();
  const focus = document.activeElement?.closest?.('#batch-rows button');
  const [kind, n] = Object.entries(focus?.dataset ?? {})[0] ?? [];
  $('batch-rows').innerHTML = shown.map(row).join('');
  if (kind) $('batch-rows').querySelector(`[data-${kind}="${n}"]`)?.focus();
  $('batch-rows').hidden = !shots.length;
  $('batch-empty').hidden = !!shots.length;
  $('batch-done').textContent = shots.length ? `Done (${shots.length})` : 'Done';

  const busy = shots.filter((s) => s.state === 'waiting' || s.state === 'working').length;
  const picked = ticked();
  const fresh = picked.filter((r) => !r.item).length;
  const nameless = shown.filter((r) => r.find && !named(r)).length;
  $('batch-bar').hidden = !shots.length;
  $('batch-count').textContent = busy ? `Checking ${plural(busy, 'photo')}…`
    : [`${plural(picked.length, 'item')} picked${fresh ? `, ${fresh} new` : ''}`, nameless && `${plural(nameless, 'photo')} without a name left out`].filter(Boolean).join('. ');
  const wait = busy || saving || !picked.length;
  for (const button of $('batch-bar').querySelectorAll('[data-do]')) button.disabled = wait;
  $('batch-bar').querySelector('[data-do=got]').disabled = wait || !picked.some((r) => r.item?.needed_at);
  $('batch-bar').querySelector('[data-do=add]').hidden = !fresh;
}

function showReview() {
  turn++;
  camera?.stop();
  camera = null;
  $('batch-camera').hidden = true;
  $('batch-review').hidden = false;
  draw();
}

// ---------- camera ----------

async function takePhotos() {
  if (noCamera) { $('batch-shot').click(); return; }
  const mine = ++turn;
  $('batch-review').hidden = true;
  $('batch-camera').hidden = false;
  $('batch-shutter').disabled = true;
  try {
    const opened = await openCamera($('batch-video'));
    if (turn !== mine) { opened.stop(); return; }
    camera = opened;
    $('batch-shutter').disabled = false;
    $('batch-shutter').focus();
  } catch {
    if (turn !== mine) return;
    noCamera = true;
    showReview();
    $('batch-shot').click();
  }
}

$('batch-shutter').addEventListener('click', async () => {
  const blob = await camera?.shoot();
  if (!blob) return;
  navigator.vibrate?.(20);
  $('batch-video').animate([{ opacity: 0.2 }, { opacity: 1 }], 200);
  addPhoto(blob);
});
$('batch-done').addEventListener('click', () => (shots.length ? showReview() : leave()));
$('batch-more').addEventListener('click', takePhotos);
for (const button of document.querySelectorAll('[data-choose]')) button.addEventListener('click', () => $('batch-files').click());
for (const id of ['batch-files', 'batch-shot']) {
  $(id).addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = ''; // so the same file can be picked again
    addPhotos(files);
  });
}
// The phone takes the camera away from a page in the background.
document.addEventListener('visibilitychange', () => { if (document.hidden && !$('batch-camera').hidden && camera) showReview(); });

// ---------- opening and closing ----------

function close() {
  turn++;
  camera?.stop();
  camera = null;
  for (const { url } of shots) URL.revokeObjectURL(url);
  shots = [];
  if ($('batch-fix').open) $('batch-fix').close();
  if ($('batch').open) $('batch').close();
  if (entry) { entry = false; history.back(); } // only once: this runs again when the dialog has closed
}

function addEntry() {
  history.pushState({ batch: true }, '');
  entry = true;
}

// Answers false if they would rather stay.
function leave() {
  if (saving || (shots.length && !confirm(`Close without saving? ${shots.length === 1 ? 'The photo is' : `All ${shots.length} photos are`} dropped.`))) return false;
  close();
  return true;
}

$('batch-cancel').addEventListener('click', leave);
$('batch').addEventListener('cancel', (e) => {
  if (e.target !== $('batch')) return; // a file chooser that was closed sends one too
  e.preventDefault();
  leave();
});
$('batch').addEventListener('close', close);
// Android's back button. The entry it left is put back when something stays open.
addEventListener('popstate', () => {
  if (!entry || history.state?.batch) return;
  entry = false;
  if ($('batch-fix').open) $('batch-fix').close();
  else if (leave()) return;
  addEntry();
});

// ---------- changing what a photo shows ----------

// Items that share a word with the text, the most first. Without text, all of them.
function similar(text) {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 || w === text.trim().toLowerCase());
  const score = (i) => words.filter((w) => i.name.toLowerCase().includes(w)).length;
  const items = app.items();
  return text.trim() ? items.filter(score).sort((a, b) => score(b) - score(a)) : items;
}

function openFix({ find, shot, item }) {
  const list = $('batch-fix-items');
  // Until something is typed, the other items follow the similar ones, for a photo that was matched wrong.
  const show = (all) => {
    const text = $('batch-fix-name').value;
    const found = (all ? [...new Set([...similar(text), ...app.items()])].filter((i) => i !== item) : similar(text)).slice(0, 60);
    list.innerHTML = found.map((i) => `<li><button type="button" class="open" data-id="${i.id}">
      ${i.photo ? `<img class="photo" src="/photos/${esc(i.photo)}" alt="" loading="lazy">` : `<span class="photo" aria-hidden="true">${ico('items')}</span>`}<span class="text"><span class="name">${esc(i.name)}</span></span></button></li>`).join('');
    list.hidden = $('batch-fix-which').hidden = !found.length;
  };
  const set = (name, id) => {
    Object.assign(find, { name, item_id: id, on: true });
    shot.state = 'done';
    $('batch-fix').close();
    draw();
  };
  $('batch-fix-photo').src = shot.url;
  $('batch-fix-name').value = item?.name ?? find.name;
  $('batch-fix-name').oninput = () => show(false);
  list.onclick = (e) => {
    const id = Number(e.target.closest('[data-id]')?.dataset.id);
    if (id) set(app.items().find((i) => i.id === id).name, id);
  };
  $('batch-fix-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('batch-fix-name').value.trim();
    if (name) set(name, null); // a name that an item has already means that item, see rows()
  };
  show(true);
  $('batch-fix').showModal();
  $(find.name ? 'batch-fix-title' : 'batch-fix-name').focus(); // with a name, the phone's keyboard would only cover the items
}
$('batch-fix-cancel').addEventListener('click', () => $('batch-fix').close());

$('batch-rows').addEventListener('click', (e) => {
  const { pick, fix, retry } = e.target.closest('button')?.dataset ?? {};
  if (saving) return;
  if (pick) { shown[pick].find.on = !shown[pick].find.on; draw(); }
  if (fix) openFix(shown[fix]);
  if (retry) {
    Object.assign(shown[retry].shot, { state: 'waiting', finds: [] });
    draw();
    checkNext();
  }
});

// ---------- saving ----------

// Adds the new items first. What was added stays known to its row, so trying again adds nothing twice.
$('batch-bar').addEventListener('click', async (e) => {
  const what = e.target.closest('[data-do]')?.dataset.do;
  if (!what || saving) return;
  const picked = ticked();
  const fresh = picked.filter((r) => !r.item || r.find.photoDue);
  saving = true;
  draw();
  $('batch-error').textContent = '';
  try {
    for (const [n, { find, shot, item }] of fresh.entries()) {
      $('batch-count').textContent = `Adding ${n + 1} of ${plural(fresh.length, 'new item')}…`;
      if (!item) {
        const added = (await api('/api/items', { method: 'POST', json: { name: find.name, tags: app.tags() } })).item;
        Object.assign(find, { item_id: added.id, photoDue: true });
        app.keep(added);
      }
      app.keep((await api(`/api/items/${find.item_id}/photo`, { method: 'PUT', body: shot.blob, headers: { 'Content-Type': shot.blob.type } })).item);
      find.photoDue = false;
    }
  } catch (err) {
    saving = false;
    draw();
    $('batch-error').textContent = `Not all saved: ${err.message}. Try again.`;
    return;
  }
  saving = false;
  const ids = picked.map((r) => r.item?.id ?? r.find.item_id);
  close();
  app.act(what, ids, fresh.length);
});

// hooks: items() gives the items there are, keep(item) takes one that was added or changed, tags() gives the tags of
// a new one, and act(what, ids, added) does 'more', 'got', 'tag' or 'add' with the items picked. `added` counts the new ones.
export function startBatch(hooks) {
  app = hooks;
  $('add-many').addEventListener('click', () => {
    shots = [];
    $('batch-error').textContent = '';
    addEntry();
    $('batch').showModal();
    showReview();
    takePhotos();
  });
}
