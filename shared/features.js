// Features per club (migration 083). The super user ticks which feature groups each club has (Admin › Franchisees ›
// Features per club); the app hides what's off for the club picked in the header. clubs.features: null = everything
// (clubs from before this), else the list of keys. A franchisee's first club starts with DEFAULT_FEATURES; a later
// club copies its franchisee's other club. Business-wide features (staff onboarding) are on if any club has them.
// Pure helpers, tested in tests/features.test.js.

/** [key, label, what it covers, scope ('club' | 'business'), on for a new franchisee] */
export const FEATURES = [
  ['timesheets', 'Timesheets and clock-in', 'Staff app shifts, Dashboard › Staff shifts, Timesheets, Requests, Reports', 'club', true],
  ['rota', 'Rota', 'Dashboard › Rota, and My rota in the staff app', 'club', true],
  ['children', 'Children register', 'Register, QR check-in, the staff app Children tab, comments, medicine, SEND', 'club', true],
  ['accidents', 'Accident forms', 'Dashboard › Accident forms, body map, signing at collection', 'club', true],
  ['safety', 'Safety checks and risk assessments', 'Dashboard › Safety checks and Risk assessments, and the checks on the staff app’s Today: opening, closing, first aid box, fire drills', 'club', true],
  ['activities', 'Activities', 'Dashboard › Activities (children booked per activity)', 'club', true],
  ['parent_emails', 'Parent emails', 'Important Information / automatic welcome emails with the check-in QR code', 'club', true],
  ['onboarding', 'Staff onboarding', 'Applications, references, DBS, suitability declarations, recruitment emails (whole business)', 'business', true],
  ['payments', 'Payments', 'Payments reconciliation, PonchoPay, bank statements, AutoPay, credits', 'club', false],
  ['invoices', 'Invoices', 'Invoices from website orders', 'club', false],
  ['pnl', 'P&L', 'Profit and loss for the club', 'club', false],
  ['payroll', 'Payroll', 'The Payroll menu: practice pay runs, what’s owed to HMRC, and each person’s payroll details (whole business)', 'business', false],
];
export const FEATURE_KEYS = FEATURES.map(f => f[0]);
export const DEFAULT_FEATURES = FEATURES.filter(f => f[4]).map(f => f[0]);

/** Does this club have the feature? A club with no list (null) has everything. */
export const hasFeature = (club, key) => !club || !Array.isArray(club.features) || club.features.includes(key);
/** A business-wide feature: on if any of the franchisee's clubs has it (no clubs yet: the new-franchisee default). */
export const businessHas = (clubs = [], key) => (clubs.length ? clubs.some(c => hasFeature(c, key)) : DEFAULT_FEATURES.includes(key));
/** Is the feature on for the club picked (business-wide features look at every club)? */
export function featureOn(key, club, clubs = []) {
  const f = FEATURES.find(x => x[0] === key);
  if (!f) return true;
  return f[3] === 'business' ? businessHas(clubs, key) : (club ? hasFeature(club, key) : businessHas(clubs, key));
}

/** Admin pages and the feature each needs (pages not listed are always there). */
export const TAB_FEATURE = { entries: 'timesheets', requests: 'timesheets', reports: 'timesheets', invoices: 'invoices', payments: 'payments', pnl: 'pnl', payroll: 'payroll' };
/** Dashboard sub-tabs and the feature each needs. */
export const TODAY_FEATURE = { shifts: 'timesheets', rota: 'rota', children: 'children', accidents: 'accidents', safety: 'safety', risk: 'safety', activities: 'activities', send: 'children' };
