// Staff app › Today: today's risk assessments at the club this person is on shift at (migration 106): read, fill in and
// sign. Same roles as the safety checks (Setup › Roles and permissions); the database checks too.
import { sb } from '../shared/supabase.js';
import { esc } from '../shared/ui.js';
import { localDate, localTime } from '../shared/hours.js';
import { dayRisks, everyDayForms, dayTasks, filedFor } from '../shared/risk.js';
import { clubTitle } from '../shared/riskdoc.js';
import { org } from '../shared/org.js';
import { riskForm, riskSign, openFilled, openStandard, stampInfo } from '../shared/riskform.js';

export async function riskCard(box, me, dlg) {
  const { data, error } = await sb.rpc('staff_risk').then(r => r, e => ({ error: e }));
  if (error || !data?.length || !box.isConnected) return;
  const clubs = data.map(c => ({ ...c, tasks: dayTasks(dayRisks(c.lines, c.forms, c.club), everyDayForms(c.forms, c.club)).map(t => ({ ...t, done: filedFor(c.records, t.key, t.form?.id) })) })).filter(c => c.tasks.length);
  const again = () => riskCard(box, me, dlg), title = c => clubTitle({ brand: org.brand, name: c.name || c.label, venue: c.venue });
  box.innerHTML = clubs.map((c, ci) => { const todo = c.tasks.filter(t => !t.done && !t.daily).length;
    return `<div class="card safety-card"><h2 style="margin-top:0">📝 Risk assessments${data.length > 1 ? `: ${esc(c.label)}` : ''} ${todo ? `<span class="pill warn">${todo} to sign</span>` : '<span class="pill ok">Up to date</span>'}</h2>
      ${c.tasks.map((t, i) => `<div class="safety-row"><div><b>${esc(t.name)}</b><div class="small muted">${[t.daily ? '' : t.sessions.join(' + '), t.form ? (t.daily ? '' : t.form.title) : 'No form yet'].filter(Boolean).map(esc).join(' · ')}</div>
        ${t.done ? `<div class="small">✔ ${esc(localTime(t.done.done_at))}: ${esc((t.done.signers || [t.done.staff_name]).join(', '))}${t.form ? ` <button type="button" class="link small" data-read="${ci}.${i}">Read it</button>` : ''}</div>` : ''}</div>
        <button type="button" class="${t.done || t.daily ? 'small' : 'primary'}" data-go="${ci}.${i}" ${t.done?.signers?.includes(me.name) ? 'disabled' : ''}>${t.done ? (t.done.signers?.includes(me.name) ? 'Signed' : '✍ Sign too') : 'Fill in'}</button></div>`).join('')}</div>`; }).join('');
  const at = v => { const [c, i] = v.split('.'); return [clubs[c], clubs[c].tasks[i]]; };
  box.querySelectorAll('[data-read]').forEach(b => { b.onclick = () => { const [c, t] = at(b.dataset.read); if (t.form.standard) openStandard(sb, t.form, { heading: title(c), activity: t.daily ? '' : t.name, day: localDate(new Date()), name: t.done.staff_name }); else openFilled(sb, t.form, stampInfo({ ...t.done, day: localDate(new Date()) })); }; });
  box.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => {
    const [c, t] = at(b.dataset.go), ctx = { sb, dlg, club: c.club, clubLabel: c.label, heading: title(c), me, day: localDate(new Date()) };
    if (t.done) riskSign(ctx, { ...t.done, activity: t.name }, [me.name], again); else riskForm(ctx, t, again);
  }; });
}
