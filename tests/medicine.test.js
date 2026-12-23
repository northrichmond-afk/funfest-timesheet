import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMedicineIn, medicineDue, medicineInBlock, medicineOutBlock, medicineOutOk } from '../shared/medicine.js';

// a tiny stand-in for the dialog: answers keyed by input name
const root = (vals) => ({ querySelector: sel => {
  const radio = sel.match(/^input\[name="med_(.+)"\]:checked$/); if (radio) return vals[`med_${radio[1]}`] ? { value: vals[`med_${radio[1]}`] } : null;
  const txt = sel.match(/^input\[name="medtxt_(.+)"\]$/); if (txt) return { value: vals[`medtxt_${txt[1]}`] || '' };
  if (sel === '[name=medBack]') return 'medBack' in vals ? { checked: vals.medBack } : null;
  return null;
} });

test('medicine at drop-off: must answer; Yes needs what and where', () => {
  const kids = [{ key: 'a', name: 'Ava' }, { key: 'b', name: 'Ben' }];
  assert.equal(readMedicineIn(root({ med_a: 'no' }), kids).ok, false, 'Ben not answered');
  assert.match(readMedicineIn(root({ med_a: 'no', med_b: 'yes' }), kids).error, /Ben/);
  assert.deepEqual(readMedicineIn(root({ med_a: 'no', med_b: 'yes', medtxt_b: ' EpiPen ×2, office ' }), kids), { ok: true, given: { b: 'EpiPen ×2, office' } });
  assert.match(medicineInBlock(kids), /EpiPen/);
});

test('medicine at collection: due until given back, and the box must be ticked', () => {
  const kids = [{ key: 'a', name: 'Ava' }, { key: 'b', name: 'Ben' }, { key: 'c', name: 'Cal' }];
  const att = { a: { medicine: 'Inhaler', medicine_in_at: 'T' }, b: { medicine: 'EpiPen', medicine_in_at: 'T', medicine_returned_at: 'T2' } };
  assert.deepEqual(medicineDue(kids, att), [{ key: 'a', name: 'Ava', medicine: 'Inhaler' }]);
  assert.equal(medicineOutBlock([]), '');
  assert.match(medicineOutBlock(medicineDue(kids, att)), /Inhaler/);
  assert.equal(medicineOutOk(root({ medBack: false })), false);
  assert.equal(medicineOutOk(root({ medBack: true })), true);
  assert.equal(medicineOutOk(root({})), true, 'nothing to give back');
});

test('hasMedical: yellow highlight only for children with medical notes', async () => {
  const { hasMedical } = await import('../shared/medicine.js');
  const d = new Map([['a', { medical_notes: 'Nut allergy: EpiPen' }], ['b', { medical_notes: '  ' }], ['c', { date_of_birth: '2020-01-01' }]]);
  assert.equal(hasMedical(d, { key: 'a' }), true);
  assert.equal(hasMedical(d, { key: 'b' }), false);
  assert.equal(hasMedical(d, { key: 'c' }), false);
  assert.equal(hasMedical(d, { key: 'x' }), false);
  assert.equal(hasMedical(undefined, { key: 'a' }), false);
});

test('medicineKids: only children with a medical note are asked, with its first line', async () => {
  const { medicineKids, medicineInBlock } = await import('../shared/medicine.js');
  const notes = new Map([['a', 'Allergy to kiwi, has an EpiPen\nmore'], ['b', '  ']]);
  const got = medicineKids([{ key: 'a', name: 'A' }, { key: 'b', name: 'B' }, { key: 'c', name: 'C' }], k => notes.get(k.key));
  assert.deepEqual(got, [{ key: 'a', name: 'A', note: 'Allergy to kiwi, has an EpiPen' }]);
  assert.equal(medicineInBlock([]), '');
  assert.match(medicineInBlock(got), /has an EpiPen/);
});
