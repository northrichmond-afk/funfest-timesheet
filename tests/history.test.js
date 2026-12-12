import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows } from '../admin/history.js';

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
