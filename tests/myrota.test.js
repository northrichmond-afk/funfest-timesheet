import { test } from 'node:test';
import assert from 'node:assert/strict';
import { myRota } from '../shared/myrota.js';

test('upcoming rota shifts, soonest first, with hours after the break', () => {
  const plans = [
    { id: 'b', shift_date: '2026-12-22', expected_start: '08:00:00', expected_end: '18:00:00', unpaid_break_mins: 30, sites: { name: 'School A' } },
    { id: 'old', shift_date: '2026-12-18', expected_start: '08:00:00', expected_end: '18:00:00' },
    { id: 'a', shift_date: '2026-12-19', expected_start: '09:00:00', expected_end: '13:00:00' },
  ];
  const r = myRota(plans, '2026-12-19');
  assert.deepEqual(r.map(x => x.id), ['a', 'b']);
  assert.equal(r[0].today, true);
  assert.equal(r[0].mins, 240);
  assert.deepEqual([r[1].start, r[1].end, r[1].venue, r[1].mins, r[1].breakMins], ['08:00', '18:00', 'School A', 570, 30]);
  assert.deepEqual(myRota(null, '2026-12-19'), []);
});

test('no break off a half day, the same rule as the pay', () => {
  const rules = { default_break_mins: 30, full_day_mins: 360, am_before: '12:00', pm_after: '13:30' };
  const p = (id, s, e, b = 30) => ({ id, shift_date: '2026-12-21', expected_start: s, expected_end: e, unpaid_break_mins: b });
  const r = myRota([p('am', '08:00:00', '13:00:00'), p('pm', '12:30:00', '17:00:00'), p('day', '08:00:00', '18:00:00')], '2026-12-19', rules);
  assert.deepEqual(r.map(x => [x.id, x.breakMins, x.mins]), [['am', 0, 300], ['day', 30, 570], ['pm', 0, 270]]);
});
