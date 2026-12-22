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

test('2021 accident form: the questions, read back from a form, and the rows the parent reads', async () => {
  const { ACCIDENT_FIELDS, OFFICE_FIELDS, accidentFormHTML, officeFormHTML, readAccidentForm, accidentRows, officeRows } = await import('../shared/accidents.js');
  const keys = ACCIDENT_FIELDS.map(f => f[0]);
  for (const k of ['involved', 'child_name', 'date_of_birth', 'occurred_at', 'location', 'lead_up', 'what_happened', 'first_aid', 'head_monitoring', 'head_info_shared', 'witnesses']) assert.ok(keys.includes(k), k);
  assert.ok(!keys.includes('injury') && !keys.includes('treated_by'));
  const html = accidentFormHTML({ child_name: 'Sam Example', occurred_at: '2026-12-18T10:00:00Z' }, { clubs: false }) + officeFormHTML({ riddor_reportable: false });
  assert.match(html, /<option selected>Child<\/option>/);
  assert.match(html, /name="head_info_shared"/);
  assert.match(html, /<option value="no" selected>No<\/option>/);
  // a stand-in for the browser's FormData: the "form" is just its filled-in values
  const saved = globalThis.FormData;
  globalThis.FormData = class { constructor(v) { this.v = v; } has(k) { return k in this.v; } get(k) { return this.v[k] ?? null; } };
  const filled = { involved: 'Child', child_name: 'Sam Example', occurred_at: '2026-12-18T10:00', date_of_birth: '', lead_up: 'Running', what_happened: 'Fell', head_info_shared: 'on', ofsted_reportable: 'yes', riddor_reportable: 'no' };
  const row = readAccidentForm(filled), office = readAccidentForm(filled, OFFICE_FIELDS);
  globalThis.FormData = saved;
  assert.equal(row.involved, 'Child');
  assert.equal(row.head_info_shared, true);
  assert.equal(row.date_of_birth, null);
  assert.equal(row.ofsted_reportable, undefined, 'office answers only come from the office list');
  assert.equal(office.ofsted_reportable, true);
  assert.equal(office.riddor_reportable, false);
  const rows = Object.fromEntries(accidentRows({ child_name: 'Sam Example', occurred_at: '2026-12-18T10:00:00Z', lead_up: 'Running', what_happened: 'Fell', injury: 'Graze' }));
  assert.equal(rows['Events leading up to it'], 'Running');
  assert.equal(rows.Injury, 'Graze', 'older forms still show their injury answer');
  assert.deepEqual(officeRows({ ofsted_reportable: false, office_action: 'RA updated' }), [['Reportable to Ofsted', 'No'], ['Action taken', 'RA updated']]);
});

test('accident forms linked to the child by register key; staff / witness names picked from the staff at the club', async () => {
  const { accidentsFor, childChoices, toggleName, linkedStaff } = await import('../shared/accidents.js');
  const forms = [
    { id: 1, child_name: 'A. Patel', child_key: 'k1', occurred_at: '2026-12-14T09:00:00Z' },
    { id: 2, child_name: 'Ava Patel', occurred_at: '2026-12-14T10:00:00Z' },
    { id: 3, child_name: 'Leo', child_key: 'k9', occurred_at: '2026-12-14T11:00:00Z' },
  ];
  assert.deepEqual(accidentsFor(forms, ['Ava Patel'], ['k1']).map(a => a.id), [1, 2]);
  assert.deepEqual(accidentsFor(forms, ['Ava Patel']).map(a => a.id), [2], 'no key given: names only');
  const c = childChoices([{ name: 'Zoe Test', key: 'z' }, { name: 'Ava Test', key: 'a' }, { name: 'Max Test', key: 'm' }], ['z']);
  assert.deepEqual(c.map(x => [x.name, x.here]), [['Zoe Test', true], ['Ava Test', false], ['Max Test', false]], 'arrived children first');
  assert.equal(c[0].key, 'z');
  assert.equal(toggleName('', 'Sam Example'), 'Sam Example');
  assert.equal(toggleName('Sam Example', 'Jo Test'), 'Sam Example, Jo Test');
  assert.equal(toggleName('Sam Example, jo  test', 'Jo Test'), 'Sam Example');
  const staff = [{ id: 's1', name: 'Sam Example' }, { id: 's2', name: 'Jo Test' }];
  assert.deepEqual(linkedStaff('sam example, Someone Else', staff), ['s1']);
  assert.deepEqual(linkedStaff('', staff), []);
});

test('accident form: every text box has a clear Paste button; pasted text is added to what is there', async () => {
  const { accidentFormHTML, officeFormHTML, withPasted } = await import('../shared/accidents.js');
  const html = accidentFormHTML({});
  for (const k of ['child_name', 'location', 'lead_up', 'what_happened', 'first_aid', 'witnesses']) assert.match(html, new RegExp(`data-paste="${k}"`), k);
  assert.match(officeFormHTML({}), /data-paste="office_action"/);
  assert.doesNotMatch(html, /data-paste="occurred_at"/);
  assert.equal(withPasted('', ' Fell over '), 'Fell over');
  assert.equal(withPasted('Playground', 'near the slide', false), 'Playground near the slide');
  assert.equal(withPasted('Line one\n', 'Line two', true), 'Line one\nLine two');
  assert.equal(withPasted('Keep', '   '), 'Keep');
});
