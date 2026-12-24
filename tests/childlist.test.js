import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChildList, filterChildren, rowClass, lineKey, markPasswords } from '../shared/childlist.js';
import { joinDetails } from '../shared/samechild.js';

const orders = [
  { order_id: 1, status: 'completed', parent: 'Pat Example', email: 'pat@example.com' },
  { order_id: 2, status: 'cancelled', parent: 'Gone', email: 'gone@example.com' },
  { order_id: 3, status: 'processing', parent: 'Lee Example', email: 'lee@example.com' },
];
const lines = [
  { order_id: 1, day: '2026-12-21', child: 'Amy Example', child_id: '11', timetable: '5-7 Years' },
  { order_id: 1, day: '2026-12-22', child: 'Amy Example', child_id: '11', timetable: '5-7 Years' },
  { order_id: 2, day: '2026-12-21', child: 'Cancelled Kid', timetable: '3-4 Years' },
  { order_id: 3, day: '2026-12-23', child: 'Ben  Example', timetable: '8-12 Years' },
  { order_id: 3, day: '2026-12-24', child: 'Ben Example', timetable: '8-12 Years', refunded: true },
];
const details = [{ child_key: '11', child_name: 'Amy Example', medical_notes: 'Nut allergy\nEpiPen in bag', date_of_birth: '2019-03-01' }];
const sendKids = [
  { id: 's1', child_name: 'Ben Example', parent_email: 'LEE@example.com', status: 'received', details: 'Autism: warn before changes' },
  { id: 's2', child_name: 'Old Child', parent_email: 'old@example.com', parent_name: 'Old Parent', status: 'asked', details: '' },
];

test('builds one row per child from live bookings, details and SEND records', () => {
  const rows = buildChildList({ lines, orders, details, sendKids });
  const names = rows.map(r => r.name).sort();
  assert.deepEqual(names, ['Amy Example', 'Ben Example', 'Old Child']);
  const amy = rows.find(r => r.name === 'Amy Example');
  assert.equal(amy.days, 2); assert.equal(amy.lastDay, '2026-12-22'); assert.equal(amy.medical, 'Nut allergy');
  assert.equal(amy.isMedical, true); assert.equal(amy.isSend, false); assert.equal(rowClass(amy), 'medical');
  const ben = rows.find(r => r.name === 'Ben Example');
  assert.equal(ben.key, 'ben example'); assert.equal(ben.days, 1); assert.equal(ben.isSend, true);
  assert.equal(ben.sendNote, 'Autism: warn before changes'); assert.equal(rowClass(ben), 'needs');
  assert.equal(rows.find(r => r.name === 'Old Child').parent.email, 'old@example.com');
});

test('filters by SEND / medical and searches', () => {
  const rows = buildChildList({ lines, orders, details, sendKids });
  assert.deepEqual(filterChildren(rows, { filter: 'medical' }).map(r => r.name), ['Amy Example']);
  assert.deepEqual(filterChildren(rows, { filter: 'send' }).map(r => r.name).sort(), ['Ben Example', 'Old Child']);
  assert.deepEqual(filterChildren(rows, { q: 'epipen' }).map(r => r.name), ['Amy Example']);
  assert.equal(filterChildren(rows)[0].isSend, true);   // SEND first
});

test('a SEND record marked not needed is not SEND', () => {
  const rows = buildChildList({ lines, orders, sendKids: [{ id: 'x', child_name: 'Amy Example', parent_email: 'pat@example.com', status: 'not needed' }] });
  assert.equal(rows.find(r => r.name === 'Amy Example').isSend, false);
});

test('line key matches the register (child id, else the name)', () => {
  assert.equal(lineKey({ child_id: 7, child: 'X' }), '7');
  assert.equal(lineKey({ child: 'Sam   Smith' }), 'sam smith');
});

test('a child added twice on the booking site is one row, with the notes from both', () => {
  const twice = [...lines, { order_id: 1, day: '2027-02-15', child: 'amy  example', child_id: '99', timetable: '8-12 Years' },
    { order_id: 3, day: '2026-12-21', child: 'Amy Example', child_id: '55', timetable: '3-4 Years' }];   // another family's Amy
  const both = [...details, { child_key: '99', child_name: 'Amy Example', medical_notes: 'Asthma', updated_at: '2026-12-20' }];
  const rows = buildChildList({ lines: twice, orders, details: both, sendKids });
  const amys = rows.filter(r => /amy/i.test(r.name));
  assert.equal(amys.length, 2);
  const amy = amys.find(r => r.keys.length === 2);
  assert.deepEqual([...amy.keys].sort(), ['11', '99']); assert.equal(amy.key, '99'); assert.equal(amy.days, 3);
  assert.equal(amy.details.medical_notes, 'Asthma\nNut allergy\nEpiPen in bag'); assert.equal(amy.details.date_of_birth, '2019-03-01');
});

test('joining details keeps every different note once', () => {
  assert.equal(joinDetails([]), null);
  const j = joinDetails([{ medical_notes: 'Nut allergy', updated_at: '1' }, { medical_notes: 'Nut  allergy, EpiPen', date_of_birth: '2019-01-01', updated_at: '2' }]);
  assert.equal(j.medical_notes, 'Nut  allergy, EpiPen'); assert.equal(j.date_of_birth, '2019-01-01');
});

test('No password: head office has none, or contacts not loaded; children last booked before 2026 are left out', () => {
  const kid = (name, keys, lastDay = '2026-07-01') => ({ name, keys, lastDay });
  const rows = markPasswords([kid('Has One', ['1']), kid('Has None', ['2']), kid('Not Loaded', ['3']), kid('Looked For', ['4']), kid('Old Child', ['5'], '2025-12-22'), kid('Two Ids', ['6', '7']), kid('No Booking', ['8'], '')],
    [{ child_key: '1', read_at: 'x' }, { child_key: '2', read_at: 'x' }, { child_key: '4', read_at: null }, { child_key: '7', read_at: 'x' }], ['1', '7']);
  assert.deepEqual(rows.map(r => r.password), ['', 'none', 'contacts', 'contacts', '', '', '']);
  assert.deepEqual(filterChildren(rows, { filter: 'nopass' }).map(r => r.name).sort(), ['Has None', 'Looked For', 'Not Loaded']);
});
