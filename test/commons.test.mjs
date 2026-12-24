import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchCommons } from '../public/commons.js';

const answer = (value, status = 200) => { globalThis.fetch = async (url) => { answer.asked = new URL(url); return Response.json(value, { status }); }; };
const page = (index, title, info) => ({ index, title, imageinfo: [{ mime: 'image/jpeg', descriptionurl: `https://commons.wikimedia.org/wiki/${title}`, ...info }] });

test('photos come in order, with credit', async () => {
  const base = 'https://upload.wikimedia.org/wikipedia/commons';
  answer({ query: { pages: [
    page(3, 'File:Scan.tif', { mime: 'image/tiff', thumburl: `${base}/thumb/s.jpg` }),
    page(2, 'File:Small.png', { mime: 'image/png', thumburl: `${base}/a/b/Small.png` }),
    page(1, 'File:Red_strawberries.jpg', {
      thumburl: `${base}/thumb/a/ab/Red_strawberries.jpg/960px-Red_strawberries.jpg`,
      extmetadata: { Artist: { value: '<a href="//x">Tom &amp; Ann</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } },
    }),
  ] } });
  assert.deepEqual((await searchCommons('Strawberries -"red"')).photos, [
    {
      thumb: `${base}/thumb/a/ab/Red_strawberries.jpg/330px-Red_strawberries.jpg`, file: `${base}/thumb/a/ab/Red_strawberries.jpg/960px-Red_strawberries.jpg`, direct: true,
      title: 'Red strawberries', credit: 'Tom & Ann, CC BY-SA 4.0, Wikimedia Commons', page: 'https://commons.wikimedia.org/wiki/File:Red_strawberries.jpg',
    },
    { thumb: `${base}/a/b/Small.png`, file: `${base}/a/b/Small.png`, direct: true, title: 'Small', credit: 'Wikimedia Commons', page: 'https://commons.wikimedia.org/wiki/File:Small.png' },
  ]);
  assert.equal(answer.asked.searchParams.get('gsrsearch'), 'strawberries red filetype:bitmap');
});

test('nothing found, and no answer', async () => {
  answer({ batchcomplete: true });
  assert.deepEqual(await searchCommons('zzqqxx'), { photos: [] });
  answer({}, 429);
  assert.ok((await searchCommons('milk')).error);
});
