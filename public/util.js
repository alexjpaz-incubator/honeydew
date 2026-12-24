// Shared by the other modules.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// A flat icon from the top of index.html. The words next to it say the same, so screen readers skip it.
export const ico = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// undo: optional function, offered as a button.
export function toast(msg, undo) {
  const el = document.getElementById('toast');
  const button = el.querySelector('button');
  el.querySelector('span').textContent = msg;
  button.hidden = !undo;
  button.onclick = () => { el.classList.remove('show'); undo(); };
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), undo ? 6000 : 2600);
}

// The space this page shows, sent with each request. Someone can look at another one on another device meanwhile.
let space = null;
export const showSpace = (id) => { space = id; };

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// blob: the answer is a file.
export async function api(path, { method = 'GET', json, body, headers = {}, blob = false } = {}) {
  if (method !== 'GET' && !navigator.onLine) throw new ApiError(0, "You're offline");
  // With this header, Cloudflare Access answers 401 when signed out instead of redirecting to its login page.
  const init = { method, headers: { ...headers, 'X-Requested-With': 'XMLHttpRequest', ...(space && { 'X-Space': String(space) }) }, credentials: 'same-origin' };
  if (json !== undefined) { init.body = JSON.stringify(json); init.headers['Content-Type'] = 'application/json'; }
  else if (body !== undefined) init.body = body;
  let res;
  try { res = await fetch(path, init); }
  catch { throw new ApiError(0, "Can't reach the server"); }
  if (blob && res.ok) return res.blob();
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // The Cloudflare Access session ran out. Loading a page brings up the sign-in; do that by itself
    // only when nothing unsaved could be lost, and never twice in a row.
    if (method === 'GET' && Date.now() - (sessionStorage.signInAt || 0) > 30_000) {
      sessionStorage.signInAt = Date.now();
      location.reload();
    }
    throw new ApiError(401, 'Signed out. Reload the page to sign in.');
  }
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data;
}

// Downscale a camera photo in the browser before upload (long edge 1600px, JPEG).
export async function downscale(file, maxEdge = 1600) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const draw = canvas.getContext('2d');
  draw.fillStyle = '#fff'; // behind see-through pictures, which JPEG would make black
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), 'image/jpeg', 0.85));
}
