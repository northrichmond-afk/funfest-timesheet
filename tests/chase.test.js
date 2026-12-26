import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outstanding, canChase, bookingText, chaseVars, chaseNote, chased } from '../shared/chase.js';
import { renderTemplate } from '../shared/templates.js';

const order = { number: '1234', parent: 'Pat Example', children: 'Ava Test, Ben Test', created_at: '2026-12-01T09:00:00Z', payment_title: 'Tax-Free Childcare' };
const L = (day, child, slot, x = {}) => ({ day, child, slot, ...x });

test('what is owed, and who can be reminded', () => {
  assert.equal(outstanding({ due: 80, received: 30, credit: 10, transit: 0.1 }), 39.9);
  assert.equal(canChase({ status: 'missing', due: 80 }), true); assert.equal(canChase({ status: 'part', due: 80, received: 40 }), true); assert.equal(canChase({ status: 'pending', due: 80 }), true);
  for (const status of ['paid', 'transit', 'manual', 'refunded', 'closed']) assert.equal(canChase({ status, due: 80 }), false, status);
  assert.equal(canChase({ status: 'part', due: 80, received: 40, transit: 40 }), false, 'the rest is on its way');
});

test('the days booked, per child', () => {
  assert.equal(bookingText([L('2026-12-22', 'Ava Test', 'AM'), L('2026-12-21', 'Ava Test', 'PM'), L('2026-12-21', 'Ava Test', 'AM'), L('2026-12-21', 'Ben Test', 'PM'), L('2026-12-23', 'Ben Test', 'PM', { refunded: true })]),
    'Ava Test: Mon 21 Dec 2026 (all day), Tue 22 Dec 2026 (morning); Ben Test: Mon 21 Dec 2026 (afternoon)');
  assert.equal(bookingText([]), '');
});

test('the email gives the order details, and leaves out what is not known', () => {
  const club = { name: 'Test Club', details: { company: 'Test Co Ltd', sortCode: '00-00-00', accountNo: '00000000' } };
  const part = renderTemplate('payment_reminder', chaseVars({ order, due: 80, received: 30, credit: 0, transit: 0, status: 'part' }, [L('2026-12-21', 'Ava Test', 'AM')]), club);
  assert.equal(part.subject, 'Payment reminder: booking #1234');
  for (const s of ['Dear Pat,', 'Order number: #1234', '1st December 2026', 'Ava Test: Mon 21 Dec 2026 (morning)', 'Order total: £80.00', 'Received so far: £30.00', 'Outstanding: £50.00', 'Tax-Free Childcare']) assert.ok(part.text.includes(s), s);
  assert.ok(!/Sort code|Account number|bank transfer/i.test(part.text), 'no bank details');
  const none = renderTemplate('payment_reminder', chaseVars({ order: { ...order, payment_title: '' }, due: 80, received: 0, status: 'missing' }, []), { name: 'Test Club' });
  assert.ok(!/Received so far|Sort code|bank transfer|Payment method|\{/.test(none.text), none.text); assert.ok(none.text.includes('Ava Test, Ben Test'));
});

test('reminders are kept in the order’s note', () => {
  const one = chaseNote('Rang on Monday', '2026-12-26', '£50.00'), two = chaseNote(one, '2027-01-04', '£50.00');
  assert.equal(one, 'Rang on Monday\nPayment reminder emailed 26 Dec 2026 (£50.00)');
  assert.deepEqual(chased(two), { count: 2, last: '4 Jan 2027' }); assert.deepEqual(chased('Rang'), { count: 0, last: '' }); assert.deepEqual(chased(null), { count: 0, last: '' });
});
