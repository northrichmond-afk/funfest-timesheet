// Payment reconciliation (admin › Payments): WooCommerce orders ↔ PonchoPay payments ↔
// PonchoPay payouts ↔ HSBC bank credits. Pure functions, no network: parsing + matching.
//
// Money flows that reach the bank:
//  • card / Apple Pay / Google Pay / pay-by-bank: PonchoPay pays these out in daily payouts
//    ("Poncho Care Limite PonchoPay payout" credits), minus PonchoPay's fee
//  • Tax-Free Childcare: HMRC pays the club direct ("NATIONAL SAVINGS A <child ref>")
//  • childcare vouchers / Childcare Grant: the voucher provider pays the club direct
//  • anything else (e.g. a parent's own bank transfer for an order not paid through PonchoPay)

// Clubs: built-in defaults, replaced at startup from the database by shared/clubs.js (loadClubs)
// Filled from the clubs table by loadClubs() (shared/clubs.js): { slug: label } and { slug: website }
export const SITES = {};
export const SITE_URLS = {};
/** Which club a booking-website address belongs to (e.g. PonchoPay's "integration.location"). */
export const siteFromUrl = u => {
  const s = String(u || '').toLowerCase().replace(/\/+$/, '');
  if (!s) return '';
  // the longest matching club website wins (https://x/abc before https://x)
  const hit = Object.entries(SITE_URLS).filter(([, w]) => w && (s === w.toLowerCase() || s.startsWith(w.toLowerCase() + '/')))
    .sort((a, b) => b[1].length - a[1].length)[0];
  if (hit) return hit[0];
  // a name instead of an address: match the club's slug or label
  const flat = s.replace(/[^a-z]/g, '');
  return Object.keys(SITES).find(k => flat.includes(k.replace(/[^a-z]/g, '')) || flat.includes(String(SITES[k]).toLowerCase().replace(/[^a-z]/g, ''))) || '';
};
const pounds = v => Math.round(Number(v || 0) * 100) / 100;
const pence = v => Math.round(Number(v || 0)) / 100;
const dayMs = 86400000;
const toDay = d => String(d || '').slice(0, 10);
const daysBetween = (a, b) => (new Date(toDay(b) + 'T12:00:00Z') - new Date(toDay(a) + 'T12:00:00Z')) / dayMs;
const same = (a, b) => Math.abs(a - b) < 0.005;

// ── HSBC CSV ──────────────────────────────────────────────────

