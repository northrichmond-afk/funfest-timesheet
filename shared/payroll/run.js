// A pay run: one line per person from their paid hours or salary, their payroll details and this tax year so far.
// Pure functions (pence), tested in tests/payrun.test.js. Sums: calc.js; rates: rates.js; pages: admin/payroll.js.
import { incomeTax, monthNi, directorNi, studentLoans, pension, parseTaxCode, minimumWage, toPence } from './calc.js';
import { RATES, NI_RATES, taxYearOf, taxMonthOf, taxMonthDates } from './rates.js';
import { ageOn, payrollMissing } from '../payrollperson.js';
import { getsHolidayPay, localDate } from '../hours.js';
import { rateOn, payByRate, holidayPence } from '../payrate.js';

export const VERSION = '2026/27 rates, v1';
/** Figures kept per person per tax year (pence). */
export const YTD_KEYS = ['pay', 'tax', 'niPay', 'ee', 'er', 'student', 'postgrad', 'penEe', 'penEr'];
export const YTD_LABELS = { pay: 'Taxable pay', tax: 'Tax', niPay: 'Pay for NI', ee: 'Employee NI', er: 'Employer NI', student: 'Student loan', postgrad: 'Postgraduate loan', penEe: 'Pension: employee', penEr: 'Pension: employer' };
export const zero = () => Object.fromEntries(YTD_KEYS.map(k => [k, 0]));
export const add = (a, b) => Object.fromEntries(YTD_KEYS.map(k => [k, (+a?.[k] || 0) + (+b?.[k] || 0)]));

const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Someone's own pay date in a run (Payroll tab › Pay day; 31 = the last day of the month), or the run's when they have none or theirs would
 *  be in another tax month (runs paid on the 1st to 5th). */
export function payDateOf(person, runDate) {
  const own = +person.payroll?.pay_day; if (!own) return runDate;
  const [y, m] = runDate.split('-').map(Number), d = `${runDate.slice(0, 8)}${String(Math.min(own, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`;
  return taxMonthOf(d) === taxMonthOf(runDate) && taxYearOf(d) === taxYearOf(runDate) ? d : runDate;
}
/** The minimum wage for someone's age on a day (rates change on 1 April), or 0 when that year's rates aren't in the app. */
const minWageOn = (dob, day) => { const y = +day.slice(0, 4) - (day.slice(5) < '04-01' ? 1 : 0); return RATES[y] ? minimumWage(ageOn(dob, day), y) : 0; };

/** A person's figures from approved runs: { ytd: this tax year (with their opening figures), month: earlier in the same tax month }. */
export function soFar(staffId, runs, opening, year, month, ignoreRun = null) {
  let ytd = add(zero(), opening), inMonth = zero();
  for (const r of runs) {
    if (r.status !== 'approved' || r.id === ignoreRun || r.tax_year !== year) continue;
    const l = (r.lines || []).find(x => x.staff_id === staffId); if (!l) continue;
    ytd = add(ytd, l.figures); if (r.tax_month === month) inMonth = add(inMonth, l.figures);
  }
  return { ytd, month: inMonth };
}

/** Hours of a set of shifts: { mins, days: { day: mins }, clubs: { slug: mins }, open, unapproved }. paidMins(entry) = Timesheets' paid minutes. */
export function hoursOf(entries, paidMins, clubOf = () => null) {
  const out = { mins: 0, days: {}, clubs: {}, open: 0, unapproved: 0 };
  for (const e of entries) {
    if (!e.actual_end) { out.open++; continue; }
    const m = paidMins(e), day = localDate(e.actual_start); out.mins += m; out.days[day] = (out.days[day] || 0) + m;
    const c = clubOf(e) || ''; out.clubs[c] = (out.clubs[c] || 0) + m;
    if (e.status !== 'approved') out.unapproved++;
  }
  return out;
}

/**
 * One person's line. person: { id, name, hourly_rate, rate_changes, date_of_birth, ni_number, start_date, payroll: payroll_people row };
 * hours: hoursOf(); change: { extras: [{ label, amount (£), type: 'pay' | 'expense' | 'deduct' }] }; past: soFar(); settings: { holidayRate, pension… }.
 * Problems stop the run being approved; warnings are to check.
 */
