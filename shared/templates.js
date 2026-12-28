// Email wording the app uses, editable per franchisee on Admin › Setup › Email › Templates (orgs.details.templates).
// Each template has a subject and a body with {placeholders}; fillTemplate() puts the values in.
// The defaults below are used until a franchisee changes them. Pure functions, tested in tests/templates.test.js.
import { org, brand, defaultClub } from './org.js';
import { clubsLoaded } from './clubs.js';

const INVITE_BODY = `Hi {first_name},

You've been added to the {brand} Hub app, which we use to record your shift times.

1. On your phone, open: {app_link}
2. Sign in, either:
   • Tap "Sign in with Google" and choose {email}, or
   • No Google account? Tap "Create one" under the password box, enter {email} and choose a password, then tap the link in the confirmation email we send you
3. Read the location notice and tap Continue (allow location when asked)
4. Add the app to your home screen (instructions are on the page)

At work, tap Start shift when you arrive at the venue and End shift when you leave. Your location is only checked at those two moments.

Any problems, just let me know.`;

const APPLICATION_BODY = `Hi {first_name},

Thank you for your interest in working with {brand}.

Please fill in our application form online:
1. On your phone or computer, open: {app_link}
2. Sign in, either:
   • Tap "Sign in with Google" and choose {email}, or
   • No Google account? Tap "Create one" under the password box, enter {email} and choose a password, then tap the link in the confirmation email we send you
3. Fill in the Application for Employment. You can save it and come back, then sign and send it.

We'll be in touch once we've received it.`;

const REFERENCE_BODY = `Dear {referee_name},

{applicant} has applied to work with {club_name}{as_post} and has given your name as a referee.

As the role involves working with children, we'd be very grateful if you could complete a short reference using this secure link (about 10 minutes):
{link}

Your reference is confidential and only seen by the club's managers.

Thank you for your help.`;

const DBS_CHECK_BODY = `Dear {first_name},

Please provide below details for your Enhanced DBS check,

1) Passport
2) Driving License or Birth Certificate
3) Utility Bill or Bank Statement
4) Last 5 years address history
5) Town of Birth`;

const DBS_BODY = `Hi {first_name},

Please could you let us know when your DBS Update Service subscription is due for renewal (its expiry date)?

You can find it by signing in to your Update Service account at https://www.gov.uk/dbs-update-service. Then add it in the {brand} Hub app under My details › DBS:
{app_link}

If your subscription has lapsed, please renew it, or tell us so we can arrange a new DBS check.

Thank you.`;

const REMINDER_BODY = `Hi {first_name},

Please could you update the following in the {brand} Hub app:

{items}

Open the app here: {app_link}
(My details and Forms tabs.)

Thank you.`;

const INVOICE_BODY = `Dear {first_name},

Please find attached your invoice / payment receipt {orders} from {club}{for_children}{care_dates}.

Total paid: {total}

If you need anything else, just reply to this email.`;

const ACCIDENT_BODY = `Dear {first_name},

Please find attached the accident / incident form for {child} from {date}.

{sign_note}

If you have any questions, please reply to this email.`;

const ACCIDENT_SIGN_BODY = `Dear {first_name},

We have filled in an accident / incident form for {child} from {date}. Please read it and sign it online:

{sign_link}

You don't need to log in. You can add your comments on the form before you sign. The link is private to you, so please don't forward it, and it works until {until}.

If you have any questions, please reply to this email.`;

const WITNESS_BODY = `Hi {first_name},

There is an accident / incident form from {date} at {club} that needs your signature as staff / witness.

1. Open the staff app: {app_link}
2. At the top of the page, tap "Read and sign"
3. Read the form, then sign in the box

You can do this from home: you don't need to be at the club or on shift.

If something on the form isn't right, tap "Make changes" and correct it before you sign. If the name or date of birth is wrong, reply to this email and tell us.

Thank you.`;

