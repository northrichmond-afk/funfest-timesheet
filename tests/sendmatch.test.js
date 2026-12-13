import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childNames, forChild, sameChildren } from '../shared/sendmatch.js';

const rows = [
  { id: 1, site: 'a', order_number: '1', parent_email: 'Pat@Example.com', children: 'Sam Smith', status: 'received', details: 'Autism', found_at: '2026-10-01' },
  { id: 2, site: 'a', order_number: '2', parent_email: 'pat@example.com', children: 'Sam  Smith', status: 'asked', details: null, found_at: '2026-12-01' },
  { id: 3, site: 'a', order_number: '3', parent_email: 'pat@example.com', children: 'Ann Smith', status: 'asked', details: null, found_at: '2026-12-02' },
  { id: 4, site: 'b', order_number: '4', parent_email: 'lee@example.com', children: 'Sam Smith', status: 'received', details: 'Other family', found_at: '2026-12-03' },
];

test('child names', () => {
  assert.deepEqual(childNames(' Sam Smith, Ann  Smith ,'), ['sam smith', 'ann smith']);
  assert.deepEqual(childNames(''), []);
});

test('a child’s SEND details are found from another order, never from another family', () => {
  assert.equal(forChild(rows, 'PAT@example.com', 'Sam Smith').id, 1);   // the one with details
  assert.equal(forChild(rows, 'pat@example.com', 'Ann Smith').id, 3);
  assert.equal(forChild(rows, 'lee@example.com', 'Sam Smith').id, 4);
  assert.equal(forChild(rows, 'pat@example.com', 'Zoe Smith'), undefined);
  assert.equal(forChild(rows, '', 'Sam Smith'), undefined);
});

test('details saved on one order go to the same child’s other orders', () => {
  assert.deepEqual(sameChildren(rows, rows[1]).map(r => r.id), [1, 2]);
  assert.deepEqual(sameChildren(rows, { parent_email: 'pat@example.com', children: 'Sam Smith, Ann Smith' }).map(r => r.id), [1, 2, 3]);
  assert.deepEqual(sameChildren(rows, rows[3]).map(r => r.id), [4]);
});
