import { test } from 'node:test';
import assert from 'node:assert/strict';
import { venueInUse } from '../admin/clubs.js';

test('venue delete: only when nothing uses it', () => {
  assert.equal(venueInUse({ entries: 0, shifts: 0, staff: 0, accidents: 0 }), '');
  assert.equal(venueInUse({ entries: 3, shifts: 0, staff: 1, accidents: 1 }), 'It’s still used by 3 timesheet entries, 1 staff member, 1 accident form.');
});
