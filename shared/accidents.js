// Accident / injury forms: fields shared by the staff app (record), the admin Today page (parent
// signs at collection) and the signed PDF filed in iCloud › FunFest › Accidents.

import { esc } from './ui.js';

// [[slug, label]], filled from the clubs table by loadClubs() (shared/clubs.js)
export const CLUB_OPTIONS = [];
export const clubLabel = k => (CLUB_OPTIONS.find(c => c[0] === k) || [k, k])[1];

// Guess the club from a venue name: the club whose name or code is in it, else the first club
export function clubFromSiteName(name) {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hit = CLUB_OPTIONS.find(([k, l]) => n.includes(k) || n.includes(String(l).toLowerCase().replace(/[^a-z0-9]/g, '')));
  return (hit || CLUB_OPTIONS[0] || [''])[0];
}

// [column, label, type, extra]
export const ACCIDENT_FIELDS = [
  ['child_name', 'Child’s full name', 'text', { required: true }],
  ['child_age_group', 'Age group', 'text', { placeholder: 'e.g. 5-7 Years', list: ['3-4 Years', '5-7 Years', '8-12 Years'] }],
  ['occurred_at', 'Date and time of the accident', 'datetime-local', { required: true }],
  ['location', 'Where did it happen?', 'text', { placeholder: 'e.g. playground, hall, toilets' }],
  ['what_happened', 'What happened?', 'textarea', { required: true, rows: 4 }],
  ['injury', 'Injury (what and where on the body)', 'textarea', { rows: 2, placeholder: 'e.g. small graze on left knee' }],
  ['first_aid', 'First aid / action taken', 'textarea', { rows: 3, placeholder: 'e.g. cleaned with water, plaster applied, ice pack 10 min' }],
  ['treated_by', 'Treated by', 'text'],
  ['witnesses', 'Witnesses', 'text'],
  ['parent_informed_how', 'How will the parent be told?', 'select', { options: ['At collection', 'By phone', 'Phoned and at collection'] }],
];

const pad = n => String(n).padStart(2, '0');
export function toLocalInput(ts) {
  const d = ts ? new Date(ts) : new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fmtWhen = ts => new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function accidentFormHTML(r = {}, { clubs = true } = {}) {
  const field = ([k, label, type, x = {}]) => {
    const v = k === 'occurred_at' ? toLocalInput(r.occurred_at) : (r[k] ?? '');
    const req = x.required ? ' required' : '';
    if (type === 'textarea') return `<label>${esc(label)}<textarea name="${k}" rows="${x.rows || 3}"${req} placeholder="${esc(x.placeholder || '')}">${esc(v)}</textarea></label>`;
    if (type === 'select') return `<label>${esc(label)}<select name="${k}"><option value="">—</option>${x.options.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    const list = x.list ? ` list="dl_${k}"` : '';
    return `<label>${esc(label)}<input type="${type}" name="${k}" value="${esc(v)}"${req}${list} placeholder="${esc(x.placeholder || '')}">${x.list ? `<datalist id="dl_${k}">${x.list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</label>`;
  };
  return `${clubs ? `<label>Club<select name="club">${CLUB_OPTIONS.map(([k, l]) => `<option value="${k}" ${r.club === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    ${ACCIDENT_FIELDS.map(field).join('')}`;
}

export function readAccidentForm(form) {
  const f = new FormData(form);
  const row = {};
  if (f.has('club')) row.club = f.get('club');
  for (const [k] of ACCIDENT_FIELDS) {
    const v = String(f.get(k) ?? '').trim();
    row[k] = k === 'occurred_at' ? (v ? new Date(v).toISOString() : null) : (v || null);
  }
  return row;
}

// Read-only summary (what the parent reads before signing)
export function accidentViewHTML(r) {
  const rows = [
    ['Child', r.child_name + (r.child_age_group ? ` (${r.child_age_group})` : '')],
    ['When', fmtWhen(r.occurred_at)],
    ['Where', r.location], ['What happened', r.what_happened], ['Injury', r.injury],
    ['First aid / action taken', r.first_aid], ['Treated by', r.treated_by], ['Witnesses', r.witnesses],
  ];
  return `<table class="small">${rows.map(([k, v]) => `<tr><th style="width:34%;font-weight:600">${esc(k)}</th><td style="white-space:pre-wrap">${esc(v || '—')}</td></tr>`).join('')}</table>`;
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
/** The unsigned forms (any order) that belong to any of these children, oldest first. */
export const accidentsFor = (forms, names) => (forms || [])
  .filter(a => !a.signed_at && (names || []).some(n => accidentNameMatch(a.child_name, n)))
  .sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));

/** The part of the sign-out step that shows the forms and asks the parent to confirm they've read them. */
export function accidentSignBlock(forms) {
  if (!forms?.length) return '';
  const n = forms.length;
  return `<div class="accident-sign" style="border:2px solid #e8590c;border-radius:10px;padding:.6rem .8rem;background:#fff4e6">
    <h3 style="margin:.1rem 0 .4rem">🩹 ${n === 1 ? 'Accident form' : `${n} accident forms`} to sign</h3>
    <p class="small" style="margin:.2rem 0 .5rem">Please show the parent / carer and ask them to read ${n === 1 ? 'it' : 'them'}. Their signature below signs the register and ${n === 1 ? 'the form' : 'the forms'}.</p>
    ${forms.map(a => `<div style="margin-bottom:.5rem">${accidentViewHTML(a)}</div>`).join('')}
    <label class="check"><input type="checkbox" name="accOk"> <span>I have been told about ${n === 1 ? 'this accident' : 'these accidents'} and have read the ${n === 1 ? 'report' : 'reports'}.</span></label>
  </div>`;
}

// ── Picking the child on a new accident form from the day's booked children ──
/** Children booked that day as {name, ageGroup}, by name (pure, tested). */
export const childChoices = kids => [...new Map((kids || []).map(k => [accidentNameKey(k.name), { name: k.name, ageGroup: k.ageGroup || '' }])).values()]
  .sort((a, b) => a.name.localeCompare(b.name));
/** The booked child whose name is exactly what was typed (case and spaces ignored), else null. */
export const findChild = (choices, typed) => (choices || []).find(c => accidentNameKey(c.name) === accidentNameKey(typed)) || null;
