// Risk assessments per activity (migration 105): which forms a day needs, from the activities booked. Pure, tested in
// tests/risk.test.js; the page is admin/risk.js.

import { pdfText } from './register.js';

/** An activity's name without what doesn't change its risks: the age group in brackets, the time, ASC / BSC, capitals, punctuation. */
export const activityKey = name => String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/g, ' ')
  .replace(/\b(asc|bsc)\b/g, ' ').replace(/&/g, ' and ').replace(/boot\s+camp/g, 'bootcamp').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** One row per activity (names that differ only by age group or time together): [{ key, name, names }], by name. */
export function uniqueActivities(names) {
  const by = new Map();
  for (const n of names) { const key = activityKey(n); if (!key) continue; const a = by.get(key) || { key, names: [] }; if (!a.names.includes(n)) a.names.push(n); by.set(key, a); }
  return [...by.values()].map(a => ({ ...a, name: [...a.names].sort((x, y) => x.length - y.length || x.localeCompare(y))[0] })).sort((x, y) => x.name.localeCompare(y.name));
}

const forClub = (f, club) => !f.clubs || f.clubs.includes(club);
/** Is a form (or template) about this activity? */
export const covers = (f, key) => (f.activities || []).some(a => activityKey(a) === key);
const live = forms => forms.filter(f => !f.archived_at);
/** The forms for an activity at a club: { forms, other }. other: true when there's only one written for another club. */
export function formsFor(name, forms, club) {
  const all = live(forms).filter(f => covers(f, activityKey(name))), own = all.filter(f => forClub(f, club));
  return own.length ? { forms: own, other: false } : { forms: all, other: all.length > 0 };
}
export const everyDayForms = (forms, club) => live(forms).filter(f => f.every_day && forClub(f, club));

const SESSIONS = ['AM', 'PM', 'All day'];
const sessionOf = slot => (/^pm|afternoon/i.test(String(slot || '')) ? 'PM' : /^am|morning/i.test(String(slot || '')) ? 'AM' : 'All day');
/** The day's activities from its booking lines: [{ key, name, sessions, kids, forms, other }], mornings first. */
export function dayRisks(lines, forms, club) {
  const by = new Map();
  for (const l of lines) {
    const name = String(l.activity || '').trim(), key = activityKey(name); if (!key) continue;
    const a = by.get(key) || { key, name, s: new Set(), k: new Set() };
    a.s.add(sessionOf(l.slot)); a.k.add(l.child_id || String(l.child || '').toLowerCase().trim()); by.set(key, a);
  }
  return [...by.values()].map(({ s, k, ...a }) => ({ ...a, sessions: SESSIONS.filter(x => s.has(x)), kids: k.size, ...formsFor(a.name, forms, club) }))
    .sort((x, y) => SESSIONS.indexOf(x.sessions[0]) - SESSIONS.indexOf(y.sessions[0]) || x.name.localeCompare(y.name));
}

/** The templates a business hasn't got (by name), ticked to start with. One written for a single club is only ticked when it
 *  has an activity no other ticked one (or form of theirs) is about: [{ ...template, on }]. */
export function templatesFor(templates, forms) {
  const have = new Set(live(forms).map(f => f.title.toLowerCase())), rest = templates.filter(t => !have.has(t.title.toLowerCase()));
  const got = new Set([...live(forms), ...rest.filter(t => !t.clubs)].flatMap(f => f.activities.map(activityKey)));
  return rest.map(t => { const keys = t.activities.map(activityKey), on = !t.clubs || keys.some(k => !got.has(k)); if (on) keys.forEach(k => got.add(k)); return { ...t, on }; });
}

/** 'none' (no review date) | 'overdue' | 'soon' (within 30 days) | 'ok' */
export function reviewState(f, today) {
  if (!f.review_on) return 'none';
  const days = (Date.parse(f.review_on) - Date.parse(today)) / 864e5;
  return days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok';
}

