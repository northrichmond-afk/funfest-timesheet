import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRefReply, parseWebsiteForm, isCvEmail, splitFrom, formFields, answersText, recruitScript } from '../shared/recruitscript.js';

test('isRefReply: replies to the reference request', () => {
  assert.equal(isRefReply('Reference request: Sam Example'), true);
  assert.equal(isRefReply('RE: Reference Request: Sam Example'), true);
  assert.equal(isRefReply('Reference for Sam'), false);
});

test('parseWebsiteForm: Name / Email / Phone from the website email', () => {
  assert.deepEqual(parseWebsiteForm('From: Jo Bloggs\nSubject: Fun Fest Recruitment\nName: Jo Bloggs\nEmail: JO@Example.com\nPhone: 07000 000000\nMessage: hi'),
    { name: 'Jo Bloggs', email: 'jo@example.com', phone: '07000 000000' });
  assert.deepEqual(parseWebsiteForm('First name: Jo\nSurname: Bloggs\nE-mail: jo@example.com'), { name: 'Jo Bloggs', email: 'jo@example.com', phone: '' });
  assert.equal(parseWebsiteForm('no email here'), null);
});

test('isCvEmail: a CV attached, or a job email with a document', () => {
  assert.equal(isCvEmail('Hello', ['Jo Bloggs CV.pdf']), true);
  assert.equal(isCvEmail('(no subject)', ['jo_resume.docx']), true);
  assert.equal(isCvEmail('Play worker vacancy', ['letter.pdf']), true);
  assert.equal(isCvEmail('Invoice for December', ['invoice.pdf']), false);
  assert.equal(isCvEmail('Job application', ['photo.jpg']), false);
  assert.equal(isCvEmail('Booking for Sam', ['form.pdf']), false);
});

test('splitFrom', () => {
  assert.deepEqual(splitFrom('"Jo Bloggs" <Jo@Example.com>'), { name: 'Jo Bloggs', email: 'jo@example.com' });
  assert.deepEqual(splitFrom('jo@example.com'), { name: '', email: 'jo@example.com' });
});

test('formFields: name, email and phone from the form questions', () => {
  const qas = [{ q: 'Email', a: 'Jo@Example.com' }, { q: 'Full name', a: 'Jo Bloggs' }, { q: 'Referee name', a: 'Someone Else' },
    { q: 'Mobile number', a: '07000' }, { q: 'Emergency contact phone', a: '0800' }];
  assert.deepEqual(formFields(qas), { name: 'Jo Bloggs', email: 'jo@example.com', phone: '07000' });
  assert.deepEqual(formFields([{ q: 'First name', a: 'Jo' }, { q: 'Surname', a: 'Bloggs' }, { q: 'Email address', a: 'jo@example.com' }]),
    { name: 'Jo Bloggs', email: 'jo@example.com', phone: '' });
  assert.match(answersText('Form', qas), /Full name\nJo Bloggs/);
});

test('recruitScript: a complete script with the helpers and the key', () => {
  const s = recruitScript({ url: 'https://x.supabase.co', anon: 'ANON', key: 'KEY123' });
  assert.match(s, /key: "KEY123"/);
  for (const f of ['function setup', 'function check', 'function references', 'function formAnswers', 'function websiteForms', 'function cvEmails', 'function parseWebsiteForm', 'function isCvEmail', 'function splitFrom', 'function replyText', 'const formFields', 'const isRefReply'])
    assert.ok(s.includes(f), f);
  new Function(s.replace(/^const FF.*$/m, 'const FF = {};'));   // it parses
});
