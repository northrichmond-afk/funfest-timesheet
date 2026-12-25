import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revenueByDay, staffCostByDay, rentByDay, pnlRows, lineWeight } from '../shared/pnl.js';

test('revenueByDay: an order is spread over its days by session (AM / PM half, all day whole)', () => {
  assert.equal(lineWeight({ slot: 'AM' }), 1); assert.equal(lineWeight({ slot: '' }), 2);
  const orders = [{ order_id: 1, total: 120, refunded: 0, status: 'completed' }, { order_id: 2, total: 50, refunded: 10, status: 'processing' },
    { order_id: 3, total: 99, status: 'cancelled' }];
  const lines = [{ order_id: 1, day: '2026-12-21', slot: 'AM' }, { order_id: 1, day: '2026-12-21', slot: 'PM' }, { order_id: 1, day: '2026-12-22', slot: '' },
    { order_id: 2, day: '2026-12-22', slot: 'AM' }, { order_id: 2, day: '2026-12-23', slot: 'AM', refunded: true }, { order_id: 3, day: '2026-12-21', slot: 'AM' }];
  assert.deepEqual(revenueByDay(orders, lines), { '2026-12-21': 60, '2026-12-22': 100 });
});

test('staffCostByDay, rentByDay and pnlRows', () => {
  const s = staffCostByDay([{ day: 'd1', paidMins: 450, rate: 12 }, { day: 'd1', paidMins: 60, rate: null }]);
  assert.deepEqual(s, { d1: { cost: 90, mins: 510, noRate: 1 } });
  const r = rentByDay(['d1', 'd2'], [{ id: 'v', rent_per_day: 87.5 }, { id: 'w', rent_per_day: null }], [{ site_id: 'v', day: 'd2', classrooms: 2 }]);
  assert.deepEqual(r, { d1: { rent: 87.5, rooms: 1 }, d2: { rent: 175, rooms: 2 } });
  const p = pnlRows({ d1: 300, d2: 100 }, s, r);
  assert.deepEqual(p.rows.map(x => [x.day, x.profit]), [['d1', 122.5], ['d2', -75]]);
  assert.equal(p.total.profit, 47.5); assert.equal(p.total.noRate, 1);
});

test('franchise fees: 10% + 2% levy + 20% VAT matches the franchisor invoice', async () => {
  const { franchiseFeesOn, pnlRows } = await import('../shared/pnl.js');
  const f = franchiseFeesOn(6888, { feePct: 10, levyPct: 2, vatPct: 20 });
  assert.deepEqual(f, { fee: 688.8, levy: 137.76, vat: 165.31, total: 991.87 });
  const { total, rows } = pnlRows({ '2026-10-27': 3444, '2026-10-28': 3444 }, {}, {}, { feePct: 10, levyPct: 2, vatPct: 20 });
  assert.equal(total.fees, 991.87);
  assert.equal(total.profit, 6888 - 991.87);
  assert.equal(rows[0].fees, 495.94);
  assert.equal(pnlRows({ d: 100 }, {}, {}).total.fees, 0);
});

test('cardFeesByDay: PonchoPay fees spread over the order’s days and taken off profit', async () => {
  const { cardFeesByDay, pnlRows } = await import('../shared/pnl.js');
  const lines = [{ order_id: 1, day: 'a', slot: 'AM' }, { order_id: 1, day: 'b', slot: '' }, { order_id: 2, day: 'b', slot: '', refunded: true }];
  const fees = cardFeesByDay([{ order_id: 1, subsidies: [{ fee: 0.3 }, { fee: 0.6 }] }, { order_id: 2, subsidies: [{ fee: 5 }] }], lines);
  assert.deepEqual(fees, { a: 0.3, b: 0.6 });
  const { total } = pnlRows({ a: 50, b: 100 }, {}, {}, null, fees);
  assert.equal(total.card, 0.9);
  assert.equal(total.profit, 149.1);
});

test('an order over two months counts its share in each; a club taken over counts from that day', async () => {
  const { daysIn, pnlStart, revenueByDay } = await import('../shared/pnl.js');
  const lines = [{ order_id: 1, day: '2026-07-21', slot: '' }, { order_id: 1, day: '2026-07-31', slot: '' }, { order_id: 1, day: '2026-08-03', slot: '' }];
  const all = revenueByDay([{ order_id: 1, total: 90, status: 'completed' }], lines);
  assert.deepEqual(daysIn(all, '2026-07-01', '2026-07-31'), { '2026-07-21': 30, '2026-07-31': 30 });
  assert.deepEqual(daysIn(all, '2026-08-01', '2026-08-31'), { '2026-08-03': 30 });
  assert.equal(pnlStart('2026-07-01', '2026-07-22'), '2026-07-22'); assert.equal(pnlStart('2026-08-01', '2026-07-22'), '2026-08-01'); assert.equal(pnlStart('2026-07-01', ''), '2026-07-01');
  assert.deepEqual(daysIn(all, pnlStart('2026-07-01', '2026-07-22'), '2026-07-31'), { '2026-07-31': 30 });
});
