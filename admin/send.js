// SEND bookings (children who may need extra support): Admin › Setup card, and the SEND button next to
// orders (Payments) and children (Attending children). The daily email to parents is sent by a Google Apps
// Script in the club's Google account (shared/sendscript.js), which records what it did in send_requests.
import { sb } from '../shared/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../shared/config.js';
import { esc, toast } from '../shared/ui.js';
import { appsScript, fillTemplate, templateVars, TEMPLATE_HELP } from '../shared/sendscript.js';
import { SITES } from '../shared/recon.js';
import { brand } from '../shared/org.js';
import { forChild, sameChildren } from '../shared/sendmatch.js';
import { childNames } from '../shared/sendchildren.js';
export { forChild };

const FIELDS = 'send_scan_on,send_scan_time,send_subject,send_body,send_key_hash,send_last_run,send_last_result,send_run_now';
const when = t => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const STATUS = { asked: 'Details asked for', received: 'Details received', 'not needed': 'Not needed' };

/** SEND requests, keyed "site|order number" (empty if not set up yet). forChild(map.values(), email, name) finds a
 *  child's request from another of their orders. */
export async function loadSendRequests(site) {
  let q = sb.from('send_requests').select('*').order('found_at', { ascending: false }).limit(2000);
  if (site) q = q.eq('site', site);
  const { data, error } = await q;
  return error ? new Map() : new Map((data || []).map(r => [`${r.site}|${r.order_number}`, r]));
}

/** The SEND button for a request (empty string if none). */
export function sendButton(r) {
  if (!r) return '';
  const cls = r.status === 'received' ? 'ok' : r.email_error ? 'bad' : 'warn';
  const tip = r.status === 'received' ? 'Details received' : r.email_error ? `Not emailed: ${r.email_error}` : r.emailed_at ? `Parent asked for details ${when(r.emailed_at)}` : 'SEND booking';
  const t = r.same_as && !r.details ? `${tip} (asked on #${r.same_as})` : tip;
  return `<button type="button" class="small pill ${cls}" data-send="${esc(r.site)}|${esc(r.order_number)}" title="${esc(t)}">SEND</button>`;
}

/** Attending children: the child's name as a green link to their SEND details (no SEND pill, no details line). */
export function sendNameLink(r, name) {
  if (!r) return `<strong>${esc(name)}</strong>`;
  const tip = r.status === 'received' ? 'SEND: details received. Tap to read them' : 'SEND booking: details not received yet. Tap to open';
  return `<a href="#" class="send-name" data-send="${esc(r.site)}|${esc(r.order_number)}" title="${esc(tip)}"><strong>${esc(name)}</strong></a>`;
}

/** Wire the SEND buttons inside root to open the details. */
export function bindSendButtons(root, dlg, reqs, again) {
  root.querySelectorAll('[data-send]').forEach(b => b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); sendDialog(dlg, reqs.get(b.dataset.send), again, reqs); });
}

