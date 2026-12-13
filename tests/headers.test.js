import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('security headers: every recommended header is set for the whole site', () => {
  const h = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  assert.match(h, /^\/\*$/m);
  for (const name of ['Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'Content-Security-Policy'])
    assert.match(h, new RegExp(`^  ${name}(-Report-Only)?: `, 'm'), name);
  // clocking in needs the location, scanning children needs the camera
  assert.match(h, /geolocation=\(self\)/); assert.match(h, /camera=\(self\)/);
});

test('Cloudflare publishes only the _site folder, not the whole repo', () => {
  const w = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(w, /"directory":\s*"_site"/);
  assert.match(w, /"name":\s*"funfest-timesheet"/);
});

test('Permissions-Policy lists only features browsers still recognise', () => {
  const h = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  assert.doesNotMatch(h, /interest-cohort/);
});

test('Content-Security-Policy is enforced, not report-only', () => {
  const h = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  assert.match(h, /^  Content-Security-Policy: /m);
  assert.doesNotMatch(h, /Report-Only/);
});
