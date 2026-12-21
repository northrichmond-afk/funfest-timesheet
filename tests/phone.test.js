import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneStatus, phoneLabel, phoneByEntry, PHONE_EVENT } from '../shared/phone.js';

test('phone status follows the latest event', () => {
  assert.deepEqual(phoneStatus([]), { status: null, since: null, answered: false });
  const ev = [
    { seq: 3, event: 'check_in', at: '2026-12-21T12:45:00Z', time_entry_id: 'e' },
    { seq: 1, event: 'asked_yes', at: '2026-12-21T08:02:00Z', time_entry_id: 'e' },
    { seq: 2, event: 'check_out', at: '2026-12-21T12:30:00Z', time_entry_id: 'e' },
  ];
  assert.equal(phoneStatus(ev).status, 'in');
  assert.equal(phoneStatus(ev.slice(1)).status, 'out');
  assert.equal(phoneStatus([{ seq: 1, event: 'asked_no', at: 'x' }]).status, 'out');
  assert.equal(phoneLabel(ev), '📱 Handed in 08:02 · taken out 12:30 · handed in 12:45');
  assert.equal(phoneLabel([{ seq: 1, event: 'asked_no', at: '2026-12-21T08:00:00Z' }]), '📱 Not handed in (said No) 08:00');
  assert.equal(phoneLabel([]), '');
  assert.deepEqual(Object.keys(phoneByEntry(ev)), ['e']);
  assert.ok(PHONE_EVENT.check_out);
});
