// The signed-in person's franchisee (table orgs): its name and brand are used in emails, invites,
// sign-offs and file names. Filled once at sign-in by loadOrg(); before that (or for a database
// without orgs) the Fun Fest defaults apply.
export const org = { id: null, name: '', brand: 'Fun Fest', details: {} };

// The signed-in person's own franchisee. Pick it by id: the platform owner can also see the other franchisees' rows.
export async function loadOrg(sb) {
  try {
    const { data: id } = await sb.rpc('current_org_id');
    let q = sb.from('orgs').select('id,name,brand,details');
    if (id) q = q.eq('id', id);
    const { data } = await q.maybeSingle();
    if (data) Object.assign(org, { ...data, brand: data.brand || 'Fun Fest', details: data.details || {} });
  } catch { /* no orgs table yet */ }
  return org;
}

// The club chosen in the admin header (Admin · <club>). Every admin page shows that club only, and emails are
// signed with its details. Kept for this browser tab; a new tab starts on the first club in Setup's list.
const CLUB_KEY = 'ff-club';
let chosenClub = (() => { try { return sessionStorage.getItem(CLUB_KEY) || ''; } catch { return ''; } })();
export function setSelectedClub(slug) {
  chosenClub = slug || '';
  try { sessionStorage.setItem(CLUB_KEY, chosenClub); } catch { /* storage off: kept until the page reloads */ }
}
/** The selected club out of keys (club codes in Setup's order), else the first one. */
export function defaultClub(keys = []) {
  return keys.includes(chosenClub) ? chosenClub : keys[0] || '';
}
export const selectedClub = defaultClub;
/** The franchisee's own links (Admin › Setup › Useful links): [{ title, url }]. */
export const orgLinks = () => (Array.isArray(org.details?.links) ? org.details.links : []).filter(l => l && l.url);

/** Rota sessions (Setup › Staff rules): a shift counts as AM if it starts before amBefore, PM if it ends after pmAfter. */
export function sessionTimes() {
  const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
  return { amBefore: t(org.details?.sessions?.amBefore) || '12:00', pmAfter: t(org.details?.sessions?.pmAfter) || '13:30' };
}
/** Default shift hours (Setup › Staff rules): filled in when someone is put on the rota, and the rota's template. */
export function defaultHours() {
  const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
  const start = t(org.details?.defaultHours?.start) || '08:00', end = t(org.details?.defaultHours?.end) || '18:00';
  return end > start ? { start, end } : { start: '08:00', end: '18:00' };
}
/** Unpaid break (Setup › Staff rules): default 30 minutes, taken only from a full day: more than 4 hours clocked and covering both rota sessions (half days are paid in full). */
export function breakRules() {
  const b = org.details?.breaks || {};
  const mins = Number.isFinite(+b.mins) && b.mins !== '' && b.mins != null ? Math.max(0, Math.round(+b.mins)) : 30;
  const hours = +b.fullDayHours > 0 ? +b.fullDayHours : 4;
  const ses = sessionTimes();
  return { default_break_mins: mins, full_day_mins: Math.round(hours * 60), fullDayHours: hours, am_before: ses.amBefore, pm_after: ses.pmAfter };
}
/** Holiday pay rate (Setup › Staff rules), as a percentage of pay for hours worked: default 12.07%. */
export function holidayPayRate() {
  const r = org.details?.holidayPayRate;
  return r != null && r !== '' && Number.isFinite(+r) && +r >= 0 && +r <= 100 ? +r : 12.07;
}
/** Franchise fees (Setup › Payments): % of sales charged by the franchisor (default 10%), marketing levy (default 2%) and the VAT added to both (default 20%). */
export function franchiseFees() {
  const f = org.details?.franchiseFees || {};
  const pct = (v, d) => (v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 100 ? +v : d);
  return { feePct: pct(f.feePct, 10), levyPct: pct(f.levyPct, 2), vatPct: pct(f.vatPct, 20) };
}
/** The radius new clock-in venues start with (Setup › Staff rules). */
export const defaultRadius = () => Math.min(2000, Math.max(20, Math.round(+org.details?.defaultRadius) || 150));

/**
 * A browser-storage key for this franchisee only (e.g. the WordPress login kept in this browser), so switching
 * franchisee (the super user) never shows or re-saves another franchisee's details. The old shared key is removed.
 */
export function orgKey(base) {
  try { localStorage.removeItem(base); } catch { /* storage off */ }
  return `${base}:${org.id || 'none'}`;
}
/** Name used in emails and sign-offs, e.g. "Fun Fest". */
export const brand = () => org.brand || 'Fun Fest';
/** For file names, e.g. "funfest". */
export const fileBrand = () => brand().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'club';
/** Default Gmail address emails are sent from: the business's (Setup › Business), else a club's invoice sender. */
export function defaultSender(clubs = {}) {
  if (org.details?.sendFrom) return org.details.sendFrom;
  for (const c of Object.values(clubs)) if (c?.sendFrom) return c.sendFrom;
  return '';
}
