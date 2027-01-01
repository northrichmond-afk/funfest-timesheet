# Fun Fest Timesheet: original project plan (Nov 2026)

Mobile app that records staff working hours using phone location, with admin tools for rotas, corrections, reports and onboarding. This is the plan the app was built from; see `franchise-platform-plan.md` for the later multi-franchisee work.

## 1. Architecture

GitHub Pages hosts static files only, so the build splits into:

| Layer | Choice | Why |
|---|---|---|
| Hosting | **GitHub Pages** (user `northrichmond-afk`) | Deploys on every push |
| Staff app | **Progressive Web App (PWA)** | Installed from the browser; no App Store needed |
| Login | **Sign in with Google** via Supabase Auth | Staff use their own Google accounts |
| Backend | **Supabase** | Postgres with row-level security |
| Reports | Built into the admin pages (CSV download) | Feeds payroll |

Layout: `/app` (staff PWA), `/admin` (admin pages), `/shared` (API client, styles).

### Location
- A PWA can only read location while it's open; iPhones don't allow background tracking from a web app.
- **Location-verified clock in/out:** Start/End shift is accepted only inside the venue's geofence (e.g. 150 m). Coordinates, accuracy and time are stored as evidence.
- **Optional native wrapper** (Capacitor) for automatic geofence start/end; needs App Store distribution.
- **Safety nets:** reminders for missing clock-outs, auto-close after expected end + grace, flagged for review.

## 2. Accounts and ownership
All service accounts belong to **northrichmond@funfestholidayclub.co.uk**: GitHub `northrichmond-afk` (repo `funfesthub`, called `funfest-timesheet` until 1 January 2027), Google Cloud (OAuth client), Supabase, and the first app admin.

- Site: `https://northrichmond-afk.github.io/funfest-timesheet/` (staff `/app/`, admin `/admin/`).
- **Public repo** (free Pages). The code holds no secrets: the Supabase public key is meant to be exposed and data is protected by database rules. GitHub Pro (about $4/month) would allow a private repo.
- Never commit staff data, the Supabase service key or passwords.
- Turn on 2-factor authentication on the GitHub and Google accounts.

## 3. Authentication
- **Admin:** northrichmond@funfestholidayclub.co.uk with Google, seeded as the first admin. Further admins can be added; individual logins are better for the audit trail.
- **Staff:** their own Google account, on an **allow-list** (admins add the email first). The Google user ID is linked on first sign-in. Roles come from the staff record and are enforced by row-level security.
- Leavers are marked "left", which blocks login but keeps records.
- OAuth: origin `https://northrichmond-afk.github.io`; redirects to the Supabase callback and the site. Basic scopes only (Gmail sending added later needs verification for outside users).

## 4. Data model (original)

| Table | Key fields |
|---|---|
| `sites` | name, address, lat, lng, geofence_radius_m, active |
| `staff` | name, email, google_sub, phone, role, default_site, hourly_rate, status (invited/active/left), consent_location_at, last_login_at |
| `planned_shifts` | staff_id, site_id, date, expected_start, expected_end, unpaid_break_mins |
| `time_entries` | staff_id, site_id, planned_shift_id, actual start/end, start/end lat/lng/accuracy, source (app/auto/admin), status |
| `adjustments` | time_entry_id, field_changed, old/new value, changed_by, reason, changed_at (audit trail, never deleted) |
| `invites` | email, created_by, created_at, accepted_at |

## 5. Features
- **Staff app:** Google sign-in; today's shift and a big Start/End shift button; geofence check with a clear message; offline queue; My hours; correction requests.
- **Hours and reports:** hours = end − start − unpaid break; rounding and grace rules; variance vs plan; reports by staff, site and period; exceptions; CSV export; printable timesheets.
- **Rota:** staff × days grid per site, templates, copy week.
- **Editing actual times:** mandatory reason, audit trail, approvals, manual entries, locked pay periods.
- **Onboarding:** admin adds staff, invite email with the app link, Google sign-in matched to the allow-list, privacy notice and location consent, Add to Home Screen guide, location test, offboarding.

## 6. UK GDPR / employment
- DPIA (employee location tracking is high-risk processing).
- Lawful basis: legitimate interests (accurate pay and attendance), documented.
- Location only at clock in/out, never continuous.
- Staff privacy notice; retention (time records 6 years; raw GPS about 3 months).
- Admin access limited to named accounts; audit trail of edits.
- Staff data lives only in Supabase, never in the repo.

## 7. Delivery phases (original)
0. Setup (accounts, repo, Pages, Supabase, OAuth, seed admin)
1. Onboarding + staff app
2. Admin core (rota, editing, approvals)
3. Reports (rules, exports, period locking)
4. Pilot (one site, a few staff, one holiday week; DPIA signed off)
5. Rollout
6. Optional native app (Capacitor, now in `ios/`)
