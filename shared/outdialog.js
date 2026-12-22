// "Out for now" / "Back" pop-up (migration 071): a child leaves the club for a while (e.g. a doctor's appointment)
// and comes back. Used by the admin register (admin/today.js) and the staff app's Children tab (app/children.js).
import { esc } from './ui.js';
import { signaturePad } from './signature.js';
import { OUT_REASONS } from './checkin.js';

/** mode 'out': who is taking the child and why; mode 'back': who brought them back. save(who, reason, sig) may throw. */
export function outDialog(dlg, { name, mode, who = '', since = '', reason = '' }, save) {
  const out = mode === 'out';
  dlg.innerHTML = `<form class="stack" style="min-width:min(460px,100%)">
    <h2>${esc(name)}: ${out ? 'out for now' : 'back at the club'}</h2>
    <p class="small muted">${out ? 'Signing a child out for a while (e.g. a doctor’s appointment). They stay on today’s register and show as <b>Out for now</b> until you press <b>▶ Back</b>.'
      : `Out since ${esc(since)}${reason ? ` (${esc(reason)})` : ''}.`}</p>
    ${out ? `<label>Reason<select name="reason">${OUT_REASONS.map(r => `<option>${esc(r)}</option>`).join('')}</select></label>
      <label id="odOther" hidden>Other reason<input name="other" autocomplete="off"></label>` : ''}
    <label>${out ? 'Taken by' : 'Brought back by'}<input name="who" value="${esc(who)}" autocomplete="off"></label>
    ${out ? '<p class="small muted">Check the person taking the child is allowed to collect them.</p>' : ''}
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Signature of the person ${out ? 'taking the child' : 'bringing the child back'}</div>
      <canvas id="odPad" class="sigpad"></canvas><button type="button" id="odClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="primary">${out ? '⏸ Sign out for now' : '▶ Back'}</button>
      <button type="button" id="odNoSig">Without signature</button>
      <button type="button" id="odX">Cancel</button></div></form>`;
  dlg.showModal();
  const f = dlg.querySelector('form'), pad = signaturePad(dlg.querySelector('#odPad'));
  const sel = f.elements.reason, other = dlg.querySelector('#odOther');
  if (sel) sel.onchange = () => { other.hidden = sel.value !== 'Other'; };
  const reasonVal = () => (!sel ? null : sel.value === 'Other' ? (f.elements.other.value.trim() || 'Other') : sel.value);
  const bad = m => { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(m)}</div>`; };
  const go = async sig => {
    const w = f.elements.who.value.trim();
    if (out && !w) return bad('Please type the name of the person taking the child.');
    try { await save(w, reasonVal(), sig); dlg.close(); } catch (e) { bad(e.message || String(e)); }
  };
  dlg.querySelector('#odClear').onclick = () => pad.clear();
  dlg.querySelector('#odX').onclick = () => dlg.close();
  dlg.querySelector('#odNoSig').onclick = () => go(null);
  f.onsubmit = ev => { ev.preventDefault(); if (pad.isEmpty()) return bad('Please sign in the box (or use “Without signature”).'); go(pad.toDataURL()); };
}