/** "Archery + Axe Throwing" → the activities, each as the list spells it; unknown: those not on the list. */
export function readActivities(text, known) {
  const names = [], unknown = [];
  for (const t of String(text || '').split(/\s\+\s/).map(x => x.trim()).filter(Boolean)) {
    const a = known.find(k => k.key === activityKey(t)); if (a) { if (!names.includes(a.name)) names.push(a.name); } else unknown.push(t);
  }
  return { names, unknown };
}
/** What a file's name says: "Archery + Axe Throwing - Hounslow.pdf" → { title, activities, unknown, clubs, every_day, old }.
 *  clubs: [{ slug, name, label }]. No club in the name: for every club (null). "Old - …": left out to start with. */
export function readFileName(file, known, clubs) {
  let t = String(file || '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const title = t, old = /^old\b\s*-?\s*/i.test(t); if (old) t = t.replace(/^old\b\s*-?\s*/i, '');
  const m = t.match(/^(.*\S)\s+-\s+(\S.*)$/), low = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');   // "North Town" is also the club "northtown"
  const club = m && clubs.find(c => [c.slug, c.name, c.label].some(x => x && low(x) === low(m[2]))); if (club) t = m[1];
  const every_day = /^site risk ass?ess?ment/i.test(t);
  const { names, unknown } = every_day ? { names: [], unknown: [] } : readActivities(t, known);
  return { title, activities: names, unknown, clubs: club ? [club.slug] : null, every_day, old };
}
/** What's wrong with a form's details before it's saved ('' = fine). */
export const formProblem = f => (!String(f.title || '').trim() ? 'Give it a name.' : f.unknown?.length ? `Not on the activities list: ${f.unknown.join(', ')}.` : f.clubs && !f.clubs.length ? 'Choose at least one club.' : '');

// ── Filled in and signed on the day (migration 106) ──────────────────

export const SITE_KEY = 'site';   // activity_key of a form shown every day
export const LEVELS = { L: 'Low', M: 'Medium', H: 'High' };
/** What's confirmed each time; worded so that Yes means all is well. The first two are about the form itself. past: the day is over. */
export const riskChecks = (hasForm, past = false) => (past ? [
  ...(hasForm ? ['I have read this risk assessment', 'Everything it says to do to reduce the risks was in place'] : []),
  'The area was checked and safe to use', 'The equipment and materials were checked and safe to use',
  'Everyone running it knew the risks and what to do', 'Children’s medical, allergy and SEND needs were thought about',
] : [
  ...(hasForm ? ['I have read this risk assessment today', 'Everything it says to do to reduce the risks is in place'] : []),
  'The area has been checked and is safe to use', 'The equipment and materials have been checked and are safe to use',
  'Everyone running it knows the risks and what to do', 'Children’s medical, allergy and SEND needs have been thought about',
]);
/** Filled in after its day was over? */
export const filedLate = r => new Date(r.done_at).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }) > r.day;
/** What stops it being saved ('' = fine), the same rules as risk_save. */
export function recordProblem({ checks, risks }, hasForm) {
  if (checks.some(c => !c.a)) return 'Please answer every question.';
  if (checks.some(c => c.a === 'no' && !c.note)) return 'Please say what each problem is.';
  if (risks.some(r => !r.risk || !r.level || !r.action)) return 'For each risk, say what it is, how high, and what you’re doing about it.';
  return !hasForm && !risks.length ? 'There’s no form for this activity, so please write down at least one risk.' : '';
}
/** The newest one filled in for an activity and form (formId null: without a form), not counting mistakes. */
export const filedFor = (records, key, formId) => records.filter(r => !r.voided_at && r.activity_key === key && (r.form_id || null) === (formId || null)).sort((a, b) => b.done_at.localeCompare(a.done_at))[0] || null;
/** The one that counts for a day's task (dayTasks): filed on its form, else on an earlier version of it (a form that has since been changed or replaced). */
export function doneFor(records, task, tasks) {
  const ids = tasks.filter(t => t.key === task.key).map(t => t.form?.id), exact = filedFor(records, task.key, task.form?.id);
  if (exact || !task.form) return exact;
  const old = records.filter(r => !r.voided_at && r.activity_key === task.key && r.form_id && !ids.includes(r.form_id)).sort((a, b) => b.done_at.localeCompare(a.done_at));
  return old.find(r => r.form_title === task.form.title) || (ids.length === 1 ? old[0] : null) || null;
}
/** What a day needs: one line per activity and form: [{ key, name, sessions, kids, form, other }]; every-day forms first. */
export const dayTasks = (rows, daily) => [...daily.map(f => ({ key: SITE_KEY, name: f.title, form: f, daily: true })),
  ...rows.flatMap(r => (r.forms.length ? r.forms : [null]).map(form => ({ ...r, form })))];
