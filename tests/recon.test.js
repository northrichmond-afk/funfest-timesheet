import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHsbcCsv, mergeBank, bankKind, hsbcDate, compactPonchoPayment, compactPonchoPayout, compactOrder, reconcile, refStems, paymentsFromEvents, setForwarders, FORWARDERS, SITES, SITE_URLS } from '../shared/recon.js';

// The test clubs (in the app these come from the clubs table)
Object.assign(SITES, { northrichmond: 'North Richmond', hounslow: 'Hounslow' });
Object.assign(SITE_URLS, { northrichmond: 'https://fun-fest.co.uk/northrichmond', hounslow: 'https://fun-fest.co.uk/hounslow' });

// Hounslow's Tax-Free Childcare / vouchers passed on in bulk (set on Admin › Setup in the app)
setForwarders([{ site: 'hounslow', match: 'MRYJ' }]);

// Made-up data in the two HSBC layouts
const STATEMENT = `Date,Type,Description,Paid Out,Paid In,Balance
01 Mar 2026,CR,"Poncho Care Limite PonchoPay payout",,75.19,1075.19
02 Mar 2026,CR,"NATIONAL SAVINGS A ABCD12345",,24.00,
02 Mar 2026,DD,"SAGE UK LTD",8.4,,
03 Mar 2026,CR,"COMP VOUCHER SERV",,40.00,
04 Mar 2026,CR,"J SMITH 1234 bookings",,50.00,
04 Mar 2026,CR,"Poncho Care Limite PonchoPay payout",,99.00,`;
const LIST = `Date,Payment Description/Reference,Payee/Payer Name,"Transaction Type (DR/CR/BP, etc.)",Category,Sub category,Paid In Amount (GBP),Paid Out Amount (GBP)
01 Mar 2026,"PonchoPay payout  ","Poncho Care Limite",Incoming transaction,Sales & Contracts,Bank Transfer,75.19,
02 Mar 2026,"                  ","SAGE UK LTD       ",Direct Debit,Cash & Transfers ,Other Cash & Transfers,,8.4`;

test('HSBC CSV: both layouts, same ids, merged once', () => {
  assert.equal(hsbcDate('06 Oct 2026'), '2026-10-06');
  assert.equal(hsbcDate('6/10/2026'), '2026-10-06');
  const a = parseHsbcCsv(STATEMENT, 'statement.csv');
  const b = parseHsbcCsv(LIST, 'list.csv');
  assert.equal(a.length, 6);
  assert.deepEqual(a.map(t => t.amount), [75.19, 24, -8.4, 40, 50, 99]);
  assert.equal(b[0].id, a[0].id);
  assert.equal(b[1].id, a[2].id);
  const m = mergeBank(a, b);
  assert.equal(m.length, 6);
  assert.match(m[0].description, /Poncho Care Limite · PonchoPay payout/);   // richer description kept
  assert.deepEqual(m.map(bankKind), ['ponchopay', 'other', 'tfc', 'voucher', 'other', 'ponchopay']);
  assert.throws(() => parseHsbcCsv('a,b\n1,2', 'x.csv'), /not a bank transaction list/);
});

const ppCard = compactPonchoPayment({
  uuid: 'u1', reference: 'PP-card', amount: 7600, createdDate: '2026-02-26T10:00:00Z',
  user: { email: 'a@x.com' }, children: [{ name: 'Amy A' }],
  integration: { metadata: '101', location: 'https://fun-fest.co.uk/northrichmond' },
  subsidies: [{ scheme: 'card', amount: 7600, refunds: [], payments: [{ id: 'pay1', amount: { value: 7600 }, comission: { poncho: { value: 81 } }, paymentMethod: 'visa' }], paidOutDate: '2026-03-01T18:00:00Z' }],
});
const ppTfc = compactPonchoPayment({
  uuid: 'u2', reference: 'PP-tfc', amount: 2400, createdDate: '2026-02-27T10:00:00Z',
  integration: { metadata: '102', location: 'https://fun-fest.co.uk/hounslow' },
  subsidies: [{ scheme: 'tax-free-childcare', amount: 2400, refunds: [], payments: [], childReferenceCode: 'ABCD12345TFC' }],
});
const ppVoucher = compactPonchoPayment({
  uuid: 'u3', reference: 'PP-v', amount: 4000, createdDate: '2026-02-20T10:00:00Z',
  integration: { metadata: '103', location: 'https://fun-fest.co.uk/hounslow' },
  subsidies: [{ scheme: 'childcare-voucher', amount: 4000, refunds: [], payments: [], voucherProvider: { name: 'Computershare' } }],
});
const ppLate = compactPonchoPayment({
  uuid: 'u4', reference: 'PP-late', amount: 4000, createdDate: '2026-03-20T10:00:00Z',
  integration: { metadata: '104', location: 'https://fun-fest.co.uk/northrichmond' },
  subsidies: [{ scheme: 'card', amount: 4000, refunds: [], payments: [{ id: 'pay4', amount: { value: 4000 }, comission: { poncho: { value: 52 } } }], paidOutDate: '2026-03-23T18:00:00Z' }],
});
const ppRefund = compactPonchoPayment({
  uuid: 'u5', reference: 'PP-r', amount: 3600, createdDate: '2026-02-10T10:00:00Z',
  integration: { metadata: '105', location: 'https://fun-fest.co.uk/northrichmond' },
  subsidies: [{ scheme: 'card', amount: 3600, refunds: [{ amount: { value: 3600 }, refundedDate: '2026-02-11T10:00:00Z' }], payments: [{ id: 'pay5', amount: { value: 3600 } }] }],
});

