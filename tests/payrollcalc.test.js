// HMRC's own test cases for 2026/27, monthly: "Software developers: payroll test data 2026 to 2027" on gov.uk
// (PAYE tax v1.1, National Insurance v1.0; Crown copyright, Open Government Licence), and the examples in its specifications.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomeTax, monthNi, directorNi, directorWeeks, studentLoans, pension, monthFreePay, parseTaxCode, minimumWage, toPence as p } from '../shared/payroll/calc.js';
import { taxYearOf, taxMonthOf, taxMonthDates, yearLabel } from '../shared/payroll/rates.js';
const Y = 2026;

// gross pay, code, M1, month, tax due, tax due to date
const CUMULATIVE = {
  uk: '1156.25,1257L,,1,21.4,21.4;1156.26,1257L,,2,21.6,43;31123.26,1257L,,3,10188,10231;14465.71,1257L,,4,4838.6,15069.6;52681.25,1257L,,5,22085.1,37154.7;50000,1257L,,6,20878.65,58033.35;15000,1257L,,7,5128.2,63161.55;14000.55,1257L,,8,4679.1,67840.65;12590.45,BR,,9,-29406.05,38434.6;11245.05,NT,,10,-38434.6,0',
  br: '2870.55,BR,,1,574,574;3500.95,BR,,2,700.2,1274.2;32000,BR,,3,6400,7674.2',
  k: '895,K585,,1,276.6,276.6;1250,K585,,2,347.6,624.2;765,K585,,3,250.6,874.8',
  scotland: '1156.25,S1257L,,1,20.33,20.33;1156.26,S1257L,,2,20.52,40.85;31123.26,S1257L,,3,11436.78,11477.63;14465.71,S1257L,,4,5380.32,16857.95;52681.25,S1257L,,5,23753.37,40611.32;50000,S1257L,,6,22466.49,63077.81;15000,S1257L,,7,5666.01,68743.82;14000.55,S1257L,,8,5186.97,73930.79;12590.45,SBR,,9,-35496.19,38434.6;11245.05,NT,,10,-38434.6,0',
  scotlandK: '895,SK585,,1,273.29,273.29;1250,SK585,,2,347.24,620.53;765,SK585,,3,245.7,866.23',
  wales: '1156.25,C1257L,,1,21.4,21.4;1156.26,C1257L,,2,21.6,43;31123.26,C1257L,,3,10188,10231;14465.71,C1257L,,4,4838.6,15069.6;52681.25,C1257L,,5,22085.1,37154.7;50000,C1257L,,6,20878.65,58033.35;15000,C1257L,,7,5128.2,63161.55;14000.55,C1257L,,8,4679.1,67840.65;12590.45,CBR,,9,-29406.05,38434.6;11245.05,NT,,10,-38434.6,0',
};
const MONTH1 = '39.24,45L,M1,1,0;39.25,45L,M1,1,0.2;3164.24,45L,M1,1,625;3164.25,45L,M1,1,625.2;10450.24,45L,M1,1,3536.06;10500.78,45L,M1,1,3558.15;12539.24,45L,M1,1,4475.25;12539.25,45L,M1,1,4475.7;99.99,BR,M1,1,19.8;99.99,D0,M1,1,39.6;99.99,D1,M1,1,44.55;950,K45,M1,1,197.6;1120,K285,M1,1,271.6;885,K401,M1,1,243.8;'
  + '39.24,S45L,M1,1,0;39.25,S45L,M1,1,0.19;3164.24,S45L,M1,1,750.95;3164.25,S45L,M1,1,751.37;10450.24,S45L,M1,1,3967.32;10500.78,S45L,M1,1,3991.28;12539.24,S45L,M1,1,4969.52;12539.25,S45L,M1,1,4970;99.99,SBR,M1,1,19.8;1450.03,SBR,M1,1,290;99.99,SD0,M1,1,20.79;1450.03,SD0,M1,1,304.5;99.99,SD1,M1,1,41.58;1450.03,SD1,M1,1,609;99.99,SD2,M1,1,44.55;1450.03,SD2,M1,1,652.5;5300.67,SD2,M1,1,2385;99.99,SD3,M1,1,47.52;1450.03,SD3,M1,1,696;5300.67,SD3,M1,1,2544;'
  + '3164.25,C45L,M1,1,625.2;12539.25,C45L,M1,1,4475.7;99.99,CBR,M1,1,19.8;99.99,CD0,M1,1,39.6;99.99,CD1,M1,1,44.55;2500,999L,,1,333.2;3000,1000L,,1,433;5000,1001L,,1,1037.66';

