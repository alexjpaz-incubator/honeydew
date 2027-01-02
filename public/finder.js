// The Find a photo dialog: searches Wikimedia Commons, Open Food Facts and Pexels (src/photos.js) and gives back the photo picked.
import { searchCommons } from './commons.js';
import { api, downscale, esc } from './util.js';

const $ = (id) => document.getElementById(id);
const SOURCES = [['pexels', 'Photos provided by Pexels', 'https://www.pexels.com'], ['commons', 'Photos from Wikimedia Commons', 'https://commons.wikimedia.org'], ['food', 'Groceries from Open Food Facts', 'https://world.openfoodfacts.org']];

let photos = []; // what is shown: { thumb, file, title, credit, page, direct }
let query = '';
let turn = 0; // goes up with each search, pick and close, so a late answer to an earlier one is dropped
let done = null;

// Answers { thumb, blob, credit, page, query }, or null if nothing was picked. It answers as soon as one is tapped:
// thumb is the small picture from the results, and blob a promise of the real one, which is still on its way.
export function findPhoto(name) {
  $('finder-query').value = name;
  $('finder-status').textContent = '';
  $('pexels-status').textContent = '';
  $('pexels-key').value = '';
  $('pexels-form').hidden = true;
  show([]);
  $('finder').showModal();
  if (name) {
    $('finder-query').blur(); // keeps the phone's keyboard from covering the photos
    search();
  }
  return new Promise((resolve) => { done = resolve; });
}

function finish(found) {
  turn++;
  done?.(found);
  done = null;
  if ($('finder').open) $('finder').close();
}

function show(groups) {
  photos = groups.flatMap((g) => g.photos ?? []);
  let n = 0;
  $('finder-results').innerHTML = groups.map((g) => `<h3><a href="${g.site}" target="_blank" rel="noopener">${g.title}</a></h3>
    ${g.photos?.length ? `<div class="found-photos">${g.photos.map((p) => `<button type="button" data-n="${n++}"><img src="${esc(p.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${esc(p.title)}</span></button>`).join('')}</div>`
    : `<p class="hint">${esc(g.error ?? 'Nothing found. Try fewer or simpler words.')}</p>`}`).join('');
}

async function search() {
  const mine = ++turn;
  query = $('finder-query').value.trim();
  if (!query) return;
  show([]);
  $('finder-status').textContent = 'Searching…';
  try {
    const [ours, commons] = await Promise.all([api('/api/photo-search', { method: 'POST', json: { query } }), searchCommons(query)]);
    const found = { ...ours, commons };
    if (turn !== mine) return;
    $('finder-status').textContent = '';
    show(SOURCES.filter(([id]) => found[id]).map(([id, title, site]) => ({ title, site, ...found[id] })));
    // Pexels stopped giving out keys in 2026, so the form shows only at /?pexels, for whoever has one.
    $('pexels-form').hidden = !found.mayAddKey || !new URLSearchParams(location.search).has('pexels');
  } catch (err) {
    if (turn === mine) $('finder-status').textContent = err.message;
  }
}

const failed = () => { throw new Error("Couldn't get that photo. Try another one."); };
const getFile = ({ file, direct }) => (direct
  ? fetch(file).then((res) => (res.ok ? res.blob() : failed()), failed)
  : api('/api/photo-search/file', { method: 'POST', json: { url: file }, blob: true }));

function pick(photo) {
  const blob = getFile(photo).then(downscale);
  blob.catch(() => {}); // whoever asked hears of it when they wait for it
  finish({ thumb: photo.thumb, blob, credit: photo.credit, page: photo.page, query });
}

$('finder-form').addEventListener('submit', (e) => {
  e.preventDefault();
  $('finder-query').blur(); // puts the phone's keyboard away, so the photos show
  search();
});
$('finder-results').addEventListener('click', (e) => {
  const n = e.target.closest('[data-n]')?.dataset.n;
  if (n) pick(photos[n]);
});
$('pexels-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('pexels-status').textContent = 'Checking the key…';
  try {
    await api('/api/photo-search/pexels-key', { method: 'PUT', json: { key: $('pexels-key').value } });
    $('pexels-key').value = '';
    $('pexels-form').hidden = true;
    if ($('finder').open) search();
  } catch (err) { $('pexels-status').textContent = err.message; }
});
$('finder-close').addEventListener('click', () => finish(null));
$('finder').addEventListener('close', () => finish(null));
