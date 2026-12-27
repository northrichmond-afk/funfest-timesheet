// Admin › History: what was changed between two dates, and by whom (one day by default; search by name or detail).
//  • Register: arrived / collected / absent, and undos (table attendance_log, written by the database
//    itself, migration 042) for the club picked in the header.
//  • Shift changes: times and venues changed on Timesheets or Staff shifts (table adjustments).
//  • Mobile phones: handed in at reception / taken out, and the answer when the shift started (phone_events, migration 068).
//  • Deletions: clubs whose data was deleted on Setup, staff accounts and shifts deleted on Timesheets (table data_deletions, migrations 043 / 045 / 066).
import { remember } from '../shared/keep.js';
import { PHONE_EVENT } from '../shared/phone.js';
import { esc } from '../shared/ui.js';
import { localTime, londonDateTime } from '../shared/hours.js';

const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const todayLondon = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const dayLabel = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ACTION = { arrived: 'Arrived', departed: 'Collected', absent: 'Absent', 'absent note': 'Absent note changed',
  'undo arrived': 'Arrived undone', 'undo departed': 'Collected undone', 'not absent': 'Absent undone',
  'out for now': 'Out for now', back: 'Back at the club', 'medicine handed in': 'Medicine handed in', 'medicine returned': 'Medicine given back', comment: 'Comment',
  'absence call': 'Follow-up call', 'arrival time corrected': 'Arrival time corrected', 'leaving time corrected': 'Leaving time corrected', 'key person changed': 'Key person changed' };
const PILL = { arrived: 'ok', departed: 'info', absent: 'warn', deleted: 'bad', 'out for now': 'warn', back: 'ok', 'medicine handed in': 'warn', 'medicine returned': 'ok', comment: 'info', 'absence call': 'info', 'arrival time corrected': 'warn', 'leaving time corrected': 'warn' };
let range = null;   // { from, to }: kept while the admin pages are open

