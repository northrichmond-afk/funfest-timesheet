import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveLines, contactDays, cleanContacts, contactRows, findContacts } from '../shared/childcontacts.js';

const L = (day, child, child_id, email = 'a@example.com') => ({ day, child, child_id, email });

test('only live, kept bookings count', () => {
  const orders = [{ order_id: 1, status: 'processing', email: ' A@Example.com ' }, { order_id: 2, status: 'cancelled', email: 'b@example.com' }];
  const lines = [{ order_id: 1, day: '2026-02-17', child: 'Ava Test' }, { order_id: 1, day: '2026-02-18', child: 'Ava Test', refunded: true }, { order_id: 2, day: '2026-02-17', child: 'Ben Example' }];
  assert.deepEqual(liveLines(lines, orders).map(l => [l.child, l.day, l.email]), [['Ava Test', '2026-02-17', 'a@example.com']]);
});

test('the fewest days that show every child without contacts', () => {
  const lines = [L('2026-02-17', 'Ava', '1'), L('2026-02-17', 'Ben', '2'), L('2026-02-17', 'Cal', '3'), L('2026-02-18', 'Ava', '1'), L('2026-04-08', 'Dee', '4'), L('2026-04-08', 'Ben', '2'), L('2026-07-28', 'Eve', '')];
  assert.deepEqual(contactDays(lines), ['2026-02-17', '2026-07-28', '2026-04-08']);
  assert.deepEqual(contactDays(lines, [], '2026-04-08'), ['2026-02-17', '2026-07-28'], 'the day shown is read anyway');
  const have = [{ child_key: '4', read_at: 'x' }, { child_key: 'eve', tries: 2 }, { child_key: '3', tries: 1 }];
  assert.deepEqual(contactDays(lines, have), ['2026-02-17'], 'kept children, and those looked for twice, are not read again');
  assert.deepEqual(contactDays(lines, ['1', '2', '3', '4', 'eve'].map(child_key => ({ child_key, read_at: 'x' }))), []);
});

test('contacts are tidied, and the parent is not repeated', () => {
  assert.deepEqual(cleanContacts([{ kind: 'parent', name: ' Pat  Test ', phone: '+44 7000000001', relationship: 'Parent', legal: 'Yes' },
    { kind: 'emergency', name: 'Pat Test', phone: '07000000001' }, { kind: 'emergency', name: 'Gran Test', phone: '07000000002', relationship: 'Grandmother' }, { kind: 'emergency', name: '', phone: '' }]),
  [{ kind: 'parent', name: 'Pat Test', phone: '+44 7000000001', relationship: 'Parent', legal: 'Yes' }, { kind: 'emergency', name: 'Gran Test', phone: '07000000002', relationship: 'Grandmother' }]);
});

test('rows: keyed like the register, never guessed, one more try for a missing child', () => {
  const p = [{ kind: 'parent', name: 'Pat', phone: '1' }];
  const day = [L('d', 'Ava  Test', '1'), L('d', 'Ava Test', '9'), L('d', 'Sam Same', '5', 'x@example.com'), L('d', 'Sam Same', '6', 'y@example.com'), L('d', 'Gone Child', '7'), L('d', 'No Info', '8')];
  const r = contactRows([{ name: 'ava test', contacts: p, word: 'apple' }, { name: 'Sam Same', contacts: p, word: 'pear' }, { name: 'No Info' }, { name: 'Stranger', contacts: p, word: 'x' }], day, 'club-a', [{ child_key: '7', tries: 1 }], 'T');
  const by = Object.fromEntries(r.rows.map(x => [x.child_key, x]));
  assert.deepEqual(Object.keys(by).sort(), ['1', '7', '8', '9'], 'both ids of the same child; not the shared name, not a stranger');
  assert.deepEqual([by['8'].read_at, by['8'].tries], [null, 1], 'contacts that didn’t open are tried once more');
  assert.equal(by['1'].security_word, 'apple'); assert.equal(by['9'].security_word, 'apple'); assert.equal(by['1'].read_at, 'T');
  assert.equal(by['7'].read_at, null); assert.equal(by['7'].tries, 2);
  assert.equal(r.saved, 2); assert.equal(r.unsure, 1);
  assert.deepEqual(contactRows([], day, 'club-a').rows, [], 'an empty page marks nobody missing');
  assert.deepEqual(contactRows([{ name: 'No Info' }], [L('d', 'No Info', '8'), L('d', 'Kept', '2')], 'c', [{ child_key: '2', read_at: 'T0' }]).rows, [], 'kept contacts are never blanked');
});

test('a child added again is found by name and the same parent only', () => {
  const rows = [{ child_key: '1', child_name: 'Ava Test', parent_email: 'a@example.com', read_at: 'T1' }, { child_key: '2', child_name: 'Ava Test', parent_email: 'b@example.com', read_at: 'T2' }, { child_key: '3', child_name: 'Ben', parent_email: 'a@example.com', read_at: null }];
  assert.equal(findContacts(rows, '1', 'Ava Test', 'a@example.com').child_key, '1');
  assert.equal(findContacts(rows, '77', 'ava test', 'B@example.com').child_key, '2');
  assert.equal(findContacts(rows, '77', 'Ava Test', 'c@example.com'), null);
  assert.equal(findContacts(rows, '77', 'Ava Test', ''), null);
  assert.equal(findContacts(rows, '3', 'Ben', 'a@example.com'), null, 'not read yet');
});
test('a child who can never be read from a day doesn’t bring that day back every time', () => {
  const l = (day, child, child_id, email) => ({ day, child, child_id, email });
  const lines = [l('2026-02-17', 'Sam Same', 'a', 'one@example.com'), l('2026-02-17', 'Sam  same', 'b', 'two@example.com'), l('2026-02-17', 'Kim Test', 'c', 'k@example.com')];
  const have = [{ child_key: 'a', read_at: 'x' }, { child_key: 'c', read_at: 'x' }];
  assert.deepEqual(contactDays(lines, have), []);                                                                  // up to date, though b has none
  assert.deepEqual(contactDays([...lines, l('2026-04-01', 'Sam Same', 'b', 'two@example.com')], have), ['2026-04-01']);   // alone on a day: read then
  assert.deepEqual(contactDays(lines, have.slice(0, 1)), ['2026-02-17']);
  const day = [l('2026-02-17', 'Kim Test', 'c', 'k@example.com'), l('2026-02-17', 'Lee Test', 'd', 'l@example.com')];
  const r = contactRows([{ name: 'Kim Test' }, { name: 'Lee Test', contacts: [], word: '' }], day, 'club-a', [{ child_key: 'd', tries: 1 }], 'T');   // pop-up didn't open; nothing filled in
  assert.deepEqual(r.rows.map(x => [x.child_key, x.read_at, x.tries]), [['c', null, 1], ['d', null, 2]]);
  assert.deepEqual(contactRows([{ name: 'Kim Test' }], day.slice(0, 1), 'club-a', [{ child_key: 'c', read_at: 'x' }], 'T').rows, []);                // never wipes what's kept
});