const LATE_BODY = `Dear {first_name},

I am writing regarding {child}’s collection on {date}, which was logged at {time} by our club manager.

Please transfer the late collection fee of {fee} ({rate} per minute late) to the following bank account and reply to confirm once the payment has been made:

Account Details:

  - Company: {bank_company}
  - Sort Code: {sort_code}
  - Account Number: {account_number}

As a reminder, our collection and closing time is strictly {closing_time}. Late pickups delay our required end-of-day site checks and require us to pay overtime for two staff members who must stay behind.

Thank you for your cooperation.`;
// Lines whose {placeholders} are all empty are left out (nothing received yet, no bank details saved)
const CHASE_BODY = `Dear {first_name},

Thank you for booking with {club}. We hope you are well.

We are checking our records and can't yet find a payment of {amount} for the booking below. It may already be on its way, or it may simply have been missed, so we would be grateful if you could take a look when you have a moment.

Order details:

  - Order number: {order}
  - Order date: {order_date}
  - Booking: {bookings}
  - Order total: {total}
  - Received so far: {paid}
  - Outstanding: {amount}
  - Payment method chosen: {payment_method}

If you have already paid, thank you, and please accept our apologies for troubling you. Just reply with the date and how you paid, and we will find it. If you are paying by Tax-Free Childcare or childcare vouchers, please check that the payment has been sent from your account.

If anything has changed with your booking, or you would like to talk about the payment, just reply to this email and we will be happy to help.

Thank you for your help.`;
// Sent to each family with their QR check-in code (Register › ✉ Email Important Information).
// {qr_code} is where the code's picture goes. Lines whose {placeholders} are all empty are left out
// (e.g. a club with no WhatsApp channel saved). The club's details come from Setup › Business and clubs › Edit club.
const PARENT_INFO_BODY = `Dear Parent/Guardian,

Please bring the QR code when you come for drop off / pickup
{qr_code}

We look forward to welcoming your children to {club} at {venue}. Please review the following (Important) information to ensure a smooth experience at the club.

We'll be updating important Club info on our WhatsApp channel, please follow us on
{whatsapp}

Contact Information

- Club Hours (8:00 AM – 6:00 PM):
- For queries regarding your child during club hours, please call {hours_phone}
- Booking Queries: Please call {hours_phone}.
- Email: {club_email}
- Website: {club_website}
- Note: Outside of club hours, please contact us via email.

Drop-off and Pick-up

- Location: Use the main school entrance.
- Messages: To avoid delays, please provide any information at drop-off as a written note including your child’s name and the date.

Daily Schedule

- 08:00 AM – 09:15 AM: Morning Drop-off / Free Play
- 09:30 AM – 12:00 PM: Morning Activity (Includes snack break)
- 12:00 PM – 12:30 PM: Lunch
- 12:30 PM – 12:45 PM: Lunchtime Pick-up
- 01:00 PM – 01:15 PM: Afternoon Drop-off
- 01:30 PM – 04:00 PM: Afternoon Activity (Includes snack break)
- 04:00 PM – 06:00 PM: Afternoon Pick-up / Free Play

Children are generally grouped by age for free play and then move to their pre-booked sessions for scheduled activities.

Medical Information

- Medication: Prescription medicines (inhalers, EpiPens, etc.) must be in their original containers. Please complete a Medicine Form (available at Reception) for each item and hand it directly to the manager. Do not leave medication in your child’s bag. Over-the-counter medication is administered at management's discretion.
- Allergies: Please update your medical notes regarding any food allergies, intolerances, or religious dietary requirements, as cookery sessions involve food tasting.
- Plasters: Please inform us if your child has a plaster allergy, as these are used for first aid.

Lunch, Snacks, and Belongings

- No Nuts Policy: We operate a strict "No Nuts" policy on site.
- Food & Drink: Please provide a packed lunch for full-day sessions, snacks for both morning and afternoon breaks, and a labeled water bottle.
- Clothing: Please provide a hoodie or coat for cold weather. Younger children should bring a spare change of clothes.
- Bags: Ensure your child’s bag is labeled and large enough to hold all their belongings.
- Lost Property: A lost property box is located outside the main entrance.

If you have any further questions, please do not hesitate to contact us.`;

// Added to the end of every email above (and offered in School emails); the logo goes under it (admin/gmail.js).
// A line whose {placeholders} are all empty is left out (e.g. no phone saved → no "Phone -" line).
const SIGNATURE_BODY = `Best regards,

{signed_by}
{club}
Phone - {club_phone}
{club_website}`;

