// A child's details kept between days (child_details, migrations 073 + 074): date of birth, medical notes and SEND
// notes, with where each came from (head office, a parent's email, typed in by an admin). Admins can correct them.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { joinDetails } from '../shared/samechild.js';

const SRC = { 'head office': 'from head office’s registers', email: 'from a parent’s email', admin: 'typed in here' };

/** keys: every id the child has on the booking site (added twice): their notes are shown together and saved to each. */
export async function childDetailsDialog(ctx, { club, key, name, keys = [key] }, after) {
  const { data: saved, error: e1 } = await sb.from('child_details').select('*').eq('club', club).in('child_key', keys);
  if (e1) return toast(e1.message);   // never open blank: saving would wipe the notes
  const c = joinDetails(saved || []) || {};
  const dlg = ctx.dlg;
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>${esc(name)}</h2>
    <label>Date of birth<input type="date" name="dob" value="${esc(c.date_of_birth || '')}"></label>
    <label>Medical needs (allergies, conditions, medicine)${c.medical_source ? ` <span class="small muted">${esc(SRC[c.medical_source] || c.medical_source)}</span>` : ''}
      <textarea name="medical" rows="4">${esc(c.medical_notes || '')}</textarea></label>
    <label>SEND needs${c.send_source ? ` <span class="small muted">${esc(SRC[c.send_source] || c.send_source)}</span>` : ''}
      <textarea name="send" rows="4">${esc(c.send_notes || '')}</textarea></label>
    <p class="small muted">Kept for ${esc(name)} at this club and shown on the registers (staff see the first line). ${keys.length > 1 ? `They were added ${keys.length} times on the booking site, so this is saved to each. ` : ''}${c.notes_updated_at ? `Last changed ${esc(new Date(c.notes_updated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}.` : ''}</p>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem"><button class="primary">Save</button><button type="button" id="cdX">Close</button></div></form>`;
  dlg.showModal();
  const f = dlg.querySelector('form');
  dlg.querySelector('#cdX').onclick = () => dlg.close();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const dob = f.dob.value || null, medical = f.medical.value.trim() || null, send = f.send.value.trim() || null;
    if (dob && dob >= new Date().toISOString().slice(0, 10)) { f.querySelector('.msgs').innerHTML = '<div class="msg bad">The date of birth is today or later.</div>'; return; }
    const now = new Date().toISOString();
    const row = { club, child_name: c.child_name || name, date_of_birth: dob, medical_notes: medical, send_notes: send,
      medical_source: medical === (c.medical_notes || null) ? (c.medical_source || null) : (medical ? 'admin' : null),
      send_source: send === (c.send_notes || null) ? (c.send_source || null) : (send ? 'admin' : null),
      notes_updated_at: now, updated_at: now, updated_by: ctx.me?.name || null };
    const { error } = await sb.from('child_details').upsert(keys.map(k => ({ ...row, child_key: k })), { onConflict: 'org_id,club,child_key' });
    if (error) { f.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close(); toast('Saved'); after?.();
  };
}
