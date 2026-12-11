# Fun Fest Hub (formerly Fun Fest Timesheet): notes for Claude Code

Staff timesheet and club admin app for Vadivu Fun Fest Club Ltd (North Richmond and Hounslow), now being opened up to other Fun Fest franchisees.

- **Live site:** https://funfesthub.co.uk/ (staff app `/app/`, admin `/admin/`); each franchisee can also have a subdomain (e.g. https://northrichmond.funfesthub.co.uk/). The old address https://northrichmond-afk.github.io/funfest-timesheet/ still works during the move.
- **Hosting:** Cloudflare Pages project `funfesthub`, built from `main` of this public repo on every push (build command copies `index.html privacy.html terms.html app admin shared referee` into `_site`). DNS for funfesthub.co.uk is on Cloudflare (registrar GoDaddy). GitHub Pages (`.github/workflows/pages.yml`, which also runs the tests) still publishes the old address.
- **New franchisee subdomain:** add it in Cloudflare › Pages › funfesthub › Custom domains, and in Google Cloud › OAuth client › Authorised JavaScript origins (no wildcards there). Supabase's redirect list already allows `https://*.funfesthub.co.uk/**`.
- **Help menu:** `shared/help.js` adds “? Help” (support email and phone from `SUPPORT_EMAIL` / `SUPPORT_PHONE` in `shared/config.js`) to the top bar of the home page, staff app and admin.
- **Links in the code are relative** (invite, referee and staff-app links follow the address the page is on); never hard-code a site address.
- **Database:** Supabase project `xruuvtnidllhgzplxkny` (Postgres, row-level security, pg_cron)
- **Admin account:** northrichmond@funfestholidayclub.co.uk (also the platform owner)

## Never commit
The repo is public. Never commit staff, parent or child data, bank or payment details, the Supabase service key, WordPress passwords or any other secret.

## How changes ship
1. Build on a branch, run `npm test`, open a PR.
2. Nothing goes live until the owner says **"push"**. Then:
   1. If the PR adds a file in `supabase/`, run it in the Supabase SQL editor first (Supabase dashboard › SQL editor, signed in as the admin account).
   2. Squash-merge the PR.
   3. Check the "Deploy to GitHub Pages" run (it also runs the tests). If it fails (often "no artifacts"), re-run `pages.yml` with workflow_dispatch. Cloudflare Pages builds `main` by itself.
   4. Check the live site at https://funfesthub.co.uk/ (hard refresh, as browsers cache the modules).
3. Keep the docs in `docs/` up to date when a plan changes.

## Code layout
- `app/`: staff PWA (clock in/out with geofence). `referee/`: the referee's reference form (public, token link). `ios/` + `capacitor.config.json`: native iPhone wrapper.
- `admin/`: admin pages. `admin.js` (shell, tabs, rota, timesheets), `today.js` (Today, Attending children, accidents), `payments.js` (Missing payments / reconciliation), `setup.js` (the **Setup** tab: every franchisee setting on one page), `clubs.js` (Setup › Business and clubs, and the Franchisees tab), `invoice.js`.
- `shared/`: shared modules. `recon.js` (matches WooCommerce orders with PonchoPay and HSBC CSV credits), `bookings.js`, `clubs.js` (loads clubs into the shared lists), `org.js` (franchisee brand and email sender), `ppsync.js` (PonchoPay bookmark).
- `supabase/`: numbered SQL migrations (`schema.sql`, then `002_…` onwards). New changes go in the next number.
- `supabase/functions/ponchopay-webhook/`: Edge Function that receives PonchoPay's payment messages (deployed in the Supabase dashboard › Edge Functions, **Verify JWT off**). It checks each message's HMAC signature with the franchisee's integration key (`recon_secrets.pp_key`, saved on Admin › Settings) and stores it in `pp_events`.
- `tests/`: `node --test` with jsdom. Run `npm test`.

