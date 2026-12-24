// Opened from an invite link: asks before joining, because it shares what they add from then on.
import { api, toast } from './util.js';

const $ = (id) => document.getElementById(id);

// Resolves when the app can show itself, whether they joined or not.
export async function openInvite() {
  const token = new URLSearchParams(location.search).get('join');
  if (!token) return;
  const path = `/api/join/${encodeURIComponent(token)}`;
  const forget = () => history.replaceState(null, '', '/');
  let link;
  try { link = await api(path); }
  catch (err) {
    if (err.status === 404) forget(); // any other trouble may be over after a reload
    toast(err.message);
    return;
  }
  if (link.inside) {
    forget();
    toast('You already have this. The link still works for the person you send it to.');
    return;
  }
  $('join-title').textContent = link.own ? `${link.by} invited you to Honeydew` : `${link.by} invited you to ${link.space}`;
  $('join-what').textContent = link.own
    ? 'You get your own lists and tasks, which only you see until you invite someone.'
    : 'You will share its lists, items and tasks. Everyone in it sees what you add.';
  $('join-who').textContent = `You are signed in as ${link.email}.`;
  $('join').showModal();
  await new Promise((resolve) => {
    $('join').addEventListener('close', resolve, { once: true });
    $('join-now').addEventListener('click', async () => {
      $('join-now').disabled = true;
      try {
        await api(path, { method: 'POST' });
        $('join').close();
      } catch (err) { $('join-error').textContent = err.message; }
      $('join-now').disabled = false;
    });
    $('join-later').addEventListener('click', () => $('join').close());
  });
  forget();
}
