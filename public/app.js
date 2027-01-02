// Honeydew front end: one page, no build step.
import './dialogs.js';
import { animate, swipeTabs } from './motion.js';
import { BADGES, BADGE_GROUPS, BADGE_WORDS } from './badges.js';
import { startBatch } from './batch.js';
import { findPhoto } from './finder.js';
import { drawGame, loadGame, openRewards, playing, scores, startGame, takeGame, worthChips, worthPart } from './game.js';
import { ACTIONS, gestures, swipeRows, swipesRow } from './gestures.js';
import { activityPage, loadActivity, unread } from './activity.js';
import { calendarPage, calendarTap as calendarPageTap, foundCount, lookInCalendar } from './calendar.js';
import { AREAS, KINDS, healthPage, healthTasks, localDay } from './health.js';
import { calendarTap, dashboard } from './home.js';
import { openInvite } from './join.js';
import { canNudge, inSettings, nudge, openSpace, startPeople } from './people.js';
import { placeIco } from './places.js';
import { APP_FILE, appState, stayFresh } from './updates.js';
import { api, downscale, esc, ico, showSpace, toast } from './util.js';

const $ = (id) => document.getElementById(id);
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone; // tasks come back at midnight here
const NAMING_EDGE = 768; // long edge of the copy sent for a name suggestion; the saved photo is larger

let items = [];
let tasks = [];
let cars = []; // [{ id, name }]: each has its own appointments on the Health page
let carForm = null; // on the Health page: 'new' while a car is being added, or the id of the one being renamed
let places = [];
let looks = {}; // { place: { icon, color } }: how each place is drawn
let lists = []; // { id, name, places, tags }
let filter = ''; // a place, on the To get and Tasks views
let group = ''; // a tag, on the Items and Lists views
let selected = null; // a Set of item ids while selecting several

const view = () => ({ '#list': 'list', '#tasks': 'tasks', '#home': 'home', '#health': 'health', '#calendar': 'calendar', '#activity': 'activity' })[location.hash] ?? (inSettings() ? 'settings' : 'all');
const find = (id) => items.find((i) => i.id === Number(id));
const findTask = (id) => tasks.find((t) => t.id === Number(id));
const keepTask = (task) => { tasks = tasks.map((t) => (t.id === task.id ? task : t)); };
const keep = (item) => { items = items.map((i) => (i.id === item.id ? item : i)); };

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
// x is an item or a list, from here to inGroup.
const isIn = (x, name) => x.tags.some((c) => same(c, name));
const allTags = (from = [...items, ...lists]) => [...new Map(from.flatMap((i) => i.tags).map((c) => [c.toLowerCase(), c])).values()].sort((a, b) => a.localeCompare(b));
const listOf = (i) => lists.find((l) => l.id === i.list_id) ?? lists[0];
// Once got, an item stays on its list, so it can be needed again with one tap.
const onList = (i) => !!i.needed_at || lists.some((l) => l.id === i.list_id);
const isGot = (i) => !i.needed_at && onList(i);
const canMove = (some) => some.length > 0 && some.every((i) => i.needed_at);
const count = (n) => `${n} item${n === 1 ? '' : 's'}`;

// ---------- drawing ----------

// Photos on their way to the server: item id -> a picture to show meanwhile, the small one from the search or the
// one on this phone. The item can be used, and the page left, while its photo is fetched and saved.
const arriving = new Map();
const photo = (i) => (arriving.has(i.id)
  ? `<img class="photo arriving" src="${esc(arriving.get(i.id))}" alt="" referrerpolicy="no-referrer">`
  : i.photo
  ? `<img class="photo" src="/photos/${esc(i.photo)}" alt="" loading="lazy">`
  : `<span class="photo" aria-hidden="true">${esc([...i.name][0].toUpperCase())}</span>`);

const chip = (label, on, data, icon) => `<button type="button" class="chip" aria-pressed="${on}" ${data}>${icon ? (icon.startsWith('<') ? icon : ico(icon)) : ''}${esc(label)}</button>`;
const placeMark = (p) => placeIco(looks, p);

// Every way to answer "where", for one tap: each place, all of them, and none.
function placeChips(on) {
  const all = places.length > 1 && on.length === places.length;
  return [
    ...places.map((p) => chip(p, !all && on.includes(p), `data-places="${esc(p)}"`, placeMark(p))),
    ...(places.length > 1 ? [chip(places.length === 2 ? 'Both' : 'All', all, 'data-places="*"')] : []),
    chip('Any place', !on.length, 'data-places=""'),
  ].join('');
}
// The places of the chip that was tapped, or undefined.
const tappedPlaces = (e) => {
  const picked = e.target.closest('[data-places]')?.dataset.places;
  return picked === undefined ? undefined : picked === '*' ? places : picked ? [picked] : [];
};

const part = (icon, text) => `<span class="part">${icon ? ico(icon) : ''}${esc(text)}</span>`;
const whereParts = (x) => (x.places.length ? x.places.map((p) => `<span class="part">${placeMark(p)}${esc(p)}</span>`).join('') : places.length ? part('', 'Any place') : '');
const tagParts = (x) => (x.tags.length ? part('tag', x.tags.join(', ')) : '');



const tick = () => (selected ? '<span class="tick" aria-hidden="true">✓</span>' : '');
// While selecting, the main button of a card or row picks it, and the others do nothing.
// Otherwise a card opens the item, and a row opens what can be done with it on its list.
const main = (i, inList = false) => (selected ? `data-act="select" aria-pressed="${selected.has(i.id)}" aria-label="Select ${esc(i.name)}"` : inList ? `data-act="menu" aria-label="${esc(i.name)}: got it, move, edit and more"` : `data-act="edit" aria-label="Edit ${esc(i.name)}"`);
const picked = (i) => (selected?.has(i.id) ? ' picked' : '');
const off = () => (selected ? 'inert' : '');

function card(i) {
  return `<article class="card${i.needed_at ? ' needed' : ''}${picked(i)}" data-id="${i.id}">
    <button type="button" class="open" ${main(i)}>${photo(i)}${tick()}<span class="name">${esc(i.name)}</span>${i.tags.length ? `<span class="in">${tagParts(i)}</span>` : ''}</button>
    <div class="actions" ${off()}>
      ${i.needed_at
        ? `<button type="button" class="btn on" data-act="toggle" aria-label="${esc(i.name)} is on the list. Take it off">On the list ✓</button>
          <button type="button" class="at" data-act="more" aria-label="Change the list or place of ${esc(i.name)}">${lists.length > 1 || !places.length ? part('list', listOf(i).name) : ''}${whereParts(i)}</button>`
        : `<button type="button" class="btn primary" data-act="toggle" aria-label="Get more ${esc(i.name)}">Get more</button>`}
    </div>
  </article>`;
}

