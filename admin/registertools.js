// Dashboard › Register: what Ofsted asks for (migration 099; the sums are in shared/register.js): 📞 Follow up on a child
// who hasn't arrived, 👤 Key people, 🖨 Print register, and putting a wrong arrival / leaving time right.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { CALL_OUTCOMES, ABSENT_OUTCOMES, callText, callPatch, keyPeople, keyPersonOf, registerRows, registerPdf } from '../shared/register.js';
import { outsText } from '../shared/checkin.js';
import { CLUBS, loadJsPDF } from './invoice.js';

const tel = n => (n ? `<a href="tel:${esc(String(n).replace(/[^\d+]/g, ''))}" style="font-weight:700">📞 ${esc(n)}</a>` : '—');
const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** 📞 Follow up / Absent: who was contacted and what they said, and whether the child is absent. contacts(): their child_contacts row. */
export function callDialog(ctx, k, r = {}, { absent, contacts }, done) {
  const dlg = ctx.dlg, calls = Array.isArray(r.absence_calls) ? r.absence_calls : [];
  dlg.innerHTML = `<form class="stack" id="callForm" style="min-width:min(500px,100%)">
    <h2>📞 ${esc(k.name)}: not here</h2>
    ${calls.length ? `<div class="msg info small"><b>So far</b>${calls.map(c => `<div>${esc(callText(c))}</div>`).join('')}</div>` : ''}
    <div id="callWho" class="small"><p class="muted">Loading contacts…</p></div>
    <label>Who did you contact?<select name="who"><option value="">Nobody yet</option></select></label>
    <label id="callOther" hidden>Their name<input name="other" autocomplete="off"></label>
    <label>What happened?<select name="outcome"><option value="">Choose…</option>${CALL_OUTCOMES.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>
    <label>Note<textarea name="note" rows="2" placeholder="e.g. temperature, back on Wednesday"></textarea></label>
    <label style="display:flex;align-items:center;gap:.5rem"><input type="checkbox" name="absent" style="width:auto;flex:none" ${absent || r.absent_at ? 'checked' : ''}> Mark absent today</label>
    ${r.absent_at && r.absent_note ? `<p class="small muted" style="margin:0">Marked absent: ${esc(r.absent_note)}</p>` : ''}
    <div class="msgs"></div>
    <div class="row"><button class="primary">Save</button><button type="button" id="callX">Cancel</button></div></form>`;
  const f = dlg.querySelector('#callForm'), msg = t => { f.querySelector('.msgs').innerHTML = `<div class="msg bad small">${esc(t)}</div>`; };
  const people = [];
  const add = list => {
    for (const x of list) if (x.name && !people.some(p => p.name.toLowerCase() === x.name.toLowerCase())) people.push(x);
    const now = f.who.value;
    f.who.innerHTML = `<option value="">Nobody yet</option>${people.map((x, i) => `<option value="${i}">${esc(x.name)}${x.relationship ? ` (${esc(x.relationship)})` : ''}</option>`).join('')}<option value="other">Someone else</option>`;
    f.who.value = now;
    dlg.querySelector('#callWho').innerHTML = people.length ? `<table class="small">${people.map(x => `<tr><td><b>${esc(x.name)}</b>${x.relationship ? ` <span class="muted">(${esc(x.relationship)})</span>` : ''}<div class="muted">${esc(x.what)}</div></td><td>${tel(x.phone)}</td></tr>`).join('')}</table>`
      : '<p class="muted">No contacts saved for this child.</p>';
  };
  contacts().then(c => { if (!f.isConnected) return;
    add((c?.contacts || []).map(x => ({ ...x, what: x.kind === 'parent' ? 'Parent / guardian' : 'Emergency contact' })));
    add([{ name: k.parent?.name, phone: k.parent?.phone, what: 'Booked by' }]);
  }).catch(() => f.isConnected && add([{ name: k.parent?.name, phone: k.parent?.phone, what: 'Booked by' }]));
  f.who.onchange = () => { dlg.querySelector('#callOther').hidden = f.who.value !== 'other'; };
  f.outcome.onchange = () => { if (ABSENT_OUTCOMES.includes(f.outcome.value)) f.absent.checked = true; else if (f.outcome.value === 'Coming later') f.absent.checked = false; };
  dlg.querySelector('#callX').onclick = () => dlg.close();
  f.onsubmit = ev => {
    ev.preventDefault();
    const who = f.who.value === 'other' ? f.other.value.trim() : f.who.value === '' ? '' : `${people[+f.who.value].name}${people[+f.who.value].relationship ? ` (${people[+f.who.value].relationship})` : ''}`;
    if (f.who.value === 'other' && !who) return msg('Type the name of the person you contacted.');
    if (who && !f.outcome.value) return msg('Choose what happened.');
    if (!who && f.outcome.value) return msg('Choose who you contacted.');
    if (!who && !f.absent.checked && !r.absent_at) return msg('Choose who you contacted and what happened, or tick Mark absent today.');
    const patch = callPatch(r, { who, outcome: f.outcome.value, note: f.note.value, absent: f.absent.checked, by: ctx.me?.name });
    dlg.close(); done(patch);
  };
  dlg.showModal();
}

