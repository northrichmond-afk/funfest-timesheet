// SEND details belong to the child: a child is the parent's booking email plus the child's name. These find a child's
// SEND request from any of their orders, and the requests that are the same child(ren) as another one.
// Pure functions, tested in tests/sendmatch.test.js. (The database does the same in migration 057.)

/** 'Sam Smith, Ann Smith' → ['sam smith', 'ann smith'] */
export const childNames = text => [...new Set(String(text || '').split(',').map(s => s.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean))];

const mail = e => String(e || '').trim().toLowerCase();

/** The child's best SEND request among rows (details first, then the newest), or undefined. */
export function forChild(rows, email, name) {
  const e = mail(email), n = String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!e || !n) return undefined;
  return [...rows].filter(r => mail(r.parent_email) === e && childNames(r.children).includes(n) && r.status !== 'not needed')
    .sort((a, b) => (!!b.details - !!a.details) || String(b.found_at || '').localeCompare(String(a.found_at || '')))[0];
}

/** Requests for the same child(ren) as r: same parent email and at least one child in common (r itself included). */
export function sameChildren(rows, r) {
  const e = mail(r?.parent_email), kids = childNames(r?.children);
  if (!e || !kids.length) return r ? [r] : [];
  return [...rows].filter(x => x === r || (mail(x.parent_email) === e && childNames(x.children).some(k => kids.includes(k))));
}
