import { test } from 'node:test';
import assert from 'node:assert/strict';
import { org, holidayPayRate } from '../shared/org.js';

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
