// The signed-in person's franchisee (table orgs): its name and brand are used in emails, invites,
// sign-offs and file names. Filled once at sign-in by loadOrg(); before that (or for a database
// without orgs) the Fun Fest defaults apply.
export const org = { id: null, name: '', brand: 'Fun Fest', details: {} };

export async function loadOrg(sb) {
  try {
    const { data } = await sb.from('orgs').select('id,name,brand,details').maybeSingle();
    if (data) Object.assign(org, { ...data, brand: data.brand || 'Fun Fest', details: data.details || {} });
  } catch { /* no orgs table yet */ }
  return org;
}

/** The club pages open on (Admin › Setup › Business › Default club), else the first club. */
export function defaultClub(keys = []) {
  const d = org.details?.defaultClub;
  return keys.includes(d) ? d : keys[0] || '';
}
/** The franchisee's own links on the Info page (Admin › Setup › Info links): [{ title, url }]. */
export const orgLinks = () => (Array.isArray(org.details?.links) ? org.details.links : []).filter(l => l && l.url);

/** Rota sessions (Setup › Staff rules): a shift counts as AM if it starts before amBefore, PM if it ends after pmAfter. */
export function sessionTimes() {
  const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
  return { amBefore: t(org.details?.sessions?.amBefore) || '12:00', pmAfter: t(org.details?.sessions?.pmAfter) || '13:30' };
}
/** The radius new clock-in venues start with (Setup › Staff rules). */
export const defaultRadius = () => Math.min(2000, Math.max(20, Math.round(+org.details?.defaultRadius) || 150));

/** Name used in emails and sign-offs, e.g. "Fun Fest". */
export const brand = () => org.brand || 'Fun Fest';
/** For file names, e.g. "funfest". */
export const fileBrand = () => brand().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'club';
/** Default Gmail address emails are sent from: the business's, else a club's, else the old North Richmond setting. */
export function defaultSender(clubs = {}) {
  if (org.details?.sendFrom) return org.details.sendFrom;
  for (const c of Object.values(clubs)) if (c?.sendFrom) return c.sendFrom;
  try { return JSON.parse(localStorage.getItem('ff.invoice.club.northrichmond'))?.sendFrom || ''; } catch { return ''; }
}
