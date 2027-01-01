// Dashboard › Safety checks (migration 104): what's done and still to do on a day for the club picked in the header,
// problems to put right, every check recorded, the PDF for an inspector, and the checklists themselves.
import { remember } from '../shared/keep.js';
import { esc, toast } from '../shared/ui.js';
import { org, loadOrg } from '../shared/org.js';
import { EVERY, everyLabel, allChecks, activeChecks, cleanChecks, checkState, missedChecks, openProblems, resultText, addDays, safetyPdf } from '../shared/safety.js';
import { safetyForm, safetyViewHTML } from '../shared/safetyform.js';
import { CLUBS, loadJsPDF } from './invoice.js';

const COLS = 'id,club,day,kind,title,items,extra,notes,staff_name,done_at,open_issues,voided_at,voided_by,void_reason';
const london = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const fmt = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const at = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
let day = '', from = '', to = '';
remember('safety', () => (day ? { day, from, to } : undefined), v => { ({ day, from, to } = v); }, { daily: true });

/** Problems still to put right at the club (the number on the Dashboard's tab). */
export async function safetyCount(sb, club) {
  const { count } = await sb.from('safety_checks').select('id', { count: 'exact', head: true }).eq('club', club).gt('open_issues', 0).is('voided_at', null);
  return count || 0;
}

