// Check-in codes for children (pure helpers; the scanner and emails are in admin/checkin.js).
export const PREFIX = 'FFH:';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I: easy to read out if ever needed

/** A new random 12-character code. */
export function newCode(rand = n => crypto.getRandomValues(new Uint8Array(n))) {
  return [...rand(12)].map(b => ALPHABET[b % ALPHABET.length]).join('');
}
/** What goes in the QR. */
export const qrPayload = code => PREFIX + code;
/** The code from a scanned QR, or null if it isn't one of ours (pure, tested). */
export function parseScan(text) {
  const m = String(text || '').trim().match(/^FFH:([A-Z2-9]{12})$/i);
  return m ? m[1].toUpperCase() : null;
}


/** The family a booked child belongs to: the parent's booking email (lower case), else "order:<number>". */
export const familyKey = k => {
  const e = String(k?.parent?.email || '').trim().toLowerCase();
  return e || `order:${(k?.orders || [])[0] ?? ''}`;
};
/** The children (of those booked) that a code covers; old per-child codes have family_key "child:<key>" (pure, tested). */
export function familyChildren(kids, rec) {
  const fk = String(rec?.family_key || '');
  return fk.startsWith('child:') ? kids.filter(k => k.key === fk.slice(6)) : kids.filter(k => familyKey(k) === fk);
}
/** Group booked children into families: [{ key, email, parentName, kids }] (pure, tested). */
export function families(kids) {
  const m = new Map();
  for (const k of kids) {
    const key = familyKey(k);
    const f = m.get(key) || { key, email: String(k.parent?.email || '').trim(), parentName: k.parent?.name || '', kids: [] };
    f.kids.push(k); m.set(key, f);
  }
  return [...m.values()];
}
/** Next step for a child from their register row: 'arrive', 'depart', or null (gone home). */
export const nextStep = r => (r?.departed_at ? null : r?.arrived_at ? 'depart' : 'arrive');

/** Where the QR picture goes in the "Important information" email; replaced before sending. */
export const QR_MARK = '%%QRCODE%%';

/** The club's values for the "Important information" email (Setup › Business and clubs › Edit club › Parent information). */
export function parentInfoVars(c = {}) {
  const d = c.details || {};
  return { qr_code: QR_MARK, club: c.name || '', venue: d.venue || c.premises || '', whatsapp: d.whatsapp || '',
    hours_phone: d.hoursPhone || d.phone || '', club_email: d.email || '' };
}

/** Attending children › Not arrived, by when they're due: all-day and morning children in the morning (AM),
 *  afternoon-only children in the afternoon (PM). A child marked arrived or absent doesn't count. */
export function notArrivedBySession(kids = [], att = {}) {
  const waiting = kids.filter(k => !att[k.key]?.arrived_at && !att[k.key]?.absent_at);
  const pm = waiting.filter(k => k.session === 'PM').length;
  return { am: waiting.length - pm, pm, total: waiting.length };
}

/**
 * Attending children sections, in order:
 *  AM: still to come, all-day and morning children;  PM: still to come, afternoon-only children;
 *  Here: arrived (still at the club first, by surname; checked out below them, in the order they left);  Absent.
 * Empty sections are left out. sortName: compare two children by name (surname order).
 */
export function attendanceGroups(kids = [], att = {}, sortName = (a, b) => String(a.name).localeCompare(String(b.name))) {
  const r = k => att[k.key] || {};
  const absent = k => !!(r(k).absent_at && !r(k).arrived_at);
  const toCome = k => !r(k).arrived_at && !absent(k);
  const here = kids.filter(k => r(k).arrived_at);
  return [
    ['AM', kids.filter(k => toCome(k) && k.session !== 'PM').sort(sortName)],
    ['PM', kids.filter(k => toCome(k) && k.session === 'PM').sort(sortName)],
    ['Here', [...here.filter(k => !r(k).departed_at).sort(sortName),
      ...here.filter(k => r(k).departed_at).sort((a, b) => String(r(a).departed_at).localeCompare(String(r(b).departed_at)) || sortName(a, b))]],
    ['Absent', kids.filter(absent).sort(sortName)],
  ].filter(([, l]) => l.length);
}