test('PonchoPay and WooCommerce records are compacted', () => {
  assert.equal(ppCard.site, 'northrichmond');
  assert.equal(ppCard.order_id, 101);
  assert.equal(ppCard.subsidies[0].fee, 0.81);
  assert.equal(ppTfc.subsidies[0].childRef, 'ABCD12345TFC');
  assert.equal(ppRefund.subsidies[0].refunded, 36);
  const po = compactPonchoPayout({ id: 'po1', reference: 'PO-1', amount: { value: 7519 }, bookingDate: '2026-03-01T18:00:02Z', payments: [{ id: 'pay1' }] });
  assert.deepEqual(po, { id: 'po1', reference: 'PO-1', amount: 75.19, booked_at: '2026-03-01T18:00:02Z', payment_ids: ['pay1'] });
  const o = compactOrder({ id: 101, number: '101', status: 'processing', date_created_gmt: '2026-02-26T10:00:00', total: '76.00',
    billing: { first_name: 'Ann', last_name: 'Able', email: 'a@x.com' }, refunds: [{ total: '-10.00' }],
    line_items: [{ meta_data: [{ key: 'Child', value: 'Amy A' }] }, { meta_data: [{ key: 'Child', value: 'Amy A' }] }] }, 'northrichmond');
  assert.equal(o.refunded, 10);
  assert.equal(o.children, 'Amy A');
  assert.equal(o.created_at, '2026-02-26T10:00:00Z');
});

test('reconcile: card via payout, TFC, voucher, direct transfer, in transit, missing, refunded, manual', () => {
  const order = (site, id, total, created, extra = {}) => ({ site, order_id: id, number: String(id), status: 'processing', created_at: created, total, refunded: 0, ...extra });
  const orders = [
    order('northrichmond', 101, 76, '2026-02-26T10:00:00Z'),
    order('hounslow', 102, 24, '2026-02-27T10:00:00Z'),
    order('hounslow', 103, 40, '2026-02-20T10:00:00Z'),
    order('northrichmond', 104, 40, '2026-03-20T10:00:00Z'),                                  // payout after the statement ends
    order('northrichmond', 105, 36, '2026-02-10T10:00:00Z', { status: 'refunded' }),
    order('hounslow', 106, 50, '2026-02-28T10:00:00Z', { payment_method: 'bacs', parent: 'Jo Smith' }), // paid by own transfer
    order('hounslow', 107, 30, '2026-01-05T10:00:00Z'),                                      // nothing: missing
    order('hounslow', 108, 30, '2026-03-28T10:00:00Z'),                                      // nothing yet: within 14 days
    order('hounslow', 109, 30, '2026-01-06T10:00:00Z'),                                      // marked paid by hand
    order('hounslow', 110, 30, '2026-01-07T10:00:00Z', { status: 'pending' }),               // abandoned checkout
    order('hounslow', 99, 30, '2025-12-07T10:00:00Z'),                                       // before the start date
  ];
  const payouts = [
    { id: 'po1', reference: 'PO-1', amount: 75.19, booked_at: '2026-03-01T18:00:00Z', payment_ids: ['pay1'] },
    { id: 'po4', reference: 'PO-4', amount: 39.48, booked_at: '2026-03-23T18:00:00Z', payment_ids: ['pay4'] },
  ];
  const bank = parseHsbcCsv(STATEMENT, 's.csv');
  const r = reconcile({ orders, payments: [ppCard, ppTfc, ppVoucher, ppLate, ppRefund], payouts, bank, overrides: [{ site: 'hounslow', order_id: 109, status: 'paid', note: 'cash' }] },
    { from: '2026-01-01', graceDays: 14, today: '2026-04-01' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, x.status]));
  assert.deepEqual(st, { 101: 'paid', 102: 'paid', 103: 'paid', 104: 'transit', 105: 'refunded', 106: 'paid', 107: 'missing', 108: 'pending', 109: 'manual', 110: 'notdue' });
  const row101 = r.rows.find(x => x.order.order_id === 101);
  assert.equal(row101.subs[0].payout.reference, 'PO-1');
  assert.deepEqual([row101.subs[0].reference, row101.subs[0].ppUuid], ['PP-card', 'u1']);   // for the link to PonchoPay
  assert.equal(row101.subs[0].credits[0].credit.date, '2026-03-01');
  assert.equal(row101.fees, 0.81);
  assert.equal(r.rows.find(x => x.order.order_id === 106).direct[0].amount, 50);
  // the second PonchoPay credit (£99) isn't any payout's: left over
  assert.deepEqual(r.unmatchedBank.map(c => c.amount), [99]);
  assert.equal(r.bankTo, '2026-03-04');
  assert.equal(r.totals.missing, 1);
  assert.equal(r.totals.orders, 8);
});

