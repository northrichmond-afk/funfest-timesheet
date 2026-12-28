// Staff app: accident forms an admin asked this person to sign as staff / witness (migration 101). Accident forms are
// otherwise for admins only; here they see just those forms, from anywhere (no shift or location), until they've signed.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { accidentViewHTML, fmtWhen } from '../shared/accidents.js';
import { signaturePad } from '../shared/signature.js';

export async function witnessForms() {
  const { data, error } = await sb.rpc('staff_witness_forms');
  return error ? [] : data || [];
}
export function signWitness(dlg, f, me, done) {
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>🩹 Accident form: ${esc(f.child_name)}</h2>
    <p class="small muted">${esc(f.club)}. This is private: please don’t share it or take a picture of it.</p>
    ${accidentViewHTML(f)}
    <div class="msg info small">If anything isn’t right, don’t sign: tell the office what needs changing.</div>
    <label class="check"><input type="checkbox" name="ok"> <span>I have read this form and, as far as I know, it is right.</span></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Staff / witness signature: ${esc(me.name || '')}</div>
      <canvas id="witSig" class="sigpad"></canvas><button type="button" id="witClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">✍️ Sign</button><button type="button" id="witX">Not now</button></div></form>`;
  dlg.showModal();
  const form = dlg.querySelector('form'), pad = signaturePad(dlg.querySelector('#witSig'));
  dlg.querySelector('#witClear').onclick = () => pad.clear();
  dlg.querySelector('#witX').onclick = () => dlg.close();
  const bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!form.elements.ok.checked) return bad('Please tick to say you have read the form.');
    if (pad.isEmpty()) return bad('Please sign in the box.');
    const btn = form.querySelector('button.primary'); btn.disabled = true;
    const { error } = await sb.rpc('staff_witness_sign', { p_form: f.id, p_signature: pad.toDataURL() });
    btn.disabled = false;
    if (error) return bad(error.message);
    dlg.close(); toast('Signed ✓ Thank you'); done();
  };
}
