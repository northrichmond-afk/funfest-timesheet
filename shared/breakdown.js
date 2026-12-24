// Timesheets › Summary by staff, opened up: the days behind each person's planned and paid totals. Pure, tested.
import { calcEntry, plannedHours, localDate } from './hours.js';

/**
 * Per person, their days in date order: { [staffId]: [{ date, entry, c, plan, plannedMins, state }] }.
 * entries: the period's shifts (with planned_shifts); plans: its rota shifts; rulesOf(staffId): their pay rules.
 * One line per shift worked, plus one per rota shift with no clock-in (state 'missed', or 'coming' from today on).
 * A clock-in with no rota shift of its own (the rota was filled in afterwards) is shown with that person's rota shift for
 * the day, at the same venue if there is one: for show only, their paid hours don't change.
 * The lines always add up to the summary: planned = the rota's hours, each rota shift once; paid = c.paidMins.
 */
export function staffBreakdown(entries = [], plans = [], rulesOf = () => ({}), today = localDate(new Date())) {
  const byId = new Map(plans.map(p => [p.id, p])), out = {}, used = new Set();
  const linked = new Set(entries.map(e => e.planned_shift_id).filter(Boolean));
  const sameDay = e => {
    const free = plans.filter(p => p.staff_id === e.staff_id && p.shift_date === localDate(e.actual_start) && !linked.has(p.id) && !used.has(p.id));
    return free.find(p => p.site_id === e.site_id) || free[0] || null;
  };
  const add = (id, line) => (out[id] ||= []).push(line);
  for (const entry of [...entries].sort((a, b) => new Date(a.actual_start) - new Date(b.actual_start))) {
    const rules = rulesOf(entry.staff_id), c = calcEntry(entry, entry.planned_shifts, rules);
    const plan = !entry.planned_shift_id ? sameDay(entry) : used.has(entry.planned_shift_id) ? null : byId.get(entry.planned_shift_id) || null;   // a second clock-in on the same rota shift doesn't count its hours twice
    if (plan) used.add(plan.id);
    add(entry.staff_id, { date: localDate(entry.actual_start), entry, c, plan, plannedMins: plan ? plannedHours(plan, rules).mins : null, state: c.open ? 'open' : 'worked' });
  }
  for (const p of plans) if (!used.has(p.id))
    add(p.staff_id, { date: p.shift_date, entry: null, c: null, plan: p, plannedMins: plannedHours(p, rulesOf(p.staff_id)).mins, state: p.shift_date < today ? 'missed' : 'coming' });
  for (const l of Object.values(out)) l.sort((a, b) => a.date.localeCompare(b.date));   // stable: same-day shifts stay in clock-in order
  return out;
}
