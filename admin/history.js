// Admin › History: what was changed on a date, and by whom.
//  • Attending children: arrived / collected / absent, and undos (table attendance_log, written by the database
//    itself, migration 042) for the club picked in the header.
//  • Shift changes: times and venues changed on Timesheets or Staff shifts (table adjustments).
//  • Deletions: clubs whose data was deleted on Setup (table data_deletions, migration 043; every club of the franchisee).
import { esc } from '../shared/ui.js';
import { localTime, londonDateTime } from '../shared/hours.js';

const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const todayLondon = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const dayLabel = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ACTION = { arrived: 'Arrived', departed: 'Collected', absent: 'Absent', 'absent note': 'Absent note changed',
  'undo arrived': 'Arrived undone', 'undo departed': 'Collected undone', 'not absent': 'Absent undone' };
const PILL = { arrived: 'ok', departed: 'info', absent: 'warn', deleted: 'bad' };
let day = '';

/** Rows of the history for one day: [{ at, kind, who, what, detail, by }], newest first (pure, tested). */
export function historyRows({ attendance = [], adjustments = [], deletions = [] }, { staffName = () => '—', siteName = () => '—' } = {}) {
  const fmtVal = (field, v) => (field.startsWith('actual') && v ? localTime(v) : v || '—');
  return [
    ...attendance.map(a => ({ at: a.at, kind: 'Attending children', who: a.child_name, action: a.action,
      what: ACTION[a.action] || a.action, detail: [a.detail, a.day && a.day !== (a.at || '').slice(0, 10) ? `register of ${a.day}` : ''].filter(Boolean).join(' · '),
      by: a.by_name || '—' })),
    ...adjustments.map(j => ({ at: j.changed_at, kind: 'Shift changes', who: staffName(j.time_entries?.staff_id), action: j.field_changed,
      what: j.field_changed === 'venue' ? 'Venue' : j.field_changed === 'actual_start' ? 'Start time' : j.field_changed === 'actual_end' ? 'End time'
        : j.field_changed === 'created' ? 'Shift started by admin' : j.field_changed === 'status' ? 'Status' : j.field_changed,
      detail: `${j.field_changed === 'created' ? '' : `${fmtVal(j.field_changed, j.old_value)} → `}${fmtVal(j.field_changed, j.new_value)}${j.reason ? ` · ${j.reason}` : ''}`
        + (j.time_entries?.site_id && j.field_changed !== 'venue' ? ` · ${siteName(j.time_entries.site_id)}` : ''),
      by: staffName(j.changed_by) })),
    ...deletions.map(x => ({ at: x.at, kind: 'Deletions', who: x.target_name || x.target, action: 'deleted',
      what: x.kind === 'staff' ? 'Staff account deleted' : 'Club data deleted',
      detail: Object.entries(x.counts || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${k}`).join(', '), by: x.by_name || x.by_email || '—' })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** ctx = { sb, view, club, clubLabel, staffName, siteName, clubSiteIds } */
export async function tabHistory(ctx) {
  const { sb, view } = ctx;
  if (!day) day = todayLondon();
  view.innerHTML = `<div class="card">
    <h2>History</h2>
    <p class="small muted">Who did what on a day: children marked arrived, collected or absent (and undone) at ${esc(ctx.clubLabel(ctx.club) || 'this club')}, and changes to shift times and venues.</p>
    <div class="toolbar">
      <button type="button" id="hPrev" title="Day before">‹</button>
      <input type="date" id="hDay" value="${day}">
      <button type="button" id="hNext" title="Day after">›</button>
      <button type="button" id="hToday">Today</button>
      <label>Show<select id="hKind"><option value="">Everything</option><option>Attending children</option><option>Shift changes</option><option>Deletions</option></select></label>
    </div>
    <h3>${esc(dayLabel(day))}</h3>
    <div id="hBody"><p class="muted">Loading…</p></div>
  </div>`;
  const go = d => { day = d; tabHistory(ctx); };
  view.querySelector('#hPrev').onclick = () => go(addDays(day, -1));
  view.querySelector('#hNext').onclick = () => go(addDays(day, 1));
  view.querySelector('#hToday').onclick = () => go(todayLondon());
  view.querySelector('#hDay').onchange = e => e.target.value && go(e.target.value);

  const from = londonDateTime(day, '00:00').toISOString(), to = londonDateTime(addDays(day, 1), '00:00').toISOString();
  const [att, adj, del] = await Promise.all([
    sb.from('attendance_log').select('*').eq('club', ctx.club).gte('at', from).lt('at', to).order('at', { ascending: false }).limit(2000),
    sb.from('adjustments').select('*, time_entries(staff_id, site_id)').gte('changed_at', from).lt('changed_at', to).order('changed_at', { ascending: false }).limit(2000),
    sb.from('data_deletions').select('*').gte('at', from).lt('at', to),
  ]);
  const body = view.querySelector('#hBody');
  const notSetUp = att.error && /attendance_log|schema cache/i.test(att.error.message);
  const adjustments = (adj.data || []).filter(j => !j.time_entries?.site_id || ctx.clubSiteIds.has(j.time_entries.site_id));
  const rows = historyRows({ attendance: att.data || [], adjustments, deletions: del.data || [] }, ctx);
  const draw = () => {
    const kind = view.querySelector('#hKind').value, show = rows.filter(r => !kind || r.kind === kind);
    body.innerHTML = `${notSetUp ? '<div class="msg warn">The attendance history isn’t set up in the database yet: run <code>supabase/042_attendance_history.sql</code> in Supabase.</div>' : ''}
      ${att.error && !notSetUp ? `<div class="msg bad">${esc(att.error.message)}</div>` : ''}${adj.error ? `<div class="msg bad">${esc(adj.error.message)}</div>` : ''}
      ${show.length ? `<div class="table-wrap"><table>
        <tr><th>Time</th><th>What</th><th>Child / staff</th><th>Details</th><th>By</th></tr>
        ${show.map(r => `<tr><td class="small" style="white-space:nowrap">${esc(localTime(r.at))}</td>
          <td><span class="pill ${PILL[r.action] || ''}">${esc(r.what)}</span><div class="small muted">${esc(r.kind)}</div></td>
          <td><b>${esc(r.who)}</b></td><td class="small">${esc(r.detail)}</td><td class="small">${esc(r.by)}</td></tr>`).join('')}
      </table></div>` : '<p class="muted">Nothing recorded on this day.</p>'}`;
  };
  view.querySelector('#hKind').onchange = draw;
  draw();
}
