// Staff app › My hours › My rota: the shifts an admin has put this person on (planned_shifts), today onwards.

const hm = t => String(t || '').slice(0, 5);
const mins = t => { const [h, m] = hm(t).split(':').map(Number); return h * 60 + (m || 0); };

/** Upcoming rota shifts, soonest first: { id, date, start, end, venue, breakMins, mins, today } */
export function myRota(plans, today) {
  return (plans || [])
    .filter(p => p.shift_date >= today)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || hm(a.expected_start).localeCompare(hm(b.expected_start)))
    .map(p => {
      const breakMins = p.unpaid_break_mins || 0;
      return { id: p.id, date: p.shift_date, start: hm(p.expected_start), end: hm(p.expected_end),
        venue: p.sites?.name || '', breakMins,
        mins: Math.max(0, mins(p.expected_end) - mins(p.expected_start) - breakMins), today: p.shift_date === today };
    });
}
