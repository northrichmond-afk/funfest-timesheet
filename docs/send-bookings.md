# SEND bookings: asking parents for details

The club website emails the club "<Club> SEND Booking - <order number>" when a booking includes a child who may
need extra support. That email (and the order) only flags it: the details have to come from the parent.

## How it works
1. **Google Apps Script** in the club's Google account (made on Admin › Settings › SEND bookings, from
   `shared/sendscript.js`) checks every 15 minutes. Once a day at the time set in Settings (or straight away after
   **Run now**) it searches Gmail for `subject:"SEND Booking"` emails from the day it was set up that aren't labelled
   **FF SEND done**.
2. For each, it asks the app for the order's parent (`send_orders`), emails the parent the template from Settings
   (placeholders: `{parent_first_name} {parent_name} {children} {order} {club} {dates} {ehcp}`) from the club's
   Gmail, labels the email **FF SEND done** and records it (`send_log` → table `send_requests`).
   Orders not yet copied from the website (the morning fetch) are tried again next time, for up to 3 days.
3. The parent replies to the club inbox. An admin opens **SEND** next to the order (Payments) or child (Attending
   children) and types in the needs / allergies; status *Details received*.

## Security
The script calls three database functions without a login; each checks the script key, whose SHA-256 hash is in
`settings.send_key_hash` (migration 034). The key is shown once on Settings and lives only in the club's script.
