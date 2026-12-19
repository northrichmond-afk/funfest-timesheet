import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakSummary, breakLabel, byEntry } from '../shared/breaks.js';

test('break summary adds up recorded breaks, the open one up to now', () => {
  const rows = [
    { time_entry_id: 'e', started_at: '2026-12-21T13:00:00Z', ended_at: null },
    { time_entry_id: 'e', started_at: '2026-12-21T10:15:00Z', ended_at: '2026-12-21T10:30:00Z' },
  ];
  const s = breakSummary(rows, new Date('2026-12-21T13:20:00Z'));
  assert.equal(s.count, 2);
  assert.equal(s.mins, 35);
  assert.equal(s.open, rows[0]);
  assert.equal(s.times, '10:15–10:30, 13:00–…');
  assert.equal(breakLabel(rows, new Date('2026-12-21T13:20:00Z')), '☕ 2 breaks, 0h 35m (10:15–10:30, 13:00–…)');
  assert.equal(breakLabel([]), '');
  assert.deepEqual(Object.keys(byEntry(rows)), ['e']);
});
