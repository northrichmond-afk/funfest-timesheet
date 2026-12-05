// Referee page: opened from the link in a reference request email (…/referee/?t=<token>). No login:
// the database functions reference_get / reference_submit accept only the request's own token.
import { sb } from '../shared/supabase.js';
import { esc } from '../shared/ui.js';
import { signaturePad } from '../shared/signature.js';
import { refFormHTML, readRefForm, refMissing } from '../shared/recruitment.js';

const view = document.getElementById('view');
const token = new URLSearchParams(location.search).get('t') || '';
history.replaceState(null, '', location.pathname + location.search);   // keep the link as it is, nothing added

const done = (brand, name) => {
  view.innerHTML = `<div class="card stack"><h1>Thank you</h1>
    <p>Your reference${name ? ` for <b>${esc(name)}</b>` : ''} has been sent to ${esc(brand || 'Fun Fest')}. You can close this page.</p></div>`;
};

async function start() {
  const { data: info, error } = await sb.rpc('reference_get', { p_token: token });
  if (error || !info) {
    view.innerHTML = `<div class="card msg warn">This reference link isn't valid. Please use the link in the email you were sent, or contact the person who asked for the reference.</div>`;
    return;
  }
  if (info.submitted) return done(info.brand, info.applicant);
  view.innerHTML = `
    <div class="card"><h1>${esc(info.brand)} – Reference Request</h1>
      <p>Dear ${esc(info.referee || 'referee')},</p>
      <p><b>${esc(info.applicant)}</b> has applied to work with us${info.post ? ` as <b>${esc(info.post)}</b>` : ''} and has given your name as a referee.
        As the role involves working with children, we'd be grateful if you could answer the questions below. It takes about 10 minutes.
        Questions marked * need an answer. Your reference is confidential and only seen by the club's managers.</p></div>
    ${refFormHTML(info)}
    <div class="card stack"><div id="refMsg"></div><button id="refSend" class="primary">✉️ Sign and send reference</button></div>`;
  const pad = signaturePad(view.querySelector('#refSig'));
  view.querySelector('#refSigClear').onclick = () => pad.clear();
  const msg = view.querySelector('#refMsg');
  view.querySelector('#refSend').onclick = async (ev) => {
    const a = readRefForm(view.querySelector('#refForm'));
    const missing = refMissing(a, !pad.isEmpty());
    if (missing.length) { msg.innerHTML = `<div class="msg warn">Please add ${esc(missing.join(', '))}.</div>`; return; }
    ev.currentTarget.disabled = true;
    const { error: e2 } = await sb.rpc('reference_submit', { p_token: token, p_answers: a, p_signature: pad.toDataURL() });
    if (e2) { ev.currentTarget.disabled = false; msg.innerHTML = `<div class="msg bad">${esc(e2.message)}</div>`; return; }
    done(info.brand, info.applicant);
  };
}
start();