export function payLine({ person, hours, change = {}, past, settings = {}, payDate, hoursFrom, hoursTo }) {
  const d = person.payroll || {}, year = taxYearOf(payDate), month = taxMonthOf(payDate), problems = [], warnings = [], items = [];
  const salaried = d.pay_type === 'salary', byRate = salaried ? [] : payByRate(person, hours.days ? Object.entries(hours.days).map(([day, mins]) => ({ day, mins })) : [{ day: hoursTo || payDate, mins: hours.mins }]);
  if (!RATES[year]) problems.push(`the ${year}/${String(year + 1).slice(2)} tax rates aren’t in the app yet`);
  if (salaried) { if (+d.monthly_salary > 0) items.push({ label: 'Salary', amount: toPence(d.monthly_salary), type: 'pay' }); else problems.push('no monthly salary'); }
  else if (hours.mins) {
    if (byRate.some(g => !g.rate)) problems.push('no hourly rate (Admin tab)');
    for (const g of byRate) items.push({ label: 'Hours worked', amount: g.pence, type: 'pay', mins: g.mins, rate: g.rate });   // each shift at its own day's rate
    const hol = getsHolidayPay(person) ? holidayPence(byRate.reduce((a, g) => a + g.pence, 0), settings.holidayRate) : 0;
    if (hol) items.push({ label: `Holiday pay (${+settings.holidayRate}%)`, amount: hol, type: 'pay' });
  }
  for (const x of change.extras || []) if (+x.amount) items.push({ label: x.label || 'Extra', amount: toPence(x.amount), type: x.type });
  if (hours.open) problems.push(`${hours.open} shift${hours.open > 1 ? 's' : ''} not ended`);
  if (hours.unapproved) warnings.push(`${hours.unapproved} shift${hours.unapproved > 1 ? 's' : ''} not approved on Timesheets`);
  const sum = t => items.filter(i => i.type === t).reduce((a, i) => a + i.amount, 0);
  const gross = sum('pay'), expenses = sum('expense'), deductions = sum('deduct');
  if (gross < 0) problems.push('pay is less than nothing');

  if (!d.tax_code) problems.push('no tax code'); else if (!parseTaxCode(d.tax_code)) problems.push(`tax code ${d.tax_code} not recognised`);
  if (!d.ni_letter) problems.push('no NI letter'); else if (!(d.ni_letter in NI_RATES)) problems.push(`NI letter ${d.ni_letter} not supported`);
  const age = ageOn(person.date_of_birth, payDate);
  if (age == null) warnings.push('no date of birth: minimum wage and pension age not checked');
  if (age != null && RATES[year]) {
    // Minimum wage: by their age, and the rates in force, on the FIRST day of the pay period (National Minimum Wage Regulations
    // 2015, reg. 4B). A birthday or a new rate during it counts from the next period, so that gets a warning of its own.
    if (byRate.some(g => g.rate)) {
      const min = minWageOn(person.date_of_birth, hoursFrom || payDate), after = hoursTo && plus(hoursTo, 1), next = after ? minWageOn(person.date_of_birth, after) : 0;
      const low = byRate.filter(g => g.rate && g.rate < min);
      if (low.length) warnings.push(...low.map(g => `£${g.rate.toFixed(2)} an hour is below the minimum wage for their age (£${min.toFixed(2)})`));
      else if (next && rateOn(person, after) < next) warnings.push(`needs at least £${next.toFixed(2)} an hour from ${after.split('-').reverse().join('/')}: the minimum wage for their age`);
    }
    if (d.ni_letter === 'M' && age >= 21) problems.push('NI letter M is for under 21s');
    if (d.ni_letter === 'A' && age < 21) warnings.push('under 21: the NI letter is usually M');
    if (!d.in_pension && age >= 22 && age < 66 && gross >= Math.round(RATES[year].pension.trigger * 100 / 12)) warnings.push('earns enough to be put into the pension this month');
  }
  if (d.leaving_date && d.leaving_date < payDate) warnings.push(`left on ${d.leaving_date.split('-').reverse().join('/')}`);
  if (d.is_director && !d.director_ni) problems.push('director: choose how their NI is worked out');
  if (d.is_director && d.director_ni === 'AL' && (month === 12 || d.leaving_date)) problems.push('director: the year-end NI check for this method isn’t built yet. Use the yearly method');
  const missing = payrollMissing({ ...d, ni_number: person.ni_number, date_of_birth: person.date_of_birth, start_date: person.start_date }).filter(x => !['Tax code', 'NI letter', 'Director NI method'].includes(x));
  if (missing.length) warnings.push(`HMRC details missing: ${missing.join(', ')}`);

  const line = { staff_id: person.id, name: person.name, pay_date: payDate, payroll_id: d.payroll_id || '', ni_number: person.ni_number || '', tax_code: d.tax_code || '', month1: !!d.tax_month1, ni_letter: d.ni_letter || '',
    items, gross, expenses, deductions, clubs: salaried ? {} : hours.clubs, mins: hours.mins, year, month, problems, warnings, ok: false,
    ...(!salaried && hours.mins && !getsHolidayPay(person) ? { noHoliday: true } : {}) };
  if (problems.length) return line;

  // NI, loans and pension go by what's earned in the tax month, so a second payment in a month is worked out on the month's total
  const m = past.month, y = past.ytd, inMonth = m.niPay + gross;
  const pen = opts => (d.in_pension ? pension({ year, employeePct: +(settings.pensionEmployee ?? 5), employerPct: +(settings.pensionEmployer ?? 3), method: settings.pensionMethod || 'relief', ...opts }) : { employee: 0, relief: 0, employer: 0 });
  const p1 = pen({ pay: inMonth }), p0 = pen({ pay: m.niPay });
  const penEe = p1.employee - p0.employee, penEr = p1.employer - p0.employer, relief = p1.relief - p0.relief;
  const taxable = gross - (settings.pensionMethod === 'net' ? penEe : 0);
  // a P45 from this tax year counts towards their tax, but not towards our own figures for them
  const p45 = !d.already_reported && d.p45_leaving_date && taxYearOf(d.p45_leaving_date) === year && !d.p45_month1;
  const tax = incomeTax({ code: d.tax_code, month1: !!d.tax_month1, month, pay: taxable, payBefore: y.pay + (p45 ? toPence(d.p45_pay) : 0), taxBefore: y.tax + (p45 ? toPence(d.p45_tax) : 0), year });
  let ni;
  if (d.is_director && d.director_ni === 'AN') ni = directorNi({ pay: gross, payBefore: y.niPay, employeeBefore: y.ee, employerBefore: y.er, letter: d.ni_letter, since: d.director_since || '', year });
  else { const x = monthNi({ pay: inMonth, letter: d.ni_letter, year }); ni = { ...x, employee: x.employee - m.ee, employer: x.employer - m.er }; }
  const loan = studentLoans({ pay: inMonth, plan: d.student_loan, postgrad: d.postgrad_loan, year });
  const student = loan.student - m.student, postgrad = loan.postgrad - m.postgrad;
  const figures = { pay: taxable, tax, niPay: gross, ee: ni.employee, er: ni.employer, student, postgrad, penEe, penEr };
  const net = gross + expenses - deductions - tax - ni.employee - student - postgrad - penEe;
  if (net < 0) return { ...line, problems: ['the deductions are more than the pay'] };
  return { ...line, ok: true, taxable, tax, ee: ni.employee, er: ni.employer, student, postgrad, penEe, penRelief: relief, penEr, net,
    cost: gross + expenses + ni.employer + penEr, figures, ytd: add(y, figures), p45: p45 ? { pay: toPence(d.p45_pay), tax: toPence(d.p45_tax) } : null, director: d.is_director ? d.director_ni : '', loanPlan: d.student_loan || '' };
}

