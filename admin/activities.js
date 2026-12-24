// Admin › Dashboard › Activities: children booked on each activity, session and day for one week (Mon–Sun), for the
// club picked in the header. Starts on the week of the club's next booking day. Booking lines of live website orders.
import { remember } from '../shared/keep.js';
import { esc } from '../shared/ui.js';
import { liveLines, ageGroup, AGE_GROUPS } from '../shared/bookings.js';

const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/** Monday of the week a date is in. */
export const weekStart = d => { const t = new Date(d + 'T12:00:00Z'); return addDays(d, -((t.getUTCDay() + 6) % 7)); };
const dayHead = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const sessionOf = slot => (/^pm|afternoon/i.test(String(slot || '')) ? 'PM' : /^am|morning/i.test(String(slot || '')) ? 'AM' : 'All day');
const SESSION_ORDER = { AM: 0, PM: 1, 'All day': 2 };
// one colour per age group, in Setup's order (blue, green, orange, purple, …)
const GROUP_COLOURS = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2'];

/**
 * Rows of the week's grid from booking lines [{ day, activity, slot, timetable, child, child_id }] (pure, tested):
 * [{ session, activity, days: { [day]: { total, groups: { '3-4': n, … } } }, total }], AM first, then by activity.
 */
export function activityGrid(lines, days) {
  const rows = new Map();
  for (const l of lines) {
    if (!days.includes(l.day)) continue;
    const session = sessionOf(l.slot), activity = String(l.activity || 'Activity').trim();
    const key = `${session}|${activity}`;
    const r = rows.get(key) || { session, activity, days: {}, total: 0, kids: {} };
    const kid = l.child_id || String(l.child || '').toLowerCase().trim() || `line ${l.line_id}`;
    const seen = (r.kids[l.day] ||= new Set());
    if (seen.has(kid)) { rows.set(key, r); continue; }   // the same child twice on one activity counts once
    seen.add(kid);
    const d = (r.days[l.day] ||= { total: 0, groups: {} });
    d.total++; r.total++;
    const g = ageGroup(l.timetable);
    d.groups[g] = (d.groups[g] || 0) + 1;
    rows.set(key, r);
  }
  return [...rows.values()].map(({ kids, ...r }) => r)
    .sort((a, b) => SESSION_ORDER[a.session] - SESSION_ORDER[b.session] || a.activity.localeCompare(b.activity));
}

let shownWeek = '';
remember('activities', () => shownWeek || undefined, v => { shownWeek = v; }, { daily: true });
/** ctx = { sb, club, clubLabel, nextDay: () => Promise<date> } */
export async function activitiesPane(box, ctx) {
  if (!shownWeek) shownWeek = weekStart(await ctx.nextDay());
  const days = Array.from({ length: 7 }, (_, i) => addDays(shownWeek, i));
  box.innerHTML = `<div class="card">
    <div class="toolbar">
      <button type="button" id="awPrev" title="Week before">‹</button>
      <b>Week of ${esc(dayHead(shownWeek))}</b>
      <button type="button" id="awNext" title="Week after">›</button>
      <button type="button" id="awNextBook">Next booking week</button>
    </div>
    <div id="awBody"><p class="muted">Loading…</p></div>
  </div>`;
  const go = w => { shownWeek = w; activitiesPane(box, ctx); };
  box.querySelector('#awPrev').onclick = () => go(addDays(shownWeek, -7));
  box.querySelector('#awNext').onclick = () => go(addDays(shownWeek, 7));
  box.querySelector('#awNextBook').onclick = async () => go(weekStart(await ctx.nextDay()));
  let lines;
  try { lines = await liveLines(ctx.sb, ctx.club, days); }
  catch (e) { box.querySelector('#awBody').innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; return; }
  const rows = activityGrid(lines, days);
  const open = days.filter(d => rows.some(r => r.days[d]));
  const body = box.querySelector('#awBody');
  if (!rows.length) { body.innerHTML = `<p class="muted">No bookings at ${esc(ctx.clubLabel(ctx.club) || 'this club')} this week.</p>`; return; }
  const groups = AGE_GROUPS;
  const colour = g => GROUP_COLOURS[groups.indexOf(g) % GROUP_COLOURS.length];
  const num = (n, style = '') => n ? `<span style="${style}">${n}</span>` : '<span class="muted">–</span>';
  let last = '';
  body.innerHTML = `<p class="small muted">Children booked on each activity at ${esc(ctx.clubLabel(ctx.club) || 'this club')}, by age group:
      ${groups.map(g => `<span class="pill" style="background:${colour(g)}1a;color:${colour(g)}">${esc(g)}</span>`).join(' ')}.
      Places available will show here once the app can read each activity’s places from the booking system.</p>
    <div class="table-wrap"><table class="activities">
      <tr><th>Activity</th>${open.map(d => `<th class="num">${esc(dayHead(d))}</th>`).join('')}<th class="num">Week</th></tr>
      ${rows.map(r => {
        const head = r.session !== last ? `<tr><td colspan="${open.length + 2}"><span class="pill info">${esc(r.session)}</span></td></tr>` : '';
        last = r.session;
        const byGroup = g => open.reduce((n, d) => n + (r.days[d]?.groups[g] || 0), 0);
        return `${head}<tr class="act-row"><td><b>${esc(r.activity)}</b></td>${open.map(d => `<td class="num"><b>${num(r.days[d]?.total)}</b></td>`).join('')}<td class="num"><b>${r.total}</b></td></tr>
          ${groups.map(g => `<tr class="act-group small"><td style="padding-left:1.4rem;color:${colour(g)}">${esc(g)}</td>
            ${open.map(d => `<td class="num">${num(r.days[d]?.groups[g], `color:${colour(g)};font-weight:600`)}</td>`).join('')}
            <td class="num">${num(byGroup(g), `color:${colour(g)};font-weight:600`)}</td></tr>`).join('')}`;
      }).join('')}
    </table></div>`;
}
export const resetActivitiesWeek = () => { shownWeek = ''; };
