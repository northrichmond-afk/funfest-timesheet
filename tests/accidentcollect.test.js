import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accidentNameMatch, accidentsFor, accidentSignBlock, childChoices, findChild } from '../shared/accidents.js';

test('form names match the booked child loosely, like accident_name_match() in migration 058', () => {
  assert.ok(accidentNameMatch('Ava Patel', 'Ava Patel'));
  assert.ok(accidentNameMatch(' ava  PATEL ', 'Ava Patel'));
  assert.ok(accidentNameMatch('Ava Patel', 'Ava Maria Patel'));
  assert.ok(!accidentNameMatch('Ava', 'Ava Patel'), 'a first name alone is too loose');
  assert.ok(!accidentNameMatch('Ava Smith', 'Ava Patel'));
  assert.ok(!accidentNameMatch('', 'Ava Patel'));
});

test('accidentsFor picks the unsigned forms for the children leaving, oldest first', () => {
  const forms = [
    { id: 2, child_name: 'Ava Patel', occurred_at: '2026-12-14T11:00:00Z' },
    { id: 1, child_name: 'ava patel', occurred_at: '2026-12-14T09:00:00Z' },
    { id: 3, child_name: 'Ava Patel', occurred_at: '2026-12-13T09:00:00Z', signed_at: '2026-12-13T16:00:00Z' },
    { id: 4, child_name: 'Leo Smith', occurred_at: '2026-12-14T10:00:00Z' },
  ];
  assert.deepEqual(accidentsFor(forms, ['Ava Patel', 'Leo Patel']).map(a => a.id), [1, 2]);
  assert.deepEqual(accidentsFor(forms, []), []);
  assert.deepEqual(accidentsFor(null, ['Ava Patel']), []);
});

test('the sign-out block shows each form and a read-it tick box', () => {
  assert.equal(accidentSignBlock([]), '');
  const html = accidentSignBlock([{ child_name: 'Ava Patel', occurred_at: '2026-12-14T09:00:00Z', what_happened: 'Fell <b>over</b>' }]);
  assert.match(html, /Accident form to sign/);
  assert.match(html, /name="accOk"/);
  assert.match(html, /Fell &lt;b&gt;over/);
  assert.match(accidentSignBlock([{ child_name: 'A B', occurred_at: '2026-12-14T09:00:00Z' }, { child_name: 'A B', occurred_at: '2026-12-14T10:00:00Z' }]), /2 accident forms/);
});

test('new accident form: booked children to pick from, and the picked child found again', () => {
  const kids = [
    { name: 'Sam Example', ageGroup: '5-7 Years' }, { name: 'Ava Test', ageGroup: '3-4 Years' }, { name: 'sam  example', ageGroup: '5-7 Years' },
  ];
  const c = childChoices(kids);
  assert.deepEqual(c.map(x => x.name), ['Ava Test', 'sam  example']);
  assert.equal(findChild(c, ' AVA test ').ageGroup, '3-4 Years');
  assert.equal(findChild(c, 'Ava'), null);
  assert.deepEqual(childChoices(null), []);
});