/** Everyone in a run. change[id].out leaves someone out. People with nothing to pay aren't listed, unless something needs sorting out. */
export function buildRun({ people, entries, paidMins, clubOf, runs, opening, settings, run }) {
  const year = taxYearOf(run.pay_date), month = taxMonthOf(run.pay_date), lines = [], left = [], none = [];
  for (const p of people) {
    const change = run.changes?.[p.id] || {}, hours = hoursOf(p.no_timesheet ? [] : entries.filter(e => e.staff_id === p.id), paidMins, clubOf);   // Leave out of Timesheets: no hours here either
    const pays = hours.mins || hours.open || (change.extras || []).some(x => +x.amount) || (p.payroll?.pay_type === 'salary' && ['active', 'invited'].includes(p.status) && !(p.payroll.leaving_date && p.payroll.leaving_date < run.hours_from));
    if (p.on_payroll === false) { if (hours.mins) none.push({ ...p, why: 'not on payroll', mins: hours.mins }); continue; }
    if (!pays) continue;
    if (change.out) { left.push(p); continue; }
    lines.push(payLine({ person: p, hours, change, past: soFar(p.id, runs, opening.find(o => o.staff_id === p.id && o.tax_year === year)?.figures, year, month, run.id), settings, payDate: payDateOf(p, run.pay_date), hoursFrom: run.hours_from, hoursTo: run.hours_to }));
  }
  return { lines, left, none, totals: totalsOf(lines) };
}
const TOTALS = ['mins', 'gross', 'expenses', 'deductions', 'tax', 'ee', 'er', 'student', 'postgrad', 'penEe', 'penRelief', 'penEr', 'net', 'cost'];
export const totalsOf = lines => ({ people: lines.length, ...Object.fromEntries(TOTALS.map(k => [k, lines.reduce((a, l) => a + (+l[k] || 0), 0)])) });

