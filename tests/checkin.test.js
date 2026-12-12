import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCode, qrPayload, parseScan } from '../shared/checkin.js';

test('check-in codes: random 12 characters, read back from a scan', () => {
  const c = newCode(n => new Uint8Array(n).map((_, i) => i * 7));
  assert.match(c, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.equal(parseScan(qrPayload(c)), c);
  assert.equal(parseScan(` ffh:${c.toLowerCase()} `), c);
  assert.equal(parseScan('https://example.com'), null);
  assert.equal(parseScan('FFH:SHORT'), null);
  assert.notEqual(newCode(), newCode());
});
