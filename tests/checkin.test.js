import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCode, qrPayload, parseScan } from '../shared/checkin.js';

test('check-in codes: random 12 characters, read back from a scan', () => {
  const c = newCode(n => new Uint8Array(n).map((_, i) => i * 7));
  assert.match(c, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.equal(parseScan(qrPayload(c)), c);
  assert.equal(parseScan(` ffh:${c.toLowerCase()} `), c);
  assert.equal(parseScan('https://example.com'), null);
  assert.equal(parseScan('FFH:SHORT'), null);
  assert.notEqual(newCode(), newCode());
});

import { familyKey, familyChildren, families, nextStep } from '../shared/checkin.js';
test('check-in codes: one per family (parent email), old per-child codes still work', () => {
  const a = { key: 'c1', name: 'Amy Lee', parent: { email: 'Mum@X.com', name: 'Jo Lee' }, orders: ['101'] };
  const b = { key: 'c2', name: 'Ben Lee', parent: { email: 'mum@x.com ', name: 'Jo Lee' }, orders: ['101'] };
  const c = { key: 'c3', name: 'Cat Day', parent: { email: '' }, orders: ['205'] };
  assert.equal(familyKey(a), 'mum@x.com'); assert.equal(familyKey(c), 'order:205');
  assert.deepEqual(families([a, b, c]).map(f => [f.key, f.kids.length]), [['mum@x.com', 2], ['order:205', 1]]);
  assert.deepEqual(familyChildren([a, b, c], { family_key: 'mum@x.com' }).map(k => k.key), ['c1', 'c2']);
  assert.deepEqual(familyChildren([a, b, c], { family_key: 'child:c3' }).map(k => k.key), ['c3']);
  assert.equal(nextStep({}), 'arrive'); assert.equal(nextStep({ arrived_at: 'x' }), 'depart'); assert.equal(nextStep({ arrived_at: 'x', departed_at: 'y' }), null);
});

test('not arrived, split into morning (AM) and afternoon (PM)', async () => {
  const { notArrivedBySession } = await import('../shared/checkin.js');
  const kids = [
    { key: 'a', session: 'All day' }, { key: 'b', session: 'AM' }, { key: 'c', session: 'PM' },
    { key: 'd', session: 'PM' }, { key: 'e', session: 'AM' }, { key: 'f', session: 'Day' },
  ];
  const att = { e: { arrived_at: 't' }, d: { absent_at: 't' } };
  assert.deepEqual(notArrivedBySession(kids, att), { am: 3, pm: 1, total: 4 });
  assert.deepEqual(notArrivedBySession([], {}), { am: 0, pm: 0, total: 0 });
});
