// Staff costs from the bank statements, for the P&L (admin/pnl.js) on days before the club's Timesheets start.
// Pure functions, tested in tests/bankstaff.test.js. Data: bank_tx (payments out are the negative amounts) and
// migration 089 (bank_staff_rules: what an admin ticked per payee; club_booked_days(): sessions booked per club and day).

const DAY = 864e5;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const words = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^A-Z]+/).filter(Boolean);
const MONTH = /^(JAN(UARY)?|FEB(RUARY)?|MAR(CH)?|APR(IL)?|MAY|JUNE?|JULY?|AUG(UST)?|SEPT?(EMBER)?|OCT(OBER)?|NOV(EMBER)?|DEC(EMBER)?)$/;   // whole words: Mary isn't March
const NOT_NAMES = new Set(['MR', 'MRS', 'MISS', 'MS', 'DR', 'HSBC', 'FUNFEST', 'FUN', 'FEST', 'INV', 'INVOICE', 'SALARY', 'WAGES', 'PAY']);
// letters changed to turn a into b, 2 at most counted (Aamir / Amir)
const near = (a, b) => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
};

/** How long before a payment the work can have been: staff are paid at least monthly, HMRC every quarter. */
const PAY_DAYS = 35, HMRC_DAYS = 100;
export const LOOK_BACK = HMRC_DAYS, LOOK_AHEAD = HMRC_DAYS;

/** Only transfers and direct debits can be staff costs: card purchases and bank charges are left out. */
export const isTransfer = t => +t.amount < 0 && /^(bp|bill payment|dd|direct debit|so|standing order|fpo?|cr|tfr|transfer)$/i.test(String(t.type || '').trim());

/**
 * The staff member a bank payment is to, or null. Banks cut names short and people are paid under other spellings, so:
 * first name and surname both there (surname may be cut short or a letter out); or the first name with only an initial
 * or no surname; or the surname with a first name starting the same way ("Ayshu" for Ayshwariyaa).
 */
export function payeeStaff(description, staff = []) {
  // The name comes before the reference: stop at "Fun Fest", a month or an invoice.
  const all = words(description);
  while (all.length && NOT_NAMES.has(all[0])) all.shift();
  const stop = all.findIndex(w => NOT_NAMES.has(w) || MONTH.test(w));
  const w = stop < 0 ? all : all.slice(0, stop);
  if (!w.length) return null;
  const sameSurname = (x, sur) => x === sur || x.length >= 4 && (near(x, sur) || (sur.length > x.length && sur.startsWith(x)));
  let best = null, score = 0;
  for (const s of staff) {
    const n = words(s.name); if (!n.length) continue;
    const first = n[0], sur = n.length > 1 ? n.at(-1) : '';
    const hasFirst = first.length >= 3 && w.includes(first), hasSur = !!sur && w.some(x => x !== first && sameSurname(x, sur));
    const rest = w.filter(x => x !== first);
    const p = hasFirst && hasSur ? 3
      : hasSur && w.some(x => !sameSurname(x, sur) && x.length >= 3 && x.slice(0, 2) === first.slice(0, 2)) ? 2
        : hasFirst && w[0] === first && rest.every(x => x.length === 1 && sur.startsWith(x)) ? 1 : 0;
    if (p > score) { best = s; score = p; }
  }
  return best;
}

/** Who a payment is to: { key, label, staff, hmrc }. The key is what bank_staff_rules remembers. */
export function payeeOf(t, staff = []) {
  const d = String(t.description || '');
  if (/^\W*hmrc\b/i.test(d)) return { key: 'hmrc', label: 'HMRC (payroll tax and NI)', staff: null, hmrc: true };
  const s = payeeStaff(d, staff);
  if (s) return { key: 'staff:' + s.id, label: s.name, staff: s, hmrc: false };
  // the same payee with another month, number or "Fun Fest" spelling is one payee
  const key = words(d.replace(/fun\s*fest/gi, ' ')).filter(w => !MONTH.test(w) && !['INV', 'INVOICE'].includes(w)).join(' ');
  return { key: 'text:' + key, label: d.replace(/\s+/g, ' ').trim(), staff: null, hmrc: false };
}

/** The clubs of a staff member's venues. sites: [{ id, club_slug }] */
export const staffClubs = (s, sites = []) => [...new Set(sites.filter(x => x.club_slug && (x.id === s?.default_site_id || (s?.site_ids || []).includes(x.id))).map(x => x.club_slug))];

