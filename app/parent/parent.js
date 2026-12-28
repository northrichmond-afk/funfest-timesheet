// The parent's page for one accident / incident form, opened from the private link in the club's email (…/app/parent/#<token>).
// No login: accident_parent_get / accident_parent_sign (migration 102) accept only that form's own token, until it's signed or
// 14 days old. Read only, except the parent's comments, name and signature. The token is after the #, so it's never sent to
// the web server or kept in its logs.
import { sb } from '../../shared/supabase.js';
import { esc } from '../../shared/ui.js';
import { signaturePad } from '../../shared/signature.js';
import { accidentViewHTML } from '../../shared/accidents.js';

const view = document.getElementById('view');
const token = location.hash.slice(1);
const note = (title, text, cls = '') => { view.innerHTML = `<div class="card stack ${cls}"><h1>${title}</h1><p>${text}</p></div>`; window.scrollTo(0, 0); };

async function start() {
  const { data: d, error } = await sb.rpc('accident_parent_get', { p_token: token });
  if (error) return note('Sorry, this didn’t load', 'Please check your connection and open the link again.', 'msg warn');
  if (!d) return note('This link isn’t valid', 'A newer link may have been sent: please use the last email from the club, or reply to it and ask for a new one.', 'msg warn');
  const club = esc(d.club || 'the club');
  if (d.state === 'signed') return note('Already signed', `This form has been signed. Thank you. If you’d like a copy, please ask ${club}.`);
  if (d.state === 'expired') return note('This link has expired', `Please ask ${club} to send you a new one.`, 'msg warn');
  view.innerHTML = `<form class="card stack" id="pf">
    <h1>Accident / incident form</h1>
    <p>From <b>${club}</b>. Please read it, add any comments, then sign at the bottom. If something isn’t right, say so in your comments or contact the club before you sign.</p>
    ${accidentViewHTML(d.form)}
    <label>Your comments (optional)<textarea name="comments" rows="3" maxlength="4000"></textarea></label>
    <label>Your name (parent / carer)<input name="name" autocomplete="name" maxlength="200"></label>
    <label class="check"><input type="checkbox" name="ok"> <span>I have been told about this accident / incident and have read this report.</span></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Sign here</div>
      <canvas id="sig" style="width:100%;height:180px;border:1.5px dashed var(--line);border-radius:10px;background:#fff"></canvas>
      <button type="button" id="clear" class="small">Clear</button></div>
    <div class="msgs"></div><button class="primary">✍️ Sign</button></form>`;
  const form = view.querySelector('#pf'), pad = signaturePad(view.querySelector('#sig')), el = form.elements;
  view.querySelector('#clear').onclick = () => pad.clear();
  const bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!el.name.value.trim()) return bad('Please type your name.');
    if (!el.ok.checked) return bad('Please tick to say you have read the form.');
    if (pad.isEmpty()) return bad('Please sign in the box.');
    const btn = form.querySelector('button.primary'); btn.disabled = true;
    const { error: e } = await sb.rpc('accident_parent_sign', { p_token: token, p_name: el.name.value.trim(), p_signature: pad.toDataURL(), p_comments: el.comments.value.trim() || null, p_v: d.v });
    if (e) { btn.disabled = false; return bad(e.message); }
    note('Thank you', `The form is signed and has gone to ${club}. You can close this page.`);
  };
}
start();
