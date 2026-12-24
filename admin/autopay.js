// Payments › AutoPay: reports from childcare providers that pay the club in bulk (Bright Horizons AutoPay).
// Upload the report (.xlsx or .csv): each line (child, day, amount) is kept in table autopay_lines
// (migration 035) and linked to the website order for that child and day, so the order counts as paid,
// and the provider's bank payments are checked against the reports' totals.
// Children's names stay in the database, never in the code.
import { remember } from '../shared/keep.js';
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { parseAutopay, matchAutopay, reportKind, parseComputershare, suggestComputershare, csvRows } from '../shared/autopay.js';

const gbp = n => '£' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtD = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const month = d => new Date(String(d).slice(0, 7) + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let shown = '';   // the report month open
remember('autopayMonth', () => shown || undefined, v => { shown = v; });

/** Every AutoPay line ([] with error until migration 035 is run). */
export async function loadAutopay() {
  const { data, error } = await sb.from('autopay_lines').select('*').order('care_date').order('child').limit(10000);
  return { lines: (data || []).map(l => ({ ...l, amount: +l.amount, rate: l.rate == null ? null : +l.rate })), error };
}

function sheetjs() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = SHEETJS;
    s.onload = () => ok(window.XLSX); s.onerror = () => bad(new Error('Couldn’t load the spreadsheet reader. Check the internet connection.'));
    document.head.append(s);
  });
}
/** The first sheet's rows (arrays of cells). */
export async function readReport(file) {
  const X = await sheetjs();
  const wb = X.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
}

/** Booking lines and orders for the days the lines cover, at one club. */
async function bookingsFor(site, lines) {
  if (!lines.length) return { bl: [], orders: [] };
  const days = lines.map(l => l.care_date).sort();
  const { data: bl, error } = await sb.from('booking_lines').select('order_id,day,child,refunded').eq('site', site).gte('day', days[0]).lte('day', days.at(-1)).limit(10000);
  if (error) throw error;
  const live = (bl || []).filter(b => !b.refunded);
  const ids = [...new Set(live.map(b => b.order_id))];
  const orders = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error: e2 } = await sb.from('recon_orders').select('order_id,number,status,payment_title,parent').eq('site', site).in('order_id', ids.slice(i, i + 150));
    if (e2) throw e2;
    orders.push(...(data || []));
  }
  return { bl: live, orders };
}

