// SEND children (Dashboard › Child details; table send_children, migration 067): pure helpers, tested.

/** 'Sam Smith, Ann Smith' → ['Sam Smith', 'Ann Smith'] (each name once). */
export function childNames(children) {
  const seen = new Set(), out = [];
  for (const n of String(children || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const k = n.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(n); }
  }
  return out;
}

/** The children to show: by club (their latest SEND order), matching the search (every word in child, parent, email,
 *  details or order), those still needing details first, then by name. */
export function sendChildRows(rows = [], { club = '', q = '' } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const rank = { asked: 0, received: 1, 'not needed': 2 };
  return rows
    .filter(r => !club || r.last_site === club)
    .filter(r => {
      const hay = [r.child_name, r.parent_name, r.parent_email, r.details, r.last_order].join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(a.child_name).localeCompare(String(b.child_name)));
}

/** The days booked on an order, for the request email: "Mon 21 Dec 2026 (AM + PM)", one per line. */
export function sendDatesText(lines = []) {
  const byDay = new Map();
  for (const l of lines) {
    if (l.refunded || !l.day) continue;
    const s = byDay.get(l.day) || new Set();
    if (l.slot) s.add(String(l.slot).toUpperCase());
    byDay.set(l.day, s);
  }
  return [...byDay.keys()].sort().map(d => {
    const label = new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const s = byDay.get(d);
    return `${label.replace(',', '')}${s.size ? ` (${['AM', 'PM'].filter(x => s.has(x)).concat([...s].filter(x => x !== 'AM' && x !== 'PM')).join(' + ')})` : ''}`;
  }).join('\n');
}
