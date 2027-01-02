// Getting out of a popup: a tap outside it, Escape, or the phone's Back button closes it, like its Cancel button.

// A tap on the dimmed page around a popup. The popup itself is the target only for its backdrop and its edge.
document.addEventListener('click', (e) => {
  const dialog = e.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return;
  const box = dialog.getBoundingClientRect();
  if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) return;
  if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
});

// Back: each open popup has an entry in the history, so going back closes the newest one and stays on the page.
const opened = () => [...document.querySelectorAll('dialog[open]')];
let entries = 0; // history entries made for popups; one may be left over after a popup closed by itself
let tidy = 0;
const show = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function showModal() {
  show.call(this);
  if (opened().length > entries) history.pushState({ ...history.state, dialogs: ++entries }, '');
};
addEventListener('popstate', () => {
  entries = history.state?.dialogs ?? 0;
  for (const dialog of opened().slice(entries).reverse()) dialog.close();
});
// A popup that closed by itself leaves its entry behind. The next popup uses it; otherwise it is dropped shortly after.
document.addEventListener('close', () => {
  clearTimeout(tidy);
  tidy = setTimeout(() => {
    const extra = entries - opened().length;
    if (extra > 0 && (history.state?.dialogs ?? 0) === entries) history.go(-extra);
  }, 400);
}, true);
