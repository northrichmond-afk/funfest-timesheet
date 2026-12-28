// A let home's shared bills (d.homes): each month's energy and water, split between its tenants. Pure; tested. Names are data, never here.
// home: {name, energy: {name, match}, water: {name, match}, tenants: [{name, pct, match?, own?: true when the owner pays it}],
//        months: [{month: 'YYYY-MM', energy?, water?, parts?: [{name, pct}] when the split was different then}]}
// A month's energy is the bill that comes near its end (typed or read from the bill) and is taken from the bank the month after;
// its water is that month's own payment. What isn't in the record is taken from the bank when it's there.
import { key } from './importer.js';

const next = (ym, n = 1) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const pence = v => Math.round(v * 100);
const share = (total, pct) => Math.round(pence(total) * pct / 100 + 1e-6) / 100;
const has = (t, match) => String(match || '').split('|').map(key).some(w => w && key(t.text).includes(w));

/** Every month from the first in the record to the bank's latest, oldest first: {month, energy, water, energyFrom, waterFrom:
 *  'record' | 'bank' | 'expected' | null, total, ready, parts: [{name, pct, amount, tracked, paid: the day it came in, or null}]}.
 *  ready: both bills are known, so the amounts can be sent. Water not taken yet is expected to be the same as the month before. */
export function homeMonths(d, home) {
  const bank = d.accounts.find(a => a.kind === 'bank'), out = [], saved = new Map(home.months.map(m => [m.month, m])), used = new Set();
  const inMonth = (ym, match) => bank.tx.filter(t => t.amount < 0 && t.date.startsWith(ym) && has(t, match));
  const last = [bank.date.slice(0, 7), home.months.at(-1).month].sort().at(-1);
  let water = null;
  for (let ym = home.months[0].month; ym <= last; ym = next(ym)) {
    const m = saved.get(ym) || {}, row = { month: ym, energy: m.energy ?? null, water: m.water ?? null, energyFrom: m.energy == null ? null : 'record', waterFrom: m.water == null ? null : 'record' };
    if (row.energy === null) {           // it can be taken in two goes
      const p = inMonth(next(ym), home.energy.match);
      if (p.length) { row.energy = -p.reduce((a, t) => a + pence(t.amount), 0) / 100; row.energyFrom = 'bank'; }
    }
    if (row.water === null) {       // another home can have the same water company: the payment nearest to this one's last
      const p = inMonth(ym, home.water.match).sort((a, b) => water === null ? 0 : Math.abs(-a.amount - water) - Math.abs(-b.amount - water))[0];
      if (p) { row.water = -p.amount; row.waterFrom = 'bank'; } else if (water !== null) { row.water = water; row.waterFrom = 'expected'; }
    }
    if (row.water !== null) water = row.water;
    row.total = (pence(row.energy || 0) + pence(row.water || 0)) / 100;
    row.ready = row.energy !== null && row.water !== null && row.waterFrom !== 'expected';
    row.parts = (m.parts || home.tenants).map(p => {
      const amount = share(row.total, p.pct), match = home.tenants.find(t => t.name === p.name)?.match;
      const t = row.ready && match ? bank.tx.find(t => !used.has(t) && t.date >= `${ym}-20` && t.date < `${next(ym, 2)}-01` && Math.abs(pence(t.amount) - pence(amount)) <= 1 && has(t, match)) : null;
      if (t) used.add(t);
      return { name: p.name, pct: p.pct, amount, own: !!home.tenants.find(t => t.name === p.name)?.own, tracked: !!match, paid: t?.date || null };
    });
    out.push(row);
  }
  return out;
}

/** The months homeMonths gives, carried on to `until`: a bill not in yet is expected to be the same month's last year (the closest
 *  guess for energy, which follows the seasons), else the latest one; water stays as it was. energyFrom then says 'last year' / 'latest'. */
export function homeAhead(d, home, until) {
  const rows = new Map(homeMonths(d, home).map(r => [r.month, r])), out = [];
  let energy = null, water = null;
  for (let ym = home.months[0].month; ym <= until || rows.has(ym); ym = next(ym)) {
    let r = rows.get(ym);
    if (!r?.ready) {
      const year = r?.energy == null ? rows.get(next(ym, -12))?.energy ?? null : null, e = r?.energy ?? year ?? energy, w = r?.water ?? water;
      const total = (pence(e || 0) + pence(w || 0)) / 100, split = r?.parts || home.tenants;
      r = { month: ym, energy: e, water: w, energyFrom: r?.energyFrom || (year !== null ? 'last year' : 'latest'), waterFrom: r?.waterFrom || 'expected', total, ready: false,
        parts: split.map(p => ({ name: p.name, pct: p.pct, amount: share(total, p.pct), own: !!home.tenants.find(t => t.name === p.name)?.own, tracked: !!home.tenants.find(t => t.name === p.name)?.match, paid: null })) };
    }
    if (r.energy !== null) energy = r.energy;
    if (r.water !== null) water = r.water;
    out.push(r);
  }
  return out;
}

