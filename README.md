# Fun Fest Hub (formerly Fun Fest Timesheet)

Staff clock in and out on their phones. The app checks they're at the venue using GPS. Admins plan shifts, correct times, and download hours for payroll.

- **Staff app:** https://funfesthub.co.uk/app/ (invite links use the address the admin page is on)
- **Admin:** https://funfesthub.co.uk/admin/ (sign in as northrichmond@funfestholidayclub.co.uk)
- **Hosting:** Cloudflare Pages (see CLAUDE.md); the old GitHub Pages address still works during the move.

## What's in here

| Folder | What it is |
|---|---|
| `app/` | Staff phone app (installable PWA): Google sign-in, location notice, Start/End shift, My hours, request a change, works offline |
| `admin/` | Admin pages: Today, Rota, Timesheets, Requests, Reports, Staff, Venues, Settings, Invoices (from website orders) |
| `shared/` | Supabase connection, hours calculation, styles |
| `supabase/schema.sql` | Database tables, security rules and functions, with the first admin seeded |
| `.github/workflows/pages.yml` | Runs tests and publishes the site to GitHub Pages on every push to `main` |
| `tests/` | Unit tests for the hours calculation (`npm test`) |
| `ios/` | iPhone app (Capacitor wrapper of `app/`). See **[IOS.md](IOS.md)** for setup and TestFlight |
| `.github/workflows/ios.yml` | Builds the iPhone app on GitHub's Macs and uploads to TestFlight |

No build step for the website: it's plain HTML and JavaScript. The iPhone app packages the same files (see IOS.md).

---

## One-time setup (about 30 minutes)

### 1. Supabase (database and login)
1. Go to https://supabase.com → **Continue with GitHub** (as `northrichmond-afk`) → **New project**.
   Name it `funfest-timesheet`, choose region **London (eu-west-2)**, and set a strong database password (keep it safe).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Open **Project Settings → API** and copy the **Project URL** and the **anon public** key.
4. Put them in `shared/config.js`:
   ```js
   export const SUPABASE_URL = 'https://abcdefgh.supabase.co';
   export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
   ```
   The anon key is safe to publish, because the database rules protect the data. **Never** put the `service_role` key anywhere in this repo.

### 2. Google sign-in
1. Signed in as **northrichmond@funfestholidayclub.co.uk**, go to https://console.cloud.google.com and create a project called **Fun Fest Timesheet**.
2. **APIs & Services → OAuth consent screen**: choose **External**, app name *Fun Fest Timesheet*, support email northrichmond@…, scopes **email** and **profile** only. Then **Publish app**, so any staff Google account can sign in. No Google review is needed for these scopes.
3. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Authorised JavaScript origins: `https://northrichmond-afk.github.io`
   - Authorised redirect URIs: `https://<your-project-ref>.supabase.co/auth/v1/callback` (Supabase shows the exact URL under Authentication → Providers → Google)
4. Copy the **Client ID** and **Client secret** into Supabase **Authentication → Providers → Google**, turn it on, and save.
5. In Supabase **Authentication → URL Configuration**:
   - Site URL: `https://northrichmond-afk.github.io/funfest-timesheet/app/`
   - Redirect URLs: add `https://northrichmond-afk.github.io/funfest-timesheet/**`

### 2b. Email + password sign-in (for staff without a Google account)
1. In Supabase SQL Editor, run `supabase/002_password_login.sql`. Fresh installs get this from `schema.sql` already.
2. **Authentication → Hooks → Add hook → Before User Created**: choose **Postgres**, schema `public`, function `hook_before_user_created`, then save. This stops anyone not on the staff list creating a login.
3. **Authentication → Sign In / Providers → Email**: make sure it's enabled, with **Confirm email** on. Set the minimum password length to **8**.
4. **Emails need your own mail server.** Supabase's built-in email only delivers to members of your Supabase team, so staff won't receive confirmation or reset emails until you set up SMTP: **Authentication → Emails → SMTP Settings**. Options:
   - Google Workspace: host `smtp.gmail.com`, port `465`, user northrichmond@funfestholidayclub.co.uk, password = a Google **app password** (needs 2-Step Verification).
   - Or a free transactional email service such as Resend or Brevo.
5. Optional: edit the email wording under **Authentication → Emails → Templates** (Confirm signup, Reset password).

### 3. GitHub Pages
1. Push this code to `northrichmond-afk/funfest-timesheet` (branch `main`).
2. In the repo, go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The **Actions** tab shows the deploy running; after a minute or so the site is live.

### 4. First use
1. Open the **Admin** link and sign in with Google as northrichmond@funfestholidayclub.co.uk.
2. **Venues → Add venue**: stand at the entrance and tap *Use my location*, or paste coordinates from Google Maps. 150 m radius is a good start.
3. **Staff → Add**: use each person's **Google account email**, then send the invite (email, WhatsApp, or copy).
4. **Rota**: set expected start and end times (the *Fill Mon–Fri* template and *Copy last week* buttons save time).
5. Test with your own phone before the pilot.

---

## How it works

- **Login:** Google sign-in, or email + password (with *Create one* and *Forgot password?*). Only emails added on the Staff page can create a login or get in; anyone else is refused. Marking someone as *Left* blocks them immediately. Someone who used Google can also add a password via *Forgot password?*.
- **Start shift:** the phone sends its GPS position. The database finds the nearest venue and only accepts the start if they're within its radius.
- **End shift:** always accepted, but if they're outside the radius (or the end was submitted late because there was no signal) the entry is **flagged** for review.
- **Offline:** if there's no signal, the tap is saved on the phone with its real time and sent automatically later. Entries more than 5 minutes late are flagged.
- **Edits:** staff can't change times. They send a *Request change*, which the admin approves or rejects. Admin edits need a reason and are kept in the **History** (audit trail). Everything goes through database functions, so there's no way around the audit.
- **Hours:** actual end − start − unpaid break (from the rota). Settings control rounding, whether early arrival is paid, and the late grace period.
- **Pay periods:** after payroll, lock the period on the Reports page. Times and rota in that period can't be changed until it's unlocked in Settings.
- **Location data:** captured only at the moment someone taps Start or End.

