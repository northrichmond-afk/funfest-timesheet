import test from 'node:test';
import assert from 'node:assert/strict';
import { siteName, clubTitle, cleanContent, contentProblem, docFacts, riskDocHTML, riskDocPdf, COLUMNS } from '../shared/riskdoc.js';

const row = { item: 'Hall', hazard: 'Wet floor', harm: 'Children: slips', controls: '- Mop\n- Sign', level: 'Medium', left: 'Low', further: 'No' };
const f = { title: 'Crafts', review_on: '2027-07-01' };

test('every form’s title is the club’s name and site', () => {
  assert.equal(clubTitle({ name: 'Riverside', venue: 'Oak Primary School (1 High Street, AB1 2CD)' }), 'Fun Fest Riverside, Oak Primary School');
  assert.equal(clubTitle({ name: 'Hilltop', venue: 'St Mary’s School, 2 The Green' }), 'Fun Fest Hilltop, St Mary’s School');
  assert.equal(clubTitle({ name: 'Fun Fest Hilltop', venue: '' }), 'Fun Fest Hilltop');
  assert.equal(clubTitle({ name: 'Oak School', venue: 'Oak School, 3 Road' }), 'Fun Fest Oak School');
  assert.equal(siteName(null), '');
});
test('tidied for saving: blank rows, lines and parts go, and nothing is invented', () => {
  const c = cleanContent({ written: ' July 2026 ', rows: [{ ...row, level: '', junk: 'x' }, { item: '  ' }], sections: [{ title: 'Also', lines: 'a\n\n b ' }, { title: '', lines: [] }] });
  assert.deepEqual(c, { written: 'July 2026', rows: [{ ...row, level: '' }], sections: [{ title: 'Also', lines: ['a', 'b'] }] });
  assert.deepEqual(cleanContent(c), c);
  assert.equal(contentProblem(c), '');
  assert.match(contentProblem(cleanContent({})), /at least one risk/);
  assert.match(contentProblem(cleanContent({ rows: [{ controls: 'x' }] })), /Each row/);
  assert.match(contentProblem(cleanContent({ sections: [{ title: '', lines: ['x'] }] })), /heading/);
});
test('the page shows the day, the assessor and every column, with the words escaped', () => {
  const c = cleanContent({ rows: [{ ...row, item: '<b>Hall</b>' }] }), html = riskDocHTML(f, c, { heading: 'Fun Fest Riverside, Oak', day: '2026-12-21', name: 'Ann Example' });
  assert.match(html, /Fun Fest Riverside, Oak/); assert.match(html, /21 December 2026/); assert.match(html, /Ann Example/); assert.match(html, /1 July 2027/);
  assert.ok(!html.includes('<b>Hall</b>')); for (const [, l] of COLUMNS) assert.ok(html.includes(l));
  assert.deepEqual(docFacts({}, c)[2], ['Review date', 'Not set']);
});
test('the PDF keeps every line, also of a row longer than a page', () => {
  const out = []; let pages = 1;
  class Doc { setFont() {} setFontSize() {} setTextColor() {} setDrawColor() {} setFillColor() {} rect() {} addImage() {} addPage() { pages++; } splitTextToSize(t) { return [t]; } text(t, x, y) { for (const [i, l] of [].concat(t).entries()) { out.push(l); assert.ok(y + i * 3.6 <= 204, `${l} is off the page`); } } }
  const lines = Array.from({ length: 90 }, (_, i) => `line ${i}`);
  riskDocPdf(Doc, f, cleanContent({ rows: [row, { ...row, controls: lines.join('\n') }], sections: [{ title: 'Emergency', lines: ['Ring 999'] }] }), { heading: 'T', printed: 'now',
    record: { day: '2026-12-21', staff_name: 'Ann Example', done_at: '2027-01-02T10:00:00Z', checks: [{ q: 'Read?', a: 'yes' }], risks: [], signatures: [{ name: 'Ann Example', signed_at: '2027-01-02T10:00:00Z' }] } });
  for (const l of [...lines, 'Ring 999', 'Read?']) assert.equal(out.filter(x => x === l).length, 1, l);
  assert.ok(pages >= 3); assert.ok(out.some(x => /^Filed late/.test(x)));
});
