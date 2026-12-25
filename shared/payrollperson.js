// A person's payroll details for HMRC (Employees › double-click › Payroll): choices, checks and what's still missing.
// Pure functions, tested in tests/payrollperson.test.js. Data: migration 090 (payroll_people through payroll_person_get / _save).
import { ukPostcode } from './postcode.js';

export const NI_LETTERS = [
  ['A', 'A: standard (21 or over)'], ['M', 'M: under 21'], ['H', 'H: apprentice under 25'], ['C', 'C: over State Pension age'],
  ['B', 'B: married women with a reduced rate certificate'], ['J', 'J: pays NI in another job (HMRC certificate)'], ['Z', 'Z: under 21 and pays NI in another job'],
  ['V', 'V: veteran, first year of work'], ['X', 'X: no NI (e.g. under 16)'],
];
export const STARTER = [
  ['A', 'A: first job since 6 April, and no taxable benefits or pension'],
  ['B', 'B: only job now, but had another job or taxable benefits since 6 April'],
  ['C', 'C: has another job, or gets a pension'],
];
export const HOURS_BANDS = [
  ['A', 'A: up to 15.99 hours a week'], ['B', 'B: 16 to 23.99 hours'], ['C', 'C: 24 to 29.99 hours'], ['D', 'D: 30 hours or more'], ['E', 'E: no regular hours'],
];
export const LOANS = [['1', 'Plan 1'], ['2', 'Plan 2'], ['4', 'Plan 4 (Scotland)'], ['5', 'Plan 5']];

/** Names shown for the fields in "missing" lists and the change log. */
export const FIELD_LABELS = {
  forename: 'First name', surname: 'Surname', gender: 'Gender', date_of_birth: 'Date of birth', ni_number: 'NI number', no_ni: 'No NI number yet',
  address1: 'Address', address2: 'Address line 2', town: 'Town', county: 'County', postcode: 'Postcode', country: 'Country', payroll_id: 'Payroll ID',
  start_date: 'Start date', leaving_date: 'Leaving date', already_reported: 'Already on payroll', starter_declaration: 'Starter declaration',
  p45_leaving_date: 'P45 leaving date', p45_tax_code: 'P45 tax code', p45_month1: 'P45 month 1', p45_pay: 'P45 pay', p45_tax: 'P45 tax',
  tax_code: 'Tax code', tax_month1: 'Month 1 basis', ni_letter: 'NI letter', student_loan: 'Student loan', postgrad_loan: 'Postgraduate loan',
  is_director: 'Director', director_since: 'Director since', director_ni: 'Director NI method', hours_band: 'Hours band', irregular: 'Irregular payments',
  pay_type: 'Paid by', pay_day: 'Pay day', monthly_salary: 'Monthly salary', in_pension: 'In the workplace pension',
};
export const TICKS = ['no_ni', 'already_reported', 'p45_month1', 'tax_month1', 'postgrad_loan', 'is_director', 'irregular', 'in_pension'];

const squash = s => String(s || '').toUpperCase().replace(/\s+/g, '');
/** 'qq123456c' → 'QQ 12 34 56 C' (anything else is only tidied). */
export function tidyNino(s) {
  const n = squash(s);
  return /^[A-Z]{2}\d{6}[A-Z]$/.test(n) ? `${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, 6)} ${n.slice(6, 8)} ${n[8]}` : n;
}
/** HMRC's NI number rules: letters never used, and prefixes never given out. */
export const validNino = s => { const n = squash(s); return /^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(n) && !/^(BG|GB|KN|NK|NT|TN|ZZ)/.test(n); };
/** 1257L, S1257L, C1257L, K475, BR, D0, D1, 0T, NT… */
export const validTaxCode = s => /^(NT|[SC]?(BR|D[0-8]|0T|K\d{1,5}|\d{1,5}[LMNT]))$/.test(squash(s));

