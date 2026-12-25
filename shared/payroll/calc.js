// PAYE sums for monthly pay: tax, National Insurance, student loans, workplace pension. Whole pence throughout (no
// fractions of a penny from floating point). Pure; checked against HMRC's own test cases in tests/payrollcalc.test.js.
import { RATES, NI_RATES } from './rates.js';

export const toPence = x => Math.round((+x || 0) * 100);
export const toPounds = p => p / 100;

/** A tax code taken apart: { nation: 'uk' | 'scotland', kind: 'L' | 'K' | 'BR' | 'D' | 'NT', number, d }, or null. Wales uses the UK rates. */
export function parseTaxCode(code) {
  const c = String(code || '').toUpperCase().replace(/\s+/g, '');
  if (c === 'NT') return { nation: 'uk', kind: 'NT' };
  const m = c.match(/^([SC]?)(?:(BR)|D(\d)|(0T)|K(\d{1,5})|(\d{1,5})[LMNT])$/);
  if (!m) return null;
  const nation = m[1] === 'S' ? 'scotland' : 'uk';
  if (m[2]) return { nation, kind: 'BR' };
  if (m[3] != null) return { nation, kind: 'D', d: +m[3] };
  if (m[4]) return { nation, kind: 'L', number: 0 };
  return m[5] != null ? { nation, kind: 'K', number: +m[5] } : { nation, kind: 'L', number: +m[6] };
}
/** Free pay (or additional pay for a K code) for month 1, in pence. Later months are multiples of it. */
export function monthFreePay(number) {
  if (!number) return 0;
  const q = Math.floor((number - 1) / 500), r = (number - 1) % 500 + 1;
  return Math.ceil((r * 10 + 9) * 100 / 12) + q * 41667;
}

/** Tax due to date on taxable pay `un` (pence) at month n. Follows HMRC's rounding: thresholds and band tax to 4 decimal places, result down to the penny. */
function taxToDate(bands, un, n) {
  if (un <= 0) return 0;
  const T = Math.floor(un / 100);                       // whole pounds, rounded down
  let limitBefore = 0, taxBefore = 0;                   // the year's limit (£) and tax on it (pence) for the bands below
  for (const [limit, rate] of bands) {
    if (limit === Infinity || un <= Math.ceil(limit * n / 12) * 100) {
      const c = Math.floor(limitBefore * n * 10000 / 12), k = Math.floor(taxBefore * n * 100 / 12);   // ten-thousandths of a £
      return Math.floor((k + Math.floor((T * 10000 - c) * rate / 100)) / 100);
    }
    taxBefore += (limit - limitBefore) * rate; limitBefore = limit;
  }
  return 0;
}

/**
 * Income tax for one monthly payment, in pence (negative = refund).
 * { code, month1, month (1–12), pay, payBefore, taxBefore } - pence; "before" = this tax year up to now, P45 included.
 */
export function incomeTax({ code, month1 = false, month, pay, payBefore = 0, taxBefore = 0, year }) {
  const t = parseTaxCode(code), R = RATES[year]?.tax[t?.nation];
  if (!t || !R) throw new Error(`Can't work out tax for code ${code || '(none)'}`);
  const n = month1 ? 1 : month, before = month1 ? 0 : payBefore, already = month1 ? 0 : taxBefore, P = before + pay;
  if (t.kind === 'NT') return month1 ? 0 : -already;
  let due;
  if (t.kind === 'BR' || t.kind === 'D') {
    const rate = t.kind === 'BR' ? R.BR : R.D[t.d];
    if (rate == null) throw new Error(`Tax code ${code} doesn't exist this year`);
    due = Math.floor(Math.max(0, P) / 100) * rate;
  } else due = taxToDate(R.bands, t.kind === 'K' ? P + n * monthFreePay(t.number) : P - n * monthFreePay(t.number), n);
  // never more than half of this month's pay (what's left over comes out in later months on a cumulative code)
  return Math.min(due - already, Math.max(0, Math.floor(pay / 2)));
}

// NI rounding: to the nearest penny, half or less down (HMRC looks at the third decimal place only: 5 down, 6 up)
const niRound = x => { const t = Math.floor(x / 1000); return Math.floor(t / 10) + (t % 10 >= 6 ? 1 : 0); };   // x = pence × hundredths of a %
const part = (gp, from, to = Infinity) => Math.max(0, Math.min(gp, to) - from);

