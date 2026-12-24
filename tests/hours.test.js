import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcEntry, londonDateTime, roundMinutes, distanceM, toCSV, localTime } from '../shared/hours.js';

const plan = { shift_date: '2026-11-02', expected_start: '08:00:00', expected_end: '18:00:00', unpaid_break_mins: 30 };

test('London time in winter (GMT) and summer (BST)', () => {
  assert.equal(londonDateTime('2026-11-02', '08:00').toISOString(), '2026-11-02T08:00:00.000Z');
  assert.equal(londonDateTime('2026-07-20', '08:00').toISOString(), '2026-07-20T07:00:00.000Z');
  assert.equal(localTime('2026-07-20T07:00:00Z'), '08:00');
});

test('on-time shift pays planned hours minus break', () => {
  const c = calcEntry({ actual_start: '2026-11-02T08:00:00Z', actual_end: '2026-11-02T18:00:00Z' }, plan, {});
  assert.equal(c.paidMins, 570);
  assert.equal(c.plannedMins, 570);
  assert.equal(c.varianceMins, 0);
});

test('early arrival not paid by default, paid when enabled', () => {
  const e = { actual_start: '2026-11-02T07:40:00Z', actual_end: '2026-11-02T18:00:00Z' };
  assert.equal(calcEntry(e, plan, { count_early_arrival: false }).paidMins, 570);
  const c = calcEntry(e, plan, { count_early_arrival: true });
  assert.equal(c.actualMins, 590);
  assert.equal(c.paidMins, 570);   // paid no more than the rota's hours
  assert.equal(c.capped, true);
});

test('lateness respects grace period; early finish detected', () => {
  const e = { actual_start: '2026-11-02T08:04:00Z', actual_end: '2026-11-02T17:30:00Z' };
  const c = calcEntry(e, plan, { late_grace_mins: 5 });
  assert.equal(c.lateMins, 0);
  assert.equal(c.earlyFinishMins, 30);
  assert.equal(c.paidMins, 566 - 30);
  assert.equal(calcEntry(e, plan, { late_grace_mins: 2 }).lateMins, 4);
});

test('rounding', () => {
  assert.equal(roundMinutes(487, 15), 480);
  assert.equal(roundMinutes(488, 15), 495);
  assert.equal(roundMinutes(487, 0), 487);
  const c = calcEntry({ actual_start: '2026-11-02T08:00:00Z', actual_end: '2026-11-02T16:07:00Z' }, null, { rounding_mins: 15 });
  assert.equal(c.paidMins, 480);
});

test('no plan: paid in full, no break', () => {
  const c = calcEntry({ actual_start: '2026-11-02T09:00:00Z', actual_end: '2026-11-02T12:00:00Z' }, null, {});
  assert.equal(c.paidMins, 180);
  assert.equal(c.plannedMins, null);
});

test('open shift reports elapsed time but no paid time', () => {
  const c = calcEntry({ actual_start: '2026-11-02T09:00:00Z', actual_end: null }, plan, {}, new Date('2026-11-02T10:00:00Z'));
  assert.equal(c.open, true);
  assert.equal(c.paidMins, 0);
  assert.equal(c.rawMins, 60);
});

test('distance matches known value (~111 m per 0.001° lat)', () => {
  const d = distanceM(51.4613, -0.3037, 51.4623, -0.3037);
  assert.ok(Math.abs(d - 111.2) < 1);
});

test('CSV escaping', () => {
  assert.equal(toCSV([['a,b', 'c"d', 'e']]), '"a,b","c""d",e');
});

