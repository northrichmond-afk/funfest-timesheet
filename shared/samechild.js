// The same child added twice on the booking site (a parent typed them in again, so they have two ids there) is one
// child: same name and the same parent's email. Pure helpers, tested. Used by Child details and Children by Year Group.
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** The register key for a booking line: the website's child id, else the name (as in childrenOnDay). */
export const lineKey = l => (l.child_id ? String(l.child_id) : (l.child || 'Unnamed child').toLowerCase().replace(/\s+/g, ' '));

/** lines: booking lines ({ child, child_id }); emailOf(line) → the parent's email. Returns key → one key per child. */
export function sameChild(lines, emailOf) {
  const up = new Map();
  const find = k => { let r = k; while (up.has(r)) r = up.get(r); return r; };
  for (const l of lines) {
    const email = norm(emailOf(l));
    if (!l.child || !email) continue;
    const a = find(`k:${lineKey(l)}`), b = find(`n:${norm(l.child)}|${email}`);
    if (a !== b) up.set(b, a);
  }
  return key => find(`k:${key}`);
}

const when = d => String(d.notes_updated_at || d.updated_at || '');
/** One record out of a child's child_details rows: the newest date of birth, and every different note kept. */
export function joinDetails(rows = []) {
  const list = rows.filter(Boolean).sort((a, b) => when(b).localeCompare(when(a)));
  if (list.length < 2) return list[0] || null;
  const notes = f => {
    const out = [];
    for (const t of list.map(r => String(r[f] || '').trim()).filter(Boolean)) {
      if (out.some(o => norm(o).includes(norm(t)))) continue;
      const i = out.findIndex(o => norm(t).includes(norm(o)));
      if (i >= 0) out[i] = t; else out.push(t);
    }
    return out.join('\n') || null;
  };
  const first = f => list.find(r => r[f])?.[f] || null;
  return { ...list[0], date_of_birth: first('date_of_birth'), medical_notes: notes('medical_notes'), send_notes: notes('send_notes'),
    medical_source: first('medical_source'), send_source: first('send_source') };
}
