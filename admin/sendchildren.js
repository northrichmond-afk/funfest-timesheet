// Dashboard › Child details (was SEND): every child booked at the club picked in the header (booking lines of live
// orders, shared/childlist.js), with date of birth, medical notes and SEND needs (child_details, send_children),
// and filters All / SEND / Medical / No password (child_contacts: only whether there is one, never the password). Rows have the Register's colours (SEND orange, medical light pink). Double-click a
// child for their details; SEND children keep 📝 SEND record (the parent's reply) and ✉ Request (email the parent the SEND request; warns if asked before).
import { remember } from '../shared/keep.js';
import { esc, toast } from '../shared/ui.js';
import { SITES } from '../shared/recon.js';
import { CLUBS } from './invoice.js';
import { brand, defaultSender } from '../shared/org.js';
import { fillTemplate, templateVars } from '../shared/sendscript.js';
import { sendDatesText } from '../shared/sendchildren.js';
import { buildChildList, filterChildren, rowClass, markPasswords, inFilter } from '../shared/childlist.js';
import { allRows } from '../shared/allrows.js';
import { childDetailsDialog } from './childdetails.js';
import { gmailToken, sendGmail } from './gmail.js';

const STATUS = { asked: ['warn', 'Details asked for'], received: ['ok', 'Details received'], 'not needed': ['muted', 'Not needed'] };
const fmt = t => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
let search = '';

const FILTERS = [['all', 'All children'], ['send', '⚠ SEND'], ['medical', '⚕ Medical'], ['nopass', '🔑 No password']];
const NO_PASS = { none: ['warn', '🔑 No password', 'Head office has no security word for this child: ask the parent'], contacts: ['bad', '🔑 No contacts yet', 'Not read from head office yet: use the ⭐ Booking Data Sync bookmark (Setup › Connections)'] };
let filter = 'all';
remember('childFilter', () => filter, v => { filter = v; });

/** Dashboard › Child details: every child booked at the club picked in the header, with date of birth, medical notes
 *  and SEND needs, coloured as on the Register (SEND orange, medical light pink). Double-click a child for their details. */
