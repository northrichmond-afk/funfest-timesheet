// Copied from shared/woosched.js by scripts/build-extension.mjs: don't edit here.
// When orders are loaded from the website (Setup › Connections › WordPress; recon_settings.woo_every_hours /
// woo_start_hour, migration 055). Times are UK times. Pure functions, tested in tests/woosched.test.js.
export const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
export const DEFAULT_SCHEDULE = { every: 12, start: 5 };

const hh = h => `${String(h).padStart(2, '0')}:00`;

/** The UK times of day the orders are loaded, e.g. ['05:00', '17:00']. */
export function fetchTimes(every = 12, start = 5) {
  const e = EVERY_HOURS.includes(+every) ? +every : 12, s = ((+start % 24) + 24) % 24;
  const out = [];
  for (let h = s % e; h < 24; h += e) out.push(h);
  return out.map(hh);
}

/** Same rule as the database (woo_fetch_due). */
export const fetchDue = (every, start, hour) => (((hour - start) % every) + every) % every === 0;

/** A short sentence: 'Every 12 hours: 05:00 and 17:00 (UK time)'. */
export function scheduleText(every = 12, start = 5) {
  const t = fetchTimes(every, start);
  if (+every === 24) return `Once a day at ${t[0]} (UK time)`;
  if (t.length > 6) return `Every ${every === 1 ? 'hour' : `${every} hours`}, on the hour (from ${hh(((start % every) + every) % every)})`;
  return `Every ${every} hours: ${t.slice(0, -1).join(', ')} and ${t.at(-1)} (UK time)`;
}