/** The monthly payment that a home's bills decide, or null: {home, tenant} for a tenant's share coming in, {home} for its energy bill going out. */
export function homeOf(d, plan) {
  if (plan.every !== 'month') return null;
  const words = m => String(m || '').split('|').map(key).filter(w => w.length >= 4), a = words(plan.match), same = m => words(m).some(w => a.some(x => x.includes(w) || w.includes(x)));
  for (const home of d.homes || []) {
    if (plan.amount < 0) { if (same(home.energy.match)) return { home }; continue; }
    const tenant = home.tenants.find(t => t.match && same(t.match));
    if (tenant) return { home, tenant };
  }
  return null;
}
/** What that payment is in month ym, and why: {amount, basis}. A month's bills are paid early in the month after (from the 20th, that month's own). */
export function homePayment(link, rows, ym, day) {
  const r = rows.find(x => x.month === (day >= 20 ? ym : next(ym, -1))), name = m => new Date(`${m}-01`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const part = link.tenant && r?.parts.find(p => p.name === link.tenant.name), amount = link.tenant ? part?.amount : r?.energy == null ? null : -r.energy;
  if (amount == null) return null;
  const guess = r.energyFrom === 'last year' ? `, expected as ${name(next(r.month, -12))}` : r.energyFrom === 'latest' ? ', expected as the latest bill' : '';
  return { amount, basis: `${link.tenant ? `${part.pct}% of ${link.home.name}'s bills` : `${link.home.name}'s bill`} for ${name(r.month)}${guess}` };
}

/** The home with one month's figures set. bills: {energy, water}; null takes one off the record, so the bank's is used. */
export function setMonth(home, month, bills) {
  const n = structuredClone(home); let m = n.months.find(x => x.month === month);
  if (!m) { m = { month }; n.months.push(m); n.months.sort((a, b) => a.month < b.month ? -1 : 1); }
  for (const k of ['energy', 'water']) if (k in bills) { if (bills[k] === null) delete m[k]; else m[k] = bills[k]; }
  return n;
}

/** The home with new shares (pcts, in the tenants' order) from one month on. The months before keep the split they were billed at. */
export function setSplit(d, home, pcts, from) {
  let n = structuredClone(home);
  for (const r of homeMonths(d, home)) if (r.month < from) {
    if (!n.months.some(m => m.month === r.month)) n = setMonth(n, r.month, {});
    n.months.find(m => m.month === r.month).parts ||= home.tenants.map(({ name, pct }) => ({ name, pct }));
  }
  for (const m of n.months) if (m.month >= from) delete m.parts;
  n.tenants.forEach((t, i) => { t.pct = pcts[i]; });
  return n;
}
/** What's wrong with shares someone typed, or ''. */
export function splitWrong(pcts) {
  if (pcts.some(p => !Number.isFinite(p) || p < 0)) return 'Type a number for each tenant, like 30.';
  const sum = Math.round(pcts.reduce((a, p) => a + p, 0) * 100) / 100;
  return sum === 100 ? '' : `The shares add up to ${sum}%. They need to make 100%.`;
}

/** What to send a tenant. */
export function billMessage(home, row, part) {
  const gbp = v => `£${v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const month = new Date(`${row.month}-01`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  return `${home.name} bills for ${month}\n${home.energy.name}: ${gbp(row.energy)}\n${home.water.name}: ${gbp(row.water)}\nTotal: ${gbp(row.total)}\n\nYour share (${part.pct}%): ${gbp(part.amount)}`;
}

/** What's wrong with the homes, or ''. */
export function homesWrong(homes) {
  const amount = v => v === undefined || (typeof v === 'number' && v >= 0), split = l => Array.isArray(l) && l.length && l.every(t => t.name && t.pct >= 0) && Math.abs(l.reduce((a, t) => a + t.pct, 0) - 100) < 0.01;
  const ok = h => h.name && key(h.energy?.match).length >= 3 && key(h.water?.match).length >= 3 && h.energy.name && h.water.name && split(h.tenants) && h.months?.length
    && h.months.every((m, i) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) && (!i || m.month > h.months[i - 1].month) && amount(m.energy) && amount(m.water) && (!m.parts || split(m.parts)));
  return homes === undefined || (Array.isArray(homes) && homes.every(ok)) ? '' : 'A home\'s bills are incomplete.';
}