test('break from a full day only, rota break else the default, and amended hours', async () => {
  const { calcEntry, parseHours } = await import('../shared/hours.js');
  const rules = { default_break_mins: 30, full_day_mins: 240 };
  const day = (s, e) => ({ actual_start: `2026-11-02T${s}:00Z`, actual_end: `2026-11-02T${e}:00Z` });
  // full day, no rota: default 30 off
  let c = calcEntry(day('08:00', '18:00'), null, rules);
  assert.deepEqual([c.shiftMins, c.breakMins, c.paidMins], [600, 30, 570]);
  // exactly 4 hours: no break; just over: break
  assert.equal(calcEntry(day('08:00', '12:00'), null, rules).breakMins, 0);
  assert.equal(calcEntry(day('08:00', '12:01'), null, rules).breakMins, 30);
  // half day: no break, even with a rota break
  const plan = { shift_date: '2026-11-02', expected_start: '08:00', expected_end: '12:00', unpaid_break_mins: 30 };
  c = calcEntry(day('08:00', '12:00'), plan, rules);
  assert.deepEqual([c.breakMins, c.paidMins, c.plannedMins], [0, 240, 240]);
  // rota break wins on a full day
  c = calcEntry(day('08:00', '18:00'), { ...plan, expected_end: '18:00', unpaid_break_mins: 45 }, rules);
  assert.deepEqual([c.breakMins, c.paidMins, c.plannedMins], [45, 555, 555]);
  // amended hours
  c = calcEntry({ ...day('08:00', '18:00'), paid_mins_override: 480 }, null, rules);
  assert.deepEqual([c.shiftMins, c.calcMins, c.paidMins, c.amended], [600, 570, 480, true]);
  assert.deepEqual(['7.5', '7:30', '7h 30m', '7h', '45m', '8', 'x', '7:75'].map(parseHours), [450, 450, 450, 420, 45, 480, null, null]);
});

test('explains how the paid hours were worked out', async () => {
  const { explainEntry } = await import('../shared/hours.js');
  const rules = { default_break_mins: 30, full_day_mins: 240, rounding_mins: 0 };
  const e = { actual_start: '2026-12-21T07:50:00Z', actual_end: '2026-12-21T18:00:00Z' };
  const plan = { shift_date: '2026-12-21', expected_start: '08:00:00', expected_end: '18:00:00', unpaid_break_mins: 0 };
  const lines = explainEntry(e, plan, rules);
  assert.deepEqual(lines, [
    'Clocked in at 07:50 and out at 18:00.',
    'Rota: 08:00–18:00.',
    'Arrived before the rota start, so the time counts from 08:00 (Setup › Staff rules › Early arrival).',
    'Shift: 10h 00m.',
    "Unpaid break: − 30 min (the default break), because it's a full day (more than 4h 00m).",
    'Actual time worked: 9h 30m.',
    'Calculated paid time: 9h 30m (9.50 hours).',
  ]);
  const short = explainEntry({ actual_start: '2026-12-21T09:00:00Z', actual_end: '2026-12-21T12:00:00Z', paid_mins_override: 150 }, null, rules);
  assert.ok(short.includes("No unpaid break: the shift isn't more than 4h 00m."));
  assert.equal(short.at(-1), "Amended by the office to 2h 30m (2.50 hours), which is what's paid.");
  assert.deepEqual(explainEntry({ actual_start: '2026-12-21T09:00:00Z' }, null, rules).length, 1);
});

test('half days (morning or afternoon only) keep their break paid', async () => {
  const { calcEntry, explainEntry } = await import('../shared/hours.js');
  const rules = { default_break_mins: 30, full_day_mins: 240, am_before: '12:00', pm_after: '13:30' };
  const day = (s, e) => ({ actual_start: `2026-12-21T${s}:00Z`, actual_end: `2026-12-21T${e}:00Z` });
  const brk = (s, e) => calcEntry(day(s, e), null, rules).breakMins;
  assert.equal(brk('08:00', '13:00'), 0);    // morning half day, 5 hours
  assert.equal(brk('13:00', '18:00'), 0);    // afternoon half day, 5 hours
  assert.equal(brk('08:00', '18:00'), 30);   // full day
  assert.equal(brk('10:00', '15:00'), 30);   // morning and afternoon, 5 hours
  assert.equal(brk('11:00', '14:00'), 0);    // both sessions but not more than 4 hours
  const plan = { shift_date: '2026-12-21', expected_start: '08:00', expected_end: '13:00', unpaid_break_mins: 30 };
  const c = calcEntry(day('08:00', '13:00'), plan, rules);
  assert.deepEqual([c.paidMins, c.plannedMins, c.halfDay], [300, 300, true]);
  assert.ok(explainEntry(day('13:00', '18:00'), null, rules).some(l => l.startsWith('No unpaid break: a half day')));
});

