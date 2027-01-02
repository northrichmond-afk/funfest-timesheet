import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSpots } from '../shared/riskstamp.js';

const i = (s, x, y, w = s.length * 5) => ({ s, x, y, w, h: 11 }), page = (...items) => ({ w: 840, h: 595, items });
const got = spots => spots.map(s => `${s.what}${s.p}`).join(' ');

test('the heading’s date: the old one is written over, an empty one filled in', () => {
  const a = findSpots([page(i('Date of', 470, 501), i('assessment:', 470, 489), i('October 2025', 560, 501), i('Review date:', 660, 501), i('October 2026', 760, 501))]);
  assert.equal(got(a), 'date0'); assert.equal(a[0].x, 560); assert.equal(a[0].cover.length, 1);
  const b = findSpots([page(i('Date of', 470, 501, 40), i('assessment:', 470, 489, 60), i('Review date:', 660, 501))]);
  assert.equal(b[0].cover, null); assert.ok(b[0].x > 530 && b[0].x < 660);
});
test('lines to fill in: the assessor’s, never the manager’s', () => {
  const s = findSpots([page(i('Name of Assessor ……………………', 40, 102), i('Manager’s Signature ……………', 380, 102), i('Date…………', 700, 102))]);
  assert.equal(got(s), 'name0 date0'); assert.ok(s[0].x > 110);
  const t = findSpots([page(i('Name of Assessor: …………', 40, 102), i('Signature …………', 400, 102), i('Name of Manager', 40, 87), i('Signature ……………', 400, 87))]);
  assert.equal(got(t), 'name0 sign0'); assert.equal(t[1].y, 102);
  const u = findSpots([page(i('Name of Assessors: Pat Sample/Manager (Print Name)', 40, 474), i('Signature …Pat Sample………', 40, 444))]);
  assert.equal(got(u), 'name0 sign0'); assert.ok(u[0].label && u[0].cover && u[1].cover, 'the typed name goes');
});
test('tables of signatures: the first row, and the people involved only when there’s nowhere else', () => {
  const s = findSpots([page(), page(i('Date', 40, 516), i('Name of Assessor', 120, 516), i('Signature', 300, 516), i('Date', 420, 516), i('Name of', 540, 516), i('Assessor', 540, 498), i('Signature', 660, 516))]);
  assert.equal(got(s), 'name1 date1 sign1'); assert.ok(s.every(x => x.y < 498)); assert.deepEqual(s.map(x => x.x), [120, 40, 300]);
  const people = page(i('Name of Persons involved in the', 40, 486), i('Signature', 300, 486), i('Date', 460, 486));
  assert.equal(got(findSpots([people])), 'name0 sign0 date0'.replace('sign0 date0', 'date0 sign0'));
  assert.equal(got(findSpots([page(i('Name of Assessor ………………', 40, 102)), people])), 'name0');
  assert.equal(got(findSpots([page(i('Name of Assessor', 40, 63), i('Date of assessment/activity', 600, 63))])), '', 'its rows are on the next page');
});
