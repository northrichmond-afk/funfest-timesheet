// Recruitment: the Application for Employment and the Reference Request, as online forms.
// Wording follows Fun Fest's Word forms. Pure (no network), so it is unit-tested.
import { esc } from './ui.js';
import { org } from './org.js';

export const REFERENCES_NEEDED = 3;   // default; each franchisee can change it (Setup › Recruitment)
// References are checked (Reports › Missing info) for staff who started on or after this date (Setup › Recruitment)
export const REFS_FROM = '2026-09-01';

// ── Application for Employment ───────────────────────────────

const ROWS = { history: 4, quals: 3, training: 3 };
const COLS = {
  history: [['employer', 'Name / address / tel. no. of employer'], ['dates', 'Dates (from / to)'], ['job', 'Job title and salary'], ['reason', 'Reason for leaving']],
  quals: [['qualification', 'Relevant qualification / awarding body'], ['grade', 'Result / grade'], ['date', 'Date obtained']],
  training: [['date', 'Date obtained'], ['course', 'Course title'], ['body', 'Awarding body']],
};
const REFEREE_FIELDS = [['name', 'Referee name'], ['job', 'Job title'], ['organisation', 'Organisation'], ['address', 'Full postal address'],
  ['phone', 'Telephone no.'], ['email', 'Email address'], ['relationship', 'Relationship to you']];

export const SAFEGUARDING = 'Safeguarding is everyone’s responsibility. As a Day Care Setting we are committed to protecting children and our policy is to carry out a DBS check and obtain references for every new member of staff before they are appointed to the role. By signing this application form and returning it to apply for the position, you are confirming that you agree to a DBS check and reference checks to assess your suitability to work with children.';
/** The safeguarding sentence with the franchisee's local safeguarding phone number (Setup › Recruitment). */
export const safeguardingContact = phone => `If you have any concerns about the safety or welfare of a child, please contact a member of staff${String(phone || '').trim() ? ` or telephone ${String(phone).trim()}` : ' or your local council’s children’s services'}.`;
export const REHAB = 'This post involves working with children and is therefore exempt from the provisions of the Rehabilitation of Offenders Act 1974. You must, therefore, disclose details of cautions, reprimands, final warnings and convictions, including ‘spent’ convictions. Any failure to disclose such information could result in disciplinary action or dismissal by the company.';
export const GDPR = brand => `${brand} takes your privacy seriously and will only use your personal information to assess your suitability for the position you have applied for. This includes writing for references and carrying out a DBS check. If you are successful and appointed to the job role, we will hold your information in a staff file in a secure filing cabinet. If you are unsuccessful at interview, your information will be stored for 6 months and then destroyed. Your data is held in secure data centres and can only be accessed by authorised personnel. Personal information will not be shared with any third parties.`;
export const CONSENTS = [
  'We will keep a copy of this application form and interview notes for 6 months from the date of interview.',
  'If you are appointed to the role, we will apply for references, and a DBS check to confirm your suitability and check your identity documents, qualifications and evidence of your UK address. This information will be held on your staff file.',
  'You have the right to see where and what information we hold on your staff file and object or rectify if it is incorrect.',
];
export const DECLARATION = 'I confirm that the information contained in this application is, to the best of my knowledge, correct. I understand that my application may be rejected or that I may be dismissed, without notice, for withholding or giving false information. I give my consent to the processing of data contained or referred to in this application in accordance with the Data Protection Act 1998 and subsequent legislation.';

/**
 * The franchisee's recruitment wording (orgs.details.recruitment, Setup › Recruitment), with the defaults above for
 * anything not set: { refsNeeded, refsFrom, safeguarding, safeguardingPhone, rehab, consents[], declaration }.
 */
