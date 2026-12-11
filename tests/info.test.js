import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordpressLinks } from '../admin/info.js';

test('info: WordPress admin and orders links for each club with a website', () => {
  const l = wordpressLinks([{ name: 'North', label: 'North Richmond', website: 'https://fun-fest.co.uk/northrichmond/' }, { name: 'No site' }]);
  assert.deepEqual(l.map(x => x.url), ['https://fun-fest.co.uk/northrichmond/wp-admin/', 'https://fun-fest.co.uk/northrichmond/wp-admin/admin.php?page=wc-orders']);
  assert.match(l[0].title, /North Richmond: WordPress admin/);
});

import { parseContacts, emailsIn, gmailComposeUrl, contactName, greeting, fillMessage } from '../shared/contacts.js';

test('contacts: a pasted spreadsheet list is read into name, note, phone, contact and emails', () => {
  const rows = parseContacts([
    'Example Primary\t\t02080000001\tSam\toffice@example.sch.uk',
    'Hill School\tNO ANSWER\t02080000002\t\tinfo@hill.example',
    'Two Mail Prep \t\t02080000003\tAlex & Jo\tadmissions@TWO.example /jo@two.example',
    'Own Camp School\t\tTHEY HAVE THEIR OWN CAMP\t\t',
    'Far School\ttoo far\t\t\t',
    'Busy School\t\t02080000004\tthey run their own camp\t',
    '',
  ].join('\n'));
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], { name: 'Example Primary', notes: null, phone: '02080000001', contact: 'Sam', email: 'office@example.sch.uk' });
  assert.equal(rows[1].notes, 'NO ANSWER');
  assert.equal(rows[2].name, 'Two Mail Prep');
  assert.equal(rows[2].email, 'admissions@two.example / jo@two.example');
  assert.equal(rows[3].phone, null);
  assert.equal(rows[3].notes, 'THEY HAVE THEIR OWN CAMP'); assert.equal(rows[3].contact, null);
  assert.equal(rows[4].notes, 'too far');
  assert.equal(rows[5].notes, 'they run their own camp'); assert.equal(rows[2].contact, 'Alex & Jo');
});

test('contacts: emails and the Gmail draft link', () => {
  assert.deepEqual(emailsIn('a@x.com / B@y.org, a@x.com'), ['a@x.com', 'b@y.org']);
  const u = new URL(gmailComposeUrl({ from: 'me@club.example', to: 'a@x.com', subject: 'Hi there', body: 'Line 1\nLine 2' }));
  assert.equal(u.searchParams.get('view'), 'cm');
  assert.equal(u.searchParams.get('to'), 'a@x.com');
  assert.equal(u.searchParams.get('su'), 'Hi there');
  assert.equal(u.searchParams.get('body'), 'Line 1\nLine 2');
  assert.equal(u.searchParams.get('authuser'), 'me@club.example');
});

test('school emails: the contact name makes the greeting, and each message is filled in per school', () => {
  assert.equal(contactName('emma or team'), 'Emma or Team');
  assert.equal(contactName('RICHIDA & Emma'), 'Richida & Emma');
  assert.equal(contactName('Laura/Vicky'), 'Laura and Vicky');
  assert.equal(contactName('Lorane Gardner'), 'Lorane Gardner');
  assert.equal(greeting('rose'), 'Dear Rose,');
  assert.equal(greeting(''), 'Hello,');
  assert.equal(fillMessage('{greeting}\n\nNews for {school}.', { name: 'Hill School', contact: 'kelly' }), 'Dear Kelly,\n\nNews for Hill School.');
});
