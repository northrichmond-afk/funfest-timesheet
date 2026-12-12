import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityGrid, weekStart } from '../admin/activities.js';

test('activities: week starts on Monday', () => {
  assert.equal(weekStart('2026-12-23'), '2026-12-21');
  assert.equal(weekStart('2026-12-21'), '2026-12-21');
  assert.equal(weekStart('2026-12-27'), '2026-12-21');
});

test('activities: children booked per activity, session and day, by age group', () => {
  const days = ['2026-12-21', '2026-12-22'];
  const lines = [
    { day: '2026-12-21', activity: 'Archery', slot: 'AM', timetable: '5-7 Years', child_id: 'a' },
    { day: '2026-12-21', activity: 'Archery', slot: 'AM', timetable: '3-4 Years', child_id: 'b' },
    { day: '2026-12-21', activity: 'Archery', slot: 'AM', timetable: '3-4 Years', child_id: 'b' },   // same child twice
    { day: '2026-12-22', activity: 'Christmas Party', slot: 'PM', timetable: '8-12 Years', child_id: 'a' },
    { day: '2026-12-28', activity: 'Archery', slot: 'AM', timetable: '5-7 Years', child_id: 'c' },   // another week
  ];
  const rows = activityGrid(lines, days);
  assert.deepEqual(rows.map(r => [r.session, r.activity, r.total]), [['AM', 'Archery', 2], ['PM', 'Christmas Party', 1]]);
  assert.deepEqual(rows[0].days['2026-12-21'].groups, { '5-7': 1, '3-4': 1 });
});
