import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ponchoSyncSince } from '../shared/recon.js';

const now = new Date('2026-12-24T12:00:00Z');
test('ponchoSyncSince: nothing saved yet reads everything', () => {
  assert.deepEqual(ponchoSyncSince([], [], now), { payments: null, payouts: null });
});
test('ponchoSyncSince: 7 days before the newest payment when everything is settled; payouts 14 days back', () => {
  const r = ponchoSyncSince([
    { created_at: '2026-12-20T10:00:00Z', subsidies: [{ amount: 50, inBank: '2026-12-22' }] },
    { created_at: '2026-10-01T10:00:00Z', subsidies: [{ amount: 50, refunded: 50 }] },
  ], [{ booked_at: '2026-12-22T00:00:00Z' }], now);
  assert.equal(r.payments, '2026-12-13T10:00:00.000Z');
  assert.equal(r.payouts, '2026-12-08T00:00:00.000Z');
});
test('ponchoSyncSince: goes back to the oldest payment not yet in the bank, at most 120 days', () => {
  const open = d => ({ created_at: d, subsidies: [{ amount: 40, inBank: null }] });
  assert.equal(ponchoSyncSince([{ created_at: '2026-12-20T00:00:00Z', subsidies: [] }, open('2026-11-02T00:00:00Z')], [], now).payments, '2026-11-02T00:00:00.000Z');
  assert.equal(ponchoSyncSince([{ created_at: '2026-12-20T00:00:00Z', subsidies: [] }, open('2026-01-02T00:00:00Z')], [], now).payments, '2026-08-22T00:00:00.000Z');
});
