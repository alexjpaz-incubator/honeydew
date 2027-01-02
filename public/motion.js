// Short animations for what draw() changes. Dialogs, presses and the toast are animated in styles.css.
const SWIFT = { duration: 180, easing: 'cubic-bezier(.2, .8, .2, 1)' };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const TABS = ['all', 'list', 'tasks'];

let shown = null; // the tab drawn last

// Its last button's meaning, to notice that a tap changed it.
const stateOf = (el) => {
  const button = [...el.querySelectorAll('.btn, .check')].at(-1);
  return button && `${button.className} ${button.getAttribute('aria-label')} ${button.getAttribute('aria-checked')}`;
};

// root is an element, or several: the lists, and the Health page beside them.
const look = (root) => new Map([root].flat().flatMap((part) => [...part.querySelectorAll('[data-id], .list-head:has([data-list])')].map((el) => [
  `${part.id} ${el.dataset.id ?? `list ${el.querySelector('[data-list]').dataset.list}`}`,
  { el, box: el.getBoundingClientRect(), state: stateOf(el), picked: el.classList.contains('picked') },
])));

const onScreen = (box) => box.height > 0 && box.bottom > 0 && box.top < innerHeight;

// Runs change(), which redraws root for a tab. On another tab the page slides in from its side. On the same
// one, what moved glides to its new place, what is new fades in, and what was tapped gives a small pop.
export function animate(root, tab, change, also = []) {
  const from = shown;
  shown = tab;
  if (still.matches) { change(); return; }
  if (from !== tab) {
    change();
    const side = from === null ? 0 : Math.sign(TABS.indexOf(tab) - TABS.indexOf(from)) * 28;
    root.closest('main').animate([{ opacity: 0, transform: `translateX(${side}px)` }, { opacity: 1, transform: 'none' }], SWIFT);
    return;
  }
  const parts = [root, ...also];
  const before = look(parts);
  change();
  const moves = [];
  for (const [key, now] of look(parts)) {
    const old = before.get(key);
    if (!old || !old.box.height) {
      if (onScreen(now.box)) now.el.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], SWIFT);
      continue;
    }
    const [x, y] = [old.box.left - now.box.left, old.box.top - now.box.top];
    if ((Math.abs(x) > 1 || Math.abs(y) > 1) && (onScreen(now.box) || onScreen(old.box))) moves.push({ el: now.el, x, y });
    if (old.state !== now.state) {
      [...now.el.querySelectorAll('.btn, .check')].at(-1)?.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1.06)' }, { transform: 'none' }], SWIFT);
    } else if (old.picked !== now.picked) {
      now.el.querySelector('.open').animate([{ transform: 'scale(.95)' }, { transform: 'none' }], SWIFT);
    }
  }
  if (!moves.length) return;
  // The one that goes furthest is the one that was tapped, so it passes over the others.
  const far = (m) => Math.hypot(m.x, m.y);
  const top = moves.reduce((a, b) => (far(b) > far(a) ? b : a));
  for (const part of parts) part.classList.add('moving');
  const glides = moves.map((m) => {
    if (m === top) m.el.classList.add('top');
    return m.el.animate([{ transform: `translate(${m.x}px, ${m.y}px)` }, { transform: 'none' }], SWIFT).finished;
  });
  Promise.allSettled(glides).then(() => {
    top.el.classList.remove('top');
    for (const part of parts) if (!part.getAnimations({ subtree: true }).length) part.classList.remove('moving');
  });
}

// Swiping sideways goes to the tab on that side. The page follows the finger, less so where there is no tab.
// Up and down stays with the browser (touch-action in styles.css), which then cancels the swipe.
export function swipeTabs(page, allowed) {
  let swipe = null; // { id, x, y, at, moving }
  const next = (dx) => TABS[TABS.indexOf(shown) - Math.sign(dx)];
  const follow = (dx) => { if (!still.matches) page.style.translate = `${next(dx) ? dx : dx / 5}px`; };
  const back = () => {
    const from = page.style.translate;
    page.style.translate = '';
    if (from) page.animate([{ translate: from }, { translate: 'none' }], SWIFT);
  };
  page.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    if (!e.isPrimary) { if (swipe?.moving) back(); swipe = null; return; } // a second finger
    // Rows of tags scroll sideways themselves, and a row with a gesture takes the swipe itself.
    swipe = allowed(e) && !e.target.closest('.scroll, input') ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
  });
  page.addEventListener('pointermove', (e) => {
    if (e.pointerId !== swipe?.id) return;
    const [dx, dy] = [e.clientX - swipe.x, e.clientY - swipe.y];
    if (!swipe.moving) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (!allowed()) { swipe = null; return; } // held long enough to select
      swipe.moving = true;
      page.setPointerCapture(e.pointerId); // a redraw may replace what is under the finger
    }
    follow(dx);
  });
  page.addEventListener('pointerup', (e) => {
    if (e.pointerId !== swipe?.id) return;
    const { x, at, moving } = swipe;
    swipe = null;
    if (!moving) return;
    const dx = e.clientX - x;
    const flick = Math.abs(dx) > 30 && Math.abs(dx) / (e.timeStamp - at) > 0.4; // px per ms
    if (!next(dx) || (Math.abs(dx) < innerWidth / 4 && !flick)) { back(); return; }
    // Cleared in the same step as the redraw, so the old page doesn't jump back first.
    addEventListener('hashchange', () => { page.style.translate = ''; }, { once: true });
    location.hash = next(dx);
  });
  page.addEventListener('pointercancel', () => { if (swipe?.moving) back(); swipe = null; });
}
