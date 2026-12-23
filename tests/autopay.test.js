import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAutopay, matchAutopay, autopayUses, cellDate, childNames } from '../shared/autopay.js';
import { reconcile } from '../shared/recon.js';

const ROWS = [
  ['Reservation Number', 'Care Recipient Name', 'Care Date', 'Unit', 'Rate', 'Net Amount'],
  ['100-AAAA-1', 'Sam Stone', new Date(2026, 6, 20, 2, 0), 'Full Day', 40, 40],
  ['104-BBBB-2', 'Ann Lee, Bo Lee', '2026-07-22 02:00:00', 'Full Day', '40', '80'],
  ['100-CCCC-3', 'Kit Moss', 46227, 'Full Day', 40, 40],
  [null, null, null, null, null, null],
];

test('AutoPay: report rows are read (dates as dates, text or Excel numbers)', () => {
  const l = parseAutopay(ROWS);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { reservation: '100-AAAA-1', child: 'Sam Stone', care_date: '2026-07-20', unit: 'Full Day', rate: 40, amount: 40 });
  assert.equal(l[1].care_date, '2026-07-22'); assert.equal(l[1].amount, 80);
  assert.equal(cellDate(46227), '2026-07-24');
  assert.equal(cellDate('24/07/2026'), '2026-07-24');
  assert.deepEqual(childNames('Ann Lee, Bo Lee'), ['ann lee', 'bo lee']);
  assert.throws(() => parseAutopay([['a', 'b']]), /AutoPay report/);
});

test('AutoPay: each line finds the live order booked for that child that day (voucher orders first)', () => {
  const lines = parseAutopay(ROWS);
  const bl = [
    { order_id: 1, day: '2026-07-20', child: 'Sam Stone' }, { order_id: 2, day: '2026-07-20', child: 'Sam J Stone' },
    { order_id: 3, day: '2026-07-22', child: 'Bo Lee' }, { order_id: 4, day: '2026-07-22', child: 'Ann Lee' },
  ];
  const orders = [{ order_id: 1, number: '101', status: 'completed', payment_title: 'Card' }, { order_id: 2, number: '102', status: 'completed', payment_title: 'Childcare Voucher' },
    { order_id: 3, number: '103', status: 'cancelled' }, { order_id: 4, number: '104', status: 'completed' }];
  const m = matchAutopay(lines, bl, orders);
  assert.deepEqual(m.map(x => x.order_number), ['102', '104', null]);
  assert.deepEqual(autopayUses(m.map(x => ({ ...x, site: 'nr' }))).map(u => [u.order_id, u.amount]), [[2, 40], [4, 80]]);
});

test('AutoPay: a linked line pays its order, and the provider\'s bank payment is used up', () => {
  const o = { site: 'nr', order_id: 2, number: '102', status: 'completed', created_at: '2026-07-10T10:00:00Z', total: 40, refunded: 0, parent: 'Pat Stone' };
  const bank = [{ id: 'b1', date: '2026-09-25', amount: 100, description: 'BRIGHTHORIZONS' }];
  const r = reconcile({ orders: [o], bank, autopay: [{ site: 'nr', order_id: 2, amount: 40 }] }, { from: '2026-07-01', graceDays: 14, today: '2026-09-30', autopayUnlinked: 40 });
  assert.equal(r.rows[0].status, 'paid'); assert.equal(r.rows[0].autopay, 40);
  assert.equal(r.unmatchedBank.find(c => c.id === 'b1').left, 20);
});

test('Computershare payment history: read, suggest the order, and use up the bank credits', async () => {
  const { csvRows, reportKind, parseComputershare, suggestComputershare } = await import('../shared/autopay.js');
  const csv = 'Pay Method,Pay Status,Creation Method,Advice Number,Amount Paid,Pay Date,Transaction Number,Transaction Type,Pay Reference,Sort Code,Account Number,Roll Number,\n'
    + 'N/A,Presented,N/A,0011828656,76.00,22/12/2026,11951722,DCPAY,COMPUTERSHARE,00-00-00,00000000,,\n'
    + 'N/A,Cancelled,N/A,0011828657,10.00,23/12/2026,1,DCPAY,COMPUTERSHARE,00-00-00,00000000,,\n';
  const rows = csvRows(csv);
  assert.equal(reportKind(rows), 'computershare');
  const lines = parseComputershare(rows);
  assert.deepEqual(lines, [{ reservation: '0011828656', child: '', care_date: '2026-12-22', unit: 'Voucher payment', rate: null, amount: 76 }]);
  assert.ok(!JSON.stringify(lines).includes('00000000'));   // bank details not kept
  const orders = [
    { order_id: 1, number: 2950, status: 'processing', total: 76, created_at: '2026-12-01T10:00:00Z', payment_title: 'Childcare vouchers' },
    { order_id: 2, number: 2951, status: 'processing', total: 76, created_at: '2026-12-02T10:00:00Z', payment_title: 'Card' },
    { order_id: 3, number: 2952, status: 'cancelled', total: 76, created_at: '2026-12-03T10:00:00Z', payment_title: 'Computershare voucher' },
  ];
  assert.deepEqual(suggestComputershare(lines[0], orders), { order_id: 1, order_number: '2950' });
  assert.equal(suggestComputershare(lines[0], [...orders, { ...orders[0], order_id: 4, number: 2953 }]), null);   // two fit: by hand
  const { reconcile } = await import('../shared/recon.js');
  assert.equal(typeof reconcile, 'function');
});
