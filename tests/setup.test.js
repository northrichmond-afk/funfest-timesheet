import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLinks, linksText, setupSteps } from '../admin/setup.js';
import { org, defaultClub, setSelectedClub, orgLinks } from '../shared/org.js';

test('setup: Info links are read one per line, "Title | link"', () => {
  const l = parseLinks('Rosary school: term dates | https://example.sch.uk/term-dates\n\nhttps://other.example/dates\nnot a link');
  assert.deepEqual(l, [
    { title: 'Rosary school: term dates', url: 'https://example.sch.uk/term-dates' },
    { title: 'https://other.example/dates', url: 'https://other.example/dates' },
  ]);
  assert.equal(linksText(l).split('\n')[0], 'Rosary school: term dates | https://example.sch.uk/term-dates');
});

test('setup: the checklist ticks off each part of a new club', () => {
  const none = setupSteps({});
  assert.equal(none.filter(s => s[1]).length, 0);
  const all = setupSteps({
    org: { details: { companyNo: '1', phone: '2', address: '3', sendFrom: 'a@b.co', recruitment: { safeguardingPhone: '020' } } },
    clubs: [{ ofsted: '9', premises: 'Hall', details: { signName: 'Sam', settingRef: '9', phone: '1', email: 'c@d.co', company: 'X', companyNo: '1' } }],
    venues: true, wpSaved: true, ppKey: true, startDate: '2026-01-01', staff: 3,
  });
  assert.equal(all.filter(s => s[1]).length, all.length);
});

test('org: the club picked in the header (first club until one is picked) and the franchisee’s links', () => {
  org.details = { links: [{ title: 'A', url: 'https://a.example' }, { title: 'no url' }] };
  setSelectedClub('');
  assert.equal(defaultClub(['northrichmond', 'hounslow']), 'northrichmond');
  setSelectedClub('hounslow');
  assert.equal(defaultClub(['northrichmond', 'hounslow']), 'hounslow');
  assert.equal(defaultClub(['kingston']), 'kingston');   // a club that isn't there: back to the first
  assert.equal(defaultClub([]), '');
  setSelectedClub('');
  assert.equal(orgLinks().length, 1);
  org.details = {};
});
