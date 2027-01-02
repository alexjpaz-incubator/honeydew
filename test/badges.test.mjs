// A badge has to exist in three places: the Worker's list, the page's icons and the Android app's drawables.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BADGES } from '../src/badges.js';
import { EMOJI, withEmoji, withoutEmoji } from '../src/emoji.js';

test('every badge is drawn on the page, named for screen readers, and drawn in the Android app', async () => {
  const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const widget = readFileSync(new URL('../android/app/src/main/java/com/agentjpaz/honeydew/HoneydewWidget.java', import.meta.url), 'utf8');
  const named = await import('../public/badges.js');
  const drawn = [...page.matchAll(/<symbol id="i-badge-([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(drawn, BADGES);
  assert.equal(new Set(BADGES).size, BADGES.length, 'no badge twice');
  assert.deepEqual(Object.keys(named.BADGES), BADGES, 'the page names the same badges, in the same order');
  for (const name of BADGES) {
    assert.match(name, /^[a-z]+$/);
    assert.ok(named.BADGES[name], `${name} has no words in public/badges.js`);
    assert.ok(existsSync(new URL(`../android/app/src/main/res/drawable/badge_${name}.xml`, import.meta.url)), `${name} has no Android drawable`);
    assert.ok(widget.includes(`case "${name}" -> R.drawable.badge_${name};`), `${name} is not shown by the Android widget`);
  }
});

test('every badge has an emoji for Google, which comes off a title again', () => {
  assert.deepEqual(Object.keys(EMOJI), BADGES);
  for (const name of BADGES) assert.equal(withoutEmoji(withEmoji('Fix the gate', name)), 'Fix the gate', name);
  assert.equal(withEmoji('Fix the gate', null), 'Fix the gate');
  assert.equal(withoutEmoji('🎉'), '🎉', 'a title that is only an emoji stays');
  assert.equal(withoutEmoji('3 things'), '3 things');
});
