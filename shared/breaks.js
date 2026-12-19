// Breaks staff record themselves (staff app › Today › Start break / End break; table shift_breaks, migration 065).
// Recorded and shown only: pay uses the unpaid break rule (calcEntry).
import { localTime, fmtHours } from './hours.js';

const MIN = 60000;

/** Breaks of one shift: { count, mins, open (the break still running, or null), times: '10:15–10:30, 13:00–…' } */
export function breakSummary(breaks, now = new Date()) {
  const list = [...(breaks || [])].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  let mins = 0;
  for (const b of list) mins += Math.max(0, Math.round(((b.ended_at ? new Date(b.ended_at) : now) - new Date(b.started_at)) / MIN));
  return { count: list.length, mins, open: list.find(b => !b.ended_at) || null,
    times: list.map(b => `${localTime(b.started_at)}–${b.ended_at ? localTime(b.ended_at) : '…'}`).join(', ') };
}

/** Short label, e.g. "☕ 2 breaks, 0h 35m (10:15–10:30, 13:00–13:20)" ('' when none). */
export function breakLabel(breaks, now) {
  const s = breakSummary(breaks, now);
  return s.count ? `☕ ${s.count === 1 ? '1 break' : `${s.count} breaks`}, ${fmtHours(s.mins)} (${s.times})` : '';
}

/** Group rows by time_entry_id. */
export const byEntry = rows => (rows || []).reduce((m, b) => ((m[b.time_entry_id] ||= []).push(b), m), {});