// A row has no buttons of its own: a tap or a hold opens its menu, and a swipe does what Settings > Gestures chose.
function row(i) {
  return `<li class="${isGot(i) ? 'got' : ''}${picked(i)}" data-id="${i.id}">
    <button type="button" class="open" ${main(i, true)}>${photo(i)}${tick()}<span class="text"><span class="name">${esc(i.name)}</span><span class="where">${whereParts(i)}${tagParts(i)}</span></span></button>
  </li>`;
}

// Whole weeks are said in weeks; 7 days and 1 week are the same thing.
// A task repeats in days (repeat_days) or in calendar months (repeat_months), never both.
const repeats = (t) => !!(t.repeat_days || t.repeat_months);
const repeatParts = (days, months) => (months ? [months, 'months'] : days % 7 ? [days, 'days'] : [days / 7, 'weeks']);
const repeatText = (t) => { const [n, unit] = repeatParts(t.repeat_days, t.repeat_months); return n === 1 ? `Every ${unit.slice(0, -1)}` : `Every ${n} ${unit}`; };

// Whole days from today: 0 is today, -1 yesterday.
const daysAway = (time) => Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
function dayText(time) {
  const days = daysAway(time);
  if (Math.abs(days) <= 1) return ['yesterday', 'today', 'tomorrow'][days + 1];
  return new Date(time).toLocaleDateString(undefined, Math.abs(days) < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
}

function taskRow(t) {
  const last = t.last_done_at && `${repeats(t) && !t.done_at ? 'Last done' : 'Done'} ${dayText(t.last_done_at)} by ${t.last_done_by}`;
  const back = t.done_at && t.due_at ? `Back ${dayText(t.due_at)}` : '';
  return `<li data-id="${t.id}">
    <button type="button" class="check" role="checkbox" aria-checked="${!!t.done_at}" data-act="done" aria-label="${esc(t.name)} is done"><span aria-hidden="true">✓</span></button>
    <button type="button" class="open task" data-act="edit-task" aria-label="Edit ${esc(t.name)}">${badgeOf(t)}<span><span class="name">${esc(t.name)}</span>
      <span class="where">${whereParts(t)}${repeats(t) ? part('repeat', repeatText(t)) : ''}${t.done_at ? '' : worthPart(t)}</span>
      ${back || last ? `<span class="where">${esc([back, last].filter(Boolean).join('. '))}</span>` : ''}</span></button>
  </li>`;
}

const inGroup = (x) => !group || isIn(x, group);
const term = () => $('search').value.trim().toLowerCase();
const matches = (x) => [x.name, ...x.tags].some((n) => n.toLowerCase().includes(term()));
// Something without a place counts for every place.
const here = (x) => !filter || !x.places.length || x.places.includes(filter);

// What is needed comes first, oldest first, then what was got, by name. A list with the tag or the words
// searched for shows all of its items, and the others show the items that have them.
function listsView() {
  const whole = lists.filter((l) => inGroup(l) && matches(l));
  const all = items.filter((i) => onList(i) && here(i) && (whole.includes(listOf(i)) || (inGroup(i) && matches(i))));
  const shown = [...all.filter((i) => i.needed_at).sort((a, b) => a.needed_at.localeCompare(b.needed_at)), ...all.filter(isGot)];
  const filtered = filter || group || term();
  const found = (l) => (group || term()) && whole.includes(l); // shown even when it is empty
  if (filtered && !shown.length && !lists.some(found)) {
    return `<p class="empty">${ico('list')}${term() ? 'No lists or items on them match.' : `Nothing to get for ${esc([group, filter].filter(Boolean).join(' at '))}.`}</p>`;
  }
  return lists.map((l) => {
    const mine = shown.filter((i) => listOf(i) === l);
    if (filtered && !mine.length && !found(l)) return '';
    return `<div class="list-head"><h2>${esc(l.name)} ${l.places.length ? whereParts(l) : ''}${tagParts(l)}</h2>
      <button type="button" data-list="${l.id}" aria-label="Edit the list ${esc(l.name)}">Edit</button></div>
      ${mine.length ? `<ul class="rows">${mine.map(row).join('')}</ul>` : '<p class="none">Nothing here. Tap “Get more” on an item to add it.</p>'}`;
  }).join('');
}

function taskList(todo) {
  const shown = todo.filter(here);
  const over = tasks.filter((t) => t.done_at && here(t));
  const later = over.filter((t) => t.due_at).sort((a, b) => a.due_at.localeCompare(b.due_at));
  const done = over.filter((t) => !t.due_at).sort((a, b) => b.done_at.localeCompare(a.done_at));
  const none = tasks.length ? `Nothing to do${filter ? ` at ${esc(filter)}` : ''}.` : 'No tasks yet. Tap “Add task” to write down the first one.';
  return (shown.length ? `<ul class="rows">${shown.map(taskRow).join('')}</ul>` : `<p class="empty">${ico('tasks')}${none}</p>`)
    + (later.length ? `<h2 class="later">Coming back</h2><ul class="rows waiting">${later.map(taskRow).join('')}</ul>` : '')
    + (done.length ? `<details ${$('done')?.open ? 'open' : ''} id="done"><summary>Done (${done.length})</summary><ul class="rows finished">${done.map(taskRow).join('')}</ul></details>` : '');
}

function allItems() {
  const shown = items.filter((i) => inGroup(i) && matches(i));
  const found = term() && !selected ? lists.filter(matches) : [];
  const links = found.length ? `<div class="chips found"><span>Lists:</span>${found.map((l) => `<a class="chip" href="#list">${ico('list')}${esc(l.name)}</a>`).join('')}</div>` : '';
  if (shown.length) return `${links}<div class="grid">${shown.map(card).join('')}</div>`;
  return `${links}<p class="empty">${ico('items')}${items.length ? 'No items with that name or tag.' : 'No items yet. Tap “Add item” to take a picture of the first one.'}</p>`;
}

const draw = () => animate($('items'), view(), redraw, [$('health')]);

function redraw() {
  const now = view();
  const needed = items.filter((i) => i.needed_at);
  const todo = tasks.filter((t) => !t.done_at);
  for (const a of document.querySelectorAll('[data-view]')) {
    if (a.dataset.view === now) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const [id, n] of [['food-count', needed.length], ['task-count', todo.length], ['health-count', healthTasks(todo).length]]) {
    $(id).hidden = !n;
    $(id).textContent = n;
  }
  if (now === 'home' || now === 'health' || now === 'calendar') lookInCalendar(draw);
  // The dashboard, behind the melon, takes the place of the lists.
  document.body.classList.toggle('in-home', now === 'home');
  $('home').hidden = now !== 'home';
  $('home-open').toggleAttribute('aria-current', now === 'home');
  if (now === 'home') $('home').innerHTML = `<h2>${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</h2>${dashboard({ items, lists, tasks, places, looks, listOf, scores: scores(), health: healthTasks(tasks), found: foundCount() })}`;
  // The Health page: refills and appointments.
  document.body.classList.toggle('in-health', now === 'health');
  $('health').hidden = now !== 'health';
  if (now === 'health' && !$('health').contains(document.activeElement?.matches?.('input') ? document.activeElement : null)) $('health').innerHTML = healthPage(tasks, foundCount(), cars, carForm);
  // The Calendar page, opened from Health, and the log behind the bell.
  document.body.classList.toggle('in-page', now === 'calendar' || now === 'activity');
  $('calendar').hidden = now !== 'calendar';
  if (now === 'calendar') $('calendar').innerHTML = calendarPage(cars);
  $('activity').hidden = now !== 'activity';
  $('bell').toggleAttribute('aria-current', now === 'activity');
  if (now === 'activity') $('activity').innerHTML = activityPage();
  $('bell-dot').hidden = !unread();
  $('add-photo').toggleAttribute('hidden', now === 'tasks');
  $('add-plus').toggleAttribute('hidden', now !== 'tasks');
  $('add').ariaLabel = $('add').title = now === 'tasks' ? 'Add task' : 'Add item';
  drawGame(now === 'tasks');
  $('find').hidden = now === 'tasks' || !items.length;
  document.body.classList.toggle('no-places', !places.length);
  if (!places.includes(filter)) filter = '';
  $('filters').hidden = !places.length || now === 'all' || !(now === 'list' ? items.filter(onList) : tasks).length;
  $('filters').innerHTML = [['Everything', ''], ...places.map((p) => [p, p])]
    .map(([label, p]) => chip(label, filter === p, `data-filter="${esc(p)}"`, p && placeMark(p))).join('');
  const groups = allTags(now === 'all' ? items : undefined);
  group = groups.find((c) => same(c, group)) ?? ''; // nothing here may have it any more
  $('new-list').hidden = now !== 'list' || !!selected || !lists.length;
  $('tags').hidden = now === 'tasks' || !groups.length;
  $('tags').innerHTML = [['All', ''], ...groups.map((c) => [c, c])].map(([label, c]) => chip(label, group === c, `data-group="${esc(c)}"`, c && 'tag')).join('')
    + (group ? '<button type="button" class="chip quiet" data-edit-group>Edit</button>' : '');

  if (selected) for (const id of selected) if (!find(id)) selected.delete(id);
  document.body.classList.toggle('selecting', !!selected);
  $('add').hidden = !!selected;
  $('add-many').hidden = !!selected || now === 'tasks' || !lists.length;
  $('select').textContent = selected ? 'Cancel' : 'Select';
  $('bar').hidden = !selected;
  if (selected) {
    const chosen = [...selected].map(find);
    $('bar-count').textContent = chosen.length ? `${count(chosen.length)} selected` : 'Tap items to select them';
    for (const id of ['bar-more', 'bar-tag', 'bar-delete']) $(id).disabled = !chosen.length;
    const off = chosen.length && chosen.every(isGot);
    $('bar-more').textContent = canMove(chosen) ? 'Move' : 'Get more';
    $('bar-got').textContent = off ? 'Take off list' : 'Got it';
    $('bar-got').disabled = !off && !chosen.some((i) => i.needed_at);
  }

  const focused = document.activeElement?.closest?.('#items [data-act]');
  const focus = focused && [focused.closest('[data-id]').dataset.id, focused.dataset.act, focused.dataset.place];

  $('items').innerHTML = now === 'list' ? listsView() : now === 'tasks' ? taskList(todo) : allItems();

  // The buttons were just replaced, so put the keyboard focus back where it was.
  if (focus) {
    const [id, act, place] = focus;
    document.querySelector(`#items [data-id="${id}"] [data-act="${act}"]${place ? `[data-place="${CSS.escape(place)}"]` : ''}`)?.focus();
  }
}

// ---------- saving ----------

// Taps show at once and save one at a time, in order, so the last tap wins.
let saving = Promise.resolve();
let waiting = 0;

// quiet: an undo, so the others aren't told again.
function setNeed(id, needed, where = [], list = null, quiet = false) {
  const item = find(id);
  if (!item) return;
  keep({ ...item, needed_at: needed ? item.needed_at || new Date().toISOString() : null, places: where, list_id: list });
  draw();
  save(`/api/items/${id}/need`, { needed, places: where, list_id: list, quiet });
}

// Changes several items at once. change gets an item and returns what is different: { needed, list_id, places, tags }.
// Returns a function that puts everything back.
function setMany(list, change) {
  const state = (i) => ({ id: i.id, needed: !!i.needed_at, list_id: onList(i) ? listOf(i).id : null, places: i.places, tags: i.tags });
  const put = (states, quiet) => {
    for (const { id, needed, ...rest } of states) {
      const item = find(id);
      if (item) keep({ ...item, ...rest, needed_at: needed ? item.needed_at || new Date().toISOString() : null });
    }
    draw();
    save('/api/items/bulk', { items: states, quiet }, 'POST');
  };
  const before = list.map(state);
  put(list.map((i) => ({ ...state(i), ...change(i) })), false);
  return () => put(before, true);
}

// undo: it wasn't done after all. Without it, a repeating task is needed again early and stays counted as done before.
function setDone(id, done, undo = false) {
  const task = findTask(id);
  if (!task) return;
  const now = new Date().toISOString();
  // The server answers with the exact times and who did it; until then these are close enough.
  keepTask({ ...task, done_at: done ? now : null, last_done_at: null, due_at: done && repeats(task) ? new Date(Date.now() + (task.repeat_days || task.repeat_months * 30) * 864e5).toISOString() : null });
  draw();
  save(`/api/tasks/${id}`, { done, undo, zone: ZONE });
  saving.then(load);
}

function save(path, json, method = 'PUT') {
  waiting++;
  saving = saving
    .then(() => api(path, { method, json }))
    .then(() => { waiting--; }, async (err) => {
      waiting--;
      toast(`Not saved: ${err.message}`);
      await load();
    });
}

// After another space was opened, or this one's places changed.
async function reload() {
  stopSelecting();
  [filter, group] = ['', ''];
  await saving;
  await load();
}

async function load() {
  try {
    const [food, todo, game] = await Promise.all([api('/api/items'), api('/api/tasks'), loadGame()]);
    await loadActivity(food.space);
    if (waiting) return; // a tap is newer than these answers
    ({ items, lists, places, looks = {} } = food);
    showSpace(food.space);
    ({ tasks, cars = [] } = todo);
    takeGame(game);
    draw();
  } catch (err) {
    if (lists.length) toast(err.message);
    else {
      $('items').innerHTML = `<p class="empty">${esc(err.message)}</p>${err.status === 403 ? '<p class="empty"><a href="/cdn-cgi/access/logout">Sign in with another address</a></p>' : ''}`;
      $('add').hidden = $('find').hidden = $('people-open').hidden = err.status === 403;
    }
  }
}

$('items').addEventListener('click', (e) => {
  if (held) { held = false; return; } // the finger lifting after a hold
  if (selected) {
    const at = e.target.closest('[data-id]');
    if (at && view() !== 'tasks') pick(Number(at.dataset.id));
    return;
  }
  const list = e.target.closest('[data-list]');
  if (list) { openList(lists.find((l) => l.id === Number(list.dataset.list))); return; }
  const button = e.target.closest('[data-act]');
  if (!button) return;
  doAct(button.dataset.act, button.closest('[data-id]').dataset.id);
});

// What a button on a card or row does, and what a swipe or a hold can do (gestures.js).
function doAct(act, id) {
  // After what was just tapped is saved, so the other person finds it there.
  if (act === 'nudge') return saving.then(() => nudge(view() === 'tasks' ? { task: Number(id) } : { item: Number(id) })).then(load); // a nudge brings a task back early
  if (act === 'menu') return openMenu(id);
  if (act === 'edit-task') return openTask(findTask(id));
  if (act === 'done') {
    const { name, done_at: before, points, last_done_at: last } = findTask(id);
    const earns = playing() && !(last && daysAway(last) === 0); // once a day, as in src/worker.js
    setDone(id, !before);
    if (!before) toast(`Done: ${name}${earns ? `. +${points} points` : ''}`, () => setDone(id, false, true));
    return;
  }
  const item = find(id);
  if (act === 'edit') openEditor(item);
  if (act === 'more') openMore([item.id]);
  if (act === 'toggle') {
    if (item.needed_at) {
      setNeed(item.id, false);
      toast(`${item.name} is off the list`, () => setNeed(item.id, true, item.places, item.list_id, true));
    } else {
      if (isGot(item)) setNeed(item.id, true, item.places, item.list_id);
      else putOn([item], usualList());
      openMore([item.id]);
    }
  }
  if (act === 'again') {
    setNeed(item.id, true, item.places, item.list_id);
    toast(`Get more: ${item.name}`, () => setNeed(item.id, false, item.places, item.list_id));
  }
  if (act === 'got') {
    // While looking at one place, the other place may still need it.
    const left = filter ? item.places.filter((p) => p !== filter) : [];
    setNeed(item.id, left.length > 0, left.length ? left : item.places, listOf(item).id);
    toast(left.length ? `Got ${item.name}. ${left.join(', ')} still needs it` : `Got ${item.name}`, () => setNeed(item.id, true, item.places, item.list_id, true));
  }
}

// A place on the dashboard opens the lists for that place.
$('home').addEventListener('click', (e) => {
  const at = e.target.closest('[data-place]');
  if (at) filter = at.dataset.place;
  if (calendarTap(e)) draw();
});

$('health').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-car-form]');
  if (!form) return;
  e.preventDefault();
  const name = form.querySelector('input').value.trim();
  if (!name) return;
  const id = form.dataset.carForm;
  api(id === 'new' ? '/api/cars' : `/api/cars/${id}`, { method: id === 'new' ? 'POST' : 'PUT', json: { name } })
    .then(() => { carForm = null; document.activeElement?.blur(); return load(); }).catch((err) => toast(err.message));
});

