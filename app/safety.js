// Staff app › Today: the safety checks of the club this person is on shift at (migration 104): what's still to do today,
// and who did the rest. Only for roles ticked for Safety checks on Setup › Roles and permissions; the database checks too.
import { sb } from '../shared/supabase.js';
import { esc } from '../shared/ui.js';
import { org } from '../shared/org.js';
import { localDate, localTime } from '../shared/hours.js';
import { activeChecks, checkState } from '../shared/safety.js';
import { safetyForm } from '../shared/safetyform.js';

export async function safetyCard(box, me, dlg) {
  const { data, error } = await sb.rpc('staff_safety').then(r => r, e => ({ error: e }));
  if (error || !data?.length || !box.isConnected) return;
  const today = localDate(new Date()), checks = activeChecks(org.details);
  const nice = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  box.innerHTML = data.map((c, ci) => {
    const rows = checks.map((k, i) => ({ k, i, s: checkState(k, c.last, today) }));
    const todo = rows.filter(r => r.s.state === 'todo').length;
    return `<div class="card safety-card"><h2 style="margin-top:0">🦺 Safety checks${data.length > 1 ? `: ${esc(c.label)}` : ''} ${todo ? `<span class="pill warn">${todo} to do</span>` : '<span class="pill ok">Up to date</span>'}</h2>
      ${rows.map(({ k, i, s }) => `<div class="safety-row"><div><b>${esc(k.name)}</b><div class="small muted">${s.state === 'done' ? `✔ Done at ${esc(localTime(s.last.done_at))} by ${esc(s.last.staff_name)}`
        : s.state === 'ok' ? `Next due ${esc(nice(s.next))}` : s.state === 'asneeded' ? 'When needed' : s.last ? `Last done ${esc(nice(s.last.day))}` : 'Not done yet'}</div></div>
        <button type="button" class="${s.state === 'todo' ? 'primary' : 'small'}" data-c="${ci}" data-k="${i}">${s.state === 'done' ? 'Do again' : 'Start'}</button></div>`).join('')}</div>`;
  }).join('');
  box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const c = data[+b.dataset.c];
    safetyForm({ sb, dlg, club: c.club, clubLabel: c.label, me }, checks[+b.dataset.k], () => safetyCard(box, me, dlg));
  });
}
