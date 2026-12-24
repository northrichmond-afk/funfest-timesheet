import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUkDate, registerDay, clubForLocation, mergeChildDetails, cleanNote, dobBookmarklet } from '../shared/dobsync.js';

test('head office registers: dates, day, club', () => {
  assert.equal(parseUkDate('21/01/2021'), '2021-01-21');
  assert.equal(parseUkDate('1/2/2020'), '2020-02-01');
  assert.equal(parseUkDate('31/13/2020'), null);
  assert.equal(parseUkDate(''), null);
  assert.equal(registerDay('Registers - Tue 22nd Dec 2026'), '2026-12-22');
  assert.equal(registerDay('Registers - Fri 1st Aug 2025'), '2025-08-01');
  assert.equal(registerDay('nothing'), null);
  const clubs = [['club-a', 'Fun Fest Riverside'], ['club-b', 'Hilltop']];
  assert.equal(clubForLocation('Riverside', clubs), 'club-a');
  assert.equal(clubForLocation('hilltop', clubs), 'club-b');
  assert.equal(clubForLocation('Elsewhere', clubs), null);
});

test('head office registers: fill only what the child record lacks, keyed like the bookings', () => {
  assert.equal(cleanNote(' N/A '), ''); assert.equal(cleanNote('none'), ''); assert.equal(cleanNote('Nut allergy: EpiPen'), 'Nut allergy: EpiPen');
  assert.equal(cleanNote('not applicable'), ''); assert.equal(cleanNote('na'), ''); assert.equal(cleanNote('None.'), ''); assert.equal(cleanNote('Nasal spray'), 'Nasal spray');
  const kids = [{ child: 'Ava Test', child_id: 'id1' }, { child: 'Ben Example', child_id: '' }];
  const list = [
    { name: 'Ava  Test', dob: '04/05/2018', medical: 'Asthma: inhaler', send: 'N/A' },
    { name: 'Ben Example', dob: '01/02/2019', medical: '', send: '' },
    { name: 'Cal New', dob: 'n/a', medical: '', send: '' },
    { name: 'Dee Known', dob: '02/03/2017', medical: 'Hay fever', send: 'Needs quiet space' },
  ];
  const existing = new Map([['dee known', { child_key: 'dee known', child_name: 'Dee Known', date_of_birth: '2017-03-02', medical_notes: 'Typed by admin', medical_source: 'admin', send_notes: null }]]);
  const rows = mergeChildDetails(list, kids, 'club-a', existing, 'T');
  const by = Object.fromEntries(rows.map(r => [r.child_key, r]));
  assert.deepEqual(Object.keys(by).sort(), ['ben example', 'dee known', 'id1']);
  assert.equal(by.id1.date_of_birth, '2018-05-04'); assert.equal(by.id1.medical_notes, 'Asthma: inhaler'); assert.equal(by.id1.medical_source, 'head office'); assert.equal(by.id1.send_notes, null);
  assert.equal(by['dee known'].medical_notes, 'Typed by admin', 'never overwrites'); assert.equal(by['dee known'].send_notes, 'Needs quiet space'); assert.equal(by['dee known'].send_source, 'head office');
  const bm = decodeURIComponent(dobBookmarklet('https://example.com/admin/#dob-import', 'https://example.com'));
  assert.match(bm, /Medical Notes/); assert.match(bm, /SEND Notes/);
  assert.match(bm, /Security Word/); assert.match(bm, /Contact Info/);
  assert.doesNotMatch(bm, /Address|School|Postcode/i, 'never home addresses or schools');
  assert.doesNotThrow(() => new Function(bm.replace(/^javascript:/, '')), 'the bookmark is valid JavaScript');
});
