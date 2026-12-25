// P&L tab: for the club picked in the header and a period, revenue (website orders spread over the days booked),
// staff cost (Timesheets' Paid hours × hourly rate) and rent (classrooms × the venue's rent per day, on the days
// with bookings). On days before the club's Timesheets start, staff cost comes from the bank statements instead
// (shared/bankstaff.js, migration 089). Sums in shared/pnl.js (tested); data: migration 080 (sites.rent_per_day, venue_rooms).
import { allRows } from '../shared/allrows.js';
import { remember } from '../shared/keep.js';
import { esc, toast } from '../shared/ui.js';
import { calcEntry, rulesFor, localDate, fmtHours } from '../shared/hours.js';
import { rateOn } from '../shared/payrate.js';
import { revenueByDay, staffCostByDay, rentByDay, pnlRows, cardFeesByDay, daysIn, pnlStart } from '../shared/pnl.js';
import { bankStaffCost, clubBankDays, withBankCost, LOOK_BACK, LOOK_AHEAD } from '../shared/bankstaff.js';
import { clubsLoaded } from '../shared/clubs.js';
import { franchiseFees } from '../shared/org.js';

const gbp = n => `${n < 0 ? '−' : ''}£${Math.abs(+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monthOf = (d = new Date()) => [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
let range = monthOf();
remember('pnl', () => range, v => { range = v; }, { daily: true });

// every booking line of these orders, whatever the day (150 ids at a time, more than 1000 rows if there are)
const linesOf = async (sb, club, ids) => (await Promise.all(Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => allRows(o => sb.from('booking_lines')
  .select('order_id,day,slot,refunded', o).eq('site', club).in('order_id', ids.slice(i * 150, i * 150 + 150)).order('line_id'))))).flat();

// rows for a list of order ids, 150 ids a request, all at once
async function byOrder(ids, q) {
  const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => q(ids.slice(i * 150, i * 150 + 150))));
  const bad = parts.find(p => p.error);
  if (bad) throw bad.error;
  return parts.flatMap(p => p.data || []);
}

const plusDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Bank payments that may be staff costs around the period, or null when there are none, or migration 089 isn't run yet. */
async function bankCosts({ sb, club, staff, allSites }, from, to) {
  const clubs = clubsLoaded.map(c => ({ slug: c.slug, label: c.label || c.name, since: c.details?.since || '' }));
  if (!clubs.some(c => c.slug === club)) return null;
  // a payment after the period can be for work in it; the one before it says where that work starts
  const a = plusDays(from, -LOOK_BACK), b = plusDays(to, LOOK_AHEAD);
  const [tx, days, rules, first] = await Promise.all([
    allRows(o => sb.from('bank_tx').select('id,date,type,description,amount', o).lt('amount', 0).gte('date', a).lte('date', b).order('date').order('id')),
    sb.rpc('club_booked_days', { p_from: plusDays(a, -LOOK_BACK), p_to: b }), sb.from('bank_staff_rules').select('payee,counts,club'),
    sb.from('time_entries').select('actual_start').in('site_id', allSites.filter(s => s.club_slug === club).map(s => s.id)).order('actual_start').limit(1),
  ]);
  const bad = [days, rules, first].find(r => r.error);
  if (bad) { if (/bank_staff_rules|club_booked_days|schema cache/i.test(bad.error.message)) return null; throw bad.error; }
  if (!tx.length) return null;
  const timesheetsFrom = first.data?.[0] ? localDate(first.data[0].actual_start) : null;
  const { payees } = bankStaffCost({ tx, staff, sites: allSites, days: days.data || [], clubs, rules: rules.data || [] });
  return { clubs, payees, timesheetsFrom, ...clubBankDays(payees, club, from, to, timesheetsFrom) };
}

let bankOpen = false;
/** The folded list under the P&L: what each payee was paid, whether it counts as a staff cost, and for which club. */
function bankCard(bank, from, to) {
  if (!bank || (bank.timesheetsFrom && from >= bank.timesheetsFrom)) return '';
  const inPeriod = p => p.payments.filter(x => x.date >= from && x.date <= to);
  const counted = bank.payees.filter(p => p.counts && (bank.byPayee.get(p.key) || inPeriod(p).length)), others = bank.payees.filter(p => !p.counts && inPeriod(p).length);
  if (!counted.length && !others.length) return '';
  const line = p => {
    const seen = p.counts ? [...(bank.paid.get(p.key) || [])] : inPeriod(p), here = bank.byPayee.get(p.key) || 0;
    return `<tr><td><label style="display:flex;gap:8px;align-items:center;margin:0"><input type="checkbox" data-bs="${esc(p.key)}" ${p.counts ? 'checked' : ''} style="width:auto"> <span>${esc(p.label)}</span></label></td>
      <td class="small">${seen.map(x => `${esc(dayName(x.date))} ${gbp(x.amount)}`).join('<br>') || '<span class="muted">all for another club or other dates</span>'}</td>
      <td>${bank.clubs.length > 1 && p.counts ? `<select style="min-width:10em" data-bc="${esc(p.key)}" aria-label="Club for ${esc(p.label)}"><option value="">${p.own.length === 1 ? `Their club (${esc(bank.clubs.find(c => c.slug === p.own[0])?.label || '')})` : 'Shared by bookings'}</option>
        ${bank.clubs.map(c => `<option value="${esc(c.slug)}" ${p.club === c.slug ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>` : ''}</td>
      <td class="num">${p.counts ? gbp(here) : ''}</td></tr>`;
  };
  const head = '<tr><th>Paid to (tick = staff cost)</th><th>Payments</th><th>Club</th><th class="num">In this P&amp;L</th></tr>';
  return `<details class="card" id="bankStaff" ${bankOpen ? 'open' : ''}><summary><b>🏦 Staff pay from the bank: ${gbp(bank.total)}</b></summary>
    <p class="small muted">${bank.timesheetsFrom ? `Timesheets start on ${esc(dayName(bank.timesheetsFrom))} ${bank.timesheetsFrom.slice(0, 4)}: before that, staff cost is` : 'This club has no Timesheets yet, so staff cost is'} what was paid from the bank account.
      Each payment is spread over the days the club was open since that person was last paid, so pay on 1 August for July counts in July. Someone with no single club is shared between the clubs by sessions booked, unless you pick one.
      Changes here apply to all of that payee’s payments.</p>
    <div class="table-wrap"><table>${head}${counted.map(line).join('')}
      <tr><th>Total</th><th></th><th></th><th class="num">${gbp(bank.total)}</th></tr></table></div>
    ${others.length ? `<h3>Other transfers and direct debits (not counted)</h3><p class="small muted">Tick any that are staff costs, e.g. someone who invoices you for their hours. Card purchases aren’t listed.</p>
      <div class="table-wrap"><table>${head}${others.map(line).join('')}</table></div>` : ''}
  </details>`;
}

