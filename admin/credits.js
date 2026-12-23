// Payments › Credits: credit given to parents (£ and/or days), each parent's balance and history,
// credits found in the sent emails waiting to be checked, and using credit against an order.
// Data: table parent_credits (migration 030). Parents' details stay in the database, never in the code.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { balances, suggestUse, creditText, usedValue, emailKey, creditForOrder, orderCreditDays } from '../shared/credits.js';

const gbp = n => `£${(+n || 0).toFixed(2)}`;
const fmtD = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const KIND = { given: 'Given', used: 'Used', cancelled: 'Cancelled' };
let search = '';

/** Load every credit entry ([] if the table isn't set up yet, with error). */
export async function loadCredits() {
  const { data, error } = await sb.from('parent_credits').select('*').order('given_on', { ascending: false }).order('created_at', { ascending: false }).limit(5000);
  return { entries: data || [], error };
}

/** ctx = { box, dlg, me, entries, orders, settings, sites, again } */
export function creditsCard(ctx) {
  const { box, entries, settings } = ctx;
  const list = balances(entries);
  const review = entries.filter(e => e.review);
  const q = search.trim().toLowerCase();
  const shown = list.filter(b => !q || [b.email, b.name, b.children].join(' ').toLowerCase().includes(q));
  const totals = list.reduce((a, b) => ({ gbp: a.gbp + Math.max(0, b.gbp), days: a.days + Math.max(0, b.days) }), { gbp: 0, days: 0 });
  box.innerHTML = `
    <div class="stats">
      <div class="stat"><div class="v">${list.filter(b => b.gbp > 0.004 || b.days > 0.004).length}</div><div class="k">Parents with credit</div></div>
      <div class="stat"><div class="v">${gbp(totals.gbp)}</div><div class="k">Credit in £</div></div>
      <div class="stat"><div class="v">${+totals.days.toFixed(2)}</div><div class="k">Days of credit</div></div>
    </div>
    <div class="toolbar">
      <label>Search<input type="search" id="crQ" value="${esc(search)}" placeholder="parent, email, child"></label>
      <label title="Used to turn days of credit into £ when credit is used (you can change it each time)">£ per day of credit<input type="number" id="crDay" min="0" step="0.01" value="${esc(String(settings.credit_day_value ?? 40))}" style="width:7em"></label>
      <button id="crGive" class="primary">+ Give credit</button>
    </div>
    ${review.length ? `<div class="msg warn"><h3 style="margin:.2rem 0">To check (${review.length})</h3>
      <p class="small">Found in the sent emails. Check each one, correct it if needed, then <b>Accept</b>. They don't count until accepted.</p>
      <div class="table-wrap"><table>
        <tr><th>Date</th><th>Parent</th><th>Credit</th><th>Reason</th><th>From email</th><th></th></tr>
        ${review.map(e => `<tr><td class="small">${fmtD(e.given_on)}</td>
          <td class="small"><b>${esc(e.parent_name || '')}</b><div>${esc(e.parent_email)}</div>${e.children ? `<div class="muted">${esc(e.children)}</div>` : ''}</td>
          <td>${esc(creditText({ gbp: +e.gbp, days: +e.days }))}</td><td class="small">${esc(e.reason || '')}</td><td class="small muted">${esc(e.source_ref || '')}</td>
          <td><div class="actions"><button class="small primary" data-accept="${e.id}">Accept</button><button class="small" data-edit="${e.id}">Edit</button><button class="small" data-reject="${e.id}">Reject</button></div></td></tr>`).join('')}
      </table></div></div>` : ''}
    ${shown.length ? `<div class="table-wrap"><table>
      <tr><th>Parent</th><th>Email</th><th>Credit (£)</th><th>Credit (days)</th><th>Last given</th><th>Latest reason</th><th></th></tr>
      ${shown.map(b => `<tr><td class="small"><b>${esc(b.name || '')}</b>${b.children ? `<div class="muted">${esc(b.children)}</div>` : ''}</td>
        <td class="small">${esc(b.email)}</td>
        <td>${b.gbp ? gbp(b.gbp) : '<span class="muted">—</span>'}</td><td>${b.days ? +b.days.toFixed(2) : '<span class="muted">—</span>'}</td>
        <td class="small">${fmtD(b.lastGiven)}</td>
        <td class="small">${esc(b.entries.find(e => e.kind === 'given')?.reason || '')}</td>
        <td><div class="actions"><button class="small" data-hist="${esc(b.email)}">History</button><button class="small" data-more="${esc(b.email)}">+ Credit</button></div></td></tr>`).join('')}
    </table></div>` : `<p class="muted">${list.length ? 'No parents match.' : 'No credit given yet. Use <b>+ Give credit</b>.'}</p>`}
    <p class="small muted">Credit doesn't expire. Orders still to be paid show the parent's credit next to them: press <b>Apply credit</b> there: the order then counts as paid (or part paid) by credit. Mark the order on the website yourself.</p>`;

  const $ = id => box.querySelector('#' + id);
  $('crQ').oninput = () => { search = $('crQ').value; const pos = $('crQ').selectionStart; creditsCard(ctx); $('crQ').focus(); $('crQ').setSelectionRange(pos, pos); };
  $('crDay').onchange = async () => {
    const v = Math.max(0, +$('crDay').value || 0);
    const { error } = await sb.from('recon_settings').update({ credit_day_value: v }).eq('id', 1);
    if (error) return toast(error.message);
    settings.credit_day_value = v; toast(`A day of credit is now worth ${gbp(v)}`);
  };
  $('crGive').onclick = () => giveDialog(ctx, null);
  box.querySelectorAll('[data-more]').forEach(b => b.onclick = () => giveDialog(ctx, { parent_email: b.dataset.more, ...pick(list, b.dataset.more) }));
  box.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => historyDialog(ctx, list.find(x => x.email === b.dataset.hist)));
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => giveDialog(ctx, entries.find(e => e.id === b.dataset.edit)));
  box.querySelectorAll('[data-accept]').forEach(b => b.onclick = async () => {
    const { error } = await sb.from('parent_credits').update({ review: false }).eq('id', b.dataset.accept);
    if (error) return toast(error.message);
    toast('Accepted'); ctx.again();
  });
  box.querySelectorAll('[data-reject]').forEach(b => b.onclick = async () => {
    if (!window.confirm('Reject this credit? It is removed from the list to check.')) return; // eslint-disable-line no-alert
    const { error } = await sb.from('parent_credits').delete().eq('id', b.dataset.reject).eq('review', true);
    if (error) return toast(error.message);
    toast('Rejected'); ctx.again();
  });
}

