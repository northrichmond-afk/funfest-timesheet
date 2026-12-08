// Useful contacts (Admin › Info): reading a pasted list, and email helpers. Pure functions, tested in tests/info.test.js.

const EMAIL_RE = /[^\s@,;/<>()]+@[^\s@,;/<>()]+\.[^\s@,;/<>()]+/g;

/** Every email address in a piece of text ("a@x.com / b@y.com" → two), lower-cased, no repeats. */
export function emailsIn(s) {
  return [...new Set((String(s || '').match(EMAIL_RE) || []).map(e => e.replace(/[.]+$/, '').toLowerCase()))];
}

const looksLikePhone = s => (String(s).replace(/\D/g, '').length >= 7) && !/[a-z]{3,}/i.test(s);

/**
 * A list pasted from a spreadsheet: one contact per line, columns separated by tabs:
 *   name · short note (e.g. "no answer") · phone · who to ask for / notes · email(s)
 * Columns can be empty. Emails and phone numbers are picked out wherever they are.
 * Returns [{ name, status, phone, contact, email }] (lines without a name are skipped).
 */
export function parseContacts(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split('\t').map(c => c.trim());
    const name = cells[0];
    if (!name || emailsIn(name).length) continue;
    const emails = [], status = [], contact = [];
    let phone = '';
    cells.slice(1).forEach((c, i) => {
      if (!c) return;
      const em = emailsIn(c);
      if (em.length) { emails.push(...em); const rest = c.replace(EMAIL_RE, '').replace(/[\s/,;]+/g, ' ').trim(); if (rest) contact.push(rest); return; }
      if (!phone && looksLikePhone(c)) { phone = c; return; }
      (i === 0 ? status : contact).push(c);          // column 2 is a short note; anything else is about who to contact
    });
    out.push({ name, status: status.join('; ') || null, phone: phone || null, contact: contact.join('; ') || null,
      email: [...new Set(emails)].join(' / ') || null });
  }
  return out;
}

/** Gmail's own compose window, pre-filled (Gmail keeps it as a draft until it is sent). */
export function gmailComposeUrl({ from, to, subject, body }) {
  const q = new URLSearchParams({ view: 'cm', fs: '1', to: to || '', su: subject || '', body: body || '' });
  if (from) q.set('authuser', from);
  return `https://mail.google.com/mail/?${q}`;
}
