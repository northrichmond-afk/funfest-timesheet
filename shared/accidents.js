// Accident / incident / near miss forms (the 2021 form, migration 060): questions shared by the admin Dashboard
// (record, parent signs at collection), the staff app (parent signs at collection) and the signed PDF
// (PDFs are made on demand; forms are kept in the database).

import { esc } from './ui.js';
import { bodyMapHTML, cleanMarks } from './bodymap.js';

// [[slug, label]], filled from the clubs table by loadClubs() (shared/clubs.js)
export const CLUB_OPTIONS = [];
export const clubLabel = k => (CLUB_OPTIONS.find(c => c[0] === k) || [k, k])[1];

// Guess the club from a venue name: the club whose name or code is in it, else the first club
export function clubFromSiteName(name) {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hit = CLUB_OPTIONS.find(([k, l]) => n.includes(k) || n.includes(String(l).toLowerCase().replace(/[^a-z0-9]/g, '')));
  return (hit || CLUB_OPTIONS[0] || [''])[0];
}

// [column, label, type, extra]: the questions of the "Accident / Incident / near miss Form (2021)" (migration 060)
export const INVOLVED = ['Child', 'Adult', 'Member of staff'];
export const HEAD_INJURY_URL = 'https://www.nhs.uk/conditions/minor-head-injury/';
export const ACCIDENT_FIELDS = [
  ['involved', 'Who was involved in the accident / incident?', 'select', { options: INVOLVED, blank: false }],
  ['child_name', 'Name (in full)', 'text', { required: true }],
  ['date_of_birth', 'Date of birth', 'date'],
  ['child_age_group', 'Age group (children)', 'text', { placeholder: 'e.g. 5-7 Years', list: ['3-4 Years', '5-7 Years', '8-12 Years'] }],
  ['occurred_at', 'Date and time of the accident / incident', 'datetime-local', { required: true }],
  ['location', 'Place the incident occurred', 'text', { placeholder: 'e.g. playground, hall, toilets' }],
  ['lead_up', 'Explain fully the events leading up to the incident', 'textarea', { required: true, rows: 3 }],
  ['what_happened', 'Details of the accident / incident, including details of any injury (attach a body map if needed)', 'textarea', { required: true, rows: 4 }],
  ['body_map', 'Body map: mark where the injury is', 'bodymap'],
  ['first_aid', 'First aid provided (please explain)', 'textarea', { rows: 3, placeholder: 'e.g. cleaned with water, plaster applied, ice pack 10 min' }],
  ['head_monitoring', 'If a monitoring form was used, explain why (it must be used for head bumps, and the information shared with parents)', 'textarea', { rows: 2 }],
  ['head_info_shared', 'The NHS head injury information has been shared with the parent', 'checkbox', { help: HEAD_INJURY_URL }],
  ['witnesses', 'Staff / witness (name in full)', 'text'],
];
// The office-use part (managers / admins only)
export const OFFICE_FIELDS = [
  ['manager_name', 'Manager (name in full)', 'text'],
  ['ofsted_reportable', 'Is this accident / incident reportable to Ofsted?', 'yesno'],
  ['riddor_reportable', 'Is this accident / incident reportable to RIDDOR?', 'yesno'],
  ['office_action', 'Action taken: details of communication, dates, next steps and by whom, risk assessments updated and communicated to all staff (evidence of this?)', 'textarea', { rows: 4 }],
];