/**
 * Staff cost per club and day from bank payments.
 * Each payment covers the days the clubs were open since that payee was last paid (at most 35 days back; HMRC 100), so
 * pay on 1 August for July's club counts in July. It is shared over those days by sessions booked, across the payee's
 * clubs: the club picked in the rule, else the club of their venues, else every club. No open days: the payment's own date.
 *   tx: bank rows; staff, sites; days: [{ site, day, sessions }]; clubs: [{ slug, since }] (since: first day the business ran it);
 *   rules: [{ payee, counts, club }]
 * Returns { payees: [{ key, label, counts, club, auto, payments, total, parts: [{ club, day, amount, pay }] }] } (pay: the payment it's part of).
 */
export function bankStaffCost({ tx = [], staff = [], sites = [], days = [], clubs = [], rules = [] }) {
  const rule = new Map(rules.map(r => [r.payee, r])), slugs = clubs.map(c => c.slug);
  const since = new Map(clubs.map(c => [c.slug, c.since || '']));
  const open = days.filter(d => slugs.includes(d.site) && +d.sessions > 0 && d.day >= since.get(d.site));
  const by = new Map();
  for (const t of tx.filter(isTransfer)) {
    const p = payeeOf(t, staff);
    if (!by.has(p.key)) by.set(p.key, { ...p, payments: [] });
    by.get(p.key).payments.push({ date: t.date, amount: -t.amount, description: t.description });
  }
  const payees = [...by.values()].map(p => {
    const r = rule.get(p.key), auto = !!(p.staff || p.hmrc);
    const own = p.staff ? staffClubs(p.staff, sites).filter(c => slugs.includes(c)) : [];
    const club = r?.club && slugs.includes(r.club) ? r.club : null;
    const at = club ? [club] : own.length ? own : slugs;
    const counts = r ? !!r.counts : auto;
    p.payments.sort((a, b) => a.date.localeCompare(b.date));
    const parts = [];
    if (counts) for (const pay of p.payments) {
      const prev = p.payments.filter(x => x.date < pay.date).at(-1)?.date || '';
      const earliest = addDays(pay.date, -(p.hmrc ? HMRC_DAYS : PAY_DAYS));
      const from = prev >= earliest ? addDays(prev, 1) : earliest;
      const ds = open.filter(d => at.includes(d.site) && d.day >= from && d.day <= pay.date);
      const sum = ds.reduce((a, d) => a + +d.sessions, 0);
      if (sum) for (const d of ds) parts.push({ club: d.site, day: d.day, amount: pay.amount * d.sessions / sum, pay });
      else {   // no club days to share it over: its own date, evenly over the clubs running by then
        const run = at.filter(c => pay.date >= since.get(c)), to = run.length ? run : at;
        for (const c of to) parts.push({ club: c, day: pay.date, amount: pay.amount / to.length, pay });
      }
    }
    return { key: p.key, label: p.label, counts, club, auto, own, payments: p.payments, total: p.payments.reduce((a, x) => a + x.amount, 0), parts };
  });
  return { payees };
}

/** One club's share in a period, on days before its Timesheets start: { days: { [day]: £ }, byPayee: Map(key → £), paid: Map(key → Set of the payments), total }. */
export function clubBankDays(payees, club, from, to, timesheetsFrom = null) {
  const days = {}, byPayee = new Map(), paid = new Map(); let total = 0;
  for (const p of payees) for (const x of p.parts) {
    if (x.club !== club || x.day < from || x.day > to || (timesheetsFrom && x.day >= timesheetsFrom)) continue;
    days[x.day] = (days[x.day] || 0) + x.amount; total += x.amount;
    byPayee.set(p.key, (byPayee.get(p.key) || 0) + x.amount);
    if (!paid.has(p.key)) paid.set(p.key, new Set());
    paid.get(p.key).add(x.pay);
  }
  return { days, byPayee, paid, total };
}

/** Timesheets' cost per day (staffCostByDay) with the bank's on its days: { [day]: { cost, mins, noRate, bank } }. */
export function withBankCost(staffDays, bankDays) {
  const out = Object.fromEntries(Object.entries(staffDays).map(([d, x]) => [d, { ...x }]));
  for (const [d, amt] of Object.entries(bankDays)) {
    const x = out[d] || (out[d] = { cost: 0, mins: 0, noRate: 0 });
    x.bank = Math.round(amt * 100) / 100; x.cost = Math.round((x.cost + x.bank) * 100) / 100;
  }
  return out;
}
