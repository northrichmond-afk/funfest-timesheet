// Employees › double-click a person › Payroll: the details HMRC needs about them on an FPS. Admins only; the database
// checks it again, refuses the super user at other franchisees, and logs who opened or changed them (migration 090).
import { esc, toast } from '../shared/ui.js';
import { NI_LETTERS, STARTER, HOURS_BANDS, LOANS, FIELD_LABELS, TICKS, tidyNino, splitName, splitAddress, usualNiLetter, starterTaxCode,
  tidyPayroll, payrollProblems, payrollMissing } from '../shared/payrollperson.js';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const ukDate = d => (d ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export async function payrollDialog(dlg, s, { sb, onSaved }) {
  dlg.innerHTML = '<div class="stack"><p class="center muted">Loading payroll details…</p></div>';
  if (!dlg.open) dlg.showModal();
  const { data, error } = await sb.rpc('payroll_person_get', { p_staff: s.id });
  if (error) {
    dlg.innerHTML = `<div class="stack"><h2>Payroll: ${esc(s.name)}</h2><div class="msg warn">${esc(/function|schema cache/i.test(error.message) ? 'Run supabase/090_payroll_details.sql in Supabase first.' : error.message)}</div></div>`;
    return;
  }
  const prof = data?.profile || {}, saved = data?.payroll;
  // First time: start from what we already hold about them, to check and save
  const v = { ...(saved || { ...splitName(prof.full_name || s.name), ...splitAddress(prof.address) }),
    ni_number: tidyNino(prof.ni_number), date_of_birth: prof.date_of_birth || '', start_date: prof.start_date || '' };

  const input = (k, label, extra = '', hint = '') => `<label>${esc(label)}<input name="${k}" value="${esc(v[k] ?? '')}" autocomplete="off" ${extra}>${hint ? `<span class="small muted">${hint}</span>` : ''}</label>`;
  const pick = (k, label, opts, hint = '') => `<label>${esc(label)}<select name="${k}"><option value="">Choose…</option>${opts.map(([o, l]) => `<option value="${o}" ${v[k] === o ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint ? `<span class="small muted">${hint}</span>` : ''}</label>`;
  const tick = (k, label) => `<label class="check"><input type="checkbox" name="${k}" ${v[k] ? 'checked' : ''}> <span>${label}</span></label>`;

  dlg.innerHTML = `<form method="dialog" class="stack" id="payForm">
    <h2>Payroll: ${esc(s.name)}</h2>
    <div id="payState"></div>
    ${s.on_payroll === false ? '<p class="msg info small">Not on payroll: <b>On payroll</b> is unticked on the Admin tab.</p>' : ''}
    ${saved ? '' : '<p class="msg info small">Name and address are filled in from their details. Check them against their passport or P45, then press Save.</p>'}
    <h3>About them</h3>
    <div class="grid2">
      ${input('forename', 'First name(s)')}${input('surname', 'Surname')}
      ${input('date_of_birth', 'Date of birth', 'type="date"')}
      ${pick('gender', 'Gender (as HMRC has it)', [['F', 'Female'], ['M', 'Male']])}
      <div>${input('ni_number', 'NI number', 'placeholder="e.g. QQ 12 34 56 C"')}${tick('no_ni', 'Doesn’t have one yet')}</div>
    </div>
    <h3>Home address</h3>
    <div class="grid2">
      ${input('address1', 'House and street')}${input('address2', 'Address line 2')}${input('town', 'Town')}${input('county', 'County')}
      ${input('postcode', 'Postcode')}${input('country', 'Country', 'placeholder="only if outside the UK"')}
    </div>
    <h3>Job</h3>
    <div class="grid2">
      ${input('payroll_id', 'Payroll ID', 'maxlength="35"', 'If they’re in your current payroll software, use exactly the same ID (Sage: RTI Pay ID).')}
      ${pick('hours_band', 'Usual hours', HOURS_BANDS)}
      ${input('start_date', 'Start date', 'type="date"')}${input('leaving_date', 'Leaving date', 'type="date"')}
    </div>
    ${tick('irregular', 'Paid irregularly: may go 3 months or more without pay (e.g. only works some holidays)')}
    ${tick('already_reported', 'Already on our payroll with HMRC (not a new starter)')}
    <div id="payStarter" class="stack">
      ${pick('starter_declaration', 'Starter declaration (the statement they chose)', STARTER)}
      <details ${v.p45_tax_code || v.p45_leaving_date || v.p45_pay != null ? 'open' : ''}><summary>P45 from their last job (this tax year)</summary>
        <div class="grid2">
          ${input('p45_leaving_date', 'Leaving date', 'type="date"')}${input('p45_tax_code', 'Tax code')}
          ${input('p45_pay', 'Total pay to date £', 'type="number" step="0.01" min="0"')}${input('p45_tax', 'Total tax to date £', 'type="number" step="0.01"')}
        </div>${tick('p45_month1', 'Marked week 1 / month 1')}
      </details>
    </div>
    <h3>Tax and National Insurance</h3>
    <div class="grid2">
      <div>${input('tax_code', 'Tax code now', 'placeholder="e.g. 1257L"')}<span class="small muted" id="taxHint"></span>${tick('tax_month1', 'Month 1 basis (not cumulative)')}</div>
      <div>${pick('ni_letter', 'NI letter', NI_LETTERS)}<span class="small muted" id="niHint"></span></div>
      ${pick('student_loan', 'Student loan', LOANS).replace('Choose…', 'None')}
    </div>
    ${tick('postgrad_loan', 'Postgraduate loan')}
    ${tick('is_director', 'Company director')}
    <div id="payDirector" class="grid2">
      ${input('director_since', 'Director since', 'type="date"')}
      ${pick('director_ni', 'How their NI is worked out', [['AN', 'Yearly (standard annual)'], ['AL', 'Each payday, checked at year end (alternative)']])}
    </div>
    <h3>Pay</h3>
    <div class="grid2">
      <label>Paid by<select name="pay_type"><option value="hourly">Hours worked (Timesheets × hourly rate)</option><option value="salary" ${v.pay_type === 'salary' ? 'selected' : ''}>Monthly salary</option></select></label>
      <div id="paySalary">${input('monthly_salary', 'Monthly salary before tax £', 'type="number" step="0.01" min="0"')}</div>
      <label>Pay day<select name="pay_day"><option value="">Same as everyone (the pay run’s date)</option>${Array.from({ length: 26 }, (_, i) => i + 6).map(n => `<option value="${n}" ${+v.pay_day === n ? 'selected' : ''}>${n === 31 ? 'Last day of the month' : n}</option>`).join('')}</select></label>
    </div>
    ${tick('in_pension', 'In the workplace pension (contributions are taken)')}
    <div id="payOut"></div>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
    ${data.log?.length ? `<details><summary class="small">Who opened or changed this</summary><ul class="small">${data.log.map(l => `<li>${esc(new Date(l.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }))}: ${esc(l.by_name || '')} ${l.action === 'changed' ? `changed ${esc((l.fields || []).map(f => FIELD_LABELS[f] || f).join(', '))}` : 'opened it'}</li>`).join('')}</ul></details>` : ''}
  </form>`;

  const form = dlg.querySelector('#payForm'), $ = id => dlg.querySelector('#' + id);
  const read = () => { const f = Object.fromEntries(new FormData(form)); for (const k of TICKS) f[k] = form.elements[k].checked; return tidyPayroll(f); };
  const draw = () => {
    const f = read(), miss = payrollMissing(f), e = form.elements;
    $('payState').innerHTML = miss.length ? `<div class="msg warn small"><b>Still needed for HMRC:</b> ${esc(miss.join(', '))}</div>` : '<div class="msg ok small">✅ Everything HMRC needs is filled in.</div>';
    $('payStarter').hidden = f.already_reported; $('payDirector').hidden = !f.is_director; $('paySalary').hidden = f.pay_type !== 'salary'; e.ni_number.disabled = f.no_ni;
    const ni = usualNiLetter(f.date_of_birth, today());
    $('niHint').textContent = !ni ? '' : `Usually ${ni.letter}: ${ni.why.replace(/\d{4}-\d\d-\d\d/, ukDate)}.${f.ni_letter && f.ni_letter !== ni.letter ? ' Check the letter chosen.' : ''}`;
    $('taxHint').textContent = f.already_reported ? 'Use the code on their latest payslip or HMRC notice.' : f.p45_tax_code ? 'With a P45 from this tax year: usually the P45’s code.'
      : f.starter_declaration ? `No P45: HMRC’s usual code for ${f.starter_declaration} is ${starterTaxCode(f.starter_declaration)}.` : '';
  };
  form.oninput = draw; draw();
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault();
    const f = read(), bad = payrollProblems(f, today());
    if (bad.length) { $('payOut').innerHTML = `<div class="msg bad small">${bad.map(esc).join('<br>')}</div>`; $('payOut').scrollIntoView({ block: 'nearest' }); return; }
    const b = ev.submitter; b.disabled = true;
    const { error: e } = await sb.rpc('payroll_person_save', { p_staff: s.id, p: f });
    b.disabled = false;
    if (e) { $('payOut').innerHTML = `<div class="msg bad small">${esc(e.message)}</div>`; return; }
    const miss = payrollMissing(f);
    toast(miss.length ? `Saved. Still needed for HMRC: ${miss.join(', ')}` : 'Payroll details saved ✓', miss.length ? 6000 : undefined);
    dlg.close(); onSaved?.();
  };
}