$('calendar').addEventListener('click', (e) => { calendarPageTap(e, ZONE, draw, load).catch((err) => { toast(err.message); draw(); }); });

// On the Health page: add one, mark it done, or open it to change it.
$('health').addEventListener('click', (e) => {
  const add = e.target.closest('[data-add]')?.dataset.add;
  if (add) {
    const [area, kind, car] = add.split(':');
    openTask(null, { area, repeat: KINDS[kind].repeat, icon: KINDS[kind].icons[area], car: car ? Number(car) : null });
    return;
  }
  // Cars: "+ Car" and a car's name open a small form in place; Remove takes the car and its appointments away.
  const edit = e.target.closest('[data-car-edit]')?.dataset.carEdit;
  if (edit || e.target.closest('[data-car-form-close]')) {
    carForm = !edit ? null : edit === 'new' ? 'new' : Number(edit);
    document.activeElement?.blur();
    draw();
    $('health').querySelector('.car-form input')?.focus();
    return;
  }
  if (e.target.closest('[data-car-remove]')) {
    const car = cars.find((c) => c.id === carForm);
    const n = tasks.filter((t) => t.car_id === car.id).length;
    if (!confirm(`Remove ${car.name}${n ? ` and its ${n === 1 ? 'appointment' : `${n} appointments`}` : ''}?`)) return;
    api(`/api/cars/${car.id}`, { method: 'DELETE' }).then(() => { carForm = null; document.activeElement?.blur(); return load(); }).catch((err) => toast(err.message));
    return;
  }
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (!id) return;
  const button = e.target.closest('[data-act]');
  const act = button?.dataset.act;
  // The tick fills and pops first, then the row glides to where it waits for its next day.
  if (act === 'done' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (button.classList.contains('ticked')) return;
    button.classList.add('ticked');
    setTimeout(() => doAct(act, id), 260);
    return;
  }
  if (act) doAct(act, id);
});
$('filters').addEventListener('click', (e) => {
  const button = e.target.closest('[data-filter]');
  if (!button) return;
  filter = button.dataset.filter;
  draw();
  document.querySelector('#filters [aria-pressed=true]').focus();
});
$('tags').addEventListener('click', (e) => {
  if (e.target.closest('[data-edit-group]')) { editGroup(); return; }
  const button = e.target.closest('[data-group]');
  if (!button) return;
  const { scrollLeft } = $('tags');
  group = button.dataset.group;
  draw();
  $('tags').scrollLeft = scrollLeft;
  document.querySelector('#tags [aria-pressed=true]').focus({ preventScroll: true });
});
$('search').addEventListener('input', draw);

