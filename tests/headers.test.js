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
