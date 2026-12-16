import { test } from 'node:test';
import assert from 'node:assert/strict';
import { org, defaultHours } from '../shared/org.js';

test('default shift hours: 08:00-18:00 until set on Setup › Staff rules, bad values ignored', () => {
  org.details = {};
  assert.deepEqual(defaultHours(), { start: '08:00', end: '18:00' });
  org.details = { defaultHours: { start: '07:30', end: '17:45' } };
  assert.deepEqual(defaultHours(), { start: '07:30', end: '17:45' });
  org.details = { defaultHours: { start: '18:00', end: '08:00' } };
  assert.deepEqual(defaultHours(), { start: '08:00', end: '18:00' });
  org.details = { defaultHours: { start: 'soon' } };
  assert.deepEqual(defaultHours(), { start: '08:00', end: '18:00' });
  org.details = {};
});
