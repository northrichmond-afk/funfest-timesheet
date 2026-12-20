// Dashboard › SEND: every child with a SEND record (table send_children, migration 067) for the club picked in the
// header (by their latest SEND order), with 📝 Details (view / type in their needs) and ✉ Request (email the parent
// the SEND request, Setup › Email › Automatic emails › SEND emails). A parent is asked once per child: Request warns
// when they were asked before. The daily SEND script uses the same records (send_orders / send_log).
import { esc, toast } from '../shared/ui.js';
import { SITES } from '../shared/recon.js';
import { CLUBS } from './invoice.js';
import { brand, defaultSender } from '../shared/org.js';
import { fillTemplate, templateVars } from '../shared/sendscript.js';
import { sendChildRows, sendDatesText } from '../shared/sendchildren.js';
import { gmailToken, sendGmail } from './gmail.js';

const STATUS = { asked: ['warn', 'Details asked for'], received: ['ok', 'Details received'], 'not needed': ['muted', 'Not needed'] };
const fmt = t => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
let search = '';

export async function sendChildrenPane(box, ctx) {
  const { sb, dlg, club } = ctx;
  const again = () => sendChildrenPane(box, ctx);
  const { data, error } = await sb.from('send_children').select('*').order('child_name').limit(5000);
  if (error) {
    box.innerHTML = `<div class="card"><div class="msg warn">${/send_children|schema cache/i.test(error.message) ? 'Not set up in the database yet: run <code>supabase/067_send_children.sql</code> in Supabase.' : esc(error.message)}</div></div>`;
    return;
  }
  const all = data || [];
  const draw = () => {
    const rows = sendChildRows(all, { club, q: search });
    const waiting = rows.filter(r => r.status === 'asked').length;
    box.querySelector('#scList').innerHTML = rows.length ? `<div class="table-wrap"><table>
      <tr><th>Child</th><th>Parent</th><th>Status</th><th>Needs</th><th>Last order</th><th>Asked</th><th></th></tr>
      ${rows.map(r => `<tr>
        <td><b>${esc(r.child_name)}</b></td>
        <td class="small">${esc(r.parent_name || '')}<div><a href="mailto:${esc(r.parent_email)}">${esc(r.parent_email)}</a></div></td>
        <td><span class="pill ${STATUS[r.status]?.[0] || ''}">${esc(STATUS[r.status]?.[1] || r.status)}</span></td>
        <td class="small">${esc(String(r.details || '').split('\n')[0].slice(0, 120)) || '<span class="muted">—</span>'}</td>
        <td class="small">${r.last_order ? `#${esc(r.last_order)}<div class="muted">${esc(SITES[r.last_site] || r.last_site || '')}${r.last_order_at ? ' · ' + fmt(r.last_order_at) : ''}</div>` : ''}</td>
        <td class="small">${r.requested_at ? fmt(r.requested_at) : '<span class="muted">not asked</span>'}</td>
        <td><div class="actions"><button class="small" data-scd="${r.id}">📝 Details</button>
          <button class="small ${r.requested_at || r.status !== 'asked' ? '' : 'primary'}" data-scr="${r.id}" title="Email the parent the SEND request for this child">✉ Request</button></div></td>
      </tr>`).join('')}
    </table></div><p class="small muted">${rows.length} child${rows.length === 1 ? '' : 'ren'}${waiting ? `, ${waiting} still waiting for details` : ''}.</p>`
      : `<p class="muted">${all.length ? 'No children match.' : 'No SEND children yet. They are added when a SEND booking comes in (the daily SEND email script) or when details are saved with the SEND button on an order.'}</p>`;
    box.querySelectorAll('[data-scd]').forEach(b => b.onclick = () => detailsDialog(ctx, all.find(r => r.id === b.dataset.scd), again));
    box.querySelectorAll('[data-scr]').forEach(b => b.onclick = () => requestChild(ctx, all.find(r => r.id === b.dataset.scr), again));
  };
  box.innerHTML = `<div class="card">
    <h2 style="margin-top:0">SEND children</h2>
    <p class="small muted" style="margin-top:0">Children who may need extra support, with the details their parent gave. A parent is asked once per child: a later booking just moves the child's last order on. <b>📝 Details</b> to read or type in their needs, <b>✉ Request</b> to email the parent for them.</p>
    <div class="row"><label>Search<input id="scQ" value="${esc(search)}" placeholder="child, parent, email, needs, order"></label></div>
    <div id="scList"></div></div>`;
  box.querySelector('#scQ').oninput = e => { search = e.target.value; draw(); };
  draw();
  void dlg;
}

