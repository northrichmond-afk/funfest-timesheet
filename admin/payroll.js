// Payroll (menu; Admins only): practice pay runs from Timesheets, people's payroll details, what's owed to HMRC, setup.
// Sums in shared/payroll/ (tested against HMRC's cases); data through the payroll_* / pay_run_* functions (migrations 090, 091).
// Nothing here sends anything to HMRC: every run is a practice run, to compare with the payroll software in use.
import { esc, toast } from '../shared/ui.js';
import { allRows } from '../shared/allrows.js';
import { remember } from '../shared/keep.js';
import { payrollMissing } from '../shared/payrollperson.js';
import { rateText } from '../shared/payrate.js';
import { RATES, taxYearOf, taxMonthOf, taxMonthDates, yearLabel } from '../shared/payroll/rates.js';
import { VERSION, YTD_KEYS, YTD_LABELS, buildRun, costByClub, hmrcMonths, nextRunDates, explainLine, runCsv, csv } from '../shared/payroll/run.js';
import { payslipsPdf } from './payslip.js';

const TABS = [['runs', 'Pay runs'], ['people', 'People'], ['hmrc', 'HMRC'], ['setup', 'Setup']];
let sub = 'runs', openRun = null;
remember('payroll', () => sub, v => { if (TABS.some(([k]) => k === v)) sub = v; });

const gbp = p => `${p < 0 ? '−' : ''}£${(Math.abs(+p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = d => (d ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const hours = m => (m ? `${+(m / 60).toFixed(2)}` : '');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const save = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

/** ctx = { sb, view, dlg, clubLabel, sites (every venue), holidayRate, business, paidMins(entry), range(from, to), openPerson(id, after) } */
export async function tabPayroll(ctx) {
  const { sb, view } = ctx;
  view.innerHTML = '<p class="center muted">Loading payroll…</p>';
  const { data, error } = await sb.rpc('payroll_home');
  if (error) { view.innerHTML = `<div class="card msg warn">${esc(/function|schema cache/i.test(error.message) ? 'Run supabase/090_payroll_details.sql and 091_pay_runs.sql in Supabase first.' : error.message)}</div>`; return; }
  const c = { ...ctx, d: data, again: () => tabPayroll(ctx) };
  view.innerHTML = `<div class="subtabs">${TABS.map(([k, l]) => `<button data-pt="${k}" class="${sub === k ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="msg warn small" style="margin-bottom:1rem"><b>Practice only.</b> Nothing here is sent to HMRC or paid to anyone. Keep running and filing your payroll in your current software, and use this to compare.</div><div id="payPane"></div>`;
  view.querySelectorAll('[data-pt]').forEach(b => { b.onclick = () => { sub = b.dataset.pt; openRun = null; tabPayroll(ctx); }; });
  const box = view.querySelector('#payPane');
  try { await ({ runs: runsPane, people: peoplePane, hmrc: hmrcPane, setup: setupPane }[sub])(c, box); } catch (e) { box.innerHTML = `<div class="card msg bad">${esc(e.message || String(e))}</div>`; }
}
const call = async (c, name, args, done) => { const { data, error } = await c.sb.rpc(name, args); if (error) { toast(error.message, 6000); return null; } if (done) toast(done); return data ?? true; };
const settingsOf = c => ({ ...c.d.settings, holidayRate: c.holidayRate });

// ── Pay runs ───────────────────────────────────────────────
async function runsPane(c, box) {
  const { runs } = c.d, one = runs.find(r => r.id === openRun);
  if (one) return runPage(c, box, one);
  const draft = runs.find(r => r.status === 'draft'), next = nextRunDates(runs, today(), c.d.settings.payDay || 'last');
  box.innerHTML = `${draft ? '' : `<div class="card"><h2 style="margin-top:0">New practice pay run</h2>
      <form id="newRun" class="toolbar">
        <label>Pay date<input type="date" name="pay" value="${next.pay_date}" required></label>
        <label>Hours from<input type="date" name="from" value="${next.hours_from}" required></label>
        <label>Hours to<input type="date" name="to" value="${next.hours_to}" required></label>
        <button class="primary">Start</button></form>
      <p class="small muted">Hours come from Timesheets, for every club. The pay date decides the tax month.</p></div>`}
    <div class="card"><h2 style="margin-top:0">Pay runs</h2>${runs.length ? `<div class="table-wrap"><table>
      <tr><th>Pay date</th><th>Tax month</th><th>Hours</th><th>Status</th><th class="num">People</th><th class="num">Net pay</th><th class="num">Cost to the business</th><th></th></tr>
      ${runs.map(r => `<tr><td><b>${esc(day(r.pay_date))}</b></td><td>${yearLabel(r.tax_year)} month ${r.tax_month}</td><td class="small">${esc(day(r.hours_from))} to ${esc(day(r.hours_to))}</td>
        <td>${r.status === 'draft' ? '<span class="pill warn">Draft</span>' : `<span class="pill ok">Approved</span> <span class="small muted">${esc(r.approved_by || '')}, ${esc(day(r.approved_at))}</span>`}</td>
        <td class="num">${r.totals?.people ?? ''}</td><td class="num">${r.totals ? gbp(r.totals.net) : ''}</td><td class="num">${r.totals ? gbp(r.totals.cost) : ''}</td>
        <td><button class="small" data-open="${r.id}">Open</button></td></tr>`).join('')}</table></div>` : '<p class="muted">None yet. Before the first one, add this tax year’s figures so far under Setup.</p>'}</div>`;
  const f = box.querySelector('#newRun');
  if (f) f.onsubmit = async ev => {
    ev.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
    const id = await call(c, 'pay_run_save', { p_id: null, p_pay_date: f.pay.value, p_from: f.from.value, p_to: f.to.value, p_changes: {} });
    b.disabled = false; if (id) { openRun = id; c.again(); }
  };
  box.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => { openRun = b.dataset.open; c.again(); }; });
}

