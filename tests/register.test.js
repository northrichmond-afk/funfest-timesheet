import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertTimes, followUps, nextAlertIn, callPatch, callText, unexplained, keyPeople, keyPersonOf, fixText, registerRows, registerPdf, REGISTER_COLS, pdfText } from '../shared/register.js';

const at = '2026-12-28T10:12:00Z';
const kids = [{ key: 'a', name: 'Ava Test', session: 'All day', ageGroup: '5-7 Years', orders: ['1'], parent: { name: 'Pat Test', phone: '07000 000001' } },
  { key: 'b', name: 'Ben Example', session: 'PM', ageGroup: '8-12 Years', orders: ['2'], parent: { name: 'Sam Example' } }];

test('children not arrived are flagged after their time, on past days if the register was used, never on days to come', () => {
  const t = alertTimes({}); assert.deepEqual(t, { am: '10:00', pm: '14:00' }); assert.equal(alertTimes({ arrivalAlert: { am: '09:30', pm: 'x' } }).am, '09:30');
  const late = (now, att = {}, day = '2026-12-28') => followUps(kids, att, day, t, new Date(now)).late.map(k => k.key);
  assert.deepEqual(late('2026-12-28T09:59:00Z'), []); assert.deepEqual(late('2026-12-28T10:00:00Z'), ['a']); assert.deepEqual(late('2026-12-28T14:00:00Z'), ['a', 'b']);
  assert.deepEqual(late('2026-12-28T15:00:00Z', { a: { arrived_at: at }, b: { absent_at: at, absent_note: 'Unwell' } }), []);
  assert.deepEqual(late('2026-12-29T08:00:00Z'), [], 'register not used that day'); assert.deepEqual(late('2026-12-29T08:00:00Z', { a: { arrived_at: at } }), ['b']);
  assert.deepEqual(late('2026-12-27T20:00:00Z'), []);
  assert.deepEqual(followUps(kids, {}, '2026-07-01', t, new Date('2026-07-01T09:00:00Z')).late.map(k => k.key), ['a'], 'British Summer Time');
  assert.equal(nextAlertIn(t, new Date('2026-12-28T09:59:00Z')), 61000); assert.equal(nextAlertIn(t, new Date('2026-12-28T15:00:00Z')), null);
});

test('a call is logged, and marks the child absent with the reason; no answer stays flagged', () => {
  const none = callPatch({}, { who: 'Pat (mother)', outcome: 'No answer', note: '', absent: false, by: 'Jo', at });
  assert.deepEqual(none, { absence_calls: [{ at, by: 'Jo', who: 'Pat (mother)', outcome: 'No answer', note: null }] });
  assert.equal(callText(none.absence_calls[0]), '10:12 Pat (mother): No answer (by Jo)');
  const sick = callPatch(none, { who: 'Pat', outcome: 'Not coming: unwell', note: 'back Wednesday', absent: true, by: 'Jo', at });
  assert.equal(sick.absent_note, 'Unwell · back Wednesday · told by Pat'); assert.equal(sick.absence_calls.length, 2); assert.equal(unexplained(sick), false);
  const gone = callPatch(none, { who: 'Pat', outcome: 'No answer', absent: true, at }); assert.equal(gone.absent_note, 'No reason known yet: no answer'); assert.equal(unexplained(gone), true);
  const blank = callPatch({}, { absent: true, at }); assert.equal(blank.absent_note, 'No reason known yet'); assert.equal(unexplained(blank), true);
  assert.equal(unexplained({ absent_at: at, absent_note: 'Called parent to confirm' }), false, 'notes from before');
  assert.deepEqual(callPatch(sick, { absent: false }), { absent_at: null, absent_note: null });
  assert.deepEqual(followUps(kids, { a: gone }, '2026-12-28', alertTimes(), new Date(at)).noReason.map(k => k.key), ['a']);
});

