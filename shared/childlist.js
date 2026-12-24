// Dashboard › Child details: every child booked at a club, with their date of birth, medical notes and SEND needs.
// Pure helpers (tested): the list is built from the club's booking lines (live orders), the children's kept details
// (child_details, migrations 073 + 074) and their SEND records (send_children, migration 067).

const DEAD = ['cancelled', 'refunded', 'failed', 'trash', 'pending'];
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const tidy = s => String(s || '').trim().replace(/\s+/g, ' ');
const firstLine = s => String(s || '').trim().split(/\n+/)[0];

/** The register key for a booking line: the website's child id, else the name (as in childrenOnDay). */
export const lineKey = l => (l.child_id ? String(l.child_id) : (l.child || 'Unnamed child').toLowerCase().replace(/\s+/g, ' '));

/**
 * One row per child: { key, name, ageGroup, firstDay, lastDay, days, parent: { name, email }, details, send,
 * medical (first line or ''), sendNote (first line or ''), isMedical, isSend }.
 * lines: booking_lines rows (site, order_id, day, child, child_id, timetable, refunded); orders: recon_orders rows
 * (order_id, status, parent, email); details: child_details rows; sendKids: send_children rows for the club.
 */
export function buildChildList({ lines = [], orders = [], details = [], sendKids = [] } = {}) {
  const ord = new Map(orders.map(o => [String(o.order_id), o]));
  const kids = new Map();
  for (const l of lines) {
    if (l.refunded) continue;
    const o = ord.get(String(l.order_id));
    if (!o || DEAD.includes(o.status)) continue;
    const key = lineKey(l);
    const k = kids.get(key) || { key, name: tidy(l.child) || 'Unnamed child', ageGroup: '', firstDay: l.day, lastDay: l.day, dayset: new Set(), parent: { name: '', email: '' } };
    if (l.day && (!k.lastDay || l.day >= k.lastDay)) {
      k.lastDay = l.day;
      if (l.child) k.name = tidy(l.child);
      if (l.timetable) k.ageGroup = l.timetable;
      k.parent = { name: o.parent || k.parent.name, email: o.email || k.parent.email };
    }
    if (l.day && (!k.firstDay || l.day < k.firstDay)) k.firstDay = l.day;
    if (!k.ageGroup && l.timetable) k.ageGroup = l.timetable;
    if (l.day) k.dayset.add(l.day);
    kids.set(key, k);
  }
  // children with kept details but no live booking line loaded (e.g. an older booking)
  for (const d of details) {
    if (!kids.has(d.child_key)) kids.set(d.child_key, { key: d.child_key, name: d.child_name || d.child_key, ageGroup: '', firstDay: '', lastDay: '', dayset: new Set(), parent: { name: '', email: '' } });
  }
  const byKey = new Map(details.map(d => [d.child_key, d]));
  const usedSend = new Set();
  const rows = [...kids.values()].map(k => {
    const cd = byKey.get(k.key) || null;
    const sr = sendKids.find(s => !usedSend.has(s) && norm(s.child_name) === norm(k.name) && (!k.parent.email || norm(s.parent_email) === norm(k.parent.email))) || null;
    if (sr) usedSend.add(sr);
    return finish({ ...k, details: cd, send: sr });
  });
  // SEND children not matched to a booking (still worth listing)
  for (const s of sendKids) {
    if (usedSend.has(s)) continue;
    rows.push(finish({ key: `send:${s.id}`, name: s.child_name, ageGroup: '', firstDay: '', lastDay: '', dayset: new Set(), parent: { name: s.parent_name || '', email: s.parent_email || '' }, details: null, send: s }));
  }
  return rows;
}

function finish(k) {
  const cd = k.details || {};
  const sendNote = firstLine(cd.send_notes) || firstLine(k.send?.details);
  const out = { ...k, days: k.dayset.size, medical: firstLine(cd.medical_notes), sendNote };
  delete out.dayset;
  out.isMedical = !!out.medical;
  out.isSend = !!(k.send && k.send.status !== 'not needed') || !!firstLine(cd.send_notes);
  return out;
}

/** Filter ('all' | 'send' | 'medical') and search (every word in the name, parent, email, age group or notes); SEND
 *  and medical children first, then by surname. */
export function filterChildren(rows = [], { filter = 'all', q = '' } = {}) {
  const words = norm(q).split(' ').filter(Boolean);
  const surname = n => { const w = String(n || '').trim().split(/\s+/); return `${w[w.length - 1]} ${w.slice(0, -1).join(' ')}`.toLowerCase(); };
  return rows
    .filter(r => filter === 'send' ? r.isSend : filter === 'medical' ? r.isMedical : true)
    .filter(r => {
      const hay = norm([r.name, r.parent?.name, r.parent?.email, r.ageGroup, r.details?.medical_notes, r.details?.send_notes, r.send?.details].join(' '));
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => (b.isSend - a.isSend) || (b.isMedical - a.isMedical) || surname(a.name).localeCompare(surname(b.name)));
}

/** The row's highlight, as on the Register: SEND orange wins over medical light pink. */
export const rowClass = r => (r.isSend ? 'needs' : r.isMedical ? 'medical' : '');