// ---------- selecting several ----------

const HOLD_MS = 450;
let held = false; // a hold just selected something, and the finger is still down
let hold = null; // { timer, x, y }

function pick(id) {
  if (!selected) {
    selected = new Set();
    history.pushState({ selecting: true }, ''); // so Android's back button stops selecting
  }
  if (id && !selected.delete(id)) selected.add(id);
  draw();
}

function stopSelecting() {
  if (!selected) return;
  selected = null;
  draw();
  if (history.state?.selecting) history.back();
}
addEventListener('popstate', () => { if (selected && !history.state?.selecting) { selected = null; draw(); } });

const letGo = () => { clearTimeout(hold?.timer); hold = null; };
// What the rows are, for a swipe or a hold: items on the Lists page, tasks on the Tasks page.
const rowKind = () => (selected ? '' : { list: 'item', tasks: 'task' }[view()] ?? '');

// Does what Settings > Gestures chose for a swipe or a hold.
function gesture(action, id) {
  if (action === 'none') return;
  if (action === 'menu') return openMenu(id);
  if (action === 'select') return pick(id);
  if (action === 'nudge') return canNudge() ? doAct('nudge', id) : toast('Nobody else is here to nudge yet');
  if (view() === 'tasks') return findTask(id) && doAct(action === 'edit' ? 'edit-task' : 'done', id);
  const item = find(id);
  if (!item) return;
  if (action === 'got') return doAct(isGot(item) ? 'again' : 'got', id);
  if (action === 'off') return toast(`${item.name} is off the list`, setMany([item], () => ({ needed: false, list_id: null, places: [] })));
  doAct(action, id); // more, edit
}

