import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../shared/connstatus.js';

const now = Date.parse('2026-12-05T09:00:00Z');
const clubs = [{ slug: 'a', label: 'Club A' }, { slug: 'b', label: 'Club B' }];

test('status: all green', () => {
  const s = judge({ clubs, tests: { a: { ok: true, message: 'Connected' }, b: { ok: true, message: 'Connected' } },
    settings: { pp_synced_at: '2026-12-05T08:30:00Z', woo_synced_at: '2026-12-05T05:00:00Z' }, lastBankDate: '2026-12-04', now });
  assert.deepEqual([s.wp.ok, s.pp.ok, s.bank.ok], [true, true, true]);
});

test('status: red when a club fails, PonchoPay is stale or the bank is old', () => {
  const s = judge({ clubs, tests: { a: { ok: true, message: 'Connected' }, b: { ok: false, message: 'Login refused' } },
    settings: { pp_synced_at: '2026-11-29T11:00:00Z' }, lastBankDate: '2026-11-25', now });
  assert.deepEqual([s.wp.ok, s.pp.ok, s.bank.ok], [false, false, false]);
  assert.match(s.wp.detail, /Club B: Login refused/);
});

test('status: no clubs, never synced, no bank', () => {
  const s = judge({ now });
  assert.deepEqual([s.wp.ok, s.pp.ok, s.bank.ok], [false, false, false]);
});

test('status: PonchoPay stays green on webhook messages for a week after a sync', () => {
  const base = { clubs, tests: { a: { ok: true, message: 'ok' }, b: { ok: true, message: 'ok' } }, lastBankDate: '2026-12-04', now };
  assert.equal(judge({ ...base, settings: { pp_synced_at: '2026-12-01T09:00:00Z' }, lastEventAt: '2026-12-05T08:00:00Z' }).pp.ok, true);
  assert.equal(judge({ ...base, settings: { pp_synced_at: '2026-11-20T09:00:00Z' }, lastEventAt: '2026-12-05T08:00:00Z' }).pp.ok, false);
  assert.equal(judge({ ...base, settings: { pp_synced_at: '2026-12-01T09:00:00Z' } }).pp.ok, false);
});

test('status: WordPress goes red when orders haven\'t been fetched for over a day', async () => {
  const { ordersFresh } = await import('../shared/connstatus.js');
  const ok = { a: { ok: true, message: 'Connected' }, b: { ok: true, message: 'Connected' } };
  assert.equal(judge({ clubs, tests: ok, settings: { woo_synced_at: '2026-12-04T10:00:00Z' }, now }).wp.ok, true);
  const old = judge({ clubs, tests: ok, settings: { woo_synced_at: '2026-12-04T08:00:00Z' }, now });
  assert.equal(old.wp.ok, false);
  assert.match(old.wp.detail, /over a day/);
  assert.equal(ordersFresh({ woo_synced_at: '2026-12-04T10:00:00Z' }, now), true);
  assert.equal(ordersFresh({ woo_synced_at: '2026-12-04T10:00:00Z', woo_last_error: 'x' }, now), false);
  assert.equal(ordersFresh({}, now), false);
});

test('status: Registers and PonchoPay follow the last load of the Chrome extension, else the database', async () => {
  const { loadState } = await import('../shared/connstatus.js');
  assert.equal(loadState({ running: true, last: { ok: false, at: now } }, true, now), 'busy');
  assert.equal(loadState({ last: { ok: true, at: now - 36e5 } }, false, now), 'ok');
  assert.equal(loadState({ last: { ok: false, at: now - 36e5 } }, true, now), 'bad');
  assert.equal(loadState({ last: { ok: true, at: now - 3 * 864e5 } }, true, now), 'bad', 'nothing loaded for over 2 days');
  assert.deepEqual([loadState(null, true, now), loadState(null, false, now), loadState(null, null, now), loadState({}, null, now)], ['ok', 'bad', '', '']);
});
