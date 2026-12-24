// Medicine handed in at drop-off (EpiPen, inhaler, …) and given back at collection (migration 074).
// Used by the admin register (admin/today.js) and the staff app (app/children.js).
import { esc } from './ui.js';

/** Only children with medical needs are asked about medicine at drop-off: those with a medical note (first line kept
 *  as .note). noteOf(kid) gives the note (pure, tested). */
export const medicineKids = (kids, noteOf) => (kids || []).map(k => ({ ...k, note: String(noteOf(k) || '').trim().split(/\n+/)[0] })).filter(k => k.note);

/** Drop-off: for each child with medical needs, “Is an EpiPen or other medicine being handed over?” No / Yes + what and where. */
export function medicineInBlock(kids) {
  if (!kids?.length) return '';
  return `<fieldset class="med-block"><legend>💊 Medicine</legend>
    <p class="small muted">Is the parent handing over an <b>EpiPen</b>, inhaler or any other medicine?</p>
    ${(kids || []).map(k => `<div class="med-row" data-key="${esc(k.key)}">
      <b class="small">${esc(k.name)}</b>${k.note ? `<div class="small med-note">⚕ ${esc(k.note)}</div>` : ''}
      <label class="inline"><input type="radio" name="med_${esc(k.key)}" value="no"> No</label>
      <label class="inline"><input type="radio" name="med_${esc(k.key)}" value="yes"> Yes</label>
      <input name="medtxt_${esc(k.key)}" placeholder="What medicine, and where it's kept (e.g. EpiPen ×2, office cupboard)" hidden autocomplete="off">
    </div>`).join('')}</fieldset>`;
}
export function wireMedicineIn(root) {
  root.querySelectorAll('.med-row').forEach(r => r.querySelectorAll('input[type=radio]').forEach(b => b.onchange = () => {
    const t = r.querySelector('input[name^=medtxt_]'); t.hidden = b.value !== 'yes' || !b.checked; if (!t.hidden) t.focus();
  }));
}
/** Reads the drop-off answers: { ok, error, given: { key: details } } (pure apart from the DOM, tested with a stub). */
export function readMedicineIn(root, kids) {
  const given = {};
  for (const k of kids || []) {
    const pick = root.querySelector(`input[name="med_${k.key}"]:checked`)?.value;
    if (!pick) return { ok: false, error: `Please answer the medicine question${kids.length > 1 ? ` for ${k.name}` : ''}.` };
    if (pick === 'yes') {
      const t = String(root.querySelector(`input[name="medtxt_${k.key}"]`)?.value || '').trim();
      if (!t) return { ok: false, error: `Please say what medicine ${kids.length > 1 ? `${k.name}'s parent` : 'the parent'} handed over and where it's kept.` };
      given[k.key] = t;
    }
  }
  return { ok: true, given };
}

/** Collection: medicine still to give back for these children (rows with medicine_in_at and no medicine_returned_at). */
export const medicineDue = (kids, att = {}) => (kids || [])
  .map(k => ({ key: k.key, name: k.name, medicine: (att[k.key] || k).medicine, inAt: (att[k.key] || k).medicine_in_at, back: (att[k.key] || k).medicine_returned_at }))
  .filter(m => m.inAt && !m.back).map(({ key, name, medicine }) => ({ key, name, medicine }));
export function medicineOutBlock(due) {
  if (!due?.length) return '';
  return `<fieldset class="med-block med-due"><legend>💊 Collect your EpiPen / medication</legend>
    ${due.map(m => `<p class="small"><b>${esc(m.name)}</b>: ${esc(m.medicine || 'medicine')}</p>`).join('')}
    <label class="inline"><input type="checkbox" name="medBack"> The medicine has been given back to the person collecting</label></fieldset>`;
}
export const medicineOutOk = root => !root.querySelector('[name=medBack]') || root.querySelector('[name=medBack]').checked;

/** A child whose record has medical notes (child_details, migration 074): highlighted light pink on the register. */
export const hasMedical = (details, k) => !!details?.get(k.key)?.medical_notes?.trim();
