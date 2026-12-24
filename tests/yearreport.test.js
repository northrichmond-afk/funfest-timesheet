import { test } from 'node:test';
import assert from 'node:assert/strict';
import { termOf, yearLabel, schoolYear, NOT_KNOWN, attendedDays, yearReport, yearsIn } from '../shared/yearreport.js';

test('days go to the right term and school year', () => {
  assert.deepEqual(termOf('2026-10-26'), { year: 2026, term: 'oct' });
  assert.deepEqual(termOf('2024-11-01'), { year: 2024, term: 'oct' });
  assert.deepEqual(termOf('2026-12-21'), { year: 2026, term: 'xmas' });
  assert.deepEqual(termOf('2027-01-04'), { year: 2026, term: 'xmas' });
  assert.deepEqual(termOf('2026-02-16'), { year: 2025, term: 'feb' });
  assert.deepEqual(termOf('2026-03-30'), { year: 2025, term: 'easter' });
  assert.deepEqual(termOf('2025-04-17'), { year: 2024, term: 'easter' });
  assert.deepEqual(termOf('2026-05-26'), { year: 2025, term: 'may' });
  assert.deepEqual(termOf('2026-08-28'), { year: 2025, term: 'summer' });
  assert.deepEqual(termOf('2026-09-02'), { year: 2025, term: 'summer' });
  assert.equal(yearLabel(2026), '2026/27'); assert.equal(yearLabel(1999), '1999/00');
});

test('school year from the date of birth (31 August cut-off)', () => {
  assert.equal(schoolYear('2022-08-31', 2026), 'Reception');
  assert.equal(schoolYear('2022-09-01', 2026), 'Nursery');
  assert.equal(schoolYear('2021-08-31', 2026), 'Year 1');
  assert.equal(schoolYear('2016-01-10', 2026), 'Year 6');
  assert.equal(schoolYear('', 2026), NOT_KNOWN); assert.equal(schoolYear('2026-01-01', 2026), NOT_KNOWN);
});

const orders = [{ order_id: 1, status: 'completed', email: 'pat@example.com' }, { order_id: 2, status: 'cancelled', email: 'x@example.com' }, { order_id: 3, status: 'processing', email: 'Pat@example.com' }, { order_id: 4, status: 'completed', email: 'lee@example.com' }];
const L = (order_id, day, child, child_id, timetable, refunded = false) => ({ order_id, day, child, child_id, timetable, refunded });
const lines = [
  L(1, '2026-10-26', 'Amy Example', 'a1', '3-4 Years'), L(1, '2026-10-27', 'Amy Example', 'a1', '3-4 Years'),
  L(3, '2026-12-21', 'amy  example', 'a2', '5-7 Years'),          // added again on the booking site: same child
  L(4, '2026-10-26', 'Ben Example', 'b1', '8-12 Years'), L(4, '2026-12-21', 'Ben Example', 'b1', '8-12 Years'),
  L(4, '2026-12-21', 'Cat Example', 'c1', '5-7 Years'),
  L(2, '2026-10-26', 'Gone Example', 'g1', '5-7 Years'), L(4, '2026-10-26', 'Refunded Example', 'r1', '5-7 Years', true),
  L(4, '2027-02-15', 'Ben Example', 'b1', '8-12 Years'),          // still to come
  L(4, '2025-08-04', 'Ben Example', 'b1', '5-7 Years'),
];
const attendance = [
  { day: '2026-12-21', child_key: 'a2', arrived_at: 'x' }, { day: '2026-12-21', child_key: 'b1', absent_at: 'x' },
  { day: '2026-10-26', child_key: 'b1', absent_at: 'x' },
];
const details = [{ child_key: 'a1', date_of_birth: '2021-10-01' }];
const got = attendedDays({ lines, orders, attendance, details, today: '2026-12-24' });

test('attended: signed in when the register was used, booked before that; never the future', () => {
  assert.deepEqual(got.days, { register: 1, booked: 3 });
  assert.equal(got.rows.filter(r => r.day === '2026-12-21').length, 1);   // Ben absent, Cat never signed in
  assert.ok(!got.rows.some(r => r.day > '2026-12-24'));
  // 26 Oct: nobody was signed in, only Ben marked absent → by booking, less Ben
  const few = attendedDays({ lines: [...lines, L(4, '2026-10-26', 'Dan Example', 'd1', '5-7 Years')], orders, attendance, details, today: '2026-12-24' });
  assert.equal(few.rows.filter(r => r.day === '2026-10-26').length, 2);   // Amy and Dan by booking, Ben marked absent
});

test('by term: each child once, in the group they were last in, and the groups add up', () => {
  const r = yearReport(got.rows, { view: 'term', year: 2026 });
  assert.deepEqual(r.cols.map(c => c.label).slice(0, 2), ['October half-term', 'Christmas']);
  assert.equal(r.totals.at(-1), 1);                       // Amy under both ids is one child
  assert.deepEqual(r.groups.map(g => [g.group, g.counts[0], g.counts[1], g.counts.at(-1)]), [['3-4 Years', 1, 0, 0], ['5-7 Years', 0, 1, 1]]);
  r.totals.forEach((t, i) => assert.equal(t, r.groups.reduce((s, g) => s + g.counts[i], 0)));
});

test('by year and by school year group', () => {
  assert.deepEqual(yearsIn(got.rows), [2026, 2024]);
  const y = yearReport(got.rows, { view: 'year' });
  assert.deepEqual(y.cols.map(c => c.label), ['2024/25', '2026/27']); assert.deepEqual(y.totals, [1, 1]);
  const s = yearReport(got.rows, { view: 'year', by: 'school' });
  assert.deepEqual(s.groups.map(g => g.group), ['Reception', NOT_KNOWN]);   // Amy, 4 on 31 Aug 2026; Ben has no date of birth
});
