// P&L tab: for the club picked in the header and a period, revenue (website orders spread over the days booked),
// staff cost (Timesheets' Paid hours × hourly rate) and rent (classrooms × the venue's rent per day, on the days
// with bookings). Sums in shared/pnl.js (tested); data: migration 080 (sites.rent_per_day, venue_rooms).
import { remember } from '../shared/keep.js';
import { esc } from '../shared/ui.js';
import { calcEntry, localDate, fmtHours } from '../shared/hours.js';
import { revenueByDay, staffCostByDay, rentByDay, pnlRows, cardFeesByDay } from '../shared/pnl.js';
import { franchiseFees } from '../shared/org.js';

const gbp = n => `${n < 0 ? '−' : ''}£${Math.abs(+n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monthOf = (d = new Date()) => [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
let range = monthOf();
remember('pnl', () => range, v => { range = v; }, { daily: true });

async function all(q) {   // every row (pages of 1000)
  let out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out = out.concat(data || []);
    if (!data || data.length < 1000) return out;
  }
}

/** ctx = { sb, view, club, clubLabel, sites (the club's venues), staff (everyone, with hourly_rate), rules (pay rules) } */
export async function tabPnl(ctx) {
  const { sb, view, club, clubLabel, sites, staff, rules } = ctx;
  const [from, to] = range;
  view.innerHTML = '<p class="center muted">Working out the P&amp;L…</p>';
  try {
    const siteIds = sites.map(s => s.id);
    const lines = club ? await all(() => sb.from('booking_lines').select('order_id,day,slot,refunded').eq('site', club).gte('day', from).lte('day', to)) : [];
    const ids = [...new Set(lines.map(l => l.order_id))];
    const orders = [];
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await sb.from('recon_orders').select('order_id,total,refunded,status').eq('site', club).in('order_id', ids.slice(i, i + 150));
      if (error) throw error;
      orders.push(...(data || []));
    }
    const pays = [];
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await sb.from('pp_payments').select('order_id,subsidies').eq('site', club).in('order_id', ids.slice(i, i + 150));
      if (error) throw error;
      pays.push(...(data || []));
    }
    const fromTs = new Date(from + 'T00:00:00').toISOString(), toTs = new Date(new Date(to + 'T00:00:00').getTime() + 864e5).toISOString();
    const entries = siteIds.length ? await all(() => sb.from('time_entries').select('id,staff_id,site_id,actual_start,actual_end,paid_mins_override,planned_shifts(*)')
      .in('site_id', siteIds).gte('actual_start', fromTs).lt('actual_start', toTs).order('actual_start')) : [];
    const { data: rooms, error: e3 } = siteIds.length ? await sb.from('venue_rooms').select('site_id,day,classrooms').in('site_id', siteIds).gte('day', from).lte('day', to) : { data: [] };
    if (e3 && !/venue_rooms|schema cache/i.test(e3.message)) throw e3;
    const rate = new Map(staff.map(s => [s.id, s.hourly_rate]));
    const shifts = entries.filter(e => e.actual_end).map(e => ({ day: localDate(e.actual_start), paidMins: calcEntry(e, e.planned_shifts, rules).paidMins, rate: rate.get(e.staff_id) }));
    const revenue = revenueByDay(orders, lines);
    const openDays = [...new Set(lines.filter(l => !l.refunded).map(l => l.day))];
    const rent = rentByDay(openDays, sites, rooms || []);
    const ff = franchiseFees();
    const { rows, total } = pnlRows(revenue, staffCostByDay(shifts), rent, ff, cardFeesByDay(pays, lines));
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
      <div class="stats">
        <div class="stat"><div class="v">${gbp(total.revenue)}</div><div class="k">Revenue (orders)</div></div>
        <div class="stat"><div class="v">${gbp(total.staff)}</div><div class="k">Staff cost (${fmtHours(total.staffMins)} paid)</div></div>
        <div class="stat"><div class="v">${gbp(total.rent)}</div><div class="k">Rent</div></div>
        <div class="stat"><div class="v">${gbp(total.card)}</div><div class="k">PonchoPay fees</div></div>
        <div class="stat" title="Franchise fee ${gbp(total.fee)} + marketing levy ${gbp(total.levy)} + VAT ${gbp(total.feesVat)}"><div class="v">${gbp(total.fees)}</div><div class="k">Franchise fees (${ff.feePct}% + ${ff.levyPct}% levy + VAT)</div></div>
        <div class="stat"><div class="v" style="color:${total.profit < 0 ? '#be123c' : '#15803d'}">${gbp(total.profit)}</div><div class="k">Profit${margin != null ? ` (${margin}%)` : ''}</div></div>
      </div>
      ${total.noRate ? `<div class="msg warn small">${total.noRate} shift${total.noRate === 1 ? '' : 's'} by staff with no hourly rate aren’t costed: add their rate on Employees › double-click the person › Admin.</div>` : ''}
      ${noRent ? '<div class="msg info small">No rent set for this club’s venues: add it on Setup › Business and clubs › venue › Edit (rent per classroom per day).</div>' : ''}
      ${rows.length ? `<div class="table-wrap"><table>
        <tr><th>Day</th><th class="num">Revenue</th><th class="num">Staff cost</th><th class="num">Paid hours</th><th class="num">Rent</th><th class="num">Classrooms</th><th class="num">PonchoPay fees</th><th class="num">Franchise fees</th><th class="num">Profit</th></tr>
        ${rows.map(r => `<tr><td>${esc(dayName(r.day))}</td><td class="num">${gbp(r.revenue)}</td><td class="num">${gbp(r.staff)}${r.noRate ? ' <span class="pill warn" title="Shifts with no hourly rate">!</span>' : ''}</td>
          <td class="num small">${r.staffMins ? fmtHours(r.staffMins) : ''}</td><td class="num">${r.rent ? gbp(r.rent) : ''}</td><td class="num small">${r.rooms || ''}</td><td class="num">${r.card ? gbp(r.card) : ''}</td><td class="num">${r.fees ? gbp(r.fees) : ''}</td>
          <td class="num"><b style="color:${r.profit < 0 ? '#be123c' : 'inherit'}">${gbp(r.profit)}</b></td></tr>`).join('')}
        <tr><th>Total</th><th class="num">${gbp(total.revenue)}</th><th class="num">${gbp(total.staff)}</th><th class="num">${fmtHours(total.staffMins)}</th><th class="num">${gbp(total.rent)}</th><th></th><th class="num">${gbp(total.card)}</th><th class="num">${gbp(total.fees)}</th><th class="num">${gbp(total.profit)}</th></tr>
      </table></div>` : '<p class="muted">No bookings, shifts or rent in this period.</p>'}
      <p class="small muted">Revenue: each website order’s total (less refunds; cancelled orders left out) spread over the days booked, AM or PM a half and all day a whole.
        Staff cost: Timesheets’ <b>Paid</b> hours × each person’s hourly rate. Rent: on days with bookings, the Rota’s <b>Classrooms</b> (1 unless changed) × the venue’s rent per classroom per day.
        Franchise fees: ${ff.feePct}% franchise fee + ${ff.levyPct}% marketing levy on the revenue, plus ${ff.vatPct}% VAT on both
        (${gbp(total.fee)} + ${gbp(total.levy)} + ${gbp(total.feesVat)} VAT; set on Setup › Payments). PonchoPay fees: the commission PonchoPay took on each order’s payments (from the PonchoPay sync), spread over the days booked. Holiday pay and other costs aren’t included.</p>
    </div>`;
    const $ = id => view.querySelector('#' + id);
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
