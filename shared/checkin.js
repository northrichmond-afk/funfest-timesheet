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
/** The other children on the same booking (sharing an order number) who are still at the club, for a group checkout:
 *  arrived, not checked out (out for now counts as still to check out) (pure, tested). here(k) says if k is still at the club. */
export function bookingSiblings(kids, k, here) {
  const mine = new Set((k?.orders || []).map(String));
  return (kids || []).filter(o => o.key !== k.key && (o.orders || []).some(n => mine.has(String(n))) && here(o));
}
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
 *  Out: signed out for now (e.g. a doctor's appointment), coming back, in the order they went;
 *  Here: arrived and still at the club, by surname;  Gone: checked out, in the order they left;  Absent.
 * Empty sections are left out. sortName: compare two children by name (surname order).
 */
export function attendanceGroups(kids = [], att = {}, sortName = (a, b) => String(a.name).localeCompare(String(b.name))) {
  const r = k => att[k.key] || {};
  const absent = k => !!(r(k).absent_at && !r(k).arrived_at);
  const toCome = k => !r(k).arrived_at && !absent(k);
  const out = k => !!(r(k).arrived_at && !r(k).departed_at && r(k).out_at);
  const here = kids.filter(k => r(k).arrived_at && !out(k));
  return [
    ['AM', kids.filter(k => toCome(k) && k.session !== 'PM').sort(sortName)],
    ['PM', kids.filter(k => toCome(k) && k.session === 'PM').sort(sortName)],
    ['Out', kids.filter(out).sort((a, b) => String(r(a).out_at).localeCompare(String(r(b).out_at)) || sortName(a, b))],
    ['Here', here.filter(k => !r(k).departed_at).sort(sortName)],
    ['Gone', here.filter(k => r(k).departed_at).sort((a, b) => String(r(a).departed_at).localeCompare(String(r(b).departed_at)) || sortName(a, b))],
    ['Absent', kids.filter(absent).sort(sortName)],
  ].filter(([, l]) => l.length);
}

// ── Signed out for a while (e.g. a doctor's appointment) and back again (migration 071) ──
export const OUT_REASONS = ['Doctor / dentist / hospital appointment', 'Parent took them out for a while', 'School or club activity', 'Other'];
const hhmm = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
/** The fields that sign a child out for now. */
export const outPatch = ({ who, reason, sig, at = new Date().toISOString() }) =>
  ({ out_at: at, out_by: who || null, out_reason: reason || null, out_signature: sig || null });
/** The fields that bring a signed-out child back: the trip moves into `outs` and the out fields are cleared (pure, tested). */
export function backPatch(r = {}, { who, sig, at = new Date().toISOString() } = {}) {
  const trip = { out_at: r.out_at, back_at: at, reason: r.out_reason || null, out_by: r.out_by || null, back_by: who || null,
    out_signature: r.out_signature || null, back_signature: sig || null };
  return { outs: [...(Array.isArray(r.outs) ? r.outs : []), trip], out_at: null, out_by: null, out_reason: null, out_signature: null };
}
/** "Out 10:15–11:40 (Doctor…)" for each finished trip, plus "Out since 14:05" while out (London times). */
export function outsText(r = {}) {
  const t = (Array.isArray(r.outs) ? r.outs : []).map(o => `Out ${hhmm(o.out_at)}–${hhmm(o.back_at)}${o.reason ? ` (${o.reason})` : ''}`);
  if (r.out_at) t.push(`Out since ${hhmm(r.out_at)}${r.out_reason ? ` (${r.out_reason})` : ''}`);
  return t;
}

/** Register comments (migration 076): the default text, and adding one ({at, by, text}, newest last). */
export const COMMENT_DEFAULT = 'Parent was called';
export function addComment(list, text, by, at = new Date().toISOString()) {
  const t = String(text || '').trim();
  const now = Array.isArray(list) ? list : [];
  return t ? [...now, { at, by: by || null, text: t }] : now;
}

/** At checkout: the day's comments for the children going home ([{name, comments:[{at, by, text}]}]), shown to staff
 *  so they can pass them on to the parent. Empty string when there are none. */
export function commentsBlock(items = []) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = t => { try { return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }); } catch { return ''; } };
  const rows = items.flatMap(k => (Array.isArray(k.comments) ? k.comments : []).filter(c => c?.text).map(c => ({ name: k.name, ...c })));
  if (!rows.length) return '';
  const many = new Set(rows.map(r => r.name)).size > 1;
  return `<div class="msg info cmt-block"><b>💬 Comments today: please tell the parent</b>
    <ul style="margin:.3rem 0 0;padding-left:1.1rem">${rows.map(r => `<li>${many ? `<b>${esc(r.name)}:</b> ` : ''}${esc(r.text)}<span class="muted small">${r.at ? ` · ${esc(hm(r.at))}` : ''}${r.by ? ` · ${esc(r.by)}` : ''}</span></li>`).join('')}</ul></div>`;
}
