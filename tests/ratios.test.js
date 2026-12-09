import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageGroup, childrenByGroup, staffNeeded } from '../shared/bookings.js';

test('ratios: age groups, children per day, and staff needed', () => {
  assert.deepEqual(['3-4 Years', '5-7 Years', '7-12 Years', '8-12 Years', '', '3 - 4 years', '5–7'].map(ageGroup), ['3-4', '5-7', '8-12', '8-12', '8-12', '3-4', '5-7']);
  const L = (child, slot, timetable, day = '2026-12-21') => ({ day, child_id: child, slot, timetable });
  const c = childrenByGroup([
    L('a', 'AM', '3-4 Years'), L('a', 'PM', '3-4 Years'),            // all day: counted once
    L('b', 'AM', '3-4 Years'), L('c', 'PM', '3-4 Years'),
    L('d', 'AM', '5-7 Years'), L('e', 'AM', '8-12 Years'), L('f', '', '8-12 Years'),
    L('g', 'AM', '5-7 Years', '2026-12-22'),
  ]);
  assert.deepEqual(c['2026-12-21'], { '3-4': { children: 3, am: 2, pm: 2, peak: 2 }, '5-7': { children: 1, am: 1, pm: 0, peak: 1 }, '8-12': { children: 2, am: 2, pm: 1, peak: 2 } });
  assert.deepEqual(c['2026-12-22']['3-4'], { children: 0, am: 0, pm: 0, peak: 0 });
  assert.deepEqual([staffNeeded(0, 8), staffNeeded(1, 8), staffNeeded(8, 8), staffNeeded(9, 8), staffNeeded(25, 12)], [0, 1, 1, 2, 3]);
});
