// A child's contacts and collection password from head office's registers (table child_contacts, migration 087):
// which days the bookmark has to read, what is kept, and finding a child's record. Pure, tested.
import { cleanNote } from './dobsync.js';

/** Children booked from this day on get their contacts loaded. */
export const CONTACTS_FROM = '2026-01-01';
const MAX_TRIES = 2;   // a child head office doesn't show on their day is looked for twice, then left

const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const one = s => String(s || '').trim().replace(/\s+/g, ' ');
const digits = s => String(s || '').replace(/\D/g, '').replace(/^0+/, '').replace(/^44/, '');
export const contactKey = l => l.child_id || norm(l.child);

/** Booking lines still to read: live orders' lines, with the booker's email. */
export function liveLines(lines, orders) {
  const live = new Map((orders || []).filter(o => !['cancelled', 'refunded', 'failed', 'trash', 'pending'].includes(o.status)).map(o => [o.order_id, norm(o.email)]));
  return (lines || []).filter(l => !l.refunded && l.day && norm(l.child) && live.has(l.order_id)).map(l => ({ ...l, email: live.get(l.order_id) }));
}

/** The fewest days (near enough) that show every child who has no contacts yet, the busiest first. `shown` is the
 *  day already open on head office's page: it is always read, so its children don't need another day. */
export function contactDays(lines, have = [], shown = null) {
  const done = new Set(have.filter(r => r.read_at || (r.tries || 0) >= MAX_TRIES).map(r => r.child_key));
  const byDay = new Map();
  for (const l of lines || []) {
    const k = contactKey(l);
    if (done.has(k)) continue;
    if (!byDay.has(l.day)) byDay.set(l.day, new Set());
    byDay.get(l.day).add(k);
  }
  const drop = keys => { for (const s of byDay.values()) for (const k of keys) s.delete(k); };
  if (byDay.has(shown)) { drop([...byDay.get(shown)]); }
  const out = [];
  for (;;) {
    let best = null;
    for (const [day, s] of byDay) if (s.size && (!best || s.size > byDay.get(best).size || (s.size === byDay.get(best).size && day > best))) best = day;
    if (!best) return out;
    out.push(best);
    drop([...byDay.get(best)]);
  }
}

/** Head office's contacts tidied: no empty ones, and an emergency contact who is the parent again isn't repeated. */
export function cleanContacts(list) {
  const out = [];
  for (const c of list || []) {
    const r = { kind: c.kind === 'parent' ? 'parent' : 'emergency', name: one(c.name), phone: one(c.phone), relationship: one(c.relationship) };
    if (one(c.legal)) r.legal = one(c.legal);
    if (!r.name && !r.phone) continue;
    if (out.some(x => norm(x.name) === norm(r.name) && digits(x.phone) === digits(r.phone))) continue;
    out.push(r);
  }
  return out;
}

/**
 * The rows to save for one day's register. list: the bookmark's children ({ name, contacts, word } once read);
 * dayLines: that day's live booking lines with email; have: rows already kept. Two different families' children with the
 * same name are left out (`unsure`), never guessed. Children booked that day but not on the register get one more try.
 */
export function contactRows(list, dayLines, club, have = [], at = new Date().toISOString(), by = null) {
  const kept = new Map(have.map(r => [r.child_key, r])), named = new Map();
  for (const l of dayLines || []) {
    const n = norm(l.child);
    if (!named.has(n)) named.set(n, new Map());
    named.get(n).set(contactKey(l), l);
  }
  const rows = new Map(), seen = new Set();
  let unsure = 0;
  for (const c of list || []) {
    const n = norm(c.name), kids = named.get(n);
    if (!kids) continue;
    seen.add(n);
    if (!Array.isArray(c.contacts)) continue;
    if (new Set([...kids.values()].map(l => l.email)).size > 1) { unsure++; continue; }
    const contacts = cleanContacts(c.contacts), word = cleanNote(c.word) || null;
    if (!contacts.length && !word) continue;
    for (const [key, l] of kids) rows.set(key, { club, child_key: key, child_name: one(l.child), parent_email: l.email || null, contacts, security_word: word, read_at: at, tries: 0, updated_by: by });
  }
  if (seen.size) for (const [n, kids] of named) if (!seen.has(n)) for (const [key, l] of kids) {   // an empty page isn't a child missing
    const was = kept.get(key);
    if (!was?.read_at) rows.set(key, { club, child_key: key, child_name: one(l.child), parent_email: l.email || null, contacts: [], security_word: null, read_at: null, tries: (was?.tries || 0) + 1, updated_by: by });
  }
  return { rows: [...rows.values()], saved: [...rows.values()].filter(r => r.read_at).length, unsure };
}

/** The child's record: by their key, else (added again on the booking site) the same name and the same parent's email. */
export function findContacts(rows, key, name, email) {
  const ok = (rows || []).filter(r => r.read_at);
  return ok.find(r => r.child_key === key)
    || (norm(email) ? ok.filter(r => norm(r.child_name) === norm(name) && norm(r.parent_email) === norm(email)).sort((a, b) => (a.read_at < b.read_at ? 1 : -1))[0] : null) || null;
}
