import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clubMissing } from '../admin/clubs.js';

test('club: lists the invoice details still to fill in', () => {
  const full = { premises: 'School', ofsted: '123', details: { settingRef: '123', phone: '1', email: 'a@b.c', company: 'X Ltd', companyNo: '9', signName: 'A' } };
  assert.deepEqual(clubMissing(full), []);
  assert.deepEqual(clubMissing({ ...full, details: { ...full.details, settingRef: ' ' } }), ['childcare setting reference']);
  assert.deepEqual(clubMissing({ details: {} }).length, 8);
});
