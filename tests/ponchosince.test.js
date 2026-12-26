import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ponchoSyncSince } from '../shared/recon.js';

test('ponchoSyncSince: nothing saved yet reads everything', () => {
  assert.deepEqual(ponchoSyncSince([], []), { payments: null, payouts: null });
});
test('ponchoSyncSince: 7 days before the newest payment when everything is settled; payouts 14 days back', () => {
  const r = ponchoSyncSince([
    { created_at: '2026-12-20T10:00:00Z', subsidies: [{ amount: 50, inBank: '2026-12-22' }] },
    { created_at: '2026-10-01T10:00:00Z', subsidies: [{ amount: 50, refunded: 50 }] },
  ], [{ booked_at: '2026-12-22T00:00:00Z' }]);
  assert.equal(r.payments, '2026-12-13T10:00:00.000Z');
  assert.equal(r.payouts, '2026-12-08T00:00:00.000Z');
});
test('ponchoSyncSince: goes back to the oldest payment not yet in the bank, older than 120 days never holds it back', () => {
  const open = d => ({ created_at: d, completed_at: d, subsidies: [{ amount: 40, inBank: null }] });
  assert.equal(ponchoSyncSince([{ created_at: '2026-12-20T00:00:00Z', subsidies: [] }, open('2026-11-02T00:00:00Z')], []).payments, '2026-11-02T00:00:00.000Z');
  assert.equal(ponchoSyncSince([{ created_at: '2026-12-20T00:00:00Z', subsidies: [] }, open('2026-01-02T00:00:00Z')], []).payments, '2026-12-13T00:00:00.000Z');
});
test('ponchoSyncSince: a payment the parent never finished holds it back for 60 days only', () => {
  const un = d => ({ created_at: d, completed_at: null, subsidies: [{ amount: 40, inBank: null }] }), newest = { created_at: '2026-12-21T00:00:00Z', subsidies: [] };
  assert.equal(ponchoSyncSince([newest, un('2026-10-05T00:00:00Z')], []).payments, '2026-12-14T00:00:00.000Z');
  assert.equal(ponchoSyncSince([newest, un('2026-11-25T00:00:00Z')], []).payments, '2026-11-25T00:00:00.000Z');
});