test('Paid: Actual rounded to the nearest 30 min, never more than the rota', async () => {
  const { calcEntry } = await import('../shared/hours.js');
  const plan = { shift_date: '2026-12-21', expected_start: '09:00:00', expected_end: '15:00:00', unpaid_break_mins: 0 };
  const r = { rounding_mins: 30, count_early_arrival: true };
  const at = (s, e) => calcEntry({ actual_start: `2026-12-21T${s}:00Z`, actual_end: `2026-12-21T${e}:00Z` }, null, r);
  assert.equal(at('09:00', '13:15').paidMins, 240);   // 4h15 → 4h00 (down)
  assert.equal(at('09:00', '13:24').paidMins, 240);   // 4h24 → 4h00 (down)
  assert.equal(at('09:00', '13:25').paidMins, 270);   // 4h25 → 4h30 (up)
  assert.equal(at('09:00', '13:30').paidMins, 270);
  assert.equal(at('09:00', '13:14').actualMins, 254);
  const c = calcEntry({ actual_start: '2026-12-21T08:40:00Z', actual_end: '2026-12-21T15:20:00Z' }, plan, r);
  assert.equal(c.actualMins, 400); assert.equal(c.paidMins, 360); assert.equal(c.capped, true);   // rota 6h (6h40 → 6h30, then the rota)
  const o = calcEntry({ actual_start: '2026-12-21T08:40:00Z', actual_end: '2026-12-21T15:20:00Z', paid_mins_override: 390 }, plan, r);
  assert.equal(o.paidMins, 390); assert.equal(o.amended, true);   // the office's hours still win
});

test('planned hours use the same break rule as paid hours: half days worked as planned show no difference', async () => {
  const { calcEntry, plannedHours } = await import('../shared/hours.js');
  const rules = { rounding_mins: 30, count_early_arrival: false, default_break_mins: 30, full_day_mins: 360, am_before: '12:00', pm_after: '13:30' };
  for (const [s, e, want] of [['08:00', '13:00', 300], ['12:30', '17:00', 270], ['08:00', '18:00', 570]]) {
    const plan = { shift_date: '2026-12-21', expected_start: `${s}:00`, expected_end: `${e}:00`, unpaid_break_mins: 30 };
    const c = calcEntry({ actual_start: `2026-12-21T${s}:00Z`, actual_end: `2026-12-21T${e}:00Z` }, plan, rules);
    assert.equal(plannedHours(plan, rules).mins, want); assert.equal(c.paidMins, want); assert.equal(c.varianceMins, 0);
  }
  assert.equal(plannedHours({ shift_date: '2026-12-21', expected_start: '20:00', expected_end: '02:00', unpaid_break_mins: 15 }).mins, 345);   // overnight, no rules: the rota's break
});

test('Deduct lunch break unticked: no break off the hours worked or the rota, even when the rota has its own', async () => {
  const { calcEntry, plannedHours, explainEntry, rulesFor } = await import('../shared/hours.js');
  const base = { rounding_mins: 30, default_break_mins: 30, full_day_mins: 360, am_before: '12:00', pm_after: '13:30' };
  const plan = { shift_date: '2026-12-21', expected_start: '08:00:00', expected_end: '18:00:00', unpaid_break_mins: 45 };
  const e = { actual_start: '2026-12-21T08:00:00Z', actual_end: '2026-12-21T18:00:00Z' };
  const off = rulesFor(base, { deduct_break: false });
  const c = calcEntry(e, plan, off);
  assert.deepEqual([c.breakMins, c.paidMins, c.plannedMins, c.varianceMins, c.capped], [0, 600, 600, 0, false]);
  assert.equal(plannedHours(plan, off).mins, 600);
  assert.equal(calcEntry(e, null, off).paidMins, 600);
  assert.ok(explainEntry(e, plan, off).some(l => l.includes('Deduct lunch break is switched off')));
  for (const who of [{ deduct_break: true }, {}, undefined]) assert.equal(calcEntry(e, null, rulesFor(base, who)).paidMins, 570);   // ticked, or not loaded: as before
  assert.equal(base.no_break, undefined);
});

test('whole months, a month at a time', async () => {
  const { monthRange, rangeLabel } = await import('../shared/hours.js');
  assert.deepEqual(monthRange('2026-12-24'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(monthRange('2026-12-31', 1), { from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual(monthRange('2027-01-31', 1), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(monthRange('2027-01-15', -1), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(monthRange('2028-02-10'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(monthRange('2026-03-29', 1), { from: '2026-04-01', to: '2026-04-30' });   // the clocks change
  assert.equal(rangeLabel('2026-12-01', '2026-12-31'), 'December 2026');
  assert.equal(rangeLabel('2026-12-21', '2026-12-24'), '21 Dec 2026 to 24 Dec 2026');
  assert.equal(rangeLabel('2026-11-01', '2026-12-31'), '1 Nov 2026 to 31 Dec 2026');
});