function niOn(gp, letter, t, R) {
  const L = NI_RATES[letter];
  const LEL = t.LEL * 100, ST = t.ST * 100, PT = t.PT * 100, UEL = t.UEL * 100;
  const bands = gp >= LEL ? { lel: LEL, lelPt: part(gp, LEL, PT), ptUel: part(gp, PT, UEL) } : { lel: 0, lelPt: 0, ptUel: 0 };
  if (!L) return { employee: 0, employer: 0, ...bands };
  return { employee: niRound(part(gp, PT, UEL) * L[0]) + niRound(part(gp, UEL) * L[1]),
    employer: (L[2] ? 0 : niRound(part(gp, ST, UEL) * R.employer)) + niRound(part(gp, UEL) * R.employer), ...bands };
}
/** NI on one month's pay (pence): { employee, employer, lel, lelPt, ptUel } (the last three are the bands HMRC's FPS asks for). */
export function monthNi({ pay, letter, year }) {
  if (!(letter in NI_RATES)) throw new Error(`Can't work out NI for letter ${letter || '(none)'}`);
  const R = RATES[year].ni;
  return niOn(Math.max(0, pay), letter, R.month, R);
}
/** Weeks of the tax year left when someone becomes a director (52 if before it), for the thresholds shared by week. */
export function directorWeeks(since, year) {
  const start = Date.UTC(year, 3, 6), d = Date.parse(since + 'T00:00:00Z');
  if (!(d > start)) return 52;
  return Math.max(1, 52 - Math.min(51, Math.floor((d - start) / (7 * 864e5))));
}
/** A director's NI on the yearly method: worked out on the year's pay so far, less what's been paid. "Before" figures in pence. */
export function directorNi({ pay, payBefore = 0, employeeBefore = 0, employerBefore = 0, letter, since, year }) {
  if (!(letter in NI_RATES)) throw new Error(`Can't work out NI for letter ${letter || '(none)'}`);
  const R = RATES[year].ni, w = directorWeeks(since, year);
  const share = x => (w === 52 ? x : w === 1 ? Math.round(x / 52) : Math.ceil(x / 52 * w));
  const t = { LEL: w === 52 ? R.year.LEL : R.lelWeek * w, ST: share(R.year.ST), PT: share(R.year.PT), UEL: share(R.year.UEL) };
  const x = niOn(payBefore + pay, letter, t, R);
  return { ...x, employee: x.employee - employeeBefore, employer: x.employer - employerBefore };
}

/** Student loan and postgraduate loan on pay that NI is worked out on (pence): { student, postgrad }, whole pounds, rounded down. */
export function studentLoans({ pay, plan, postgrad, year }) {
  const L = RATES[year].loans;
  const of = (annual, pct) => { const over = pay - Math.floor(annual * 100 / 12); return over > 0 ? Math.floor(over * pct / 10000) * 100 : 0; };
  return { student: plan ? of(L[plan], 9) : 0, postgrad: postgrad ? of(L.pg, 6) : 0 };
}

const penny = x => Math.round(x);   // pension: nearest penny
/** Monthly qualifying earnings for a pension (pence). */
export function qualifyingPay(pay, year) {
  const P = RATES[year].pension;
  return part(pay, Math.round(P.lower / 12) * 100, Math.round(P.upper / 12) * 100);
}
/**
 * Workplace pension on qualifying earnings: { employee (taken from pay), relief (added by the government), employer }.
 * method 'relief' (relief at source, e.g. NEST): the 5% includes 20% tax relief, so 4% comes out of net pay;
 * 'net': the whole 5% comes out before tax.
 */
export function pension({ pay, year, employeePct = 5, employerPct = 3, method = 'relief' }) {
  const q = qualifyingPay(pay, year), full = penny(q * employeePct / 100);
  const employee = method === 'relief' ? penny(q * employeePct * 0.8 / 100) : full;
  return { employee, relief: method === 'relief' ? full - employee : 0, employer: penny(q * employerPct / 100) };
}

/** The lowest hourly rate for an age (£). */
export const minimumWage = (age, year) => RATES[year].minWage.find(([from]) => age >= from)[1];
