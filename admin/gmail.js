// Send an email with a PDF attached through the Gmail API, from the Google account the admin
// approves in Google's pop-up. Uses Google Identity Services (token in memory only, ~1 hour).
//
// Google Cloud setup (once): Gmail API enabled on the project that owns GOOGLE_CLIENT_ID,
// scope https://www.googleapis.com/auth/gmail.send added to the OAuth consent screen, and
// every address the app is served from (e.g. https://funfesthub.co.uk) listed under Authorised JavaScript origins.

import { GOOGLE_CLIENT_ID } from '../shared/config.js';
import { org } from '../shared/org.js';

const SCOPES = 'https://www.googleapis.com/auth/gmail.send openid email';
const tokens = {};   // sender email (lower case) → { token, email, exp }

let gisLoad;
function loadGis() {
  gisLoad ||= new Promise((ok, fail) => {
    if (window.google?.accounts?.oauth2) return ok();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => ok();
    s.onerror = () => { gisLoad = null; fail(new Error("Couldn't load Google sign-in. Check your internet connection.")); };
    document.head.appendChild(s);
  });
  return gisLoad;
}

export const gmailConfigured = () => !!GOOGLE_CLIENT_ID;

// Must be called from a click (Google opens a pop-up). Returns { token, email }.
export async function gmailToken(sender) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Email isn’t set up yet: GOOGLE_CLIENT_ID is missing in shared/config.js.');
  const key = (sender || '').toLowerCase();
  const cached = tokens[key];
  if (cached && cached.exp > Date.now() + 60_000) return cached;
  await loadGis();
  const resp = await new Promise((ok, fail) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES,
      login_hint: sender || undefined,
      callback: r => (r.error ? fail(new Error(`Google: ${r.error_description || r.error}`)) : ok(r)),
      error_callback: e => fail(new Error(e.type === 'popup_closed' ? 'Google sign-in was closed.' : e.type === 'popup_failed_to_open' ? 'Allow pop-ups for this site, then try again.' : `Google sign-in failed (${e.type})`)),
    });
    client.requestAccessToken({ prompt: cached ? '' : 'consent' });
  });
  if (!window.google.accounts.oauth2.hasGrantedAllScopes(resp, 'https://www.googleapis.com/auth/gmail.send')) {
    throw new Error('Gmail permission wasn’t given. Tick “Send email on your behalf” when Google asks.');
  }
  const me = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${resp.access_token}` } }).then(r => r.json()).catch(() => ({}));
  const got = { token: resp.access_token, email: me.email || '', exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
  if (sender && got.email && got.email.toLowerCase() !== key) {
    throw new Error(`You signed in to Google as ${got.email}, but this club's email is sent from ${sender}. Try again and choose ${sender}.`);
  }
  tokens[key] = got;
  return got;
}


