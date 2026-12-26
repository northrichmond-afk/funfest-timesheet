// Payment reminder: the values for the "Payment reminder" email to a parent whose order isn't paid (or only part paid),
// and the line kept in the order's notes. Pure functions, tested in tests/chase.test.js.
import { ordinalDate } from './latefee.js';

const gbp = n => `£${(+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(',', '');

/** What's still owed on a reconciled order (shared/recon.js row), in £. */
export const outstanding = r => Math.max(0, Math.round((r.due - (r.received || 0) - (r.credit || 0) - (r.transit || 0)) * 100) / 100);
/** Can the parent be sent a reminder? Orders waiting for payment, missing or part paid that still owe something. */
export const canChase = r => ['pending', 'missing', 'part'].includes(r.status) && outstanding(r) > 0;

/** 'Ava Test: Mon 21 Dec 2026 (all day), Tue 22 Dec 2026 (morning); Ben Test: …' from the order's booking lines. */
export function bookingText(lines) {
  const kids = new Map();
  for (const l of lines || []) {
    if (l.refunded || !l.day) continue;
    const id = l.child_id || String(l.child || '').trim().toLowerCase();
    if (!kids.has(id)) kids.set(id, { name: String(l.child || '').trim(), days: new Map() });
    const days = kids.get(id).days;
    if (!days.has(l.day)) days.set(l.day, new Set());
    days.get(l.day).add(String(l.slot || '').toUpperCase());
  }
  const session = s => (s.has('AM') && s.has('PM') ? ' (all day)' : s.has('AM') ? ' (morning)' : s.has('PM') ? ' (afternoon)' : '');
  return [...kids.values()].map(k => `${k.name ? `${k.name}: ` : ''}${[...k.days].sort(([a], [b]) => a.localeCompare(b)).map(([d, s]) => shortDay(d) + session(s)).join(', ')}`).join('; ');
}

/** The values for the email. row: the reconciled order; lines: its booking lines; club: the clubs table record (bank details, name). */
export function chaseVars(row, lines, club = {}) {
  const o = row.order, d = club?.details || {}, paid = Math.round(((row.received || 0) + (row.credit || 0) + (row.transit || 0)) * 100) / 100;
  const bank = d.sortCode && d.accountNo && d.company;
  return {
    first_name: String(o.parent || '').trim().split(/\s+/)[0] || 'Parent', order: `#${o.number}`, order_date: o.created_at ? ordinalDate(String(o.created_at).slice(0, 10)) : '',
    children: o.children || '', bookings: bookingText(lines) || o.children || '', total: gbp(row.due), paid: paid ? gbp(paid) : '', amount: gbp(outstanding(row)),
    payment_method: String(o.payment_title || '').trim(),
    bank_details: bank ? `If you would like to pay by bank transfer, our details are:\n\n  - Account name: ${d.company}\n  - Sort code: ${d.sortCode}\n  - Account number: ${d.accountNo}\n  - Reference: ${o.number}` : '',
  };
}

const LINE = /^Payment reminder emailed (.+?) \(/gm;
/** The order's note with this reminder added on its own line. */
export const chaseNote = (note, day, amount) => [String(note || '').trim(), `Payment reminder emailed ${shortDay(day).replace(/^\w+ /, '')} (${amount})`].filter(Boolean).join('\n');
/** Reminders already sent, from the order's note: { count, last: '26 Dec 2026' }. */
export function chased(note) {
  const all = [...String(note || '').matchAll(LINE)];
  return { count: all.length, last: all.at(-1)?.[1] || '' };
}