const pick = (list, email) => { const b = list.find(x => x.email === email); return b ? { parent_name: b.name, children: b.children } : {}; };

// Parents to choose from: everyone who has booked (from the orders), newest first
function parentsFromOrders(orders = []) {
  const map = new Map();
  for (const o of [...orders].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
    const k = emailKey(o.email);
    if (k && !map.has(k)) map.set(k, { email: k, name: o.parent || '', children: o.children || '' });
  }
  return [...map.values()];
}

/**
 * Payments › order › 💷 Give credit: credit for an order the parent cancelled. Opens Give credit filled in from
 * the order (parent, children, what they paid, the days booked) and saves it against the order (site / order_id).
 */
export async function giveCreditForOrder(ctx, r) {
  const o = r.order;
  const { data: lines } = await sb.from('booking_lines').select('day,child,child_id,slot,refunded').eq('site', o.site).eq('order_id', +o.order_id);
  const days = orderCreditDays(lines || []);
  const paid = Math.round((+r.received || 0) * 100) / 100;
  giveDialog(ctx, {
    parent_email: emailKey(o.email), parent_name: o.parent || '', children: o.children || '',
    gbp: paid || null, gbpHint: `Paid ${gbp(paid)} of ${gbp(r.due)}`,
    days: paid ? null : days || null, daysHint: days ? `${days} day${days === 1 ? '' : 's'} booked (each AM or PM = ½). Fill in £ or days, or both.` : '',
    reason: `Cancelled order #${o.number}`, site: o.site, order_id: o.order_id, order_number: o.number,
  });
}

