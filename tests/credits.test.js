import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balances, creditUses, suggestUse, creditText, usedValue } from '../shared/credits.js';
import { reconcile } from '../shared/recon.js';

const E = [
  { parent_email: 'Sam@Example.com', parent_name: 'Sam Stone', kind: 'given', gbp: 30, days: 0, given_on: '2026-06-01' },
  { parent_email: 'sam@example.com', kind: 'given', gbp: 0, days: 2, given_on: '2026-07-01', children: 'Max' },
  { parent_email: 'sam@example.com', kind: 'used', gbp: 10, days: 1, day_value: 40, site: 'hounslow', order_id: 501, given_on: '2026-08-01' },
  { parent_email: 'sam@example.com', kind: 'given', gbp: 99, days: 0, given_on: '2026-09-01', review: true },   // not checked yet
  { parent_email: 'alex@example.com', kind: 'given', gbp: 15, days: 0, given_on: '2026-05-01' },
  { parent_email: 'alex@example.com', kind: 'cancelled', gbp: 15, days: 0, given_on: '2026-05-02' },
];

test('credits: balance per parent in £ and days; unchecked email finds and cancelled credit left out', () => {
  const b = balances(E);
  const sam = b.find(x => x.email === 'sam@example.com');
  assert.deepEqual([sam.gbp, sam.days, sam.name, sam.children, sam.lastGiven], [20, 1, 'Sam Stone', 'Max', '2026-07-01']);
  assert.equal(sam.entries.length, 3);
  assert.deepEqual([b[0].email, b[1].email], ['sam@example.com', 'alex@example.com']);
  assert.equal(b.find(x => x.email === 'alex@example.com').gbp, 0);
  assert.equal(creditText(sam), '£20.00 and 1 day');
  assert.equal(creditText({ gbp: 0, days: 3 }), '3 days');
  assert.equal(creditText({}), 'none');
});

test('credits: what is used against each order, and what to suggest', () => {
  assert.deepEqual(creditUses(E).map(u => [u.site, u.order_id, u.amount]), [['hounslow', 501, 50]]);
  assert.equal(usedValue({ gbp: 5, days: 2, day_value: 40 }), 85);
  // £ first, then whole days; the last day only up to what is owed
  assert.deepEqual(suggestUse({ gbp: 20, days: 3 }, 100, 40), { gbp: 20, days: 2, dayValue: 40, total: 100 });
  assert.deepEqual(suggestUse({ gbp: 0, days: 3 }, 60, 40), { gbp: 0, days: 2, dayValue: 30, total: 60 });
  assert.deepEqual(suggestUse({ gbp: 50, days: 0 }, 24, 40), { gbp: 24, days: 0, dayValue: 40, total: 24 });
  assert.deepEqual(suggestUse({ gbp: 0, days: 1 }, 120, 40), { gbp: 0, days: 1, dayValue: 40, total: 40 });
});

test('reconcile: credit used against an order counts towards it (paid by credit, or part paid)', () => {
  const ord = (id, total) => ({ site: 'hounslow', order_id: id, number: String(id), status: 'processing', created_at: '2026-03-01T10:00:00Z', total, refunded: 0, parent: 'Sam Stone' });
  const r = reconcile({ orders: [ord(501, 50), ord(502, 120), ord(503, 40)], creditUses: [{ site: 'hounslow', order_id: 501, amount: 50 }, { site: 'hounslow', order_id: 502, amount: 40 }] },
    { from: '2026-01-01', graceDays: 14, today: '2026-03-05' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, [x.status, x.credit]]));
  assert.deepEqual(st, { 501: ['credit', 50], 502: ['part', 40], 503: ['pending', 0] });
  assert.equal(r.totals.credit, 90);
  assert.equal(r.totals.received, 0);
});

test('reconcile: an order flagged unpaid is owed even when the website shows Pending payment', () => {
  const o = { site: 'northrichmond', order_id: 700, number: '700', status: 'pending', created_at: '2026-03-01T10:00:00Z', total: 40, refunded: 0 };
  const run = overrides => reconcile({ orders: [o], overrides }, { from: '2026-01-01', graceDays: 14, today: '2026-03-05' }).rows[0].status;
  assert.equal(run([]), 'notdue');
  assert.equal(run([{ site: 'northrichmond', order_id: 700, status: 'unpaid' }]), 'pending');
});

import { creditForOrder } from '../shared/credits.js';

test('credits: found for an order by the parent\'s email, or by their name when only one parent matches', () => {
  const list = balances([
    { parent_email: 'sam@example.com', parent_name: 'Sam Stone', kind: 'given', gbp: 20, given_on: '2026-06-01' },
    { parent_email: 'old@example.com', parent_name: 'Alex Lee', kind: 'given', days: 1, given_on: '2026-06-01' },
    { parent_email: 'jo1@example.com', parent_name: 'Jo Park', kind: 'given', gbp: 5, given_on: '2026-06-01' },
    { parent_email: 'jo2@example.com', parent_name: 'Jo Park', kind: 'given', gbp: 5, given_on: '2026-06-01' },
    { parent_email: 'used@example.com', parent_name: 'Kim Bell', kind: 'given', gbp: 10, given_on: '2026-06-01' },
    { parent_email: 'used@example.com', kind: 'used', gbp: 10, given_on: '2026-06-02', site: 's', order_id: 1 },
  ]);
  assert.equal(creditForOrder({ email: 'SAM@example.com', parent: 'Someone' }, list).email, 'sam@example.com');
  assert.equal(creditForOrder({ email: 'new@example.com', parent: 'alex  LEE' }, list).email, 'old@example.com');
  assert.equal(creditForOrder({ email: 'x@example.com', parent: 'Jo Park' }, list), null);   // two parents called Jo Park
  assert.equal(creditForOrder({ email: 'used@example.com', parent: 'Kim Bell' }, list), null);   // credit all used
});

test('cancellation credit: days booked and credit given for an order', async () => {
  const { orderCreditDays, creditGivenForOrder, creditUses } = await import('../shared/credits.js');
  const lines = [
    { child: 'Amy', day: '2027-02-15', slot: 'AM' }, { child: 'Amy', day: '2027-02-15', slot: 'PM' },
    { child: 'Amy', day: '2027-02-16', slot: 'AM' }, { child: 'Ben', day: '2027-02-15', slot: 'AM' },
    { child: 'Ben', day: '2027-02-15', slot: 'PM', refunded: true }, { child: 'Amy', day: '2027-02-15', slot: 'AM' },
  ];
  assert.equal(orderCreditDays(lines), 2);   // Amy 1.5 days, Ben 0.5 (refunded PM and the repeated line left out)
  const entries = [
    { kind: 'given', site: 'nr', order_id: 101, gbp: 50, days: 0 },
    { kind: 'given', site: 'nr', order_id: 101, gbp: 0, days: 1 },
    { kind: 'given', site: 'nr', order_id: 102, gbp: 9, review: true },
    { kind: 'used', site: 'nr', order_id: 101, gbp: 20 },
  ];
  const g = creditGivenForOrder(entries, 'nr', 101);
  assert.deepEqual([g.gbp, g.days, g.rows.length], [50, 1, 2]);
  assert.equal(creditGivenForOrder(entries, 'nr', 102), null);
  assert.deepEqual(creditUses(entries).map(u => [u.order_id, u.amount]), [[101, 20]]);   // a given row on an order doesn't count as paying it
});
