// Admin › Setup › Email templates › External School Emails: contacts (schools, nurseries …) kept in the database (table useful_contacts,
// migrations 029 and 036), never in the code. Tick one or more addresses and write one email: it is sent
// separately to each school, starting "Dear <contact>," from the Contact field, with any files you choose.
// One recipient without files can also be opened as a Gmail draft.
import { esc, toast } from '../shared/ui.js';
import { sb } from '../shared/supabase.js';
import { emailsIn, parseContacts, gmailComposeUrl, greeting, fillMessage } from '../shared/contacts.js';
import { gmailToken, sendGmail } from './gmail.js';
import { brand, defaultSender } from '../shared/org.js';
import { signatureText } from '../shared/templates.js';
import { CLUBS } from './invoice.js';

// ── School emails ──
let contactSearch = '';
const picked = new Set();          // ticked recipients: "<contact id>|<email>" (kept while the page re-renders)
const MAX_FILES_MB = 20;           // Gmail's limit is 25 MB per message, files grow by a third when sent

export async function contactsCard(box, dlg, { heading = true } = {}) {   // heading: false when the page shows its own
  const { data, error } = await sb.from('useful_contacts').select('*').order('name');
  if (error) {
    box.innerHTML = `${heading ? '<h2>External School Emails</h2>' : ''}<div class="msg warn">${/useful_contacts|schema cache/i.test(error.message)
      ? 'Not set up in the database yet: run <code>supabase/029_useful_contacts.sql</code> in Supabase.' : esc(error.message)}</div>`;
    return;
  }
  const rows = data || [];
  const notesOf = r => [r.notes, r.status].filter(Boolean).join('; ');   // status: older rows, before migration 036
  const again = () => contactsCard(box, dlg, { heading });
  for (const k of [...picked]) { const [id, em] = k.split('|'); if (!rows.some(r => r.id === id && emailsIn(r.email).includes(em))) picked.delete(k); }
  box.innerHTML = `
    ${heading ? '<h2>External School Emails</h2>' : ''}
    <div class="toolbar">
      <label>Search<input type="search" id="cSearch" value="${esc(contactSearch)}" placeholder="School, contact, notes, email…"></label>
      <button class="primary" id="cWrite" disabled>✉ Email selected</button>
      <button id="cAdd">+ Add contact</button>
      <button id="cPaste">Paste a list</button>
    </div>
    ${rows.length ? `<div class="table-wrap"><table class="contacts">
      <tr><th><input type="checkbox" id="cAll" title="Tick every address shown"></th><th>School</th><th>Contact</th><th>Notes</th><th>Phone</th><th>Email</th><th></th></tr>
      ${rows.map(r => {
        // one table row per email address, so each tick box sits in the first column next to its address;
        // the school's other cells span its rows
        const ems = emailsIn(r.email), n = Math.max(1, ems.length), q = esc([r.name, r.contact, notesOf(r), r.phone, r.email].join(' ').toLowerCase());
        return (ems.length ? ems : [null]).map((e, i) => {
          const key = e ? `${r.id}|${e}` : '', cid = e ? `cp-${r.id}-${i}` : '';
          return `<tr data-id="${r.id}" data-q="${q}"${i ? ' class="cont"' : ''}>
          <td>${e ? `<input type="checkbox" id="${cid}" data-pick="${esc(key)}" ${picked.has(key) ? 'checked' : ''}>` : ''}</td>
          ${i ? '' : `<td rowspan="${n}"><strong>${esc(r.name)}</strong></td>
          <td rowspan="${n}" class="small">${esc(r.contact || '')}</td>
          <td rowspan="${n}" class="small muted">${esc(notesOf(r))}</td>
          <td rowspan="${n}" class="small">${r.phone ? `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : ''}</td>`}
          <td class="small">${e ? `<label for="${cid}" style="font-weight:normal;cursor:pointer;margin:0">${esc(e)}</label>` : '<span class="muted">—</span>'}</td>
          ${i ? '' : `<td rowspan="${n}"><button class="small" data-edit="${r.id}">Edit</button></td>`}</tr>`;
        }).join('');
      }).join('')}
    </table></div>` : '<p class="muted">No contacts yet. Use <b>+ Add contact</b>, or <b>Paste a list</b> copied from a spreadsheet.</p>'}`;
  const $ = s => box.querySelector(s);
  const boxes = () => [...box.querySelectorAll('[data-pick]')];
  const shown = () => boxes().filter(c => !c.closest('tr').hidden);
  const refresh = () => {
    const n = picked.size, w = $('#cWrite');
    w.disabled = !n; w.textContent = n ? `✉ Email selected (${n})` : '✉ Email selected';
    const all = $('#cAll'); if (all) { const s = shown(); all.checked = !!s.length && s.every(c => c.checked); all.indeterminate = !all.checked && s.some(c => c.checked); }
  };
  const filter = () => {
    const q = contactSearch.trim().toLowerCase();
    box.querySelectorAll('tr[data-q]').forEach(tr => { tr.hidden = !!q && !tr.dataset.q.includes(q); });
    refresh();
  };
  const search = $('#cSearch');
  search.oninput = () => { contactSearch = search.value; filter(); };
  boxes().forEach(c => c.onchange = () => { if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); refresh(); });
  if ($('#cAll')) $('#cAll').onchange = e => { shown().forEach(c => { c.checked = e.target.checked; if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); }); refresh(); };
  filter();
  $('#cAdd').onclick = () => editContact(dlg, null, again);
  $('#cPaste').onclick = () => pasteContacts(dlg, rows, again);
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editContact(dlg, rows.find(r => r.id === b.dataset.edit), again));
  $('#cWrite').onclick = () => {
    const to = [...picked].map(k => { const [id, email] = k.split('|'); return { email, row: rows.find(r => r.id === id) }; }).filter(x => x.row);
    writeEmail(dlg, to, () => { picked.clear(); again(); });
  };
}

function editContact(dlg, r, done) {
  const f = (k, label, attrs = '') => `<label>${label}<input name="${k}" value="${esc(r?.[k] ?? '')}" ${attrs}></label>`;
  const oldNotes = [r?.notes, r?.status].filter(Boolean).join('; ');
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">${r ? 'Edit contact' : 'Add contact'}</h3>
    ${f('name', 'School *', 'required')}
    ${f('contact', 'Contact (the person to write to, e.g. Mrs Patel)')}
    <p class="small muted" style="margin:-.4rem 0 0">Emails start “Dear &lt;contact&gt;,”: leave it empty for “Hello,”.</p>
    <label>Notes<textarea name="notes" rows="3">${esc(oldNotes)}</textarea></label>
    ${f('phone', 'Phone', 'type="tel"')}
    ${f('email', 'Email (several: separate with /)')}
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary" value="save">Save</button>
      ${r ? '<button value="delete" class="danger" formnovalidate>Delete</button>' : ''}<button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async (ev) => {
    const act = ev.submitter?.value;
    if (act === 'cancel') return;
    ev.preventDefault();
    const out = form.querySelector('.msgs');
    if (act === 'delete') {
      if (!window.confirm(`Delete ${r.name}?`)) return; // eslint-disable-line no-alert
      const { error } = await sb.from('useful_contacts').delete().eq('id', r.id);
      if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
      dlg.close(); toast('Deleted'); done(); return;
    }
    const v = k => form[k].value.trim() || null;
    const row = { name: v('name'), contact: v('contact'), notes: v('notes'), status: null, phone: v('phone'), email: emailsIn(v('email')).join(' / ') || null, updated_at: new Date().toISOString() };
    if (v('email') && !row.email) { out.innerHTML = '<div class="msg bad">That email address doesn’t look right.</div>'; return; }
    const { error } = r ? await sb.from('useful_contacts').update(row).eq('id', r.id) : await sb.from('useful_contacts').insert(row);
    if (error) { out.innerHTML = `<div class="msg bad">${esc(/notes/.test(error.message) ? 'Run supabase/036_school_emails.sql in Supabase first.' : error.message)}</div>`; return; }
    dlg.close(); toast('Saved'); done();
  };
}

function pasteContacts(dlg, existing, done) {
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">Paste a list of contacts</h3>
    <p class="small muted">Copy the rows from a spreadsheet and paste them here, one contact per line. Columns: school · notes · phone · contact (the person to write to) · email. Empty columns are fine.
      Names already on the list are updated rather than added twice.</p>
    <textarea name="list" rows="10" style="font-family:monospace;font-size:.8rem"></textarea>
    <div class="msgs small"></div>
    <div style="display:flex;gap:.5rem"><button class="primary" value="save">Add to the list</button><button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  const out = form.querySelector('.msgs');
  form.list.oninput = () => {
    const rows = parseContacts(form.list.value);
    out.innerHTML = rows.length ? `${rows.length} contact${rows.length === 1 ? '' : 's'} found, ${rows.filter(r => r.email).length} with an email address.` : '';
  };
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'save') return;
    ev.preventDefault();
    const rows = parseContacts(form.list.value);
    if (!rows.length) { out.innerHTML = '<div class="msg bad">No contacts found: paste rows with the name in the first column.</div>'; return; }
    const byName = new Map(existing.map(r => [r.name.trim().toLowerCase(), r]));
    const add = [], upd = [];
    for (const r of rows) {
      const old = byName.get(r.name.toLowerCase());
      if (old) upd.push({ id: old.id, ...r, updated_at: new Date().toISOString() }); else add.push(r);
    }
    if (add.length) { const { error } = await sb.from('useful_contacts').insert(add); if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; } }
    for (const { id, ...r } of upd) { const { error } = await sb.from('useful_contacts').update(r).eq('id', id); if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; } }
    dlg.close(); toast(`${add.length} added${upd.length ? `, ${upd.length} updated` : ''}`); done();
  };
}

function writeEmail(dlg, to, done) {
  const from = defaultSender(CLUBS);
  const one = to.length === 1 ? to[0] : null;
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">Email ${one ? esc(one.row.name) : `${to.length} schools`}</h3>
    <div class="small"><b>To:</b> ${to.map(t => `${esc(t.row.name)} &lt;${esc(t.email)}&gt;`).join(', ')}</div>
    ${to.length > 1 ? '<p class="small muted" style="margin:0">Each school gets its own email (no one sees the other addresses), starting with its own “Dear …” line.</p>' : ''}
    <p class="small muted" style="margin:0">From: ${from ? esc(from) : 'the Google account you choose'} (through Gmail)</p>
    <label>Subject<input name="subject" required></label>
    <label>Message<textarea name="text" rows="12">${esc(`{greeting}\n\n\n\n${signatureText()}`)}</textarea></label>
    <p class="small muted" style="margin:-.4rem 0 0"><code>{greeting}</code> becomes “Dear &lt;contact&gt;,” for each school (“Hello,” when there is no contact); <code>{school}</code> becomes the school’s name.</p>
    <details class="small"><summary>Preview for ${esc(to[0].row.name)}</summary><pre class="apPrev" style="white-space:pre-wrap;font:inherit;margin:.4rem 0"></pre></details>
    <label>Attachments<input type="file" name="files" multiple></label>
    <div class="small muted fileList"></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="primary" value="send">Send${to.length > 1 ? ` ${to.length} emails` : ''}</button>
      <button value="draft" formnovalidate ${one ? '' : 'disabled'} title="${one ? 'Opens Gmail’s own window with this email filled in; Gmail keeps it as a draft until you send it. Attachments are added there.' : 'Drafts are for one recipient: send, or tick one school.'}">Open as draft in Gmail</button>
      <button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  const out = form.querySelector('.msgs');
  const prev = () => { form.querySelector('.apPrev').textContent = fillMessage(form.text.value, to[0].row); };
  form.text.oninput = prev; prev();
  const mb = n => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  form.files.onchange = () => {
    const fs = [...form.files.files], total = fs.reduce((a, f) => a + f.size, 0);
    form.querySelector('.fileList').innerHTML = fs.length ? `${fs.map(f => esc(f.name)).join(', ')} · ${mb(total)}${total > MAX_FILES_MB * 1048576 ? ` <b style="color:#be123c">(over ${MAX_FILES_MB} MB: too big to send)</b>` : ''}` : '';
  };
  form.onsubmit = async (ev) => {
    const act = ev.submitter?.value;
    if (act === 'cancel') return;
    ev.preventDefault();
    const subject = form.subject.value.trim(), files = [...form.files.files];
    if (act === 'draft') {
      window.open(gmailComposeUrl({ from, to: one.email, subject, body: fillMessage(form.text.value, one.row) }), '_blank', 'noopener');
      dlg.close(); toast(files.length ? 'Opened in Gmail: add the attachments there (Gmail drafts can’t be given files from here).' : 'Opened in Gmail: it is saved as a draft there until you press Send.', 7000);
      return;
    }
    if (!subject) { out.innerHTML = '<div class="msg bad">Add a subject.</div>'; return; }
    if (files.reduce((a, f) => a + f.size, 0) > MAX_FILES_MB * 1048576) { out.innerHTML = `<div class="msg bad">The attachments are over ${MAX_FILES_MB} MB. Choose smaller files.</div>`; return; }
    const btn = ev.submitter; btn.disabled = true;
    try {
      const { token, email } = await gmailToken(from || undefined);   // first, while the click still counts (Google pop-up)
      const attachments = await Promise.all(files.map(async f => ({ filename: f.name, mimeType: f.type || 'application/octet-stream', bytes: new Uint8Array(await f.arrayBuffer()) })));
      const failed = [], retry = [];
      for (const [i, t] of to.entries()) {
        btn.textContent = `Sending ${i + 1} of ${to.length}…`;
        const text = fillMessage(form.text.value, t.row);
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(text)}</div>`;
        try {
          await sendGmail({ token, from: from || email, fromName: brand(), to: t.email, subject, text, html, attachments });
        } catch (e) { failed.push(`${t.row.name} <${t.email}>: ${e.message}`); retry.push(t); }
      }
      if (failed.length) {
        const sent = to.length - retry.length;
        to.splice(0, to.length, ...retry);            // pressing Send again only retries these
        btn.disabled = false; btn.textContent = `Send again to ${retry.length}`;
        out.innerHTML = `<div class="msg bad">Sent ${sent}; not sent:<br>${failed.map(esc).join('<br>')}</div>`;
        return;
      }
      dlg.close(); toast(to.length > 1 ? `Sent to ${to.length} schools` : `Sent to ${to[0].email}`);
      done();
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Send';
      out.innerHTML = `<div class="msg bad">Couldn’t send: ${esc(e.message)}.${one ? ' You can use <b>Open as draft in Gmail</b> instead.' : ''}</div>`;
    }
  };
}

// a wider pop-up for these forms (back to normal when it closes)
function wide(dlg) { dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true }); }
