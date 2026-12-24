import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staffBreakdown } from '../shared/breakdown.js';

const rules = { rounding_mins: 30, count_early_arrival: false, default_break_mins: 30, full_day_mins: 360, am_before: '12:00', pm_after: '13:30' };
const plan = (id, staff_id, d, s, e) => ({ id, staff_id, shift_date: d, expected_start: `${s}:00`, expected_end: `${e}:00`, unpaid_break_mins: 30 });
const entry = (staff_id, d, s, e, p = null) => ({ staff_id, actual_start: `${d}T${s}:00Z`, actual_end: e && `${d}T${e}:00Z`, planned_shift_id: p?.id ?? null, planned_shifts: p });

test('the days add up to the planned and paid totals', () => {
  const a = plan('p1', 's1', '2026-12-21', '08:00', '13:00'), b = plan('p2', 's1', '2026-12-22', '08:00', '18:00'), later = plan('p3', 's1', '2026-12-28', '08:00', '18:00');
  const other = plan('p4', 's2', '2026-12-21', '12:30', '17:00');
  const out = staffBreakdown([entry('s1', '2026-12-23', '08:00', '18:00'), entry('s1', '2026-12-21', '07:55', '13:00', a), entry('s2', '2026-12-21', '12:30', '17:00', other)],
    [later, b, a, other], () => rules, '2026-12-24');
  assert.deepEqual(out.s1.map(l => [l.date, l.state, l.plannedMins, l.c?.paidMins ?? null]),
    [['2026-12-21', 'worked', 300, 300], ['2026-12-22', 'missed', 570, null], ['2026-12-23', 'worked', null, 570], ['2026-12-28', 'coming', 570, null]]);
  assert.deepEqual(out.s2.map(l => [l.plannedMins, l.c.paidMins]), [[270, 270]]);
});

test('two clock-ins on one rota shift count its planned hours once; a shift still going is open', () => {
  const p = plan('p1', 's1', '2026-12-21', '08:00', '18:00');
  const out = staffBreakdown([entry('s1', '2026-12-21', '13:00', '18:00', p), entry('s1', '2026-12-21', '08:00', '12:00', p), entry('s1', '2026-12-22', '08:00', null)], [p], () => rules, '2026-12-24');
  assert.deepEqual(out.s1.map(l => [l.state, l.plannedMins]), [['worked', 570], ['worked', null], ['open', null]]);
  assert.deepEqual(out.s1.slice(0, 2).map(l => l.c.paidMins), [240, 300], 'in clock-in order');
});

test('each person uses their own pay rules', () => {
  const e = [entry('s1', '2026-12-21', '08:00', '18:00'), entry('s2', '2026-12-21', '08:00', '18:00')];
  const out = staffBreakdown(e, [], id => (id === 's2' ? { ...rules, no_break: true } : rules), '2026-12-24');
  assert.deepEqual([out.s1[0].c.paidMins, out.s2[0].c.paidMins], [570, 600]);
});

test('a clock-in not linked to the rota is shown with that day\'s rota shift, not as a missed one', () => {
  const at = (p, site_id) => ({ ...p, site_id });
  const a = at(plan('p1', 's1', '2026-12-21', '08:00', '18:00'), 'v1'), b = at(plan('p2', 's1', '2026-12-21', '08:00', '12:00'), 'v2'), c = at(plan('p3', 's1', '2026-12-22', '08:00', '18:00'), 'v1');
  const e = at(entry('s1', '2026-12-21', '07:55', '20:00'), 'v1');
  const out = staffBreakdown([e], [b, a, c], () => rules, '2026-12-24');
  assert.deepEqual(out.s1.map(l => [l.date, l.state, l.plan.id]), [['2026-12-21', 'worked', 'p1'], ['2026-12-21', 'missed', 'p2'], ['2026-12-22', 'missed', 'p3']]);
  assert.equal(out.s1[0].c.paidMins, 690, 'paid hours unchanged: not limited to the rota');
  const other = staffBreakdown([at(entry('s2', '2026-12-21', '08:00', '18:00'), 'v1')], [a], () => rules, '2026-12-24');
  assert.equal(other.s2[0].plan, null); assert.equal(other.s1[0].state, 'missed');
  // a linked clock-in keeps its own rota shift, whichever comes first
  const both = staffBreakdown([at(entry('s1', '2026-12-21', '07:00', '07:30'), 'v1'), at(entry('s1', '2026-12-21', '08:00', '18:00', a), 'v1')], [a], () => rules, '2026-12-24');
  assert.deepEqual(both.s1.map(l => l.plan?.id ?? null), [null, 'p1']);
});
