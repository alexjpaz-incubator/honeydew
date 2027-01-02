// Game mode: scores, and rewards that people set for each other. Off until someone turns it on.
import { api, esc, ico, toast } from './util.js';

const $ = (id) => document.getElementById(id);
const WORTH = [[5, 'Quick'], [10, 'Normal'], [20, 'Big']]; // as in src/game.js

let game = { on: false, me: 0, scores: [], rewards: [] };
let recipient = 0; // who the reward being written is for
let redraw = () => {};

export const playing = () => game.on;
export const scores = () => (game.on ? game.scores : []);
const points = (n) => `${n} point${n === 1 ? '' : 's'}`;
const nameOf = (id) => game.scores.find((p) => p.id === id)?.name ?? '';
const mine = () => game.scores.find((p) => p.id === game.me)?.points ?? 0;
const others = () => game.scores.filter((p) => p.id !== game.me);

// ---------- on the Tasks tab ----------

export const worthPart = (task) => (game.on ? `<span class="part">${ico('trophy')}${points(task.points)}</span>` : '');

// Chips for what a task is worth. now: its points.
export const worthChips = (now) => WORTH.map(([n, label]) => `<button type="button" class="chip" aria-pressed="${n === now}" data-worth="${n}">${label} (${n})</button>`).join('');

export function drawGame(onTasks) {
  $('game-open').hidden = !game.on || !onTasks;
  const ready = game.rewards.filter((r) => r.for_id === game.me && !r.unlocked_at && r.cost <= mine()).length;
  $('game-open').innerHTML = `${ico('trophy')}<span class="scores">${game.scores.map((p) => `<span>${esc(p.name)} <strong>${p.earned}</strong></span>`).join('')}</span>
    <span class="go">${ready ? `${ready} to unlock` : 'Rewards'}</span>`;
  document.body.classList.toggle('no-game', !game.on);
  $('game-on').checked = game.on;
}

// ---------- the Rewards screen ----------

const button = (r, act, label, primary) => `<button type="button" class="btn${primary ? ' primary' : act === 'remove' ? ' danger' : ''}" data-reward="${r.id}" data-do="${act}" aria-label="${label}: ${esc(r.name)}">${label}</button>`;

function rewardRow(r) {
  const forMe = r.for_id === game.me;
  const short = r.cost - mine();
  const who = forMe ? `From ${nameOf(r.from_id)}` : r.from_id === game.me ? `For ${nameOf(r.for_id)}` : `From ${nameOf(r.from_id)} for ${nameOf(r.for_id)}`;
  const state = r.unlocked_at ? 'Unlocked' : points(r.cost) + (forMe && short > 0 ? `, ${short} to go` : '');
  const actions = [
    forMe && !r.unlocked_at && short <= 0 && button(r, 'unlock', 'Unlock', true),
    r.unlocked_at && (forMe || r.from_id === game.me) && button(r, 'given', 'Done', true),
    r.from_id === game.me && button(r, 'remove', r.unlocked_at ? 'Take back' : 'Remove'),
  ].filter(Boolean).join('');
  return `<li${r.unlocked_at ? ' class="unlocked"' : ''}><span><span class="name">${esc(r.name)}</span><span class="where">${esc(who)}. ${state}</span></span>${actions}</li>`;
}

const section = (title, list, none) => (list.length || none
  ? `<h3>${title}</h3>${list.length ? `<ul class="plain">${list.map(rewardRow).join('')}</ul>` : `<p class="hint">${esc(none)}</p>`}` : '');

function drawRewards() {
  const { rewards, scores } = game;
  $('scores').innerHTML = scores.map((p) => `<li><span class="name">${esc(p.name)}${p.id === game.me ? ' (you)' : ''}</span>
    <span class="score"><strong>${points(p.earned)}</strong><span class="where">${p.points} to spend</span></span></li>`).join('');
  const names = new Intl.ListFormat('en', { type: 'disjunction' }).format(others().map((p) => p.name));
  $('reward-list').innerHTML = others().length ? section('Unlocked', rewards.filter((r) => r.unlocked_at))
    + section('For you', rewards.filter((r) => !r.unlocked_at && r.for_id === game.me), `Nothing yet. Ask ${names} to set a reward for you.`)
    + section(others().length === 1 ? `For ${esc(names)}` : 'For the others', rewards.filter((r) => !r.unlocked_at && r.for_id !== game.me))
    : '<p class="hint">Rewards start once someone shares this Honeydew. You can invite them in Settings, under People.</p>';
  if (!others().some((p) => p.id === recipient)) recipient = others()[0]?.id ?? 0;
  $('reward-form').hidden = !others().length;
  $('reward-title').textContent = others().length === 1 ? `Set a reward for ${nameOf(recipient)}` : 'Set a reward for';
  $('reward-for').hidden = others().length < 2;
  $('reward-for').innerHTML = others().map((p) => `<button type="button" class="chip" aria-pressed="${p.id === recipient}" data-for="${p.id}">${esc(p.name)}</button>`).join('');
}

// Takes an answer of the API. null: it couldn't be read, so what was there stays.
export function takeGame(answer) {
  if (!answer) return;
  game = answer;
  drawRewards();
}

export const loadGame = () => api('/api/game').catch(() => null);

// After a task was finished, or that was undone.
export async function refreshGame() {
  takeGame(await loadGame());
  redraw();
}

async function run(path, method, json, done) {
  $('reward-error').textContent = '';
  try {
    takeGame(await api(path, { method, json }));
    redraw();
    if (done) toast(done);
    return true;
  } catch (err) { $('reward-error').textContent = err.message; return false; }
}

export function openRewards() {
  $('reward-error').textContent = '';
  drawRewards();
  $('rewards').showModal();
  refreshGame();
}

export function startGame(redrawAll) { redraw = redrawAll; }

$('game-open').addEventListener('click', openRewards);
$('rewards-close').addEventListener('click', () => $('rewards').close());

$('reward-list').addEventListener('click', (e) => {
  const { reward, do: act } = e.target.closest('[data-reward]')?.dataset ?? {};
  const r = game.rewards.find((x) => x.id === Number(reward));
  if (!r) return;
  if (act === 'unlock') run(`/api/rewards/${r.id}/unlock`, 'POST', undefined, `Unlocked: ${r.name}`);
  if (act === 'given') run(`/api/rewards/${r.id}/given`, 'POST', undefined, `Done: ${r.name}`);
  if (act === 'remove' && confirm(r.unlocked_at ? `Take back ${r.name}? ${nameOf(r.for_id)} gets ${points(r.cost)} back.` : `Remove ${r.name}?`)) run(`/api/rewards/${r.id}`, 'DELETE');
});

$('reward-for').addEventListener('click', (e) => {
  const id = Number(e.target.closest('[data-for]')?.dataset.for);
  if (!id) return;
  recipient = id;
  drawRewards();
  $('reward-for').querySelector('[aria-pressed=true]').focus();
});

$('reward-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const json = { name: $('reward-name').value.trim(), cost: Number($('reward-cost').value), for: recipient };
  if (await run('/api/rewards', 'POST', json, `Set for ${nameOf(recipient)}`)) $('reward-form').reset();
});

$('game-on').addEventListener('change', async (e) => {
  const { checked } = e.target;
  try {
    takeGame(await api('/api/game', { method: 'PUT', json: { on: checked } }));
    toast(checked ? 'Game mode is on. See the Tasks tab.' : 'Game mode is off. Points and rewards are kept.');
  } catch (err) { toast(`Not saved: ${err.message}`); }
  redraw(); // puts the box back if it wasn't saved
});