## Housekeeping

- **Delete old GPS positions** (keeps hours, removes exact coordinates over 3 months old). Run monthly in the SQL Editor, or schedule it with Supabase's `pg_cron`:
  ```sql
  update time_entries set start_lat=null, start_lng=null, end_lat=null, end_lng=null
  where actual_start < now() - interval '3 months' and start_lat is not null;
  ```
- **Forgotten clock-outs:** these show as "On shift" on the Today page and as exceptions in Reports. Use *End / edit* to close them.

## Local development
```bash
npm run serve        # http://localhost:8080/app/  (add http://localhost:8080/** to Supabase redirect URLs)
npm test             # hours calculation tests
```

## Invoices tab: invoices from website orders

Choose the club (North Richmond or Hounslow), type one or more booking (order) numbers separated by commas, or paste the order's WordPress link, and the app fetches it from that club's WordPress/WooCommerce site, shows the details for checking, and saves `INVOICE_<number>_NorthRichmond.pdf` / `INVOICE_<number>_Hounslow.pdf` in the chosen folder (iCloud Drive › FunFest › Invoice). With several numbers, choose **One invoice for all** (e.g. `INVOICE_5882_5946_Hounslow.pdf`) or **Separate invoices** (checked and saved one after another).

- **One-time connection:** in WordPress admin go to **Users › Profile › Application Passwords**, add one called "Fun Fest Hub", then paste your WordPress username and that password into **Invoices › Website connection**. The same login works for every club site. It's stored only in that browser on that computer, never in this repo or the database.
- **Save folder:** click **Choose folder…** once and pick iCloud Drive › FunFest › Invoice. This needs Chrome or Edge on the Mac; Safari and phones download the PDF instead.
- Parent and child details are not stored by the timesheet app; they only go into the PDF.
- Letterhead details (address, Ofsted number, signatory) can be changed per club under **Invoice letterhead details** (North Richmond Ofsted 2818035, Hounslow Ofsted 2909023).
- PDF library: jsPDF 3 (MIT), vendored in `shared/vendor/`.

### Emailing invoices to parents
**Save & email parent** opens an email box (To = the parent's email from the order; subject and message editable), sends it through **Gmail** with the PDF attached, and saves a copy in the Invoice folder.

- Each club sends from its own Google account. Set it once per club under **Invoice letterhead details › Email invoices from**. Google asks you to approve "Send email on your behalf" the first time in each browser session.
- Google Cloud (project *Fun Fest Timesheet*): the **Gmail API** is enabled and the OAuth client allows `https://northrichmond-afk.github.io`. While the app's publishing status is *Testing*, every sending account must be listed under **Google Auth Platform › Audience › Test users**, and Google shows an "unverified app" screen (choose *Continue*).
- The client ID in `shared/config.js` (`GOOGLE_CLIENT_ID`) is public by design; no secret is stored.

## Staff details and certificates

- **Staff app › My details:** staff fill in and update their personal details, qualifications and training, plus **DBS certificate number, issue date and DBS Update Service ID**, and upload certificates (photo or PDF, up to 15 MB) with a type such as *DBS certificate* or *Paediatric first aid certificate*.
- Stored in Supabase: details in `staff_profiles`, files in the private Storage bucket `staff-docs`. Staff see only their own; they can remove an upload until the office has filed it. Run `supabase/004_staff_details.sql` once in the SQL Editor.
- **Admin › Staff › Staff files → iCloud:** choose iCloud Drive › FunFest › Staff once (Chrome or Edge on the Mac). New uploads are copied into each person's folder as e.g. `DBS certificate - Alice Sweeney (2026-11-21).pdf`, and their details as `Staff details - Alice Sweeney.pdf` (rewritten when they change). Existing folders are matched by name; set a different folder per person under **Details & files**. Copying runs automatically when the Staff tab opens and the folder is already allowed; otherwise click **Copy to iCloud now**.
- **Details & files** (per person on the Staff tab): view and edit their details, view/delete/upload documents.
- **Full staff record (admin only):** *Details & files* shows a summary (login, venue, rate, start date, DBS and Update Service, references received, right to work, last sign-in), certificates uploaded in the app, **every file already in the person's iCloud folder** (open them directly; Chrome/Edge), the person's own details, and an **office record** that only admins see and edit: office check dates and notes, current and previous employment, both referees, and the references/safeguarding answers. **⬇️ PDF** gives everything in one document. Run `supabase/005_staff_office_records.sql` once.

## Today page: shifts, accident forms, attending children

- **Staff shifts:** the existing view (who's on shift, planned but not started, staff search).
- **Accident forms:** staff record accidents in the staff app (**Accident** tab), or admins add them here. At collection, open **✍️ Parent signs**: the parent reads the report, types their name and signs on the screen. Signed forms are locked, and a PDF is filed in iCloud Drive › FunFest › Accidents › *YYYY-MM* (choose the folder once; Chrome/Edge on the Mac).
- **Attending children:** choose the club and day; children booked on the website that day are listed by All day / AM / PM with age group and activities. **Arrived** and **Departed** record times (and who collected), **👪 Parent** shows the booker's name, phone (tap to call), email and booking numbers. Uses the website connection set up under **Invoices**. Collection passwords will be added once their source is decided.
- Database: run `supabase/007_accidents_attendance.sql` once.