test('reconcile: TFC credit must carry the child reference when there is one', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
02 Mar 2026,CR,"NATIONAL SAVINGS A ZZZZ99999",,24.00,`, 's');
  const r = reconcile({ orders: [{ site: 'hounslow', order_id: 102, number: '102', status: 'completed', created_at: '2026-02-27T10:00:00Z', total: 24, refunded: 0 }], payments: [ppTfc], bank },
    { today: '2026-04-01' });
  assert.equal(r.rows[0].status, 'missing');
  assert.equal(r.unmatchedBank.length, 1);
});

test('reconcile: TFC split over several credits, and one credit shared by two bookings; order number in a transfer', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
02 Mar 2026,CR,"NATIONAL SAVINGS A ABCD12345",,20.00,
03 Mar 2026,CR,"NATIONAL SAVINGS A ABCD12345",,44.00,
05 Mar 2026,CR,"FUNFEST ORDER 1942 MARTIN",,292.00,`, 's');
  const tfc = (id, amount, day) => compactPonchoPayment({ uuid: 't' + id, reference: 'PP-' + id, amount: amount * 100, createdDate: `2026-03-0${day}T10:00:00Z`,
    integration: { metadata: String(id), location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: amount * 100, refunds: [], payments: [], childReferenceCode: 'ABCD12345TFC, WXYZ54321TFC' }] });
  const ord = (id, total, day, extra) => ({ site: 'hounslow', order_id: id, number: String(id), status: 'processing', created_at: `2026-03-0${day}T09:00:00Z`, total, refunded: 0, ...extra });
  const r = reconcile({ orders: [ord(201, 24, 1), ord(202, 40, 1), ord(1942, 292, 2, { site: 'northrichmond' })], payments: [tfc(201, 24, 1), tfc(202, 40, 1)], bank }, { today: '2026-03-10' });
  assert.deepEqual(r.rows.map(x => [x.order.order_id, x.status, x.received]), [[201, 'paid', 24], [202, 'paid', 40], [1942, 'paid', 292]]);
  assert.equal(r.unmatchedBank.length, 0);
});

test('reconcile: Hounslow TFC paid via a bulk MRYJ transfer', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
12 Aug 2026,CR,"MRYJ LTD T/A Fun F CHILDCARE VOUCHERS",,100.00,`, 's');
  assert.equal(bankKind(bank[0]), 'forwarded');
  const tfc = (id, site, amount) => compactPonchoPayment({ uuid: 'm' + id, reference: 'PP-m' + id, amount: amount * 100, createdDate: '2026-08-01T10:00:00Z', completedDate: '2026-08-01T10:00:00Z',
    integration: { metadata: String(id), location: `https://fun-fest.co.uk/${site}` },
    subsidies: [{ scheme: 'tax-free-childcare', amount: amount * 100, refunds: [], payments: [], childReferenceCode: 'QQQQ11111TFC' }] });
  const ord = (id, site, total) => ({ site, order_id: id, number: String(id), status: 'processing', created_at: '2026-08-01T09:00:00Z', total, refunded: 0 });
  const r = reconcile({ orders: [ord(301, 'hounslow', 60), ord(302, 'northrichmond', 30), ord(303, 'hounslow', 60)], payments: [tfc(301, 'hounslow', 60), tfc(302, 'northrichmond', 30), tfc(303, 'hounslow', 60)], bank }, { today: '2026-09-30' });
  assert.deepEqual(r.rows.map(x => [x.order.order_id, x.status, x.received]), [[301, 'paid', 60], [302, 'missing', 0], [303, 'part', 40]]);
});

