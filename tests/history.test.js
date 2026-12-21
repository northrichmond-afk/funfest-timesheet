import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, fixRange, searchRows, MAX_DAYS } from '../admin/history.js';

test('history: attendance and shift changes for a day, newest first, with who did it', () => {
  const rows = historyRows({
    attendance: [
      { at: '2026-12-12T09:05:00Z', day: '2026-12-12', child_name: 'Sam Lee', action: 'arrived', detail: 'Mum', by_name: 'Admin One' },
      { at: '2026-12-12T09:20:00Z', day: '2026-12-12', child_name: 'Sam Lee', action: 'undo arrived', by_name: 'Admin Two' },
    ],
    adjustments: [{ changed_at: '2026-12-12T10:00:00Z', field_changed: 'venue', old_value: 'Hall A', new_value: 'Hall B', reason: 'wrong hall', changed_by: 's1',
      time_entries: { staff_id: 's2', site_id: 'v2' } }],
  }, { staffName: id => ({ s1: 'Admin One', s2: 'Jo Staff' }[id] || '—'), siteName: () => 'Hall B' });
  assert.deepEqual(rows.map(r => [r.what, r.who, r.by]), [
    ['Venue', 'Jo Staff', 'Admin One'], ['Arrived undone', 'Sam Lee', 'Admin Two'], ['Arrived', 'Sam Lee', 'Admin One']]);
  assert.equal(rows[0].detail, 'Hall A → Hall B · wrong hall');
  assert.equal(rows[2].detail, 'Mum');
});

test('history and Setup: club deletions listed with what was deleted', async () => {
  const rows = historyRows({ deletions: [{ at: '2026-12-12T11:00:00Z', target: 'hounslow', target_name: 'Fun Fest Hounslow', by_name: 'Admin One',
    counts: { venues: 1, 'website orders': 120, 'AutoPay lines': 0 } }] });
  assert.deepEqual([rows[0].what, rows[0].who, rows[0].by, rows[0].detail], ['Club data deleted', 'Fun Fest Hounslow', 'Admin One', '1 venues, 120 website orders']);
  const { countsText } = await import('../admin/clubs.js');
  assert.equal(countsText({ venues: 2, 'rota shifts': 0, 'timesheet entries': 5 }), '2 venues, 5 timesheet entries');
});

test('history: staff account deletions are labelled', () => {
  const rows = historyRows({ deletions: [{ at: '2026-12-12T11:00:00Z', kind: 'staff', target_name: 'Arch Person', by_name: 'Admin One', counts: { files: 2 } }] });
  assert.deepEqual([rows[0].what, rows[0].who, rows[0].detail], ['Staff account deleted', 'Arch Person', '2 files']);
});

test('history date range: swapped, one-sided and over-long ranges are put right', () => {
  assert.deepEqual(fixRange('2026-12-01', '2026-12-10'), { from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(fixRange('2026-12-10', '2026-12-01'), { from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(fixRange('', '2026-12-05'), { from: '2026-12-05', to: '2026-12-05' });
  const r = fixRange('2025-01-01', '2026-12-31');
  assert.equal(r.from, '2025-01-01');
  assert.equal(Math.round((new Date(r.to) - new Date(r.from)) / 864e5) + 1, MAX_DAYS);
});

test('history search: every word typed must appear somewhere in the row', () => {
  const rows = [
    { who: 'Sam Example', what: 'Arrived', kind: 'Attending children', detail: '', by: 'Jo Admin' },
    { who: 'Alex Staff', what: 'Start time', kind: 'Shift changes', detail: '09:00 → 08:30 · forgot to clock in', by: 'Jo Admin' },
  ];
  assert.equal(searchRows(rows, '').length, 2);
  assert.deepEqual(searchRows(rows, 'sam').map(r => r.who), ['Sam Example']);
  assert.deepEqual(searchRows(rows, 'jo FORGOT').map(r => r.who), ['Alex Staff']);
  assert.equal(searchRows(rows, 'nobody').length, 0);
});

test('history: deleted shifts show the shift and the reason', () => {
  const rows = historyRows({ deletions: [{ at: '2026-12-19T09:00:00Z', kind: 'shift', target_name: 'Sam Staff', by_name: 'Admin One',
    counts: { shift: 'Mon 21 Dec 2026 08:00–18:00', venue: 'School A', reason: 'Clocked in by mistake', changes: 1, breaks: 0 } }] });
  assert.equal(rows[0].what, 'Shift deleted');
  assert.equal(rows[0].who, 'Sam Staff');
  assert.equal(rows[0].detail, 'Mon 21 Dec 2026 08:00–18:00 · School A · reason: Clocked in by mistake');
});

test('history: mobile phone hand-ins are listed under Mobile phones', () => {
  const rows = historyRows({ phone: [{ at: '2026-12-21T08:02:00Z', staff_id: 's1', site_id: 'v1', event: 'asked_yes' },
    { at: '2026-12-21T12:30:00Z', staff_id: 's1', site_id: 'v1', event: 'check_out' }] },
  { staffName: id => (id === 's1' ? 'Sam Staff' : '—'), siteName: () => 'School A' });
  assert.deepEqual(rows.map(r => [r.kind, r.who, r.what, r.detail]), [
    ['Mobile phones', 'Sam Staff', 'Phone taken out from reception', 'School A'],
    ['Mobile phones', 'Sam Staff', 'Phone handed in at the start of the shift', 'School A'],
  ]);
});
