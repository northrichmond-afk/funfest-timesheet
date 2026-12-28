// Staff app: accident forms an admin asked this person to sign as staff / witness (migration 101). Accident forms are
// otherwise for admins only; here they see just those forms, from anywhere (no shift or location), until they've signed.
// They can correct the answers first (migration 102), but not the name, the date of birth or the manager's part.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { accidentViewHTML, accidentFormHTML, readAccidentForm, wireBodyMap, changedAnswers, WITNESS_FIXED } from '../shared/accidents.js';
import { signaturePad } from '../shared/signature.js';

export async function witnessForms() {
  const { data, error } = await sb.rpc('staff_witness_forms');
  return error ? [] : data || [];
}
export function signWitness(dlg, f, me, done) {
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>🩹 Accident form: ${esc(f.child_name)}</h2>
    <p class="small muted">${esc(f.club)}. This is private: please don’t share it or take a picture of it.</p>
    ${f.parent_signed ? '<div class="msg info small">The parent has already signed this form. Anything you change will be shown as changed after that.</div>' : ''}
    <div id="witView">${accidentViewHTML(f)}
      <p class="small muted" style="margin:.6rem 0">If something isn’t right, correct it before you sign.</p><button type="button" id="witEdit">✏ Make changes</button></div>
    <div id="witForm" class="stack hidden"><div class="msg info small">Name: <b>${esc(f.child_name)}</b>${f.date_of_birth ? ` · Date of birth: <b>${esc(new Date(`${f.date_of_birth}T12:00:00`).toLocaleDateString('en-GB'))}</b>` : ''}. If that’s wrong, tell the office.</div></div>
    <label class="check"><input type="checkbox" name="ok"> <span>I have read this form and, as far as I know, it is right.</span></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Staff / witness signature: ${esc(me.name || '')}</div>
      <canvas id="witSig" class="sigpad"></canvas><button type="button" id="witClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">✍️ Sign</button><button type="button" id="witX">Not now</button></div></form>`;
  dlg.showModal();
  const form = dlg.querySelector('form'), pad = signaturePad(dlg.querySelector('#witSig'));
  dlg.querySelector('#witClear').onclick = () => pad.clear();
  dlg.querySelector('#witX').onclick = () => dlg.close();
  let before = null;   // the answers as they were, once Make changes is tapped
  dlg.querySelector('#witEdit').onclick = () => {
    const box = dlg.querySelector('#witForm');
    box.insertAdjacentHTML('beforeend', accidentFormHTML(f, { clubs: false, skip: WITNESS_FIXED }));
    wireBodyMap(box); before = readAccidentForm(form);
    dlg.querySelector('#witView').classList.add('hidden'); box.classList.remove('hidden');
    dlg.querySelector('h2').scrollIntoView({ block: 'start' });
  };
  const bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!form.elements.ok.checked) return bad('Please tick to say you have read the form.');
    if (pad.isEmpty()) return bad('Please sign in the box.');
    const btn = form.querySelector('button.primary'); btn.disabled = true;
    const { error } = await sb.rpc('staff_witness_sign', { p_form: f.id, p_signature: pad.toDataURL(), p_changes: before ? changedAnswers(before, readAccidentForm(form)) : null, p_v: f.v || null });
    btn.disabled = false;
    if (error) return bad(error.message);
    dlg.close(); toast('Signed ✓ Thank you'); done();
  };
}
