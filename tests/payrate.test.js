import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateList, rateOn, ratesIn, nextStart, addRate, fixRate, dropRate, payByRate, holidayPence, rateText, salaryMonths, salaryPart, salaryPayDate, payDayText } from '../shared/payrate.js';

const kay = { hourly_rate: 10.85, rate_changes: [{ from: '2027-04-01', rate: 13 }, { from: '2027-01-01', rate: 12.71 }] };   // saved in any order

test('each day has the rate that had started by then', () => {
  assert.deepEqual(['2020-01-01', '2026-12-31', '2027-01-01', '2027-03-31', '2027-04-01', '2030-01-01'].map(d => rateOn(kay, d)), [10.85, 10.85, 12.71, 12.71, 13, 13]);
  assert.deepEqual(rateList(kay).map(r => [r.from, r.to, r.rate]), [[null, '2026-12-31', 10.85], ['2027-01-01', '2027-03-31', 12.71], ['2027-04-01', null, 13]]);
  assert.deepEqual(ratesIn(kay, '2026-12-01', '2026-12-31'), [10.85]); assert.deepEqual(ratesIn(kay, '2027-01-01', '2027-01-31'), [12.71]);
  assert.deepEqual(ratesIn(kay, '2026-12-15', '2027-04-01'), [10.85, 12.71, 13]);
});
test('one rate, as text or not, and no rate', () => {
  for (const p of [{ hourly_rate: '14.00' }, { hourly_rate: 14, rate_changes: [] }, { hourly_rate: 14, rate_changes: null }]) assert.equal(rateOn(p, '2026-12-25'), 14);
  for (const p of [{ hourly_rate: null }, { hourly_rate: '' }, {}, null, undefined]) { assert.equal(rateOn(p, '2026-12-25'), null); assert.deepEqual(rateList(p), []); assert.equal(rateText(p, '2026-12-25'), ''); }
});
test('a pay rise leaves the days before it alone', () => {
  const p = { hourly_rate: 10.85, rate_changes: [] }, up = addRate(p, 12.71, '2027-01-01', { by: 'Test Admin', at: 'now' });
  assert.deepEqual(up, { hourly_rate: 10.85, rate_changes: [{ from: '2027-01-01', rate: 12.71, by: 'Test Admin', at: 'now' }] });
  assert.equal(rateOn(up, '2026-12-31'), 10.85); assert.equal(rateOn(up, '2027-01-01'), 12.71); assert.deepEqual(p.rate_changes, []);
  assert.deepEqual(addRate(up, 13, '2027-01-01').rate_changes, [{ from: '2027-01-01', rate: 13 }]);                      // the same day again: replaced
  assert.deepEqual(addRate(up, 10.85, '2027-01-01').rate_changes, []);                                                   // back to the old rate: no change
  assert.deepEqual(addRate(up, 11, '2026-06-01').rate_changes.map(c => c.from), ['2026-06-01', '2027-01-01']);
  assert.deepEqual(addRate({ hourly_rate: null }, 12, '2027-01-01'), { hourly_rate: 12, rate_changes: [] });             // a first rate covers every shift
});
test('a mistake is put right for the days it covers only', () => {
  assert.deepEqual(rateList(fixRate(kay, 11, '2026-12-25')).map(r => r.rate), [11, 12.71, 13]);
  assert.deepEqual(rateList(fixRate(kay, 12.8, '2027-02-01')).map(r => r.rate), [10.85, 12.8, 13]);
  assert.deepEqual(fixRate({ hourly_rate: 10, rate_changes: [{ from: '2027-01-01', rate: 12 }] }, 12, '2026-12-25'), { hourly_rate: 12, rate_changes: [] });
  assert.deepEqual(fixRate(kay, null, '2026-12-25'), { hourly_rate: null, rate_changes: [] });
  assert.deepEqual(rateList(dropRate(kay, '2027-01-01')).map(r => [r.from, r.rate]), [[null, 10.85], ['2027-04-01', 13]]);
});
test('a new rate usually starts on the 1st', () => {
  assert.deepEqual(['2026-12-25', '2027-01-01', '2027-01-02', '2027-01-31', '2026-09-30'].map(nextStart), ['2027-01-01', '2027-01-01', '2027-02-01', '2027-02-01', '2026-10-01']);
});
test('pay is in whole pence, each rate on its own', () => {
  assert.deepEqual(payByRate(kay, [{ day: '2027-01-04', mins: 600 }, { day: '2026-12-21', mins: 450 }, { day: '2026-12-22', mins: 0 }, { day: '2027-01-05', mins: 30 }]),
    [{ rate: 10.85, mins: 450, pence: 8138 }, { rate: 12.71, mins: 630, pence: 13346 }]);
  assert.deepEqual(payByRate({}, [{ day: '2026-12-21', mins: 60 }]), [{ rate: 0, mins: 60, pence: 0 }]); assert.deepEqual(payByRate(kay, []), []);
  assert.equal(holidayPence(140000, 12.07), 16898); assert.equal(holidayPence(8138, 0), 0);
});
test('rates in words', () => {
  assert.equal(rateText(kay, '2026-12-25'), '£10.85, then £12.71 from 1 Jan 2027, then £13.00 from 1 Apr 2027');
  assert.equal(rateText(kay, '2027-04-01', ' an hour'), '£13.00 an hour');
});
test('a salary counts by whole months that have started, while they work here', () => {
  const n = (from, to, x = {}, today = '2026-12-25') => salaryMonths(x, from, to, today);
  assert.equal(n('2026-12-01', '2026-12-31'), 1); assert.equal(n('2026-10-01', '2026-12-31'), 3); assert.equal(n('2026-11-15', '2027-01-31'), 2);
  assert.equal(n('2026-12-21', '2026-12-24'), 0); assert.equal(n('2026-12-15', '2026-12-31'), 1); assert.equal(n('2027-01-01', '2027-01-31'), 0);
  assert.equal(n('2026-10-01', '2026-12-31', { start_date: '2026-11-20' }), 2); assert.equal(n('2026-10-01', '2026-12-31', { leaving_date: '2026-10-05' }), 1);
});
test('part of a month on a salary is noticed, so they stay listed', () => {
  const n = (from, to, x = {}, today = '2026-12-25') => salaryPart(x, from, to, today);
  assert.equal(n('2026-12-01', '2026-12-31'), false); assert.equal(n('2026-10-01', '2026-12-31'), false); assert.equal(n('2027-01-01', '2027-01-15'), false);
  assert.equal(n('2026-12-01', '2026-12-25'), true); assert.equal(n('2026-12-21', '2026-12-31'), false); assert.equal(n('2026-11-01', '2026-12-25'), true); assert.equal(n('2026-11-15', '2026-12-31'), false);
  assert.equal(n('2026-12-01', '2026-12-25', { start_date: '2026-12-28' }), false); assert.equal(n('2026-12-10', '2026-12-25', { leaving_date: '2026-12-05' }), false);
});
test('a salary counts when its pay date is one of the days', () => {
  const p = { pay_day: '25' }, n = (from, to, today = '2026-12-25') => [salaryMonths(p, from, to, today), salaryPart(p, from, to, today)];
  assert.deepEqual(n('2026-12-01', '2026-12-25'), [1, false]); assert.deepEqual(n('2026-12-01', '2026-12-31'), [1, false]); assert.deepEqual(n('2026-12-25', '2026-12-25'), [1, false]);
  assert.deepEqual(n('2026-12-01', '2026-12-24'), [0, true]); assert.deepEqual(n('2026-12-26', '2026-12-31'), [0, true]); assert.deepEqual(n('2026-11-01', '2026-12-24'), [1, true]);
  assert.deepEqual(n('2026-12-01', '2027-01-31'), [1, false]); assert.deepEqual(n('2027-01-01', '2027-01-31'), [0, false]);                                            // January hasn't started
  assert.deepEqual([salaryPayDate('2027-02', 30), salaryPayDate('2026-12', 'last'), salaryPayDate('2026-12'), salaryPayDate('2026-12', 25)], ['2027-02-28', '2026-12-31', '2026-12-31', '2026-12-25']);
  assert.deepEqual([1, 2, 3, 11, 12, 13, 21, 22, 25, 31, 'last', undefined].map(payDayText).map(t => t.replace('the ', '')), ['1st', '2nd', '3rd', '11th', '12th', '13th', '21st', '22nd', '25th', 'last day of the month', 'last day of the month', 'last day of the month']);
});