/** What was asked and what the parent told us; the admin types the details in. */
export function sendDialog(dlg, r, done, reqs = new Map()) {
  if (!r) return;
  const same = sameChildren(reqs.values(), r).filter(x => x !== r);
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">SEND booking #${esc(r.order_number)}</h3>
    <p class="small" style="margin:0"><b>${esc(r.children || '')}</b> · ${esc(r.parent_name || '')} · ${r.parent_email ? `<a href="mailto:${esc(r.parent_email)}">${esc(r.parent_email)}</a>` : 'no email'}</p>
    <p class="small" style="margin:0">${r.emailed_at ? `Parent emailed for details ${esc(when(r.emailed_at))}.` : r.same_as ? `Not emailed again: the parent was asked about ${esc(r.children || 'this child')} on order #${esc(r.same_as)}.` : r.email_error ? `<span class="pill bad">Not emailed</span> ${esc(r.email_error)}` : 'Not emailed yet.'}</p>
    ${same.length ? `<p class="small muted" style="margin:0">Same child on order${same.length === 1 ? '' : 's'} ${same.map(x => '#' + esc(x.order_number)).join(', ')}: details saved here are saved there too.</p>` : ''}
    ${r.ehcp ? `<p class="small" style="margin:0">EHCP: ${esc(r.ehcp)}</p>` : ''}
    ${r.dates ? `<details><summary class="small">Booked</summary><pre class="small" style="white-space:pre-wrap;margin:.3rem 0">${esc(r.dates)}</pre></details>` : ''}
    <label>Status<select name="status">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Needs, allergies and support (from the parent's reply)<textarea name="details" rows="8" placeholder="e.g. Autism: needs warning before changes of activity. Allergy: nuts (EpiPen in bag).">${esc(r.details || '')}</textarea></label>
    <div class="msgs"></div>
    <div class="row"><button class="primary" value="save">Save</button><button value="cancel" formnovalidate>Close</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'save') return;
    ev.preventDefault();
    const status = form.status.value === 'asked' && form.details.value.trim() ? 'received' : form.status.value;
    // the details belong to the child: save them on the child's other orders too
    const ids = [r.id, ...same.map(x => x.id)];
    const { error } = await sb.from('send_requests').update({ status, details: form.details.value.trim() || null, updated_at: new Date().toISOString() }).in('id', ids);
    if (error) { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    // and with each child (Dashboard › SEND; send_children, migration 067)
    if (r.parent_email) {
      for (const child of childNames(r.children)) {
        const { error: e2 } = await sb.rpc('admin_send_child_save', { p_email: r.parent_email, p_child: child, p_status: status,
          p_details: form.details.value, p_parent: r.parent_name || null, p_site: r.site, p_order: r.order_number });
        if (e2 && !/admin_send_child_save|schema cache/i.test(e2.message)) { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(e2.message)}</div>`; return; }
      }
    }
    dlg.close(); toast('Saved'); done?.();
  };
}

/** Admin › Setup › Email › Automatic emails › SEND emails. */
export async function sendCard(box, dlg) {
  const { data: s, error } = await sb.from('settings').select(FIELDS).eq('id', 1).maybeSingle();
  if (error || !s) {
    box.innerHTML = `<h3 style="margin-top:0">SEND emails</h3><div class="msg warn">${error && /send_|column/i.test(error.message) ? 'Not set up in the database yet: run <code>supabase/034_send_bookings.sql</code> in Supabase.' : esc(error?.message || 'No settings')}</div>`;
    return;
  }
  const reqs = [...(await loadSendRequests()).values()];
  const again = () => sendCard(box, dlg);
  const sample = templateVars({ parent: 'Pat Example', children: 'Kim Example', number: '2919', club: Object.values(SITES)[0] ? `${brand()} ${Object.values(SITES)[0]}` : `${brand()} club`, dates: '2026-10-28 5-7 Years PM Track & Field', ehcp: '' });
  box.innerHTML = `
    <h3 style="margin-top:0">SEND emails</h3>
    <p class="small muted" style="margin-top:0">When the website emails a “SEND Booking” for an order, the club's Google account emails the parent this message asking for their child's needs and allergies. It runs once a day at the time below. Replies come to the club's inbox: type the details in with the <b>SEND</b> button next to the order (Payments, Attending children). A parent is asked once per child: when the same child books again, no email is sent and the child's last order (Dashboard › SEND) moves on to the new one.</p>
    <form id="sendForm" class="stack" style="max-width:640px">
      <label class="inline"><input type="checkbox" name="on" ${s.send_scan_on ? 'checked' : ''}> Check for SEND bookings every day</label>
      <label>At<input type="time" name="time" value="${esc(s.send_scan_time)}" style="max-width:9rem"></label>
      <label>Email subject<input name="subject" value="${esc(s.send_subject)}"></label>
      <label>Email to the parent<textarea name="body" rows="14">${esc(s.send_body)}</textarea></label>
      <p class="small muted" style="margin:0">You can use ${esc(TEMPLATE_HELP)}.</p>
      <details><summary class="small">Preview with example details</summary><div class="card small" id="sendPrev" style="white-space:pre-wrap;margin:.4rem 0"></div></details>
      <div class="row"><button class="primary">Save</button>
        <button type="button" id="sendNow" title="Runs within 15 minutes, once the script is set up">Run now</button></div>
    </form>
    <p class="small">${s.send_last_run ? `Last run ${esc(when(s.send_last_run))}: ${esc(s.send_last_result || 'done')}.` : 'Not run yet.'}${s.send_run_now ? ' <span class="pill warn">Run now asked for</span>' : ''}</p>
    <h3>Google Apps Script</h3>
    <p class="small" style="margin-top:0">${s.send_key_hash ? '✓ A script key has been made. Make a new script only if you need to set it up again: the old one stops working.' : 'Not set up yet.'}</p>
    <button type="button" id="sendScript">${s.send_key_hash ? 'Make a new script' : 'Make the script'}</button>
    <div id="sendScriptBox"></div>
    ${reqs.length ? `<h3>Recent SEND bookings</h3><div class="table-wrap"><table>
      <tr><th>Order</th><th>Child</th><th>Parent</th><th>Emailed</th><th>Status</th><th></th></tr>
      ${reqs.slice(0, 15).map(r => `<tr><td>#${esc(r.order_number)}</td><td class="small">${esc(r.children || '')}</td><td class="small">${esc(r.parent_name || '')}</td>
        <td class="small">${r.emailed_at ? esc(when(r.emailed_at)) : r.email_error ? `<span class="pill bad">${esc(r.email_error)}</span>` : ''}</td>
        <td class="small">${esc(STATUS[r.status] || r.status)}</td><td>${sendButton(r)}</td></tr>`).join('')}
    </table></div>` : ''}`;
  const form = box.querySelector('#sendForm');
  const preview = () => { box.querySelector('#sendPrev').textContent = `Subject: ${fillTemplate(form.subject.value, sample)}\n\n${fillTemplate(form.body.value, sample)}`; };
  form.oninput = preview; preview();
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const { error: e } = await sb.from('settings').update({ send_scan_on: form.on.checked, send_scan_time: form.time.value || '18:00',
      send_subject: form.subject.value.trim() || s.send_subject, send_body: form.body.value.trim() ? form.body.value : s.send_body }).eq('id', 1);
    if (e) return toast(e.message);
    toast('Saved'); again();
  };
  box.querySelector('#sendNow').onclick = async () => {
    if (!s.send_key_hash) return toast('Set up the Google Apps Script first (below).');
    const { error: e } = await sb.from('settings').update({ send_run_now: true }).eq('id', 1);
    if (e) return toast(e.message);
    toast('It will run within 15 minutes'); again();
  };
  box.querySelector('#sendScript').onclick = async () => {
    if (s.send_key_hash && !window.confirm('Make a new script? The script already in the Google account will stop working until you replace it with the new one.')) return; // eslint-disable-line no-alert
    const { data: key, error: e } = await sb.rpc('send_new_key');
    if (e) return toast(e.message);
    const code = appsScript({ url: SUPABASE_URL, anon: SUPABASE_ANON_KEY, key });
    const sb2 = box.querySelector('#sendScriptBox');
    sb2.innerHTML = `<div class="card stack">
      <ol class="small" style="margin:0;padding-left:1.2rem">
        <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a>, signed in as the club's Google account (the one that gets the SEND Booking emails).</li>
        <li>Delete what's there, paste the script below, and save (name it “Fun Fest SEND bookings”).</li>
        <li>Choose <b>setup</b> at the top and press <b>Run</b>. Allow it to read and send Gmail when Google asks.</li>
      </ol>
      <p class="small warn" style="margin:0">The script holds the club's key: keep it only in that Google account. This is the only time it is shown.</p>
      <textarea readonly rows="10" style="font-family:monospace;font-size:.75rem">${esc(code)}</textarea>
      <div class="row"><button type="button" class="primary" id="sendCopy">Copy the script</button></div>
    </div>`;
    sb2.querySelector('#sendCopy').onclick = async () => { await navigator.clipboard.writeText(code); toast('Copied'); };
    s.send_key_hash = 'made';
  };
  bindSendButtons(box, dlg, new Map(reqs.map(r => [`${r.site}|${r.order_number}`, r])), again);
}