/** ctx = { box, dlg, lines, bank, sites, again } */
export function autopayCard(ctx) {
  const { box, lines, bank, sites } = ctx;
  const months = [...new Set(lines.map(l => l.care_date.slice(0, 7)))].sort().reverse();
  if (!months.includes(shown)) shown = months[0] || '';
  const bh = (bank || []).filter(t => t.amount > 0 && /bright ?horizons|computershare|comp ?voucher/i.test(t.description)).sort((a, b) => a.date.localeCompare(b.date));
  const total = lines.reduce((a, l) => a + l.amount, 0), paidIn = bh.reduce((a, t) => a + t.amount, 0);
  const unlinked = lines.filter(l => l.order_id == null);
  const cur = lines.filter(l => l.care_date.startsWith(shown));
  box.innerHTML = `
    <div class="stats">
      <div class="stat"><div class="v">${gbp(total)}</div><div class="k">In AutoPay reports (${lines.length} lines)</div></div>
      <div class="stat"><div class="v">${gbp(paidIn)}</div><div class="k">Bright Horizons / Computershare payments in the bank (${bh.length})</div></div>
      <div class="stat"><div class="v" style="${Math.abs(paidIn - total) > 0.01 ? 'color:#b45309' : ''}">${gbp(paidIn - total)}</div><div class="k">${paidIn >= total ? 'Paid in, not in a report yet' : 'In reports, not paid in yet'}</div></div>
      <div class="stat"><div class="v" style="${unlinked.length ? 'color:#be123c' : ''}">${unlinked.length}</div><div class="k">Lines with no order</div></div>
    </div>
    <div class="toolbar">
      <label>Club<select id="apSite">${Object.entries(sites).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="btn primary" style="cursor:pointer" title="A Bright Horizons AutoPay report, or a Computershare payment history (.csv)">⬆ Upload AutoPay report / Computershare payments<input type="file" id="apFile" accept=".xlsx,.xls,.csv" hidden></label>
      ${months.length ? `<label>Month<select id="apMonth">${months.map(m => `<option value="${m}" ${m === shown ? 'selected' : ''}>${esc(month(m))}</option>`).join('')}</select></label>` : ''}
    </div>
    <p class="small muted">Bright Horizons sends a monthly AutoPay report of the days it pays for. Upload it here: each line is linked to the child’s booking for that day and the order then counts as paid by Bright Horizons.
      <b>Computershare vouchers:</b> upload the <i>Payment History</i> CSV from Computershare’s site. Each payment is linked to the voucher order with the same total when exactly one fits; otherwise press <b>Link order</b>. Uploading the same file again changes nothing.</p>
    ${cur.length ? `<h3>${esc(month(shown))}: ${gbp(cur.reduce((a, l) => a + l.amount, 0))} · ${cur.length} line${cur.length === 1 ? '' : 's'}</h3>
      <div class="table-wrap"><table>
        <tr><th>Day</th><th>Child</th><th>Reservation / advice no.</th><th>Unit</th><th>Amount</th><th>Order</th><th></th></tr>
        ${cur.map(l => `<tr><td class="small" style="white-space:nowrap">${fmtD(l.care_date)}</td><td class="small"><b>${esc(l.child || (/computershare/i.test(l.provider) ? 'Computershare voucher payment' : ''))}</b><div class="muted">${esc(sites[l.site] || l.site)}</div></td>
          <td class="small">${esc(l.reservation)}</td><td class="small">${esc(l.unit || '')}</td><td>${gbp(l.amount)}</td>
          <td class="small">${l.order_id != null ? `<b>#${esc(l.order_number || l.order_id)}</b>${l.linked_by === 'admin' ? ' <span class="muted">(by hand)</span>' : ''}` : '<span class="pill bad">No booking found</span>'}</td>
          <td><button class="small" data-link="${l.id}">${l.order_id != null ? 'Change' : 'Link order'}</button></td></tr>`).join('')}
      </table></div>` : '<p class="muted">No AutoPay reports yet.</p>'}
    ${bh.length ? `<details><summary class="small">Bright Horizons / Computershare payments in the bank (${bh.length})</summary><div class="table-wrap"><table>
      ${bh.map(t => `<tr><td class="small">${fmtD(t.date)}</td><td class="small">${esc(t.description)}</td><td>${gbp(t.amount)}</td></tr>`).join('')}</table></div></details>` : ''}`;

  const $ = id => box.querySelector('#' + id);
  const file = $('apFile');
  const guess = Object.entries(sites).find(([, v]) => ctx.lastFile && ctx.lastFile.toLowerCase().includes(v.toLowerCase()));
  if (guess) $('apSite').value = guess[0];
  if ($('apMonth')) $('apMonth').onchange = () => { shown = $('apMonth').value; autopayCard(ctx); };
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    const named = Object.entries(sites).find(([, v]) => f.name.toLowerCase().includes(v.toLowerCase()));
    const site = named ? named[0] : $('apSite').value;
    try { await importDialog(ctx, f, site); } catch (e) { toast(e.message); }
    file.value = '';
  };
  box.querySelectorAll('[data-link]').forEach(b => b.onclick = () => linkDialog(ctx, lines.find(l => l.id === b.dataset.link)));
}

// Computershare's voucher Payment History: one line per payment, linked to the one voucher order with that total
async function computershareDialog(ctx, f, site, rows) {
  const { dlg, sites } = ctx;
  const parsed = parseComputershare(rows);
  if (!parsed.length) throw new Error('No payments found in this file.');
  const days = parsed.map(l => l.care_date).sort();
  const from = new Date(new Date(days[0] + 'T12:00:00Z').getTime() - 120 * 864e5).toISOString();
  const { data: orders, error } = await sb.from('recon_orders').select('order_id,number,status,total,created_at,payment_title').eq('site', site).gte('created_at', from).limit(5000);
  if (error) throw error;
  const lines = parsed.map(l => ({ ...l, ...(suggestComputershare(l, (orders || []).map(o => ({ ...o, total: +o.total }))) || { order_id: null, order_number: null }) }));
  const have = new Set(ctx.lines.map(l => [l.provider, l.reservation, l.child, l.care_date].join('|')));
  const isNew = l => !have.has(['Computershare', l.reservation, '', l.care_date].join('|'));
  const nNew = lines.filter(isNew).length;
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form method="dialog"><h3>Computershare voucher payments</h3>
    <p class="small"><b>${esc(f.name)}</b><br>${lines.length} payment${lines.length === 1 ? '' : 's'} · ${gbp(lines.reduce((a, l) => a + l.amount, 0))} · ${esc(sites[site] || site)} · order found for ${lines.filter(l => l.order_id != null).length}
      ${lines.some(l => !isNew(l)) ? `<br><span class="muted">${lines.filter(l => !isNew(l)).length} already saved (they stay as they are)</span>` : ''}</p>
    <div class="table-wrap" style="max-height:55vh"><table>
      <tr><th>Paid</th><th>Advice no.</th><th>Amount</th><th>Order</th></tr>
      ${lines.map(l => `<tr${isNew(l) ? '' : ' class="muted"'}><td class="small" style="white-space:nowrap">${fmtD(l.care_date)}</td><td class="small">${esc(l.reservation)}</td><td>${gbp(l.amount)}</td>
        <td class="small">${l.order_id != null ? '#' + esc(l.order_number) : '<span class="pill warn">Link it after saving</span>'}</td></tr>`).join('')}
    </table></div>
    <p class="small muted">The file’s bank sort code and account number are not saved.</p>
    <div class="actions" style="margin-top:.8rem"><button value="cancel">Cancel</button><button id="apSave" class="primary" value="default">Save ${nNew} payment${nNew === 1 ? '' : 's'}</button></div></form>`;
  dlg.querySelector('#apSave').onclick = async e => {
    e.preventDefault();
    const out = lines.filter(isNew).map(l => ({ site, provider: 'Computershare', report: f.name, reservation: l.reservation, child: '', care_date: l.care_date,
      unit: l.unit, rate: null, amount: l.amount, order_id: l.order_id, order_number: l.order_number, linked_by: 'auto' }));
    if (out.length) {
      const { error: e2 } = await sb.from('autopay_lines').upsert(out, { onConflict: 'org_id,provider,reservation,child,care_date', ignoreDuplicates: true });
      if (e2) { toast(e2.message); return; }
    }
    dlg.close(); toast(`Saved ${out.length} Computershare payment${out.length === 1 ? '' : 's'}`);
    shown = lines[0].care_date.slice(0, 7);
    ctx.again();
  };
  dlg.showModal();
}

async function importDialog(ctx, f, site) {
  const { dlg, sites } = ctx;
  if (/\.csv$/i.test(f.name)) { const plain = csvRows(await f.text()); if (reportKind(plain) === 'computershare') return computershareDialog(ctx, f, site, plain); }
  const rows = await readReport(f);
  const parsed = parseAutopay(rows);
  if (!parsed.length) throw new Error('No lines found in this report.');
  const { bl, orders } = await bookingsFor(site, parsed);
  const lines = matchAutopay(parsed, bl, orders);
  const have = new Set(ctx.lines.map(l => [l.provider, l.reservation, l.child, l.care_date].join('|')));
  const isNew = l => !have.has(['Bright Horizons', l.reservation, l.child, l.care_date].join('|'));
  const found = lines.filter(l => l.order_id != null).length;
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form method="dialog"><h3>Bright Horizons AutoPay report</h3>
    <p class="small"><b>${esc(f.name)}</b><br>${lines.length} lines · ${gbp(lines.reduce((a, l) => a + l.amount, 0))} · ${esc(sites[site] || site)} · booking found for ${found} of ${lines.length}
      ${lines.some(l => !isNew(l)) ? `<br><span class="muted">${lines.filter(l => !isNew(l)).length} already saved (they stay as they are)</span>` : ''}</p>
    <div class="table-wrap" style="max-height:55vh"><table>
      <tr><th>Day</th><th>Child</th><th>Amount</th><th>Order</th></tr>
      ${lines.map(l => `<tr${isNew(l) ? '' : ' class="muted"'}><td class="small" style="white-space:nowrap">${fmtD(l.care_date)}</td><td class="small">${esc(l.child)}</td><td>${gbp(l.amount)}</td>
        <td class="small">${l.order_id != null ? '#' + esc(l.order_number) : '<span class="pill bad">No booking found</span>'}</td></tr>`).join('')}
    </table></div>
    <div class="actions" style="margin-top:.8rem"><button value="cancel">Cancel</button><button id="apSave" class="primary" value="default">Save ${lines.filter(isNew).length} line${lines.filter(isNew).length === 1 ? '' : 's'}</button></div></form>`;
  dlg.querySelector('#apSave').onclick = async e => {
    e.preventDefault();
    const rows = lines.filter(isNew).map(l => ({ site, provider: 'Bright Horizons', report: f.name, reservation: l.reservation, child: l.child, care_date: l.care_date,
      unit: l.unit, rate: l.rate, amount: l.amount, order_id: l.order_id, order_number: l.order_number, linked_by: 'auto' }));
    if (rows.length) {
      const { error } = await sb.from('autopay_lines').upsert(rows, { onConflict: 'org_id,provider,reservation,child,care_date', ignoreDuplicates: true });
      if (error) { toast(error.message); return; }
    }
    dlg.close(); toast(`Saved ${rows.length} AutoPay line${rows.length === 1 ? '' : 's'}`);
    shown = lines[0].care_date.slice(0, 7);
    ctx.again();
  };
  dlg.showModal();
}

function linkDialog(ctx, l) {
  const { dlg } = ctx;
  dlg.innerHTML = `<form method="dialog"><h3>Link to an order</h3>
    <p class="small"><b>${esc(l.child || `${l.provider} payment ${l.reservation}`)}</b> · ${fmtD(l.care_date)} · ${gbp(l.amount)}</p>
    <label>Website order number<input id="apNum" inputmode="numeric" value="${esc(l.order_number || '')}" placeholder="e.g. 2363"></label>
    <p class="small muted">Leave it empty to unlink. The order then counts as paid by ${esc(l.provider || 'Bright Horizons')} for this amount.</p>
    <div class="actions"><button value="cancel">Cancel</button><button id="apOk" class="primary" value="default">Save</button></div></form>`;
  dlg.querySelector('#apOk').onclick = async e => {
    e.preventDefault();
    const num = dlg.querySelector('#apNum').value.trim().replace(/^#/, '');
    let upd = { order_id: null, order_number: null, linked_by: 'admin' };
    if (num) {
      const { data } = await sb.from('recon_orders').select('order_id,number').eq('site', l.site).eq('number', num).maybeSingle();
      if (!data) { toast(`No order #${num} at this club`); return; }
      upd = { order_id: data.order_id, order_number: String(data.number), linked_by: 'admin' };
    }
    const { error } = await sb.from('autopay_lines').update(upd).eq('id', l.id);
    if (error) { toast(error.message); return; }
    dlg.close(); ctx.again();
  };
  dlg.showModal();
}