test('reconcile: Childcare Grant arrives as NATIONAL SAVINGS; referenced TFC gets first pick', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
29 Oct 2026,CR,"NATIONAL SAVINGS A AHUT39574",,24.00,
30 Oct 2026,CR,"NATIONAL SAVINGS A TABU12345",,24.00,`, 's');
  const grant = compactPonchoPayment({ uuid: 'g', reference: 'PP-g', amount: 2400, createdDate: '2026-10-28T13:20:00Z', completedDate: '2026-10-28T13:21:00Z',
    integration: { metadata: '5950', location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'childcare-voucher', amount: 2400, refunds: [], payments: [], voucherProvider: { name: 'Childcare Grant Payment Service' } }] });
  const tfc = compactPonchoPayment({ uuid: 't', reference: 'PP-t', amount: 2400, createdDate: '2026-10-28T20:00:00Z', completedDate: '2026-10-28T20:00:00Z',
    integration: { metadata: '5951', location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 2400, refunds: [], payments: [], childReferenceCode: 'AHUT39574TFC' }] });
  const ord = id => ({ site: 'hounslow', order_id: id, number: String(id), status: 'completed', created_at: '2026-10-28T13:20:00Z', total: 24, refunded: 0 });
  const r = reconcile({ orders: [ord(5950), ord(5951)], payments: [grant, tfc], bank }, { today: '2026-11-22' });
  const by = Object.fromEntries(r.rows.map(x => [x.order.order_id, x]));
  assert.equal(by[5951].subs[0].credits[0].credit.description, 'NATIONAL SAVINGS A AHUT39574');
  assert.equal(by[5950].status, 'paid');
  assert.equal(by[5950].subs[0].credits[0].credit.description, 'NATIONAL SAVINGS A TABU12345');
});

test('reconcile: reference letters from the child’s name (initial + first 3 of surname)', async () => {
  const { refStems } = await import('../shared/recon.js');
  assert.deepEqual(refStems('Amelia Hutsan, Vlad Tabuci'), ['AHUT', 'VTAB']);
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
29 Oct 2026,CR,"NATIONAL SAVINGS A VTAB11111",,10.00,
30 Oct 2026,CR,"NATIONAL SAVINGS A VTAB11111",,14.00,
30 Oct 2026,CR,"NATIONAL SAVINGS A XYZW22222",,24.00,`, 's');
  const grant = compactPonchoPayment({ uuid: 'g', reference: 'PP-g', amount: 2400, createdDate: '2026-10-28T13:20:00Z', completedDate: '2026-10-28T13:21:00Z',
    children: [{ name: 'Vlad Tabuci' }], integration: { metadata: '5950', location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'childcare-voucher', amount: 2400, refunds: [], payments: [], voucherProvider: { name: 'Childcare Grant Payment Service' } }] });
  const r = reconcile({ orders: [{ site: 'hounslow', order_id: 5950, number: '5950', status: 'completed', created_at: '2026-10-28T13:20:00Z', total: 24, refunded: 0 }], payments: [grant], bank }, { today: '2026-11-22' });
  assert.equal(r.rows[0].status, 'paid');
  assert.deepEqual(r.rows[0].subs[0].credits.map(c => c.credit.description), ['NATIONAL SAVINGS A VTAB11111', 'NATIONAL SAVINGS A VTAB11111']);
  assert.equal(r.unmatchedBank.length, 1);   // the other family's £24 is left alone
});

test('reconcile: a changed booking keeps the payment of the cancelled order it replaced', () => {
  const pay = compactPonchoPayment({ uuid: 'v', reference: 'PP-VLpdmS', amount: 9900, createdDate: '2026-01-16T17:10:00Z', completedDate: '2026-01-16T17:16:00Z',
    integration: { metadata: '1758', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'card', amount: 9900, refunds: [], payments: [{ id: 'payV', amount: { value: 9900 } }] }] });
  const payouts = [{ id: 'po', reference: 'PO-UkatnK', amount: 213, booked_at: '2026-01-19T18:00:00Z', payment_ids: ['payV', 'other'] }];
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
19 Jan 2026,CR,"Poncho Care Limite PonchoPay payout",,213.00,`, 's');
  const o = (id, status, created, extra) => ({ site: 'northrichmond', order_id: id, number: String(id), status, created_at: created, total: 99, refunded: 0, ...extra });
  const orders = [
    o(1758, 'cancelled', '2026-01-16T17:10:00Z', { booking_id: 'KE38IlLYfO' }),
    o(1766, 'completed', '2026-01-21T21:01:00Z', { booking_id: 'RXMwSRhfRf', previous_booking: 'KE38IlLYfO' }),
  ];
  const r = reconcile({ orders, payments: [pay], payouts, bank }, { today: '2026-02-28' });
  const by = Object.fromEntries(r.rows.map(x => [x.order.order_id, x]));
  assert.equal(by[1758].status, 'notdue');
  assert.equal(by[1766].status, 'paid');
  assert.equal(by[1766].subs[0].reference, 'PP-VLpdmS');
  assert.equal(by[1766].subs[0].payout.reference, 'PO-UkatnK');
  assert.deepEqual(by[1766].from.map(x => x.order_id), [1758]);
  assert.equal(r.unmatchedPayments.length, 0);
});

test('reconcile: WordPress status "Staff Member" counts as paid and is not expected money', () => {
  const r = reconcile({ orders: [{ site: 'northrichmond', order_id: 900, number: '900', status: 'staff-member', created_at: '2026-02-01T10:00:00Z', total: 40, refunded: 0 }] }, { today: '2026-04-01' });
  assert.equal(r.rows[0].status, 'staff');
  assert.equal(r.totals.orders, 0);
  assert.equal(r.totals.missing, 0);
});

test('reconcile: an old booking can’t take a TFC credit from months later', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
29 Oct 2026,CR,"NATIONAL SAVINGS A AHUT39574",,24.00,`, 's');
  const tfc = (id, day) => compactPonchoPayment({ uuid: 'h' + id, reference: 'PP-h' + id, amount: 2400, createdDate: `${day}T10:00:00Z`, completedDate: `${day}T10:00:00Z`,
    integration: { metadata: String(id), location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 2400, refunds: [], payments: [], childReferenceCode: 'AHUT39574TFC' }] });
  const ord = (id, day) => ({ site: 'hounslow', order_id: id, number: String(id), status: 'completed', created_at: `${day}T09:00:00Z`, total: 24, refunded: 0 });
  const r = reconcile({ orders: [ord(5823, '2026-08-17'), ord(5947, '2026-10-28')], payments: [tfc(5823, '2026-08-17'), tfc(5947, '2026-10-28')], bank }, { today: '2026-11-24' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, x.status]));
  assert.equal(st[5947], 'paid');
  assert.equal(st[5823], 'missing');
});

