// Admin › Info › Useful emails: contacts (schools, nurseries …) kept in the database (table useful_contacts,
// migration 029), never in the code. Write an email to one: send it through Gmail, or open it as a Gmail draft.
import { esc, toast } from '../shared/ui.js';
import { sb } from '../shared/supabase.js';
import { emailsIn, parseContacts, gmailComposeUrl } from '../shared/contacts.js';
import { gmailToken, sendGmail } from './gmail.js';
import { brand, defaultSender } from '../shared/org.js';
import { CLUBS } from './invoice.js';

// ── Useful emails ──
let contactSearch = '';

export async function contactsCard(box, dlg) {
  const { data, error } = await sb.from('useful_contacts').select('*').order('name');
  if (error) {
    box.innerHTML = `<h2>Useful emails</h2><div class="msg warn">${/useful_contacts|schema cache/i.test(error.message)
      ? 'Not set up in the database yet: run <code>supabase/029_useful_contacts.sql</code> in Supabase.' : esc(error.message)}</div>`;
    return;
  }
  const rows = data || [];
  const again = () => contactsCard(box, dlg);
  box.innerHTML = `
    <h2>Useful emails</h2>
    <div class="toolbar">
      <label>Search<input type="search" id="cSearch" value="${esc(contactSearch)}" placeholder="School, name, email…"></label>
      <button id="cAdd">+ Add contact</button>
      <button id="cPaste">Paste a list</button>
    </div>
    ${rows.length ? `<div class="table-wrap"><table class="contacts">
      <tr><th>Name</th><th>Contact / notes</th><th>Phone</th><th>Email</th><th></th></tr>
      ${rows.map(r => {
        const ems = emailsIn(r.email);
        return `<tr data-id="${r.id}" data-q="${esc([r.name, r.contact, r.status, r.phone, r.email].join(' ').toLowerCase())}">
          <td><strong>${esc(r.name)}</strong>${r.status ? ` <span class="pill warn">${esc(r.status)}</span>` : ''}</td>
          <td class="small">${esc(r.contact || '')}</td>
          <td class="small">${r.phone ? `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : ''}</td>
          <td class="small">${ems.map(e => `<div>${esc(e)} <button class="small" data-mail="${esc(e)}" title="Write an email to ${esc(e)}">✉ Write email</button></div>`).join('') || '<span class="muted">—</span>'}</td>
          <td><button class="small" data-edit="${r.id}">Edit</button></td></tr>`;
      }).join('')}
    </table></div>` : '<p class="muted">No contacts yet. Use <b>+ Add contact</b>, or <b>Paste a list</b> copied from a spreadsheet.</p>'}`;
  const filter = () => {
    const q = contactSearch.trim().toLowerCase();
    box.querySelectorAll('tr[data-q]').forEach(tr => { tr.hidden = !!q && !tr.dataset.q.includes(q); });
  };
  const search = box.querySelector('#cSearch');
  search.oninput = () => { contactSearch = search.value; filter(); };
  filter();
  box.querySelector('#cAdd').onclick = () => editContact(dlg, null, again);
  box.querySelector('#cPaste').onclick = () => pasteContacts(dlg, rows, again);
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editContact(dlg, rows.find(r => r.id === b.dataset.edit), again));
  box.querySelectorAll('[data-mail]').forEach(b => b.onclick = () => {
    const r = rows.find(x => x.id === b.closest('tr').dataset.id);
    writeEmail(dlg, { to: b.dataset.mail, contact: r });
  });
}

function editContact(dlg, r, done) {
  const f = (k, label, attrs = '') => `<label>${label}<input name="${k}" value="${esc(r?.[k] ?? '')}" ${attrs}></label>`;
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">${r ? 'Edit contact' : 'Add contact'}</h3>
    ${f('name', 'Name (e.g. the school) *', 'required')}
    ${f('contact', 'Who to ask for / notes')}
    ${f('phone', 'Phone', 'type="tel"')}
    ${f('email', 'Email (several: separate with /)')}
    ${f('status', 'Short note (e.g. no answer, too far)')}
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
    const row = { name: v('name'), contact: v('contact'), phone: v('phone'), email: emailsIn(v('email')).join(' / ') || null, status: v('status'), updated_at: new Date().toISOString() };
    if (v('email') && !row.email) { out.innerHTML = '<div class="msg bad">That email address doesn’t look right.</div>'; return; }
    const { error } = r ? await sb.from('useful_contacts').update(row).eq('id', r.id) : await sb.from('useful_contacts').insert(row);
    if (error) { out.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast('Saved'); done();
  };
}

function pasteContacts(dlg, existing, done) {
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">Paste a list of contacts</h3>
    <p class="small muted">Copy the rows from a spreadsheet and paste them here, one contact per line. Columns: name · short note · phone · who to ask for · email. Empty columns are fine.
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

function writeEmail(dlg, { to, contact }) {
  const from = defaultSender(CLUBS);
  const greet = (contact?.contact || '').split(/[\s/&,;]+/)[0];
  const hello = greet && /^[A-Z][a-z]+$/.test(greet) ? `Dear ${greet},` : 'Hello,';
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h3 style="margin:0">Email ${esc(contact?.name || to)}</h3>
    <label>To<input name="to" value="${esc(to)}" required></label>
    <p class="small muted" style="margin:0">From: ${from ? esc(from) : 'the Google account you choose'} (through Gmail)</p>
    <label>Subject<input name="subject" required></label>
    <label>Message<textarea name="text" rows="9">${esc(`${hello}\n\n\n\nKind regards,\n${brand()}`)}</textarea></label>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="primary" value="send">Send</button>
      <button value="draft" formnovalidate title="Opens Gmail's own window with this email filled in; Gmail keeps it as a draft until you send it">Open as draft in Gmail</button>
      <button value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  wide(dlg); dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async (ev) => {
    const act = ev.submitter?.value;
    if (act === 'cancel') return;
    ev.preventDefault();
    const msg = { to: form.to.value.trim(), subject: form.subject.value.trim(), text: form.text.value };
    const out = form.querySelector('.msgs');
    if (!emailsIn(msg.to).length) { out.innerHTML = '<div class="msg bad">Check the To address.</div>'; return; }
    if (act === 'draft') {
      window.open(gmailComposeUrl({ from, to: msg.to, subject: msg.subject, body: msg.text }), '_blank', 'noopener');
      dlg.close(); toast('Opened in Gmail: it is saved as a draft there until you press Send.', 6000);
      return;
    }
    if (!msg.subject) { out.innerHTML = '<div class="msg bad">Add a subject.</div>'; return; }
    ev.submitter.disabled = true;
    try {
      const { token, email } = await gmailToken(from || undefined);   // first, while the click still counts (Google pop-up)
      const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(msg.text)}</div>`;
      await sendGmail({ token, from: from || email, fromName: brand(), to: msg.to, subject: msg.subject, text: msg.text, html });
      dlg.close(); toast(`Sent to ${msg.to}`);
    } catch (e) {
      ev.submitter.disabled = false;
      out.innerHTML = `<div class="msg bad">Couldn’t send: ${esc(e.message)}. You can use <b>Open as draft in Gmail</b> instead.</div>`;
    }
  };
}

// a wider pop-up for these forms (back to normal when it closes)
function wide(dlg) { dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true }); }
