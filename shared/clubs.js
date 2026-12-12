// Clubs come from the database (table `clubs`, migration 018). The rest of the app still uses the
// lists it always has (SITES, CLUB_OPTIONS, CLUBS); loadClubs() fills them in place from the table,
// so every page that imported them sees the clubs in the database. There are no built-in clubs: until the
// clubs load (or for a franchisee with none yet) the lists are empty.
import { SITES, SITE_URLS, setForwarders } from './recon.js';
import { CLUB_OPTIONS } from './accidents.js';

export let clubsLoaded = [];

/** Read clubs from the database and update the shared lists. extra(club) lets a page add its own fields. */
export async function loadClubs(sb, extra, only = null) {   // only: club slugs this person may see (Manager / Deputy)
  let rows;
  try {
    const { data, error } = await sb.from('clubs').select('*').eq('active', true).order('sort').order('name');
    if (error) return clubsLoaded;   // table not there yet: keep the built-in clubs
    rows = (data || []).filter(c => !only || only.includes(c.slug));   // a new franchisee may have none yet
  } catch { return clubsLoaded; }
  for (const k of Object.keys(SITES)) delete SITES[k];
  for (const k of Object.keys(SITE_URLS)) delete SITE_URLS[k];
  CLUB_OPTIONS.splice(0, CLUB_OPTIONS.length);
  setForwarders(rows.map(c => ({ site: c.slug, match: c.details?.forwarder })));
  for (const c of rows) {
    SITES[c.slug] = c.label || c.name;
    SITE_URLS[c.slug] = String(c.website || '').replace(/\/+$/, '');
    CLUB_OPTIONS.push([c.slug, c.label || c.name]);
    extra?.(c);
  }
  clubsLoaded = rows;
  return rows;
}

/** The WooCommerce orders page of a club's booking website. */
export const ordersPage = website => `${String(website || '').replace(/\/+$/, '')}/wp-admin/admin.php?page=wc-orders`;
