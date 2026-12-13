// Late collection: how late a child was collected and the values for the "Late collection" email
// (Setup › Email › Templates). Pure functions, tested in tests/latefee.test.js.
const TZ = 'Europe/London';

/** Hours and minutes of a time in London. */
function londonHM(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return [+p.hour, +p.minute];
}

/** Whole minutes after the closing time ('18:00') that the child was collected; 0 when on time. */
export function lateMinutes(departedIso, closing = '18:00') {
  if (!departedIso) return 0;
  const [h, m] = londonHM(departedIso), [ch, cm] = String(closing || '18:00').split(':').map(Number);
  return Math.max(0, (h * 60 + m) - (ch * 60 + (cm || 0)));
}

/** '6:09 PM' (London) from a timestamp, or from '18:09'. */
export function time12(v) {
  const [h, m] = /^\d{1,2}:\d{2}$/.test(String(v)) ? String(v).split(':').map(Number) : londonHM(v);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** '13th October 2026' from '2026-10-13'. */
export function ordinalDate(day) {
  const [y, mo, d] = String(day).split('-').map(Number);
  const suf = d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th';
  const month = new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
  return `${d}${suf} ${month} ${y}`;
}

/** £9 or £9.50 */
export const money = n => `£${Number.isInteger(+n) ? +n : (+n).toFixed(2)}`;

/** The club's late collection rules (Setup › Payments), with the standard 6:00 PM and £1 a minute. */
export function lateRules(details = {}) {
  const r = details.lateCollection || {};
  return { closing: /^\d{1,2}:\d{2}$/.test(r.closing || '') ? r.closing : '18:00', perMinute: r.perMinute > 0 ? +r.perMinute : 1 };
}

/**
 * Values for the late collection email: the parent, child and day from the register, the fee from the rules,
 * and the bank details from the club's invoice details (Setup › Business and clubs › Edit club).
 */
export function lateVars({ parent = '', child, day, departedAt, rules, club = {} }) {
  const d = club.details || {}, mins = lateMinutes(departedAt, rules.closing);
  return {
    first_name: String(parent).trim().split(/\s+/)[0] || 'Parent', child, date: ordinalDate(day), time: time12(departedAt),
    minutes: String(mins), fee: money(mins * rules.perMinute), rate: money(rules.perMinute), closing_time: time12(rules.closing),
    bank_company: d.company || club.name || '', sort_code: d.sortCode || '', account_number: d.accountNo || '',
  };
}

/** What's missing before the email can be sent (labels). */
export const bankMissing = club => [['sortCode', 'sort code'], ['accountNo', 'account number'], ['company', 'company name']]
  .filter(([k]) => !String(club?.details?.[k] || '').trim()).map(([, l]) => l);