// Everything that can be done with a row, as a list to pick from. What is picked is done like a gesture.
async function openMenu(id) {
  const kind = view() === 'tasks' ? 'task' : 'item';
  const it = kind === 'task' ? findTask(id) : find(id);
  if (!it) return;
  const words = { got: isGot(it) ? 'Get more' : 'Got it', done: it.done_at ? 'Not done' : 'Done', more: 'Move or change place', nudge: 'Nudge the others' };
  $('row-menu-title').textContent = it.name;
  $('row-menu-list').innerHTML = Object.entries(ACTIONS[kind])
    .filter(([action]) => !['menu', 'none'].includes(action) && (action !== 'nudge' || (canNudge() && !(it.done_at && !repeats(it)))))
    .map(([action, [icon, label]]) => `<button value="${action}" class="${action === 'off' ? 'danger' : ''}">${ico(icon)}${words[action] ?? label}</button>`).join('');
  // After a hold the finger is still down, and lifting it over the menu must not pick from it.
  if (held) {
    $('row-menu-list').inert = true;
    const wake = () => setTimeout(() => { $('row-menu-list').inert = false; }, 120);
    addEventListener('pointerup', wake, { once: true });
    addEventListener('pointercancel', wake, { once: true });
  } else $('row-menu-list').inert = false;
  const action = await ask('row-menu');
  if (action) gesture(action, id);
}

$('items').addEventListener('pointerdown', (e) => {
  held = false;
  letGo();
  const id = Number(e.target.closest('[data-id]')?.dataset.id);
  if (!id || !e.isPrimary || e.button || selected) return;
  // A card is selected by holding it. A row does what was chosen for a hold.
  const action = e.target.closest('.rows') ? gestures()[rowKind()]?.hold : view() === 'tasks' ? 'none' : 'select';
  if (!action || action === 'none') return;
  hold = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
    hold = null;
    held = true;
    navigator.vibrate?.(30);
    gesture(action, id);
  }, HOLD_MS) };
});
$('items').addEventListener('swiped', () => { held = true; setTimeout(() => { held = false; }, 50); });
swipeRows($('items'), rowKind, gesture);
addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) letGo(); });
addEventListener('pointerup', () => { letGo(); setTimeout(() => { held = false; }, 50); });
addEventListener('pointercancel', letGo);
$('items').addEventListener('contextmenu', (e) => { if (hold || held || selected) e.preventDefault(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) stopSelecting(); });

const chosen = () => [...selected].map(find).filter(Boolean);

// Opens a dialog whose buttons close it; resolves to the value of the one that did, or ''.
function ask(id) {
  const dialog = $(id);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => { dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }); });
}

$('select').addEventListener('click', () => (selected ? stopSelecting() : pick()));
$('bar-close').addEventListener('click', stopSelecting);

// What can be done with several items, selected here or found in photos.
async function getMore(list) {
  const move = canMove(list);
  const undo = move ? null : putOn(list, usualList());
  const answer = await openMore(list.map((i) => i.id));
  if (!move && !answer) toast(`${count(list.length)} on the list`, undo);
}

// Marks what is needed as got. When nothing is, takes them off their list.
function gotThem(some) {
  const needed = some.filter((i) => i.needed_at);
  const list = needed.length ? needed : some;
  const undo = setMany(list, () => (needed.length ? { needed: false } : { list_id: null, places: [] }));
  toast(needed.length ? `Got ${count(list.length)}` : `${count(list.length)} off the list`, undo);
}

// Answers false if they changed their mind.
async function tagThem(list) {
  $('tagger-title').textContent = `Tags: ${count(list.length)}`;
  const read = pickTags($('tagger-tags'), list);
  if (await ask('tagger') !== 'ok') return false;
  const states = read();
  const undo = setMany(list, (i) => ({ tags: applyTags(i.tags, states) }));
  toast(`Saved ${count(list.length)}`, undo);
  return true;
}

$('bar-more').addEventListener('click', () => { const list = chosen(); stopSelecting(); getMore(list); });
$('bar-got').addEventListener('click', () => { const list = chosen(); stopSelecting(); gotThem(list); });
$('bar-tag').addEventListener('click', async () => { if (await tagThem(chosen())) stopSelecting(); });

$('bar-delete').addEventListener('click', async () => {
  const list = chosen();
  if (!confirm(`Delete ${list.length === 1 ? list[0].name : count(list.length)}, with photos? This can't be undone.`)) return;
  try {
    await saving;
    await api('/api/items/delete', { method: 'POST', json: { ids: list.map((i) => i.id) } });
    stopSelecting();
    toast(`Deleted ${count(list.length)}`);
  } catch (err) { toast(err.message); }
  await load();
});

// ---------- lists ----------

// "Get more" uses the list picked last on this device.
const usualList = () => lists.find((l) => l.id === Number(localStorage.list)) ?? lists[0];

// A list's own place wins; otherwise each item keeps its place. Moving one that was got leaves it got.
function putOn(chosenItems, list, needed = true) {
  localStorage.list = list.id;
  return setMany(chosenItems, (i) => ({ needed: needed || !!i.needed_at, list_id: list.id, places: list.places.length ? list.places : i.places }));
}

// Moves items that are on a list already, sets their place or takes them off. Each tap saves, and picking a
// place closes it. Resolves to 'off' or 'edit' when that button closed it.
async function openMore(ids) {
  const now = () => ids.map(find).filter(Boolean);
  const show = () => {
    const [first, ...rest] = now();
    if (!first) return;
    $('more-title').textContent = rest.length ? count(rest.length + 1) : first.name;
    $('more-lists').innerHTML = lists.map((l) => chip(l.name, now().every((i) => listOf(i) === l), `data-list="${l.id}"`)).join('')
      + '<button type="button" class="chip quiet" data-new-list>New list</button>';
    const agree = rest.every((i) => i.places.join() === first.places.join());
    $('more-places').innerHTML = agree ? placeChips(first.places) : placeChips([]).replace('aria-pressed="true"', 'aria-pressed="false"');
  };
  $('more-lists').onclick = async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const list = 'newList' in button.dataset ? await openList() : lists.find((l) => l.id === Number(button.dataset.list));
    if (!list) return;
    putOn(now(), list, false);
    show();
    $('more-lists').querySelector(`[data-list="${list.id}"]`)?.focus();
  };
  $('more-places').onclick = (e) => {
    const where = tappedPlaces(e);
    if (!where) return;
    setMany(now(), () => ({ places: where }));
    $('more').close();
  };
  $('more-edit').hidden = ids.length > 1;
  show();
  const answer = await ask('more');
  const left = now();
  if (answer === 'off' && left.length) {
    const undo = setMany(left, () => ({ needed: false, list_id: null, places: [] }));
    toast(`${left.length > 1 ? count(left.length) : left[0].name} off the list`, undo);
  }
  if (answer === 'edit' && left.length) openEditor(left[0]);
  return answer;
}
$('more').addEventListener('click', (e) => { if (e.target === $('more')) $('more').close(); }); // a tap outside

