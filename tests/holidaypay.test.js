import { test } from 'node:test';
import assert from 'node:assert/strict';
import { org, holidayPayRate } from '../shared/org.js';
import { getsHolidayPay } from '../shared/hours.js';

test('holiday pay rate defaults to 12.07% and uses the saved value', () => {
  const saved = org.details;
  org.details = {};
  assert.equal(holidayPayRate(), 12.07);
  org.details = { holidayPayRate: 10.5 };
  assert.equal(holidayPayRate(), 10.5);
  org.details = { holidayPayRate: 0 };
  assert.equal(holidayPayRate(), 0);
  org.details = { holidayPayRate: 'x' };
  assert.equal(holidayPayRate(), 12.07);
  org.details = saved;
});
test('the Holiday pay tick decides by itself, on payroll or not', () => {
  for (const who of [{}, { on_payroll: true, holiday_pay: true }, undefined]) assert.equal(getsHolidayPay(who), true);   // ticked, or from before the tick
  for (const on_payroll of [true, false]) { assert.equal(getsHolidayPay({ on_payroll, holiday_pay: false }), false); assert.equal(getsHolidayPay({ on_payroll, holiday_pay: true }), true); }
});