/** ctx = { sb, dlg, club, clubLabel, me, changed } */
export async function safetyPane(box, ctx) {
  const { sb, club } = ctx, today = london(), again = () => { ctx.changed?.(); return safetyPane(box, ctx); };
  if (!day) { day = today; to = today; from = addDays(today, -30); }
  const fail = m => { box.innerHTML = `<div class="card msg bad">Couldn’t load the safety checks: ${esc(m)}</div>`; };
  const [recent, range, probs, daysQ] = await Promise.all([
    sb.from('safety_checks').select('kind,day,done_at,staff_name,open_issues,voided_at').eq('club', club).gte('day', addDays(today, -400)).order('done_at', { ascending: false }).limit(1000),
    sb.from('safety_checks').select(COLS).eq('club', club).gte('day', from).lte('day', to).order('done_at', { ascending: false }).limit(1000),
    sb.from('safety_checks').select(COLS).eq('club', club).gt('open_issues', 0).is('voided_at', null).order('done_at').limit(500),
    sb.rpc('club_booked_days', { p_from: [from, day].sort()[0], p_to: [to, day, today].sort().pop() }),
  ]);
  const err = recent.error || range.error || probs.error;
  if (!box.isConnected) return;
  if (err) return fail(err.message);
  const clubDays = [...new Set((daysQ.data || []).filter(r => r.site === club).map(r => r.day))], open = clubDays.includes(day);
  const checks = activeChecks(org.details), problems = openProblems(probs.data || []), records = range.data || [];
  const missed = missedChecks(checks, recent.data || [], clubDays, { from, to, today });
  const PILL = { done: ['ok', 'Done'], todo: ['warn', 'To do'], missed: ['bad', 'Not done'], closed: ['info', 'Club closed'], ok: ['ok', 'Up to date'], asneeded: ['info', 'When needed'] };
  const rows = [...records.map(r => ({ r, day: r.day, t: r.done_at })), ...missed.map(m => ({ m, day: m.day, t: '' }))].sort((a, b) => b.day.localeCompare(a.day) || b.t.localeCompare(a.t));
  box.innerHTML = `
    <div class="card"><div class="toolbar">
        <button type="button" data-step="-1" title="Day before">‹</button><input type="date" id="sfDay" style="width:auto" value="${day}" max="${today}" aria-label="Day">
        <button type="button" data-step="1" title="Day after" ${day >= today ? 'disabled' : ''}>›</button><button type="button" id="sfToday" ${day === today ? 'disabled' : ''}>Today</button>
        <span class="grow"></span><button type="button" id="sfEdit">✏ Edit checklists</button></div>
      ${day === today && !open ? '<p class="small muted">No bookings today, so the daily checks aren’t needed. You can still do them.</p>' : ''}
      ${checks.map((c, i) => { const s = checkState(c, recent.data || [], day, { today, open }), [cls, label] = PILL[s.state];
        return `<div class="safety-row"><div><b>${esc(c.name)}</b> <span class="pill ${cls}">${label}</span>
          <div class="small muted">${esc(everyLabel(c.every))}${s.state === 'done' ? ` · done at ${esc(at(s.last.done_at))} by ${esc(s.last.staff_name)}` : s.next && s.state === 'ok' ? ` · next due ${esc(fmt(s.next))}` : s.last ? ` · last done ${esc(fmt(s.last.day))}` : ' · not done yet'}</div></div>
          ${day === today ? `<button type="button" class="${s.state === 'todo' ? 'primary' : ''}" data-do="${i}">${s.state === 'done' ? 'Do again' : 'Start'}</button>` : ''}</div>`; }).join('') || '<p class="muted">Every checklist is switched off: ✏ Edit checklists.</p>'}
      <p class="small muted" style="margin-bottom:0">Staff on shift can do these on their phones: staff app › Today (Setup › Roles and permissions › Safety checks).</p></div>
    <div class="card ${problems.length ? 'safety-bad' : ''}"><h2 style="margin-top:0">To put right ${problems.length ? `<span class="pill bad">${problems.length}</span>` : ''}</h2>
      ${problems.map((p, i) => `<div class="safety-row"><div><b>${esc(p.note)}</b><div class="small">${esc(p.q)}</div><div class="small muted">${esc(p.title)}, ${esc(fmt(p.day))}, found by ${esc(p.staff_name)}</div></div>
        <button type="button" data-fix="${i}">✔ Put right</button></div>`).join('') || '<p class="muted" style="margin:0">Nothing waiting.</p>'}</div>
    <div class="card"><h2 style="margin-top:0">Records</h2>
      <div class="toolbar"><label>From <input type="date" id="sfFrom" value="${from}" max="${today}"></label><label>To <input type="date" id="sfTo" value="${to}" max="${today}"></label>
        <button type="button" id="sfPdf">🖨 Print for an inspector</button></div>
      <div class="table-wrap"><table><tr><th>Day</th><th>Check</th><th>Done by</th><th>Result</th><th></th></tr>
      ${rows.map(({ r, m }) => (m ? `<tr><td>${esc(fmt(m.day))}</td><td>${esc(m.title)}</td><td class="muted">—</td><td><span class="pill bad">Not done</span></td><td></td></tr>`
        : `<tr class="${r.voided_at ? 'muted' : ''}"><td>${esc(fmt(r.day))}</td><td>${esc(r.title)}</td><td>${esc(r.staff_name)}, ${esc(at(r.done_at))}</td>
          <td><span class="pill ${r.voided_at ? 'info' : r.open_issues ? 'bad' : 'ok'}">${esc(resultText(r))}</span></td><td><button type="button" class="small" data-view="${r.id}">View</button></td></tr>`)).join('') || '<tr><td colspan="5" class="muted">No checks in these dates.</td></tr>'}</table></div></div>`;
  const $ = s => box.querySelector(s);
  const goDay = d => { if (!d) return; day = d > today ? today : d; safetyPane(box, ctx); };
  box.querySelectorAll('[data-step]').forEach(b => b.onclick = () => goDay(addDays(day, +b.dataset.step)));
  $('#sfDay').onchange = ev => goDay(ev.target.value);
  $('#sfToday').onclick = () => goDay(today);
  $('#sfFrom').onchange = ev => { if (ev.target.value) { from = ev.target.value; if (to < from) to = from; safetyPane(box, ctx); } };
  $('#sfTo').onchange = ev => { if (ev.target.value) { to = ev.target.value; if (to < from) from = to; safetyPane(box, ctx); } };
  box.querySelectorAll('[data-do]').forEach(b => b.onclick = () => safetyForm({ ...ctx, clubLabel: ctx.clubLabel(club) }, checks[+b.dataset.do], again));
  box.querySelectorAll('[data-view]').forEach(b => b.onclick = () => viewCheck(ctx, records.find(r => r.id === b.dataset.view), again));
  box.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => { const p = problems[+b.dataset.fix];
    ask(ctx.dlg, { title: '✔ Put right', text: `${p.q}: ${p.note}`, label: 'What was done?', button: 'Save' }, note => sb.rpc('safety_fix', { p_id: p.id, p_item: p.i, p_note: note }), again); });
  $('#sfEdit').onclick = () => editChecklists(ctx, again);
  $('#sfPdf').onclick = async ev => {
    const b = ev.target; b.disabled = true;
    try {
      const sig = new Map();
      for (let i = 0; i < records.length; i += 50) {   // signatures only for the PDF, a few at a time
        const { data, error } = await sb.from('safety_checks').select('id,signature').in('id', records.slice(i, i + 50).map(r => r.id));
        if (error) throw new Error(error.message);
        data.forEach(r => sig.set(r.id, r.signature));
      }
      const JsPDF = await loadJsPDF(), c = CLUBS[club] || {}, name = c.name || ctx.clubLabel(club) || club, full = { day: 'numeric', month: 'long', year: 'numeric' };
      const doc = safetyPdf(JsPDF, [...records].reverse().map(r => ({ ...r, signature: sig.get(r.id) })), { club: name, ofsted: c.ofsted, company: c.company, range: `${fmt(from, full)} to ${fmt(to, full)}`, missed: [...missed].reverse(),
        printed: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }) });
      doc.save(`Safety checks ${String(name).replace(/[^\p{L}\d ._-]/gu, ' ')} ${from} to ${to}.pdf`); toast('Saved as a PDF: open it to print');
    } catch (e) { toast(`Couldn’t make the PDF: ${e.message}`, 6000); }
    b.disabled = false;
  };
}