const pad = n => String(n).padStart(2, '0');
export function toLocalInput(ts) {
  const d = ts ? new Date(ts) : new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fmtWhen = ts => new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function fieldHTML([k, label, type, x = {}], r) {
  const v = k === 'occurred_at' ? toLocalInput(r.occurred_at) : (r[k] ?? '');
  const req = x.required ? ' required' : '';
  if (type === 'textarea') return `<label>${esc(label)}<textarea name="${k}" rows="${x.rows || 3}"${req} placeholder="${esc(x.placeholder || '')}">${esc(v)}</textarea></label>`;
  if (type === 'select') return `<label>${esc(label)}<select name="${k}">${x.blank === false ? '' : '<option value="">—</option>'}${x.options.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  if (type === 'yesno') return `<label>${esc(label)}<select name="${k}"><option value="">—</option><option value="yes" ${v === true ? 'selected' : ''}>Yes</option><option value="no" ${v === false ? 'selected' : ''}>No</option></select></label>`;
  if (type === 'checkbox') return `<label class="check"><input type="checkbox" name="${k}" ${v === true ? 'checked' : ''}> <span>${esc(label)}${x.help ? ` (<a href="${esc(x.help)}" target="_blank" rel="noopener">NHS: minor head injury</a>)` : ''}</span></label>`;
  if (type === 'bodymap') {
    const m = cleanMarks(v);
    return `<div class="bodymap-field"><div class="small" style="font-weight:600">${esc(label)}</div>
      <input type="hidden" name="${k}" value="${esc(JSON.stringify(m))}">
      <div class="bm-preview">${m.length ? bodyMapHTML(m, { width: '220' }) : '<span class="small muted">No areas marked.</span>'}</div>
      <button type="button" data-bodymap="${k}">🩹 ${m.length ? 'Change the body map' : 'Mark on the body map'}</button></div>`;
  }
  const list = x.list ? ` list="dl_${k}"` : '';
  return `<label>${esc(label)}<input type="${type}" name="${k}" value="${esc(v)}"${req}${list} placeholder="${esc(x.placeholder || '')}">${x.list ? `<datalist id="dl_${k}">${x.list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</label>`;
}

/** skip: questions left out (e.g. those staff can't change when they sign as witness). */
export function accidentFormHTML(r = {}, { clubs = true, skip = [] } = {}) {
  r = { involved: 'Child', ...r };
  return `${clubs ? `<label>Club<select name="club">${CLUB_OPTIONS.map(([k, l]) => `<option value="${k}" ${r.club === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    ${ACCIDENT_FIELDS.filter(([k]) => !skip.includes(k)).map(f => fieldHTML(f, r)).join('')}`;
}
export const officeFormHTML = (r = {}) => OFFICE_FIELDS.map(f => fieldHTML(f, r)).join('');

/** The answers in a form (pure apart from FormData). fields: which list (ACCIDENT_FIELDS or OFFICE_FIELDS). */
export function readAccidentForm(form, fields = ACCIDENT_FIELDS) {
  const f = new FormData(form);
  const row = {};
  if (fields === ACCIDENT_FIELDS && f.has('club')) row.club = f.get('club');
  for (const [k, , type] of fields) {
    const v = String(f.get(k) ?? '').trim();
    if (type === 'checkbox') row[k] = f.has(k);
    else if (type === 'bodymap') { try { row[k] = cleanMarks(JSON.parse(v || '[]')); } catch { row[k] = []; } }
    else if (type === 'yesno') row[k] = v === 'yes' ? true : v === 'no' ? false : null;
    else row[k] = k === 'occurred_at' ? (v ? new Date(v).toISOString() : null) : (v || null);
  }
  return row;
}

const yn = v => (v === true ? 'Yes' : v === false ? 'No' : '');
const ukDate = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
/** [label, value] rows of a form, as the parent reads it (and the PDF prints it). Older forms' questions show when answered. */
export function accidentRows(r) {
  return [
    ['Who was involved', r.involved || 'Child'],
    ['Name', r.child_name + (r.child_age_group ? ` (${r.child_age_group})` : '')],
    ['Date of birth', ukDate(r.date_of_birth)],
    ['Date and time', r.occurred_at ? fmtWhen(r.occurred_at) : ''],
    ['Place', r.location],
    ['Events leading up to it', r.lead_up],
    ['Details, including any injury', r.what_happened],
    ['Injury', r.injury],
    ['First aid provided', r.first_aid],
    ['Monitoring form (head bump)', r.head_monitoring],
    ['Head injury information shared', r.head_info_shared ? 'Yes' : (r.head_monitoring ? 'No' : '')],
    ['Treated by', r.treated_by],
    ['Staff / witness', r.witnesses],
  ].filter(([k, v]) => v || ['Name', 'Details, including any injury'].includes(k));
}
export const officeRows = r => [
  ['Manager', r.manager_name], ['Reportable to Ofsted', yn(r.ofsted_reportable)], ['Reportable to RIDDOR', yn(r.riddor_reportable)],
  ['Action taken', r.office_action],
].filter(([, v]) => v);

// Read-only summary (what the parent reads before signing)
export function accidentViewHTML(r) {
  const rows = accidentRows(r);
  const marks = cleanMarks(r.body_map);
  const map = marks.length ? `<div style="margin-top:.4rem"><div class="small" style="font-weight:600">Body map (${marks.length} area${marks.length === 1 ? '' : 's'} marked)</div><div>${bodyMapHTML(marks, { width: '300' })}</div></div>` : '';
  return `<table class="small">${rows.map(([k, v]) => `<tr><th style="width:34%;font-weight:600">${esc(k)}</th><td style="white-space:pre-wrap">${esc(v || '—')}</td></tr>`).join('')}</table>${map}`;
}

// "Accident - Sam Example - 2026-11-21 1015.pdf" in "2026-11"
export function accidentFile(r) {
  const d = new Date(r.occurred_at);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const safe = s => String(s || '').replace(/[/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { folder: day.slice(0, 7), name: `Accident - ${safe(r.child_name)} - ${day} ${pad(d.getHours())}${pad(d.getMinutes())}.pdf` };
}

// ── Accident forms at collection (migration 058) ──
// When a child is signed out, any unsigned accident form for them at that club is shown with the register step and the
// one signature signs both. Forms have only the child's name typed by staff, so names are compared loosely:
// same words ignoring case and spaces, or every word of the form's name (two or more) is in the child's booked name
// ("Ava Patel" matches "Ava Maria Patel"). Must match accident_name_match() in the database.
export const accidentNameKey = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export function accidentNameMatch(form, child) {
  const f = accidentNameKey(form), c = accidentNameKey(child);
  if (!f || !c) return false;
  if (f === c) return true;
  const fw = f.split(' '), cw = c.split(' ');
  return fw.length >= 2 && fw.every(w => cw.includes(w));
}
/** The unsigned forms (any order) that belong to any of these children (by register key, else by name), oldest first. */
export const accidentsFor = (forms, names, keys = []) => (forms || [])
  .filter(a => !a.signed_at && (a.involved || 'Child') === 'Child'
    && ((a.child_key && (keys || []).includes(a.child_key)) || (names || []).some(n => accidentNameMatch(a.child_name, n))))
  .sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));

/** The part of the sign-out step that shows the forms and asks the parent to confirm they've read them. */
export function accidentSignBlock(forms) {
  if (!forms?.length) return '';
  const n = forms.length;
  return `<div class="accident-sign" style="border:2px solid #e8590c;border-radius:10px;padding:.6rem .8rem;background:#fff4e6">
    <h3 style="margin:.1rem 0 .4rem">🩹 ${n === 1 ? 'Accident form' : `${n} accident forms`} to sign</h3>
    <p class="small" style="margin:.2rem 0 .5rem">Please show the parent / carer and ask them to read ${n === 1 ? 'it' : 'them'}. Their signature below signs the register and ${n === 1 ? 'the form' : 'the forms'}.</p>
    ${forms.map(a => `<div style="margin-bottom:.5rem">${accidentViewHTML(a)}</div>`).join('')}
    <label>Parent’s comments (optional)<textarea name="accComments" rows="2"></textarea></label>
    <label class="check"><input type="checkbox" name="accOk"> <span>I have been told about ${n === 1 ? 'this accident' : 'these accidents'} and have read the ${n === 1 ? 'report' : 'reports'}.</span></label>
  </div>`;
}

// ── Picking the child on a new accident form from the day's booked children ──
/** Children booked that day as {name, ageGroup, key, here}: those who arrived at the club that day first, then by name
 *  (pure, tested). arrived: the register keys of the children who arrived that day. */
export const childChoices = (kids, arrived = []) => [...new Map((kids || []).map(k => [accidentNameKey(k.name),
  { name: k.name, ageGroup: k.ageGroup || '', key: k.key || null, here: !!(k.key && arrived.includes(k.key)) }])).values()]
  .sort((a, b) => (b.here - a.here) || a.name.localeCompare(b.name));

// ── Staff / witness: names picked from the staff at the club that day ──
/** Adds the name to a comma-separated list, or takes it out if it's there (case and spaces ignored). */
export function toggleName(list, name) {
  const parts = String(list || '').split(',').map(x => x.trim()).filter(Boolean);
  const i = parts.findIndex(p => accidentNameKey(p) === accidentNameKey(name));
  if (i >= 0) parts.splice(i, 1); else parts.push(String(name).trim());
  return parts.join(', ');
}
/** The ids of the picked staff whose names are still in the list (so a name deleted by hand drops its link). */
export const linkedStaff = (list, staff) => (staff || [])
  .filter(s => String(list || '').split(',').some(p => accidentNameKey(p) === accidentNameKey(s.name))).map(s => s.id);
/** The booked child whose name is exactly what was typed (case and spaces ignored), else null. */
export const findChild = (choices, typed) => (choices || []).find(c => accidentNameKey(c.name) === accidentNameKey(typed)) || null;

/** Wires the form's "Mark on the body map" button: opens the map, keeps the marks in the hidden field, redraws the preview. */
export function wireBodyMap(form) {
  form.querySelectorAll('[data-bodymap]').forEach(b => b.onclick = async () => {
    const { editBodyMap } = await import('./bodymap.js');
    const input = form.querySelector(`[name=${b.dataset.bodymap}]`);
    let cur = [];
    try { cur = JSON.parse(input.value || '[]'); } catch { cur = []; }
    const m = await editBodyMap(cur);
    if (!m) return;
    input.value = JSON.stringify(m);
    b.closest('.bodymap-field').querySelector('.bm-preview').innerHTML = m.length ? bodyMapHTML(m, { width: '220' }) : '<span class="small muted">No areas marked.</span>';
    b.textContent = `🩹 ${m.length ? 'Change the body map' : 'Mark on the body map'}`;
  });
}

// ── Details kept about a child between forms (migration 073: child_details) ──
/** The child_details row to keep from a saved accident form: only for a child picked from the register (child_key)
 *  with a date of birth; else null (pure, tested). */
export function childDetailsFrom(row, by) {
  if (!row || row.involved !== 'Child' || !row.child_key || !row.club || !row.date_of_birth) return null;
  return { club: row.club, child_key: row.child_key, child_name: row.child_name || null, date_of_birth: row.date_of_birth,
    updated_at: new Date().toISOString(), updated_by: by || null };
}

/** The values for the 'accident' email template (pure, tested). */
export function accidentEmailVars(a, parentName = '') {
  const d = a?.occurred_at ? new Date(a.occurred_at) : null;
  const nth = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  const date = d ? `${nth(+d.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' }))} ${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' })}` : '';
  const child = String(a?.child_name || '').trim() || 'your child';
  const first = String(parentName || '').trim().split(/\s+/)[0] || 'Parent';
  return { first_name: first, child, date,
    sign_note: a?.signed_at ? 'Thank you for signing it.' : `Please read it and sign it when you collect ${child.split(/\s+/)[0]}, or reply to this email to confirm you have read it.` };
}

// ── Staff / witness signature asked for (migration 101) ──
/** Who to suggest: the staff named on the form (linked, else by exact name), then whoever recorded it; else ''. staff: [{id, name, status}]. */
export function witnessToAsk(a, staff) {
  const can = (staff || []).filter(s => ['active', 'invited'].includes(s.status)), has = id => can.some(s => s.id === id);
  return [a?.witness_asked_id, ...(a?.staff_ids || []), ...linkedStaff(a?.witnesses, can), a?.reported_by].find(id => id && has(id)) || '';
}
// Staff app: the bell item, and the card at the top of every tab
export const witnessItem = forms => ({ key: 'witness', level: 'bad', go: 'witness', text: `${forms.length === 1 ? 'An accident form needs' : `${forms.length} accident forms need`} your signature.` });
export const witnessCard = forms => (forms.length ? `<div class="card notif notif-bad" id="witnessCard"><h2>🩹 ${forms.length === 1 ? 'An accident form needs' : `${forms.length} accident forms need`} your signature</h2>
  ${forms.map(f => `<div class="shift-line"><div><strong>${esc(f.child_name)}</strong><div class="small muted">${esc(f.club)} · ${esc(fmtWhen(f.occurred_at))}</div></div>
    <button type="button" class="primary" data-witness="${esc(f.id)}">Read and sign</button></div>`).join('')}
  <p class="small muted">You can sign from home.</p></div>` : '');

// Staff correct the form before signing it (migration 102): everything but these and the manager's part
export const WITNESS_FIXED = ['child_name', 'date_of_birth'];
/** Only the answers that are different now (before / after: readAccidentForm rows). */
export const changedAnswers = (before, after) => Object.fromEntries(Object.entries(after)
  .filter(([k, v]) => !WITNESS_FIXED.includes(k) && JSON.stringify(v ?? null) !== JSON.stringify(before[k] ?? null)));
/** What staff changed when they signed, for admins: [{at, by, items: [[question, answer before]]}]. */
export const witnessChanges = a => (a?.witness_changes || []).map(c => ({ at: c.at, by: c.by, items: ACCIDENT_FIELDS.filter(([k]) => k in (c.before || {})).map(([k, label, type]) => {
  const v = c.before[k];
  return [label, type === 'bodymap' ? `${cleanMarks(v).length} area(s) marked` : type === 'checkbox' ? (v ? 'Yes' : 'No') : k === 'occurred_at' ? fmtWhen(v) : v || '(empty)'];
}) }));
