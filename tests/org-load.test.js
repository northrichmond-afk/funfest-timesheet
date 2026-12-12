import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadOrg, org } from '../shared/org.js';

test('loadOrg picks the signed-in person’s own franchisee even when more rows are visible', async () => {
  const rows = [{ id: 'harrow', name: 'Fun Fest Harrow', details: {} }, { id: 'mine', name: 'Vadivu', brand: 'Fun Fest', details: { phone: '1' } }];
  const sb = {
    rpc: async () => ({ data: 'mine' }),
    from: () => { let list = rows; const q = { select: () => q, eq: (_, v) => { list = list.filter(r => r.id === v); return q; },
      maybeSingle: async () => (list.length === 1 ? { data: list[0] } : { data: null, error: { message: 'multiple' } }) }; return q; },
  };
  await loadOrg(sb);
  assert.equal(org.id, 'mine'); assert.equal(org.details.phone, '1');
});