// Adds a list, or changes one. Resolves to the saved list, or undefined.
function openList(list) {
  let where = list?.places ?? [];
  const readTags = pickTags($('list-tags'), [list ?? { tags: [] }]);
  let saved;
  const show = () => { $('list-places').innerHTML = placeChips(where); };
  $('list-title').textContent = list ? 'Edit list' : 'New list';
  $('list-name').value = list?.name ?? '';
  $('list-status').textContent = '';
  $('list-save').disabled = false;
  $('list-delete').hidden = !list || lists.length < 2;
  $('list-places').onclick = (e) => {
    const next = tappedPlaces(e);
    if (!next) return;
    where = next;
    show();
    $('list-places').querySelector('[aria-pressed=true]').focus();
  };
  const run = async (request) => {
    $('list-save').disabled = true;
    try {
      await saving;
      saved = (await request()).list;
      await load();
      $('list-editor').close();
    } catch (err) { $('list-status').textContent = err.message; }
    $('list-save').disabled = false;
  };
  $('list-form').onsubmit = (e) => {
    e.preventDefault();
    const json = { name: $('list-name').value.trim(), places: where, tags: on(readTags()) };
    if (json.name) run(() => api(list ? `/api/lists/${list.id}` : '/api/lists', { method: list ? 'PUT' : 'POST', json }));
  };
  $('list-delete').onclick = () => {
    const next = lists.find((l) => l !== list);
    if (confirm(`Delete the list ${list.name}? What you still need moves to ${next.name}.`)) run(() => api(`/api/lists/${list.id}`, { method: 'DELETE' }));
  };
  show();
  return ask('list-editor').then(() => saved && lists.find((l) => l.id === saved.id));
}
$('list-cancel').addEventListener('click', () => $('list-editor').close());
$('new-list').addEventListener('click', () => openList());

// ---------- tags ----------

// Chips to tag the items or lists in `list`, and a field to name a new tag. Returns a function that reads
// the result: a Map of name to true (all have it), false (none) or 'mixed' (leave each as it is).
function pickTags(el, list) {
  const states = new Map(allTags().map((c) => {
    const n = list.filter((i) => isIn(i, c)).length;
    return [c, n === 0 ? false : n === list.length || 'mixed'];
  }));
  el.innerHTML = '<div class="chips"></div><div class="new"><input maxlength="40" placeholder="New tag, e.g. Pets" aria-label="New tag" autocomplete="off" enterkeyhint="done"><button type="button" class="btn">Add</button></div>';
  const [chips, input] = [el.querySelector('.chips'), el.querySelector('input')];
  const show = () => { chips.innerHTML = [...states].map(([c, on]) => chip(c, on, `data-name="${esc(c)}"`)).join(''); };
  const add = () => {
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (name) states.set([...states.keys()].find((c) => same(c, name)) ?? name, true);
    input.value = '';
    show();
  };
  chips.onclick = (e) => {
    const name = e.target.closest('[data-name]')?.dataset.name;
    if (name === undefined) return;
    states.set(name, states.get(name) !== true);
    show();
    chips.querySelector(`[data-name="${CSS.escape(name)}"]`).focus();
  };
  el.querySelector('button.btn').onclick = () => { add(); input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); add(); } };
  show();
  return () => { add(); return states; }; // a name typed but not added counts too
}

const on = (states) => [...states].filter(([, yes]) => yes === true).map(([c]) => c);
const applyTags = (now, states) => [
  ...now.filter((c) => states.get([...states.keys()].find((k) => same(k, c))) !== false),
  ...[...states].filter(([c, on]) => on === true && !now.some((n) => same(n, c))).map(([c]) => c),
];

async function editGroup() {
  const old = group;
  $('rename-name').value = old;
  const answer = await ask('rename');
  const name = $('rename-name').value.trim().replace(/\s+/g, ' ');
  if (!answer || (answer === 'ok' && (!name || name === old))) return;
  const change = (x) => {
    const rest = x.tags.filter((c) => !same(c, old));
    return { tags: answer === 'ok' ? [...rest.filter((c) => !same(c, name)), name] : rest };
  };
  const tagLists = (changed) => {
    lists = lists.map((l) => changed.find((c) => c.id === l.id) ?? l);
    draw();
    for (const { id, tags } of changed) save(`/api/lists/${id}`, { tags });
  };
  const oldLists = lists.filter((l) => isIn(l, old));
  const tagged = items.filter((i) => isIn(i, old));
  const undoItems = tagged.length ? setMany(tagged, change) : () => {};
  if (answer === 'ok') group = name;
  tagLists(oldLists.map((l) => ({ ...l, ...change(l) })));
  toast(answer === 'ok' ? `Renamed to ${name}` : `Removed ${old}`, () => { undoItems(); tagLists(oldLists); });
}

// ---------- adding and editing items ----------

let editing = null; // { id, blob, thumb, credit, tags }: id is missing for a new item, blob is a new photo or a promise of one that
// was found, thumb is what to show until it is there, credit is { credit, page } if it was found

function openEditor(item) {
  editing = { id: item?.id, blob: null };
  // A new item starts in the tag being looked at.
  editing.tags = pickTags($('editor-tags'), [item ?? { tags: group ? [group] : [] }]);
  $('editor-title').textContent = item ? 'Edit item' : 'Add item';
  $('name').value = item?.name ?? '';
  $('delete').hidden = !item;
  $('save').disabled = false;
  $('editor-status').textContent = '';
  showPreview(item?.photo ? `/photos/${item.photo}` : '', item?.photo_credit && { credit: item.photo_credit, page: item.photo_credit_url });
  $('editor').showModal();
}

function showPreview(src, from) {
  $('credit').hidden = !from;
  $('credit').innerHTML = from ? `Photo: <a href="${esc(from.page)}" target="_blank" rel="noopener">${esc(from.credit)}</a>` : '';
  const img = $('preview');
  if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
  img.hidden = !src;
  if (src) img.src = src;
  else img.removeAttribute('src');
}