test('reconcile: a same-amount credit with another known child’s letters is not taken', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
22 Oct 2026,CR,"NATIONAL SAVINGS A DALI80677",,80.00,`, 's');
  const dania = compactPonchoPayment({ uuid: 'd', reference: 'PP-d', amount: 8000, createdDate: '2026-10-13T10:00:00Z', completedDate: '2026-10-13T10:00:00Z', children: [{ name: 'Dania Ali' }],
    integration: { metadata: '2880', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 8000, refunds: [], payments: [], childReferenceCode: '' }] });
  const grant = compactPonchoPayment({ uuid: 'g', reference: 'PP-g', amount: 8000, createdDate: '2026-10-12T10:00:00Z', completedDate: '2026-10-12T10:00:00Z', children: [{ name: 'Beatrice Rotarescu' }],
    integration: { metadata: '5941', location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme: 'childcare-voucher', amount: 8000, refunds: [], payments: [], voucherProvider: { name: 'Childcare Grant Payment Service' } }] });
  const ord = (site, id) => ({ site, order_id: id, number: String(id), status: 'completed', created_at: '2026-10-12T09:00:00Z', total: 80, refunded: 0 });
  const r = reconcile({ orders: [ord('hounslow', 5941), ord('northrichmond', 2880)], payments: [grant, dania], bank }, { today: '2026-11-24' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, x.status]));
  assert.equal(st[2880], 'paid');
  assert.equal(st[5941], 'missing');
});

test('reconcile: a cancelled order with an unpaid PonchoPay record is not due', () => {
  const pay = compactPonchoPayment({ uuid: 'c', reference: 'PP-c', amount: 7300, createdDate: '2026-03-11T10:00:00Z', completedDate: '2026-03-11T10:00:00Z', children: [{ name: 'Audrey Pastore' }],
    integration: { metadata: '1924', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 7300, refunds: [], payments: [], childReferenceCode: 'APAS38619TFC' }] });
  const o = { site: 'northrichmond', order_id: 1924, number: '1924', status: 'cancelled', created_at: '2026-03-11T09:00:00Z', total: 73, refunded: 0 };
  const r = reconcile({ orders: [o], payments: [pay], bank: [] }, { today: '2026-11-24' });
  assert.equal(r.rows[0].status, 'notdue');
});

test('reconcile: a booking paid straight from Tax-Free Childcare (no PonchoPay) takes its exact credit', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
17 Aug 2026,CR,"NATIONAL SAVINGS A SSTO12345",,40.00,`, 's');
  const big = compactPonchoPayment({ uuid: 'b', reference: 'PP-b', amount: 13600, createdDate: '2026-08-07T10:00:00Z', completedDate: '2026-08-07T10:00:00Z', children: [{ name: 'Sam Stone' }],
    integration: { metadata: '2616', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 13600, refunds: [], payments: [], childReferenceCode: 'SSTO12345TFC' }] });
  const ord = (id, day, total) => ({ site: 'northrichmond', order_id: id, number: String(id), status: 'completed', created_at: `2026-08-${day}T09:00:00Z`, total, refunded: 0, children: 'Sam Stone' });
  const r = reconcile({ orders: [ord(2616, '07', 136), ord(2727, '17', 40)], payments: [big], bank }, { today: '2026-11-24' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, x.status]));
  assert.equal(st[2727], 'paid');
  assert.equal(st[2616], 'missing');
});

test('reconcile: bank payments linked by hand go to that order only', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
18 Jun 2026,CR,COMP VOUCHER SERV,,408.00,
23 Jun 2026,CR,COMP VOUCHER SERV,,172.00,`, 's');
  const usui = compactPonchoPayment({ uuid: 'u', reference: 'PP-u', amount: 30400, createdDate: '2026-06-18T10:00:00Z', completedDate: '2026-06-18T10:00:00Z', children: [{ name: 'Lucca Usui-Duarte' }],
    integration: { metadata: '2199', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'childcare-voucher', amount: 30400, refunds: [], payments: [], voucherProvider: { name: 'Computershare' } }] });
  const ord = (id, total) => ({ site: 'northrichmond', order_id: id, number: String(id), status: 'completed', created_at: '2026-06-15T09:00:00Z', total, refunded: 0 });
  const id172 = bank.find(t => t.amount === 172).id, id408 = bank.find(t => t.amount === 408).id;
  const before = reconcile({ orders: [ord(2199, 304)], payments: [usui], bank }, { today: '2026-11-26' });
  assert.equal(before.rows[0].status, 'paid');            // the automatic matching takes the £408
  const overrides = [
    { site: 'northrichmond', order_id: 2199, status: 'linked', note: JSON.stringify({ credits: [id172], text: 'Computershare 18 Jun' }) },
    { site: 'northrichmond', order_id: 2519, status: 'linked', note: JSON.stringify({ credits: [id408] }) },
  ];
  const r = reconcile({ orders: [ord(2199, 304), ord(2519, 192)], payments: [usui], bank, overrides }, { today: '2026-11-26' });
  const row = id => r.rows.find(x => x.order.order_id === id);
  assert.equal(row(2199).status, 'part');
  assert.equal(row(2199).received, 172);
  assert.equal(row(2199).link.text, 'Computershare 18 Jun');
  assert.equal(row(2519).status, 'paid');
});

test('refStems: a double-barrelled surname gives both stems', () => {
  assert.deepEqual(refStems('Leon Fouqueau-Zeller').sort(), ['LFOU', 'LZEL']);
});

test('reconcile: first names only on PonchoPay, surname from the order', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
25 Aug 2026,CR,"NATIONAL SAVINGS A CDOY96443",,124.00,
25 Aug 2026,CR,"NATIONAL SAVINGS A LDOY54443",,124.00,`, 's');
  const pay = compactPonchoPayment({ uuid: 'd', reference: 'PP-d', amount: 24800, createdDate: '2026-08-23T19:00:00Z', completedDate: '2026-09-10T20:00:00Z', children: [{ name: 'Charlotte ' }, { name: 'Liliana ' }],
    integration: { metadata: '2791', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'tax-free-childcare', amount: 24800, refunds: [], payments: [], childReferenceCode: '' }] });
  const o = { site: 'northrichmond', order_id: 2791, number: '2791', status: 'completed', created_at: '2026-08-23T19:00:00Z', total: 248, refunded: 0, children: 'charlotte doyle , Liliana  doyle ' };
  const r = reconcile({ orders: [o], payments: [pay], bank }, { today: '2026-11-26' });
  assert.equal(r.rows[0].status, 'paid');
});