export async function sendChildrenPane(box, ctx) {
  const { sb, club } = ctx;
  const again = () => sendChildrenPane(box, ctx);
  let list;
  try {
    const [lines, orders, details, sendAll, read, withWord] = await Promise.all([
      allRows(o => sb.from('booking_lines').select('order_id,day,child,child_id,timetable,refunded', o).eq('site', club).order('line_id')),
      allRows(o => sb.from('recon_orders').select('order_id,status,parent,email', o).eq('site', club).order('order_id')),
      allRows(o => sb.from('child_details').select('*', o).eq('club', club).order('child_key')),
      allRows(o => sb.from('send_children').select('*', o).eq('last_site', club).order('id')),
      allRows(o => sb.from('child_contacts').select('child_key,read_at', o).eq('club', club).order('child_key')),
      allRows(o => sb.from('child_contacts').select('child_key', o).eq('club', club).not('security_word', 'is', null).order('child_key')),
    ]);
    list = markPasswords(buildChildList({ lines, orders, details, sendKids: sendAll }), read, withWord.map(r => r.child_key));
  } catch (e) {
    box.innerHTML = `<div class="card"><div class="msg warn">${esc(e.message || String(e))}</div></div>`;
    return;
  }
  const count = f => list.filter(r => inFilter(r, f)).length;
  const draw = () => {
    const rows = filterChildren(list, { filter, q: search });
    box.querySelectorAll('[data-cf]').forEach(b => b.classList.toggle('active', b.dataset.cf === filter));
    box.querySelector('#scList').innerHTML = (filter === 'nopass' ? '<p class="small muted">Children booked since 1 January 2026 with no collection password. Once head office has it, open a day they are booked on and click the ⭐ Booking Data Sync bookmark.</p>' : '') + (rows.length ? `<div class="table-wrap"><table>
      <tr><th>Child</th><th>Age group</th><th>Date of birth</th><th>Parent</th><th>Medical</th><th>SEND</th><th>Last booked</th><th></th></tr>
      ${rows.map(r => `<tr class="cd-row ${rowClass(r)}" data-k="${esc(r.key)}" title="Double-click for ${esc(r.name)}’s details">
        <td><b>${esc(r.name)}</b>${r.password ? `<div><span class="pill ${NO_PASS[r.password][0]}" title="${esc(NO_PASS[r.password][2])}">${NO_PASS[r.password][1]}</span></div>` : ''}</td>
        <td class="small">${esc(r.ageGroup)}</td>
        <td class="small">${r.details?.date_of_birth ? fmt(r.details.date_of_birth) : '<span class="muted">—</span>'}</td>
        <td class="small">${esc(r.parent?.name || '')}${r.parent?.email ? `<div><a href="mailto:${esc(r.parent.email)}">${esc(r.parent.email)}</a></div>` : ''}</td>
        <td class="small">${r.medical ? `⚕ ${esc(r.medical.slice(0, 100))}` : '<span class="muted">—</span>'}</td>
        <td class="small">${r.send ? `<span class="pill ${STATUS[r.send.status]?.[0] || ''}">${esc(STATUS[r.send.status]?.[1] || r.send.status)}</span> ` : ''}${r.sendNote ? esc(r.sendNote.slice(0, 100)) : r.send ? '' : '<span class="muted">—</span>'}</td>
        <td class="small">${r.lastDay ? fmt(r.lastDay + 'T12:00:00') : ''}${r.days > 1 ? `<div class="muted">${r.days} days booked</div>` : ''}</td>
        <td><div class="actions">${r.send ? `<button class="small" data-scd="${r.send.id}" title="The parent’s SEND reply and status">📝 SEND record</button>
          <button class="small ${r.send.requested_at || r.send.status !== 'asked' ? '' : 'primary'}" data-scr="${r.send.id}" title="Email the parent the SEND request for this child">✉ Request</button>` : ''}</div></td>
      </tr>`).join('')}
    </table></div><p class="small muted">${rows.length} child${rows.length === 1 ? '' : 'ren'} shown.</p>`
      : `<p class="muted">${list.length ? 'No children match.' : 'No children booked at this club yet.'}</p>`);
    const sendRows = list.map(r => r.send).filter(Boolean);
    box.querySelectorAll('[data-scd]').forEach(b => b.onclick = () => detailsDialog(ctx, sendRows.find(r => r.id === b.dataset.scd), again));
    box.querySelectorAll('[data-scr]').forEach(b => b.onclick = () => requestChild(ctx, sendRows.find(r => r.id === b.dataset.scr), again));
    box.querySelectorAll('tr.cd-row').forEach(tr => tr.ondblclick = e => {
      if (e.target.closest('button, a, input, select')) return;
      window.getSelection()?.removeAllRanges();
      const r = list.find(x => x.key === tr.dataset.k);
      if (r.key.startsWith('send:')) return detailsDialog(ctx, r.send, again);   // SEND record with no booking found
      childDetailsDialog(ctx, { club, key: r.key, name: r.name, keys: r.keys }, again);
    });
  };
  box.innerHTML = `<div class="card">
    <h2 style="margin-top:0">Child details</h2>
    <p class="small muted" style="margin-top:0">Every child booked at this club, with their date of birth, medical needs and SEND needs. Coloured as on the Register: <span class="pill" style="background:#fff4e0;color:#b8430a">SEND</span> <span class="pill" style="background:#fde7f1;color:#9d174d">Medical</span>. Double-click a child to see or correct their details.</p>
    <div class="subtabs">${FILTERS.map(([k, l]) => `<button data-cf="${k}" class="${k === filter ? 'active' : ''}">${l} <span class="small">(${count(k)})</span></button>`).join('')}</div>
    <div class="row"><label>Search<input id="scQ" value="${esc(search)}" placeholder="child, parent, email, age group, notes"></label></div>
    <div id="scList"></div></div>`;
  box.querySelector('#scQ').oninput = e => { search = e.target.value; draw(); };
  box.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { filter = b.dataset.cf; draw(); });
  draw();
}

function detailsDialog({ sb, dlg }, r, done) {
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">SEND details: ${esc(r.child_name)}</h3>
    <p class="small" style="margin:0">${esc(r.parent_name || '')} · <a href="mailto:${esc(r.parent_email)}">${esc(r.parent_email)}</a>${r.last_order ? ` · last order #${esc(r.last_order)} (${esc(SITES[r.last_site] || r.last_site || '')})` : ''}</p>
    <p class="small" style="margin:0">${r.requested_at ? `Parent asked for details on ${fmt(r.requested_at)}.` : 'Parent not asked yet.'}</p>
    <label>Status<select name="status">${Object.entries(STATUS).map(([k, [, l]]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Needs, allergies and support (from the parent's reply)<textarea name="details" rows="8" placeholder="e.g. Autism: needs warning before changes of activity. Allergy: nuts (EpiPen in bag).">${esc(r.details || '')}</textarea></label>
    <p class="small muted" style="margin:0">Saved with the child, and on their SEND orders that have only this child, so the Register shows them.</p>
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