function detailsDialog({ sb, dlg }, r, done) {
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">SEND details: ${esc(r.child_name)}</h3>
    <p class="small" style="margin:0">${esc(r.parent_name || '')} · <a href="mailto:${esc(r.parent_email)}">${esc(r.parent_email)}</a>${r.last_order ? ` · last order #${esc(r.last_order)} (${esc(SITES[r.last_site] || r.last_site || '')})` : ''}</p>
    <p class="small" style="margin:0">${r.requested_at ? `Parent asked for details on ${fmt(r.requested_at)}.` : 'Parent not asked yet.'}</p>
    <label>Status<select name="status">${Object.entries(STATUS).map(([k, [, l]]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Needs, allergies and support (from the parent's reply)<textarea name="details" rows="8" placeholder="e.g. Autism: needs warning before changes of activity. Allergy: nuts (EpiPen in bag).">${esc(r.details || '')}</textarea></label>
    <p class="small muted" style="margin:0">Saved with the child, and on their SEND orders that have only this child, so the register and Attending children show them.</p>
    <div class="msgs"></div>
    <div class="row"><button class="primary" value="save">Save</button><button value="cancel" formnovalidate>Close</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'save') return;
    ev.preventDefault();
    const status = form.status.value === 'asked' && form.details.value.trim() ? 'received' : form.status.value;
    const { error } = await sb.rpc('admin_send_child_save', { p_email: r.parent_email, p_child: r.child_name, p_status: status, p_details: form.details.value });
    if (error) { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast('Saved'); done();
  };
}

async function requestChild({ sb, dlg }, r, done) {
  if (r.requested_at && !window.confirm(`${r.parent_email} was already asked about ${r.child_name} on ${fmt(r.requested_at)}. Email them again?`)) return; // eslint-disable-line no-alert
  const [{ data: s }, { data: lines }] = await Promise.all([
    sb.from('settings').select('send_subject,send_body').eq('id', 1).maybeSingle(),
    r.last_site && r.last_order ? sb.from('recon_orders').select('order_id').eq('site', r.last_site).eq('number', r.last_order).maybeSingle()
      .then(async ({ data: o }) => o ? sb.from('booking_lines').select('day,slot,refunded,child').eq('site', r.last_site).eq('order_id', o.order_id) : { data: [] }) : { data: [] },
  ]);
  if (!s?.send_body) return toast('Set up the SEND email first: Setup › Email › Automatic emails › SEND emails.', 7000);
  const club = CLUBS[r.last_site] || {};
  const clubName = club.name || `${brand()} ${SITES[r.last_site] || ''}`.trim();
  const mine = (lines || []).filter(l => !l.child || l.child.trim().toLowerCase() === r.child_name.trim().toLowerCase());
  const vars = templateVars({ parent: r.parent_name || '', children: r.child_name, number: r.last_order || '', club: clubName, dates: sendDatesText(mine.length ? mine : lines || []) });
  const subject = fillTemplate(s.send_subject, vars), text = fillTemplate(s.send_body, vars);
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">✉ Ask for ${esc(r.child_name)}'s SEND details</h3>
    <label>To<input name="to" value="${esc(r.parent_email)}" required></label>
    <label>Subject<input name="subject" value="${esc(subject)}" required></label>
    <label>Message<textarea name="text" rows="14">${esc(text)}</textarea></label>
    <div class="msgs"></div>
    <div class="row"><button class="primary" value="send">Send</button><button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'send') return;
    ev.preventDefault();
    const btn = ev.submitter; btn.disabled = true;
    const out = form.querySelector('.msgs');
    try {
      const from = (club.sendFrom || '').trim() || defaultSender();
      const { token } = await gmailToken(from);
      await sendGmail({ token, from, fromName: clubName, to: form.to.value.trim(), subject: form.subject.value.trim(), text: form.text.value });
      const { error } = await sb.rpc('admin_send_child_requested', { p_id: r.id });
      if (error) throw error;
      dlg.close(); toast(`Request emailed to ${form.to.value.trim()}`); done();
    } catch (e) { btn.disabled = false; out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
  };
}