test('key people: the one saved, else the last one if they are at the club that day', () => {
  const m = keyPeople([...kids, { key: 'c' }], { a: { key_person: 'Old Name', key_person_id: null } },
    [{ child_key: 'b', key_person_id: 's1' }, { child_key: 'b', key_person_id: 's2' }, { child_key: 'c', key_person_id: 's9' }], [{ id: 's1', name: 'Jo' }]);
  assert.deepEqual([...m.values()], [{ id: '', name: 'Old Name' }, { id: 's1', name: 'Jo', suggested: true }, null]);
});

test('the printed register: as recorded, and the blank paper backup', () => {
  const fix = { what: 'arrived', from: '2026-12-28T09:31:00Z', to: '2026-12-28T08:55:00Z', reason: 'signed in late' };
  const att = { a: { key_person: 'Jo', arrived_at: '2026-12-28T08:55:00Z', dropped_off_by: 'Pat', arrival_signature: 'x', departed_at: '2026-12-28T17:01:00Z', time_fixes: [fix] }, b: { absent_at: at, absent_note: 'Unwell' } };
  assert.equal(fixText(att.a, 'arrived'), 'corrected from 09:31: signed in late'); assert.equal(fixText(att.a, 'departed'), '');
  const rows = registerRows(kids, att);
  assert.deepEqual(rows.map(r => r[1]), ['Ben Example', 'Ava Test'], 'by surname');
  assert.equal(rows[0][4], 'Absent'); assert.equal(rows[0][6], 'Unwell'); assert.equal(rows[0][3], 'Not recorded');
  assert.equal(rows[1][4], '08:55\nPat\n(signed)'); assert.equal(rows[1][5], '17:01'); assert.match(rows[1][6], /Arrival time corrected from 09:31/);
  const blank = registerRows(kids, att, { blank: true, details: new Map([['a', { medical_notes: 'Nut allergy\nmore' }]]), contacts: new Map([['a', { contacts: [{ name: 'Pat', relationship: 'mother', phone: '0700' }, { name: 'Gran', phone: '0701' }], security_word: 'secret' }]]) });
  assert.equal(blank[1][1], 'Ava Test\nMedical: Nut allergy'); assert.equal(blank[1][4], 'Pat (mother) 0700\nGran 0701'); assert.equal(blank[1][5], '');
  assert.ok(!JSON.stringify(blank).includes('secret'), 'never the collection password');
  for (const c of Object.values(REGISTER_COLS)) assert.equal(c.reduce((s, [, w]) => s + w, 0), 273);
  assert.equal(pdfText('Paweł → x'), 'Pawel to x');
  // the pages and text drawn (a stand-in for jsPDF)
  class Pdf { constructor() { this.n = 1; this.t = []; for (const f of ['setFont', 'setFontSize', 'setTextColor', 'setFillColor', 'setDrawColor', 'setLineWidth', 'rect']) this[f] = () => {}; }
    splitTextToSize(t) { return [t]; } text(t) { this.t.push(...[t].flat()); } addPage() { this.n++; } }
  const many = Array.from({ length: 45 }, () => blank[1]);
  for (const [r, b] of [[many, true], [rows, false]]) { const d = registerPdf(Pdf, r, { blank: b, club: 'Test Club', ofsted: '1', company: 'Test Ltd', day: 'Monday', staff: ['Jo'], printed: 'now' }); assert.equal(d.n > 1, b); assert.ok(d.t.includes('Ava Test')); assert.ok(d.t.some(t => t.includes('Staff: Jo'))); }
});

test('key person: the child\'s own first, else the rota\'s for their age group', () => {
  assert.deepEqual(keyPersonOf({ key_person: 'Al', key_person_id: 's2' }, { id: 's1', name: 'Jo' }), { id: 's2', name: 'Al' });
  assert.deepEqual(keyPersonOf({}, { id: 's1', name: 'Jo' }), { id: 's1', name: 'Jo', rota: true }); assert.equal(keyPersonOf(undefined, null), null);
  assert.deepEqual(registerRows(kids, {}, { planned: k => (k.key === 'a' ? { id: 's1', name: 'Jo' } : null) }).map(r => r[3]), ['Not recorded', 'Jo']);
});
