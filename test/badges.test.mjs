// A badge has to exist in three places: the Worker's list, the page's icons and the Android app's drawables.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BADGES } from '../src/badges.js';

test('every badge is drawn on the page, named for screen readers, and drawn in the Android app', () => {
  const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const drawn = [...page.matchAll(/<symbol id="i-badge-([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(drawn, BADGES);
  const named = app.match(/const BADGES = \{([^}]+)\}/)[1];
  for (const name of BADGES) {
    assert.match(named, new RegExp(`\\b${name}: '`), `${name} has no words in app.js`);
    assert.ok(existsSync(new URL(`../android/app/src/main/res/drawable/badge_${name}.xml`, import.meta.url)), `${name} has no Android drawable`);
  }
});
