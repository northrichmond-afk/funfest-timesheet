// Daily safety checks (migration 104): the checklists, when each is due, and the PDF. Dashboard › Safety checks
// (admin/safety.js) and the staff app's Today (app/safety.js) use these; the form itself is shared/safetyform.js.
// A business's own checklists are in orgs.details.safetyChecks; until saved, DEFAULT_CHECKS. Every question is worded so
// that Yes means all is well. Pure helpers, tested in tests/safety.test.js.
import { pdfText } from './register.js';

/** How often a checklist is done: [days, label]. 1 = every day the club is open, 0 = only when needed. */
export const EVERY = [[1, 'Every club day'], [7, 'Every week'], [30, 'Every month'], [90, 'Every 3 months'], [182, 'Every 6 months'], [365, 'Every year'], [0, 'Only when needed']];
export const everyLabel = n => (EVERY.find(([d]) => d === +n) || EVERY[0])[1];

export const DEFAULT_CHECKS = [
  { key: 'open', name: 'Opening check', every: 1, items: [
    'Fire exits and escape routes are clear and the doors open',
    'The fire alarm panel shows no faults',
    'Outside doors, gates and windows are secure, so no child can leave unseen',
    'Rooms, toilets and outdoor areas are clean and free from hazards',
    'Cleaning products, hot drinks and sharp items are out of children’s reach',
    'The first aid kit is in place and a paediatric first aider is here',
    'The register, emergency contacts and medical / allergy notes are to hand',
    'There are enough staff for the children booked, and everyone knows their group',
    'Staff mobile phones are handed in at reception',
    'Drinking water is available'] },
  { key: 'close', name: 'Closing check', every: 1, items: [
    'Every child has been signed out on the register',
    'All rooms, toilets and outdoor areas were walked through and nobody is left',
    'Medicine has been given back to parents',
    'Accident forms from today are filled in and parents have been told',
    'Equipment is put away and electrical items are switched off',
    'Rooms are clean and rubbish has been taken out',
    'Windows and doors are locked'] },
  { key: 'firstaid', name: 'First aid box', every: 7, items: [
    'The box is complete: nothing is missing or running low',
    'Everything in it is in date',
    'Ice packs and gloves are available',
    'The box is easy to find, clearly marked and not locked away',
    'Blank accident forms or the app are ready to use'] },
  { key: 'drill', name: 'Fire drill', every: 90, items: [
    'The alarm could be heard everywhere',
    'Everyone left calmly by the nearest safe exit',
    'Toilets and other rooms were checked on the way out',
    'The register was taken outside and everyone was accounted for',
    'Children and staff who need extra help were supported',
    'Nobody went back in until they were told it was safe'] },
  { key: 'risk', name: 'Risk assessment review', every: 365, items: [
    'The premises risk assessment has been read through and is up to date',
    'The fire risk assessment has been read through and is up to date',
    'Activities, outings and equipment are covered',
    'Accidents and near misses since the last review have been considered',
    'Staff have been told about any changes'] },
];
/** Extra boxes on the fire drill: [key, label, input type]. */
export const DRILL_FIELDS = [['started', 'Alarm went off at', 'time'], ['minutes', 'Minutes until everyone was out', 'number'], ['children', 'Children', 'number'], ['staff', 'Staff and visitors', 'number']];
export const extraText = x => DRILL_FIELDS.filter(([k]) => x?.[k]).map(([k, l]) => `${l}: ${x[k]}`).join(' · ');

const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
/** A saved list made safe to use: no empty questions, a known frequency, one of each key. */
export function cleanChecks(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(c => ({
    key: tidy(c?.key).slice(0, 40), name: tidy(c?.name).slice(0, 120), every: EVERY.some(([d]) => d === +c?.every) ? +c.every : 1, off: !!c?.off,
    items: (Array.isArray(c?.items) ? c.items : []).map(q => tidy(q).slice(0, 300)).filter(Boolean).slice(0, 60),
  })).filter(c => c.key && c.name && (c.off || c.items.length) && !seen.has(c.key) && seen.add(c.key));
}
/** Every checklist of the business, those switched off too. */
export const allChecks = details => (Array.isArray(details?.safetyChecks) ? cleanChecks(details.safetyChecks) : DEFAULT_CHECKS.map(c => ({ ...c, off: false })));
export const activeChecks = details => allChecks(details).filter(c => !c.off);

export const addDays = (d, n) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/**
 * Where a checklist stands on a day. records = its business's checks at this club [{ kind, day, done_at, staff_name, voided_at }].
 * → { state: 'done' | 'todo' | 'missed' | 'closed' | 'ok' | 'asneeded', last, next }
 * todo = to do on this day; missed = a past day; closed = the club has no bookings that day; ok = not due again until next.
 */
