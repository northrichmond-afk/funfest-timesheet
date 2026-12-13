import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lateMinutes, time12, ordinalDate, money, lateRules, lateVars, bankMissing } from '../shared/latefee.js';
import { TEMPLATES, fillTemplate } from '../shared/templates.js';

test('minutes late after closing, in London time (summer and winter)', () => {
  assert.equal(lateMinutes('2026-10-13T17:09:40Z', '18:00'), 9);   // BST: 18:09
  assert.equal(lateMinutes('2026-12-21T18:09:00Z', '18:00'), 9);   // GMT
  assert.equal(lateMinutes('2026-12-21T17:59:00Z', '18:00'), 0);
  assert.equal(lateMinutes(null), 0);
});

test('time, date and money wording', () => {
  assert.equal(time12('2026-10-13T17:09:00Z'), '6:09 PM');
  assert.equal(time12('18:00'), '6:00 PM');
  assert.equal(ordinalDate('2026-10-13'), '13th October 2026');
  assert.equal(ordinalDate('2026-10-01'), '1st October 2026');
  assert.equal(ordinalDate('2026-10-22'), '22nd October 2026');
  assert.equal(ordinalDate('2026-10-11'), '11th October 2026');
  assert.equal(money(9), '£9'); assert.equal(money(4.5), '£4.50');
});

test('rules default to 6:00 PM and £1 a minute', () => {
  assert.deepEqual(lateRules({}), { closing: '18:00', perMinute: 1 });
  assert.deepEqual(lateRules({ lateCollection: { closing: '17:30', perMinute: 2 } }), { closing: '17:30', perMinute: 2 });
});

test('email values come from the register and the club’s invoice details', () => {
  const club = { name: 'Fun Fest Test', details: { company: 'Test Club Ltd', sortCode: '00-00-00', accountNo: '12345678' } };
  const v = lateVars({ parent: 'Jo Bloggs', child: 'Sam', day: '2026-10-13', departedAt: '2026-10-13T17:09:00Z', rules: lateRules({}), club });
  assert.equal(v.first_name, 'Jo'); assert.equal(v.fee, '£9'); assert.equal(v.time, '6:09 PM'); assert.equal(v.sort_code, '00-00-00');
  const body = fillTemplate(TEMPLATES.late_collection.body, v);
  assert.match(body, /^Dear Jo,/);
  assert.match(body, /Sam’s collection on 13th October 2026, which was logged at 6:09 PM/);
  assert.match(body, /fee of £9 \(£1 per minute late\)/);
  assert.match(body, /Company: Test Club Ltd\n\s+- Sort Code: 00-00-00\n\s+- Account Number: 12345678/);
  assert.match(body, /strictly 6:00 PM/);
  assert.doesNotMatch(body, /\{[a-z_]+\}/);
  assert.deepEqual(bankMissing(club), []);
  assert.deepEqual(bankMissing({ details: {} }), ['sort code', 'account number', 'company name']);
});