test('reconcile: KiddiVouchers paid as WIDER PLAN LTD', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
30 Jan 2025,CR,WIDER PLAN LTD,,114.00,`, 's');
  assert.equal(bankKind(bank[0]), 'voucher');
  const pay = compactPonchoPayment({ uuid: 'k', reference: 'PP-k', amount: 11400, createdDate: '2025-01-26T10:00:00Z', completedDate: '2025-01-26T10:00:00Z', children: [{ name: 'Henry Nichol' }],
    integration: { metadata: '902', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'childcare-voucher', amount: 11400, refunds: [], payments: [], voucherProvider: { name: 'KiddiVouchers' } }] });
  const o = { site: 'northrichmond', order_id: 902, number: '902', status: 'completed', created_at: '2025-01-26T09:00:00Z', total: 114, refunded: 0 };
  const r = reconcile({ orders: [o], payments: [pay], bank }, { from: '2025-01-01', today: '2026-11-28' });
  assert.equal(r.rows[0].status, 'paid');
});

test('reconcile: an older order flagged unpaid stays on the list as missing', () => {
  const o = { site: 'northrichmond', order_id: 1323, number: '1323', status: 'completed', created_at: '2025-07-24T09:00:00Z', total: 38, refunded: 0 };
  const a = reconcile({ orders: [o] }, { from: '2026-01-01', today: '2026-11-28' });
  assert.equal(a.rows.length, 0);
  const b = reconcile({ orders: [o], overrides: [{ site: 'northrichmond', order_id: 1323, status: 'unpaid', note: '2025' }] }, { from: '2026-01-01', today: '2026-11-28' });
  assert.equal(b.rows[0].status, 'missing');
});

test('reconcile: bank payments removed from the not-matched list', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
25 Sep 2026,CR,BRIGHTHORIZONS,,2120.00,`, 's');
  const id = bank[0].id;
  const a = reconcile({ bank }, { today: '2026-11-28' });
  assert.equal(a.unmatchedBank.length, 1);
  const b = reconcile({ bank, overrides: [{ site: '_bank', order_id: 0, status: 'dismissed', note: JSON.stringify({ dismissed: [id] }) }] }, { today: '2026-11-28' });
  assert.equal(b.unmatchedBank.length, 0);
  assert.equal(b.dismissedCredits.length, 1);
});

