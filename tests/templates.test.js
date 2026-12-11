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

test('signature: from the club on Setup, empty lines left out, at the end of every template email', async () => {
  const { clubsLoaded } = await import('../shared/clubs.js');
  const { signatureText } = await import('../shared/templates.js');
  const club = { slug: 'kingston', name: 'Fun Fest Kingston', website: 'https://fun-fest.co.uk/kingston', details: { signName: 'Sam Owner', phone: '020 7946 0000' } };
  clubsLoaded.push(club);
  assert.equal(signatureText('kingston'), 'Best regards,\n\nSam Owner\nFun Fest Kingston\nPhone - 020 7946 0000\nhttps://fun-fest.co.uk/kingston/');
  // the default club when none is given; a club with no phone or signer loses those lines
  org.details = {};
  club.details = {};
  assert.equal(signatureText(), 'Best regards,\n\nFun Fest Kingston\nhttps://fun-fest.co.uk/kingston/');
  club.details = { signName: 'Sam Owner' };
  const m = renderTemplate('invite', { first_name: 'Jo', app_link: 'https://x/app/', email: 'jo@x.co' });
  assert.match(m.text, /Any problems, just let me know\.\n\nBest regards,\n\nSam Owner\nFun Fest Kingston\nhttps:\/\/fun-fest\.co\.uk\/kingston\/$/);
  // the invoice list's club record works too
  assert.match(signatureText({ name: 'Fun Fest Hounslow', base: 'https://fun-fest.co.uk/hounslow', signName: 'Pat', phone: '0100' }), /Pat\nFun Fest Hounslow\nPhone - 0100\nhttps:\/\/fun-fest\.co\.uk\/hounslow\/$/);
  clubsLoaded.splice(clubsLoaded.indexOf(club), 1);
});

test('signature: emails are signed with the club picked in the admin header', async () => {
  const { clubsLoaded } = await import('../shared/clubs.js');
  const { signatureText } = await import('../shared/templates.js');
  const { setSelectedClub } = await import('../shared/org.js');
  const a = { slug: 'northrichmond', name: 'Fun Fest North Richmond', website: 'https://fun-fest.co.uk/northrichmond', details: { signName: 'Sugitha' } };
  const b = { slug: 'hounslow', name: 'Fun Fest Hounslow', website: 'https://fun-fest.co.uk/hounslow', details: { signName: 'Sugitha' } };
  clubsLoaded.push(a, b);
  org.details = {};
  setSelectedClub('');
  assert.match(signatureText(), /Fun Fest North Richmond\nhttps:\/\/fun-fest\.co\.uk\/northrichmond\/$/);   // first club until one is picked
  setSelectedClub('hounslow');
  assert.match(signatureText(), /Fun Fest Hounslow\nhttps:\/\/fun-fest\.co\.uk\/hounslow\/$/);
  assert.match(renderTemplate('invite', { first_name: 'Jo', app_link: 'https://x/app/', email: 'jo@x.co' }).text, /Fun Fest Hounslow/);
  setSelectedClub('');
  clubsLoaded.splice(clubsLoaded.indexOf(a), 2);
});