test('income tax: HMRC’s cumulative cases, month after month', () => {
  for (const [name, rows] of Object.entries(CUMULATIVE)) {
    let payBefore = 0, taxBefore = 0;
    for (const r of rows.split(';')) {
      const [pay, code, , month, due, toDate] = r.split(',');
      const t = incomeTax({ code, month: +month, pay: p(pay), payBefore, taxBefore, year: Y });
      assert.equal(t, p(due), `${name} month ${month} ${code}`);
      payBefore += p(pay); taxBefore += t; assert.equal(taxBefore, p(toDate), `${name} month ${month} to date`);
    }
  }
});
test('income tax: HMRC’s month 1 and large code cases', () => {
  for (const r of MONTH1.split(';')) {
    const [pay, code, m1, month, due] = r.split(',');
    assert.equal(incomeTax({ code, month1: !!m1, month: +month, pay: p(pay), year: Y }), p(due), r);
    if (m1) assert.equal(incomeTax({ code, month1: true, month: 9, pay: p(pay), payBefore: 999900, taxBefore: 12300, year: Y }), p(due), `${r}, whatever came before`);
  }
});
test('tax codes and free pay', () => {
  assert.deepEqual([1, 1000, 1567, 1250, 0].map(monthFreePay), [159, 83409, 130660, 104243, 0]);   // the specification's examples
  assert.equal(parseTaxCode('0T').number, 0); assert.equal(parseTaxCode('s1257l').nation, 'scotland'); assert.equal(parseTaxCode('zz'), null);
  assert.throws(() => incomeTax({ code: '', month: 1, pay: 1, year: Y })); assert.throws(() => incomeTax({ code: 'D5', month: 1, pay: 100, year: Y }));
  assert.throws(() => incomeTax({ code: '1257L', month: 1, pay: 1, year: 2031 }));
  assert.equal(incomeTax({ code: 'K5000', month: 1, pay: 100000, year: Y }), 50000);   // never more than half the pay
  assert.equal(incomeTax({ code: '1257L', month: 9, pay: 0, payBefore: 0, taxBefore: 5000, year: Y }), -5000);
});