/** Filed ones with every word of the search in the activity, form, people, risks, notes or day. */
export function searchRecords(records, text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter(r => { const t = [r.activity, r.form_title, r.staff_name, ...(r.signers || []), r.notes, ...(r.risks || []).flatMap(x => [x.risk, x.action]), ...(r.checks || []).map(c => c.note),
    new Date(`${r.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
}

/** Filled-in assessments as a PDF, one after another. JsPDF: the library; records: risk_records with signatures: [{ name, signature, signed_at }]. */
export function riskPdf(JsPDF, records, info) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4' }), T = pdfText, L = 14, R = 196, BOTTOM = 280, ink = [44, 44, 44], grey = [107, 104, 112], red = [185, 28, 28];
  const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
  const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  let y = 0, page = 0;
  const foot = () => { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...grey); doc.text(T(`${info.company ? `${info.company}. ` : ''}Printed ${info.printed}.`), L, 289); doc.text(`Page ${page}`, R, 289, { align: 'right' }); };
  const head = () => { page++; doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(125, 76, 158); doc.text(T(`Risk assessments: ${info.club}`), L, 15);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...grey); doc.text(T([info.range, info.ofsted && `Ofsted registration ${info.ofsted}`].filter(Boolean).join(' - ')), L, 20.5); y = 28; };
  const room = h => { if (y + h > BOTTOM) { foot(); doc.addPage(); head(); } };
  const para = (t, { x = L, w = R - L, size = 9, bold = false, colour = ink } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
    for (const line of doc.splitTextToSize(T(t), w)) { room(4.4); doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...colour); doc.text(line, x, y); y += 4.4; }
  };
  head();
  if (!records.length) para('No risk assessments filled in between these dates.');
  for (const r of records) {
    room(30); doc.setFillColor(243, 240, 247); doc.rect(L, y - 4.5, R - L, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...ink); doc.text(T(`${r.activity}: ${longDay(r.day)}`), L + 1.5, y); y += 7;
    para(r.form_title ? `Form: ${r.form_title}` : 'No form: the risks were written down on the day', { colour: grey });
    if (filedLate(r)) para(`Filed late: filled in on ${when(r.done_at)}`, { bold: true });
    if (r.voided_at) para(`Saved by mistake: ${r.void_reason} (${r.voided_by || ''}, ${when(r.voided_at)}). Doesn't count.`, { colour: red });
    for (const c of r.checks || []) {
      room(5); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...(c.a === 'no' ? red : ink)); doc.text({ yes: 'Yes', no: 'Problem', na: 'N/A' }[c.a] || '', L, y);
      para(c.q, { x: L + 19, w: R - L - 19 }); if (c.note) para(`Problem: ${c.note}`, { x: L + 19, w: R - L - 19, colour: red });
    }
    if (r.risks?.length) { y += 1.5; para('Other risks found on the day', { bold: true }); for (const x of r.risks) { para(`${LEVELS[x.level]}: ${x.risk}`, { x: L + 3, w: R - L - 3 }); para(`What was done: ${x.action}`, { x: L + 3, w: R - L - 3, colour: grey }); } }
    if (r.notes) para(`Notes: ${r.notes}`);
    y += 1.5;
    for (const s of r.signatures || []) { room(16); para(`Signed: ${s.name}, ${when(s.signed_at)}`, { bold: true }); if (/^data:image\/png/.test(s.signature || '')) { try { doc.addImage(s.signature, 'PNG', L, y - 2.5, 34, 11); } catch { /* unreadable picture: the name and time stay */ } y += 10; } }
    y += 5;
  }
  foot();
  return doc;
}