test('reconcile: a changed booking with a cancelled copy carries the payment to the live order', () => {
  const pay = compactPonchoPayment({ uuid: 'h', reference: 'PP-h', amount: 7300, createdDate: '2025-08-11T08:41:00Z', completedDate: '2025-08-11T08:42:00Z', children: [{ name: 'Matilda Baker' }],
    integration: { metadata: '1467', location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'card', amount: 7300, refunds: [], payments: [{ id: 'x1' }] }] });
  const po = compactPonchoPayout({ id: 'po', reference: 'PO-1', amount: { value: 7100 }, bookingDate: '2025-08-13T18:00:00Z', payments: [{ id: 'x1' }] });
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
14 Aug 2025,CR,Poncho Care Limite PonchoPay payout,,71.00,`, 's');
  const ord = (id, st, bk, prev, t) => ({ site: 'northrichmond', order_id: id, number: String(id), status: st, created_at: `2025-08-11T${t}:00Z`, total: 73, refunded: 0, booking_id: bk, previous_booking: prev });
  const r = reconcile({ orders: [ord(1467, 'cancelled', 'A', null, '08:41'), ord(1469, 'cancelled', 'B', 'A', '11:46'), ord(1470, 'completed', 'B', 'A', '11:47')], payments: [pay], payouts: [po], bank }, { from: '2025-01-01', today: '2026-11-28' });
  assert.equal(r.rows.find(x => x.order.order_id === 1470).status, 'paid');
});

test('reconcile: orders up to the reset number are closed and left out of the totals', () => {
  const ord = (id) => ({ site: 'northrichmond', order_id: id, number: String(id), status: 'completed', created_at: '2026-11-01T09:00:00Z', total: 40, refunded: 0 });
  const overrides = [{ site: '_closed', order_id: 0, status: 'closed', note: JSON.stringify({ northrichmond: 2926 }) }];
  const r = reconcile({ orders: [ord(2926), ord(2927)], overrides }, { today: '2026-11-29' });
  const st = Object.fromEntries(r.rows.map(x => [x.order.order_id, x.status]));
  assert.equal(st[2926], 'closed');
  assert.equal(st[2927], 'missing');
  assert.equal(r.totals.orders, 1);
  assert.equal(r.totals.expected, 40);
});

test('reconcile: an order flagged unpaid stays missing after a totals reset', () => {
  const o = { site: 'northrichmond', order_id: 2237, number: '2237', status: 'completed', created_at: '2026-06-29T09:00:00Z', total: 360, refunded: 0 };
  const overrides = [{ site: '_closed', order_id: 0, status: 'closed', note: JSON.stringify({ northrichmond: 2926 }) },
    { site: 'northrichmond', order_id: 2237, status: 'unpaid', note: 'chasing' }];
  const r = reconcile({ orders: [o], overrides }, { today: '2026-11-29' });
  assert.equal(r.rows[0].status, 'missing');
  assert.equal(r.totals.missingAmount, 360);
});

test('siteFromUrl: club websites and names (clubs from the database)', async () => {
  const { siteFromUrl, SITES, SITE_URLS } = await import('../shared/recon.js');
  assert.equal(siteFromUrl('https://fun-fest.co.uk/northrichmond'), 'northrichmond');
  assert.equal(siteFromUrl('https://fun-fest.co.uk/hounslow/'), 'hounslow');
  assert.equal(siteFromUrl('Fun Fest Hounslow'), 'hounslow');
  SITES.kingston = 'Kingston'; SITE_URLS.kingston = 'https://fun-fest.co.uk/kingston';
  assert.equal(siteFromUrl('https://fun-fest.co.uk/kingston'), 'kingston');
  delete SITES.kingston; delete SITE_URLS.kingston;
  assert.equal(siteFromUrl(''), '');
});

test('reconcile: an older order flagged unpaid, then part paid by linked bank payments, stays as part paid', () => {
  const o = { site: 'northrichmond', order_id: 1729, number: '1729', status: 'completed', created_at: '2025-11-20T09:00:00Z', total: 150, refunded: 0 };
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
25 Nov 2025,CR,NATIONAL SAVINGS A HBAG43959,,30.90,
25 Nov 2025,CR,NATIONAL SAVINGS A HBAG43959,,60.80,`, 's');
  const closed = { site: '_closed', order_id: 0, status: 'closed', note: JSON.stringify({ northrichmond: 2926 }) };
  const link = owed => ({ site: 'northrichmond', order_id: 1729, status: 'linked', note: JSON.stringify({ credits: bank.map(t => t.id), ...(owed ? { owed: true } : {}) }) });
  // linked without the unpaid flag: before the start date, so it stays off the list as before
  assert.equal(reconcile({ orders: [o], bank, overrides: [closed, link(false)] }, { from: '2026-01-01', today: '2026-11-30' }).rows.length, 0);
  const r = reconcile({ orders: [o], bank, overrides: [closed, link(true)] }, { from: '2026-01-01', today: '2026-11-30' });
  assert.equal(r.rows[0].status, 'part');
  assert.equal(r.rows[0].received, 91.7);
  assert.equal(r.totals.missingAmount, 58.3);
});

test('reads the "recent transactions" layout: one signed Amount column, name run into the reference', () => {
  const RT = `Date,Type,Description,Amount,Balance
30 Nov 2026,CR,Poncho Care LimitePonchoPay payout,100.00,1000.00
30 Nov 2026,VIS,Sample Shop LimitLondon,-50.00,900.00
30 Nov 2026,CR,NATIONAL SAVINGS AABCD12345,36.00,950.00
29 Nov 2026,BP,Alex Example FunFest May 26,-49.00,1.00`;
  const t = parseHsbcCsv(RT, 'rt.csv');
  assert.equal(t.length, 4);
  assert.deepEqual(t.map(x => x.amount), [100, -50, 36, -49]);
  assert.equal(t[0].description, 'Poncho Care Limite PonchoPay payout');
  assert.equal(t[2].description, 'NATIONAL SAVINGS A ABCD12345');
  assert.equal(t[3].description, 'Alex Example FunFest May 26');
  assert.equal(bankKind(t[2]), 'tfc');
  // same ids as the monthly statement layout, so a later statement doesn't add copies
  const S = `Date,Type,Description,Paid Out,Paid In,Balance
30 Nov 2026,CR,"NATIONAL SAVINGS A ABCD12345",,36.00,`;
  assert.equal(parseHsbcCsv(S)[0].id, t[2].id);
});

