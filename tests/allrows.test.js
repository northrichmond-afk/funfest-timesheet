import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allRows } from '../shared/allrows.js';

const table = (n, fail = -1) => { const calls = []; const q = o => ({ range: async (a, b) => { calls.push([a, b]);
  return a === fail ? { error: new Error('no') } : { data: Array.from({ length: n }, (_, i) => i).slice(a, b + 1), count: o.count ? n : null }; } }); return { q, calls }; };

test('reads every row once, in order', async () => {
  for (const n of [0, 1, 999, 1000, 1001, 13603]) {
    const t = table(n), r = await allRows(t.q);
    assert.equal(r.length, n); assert.equal(new Set(r).size, n); assert.ok(r.every((x, i) => x === i));
    assert.equal(t.calls.length, Math.max(1, Math.ceil(n / 1000)));
  }
});
test('an error on any page is an error, not a short list', async () => { await assert.rejects(allRows(table(5000, 3000).q)); });
