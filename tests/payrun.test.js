import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payLine, buildRun, soFar, hoursOf, costByClub, hmrcMonths, nextRunDates, totalsOf, explainLine, runCsv, zero } from '../shared/payroll/run.js';

const base = { tax_code: '1257L', ni_letter: 'A', forename: 'A', surname: 'B', gender: 'F', address1: '1', postcode: 'X', payroll_id: '1', hours_band: 'E', already_reported: true };
const person = (x = {}, d = {}) => ({ id: 'p', name: 'Annabel Testerton', status: 'active', hourly_rate: 14, date_of_birth: '1990-01-01', ni_number: 'AB123456C', start_date: '2025-01-01', payroll: { ...base, ...d }, ...x });
const hrs = (h, clubs = { a: h * 60 }) => ({ mins: h * 60, clubs, open: 0, unapproved: 0 });
const fresh = () => ({ ytd: zero(), month: zero() });
const line = o => payLine({ person: person(), hours: hrs(100), past: fresh(), settings: { holidayRate: 12.07 }, payDate: '2026-04-30', ...o });

test('hours, holiday pay, tax, NI and take-home pay add up', () => {
  const l = line({});
  assert.deepEqual([l.gross, l.tax, l.ee, l.er], [156898, 10400, 4168, 17280]);   // tax: £1,568.98 − £1,048.26 free pay = £520 × 20%
  assert.equal(l.net, l.gross - l.tax - l.ee); assert.equal(l.cost, l.gross + l.er); assert.equal(l.ok, true);
  assert.deepEqual([l.problems, l.warnings], [[], ['earns enough to be put into the pension this month']]);
  assert.match(explainLine(l).join('\n'), /100 hours × £14.00 = £1,400.00[\s\S]*Holiday pay \(12.07%\): £168.98/);
});
test('Holiday pay unticked: only the hours are paid, and the explanation says so', () => {
  const off = line({ person: person({ holiday_pay: false }) }); assert.equal(off.gross, 140000); assert.equal(off.ok, true);
  assert.ok(!off.items.some(i => /Holiday/.test(i.label))); assert.match(explainLine(off).join('\n'), /Holiday pay: none \(unticked on their Admin tab\)/);
  assert.doesNotMatch(explainLine(line({})).join('\n'), /none/); assert.equal(line({ person: person({ holiday_pay: true }) }).gross, 156898);
  const sal = x => line({ person: person(x, { pay_type: 'salary', monthly_salary: 1520 }), hours: hrs(0) });   // a salary is the same either way
  assert.deepEqual(sal({ holiday_pay: false }), sal({}));
});
test('extras: taxed pay, expenses and deductions', () => {
  const a = line({}), b = line({ change: { extras: [{ label: 'Bonus', amount: 100, type: 'pay' }, { label: 'Travel', amount: '12.50', type: 'expense' }, { label: 'Uniform', amount: 5, type: 'deduct' }] } });
  assert.equal(b.gross, a.gross + 10000); assert.equal(b.expenses, 1250); assert.equal(b.net, b.gross + 1250 - 500 - b.tax - b.ee); assert.ok(b.tax > a.tax);
});
test('a second payment in the month: NI on the month’s total, as the old software did it', () => {
  // £719.33 then £16.41 in one month: £45.35 employer NI, then £2.46 more
  const one = line({ hours: hrs(0), change: { extras: [{ label: 'Pay', amount: 719.33, type: 'pay' }] } }); assert.equal(one.er, 4535);
  const runs = [{ id: 'r1', status: 'approved', tax_year: 2026, tax_month: 1, lines: [one] }];
  const two = line({ hours: hrs(0), change: { extras: [{ label: 'Pay', amount: 16.41, type: 'pay' }] }, past: soFar('p', runs, null, 2026, 1) }); assert.equal(two.er, 246);
  assert.equal(two.ytd.pay, 73574); assert.deepEqual(soFar('p', runs, null, 2026, 1, 'r1').ytd, zero()); assert.deepEqual(soFar('p', runs, null, 2026, 2).month, zero());
});
test('figures from before, and a P45 from this tax year', () => {
  const month9 = { payDate: '2026-12-24' };
  assert.equal(line(month9).tax, 0);                                                     // eight months of allowance unused
  assert.equal(line({ ...month9, past: { ytd: { ...zero(), pay: 1255184, tax: 83300 }, month: zero() } }).tax, 10420);   // paid the same every month: £4,686 × 20% to date, less £833
  const p45 = { already_reported: false, starter_declaration: 'B', p45_leaving_date: '2026-09-30', p45_pay: 12551.84, p45_tax: 833 };
  const l = line({ ...month9, person: person({}, p45) }); assert.equal(l.tax, 10420); assert.equal(l.ytd.pay, 156898); assert.match(explainLine(l).join(), /P45 included/);
  assert.equal(line({ ...month9, person: person({}, { ...p45, p45_leaving_date: '2026-03-30' }) }).tax, 0);              // last tax year's P45 doesn't count
});
test('pension both ways, loans, directors, salary', () => {
  const s = { holidayRate: 0 }, h = hrs(0), sal = (d, st = s) => line({ person: person({}, { pay_type: 'salary', monthly_salary: 1520, ...d }), hours: h, settings: st });
  const r = sal({ in_pension: true }); assert.deepEqual([r.penEe, r.penRelief, r.penEr, r.taxable], [4000, 1000, 3000, 152000]);
  const n = sal({ in_pension: true }, { pensionMethod: 'net' }); assert.deepEqual([n.penEe, n.taxable], [5000, 147000]); assert.ok(n.tax < r.tax);
  assert.equal(sal({ monthly_salary: 3000, student_loan: '2', postgrad_loan: true }).student, 4900);
  assert.equal(sal({ is_director: true, director_ni: 'AN' }).ee, 0);                     // nothing until the year's threshold
  assert.match(sal({ monthly_salary: null }).problems[0], /salary/); assert.match(sal({ is_director: true }).problems[0], /director/);
});
test('problems stop a line; things to check don’t', () => {
  const pr = (o, d) => line({ person: person(o, d) }).problems.join('; ');
  assert.match(pr({ hourly_rate: null }), /hourly rate/); assert.match(pr({}, { tax_code: '' }), /no tax code/); assert.match(pr({}, { tax_code: 'QQ' }), /not recognised/);
  assert.match(pr({}, { ni_letter: 'N' }), /not supported/); assert.match(pr({}, { ni_letter: 'M' }), /under 21/);
  assert.match(line({ hours: { ...hrs(5), open: 1 } }).problems[0], /1 shift not ended/); assert.match(line({ payDate: '2031-05-31' }).problems[0], /rates/);
  assert.match(line({ person: person({ hourly_rate: 10 }) }).warnings.join(), /minimum wage/); assert.match(line({ hours: { ...hrs(5), unapproved: 2 } }).warnings.join(), /2 shifts not approved/);
  assert.match(line({ hours: hrs(1), change: { extras: [{ label: 'x', amount: 500, type: 'deduct' }] } }).problems[0], /more than the pay/);
  assert.equal(line({ person: person({}, { tax_code: '' }) }).net, undefined);
});
test('the whole run: who is in it, totals, cost per club', () => {
  const E = (staff_id, site_id, h, x = {}) => ({ staff_id, site_id, actual_end: 'x', status: 'approved', mins: h * 60, ...x });
  const people = [person(), person({ id: 'q', name: 'Ben' }), person({ id: 'n', name: 'Cara', on_payroll: false }), person({ id: 'z', name: 'No Hours' }), person({ id: 'o', name: 'Out' }), person({ id: 's', name: 'Sal' }, { pay_type: 'salary', monthly_salary: 1000 })];
  const r = buildRun({ people, entries: [E('p', 'v1', 30), E('p', 'v2', 10), E('q', 'v1', 5), E('n', 'v1', 9), E('o', 'v1', 4)], paidMins: e => e.mins, clubOf: e => ({ v1: 'a', v2: 'b' }[e.site_id]),
    runs: [], opening: [], settings: { holidayRate: 0 }, run: { id: 'r', pay_date: '2026-12-31', hours_from: '2026-12-01', hours_to: '2026-12-31', changes: { o: { out: true } } } });
  assert.deepEqual(r.lines.map(l => l.name), ['Annabel Testerton', 'Ben', 'Sal']); assert.deepEqual([r.left.map(p => p.id), r.none.map(p => p.id)], [['o'], ['n']]);
  assert.equal(r.totals.gross, 56000 + 7000 + 100000); assert.equal(r.totals.people, 3);
  const c = costByClub(r.lines); assert.equal(c.a + c.b + c[''], r.totals.cost); assert.equal(c.b, Math.round(r.lines[0].cost / 4)); assert.equal(c[''], r.lines[2].cost);
  assert.equal(runCsv(r.lines).split('\r\n').length, 4); assert.match(runCsv([{ ...r.lines[0], name: '=cmd' }]), /'=cmd/);
  assert.deepEqual(hoursOf([{ actual_end: null }], () => 60), { mins: 0, clubs: {}, open: 1, unapproved: 0 });
});
test('what’s owed to HMRC: the allowance is used up month by month', () => {
  const run = (m, er) => ({ status: 'approved', tax_year: 2026, tax_month: m, totals: { tax: 1000, ee: 500, er, student: 100, postgrad: 0 } });
  const rows = hmrcMonths([run(9, 40000), run(10, 40000), { ...run(10, 1), status: 'draft' }], [{ tax_year: 2026, tax_month: 9, amount: 16 }], 2026, { claim: true, used: 10000 });
  assert.deepEqual(rows.map(r => [r.month, r.allowance, r.due]), [[9, 40000, 1600], [10, 10000, 31600]]); assert.equal(rows[0].pay, '2027-01-22'); assert.equal(rows[0].paid.amount, 16);
  assert.equal(hmrcMonths([run(1, 40000)], [], 2026, {})[0].due, 41600);
});
test('the next run’s dates', () => {
  assert.deepEqual(nextRunDates([], '2026-12-25'), { pay_date: '2026-12-31', hours_from: '2026-12-01', hours_to: '2026-12-31' });
  assert.deepEqual(nextRunDates([{ status: 'approved', pay_date: '2026-12-24', hours_to: '2026-12-23' }], '2026-12-25', 30), { pay_date: '2027-01-30', hours_from: '2026-12-24', hours_to: '2027-01-31' });
  assert.equal(nextRunDates([{ status: 'approved', pay_date: '2027-01-30', hours_to: '2027-01-31' }], '2027-02-01', 30).pay_date, '2027-02-28');
  assert.equal(totalsOf([]).net, 0);
});
test('a payslip’s deductions come to total pay less net pay', async () => {
  const { payslipRows } = await import('../admin/payslip.js');
  const l = line({ person: person({}, { in_pension: true, student_loan: '5' }), hours: hrs(200), change: { extras: [{ label: 'Travel', amount: 10, type: 'expense' }, { label: 'Uniform', amount: 5, type: 'deduct' }] } }), r = payslipRows(l);
  assert.equal(r.pay.reduce((a, x) => a + x[2], 0), l.gross + l.expenses); assert.equal(r.off.reduce((a, x) => a + x[1], 0), l.gross + l.expenses - l.net); assert.ok(r.off.some(([k]) => k === 'Student loan'));
});
test('minimum wage: their age on the first day of the pay period, and what the next period needs', () => {
  const at = (dob, from, to, rate = 10.85, payDate = to) => line({ person: person({ hourly_rate: rate, date_of_birth: dob }), payDate, hoursFrom: from, hoursTo: to }).warnings.filter(w => /minimum wage/.test(w));
  const dec = ['2026-12-01', '2026-12-31'], below = '£10.85 an hour is below the minimum wage for their age (£12.71)';
  assert.deepEqual(at('2005-12-02', ...dec), ['needs at least £12.71 an hour from 01/01/2027: the minimum wage for their age']);   // 21 during December: from January's pay
  assert.deepEqual(at('2005-12-31', ...dec), at('2005-12-02', ...dec)); assert.deepEqual(at('2006-01-01', ...dec), at('2005-12-02', ...dec));
  assert.deepEqual(at('2005-12-01', ...dec), [below]); assert.deepEqual(at('2005-11-30', ...dec), [below]);                        // 21 by the first day
  assert.deepEqual(at('2006-01-02', ...dec), []); assert.deepEqual(at('2005-12-02', ...dec, 12.71), []);
  assert.deepEqual(at('1990-01-01', '2026-03-01', '2026-03-31', 12.21, '2026-04-10'), ['needs at least £12.71 an hour from 01/04/2026: the minimum wage for their age']);   // March's hours paid in April: the new rates count from April's
  assert.deepEqual(at('1990-01-01', '2026-04-01', '2026-04-30', 12.21), ['£12.21 an hour is below the minimum wage for their age (£12.71)']);
});
