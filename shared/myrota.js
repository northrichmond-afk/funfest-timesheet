// Staff app › My hours › My rota: the shifts an admin has put this person on (planned_shifts), today onwards.
import { plannedHours } from './hours.js';

const hm = t => String(t || '').slice(0, 5);

/** Upcoming rota shifts, soonest first: { id, date, start, end, venue, breakMins, mins, today }.
 *  rules: as for calcEntry, so the break is only taken from a full day, like the pay. */
export function myRota(plans, today, rules = {}) {
  return (plans || [])
    .filter(p => p.shift_date >= today)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || hm(a.expected_start).localeCompare(hm(b.expected_start)))
    .map(p => {
      const { breakMins, mins } = plannedHours(p, rules);
      return { id: p.id, date: p.shift_date, start: hm(p.expected_start), end: hm(p.expected_end),
        venue: p.sites?.name || '', breakMins,
        mins, today: p.shift_date === today };
    });
}
