// Timesheets › Summary by staff, opened up: the days behind each person's planned and paid totals. Pure, tested.
import { calcEntry, plannedHours, localDate } from './hours.js';

/**
 * Per person, their days in date order: { [staffId]: [{ date, entry, c, plan, plannedMins, state }] }.
 * entries: the period's shifts (with planned_shifts); plans: its rota shifts; rulesOf(staffId): their pay rules.
 * One line per shift worked, plus one per rota shift with no clock-in (state 'missed', or 'coming' from today on), so
 * the lines always add up to the summary: planned = the rota's hours, each rota shift once; paid = c.paidMins.
 */
export function staffBreakdown(entries = [], plans = [], rulesOf = () => ({}), today = localDate(new Date())) {
  const byId = new Map(plans.map(p => [p.id, p])), out = {}, used = new Set();
  const add = (id, line) => (out[id] ||= []).push(line);
  for (const entry of [...entries].sort((a, b) => new Date(a.actual_start) - new Date(b.actual_start))) {
    const rules = rulesOf(entry.staff_id), c = calcEntry(entry, entry.planned_shifts, rules);
    const plan = used.has(entry.planned_shift_id) ? null : byId.get(entry.planned_shift_id) || null;   // a second clock-in on the same rota shift doesn't count its hours twice
    if (plan) used.add(plan.id);
    add(entry.staff_id, { date: localDate(entry.actual_start), entry, c, plan, plannedMins: plan ? plannedHours(plan, rules).mins : null, state: c.open ? 'open' : 'worked' });
  }
  for (const p of plans) if (!used.has(p.id))
    add(p.staff_id, { date: p.shift_date, entry: null, c: null, plan: p, plannedMins: plannedHours(p, rulesOf(p.staff_id)).mins, state: p.shift_date < today ? 'missed' : 'coming' });
  for (const l of Object.values(out)) l.sort((a, b) => a.date.localeCompare(b.date));   // stable: same-day shifts stay in clock-in order
  return out;
}
