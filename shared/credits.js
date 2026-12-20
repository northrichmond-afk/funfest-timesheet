// Credit given to parents (Payments › Credits). Pure functions, unit-tested in tests/credits.test.js.
// Entries (table parent_credits): kind 'given' adds, 'used' and 'cancelled' take away. Credit is in £ and/or days.
// Rows still waiting to be checked (review = true) don't count.

const r2 = n => Math.round((+n || 0) * 100) / 100;
export const emailKey = e => String(e || '').trim().toLowerCase();

/** £ value of a 'used' entry: its £ plus its days at the day value they were used at. */
export const usedValue = e => r2((+e.gbp || 0) + (+e.days || 0) * (+e.day_value || 0));

/** One balance per parent (by email): { email, name, children, gbp, days, lastGiven, entries }, most recently given first. */
export function balances(entries = []) {
  const map = new Map();
  for (const e of entries) {
    if (e.review) continue;
    const k = emailKey(e.parent_email);
    if (!k) continue;
    const b = map.get(k) || { email: k, name: '', children: '', gbp: 0, days: 0, lastGiven: null, entries: [] };
    const sign = e.kind === 'given' ? 1 : -1;
    b.gbp = r2(b.gbp + sign * (+e.gbp || 0));
    b.days = r2(b.days + sign * (+e.days || 0));
    if (e.parent_name) b.name = e.parent_name;
    if (e.children) b.children = e.children;
    if (e.kind === 'given' && (!b.lastGiven || e.given_on > b.lastGiven)) b.lastGiven = e.given_on;
    b.entries.push(e);
    map.set(k, b);
  }
  for (const b of map.values()) b.entries.sort((a, z) => String(z.given_on || z.created_at).localeCompare(String(a.given_on || a.created_at)));
  return [...map.values()].sort((a, z) => String(z.lastGiven || '').localeCompare(String(a.lastGiven || '')) || a.email.localeCompare(z.email));
}

/** Credit used against each order: [{ site, order_id, amount, entries }] for the reconciliation. */
export function creditUses(entries = []) {
  const map = new Map();
  for (const e of entries) {
    if (e.review || e.kind !== 'used' || !e.site || e.order_id == null) continue;
    const k = `${e.site}|${e.order_id}`;
    const u = map.get(k) || { site: e.site, order_id: +e.order_id, amount: 0, entries: [] };
    u.amount = r2(u.amount + usedValue(e));
    u.entries.push(e);
    map.set(k, u);
  }
  return [...map.values()];
}

/**
 * What to take from a parent's credit for an order still owing `owed` £: £ credit first, then whole days
 * at `dayValue` (the last day only up to what is owed). Returns { gbp, days, dayValue, total }.
 */
export function suggestUse(balance, owed, dayValue) {
  owed = r2(Math.max(0, owed));
  const gbp = r2(Math.min(Math.max(0, balance?.gbp || 0), owed));
  let rest = r2(owed - gbp), days = 0, value = +dayValue || 0;
  const have = Math.max(0, balance?.days || 0);
  if (rest > 0 && have > 0 && value > 0) {
    days = Math.min(have, Math.ceil(rest / value - 1e-9));
    if (days * value > rest) value = r2(rest / days);   // the last day only covers what is still owed
  }
  return { gbp, days, dayValue: value, total: r2(gbp + days * value) };
}

/** Credit described in words: "£25.00 and 2 days", "3 days", "£10.00", or "none". */
export function creditText({ gbp = 0, days = 0 } = {}) {
  const parts = [];
  if (Math.abs(gbp) >= 0.005) parts.push(`${gbp < 0 ? '−' : ''}£${Math.abs(gbp).toFixed(2)}`);
  if (Math.abs(days) >= 0.005) parts.push(`${days < 0 ? '−' : ''}${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`);
  return parts.join(' and ') || 'none';
}

const nameKey = n => String(n || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/**
 * The credit balance for an order's parent: by their booking email, or else by the parent's name
 * (only when exactly one parent with credit has that name). Returns null if they have no credit left.
 */
export function creditForOrder(order, list = []) {
  const has = b => b && (b.gbp > 0.004 || b.days > 0.004);
  const byEmail = list.find(b => b.email === emailKey(order?.email));
  if (has(byEmail)) return byEmail;
  const n = nameKey(order?.parent);
  if (!n) return null;
  const byName = list.filter(b => has(b) && nameKey(b.name) === n);
  return byName.length === 1 ? byName[0] : null;
}

/** Days booked on an order, for a cancellation credit: each AM or PM session is half a day (refunded lines left out). */
export function orderCreditDays(lines = []) {
  const seen = new Set();
  for (const l of lines) if (!l.refunded) seen.add(`${String(l.child || l.child_id || '').toLowerCase().trim()}|${l.day}|${String(l.slot || '').toUpperCase()}`);
  return seen.size / 2;
}

/** Credit already given for this order (the 'given' rows saved against it, less any cancelled). */
export function creditGivenForOrder(entries = [], site, orderId) {
  const rows = entries.filter(e => e.kind === 'given' && !e.review && e.site === site && +e.order_id === +orderId);
  return rows.length ? { gbp: rows.reduce((a, e) => a + (+e.gbp || 0), 0), days: rows.reduce((a, e) => a + (+e.days || 0), 0), rows } : null;
}
