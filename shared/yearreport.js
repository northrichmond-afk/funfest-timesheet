// Reports › Children by Year Group: how many different children attended, by year group, for each term (the holiday
// clubs that ran in it) or each school year. Pure helpers, tested.
//
// Attended: on a day the register was used, the children signed in; on any other day (before the register was in
// use) the children booked on live orders, less anyone marked absent. Days still to come aren't counted.

const DEAD = ['cancelled', 'refunded', 'failed', 'trash', 'pending'];
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** The holiday clubs of a school year (September to August), in order. from = first month-day it can run. */
export const TERMS = [
  { key: 'oct', label: 'October half-term', from: '09-08' },
  { key: 'xmas', label: 'Christmas', from: '12-11' },
  { key: 'feb', label: 'February half-term', from: '01-16' },
  { key: 'easter', label: 'Easter', from: '03-16' },
  { key: 'may', label: 'May half-term', from: '05-11' },
  { key: 'summer', label: 'Summer', from: '07-01' },
];

/** '2026-10-27' → { year: 2026 (school year 2026/27), term: 'oct' }. The first week of September is still summer. */
export function termOf(day) {
  const y = +day.slice(0, 4), md = day.slice(5);
  if (md >= '09-08') return { year: y, term: md >= '12-11' ? 'xmas' : 'oct' };
  const term = md < '01-16' ? 'xmas' : md < '03-16' ? 'feb' : md < '05-11' ? 'easter' : md < '07-01' ? 'may' : 'summer';
  return { year: y - 1, term };
}
export const yearLabel = y => `${y}/${String((y + 1) % 100).padStart(2, '0')}`;

export const NOT_KNOWN = 'Not known (no date of birth)';
/** School year group in the school year starting September `year`, from the date of birth (England: age on 31 August). */
export function schoolYear(dob, year) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return NOT_KNOWN;
  const age = year - +dob.slice(0, 4) - (dob.slice(5) > '08-31' ? 1 : 0);
  if (age < 2 || age > 18) return NOT_KNOWN;   // a mistyped date
  return age < 4 ? 'Nursery' : age === 4 ? 'Reception' : `Year ${age - 4}`;
}
const order = g => (g === 'Nursery' ? -2 : g === 'Reception' ? -1 : g === NOT_KNOWN ? 999 : +(/\d+/.exec(g)?.[0] ?? 998));

/**
 * One row per child per day attended: { child, day, year, term, group, dob }.
 * lines: booking_lines (order_id, day, child, child_id, timetable, refunded); orders: recon_orders (order_id, status,
 * email); attendance: (day, child_key, arrived_at, absent_at); details: child_details (child_key, date_of_birth).
 * A child added twice on the booking site (two ids, same name and parent's email) is one child.
 */
export function attendedDays({ lines = [], orders = [], attendance = [], details = [], today }) {
  const ord = new Map(orders.map(o => [String(o.order_id), o]));
  const parent = new Map();
  const find = k => { let r = k; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); parent.set(k, r); return r; };
  const booked = new Map();   // day → Map(register key → { group })
  for (const l of lines) {
    const o = ord.get(String(l.order_id));
    if (l.refunded || !l.day || !o || DEAD.includes(o.status) || l.day > today) continue;
    const key = l.child_id ? String(l.child_id) : String(l.child || 'Unnamed child').toLowerCase().replace(/\s+/g, ' ');
    const a = find(`k:${key}`);
    if (l.child && o.email) { const b = find(`n:${norm(l.child)}|${norm(o.email)}`); if (a !== b) parent.set(b, a); }
    const kids = booked.get(l.day) || booked.set(l.day, new Map()).get(l.day);
    const k = kids.get(key) || kids.set(key, { group: '' }).get(key);
    if (l.timetable) k.group = String(l.timetable).trim();
  }
  const reg = new Map();
  for (const a of attendance) (reg.get(a.day) || reg.set(a.day, new Map()).get(a.day)).set(a.child_key, a);
  const dobs = new Map();
  for (const d of details) if (d.date_of_birth) dobs.set(find(`k:${d.child_key}`), d.date_of_birth);

  const out = [], days = { register: 0, booked: 0 };
  for (const [day, kids] of [...booked].sort((a, b) => a[0].localeCompare(b[0]))) {
    const r = reg.get(day) || new Map();
    const marked = f => [...kids.keys()].filter(k => f(r.get(k))).length;
    const used = marked(a => a?.arrived_at) > 0 && marked(a => a?.arrived_at || a?.absent_at) >= kids.size / 2;   // most children marked: the register was really in use, not just tried out
    if (day === today && !used) continue;
    days[used ? 'register' : 'booked']++;
    const { year, term } = termOf(day);
    for (const [key, k] of kids) {
      const a = r.get(key);
      if (used ? !a?.arrived_at : (a?.absent_at && !a.arrived_at)) continue;
      const child = find(`k:${key}`);
      out.push({ child, day, year, term, group: k.group || 'No group', dob: dobs.get(child) || '' });
    }
  }
  return { rows: out, days };
}

/** The school years there is anything for, newest first. */
export const yearsIn = rows => [...new Set(rows.map(r => r.year))].sort((a, b) => b - a);

/**
 * The table: { cols: [{ key, label, days }], groups: [{ group, counts: [n…] }], totals: [n…] }.
 * view 'term': one column per term of `year` plus the whole year; 'year': one column per school year, oldest first.
 * by 'group' (the booking site's age groups) or 'school' (school year from the date of birth). In each column a child
 * counts once, in the group they were last in, so the groups add up to the total.
 */
export function yearReport(rows, { view = 'term', year, by = 'group' } = {}) {
  const cols = view === 'year'
    ? yearsIn(rows).reverse().map(y => ({ key: String(y), label: yearLabel(y), test: r => r.year === y }))
    : [...TERMS.map(t => ({ key: t.key, label: t.label, test: r => r.year === year && r.term === t.key })),
      { key: 'all', label: `Whole year ${yearLabel(year)}`, test: r => r.year === year }];
  const seen = new Set(), counts = [];
  for (const c of cols) {
    const last = new Map(), days = new Set();   // child → group (rows are in day order, so the last one wins)
    for (const r of rows) if (c.test(r)) { last.set(r.child, by === 'school' ? schoolYear(r.dob, r.year) : r.group); days.add(r.day); }
    const n = new Map();
    for (const g of last.values()) { n.set(g, (n.get(g) || 0) + 1); seen.add(g); }
    counts.push({ n, total: last.size }); c.days = days.size; delete c.test;
  }
  const groups = [...seen].sort((a, b) => order(a) - order(b) || a.localeCompare(b)).map(g => ({ group: g, counts: counts.map(c => c.n.get(g) || 0) }));
  return { cols, groups, totals: counts.map(c => c.total) };
}
