import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDays } from '../shared/bookings.js';

// tiny fake of the Supabase query builder
function fakeDb(lines, orders) {
  return { from(t) {
    const f = {}; const q = {
      select() { return q; }, eq(k, v) { f[k] = v; return q; }, in(k, v) { f[k] = v; return q; }, limit() { return q; },
      then(res) {
        const data = t === 'booking_lines'
          ? lines.filter(l => l.site === f.site && l.day === f.day && !l.refunded)
          : orders.filter(o => f.order_id.includes(o.order_id));
        return Promise.resolve({ data }).then(res);
      } };
    return q; } };
}

test('openDays keeps only days with live bookings', async () => {
  const week = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
  const db = fakeDb(
    [{ site: 'nr', day: '2026-12-21', order_id: 1 }, { site: 'nr', day: '2026-12-22', order_id: 2 },
     { site: 'nr', day: '2026-12-23', order_id: 3, refunded: true }, { site: 'hw', day: '2026-12-24', order_id: 4 }],
    [{ order_id: 1, status: 'completed' }, { order_id: 2, status: 'cancelled' }]);
  assert.deepEqual(await openDays(db, 'nr', week), ['2026-12-21']);
});
