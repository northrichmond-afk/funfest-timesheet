import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, fillTemplate } from '../shared/templates.js';

test('DBS check details request template', () => {
  const t = TEMPLATES.dbs_check;
  assert.equal(t.subject, 'DBS check details request');
  const body = fillTemplate(t.body, { first_name: 'Sam' });
  assert.match(body, /^Dear Sam,\n\nPlease provide below details for your Enhanced DBS check,/);
  for (const line of ['1) Passport', '2) Driving License or Birth Certificate', '3) Utility Bill or Bank Statement', '4) Last 5 years address history', '5) Town of Birth'])
    assert.ok(body.includes(line), line);
  assert.doesNotMatch(body, /Best regards/);   // the club signature is added at the end
});
