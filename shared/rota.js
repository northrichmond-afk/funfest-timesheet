// Rota helpers (admin › Rota). Pure functions, unit-tested in tests/rota.test.js.

/**
 * Days a rota day can be copied from: every other day with saved shifts at this venue.
 * shiftDates: the shift_date of each saved shift at the venue (repeats count as shifts).
 * Returns { previous, days }: previous = the latest rota day before `target` (or null),
 * days = all rota days except `target`, newest first, each { day, shifts }.
 */
export function copySources(shiftDates, target) {
  const count = {};
  for (const d of shiftDates || []) if (d && d !== target) count[d] = (count[d] || 0) + 1;
  const days = Object.keys(count).sort().reverse().map(day => ({ day, shifts: count[day] }));
  const previous = days.find(x => x.day < target) || null;
  return { previous, days };
}