/** Employer cost per club: each person's cost shared by the hours they worked at each; no hours = shared ('' key). */
export function costByClub(lines) {
  const out = {};
  for (const l of lines) {
    const cs = Object.entries(l.clubs || {}).filter(([, m]) => m > 0), all = cs.reduce((a, [, m]) => a + m, 0); let left = l.cost || 0;
    cs.forEach(([c, m], i) => { const x = i === cs.length - 1 ? left : Math.round((l.cost || 0) * m / all); left -= x; out[c] = (out[c] || 0) + x; });
    if (!cs.length) out[''] = (out[''] || 0) + left;
  }
  return out;
}

/**
 * What's owed to HMRC for each tax month of a year (pence): tax, NI, loans, less Employment Allowance.
 * allowance: { claim, used (£ used before the first run here) }. One row per month with an approved run or a payment.
 */
export function hmrcMonths(runs, payments, year, allowance = {}) {
  let left = allowance.claim ? Math.max(0, (RATES[year]?.allowance || 0) * 100 - toPence(allowance.used)) : 0;
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const rs = runs.filter(r => r.status === 'approved' && r.tax_year === year && r.tax_month === m), paid = payments.find(p => p.tax_year === year && p.tax_month === m) || null;
    if (!rs.length && !paid) continue;
    const t = k => rs.reduce((a, r) => a + (+r.totals?.[k] || 0), 0);
    const er = t('er'), used = Math.min(left, Math.max(0, er)); left -= used;
    out.push({ month: m, ...taxMonthDates(year, m), runs: rs.length, tax: t('tax'), ee: t('ee'), er, loans: t('student') + t('postgrad'), allowance: used, due: t('tax') + t('ee') + er + t('student') + t('postgrad') - used, paid });
  }
  return out;
}

/** The dates a new run starts with: next month after the last approved one, and hours from the day after its hours ended. */
export function nextRunDates(runs, today, payDay = 'last') {
  const last = runs.filter(r => r.status === 'approved').sort((a, b) => a.pay_date.localeCompare(b.pay_date)).at(-1);
  let [y, m] = (last ? last.pay_date : today).split('-').map(Number); if (last) { m++; if (m > 12) { m = 1; y++; } }
  const end = new Date(Date.UTC(y, m, 0)).getUTCDate(), day = payDay === 'last' ? end : Math.min(end, Math.max(1, +payDay || end)), mm = String(m).padStart(2, '0');
  const from = last ? plus(last.hours_to, 1) : `${y}-${mm}-01`, monthEnd = `${y}-${mm}-${end}`;
  return { pay_date: `${y}-${mm}-${String(day).padStart(2, '0')}`, hours_from: from, hours_to: monthEnd >= from ? monthEnd : from };
}

