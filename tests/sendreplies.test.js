import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replyText, aboutNeeds, appsScript } from '../shared/sendscript.js';

test('parent replies: only the new text, no quoted email', () => {
  const body = 'Hi,\nSam has a nut allergy and carries an EpiPen.\nHe needs a quiet space.\n\nOn Mon, 21 Dec 2026 at 10:00, Fun Fest <club@example.com> wrote:\n> Please tell us about any needs\n> Thanks';
  assert.equal(replyText(body), 'Hi,\nSam has a nut allergy and carries an EpiPen.\nHe needs a quiet space.');
  assert.equal(replyText('All fine, no needs.\n\nSent from my iPhone\n\n> old'), 'All fine, no needs.');
  assert.equal(replyText('> only quoted'), '');
});

test('parent emails about needs: by subject, or a reply to the SEND request', () => {
  assert.equal(aboutNeeds('Re: SEND details for your booking'), true);
  assert.equal(aboutNeeds('Medical information for Ava'), true);
  assert.equal(aboutNeeds('Re: Fun Fest booking #2934 – a few questions', 'Fun Fest booking #{number} – a few questions'), true);
  assert.equal(aboutNeeds('Holiday dates', 'SEND details'), false);
  const s = appsScript({ url: 'https://x.supabase.co', anon: 'anon', key: 'k'.repeat(40) });
  assert.match(s, /function readReplies/); assert.match(s, /function replyText/); assert.match(s, /const aboutNeeds/);
  new Function(s);   // the script must parse
});
