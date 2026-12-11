import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillTemplate, renderTemplate, templateText, TEMPLATES } from '../shared/templates.js';
import { org } from '../shared/org.js';
import { recText, safeguardingContact, appFormHTML, REFERENCES_NEEDED } from '../shared/recruitment.js';
import { setAgeGroups, ageGroup, AGE_GROUPS, groupRatio } from '../shared/bookings.js';
import { clubContactHTML } from '../shared/help.js';

test('templates: placeholders are filled; unknown ones stay', () => {
  assert.equal(fillTemplate('Hi {first_name}, {x}', { first_name: 'Sam' }), 'Hi Sam, {x}');
  const m = renderTemplate('dbs_renewal', { first_name: 'Kaliya', app_link: 'https://x/app/' });
  assert.match(m.subject, /^Fun Fest: your DBS/);
  assert.match(m.text, /^Hi Kaliya,[\s\S]*https:\/\/x\/app\//);
});

test('templates: a franchisee’s own wording is used, blanks fall back to the standard', () => {
  org.details = { templates: { invite: { subject: 'Welcome to {brand}', body: '' } } };
  assert.equal(templateText('invite').body, TEMPLATES.invite.body);
  assert.equal(renderTemplate('invite', { first_name: 'Jo' }).subject, 'Welcome to Fun Fest');
  org.details = {};
});

test('recruitment: wording and number of references come from Setup, with defaults', () => {
  assert.equal(recText().refsNeeded, REFERENCES_NEEDED);
  assert.match(safeguardingContact(''), /local council/);
  assert.match(safeguardingContact('020 1234 5678'), /telephone 020 1234 5678\.$/);
  org.details = { recruitment: { refsNeeded: 2, safeguardingPhone: '020 1', consents: ['Only this'] } };
  const html = appFormHTML({});
  assert.equal((html.match(/class="referee"/g) || []).length, 2);
  assert.match(html, /telephone 020 1/);
  assert.equal((html.match(/name="consent\./g) || []).length, 1);
  assert.doesNotMatch(html, /0121/);
  org.details = {};
});

test('age groups: set on Setup, the last group takes every other timetable', () => {
  setAgeGroups([{ label: 'Little', starts: 'Reception, 4-5', ratio: 6 }, { label: 'Big', starts: '', ratio: 10 }]);
  assert.deepEqual(AGE_GROUPS, ['Little', 'Big']);
  assert.equal(ageGroup('Reception class'), 'Little');
  assert.equal(ageGroup('4 – 5 years'), 'Little');
  assert.equal(ageGroup('8-12 Years'), 'Big');
  assert.equal(groupRatio('Little'), 6);
  setAgeGroups(null, { '3-4': 9 });   // back to the defaults, with a stored ratio
  assert.deepEqual(AGE_GROUPS, ['3-4', '5-7', '8-12']);
  assert.equal(groupRatio('3-4'), 9);
  setAgeGroups(null);
});

test('help: the club contact block', () => {
  assert.equal(clubContactHTML({}), '');
  const h = clubContactHTML({ name: 'A & B Ltd', phone: '020 7946 0000', email: 'club@example.com' });
  assert.match(h, /A &amp; B Ltd/);
  assert.match(h, /tel:\+442079460000/);
});
