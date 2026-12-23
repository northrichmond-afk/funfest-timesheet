import { test } from 'node:test';
import assert from 'node:assert/strict';

test('accidentEmailVars: parent first name, child, date and the signing note', async () => {
  const { accidentEmailVars } = await import('../shared/accidents.js');
  const v = accidentEmailVars({ child_name: 'Sam Example', occurred_at: '2026-12-23T10:30:00Z' }, 'Jo Example');
  assert.equal(v.first_name, 'Jo'); assert.equal(v.child, 'Sam Example'); assert.equal(v.date, '23rd December 2026');
  assert.match(v.sign_note, /sign it when you collect Sam/);
  const s = accidentEmailVars({ child_name: 'Sam', occurred_at: '2026-12-01T10:00:00Z', signed_at: '2026-12-01T17:00:00Z' });
  assert.equal(s.first_name, 'Parent'); assert.equal(s.date, '1st December 2026'); assert.equal(s.sign_note, 'Thank you for signing it.');
});
