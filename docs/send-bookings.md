# SEND bookings: asking parents for details

The club website emails the club "<Club> SEND Booking - <order number>" when a booking includes a child who may
need extra support. That email (and the order) only flags it: the details have to come from the parent.

## How it works
1. **Google Apps Script** in the club's Google account (made on Admin › Setup › Email › Automatic emails › SEND emails, from
   `shared/sendscript.js`) checks every 15 minutes. Once a day at the time set in Settings (or straight away after
   **Run now**) it searches Gmail for `subject:"SEND Booking"` emails from the day it was set up that aren't labelled
   **FF SEND done**.
2. For each, it asks the app for the order's parent (`send_orders`), emails the parent the template from Settings
   (placeholders: `{parent_first_name} {parent_name} {children} {order} {club} {dates} {ehcp}`) from the club's
   Gmail, labels the email **FF SEND done** and records it (`send_log` → table `send_requests`).
   Orders not yet copied from the website (the morning fetch) are tried again next time, for up to 3 days.
3. The parent replies to the club inbox. An admin opens **SEND** next to the order (Payments) or child (Attending
   children) and types in the needs / allergies; status *Details received*.
4. **Once per child** (migration 057): a child is the parent's booking email plus the child's name. If every child on a
   new SEND booking was asked about before, the parent isn't emailed again: `send_orders` records the new order with
   the earlier status and details (`same_as` = the earlier order) and the script just labels the email. Details saved on
   one order are saved on the child's other orders, and the SEND button, the orange highlight and the staff register find
   a child's details from any of their orders (`shared/sendmatch.js`).

## Security
The script calls three database functions without a login; each checks the script key, whose SHA-256 hash is in
`settings.send_key_hash` (migration 034). The key is shown once on Settings and lives only in the club's script.


## Per child (migration 067)

SEND details are now also kept per child in `send_children` (one row per parent email + child name): status, details, when the
parent was first asked, and the child's latest SEND order. The daily script asks a parent once per child: if every child on a new
SEND booking was asked before, no email goes out and each child's last order moves on to the new one. Dashboard › SEND lists the
children for the club picked in the header, with 📝 Details (read / type in their needs) and ✉ Request (email the parent the SEND
request now; it warns if they were asked before).
