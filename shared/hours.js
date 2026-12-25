// Hours calculation shared by the staff app and admin reports. Pure functions (unit-tested in tests/).
import { TIMEZONE } from './config.js';

const MIN = 60 * 1000;

// Combine a London-local date ('2026-11-02') and time ('08:00' or '08:00:00') into a Date.
export function londonDateTime(dateStr, timeStr, tz = TIMEZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  // Start from the UTC interpretation, then correct by the zone offset at that moment.
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset = tzOffsetMinutes(new Date(guess), tz);
  let t = guess - offset * MIN;
  const offset2 = tzOffsetMinutes(new Date(t), tz); // handles DST boundaries
  if (offset2 !== offset) t = guess - offset2 * MIN;
  return new Date(t);
}

export function tzOffsetMinutes(date, tz = TIMEZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date).map(p => [p.type, p.value]));
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUTC - date.getTime()) / MIN);
}

// Local date string (YYYY-MM-DD) of a timestamp in the club's timezone
export function localDate(ts, tz = TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ts));
}

/** The whole month `n` months from the one `day` ('2026-12-24') is in: { from: '2026-12-01', to: '2026-12-31' }. */
export function monthRange(day, n = 0) {
  const [y, m] = day.split('-').map(Number), iso = d => d.toISOString().slice(0, 10);
  return { from: iso(new Date(Date.UTC(y, m - 1 + n, 1))), to: iso(new Date(Date.UTC(y, m + n, 0))) };
}

/** What a date range is called: 'December 2026' for a whole month, else '21 Dec 2026 to 24 Dec 2026'. */
export function rangeLabel(from, to) {
  const f = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  const m = monthRange(from);
  return m.from === from && m.to === to ? f(from, { month: 'long', year: 'numeric' }) : [from, to].map(d => f(d, { day: 'numeric', month: 'short', year: 'numeric' })).join(' to ');
}

export function localTime(ts, tz = TIMEZONE) {
  if (!ts) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(ts));
}

export function roundMinutes(mins, step) {
  if (!step) return mins;
  return Math.round(mins / step) * step;
}

/** Paid time: rounded down to the step (e.g. 30 min), up only from 5 minutes short of the next step:
 *  with 30, 4h 15m → 4h 00m, 4h 24m → 4h 00m, 4h 25m → 4h 30m. */
export function roundPaid(mins, step) {
  if (!step) return mins;
  const rem = mins % step;
  return mins - rem + (rem >= Math.max(1, step - 5) ? step : 0);
}

// Does a shift cover both rota sessions (morning and afternoon)? Without session times, or overnight: yes.
const bothSessions = (a, b, rules) => !rules.am_before || !rules.pm_after || localDate(a) !== localDate(b)
  || (localTime(a) < rules.am_before && localTime(b) > rules.pm_after);
// The unpaid break for a shift of `mins` from a to b (see calcEntry): the same rule for the rota's hours and the hours worked
const breakFor = (planBreak, mins, a, b, rules) => (rules.no_break ? 0 : rules.full_day_mins == null ? planBreak
  : mins > rules.full_day_mins && bothSessions(a, b, rules) ? (planBreak || rules.default_break_mins || 0) : 0);

/** The pay rules for one person: with Deduct lunch break unticked (staff.deduct_break, migration 088), no break is taken. */
export const rulesFor = (rules, person) => (person?.deduct_break === false ? { ...rules, no_break: true } : rules);
/** Whether holiday pay is worked out for someone: on payroll and Holiday pay ticked (Employees › Admin; staff.holiday_pay, migration 092). */
export const getsHolidayPay = person => person?.on_payroll !== false && person?.holiday_pay !== false;

/** A rota shift's hours: { start, end, breakMins, mins (paid: less the unpaid break, which half days don't have) }. */
export function plannedHours(planned, rules = {}) {
  const start = londonDateTime(planned.shift_date, planned.expected_start);
  let end = londonDateTime(planned.shift_date, planned.expected_end);
  if (end <= start) end = new Date(end.getTime() + 24 * 60 * MIN); // overnight shift
  const len = Math.round((end - start) / MIN);
  const breakMins = breakFor(planned.unpaid_break_mins || 0, len, start, end, rules);
  return { start, end, breakMins, mins: Math.max(0, len - breakMins) };
}