/** Give credit (e = null), add more for a parent ({ parent_email, … }), check an entry from email, or edit a credit given (e.id). */
function giveDialog(ctx, e) {
  const { dlg } = ctx;
  const editing = !!e?.id;
  const parents = parentsFromOrders(ctx.orders);
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">${editing ? (e.review ? 'Check credit' : `Edit credit${e.order_id ? ` for order #${esc(e.order_number || e.order_id)}` : ''}`) : e?.order_id ? `Give credit for order #${esc(e.order_number || e.order_id)}` : 'Give credit'}</h3>
    ${!editing && e?.order_id ? `<p class="small muted" style="margin:0">For a parent who cancelled: the credit goes on their account (Payments › Credits) to use on a later booking. Cancel or refund the order on the website yourself.</p>` : ''}
    <label>Parent's email *<input name="email" list="crParents" value="${esc(e?.parent_email || '')}" required placeholder="start typing a name or email"></label>
    <datalist id="crParents">${parents.map(p => `<option value="${esc(p.email)}">${esc([p.name, p.children].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>
    <div class="grid2">
      <label>Parent's name<input name="name" value="${esc(e?.parent_name || '')}"></label>
      <label>Children<input name="children" value="${esc(e?.children || '')}"></label>
      <label>Credit in £<input name="gbp" type="number" min="0" step="0.01" value="${e?.gbp ? esc(String(+e.gbp)) : ''}">${e?.gbpHint ? `<span class="small muted">${esc(e.gbpHint)}</span>` : ''}</label>
      <label>Credit in days<input name="days" type="number" min="0" step="0.5" value="${e?.days ? esc(String(+e.days)) : ''}">${e?.daysHint ? `<span class="small muted">${esc(e.daysHint)}</span>` : ''}</label>
      <label>Date given<input name="date" type="date" value="${esc(String(e?.given_on || new Date().toISOString().slice(0, 10)))}"></label>
    </div>
    <label>Reason<input name="reason" value="${esc(e?.reason || '')}" placeholder="e.g. club closed 3 Jun, child unwell 2 days"></label>
    ${e?.source_ref ? `<p class="small muted">From email: ${esc(e.source_ref)}</p>` : ''}
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary" value="save">${editing && e.review ? 'Save and accept' : 'Save'}</button><button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  form.email.onchange = () => {   // fill in the name and children from their bookings
    const p = parents.find(x => x.email === emailKey(form.email.value));
    if (p) { if (!form.name.value) form.name.value = p.name; if (!form.children.value) form.children.value = p.children; }
  };
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'save') return;
    ev.preventDefault();
    const out = form.querySelector('.msgs');
    const row = {
      ...(!editing && e?.order_id ? { site: e.site, order_id: +e.order_id, order_number: String(e.order_number || e.order_id) } : {}),
      parent_email: emailKey(form.email.value), parent_name: form.name.value.trim() || null, children: form.children.value.trim() || null,
      gbp: Math.max(0, +form.gbp.value || 0), days: Math.max(0, +form.days.value || 0), given_on: form.date.value || new Date().toISOString().slice(0, 10),
      reason: form.reason.value.trim() || null,
    };
    if (!/^\S+@\S+\.\S+$/.test(row.parent_email)) { out.innerHTML = '<div class="msg bad">Enter the parent\'s email (the one they book with).</div>'; return; }
    if (!row.gbp && !row.days) { out.innerHTML = '<div class="msg bad">Enter the credit in £, in days, or both.</div>'; return; }
    const { error } = editing
      ? await sb.from('parent_credits').update({ ...row, review: false }).eq('id', e.id)
      : await sb.from('parent_credits').insert({ ...row, kind: 'given', source: 'admin', created_by: ctx.me?.id || null });
    if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast(`Credit saved: ${creditText(row)} for ${row.parent_name || row.parent_email}`); ctx.again();
  };
}

function historyDialog(ctx, b) {
  const { dlg } = ctx;
  if (!b) return;
  const label = e => e.kind === 'used' ? `${KIND.used} on ${esc(ctx.sites?.[e.site] || e.site || '')} #${esc(e.order_number || e.order_id)}${e.days ? ` (${+e.days} day${+e.days === 1 ? '' : 's'} at ${gbp(e.day_value)})` : ''} = ${gbp(usedValue(e))}` : e.kind === 'given' && e.order_id ? `Given for ${esc(ctx.sites?.[e.site] || e.site || '')} #${esc(e.order_number || e.order_id)} (cancelled)` : KIND[e.kind];
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">${esc(b.name || b.email)}: credit history</h3>
    <p class="small">${esc(b.email)}${b.children ? ` · ${esc(b.children)}` : ''} · now <b>${esc(creditText(b))}</b></p>
    <div class="table-wrap"><table><tr><th>Date</th><th></th><th>£</th><th>Days</th><th>Reason</th><th></th></tr>
      ${b.entries.map(e => `<tr><td class="small">${fmtD(e.given_on)}</td><td class="small">${label(e)}</td>
        <td>${+e.gbp ? (e.kind === 'given' ? '' : '−') + gbp(e.gbp) : ''}</td><td>${+e.days ? (e.kind === 'given' ? '' : '−') + +e.days : ''}</td>
        <td class="small">${esc(e.reason || '')}${e.source === 'email' ? ' <span class="muted">(from email)</span>' : ''}</td>
        <td>${e.kind === 'given' ? `<div class="actions"><button class="small" data-gedit="${e.id}" title="Change the amount, days, date or reason">✏ Edit</button><button class="small" data-cancel="${e.id}" title="Take this credit back off (it stays in the history)">Cancel</button></div>` : ''}</td></tr>`).join('')}
    </table></div>
    <div style="display:flex;gap:.5rem"><button value="close">Close</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  dlg.querySelectorAll('[data-gedit]').forEach(btn => btn.onclick = ev => { ev.preventDefault(); giveDialog(ctx, b.entries.find(x => x.id === btn.dataset.gedit)); });
  dlg.querySelectorAll('[data-cancel]').forEach(btn => btn.onclick = async (ev) => {
    ev.preventDefault();
    const g = b.entries.find(x => x.id === btn.dataset.cancel);
    const why = window.prompt(`Cancel ${creditText({ gbp: +g.gbp, days: +g.days })} of credit? Reason:`); // eslint-disable-line no-alert
    if (why === null) return;
    const { error } = await sb.from('parent_credits').insert({ parent_email: b.email, parent_name: b.name || null, children: b.children || null, kind: 'cancelled',
      gbp: +g.gbp, days: +g.days, reason: why.trim() || `Cancelled credit given ${fmtD(g.given_on)}`, source: 'admin', created_by: ctx.me?.id || null });
    if (error) return toast(error.message);
    dlg.close(); toast('Credit cancelled'); ctx.again();
  });
}

/** Use a parent's credit against an order. r = a reconciliation row; owed = what is still to pay. */
export function useCreditDialog({ dlg, me, entries, settings, sites, again }, r) {
  const b = creditForOrder(r.order, balances(entries));
  if (!b) return toast('This parent has no credit.');
  const owed = Math.max(0, r.due - r.received - r.credit);
  const s = suggestUse(b, owed, settings.credit_day_value ?? 40);
  const label = `${sites?.[r.order.site] || r.order.site} #${r.order.number}`;
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">Apply credit to ${esc(label)}</h3>
    <p class="small">${esc(r.order.parent || '')} · ${esc(r.order.email || '')}${b.email !== emailKey(r.order.email) ? `<br><span class="pill warn">Credit found by name, under ${esc(b.email)}</span>` : ''}<br>Still to pay: <b>${gbp(owed)}</b> · credit available: <b>${esc(creditText(b))}</b></p>
    <div class="grid2">
      ${b.gbp > 0 ? `<label>£ credit to use<input name="gbp" type="number" min="0" max="${b.gbp}" step="0.01" value="${s.gbp}"></label>` : ''}
      ${b.days > 0 ? `<label>Days to use<input name="days" type="number" min="0" max="${b.days}" step="0.5" value="${s.days}"></label>
        <label>£ per day<input name="dayValue" type="number" min="0" step="0.01" value="${s.dayValue}"></label>` : ''}
    </div>
    <p>Credit used: <b id="ucTotal"></b></p>
    <label>Note<input name="reason" placeholder="optional"></label>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem"><button class="primary" value="use">Apply credit</button><button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  const val = () => ({ gbp: Math.max(0, +(form.gbp?.value || 0)), days: Math.max(0, +(form.days?.value || 0)), dayValue: Math.max(0, +(form.dayValue?.value || 0)) });
  const show = () => { const v = val(); dlg.querySelector('#ucTotal').textContent = gbp(v.gbp + v.days * v.dayValue); };
  form.oninput = show; show();
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'use') return;
    ev.preventDefault();
    const v = val(), out = form.querySelector('.msgs');
    if (v.gbp > b.gbp + 0.004 || v.days > b.days + 0.004) { out.innerHTML = '<div class="msg bad">That is more than the parent\'s credit.</div>'; return; }
    if (!v.gbp && !v.days) { out.innerHTML = '<div class="msg bad">Enter the credit to use.</div>'; return; }
    const { error } = await sb.from('parent_credits').insert({ parent_email: b.email, parent_name: b.name || r.order.parent || null, children: b.children || r.order.children || null,
      kind: 'used', gbp: v.gbp, days: v.days, day_value: v.days ? v.dayValue : null, site: r.order.site, order_id: +r.order.order_id, order_number: String(r.order.number),
      reason: form.reason.value.trim() || null, source: 'admin', created_by: me?.id || null });
    if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast(`${gbp(v.gbp + v.days * v.dayValue)} of credit used on ${label}. Mark the order on the website yourself.`, 6000); again();
  };
}

/** Undo the credit used on an order: the credit goes back to the parent. */
export async function undoCredit(r, again) {
  if (!window.confirm(`Undo the credit used on #${r.order.number}? It goes back to the parent's credit.`)) return; // eslint-disable-line no-alert
  const { error } = await sb.from('parent_credits').delete().eq('kind', 'used').eq('site', r.order.site).eq('order_id', +r.order.order_id);
  if (error) return toast(error.message);
  toast('Credit given back'); again();
}

// a wider pop-up for these forms (back to normal when it closes)
function wide(dlg) { dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true }); }
