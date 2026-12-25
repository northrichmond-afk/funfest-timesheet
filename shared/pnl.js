// P&L (profit and loss) for a club and a period: revenue from website orders (spread over the days booked),
// staff cost (Timesheets' Paid hours × hourly rate) and rent (classrooms × the venue's rent per day).
// Pure functions, tested in tests/pnl.test.js. Data: migration 080 (sites.rent_per_day, venue_rooms).

const pounds = n => Math.round((+n || 0) * 100) / 100;
const DEAD = ['cancelled', 'refunded', 'failed', 'trash', 'checkout-draft'];

/** A booking line's share of its order: AM or PM = 1, a whole day (no slot) = 2. */
export const lineWeight = l => (/^(am|pm|morning|afternoon)/i.test(String(l.slot || '').trim()) ? 1 : 2);

/**
 * Revenue per day: each live order's money (total less refunds) is spread over its live booking lines by weight,
 * and counted on the lines' days. orders: [{ order_id, total, refunded, status }]; lines: [{ order_id, day, slot, refunded }].
 * Returns { [day]: £ }. Orders with no lines in `lines` count nowhere (they belong to days outside the period).
 */
export function revenueByDay(orders = [], lines = []) {
  const live = lines.filter(l => !l.refunded && l.day);
  const byOrder = new Map();
  for (const l of live) { const a = byOrder.get(l.order_id) || []; a.push(l); byOrder.set(l.order_id, a); }
  const out = {};
  for (const o of orders) {
    if (DEAD.includes(o.status)) continue;
    const ls = byOrder.get(o.order_id); if (!ls?.length) continue;
    const net = Math.max(0, (+o.total || 0) - (+o.refunded || 0));
    const w = ls.reduce((a, l) => a + lineWeight(l), 0);
    for (const l of ls) out[l.day] = (out[l.day] || 0) + net * lineWeight(l) / w;
  }
  for (const d of Object.keys(out)) out[d] = pounds(out[d]);
  return out;
}

/**
 * PonchoPay's fees per day: each order's fees (pp_payments.subsidies[].fee, by site + order_id) spread over the
 * order's live booking lines like its revenue. payments: [{ order_id, subsidies: [{ fee }] }]. Returns { [day]: £ }.
 */
export function cardFeesByDay(payments = [], lines = []) {
  const feeByOrder = new Map();
  for (const p of payments) {
    const f = (p.subsidies || []).reduce((a, x) => a + (+x.fee || 0), 0);
    if (f) feeByOrder.set(p.order_id, (feeByOrder.get(p.order_id) || 0) + f);
  }
  const live = lines.filter(l => !l.refunded && l.day && feeByOrder.has(l.order_id));
  const weight = new Map();
  for (const l of live) weight.set(l.order_id, (weight.get(l.order_id) || 0) + lineWeight(l));
  const out = {};
  for (const l of live) out[l.day] = (out[l.day] || 0) + feeByOrder.get(l.order_id) * lineWeight(l) / weight.get(l.order_id);
  for (const d of Object.keys(out)) out[d] = pounds(out[d]);
  return out;
}

/** Only the days in the period: { [day]: … } → the same, from `from` to `to`. An order's money is first spread over all
 *  its days (give revenueByDay / cardFeesByDay every line of the order), then cut to the period, so an order running
 *  over two months counts its share in each, never its whole price twice. */
export const daysIn = (byDay, from, to) => Object.fromEntries(Object.entries(byDay).filter(([d]) => d >= from && d <= to));

/** The first day the P&L counts: the period's, or the day the business took the club over (clubs.details.since) if later. */
export const pnlStart = (from, since) => (since && since > from ? since : from);