async function runPage(c, box, run) {
  const { sb } = c, isDraft = run.status === 'draft', site = new Map(c.sites.map(s => [s.id, s.club_slug]));
  let built;
  if (isDraft) {
    box.innerHTML = '<p class="center muted">Working out pay…</p>';
    const [a, b] = c.range(run.hours_from, run.hours_to);
    const entries = await allRows(o => sb.from('time_entries').select('*, planned_shifts(*)', o).gte('actual_start', a).lt('actual_start', b).order('actual_start').order('id'));
    built = buildRun({ people: c.d.people, entries, paidMins: c.paidMins, clubOf: e => site.get(e.site_id), runs: c.d.runs, opening: c.d.opening, settings: settingsOf(c), run });
  } else built = { lines: run.lines || [], left: [], none: [], totals: run.totals || {} };
  const { lines, left, none, totals: t } = built, ch = run.changes || {}, stop = lines.filter(l => !l.ok);
  const last = c.d.runs.filter(r => r.status === 'approved').sort((x, y) => y.pay_date.localeCompare(x.pay_date) || String(y.approved_at).localeCompare(String(x.approved_at)))[0];
  // the net pay typed in from the other software, against ours
  const other = l => { const o = ch[l.staff_id]?.other; return l.ok && o != null && o !== '' ? Math.round(+o * 100) : null; }, diff = l => l.net - other(l);
  const mark = l => (other(l) == null ? '' : diff(l) ? ` <span class="pill warn">${diff(l) > 0 ? '+' : ''}${gbp(diff(l))}</span>` : ' ✓');
  const compareMsg = () => { const done = lines.filter(l => other(l) != null), off = done.filter(diff);
    return !done.length ? '' : `<div class="msg ${off.length ? 'warn' : 'ok'} small">${off.length ? `${off.length} of ${done.length} compared don’t match your other software: ${off.map(l => `${esc(l.name)} ${diff(l) > 0 ? '+' : ''}${gbp(diff(l))}`).join(', ')}.` : `All ${done.length} compared match your other software to the penny ✓`}</div>`; };
  const clubs = Object.entries(costByClub(lines.filter(l => l.ok)));
  const before = !c.d.runs.some(r => r.status === 'approved' && r.tax_year === run.tax_year) && !c.d.opening.some(o => o.tax_year === run.tax_year) && run.tax_month > 1;
  box.innerHTML = `<div class="card">
    <div class="toolbar"><button id="back">‹ Pay runs</button><h2 style="margin:0">Practice pay run: ${esc(day(run.pay_date))}</h2>${isDraft ? '<span class="pill warn">Draft</span>' : '<span class="pill ok">Approved</span>'}</div>
    <p class="small muted">Tax year ${yearLabel(run.tax_year)}, month ${run.tax_month}. Hours from ${esc(day(run.hours_from))} to ${esc(day(run.hours_to))}.${isDraft ? '' : ` Approved by ${esc(run.approved_by || '')} on ${esc(day(run.approved_at))} (${esc(run.version || '')}): these figures don’t change if Timesheets do.`}</p>
    ${isDraft ? `<form id="dates" class="toolbar"><label>Pay date<input type="date" name="pay" value="${run.pay_date}"></label><label>Hours from<input type="date" name="from" value="${run.hours_from}"></label><label>Hours to<input type="date" name="to" value="${run.hours_to}"></label><button>Change dates</button></form>` : ''}
    <div class="stats">
      <div class="stat"><div class="v">${t.people || 0}</div><div class="k">People</div></div><div class="stat"><div class="v">${gbp(t.gross)}</div><div class="k">Gross pay</div></div>
      <div class="stat"><div class="v">${gbp((t.tax || 0) + (t.ee || 0) + (t.student || 0) + (t.postgrad || 0))}</div><div class="k">Tax, NI and loans taken</div></div>
      <div class="stat"><div class="v">${gbp(t.net)}</div><div class="k">Net pay</div></div><div class="stat"><div class="v">${gbp(t.cost)}</div><div class="k">Cost to the business (before Employment Allowance)</div></div></div>
    ${before ? '<div class="msg warn small">No figures so far this tax year have been added, so tax is worked out as if everyone was unpaid since April. Add them under Setup first.</div>' : ''}
    ${isDraft && run.hours_to > today() ? `<div class="msg info small">Hours run to ${esc(day(run.hours_to))}, which hasn’t happened yet: only shifts worked so far are counted.</div>` : ''}
    ${stop.length ? `<div class="msg bad small"><b>Sort out before approving:</b><br>${stop.map(l => `${esc(l.name)}: ${esc(l.problems.join('; '))}`).join('<br>')}</div>` : ''}
    ${none.length ? `<div class="msg info small">Worked but not on payroll: ${none.map(p => `${esc(p.name)} (${hours(p.mins)} hours)`).join(', ')}.</div>` : ''}
    <div id="cmp">${compareMsg()}</div>
    ${lines.length ? `<div class="table-wrap"><table>
      <tr><th>Name</th><th class="num">Hours</th><th class="num">Gross</th><th class="num">Tax</th><th class="num">NI</th><th class="num">Loans</th><th class="num">Pension</th><th class="num">Net pay</th><th class="num">Employer NI</th><th class="num" title="Type in the net pay from the software you use now">Net pay in other software</th><th></th></tr>
      ${lines.map(l => `<tr class="pay-row" data-id="${l.staff_id}"><td><b>${esc(l.name)}</b>${l.pay_date && l.pay_date !== run.pay_date ? `<div class="small muted">paid on ${esc(day(l.pay_date))}</div>` : ''}${l.warnings.length ? `<div class="small muted">⚠ ${esc(l.warnings.join('; '))}</div>` : ''}</td>
        <td class="num">${hours(l.mins)}</td><td class="num">${gbp(l.gross)}</td>${l.ok ? `<td class="num">${gbp(l.tax)}</td><td class="num">${gbp(l.ee)}</td><td class="num">${l.student + l.postgrad ? gbp(l.student + l.postgrad) : ''}</td><td class="num">${l.penEe ? gbp(l.penEe) : ''}</td><td class="num"><b>${gbp(l.net)}</b></td><td class="num">${gbp(l.er)}</td>`
          : '<td colspan="6" class="center"><span class="pill bad">needs sorting out</span></td>'}
        <td class="num">${isDraft ? `<input type="number" step="0.01" data-other="${l.staff_id}" value="${esc(ch[l.staff_id]?.other ?? '')}" style="width:7em" aria-label="${esc(l.name)}: net pay in other software">` : ch[l.staff_id]?.other ? `£${(+ch[l.staff_id].other).toFixed(2)}` : ''}<span data-mark="${l.staff_id}">${mark(l)}</span></td>
        <td style="white-space:nowrap"><button class="small" data-how="${l.staff_id}" title="How it was worked out">🧮</button> ${isDraft ? `<button class="small" data-edit="${l.staff_id}">Change</button> ` : ''}${l.ok ? `<button class="small" data-slip="${l.staff_id}" title="Payslip (PDF)">🧾</button>` : ''}</td></tr>`).join('')}
      <tr><th>Total</th><th class="num">${hours(t.mins)}</th><th class="num">${gbp(t.gross)}</th><th class="num">${gbp(t.tax)}</th><th class="num">${gbp(t.ee)}</th><th class="num">${gbp((t.student || 0) + (t.postgrad || 0))}</th><th class="num">${gbp(t.penEe)}</th><th class="num">${gbp(t.net)}</th><th class="num">${gbp(t.er)}</th><th></th><th></th></tr></table></div>`
      : '<p class="muted">Nobody on payroll has hours, a salary or extras for these dates.</p>'}
    ${left.length ? `<p class="small">Left out: ${left.map(p => `${esc(p.name)} <button class="small" data-back="${p.id}">Put back</button>`).join(' ')}</p>` : ''}
    ${clubs.length ? `<p class="small"><b>Cost by club:</b> ${clubs.map(([k, v]) => `${esc(k ? c.clubLabel(k) || k : 'not from hours (salaries, extras)')} ${gbp(v)}`).join(' · ')}</p>` : ''}
    <div class="toolbar">${isDraft ? `<button id="addPerson">＋ Add someone</button>` : ''}<button id="csv" ${lines.length ? '' : 'disabled'}>⬇ CSV</button><button id="pay" ${lines.some(l => l.ok) ? '' : 'disabled'}>⬇ Payment list</button><button id="slips" ${lines.some(l => l.ok) ? '' : 'disabled'}>🧾 All payslips</button>
      ${isDraft ? `<button class="danger" id="del">Delete draft</button><button class="primary" id="ok" ${stop.length || !lines.length ? 'disabled' : ''}>Approve</button>` : last?.id === run.id ? '<button id="reopen">Reopen</button>' : ''}</div>
  </div>`;
  const $ = id => box.querySelector('#' + id), by = id => lines.find(l => l.staff_id === id);
  const keep = async (changes, dates = {}, msg) => { const ok = await call(c, 'pay_run_save', { p_id: run.id, p_pay_date: dates.pay || run.pay_date, p_from: dates.from || run.hours_from, p_to: dates.to || run.hours_to, p_changes: changes }, msg); if (ok) c.again(); return ok; };
  const change = (id, patch) => { const next = { ...ch, [id]: { ...(ch[id] || {}), ...patch } }; if (!next[id].out && !next[id].extras?.length && (next[id].other ?? '') === '') delete next[id]; return next; };
  const slip = ls => payslipsPdf(ls, { run, business: c.business, settings: c.d.settings }).catch(e => toast(e.message, 6000));
  $('back').onclick = () => { openRun = null; c.again(); };
  if ($('dates')) $('dates').onsubmit = ev => { ev.preventDefault(); const f = ev.target; keep(ch, { pay: f.pay.value, from: f.from.value, to: f.to.value }, 'Dates changed'); };
  box.querySelectorAll('[data-other]').forEach(i => { i.onchange = async () => {   // updated in place, so typing down the column isn't interrupted
    const id = i.dataset.other, next = change(id, { other: i.value }); for (const k of Object.keys(ch)) delete ch[k]; Object.assign(ch, next); run.changes = ch;
    box.querySelector(`[data-mark="${id}"]`).innerHTML = mark(by(id)); $('cmp').innerHTML = compareMsg();
    await call(c, 'pay_run_save', { p_id: run.id, p_pay_date: run.pay_date, p_from: run.hours_from, p_to: run.hours_to, p_changes: { ...ch } });
  }; });
  box.querySelectorAll('[data-how]').forEach(b => { b.onclick = () => howDialog(c, by(b.dataset.how)); });
  box.querySelectorAll('[data-slip]').forEach(b => { b.onclick = () => slip([by(b.dataset.slip)]); });
  box.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => extrasDialog(c, c.d.people.find(p => p.id === b.dataset.edit), ch[b.dataset.edit], patch => keep(change(b.dataset.edit, patch), {}, 'Saved')); });
  box.querySelectorAll('[data-back]').forEach(b => { b.onclick = () => keep(change(b.dataset.back, { out: false })); });
  $('csv').onclick = () => save(`Practice pay run ${run.pay_date}.csv`, runCsv(lines.filter(l => l.ok)));
  $('pay').onclick = () => save(`Practice payment list ${run.pay_date}.csv`, csv([['Name', 'Pay date', 'Net pay', 'Reference'], ...lines.filter(l => l.ok && l.net > 0).map(l => [l.name, l.pay_date || run.pay_date, (l.net / 100).toFixed(2), `PRACTICE ${l.pay_date || run.pay_date}`])]));
  $('slips').onclick = () => slip(lines.filter(l => l.ok));
  if ($('addPerson')) $('addPerson').onclick = () => addDialog(c, c.d.people.filter(p => p.on_payroll !== false && !by(p.id) && !ch[p.id]?.out), (id, patch) => keep(change(id, patch), {}, 'Added'));
  if ($('del')) $('del').onclick = async () => { if (window.confirm('Delete this draft pay run?') && await call(c, 'pay_run_delete', { p_id: run.id }, 'Draft deleted')) { openRun = null; c.again(); } }; // eslint-disable-line no-alert
  if ($('ok')) $('ok').onclick = async () => {
    if (!window.confirm(`Approve this practice pay run? Its figures are kept, and later runs are worked out from them. Nothing is sent or paid.`)) return; // eslint-disable-line no-alert
    $('ok').disabled = true;
    if (await call(c, 'pay_run_approve', { p_id: run.id, p_after: last?.id || null, p_lines: lines, p_totals: t, p_version: VERSION }, 'Approved ✓')) c.again(); else $('ok').disabled = false;
  };
  if ($('reopen')) $('reopen').onclick = async () => { if (window.confirm('Reopen this practice pay run? Its figures are worked out again from Timesheets.') && await call(c, 'pay_run_reopen', { p_id: run.id }, 'Reopened')) c.again(); }; // eslint-disable-line no-alert
}