test('totals: the missing count includes part paid orders, like the missing amount', () => {
  const ord = (id, total) => ({ site: 'northrichmond', order_id: id, number: String(id), status: 'completed', created_at: '2026-11-02T09:00:00Z', total, refunded: 0, children: 'Sam Stone' });
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
03 Nov 2026,CR,"J PARENT",,20.00,`, 's');
  const link = { site: 'northrichmond', order_id: 2, status: 'linked', note: JSON.stringify({ credits: bank.map(t => t.id) }) };
  const r = reconcile({ orders: [ord(1, 50), ord(2, 50)], bank, overrides: [link] }, { from: '2026-11-01', today: '2026-11-30' });
  assert.deepEqual(r.rows.map(x => x.status).sort(), ['missing', 'part']);
  assert.equal(r.totals.missing, 2);
  assert.equal(r.totals.missingAmount, 80);
});

test('reconcile: money after the totals reset goes to orders still owed, not to closed ones', () => {
  const bank = parseHsbcCsv(`Date,Type,Description,Paid Out,Paid In,Balance
01 Dec 2026,CR,"MRYJ LTD T/A Fun FTAX FREE CV",,120.00,
01 Dec 2026,CR,"Alexandra Example-Lsophie",,228.00,`, 's');
  const pay = (id, scheme, created) => compactPonchoPayment({ uuid: 'r' + id, reference: 'PP-r' + id, amount: 12000, createdDate: created, completedDate: created,
    integration: { metadata: String(id), location: 'https://fun-fest.co.uk/hounslow' },
    subsidies: [{ scheme, amount: 12000, refunds: [], payments: [], provider: 'Edenred', childReferenceCode: scheme === 'tax-free-childcare' ? 'QQQQ22222TFC' : '' }] });
  const orders = [
    { site: 'hounslow', order_id: 100, number: '100', status: 'completed', created_at: '2026-06-24T09:00:00Z', total: 120, refunded: 0 },        // closed by the reset
    { site: 'hounslow', order_id: 300, number: '300', status: 'completed', created_at: '2026-10-23T09:00:00Z', total: 120, refunded: 0 },        // closed but flagged unpaid
    { site: 'northrichmond', order_id: 50, number: '50', status: 'completed', created_at: '2026-07-13T09:00:00Z', total: 228, refunded: 0, parent: 'Alexandra Example-Long' },
  ];
  const overrides = [
    { site: '_closed', order_id: 0, status: 'closed', note: JSON.stringify({ hounslow: 400, northrichmond: 60 }), set_at: '2026-11-29T10:00:00Z' },
    { site: 'hounslow', order_id: 300, status: 'unpaid' },
    { site: 'northrichmond', order_id: 50, status: 'unpaid' },
  ];
  const r = reconcile({ orders, payments: [pay(100, 'tax-free-childcare', '2026-06-24T10:00:00Z'), pay(300, 'childcare-voucher', '2026-10-23T10:00:00Z')], bank, overrides }, { from: '2026-06-01', today: '2026-12-05' });
  const by = n => r.rows.find(x => x.order.number === n);
  assert.equal(by('300').status, 'paid');      // the MRYJ £120 after the reset
  assert.equal(by('100').status, 'closed');
  assert.equal(by('100').received, 0);
  assert.equal(by('50').status, 'paid');       // parent's transfer: name cut short by the bank, months after the booking
  assert.equal(by('50').received, 228);
});

test('paymentsFromEvents: webhook payments the sync has not brought in yet', () => {
  const pay = (uuid, ref, order) => ({ uuid, reference: ref, amount: 8000, createdDate: '2026-12-01T10:00:00Z',
    integration: { metadata: String(order), location: 'https://fun-fest.co.uk/northrichmond' },
    subsidies: [{ scheme: 'card', amount: 8000, refunds: [], payments: [{ id: 'p-' + uuid, amount: { value: 8000 } }] }] });
  const events = [
    { received_at: '2026-12-01T10:01:00Z', payload: pay('u1', 'PP-1', 3001) },
    { received_at: '2026-12-01T10:02:00Z', payload: { payment: pay('u2', 'PP-2', 3002) } },
    { received_at: '2026-12-01T10:03:00Z', payload: pay('u3', 'PP-3', 3003) },     // already synced
    { received_at: '2026-12-01T10:04:00Z', payload: { something: 'else' } },        // not a payment
  ];
  const got = paymentsFromEvents(events, [{ uuid: 'u3' }]);
  assert.deepEqual(got.map(p => [p.uuid, p.site, p.order_id]), [['u1', 'northrichmond', 3001], ['u2', 'northrichmond', 3002]]);
});

test('forwarded payments: only clubs with a forwarder set, matched by the text in the bank line', () => {
  const keep = [...FORWARDERS];
  setForwarders([]);
  assert.equal(bankKind({ description: 'MRYJ LTD T/A Fun F CHILDCARE VOUCHERS' }), 'voucher');
  setForwarders([{ site: 'kingston', match: 'Old Owner Ltd' }, { site: 'x', match: '  ' }]);
  assert.equal(FORWARDERS.length, 1);
  assert.equal(bankKind({ description: 'OLD OWNER LTD TFC' }), 'forwarded');
  setForwarders(keep);
});