## Key points
- **Setup tab** (`admin/setup.js`, nav button `data-tab="sites"`; the old `settings` route opens it too): one page per franchisee with a checklist, then 1 Business and clubs (business details incl. default club, clubs with invoice details and *Forwarded payments from*, venues), 2 Connections, 3 Payments (start date, grace days, £ per credit day), 4 Staff rules (hours, age groups and ratios, rota sessions, venue radius), 5 Recruitment, 6 Email templates, 7 SEND emails, 8 Info links, 9 Locked pay periods. **No club or franchisee data in the code**: `SITES`, `SITE_URLS`, `CLUB_OPTIONS`, `CLUBS` start empty and are filled from the `clubs` table; business details, `defaultClub`, Info `links`, `ageGroups` ([{label, starts, ratio}], `setAgeGroups` in `shared/bookings.js`), rota `sessions` ({amBefore, pmAfter}, `sessionTimes`), `defaultRadius`, `recruitment` (refsNeeded, safeguardingPhone and form wording, `recText` in `shared/recruitment.js`; applicants get it from `applicant_me`, migration 037) and email `templates` (`shared/templates.js`: invite, application, reference, dbs_renewal, details_reminder, invoice; `renderTemplate`) are in `orgs.details`; the Help menu shows the business phone / send-from email (`setHelpContact`); a club's forwarder (bulk-forwarded TFC/vouchers, e.g. Hounslow's "MRYJ") is `clubs.details.forwarder` → `FORWARDERS` in `shared/recon.js`.
- **Franchisees:** every table has `org_id` with a restrictive RLS policy using `current_org_id()`. Security-definer functions must be limited to the caller's org.
- **Staff details, two kinds:** the Staff list's **Admin** button holds admin-only fields (name, login email, role, status, rate, venues). Everything else about a person (personal details, DBS, certificates) is entered by the staff member through their own login in the staff app (My details); admins see it (and can correct it) under Details & files.
- **Recruitment:** staff go Pending → Invited → Active (or Left / Archived); only Invited and Active can use the staff app. Pending people (applicants) can sign in but only see the Application for Employment (`app/apply.js`, `applicant_*` functions, table `job_applications`). Referees use `referee/?t=<token>` with no login (`reference_get` / `reference_submit`, table `reference_requests`). Form wording lives in `shared/recruitment.js`; 3 references are needed. A referee who emails their own reference instead: **📎 Add emailed reference** saves the file in the person's files (kind *Reference*) and marks the request received (`answers.by_email`).
- **Clubs:** the `clubs` table holds each club's booking website (`https://fun-fest.co.uk/<slug>`). Venues (`sites`) link to clubs by `club_slug`.
- **Staff ratios:** Setup › Staff rules holds the age groups and ratios (`orgs.details.ageGroups`; until saved, the defaults 3-4 / 5-7 / 8-12 with `settings.ratio_3_4`, `ratio_5_7`, `ratio_8_12`). The rota shows children booked per age group (a timetable goes to the first group whose names it starts with, else the last group; `childrenByGroup` in `shared/bookings.js`) in a grid under the day headings, one row per age group showing AM / PM, then staff needed (AM / PM) and staff on the rota (AM / PM) (from the grid's times: AM = starts before `sessions.amBefore` (12:00), PM = ends after `sessions.pmAfter` (13:30); red when short).
- **Bookings:** cron job `ff-woo-orders-daily` at 05:00 UTC copies WooCommerce orders into `recon_orders` and `booking_lines` (`recon_sync_woo_all`). Attending children and the rota's opening days read from those tables.
- **Connections:** Admin › Settings holds the data sources (order fetch, PonchoPay sync bookmark, bank statements), the WordPress login (used by invoices, Attending children and the 5am fetch) and the PonchoPay integration key, with the webhook addresses to paste into PonchoPay and a "Send test message" self-test (`pp_webhook_selftest()`). Neither secret can be read back through the API. Card payouts still need the PonchoPay sync bookmark.
- **School emails** (was Useful emails): Admin › Info lists contacts (schools etc.) from table `useful_contacts` (migrations 029, 036; admins only, per franchisee). They are data, so they never go in the code. Fields: school (`name`), `contact` (the person, used for the greeting), `notes`, phone, email (`status` is old, folded into notes by 036). Tick addresses (or the header box for all shown) › **✉ Email selected**: one email per address, `{greeting}` → “Dear <contact>,” (`contactName`/`fillMessage` in `shared/contacts.js`), `{school}` → name, optional attachments (`buildMime` `attachments`, 20 MB cap). One recipient can also open as a Gmail draft (no attachments).
- **Parent credits:** Payments › Credits (table `parent_credits`, migration 030): history of credit given / used / cancelled per parent email, in £ and/or days (days valued at `recon_settings.credit_day_value`, changeable per use). `review = true` rows came from scanning the club's Sent folder and don't count until an admin accepts them. **Use credit** on a Waiting / Missing / Part-paid order adds a 'used' row; `reconcile()` takes `creditUses` and shows the order as *Paid by credit* (or part paid). The website order is updated by hand.
- **AutoPay reports:** Payments › AutoPay (`admin/autopay.js`, `shared/autopay.js`, table `autopay_lines`, migration 035). Upload a Bright Horizons AutoPay report (.xlsx/.csv, read in the browser with SheetJS from cdnjs): each line (reservation, child, day, amount) is saved and linked to the live order booked for that child that day (voucher orders first; **Link order** fixes it by hand). `reconcile()` takes `autopay` (from `autopayUses`) and counts it as received (capped at what's still due), and the BRIGHTHORIZONS bank credits are used up by the reports' totals, oldest first. The reports hold children's names: database only.
- **SEND bookings:** a Google Apps Script in the club's Google account (made on Admin › Settings, `shared/sendscript.js`) runs daily at `settings.send_scan_time`, finds "SEND Booking" emails, emails the parent the Settings template and records it in `send_requests` (migration 034, key-checked functions `send_script_config` / `send_orders` / `send_log`). The **SEND** button (`admin/send.js`) next to orders and children shows it and holds the details typed in from the reply. See `docs/send-bookings.md`.
- **Reconciliation overrides:** in `recon_overrides`. Special rows: site `_bank` (removed credits), `_closed` (totals reset up to an order number), `_files` (bank files already read), `note:<club>` (notes).
- **Testing SQL locally:** a scratch Postgres 16 with stubbed `auth.uid()`, `auth.jwt()` and the `http` extension works for checking migrations before running them live.

## Docs
- `docs/project-plan.md`: original plan (architecture, login, data model, GDPR).
- `docs/franchise-platform-plan.md`: franchise platform plan and progress (phases 1–4 live, phase 5 pilot next).
- `docs/admin-invoices.md`: invoices from website orders.
- `docs/send-bookings.md`: emailing parents of SEND bookings for details.
- `docs/phone-usage-log-plan.md`: plan for logging phone use during shifts (not built).
- The Edenred voucher payments list contains parents' names, so it stays in the claude.ai Project, not here.