/** The pay run that Timesheets' net pay comes from for some dates: { run, kind: 'approved' | 'draft' | 'next' }, or null when no run is for
 *  exactly these dates (tax is worked out month by month, from the runs before it, so no other dates can show net pay). */
export function runForDates(runs, from, to, today, payDay = 'last') {
  const same = s => runs.find(r => r.status === s && r.hours_from === from && r.hours_to === to), done = same('approved'), draft = same('draft');
  if (done) return { run: done, kind: 'approved' };
  if (draft) return { run: draft, kind: 'draft' };
  const next = nextRunDates(runs, today, payDay);
  if (runs.some(r => r.status === 'draft') || next.hours_from !== from || next.hours_to !== to) return null;
  return { run: { id: null, status: 'draft', changes: {}, ...next }, kind: 'next' };
}

const gbp = p => `${p < 0 ? '−' : ''}£${(Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** How a line was worked out, in plain words: [text]. */
export function explainLine(l) {
  const out = l.items.map(i => (i.mins ? `${i.label}: ${+(i.mins / 60).toFixed(2)} hours × £${(+i.rate).toFixed(2)} = ${gbp(i.amount)}` : `${i.label}: ${i.type === 'deduct' ? '−' : ''}${gbp(i.amount)}`));
  if (l.noHoliday) out.push('Holiday pay: none (unticked on their Admin tab)');
  if (!l.ok) return out;
  out.push(`Gross pay: ${gbp(l.gross)}`);
  if (l.taxable !== l.gross) out.push(`Taxable pay, after the pension: ${gbp(l.taxable)}`);
  out.push(`Tax: ${gbp(l.tax)}, code ${l.tax_code}${l.month1 ? ' on this month alone (month 1 basis)' : `, on ${gbp(l.ytd.pay + (l.p45?.pay || 0))} so far this tax year (month ${l.month})${l.p45 ? ', their P45 included' : ''}, less tax already taken`}`);
  out.push(`National Insurance: ${gbp(l.ee)}, letter ${l.ni_letter}${l.director === 'AN' ? ', director: on the year so far' : ''}`);
  if (l.student) out.push(`Student loan plan ${l.loanPlan}: ${gbp(l.student)}`);
  if (l.postgrad) out.push(`Postgraduate loan: ${gbp(l.postgrad)}`);
  if (l.penEe) out.push(`Pension: ${gbp(l.penEe)} from pay${l.penRelief ? `, plus ${gbp(l.penRelief)} tax relief from the government` : ''}`);
  out.push(`Take-home pay: ${gbp(l.net)}`);
  out.push(`Cost to the business: ${gbp(l.cost)} (employer NI ${gbp(l.er)}${l.penEr ? `, employer pension ${gbp(l.penEr)}` : ''})`);
  return out;
}

const cell = x => { let s = String(x ?? ''); if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const csv = rows => rows.map(r => r.map(cell).join(',')).join('\r\n');
const P = p => ((+p || 0) / 100).toFixed(2);
export function runCsv(lines) {
  return csv([['Name', 'Pay date', 'Payroll ID', 'Hours', 'Gross pay', 'Expenses', 'Tax code', 'Tax', 'NI letter', 'Employee NI', 'Student loan', 'Postgraduate loan', 'Employee pension', 'Other deductions', 'Net pay', 'Employer NI', 'Employer pension', 'Employer cost', 'Taxable pay this year', 'Tax this year'],
    ...lines.map(l => [l.name, l.pay_date || '', l.payroll_id, (l.mins / 60).toFixed(2), P(l.gross), P(l.expenses), l.tax_code + (l.month1 ? ' M1' : ''), P(l.tax), l.ni_letter, P(l.ee), P(l.student), P(l.postgrad), P(l.penEe), P(l.deductions), P(l.net), P(l.er), P(l.penEr), P(l.cost), P(l.ytd?.pay), P(l.ytd?.tax)])]);
}
