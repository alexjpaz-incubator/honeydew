// Photos of everyday things from Wikimedia Commons, which needs no key. The browser asks it, not our Worker:
// Commons limits searches by address, and a Worker shares its addresses with many others.

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'", '&#39;': "'" };
const text = (html) => html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#0?39);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();

// Answers { photos } or { error }, with photos as in src/photos.js. direct: the page can read the file itself.
export async function searchCommons(words) {
  try {
    const plain = words.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(); // its search has a syntax of its own
    if (!plain) return { photos: [] };
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
      action: 'query', format: 'json', formatversion: 2, origin: '*',
      generator: 'search', gsrsearch: `${plain} filetype:bitmap`, gsrnamespace: 6, gsrlimit: 18,
      // Commons makes thumbnails in a few widths only; 330 and 960 are two of them.
      prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: 960, iiextmetadatafilter: 'Artist|LicenseShortName',
    })}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Commons answered ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error.info);
    const pages = (data.query?.pages ?? []).sort((a, b) => a.index - b.index);
    return { photos: pages.filter((p) => TYPES.includes(p.imageinfo?.[0].mime)).map(photo) };
  } catch (err) {
    console.error('Commons search failed', err);
    return { error: 'No answer just now. Try again in a minute.' };
  }
}

function photo({ title, imageinfo: [{ thumburl, descriptionurl, extmetadata: about = {} }] }) {
  const by = text(about.Artist?.value ?? '').slice(0, 45);
  const license = text(about.LicenseShortName?.value ?? '').slice(0, 25);
  return {
    thumb: thumburl.replace('/960px-', '/330px-'), file: thumburl, direct: true,
    title: title.replace(/^File:/, '').replace(/\.\w+$/, '').replaceAll('_', ' '),
    credit: `${[by, license].filter(Boolean).join(', ')}${by || license ? ', ' : ''}Wikimedia Commons`, page: descriptionurl,
  };
}