async function pickPhoto(e) {
  const [file] = e.target.files;
  e.target.value = ''; // so the same file can be picked again
  if (!file) return;
  const mine = editing;
  const blob = await downscale(file);
  if (editing !== mine) return; // closed meanwhile
  mine.blob = blob;
  mine.thumb = null;
  mine.credit = null;
  showPreview(URL.createObjectURL(blob));
  if ($('name').value.trim()) return;
  $('editor-status').textContent = 'Looking for a name…';
  const small = await downscale(blob, NAMING_EDGE);
  const { name } = await api('/api/suggest-name', { method: 'POST', body: small, headers: { 'Content-Type': small.type } }).catch(() => ({}));
  if (editing !== mine || mine.blob !== blob) return;
  $('editor-status').textContent = '';
  if (name && !$('name').value.trim()) $('name').value = name;
}
$('from-camera').addEventListener('change', pickPhoto);
$('from-library').addEventListener('change', pickPhoto);

$('find-photo').addEventListener('click', async () => {
  const mine = editing;
  const found = await findPhoto($('name').value.trim());
  if (!found || editing !== mine) return;
  mine.blob = found.blob;
  mine.thumb = found.thumb;
  mine.credit = found;
  showPreview(found.thumb, found);
  $('editor-status').textContent = '';
  if (!$('name').value.trim()) $('name').value = found.query;
  // The real one replaces the small one, if the form is still open when it comes.
  found.blob.then((blob) => { if (editing === mine && mine.blob === found.blob) showPreview(URL.createObjectURL(blob), found); }, () => {});
});

$('editor-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mine = editing;
  const name = $('name').value.trim();
  if (!name) { $('name').value = ''; $('name').reportValidity(); return; }
  const tags = on(mine.tags());
  $('save').disabled = true;
  $('editor-status').textContent = 'Saving…';
  try {
    const { item } = await api(mine.id ? `/api/items/${mine.id}` : '/api/items', { method: mine.id ? 'PUT' : 'POST', json: { name, tags } });
    mine.id = item.id; // so trying again after a failed photo doesn't add it twice
    if (mine.blob) sendPhoto(item.id, name, mine); // not waited for
    if (editing === mine) $('editor').close();
    toast(`Saved ${name}`);
  } catch (err) {
    if (editing === mine) $('editor-status').textContent = `Not saved: ${err.message}`;
    else toast(`Not saved: ${err.message}`);
  }
  if (editing === mine) $('save').disabled = false;
  await load();
});

// Fetches a found photo if it isn't here yet, and saves it, while the person goes on. The item shows a stand-in meanwhile.
async function sendPhoto(id, name, { blob: coming, thumb, credit }) {
  const mine = thumb ?? URL.createObjectURL(coming);
  arriving.set(id, mine);
  try {
    const blob = await coming;
    const from = credit ? `?${new URLSearchParams({ credit: credit.credit, credit_url: credit.page })}` : '';
    await api(`/api/items/${id}/photo${from}`, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } });
  } catch (err) {
    toast(`${name} is saved, but not its photo: ${err.message}`);
  }
  // A newer photo for the same item may be on its way by now.
  if (arriving.get(id) === mine) arriving.delete(id);
  if (mine.startsWith('blob:')) URL.revokeObjectURL(mine);
  await load();
}

$('delete').addEventListener('click', async () => {
  const { id } = editing;
  if (!confirm(`Delete ${find(id)?.name ?? 'this item'} and its photo?`)) return;
  try {
    await api(`/api/items/${id}`, { method: 'DELETE' });
    $('editor').close();
    toast('Deleted');
  } catch (err) { $('editor-status').textContent = err.message; }
  await load();
});

$('cancel').addEventListener('click', () => $('editor').close());
$('editor').addEventListener('close', () => { editing = null; });
$('add').addEventListener('click', () => (view() === 'tasks' ? openTask() : openEditor()));

// ---------- several photos ----------

startBatch({
  items: () => items,
  keep: (item) => { items = [...items.filter((i) => i.id !== item.id), item]; },
  tags: () => (group ? [group] : []), // as for one new item
  act(what, ids, added) {
    const list = ids.map(find).filter(Boolean);
    draw();
    if (what === 'more') getMore(list);
    if (what === 'got') gotThem(list);
    if (what === 'tag') tagThem(list);
    if (what === 'add') toast(`Added ${count(added)}`);
    saving.then(load); // puts the new ones in order
  },
});

// ---------- adding and editing tasks ----------

// What a screen reader says for each badge, in the order they are offered. The names are those in src/badges.js.
const badgeOf = (t) => (BADGES[t.icon] ? `<span class="badge" role="img" aria-label="${BADGES[t.icon]}">${ico(`badge-${t.icon}`)}</span>` : '');

let editingTask = null; // { id, places, repeat, points, icon }: id is missing for a new task

// preset: what a new task starts with, { area, repeat, icon }, from the Health page.
function openTask(task, preset = {}) {
  const day = task?.done_at && task.due_at ? localDay(task.due_at) : '';
  editingTask = { id: task?.id, places: task?.places ?? (filter ? [filter] : []), repeat: task ? task.repeat_days : preset.repeat ?? null, months: task?.repeat_months ?? null, points: task?.points ?? 10,
    icon: task ? task.icon : preset.icon ?? null, area: task ? task.area : preset.area ?? null, car: task ? task.car_id ?? null : preset.car ?? null, day };
  $('task-day').value = day;
  $('task-title').textContent = task ? 'Edit task' : 'Add task';
  $('task-name').value = task?.name ?? '';
  $('task-delete').hidden = !task;
  $('task-save').disabled = false;
  $('task-status').textContent = '';
  drawTaskPlaces();
  $('task-badge-find').value = '';
  drawBadges();
  $('task-badge').scrollTop = 0;
  drawRepeat();
  drawArea();
  drawWorth();
  $('task-editor').showModal();
}

const drawTaskPlaces = () => {
  $('task-places').innerHTML = places.map((p) => chip(p, editingTask.places.includes(p), `data-place="${esc(p)}"`, placeMark(p))).join('');
};

