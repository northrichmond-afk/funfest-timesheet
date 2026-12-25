import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validNino, tidyNino, validTaxCode, splitName, splitAddress, ageOn, usualNiLetter, starterTaxCode, tidyPayroll, payrollProblems, payrollMissing, FIELD_LABELS } from '../shared/payrollperson.js';

test('NI numbers: format, letters and prefixes HMRC never uses', () => {
  assert.equal(validNino('AB 12 34 56 C'), true); assert.equal(validNino('ab123456c'), true);
  for (const bad of ['QQ123456C', 'DA123456A', 'AO123456A', 'GB123456A', 'AB123456E', 'AB12345C', '']) assert.equal(validNino(bad), false, bad);
  assert.equal(tidyNino('ab123456c'), 'AB 12 34 56 C'); assert.equal(tidyNino(null), '');
});
test('tax codes', () => {
  for (const ok of ['1257L', '1257l', 'S1257L', 'C1257L', 'K475', 'BR', 'SBR', 'D0', 'D1', 'SD2', '0T', 'NT', '1100M', '1382 N']) assert.equal(validTaxCode(ok), true, ok);
  for (const bad of ['1257', 'L1257', 'BRX', '1257L M1', 'ABC']) assert.equal(validTaxCode(bad), false, bad);
});
test('names and addresses split into HMRC’s lines', () => {
  assert.deepEqual(splitName('Annabel Jane Testerton'), { forename: 'Annabel Jane', surname: 'Testerton' });
  assert.deepEqual(splitName('Cher'), { forename: 'Cher', surname: '' });
  assert.deepEqual(splitAddress('12 Example Road,\nFlat 2\nRichmond, Surrey tw9 3hj'), { address1: '12 Example Road', address2: 'Flat 2', town: 'Richmond', county: 'Surrey', postcode: 'TW9 3HJ' });
  assert.deepEqual(splitAddress('12, Example Road, Hounslow, TW5 0RL, UK'), { address1: '12 Example Road', address2: '', town: 'Hounslow', county: '', postcode: 'TW5 0RL' });
  assert.deepEqual(splitAddress(null), { address1: '', address2: '', town: '', county: '', postcode: '' });
});
test('the usual NI letter follows their age', () => {
  assert.equal(ageOn('2006-01-02', '2027-01-01'), 20); assert.equal(ageOn('2006-01-02', '2027-01-02'), 21);
  assert.equal(usualNiLetter('2006-01-02', '2027-01-01').letter, 'M'); assert.match(usualNiLetter('2006-01-02', '2027-01-01').why, /2027-01-02/);
  assert.equal(usualNiLetter('2006-01-02', '2027-01-02').letter, 'A'); assert.equal(usualNiLetter('1950-01-01', '2027-01-01').letter, 'C');
  assert.equal(usualNiLetter('', '2027-01-01'), null); assert.equal(starterTaxCode('C'), 'BR');
});
const full = { forename: 'A', surname: 'B', gender: 'F', date_of_birth: '2000-01-01', ni_number: 'AB123456C', address1: '1 Road', postcode: 'tw93hj', payroll_id: '7',
  start_date: '2026-01-01', tax_code: '1257l', ni_letter: 'A', hours_band: 'E', starter_declaration: 'A' };
test('what’s missing, and answers that don’t apply are dropped', () => {
  assert.deepEqual(payrollMissing(full), []);
  assert.deepEqual(payrollMissing({ ...full, starter_declaration: '', already_reported: true }), []);
  assert.deepEqual(payrollMissing({ ...full, starter_declaration: '' }), ['Starter declaration']);
  assert.deepEqual(payrollMissing({ ...full, ni_number: '' }), ['NI number']); assert.deepEqual(payrollMissing({ ...full, ni_number: '', no_ni: true }), []);
  assert.deepEqual(payrollMissing({ ...full, postcode: '', country: 'Spain' }), []);
  assert.deepEqual(payrollMissing({ ...full, is_director: true }), ['Director since', 'Director NI method']);
  assert.ok(payrollMissing({}).every(Boolean) && Object.values(FIELD_LABELS).every(Boolean));
  const t = tidyPayroll({ ...full, already_reported: true, p45_pay: '100', p45_tax_code: 'BR', is_director: false, director_ni: 'AN' });
  assert.equal(t.starter_declaration, ''); assert.equal(t.p45_pay, ''); assert.equal(t.director_ni, ''); assert.equal(t.postcode, 'TW9 3HJ'); assert.equal(t.tax_code, '1257L');
});
test('mistakes stop a save; empty boxes don’t', () => {
  const day = '2026-12-25';
  assert.deepEqual(payrollProblems(tidyPayroll(full), day), []); assert.deepEqual(payrollProblems(tidyPayroll({}), day), []);
  const bad = payrollProblems(tidyPayroll({ ...full, ni_number: 'GB123456A', tax_code: 'XX', postcode: 'nowhere', date_of_birth: '2025-01-01', leaving_date: '2025-01-01' }), day);
  assert.equal(bad.length, 5);
});
