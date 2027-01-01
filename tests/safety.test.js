import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CHECKS, allChecks, activeChecks, cleanChecks, checkState, missedChecks, openProblems, checkProblem, resultText, safetyPdf } from '../shared/safety.js';
import { DEFAULT_FEATURES } from '../shared/features.js';
import { canUse } from '../shared/roles.js';

const open = DEFAULT_CHECKS[0], box = DEFAULT_CHECKS.find(c => c.key === 'firstaid');
const rec = (kind, day, x = {}) => ({ id: `${kind}${day}`, kind, title: kind, day, done_at: `${day}T08:00:00Z`, staff_name: 'Ann', items: [], open_issues: 0, voided_at: null, ...x });

test('starter checklists until a business saves its own; off ones are kept but not used', () => {
  assert.deepEqual(allChecks({}).map(c => c.key), ['open', 'close', 'firstaid', 'drill', 'risk']);
  const d = { safetyChecks: [{ key: 'open', name: ' My  check ', every: '7', items: ['', ' A ', 'B'] }, { key: 'open', name: 'twice', items: ['x'] }, { key: 'close', name: 'Close', every: 1, off: true, items: ['x'] }, { key: 'z', name: 'Empty', items: [] }] };
  assert.deepEqual(allChecks(d), [{ key: 'open', name: 'My check', every: 7, off: false, items: ['A', 'B'] }, { key: 'close', name: 'Close', every: 1, off: true, items: ['x'] }]);
  assert.deepEqual(activeChecks(d).map(c => c.key), ['open']);
  assert.equal(cleanChecks([{ key: 'a', name: 'a', every: 5, items: ['q'] }])[0].every, 1);
});
test('a daily check is done, to do, missed or not needed', () => {
  const r = [rec('open', '2026-12-21')];
  assert.equal(checkState(open, r, '2026-12-21', { today: '2026-12-22' }).state, 'done');
  assert.equal(checkState(open, r, '2026-12-22', { today: '2026-12-22' }).state, 'todo');
  assert.equal(checkState(open, r, '2026-12-22', { today: '2026-12-23' }).state, 'missed');
  assert.equal(checkState(open, r, '2026-12-25', { today: '2026-12-25', open: false }).state, 'closed');
  assert.equal(checkState(open, [rec('open', '2026-12-21', { voided_at: 'x' })], '2026-12-21').state, 'todo', 'a mistake doesn’t count');
});
test('a weekly check is due again seven days later', () => {
  const r = [rec('firstaid', '2026-12-21')];
  assert.deepEqual([checkState(box, r, '2026-12-27').state, checkState(box, r, '2026-12-27').next], ['ok', '2026-12-28']);
  assert.equal(checkState(box, r, '2026-12-28').state, 'todo');
  assert.equal(checkState(box, [], '2026-12-28').state, 'todo');
});
test('missed daily checks: only club days after the first one ever done, never today', () => {
  const r = [rec('open', '2026-12-21'), rec('open', '2026-12-23')], days = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
  assert.deepEqual(missedChecks(DEFAULT_CHECKS, r, days, { from: '2026-12-01', to: '2026-12-31', today: '2026-12-24' }), [{ day: '2026-12-22', kind: 'open', title: 'Opening check' }]);
});
test('problems stay open until put right, and the form needs every answer', () => {
  const r = rec('open', '2026-12-21', { open_issues: 1, items: [{ q: 'A', a: 'no', note: 'Broken' }, { q: 'B', a: 'no', note: 'x', fixed: { at: 'x' } }, { q: 'C', a: 'yes' }] });
  assert.deepEqual(openProblems([r]).map(p => [p.i, p.note]), [[0, 'Broken']]);
  assert.equal(openProblems([{ ...r, voided_at: 'x' }]).length, 0);
  assert.equal(resultText(r), '1 to put right');
  assert.equal(resultText(rec('open', 'x', { items: [{ a: 'yes' }] })), 'All OK');
  assert.match(checkProblem([{ a: '' }, { a: 'yes' }]), /One question/);
  assert.match(checkProblem([{ a: 'no', note: ' ' }]), /what the problem is/);
  assert.equal(checkProblem([{ a: 'no', note: 'Door' }, { a: 'na' }]), '');
});
test('the PDF holds the answers, the problem, the fix, the missed days and who did it', () => {
  const out = [];
  class Doc { constructor() { return new Proxy(this, { get: (t, k) => (k === 'splitTextToSize' ? s => [s] : k === 'text' ? s => { out.push(String(s)); } : k === 'then' ? undefined : () => {}) }); } }
  safetyPdf(Doc, [rec('open', '2026-12-21', { extra: { minutes: '3' }, items: [{ q: 'Doors', a: 'no', note: 'Stuck', fixed: { at: '2026-12-21T10:00:00Z', by: 'Bob', note: 'Oiled' } }] })],
    { club: 'Test', range: 'x', printed: 'now', missed: [{ day: '2026-12-22', title: 'Opening check' }] });
  const all = out.join('\n');
  for (const t of ['Doors', 'Problem: Stuck', 'by Bob: Oiled', 'Done by Ann', 'Minutes until everyone was out: 3']) assert.ok(all.includes(t), t);
  assert.match(all, /22 December 2026: Opening check/);
});
test('switched on for new franchisees, in the SQL too, and offered offline', () => {
  assert.ok(DEFAULT_FEATURES.includes('safety'));
  const sql = readFileSync(new URL('../supabase/104_safety_checks.sql', import.meta.url), 'utf8');
  const list = /else array\[([^\]]+)\]/.exec(sql)[1].replace(/'/g, '').split(',');
  assert.deepEqual([...list].sort(), [...DEFAULT_FEATURES].sort());
  assert.equal(canUse({ job_role: 'play_worker' }, 'safety', { play_worker: ['today'] }), false);
  const sw = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
  for (const f of ['./safety.js', '../shared/safety.js', '../shared/safetyform.js']) assert.ok(sw.includes(`'${f}'`), f);
});