// Tapping the one that is on takes it off again.
// The badges by group, narrowed to those whose name or group has the words typed above them.
const drawBadges = () => {
  // Every word typed has to start a word of the badge: "cat" finds the cat, and not Medication.
  const typed = $('task-badge-find').value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (text) => { const words = text.toLowerCase().split(/[^a-z0-9]+/); return typed.every((t) => words.some((w) => w.startsWith(t))); };
  const button = ([name, label]) => `<button type="button" class="chip" aria-pressed="${name === editingTask.icon}" aria-label="${label}" title="${label}" data-badge="${name}">${ico(`badge-${name}`)}</button>`;
  const groups = Object.entries(BADGE_GROUPS)
    .map(([group, all]) => [group, Object.entries(all).filter(([name, label]) => found(`${group} ${label} ${name} ${BADGE_WORDS[name] ?? ''}`))])
    .filter(([, some]) => some.length);
  $('task-badge').innerHTML = groups.map(([group, some]) => `<h4>${group}</h4><div class="chips badges">${some.map(button).join('')}</div>`).join('')
    || '<p class="hint">No badge like that.</p>';
  $('task-badge-now').textContent = editingTask.icon ? `: ${BADGES[editingTask.icon]}` : ' (optional)';
};
$('task-badge-find').addEventListener('input', drawBadges);
$('task-badge').addEventListener('click', (e) => {
  const name = e.target.closest('[data-badge]')?.dataset.badge;
  if (!name) return;
  const { scrollTop } = $('task-badge');
  editingTask.icon = editingTask.icon === name ? null : name;
  drawBadges();
  $('task-badge').scrollTop = scrollTop;
  $('task-badge').querySelector(`[data-badge="${name}"]`).focus({ preventScroll: true });
});

// One line: "Every [2] [weeks]", or "Doesn't repeat". Any number of days (up to a year), weeks or months (up to 24).
const MOST = { days: 365, weeks: 52, months: 24 };
function drawRepeat() {
  const [n, unit] = editingTask.repeat || editingTask.months ? repeatParts(editingTask.repeat, editingTask.months) : ['', ''];
  $('task-repeat').classList.toggle('repeating', !!unit);
  $('task-repeat-n').value = n;
  $('task-repeat-n').max = MOST[unit] ?? 365;
  $('task-repeat-unit').value = unit;
}
function readRepeat() {
  const unit = $('task-repeat-unit').value;
  const n = Math.min(Math.max(Math.round(Number($('task-repeat-n').value)) || 1, 1), MOST[unit] ?? 1);
  editingTask.repeat = unit === 'days' ? n : unit === 'weeks' ? n * 7 : null;
  editingTask.months = unit === 'months' ? n : null;
}
$('task-repeat-unit').addEventListener('change', () => { readRepeat(); drawRepeat(); });
// While typing, the number is left alone; it is tidied when the field is left.
$('task-repeat-n').addEventListener('input', readRepeat);
$('task-repeat-n').addEventListener('change', () => { readRepeat(); drawRepeat(); });

const drawArea = () => {
  $('task-area').innerHTML = chip('Not on it', !editingTask.area, 'data-area=""') + Object.entries(AREAS).map(([area, label]) => chip(label, area === editingTask.area, `data-area="${area}"`)).join('');
  // A car's appointment says which car.
  $('task-car').hidden = editingTask.area !== 'car' || !cars.length;
  $('task-car').innerHTML = cars.map((c) => chip(c.name, c.id === editingTask.car, `data-car="${c.id}"`, 'badge-car')).join('');
};
$('task-car').addEventListener('click', (e) => {
  const car = e.target.closest('[data-car]')?.dataset.car;
  if (!car) return;
  editingTask.car = editingTask.car === Number(car) ? null : Number(car);
  drawArea();
});
$('task-area').addEventListener('click', (e) => {
  const area = e.target.closest('[data-area]')?.dataset.area;
  if (area === undefined) return;
  editingTask.area = area || null;
  drawArea();
  $('task-area').querySelector('[aria-pressed=true]').focus();
});

const drawWorth = () => { $('task-worth').innerHTML = worthChips(editingTask.points); };
$('task-worth').addEventListener('click', (e) => {
  const points = Number(e.target.closest('[data-worth]')?.dataset.worth);
  if (!points) return;
  editingTask.points = points;
  drawWorth();
  $('task-worth').querySelector('[aria-pressed=true]').focus();
});

$('task-places').addEventListener('click', (e) => {
  const place = e.target.closest('[data-place]')?.dataset.place;
  if (!place) return;
  editingTask.places = places.filter((p) => (p === place) !== editingTask.places.includes(p));
  drawTaskPlaces();
  $('task-places').querySelector(`[data-place="${CSS.escape(place)}"]`).focus();
});

$('task-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mine = editingTask;
  const name = $('task-name').value.trim();
  if (!name) { $('task-name').value = ''; $('task-name').reportValidity(); return; }
  // Only a day that was changed is sent. Taking the day away means it needs doing now.
  const day = $('task-day').value;
  const due = day === mine.day ? {} : { due: day || localDay(Date.now()) };
  $('task-save').disabled = true;
  try {
    await api(mine.id ? `/api/tasks/${mine.id}` : '/api/tasks', { method: mine.id ? 'PUT' : 'POST', json: { name, places: mine.places, repeat_days: mine.repeat, repeat_months: mine.months, points: mine.points, icon: mine.icon, area: mine.area, car: mine.area === 'car' ? mine.car : null, ...due, zone: ZONE } });
    if (editingTask === mine) $('task-editor').close();
    toast(`Saved ${name}`);
  } catch (err) {
    if (editingTask === mine) $('task-status').textContent = `Not saved: ${err.message}`;
    else toast(`Not saved: ${err.message}`);
  }
  if (editingTask === mine) $('task-save').disabled = false;
  await load();
});

$('task-delete').addEventListener('click', async () => {
  const { id } = editingTask;
  if (!confirm(`Delete ${findTask(id)?.name ?? 'this task'}?`)) return;
  try {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    $('task-editor').close();
    toast('Deleted');
  } catch (err) { $('task-status').textContent = err.message; }
  await load();
});

$('task-cancel').addEventListener('click', () => $('task-editor').close());
$('task-editor').addEventListener('close', () => { editingTask = null; });

// ---------- start ----------

// Android browsers only. The Android app shows this page too, in a WebView ("; wv)").
$('get-app').hidden = !/Android/.test(navigator.userAgent) || /; wv\)/.test(navigator.userAgent);

const showOnline = () => { $('offline').hidden = navigator.onLine; };
addEventListener('online', () => { showOnline(); load(); });
addEventListener('offline', showOnline);
swipeTabs(document.querySelector('main'), (e) => !selected && !(e && swipesRow(e.target, rowKind())));
addEventListener('hashchange', () => { selected = null; draw(); scrollTo(0, 0); });
// Someone else may have changed the list while the app was in the background.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

showOnline();
openInvite().then(openSpace).then(() => {
  // A notification about a reward opens the Rewards screen, over the tasks.
  const rewards = location.hash === '#rewards';
  if (rewards) history.replaceState(null, '', '#tasks');
  startGame(draw);
  load().then(() => { if (rewards && playing()) openRewards(); });
  startPeople(draw, reload);
});
navigator.serviceWorker?.register('/sw.js').catch(() => {});

// An Android app from before it could update itself: say so on every screen.
if (appState(navigator.userAgent)?.old) {
  $('old-app').querySelector('a').href = APP_FILE;
  $('old-app').hidden = false;
}
addEventListener('load', () => stayFresh(() => selected || arriving.size || document.querySelector('dialog[open]')
  || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)));

// newer
