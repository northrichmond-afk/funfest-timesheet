// Accident / incident / near miss forms (the 2021 form, migration 060): questions shared by the admin Dashboard
// (record, parent signs at collection), the staff app (parent signs at collection) and the signed PDF filed in
// iCloud › FunFest › Accidents.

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

// A clear "📋 Paste" button under each text box: puts what was copied (e.g. from a WhatsApp message or notes) into it
const pasteBtn = k => `<button type="button" class="paste-btn" data-paste="${k}" title="Paste what you copied into this box">📋 Paste</button>`;
/** Pasted text added to what's in a box: on a new line in a text area, after a space in a one-line box (pure, tested). */
export function withPasted(cur, text, multiline) {
  const t = String(text || '').trim(), c = String(cur || '').replace(/\s+$/, '');
  if (!t) return String(cur || '');
  if (!c) return t;
  return multiline ? `${c}\n${t}` : `${c} ${t.replace(/\s+/g, ' ')}`;
}
/** Wires the 📋 Paste buttons of a form (reads the clipboard; the browser may ask once to allow it). */
export function wirePaste(form) {
  form.querySelectorAll('[data-paste]').forEach(b => b.onclick = async () => {
    const box = form.elements[b.dataset.paste];
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { b.textContent = 'Nothing copied'; setTimeout(() => { b.textContent = '📋 Paste'; }, 1500); return; }
      box.value = withPasted(box.value, text, box.tagName === 'TEXTAREA');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
      b.textContent = '✓ Pasted'; setTimeout(() => { b.textContent = '📋 Paste'; }, 1500);
    } catch {
      box.focus();
      b.textContent = 'Press and hold the box, then Paste'; setTimeout(() => { b.textContent = '📋 Paste'; }, 3000);
    }
  });
}

function fieldHTML([k, label, type, x = {}], r) {
  const v = k === 'occurred_at' ? toLocalInput(r.occurred_at) : (r[k] ?? '');
  const req = x.required ? ' required' : '';
  if (type === 'textarea') return `<label>${esc(label)}<textarea name="${k}" rows="${x.rows || 3}"${req} placeholder="${esc(x.placeholder || '')}">${esc(v)}</textarea></label>${pasteBtn(k)}`;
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
  return `<label>${esc(label)}<input type="${type}" name="${k}" value="${esc(v)}"${req}${list} placeholder="${esc(x.placeholder || '')}">${x.list ? `<datalist id="dl_${k}">${x.list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</label>${type === 'text' ? pasteBtn(k) : ''}`;
}

export function accidentFormHTML(r = {}, { clubs = true } = {}) {
  r = { involved: 'Child', ...r };
  return `${clubs ? `<label>Club<select name="club">${CLUB_OPTIONS.map(([k, l]) => `<option value="${k}" ${r.club === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    ${ACCIDENT_FIELDS.map(f => fieldHTML(f, r)).join('')}`;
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
