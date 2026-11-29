import test from 'node:test';
import assert from 'node:assert/strict';
import { RECENT_SRC } from '../shared/ppsync.js';

// a fake PonchoPay: 350 payments, one a day back from 2026-11-29, sorted either way
const make = (desc) => {
  const items = Array.from({ length: 350 }, (_, i) => ({ id: i, createdDate: new Date(Date.UTC(2026, 10, 29) - i * 864e5).toISOString() }));
  if (!desc) items.reverse();
  const calls = [];
  const fetch = async (url) => {
    const o = +new URL('http://x' + url).searchParams.get('offset'); calls.push(o);
    return { ok: true, json: async () => ({ total: items.length, results: items.slice(o, o + 100) }) };
  };
  return { fetch, calls };
};
const run = async (desc, C) => {
  const { fetch, calls } = make(desc);
  const recent = new Function('fetch', 'document', RECENT_SRC + 'return recent;')(fetch, {});
  return { got: await recent('/api/payment/search?guaranteed=true', C), calls };
};

test('PonchoPay sync: newest first, stops once older than the cutoff', async () => {
  const { got, calls } = await run(true, '2026-08-01');
  assert.equal(got.length, 121);            // 1 Aug → 29 Nov
  assert.deepEqual(calls, [0, 100]);        // didn't read pages 200 and 300
});

test('PonchoPay sync: oldest first, reads from the end backwards', async () => {
  const { got, calls } = await run(false, '2026-08-01');
  assert.equal(got.length, 121);
  assert.deepEqual(calls, [0, 300, 200]);
});