export function checkState(check, records, day, { today = day, open = true } = {}) {
  const mine = records.filter(r => r.kind === check.key && !r.voided_at && r.day <= day).sort((a, b) => (a.done_at < b.done_at ? 1 : -1));
  const last = mine[0] || null;
  if (last && last.day === day) return { state: 'done', last, next: null };
  if (!check.every) return { state: 'asneeded', last, next: null };
  const due = day < today ? 'missed' : 'todo';
  if (check.every === 1) return { state: open ? due : 'closed', last, next: null };
  const next = last ? addDays(last.day, check.every) : null;
  return next && next > day ? { state: 'ok', last, next } : { state: 'todo', last, next };
}
/** Daily checks not done on past club days, from the first time each was ever done (so nothing before the club began). */
export function missedChecks(checks, records, clubDays, { from, to, today }) {
  const out = [];
  for (const c of checks.filter(x => x.every === 1)) {
    const days = new Set(records.filter(r => r.kind === c.key && !r.voided_at).map(r => r.day));
    const first = [...days].sort()[0];
    if (!first) continue;
    for (const d of clubDays) if (d >= from && d <= to && d < today && d > first && !days.has(d)) out.push({ day: d, kind: c.key, title: c.name });
  }
  return out;
}
/** Problems still to put right: [{ id, i, q, note, title, day, staff_name }], oldest first. */
export function openProblems(records) {
  return records.filter(r => !r.voided_at).flatMap(r => (r.items || []).map((x, i) => ({ x, i })).filter(({ x }) => x.a === 'no' && !x.fixed)
    .map(({ x, i }) => ({ id: r.id, i, q: x.q, note: x.note, title: r.title, day: r.day, staff_name: r.staff_name }))).sort((a, b) => a.day.localeCompare(b.day));
}
/** What's stopping the form being saved, or '' when it's ready. */
export function checkProblem(items) {
  const left = items.filter(x => !x.a).length;
  if (left) return left === 1 ? 'One question has no answer yet.' : `${left} questions have no answer yet.`;
  if (items.some(x => x.a === 'no' && !tidy(x.note))) return 'Please say what the problem is for each one marked Problem.';
  return '';
}
export const ANSWERS = { yes: 'Yes', no: 'Problem', na: 'N/A' };
export function resultText(r) {
  if (r.voided_at) return 'Mistake';
  const bad = (r.items || []).filter(x => x.a === 'no').length;
  return !bad ? 'All OK' : r.open_issues ? `${r.open_issues} to put right` : bad === 1 ? '1 problem, put right' : `${bad} problems, put right`;
}

/** The records as a PDF for an inspector: one block per check, with answers, problems, what was done and the signature. */
export function safetyPdf(JsPDF, records, info) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4' }), T = pdfText, L = 14, R = 196, BOTTOM = 280;
  const ink = [44, 44, 44], grey = [107, 104, 112], red = [185, 28, 28];
  const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
  const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  let y = 0, page = 0;
  const foot = () => { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...grey);
    doc.text(T(`${info.company ? `${info.company}. ` : ''}Printed ${info.printed}.`), L, 289); doc.text(`Page ${page}`, R, 289, { align: 'right' }); };
  const head = () => { page++; doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(125, 76, 158); doc.text(T(`Safety checks: ${info.club}`), L, 15);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...grey);
    doc.text(T([info.range, info.ofsted && `Ofsted registration ${info.ofsted}`].filter(Boolean).join(' - ')), L, 20.5); y = 28; };
  const room = h => { if (y + h > BOTTOM) { foot(); doc.addPage(); head(); } };
  const para = (t, { x = L, w = R - L, size = 9, bold = false, colour = ink } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
    for (const line of doc.splitTextToSize(T(t), w)) { room(4.4); doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...colour); doc.text(line, x, y); y += 4.4; }
  };
  head();
  if (!records.length && !info.missed?.length) para('No safety checks in these dates.');
  for (const r of records) {
    room(26);
    doc.setFillColor(243, 240, 247); doc.rect(L, y - 4.5, R - L, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...ink); doc.text(T(`${r.title}: ${longDay(r.day)}`), L + 1.5, y);
    doc.setFontSize(9); doc.setTextColor(...(r.voided_at || r.open_issues ? red : ink)); doc.text(T(resultText(r)), R - 1.5, y, { align: 'right' }); y += 7;
    if (r.voided_at) para(`Saved by mistake: ${r.void_reason} (${r.voided_by || ''}, ${when(r.voided_at)}). Doesn't count.`, { colour: red });
    if (extraText(r.extra)) para(extraText(r.extra).replace(/·/g, '-'), { bold: true });
    for (const x of r.items || []) {
      room(5); const top = y;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...(x.a === 'no' ? red : ink)); doc.text(ANSWERS[x.a] || '', L, top);
      para(x.q, { x: L + 19, w: R - L - 19 });
      if (x.note) para(`${x.a === 'no' ? 'Problem' : 'Note'}: ${x.note}`, { x: L + 19, w: R - L - 19, colour: x.a === 'no' ? red : grey });
      if (x.fixed) para(`Put right ${when(x.fixed.at)} by ${x.fixed.by || ''}: ${x.fixed.note}`, { x: L + 19, w: R - L - 19, colour: grey });
    }
    if (r.notes) para(`Notes: ${r.notes}`);
    room(15); para(`Done by ${r.staff_name}, ${when(r.done_at)}`, { bold: true });
    if (r.signature) { try { doc.addImage(r.signature, 'PNG', L, y - 2.5, 34, 11); } catch { /* unreadable picture: the name and time stay */ } y += 10; }
    y += 5;
  }
  if (info.missed?.length) {
    room(16); y += 2; para('Daily checks not recorded on club days', { bold: true, size: 10.5 });
    for (const m of info.missed) para(`${longDay(m.day)}: ${m.title}`);
  }
  foot();
  return doc;
}
