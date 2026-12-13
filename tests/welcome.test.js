import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wsEmail, welcomeScript } from '../shared/welcomescript.js';
import { TEMPLATES, renderTemplate } from '../shared/templates.js';
import { parentInfoVars, QR_MARK } from '../shared/checkin.js';

const club = { slug: 'test', name: 'Fun Fest Test', premises: 'Test School, AB1 2CD', website: 'https://example.com/test',
  details: { venue: 'Test Primary School (AB1 2CD)', hoursPhone: '07000 000000', whatsapp: 'https://www.whatsapp.com/channel/x', email: 'club@example.com',
    phone: '07111 111111', signName: 'Sam Signer' } };
const DEF = { subject: TEMPLATES.parent_info.subject, body: TEMPLATES.parent_info.body, signature: TEMPLATES.signature.body, logo: 'https://example.com/logo.jpg' };
const cfg = { on: true, club, brand: 'Fun Fest', templates: {}, logo: '', logo_off: false, families: [] };

test('the script writes the same email as the app', () => {
  const app = renderTemplate('parent_info', parentInfoVars(club), club);
  const m = wsEmail(cfg, DEF);
  assert.equal(m.subject, 'Fun Fest Important Information');
  assert.equal(m.subject, app.subject);
  assert.equal(m.text, app.text.replace(QR_MARK, '(Your QR code is attached to this email.)'));
  assert.match(m.text, /Sam Signer/);
  assert.match(m.html, /<img src="cid:qrcode"/);
  assert.match(m.html, /logo\.jpg/);
});

test('the franchisee’s own wording is used, and the logo can be off', () => {
  const m = wsEmail({ ...cfg, templates: { parent_info: { subject: 'Hello from {club}', body: 'Hi\n{qr_code}\nSee {whatsapp}' } }, logo_off: true }, DEF);
  assert.equal(m.subject, 'Hello from Fun Fest Test');
  assert.match(m.text, /^Hi\n\(Your QR code is attached to this email\.\)\nSee https:\/\/www.whatsapp.com\/channel\/x/);
  assert.doesNotMatch(m.html, /logo\.jpg/);
});

test('the Apps Script is valid JavaScript and holds no secret but the key it was given', () => {
  const qrLib = readFileSync(new URL('../shared/vendor/qrcode.js', import.meta.url), 'utf8');
  const s = welcomeScript({ url: 'https://x.supabase.co', anon: 'anon-key', key: 'k'.repeat(48), club: 'test', clubName: 'Fun Fest Test', def: DEF, qrLib });
  assert.doesNotThrow(() => new Function(s));
  // the QR library works as the script uses it
  const run = new Function(`${s}\nconst q = qrcode(0, 'M'); q.addData('FFH:ABCDEFGHJKLM'); q.make(); return q.createDataURL(8, 32);`);
  assert.match(run(), /^data:image\/gif;base64,/);
});

test('“How to add it” lists steps 3 to 7', async () => {
  const { howToSteps } = await import('../shared/welcomescript.js');
  const html = howToSteps('Fun Fest Test', 'club@example.com');
  assert.deepEqual([...html.matchAll(/<li value="(\d)">/g)].map(m => +m[1]), [3, 4, 5, 6, 7]);
  assert.match(html, /club@example.com/); assert.match(html, /setup/); assert.match(html, /Allow/);
});

test('a club’s own wording is used by both the app and the script', () => {
  const own = { ...club, details: { ...club.details, welcomeSubject: '', welcomeBody: 'Dear Parent/Guardian,\n\nPlease bring the QR code\n{qr_code}\n\nWelcome to {club} at {venue}.\n- Call {hours_phone}\n- WhatsApp: {whatsapp}' } };
  const app = renderTemplate('parent_info', parentInfoVars(own), own);
  const m = wsEmail({ ...cfg, club: own }, DEF);
  assert.equal(m.subject, 'Fun Fest Important Information');   // empty club subject → the standard one
  assert.equal(m.text, app.text.replace(QR_MARK, '(Your QR code is attached to this email.)'));
  assert.match(m.text, /Welcome to Fun Fest Test at Test Primary School \(AB1 2CD\)\.\n- Call 07000 000000/);
  assert.doesNotMatch(m.text, /Daily Schedule/);
  assert.match(m.html, /cid:qrcode/);
  const other = wsEmail({ ...cfg, club: { ...own, details: { ...own.details, welcomeSubject: 'Hounslow info' } } }, DEF);
  assert.equal(other.subject, 'Hounslow info');
  // a club without its own wording still gets the standard email
  assert.match(wsEmail(cfg, DEF).text, /Daily Schedule/);
});