// letter: gross, employee, employer
const NI = {
  A: '417.03,0,0;417.04,0,0.01;559,0,21.3;559.01,0,21.3;1048.07,0,94.66;1048.08,0.01,94.66;1048.31,0.02,94.7;1048.32,0.02,94.7;2083.05,82.8,249.91;2083.06,82.8,249.91;4188.53,251.24,565.73;4188.54,251.24,565.73;4189.04,251.28,565.81;4189.05,251.28,565.81',
  B: '417.04,0,0.01;559,0,21.3;1048.32,0,94.7;2083.05,19.15,249.91;2083.06,19.15,249.91;4188.53,58.1,565.73;4188.54,58.1,565.73;4189.04,58.11,565.81;4189.05,58.11,565.81',
  C: '417.03,0,0;417.04,0,0.01;559,0,21.3;1048.31,0,94.7;2083.05,0,249.91;4188.53,0,565.73;4189.05,0,565.81',
  J: '417.04,0,0.01;1048.08,0,94.66;1048.31,0.01,94.7;2083.05,20.7,249.91;4188.53,62.81,565.73;4189.04,62.82,565.81',
  H: '417.04,0,0;1048.08,0.01,0;1048.31,0.02,0;2083.05,82.8,0;4188.53,251.24,0;4189.04,251.28,0.01;4189.05,251.28,0.01',
  Z: '417.04,0,0;1048.08,0,0;1048.31,0.01,0;2083.05,20.7,0;4188.53,62.81,0;4189.04,62.82,0.01',
};
NI.M = NI.H; NI.V = NI.H;
test('National Insurance: HMRC’s monthly cases for every letter', () => {
  for (const [letter, rows] of Object.entries(NI)) for (const r of rows.split(';')) {
    const [pay, ee, er] = r.split(',');
    const x = monthNi({ pay: p(pay), letter, year: Y });
    assert.deepEqual([x.employee, x.employer], [p(ee), p(er)], `${letter} ${pay}`);
  }
  assert.deepEqual(monthNi({ pay: 500000, letter: 'A', year: Y }).lelPt, 48900); assert.equal(monthNi({ pay: 50000, letter: 'A', year: Y }).lel, 0);
  assert.equal(monthNi({ pay: 500000, letter: 'X', year: Y }).employer, 0); assert.throws(() => monthNi({ pay: 1, letter: '', year: Y }));
});
test('directors: HMRC’s yearly cases, all at once or month by month', () => {
  const a = directorNi({ pay: p(52000), letter: 'A', since: '2020-01-01', year: Y });
  assert.deepEqual([a.employee, a.employer, a.lel, a.lelPt, a.ptUel], [305060, 705000, 670800, 586200, 3770000]);
  assert.equal(directorWeeks('2026-05-04', Y), 48);
  const m = directorNi({ pay: p(48000), letter: 'M', since: '2026-05-04', year: Y });
  assert.deepEqual([m.employee, m.employer, m.lel, m.lelPt, m.ptUel], [281592, 23940, 619200, 541200, 3480000]);
  let ee = 0, er = 0, paid = 0;
  for (let i = 0; i < 12; i++) { const x = directorNi({ pay: p(52000) / 12, payBefore: paid, employeeBefore: ee, employerBefore: er, letter: 'A', since: '', year: Y }); ee += x.employee; er += x.employer; paid += p(52000) / 12; }
  assert.deepEqual([ee, er], [305060, 705000]);
});
test('student loans: the examples in HMRC’s specification', () => {
  const s = (plan, postgrad, pay = 300000) => studentLoans({ pay, plan, postgrad, year: Y });
  assert.deepEqual(s('2', false), { student: 4900, postgrad: 0 }); assert.deepEqual(s('', true), { student: 0, postgrad: 7500 });
  assert.deepEqual(s('2', true), { student: 4900, postgrad: 7500 }); assert.deepEqual(s('5', false), { student: 8200, postgrad: 0 }); assert.deepEqual(s('1', true, 100000), { student: 0, postgrad: 0 });
});
test('pension on qualifying earnings, minimum wage, tax months', () => {
  assert.deepEqual(pension({ pay: 152000, year: Y }), { employee: 4000, relief: 1000, employer: 3000 });   // £1,520 − £520 = £1,000
  assert.deepEqual(pension({ pay: 152000, year: Y, method: 'net' }), { employee: 5000, relief: 0, employer: 3000 });
  assert.equal(pension({ pay: 50000, year: Y }).employer, 0);
  assert.deepEqual([17, 18, 20, 21, 40].map(a => minimumWage(a, Y)), [8, 10.85, 10.85, 12.71, 12.71]);
  assert.deepEqual(['2026-04-05', '2026-04-06', '2026-05-05', '2026-05-06', '2026-12-24', '2027-01-05', '2027-04-05'].map(d => `${taxYearOf(d)}-${taxMonthOf(d)}`),
    ['2025-12', '2026-1', '2026-1', '2026-2', '2026-9', '2026-9', '2026-12']);
  assert.deepEqual(taxMonthDates(2026, 9), { from: '2026-12-06', to: '2027-01-05', eps: '2027-01-19', pay: '2027-01-22' }); assert.equal(yearLabel(2026), '2026/27');
});
