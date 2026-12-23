// Admin: a person's application form and reference requests (Staff list › 📋, and Details & files).
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { brand, defaultSender } from '../shared/org.js';
import { renderTemplate } from '../shared/templates.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { CLUBS } from './invoice.js';
import { appViewHTML, refViewHTML, refTicks, refConcerns, FORM_PRINT_CSS, recText } from '../shared/recruitment.js';

export const refereeLink = token => new URL(`../referee/?t=${encodeURIComponent(token)}`, location.href).href;
const day = ts => (ts ? new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Per person: { app: {submitted_at, updated_at} | undefined, refs: [...] } for the Staff list ticks. */
export async function loadRecruitment() {
  const [{ data: apps }, { data: refs }] = await Promise.all([
    sb.from('job_applications').select('staff_id,submitted_at,updated_at'),
    sb.from('reference_requests').select('id,staff_id,sent_at,opened_at,submitted_at'),
  ]);
  const by = new Map();
  const get = id => { if (!by.has(id)) by.set(id, { refs: [] }); return by.get(id); };
  for (const a of apps || []) get(a.staff_id).app = a;
  for (const r of refs || []) get(r.staff_id).refs.push(r);
  return by;
}

/** Step-by-step status for a Pending person: application form sent / started / received, references sent / opened / received. */
export function pendingStatus(s, rec) {
  const d = ts => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const app = rec?.app;
  const step = (ok, text, cls = ok ? 'ok' : '') => `<div class="small"><span class="pill ${cls}">${ok ? '✓' : '○'}</span> ${text}</div>`;
  const lines = [
    step(!!s.application_sent_at, s.application_sent_at ? `Application form sent ${d(s.application_sent_at)}${s.application_sent_via && s.application_sent_via !== 'email' ? ` (${esc(s.application_sent_via)})` : ''}` : 'Application form not sent'),
    app?.submitted_at ? step(true, `Application received ${d(app.submitted_at)}`)
      : app ? step(false, `Application started, last saved ${d(app.updated_at)}`, 'warn') : step(false, 'Application not received yet'),
  ];
  const refs = rec?.refs || [];
  const t = refTicks(refs);
  const sent = refs.filter(r => r.sent_at && !r.submitted_at), opened = sent.filter(r => r.opened_at), waiting = refs.filter(r => !r.sent_at && !r.submitted_at);
  const parts = [t.done && `${t.done} received`, sent.length && `${sent.length} sent${opened.length ? ` (${opened.length} opened)` : ''}`, waiting.length && `${waiting.length} not sent yet`].filter(Boolean);
  lines.push(step(t.complete, `References ${t.label}${parts.length ? ': ' + parts.join(', ') : refs.length ? '' : ': no referees yet'}`, t.complete ? 'ok' : t.done || sent.length ? 'warn' : ''));
  return lines.join('');
}

/** Ticks for one person: "Application ✓  References ✓✓○ 2/3". */
export function recruitTicks(rec) {
  if (!rec) return '<span class="muted small">—</span>';
  const app = rec.app?.submitted_at ? '<span class="pill ok" title="Application form received">Application ✓</span>'
    : rec.app ? '<span class="pill warn" title="Started, not sent yet">Application …</span>' : '<span class="pill" title="No application form yet">Application ○</span>';
  const t = refTicks(rec.refs);
  return `${app} <span class="pill ${t.complete ? 'ok' : t.done ? 'warn' : ''}" title="References received / needed${t.sent ? `, ${t.sent} waiting` : ''}">Refs ${t.label}</span>`;
}

export function printForm(title, html) {
  const w = window.open('', '_blank');
  if (!w) return toast('Allow pop-ups for this site to print or save as PDF.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${FORM_PRINT_CSS}</style></head><body>${html}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

// "Fun Fest" → "Fun Fest Holiday Club" in the reference request (left alone if the name already says it)
const clubName = () => (/holiday club/i.test(brand()) ? brand() : `${brand()} Holiday Club`);

export function requestText(s, r, post) {
  return renderTemplate('reference', { referee_name: r.referee?.name || 'Sir or Madam', applicant: s.name, club_name: clubName(),
    as_post: post ? ` as ${post}` : '', link: refereeLink(r.token) });
}

/** The panel. back() returns to wherever it was opened from. */
export async function recruitDialog(dlg, s, { back, onChange } = {}) {
  const [{ data: app }, { data: refs, error }] = await Promise.all([
    sb.from('job_applications').select('*').eq('staff_id', s.id).maybeSingle(),
    sb.from('reference_requests').select('*').eq('staff_id', s.id).order('created_at'),
  ]);
  if (error) { toast(/reference_requests|schema cache/i.test(error.message) ? 'Run supabase/026_recruitment.sql in Supabase first.' : error.message); return; }
  const t = refTicks(refs || []);
  const post = app?.data?.job_title || '';
  const emailed = r => !!r.answers?.by_email;   // a reference the referee sent by email (a file), not through the form
  const status = r => r.submitted_at ? `<span class="pill ok">Received${emailed(r) ? ' by email' : ''} ${day(r.submitted_at)}</span>${refConcerns(r.answers).length ? ` <span class="pill bad" title="YES to a safeguarding question, or NO to re-employ">Check Q${refConcerns(r.answers).join(', Q')}</span>` : ''}`
    : r.opened_at ? `<span class="pill warn">Opened ${day(r.opened_at)}</span>` : r.sent_at ? `<span class="pill warn">Sent ${day(r.sent_at)}</span>` : '<span class="pill">Not sent</span>';
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>${esc(s.name)}: application and references</h2>
      <div class="card stack"><h3 style="margin:0">Application form</h3>
        ${app?.submitted_at ? `<p><span class="pill ok">Received ${day(app.submitted_at)}</span>${post ? ` for <b>${esc(post)}</b>` : ''}${app.data?.convictions === 'Yes' ? ' <span class="pill bad">Declared a caution/conviction</span>' : ''}</p>`
          : app ? `<p><span class="pill warn">Started, not sent</span> <span class="small muted">last saved ${day(app.updated_at)}</span></p>`
            : `<p class="muted">Not started. ${s.status === 'pending' ? 'They fill it in by signing in to the staff app with ' + esc(s.email) + ' (use 📄 Send application form on the Staff list).' : ''}</p>`}
        ${app ? '<div class="row"><button type="button" id="rcApp">👁 View</button><button type="button" id="rcAppPrint">🖨 Print / save as PDF</button></div>' : ''}
      </div>
      <div class="card stack"><h3 style="margin:0">References <span class="pill ${t.complete ? 'ok' : 'warn'}">${t.label}</span></h3>
        <p class="small muted">${recText().refsNeeded} reference${recText().refsNeeded === 1 ? ' is' : 's are'} needed. Each referee gets their own private link and can send their reference once.</p>
        ${refs?.length ? `<div class="table-wrap"><table>
          <tr><th>Referee</th><th>Status</th><th></th></tr>
          ${refs.map(r => `<tr><td><b>${esc(r.referee?.name || '')}</b><div class="small">${esc([r.referee?.job, r.referee?.organisation].filter(Boolean).join(', '))}</div>
              <div class="small muted">${esc(r.referee?.email || 'no email')}${r.referee?.phone ? ' · ' + esc(r.referee.phone) : ''}${r.referee?.relationship ? ' · ' + esc(r.referee.relationship) : ''}</div></td>
            <td>${status(r)}</td>
            <td><div class="actions">${r.submitted_at ? (emailed(r) ? `${r.answers.storage_path ? `<button type="button" data-rfile="${r.id}" title="${esc(r.answers.file_name || '')}">📄 Open file</button>` : ''}${r.answers.email_text ? `<button type="button" data-remailv="${r.id}">👁 View email</button>` : ''}`
                : `<button type="button" data-rview="${r.id}">👁 View</button><button type="button" data-rprint="${r.id}">🖨 PDF</button>`)
              : `<button type="button" class="primary" data-rsend="${r.id}">📧 ${r.sent_at ? 'Send again' : 'Send request'}</button><button type="button" data-rcopy="${r.id}">Copy link</button><button type="button" data-remail="${r.id}" title="The referee sent their reference by email: attach the file here">📎 Add emailed reference</button><button type="button" data-rdel="${r.id}">Remove</button>`}</div></td></tr>`).join('')}
        </table></div>` : '<p class="muted small">No referees yet: they come from the application form when it is sent, or add one below.</p>'}
        <details><summary>+ Add a referee</summary>
          <div class="grid2" id="rcNew" style="margin-top:.5rem">
            <label>Name<input name="name"></label><label>Email<input name="email" type="email"></label>
            <label>Job title<input name="job"></label><label>Organisation<input name="organisation"></label>
            <label>Telephone<input name="phone"></label><label>Relationship to applicant<input name="relationship"></label>
          </div><button type="button" id="rcAdd" style="margin-top:.5rem">Add referee</button>
        </details>
      </div>
      <div id="rcView"></div>
      <div class="row">${back ? '<button type="button" id="rcBack">‹ Back</button>' : ''}<button value="close">Close</button></div>
    </form>`;
  // a wide pop-up for the application and references (back to normal width when it closes or goes back)
  if (!dlg.classList.contains('xwide')) { dlg.classList.add('xwide'); dlg.addEventListener('close', () => dlg.classList.remove('xwide'), { once: true }); }
  if (!dlg.open) dlg.showModal();
  const again = () => { onChange?.(); return recruitDialog(dlg, s, { back, onChange }); };
  const one = id => refs.find(r => r.id === id);
  const appHTML = () => appViewHTML(app.data, { brand: brand(), signature: app.signature, submittedAt: app.submitted_at });
  const refHTML = r => refViewHTML(r.answers, { brand: brand(), referee: r.referee, signature: r.signature, submittedAt: r.submitted_at });
  const box = dlg.querySelector('#rcView');
  dlg.querySelector('#rcBack')?.addEventListener('click', () => { dlg.classList.remove('xwide'); back(); });
  dlg.querySelector('#rcApp')?.addEventListener('click', () => { box.innerHTML = `<div class="card">${appHTML()}</div>`; box.scrollIntoView({ behavior: 'smooth' }); });
  dlg.querySelector('#rcAppPrint')?.addEventListener('click', () => printForm(`Application – ${s.name}`, appHTML()));
  dlg.querySelectorAll('[data-rview]').forEach(b => b.onclick = () => { box.innerHTML = `<div class="card">${refHTML(one(b.dataset.rview))}</div>`; box.scrollIntoView({ behavior: 'smooth' }); });
  dlg.querySelectorAll('[data-rprint]').forEach(b => b.onclick = () => { const r = one(b.dataset.rprint); printForm(`Reference – ${s.name} – ${r.referee?.name || ''}`, refHTML(r)); });
  dlg.querySelectorAll('[data-rcopy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(refereeLink(one(b.dataset.rcopy).token)).then(() => toast('Link copied: send it to the referee')));
  dlg.querySelectorAll('[data-rdel]').forEach(b => b.onclick = async () => {
    if (!window.confirm('Remove this referee? Their link stops working.')) return; // eslint-disable-line no-alert
    const { error: e } = await sb.from('reference_requests').delete().eq('id', b.dataset.rdel);
    if (e) toast(e.message); else again();
  });
  // 📧 Send request: show the email first (it can be edited), then send it from Gmail
  dlg.querySelectorAll('[data-rsend]').forEach(b => b.onclick = () => {
    const r = one(b.dataset.rsend), to = r.referee?.email || '';
    const from = defaultSender(CLUBS);
    box.innerHTML = `<div class="card stack" id="rcPreview">
      <h3 style="margin:0">Preview: reference request to ${esc(r.referee?.name || 'the referee')}</h3>
      <p class="small" style="margin:0">To: <b>${esc(to || 'no email address')}</b> · From: ${esc(from || 'the Google account you choose')}</p>
      <label>Subject<input name="rcSubject" value="${esc(requestText(s, r, post).subject)}"></label>
      <label>Message<textarea name="rcText" rows="16">${esc(requestText(s, r, post).text)}</textarea></label>
      <p class="small muted" style="margin:0">The link in the message is the referee's private form; in the email it shows as “Complete the reference”. You can change the wording before sending.</p>
      <div class="row"><button type="button" class="primary" id="rcSendNow">📧 Send</button><button type="button" id="rcSendCancel">Cancel</button></div>
    </div>`;
    box.scrollIntoView({ behavior: 'smooth' });
    box.querySelector('#rcSendCancel').onclick = () => { box.innerHTML = ''; };
    box.querySelector('#rcSendNow').onclick = async (ev) => {
      const btn = ev.currentTarget;
      const subject = box.querySelector('[name=rcSubject]').value.trim() || `Reference request: ${s.name}`;
      const text = box.querySelector('[name=rcText]').value;
      if (!isEmail(to)) { window.open(`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`); toast('No email for this referee: the message opened in your email app.'); return; }
      btn.disabled = true;
      let sentFrom;
      try {
        const { token, email } = await gmailToken(from || undefined);   // first, while the click still counts (Google pop-up)
        const link = refereeLink(r.token);
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(text).split(esc(link)).join(`<a href="${esc(link)}">Complete the reference</a>`)}</div>`;
        sentFrom = from || email;
        await sendGmail({ token, from: sentFrom, fromName: brand(), to, subject, text, html });
      } catch (e) {
        btn.disabled = false;
        if (!window.confirm(`Couldn't send from Gmail (${e.message}). Open it in your email app instead?`)) return; // eslint-disable-line no-alert
        window.open(`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`);
        toast('Opened in your email app: press Send there. It shows as Opened here once the referee opens the link.', 8000);   // not marked sent: we can't tell if it was
        return;
      }
      await sb.from('reference_requests').update({ sent_at: new Date().toISOString() }).eq('id', r.id);
      toast(`Reference request emailed to ${to} from ${sentFrom} ✓ (ask them to check their junk folder if it doesn't arrive)`, 8000);
      again();
    };
  });
  // a reference that came back by email (e.g. the referee's own form): open the saved file
  dlg.querySelectorAll('[data-remailv]').forEach(b => b.onclick = () => { const r = one(b.dataset.remailv);
    box.innerHTML = `<div class="card"><p class="small muted">Emailed by ${esc(r.answers.from || '')} · ${esc(r.answers.subject || '')}</p><div style="white-space:pre-wrap">${esc(r.answers.email_text)}</div></div>`; box.scrollIntoView({ behavior: 'smooth' }); });
  dlg.querySelectorAll('[data-rfile]').forEach(b => b.onclick = async () => {
    const r = one(b.dataset.rfile);
    const { data, error: e } = await sb.storage.from('staff-docs').createSignedUrl(r.answers.storage_path, 300);
    if (e) return toast(e.message);
    window.open(data.signedUrl, '_blank', 'noopener');
  });
  // 📎 attach a reference the referee emailed: saved in the person's files and counted as received
  dlg.querySelectorAll('[data-remail]').forEach(b => b.onclick = async () => {
    const r = one(b.dataset.remail);
    // not a <form>: this sits inside the pop-up's own form, and a form inside a form is dropped by the browser
    const used = new Set(refs.map(x => x.answers?.storage_path).filter(Boolean));
    const { data: docs } = await sb.from('staff_documents').select('id, file_name, storage_path, uploaded_at').eq('staff_id', s.id).eq('kind', 'Reference');
    const spare = (docs || []).filter(d => !used.has(d.storage_path));
    box.innerHTML = `<div class="card stack" id="rcEmailed">
      <h3 style="margin:0">Reference from ${esc(r.referee?.name || 'the referee')}, received by email</h3>
      ${spare.length ? `<label>Already in their files<select name="existing"><option value="">— upload a new file below —</option>
        ${spare.map(d => `<option value="${esc(d.id)}">${esc(d.file_name || d.storage_path)}</option>`).join('')}</select></label>` : ''}
      <label>The reference (PDF, Word or a photo)<input type="file" name="file" accept=".pdf,.doc,.docx,image/*"></label>
      <label>Date received<input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label>Note<input name="note" placeholder="e.g. the employer's standard reference"></label>
      <div class="row"><button type="button" class="primary" id="rcEmailedSave">📎 Save reference</button><button type="button" id="rcEmailedCancel">Cancel</button></div>
    </div>`;
    box.scrollIntoView({ behavior: 'smooth' });
    const field = n => box.querySelector(`[name=${n}]`);
    box.querySelector('#rcEmailedCancel').onclick = () => { box.innerHTML = ''; };
    box.querySelector('#rcEmailedSave').onclick = async (ev) => {
      const f = field('file').files[0], existing = spare.find(d => d.id === field('existing')?.value);
      if (!f && !existing) return toast('Choose the reference file.');
      ev.currentTarget.disabled = true;
      const opts = { date: field('date').value, note: field('note').value.trim() };
      const res = f ? await saveEmailedReference(s, r, f, opts) : await markEmailedReference(r, existing.storage_path, existing.file_name, opts);
      if (res.error) { ev.currentTarget.disabled = false; return toast(res.error); }
      toast('Reference saved ✓ (also under Details & files)'); again();
    };
  });
  dlg.querySelector('#rcAdd').onclick = async () => {
    const f = Object.fromEntries([...dlg.querySelectorAll('#rcNew input')].map(i => [i.name, i.value.trim()]));
    if (!f.name) return toast('Add the referee’s name.');
    if (f.email && !isEmail(f.email)) return toast('Check the email address.');
    const { error: e } = await sb.from('reference_requests').insert({ staff_id: s.id, referee: f });
    if (e) toast(e.message); else again();
  };
}