const V = { brand: 'your brand, e.g. Fun Fest', first_name: 'their first name', app_link: 'the staff app link', email: 'the email they sign in with' };
/** key → { title, when, subject, body, vars: { name: description } } */
export const TEMPLATES = {
  signature: { title: 'Signature (end of every email)', when: 'added to the end of every email, above the logo', subject: '', body: SIGNATURE_BODY,
    vars: { signed_by: 'Signed by (the club’s invoice details on Setup › Clubs)', signer_role: 'Signer’s role', club: 'the club’s full name',
      club_phone: 'the club’s phone (else the business phone)', club_website: 'the club’s booking website' } },
  parent_info: { title: 'Important information for parents (with QR code)', when: 'Dashboard › Register › ✉ Email Important Information, and the automatic welcome email. A club can have its own wording: Business and clubs › Edit club › Parent information', subject: 'Fun Fest Important Information', body: PARENT_INFO_BODY, dropEmpty: true,
    vars: { qr_code: 'the family’s QR check-in code (picture)', club: 'the club’s full name', venue: 'the venue for parents (Edit club › Parent information)',
      whatsapp: 'the club’s WhatsApp channel link', hours_phone: 'the phone during club hours', club_email: 'the club’s email', club_website: 'the club’s booking website' } },
  invite: { title: 'Staff invite', when: 'Employees › Invite', subject: 'Your {brand} Hub app', body: INVITE_BODY, vars: V },
  application: { title: 'Application form', when: 'Employees › Pending › Send application form', subject: '{brand}: application form', body: APPLICATION_BODY, vars: V },
  reference: { title: 'Reference request', when: 'Employees › Application & references › Request', subject: 'Reference request: {applicant}', body: REFERENCE_BODY,
    vars: { brand: V.brand, referee_name: 'the referee’s name (or “Sir or Madam”)', applicant: 'the applicant’s name', club_name: 'e.g. Fun Fest Holiday Club',
      as_post: '“ as <job>” when the post is known, else empty', link: 'the referee’s private form link' } },
  dbs_renewal: { title: 'DBS renewal date request', when: 'Employees › Details & files › Request renewal date', subject: '{brand}: your DBS Update Service renewal date', body: DBS_BODY, vars: { brand: V.brand, first_name: V.first_name, app_link: V.app_link } },
  dbs_check: { title: 'DBS check details request', when: 'Employees › Details & files › Request DBS check details', subject: 'DBS check details request', body: DBS_CHECK_BODY,
    vars: { brand: V.brand, first_name: V.first_name } },
  details_reminder: { title: 'Details reminder', when: 'Reports › Missing info › Email reminders', subject: '{brand}: please update your staff details', body: REMINDER_BODY,
    vars: { brand: V.brand, first_name: V.first_name, app_link: V.app_link, items: 'the list of things to update' } },
  invoice: { title: 'Invoice email', when: 'Invoices › Email to parent', subject: 'Invoice / payment receipt {orders} – {club}', body: INVOICE_BODY,
    vars: { first_name: 'the parent’s first name (or “Parent”)', orders: 'e.g. #2930', club: 'the club’s full name', for_children: '“ for Sam and Ann” (empty if no names)',
      care_dates: '“ (21st – 22nd December)” (empty if no dates)', total: 'e.g. £80.00' } },
  accident: { title: 'Accident form to parent', when: 'Dashboard › Accident forms › 📧 Email parent', subject: 'Accident / incident form: {child}', body: ACCIDENT_BODY,
    vars: { first_name: 'the parent’s first name (or “Parent”)', child: 'the child’s name', date: 'e.g. 23rd December 2026',
      sign_note: '“Please read it and sign it when you collect …” before it is signed, “Thank you for signing it.” after' } },
  accident_sign: { title: 'Accident form: parent signs online', when: 'Dashboard › Accident forms › 📧 Email parent to sign', subject: 'Please read and sign: accident / incident form for {child}', body: ACCIDENT_SIGN_BODY,
    vars: { first_name: 'the parent’s first name (or “Parent”)', child: 'the child’s name', date: 'e.g. 23rd December 2026', sign_link: 'the parent’s private link (needed)', until: 'the last day the link works' } },
  accident_witness: { title: 'Accident form: staff signature', when: 'Dashboard › Accident forms › ✍️ Ask staff to sign', subject: 'Please sign an accident form', body: WITNESS_BODY,
    vars: { first_name: V.first_name, date: 'the day of the accident, e.g. 23rd December 2026', club: 'the club’s full name', app_link: V.app_link } },
  payment_reminder: { title: 'Payment reminder', when: 'Payments › Waiting or Missing / part paid › ✉ Remind parent', subject: 'Payment reminder: booking {order}', body: CHASE_BODY, dropEmpty: true,
    vars: { first_name: 'the parent’s first name (or “Parent”)', order: 'e.g. #2930', order_date: 'e.g. 1st December 2026', bookings: 'each child with the days booked', children: 'the children’s names',
      total: 'the order’s total', paid: 'received so far (empty if nothing)', amount: 'what is still owed, e.g. £80.00', payment_method: 'the payment method chosen on the website',
      club: 'the club’s full name' } },
  late_collection: { title: 'Late collection', when: 'Dashboard › Register › 💷 Late fee', subject: 'Late collection', body: LATE_BODY,
    vars: { first_name: 'the parent’s first name (or “Parent”)', child: 'the child’s name', date: 'e.g. 13th October 2026', time: 'when they were collected, e.g. 6:09 PM',
      minutes: 'minutes late, e.g. 9', fee: 'e.g. £9', rate: 'the fee per minute, e.g. £1', closing_time: 'e.g. 6:00 PM (Setup › Payments)',
      bank_company: 'the club’s company name', sort_code: 'the club’s sort code', account_number: 'the club’s account number' } },
};

