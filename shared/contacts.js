// External School Emails (Admin › Setup › Email): reading a pasted list, and email helpers. Pure functions, tested in tests/info.test.js.

const EMAIL_RE = /[^\s@,;/<>()]+@[^\s@,;/<>()]+\.[^\s@,;/<>()]+/g;

/** Every email address in a piece of text ("a@x.com / b@y.com" → two), lower-cased, no repeats. */
export function emailsIn(s) {
  return [...new Set((String(s || '').match(EMAIL_RE) || []).map(e => e.replace(/[.]+$/, '').toLowerCase()))];
}

/** Text in the contact column that is really a note ("they run their own camp", "no answer"). */
export const looksLikeNote = s => String(s || '').trim().split(/\s+/).length > 3 || /^\s*no answer/i.test(s);

const looksLikePhone = s => (String(s).replace(/\D/g, '').length >= 7) && !/[a-z]{3,}/i.test(s);

/**
 * A list pasted from a spreadsheet: one contact per line, columns separated by tabs:
 *   name · notes (e.g. "no answer") · phone · contact (the person to write to) · email(s)
 * Columns can be empty. Emails and phone numbers are picked out wherever they are; a "contact" that is
 * really a note (more than three words, or "no answer") goes to notes.
 * Returns [{ name, notes, phone, contact, email }] (lines without a name are skipped).
 */
export function parseContacts(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split('\t').map(c => c.trim());
    const name = cells[0];
    if (!name || emailsIn(name).length) continue;
    const emails = [], notes = [], contact = [];
    let phone = '';
    cells.slice(1).forEach((c, i) => {
      if (!c) return;
      const em = emailsIn(c);
      if (em.length) { emails.push(...em); const rest = c.replace(EMAIL_RE, '').replace(/[\s/,;]+/g, ' ').trim(); if (rest) contact.push(rest); return; }
      if (!phone && looksLikePhone(c)) { phone = c; return; }
      (i === 0 || looksLikeNote(c) ? notes : contact).push(c);   // column 2 is notes; otherwise who to contact
    });
    out.push({ name, notes: notes.join('; ') || null, phone: phone || null, contact: contact.join(' / ') || null,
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

const LOWER = new Set(['or', 'and', 'of', 'the']);
/** "emma or team" → "Emma or Team", "RICHIDA & Emma" → "Richida & Emma", "Laura/Vicky" → "Laura and Vicky". */
export function contactName(s) {
  const t = String(s || '').trim().replace(/\s*\/\s*/g, ' and ').replace(/\s+/g, ' ');
  if (!t || looksLikeNote(t) && t.split(' ').length > 6) return '';
  return t.split(' ').map((w, i) => {
    if (i && LOWER.has(w.toLowerCase())) return w.toLowerCase();
    return w === w.toLowerCase() || w === w.toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w;
  }).join(' ');
}

/** The opening line for a school's email: "Dear Rose," or "Hello," when there is no contact name. */
export const greeting = contact => { const n = contactName(contact); return n ? `Dear ${n},` : 'Hello,'; };

/** The message for one recipient: {greeting} and {school} replaced. */
export const fillMessage = (text, row) => String(text || '').replace(/\{greeting\}/g, greeting(row?.contact)).replace(/\{school\}/g, row?.name || '');
