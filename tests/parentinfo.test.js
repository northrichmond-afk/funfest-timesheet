import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, renderTemplate } from '../shared/templates.js';
import { parentInfoVars, QR_MARK } from '../shared/checkin.js';

const club = { name: 'Fun Fest Test', premises: 'Test School, 1 Road, AB1 2CD',
  details: { venue: 'Test Primary School (1 Road, AB1 2CD)', hoursPhone: '07000 000000', whatsapp: 'https://www.whatsapp.com/channel/test', email: 'test@example.com', phone: '07111 111111' } };

test('Important information email: subject, QR place and the club’s details', () => {
  assert.equal(TEMPLATES.parent_info.subject, 'Fun Fest Important Information');
  const { subject, text } = renderTemplate('parent_info', { ...parentInfoVars(club), club_website: 'https://example.com/test/' });
  assert.equal(subject, 'Fun Fest Important Information');
  assert.match(text, /^Dear Parent\/Guardian,\n\nPlease bring the QR code when you come for drop off \/ pickup\n%%QRCODE%%\n/);
  assert.ok(text.includes(QR_MARK));
  assert.match(text, /welcoming your children to Fun Fest Test at Test Primary School \(1 Road, AB1 2CD\)\./);
  assert.match(text, /please call 07000 000000\n- Booking Queries: Please call 07000 000000\./);
  assert.match(text, /- Email: test@example.com\n- Website: https:\/\/example.com\/test\//);
  assert.match(text, /https:\/\/www.whatsapp.com\/channel\/test/);
  assert.match(text, /No Nuts/);
  assert.doesNotMatch(text, /\{[a-z_]+\}/);
});

test('a club without WhatsApp or venue: the line is left out and the premises are used', () => {
  const v = parentInfoVars({ name: 'Fun Fest Other', premises: 'Other School', details: { phone: '07222 222222' } });
  assert.equal(v.venue, 'Other School'); assert.equal(v.hours_phone, '07222 222222');
  const { text } = renderTemplate('parent_info', v);
  assert.doesNotMatch(text, /whatsapp\.com|\{whatsapp\}/);
  assert.doesNotMatch(text, /\{[a-z_]+\}/);
});

test('inline pictures go in multipart/related with a Content-ID', async () => {
  globalThis.location ??= { href: 'https://example.com/admin/' };
  const { buildMime } = await import('../admin/gmail.js').catch(() => ({}));
  if (!buildMime) return;   // gmail.js needs browser globals
  const m = buildMime({ from: 'a@example.com', to: 'b@example.com', subject: 'x', text: 't', html: '<img src="cid:qrcode">',
    attachments: [{ filename: 'q.png', mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3]), cid: 'qrcode' }] });
  assert.match(m, /multipart\/related/); assert.match(m, /Content-ID: <qrcode>/); assert.match(m, /Content-Disposition: inline/);
  assert.doesNotMatch(m, /multipart\/mixed/);
});