/** ctx = { sb, view, club, clubLabel, sites (the club's venues), allSites (every club's), staff (everyone, with their hourly rates), rules (pay rules) } */
export async function tabPnl(ctx) {
  const { sb, view, club, clubLabel, sites, staff, rules } = ctx;
  const [from, to] = range;
  const since = clubsLoaded.find(c => c.slug === club)?.details?.since || '', start = pnlStart(from, since);   // nothing before the business ran the club
  view.innerHTML = '<p class="center muted">Working out the P&amp;L…</p>';
  try {
    const siteIds = sites.map(s => s.id);
    const lines = club ? await allRows(o => sb.from('booking_lines').select('order_id,day,slot,refunded', o).eq('site', club).gte('day', start).lte('day', to).order('line_id')) : [];
    const ids = [...new Set(lines.map(l => l.order_id))];
    const [orders, pays, orderLines] = await Promise.all([
      byOrder(ids, some => sb.from('recon_orders').select('order_id,total,refunded,status').eq('site', club).in('order_id', some)),
      byOrder(ids, some => sb.from('pp_payments').select('order_id,subsidies').eq('site', club).in('order_id', some)),
      linesOf(sb, club, ids),
    ]);
    const fromTs = new Date(start + 'T00:00:00').toISOString(), toTs = new Date(new Date(to + 'T00:00:00').getTime() + 864e5).toISOString();
    const entries = siteIds.length ? await allRows(o => sb.from('time_entries').select('id,staff_id,site_id,actual_start,actual_end,paid_mins_override,planned_shifts(*)', o)
      .in('site_id', siteIds).gte('actual_start', fromTs).lt('actual_start', toTs).order('actual_start').order('id')) : [];
    const { data: rooms, error: e3 } = siteIds.length ? await sb.from('venue_rooms').select('site_id,day,classrooms').in('site_id', siteIds).gte('day', start).lte('day', to) : { data: [] };
    if (e3 && !/venue_rooms|schema cache/i.test(e3.message)) throw e3;
    const who = new Map(staff.map(s => [s.id, s]));
    const shifts = entries.filter(e => e.actual_end).map(e => { const day = localDate(e.actual_start), p = who.get(e.staff_id); return { day, paidMins: calcEntry(e, e.planned_shifts, rulesFor(rules, p)).paidMins, rate: rateOn(p, day) }; });
    const bank = await bankCosts(ctx, start, to);
    const revenue = daysIn(revenueByDay(orders, orderLines), start, to);
    const openDays = [...new Set(lines.filter(l => !l.refunded).map(l => l.day))];
    const rent = rentByDay(openDays, sites, rooms || []);
    const ff = franchiseFees();
    const { rows, total } = pnlRows(revenue, bank ? withBankCost(staffCostByDay(shifts), bank.days) : staffCostByDay(shifts), rent, ff, daysIn(cardFeesByDay(pays, orderLines), start, to));
    const noRent = !sites.some(s => +s.rent_per_day > 0);
    const margin = total.revenue ? Math.round(total.profit / total.revenue * 100) : null;
    view.innerHTML = `<div class="card">
      <h2 style="margin-top:0">P&amp;L: ${esc(clubLabel(club) || 'this club')}</h2>
      <div class="toolbar">
        <button id="pPrev">‹</button>
        <label>From<input type="date" id="pFrom" value="${from}"></label>
        <label>To<input type="date" id="pTo" value="${to}"></label>
        <button id="pNext">›</button>
        <button id="pThis">This month</button><button id="pLast">Last month</button><button id="pYear">This year</button>
      </div>
      ${start > from ? `<div class="msg info small">Your business has run this club since ${esc(dayName(since))} ${since.slice(0, 4)}, so nothing before that is counted. Change it on Setup › Business and clubs › Edit club.</div>` : ''}
      <div class="stats">
        <div class="stat"><div class="v">${gbp(total.revenue)}</div><div class="k">Revenue (orders)</div></div>
        <div class="stat"><div class="v">${gbp(total.staff)}</div><div class="k">Staff cost (${total.bank ? `${gbp(total.bank)} from the bank${total.staffMins ? `, ${fmtHours(total.staffMins)} on Timesheets` : ''}` : `${fmtHours(total.staffMins)} paid`})</div></div>
        <div class="stat"><div class="v">${gbp(total.rent)}</div><div class="k">Rent</div></div>
        <div class="stat"><div class="v">${gbp(total.card)}</div><div class="k">PonchoPay fees</div></div>
        <div class="stat" title="Franchise fee ${gbp(total.fee)} + marketing levy ${gbp(total.levy)} + VAT ${gbp(total.feesVat)}"><div class="v">${gbp(total.fees)}</div><div class="k">Franchise fees (${ff.feePct}% + ${ff.levyPct}% levy + VAT)</div></div>
        <div class="stat"><div class="v" style="color:${total.profit < 0 ? '#be123c' : '#15803d'}">${gbp(total.profit)}</div><div class="k">Profit${margin != null ? ` (${margin}%)` : ''}</div></div>
      </div>
      ${total.noRate ? `<div class="msg warn small">${total.noRate} shift${total.noRate === 1 ? '' : 's'} by staff with no hourly rate aren’t costed: add their rate on Employees › double-click the person › Admin.</div>` : ''}
      ${noRent ? '<div class="msg info small">No rent set for this club’s venues: add it on Setup › Business and clubs › venue › Edit (rent per classroom per day).</div>' : ''}
      ${rows.length ? `<div class="table-wrap"><table>
        <tr><th>Day</th><th class="num">Revenue</th><th class="num">Staff cost</th><th class="num">Paid hours</th><th class="num">Rent</th><th class="num">Classrooms</th><th class="num">PonchoPay fees</th><th class="num">Franchise fees</th><th class="num">Profit</th></tr>
        ${rows.map(r => `<tr><td>${esc(dayName(r.day))}</td><td class="num">${gbp(r.revenue)}</td><td class="num">${gbp(r.staff)}${r.bank ? ' <span title="From the bank statements">🏦</span>' : ''}${r.noRate ? ' <span class="pill warn" title="Shifts with no hourly rate">!</span>' : ''}</td>
          <td class="num small">${r.staffMins ? fmtHours(r.staffMins) : ''}</td><td class="num">${r.rent ? gbp(r.rent) : ''}</td><td class="num small">${r.rooms || ''}</td><td class="num">${r.card ? gbp(r.card) : ''}</td><td class="num">${r.fees ? gbp(r.fees) : ''}</td>
          <td class="num"><b style="color:${r.profit < 0 ? '#be123c' : 'inherit'}">${gbp(r.profit)}</b></td></tr>`).join('')}
        <tr><th>Total</th><th class="num">${gbp(total.revenue)}</th><th class="num">${gbp(total.staff)}</th><th class="num">${fmtHours(total.staffMins)}</th><th class="num">${gbp(total.rent)}</th><th></th><th class="num">${gbp(total.card)}</th><th class="num">${gbp(total.fees)}</th><th class="num">${gbp(total.profit)}</th></tr>
      </table></div>` : '<p class="muted">No bookings, shifts or rent in this period.</p>'}
      <p class="small muted">Revenue: each website order’s total (less refunds; cancelled orders left out) spread over the days booked, AM or PM a half and all day a whole.
        Staff cost: Timesheets’ <b>Paid</b> hours × each person’s hourly rate${bank?.days && Object.keys(bank.days).length ? '; 🏦 days are from the bank statements, before Timesheets started' : ''}. Rent: on days with bookings, the Rota’s <b>Classrooms</b> (1 unless changed) × the venue’s rent per classroom per day.
        Franchise fees: ${ff.feePct}% franchise fee + ${ff.levyPct}% marketing levy on the revenue, plus ${ff.vatPct}% VAT on both
        (${gbp(total.fee)} + ${gbp(total.levy)} + ${gbp(total.feesVat)} VAT; set on Setup › Payments). PonchoPay fees: the commission PonchoPay took on each order’s payments (from the PonchoPay sync), spread over the days booked. Holiday pay and other costs aren’t included.</p>
    </div>${bankCard(bank, start, to)}`;
    const $ = id => view.querySelector('#' + id);
    const bd = $('bankStaff'); if (bd) bd.ontoggle = () => { bankOpen = bd.open; };
    const saveRule = async (key, change) => {
      const p = bank.payees.find(x => x.key === key);
      const { error } = await sb.from('bank_staff_rules').upsert({ payee: key, counts: p.counts, club: p.club, ...change, updated_at: new Date().toISOString() }, { onConflict: 'org_id,payee' });
      toast(error ? error.message : 'Saved');
      tabPnl(ctx);
    };
    view.querySelectorAll('[data-bs]').forEach(i => { i.onchange = () => saveRule(i.dataset.bs, { counts: i.checked }); });
    view.querySelectorAll('[data-bc]').forEach(i => { i.onchange = () => saveRule(i.dataset.bc, { club: i.value || null }); });
    const set = r => { range = r; tabPnl(ctx); };
    const shift = n => { const f = new Date(from + 'T12:00:00'); return monthOf(new Date(f.getFullYear(), f.getMonth() + n, 1)); };
    $('pFrom').onchange = $('pTo').onchange = () => { const a = $('pFrom').value, b = $('pTo').value; if (a && b) set(a <= b ? [a, b] : [b, a]); };
    $('pPrev').onclick = () => set(shift(-1)); $('pNext').onclick = () => set(shift(1));
    $('pThis').onclick = () => set(monthOf()); $('pLast').onclick = () => { const n = new Date(); set(monthOf(new Date(n.getFullYear(), n.getMonth() - 1, 1))); };
    $('pYear').onclick = () => { const y = new Date().getFullYear(); set([`${y}-01-01`, `${y}-12-31`]); };
  } catch (e) {
    view.innerHTML = `<div class="card msg bad">${esc(/venue_rooms|rent_per_day|schema cache/i.test(e.message || '') ? 'Run supabase/080_pnl.sql in Supabase first.' : e.message || String(e))}</div>`;
  }
}