/** The staff to choose from: at the club that day (rota or clocked in) first, then the club's other active staff. */
async function staffChoices(club, onDay) {
  const [{ data: sites }, { data: staff }] = await Promise.all([sb.from('sites').select('id').eq('club_slug', club),
    sb.from('staff').select('id,name,site_ids,status,is_super').eq('status', 'active').order('name')]);
  const ids = new Set((sites || []).map(s => s.id)), here = new Set(onDay.map(s => s.id));
  return { here: onDay, others: (staff || []).filter(s => !s.is_super && !here.has(s.id) && (!s.site_ids?.length || s.site_ids.some(i => ids.has(i)))) };
}

/** 👤 Key people: a member of staff for each child booked that day, by age group or one by one. */
export async function keyPeopleDialog(ctx, { club, day, kids, att, onDay, planned = () => null }, done) {
  const dlg = ctx.dlg;
  dlg.innerHTML = '<p class="muted">Loading…</p>'; dlg.showModal();
  let choices, last = [];
  try {
    const [c, l] = await Promise.all([onDay().then(s => staffChoices(club, s)),
      sb.from('attendance').select('child_key,key_person_id,day').eq('club', club).lt('day', day).not('key_person_id', 'is', null).in('child_key', kids.map(k => k.key)).order('day', { ascending: false }).limit(1000)]);
    if (l.error) throw new Error(l.error.message);
    choices = c; last = l.data || [];
  } catch (e) { dlg.innerHTML = `<div class="msg bad">${esc(e.message)}</div><form method="dialog"><button>Close</button></form>`; return; }
  const now = keyPeople(kids, att, last, choices.here), names = new Map([...choices.here, ...choices.others].map(s => [s.id, s.name]));
  for (const k of kids) if (planned(k) && !att[k.key]?.key_person) now.set(k.key, null);   // the rota's comes before the last visit's
  const opts = (sel, rota) => `<option value="">${rota ? `From the rota: ${esc(rota.name)}` : 'Not chosen'}</option>${sel && !names.has(sel.id) ? `<option value="keep" selected>${esc(sel.name)}</option>` : ''}
    ${choices.here.length ? `<optgroup label="At the club that day">${choices.here.map(s => `<option value="${s.id}" ${sel?.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</optgroup>` : ''}
    ${choices.others.length ? `<optgroup label="Other staff">${choices.others.map(s => `<option value="${s.id}" ${sel?.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</optgroup>` : ''}`;
  const groups = [...new Set(kids.map(k => k.ageGroup || 'No age group'))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const suggested = [...now.values()].filter(p => p?.suggested).length;
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" id="keyForm" style="min-width:min(560px,100%)">
    <h2>👤 Key people: ${esc(longDay(day))}</h2>
    <p class="small muted" style="margin:0">Ofsted asks for each child’s key person on the daily register. Pick one for a whole age group, then change any child who has someone else. You can also choose them ahead of time on the Rota.${choices.here.length ? '' : ' Nobody is on the rota for this day yet, so all active staff are listed.'}</p>
    ${suggested ? `<p class="msg info small" style="margin:0">${suggested} filled in from the child’s last visit. Check them, then Save.</p>` : ''}
    ${groups.map((g, i) => { const list = kids.filter(k => (k.ageGroup || 'No age group') === g).sort((a, b) => a.name.localeCompare(b.name)); return `<div class="card" style="padding:.7rem .9rem">
      <label><b>${esc(g)}</b> (${list.length})<select data-kpg="${i}"><option value="">Set everyone in this group to…</option>${opts(null).replace('<option value="">Not chosen</option>', '')}</select></label>
      <table class="small" style="margin-top:.4rem">${list.map(k => `<tr><td>${esc(k.name)}</td><td style="width:55%"><select data-kp="${esc(k.key)}" data-in="${i}" aria-label="Key person for ${esc(k.name)}">${opts(now.get(k.key), planned(k))}</select></td></tr>`).join('')}</table></div>`; }).join('')}
    <div class="msgs"></div>
    <div class="row" style="position:sticky;bottom:0;background:#fff;padding:.6rem 0"><button class="primary">Save</button><button type="button" id="keyX">Cancel</button></div></form>`;
  dlg.querySelector('#keyX').onclick = () => dlg.close();
  dlg.querySelectorAll('[data-kpg]').forEach(s => s.onchange = () => { if (!s.value) return; dlg.querySelectorAll(`[data-in="${s.dataset.kpg}"]`).forEach(x => { x.value = s.value; }); });
  dlg.querySelector('#keyForm').onsubmit = async ev => {
    ev.preventDefault();
    const rows = [...dlg.querySelectorAll('[data-kp]')].map(s => ({ k: kids.find(k => k.key === s.dataset.kp), id: s.value })).filter(({ k, id }) => {
      const r = att[k.key] || {}; return id !== 'keep' && (id ? r.key_person_id !== id || r.key_person !== names.get(id) : r.key_person);
    }).map(({ k, id }) => ({ club, day, child_key: k.key, child_name: k.name, order_numbers: k.orders.join(', '), key_person_id: id || null, key_person: id ? names.get(id) : null }));
    const btn = ev.submitter; if (btn) btn.disabled = true;
    if (rows.length) {
      const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'club,day,child_key' });
      if (error) { if (btn) btn.disabled = false; dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    }
    dlg.close(); toast('Key people saved'); done();
  };
}

/** 🖨 Print register: filled in (e.g. for an inspector) or blank, the paper backup with contacts. */
export function printDialog(ctx, { club, day, kids, att, details, sendNote, onDay, planned = () => null }) {
  const dlg = ctx.dlg, none = kids.filter(k => !keyPersonOf(att[k.key], planned(k))).length;
  dlg.innerHTML = `<div class="stack" style="min-width:min(480px,100%)">
    <h2>🖨 Print register: ${esc(longDay(day))}</h2>
    ${none ? `<p class="msg warn small">${none} of ${kids.length} children have no key person yet: choose them first with 👤 Key people.</p>` : ''}
    <button type="button" class="primary" data-pr="blank">Blank paper register (backup)</button>
    <p class="small muted" style="margin:0">Every child booked, with contacts, medical and SEND needs, and empty boxes for times and signatures. Print it each morning in case the internet or power goes off.</p>
    <button type="button" data-pr="filled">Register as recorded</button>
    <p class="small muted" style="margin:0">Arrival and leaving times, key people, absences, calls and corrections. For an Ofsted inspector or your records.</p>
    <div class="msgs"></div>
    <form method="dialog"><button>Close</button></form></div>`;
  dlg.showModal();
  dlg.querySelectorAll('[data-pr]').forEach(b => b.onclick = async () => {
    const blank = b.dataset.pr === 'blank'; b.disabled = true;
    try {
      const [JsPDF, staff, cc] = await Promise.all([loadJsPDF(), onDay(),
        blank ? sb.from('child_contacts').select('child_key,contacts').eq('club', club).in('child_key', kids.map(k => k.key)) : { data: [] }]);
      if (cc.error) throw new Error(cc.error.message);
      const c = CLUBS[club] || {};
      const rows = registerRows(kids, att, { blank, details, sendNote, planned, outs: outsText, contacts: new Map((cc.data || []).map(x => [x.child_key, x])) });
      const doc = registerPdf(JsPDF, rows, { blank, club: c.name || club, ofsted: c.ofsted, company: c.company, day: longDay(day), staff: staff.map(s => s.name),
        printed: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }) });
      doc.save(`${blank ? 'Paper register' : 'Register'} ${String(c.name || club).replace(/[^\p{L}\d ._-]/gu, ' ')} ${day}.pdf`);
      dlg.close(); toast('Register saved as a PDF: open it to print');
    } catch (e) { b.disabled = false; dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">Couldn’t make the register: ${esc(e.message)}</div>`; }
  });
}

/** In an arrival / leaving record: ✏ Correct the time, with a reason (attendance_fix_time keeps both in the history). */
export function fixTimeForm(box, { club, day, k, arrive, time }, done) {
  box.innerHTML = `<form class="stack" id="fixForm"><label>Correct time<input type="time" name="time" value="${esc(time)}" required></label>
    <label>Reason<input name="reason" required maxlength="200" placeholder="e.g. signed in late, arrived at 08:55" autocomplete="off"></label>
    <div class="msgs"></div><div><button class="primary">Save the correct time</button></div></form>`;
  box.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target, btn = f.querySelector('button'); btn.disabled = true;
    const { error } = await sb.rpc('attendance_fix_time', { p_club: club, p_day: day, p_key: k.key, p_what: arrive ? 'arrived' : 'departed', p_time: f.time.value, p_reason: f.reason.value.trim() });
    if (error) { btn.disabled = false; f.querySelector('.msgs').innerHTML = `<div class="msg bad small">${esc(error.message)}</div>`; return; }
    toast('Time corrected'); done();
  };
}