/** Split one CSV line (quotes, doubled quotes). */
export function csvRow(line) {
  const out = []; let f = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(f); f = ''; } else f += c;
  }
  out.push(f);
  return out.map(x => x.trim());
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "06 Oct 2026" or "06/10/2026" → 2026-10-06 */
export function hsbcDate(s) {
  let m = String(s).trim().match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const num = s => { const v = String(s || '').replace(/[£,\s]/g, ''); return v === '' ? 0 : Number(v); };

/**
 * Parse an HSBC Business banking CSV. Two layouts are handled:
 *  • "Date,Type,Description,Paid Out,Paid In,Balance"   (statement download)
 *  • "Date,Payment Description/Reference,Payee/Payer Name,Transaction Type…,Paid In Amount (GBP),Paid Out Amount (GBP)"
 * Returns [{ id, date, type, description, amount (+ in, − out), source }]. The id is the date,
 * the amount and the occurrence number of that date+amount in the file, so the same
 * transaction gets the same id from either layout and re-imports don't duplicate.
 */
// HSBC's 18-character payer name sometimes runs straight into the reference
// ("NATIONAL SAVINGS AABCD12345", "Poncho Care LimitePonchoPay payout"): put the space back
export function unglue(d) {
  const a = d[17], b = d[18];
  if (!a || !b || /\s/.test(a) || /\s/.test(b)) return d;
  if (/^[A-Z]{4}\d{5}/.test(d.slice(18)) || (/[a-z]/.test(a) && /[A-Z0-9]/.test(b))) return `${d.slice(0, 18)} ${d.slice(18)}`;
  return d;
}

export function parseHsbcCsv(text, source = '') {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const head = csvRow(lines[0]).map(h => h.toLowerCase());
  const col = re => head.findIndex(h => re.test(h));
  const iDate = col(/^date/);
  const iIn = col(/paid in/), iOut = col(/paid out/);
  const iAmt = iIn < 0 && iOut < 0 ? col(/^amount/) : -1;   // the "recent transactions" download: one signed Amount column
  const iDesc = col(/^description|payment description/), iPayee = col(/payee|payer/), iType = col(/^type|transaction type/);
  if (iDate < 0 || (iIn < 0 && iOut < 0 && iAmt < 0)) throw new Error(`${source || 'CSV'}: not a bank transaction list (no Date / Paid in columns)`);
  const seen = {};
  const out = [];
  for (const line of lines.slice(1)) {
    const r = csvRow(line);
    const date = hsbcDate(r[iDate]);
    if (!date) continue;
    const amount = pounds(iAmt >= 0 ? num(r[iAmt]) : num(r[iIn]) - num(r[iOut]));
    if (!amount) continue;
    const description = [iPayee >= 0 ? r[iPayee] : '', iDesc >= 0 ? unglue(r[iDesc] || '') : ''].map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
    const k = `${date}|${amount.toFixed(2)}`;
    seen[k] = (seen[k] || 0) + 1;
    out.push({ id: `${k}|${seen[k]}`, date, type: iType >= 0 ? r[iType] : '', description, amount, source });
  }
  return out;
}

/** Merge transactions from several files: one per id (a later file doesn't add a second copy). */
export function mergeBank(...lists) {
  const by = new Map();
  for (const t of lists.flat()) {
    const prev = by.get(t.id);
    // keep the richer description (the "Transaction List" layout has the payer name and reference apart)
    if (!prev || (t.description || '').length > (prev.description || '').length) by.set(t.id, { ...prev, ...t });
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

// Childcare voucher providers: PonchoPay provider name ↔ how they appear on the HSBC statement
export const VOUCHER_PROVIDERS = [
  ['edenred', /edenred/i, /edenred|^\W*childcare vouchers\W*$/i],          // Edenred pays as plain "CHILDCARE VOUCHERS"
  ['computershare', /computershare/i, /comp ?voucher|computershare/i],
  ['pluxee', /pluxee|sodexo/i, /pluxee|sodexo/i],
  ['care4', /care ?4/i, /care ?4/i],
  ['brighthorizons', /bright ?horizons/i, /bright ?horizons/i],
  // Wider Plan runs both KiddiVouchers and the Childcare Grant Payment Service: its bank credits can be either
  ['widerplan', /^wider ?plan$/i, /wider ?plan/i],
  ['kiddivouchers', /kiddi/i, /kiddi/i],
  ['grant', /grant/i, /grant|student finance|sfe/i],
  ['other', /./, /childcare vouchers|voucher/i],
];
export const voucherKey = name => (VOUCHER_PROVIDERS.find(([, re]) => re.test(name || '')) || ['other'])[0];

// Forwarded payments: Tax-Free Childcare / vouchers that went to someone else (e.g. a club's previous owner)
// and are passed on in bulk. Set per club on Admin › Setup (club › "Forwarded payments from"); filled by
// loadClubs() as [{ site, match }], where match is text in the bank description (e.g. "MRYJ").
export const FORWARDERS = [];
export function setForwarders(list = []) { FORWARDERS.splice(0, FORWARDERS.length, ...list.filter(f => f && f.site && String(f.match || '').trim())); }
/** The forwarder whose text is in this bank description (or undefined). */
export const forwarderFor = d => FORWARDERS.find(f => String(d || '').toLowerCase().includes(String(f.match).trim().toLowerCase()));

export function bankKind(t) {
  const d = t.description || '';
  if (/poncho/i.test(d)) return 'ponchopay';
  if (/national savings/i.test(d) && !/reversal/i.test(d)) return 'tfc';
  if (forwarderFor(d)) return 'forwarded';                   // passed on in bulk by someone else (Admin › Setup)
  if (VOUCHER_PROVIDERS.some(([, , re]) => re.test(d))) return 'voucher';
  return 'other';
}
const bankVoucherKey = d => (VOUCHER_PROVIDERS.find(([, , re]) => re.test(d || '')) || ['other'])[0];
// A Tax-Free Childcare / Childcare Grant reference starts with the child's first initial and the
// first three letters of their surname (e.g. AHUT39574 for A… HUTsan): work those letters out from names.
export function refStems(names) {
  const out = new Set();
  for (const n of String(names || '').split(/[,;&]| and /i)) {
    const w = n.trim().toUpperCase().replace(/[^A-Z\s-]/g, '').split(/\s+/).filter(Boolean);
    if (w.length < 2) continue;
    // a double-barrelled surname (Fouqueau-Zeller) may use either part: LFOU or LZEL
    for (const part of w.at(-1).split('-').filter(Boolean)) {
      const sur = part.slice(0, 3);
      if (sur.length === 3) out.add(w[0][0] + sur);
    }
  }
  return [...out];
}
const tfcRefs = s => String(s || '').toUpperCase().split(/[,\s]+/).map(r => r.replace(/TFC$/, '')).filter(r => /^[A-Z]{4}\d{5}$/.test(r));

// ── PonchoPay ─────────────────────────────────────────────────

/** Compact a PonchoPay /api/payment/search result. */
export function compactPonchoPayment(x) {
  const subs = (x.subsidies || []).map(s => ({
    scheme: s.scheme,
    amount: pence(s.amount),
    refunded: pence((s.refunds || []).filter(r => r.refundedDate).reduce((a, r) => a + (r.amount?.value || 0), 0)),
    fee: pence((s.payments || []).reduce((a, p) => a + (p.comission?.poncho?.value || 0), 0)),
    charged: pence((s.payments || []).reduce((a, p) => a + (p.amount?.value || 0), 0)),
    payIds: (s.payments || []).map(p => p.id),
    method: (s.payments || []).map(p => p.paymentMethod).filter(Boolean)[0] || null,
    paidOut: s.paidOutDate || null,
    inBank: s.inBankDate || null,
    childRef: s.childReferenceCode || null,
    provider: s.voucherProvider?.name || null,
  }));
  return {
    uuid: x.uuid,
    reference: x.reference,
    site: siteFromUrl(x.integration?.location || x.providerLocation?.name),
    order_id: Number(x.integration?.metadata) || null,
    email: x.user?.email || null,
    children: (x.children || []).map(c => c.name).filter(Boolean).join(', ') || null,
    amount: pence(x.amount),
    created_at: x.createdDate || null,
    completed_at: x.completedDate || null,
    subsidies: subs,
  };
}
/**
 * Payments PonchoPay sent by webhook (pp_events rows), compacted like the sync's, for payments the sync
 * hasn't brought in yet. Only events whose payment carries what matching needs (order and payment lines) count;
 * the latest event for a payment wins.
 */
export function paymentsFromEvents(events = [], known = []) {
  const have = new Set(known.map(p => p.uuid));
  const out = new Map();
  for (const e of [...events].sort((a, b) => String(a.received_at).localeCompare(String(b.received_at)))) {
    const raw = e.payload?.payment ?? e.payload?.data ?? e.payload;
    if (!raw || typeof raw !== 'object') continue;
    let p;
    try { p = compactPonchoPayment(raw); } catch { continue; }
    if (!p.uuid || !p.site || !p.order_id || !p.subsidies.length || have.has(p.uuid)) continue;
    out.set(p.uuid, p);
  }
  return [...out.values()];
}

/**
 * Where the PonchoPay bookmark can start reading from, instead of the whole history.
 * Payments keep changing after they're made (Tax-Free Childcare and vouchers are paid out and reach the bank
 * weeks later, refunds), so the payments read goes back to the oldest payment still not settled (a part not yet
 * in the bank and not refunded), and at least 7 days before the newest payment. One still open 120 days before the
 * newest payment doesn't count, nor one the parent hasn't finished (no completed_at) after 60 days: those are abandoned
 * (mostly cancelled orders), and a single one would hold every sync back.
 * Payouts don't change once made: 14 days before the newest one. Nothing saved yet → null (read everything).
 * payments: [{ created_at, completed_at, subsidies: [{ amount, refunded, inBank }] }]; payouts: [{ booked_at }]. ISO strings back.
 */
export function ponchoSyncSince(payments = [], payouts = []) {
  const day = 864e5, t = d => (d ? new Date(d).getTime() : NaN);
  let pays = null;
  const made = payments.map(p => t(p.created_at)).filter(Number.isFinite);
  if (made.length) {
    const newest = Math.max(...made);
    const waiting = (p, s) => !s.inBank && !((+s.refunded || 0) >= (+s.amount || 0) && +s.amount > 0)
      && t(p.created_at) >= newest - (p.completed_at ? 120 : 60) * day;
    const open = payments.filter(p => (p.subsidies || []).some(s => waiting(p, s))).map(p => t(p.created_at));
    const from = Math.min(newest - 7 * day, ...open);
    pays = new Date(from).toISOString();
  }
  const booked = payouts.map(p => t(p.booked_at)).filter(Number.isFinite);
  const outs = booked.length ? new Date(Math.max(...booked) - 14 * day).toISOString() : null;
  return { payments: pays, payouts: outs };
}

/** Compact a PonchoPay /api/payout/search result. */
export function compactPonchoPayout(p) {
  return {
    id: p.id,
    reference: p.reference,
    amount: pence(p.amount?.value),
    booked_at: p.bookingDate || p.valueDate || null,
    payment_ids: (p.payments || []).map(x => x.id),
  };
}

// ── WooCommerce ───────────────────────────────────────────────

/** Compact a WooCommerce REST order. */
export function compactOrder(o, site) {
  const kids = new Set();
  for (const li of o.line_items || []) for (const m of li.meta_data || []) {
    if (/^child$/i.test(m.key) || /^child name$/i.test(m.display_key || '')) kids.add(String(m.display_value ?? m.value).trim());
  }
  const refunded = (o.refunds || []).reduce((a, r) => a + Math.abs(Number(r.total || 0)), 0);
  const b = o.billing || {};
  return {
    site,
    order_id: o.id,
    number: String(o.number || o.id),
    status: o.status,
    created_at: o.date_created_gmt ? o.date_created_gmt + 'Z' : o.date_created,
    total: pounds(o.total),
    refunded: pounds(refunded),
    payment_method: o.payment_method || null,
    payment_title: o.payment_method_title || null,
    parent: [b.first_name, b.last_name].filter(Boolean).join(' ') || null,
    email: b.email || null,
    children: [...kids].filter(Boolean).join(', ') || null,
    booking_id: (o.meta_data || []).find(m => m.key === 'booking_id')?.value || null,
    previous_booking: (o.meta_data || []).find(m => m.key === 'previous_booking')?.value || null,
  };
}

// Orders in these WooCommerce statuses are not expected to be paid
export const NOT_DUE = new Set(['pending', 'failed', 'cancelled', 'checkout-draft', 'trash', 'draft']);

// ── Matching ──────────────────────────────────────────────────

export const STATUS = {
  paid: { label: 'Paid', cls: 'ok' },
  transit: { label: 'Paid out, not in bank yet', cls: 'info' },
  part: { label: 'Part paid', cls: 'warn' },
  pending: { label: 'Waiting (under 14 days)', cls: 'info' },
  missing: { label: 'Missing', cls: 'bad' },
  manual: { label: 'Marked paid', cls: 'ok' },
  credit: { label: 'Paid by credit', cls: 'ok' },
  staff: { label: 'Paid (staff member)', cls: 'ok' },
  refunded: { label: 'Refunded', cls: 'muted' },
  notdue: { label: 'Not due', cls: 'muted' },
  closed: { label: 'Closed (before reset)', cls: 'muted' },
};

/**
 * Reconcile. Inputs (all compact): orders, payments (PonchoPay), payouts, bank (HSBC rows),
 * overrides [{ site, order_id, status, note }]. opts: { from: 'YYYY-MM-DD', graceDays: 14, today }.
 * Returns { rows, payouts, unmatchedBank, otherCredits, unmatchedPayments, bankFrom, bankTo, totals }.
 */
// Bank payments an admin linked to an order by hand: an override with status 'linked' and
// note = JSON { credits: [bank ids], text, owed }. Those credits go to that order and nowhere else.
// owed: the order was flagged unpaid before its payments were linked, so it stays on the list (see isFlagged).
export function linkInfo(o) {
  if (o?.status !== 'linked') return null;
  try { const j = JSON.parse(o.note || '{}'); return { credits: Array.isArray(j.credits) ? j.credits : [], text: j.text || '', owed: !!j.owed }; }
  catch { return { credits: [], text: '', owed: false }; }
}
// An admin flagged the order as still owed: it stays on the list even before the start date or the totals reset
export const isFlagged = o => o?.status === 'unpaid' || !!linkInfo(o)?.owed;

export const DISMISS_KEY = { site: '_bank', order_id: 0 };
// Totals reset: orders up to and including this number per club are closed (override row site '_closed',
// note = JSON { <club code>: <order number>, … }). They stay matched but count for nothing.
export const CLOSED_KEY = { site: '_closed', order_id: 0 };
export function closedUpTo(overrides = []) {
  const o = overrides.find(x => x.site === CLOSED_KEY.site && +x.order_id === CLOSED_KEY.order_id);
  try { return JSON.parse(o?.note || '{}'); } catch { return {}; }
}

export function dismissedIds(overrides = []) {
  const o = overrides.find(x => x.site === DISMISS_KEY.site && +x.order_id === DISMISS_KEY.order_id);
  try { return JSON.parse(o?.note || '{}').dismissed || []; } catch { return []; }
}

export function reconcile({ orders = [], payments = [], payouts = [], bank = [], overrides = [], creditUses = [], autopay = [] }, opts = {}) {
  const from = opts.from || '2026-01-01';
  const grace = opts.graceDays ?? 14;
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const credits = bank.filter(t => t.amount > 0).map(t => ({ ...t, kind: bankKind(t), used: null, left: t.amount }));
  const pinned = new Map();   // order key → credits linked to it by hand
  for (const o of overrides) {
    const li = linkInfo(o);
    if (!li) continue;
    const cs = li.credits.map(id => credits.find(c => c.id === id)).filter(Boolean);
    for (const c of cs) { c.left = 0; c.used = { type: 'linked', ref: `${SITES[o.site] || o.site} #${o.order_id}` }; }
    pinned.set(`${o.site}|${o.order_id}`, cs);
  }
  const isPinned = p => pinned.has(`${p.site}|${p.order_id}`);
  // PonchoPay sometimes has first names only ("Charlotte, Liliana"): add the website order's names
  const orderKids = new Map(orders.map(o => [`${o.site}|${o.order_id}`, o.children]));
  const kidsOf = p => [p.children, orderKids.get(`${p.site}|${p.order_id}`)].filter(Boolean).join(', ');
  const bankTo = bank.reduce((m, t) => (t.date > m ? t.date : m), '');
  const bankFrom = bank.reduce((m, t) => (!m || t.date < m ? t.date : m), '');

  // 1. payouts ↔ PonchoPay bank credits (same amount, bank date from the payout day up to 5 days later)
  const po = payouts.map(p => ({ ...p, date: toDay(p.booked_at), bank: null })).sort((a, b) => a.date.localeCompare(b.date));
  for (const p of po) {
    let best = null;
    for (const c of credits) {
      if (c.left <= 0.004 || c.kind !== 'ponchopay' || !same(c.amount, p.amount)) continue;
      const d = daysBetween(p.date, c.date);
      if (d < -1 || d > 5) continue;
      if (!best || Math.abs(d) < Math.abs(daysBetween(p.date, best.date))) best = c;
    }
    if (best) { best.used = { type: 'payout', ref: p.reference }; best.left = 0; p.bank = best; }
  }
  const payoutByPay = new Map();
  for (const p of po) for (const id of p.payment_ids || []) payoutByPay.set(id, p);

  // 2. each PonchoPay subsidy → bank. Tax-Free Childcare and vouchers are often paid in several
  //    credits, or one credit covers several bookings, so credits are shared out (oldest first)
  //    among the bookings with the same child reference / voucher provider.
  const addDays = (iso, n) => { const d = new Date(toDay(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  // before: latest credit date allowed (Tax-Free Childcare / vouchers arrive within weeks of the booking)
  const take = (pool, amount, after, before = '9999', exactFrom = pool) => {
    let need = amount; const used = [];
    const open = c => c.left > 0.004 && c.date >= after && c.date <= before;
    // one credit of exactly the amount wins; otherwise share credits out oldest first
    const exact = exactFrom.find(c => open(c) && same(c.left, amount));
    for (const c of exact ? [exact] : pool) {
      if (need <= 0.004) break;
      if (!open(c)) continue;
      const x = Math.min(c.left, need);
      c.left = pounds(c.left - x); need = pounds(need - x);
      used.push({ credit: c, amount: pounds(x) });
    }
    return { covered: pounds(amount - need), used };
  };
  const pays = payments.map(x => ({ ...x, subs: [] }));
  const allSubs = pays.flatMap(p => (p.subsidies || []).map(s => ({ p, s }))).sort((a, b) => String(a.p.created_at).localeCompare(String(b.p.created_at)));
  const tfcPool = refs => credits.filter(c => c.kind === 'tfc' && refs.some(r => c.description.toUpperCase().includes(r)));
  // each Tax-Free Childcare credit's reference stems (letters before 5 digits), worked out once
  const tfcCredits = credits.filter(c => c.kind === 'tfc');
  const byStem = new Map();
  for (const c of tfcCredits) for (const m of c.description.toUpperCase().matchAll(/\b([A-Z]{4})\d{5}\b/g)) {
    if (!byStem.has(m[1])) byStem.set(m[1], new Set()); byStem.get(m[1]).add(c);
  }
  const stemPool = stems => { const hit = new Set(stems.flatMap(st => [...(byStem.get(st) || [])])); return tfcCredits.filter(c => hit.has(c)); };
  const voucherPool = key => {
    const keys = [key, 'other', ...(['kiddivouchers', 'grant'].includes(key) ? ['widerplan'] : [])];
    return credits.filter(c => c.kind === 'voucher' && keys.includes(bankVoucherKey(c.description)));
  };
  // Children we know by reference or name: a credit carrying one of their reference letters isn't
  // up for grabs by another family's booking just because the amount is the same
  const knownStems = new Set(payments.flatMap(p => [
    ...(p.subsidies || []).flatMap(s => tfcRefs(s.childRef).map(r => r.slice(0, 4))),
    ...refStems(kidsOf(p)),
  ]));
  const creditStem = c => (c.description.toUpperCase().match(/\b([A-Z]{4})\d{5}\b/) || [])[1];
  const exactTfc = (amount, after, own = []) => credits.filter(c => c.kind === 'tfc' && c.left > 0.004 && same(c.left, amount) && c.date >= after
    && (!knownStems.has(creditStem(c)) || own.includes(creditStem(c)))).slice(0, 1);
  // Tax-Free Childcare without a child reference, and the Childcare Grant (paid through the same
  // government childcare service, so it also arrives as "NATIONAL SAVINGS …"), are matched by amount
  // after everything with a reference has had its pick of the credits.
  const viaNsi = s => (s.scheme === 'tax-free-childcare' && !tfcRefs(s.childRef).length) || (s.scheme === 'childcare-voucher' && voucherKey(s.provider) === 'grant');
  allSubs.sort((a, b) => viaNsi(a.s) - viaNsi(b.s));
  // Where each Tax-Free Childcare / voucher booking may find its money
  const poolFor = (p, s, net) => {
    const refs = tfcRefs(s.childRef);
    const stems = refStems(kidsOf(p));
    const named = viaNsi(s) && stems.length ? stemPool(stems) : null;   // credits carrying the child's letters come first
    const pool = viaNsi(s) ? (p.completed_at ? [...(named || []), ...exactTfc(net, addDays(p.created_at, -7), stems), ...(s.scheme === 'childcare-voucher' ? voucherPool('grant') : [])] : [])
      : s.scheme === 'tax-free-childcare' ? tfcPool(refs)
        : voucherPool(voucherKey(s.provider));
    return { pool, exactFrom: named?.length ? named : pool, after: addDays(p.created_at, -7), before: addDays(p.created_at, s.scheme === 'tax-free-childcare' ? 45 : 90) };
  };
  const nsiOrVoucher = (p, s) => s.scheme !== 'card' && toDay(p.created_at) >= addDays(from, -60) && pounds(s.amount - (s.refunded || 0)) > 0;
  // First pass: a credit of exactly a booking's amount goes to that booking, before any sharing out
  const exactClaim = new Map();
  for (const { p, s } of allSubs) {
    if (!nsiOrVoucher(p, s) || isPinned(p)) continue;
    const net = pounds(s.amount - (s.refunded || 0));
    const w = poolFor(p, s, net);
    const c = w.exactFrom.find(x => x.left > 0.004 && same(x.left, net) && x.date >= w.after && x.date <= w.before);
    if (c) { c.left = 0; exactClaim.set(s, c); }
  }
  // A booking paid straight from the parent's Tax-Free Childcare account (no PonchoPay record):
  // a credit with the child's letters and exactly the booking's amount, soon after it, is that booking's
  const paidVia = new Set(payments.map(p => `${p.site}|${p.order_id}`));
  const directTfc = new Map();
  for (const o of [...orders].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    const k = `${o.site}|${o.order_id}`;
    const due = pounds(o.total - (o.refunded || 0));
    if (paidVia.has(k) || pinned.has(k) || o.previous_booking || due <= 0 || NOT_DUE.has(o.status) || ['refunded', 'staff-member'].includes(o.status) || toDay(o.created_at) < from) continue;
    const stems = refStems(o.children);
    if (!stems.length) continue;
    const lo = addDays(o.created_at, -7), hi = addDays(o.created_at, 45);
    const c = stemPool(stems).find(x => x.left > 0.004 && same(x.left, due) && x.date >= lo && x.date <= hi);
    if (c) { c.left = 0; directTfc.set(k, c); }
  }
  // Orders closed by the totals reset (and not flagged unpaid) don't take money that arrived after the reset:
  // that money is for bookings still owed
  const closedNow = closedUpTo(overrides);
  const resetAt = toDay(overrides.find(x => x.site === CLOSED_KEY.site && +x.order_id === CLOSED_KEY.order_id)?.set_at || '9999');
  const flaggedKeys = new Set(overrides.filter(isFlagged).map(o => `${o.site}|${o.order_id}`));
  const settled = p => +p.order_id && +p.order_id <= +(closedNow[p.site] || 0) && !flaggedKeys.has(`${p.site}|${p.order_id}`);
  const beforeReset = (p, list) => settled(p) ? list.filter(c => c.date < resetAt) : list;
  const late = [];
  for (const { p, s } of allSubs) {
    const net = pounds(s.amount - (s.refunded || 0));
    const r = { ...s, reference: p.reference, ppUuid: p.uuid, net, state: 'awaiting', covered: 0, credits: [], payout: null };
    if (net <= 0) r.state = 'refunded';
    else if (s.scheme === 'card') {
      const payout = (s.payIds || []).map(id => payoutByPay.get(id)).find(Boolean);
      if (payout) {
        r.payout = payout;
        if (payout.bank) { r.state = 'received'; r.covered = net; r.credits = [{ credit: payout.bank, amount: net }]; }
        else r.state = 'paidout';
      }
    } else if (isPinned(p)) {
      // the admin linked this order's bank payments by hand: leave the automatic matching out of it
    } else if (toDay(p.created_at) >= addDays(from, -60)) {
      const w = poolFor(p, s, net);
      const t = exactClaim.has(s) ? { covered: net, used: [{ credit: exactClaim.get(s), amount: net }] }
        : take(w.pool, net, w.after, w.before, w.exactFrom);
      // Tax-Free Childcare / vouchers that went to someone else arrive in bulk from them (club's forwarder, Admin › Setup)
      if (t.covered < net - 0.01 && FORWARDERS.some(f => f.site === p.site)) {
        const mine = c => c.kind === 'forwarded' && forwarderFor(c.description)?.site === p.site;
        const f = take(beforeReset(p, credits.filter(mine)), pounds(net - t.covered), addDays(p.created_at, -7));
        t.covered = pounds(t.covered + f.covered); t.used.push(...f.used);
      }
      r.covered = t.covered; r.credits = t.used;
      for (const u of t.used) u.credit.used = u.credit.used || { type: s.scheme, ref: p.reference };
      r.state = t.covered >= net - 0.01 ? 'received' : t.covered > 0 ? 'part' : 'awaiting';
      if (r.state !== 'received') late.push({ p, s, r, w });
    }
    // PonchoPay says it's in the bank, but the statements we have end before that date. Only card money goes
    // through a PonchoPay payout; for Tax-Free Childcare and vouchers PonchoPay's "in bank" is just a mark someone
    // set, so those stay missing until the money is found in the bank.
    if (s.scheme === 'card' && r.state !== 'received' && r.state !== 'refunded' && s.inBank && toDay(s.inBank) > bankTo) r.state = r.state === 'part' ? 'part' : 'paidout';
    p.subs.push(r);
  }
  // Second pass: money that arrived late (after the usual window) and that no other booking claimed
  for (const { p, s, r, w } of late) {
    const t = take(beforeReset(p, w.pool), pounds(r.net - r.covered), w.after, '9999', beforeReset(p, w.exactFrom));
    if (!t.covered) continue;
    for (const u of t.used) u.credit.used = u.credit.used || { type: s.scheme, ref: p.reference };
    r.covered = pounds(r.covered + t.covered); r.credits.push(...t.used);
    r.state = r.covered >= r.net - 0.01 ? 'received' : 'part';
  }
  const payByOrder = new Map();
  for (const p of pays) {
    const k = `${p.site}|${p.order_id}`;
    if (!payByOrder.has(k)) payByOrder.set(k, []);
    payByOrder.get(k).push(p);
  }
  const ov = new Map(overrides.map(o => [`${o.site}|${o.order_id}`, o]));
  const closed = closedUpTo(overrides);
  // parents' credit an admin used against an order (Payments › Credits): [{ site, order_id, amount }]
  // AutoPay reports (e.g. Bright Horizons): each line pays an order; the provider's bulk bank payments
  // are used up by the reports' totals (oldest first), so they aren't left as unexplained money.
  const apBy = new Map();
  for (const u of autopay) apBy.set(`${u.site}|${u.order_id}`, pounds((apBy.get(`${u.site}|${u.order_id}`) || 0) + (+u.amount || 0)));
  // per provider: Bright Horizons reports use up BRIGHTHORIZONS credits, Computershare payment histories COMPUTERSHARE ones
  for (const [key, label] of [['brighthorizons', 'Bright Horizons AutoPay reports'], ['computershare', 'Computershare payment history']]) {
    const mine = u => voucherKey(u.provider || 'Bright Horizons') === key;
    const unlinked = typeof opts.autopayUnlinked === 'object' && opts.autopayUnlinked ? (opts.autopayUnlinked[key] || 0) : (key === 'brighthorizons' ? opts.autopayUnlinked || 0 : 0);
    let left = pounds(autopay.filter(mine).reduce((a, u) => a + (+u.amount || 0), 0)) + pounds(unlinked);
    for (const c of credits.filter(x => x.kind === 'voucher' && bankVoucherKey(x.description) === key && x.left > 0.004).sort((a, b) => a.date.localeCompare(b.date))) {
      if (left <= 0.004) break;
      const t = Math.min(c.left, left);
      c.left = pounds(c.left - t); left = pounds(left - t);
      c.used = c.used || { type: 'autopay', ref: label };
    }
  }
  const creditBy = new Map();
  for (const u of creditUses) creditBy.set(`${u.site}|${u.order_id}`, pounds((creditBy.get(`${u.site}|${u.order_id}`) || 0) + (+u.amount || 0)));

  // A changed booking: the website cancels the old order and makes a new one with
  // previous_booking = the old order's booking_id. The payment stays on the old order, so carry
  // it (following a chain of changes) to the new one.
  const byBooking = new Map(orders.filter(o => o.booking_id).map(o => [`${o.site}|${o.booking_id}`, o]));
  const carried = new Map();   // new order key → [old orders whose payments it took]
  const replaced = o => o.status === 'cancelled' || o.status === 'refunded' || o.status === 'failed' || o.status === 'trash';
  for (const o of [...orders].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (replaced(o)) continue;   // a cancelled copy of the change doesn't take the payment (#1469 / #1470)
    let prev = o.previous_booking && byBooking.get(`${o.site}|${o.previous_booking}`);
    const k = `${o.site}|${o.order_id}`;
    const seen = new Set([k]);
    while (prev && !seen.has(`${prev.site}|${prev.order_id}`) && replaced(prev)) {
      const pk = `${prev.site}|${prev.order_id}`;
      seen.add(pk);
      const moved = payByOrder.get(pk);
      if (moved?.length) {
        payByOrder.set(k, [...(payByOrder.get(k) || []), ...moved]);
        payByOrder.delete(pk);
        carried.set(k, [...(carried.get(k) || []), prev]);
      }
      prev = prev.previous_booking && byBooking.get(`${prev.site}|${prev.previous_booking}`);
    }
  }

  // 3. orders
  const rows = [];
  // an order from before the start date that an admin flagged unpaid stays on the list
  const inRange = orders.filter(o => toDay(o.created_at) >= from || isFlagged(ov.get(`${o.site}|${o.order_id}`))).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const others = credits.filter(c => c.kind === 'other');
  for (const o of inRange) {
    const k = `${o.site}|${o.order_id}`;
    const linked = payByOrder.get(k) || [];
    payByOrder.delete(k);
    const subs = linked.flatMap(p => p.subs);
    const due = pounds(o.total - (o.refunded || 0));
    let received = pounds(subs.reduce((a, s) => a + (s.covered || 0), 0));
    const transit = pounds(subs.filter(s => s.state === 'paidout').reduce((a, s) => a + s.net - (s.covered || 0), 0));
    const fees = pounds(subs.reduce((a, s) => a + (s.fee || 0), 0));
    const direct = [];
    const credit = creditBy.get(k) || 0;   // covered by the parent's credit (not money in the bank)
    // an order an admin flagged unpaid is owed even if the website shows it as Pending payment / Failed
    const owed = isFlagged(ov.get(k));
    const notDue = NOT_DUE.has(o.status) && !owed;
    for (const c of pinned.get(k) || []) { direct.push({ credit: c, amount: c.amount, linked: true }); received = pounds(received + c.amount); }
    // paid by a provider's AutoPay report (Bright Horizons); not counted twice when PonchoPay already matched it
    const autopay = pounds(Math.min(apBy.get(k) || 0, Math.max(0, due - received)));
    received = pounds(received + autopay);
    if (directTfc.has(k)) {
      const c = directTfc.get(k);
      c.used = { type: 'tax-free-childcare', ref: `${SITES[o.site] || o.site} #${o.number}` };
      direct.push({ credit: c, amount: due }); received = pounds(received + due);
    }
    // the parent's own bank transfer: the order number in the reference, or the surname and the exact amount
    if (due > 0 && received + credit < due - 0.01 && !notDue && !pinned.has(k)) {
      const numRe = new RegExp(`(^|\\D)${String(o.number).replace(/\D/g, '')}(\\D|$)`);
      // the bank cuts the payer's name to 18 characters ("Sophie Amato-Perto…"), so compare the surname's first 8 letters
      const letters = x => String(x || '').toUpperCase().replace(/[^A-Z]/g, '');
      const surname = letters(String(o.parent || '').trim().split(/\s+/).at(-1)).slice(0, 8);
      // an order flagged unpaid is still waiting for its money, however late it comes
      const lo = addDays(o.created_at, -7), hi = isFlagged(ov.get(k)) ? '9999' : addDays(o.created_at, 60);
      const window = c => c.date >= lo && c.date <= hi && c.left > 0.004;
      let pool = others.filter(c => window(c) && numRe.test(c.description));
      if (!pool.length && surname.length > 2) pool = others.filter(c => window(c) && same(c.left, due - received - credit) && letters(c.description).includes(surname));
      const t = take(pool, pounds(due - received - credit), '0000');
      for (const u of t.used) { u.credit.used = { type: 'order', ref: `${SITES[o.site] || o.site} #${o.number}` }; direct.push(u); }
      received = pounds(received + t.covered);
    }
    const age = daysBetween(o.created_at, today);
    const override = ov.get(k);
    let status;
    if (o.status === 'staff-member') status = 'staff';            // WordPress "Staff Member": a staff booking, counts as paid
    else if (o.status === 'refunded' || (due <= 0 && o.total > 0)) status = 'refunded';
    // cancelled / failed / unpaid orders aren't owed, even when PonchoPay has a payment record for them
    else if (notDue && received < due - 0.01) status = 'notdue';
    else if (received >= due - 0.01) status = 'paid';
    else if (credit > 0 && received + credit >= due - 0.01) status = 'credit';
    else if (override?.status === 'paid') status = 'manual';
    else if (received + credit + transit >= due - 0.01) status = 'transit';
    else if (received + credit > 0) status = 'part';
    else status = age > grace ? 'missing' : 'pending';
    if (+o.number && +o.number <= +(closed[o.site] || 0) && !isFlagged(override)) status = 'closed';   // flagged unpaid: stays on the Missing list
    rows.push({ order: o, due, received, credit, autopay, transit, fees, payments: linked, subs, direct, status, override, link: linkInfo(override), age, from: carried.get(k) || [] });
  }

  // PonchoPay / Tax-Free Childcare / voucher credits not tied to an order, and other money in
  // bank payments an admin removed from the "not matched" lists (override row site '_bank', note = JSON { dismissed: [ids] })
  const dismissed = new Set(dismissedIds(overrides));
  const unmatchedBank = credits.filter(c => c.left > 0.004 && c.date >= from && c.kind !== 'other' && !dismissed.has(c.id));   // incl. forwarded money not yet tied to a booking
  const otherCredits = credits.filter(c => c.left > 0.004 && c.date >= from && c.kind === 'other' && !dismissed.has(c.id));
  const dismissedCredits = credits.filter(c => dismissed.has(c.id));
  const unmatchedPayments = [...payByOrder.values()].flat().filter(p => toDay(p.created_at) >= from);
  const sum = (list, f) => pounds(list.reduce((a, x) => a + f(x), 0));
  const due = rows.filter(r => !['refunded', 'notdue', 'staff', 'closed'].includes(r.status));
  const totals = {
    orders: due.length,
    expected: sum(due, r => r.due),
    received: sum(due, r => Math.min(r.received, r.due)),
    transit: sum(due, r => r.transit),
    fees: sum(due, r => r.fees),
    missing: due.filter(r => r.status === 'missing' || r.status === 'part').length,   // part paid orders are still owed money
    missingAmount: sum(due.filter(r => r.status === 'missing' || r.status === 'part'), r => r.due - r.received - r.credit - r.transit),
    credit: sum(due, r => r.credit),
    pending: due.filter(r => r.status === 'pending').length,
  };
  return { rows, credits, payouts: po, unmatchedBank, otherCredits, dismissedCredits, unmatchedPayments, bankFrom, bankTo, totals };
}