function howDialog(c, l) {
  c.dlg.innerHTML = `<div class="stack"><h2>${esc(l.name)}</h2>${l.problems.length ? `<div class="msg bad small">${esc(l.problems.join('; '))}</div>` : ''}<ul>${explainLine(l).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    ${l.ok ? `<h3>This tax year, with this run</h3><table>${YTD_KEYS.filter(k => l.ytd[k]).map(k => `<tr><td>${YTD_LABELS[k]}</td><td class="num">${gbp(l.ytd[k])}</td></tr>`).join('')}</table>` : ''}
    <div class="row"><button id="x">Close</button></div></div>`;
  c.dlg.showModal(); c.dlg.querySelector('#x').onclick = () => c.dlg.close();
}
const TYPES = [['pay', 'Extra pay (taxed)'], ['expense', 'Expenses paid back (not taxed)'], ['deduct', 'Taken from net pay']];
const extraRow = (x = {}) => `<div class="row" data-x><label>What for<input name="label" value="${esc(x.label || '')}" placeholder="e.g. Bonus"></label><label>£<input name="amount" type="number" step="0.01" min="0" value="${esc(x.amount ?? '')}"></label>
  <label>Type<select name="type">${TYPES.map(([k, t]) => `<option value="${k}" ${x.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
const readExtras = box => [...box.querySelectorAll('[data-x]')].map(r => ({ label: r.querySelector('[name=label]').value.trim(), amount: +r.querySelector('[name=amount]').value || 0, type: r.querySelector('[name=type]').value })).filter(x => x.amount);
function extrasDialog(c, p, change = {}, done) {
  const { dlg } = c;
  dlg.innerHTML = `<form method="dialog" class="stack"><h2>${esc(p.name)}</h2><p class="small muted">Hours and rate come from Timesheets and the Admin tab. Add anything else here.</p>
    <div id="xs" class="stack">${(change.extras?.length ? change.extras : [{}]).map(extraRow).join('')}</div><div><button type="button" class="small" id="more">＋ Another</button></div>
    <div><button type="button" class="small" id="person">Open payroll details</button> <button type="button" class="small" id="out">Leave out of this pay run</button></div>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('#more').onclick = () => dlg.querySelector('#xs').insertAdjacentHTML('beforeend', extraRow());
  dlg.querySelector('#person').onclick = () => { dlg.close(); c.openPerson(p.id, c.again); };
  dlg.querySelector('#out').onclick = () => { dlg.close(); done({ out: true }); };
  dlg.querySelector('form').onsubmit = ev => { if (ev.submitter?.value === 'ok') done({ extras: readExtras(dlg) }); };
}
function addDialog(c, people, done) {
  const { dlg } = c;
  dlg.innerHTML = `<form method="dialog" class="stack"><h2>Add someone</h2><p class="small muted">For someone on payroll with no hours in these dates, e.g. pay owed from before.</p>
    <label>Who<select name="who">${people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>${extraRow({ type: 'pay' })}
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok" ${people.length ? '' : 'disabled'}>Add</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('form').onsubmit = ev => { if (ev.submitter?.value !== 'ok') return; const x = readExtras(dlg); if (!x.length) { ev.preventDefault(); toast('Fill in the amount'); return; } done(ev.target.who.value, { extras: x }); };
}

// ── People ─────────────────────────────────────────────────
function peoplePane(c, box) {
  const on = c.d.people.filter(p => p.on_payroll !== false && (['active', 'invited'].includes(p.status) || p.payroll));
  const rows = on.map(p => ({ p, miss: payrollMissing({ ...(p.payroll || {}), ni_number: p.ni_number, date_of_birth: p.date_of_birth, start_date: p.start_date }) }));
  const ready = rows.filter(r => !r.miss.length).length;
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">People on payroll</h2><p class="small muted">${ready} of ${rows.length} have everything HMRC needs. Double-click someone, or press Open, to fill in their details. Take someone off payroll on their Admin tab.</p>
    <div class="table-wrap"><table><tr><th>Name</th><th>Payroll ID</th><th>Paid by</th><th>Tax code</th><th>NI letter</th><th>Pension</th><th>Still needed for HMRC</th><th></th></tr>
    ${rows.map(({ p, miss }) => { const d = p.payroll || {}; return `<tr class="pp" data-id="${p.id}"><td><b>${esc(p.name)}</b>${['active', 'invited'].includes(p.status) ? '' : ` <span class="pill">${esc(p.status)}</span>`}</td><td>${esc(d.payroll_id || '')}</td>
      <td>${d.pay_type === 'salary' ? `${gbp(Math.round(+d.monthly_salary * 100))} a month` : esc(rateText(p, today(), ' an hour')) || '<span class="pill warn">no rate</span>'}</td><td>${esc(d.tax_code || '')}${d.tax_month1 ? ' M1' : ''}</td><td>${esc(d.ni_letter || '')}</td><td>${d.in_pension ? 'Yes' : ''}</td>
      <td class="small">${miss.length ? esc(p.payroll ? miss.join(', ') : 'Not started') : '✅'}</td><td><button class="small" data-pp="${p.id}">Open</button></td></tr>`; }).join('')}</table></div></div>`;
  box.querySelectorAll('[data-pp]').forEach(b => { b.onclick = () => c.openPerson(b.dataset.pp, c.again); });
  box.querySelectorAll('tr.pp').forEach(r => { r.ondblclick = e => { if (!e.target.closest('button')) c.openPerson(r.dataset.id, c.again); }; });
}

// ── HMRC ───────────────────────────────────────────────────
function hmrcPane(c, box) {
  const now = today(), year = taxYearOf(now), month = taxMonthOf(now), s = c.d.settings, dates = taxMonthDates(year, month);
  const years = [...new Set([year, ...c.d.runs.map(r => r.tax_year)])].sort((a, b) => b - a);
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">What’s due when</h2>
      <p>Now: tax year ${yearLabel(year)}, month ${month} (${esc(day(dates.from))} to ${esc(day(dates.to))}).</p>
      <ul><li><b>FPS:</b> on or before each payday.</li><li><b>EPS:</b> by ${esc(day(dates.eps))} for this month, if nobody is paid, or to claim something back.</li><li><b>Pay HMRC:</b> by ${esc(day(dates.pay))} for this month.</li></ul>
      <p class="small muted">Send these from the payroll software you use now. Filing from here comes later: it needs a Vendor ID from HMRC and their test service first.</p></div>
    ${years.map(y => { const rows = hmrcMonths(c.d.runs, c.d.payments, y, { claim: s.allowance, used: s.allowanceUsed?.[y] }); return `<div class="card"><h2 style="margin-top:0">${yearLabel(y)}: what the practice runs say you’d owe</h2>
      ${rows.length ? `<div class="table-wrap"><table><tr><th>Month</th><th class="num">Tax</th><th class="num">Employee NI</th><th class="num">Employer NI</th><th class="num">Loans</th><th class="num">Employment Allowance</th><th class="num">Owed</th><th>Pay by</th><th>Paid</th></tr>
        ${rows.map(r => `<tr><td><b>${r.month}</b> <span class="small muted">to ${esc(day(r.to))}</span></td><td class="num">${gbp(r.tax)}</td><td class="num">${gbp(r.ee)}</td><td class="num">${gbp(r.er)}</td><td class="num">${gbp(r.loans)}</td><td class="num">${r.allowance ? gbp(-r.allowance) : ''}</td><td class="num"><b>${gbp(r.due)}</b></td><td>${esc(day(r.pay))}</td>
          <td>${r.paid ? `£${(+r.paid.amount).toFixed(2)} on ${esc(day(r.paid.paid_on))} ` : ''}<button class="small" data-paid="${y}-${r.month}">${r.paid ? 'Change' : 'Record'}</button></td></tr>`).join('')}</table></div>` : '<p class="muted">No approved practice runs this year.</p>'}</div>`; }).join('')}`;
  box.querySelectorAll('[data-paid]').forEach(b => { b.onclick = () => {
    const [y, m] = b.dataset.paid.split('-').map(Number), p = c.d.payments.find(x => x.tax_year === y && x.tax_month === m) || {};
    c.dlg.innerHTML = `<form method="dialog" class="stack"><h2>Paid to HMRC: ${yearLabel(y)} month ${m}</h2><p class="small muted">Only a note of what you paid. It doesn’t pay HMRC.</p>
      <label>Amount £<input name="amount" type="number" step="0.01" min="0" value="${p.amount ?? ''}"></label><label>Date paid<input name="on" type="date" value="${p.paid_on || today()}"></label><label>Reference<input name="ref" value="${esc(p.ref || '')}"></label>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div></form>`;
    c.dlg.showModal();
    c.dlg.querySelector('form').onsubmit = async ev => { if (ev.submitter?.value !== 'ok') return; const f = ev.target; if (await call(c, 'payroll_payment_save', { p_year: y, p_month: m, p_amount: f.amount.value === '' ? null : +f.amount.value, p_paid_on: f.on.value || today(), p_ref: f.ref.value }, 'Saved')) c.again(); };
  }; });
}

// ── Setup ──────────────────────────────────────────────────
function setupPane(c, box) {
  const s = c.d.settings, year = taxYearOf(today()), v = (k, d = '') => esc(s[k] ?? d);
  const people = c.d.people.filter(p => p.on_payroll !== false && (['active', 'invited'].includes(p.status) || p.payroll || c.d.opening.some(o => o.staff_id === p.id && o.tax_year === year)));
  const fig = (id, k) => { const f = c.d.opening.find(o => o.staff_id === id && o.tax_year === year)?.figures; return f && f[k] ? (f[k] / 100).toFixed(2) : ''; };
  const locked = c.d.runs.some(r => r.status === 'approved' && r.tax_year === year);
  box.innerHTML = `<form id="ps" class="card stack"><h2 style="margin-top:0">Employer</h2>
      <div class="grid2"><label>Employer PAYE reference<input name="payeRef" value="${v('payeRef')}" placeholder="e.g. 123/AB456"></label><label>Accounts Office reference<input name="aoRef" value="${v('aoRef')}" placeholder="e.g. 123PA00012345"></label>
        <label>Pay day<select name="payDay"><option value="last">Last day of the month</option>${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}" ${String(s.payDay) === String(i + 1) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
      <p class="small muted">Don’t put your HMRC password anywhere here: it isn’t needed yet.</p>
      <h3>Employment Allowance</h3><label class="check"><input type="checkbox" name="allowance" ${s.allowance ? 'checked' : ''}> <span>We claim it (up to £${(RATES[year]?.allowance || 0).toLocaleString('en-GB')} off employer NI this tax year)</span></label>
      <label>Used so far in ${yearLabel(year)}, before the first pay run here £<input name="allowanceUsed" type="number" step="0.01" min="0" value="${esc(s.allowanceUsed?.[year] ?? '')}"></label>
      <h3>Workplace pension</h3><div class="grid2"><label>Provider<input name="pensionName" value="${v('pensionName')}" placeholder="e.g. NEST"></label>
        <label>How tax relief works<select name="pensionMethod"><option value="relief">Relief at source (e.g. NEST): taken after tax</option><option value="net" ${s.pensionMethod === 'net' ? 'selected' : ''}>Net pay: taken before tax</option></select></label>
        <label>Employee pays, tax relief included (%)<input name="pensionEmployee" type="number" step="0.1" min="0" value="${v('pensionEmployee', 5)}"></label><label>Employer pays (%)<input name="pensionEmployer" type="number" step="0.1" min="0" value="${v('pensionEmployer', 3)}"></label></div>
      <p class="small muted">On qualifying earnings. The holiday pay rate (${c.holidayRate}%) is on Setup › Staff rules, and who gets it on each person’s Admin tab.</p><div><button class="primary">Save</button></div></form>
    <form id="op" class="card"><h2 style="margin-top:0">Figures so far: ${yearLabel(year)}</h2>
      <p class="small muted">Each person’s totals this tax year from the software you use now, up to its last pay run before your first one here (Sage: Year End › Review Employee Pay, or the last payslip). Tax can’t be worked out properly without them.</p>
      ${locked ? '<div class="msg info small">Locked: this year has an approved practice run, worked out from these. Reopen it to change them.</div>' : ''}
      <div class="table-wrap"><table><tr><th>Name</th>${YTD_KEYS.map(k => `<th class="num">${YTD_LABELS[k]} £</th>`).join('')}</tr>
      ${people.map(p => `<tr data-op="${p.id}"><td><b>${esc(p.name)}</b></td>${YTD_KEYS.map(k => `<td class="num"><input type="number" step="0.01" data-k="${k}" value="${fig(p.id, k)}" style="width:7em" aria-label="${esc(p.name)}: ${YTD_LABELS[k]}" ${locked ? 'disabled' : ''}></td>`).join('')}</tr>`).join('')}</table></div>
      ${locked ? '' : '<div style="margin-top:1rem"><button class="primary">Save figures</button></div>'}</form>`;
  box.querySelector('#ps').onsubmit = async ev => {
    ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target));
    const next = { ...s, ...f, allowance: ev.target.allowance.checked, allowanceUsed: { ...(s.allowanceUsed || {}), [year]: +f.allowanceUsed || 0 }, pensionEmployee: +f.pensionEmployee || 0, pensionEmployer: +f.pensionEmployer || 0 };
    if (await call(c, 'payroll_settings_save', { p: next }, 'Saved')) c.again();
  };
  box.querySelector('#op').onsubmit = async ev => {
    ev.preventDefault(); const p = {};
    box.querySelectorAll('[data-op]').forEach(r => { const f = {}; r.querySelectorAll('[data-k]').forEach(i => { const n = Math.round((+i.value || 0) * 100); if (n) f[i.dataset.k] = n; }); p[r.dataset.op] = Object.keys(f).length ? f : null; });
    if (await call(c, 'payroll_opening_save', { p_year: year, p }, 'Figures saved')) c.again();
  };
}