// RFC 2047 for non-ASCII headers (names with accents, the en dash in subjects)
const encHeader = s => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(new TextEncoder().encode(s))}?=`);
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n');
function b64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const b64url = s => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// A file name safe for a MIME header (quotes and line breaks removed; non-ASCII encoded)
const fileHdr = name => encHeader(String(name || 'attachment').replace(/["\r\n\\]/g, '_'));

// Builds the raw MIME message (exported for tests). Attachments: pdfBytes + filename (one PDF), or
// attachments: [{ filename, mimeType, bytes }] (any files; the message is then sent as plain text).
export function buildMime({ from, fromName, to, subject, text, html, pdfBytes, filename, attachments }) {
  if (pdfBytes) attachments = [{ filename, mimeType: 'application/pdf', bytes: pdfBytes }, ...(attachments || [])];
  if (attachments?.length) return mimeWithFiles({ from, fromName, to, subject, text, html, attachments });
  const boundary = 'ff_' + Math.random().toString(36).slice(2);
  const fromHdr = fromName ? `${encHeader(fromName)} <${from}>` : from;
  return [
    `From: ${fromHdr}`,
    `To: ${to}`,
    `Subject: ${encHeader(subject)}`,
    'MIME-Version: 1.0',
    ...(html ? [] : ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64(new TextEncoder().encode(text)))]),
  ].concat(html ? [
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(new TextEncoder().encode(text))),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(new TextEncoder().encode(html))),
    `--${boundary}--`,
    '',
  ] : ['']).join('\r\n');
}

function mimeWithFiles({ from, fromName, to, subject, text, html, attachments }) {
  const boundary = 'ff_' + Math.random().toString(36).slice(2), alt = boundary + '_alt', rel = boundary + '_rel';
  const fromHdr = fromName ? `${encHeader(fromName)} <${from}>` : from;
  const part = (type, body) => [`Content-Type: ${type}; charset="UTF-8"`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(new TextEncoder().encode(body)))];
  // pictures shown inside the HTML (cid: links) go in a multipart/related next to it; the rest are ordinary attachments
  const inline = html ? attachments.filter(f => f.cid) : [], files = attachments.filter(f => !inline.includes(f));
  const filePart = (f, isInline) => [
    `Content-Type: ${f.mimeType || 'application/octet-stream'}; name="${fileHdr(f.filename)}"`,
    `Content-Disposition: ${isInline ? 'inline' : 'attachment'}; filename="${fileHdr(f.filename)}"`,
    ...(isInline ? [`Content-ID: <${f.cid}>`] : []),
    'Content-Transfer-Encoding: base64', '',
    wrap76(b64(f.bytes)),
  ];
  const altParts = [`Content-Type: multipart/alternative; boundary="${alt}"`, '', `--${alt}`, ...part('text/plain', text), `--${alt}`, ...part('text/html', html), `--${alt}--`, ''];
  const body = !html ? part('text/plain', text)
    : inline.length ? [`Content-Type: multipart/related; boundary="${rel}"`, '', `--${rel}`, ...altParts,
      ...inline.flatMap(f => [`--${rel}`, ...filePart(f, true)]), `--${rel}--`, '']
    : altParts;
  if (!files.length) return [`From: ${fromHdr}`, `To: ${to}`, `Subject: ${encHeader(subject)}`, 'MIME-Version: 1.0', ...body].join('\r\n');
  return [
    `From: ${fromHdr}`, `To: ${to}`, `Subject: ${encHeader(subject)}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`,
    ...body,
    ...files.flatMap(f => [`--${boundary}`, ...filePart(f, false)]),
    `--${boundary}--`, '',
  ].join('\r\n');
}

// ── The logo at the bottom of every email the app sends, under the signature (Setup › Logo) ──
const escHtml = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Plain text as simple HTML: line breaks kept, web links clickable. */
export const textToHtml = text => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${
  escHtml(text).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}">${u}</a>`)}</div>`;
/** The logo shown in emails: the franchisee's (Setup › Logo), else the standard Fun Fest logo; '' when switched off. */
export function emailLogoUrl() {
  if (org.details?.emailLogo === false) return '';
  return org.details?.logoUrl || new URL('../shared/brand/fun-fest-children.jpg', import.meta.url).href;
}
/** The email's HTML with the logo at the bottom, under the signature. */
export const withLogo = (html, url = emailLogoUrl(), alt = 'logo') => (url
  ? `${html}<div><img src="${escHtml(url)}" alt="${escHtml(alt)}" width="150" style="display:block;width:150px;max-width:150px;height:auto;border:0;margin:18px 0 0"></div>`
  : html);

export async function sendGmail({ token, logo = true, ...msg }) {
  if (logo) { const url = emailLogoUrl(); if (url) msg.html = withLogo(msg.html || textToHtml(msg.text), url, msg.fromName || 'logo'); }
  const raw = b64url(b64(new TextEncoder().encode(buildMime(msg))));
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = body?.error?.message || `Gmail error ${r.status}`;
    if (/has not been used|is disabled/i.test(m)) throw new Error('The Gmail API isn’t switched on in Google Cloud for this app yet.');
    throw new Error(m);
  }
  return body; // { id, threadId }
}

export const isEmail = s => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(s || '').trim());
