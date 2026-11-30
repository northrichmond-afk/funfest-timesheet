# Admin tab: invoices from website orders

Built 21 Nov 2026 (PR #1, branch `admin-invoices`).

- **What it does:** admin picks the club (North Richmond or Hounslow) and enters a booking/order number, or pastes the order's wp-admin link (e.g. `https://fun-fest.co.uk/hounslow/wp-admin/admin.php?page=wc-orders&action=edit&id=5951`, which selects the club automatically). The app fetches the order from that club's WooCommerce site (`https://fun-fest.co.uk/<club>/wp-json/wc/v3/orders/<n>`), fills in a review form, and saves `INVOICE_<n>_NorthRichmond.pdf` or `INVOICE_<n>_Hounslow.pdf` to iCloud Drive › FunFest › Invoice.
- **Same format for both clubs:** the branded layout of invoice #2930, with each club's own letterhead.
  - North Richmond: King's C of E, Cumberland Road, Richmond, TW9 3HJ, **Ofsted 2818035**
  - Hounslow: The Rosary Catholic Primary School, 10 The Green, Heston, TW5 0RL, **Ofsted 2909023**
  - Both: Vadivu Fun Fest Club Ltd 12924442, 07545 331344, signed Sugitha Mukunthan. Editable per club under "Invoice letterhead details".
- **Order data used:** billing name/address/phone/email; each line item's `Child`, `Date`, `Timeslot` meta (one line per session); total after refunds; discount; `date_paid`; payment method (PonchoPay). Same structure on both sites.
- **Login to WordPress:** one WordPress application password (Users › Profile › Application Passwords). Both club sites share the same WordPress user, so one login covers both. Entered in Admin › Website connection and kept in that browser only (localStorage). The sites' REST API accepts cross-origin calls from github.io.
- **Saving:** File System Access API (Chrome/Edge on Mac); folder picked once and remembered. Safari/phones download or share the PDF.
- **PDF:** jsPDF 3 vendored in `shared/vendor/`.
- **Privacy:** parent/child data isn't stored by the timesheet app, only in the PDF.

Open: setting reference/URN (left blank for both); email shown on letterhead (blank by default).

Later changes: club details now come from the `clubs` table (franchise platform phase 1), and the WordPress login is stored server-side per franchisee.
