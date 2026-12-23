import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCode, qrPayload, parseScan } from '../shared/checkin.js';

test('check-in codes: random 12 characters, read back from a scan', () => {
  const c = newCode(n => new Uint8Array(n).map((_, i) => i * 7));
  assert.match(c, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.equal(parseScan(qrPayload(c)), c);
  assert.equal(parseScan(` ffh:${c.toLowerCase()} `), c);
  assert.equal(parseScan('https://example.com'), null);
  assert.equal(parseScan('FFH:SHORT'), null);
  assert.notEqual(newCode(), newCode());
});

import { familyKey, familyChildren, families, nextStep } from '../shared/checkin.js';
test('check-in codes: one per family (parent email), old per-child codes still work', () => {
  const a = { key: 'c1', name: 'Amy Lee', parent: { email: 'Mum@X.com', name: 'Jo Lee' }, orders: ['101'] };
  const b = { key: 'c2', name: 'Ben Lee', parent: { email: 'mum@x.com ', name: 'Jo Lee' }, orders: ['101'] };
  const c = { key: 'c3', name: 'Cat Day', parent: { email: '' }, orders: ['205'] };
  assert.equal(familyKey(a), 'mum@x.com'); assert.equal(familyKey(c), 'order:205');
  assert.deepEqual(families([a, b, c]).map(f => [f.key, f.kids.length]), [['mum@x.com', 2], ['order:205', 1]]);
  assert.deepEqual(familyChildren([a, b, c], { family_key: 'mum@x.com' }).map(k => k.key), ['c1', 'c2']);
  assert.deepEqual(familyChildren([a, b, c], { family_key: 'child:c3' }).map(k => k.key), ['c3']);
  assert.equal(nextStep({}), 'arrive'); assert.equal(nextStep({ arrived_at: 'x' }), 'depart'); assert.equal(nextStep({ arrived_at: 'x', departed_at: 'y' }), null);
});

test('not arrived, split into morning (AM) and afternoon (PM)', async () => {
  const { notArrivedBySession } = await import('../shared/checkin.js');
  const kids = [
    { key: 'a', session: 'All day' }, { key: 'b', session: 'AM' }, { key: 'c', session: 'PM' },
    { key: 'd', session: 'PM' }, { key: 'e', session: 'AM' }, { key: 'f', session: 'Day' },
  ];
  const att = { e: { arrived_at: 't' }, d: { absent_at: 't' } };
  assert.deepEqual(notArrivedBySession(kids, att), { am: 3, pm: 1, total: 4 });
  assert.deepEqual(notArrivedBySession([], {}), { am: 0, pm: 0, total: 0 });
});

test('attending children sections: to come AM / PM, here (checked out at the bottom), absent', async () => {
  const { attendanceGroups } = await import('../shared/checkin.js');
  const kids = [
    { key: 'a', name: 'Amy', session: 'All day' }, { key: 'b', name: 'Ben', session: 'PM' }, { key: 'c', name: 'Cal', session: 'AM' },
    { key: 'd', name: 'Dot', session: 'AM' }, { key: 'e', name: 'Eve', session: 'All day' }, { key: 'f', name: 'Fay', session: 'AM' },
    { key: 'g', name: 'Gus', session: 'PM' },
  ];
  const att = {
    c: { arrived_at: '2026-12-22T08:10:00Z', departed_at: '2026-12-22T12:05:00Z' },
    d: { arrived_at: '2026-12-22T08:00:00Z' },
    e: { arrived_at: '2026-12-22T08:20:00Z', departed_at: '2026-12-22T11:30:00Z' },
    f: { absent_at: '2026-12-22T09:00:00Z' },
  };
  const g = attendanceGroups(kids, att);
  assert.deepEqual(g.map(([k, l]) => [k, l.map(x => x.key)]), [
    ['AM', ['a']], ['PM', ['b', 'g']], ['Here', ['d']], ['Gone', ['e', 'c']], ['Absent', ['f']],
  ]);
  assert.deepEqual(attendanceGroups([], {}), []);
});

test('out for now (e.g. a doctor’s appointment) and back: own section, trips kept', async () => {
  const { attendanceGroups, outPatch, backPatch, outsText } = await import('../shared/checkin.js');
  const kids = [{ key: 'a', name: 'Amy', session: 'All day' }, { key: 'b', name: 'Ben', session: 'All day' }, { key: 'c', name: 'Cal', session: 'All day' }];
  const att = { a: { arrived_at: '2026-12-22T08:00:00Z', out_at: '2026-12-22T10:00:00Z' }, b: { arrived_at: '2026-12-22T08:05:00Z' },
    c: { arrived_at: '2026-12-22T08:10:00Z', departed_at: '2026-12-22T15:00:00Z', out_at: '2026-12-22T10:00:00Z' } };
  const g = Object.fromEntries(attendanceGroups(kids, att));
  assert.deepEqual(g.Out.map(k => k.key), ['a']);
  assert.deepEqual(g.Here.map(k => k.key), ['b']);
  assert.deepEqual(g.Gone.map(k => k.key), ['c'], 'checked out wins over out for now');
  const p = outPatch({ who: 'Sam Example', reason: 'Doctor', sig: null, at: '2026-12-22T10:15:00Z' });
  assert.equal(p.out_at, '2026-12-22T10:15:00Z'); assert.equal(p.out_by, 'Sam Example');
  const b = backPatch({ ...p, outs: [] }, { who: 'Sam Example', at: '2026-12-22T11:40:00Z' });
  assert.equal(b.out_at, null);
  assert.deepEqual(b.outs.map(o => [o.out_at, o.back_at, o.reason, o.back_by]), [['2026-12-22T10:15:00Z', '2026-12-22T11:40:00Z', 'Doctor', 'Sam Example']]);
  assert.deepEqual(outsText({ ...b, out_at: '2026-12-22T14:05:00Z', out_reason: 'Other' }), ['Out 10:15–11:40 (Doctor)', 'Out since 14:05 (Other)']);
});

test('group checkout: the other children on the same booking still at the club', async () => {
  const { bookingSiblings } = await import('../shared/checkin.js');
  const kids = [{ key: 'a', orders: ['101'] }, { key: 'b', orders: ['101', '102'] }, { key: 'c', orders: ['102'] }, { key: 'd', orders: ['103'] }, { key: 'e', orders: [101] }];
  const here = new Set(['a', 'b', 'd', 'e']);
  assert.deepEqual(bookingSiblings(kids, kids[0], k => here.has(k.key)).map(k => k.key), ['b', 'e']);
  assert.deepEqual(bookingSiblings(kids, kids[2], k => here.has(k.key)).map(k => k.key), ['b'], 'c has gone home or not arrived: only b');
  assert.deepEqual(bookingSiblings(kids, kids[3], () => true), []);
});

test('addComment: adds {at, by, text} newest last, ignores empty text', async () => {
  const { addComment, COMMENT_DEFAULT } = await import('../shared/checkin.js');
  assert.equal(COMMENT_DEFAULT, 'Parent was called');
  const one = addComment(null, ' Parent was called ', 'Sam', '2026-12-23T10:00:00Z');
  assert.deepEqual(one, [{ at: '2026-12-23T10:00:00Z', by: 'Sam', text: 'Parent was called' }]);
  const two = addComment(one, 'Picked up early', null, '2026-12-23T11:00:00Z');
  assert.equal(two.length, 2); assert.equal(two[1].by, null); assert.equal(one.length, 1);
  assert.equal(addComment(two, '   ', 'Sam'), two);
});

test('commentsBlock: lists the day\'s comments at checkout, names when several children', async () => {
  const { commentsBlock } = await import('../shared/checkin.js');
  assert.equal(commentsBlock([{ name: 'A', comments: [] }, { name: 'B' }]), '');
  const one = commentsBlock([{ name: 'Sam Test', comments: [{ at: '2026-12-23T10:00:00Z', by: 'Jo', text: 'Parent was called <ok>' }] }]);
  assert.match(one, /please tell the parent/); assert.match(one, /Parent was called &lt;ok&gt;/); assert.match(one, /10:00/); assert.doesNotMatch(one, /<b>Sam Test:/);
  const two = commentsBlock([{ name: 'A', comments: [{ text: 'x' }] }, { name: 'B', comments: [{ text: 'y' }] }]);
  assert.match(two, /<b>A:<\/b> x/); assert.match(two, /<b>B:<\/b> y/);
});
