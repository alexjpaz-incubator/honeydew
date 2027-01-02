// A row has no buttons: swiping it left or right, or holding it, does something with it, and its menu has the rest. What each does is chosen in Settings,
// under Gestures, and kept on this device. While a row is swiped the action shows behind it, as in Gmail.
import { esc, ico } from './util.js';

const $ = (id) => document.getElementById(id);

// kind -> action -> [icon, what it is called, the color behind the row]
export const ACTIONS = {
  item: {
    got: ['check', 'Got it, or get more', 'go'],
    more: ['list', 'Move it or change its place', 'calm'],
    edit: ['edit', 'Edit', 'calm'],
    off: ['off', 'Take off the list', 'stop'],
    nudge: ['bell', 'Nudge the others', 'warm'],
    select: ['select', 'Select', 'calm'],
    menu: ['menu', 'Show the menu', 'calm'],
    none: ['', 'Nothing', ''],
  },
  task: {
    done: ['check', 'Done, or not done', 'go'],
    edit: ['edit', 'Edit', 'calm'],
    nudge: ['bell', 'Nudge the others', 'warm'],
    menu: ['menu', 'Show the menu', 'calm'],
    none: ['', 'Nothing', ''],
  },
};
const WAYS = { right: 'Swipe right', left: 'Swipe left', hold: 'Hold' };
const KINDS = { item: 'An item on a list', task: 'A task' };
export const DEFAULTS = {
  item: { right: 'got', left: 'edit', hold: 'menu' },
  task: { right: 'done', left: 'edit', hold: 'menu' },
};

// What was chosen, with the usual action wherever nothing valid was.
export function gestures() {
  let kept = {};
  try { kept = JSON.parse(localStorage.gestures ?? '{}') ?? {}; } catch { /* the usual ones */ }
  return Object.fromEntries(Object.entries(DEFAULTS).map(([kind, usual]) => [kind, Object.fromEntries(
    Object.entries(usual).map(([way, action]) => [way, kept[kind]?.[way] in ACTIONS[kind] ? kept[kind][way] : action]),
  )]));
}

const name = (kind, action) => ACTIONS[kind][action][1];
export const summary = () => {
  const { item } = gestures();
  return `Swipe right: ${name('item', item.right)}. Left: ${name('item', item.left)}`;
};

// The Gestures page: a choice for each way of each kind.
export function fillGestures() {
  const now = gestures();
  $('gestures').innerHTML = Object.entries(KINDS).map(([kind, title]) => `<h3>${title}</h3>${Object.entries(WAYS).map(([way, label]) => `
    <label for="gesture-${kind}-${way}">${label}</label>
    <select id="gesture-${kind}-${way}" data-kind="${kind}" data-way="${way}">${Object.entries(ACTIONS[kind]).map(([action, [, text]]) => `<option value="${action}"${now[kind][way] === action ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`).join('')}`).join('');
}
$('gestures').addEventListener('change', (e) => {
  const { kind, way } = e.target.dataset;
  const now = gestures();
  now[kind][way] = e.target.value;
  localStorage.gestures = JSON.stringify(now);
});
$('gestures-reset').addEventListener('click', () => { localStorage.removeItem('gestures'); fillGestures(); });

const ARM = 88; // px: past this, letting go does it
const still = matchMedia('(prefers-reduced-motion: reduce)');

// The row under a touch, when swiping it sideways does something.
const rowAt = (target, kind) => {
  const row = kind && target.closest?.('.rows > li[data-id]');
  if (!row) return null;
  const { left, right } = gestures()[kind];
  return left !== 'none' || right !== 'none' ? row : null;
};
// For the swipe between tabs, which gives way to a row's own swipe.
export const swipesRow = (target, kind) => !!rowAt(target, kind);

// root holds the rows. kind() says what they are now, or '' while they can't be swiped. act(action, id) does it.
export function swipeRows(root, kind, act) {
  const hint = $('swipe-hint');
  let swipe = null; // { id, x, y, row, box, kind, moving, armed, action }
  const end = () => {
    if (!swipe) return;
    const { row, moving } = swipe;
    swipe = null;
    hint.hidden = true;
    if (!moving) return;
    const from = row.style.translate;
    row.style.translate = '';
    if (from && row.isConnected && !still.matches) row.animate([{ translate: from }, { translate: 'none' }], { duration: 180, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  };
  const follow = (dx) => {
    const { row, box } = swipe;
    const action = gestures()[swipe.kind][dx > 0 ? 'right' : 'left'];
    const [icon, , color] = ACTIONS[swipe.kind][action];
    swipe.action = action;
    const armed = action !== 'none' && Math.abs(dx) >= ARM;
    if (armed && !swipe.armed) navigator.vibrate?.(15);
    swipe.armed = armed;
    row.style.translate = `${action === 'none' ? dx / 5 : dx}px`;
    hint.hidden = action === 'none';
    if (action === 'none') return;
    const width = Math.max(0, Math.abs(dx) - 6);
    hint.className = `${color}${armed ? ' armed' : ''}`;
    if (hint.dataset.icon !== icon) { hint.innerHTML = ico(icon); hint.dataset.icon = icon; }
    Object.assign(hint.style, { top: `${box.top + 3}px`, height: `${box.height - 6}px`, width: `${width}px`, left: `${dx > 0 ? box.left : box.right - width}px` });
    hint.firstElementChild.style.opacity = Math.min(1, Math.abs(dx) / ARM);
  };
  root.addEventListener('pointerdown', (e) => {
    end();
    if (e.pointerType === 'mouse' || !e.isPrimary || !kind()) return;
    const row = rowAt(e.target, kind());
    if (row) swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, row, kind: kind() };
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== swipe?.id) return;
    const [dx, dy] = [e.clientX - swipe.x, e.clientY - swipe.y];
    if (!swipe.moving) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (!kind() || !swipe.row.isConnected) { swipe = null; return; } // held, or redrawn
      swipe.moving = true;
      swipe.box = swipe.row.getBoundingClientRect();
      root.setPointerCapture(e.pointerId);
    }
    follow(dx);
  });
  root.addEventListener('pointerup', (e) => {
    if (e.pointerId !== swipe?.id) return;
    const { armed, action, row, moving } = swipe;
    end();
    if (moving) root.dispatchEvent(new CustomEvent('swiped')); // the tap that may follow is not one
    if (armed) act(action, Number(row.dataset.id));
  });
  root.addEventListener('pointercancel', end);
}