/**
 * Paid minutes for one time entry.
 * entry:   { actual_start, actual_end, paid_mins_override? }
 * planned: { shift_date, expected_start, expected_end, unpaid_break_mins } | null
 * rules:   { rounding_mins, count_early_arrival, late_grace_mins, default_break_mins?, full_day_mins?, am_before?, pm_after? }
 * With full_day_mins set (Setup › Staff rules), the unpaid break (the rota's, else default_break_mins) is taken
 * only from a full day: more than full_day_mins, and (with am_before / pm_after, the rota sessions) covering both
 * the morning and the afternoon, i.e. starting before am_before and ending after pm_after (London time).
 * no_break (Employees › Admin › Deduct lunch break unticked, see rulesFor): no break is ever taken.
 * Half days are paid in full. Without full_day_mins, the rota's break is always taken.
 * paid_mins_override (Timesheets › Hours) replaces the calculated paid minutes; shiftMins stays the clocked time.
 */
export function calcEntry(entry, planned, rules = {}, now = new Date()) {
  const start = new Date(entry.actual_start);
  const end = entry.actual_end ? new Date(entry.actual_end) : null;
  const out = { paidMins: 0, rawMins: 0, shiftMins: 0, breakMins: 0, calcMins: 0, amended: false, plannedMins: null, varianceMins: null,
                lateMins: 0, earlyFinishMins: 0, overtimeMins: 0, open: !end };
  const planBreak = planned?.unpaid_break_mins || 0;
  const fullDay = rules.full_day_mins;
  if (!end) {
    out.rawMins = Math.max(0, Math.round((now - start) / MIN));
    return out;
  }

  let countedStart = start;
  let pStart = null, pEnd = null;
  if (planned) {
    const p = plannedHours(planned, rules);
    pStart = p.start; pEnd = p.end; out.plannedMins = p.mins;
    if (!rules.count_early_arrival && start < pStart) countedStart = pStart;
    const late = Math.round((start - pStart) / MIN);
    if (late > (rules.late_grace_mins ?? 0)) out.lateMins = late;
    const early = Math.round((pEnd - end) / MIN);
    if (early > 0) out.earlyFinishMins = early;
  }

  out.rawMins = Math.max(0, Math.round((end - countedStart) / MIN));
  out.shiftMins = out.rawMins;
  out.breakMins = Math.min(breakFor(planBreak, out.rawMins, countedStart, end, rules), out.rawMins);
  out.halfDay = fullDay != null && out.rawMins > fullDay && !bothSessions(countedStart, end, rules);
  out.countedStart = countedStart;
  out.breakFrom = !out.breakMins ? null : planBreak ? 'rota' : 'default';
  // Actual: the time worked (shift less the unpaid break), to the minute. Paid: Actual rounded down to rounding_mins
  // (Setup › Staff rules › Rounding, e.g. 30), up only from 5 minutes short (roundPaid), and never more than the rota's hours.
  out.actualMins = Math.max(0, out.rawMins - out.breakMins);
  out.roundedMins = Math.max(0, roundPaid(out.actualMins, rules.rounding_mins || 0));
  out.capped = out.plannedMins != null && out.roundedMins > out.plannedMins;
  out.calcMins = out.paidMins = out.capped ? Math.max(0, out.plannedMins) : out.roundedMins;
  if (entry.paid_mins_override != null) { out.paidMins = entry.paid_mins_override; out.amended = true; }
  if (out.plannedMins != null) {
    out.varianceMins = out.paidMins - out.plannedMins;
    if (out.varianceMins > 0) out.overtimeMins = out.varianceMins;
  }
  return out;
}

/**
 * How the paid hours of one shift were worked out, as plain sentences (Timesheets / My hours › 🧮).
 * Same inputs as calcEntry.
 */
