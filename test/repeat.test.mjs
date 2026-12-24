import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comesBack, knownZone } from '../src/repeat.js';

test('a task comes back at midnight where the people are', () => {
  // 9 PM on 1 June in New York is already 2 June in UTC.
  assert.equal(comesBack('2026-06-02T01:00:00.000Z', 1, 'America/New_York'), '2026-06-02T04:00:00.000Z');
  assert.equal(comesBack('2026-06-02T01:00:00.000Z', 1, 'UTC'), '2026-06-03T00:00:00.000Z');
  assert.equal(comesBack('2026-06-01T20:00:00.000Z', 7, 'Asia/Tokyo'), '2026-06-08T15:00:00.000Z');
  // Across the end of the month, and across a change of the clocks (8 March and 1 November 2026).
  assert.equal(comesBack('2026-01-31T12:00:00.000Z', 1, 'America/New_York'), '2026-02-01T05:00:00.000Z');
  assert.equal(comesBack('2026-03-07T17:00:00.000Z', 2, 'America/New_York'), '2026-03-09T04:00:00.000Z');
  assert.equal(comesBack('2026-10-31T17:00:00.000Z', 1, 'America/New_York'), '2026-11-01T04:00:00.000Z');
  assert.equal(comesBack('2026-10-31T17:00:00.000Z', 2, 'America/New_York'), '2026-11-02T05:00:00.000Z');
});

test('only real time zones', () => {
  assert.equal(knownZone('America/New_York'), 'America/New_York');
  assert.equal(knownZone('Mars/Olympus'), undefined);
  assert.equal(knownZone(undefined), undefined);
});
