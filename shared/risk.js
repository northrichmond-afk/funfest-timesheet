// Risk assessments per activity (migration 105): which forms a day needs, from the activities booked. Pure, tested in
// tests/risk.test.js; the page is admin/risk.js.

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
const covers = (f, key) => (f.activities || []).some(a => activityKey(a) === key);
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