export function explainEntry(entry, planned, rules = {}) {
  const c = calcEntry(entry, planned, rules);
  const t = d => localTime(d), lines = [];
  if (c.open) return ['The shift is still going: the paid hours are worked out when it ends.'];
  lines.push(`Clocked in at ${t(entry.actual_start)} and out at ${t(entry.actual_end)}.`);
  if (planned) lines.push(`Rota: ${String(planned.expected_start).slice(0, 5)}–${String(planned.expected_end).slice(0, 5)}.`);
  if (c.countedStart.getTime() !== new Date(entry.actual_start).getTime())
    lines.push(`Arrived before the rota start, so the time counts from ${t(c.countedStart)} (Setup › Staff rules › Early arrival).`);
  lines.push(`Shift: ${fmtHours(c.shiftMins)}.`);
  const fullDay = rules.full_day_mins;
  if (c.breakMins) {
    const why = fullDay == null ? 'from the rota' : `because it's a full day (more than ${fmtHours(fullDay)}${rules.am_before ? ', morning and afternoon' : ''})`;
    lines.push(`Unpaid break: − ${c.breakMins} min (${c.breakFrom === 'rota' ? "the rota's break" : 'the default break'}), ${why}.`);
  } else if (rules.no_break) {
    lines.push('No unpaid break: Deduct lunch break is switched off for this person.');
  } else if (c.halfDay) {
    lines.push(`No unpaid break: a half day (it doesn't cover both the morning, before ${rules.am_before}, and the afternoon, after ${rules.pm_after}).`);
  } else if (fullDay != null) {
    lines.push(`No unpaid break: the shift isn't more than ${fmtHours(fullDay)}.`);
  }
  lines.push(`Actual time worked: ${fmtHours(c.actualMins)}.`);
  if (rules.rounding_mins && c.roundedMins !== c.actualMins)
    lines.push(`${fmtHours(c.actualMins)} rounded to ${fmtHours(c.roundedMins)} (to ${rules.rounding_mins} min: down, or up from ${rules.rounding_mins - 5} min).`);
  if (c.capped) lines.push(`Paid no more than the rota's hours: ${fmtHours(c.plannedMins)}.`);
  lines.push(`Calculated paid time: ${fmtHours(c.calcMins)} (${decimalHours(c.calcMins)} hours).`);
  if (c.amended) lines.push(`Amended by the office to ${fmtHours(c.paidMins)} (${decimalHours(c.paidMins)} hours), which is what's paid.`);
  if (c.lateMins) lines.push(`Started ${c.lateMins} min after the rota start.`);
  if (c.earlyFinishMins) lines.push(`Finished ${c.earlyFinishMins} min before the rota end.`);
  return lines;
}

/** Hours typed by an admin: "7.5", "7:30", "7h 30m", "7h", "45m" → minutes (null if not understood). */
export function parseHours(text) {
  const t = String(text ?? '').trim().toLowerCase();
  let m;
  if ((m = t.match(/^(\d{1,2}):(\d{2})$/))) return +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
  if ((m = t.match(/^(\d{1,2}(?:\.\d+)?)\s*(?:h|hrs?|hours?)?$/))) return Math.round(+m[1] * 60);
  if ((m = t.match(/^(?:(\d{1,2})\s*h(?:rs?|ours?)?)?\s*(?:(\d{1,3})\s*m(?:ins?|inutes?)?)?$/)) && (m[1] || m[2])) return (+m[1] || 0) * 60 + (+m[2] || 0);
  return null;
}

export function fmtHours(mins) {
  if (mins == null) return '';
  const sign = mins < 0 ? '−' : '';
  const a = Math.abs(mins);
  return `${sign}${Math.floor(a / 60)}h ${String(a % 60).padStart(2, '0')}m`;
}

export const decimalHours = mins => (mins / 60).toFixed(2);

// Distance in metres between two lat/lng points (mirrors distance_m in SQL)
export function distanceM(lat1, lng1, lat2, lng2) {
  const r = x => (x * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 +
            Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export function toCSV(rows) {
  const esc = v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map(r => r.map(esc).join(',')).join('\r\n');
}
