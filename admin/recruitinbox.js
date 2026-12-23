// Recruitment emails loaded automatically (migration 078, shared/recruitscript.js):
//  • moveRecruitFiles: files the club's script found (references, application answers, CVs) wait in recruit_files;
//    an admin page moves them into the person's files (staff-docs + staff_documents) and points the reference
//    request at its file.
//  • recruitAutoCard: Setup › Recruitment › Automatic recruitment emails (make the script, last run, what it found).
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../shared/config.js';
import { recruitScript } from '../shared/recruitscript.js';

const b64Blob = (b64, type) => { const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: type || 'application/octet-stream' }); };
let moving = null;

/** Move waiting files into the people's files. Returns how many were moved. Safe to call often. */
export function moveRecruitFiles() {
  moving = moving || (async () => {
    let moved = 0;
    const { data: list, error } = await sb.from('recruit_files').select('id,staff_id,request_id,kind,file_name,mime_type').order('created_at').limit(50);
    if (error || !list?.length) return 0;
    for (const f of list) {
      const { data: row } = await sb.from('recruit_files').select('data_b64').eq('id', f.id).maybeSingle();
      if (!row) continue;
      const blob = b64Blob(row.data_b64, f.mime_type);
      const path = `${f.staff_id}/${Date.now()}-${f.file_name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
      const { error: e1 } = await sb.storage.from('staff-docs').upload(path, blob, { contentType: f.mime_type || undefined });
      if (e1) continue;
      const { error: e2 } = await sb.from('staff_documents').insert({ staff_id: f.staff_id, kind: f.kind, file_name: f.file_name, storage_path: path, size_bytes: blob.size, mime_type: f.mime_type || null });
      if (e2) { await sb.storage.from('staff-docs').remove([path]); continue; }
      if (f.request_id) {   // the reference request opens this file (an attached file wins over the email text)
        const { data: r } = await sb.from('reference_requests').select('answers').eq('id', f.request_id).maybeSingle();
        const a = r?.answers || {};
        if (!a.storage_path || (/\.txt$/i.test(a.file_name || '') && !/\.txt$/i.test(f.file_name)))
          await sb.from('reference_requests').update({ answers: { ...a, storage_path: path, file_name: f.file_name } }).eq('id', f.request_id);
      }
      await sb.from('recruit_files').delete().eq('id', f.id);
      moved++;
    }
    return moved;
  })().finally(() => { moving = null; });
  return moving;
}

const OUT = { 'reference received': ['ok', 'Reference received'], 'new applicant': ['ok', 'New applicant (Pending)'], 'added to existing': ['info', 'Added to their files'], 'not matched': ['warn', 'Not matched'] };
const SRC = { email: 'Reference email', 'google form': 'Google Form', website: 'Website form', cv: 'CV email' };

/** Setup › Recruitment › Automatic recruitment emails */
export async function recruitAutoCard(box) {
  const [{ data: key }, { data: items }] = await Promise.all([
    sb.from('recruit_keys').select('created_at,last_run,last_result').maybeSingle(),
    sb.from('recruit_inbox').select('kind,source,outcome,from_email,subject,received_at,staff:staff_id(name)').order('created_at', { ascending: false }).limit(15),
  ]);
  const when = t => t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  box.innerHTML = `<div class="card stack">
    <h3 style="margin:0">Automatic recruitment emails</h3>
    <p class="small muted" style="margin:0">A script in the club’s Google account checks the inbox every 15 minutes: referees’ replies to <i>Reference request: …</i>
      (typed in or with a file attached) are marked received with the email and file; new answers to your Google Form <i>Application for Employment…</i>,
      <i>Fun Fest Recruitment</i> emails from the website and emails with a CV attached become new people on <b>Employees › Pending</b>, with the answers / CV in their files.</p>
    <p class="small" style="margin:0">${key ? `✓ Set up ${esc(when(key.created_at))}${key.last_run ? ` · last run ${esc(when(key.last_run))}: ${esc(key.last_result || 'done')}` : ' · not run yet'}` : 'Not set up yet.'}</p>
    <div><button type="button" id="raMake">${key ? 'Make a new script' : 'Make the script'}</button></div>
    <div id="raBox"></div>
    ${items?.length ? `<details><summary class="small">What it found lately (${items.length})</summary><div class="table-wrap"><table class="small">
      <tr><th>When</th><th>What</th><th>Person</th><th>From</th><th></th></tr>
      ${items.map(i => { const [c, t] = OUT[i.outcome] || ['', i.outcome]; return `<tr><td>${esc(when(i.received_at))}</td><td>${esc(SRC[i.source] || i.source || '')}</td>
        <td>${esc(i.staff?.name || '')}</td><td>${esc(i.from_email || '')}<div class="muted">${esc(i.subject || '')}</div></td><td><span class="pill ${c}">${esc(t)}</span></td></tr>`; }).join('')}
    </table></div><p class="small muted">A reference marked <i>Not matched</i> couldn’t be tied to an open request: add it with 📎 Add emailed reference.</p></details>` : ''}
  </div>`;
  box.querySelector('#raMake').onclick = async () => {
    if (key && !window.confirm('Make a new script? The script already in the Google account stops working until you replace it with the new one.')) return; // eslint-disable-line no-alert
    const { data: k, error } = await sb.rpc('recruit_new_key');
    if (error) return toast(/recruit_new_key|schema cache/i.test(error.message) ? 'Run supabase/078_recruit_inbox.sql in Supabase first.' : error.message);
    const code = recruitScript({ url: SUPABASE_URL, anon: SUPABASE_ANON_KEY, key: k });
    const b = box.querySelector('#raBox');
    b.innerHTML = `<div class="card stack">
      <ol class="small" style="margin:0;padding-left:1.2rem">
        <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a>, signed in as the club’s Google account (the one that sends the reference requests and gets the applications).</li>
        <li>Delete what’s there, press <b>Copy the script</b> below and paste it in. Save (name it “Fun Fest recruitment emails”).</li>
        <li>Choose <b>setup</b> at the top and press <b>Run</b>. Allow it to use Gmail, Drive and Forms when Google asks.</li>
      </ol>
      <p class="small warn" style="margin:0">The script holds your key: keep it only in that Google account. This is the only time it is shown.</p>
      <textarea readonly rows="8" style="font-family:monospace;font-size:.75rem">${esc(code)}</textarea>
      <div class="row"><button type="button" class="primary" id="raCopy">Copy the script</button></div></div>`;
    b.querySelector('#raCopy').onclick = async () => { await navigator.clipboard.writeText(code); toast('Copied'); };
  };
}