/** The name split for HMRC: everything before the last word is the first name(s). */
export function splitName(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return w.length < 2 ? { forename: w[0] || '', surname: '' } : { forename: w.slice(0, -1).join(' '), surname: w.at(-1) };
}
const COUNTY = /^(greater london|middlesex|\w+shire|surrey|kent|essex|sussex|(east|west) sussex|west midlands|norfolk|suffolk|devon|cornwall|dorset|somerset)$/i;
/** One block of address → HMRC's lines. The last part before the postcode is taken as the town. */
export function splitAddress(text) {
  const postcode = ukPostcode(text);
  const rest = postcode ? String(text).replace(new RegExp(postcode.replace(' ', '\\s*'), 'i'), '') : String(text || '');
  const parts = rest.split(/[\n,]+/).map(x => x.trim()).filter(x => x && !/^(uk|united kingdom|england)$/i.test(x));
  if (!parts.length) return { address1: '', address2: '', town: '', county: '', postcode };
  // a house number on its own belongs with the street
  if (parts.length > 1 && /^\d+[a-z]?$/i.test(parts[0])) parts.splice(0, 2, `${parts[0]} ${parts[1]}`);
  const county = parts.length > 2 && COUNTY.test(parts.at(-1)) ? parts.pop() : '';
  const town = parts.length > 1 ? parts.pop() : '';
  return { address1: parts[0], address2: parts.slice(1).join(', '), town, county, postcode };
}

/** Whole years old on a day. */
export function ageOn(dob, day) {
  if (!dob || !day) return null;
  return +day.slice(0, 4) - +dob.slice(0, 4) - (day.slice(5) < dob.slice(5) ? 1 : 0);
}
/** The NI letter that usually fits their age: { letter, why }, or null without a date of birth. */
export function usualNiLetter(dob, today) {
  const a = ageOn(dob, today); if (a == null) return null;
  if (a < 16) return { letter: 'X', why: 'under 16' };
  if (a < 21) return { letter: 'M', why: `under 21, until ${+dob.slice(0, 4) + 21}-${dob.slice(5)}` };
  if (a >= 66) return { letter: 'C', why: 'if they have reached State Pension age (ask for proof)' };
  return { letter: 'A', why: '21 or over' };
}
/** The tax code HMRC says to use for a starter with no P45, by their declaration (2026/27 allowance). */
export const starterTaxCode = d => ({ A: '1257L', B: '1257L on a month 1 basis', C: 'BR' }[d] || '');

/** What the form holds → what's saved: tidied, and answers that no longer apply taken out. */
export function tidyPayroll(f) {
  const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : x]));
  v.ni_number = v.no_ni ? '' : tidyNino(v.ni_number);
  v.tax_code = squash(v.tax_code); v.p45_tax_code = squash(v.p45_tax_code);
  if (!v.country) v.postcode = ukPostcode(v.postcode) || String(v.postcode || '').toUpperCase();
  if (v.already_reported) Object.assign(v, { starter_declaration: '', p45_leaving_date: '', p45_tax_code: '', p45_month1: false, p45_pay: '', p45_tax: '' });
  if (v.pay_type !== 'salary') { v.pay_type = 'hourly'; v.monthly_salary = ''; }
  if (!v.is_director) Object.assign(v, { director_since: '', director_ni: '' });
  return v;
}

/** Mistakes that stop a save: [text]. Empty boxes are fine (see payrollMissing). */
export function payrollProblems(v, today) {
  const out = [];
  if (v.ni_number && !validNino(v.ni_number)) out.push('NI number: two letters, six numbers, then A, B, C or D');
  for (const [k, l] of [['tax_code', 'Tax code'], ['p45_tax_code', 'P45 tax code']]) if (v[k] && !validTaxCode(v[k])) out.push(`${l}: should look like 1257L, K475, BR or 0T`);
  if (v.postcode && !v.country && !ukPostcode(v.postcode)) out.push('Postcode: not a UK postcode (fill in Country if they live abroad)');
  if (v.date_of_birth && (ageOn(v.date_of_birth, today) < 13 || ageOn(v.date_of_birth, today) > 100)) out.push('Date of birth: check the year');
  if (v.start_date && v.leaving_date && v.leaving_date < v.start_date) out.push('Leaving date is before the start date');
  if (v.pay_type === 'salary' && !(+v.monthly_salary > 0)) out.push('Monthly salary: fill it in, or choose “Hours worked”');
  if ((v.payroll_id || '').length > 35) out.push('Payroll ID: 35 characters at most');
  return out;
}

/** What HMRC needs that isn't filled in yet: [label]. */
export function payrollMissing(v) {
  const need = ['forename', 'surname', 'gender', 'date_of_birth', 'address1'];
  if (!v.country) need.push('postcode');
  if (!v.no_ni) need.push('ni_number');
  need.push('payroll_id', 'start_date', 'tax_code', 'ni_letter', 'hours_band');
  if (!v.already_reported) need.push('starter_declaration');
  if (v.is_director) need.push('director_since', 'director_ni');
  return need.filter(k => !String(v[k] ?? '').trim()).map(k => FIELD_LABELS[k]);
}
