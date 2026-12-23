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

/** The P&L table: one row per day with any of the three, and the totals. */
export function pnlRows(revenue = {}, staff = {}, rent = {}) {
  const days = [...new Set([...Object.keys(revenue), ...Object.keys(staff), ...Object.keys(rent)])].sort();
  const rows = days.map(day => {
    const r = pounds(revenue[day] || 0), s = pounds(staff[day]?.cost || 0), t = pounds(rent[day]?.rent || 0);
    return { day, revenue: r, staff: s, staffMins: staff[day]?.mins || 0, noRate: staff[day]?.noRate || 0, rent: t, rooms: rent[day]?.rooms || 0, profit: pounds(r - s - t) };
  }).filter(x => x.revenue || x.staff || x.rent || x.staffMins);
  const sum = k => pounds(rows.reduce((a, x) => a + x[k], 0));
  return { rows, total: { revenue: sum('revenue'), staff: sum('staff'), rent: sum('rent'), profit: sum('profit'), staffMins: rows.reduce((a, x) => a + x.staffMins, 0), noRate: rows.reduce((a, x) => a + x.noRate, 0) } };
}
