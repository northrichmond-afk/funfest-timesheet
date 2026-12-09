import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseSendEmail, fillTemplate, templateVars, appsScript } from '../shared/sendscript.js';

test('SEND emails: order number, EHCP line and dates are read; replies are ignored', () => {
  const body = 'North Richmond SEND Booking - 2919\n\nA new SEND booking has been made: 2919\n\nEHCP: Yes, attached\n\nPlease check these activities in the management app:\n\n2026-10-28 5-7 Years PM Track & Field\n2026-10-29 5-7 Years AM Pottery\n\nNorth Richmond — Built with WooCommerce';
  assert.deepEqual(parseSendEmail('North Richmond SEND Booking - 2919', body),
    { club: 'North Richmond', number: '2919', ehcp: 'Yes, attached', dates: '2026-10-28 5-7 Years PM Track & Field\n2026-10-29 5-7 Years AM Pottery' });
  assert.equal(parseSendEmail('North Richmond SEND Booking - 2919', 'EHCP:\n\n').ehcp, '');
  assert.equal(parseSendEmail('Re: North Richmond SEND Booking - 2919', body), null);
  assert.equal(parseSendEmail('New order #2919', body), null);
});

test('SEND emails: the template is filled in', () => {
  const v = templateVars({ parent: 'Pat Example', children: 'Kim Example, Lee Example', number: '2919', club: 'Fun Fest North Richmond', dates: '2026-10-28 PM' });
  assert.equal(v.children, 'Kim Example and Lee Example');
  assert.equal(fillTemplate('Dear {parent_first_name}, about {children} (#{order}) at {club}. {unknown}', v),
    'Dear Pat, about Kim Example and Lee Example (#2919) at Fun Fest North Richmond. {unknown}');
  assert.equal(templateVars({}).parent_first_name, 'Parent/Guardian');
  assert.equal(templateVars({ children: '' }).children, 'your child');
});

test('SEND emails: the Apps Script is valid JavaScript with the key in it', () => {
  const src = appsScript({ url: 'https://x.supabase.co', anon: 'anon-key', key: 'k'.repeat(48) });
  assert.match(src, /key: "k{48}"/);
  const f = '/tmp/ff-send-script-check.js';
  writeFileSync(f, src);
  execFileSync(process.execPath, ['--check', f]);   // throws if it doesn't parse
});
