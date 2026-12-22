import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUkDate, registerDay, clubForLocation, dobRows, dobBookmarklet } from '../shared/dobsync.js';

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

test('head office registers: only new dates of birth, keyed like the bookings', () => {
  const kids = [{ child: 'Ava Test', child_id: 'id1' }, { child: 'Ben Example', child_id: '' }];
  const list = [{ name: 'Ava  Test', dob: '04/05/2018' }, { name: 'Ben Example', dob: '01/02/2019' }, { name: 'Cal New', dob: 'n/a' }, { name: 'Dee Known', dob: '02/03/2017' }];
  const rows = dobRows(list, kids, 'club-a', new Set(['dee known']), 'T');
  assert.deepEqual(rows.map(r => [r.child_key, r.date_of_birth]), [['id1', '2018-05-04'], ['ben example', '2019-02-01']]);
  assert.equal(rows[0].updated_by, 'head office registers');
  const bm = dobBookmarklet('https://example.com/admin/#dob-import', 'https://example.com');
  assert.match(bm, /^javascript:/);
  assert.doesNotMatch(decodeURIComponent(bm), /Medical|SEND Notes|Security Word/, 'reads names and dates of birth only');
});