export function recText(o = org.details?.recruitment) {
  o = o || {};
  const t = (k, d) => (String(o[k] || '').trim() ? String(o[k]).trim() : d);
  const consents = Array.isArray(o.consents) ? o.consents.map(c => String(c).trim()).filter(Boolean) : [];
  return {
    refsNeeded: Math.min(5, Math.max(1, Math.round(+o.refsNeeded) || REFERENCES_NEEDED)),
    refsFrom: /^\d{4}-\d{2}-\d{2}$/.test(o.refsFrom || '') ? o.refsFrom : REFS_FROM,
    safeguarding: t('safeguarding', SAFEGUARDING), safeguardingPhone: String(o.safeguardingPhone || '').trim(),
    rehab: t('rehab', REHAB), consents: consents.length ? consents : CONSENTS, declaration: t('declaration', DECLARATION),
  };
}
const ORD = ['first', 'second', 'third', 'fourth', 'fifth'];
const refTitle = i => (i === 0 ? 'First reference (current or most recent employer)' : `${ORD[i][0].toUpperCase()}${ORD[i].slice(1)} reference`);
const NUM = ['one', 'two', 'three', 'four', 'five'];

const v = (d, k) => esc(d?.[k] ?? '');
const input = (d, k, label, attrs = '') => `<label>${label}<input name="${k}" value="${v(d, k)}" ${attrs}></label>`;
const area = (d, k, label, rows = 3) => `<label>${label}<textarea name="${k}" rows="${rows}">${v(d, k)}</textarea></label>`;
const yesNo = (d, k, label) => `<fieldset class="yn"><legend>${label}</legend>
  ${['Yes', 'No'].map(x => `<label class="inline"><input type="radio" name="${k}" value="${x}" ${d?.[k] === x ? 'checked' : ''}> ${x}</label>`).join(' ')}</fieldset>`;

function rowsTable(d, key) {
  const rows = d?.[key]?.length ? d[key] : [];
  const n = Math.max(ROWS[key], rows.length);
  return `<div class="table-wrap"><table class="formgrid" data-rows="${key}">
    <tr>${COLS[key].map(([, l]) => `<th>${l}</th>`).join('')}</tr>
    ${Array.from({ length: n }, (_, i) => `<tr>${COLS[key].map(([c]) => `<td><input name="${key}.${i}.${c}" value="${esc(rows[i]?.[c] ?? '')}"></td>`).join('')}</tr>`).join('')}
  </table></div><button type="button" class="small" data-addrow="${key}">+ Add a row</button>`;
}

const refereeBlock = (d, i, title) => `<fieldset class="referee"><legend>${title}</legend><div class="grid2">
  ${REFEREE_FIELDS.map(([k, l]) => `<label>${l}<input name="referees.${i}.${k}" value="${esc(d?.referees?.[i]?.[k] ?? '')}" ${k === 'email' ? 'type="email"' : ''}></label>`).join('')}
</div></fieldset>`;