/** Save a reference the referee emailed (a file) for request r of staff member s: kept in their files
 *  (kind "Reference") and the request marked received. Returns { error } or {}. */
export async function saveEmailedReference(s, r, file, { date, note } = {}) {
  const name = file.name || 'reference.pdf';
  const path = `${s.id}/${Date.now()}-${name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
  const { error } = await sb.storage.from('staff-docs').upload(path, file, { contentType: file.type || undefined });
  if (error) return { error: error.message };
  const { error: e2 } = await sb.from('staff_documents').insert({ staff_id: s.id, kind: 'Reference', file_name: name, storage_path: path, size_bytes: file.size, mime_type: file.type || null });
  if (e2) { await sb.storage.from('staff-docs').remove([path]); return { error: e2.message }; }
  return markEmailedReference(r, path, name, { date, note });
}

/** Mark request r received by email, pointing at a file already in the person's files. Returns { error } or {}. */
export async function markEmailedReference(r, path, name, { date, note } = {}) {
  const when = date ? new Date(`${date}T12:00:00`).toISOString() : new Date().toISOString();
  const { data, error } = await sb.from('reference_requests').update({ submitted_at: when,
    answers: { by_email: true, storage_path: path, file_name: name, note: note || null } }).eq('id', r.id).select('id');
  if (error) return { error: error.message };
  return data?.length ? {} : { error: 'The reference wasn’t marked received (no permission?)' };
}
