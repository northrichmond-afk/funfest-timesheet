import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payeeStaff, payeeOf, isTransfer, bankStaffCost, clubBankDays, withBankCost } from '../shared/bankstaff.js';
import { pnlRows } from '../shared/pnl.js';

const staff = [{ id: 'a', name: 'Annabel Testerton', site_ids: ['v1'] }, { id: 'b', name: 'Priyanka Sampleson', site_ids: ['v1', 'v2'] },
  { id: 'c', name: 'Rob Aamer', site_ids: ['v2'] }, { id: 'd', name: 'Nuz Example' }, { id: 'e', name: 'Mo Sampleson' }, { id: 'f', name: 'Mary J Ann Testwell' }, { id: 'g', name: 'Kit Foo' }];
const sites = [{ id: 'v1', club_slug: 'x' }, { id: 'v2', club_slug: 'y' }];
const who = d => payeeStaff(d, staff)?.id || null;

test('payeeStaff: names as the bank writes them', () => {
  assert.equal(who('Annabel Testert Fun Fest'), 'a');            // cut short
  assert.equal(who('Annabel · Apr 2026'), 'a');
  assert.equal(who('Annabel T FunFest May26'), 'a');
  assert.equal(who('Mrs Priyanka Sampleson · Feb 2026'), 'b');
  assert.equal(who('Priya Sampleson · Apr 2026'), 'b');          // short first name
  assert.equal(who('HSBC Sampleson Priyanka Salary'), 'b');
  assert.equal(who('Rob Amer FunFest'), 'c');                    // a letter out
  assert.equal(who('Nusrat K Example Fun Fest'), 'd');
  assert.equal(who('Mary Ann Testwell · Feb2026'), 'f');         // Mary isn't March
  assert.equal(who('Kit Foo · Apr 2026'), 'g');                  // a short surname
  assert.equal(who('HSBC Sampleson Fuel'), null);                // a surname alone isn't enough
  assert.equal(who('Annabel Otherwise Refund'), null);           // someone else with the same first name
  assert.equal(who('Zara Sampleson Fun Fest'), null);
  assert.equal(who('Fun Fest Franchising Invoice 12'), null);
});

test('payeeOf and isTransfer', () => {
  assert.equal(payeeOf({ description: 'HMRC SDDS FIRST PAYMENT' }).key, 'hmrc');
  assert.equal(payeeOf({ description: 'Zara Other FunFest Inv 4' }, staff).key, payeeOf({ description: 'Zara Other · Fun Fest Invoice 8' }, staff).key);
  assert.equal(isTransfer({ amount: -5, type: 'BP' }), true); assert.equal(isTransfer({ amount: -5, type: 'Bill Payment' }), true);
  assert.equal(isTransfer({ amount: -5, type: 'VIS' }), false); assert.equal(isTransfer({ amount: 5, type: 'BP' }), false);
});

const pay = (date, amount, description, type = 'BP') => ({ date, amount: -amount, description, type });
const base = { staff, sites, clubs: [{ slug: 'x' }, { slug: 'y', since: '2026-07-22' }] };
const days = [{ site: 'x', day: '2026-07-21', sessions: 10 }, { site: 'x', day: '2026-07-22', sessions: 10 }, { site: 'y', day: '2026-07-21', sessions: 10 }, { site: 'y', day: '2026-07-22', sessions: 30 }];
const sums = (r, club) => clubBankDays(r.payees, club, '2026-01-01', '2026-12-31');

test('pay counts on the club days it was for, at the person’s club', () => {
  const r = bankStaffCost({ ...base, days, tx: [pay('2026-08-01', 100, 'Annabel Testerton Fun Fest')] });
  assert.deepEqual(sums(r, 'x').days, { '2026-07-21': 50, '2026-07-22': 50 });
  assert.equal(sums(r, 'y').total, 0);
  assert.equal(clubBankDays(r.payees, 'x', '2026-08-01', '2026-08-31').total, 0);
});

test('someone at both clubs is shared by sessions booked, never on days before the business ran a club', () => {
  const r = bankStaffCost({ ...base, days, tx: [pay('2026-08-01', 100, 'Priyanka Sampleson')] });
  assert.deepEqual(sums(r, 'x').days, { '2026-07-21': 20, '2026-07-22': 20 });
  assert.deepEqual(sums(r, 'y').days, { '2026-07-22': 60 });
});

test('only days since the last payment; none = the payment’s own date', () => {
  const r = bankStaffCost({ ...base, days, tx: [pay('2026-07-21', 10, 'Annabel Testerton'), pay('2026-08-01', 100, 'Annabel Testerton'), pay('2026-08-02', 5, 'Annabel Testerton')] });
  assert.deepEqual(sums(r, 'x').days, { '2026-07-21': 10, '2026-07-22': 100, '2026-08-02': 5 });
  const early = bankStaffCost({ ...base, days: [], tx: [pay('2026-06-29', 90, 'Priyanka Sampleson')] });
  assert.equal(sums(early, 'x').total, 90); assert.equal(sums(early, 'y').total, 0);
});

test('rules: a payee ticked, unticked or given a club; HMRC counts by itself', () => {
  const tx = [pay('2026-08-01', 40, 'Zara Other FunFest Inv 4'), pay('2026-08-01', 100, 'Priyanka Sampleson'), pay('2026-08-03', 80, 'HMRC SDDS', 'DD')];
  const zk = payeeOf(tx[0], staff).key;
  const plain = bankStaffCost({ ...base, days, tx });
  assert.deepEqual(plain.payees.map(p => p.counts), [false, true, true]);
  const r = bankStaffCost({ ...base, days, tx, rules: [{ payee: zk, counts: true, club: 'y' }, { payee: 'staff:b', counts: true, club: 'x' }, { payee: 'hmrc', counts: false }] });
  assert.equal(sums(r, 'y').total, 40); assert.equal(sums(r, 'x').total, 100);
  assert.equal(sums(r, 'y').byPayee.get(zk), 40);
});

test('everything counted is shared out in full, and Timesheets take over from their first day', () => {
  const r = bankStaffCost({ ...base, days, tx: [pay('2026-08-01', 333.33, 'Priyanka Sampleson'), pay('2026-08-03', 77.77, 'HMRC SDDS', 'DD')] });
  assert.equal(+(sums(r, 'x').total + sums(r, 'y').total).toFixed(2), 411.1);
  const b = clubBankDays(r.payees, 'x', '2026-07-01', '2026-07-31', '2026-07-22');
  assert.deepEqual(Object.keys(b.days), ['2026-07-21']);
  const s = withBankCost({ '2026-07-22': { cost: 90, mins: 450, noRate: 0 } }, b.days);
  assert.equal(s['2026-07-22'].cost, 90); assert.equal(s['2026-07-21'].cost, s['2026-07-21'].bank);
  const { rows, total } = pnlRows({ '2026-07-21': 500 }, s);
  assert.equal(rows[0].bank, s['2026-07-21'].bank); assert.equal(total.bank, rows[0].bank); assert.equal(total.staff, +(90 + rows[0].bank).toFixed(2));
});