/** Rows of the history for one day: [{ at, kind, who, what, detail, by }], newest first (pure, tested). */
export function historyRows({ attendance = [], adjustments = [], deletions = [], phone = [] }, { staffName = () => '—', siteName = () => '—' } = {}) {
  const fmtVal = (field, v) => (field.startsWith('actual') && v ? localTime(v) : v || '—');
  return [
    ...attendance.map(a => ({ at: a.at, kind: 'Register', who: a.child_name, action: a.action,
      what: ACTION[a.action] || a.action, detail: [a.detail, a.day && a.day !== (a.at || '').slice(0, 10) ? `register of ${a.day}` : ''].filter(Boolean).join(' · '),
      by: a.by_name || '—' })),
    ...adjustments.map(j => ({ at: j.changed_at, kind: 'Shift changes', who: staffName(j.time_entries?.staff_id), action: j.field_changed,
      what: j.field_changed === 'venue' ? 'Venue' : j.field_changed === 'actual_start' ? 'Start time' : j.field_changed === 'actual_end' ? 'End time'
        : j.field_changed === 'created' ? 'Shift started by admin' : j.field_changed === 'status' ? 'Status' : j.field_changed,
      detail: `${j.field_changed === 'created' ? '' : `${fmtVal(j.field_changed, j.old_value)} → `}${fmtVal(j.field_changed, j.new_value)}${j.reason ? ` · ${j.reason}` : ''}`
        + (j.time_entries?.site_id && j.field_changed !== 'venue' ? ` · ${siteName(j.time_entries.site_id)}` : ''),
      by: staffName(j.changed_by) })),
    ...phone.map(p => ({ at: p.at, kind: 'Mobile phones', who: staffName(p.staff_id), action: p.event,
      what: PHONE_EVENT[p.event] || p.event, detail: p.site_id ? siteName(p.site_id) : '', by: staffName(p.staff_id) })),
    ...deletions.map(x => ({ at: x.at, kind: 'Deletions', who: x.target_name || x.target, action: 'deleted',
      what: x.kind === 'staff' ? 'Staff account deleted' : x.kind === 'shift' ? 'Shift deleted' : 'Club data deleted',
      detail: x.kind === 'shift'
        ? [x.counts?.shift, x.counts?.venue, x.counts?.reason && `reason: ${x.counts.reason}`].filter(Boolean).join(' · ')
        : Object.entries(x.counts || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${k}`).join(', '), by: x.by_name || x.by_email || '—' })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** A from / to day range put right: from ≤ to, and at most MAX_DAYS long (pure, tested). */
export const MAX_DAYS = 366;
export function fixRange(from, to) {
  if (!from) from = to; if (!to) to = from;
  if (from > to) [from, to] = [to, from];
  if (addDays(from, MAX_DAYS - 1) < to) to = addDays(from, MAX_DAYS - 1);
  return { from, to };
}
/** Rows whose child / staff, what, details or by contain every word typed (pure, tested). */
export function searchRows(rows, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter(r => { const t = [r.who, r.what, r.kind, r.detail, r.by].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
}
const shortDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const londonDay = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(iso));
const LIMIT = 5000;
let query = '', kindSel = '';
remember('history', () => (range ? { range, kindSel } : undefined), v => { ({ range, kindSel } = v); }, { daily: true });

/** ctx = { sb, view, club, clubLabel, staffName, siteName, clubSiteIds } */
export async function tabHistory(ctx) {
  const { sb, view } = ctx;
  if (!range) range = { from: todayLondon(), to: todayLondon() };
  const { from: dFrom, to: dTo } = range, oneDay = dFrom === dTo;
  const span = Math.round((new Date(dTo) - new Date(dFrom)) / 864e5) + 1;
  view.innerHTML = `<div class="card">
    <h2>History</h2>
    <p class="small muted">Who did what: children marked arrived, collected or absent (and undone) at ${esc(ctx.clubLabel(ctx.club) || 'this club')}, changes to shift times and venues, mobile phones handed in at reception or taken out, and deletions. Pick one day or a date range, and search by name or detail.</p>
    <div class="toolbar">
      <button type="button" id="hPrev" title="Move back">‹</button>
      <label>From<input type="date" id="hFrom" value="${dFrom}"></label>
      <label>To<input type="date" id="hTo" value="${dTo}"></label>
      <button type="button" id="hNext" title="Move forward">›</button>
      <button type="button" id="hToday">Today</button>
      <button type="button" id="hWeek">Last 7 days</button>
      <button type="button" id="hMonth">Last 30 days</button>
    </div>
    <div class="toolbar">
      <input type="search" id="hQ" placeholder="Search: child, staff, details, who did it" value="${esc(query)}" style="min-width:16rem;flex:1">
      <label>Show<select id="hKind"><option value="">Everything</option><option>Register</option><option>Shift changes</option><option>Mobile phones</option><option>Deletions</option></select></label>
    </div>
    <h3>${oneDay ? esc(dayLabel(dFrom)) : `${esc(shortDay(dFrom))} to ${esc(shortDay(dTo))} <span class="small muted">(${span} days)</span>`}</h3>
    <div id="hBody"><p class="muted">Loading…</p></div>
  </div>`;
  const go = (f, t) => { range = fixRange(f, t); tabHistory(ctx); };
  view.querySelector('#hPrev').onclick = () => go(addDays(dFrom, -span), addDays(dTo, -span));
  view.querySelector('#hNext').onclick = () => go(addDays(dFrom, span), addDays(dTo, span));
  view.querySelector('#hToday').onclick = () => go(todayLondon(), todayLondon());
  view.querySelector('#hWeek').onclick = () => go(addDays(todayLondon(), -6), todayLondon());
  view.querySelector('#hMonth').onclick = () => go(addDays(todayLondon(), -29), todayLondon());
  view.querySelector('#hFrom').onchange = e => e.target.value && go(e.target.value, dTo < e.target.value ? e.target.value : dTo);
  view.querySelector('#hTo').onchange = e => e.target.value && go(dFrom > e.target.value ? e.target.value : dFrom, e.target.value);
  const kindBox = view.querySelector('#hKind'), qBox = view.querySelector('#hQ');
  kindBox.value = kindSel;

  const from = londonDateTime(dFrom, '00:00').toISOString(), to = londonDateTime(addDays(dTo, 1), '00:00').toISOString();
  const [att, adj, del, ph] = await Promise.all([
    sb.from('attendance_log').select('*').eq('club', ctx.club).gte('at', from).lt('at', to).order('at', { ascending: false }).limit(LIMIT),
    sb.from('adjustments').select('*, time_entries(staff_id, site_id)').gte('changed_at', from).lt('changed_at', to).order('changed_at', { ascending: false }).limit(LIMIT),
    sb.from('data_deletions').select('*').gte('at', from).lt('at', to),
    sb.from('phone_events').select('*').gte('at', from).lt('at', to).order('at', { ascending: false }).limit(LIMIT).then(r => r, () => ({ data: [] })),
  ]);
  if (range.from !== dFrom || range.to !== dTo) return;   // moved on while loading
  const body = view.querySelector('#hBody');
  const notSetUp = att.error && /attendance_log|schema cache/i.test(att.error.message);
  const cut = (att.data || []).length >= LIMIT || (adj.data || []).length >= LIMIT;
  const adjustments = (adj.data || []).filter(j => !j.time_entries?.site_id || ctx.clubSiteIds.has(j.time_entries.site_id));
  const phone = (ph.data || []).filter(p => !p.site_id || ctx.clubSiteIds.has(p.site_id));
  const rows = historyRows({ attendance: att.data || [], adjustments, deletions: del.data || [], phone }, ctx);
  const draw = () => {
    kindSel = kindBox.value; query = qBox.value;
    const show = searchRows(rows.filter(r => !kindSel || r.kind === kindSel), query);
    body.innerHTML = `${notSetUp ? '<div class="msg warn">The attendance history isn’t set up in the database yet: run <code>supabase/042_attendance_history.sql</code> in Supabase.</div>' : ''}
      ${att.error && !notSetUp ? `<div class="msg bad">${esc(att.error.message)}</div>` : ''}${adj.error ? `<div class="msg bad">${esc(adj.error.message)}</div>` : ''}
      ${cut ? `<div class="msg warn">Only the latest ${LIMIT} changes are shown: pick a shorter range to see the rest.</div>` : ''}
      ${rows.length ? `<p class="small muted">${show.length} of ${rows.length} change${rows.length === 1 ? '' : 's'}</p>` : ''}
      ${show.length ? `<div class="table-wrap"><table>
        <tr><th>${oneDay ? 'Time' : 'When'}</th><th>What</th><th>Child / staff</th><th>Details</th><th>By</th></tr>
        ${show.map(r => `<tr><td class="small" style="white-space:nowrap">${oneDay ? '' : `${esc(shortDay(londonDay(r.at)))}<br>`}${esc(localTime(r.at))}</td>
          <td><span class="pill ${PILL[r.action] || ''}">${esc(r.what)}</span><div class="small muted">${esc(r.kind)}</div></td>
          <td><b>${esc(r.who)}</b></td><td class="small">${esc(r.detail)}</td><td class="small">${esc(r.by)}</td></tr>`).join('')}
      </table></div>` : `<p class="muted">${rows.length ? 'Nothing matches the search.' : `Nothing recorded ${oneDay ? 'on this day' : 'in these dates'}.`}</p>`}`;
  };
  kindBox.onchange = draw;
  qBox.oninput = draw;
  draw();
}
