# Fun Fest platform for other franchisees: plan

Goal: one website that any Fun Fest franchisee can use for their own clubs: staff timesheets, attending children, invoices, payments reconciliation and staff files.

## Starting point (Nov 2026)
- **Club details hard-coded** in `admin/invoice.js` (CLUBS), `shared/recon.js` (SITES), `shared/accidents.js` (CLUB_OPTIONS) and the SQL order fetch (`recon_sync_woo_page`). This covered website addresses, names, premises and Ofsted numbers.
- **One business:** staff, payments, bank, PonchoPay and the WordPress login were all one data set, and every admin saw everything.
- **Venues** (`sites` table) were only clock-in geofences, not linked to clubs.
- **"Fun Fest" wording** in emails, invites and file names. The Gmail "send from" came from North Richmond's invoice settings.

## Design
1. **Franchisees** (`orgs`): each franchisee business has its own data space. Every table has an `org_id`, and database row-level security limits each user to their own franchisee's rows. One website and one database are shared by everyone.
2. **Clubs** (`clubs`, replacing the hard-coded lists): slug, name, premises, Ofsted number, **booking website** (e.g. `https://fun-fest.co.uk/northrichmond`; the orders page `…/wp-admin/admin.php?page=wc-orders` is worked out from it), invoice details, and one or more clock-in venues (the existing `sites`, linked by `club_slug`).
3. **Connections per franchisee:** WordPress/WooCommerce login (stored server-side), PonchoPay sync bookmark, bank CSV folder (per browser), Gmail sender (each admin's Google account).
4. **Onboarding:** the platform owner invites a franchisee by business name and owner email. The owner then:
   1. adds business details;
   2. adds clubs (pastes the website);
   3. connects WordPress and tests it;
   4. adds clock-in locations;
   5. invites staff;
   6. optionally sets up the PonchoPay bookmark and bank folder.
5. **Roles:**
   - **platform owner:** manages franchisee accounts only, with no access to their data unless granted;
   - **franchisee admin:** everything for their own clubs;
   - **staff:** the staff app only.

## Phases
1. **Clubs table**: move North Richmond and Hounslow into a `clubs` table and point every page and the SQL order fetch at it. No change in behaviour.
2. **Franchisees and security**: add `orgs` and `org_id` everywhere, give the existing data to "Vadivu Fun Fest Club Ltd", and set row-level security by membership. Prove the separation with a dummy second franchisee.
3. **Clubs page (from Venues) and onboarding page**, including the WordPress connection test and the invite flow.
4. **Per-franchisee connections and branding**: WordPress login, PonchoPay sync, Gmail sender, and wording from franchisee details.
5. **Pilot with one other franchisee**, then open up.

## Decisions (defaults taken 29 Nov 2026; can be changed)
- **One shared database** (Supabase), separated by row-level security.
- **Platform owner** manages franchisee accounts but doesn't see their data. The first platform owner is northrichmond@funfestholidayclub.co.uk.
- **Branding** (business name in emails, invites, files) comes from each franchisee's details (`orgs.brand`, default "Fun Fest").

## To settle before going live
- **Data protection:** a data processing agreement with each franchisee (staff DBS data, children's records). Possibly Fun Fest head office's approval.
- **Google:** the OAuth app must be published for outside users. Gmail sending (gmail.send scope) needs Google verification, which can take weeks. Until then, add each franchisee admin as a Google test user, or they use the "Open in email" buttons.
- **Backups and support:** who restores data if a franchisee asks.

## Progress
- [x] **Phase 1: Clubs table.** Live 29 Nov 2026: migration `018_clubs.sql`, `shared/clubs.js`.
- [x] **Phase 2: Franchisees and security.** Live 29 Nov 2026: migration `019_orgs.sql`, PR #62 (which also contains phase 1).
  - **Data:** `orgs`, `platform_owners`, `current_org_id()`; `org_id` on all 23 tables; a restrictive RLS policy per table; settings per franchisee.
  - **Functions:** the bypassing functions are limited to the caller's franchisee, and the daily fetch runs per franchisee.
  - **Tested** on a local Postgres with a second franchisee, which can't see or change the other's data.
  - **Live check after deploy:** all Vadivu data visible to its admin; payments totals and Missing list unchanged; Attending children and notes work.
- [x] **Phase 3: Clubs and onboarding pages.** Live 29 Nov 2026: migration `020_onboarding.sql`, `admin/clubs.js`, PR #63.
  - **Clubs tab** (was Venues): business details; one card per club with website, orders page link, **Test connection**, Ofsted, premises, invoice details and clock-in venues; + Add club; a "Getting set up" checklist.
  - **Franchisees tab** (platform owner only): list with counts, and set up a new franchisee with its owner as invited admin, plus a ready-to-send invitation.
  - **Live check:** Test connection showed North Richmond with 1,632 orders and Hounslow with 4,126. The Franchisees tab lists Vadivu.
  - **Follow-up:** the "Habitat" venue (Pinner) was put under North Richmond automatically; it may belong elsewhere.
- [x] **Phase 4: Branding and email sender.** Live 30 Nov 2026: `shared/org.js`, PR #64 (no SQL).
  - Invites, reminders, DBS renewal and staff-file emails use the franchisee's brand; CSV names use it too; DBS check organisation defaults to the business name.
  - Clubs › Business details has **Send emails from** (falls back to the club's invoice sender).
  - WordPress login, PonchoPay sync and bank statements were already per franchisee.
- [ ] Phase 5: Pilot (needs Google test users or verification, and a data processing agreement)

## Related changes
- **Rota** (PR #65, live 30 Nov 2026): lists active staff only and shows only the club's opening days, taken from live bookings for the venue's club.

## Open PRs
- #57: PonchoPay sync for the last 12 months only (after merging, the bookmark must be dragged again).
- #44: Info tab with the Rosary term dates link.