/** Replace {name} with vars.name; unknown placeholders are left as they are. */
export function fillTemplate(text, vars = {}) {
  return String(text ?? '').replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m));
}

/** The franchisee's own wording for a template (Setup › Email › Templates), else the default. */
export function templateText(key) {
  const t = TEMPLATES[key], own = org.details?.templates?.[key] || {};
  return { subject: own.subject?.trim() ? own.subject : t.subject, body: own.body?.trim() ? own.body : t.body, custom: !!(own.subject?.trim() || own.body?.trim()) };
}

/**
 * The values for the signature, from Setup: the club given (a club code, or a club record from the clubs table or
 * the invoice list), else the default club; the business phone when the club has none.
 */
export function signatureVars(club) {
  let c = typeof club === 'string' || club == null
    ? clubsLoaded.find(x => x.slug === club) || clubsLoaded.find(x => x.slug === defaultClub(clubsLoaded.map(x => x.slug)))
    : club;
  c = c || {};
  const d = c.details || c;   // clubs table rows keep these in details; the invoice list has them on the club
  const site = String(c.website || c.base || '').replace(/\/+$/, '');
  return { signed_by: d.signName || '', signer_role: d.signRole || '', club: c.name || brand(), club_phone: d.phone || org.details?.phone || '',
    club_website: site ? site + '/' : '' };
}

/** Fill a template, leaving out lines whose placeholders are all empty. */
export function fillLines(text, vars) {
  return String(text ?? '').split('\n').filter(line => {
    const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map(m => m[1]).filter(k => k in vars);
    return !keys.length || keys.some(k => String(vars[k] ?? '').trim());
  }).map(line => fillTemplate(line, vars)).join('\n');
}

/** The signature text for a club (Setup › Email › Templates › Signature). */
export const signatureText = (club, vars = {}) => fillLines(templateText('signature').body, { brand: brand(), ...signatureVars(club), ...vars }).trim();

/** { subject, text } for a template, with the values filled in ({brand} is always available) and the signature at the end. */
/** A club's own wording for the welcome email (Edit club › Parent information), if it has one. */
export function clubWording(key, club) {
  if (key !== 'parent_info' || !club) return null;
  const c = typeof club === 'string' ? clubsLoaded.find(x => x.slug === club) : club;
  const d = c?.details || {};
  return String(d.welcomeBody || '').trim() ? { subject: String(d.welcomeSubject || '').trim() || null, body: d.welcomeBody } : null;
}

export function renderTemplate(key, vars = {}, club = null) {
  const own = clubWording(key, club), base = templateText(key);
  const t = own ? { subject: own.subject || base.subject, body: own.body } : base, all = { brand: brand(), ...signatureVars(club), ...vars };
  const body = (TEMPLATES[key]?.dropEmpty ? fillLines(t.body, all) : fillTemplate(t.body, all)).trimEnd(), sig = signatureText(club, vars);
  return { subject: fillTemplate(t.subject, all), text: sig ? `${body}\n\n${sig}` : body };
}