/** Staff cost per day: shifts [{ day, paidMins, rate }] → { [day]: { cost, mins, noRate } } (noRate: shifts with no hourly rate). */
export function staffCostByDay(shifts = []) {
  const out = {};
  for (const s of shifts) {
    const d = out[s.day] || (out[s.day] = { cost: 0, mins: 0, noRate: 0 });
    d.mins += +s.paidMins || 0;
    if (s.rate == null || s.rate === '' || !(+s.rate > 0)) d.noRate++;
    else d.cost += (+s.paidMins || 0) / 60 * +s.rate;
  }
  for (const d of Object.values(out)) d.cost = pounds(d.cost);
  return out;
}

/**
 * Rent per day: on each open day, for each venue with a rent, classrooms (venue_rooms, else 1) × rent per day.
 * venues: [{ id, rent_per_day }]; rooms: [{ site_id, day, classrooms }]. Returns { [day]: { rent, rooms } }.
 */
export function rentByDay(days = [], venues = [], rooms = []) {
  const map = new Map(rooms.map(r => [`${r.site_id}|${r.day}`, +r.classrooms]));
  const out = {};
  for (const d of days) {
    let rent = 0, n = 0;
    for (const v of venues) {
      if (!(+v.rent_per_day > 0)) continue;
      const c = map.has(`${v.id}|${d}`) ? map.get(`${v.id}|${d}`) : 1;
      rent += c * +v.rent_per_day; n += c;
    }
    out[d] = { rent: pounds(rent), rooms: n };
  }
  return out;
}

/**
 * Franchise fees on a day's revenue: fee % + marketing levy %, with VAT on both.
 * fees: { feePct, levyPct, vatPct } (Setup › Payments). Returns { fee, levy, vat, total }.
 * E.g. £6,888 at 10% + 2% + 20% VAT → 688.80 + 137.76 + 165.31 = 991.87.
 */
export function franchiseFeesOn(revenue, fees = {}) {
  const fee = (+revenue || 0) * (+fees.feePct || 0) / 100, levy = (+revenue || 0) * (+fees.levyPct || 0) / 100;
  const vat = (fee + levy) * (+fees.vatPct || 0) / 100;
  return { fee: pounds(fee), levy: pounds(levy), vat: pounds(vat), total: pounds(fee + levy + vat) };
}

/** The P&L table: one row per day with any of the costs, and the totals. fees: franchise fees (optional, see franchiseFeesOn). */
export function pnlRows(revenue = {}, staff = {}, rent = {}, fees = null, cardFees = {}) {
  const days = [...new Set([...Object.keys(revenue), ...Object.keys(staff), ...Object.keys(rent)])].sort();
  const rows = days.map(day => {
    const r = pounds(revenue[day] || 0), s = pounds(staff[day]?.cost || 0), t = pounds(rent[day]?.rent || 0);
    const f = fees ? franchiseFeesOn(r, fees) : { fee: 0, levy: 0, vat: 0, total: 0 };
    const c = pounds(cardFees[day] || 0);
    return { card: c, day, revenue: r, staff: s, bank: staff[day]?.bank || 0, staffMins: staff[day]?.mins || 0, noRate: staff[day]?.noRate || 0, rent: t, rooms: rent[day]?.rooms || 0,
      fees: f.total, fee: f.fee, levy: f.levy, feesVat: f.vat, profit: pounds(r - s - t - f.total - c) };
  }).filter(x => x.revenue || x.staff || x.rent || x.staffMins);
  const sum = k => pounds(rows.reduce((a, x) => a + x[k], 0));
  // Fees on the period's total (as the franchisor invoices), so the total matches their invoice to the penny.
  const ft = fees ? franchiseFeesOn(sum('revenue'), fees) : { fee: 0, levy: 0, vat: 0, total: 0 };
  return { rows, total: { revenue: sum('revenue'), staff: sum('staff'), bank: sum('bank'), rent: sum('rent'), card: sum('card'), fees: ft.total, fee: ft.fee, levy: ft.levy, feesVat: ft.vat,
    profit: pounds(sum('revenue') - sum('staff') - sum('rent') - ft.total - sum('card')), staffMins: rows.reduce((a, x) => a + x.staffMins, 0), noRate: rows.reduce((a, x) => a + x.noRate, 0) } };
}
