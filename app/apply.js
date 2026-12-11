// Staff app for Pending staff (applicants): the only thing they see is the Application for Employment.
// They can save as they go, then sign and send it. Everything goes through applicant_* database functions.
import { sb, signOut } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { signaturePad } from '../shared/signature.js';
import { appFormHTML, readAppForm, appMissing, appViewHTML } from '../shared/recruitment.js';
import { org } from '../shared/org.js';

export async function renderApplication(view, a) {
  // the franchisee's recruitment wording (Setup › Recruitment): applicants can't read the business record themselves
  org.details = { ...(org.details || {}), recruitment: a.recruitment || {} };
  document.getElementById('signout')?.classList.remove('hidden');
  if (a.submitted_at) {
    view.innerHTML = `
      <div class="card stack"><h1>Thank you, ${esc(a.name.split(' ')[0])}</h1>
        <p>Your application was sent on ${esc(new Date(a.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}.
          ${esc(a.brand)} will be in touch about the next steps, and will contact your referees.</p>
        <p class="muted small">Once you're taken on, this app is where you'll record your shifts.</p>
        <button id="so">Sign out</button></div>
      <details class="card"><summary>See what you sent</summary>${appViewHTML(a.data, { brand: a.brand, submittedAt: a.submitted_at })}</details>`;
    view.querySelector('#so').onclick = signOut;
    return;
  }
  const d = { email: a.email, full_name: a.data?.full_name || a.name, mobile: a.data?.mobile || a.phone || '', ...a.data };
  view.innerHTML = `
    <div class="card"><h1>Application for Employment</h1>
      <p>Hello ${esc(a.name.split(' ')[0])}, please fill in your application for ${esc(a.brand)}. Fields marked * are needed.
        Your answers are saved when you tap <b>Save for later</b>, so you can come back to it.</p>
      <p class="small muted">Help with filling in application forms: <a href="https://nationalcareers.service.gov.uk/careers-advice/application-forms" target="_blank" rel="noopener">National Careers Service</a>.</p></div>
    ${appFormHTML(d, { brand: a.brand })}
    <div class="card stack" style="position:sticky;bottom:0;z-index:2">
      <div id="appMsg"></div>
      <div class="row"><button id="appSave">💾 Save for later</button><button id="appSend" class="primary">✉️ Sign and send application</button></div>
    </div>`;
  const form = view.querySelector('#appForm');
  const pad = signaturePad(view.querySelector('#appSig'));
  view.querySelector('#appSigClear').onclick = () => pad.clear();
  view.querySelectorAll('[data-addrow]').forEach(b => b.onclick = () => {
    const t = view.querySelector(`[data-rows="${b.dataset.addrow}"]`);
    const last = t.querySelector('tr:last-child'), i = t.querySelectorAll('tr').length - 1;
    const row = last.cloneNode(true);
    row.querySelectorAll('input').forEach(inp => { inp.value = ''; inp.name = inp.name.replace(/\.\d+\./, `.${i}.`); });
    t.appendChild(row);
  });
  const msg = view.querySelector('#appMsg');
  const save = async (submit) => {
    const data = readAppForm(form);
    if (submit) {
      const missing = appMissing(data, !pad.isEmpty());
      if (missing.length) { msg.innerHTML = `<div class="msg warn">Please add ${esc(missing.join(', '))}.</div>`; return; }
      if (!window.confirm('Send your application now? You won’t be able to change it afterwards.')) return; // eslint-disable-line no-alert
    }
    const { error } = await sb.rpc('applicant_save', { p_data: data, p_signature: submit ? pad.toDataURL() : null, p_submit: submit });
    if (error) { msg.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    msg.innerHTML = '';
    if (submit) {
      toast('Application sent ✓', 5000);
      const { data: fresh } = await sb.rpc('applicant_me');
      return renderApplication(view, fresh);
    }
    toast('Saved ✓');
  };
  view.querySelector('#appSave').onclick = () => save(false);
  view.querySelector('#appSend').onclick = () => save(true);
}