/** The application form (all sections), filled with any saved answers. The signature canvas is #appSig. */
export function appFormHTML(d = {}, { brand = 'Fun Fest' } = {}) {
  const R = recText();
  return `<form id="appForm" class="stack appform">
    <section class="card"><h2>Vacancy details</h2><div class="grid2">
      ${input(d, 'job_title', 'Job title')}${input(d, 'closing_date', 'Closing date')}</div></section>
    <section class="card"><h2>Personal details</h2>
      ${input(d, 'full_name', 'Full name *', 'required autocomplete="name"')}
      ${area(d, 'address', 'Address *', 2)}
      <div class="grid3">${input(d, 'tel_day', 'Telephone: daytime', 'type="tel"')}${input(d, 'tel_evening', 'Evening', 'type="tel"')}${input(d, 'mobile', 'Mobile *', 'type="tel" required')}</div>
      <div class="grid2">${input(d, 'email', 'Email address *', 'type="email" required')}${input(d, 'ni_number', 'NI number')}</div>
      ${yesNo(d, 'email_ok', 'Are you happy to receive correspondence by email (e.g. an invite to interview)?')}
    </section>
    <section class="card"><h2>Present or most recent employer</h2>
      ${area(d, 'emp_name_address', 'Name and full postal address of employer', 2)}
      <div class="grid2">${input(d, 'emp_job_title', 'Job title')}${input(d, 'emp_salary', 'Salary')}</div>
      <div class="grid3">${input(d, 'emp_from', 'Date from')}${input(d, 'emp_to', 'Date to')}${input(d, 'emp_notice', 'Notice period')}</div>
      ${input(d, 'emp_reason', 'Reason for leaving')}
      ${area(d, 'emp_duties', 'Brief details of duties and responsibilities', 4)}
    </section>
    <section class="card"><h2>Employment history</h2>
      <p class="small">It is essential to include details of ALL employment, including any breaks in employment history and the reason for the break. References may be sought from your previous employers.</p>
      ${yesNo(d, 'consult_before', 'Do you wish to be consulted before your previous employers are approached?')}
      ${rowsTable(d, 'history')}
    </section>
    <section class="card"><h2>Relevant qualifications and education</h2>${rowsTable(d, 'quals')}
      <p class="small muted">If you are invited to interview, you will be asked to bring your original certificates with you.</p></section>
    <section class="card"><h2>Relevant training / continuous professional development</h2>${rowsTable(d, 'training')}</section>
    <section class="card"><h2>References</h2>
      <p class="small">Please provide details of ${NUM[R.refsNeeded - 1]} reference${R.refsNeeded === 1 ? '' : 's'}, ${R.refsNeeded === 1 ? 'who' : 'one of whom'} must be your current or most recent employer. Family members may not be used as referees. Any offer of appointment will be subject to references which are satisfactory to our purposes.</p>
      ${Array.from({ length: R.refsNeeded }, (_, i) => refereeBlock(d, i, refTitle(i) + ' *')).join('')}
      ${yesNo(d, 'refs_before_interview', 'Can references be taken up prior to interview?')}
    </section>
    <section class="card"><h2>Rehabilitation of Offenders</h2>
      <p class="small">${esc(R.rehab)}</p>
      ${yesNo(d, 'convictions', 'Have you, at any time, received, or do you have pending, a caution, reprimand, final warning or conviction? *')}
      ${area(d, 'conviction_details', 'If ‘yes’, please give full details', 3)}
    </section>
    <section class="card"><h2>Relevant skills and experience</h2>
      ${area(d, 'skills', 'Tell us about your relevant skills and experience', 5)}
      <h3>Safeguarding</h3><p class="small">${esc(R.safeguarding)}</p><p class="small">${esc(safeguardingContact(R.safeguardingPhone))}</p>
      <h3>Data protection</h3><p class="small">${esc(GDPR(brand))}</p>
      <p class="small">Please tick against each statement to confirm you have read the above and consent to us holding your personal data: *</p>
      ${R.consents.map((c, i) => `<label class="inline consent"><input type="checkbox" name="consent.${i}" ${d?.consent?.[i] ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
      <p class="small muted">Ticking the above boxes and signing below confirms you have read and understood the above statements and give us consent to contact you regarding relevant matters.</p>
    </section>
    <section class="card"><h2>Declaration</h2>
      <p class="small">${esc(R.declaration)}</p>
      ${input(d, 'name_caps', 'Name in full (capital letters) *', 'required style="text-transform:uppercase"')}
      <label>Signature *</label>
      <canvas id="appSig" class="sigpad" style="width:100%;height:150px;border:1px solid var(--line);border-radius:10px;background:#fff"></canvas>
      <div class="row"><button type="button" class="small" id="appSigClear">Clear signature</button></div>
    </section>
  </form>`;
}

/** Read the form into the saved shape. */
export function readAppForm(form) {
  const R = recText();
  const d = { history: [], quals: [], training: [], referees: Array.from({ length: R.refsNeeded }, () => ({})), consent: R.consents.map(() => false) };
  for (const el of form.querySelectorAll('input, textarea')) {
    if (!el.name || el.type === 'file') continue;
    if (el.type === 'radio') { if (el.checked) d[el.name] = el.value; continue; }
    const val = el.type === 'checkbox' ? el.checked : el.value.trim();
    const parts = el.name.split('.');
    if (parts.length === 1) { d[el.name] = val; continue; }
    const [key, idx, field] = parts;
    if (key === 'consent') { d.consent[+idx] = !!val; continue; }
    (d[key][+idx] ||= {});
    if (field) d[key][+idx][field] = val;
  }
  for (const k of ['history', 'quals', 'training']) d[k] = d[k].filter(r => r && Object.values(r).some(Boolean));
  d.referees = d.referees.map(r => r || {});
  if (d.name_caps) d.name_caps = d.name_caps.toUpperCase();
  return d;
}

/** What is missing before the application can be sent. */
export function appMissing(d, signed) {
  const m = [];
  if (!d.full_name) m.push('your full name');
  if (!d.address) m.push('your address');
  if (!d.mobile) m.push('your mobile number');
  if (!/^\S+@\S+\.\S+$/.test(d.email || '')) m.push('your email address');
  const R = recText();
  Array.from({ length: R.refsNeeded }, (_, i) => i).forEach(i => { const r = d.referees?.[i] || {}; if (!r.name || !/^\S+@\S+\.\S+$/.test(r.email || '')) m.push(`the ${ORD[i]} referee’s name and email`); });
  if (!d.convictions) m.push('the Rehabilitation of Offenders question');
  if (d.convictions === 'Yes' && !d.conviction_details) m.push('details of the caution or conviction');
  if (!(d.consent || []).every(Boolean) || (d.consent || []).length < R.consents.length) m.push('all the data protection ticks');
  if (!d.name_caps) m.push('your name in capitals');
  if (!signed) m.push('your signature');
  return m;
}

const viewRow = (label, val) => `<tr><th>${label}</th><td>${esc(val || '') || '<span class="muted">—</span>'}</td></tr>`;
const viewTable = (rows, cols) => rows?.length ? `<table class="formgrid"><tr>${cols.map(([, l]) => `<th>${l}</th>`).join('')}</tr>
  ${rows.map(r => `<tr>${cols.map(([c]) => `<td>${esc(r[c] || '')}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="muted small">None given.</p>';

/** A read-only copy of the application (admin view and print / PDF). */
export function appViewHTML(d = {}, { brand = 'Fun Fest', signature = null, submittedAt = null } = {}) {
  return `<div class="formview">
    <h1>${esc(brand)}: Application for Employment</h1>
    ${submittedAt ? `<p class="small">Sent ${esc(new Date(submittedAt).toLocaleString('en-GB'))}</p>` : '<p class="small"><b>Draft: not sent yet</b></p>'}
    <h2>Vacancy details</h2><table>${viewRow('Job title', d.job_title)}${viewRow('Closing date', d.closing_date)}</table>
    <h2>Personal details</h2><table>${viewRow('Full name', d.full_name)}${viewRow('Address', d.address)}
      ${viewRow('Telephone (daytime / evening / mobile)', [d.tel_day, d.tel_evening, d.mobile].filter(Boolean).join(' / '))}
      ${viewRow('Email', d.email)}${viewRow('NI number', d.ni_number)}${viewRow('Happy to receive correspondence by email', d.email_ok)}</table>
    <h2>Present or most recent employer</h2><table>${viewRow('Employer', d.emp_name_address)}${viewRow('Job title', d.emp_job_title)}${viewRow('Salary', d.emp_salary)}
      ${viewRow('Dates', [d.emp_from, d.emp_to].filter(Boolean).join(' to '))}${viewRow('Notice period', d.emp_notice)}${viewRow('Reason for leaving', d.emp_reason)}${viewRow('Duties and responsibilities', d.emp_duties)}</table>
    <h2>Employment history</h2><p class="small">Consult before previous employers are approached: ${esc(d.consult_before || '—')}</p>${viewTable(d.history, COLS.history)}
    <h2>Qualifications and education</h2>${viewTable(d.quals, COLS.quals)}
    <h2>Training / CPD</h2>${viewTable(d.training, COLS.training)}
    <h2>References</h2>${(d.referees || []).map((r, i) => `<h3>${i < ORD.length ? refTitle(i) : `Reference ${i + 1}`}</h3>
      <table>${REFEREE_FIELDS.map(([k, l]) => viewRow(l, r?.[k])).join('')}</table>`).join('')}
      <p class="small">References may be taken up before interview: ${esc(d.refs_before_interview || '—')}</p>
    <h2>Rehabilitation of Offenders</h2><table>${viewRow('Caution, reprimand, final warning or conviction', d.convictions)}${viewRow('Details', d.conviction_details)}</table>
    <h2>Relevant skills and experience</h2><p>${esc(d.skills || '—')}</p>
    <h2>Data protection consents</h2><ul>${recText().consents.map((c, i) => `<li>${d.consent?.[i] ? '☑' : '☐'} ${esc(c)}</li>`).join('')}</ul>
    <h2>Declaration</h2><p class="small">${esc(recText().declaration)}</p>
    <table>${viewRow('Name in full', d.name_caps)}<tr><th>Signed</th><td>${signature ? `<img src="${esc(signature)}" alt="signature" style="max-height:80px">` : '<span class="muted">not signed</span>'}</td></tr>
      ${viewRow('Date', submittedAt ? new Date(submittedAt).toLocaleDateString('en-GB') : '')}</table>
  </div>`;
}

/** The referees given on an application. */
export const refereesFromApp = d => (d?.referees || []).filter(r => r?.name);

// ── Reference Request ────────────────────────────────────────

export const REF_QUESTIONS = [
  { k: 'q1', text: 'Please comment on the applicant’s reliability and timekeeping:' },
  { k: 'q2', yn: true, text: 'Has this person ever been involved in disciplinary/performance issues/proceedings?', more: 'If ‘Yes’, please give details:' },
  { k: 'q3', yn: true, text: 'Has the applicant been subject to any disciplinary procedures involving the safety and welfare of children, young people or vulnerable adults (including any sanctions which have expired)?', more: 'If ‘Yes’, please give details including outcome:' },
  { k: 'q4', yn: true, text: 'Has the applicant been the subject of any allegations or concerns raised regarding the safety and welfare of children, young people or vulnerable adults?', more: 'If ‘Yes’, please give details including outcome:' },
  { k: 'q5', yn: true, text: 'Do you consider that there are any reasons why this person would not be suitable for this position?', more: 'If ‘Yes’, please give details:' },
  { k: 'q6', text: 'Please comment on the applicant’s abilities and personal qualities to carry out the duties and responsibilities of the post.' },
  { k: 'q7', text: 'How does the applicant interact with colleagues, clients, customers, children and members of the public?' },
  { k: 'q8', text: 'How would you describe the applicant’s honesty and integrity?' },
  { k: 'q9', yn: true, text: 'If a suitable vacancy arose, would you re-employ this person?', more: 'If ‘No’, please comment:', moreOn: 'No' },
];
const REF_HEAD = [['applicant', 'Name of applicant'], ['post', 'Application for the post of'], ['prev_job', 'Applicant’s job title at previous job'],
  ['dates', 'Dates employed'], ['reason', 'Reason for leaving']];
const REF_SIGN = [['name', 'Name'], ['position', 'Position'], ['how_know', 'How do you know the applicant']];

/** The referee's form. info = { applicant, post, brand } prefills the first fields. */
export function refFormHTML(info = {}, a = {}) {
  const pre = { applicant: info.applicant, post: info.post, ...a };
  return `<form id="refForm" class="stack refform">
    <section class="card"><div class="grid2">${REF_HEAD.map(([k, l]) => input(pre, k, l)).join('')}</div></section>
    <section class="card">${REF_QUESTIONS.map((q, i) => `<div class="refq">
      <p><b>${i + 1}.</b> ${esc(q.text)}${q.yn ? ' *' : ''}</p>
      ${q.yn ? yesNo(a, q.k, 'Answer') : ''}
      <textarea name="${q.k}_text" rows="${q.yn ? 2 : 3}" placeholder="${esc(q.more || '')}">${v(a, q.k + '_text')}</textarea>
    </div>`).join('')}</section>
    <section class="card"><h2>Signed</h2><div class="grid2">${REF_SIGN.map(([k, l]) => input(a, k, l + ' *', 'required')).join('')}</div>
      <label>Signature *</label>
      <canvas id="refSig" class="sigpad" style="width:100%;height:150px;border:1px solid var(--line);border-radius:10px;background:#fff"></canvas>
      <div class="row"><button type="button" class="small" id="refSigClear">Clear signature</button></div>
    </section>
  </form>`;
}

export function readRefForm(form) {
  const a = {};
  for (const el of form.querySelectorAll('input, textarea')) {
    if (!el.name) continue;
    if (el.type === 'radio') { if (el.checked) a[el.name] = el.value; continue; }
    a[el.name] = el.value.trim();
  }
  return a;
}

export function refMissing(a, signed) {
  const m = [];
  REF_QUESTIONS.forEach((q, i) => {
    if (q.yn && !a[q.k]) m.push(`an answer to question ${i + 1}`);
    if (q.yn && a[q.k] === (q.moreOn || 'Yes') && !a[q.k + '_text']) m.push(`details for question ${i + 1}`);
  });
  for (const [k, l] of REF_SIGN) if (!a[k]) m.push(l.toLowerCase());
  if (!signed) m.push('your signature');
  return m;
}

/** A YES to questions 2–5 or a NO to 9 needs a closer look. */
export const refConcerns = a => REF_QUESTIONS.filter(q => q.yn && a?.[q.k] === (q.k === 'q9' ? 'No' : 'Yes')).map(q => REF_QUESTIONS.indexOf(q) + 1);

export function refViewHTML(a = {}, { brand = 'Fun Fest', referee = {}, signature = null, submittedAt = null } = {}) {
  return `<div class="formview">
    <h1>${esc(brand)}: Reference Request</h1>
    <p class="small">From ${esc(referee.name || a.name || '')}${referee.organisation ? `, ${esc(referee.organisation)}` : ''}${submittedAt ? ` · received ${esc(new Date(submittedAt).toLocaleString('en-GB'))}` : ''}</p>
    <table>${REF_HEAD.map(([k, l]) => viewRow(l, a[k])).join('')}</table>
    ${REF_QUESTIONS.map((q, i) => `<h3>${i + 1}. ${esc(q.text)}</h3>${q.yn ? `<p><b>${esc(a[q.k] || '—')}</b></p>` : ''}<p>${esc(a[q.k + '_text'] || '') || (q.yn ? '' : '—')}</p>`).join('')}
    <table>${REF_SIGN.map(([k, l]) => viewRow(l, a[k])).join('')}
      <tr><th>Signed</th><td>${signature ? `<img src="${esc(signature)}" alt="signature" style="max-height:80px">` : ''}</td></tr>
      ${viewRow('Date', submittedAt ? new Date(submittedAt).toLocaleDateString('en-GB') : '')}</table>
  </div>`;
}

/** Ticks for the staff list: ✓ per reference received, ○ for each still needed. */
export function refTicks(requests = [], needed = recText().refsNeeded) {
  const done = requests.filter(r => r.submitted_at).length;
  const sent = requests.filter(r => r.sent_at && !r.submitted_at).length;
  const marks = '✓'.repeat(Math.min(done, needed)) + '○'.repeat(Math.max(0, needed - done));
  return { done, sent, needed, complete: done >= needed, label: `${marks} ${done}/${needed}` };
}

export const FORM_PRINT_CSS = `body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;margin:24px}
  h1{font-size:18px;margin:0 0 6px}h2{font-size:14px;margin:16px 0 4px;border-bottom:1px solid #ccc}h3{font-size:12px;margin:10px 0 2px}
  table{border-collapse:collapse;width:100%;margin:4px 0}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
  th{background:#f5f3fa;width:32%}.muted{color:#777}.small{font-size:11px}ul{padding-left:18px}`;
