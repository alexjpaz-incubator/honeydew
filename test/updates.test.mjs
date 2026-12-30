// The page's part in staying up to date: what it says about the Android app, and when it loads itself again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_FILE, appState, changed } from '../public/updates.js';

const CHROME = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const WEBVIEW = CHROME.replace('Pixel 9)', 'Pixel 9; wv)');

test('a browser has no app to talk about', () => {
  assert.equal(appState(CHROME), null);
});

test('an app from before it could update itself is told to install once more', () => {
  for (const agent of [WEBVIEW, `${WEBVIEW} HoneydewAndroid/100`, `${WEBVIEW} HoneydewAndroid/101`]) {
    const state = appState(agent);
    assert.equal(state.old, true, agent);
    assert.equal(state.button, 'Get the new app');
  }
});

test('the first app that updates itself has no button, because it has nothing to answer it', () => {
  const state = appState(`${WEBVIEW} HoneydewAndroid/102`);
  assert.equal(state.old, false);
  assert.equal(state.button, undefined);
  assert.match(state.text, /Version 1\.102/);
});

test('later apps offer Update now', () => {
  assert.equal(appState(`${WEBVIEW} HoneydewAndroid/103`).button, 'Update now');
  assert.equal(appState(`${WEBVIEW} HoneydewAndroid/250`).button, 'Update now');
});

test('the app file is the newest release, which needs no sign-in', () => {
  assert.equal(APP_FILE, 'https://github.com/alexjpaz-incubator/honeydew/releases/latest/download/honeydew.apk');
});

test('a page is stale only when a file it loaded really changed', () => {
  const before = { '/': 'a', '/app.js': 'b' };
  assert.equal(changed(before, { '/': 'a', '/app.js': 'b' }), false);
  assert.equal(changed(before, { '/': 'a', '/app.js': 'c' }), true);
  // Offline or signed out, a file gives no answer: that is not a new version.
  assert.equal(changed(before, {}), false);
  assert.equal(changed(before, { '/': 'a', '/app.js': null }), false);
  assert.equal(changed({ '/': null }, { '/': 'a' }), false);
});
