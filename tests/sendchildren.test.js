import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childNames, sendChildRows, sendDatesText } from '../shared/sendchildren.js';

test('child names from an order, each once', () => {
  assert.deepEqual(childNames('Sam Smith, Ann Smith, sam smith,  '), ['Sam Smith', 'Ann Smith']);
  assert.deepEqual(childNames(null), []);
});

test('SEND children list: by club, search, still waiting first', () => {
  const rows = [
    { id: 1, child_name: 'Zoe A', status: 'received', last_site: 'nr', parent_email: 'a@x.com', details: 'Nut allergy' },
    { id: 2, child_name: 'Ben B', status: 'asked', last_site: 'nr', parent_email: 'b@x.com' },
    { id: 3, child_name: 'Amy C', status: 'received', last_site: 'hw', parent_email: 'c@x.com' },
    { id: 4, child_name: 'Al D', status: 'not needed', last_site: 'nr', parent_email: 'd@x.com', last_order: '1234' },
  ];
  assert.deepEqual(sendChildRows(rows, { club: 'nr' }).map(r => r.id), [2, 1, 4]);
  assert.deepEqual(sendChildRows(rows, { club: 'nr', q: 'nut' }).map(r => r.id), [1]);
  assert.deepEqual(sendChildRows(rows, { q: '1234' }).map(r => r.id), [4]);
  assert.deepEqual(sendChildRows(rows).map(r => r.id), [2, 3, 1, 4]);
});

test('days booked for the request email', () => {
  const t = sendDatesText([
    { day: '2026-12-22', slot: 'PM' }, { day: '2026-12-21', slot: 'PM' }, { day: '2026-12-21', slot: 'AM' },
    { day: '2026-12-23', slot: 'AM', refunded: true },
  ]);
  assert.equal(t, 'Mon 21 Dec 2026 (AM + PM)\nTue 22 Dec 2026 (PM)');
});