function ask(dlg, { title, text, label, button }, save, done) {
  dlg.innerHTML = `<form class="stack" style="min-width:min(460px,100%)"><h2>${esc(title)}</h2><p>${esc(text)}</p>
    <label>${esc(label)}<textarea name="t" rows="3" maxlength="500" required></textarea></label><div class="msgs"></div>
    <div style="display:flex;gap:.5rem"><button class="primary">${esc(button)}</button><button type="button" data-x>Cancel</button></div></form>`;
  if (!dlg.open) dlg.showModal();
  const f = dlg.querySelector('form'); f.querySelector('[data-x]').onclick = () => dlg.close();
  f.onsubmit = async ev => {
    ev.preventDefault(); const b = f.querySelector('.primary'); b.disabled = true;
    const { error } = await save(f.elements.t.value); b.disabled = false;
    if (error) { f.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast('Saved'); done();
  };
}

async function viewCheck(ctx, r, again) {
  const { dlg, sb } = ctx;
  dlg.innerHTML = `<div class="stack" style="min-width:min(560px,100%)">${safetyViewHTML(r)}<div id="sfSig"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="primary" data-x>Close</button>${r.voided_at ? '' : '<button type="button" data-void>Saved by mistake…</button>'}</div></div>`;
  dlg.showModal(); dlg.scrollTop = 0;
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  dlg.querySelector('[data-void]')?.addEventListener('click', () => ask(dlg, { title: 'Saved by mistake', text: `${r.title}, ${fmt(r.day)}: it stays on record, marked as a mistake, and no longer counts.`, label: 'Why?', button: 'Mark as a mistake' },
    reason => sb.rpc('safety_void', { p_id: r.id, p_reason: reason }), again));
  const { data } = await sb.from('safety_checks').select('signature').eq('id', r.id).maybeSingle();
  const box = dlg.querySelector('#sfSig');
  if (box && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data?.signature || '')) box.innerHTML = `<div class="small muted">Signature</div><img alt="Signature" src="${data.signature}" style="max-width:240px;border:1px solid var(--line);border-radius:8px">`;
}

function editChecklists(ctx, again) {
  const { dlg, sb } = ctx; let list = allChecks(org.details);
  const read = () => [...dlg.querySelectorAll('[data-list]')].map(el => ({ key: el.dataset.list, name: el.querySelector('[name=name]').value, every: +el.querySelector('[name=every]').value,
    off: !el.querySelector('[name=on]').checked, items: el.querySelector('[name=items]').value.split('\n').map(s => s.trim()).filter(Boolean) }));
  const draw = openKey => {
    dlg.innerHTML = `<form class="stack" style="min-width:min(640px,100%)" novalidate><h2>✏ Edit checklists</h2>
      <p class="small muted" style="margin:0">For every club of your business. One question per line, worded so that <b>Yes</b> means all is well. The starter questions are only a guide: check them against your own risk assessments and policies. Checks already done keep the questions they were asked.</p>
      ${list.map(c => `<details data-list="${esc(c.key)}" class="safety-edit" ${c.key === openKey ? 'open' : ''}><summary><b>${esc(c.name || 'New checklist')}</b> <span class="small muted">${c.off ? 'Switched off' : `${esc(everyLabel(c.every))}, ${c.items.length} questions`}</span></summary>
        <div class="stack" style="padding:.6rem 0"><label>Name<input name="name" maxlength="120" value="${esc(c.name)}"></label>
          <label>How often<select name="every">${EVERY.map(([d, l]) => `<option value="${d}" ${d === c.every ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Questions<textarea name="items" rows="${Math.min(14, c.items.length + 2)}">${esc(c.items.join('\n'))}</textarea></label>
          <label class="check"><input type="checkbox" name="on" ${c.off ? '' : 'checked'}> <span>Use this checklist</span></label></div></details>`).join('')}
      <div class="msgs"></div>
      <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">Save</button><button type="button" data-add>＋ Add checklist</button><button type="button" data-x>Cancel</button></div></form>`;
    dlg.querySelector('[data-x]').onclick = () => dlg.close();
    dlg.querySelector('[data-add]').onclick = () => { const key = `own-${Date.now().toString(36)}`; list = [...read(), { key, name: '', every: 1, off: false, items: [] }]; draw(key); dlg.querySelector(`[data-list="${key}"] [name=name]`).focus(); };
    dlg.querySelector('form').onsubmit = async ev => {
      ev.preventDefault(); const now = read(), bad = now.find(c => !c.off && (!c.name.trim() || !c.items.length));
      if (bad) { dlg.querySelector(`[data-list="${bad.key}"]`).open = true; dlg.querySelector('.msgs').innerHTML = '<div class="msg bad">Each checklist in use needs a name and at least one question.</div>'; return; }
      await loadOrg(sb);   // the newest settings, so nothing saved elsewhere meanwhile is lost
      const { error } = await sb.from('orgs').update({ details: { ...(org.details || {}), safetyChecks: cleanChecks(now) } }).eq('id', org.id);
      if (error) { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
      await loadOrg(sb); dlg.close(); toast('Checklists saved'); again();
    };
  };
  draw(); dlg.showModal(); dlg.scrollTop = 0;
}
