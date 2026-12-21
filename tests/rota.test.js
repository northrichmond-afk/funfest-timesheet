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

import { copySources } from '../shared/rota.js';

test('copySources: previous rota day skips closed days; list is newest first without the target', () => {
  const dates = ['2026-12-01', '2026-12-01', '2026-12-04', '2026-12-08', '2026-12-09', '2026-12-09', '2026-12-15'];
  const { previous, days } = copySources(dates, '2026-12-08');
  assert.deepEqual(previous, { day: '2026-12-04', shifts: 1 });
  assert.deepEqual(days.map(d => d.day), ['2026-12-15', '2026-12-09', '2026-12-04', '2026-12-01']);
  assert.equal(days.find(d => d.day === '2026-12-01').shifts, 2);
  assert.equal(copySources(['2026-12-09'], '2026-12-08').previous, null);
  assert.deepEqual(copySources([], '2026-12-08'), { previous: null, days: [] });
});

test('rota: total children of all age groups (AM / PM)', async () => {
  const { kidsTotal } = await import('../shared/bookings.js');
  assert.deepEqual(kidsTotal({ '3-4': { am: 2, pm: 1 }, '5-7': { am: 5, pm: 4 }, '8-12': { am: 3, pm: 0 } }), { am: 10, pm: 5 });
  assert.deepEqual(kidsTotal(undefined), { am: 0, pm: 0 });
});
