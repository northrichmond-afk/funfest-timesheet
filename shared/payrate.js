// Hourly rates with start dates. staff.hourly_rate is a person's first rate; staff.rate_changes (migration 094) holds the
// later ones, [{ from: '2027-01-01', rate: 12.71, by, at }]. Each shift is paid at the rate for its own day, so a rise
// never changes earlier months. No hourly_rate = no rate at all. Pure, tested in tests/payrate.test.js.

const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const sorted = p => [...(p?.rate_changes || [])].sort((a, b) => a.from.localeCompare(b.from));
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Someone's rates in date order: [{ from: null | day, to: null | day, rate, by, at }]. The first has no `from`; [] with no rate. */
export function rateList(person) {
  const first = num(person?.hourly_rate); if (first == null) return [];
  const all = [{ from: null, rate: first }, ...sorted(person).map(c => ({ ...c, rate: num(c.rate) ?? 0 }))];
  return all.map((r, i) => ({ ...r, to: all[i + 1] ? shift(all[i + 1].from, -1) : null }));
}
/** The hourly rate on a day (YYYY-MM-DD), or null. */
export const rateOn = (person, day) => rateList(person).filter(r => !r.from || r.from <= day).at(-1)?.rate ?? null;
/** The rates used from one day to another, in date order. */
export const ratesIn = (person, from, to) => rateList(person).filter(r => (!r.from || r.from <= to) && (!r.to || r.to >= from)).map(r => r.rate);

/** The day a new rate usually starts: the 1st of next month (today, if it's the 1st), so it fits whole pay months. */
export function nextStart(today) {
  if (today.endsWith('-01')) return today;
  const [y, m] = today.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

// what's saved: in date order, without a change that changes nothing
const tidy = (first, changes) => {
  let last = first; const keep = [];
  for (const c of sorted({ rate_changes: changes })) { if (+c.rate !== last) keep.push(c); last = +c.rate; }
  return { hourly_rate: first, rate_changes: keep };
};
/** A new rate from a day (their first rate ever has no start: it covers every shift). → { hourly_rate, rate_changes } to save. */
export function addRate(person, rate, from, { by, at } = {}) {
  const first = num(person?.hourly_rate);
  if (first == null) return { hourly_rate: num(rate), rate_changes: [] };
  return tidy(first, [...sorted(person).filter(c => c.from !== from), { from, rate: num(rate), ...(by ? { by } : {}), ...(at ? { at } : {}) }]);
}
/** The rate used today was wrong: put it right for all the days it covers. No rate (null) takes every rate off. */
export function fixRate(person, rate, today) {
  if (num(rate) == null) return { hourly_rate: null, rate_changes: [] };
  const now = rateList(person).filter(r => !r.from || r.from <= today).at(-1);
  if (!now?.from) return tidy(num(rate), sorted(person));
  return tidy(num(person.hourly_rate), sorted(person).map(c => (c.from === now.from ? { ...c, rate: num(rate) } : c)));
}
/** Take a later rate off: the one before it carries on. */
export const dropRate = (person, from) => tidy(num(person?.hourly_rate), sorted(person).filter(c => c.from !== from));

/**
 * Pay for hours worked, in whole pence: [{ rate, mins, pence }], one per rate in the order they were first used.
 * days: [{ day, mins }]. Timesheets and pay runs both use this, so they always agree.
 */
export function payByRate(person, days) {
  const by = new Map();
  for (const { day, mins } of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    if (!mins) continue;
    const rate = rateOn(person, day) || 0; by.set(rate, (by.get(rate) || 0) + mins);
  }
  return [...by].map(([rate, mins]) => ({ rate, mins, pence: Math.round(mins * Math.round(rate * 100) / 60) }));
}
/** Holiday pay on that pay, in whole pence. */
export const holidayPence = (pence, percent) => Math.round(pence * (+percent || 0) / 100);

const gbp = r => '£' + (+r).toFixed(2);
export const rateDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Today's rate and any still to come: '£10.85, then £12.71 from 1 Jan 2027'; '' with no rate. */
export function rateText(person, today, unit = '') {
  const now = rateOn(person, today); if (!now) return '';
  return [gbp(now) + unit, ...rateList(person).filter(r => r.from > today).map(r => `then ${gbp(r.rate)} from ${rateDay(r.from)}`)].join(', ');
}

/** A month's ('2026-12') pay date for a pay day: 1 to 31, or 'last' / nothing = the last day (also for days a short month hasn't got). */
export function salaryPayDate(ym, payDay) {
  const [y, m] = ym.split('-').map(Number), end = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(end, +payDay || end)).padStart(2, '0')}`;
}
/** 'the 25th' / 'the last day of the month' */
export const payDayText = d => (!+d || +d === 31 ? 'the last day of the month' : `the ${+d}${{ 1: 'st', 2: 'nd', 3: 'rd' }[+d > 10 && +d < 14 ? 0 : +d % 10] || 'th'}`);

// Every month the days touch that has started: { counts: their pay date is in the days, touched: they're employed on some of the days }
const salaryMonthsIn = (salary, from, to, today) => {
  const out = []; let [y, m] = from.split('-').map(Number);
  for (; ; m++) {
    if (m > 12) { m -= 12; y++; }
    const ym = `${y}-${String(m).padStart(2, '0')}`, first = `${ym}-01`, last = salaryPayDate(ym), pay = salaryPayDate(ym, salary.pay_day);
    if (first > to || first > today) return out;
    const on = (a, b) => (!salary.start_date || salary.start_date <= b) && (!salary.leaving_date || salary.leaving_date >= a);
    out.push({ counts: pay >= from && pay <= to && on(first, last), touched: on(first > from ? first : from, last < to ? last : to) });
  }
};
/** Months of salary between two days: a month's salary counts, whole, when its pay date is one of the days, the month has started and they
 *  were employed in it. salary: { pay_day, start_date, leaving_date }. */
export const salaryMonths = (salary, from, to, today) => salaryMonthsIn(salary, from, to, today).filter(x => x.counts).length;
/** Do these days take in part of a month whose salary isn't counted, because it's paid outside them? */
export const salaryPart = (salary, from, to, today) => salaryMonthsIn(salary, from, to, today).some(x => x.touched && !x.counts);
