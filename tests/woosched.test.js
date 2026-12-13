import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTimes, fetchDue, scheduleText, DEFAULT_SCHEDULE } from '../shared/woosched.js';

test('standard is every 12 hours from 05:00', () => {
  assert.deepEqual(DEFAULT_SCHEDULE, { every: 12, start: 5 });
  assert.deepEqual(fetchTimes(12, 5), ['05:00', '17:00']);
  assert.equal(scheduleText(12, 5), 'Every 12 hours: 05:00 and 17:00 (UK time)');
});

test('other schedules', () => {
  assert.deepEqual(fetchTimes(24, 5), ['05:00']);
  assert.equal(scheduleText(24, 6), 'Once a day at 06:00 (UK time)');
  assert.deepEqual(fetchTimes(6, 5), ['05:00', '11:00', '17:00', '23:00']);
  assert.deepEqual(fetchTimes(8, 22), ['06:00', '14:00', '22:00']);
  assert.equal(fetchTimes(1, 0).length, 24);
});

test('due hours match the times shown', () => {
  for (const [e, s] of [[12, 5], [6, 5], [8, 22], [24, 3], [1, 0]]) {
    const due = [...Array(24).keys()].filter(h => fetchDue(e, s, h)).map(h => `${String(h).padStart(2, '0')}:00`);
    assert.deepEqual(due, fetchTimes(e, s), `${e}/${s}`);
  }
});
