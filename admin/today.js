// Dashboard › "Accident forms", next to the Register (parent signs at collection; the form is kept in the database, PDF made on demand)
// and Admin › Dashboard › "Register" (register from the website bookings, arrival / departure,
// parent details).

import { remember } from '../shared/keep.js';
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { accidentFormHTML, readAccidentForm, accidentViewHTML, officeFormHTML, OFFICE_FIELDS, accidentRows, officeRows, accidentFile, fmtWhen, clubLabel, CLUB_OPTIONS, accidentsFor, accidentSignBlock, childChoices, findChild, wireBodyMap, toggleName, linkedStaff, childDetailsFrom, accidentNameKey, accidentEmailVars, witnessToAsk, witnessChanges } from '../shared/accidents.js';
import { bodyMapPngs, cleanMarks } from '../shared/bodymap.js';
import { childrenOnDay, ageGroup } from '../shared/bookings.js';
import { signaturePad } from '../shared/signature.js';
import { CLUBS, loadJsPDF, imageData } from './invoice.js';
import { loadSendRequests, sendNameLink, bindSendButtons, forChild } from './send.js';
import { scanDialog, codeDialog, emailCodes } from './checkin.js';
import { familyDialog } from '../shared/familydialog.js';
import { notArrivedBySession, attendanceGroups, outPatch, backPatch, outsText, bookingSiblings, COMMENT_DEFAULT, addComment, commentsBlock } from '../shared/checkin.js';
import { alertTimes, followUps, nextAlertIn, callText, fixText, keyPersonOf } from '../shared/register.js';
import { callDialog, keyPeopleDialog, printDialog, fixTimeForm } from './registertools.js';
import { outDialog } from '../shared/outdialog.js';
import { medicineInBlock, wireMedicineIn, readMedicineIn, medicineDue, medicineOutBlock, medicineOutOk, hasMedical, medicineKids } from '../shared/medicine.js';
import { lateMinutes, lateRules, lateVars, bankMissing } from '../shared/latefee.js';
import { renderTemplate } from '../shared/templates.js';
import { clubsLoaded } from '../shared/clubs.js';
import { org, defaultSender, brand, defaultClub } from '../shared/org.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { findContacts } from '../shared/childcontacts.js';

const pad = n => String(n).padStart(2, '0');
const isoDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = ts => (ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

// ═════════════════ Accident forms ═════════════════

export async function accidentsPane(box, ctx) {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const club = defaultClub(CLUB_OPTIONS.map(([k]) => k));   // only the club picked in the header
  const onlyClub = q => (club ? q.eq('club', club) : q);
  const [{ data: unsigned, error }, { data: signed }] = await Promise.all([
    onlyClub(sb.from('accident_reports').select('*').is('signed_at', null)).order('occurred_at'),
    onlyClub(sb.from('accident_reports').select('*').not('signed_at', 'is', null).gte('signed_at', since)).order('signed_at', { ascending: false }),
  ]);
  if (error) {
    box.innerHTML = `<div class="card msg warn">${/accident_reports|schema cache/i.test(error.message)
      ? 'Accident forms aren’t set up in the database yet: run <code>supabase/007_accidents_attendance.sql</code> in Supabase.' : esc(error.message)}</div>`;
    return;
  }
  const today = isoDay();
  // Double-click a form to view it (View has Parent signs, Edit, Office use, PDF and Email parent)
  const row = (a, signedList) => `<tr class="acc-row" data-acc="${a.id}" title="Double-click to view this form">
    <td><strong>${esc(a.child_name)}</strong>${a.child_age_group ? `<div class="small muted">${esc(a.child_age_group)}</div>` : ''}</td>
    <td class="small">${esc(clubLabel(a.club))}</td>
    <td class="small">${fmtWhen(a.occurred_at)}${isoDay(new Date(a.occurred_at)) !== today && !signedList ? ' <span class="pill warn">not today</span>' : ''}</td>
    <td class="small">${esc(a.injury || a.what_happened || '').slice(0, 80)}</td>
    <td class="small">${esc(ctx.staffName(a.reported_by))}</td>
    ${signedList ? `<td class="small">${esc(a.parent_name || '')}<div class="muted">${fmtWhen(a.signed_at)}</div></td>` : ''}
    <td><div class="actions">
      ${signedList ? '' : `<button class="primary" data-sign="${a.id}">✍️ Parent signs</button>${canLink(a) ? `<button data-psend="${a.id}" title="The parent reads and signs it online, from a private link">📧 ${a.parent_link_at ? 'Email parent again' : 'Email parent to sign'}</button>` : ''}`}
      ${a.staff_signature ? '' : `<button data-ask="${a.id}" title="The staff / witness signature is missing: ask them to sign it in the staff app">✍️ ${a.witness_asked_at ? 'Remind' : 'Ask'} staff to sign</button>`}
    </div>${linkText(a) && !signedList ? `<div class="small muted">${linkText(a)}</div>` : ''}${a.staff_signature ? '' : `<div class="small muted">${askedText(a, ctx) || 'No staff / witness signature yet'}</div>`}</td></tr>`;
  box.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap">
        <h2 style="margin:0">Outstanding for parent signature</h2>
        <button id="accAdd">➕ Record an accident</button>
      </div>
      <p class="small muted">When the parent collects their child, open the form, let them read it, and ask them to sign on the screen.</p>
      ${(unsigned || []).length ? `<div class="table-wrap"><table>
        <tr><th>Child</th><th>Club</th><th>When</th><th>Details</th><th>Recorded by</th><th></th></tr>
        ${unsigned.map(a => row(a, false)).join('')}</table></div>` : '<p>✅ No forms waiting to be signed.</p>'}
    </div>
    <div class="card">
      <h2>Completed <span class="small muted" style="font-weight:normal">(signed in the last 30 days)</span></h2>
      <p class="small muted">Signed forms are kept here in the app. Double-click one to view it, print a PDF or email it to the parent.</p>
      ${(signed || []).length ? `<div class="table-wrap"><table>
        <tr><th>Child</th><th>Club</th><th>When</th><th>Details</th><th>Recorded by</th><th>Signed by</th><th></th></tr>
        ${signed.map(a => row(a, true)).join('')}</table></div>` : '<p class="muted small">None.</p>'}
    </div>`;
  const again = () => accidentsPane(box, ctx);
  box.querySelector('#accAdd').onclick = () => editAccident(ctx, null, again);
  box.querySelectorAll('[data-sign]').forEach(b => b.onclick = () => signAccident(ctx, unsigned.find(a => a.id === b.dataset.sign), again));
  const all = [...(unsigned || []), ...(signed || [])];
  box.querySelectorAll('[data-psend]').forEach(b => b.onclick = () => emailParentToSign(ctx, all.find(a => a.id === b.dataset.psend), again));
  box.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => askWitness(ctx, all.find(a => a.id === b.dataset.ask), again));
  box.querySelectorAll('tr.acc-row').forEach(tr => tr.ondblclick = (e) => {
    if (e.target.closest('button, a, input, select')) return;
    window.getSelection()?.removeAllRanges();
    viewAccident(ctx, all.find(a => a.id === tr.dataset.acc), again);
  });
}

// Whose staff signature it is: the person who signed in the staff app, else the names on the form
const signedBy = (a, ctx) => (a.staff_signed_by ? ctx.staffName(a.staff_signed_by) : a.witnesses);
// The parent's private link (migration 102): children's forms the parent hasn't signed
const canLink = a => !a.signed_at && (a.involved || 'Child') === 'Child';
const linkText = a => (a.parent_link_at ? `Emailed to ${esc(a.parent_link_email || 'the parent')} to sign on ${esc(fmtWhen(a.parent_link_at))}${new Date(a.parent_link_expires) < new Date() ? ' (the link has expired)' : ''}` : '');
const askedText = (a, ctx) => (a.witness_asked_at && !a.staff_signature ? `Asked ${esc(ctx.staffName(a.witness_asked_id))} to sign on ${esc(fmtWhen(a.witness_asked_at))}` : '');

// ✍️ Ask staff to sign (migration 101): one person gets the form in the staff app (from anywhere, no shift needed) until
// it's signed, and an email saying so. The email never names the child.
function askWitness(ctx, a, done) {
  const dlg = ctx.dlg, club = CLUBS[a.club] || {}, from = (club.sendFrom || '').trim() || defaultSender();
  const people = (ctx.staff || []).filter(s => ['active', 'invited'].includes(s.status)).sort((x, y) => x.name.localeCompare(y.name));
  const pick = witnessToAsk(a, people), app = new URL('../app/', location.href);
  const mail = s => {
    const link = `${app.origin}${app.pathname}${s?.role === 'admin' ? '?staff=1' : ''}`;   // admins are otherwise sent on to these pages
    return renderTemplate('accident_witness', { first_name: String(s?.name || '').split(' ')[0] || 'there', date: accidentEmailVars(a).date, club: clubsLoaded.find(c => c.slug === a.club)?.name || clubLabel(a.club), app_link: link }, a.club);
  };
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>✍️ Ask staff to sign: ${esc(a.child_name || '')}</h2>
    <p class="small muted">They can read, correct and sign this one form in the staff app, from anywhere, until it’s signed. They can’t change the name or date of birth, and don’t see the parent’s or the manager’s part.${a.signed_at ? ' <b>The parent has already signed:</b> anything staff change is shown on the form as edited after that.' : ''}${a.witnesses ? ` Staff / witness on the form: <b>${esc(a.witnesses)}</b>.` : ''}</p>
    ${askedText(a, ctx) ? `<div class="msg info small">${askedText(a, ctx)}. Picking somebody else takes the form away from them.</div>` : ''}
    <label>Who should sign<select name="who" required><option value="">Choose…</option>${people.map(s => `<option value="${s.id}" ${s.id === pick ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <label>Email to<input name="to" type="email" required></label>
    <label>Subject<input name="subject" required></label>
    <label>Message<textarea name="text" rows="13" style="font-family:inherit"></textarea></label>
    <p class="small muted">From ${esc(from)}.</p><div class="msgs"></div>
    <div class="row"><button class="primary">✉ Ask and send the email</button><button type="button" id="awApp" title="It shows at the top of their staff app; no email is sent">Ask in the app only</button><button type="button" id="awX">Cancel</button></div></form>`;
  const form = dlg.querySelector('form'), el = form.elements;
  const fill = () => { const s = people.find(x => x.id === el.who.value), m = mail(s); el.to.value = s?.email || ''; el.subject.value = m.subject; el.text.value = m.text; };
  el.who.onchange = fill; fill();
  dlg.showModal();
  dlg.querySelector('#awX').onclick = () => dlg.close();
  const bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  async function ask(email) {
    const id = el.who.value, name = ctx.staffName(id), btns = form.querySelectorAll('button');
    if (!id) return bad('Please choose who should sign.');
    if (email && !isEmail(el.to.value)) return bad('Enter their email address.');
    btns.forEach(b => { b.disabled = true; });
    let asked = false;
    try {
      const token = email ? (await gmailToken(from)).token : null;
      const { error } = await sb.rpc('admin_ask_witness', { p_form: a.id, p_staff: id });
      if (error) throw new Error(error.message);
      asked = true;
      if (email) await sendGmail({ token, from, fromName: club.name || brand(), to: el.to.value.trim(), subject: el.subject.value, text: el.text.value });
      dlg.close(); toast(email ? `${name} asked to sign, and emailed` : `${name} will see it at the top of the staff app`, 5000); done();
    } catch (e) {
      btns.forEach(b => { b.disabled = false; });
      bad(asked ? `The form is in ${name}’s staff app, but the email wasn’t sent: ${e.message}` : e.message);
      if (asked) done();
    }
  }
  form.onsubmit = ev => { ev.preventDefault(); ask(true); };
  dlg.querySelector('#awApp').onclick = () => ask(false);
}

const sigBox = (id, label, has) => `<div><div class="small" style="font-weight:600;margin-bottom:.3rem">${label}${has ? ' <span class="pill ok">signed</span> <span class="small muted">(sign again below to replace it)</span>' : ''}</div>
  <canvas id="${id}" style="width:100%;height:140px;border:1.5px dashed var(--line);border-radius:10px;background:#fff"></canvas>
  <button type="button" class="small" data-clear="${id}">Clear</button></div>`;

// Record / edit a form (the 2021 accident / incident / near miss form). A signed form opens with its answers fixed:
// only the manager and office-use part can be added.
// full: a signed form opened with Edit (all its answers can be corrected; the parent's signature stays and the change
// is recorded). Without it a signed form opens for the manager / office-use part only.
function editAccident(ctx, a, done, { full = false } = {}) {
  const dlg = ctx.dlg, wasSigned = !!a?.signed_at, signed = wasSigned && !full;
  dlg.innerHTML = `<form class="stack" style="min-width:min(640px,100%)">
    <h2>${signed ? `Office use: ${esc(a.child_name)}` : a ? 'Edit accident / incident form' : 'Record an accident / incident / near miss'}</h2>
    ${wasSigned && full ? `<div class="msg warn small">The parent signed this form on ${esc(fmtWhen(a.signed_at))}. Their signature stays; the form will show that it was edited after they signed, by you, today.</div>` : ''}
    <p class="small muted">Please refer to the accident / incident policy and critical incident policy, and follow all procedures.</p>
    ${signed ? accidentViewHTML(a) : `${accidentFormHTML(a || { club: defaultClub(CLUB_OPTIONS.map(([k]) => k)), witnesses: ctx.me?.name })}
      <input type="hidden" name="child_key" value="${esc(a?.child_key || '')}"><input type="hidden" name="staff_ids" value="${esc((a?.staff_ids || []).join(','))}">
      ${sigBox('sgStaff', 'Staff / witness signature', !!a?.staff_signature)}`}
    <fieldset class="stack" style="border:1px solid var(--line);border-radius:10px;padding:.6rem .8rem">
      <legend class="small" style="font-weight:600">Manager and office use</legend>
      ${officeFormHTML(a || {})}
      ${sigBox('sgMgr', 'Manager signature', !!a?.manager_signature)}
    </fieldset>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">Save</button>
      ${a && !wasSigned ? '<button type="button" class="danger" id="accDel">Delete</button>' : ''}
      <button type="button" id="accX">Cancel</button></div></form>`;
  dlg.style.maxWidth = '760px';
  dlg.addEventListener('close', () => { dlg.style.maxWidth = ''; }, { once: true });
  dlg.showModal();
  const form = dlg.querySelector('form');
  const pads = Object.fromEntries([...form.querySelectorAll('canvas')].map(c => [c.id, signaturePad(c)]));
  form.querySelectorAll('[data-clear]').forEach(b => b.onclick = () => pads[b.dataset.clear].clear());
  dlg.querySelector('#accX').onclick = () => dlg.close();
  if (!signed) { pickFromBooked(form, ctx); wireBodyMap(form); }
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const row = { ...(signed ? {} : readAccidentForm(form)), ...readAccidentForm(form, OFFICE_FIELDS) };
    if (row.date_of_birth && row.date_of_birth >= isoDay()) {   // e.g. Safari set today when the box was tapped
      form.querySelector('.msgs').innerHTML = '<div class="msg bad">The date of birth is today or later: please correct it, or clear the box if you don’t know it.</div>';
      form.querySelector('[name=date_of_birth]')?.focus(); return;
    }
    if (!signed) {   // links to the child (register key) and the staff picked (migration 070)
      row.child_key = row.involved === 'Child' ? (form.elements.child_key.value || null) : null;
      row.staff_ids = form.elements.staff_ids.value.split(',').filter(Boolean);
    }
    if (pads.sgStaff && !pads.sgStaff.isEmpty()) row.staff_signature = pads.sgStaff.toDataURL();
    if (!pads.sgMgr.isEmpty()) row.manager_signature = pads.sgMgr.toDataURL();
    const { error } = a ? await sb.from('accident_reports').update(row).eq('id', a.id) : await sb.from('accident_reports').insert(row);
    if (error) { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    // keep the child's date of birth for their next form (migration 073); a failure here doesn't stop the form
    const kept = childDetailsFrom({ ...a, ...row }, ctx.me?.name);
    if (kept) { const { error: e2 } = await sb.from('child_details').upsert(kept, { onConflict: 'org_id,club,child_key' }); if (e2) console.warn('child_details', e2.message); }
    dlg.close(); toast('Saved');
    done();
  };
  dlg.querySelector('#accDel')?.addEventListener('click', async () => {
    if (!window.confirm(`Delete the accident form for ${a.child_name}?`)) return; // eslint-disable-line no-alert
    const { error } = await sb.from('accident_reports').delete().eq('id', a.id);
    dlg.close(); toast(error ? error.message : 'Deleted'); done();
  });
}

// Child's name: type to search the children booked that day at the club (the accident's date, else today);
// picking one fills the age group. Any name can still be typed.
// The people at the club that day, offered on the form: children booked (those who arrived first) for the name, staff
// on the rota or clocked in for the staff / witness field. Picking one links the form to them (child_key, staff_ids).
function pickFromBooked(form, ctx) {
  const name = form.querySelector('[name=child_name]'), group = form.querySelector('[name=child_age_group]');
  const clubSel = form.querySelector('[name=club]'), when = form.querySelector('[name=occurred_at]');
  const involved = form.querySelector('[name=involved]'), wit = form.querySelector('[name=witnesses]');
  const keyIn = form.elements.child_key, idsIn = form.elements.staff_ids;
  const list = document.createElement('datalist'); list.id = 'dl_child_name_booked';
  const hint = document.createElement('div'); hint.className = 'small muted';
  name.setAttribute('list', list.id); name.setAttribute('autocomplete', 'off');
  name.after(list); name.closest('label').after(hint);
  const chips = document.createElement('div'); chips.className = 'acc-staff small';
  wit.closest('label').after(chips);
  let kids = [], staff = [], ask = 0;
  // staff linked to the form: the ones picked whose names are still typed in, plus a member of staff who was involved
  const ids = new Set(idsIn.value.split(',').filter(Boolean));
  const syncIds = () => {
    const keep = new Set(linkedStaff(wit.value, staff));
    const inv = involved.value === 'Member of staff' && staff.find(s => findChild([s], name.value));
    if (inv) keep.add(inv.id);
    // keep links to people not in today's list (an older form opened later)
    for (const id of ids) if (!staff.some(s => s.id === id)) keep.add(id);
    idsIn.value = [...keep].join(',');
  };
  const drawList = () => {
    const staffMode = involved.value === 'Member of staff';
    list.innerHTML = staffMode ? staff.map(s => `<option value="${esc(s.name)}">staff</option>`).join('')
      : involved.value === 'Child' ? kids.map(c => `<option value="${esc(c.name)}">${esc([c.ageGroup, c.here ? 'at the club' : ''].filter(Boolean).join(' · '))}</option>`).join('') : '';
  };
  const drawChips = () => {
    chips.innerHTML = staff.length ? `Staff at the club that day (tap to add or remove): ${staff.map(s => `<button type="button" class="small${linkedStaff(wit.value, [s]).length ? ' primary' : ''}" data-sid="${esc(s.id)}">${esc(s.name)}</button>`).join(' ')}` : '';
    chips.querySelectorAll('[data-sid]').forEach(b => b.onclick = () => {
      const s = staff.find(x => x.id === b.dataset.sid);
      wit.value = toggleName(wit.value, s.name);
      ids.delete(s.id); syncIds(); drawChips();
    });
  };
  const load = async () => {
    const club = clubSel?.value || reg.club, day = (when?.value || '').slice(0, 10) || isoDay(), n = ++ask;
    if (!club) return;
    hint.textContent = 'Finding the children and staff at the club that day…';
    try {
      const [booked, arrived, onDay] = await Promise.all([bookedChildren(club, day), arrivedKeys(club, day), staffOnDay(club, day, ctx)]);
      if (n !== ask) return;
      kids = childChoices(booked, arrived); staff = onDay;
      drawList(); drawChips(); syncIds();
      const here = kids.filter(c => c.here).length, when2 = day === isoDay() ? 'today' : 'that day';
      hint.textContent = kids.length ? `${kids.length} children booked ${when2}${here ? ` (${here} arrived, listed first)` : ''}: start typing a name to pick one.` : `No children booked ${when2} at this club.`;
    } catch (e) { if (n === ask) hint.textContent = `Couldn't load the children and staff: ${e.message}`; }
  };
  const dob = form.querySelector('[name=date_of_birth]');
  // iPad / iPhone Safari draws an empty date box with today's date in it: hide that and say it's empty
  const dobNote = document.createElement('div'); dobNote.className = 'small muted'; dobNote.textContent = 'Not filled in yet: tap to enter the date of birth.';
  dob?.closest('label')?.after(dobNote);
  const dobLook = () => { if (!dob) return; dob.classList.toggle('is-empty', !dob.value); dobNote.hidden = !!dob.value; };
  dob?.addEventListener('input', dobLook); dob?.addEventListener('change', dobLook); dobLook();
  // date of birth kept from an earlier form for this child (migration 073): by register key, else by name, so it also
  // works when the form's date isn't a day the child was booked
  let dobAsk = 0, autoDob = '';   // autoDob: the date this form filled in itself (cleared when the name changes)
  const fillDob = async c => {
    const typed = name.value.trim(), n = ++dobAsk;
    if (dob && autoDob && dob.value === autoDob) { dob.value = ''; autoDob = ''; hint.textContent = ''; dobLook(); }   // another child now: not theirs
    if (!dob || dob.value || involved.value !== 'Child' || typed.split(/\s+/).length < 2) return;
    const club = clubSel?.value || reg.club;
    const [{ data: kept }, { data: old }] = await Promise.all([
      sb.from('child_details').select('child_key,child_name,date_of_birth').eq('club', club).not('date_of_birth', 'is', null).limit(1000),
      sb.from('accident_reports').select('child_key,child_name,date_of_birth,occurred_at').eq('club', club).eq('involved', 'Child')
        .not('date_of_birth', 'is', null).order('occurred_at', { ascending: false }).limit(500),
    ]);
    if (n !== dobAsk || dob.value || name.value.trim() !== typed) return;   // typed on, or filled in meanwhile
    const same = r => (c?.key && r.child_key === c.key) || accidentNameKey(r.child_name) === accidentNameKey(typed);
    const found = (kept || []).find(same)?.date_of_birth || (old || []).find(same)?.date_of_birth;
    if (found) {
      dob.value = found; autoDob = found; dobLook();
      hint.textContent = `Date of birth filled in from ${typed}'s earlier record: check it's right.`;
    }
  };
  name.addEventListener('input', () => {
    const c = involved.value === 'Child' ? findChild(kids, name.value) : null;
    keyIn.value = c?.key || '';
    if (c && c.ageGroup && !group.value) group.value = c.ageGroup;
    syncIds();
    fillDob(c);
  });
  name.addEventListener('change', () => fillDob(involved.value === 'Child' ? findChild(kids, name.value) : null));
  involved.addEventListener('change', () => { keyIn.value = ''; drawList(); syncIds(); });
  wit.addEventListener('input', () => { syncIds(); drawChips(); });
  clubSel?.addEventListener('change', load);
  when?.addEventListener('change', load);
  load();
}

// ⚕ medical / SEND notes kept for a child (child_details, migration 074): pills that open the child's details
function healthPills(cd, key) {
  if (!cd) return '';
  const first = t => String(t || '').trim().split('\n')[0].slice(0, 120);
  return `${cd.medical_notes ? ` <button type="button" class="pill med" data-cd="${esc(key)}" title="${esc(first(cd.medical_notes))}">⚕ Medical</button>` : ''}`
    + `${cd.send_notes ? ` <button type="button" class="pill warn" data-cd="${esc(key)}" title="${esc(first(cd.send_notes))}">SEND note</button>` : ''}`;
}

// Register keys of the children who arrived at the club that day
async function arrivedKeys(club, day) {
  const { data } = await sb.from('attendance').select('child_key,arrived_at').eq('club', club).eq('day', day);
  return (data || []).filter(r => r.arrived_at).map(r => r.child_key);
}
// Staff at the club that day: on its rota or clocked in at one of its venues (London day), by name
async function staffOnDay(club, day, ctx) {
  const { data: sites } = await sb.from('sites').select('id').eq('club_slug', club);
  const sids = (sites || []).map(x => x.id);
  if (!sids.length) return [];
  const next = d => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  const prev = d => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
  const [{ data: plans }, { data: ents }] = await Promise.all([
    sb.from('planned_shifts').select('staff_id').eq('shift_date', day).in('site_id', sids),
    sb.from('time_entries').select('staff_id,actual_start').in('site_id', sids).gte('actual_start', prev(day)).lt('actual_start', next(next(day))),
  ]);
  const londonDay = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const ids = new Set([...(plans || []).map(p => p.staff_id), ...(ents || []).filter(e => londonDay(e.actual_start) === day).map(e => e.staff_id)]);
  return [...ids].map(id => ({ id, name: ctx.staffName(id) })).filter(s => s.name && s.name !== '—').sort((a, b) => a.name.localeCompare(b.name));
}

// 👁 View: the whole form as filled in (before or after the parent signs), with its signatures and the office-use part
function viewAccident(ctx, a, done) {
  const dlg = ctx.dlg, signed = !!a.signed_at;
  const sig = (label, name, img, when) => `<div style="margin:.4rem 0"><div class="small" style="font-weight:600">${esc(label)}${name ? `: ${esc(name)}` : ''}${when ? ` <span class="muted">(${esc(fmtWhen(when))})</span>` : ''}</div>
    ${img ? `<img src="${esc(img)}" alt="${esc(label)} signature" style="max-width:260px;height:auto;border:1px solid var(--line);border-radius:8px;background:#fff">` : '<span class="small muted">Not signed yet</span>'}</div>`;
  const office = officeRows(a).filter(([k]) => k !== 'Manager');
  dlg.innerHTML = `<form method="dialog" class="stack" style="min-width:min(640px,100%)">
    <h2>Accident / incident form: ${esc(a.child_name)}</h2>
    <p class="small muted">${esc(clubLabel(a.club))} · recorded by ${esc(ctx.staffName(a.reported_by))}${a.created_at ? ` on ${esc(fmtWhen(a.created_at))}` : ''}
      ${signed ? ' · <span class="pill ok">signed by the parent</span>' : ' · <span class="pill warn">waiting for the parent’s signature</span>'}
      ${a.edited_after_signing_at ? ` · <span class="pill warn">edited after the parent signed, by ${esc(ctx.staffName(a.edited_after_signing_by))} on ${esc(fmtWhen(a.edited_after_signing_at))}</span>` : ''}</p>
    ${accidentViewHTML(a)}
    ${sig('Staff / witness', signedBy(a, ctx), a.staff_signature, a.staff_signed_at)}
    ${askedText(a, ctx) ? `<p class="small muted">${askedText(a, ctx)}.</p>` : ''}
    ${witnessChanges(a).map(c => `<details class="small"><summary>${esc(ctx.staffName(c.by))} changed ${c.items.length} answer${c.items.length === 1 ? '' : 's'} when signing (${esc(fmtWhen(c.at))})</summary>
      <table class="small">${c.items.map(([q, v]) => `<tr><th style="width:34%;font-weight:600">${esc(q)}</th><td style="white-space:pre-wrap">Before: ${esc(v)}</td></tr>`).join('')}</table></details>`).join('')}
    ${!signed && linkText(a) ? `<p class="small muted">${linkText(a)}.</p>` : ''}
    ${signed ? `${a.parent_comments ? `<p class="small"><b>Parent’s comments:</b> ${esc(a.parent_comments)}</p>` : ''}${sig('Parent', a.parent_name, a.parent_signature, a.signed_at)}${a.parent_signed_online ? '<p class="small muted">Signed online, from the link emailed to them.</p>' : ''}` : ''}
    ${office.length || a.manager_name || a.manager_signature ? `<h3 style="margin:.4rem 0 0">Manager and office use</h3>
      ${office.length ? `<table class="small">${office.map(([k, v]) => `<tr><th style="width:34%;font-weight:600">${esc(k)}</th><td style="white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}</table>` : ''}
      ${sig('Manager', a.manager_name, a.manager_signature, a.manager_signed_at)}` : ''}
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      ${signed ? '<button type="button" id="avSEdit">Edit</button><button type="button" id="avOffice">Office use</button>' : '<button type="button" class="primary" id="avSign">✍️ Parent signs</button>' + (canLink(a) ? `<button type="button" id="avLink">📧 ${a.parent_link_at ? 'Email parent again' : 'Email parent to sign'}</button>` : '') + '<button type="button" id="avEdit">Edit</button>'}
      ${a.staff_signature ? '' : `<button type="button" id="avAsk">✍️ ${a.witness_asked_at ? 'Remind' : 'Ask'} staff to sign</button>`}
      <button type="button" id="avPdf">🖨 PDF</button><button type="button" id="avMail" title="Email this form to the parent, with the PDF attached">📧 Email PDF</button><button value="close">Close</button></div>
  </form>`;
  dlg.style.maxWidth = '760px';
  dlg.addEventListener('close', () => { dlg.style.maxWidth = ''; }, { once: true });
  dlg.showModal();
  dlg.querySelector('#avSign')?.addEventListener('click', () => { dlg.close(); signAccident(ctx, a, done); });
  dlg.querySelector('#avEdit')?.addEventListener('click', () => { dlg.close(); editAccident(ctx, a, done); });
  dlg.querySelector('#avOffice')?.addEventListener('click', () => { dlg.close(); editAccident(ctx, a, done); });
  dlg.querySelector('#avSEdit')?.addEventListener('click', () => { dlg.close(); editAccident(ctx, a, done, { full: true }); });
  dlg.querySelector('#avLink')?.addEventListener('click', () => { dlg.close(); emailParentToSign(ctx, a, done); });
  dlg.querySelector('#avAsk')?.addEventListener('click', () => { dlg.close(); askWitness(ctx, a, done); });
  dlg.querySelector('#avMail').onclick = () => { dlg.close(); emailAccident(ctx, a); };
  dlg.querySelector('#avPdf').onclick = async () => { const doc = await accidentPdf(a, ctx); window.open(doc.output('bloburl'), '_blank'); };
}

function signAccident(ctx, a, done) {
  const dlg = ctx.dlg;
  dlg.innerHTML = `<form class="stack" style="min-width:min(640px,100%)">
    <h2>Accident form: ${esc(a.child_name)}</h2>
    <p class="small muted">${esc(clubLabel(a.club))} · recorded by ${esc(ctx.staffName(a.reported_by))}</p>
    ${accidentViewHTML(a)}
    <label>Parent / carer name<input name="parent_name" required autocomplete="off"></label>
    <label>Parent’s comments (optional)<textarea name="parent_comments" rows="2"></textarea></label>
    <label class="check"><input type="checkbox" name="ok" required> <span>I have been told about this accident and have read this report.</span></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Signature</div>
      <canvas id="sig" style="width:100%;height:180px;border:1.5px dashed var(--line);border-radius:10px;background:#fff"></canvas>
      <button type="button" id="sigClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">✍️ Sign</button><button type="button" id="sigX">Cancel</button></div>
  </form>`;
  dlg.style.maxWidth = '720px';
  dlg.addEventListener('close', () => { dlg.style.maxWidth = ''; }, { once: true });
  dlg.showModal();
  const pad2 = signaturePad(dlg.querySelector('#sig'));
  dlg.querySelector('#sigClear').onclick = () => pad2.clear();
  dlg.querySelector('#sigX').onclick = () => dlg.close();
  const form = dlg.querySelector('form');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (pad2.isEmpty()) { form.querySelector('.msgs').innerHTML = '<div class="msg bad">Please sign in the box.</div>'; return; }
    const { error } = await sb.from('accident_reports').update({
      parent_name: form.querySelector('[name=parent_name]').value.trim(), parent_signature: pad2.toDataURL(), witnessed_by: ctx.me?.id || null,
      parent_comments: form.querySelector('[name=parent_comments]').value.trim() || null,
    }).eq('id', a.id);
    if (error) { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
    dlg.close();
    toast('Signed ✓ Thank you');
    done();
  };
}

// ── Signed PDF ──
const PINK = [237, 0, 140], PURPLE = [125, 76, 158], INK = [44, 44, 44], GREY = [107, 104, 112];

export async function accidentPdf(a, ctx, deps = {}) {
  const JsPDF = deps.JsPDF || await loadJsPDF();
  const logo = deps.logo || await imageData(new URL('../shared/brand/fun-fest-logo.png', import.meta.url).href);
  const club = CLUBS[a.club] || Object.values(CLUBS)[0] || {};
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const L = 18, R = 192, LW = 58, BOTTOM = 278;
  const footer = () => { doc.setFontSize(8); doc.setTextColor(...GREY); doc.text(`${club.company || ''} · Company Registration Number ${club.companyNo || ''}`, 105, 288, { align: 'center' }); };
  doc.addImage(logo, 'PNG', L, 10, 30, 22);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...PINK);
  doc.text('Accident / Incident / Near Miss Form', L + 36, 19);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...INK);
  doc.text(`${club.name || ''} · ${club.premises || ''}`, L + 36, 25);
  doc.text(`Ofsted Registration No: ${club.ofsted || ''}`, L + 36, 30);
  doc.setDrawColor(...PINK); doc.setLineWidth(0.5); doc.line(L, 36, R, 36);
  let y = 45;
  const room = h => { if (y + h > BOTTOM) { footer(); doc.addPage(); y = 20; } };
  const table = rows => {
    for (const [k, v] of rows) {
      doc.setFontSize(10.5);
      const val = doc.splitTextToSize(String(v || '—'), R - L - LW);
      const key = doc.splitTextToSize(k, LW - 4);
      const h = Math.max(val.length, key.length) * 5 + 2.5;
      room(h);
      doc.setDrawColor(231, 227, 236); doc.setLineWidth(0.2); doc.line(L, y - 4, R, y - 4);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...GREY); doc.text(key, L, y);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...INK); doc.text(val, L + LW, y);
      y += h;
    }
  };
  const heading = t => { room(14); y += 4; doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...PURPLE); doc.text(t, L, y); y += 7; };
  const signature = (label, name, img, when) => {
    room(44);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...INK);
    doc.text(`${label}: ${(name || '').toUpperCase()}`, L, y);
    doc.text(`Date: ${when ? fmtWhen(when) : ''}`, L + 95, y); y += 4;
    if (img) doc.addImage(img, 'PNG', L, y, 80, 28);
    doc.setDrawColor(...GREY); doc.line(L, y + 29, L + 80, y + 29);
    y += 36;
  };
  doc.setFontSize(9.5); doc.setTextColor(...GREY);
  doc.text(`Form date: ${fmtWhen(a.created_at || a.occurred_at)} · Recorded by ${ctx.staffName(a.reported_by)}`, L, y); y += 8;
  table(accidentRows({ ...a, child_name: String(a.child_name || '').toUpperCase() }));
  const marks = cleanMarks(a.body_map);
  if (marks.length) {
    const pics = deps.bodyMap || await bodyMapPngs(marks).catch(() => []);
    heading(`Body map (${marks.length} area${marks.length === 1 ? '' : 's'} marked)`);
    for (const p of pics) {
      const w = 120, h = w * p.h / p.w;
      room(h + 14);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...GREY); doc.text(p.title, L, y); y += 2;
      doc.addImage(p.png, 'PNG', L, y, w, h); y += h + 4;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      p.parts.forEach((t, i) => doc.text(t, L + w * (i + 0.5) / p.parts.length, y, { align: 'center' }));
      y += 7;
    }
  }
  heading('Staff / witness');
  signature('Staff / witness', signedBy(a, ctx), a.staff_signature, a.staff_signed_at);
  heading('Parent / carer');
  room(16);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...INK);
  doc.text('I have been told about this accident / incident and have read this report.', L, y); y += 6;
  if (a.parent_comments) { const c = doc.splitTextToSize(`Parent’s comments: ${a.parent_comments}`, R - L); room(c.length * 5 + 2); doc.text(c, L, y); y += c.length * 5 + 2; }
  signature('Parent', a.parent_name, a.parent_signature, a.signed_at);
  if (a.witnessed_by) { room(8); doc.setFontSize(9.5); doc.setTextColor(...GREY); doc.text(`Signed in the presence of ${ctx.staffName(a.witnessed_by)}`, L, y); y += 8; }
  if (a.parent_signed_online) { room(8); doc.setFontSize(9.5); doc.setTextColor(...GREY); doc.text('Signed online, from the private link emailed to the parent', L, y); y += 8; }
  if (a.edited_after_signing_at) { room(8); doc.setFontSize(9.5); doc.setTextColor(...PINK); doc.text(`Edited after the parent signed, by ${ctx.staffName(a.edited_after_signing_by)} on ${fmtWhen(a.edited_after_signing_at)}`, L, y); y += 8; }
  heading('Manager and office use');
  table(officeRows(a).filter(([k]) => k !== 'Manager'));
  y += 4;
  signature('Manager', a.manager_name, a.manager_signature, a.manager_signed_at);
  footer();
  return doc;
}

// ═════════════════ Register ═════════════════

const reg = { club: '', day: isoDay(), autoNext: true, skipped: null, q: '' };   // q: name search   // autoNext: on opening, jump to the next day with bookings
remember('register', () => (reg.club ? { club: reg.club, day: reg.day, autoNext: reg.autoNext, skipped: reg.skipped } : undefined), v => Object.assign(reg, v), { daily: true });
let alertTimer = null;   // draws the register again when the next “not arrived” time comes
const cache = {};   // `${club}|${day}` → { at, kids }

// Bookings come from the database, which the daily 5am job (and "Refresh bookings") fills from the website
async function bookedChildren(club, day, force) {
  const k = `${club}|${day}`;
  if (force) await refreshFromWebsite(club);
  else if (cache[k] && Date.now() - cache[k].at < 5 * 60000) return cache[k].kids;
  const { data: lines, error } = await sb.from('booking_lines').select('*').eq('site', club).eq('day', day).eq('refunded', false);
  if (error) throw new Error(error.message);
  const ids = [...new Set((lines || []).map(l => l.order_id))];
  const { data: ords, error: e2 } = ids.length
    ? await sb.from('recon_orders').select('order_id,number,status,parent,phone,email').eq('site', club).in('order_id', ids)
    : { data: [] };
  if (e2) throw new Error(e2.message);
  // shape them like website orders so the same counting rules apply
  const orders = (ords || []).map(o => ({
    id: o.order_id, number: o.number, status: o.status,
    billing: { first_name: o.parent || '', last_name: '', phone: o.phone || '', email: o.email || '' },
    line_items: lines.filter(l => l.order_id === o.order_id).map(l => ({
      id: l.line_id, name: l.activity,
      meta_data: [['Date', l.day], ['Child', l.child], ['_child_id', l.child_id], ['Timeslot', l.slot], ['Timetable', l.timetable], ['_child_social_worker', l.social_worker]]
        .filter(([, v]) => v).map(([key, value]) => ({ key, value })),
    })),
  }));
  const kids = childrenOnDay(orders, day);
  cache[k] = { at: Date.now(), kids };
  return kids;
}

// The first day after `day` with any live booking at this club (null if none)
async function nextBookedDay(club, day) {
  const { data: lines } = await sb.from('booking_lines').select('day,order_id').eq('site', club).gt('day', day).eq('refunded', false).order('day').limit(300);
  if (!lines?.length) return null;
  const { data: ords } = await sb.from('recon_orders').select('order_id,status').eq('site', club).in('order_id', [...new Set(lines.map(l => l.order_id))]);
  const live = new Set((ords || []).filter(o => !['cancelled', 'refunded', 'failed', 'trash', 'pending'].includes(o.status)).map(o => o.order_id));
  return lines.find(l => live.has(l.order_id))?.day || null;
}

// The first opening day after `day` is exported for the rota
export { nextBookedDay };

// "Refresh bookings": fetch orders changed on the website in the last 3 days into the database
async function refreshFromWebsite(club) {
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await sb.rpc('recon_sync_woo_page', { p_site: club, p_page: page, p_after: since });
    if (error) throw new Error(error.message);
    if (page >= data.pages || !data.saved) break;
  }
  Object.keys(cache).forEach(x => { if (x.startsWith(club + '|')) delete cache[x]; });
}

export async function attendancePane(box, ctx, force = false) {
  if (!CLUB_OPTIONS.length) { box.innerHTML = '<div class="card msg warn">Add your club first: <b>Setup</b> tab.</div>'; return; }
  const club = defaultClub(CLUB_OPTIONS.map(([k]) => k));   // the club picked in the header
  if (club !== reg.club) { reg.club = club; reg.autoNext = true; reg.skipped = null; reg.day = isoDay(); }
  const head = `
    <div class="card">
      <div class="toolbar">
        <label>Day<span class="daynav"><button type="button" id="rgPrev" title="Previous day" aria-label="Previous day">‹</button><input type="date" id="rgDay" value="${reg.day}"><button type="button" id="rgNext" title="Next day" aria-label="Next day">›</button></span></label>
        ${reg.day !== isoDay() ? '<button type="button" id="rgToday">Today</button>' : ''}
        <button id="rgReload">↻ Refresh bookings</button>
      </div>
      <div id="rgBody"><p class="muted">Loading bookings…</p></div>
    </div>`;
  box.innerHTML = head;
  const pick = () => { reg.autoNext = false; reg.skipped = null; };
  box.querySelector('#rgDay').onchange = (e) => { pick(); reg.day = e.target.value || isoDay(); attendancePane(box, ctx); };
  const step = n => { pick(); const [y, m, d] = reg.day.split('-').map(Number); reg.day = isoDay(new Date(y, m - 1, d + n)); attendancePane(box, ctx); };
  box.querySelector('#rgPrev').onclick = () => step(-1);
  box.querySelector('#rgNext').onclick = () => step(1);
  box.querySelector('#rgToday')?.addEventListener('click', () => { pick(); reg.day = isoDay(); attendancePane(box, ctx); });
  box.querySelector('#rgReload').onclick = () => attendancePane(box, ctx, true);
  const body = box.querySelector('#rgBody');
  let kids, att;
  try {
    let cds, plan;
    [kids, { data: att }, { data: cds }, { data: plan }] = await Promise.all([
      bookedChildren(reg.club, reg.day, force),
      sb.from('attendance').select('*').eq('club', reg.club).eq('day', reg.day),
      sb.from('child_details').select('child_key,child_name,date_of_birth,medical_notes,send_notes,medical_source,send_source').eq('club', reg.club),
      sb.from('key_people_plan').select('age_group,staff_id,staff_name').eq('club', reg.club).eq('day', reg.day),
    ]);
    reg.keyPlan = new Map((plan || []).map(p => [p.age_group, { id: p.staff_id || '', name: p.staff_name }]));   // chosen on the rota (migration 100)
    reg.details = new Map((cds || []).map(c => [c.child_key, c]));   // children's DOB / medical / SEND notes (migration 074)
  } catch (e) { body.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; return; }
  // opening on a day with no bookings: show the next day that has some
  if (!kids.length && reg.autoNext) {
    reg.autoNext = false;
    const next = await nextBookedDay(reg.club, reg.day).catch(() => null);
    if (next) { reg.skipped = reg.day; reg.day = next; return attendancePane(box, ctx); }
  }
  const A = Object.fromEntries((att || []).map(r => [r.child_key, r]));
  // SEND bookings: a SEND button for children on an order flagged by the website (admin/send.js)
  const send = await loadSendRequests(reg.club).catch(() => new Map());
  const sendFor = k => (k.orders || []).map(n => send.get(`${reg.club}|${String(n).replace(/^#/, '')}`)).find(Boolean)
    || forChild(send.values(), k.parent?.email, k.name);   // the child's SEND details from another of their orders
  const arrived = kids.filter(k => A[k.key]?.arrived_at).length;
  const absent = kids.filter(k => A[k.key]?.absent_at && !A[k.key]?.arrived_at).length;
  const left = kids.filter(k => A[k.key]?.departed_at).length;
  const outNow = kids.filter(k => A[k.key]?.arrived_at && !A[k.key]?.departed_at && A[k.key]?.out_at).length;   // out for now (migration 071)
  const notIn = notArrivedBySession(kids, A);   // not arrived yet, split into morning (AM) and afternoon (PM)
  // Sections (attendanceGroups in shared/checkin.js): still to come (all day and morning, then afternoon only), then
  // out for now, arrived and at the club, checked out (own heading), then absent. Names sorted by surname.
  const surname = n => { const w = String(n || '').trim().split(/\s+/); return `${w[w.length - 1]} ${w.slice(0, -1).join(' ')}`.toLowerCase(); };
  const bySurname = (a, b) => surname(a.name).localeCompare(surname(b.name));
  const groups = attendanceGroups(kids, A, bySurname);
  const label = { AM: 'All day and morning (AM): still to arrive', PM: 'Afternoon only (PM): still to arrive', Out: 'Out for now: coming back (e.g. a doctor’s appointment)', Here: 'Arrived: at the club now', Gone: 'Checked out: gone home (in the order they left)', Absent: 'Absent' };
  const sessionOf = { 'All day': 'AM + PM', AM: 'AM', PM: 'PM', Day: '' };
  // children in each session: all-day children count in both (a booking with no slot too)
  const inAM = kids.filter(k => k.session !== 'PM').length, inPM = kids.filter(k => k.session !== 'AM').length;
  const sessions = `<span class="small" style="font-weight:normal"> · Morning (AM): <b>${inAM}</b> · Afternoon (PM): <b>${inPM}</b></span>`;
  // Not arrived by the alert time, or absent with no reason known (migration 099, shared/register.js)
  const times = alertTimes(org.details), chase = followUps(kids, A, reg.day, times), chaseKeys = new Set([...chase.late, ...chase.noReason].map(k => k.key));
  const planned = k => reg.keyPlan?.get(ageGroup(k.ageGroup)) || null;
  const noKey = kids.filter(k => !keyPersonOf(A[k.key], planned(k))).length;
  const chaseRow = (k, why) => { const calls = A[k.key]?.absence_calls || []; return `<li><b>${esc(k.name)}</b> <span class="small">${esc(why)}${calls.length ? ` · ${esc(callText(calls[calls.length - 1]))}` : ''}</span> <button type="button" class="small" data-call="${esc(k.key)}">📞 Follow up</button></li>`; };
  const chaseBox = chaseKeys.size ? `<div class="msg warn chase"><b>⏰ Follow up: ${chaseKeys.size} ${chaseKeys.size === 1 ? 'child' : 'children'}</b>
    <ul>${chase.late.map(k => chaseRow(k, reg.day < isoDay() ? 'never marked arrived or absent' : `not arrived (due by ${k.session === 'PM' ? times.pm : times.am})`)).join('')}${chase.noReason.map(k => chaseRow(k, 'absent, no reason yet')).join('')}</ul></div>` : '';
  clearTimeout(alertTimer);
  const wait = reg.day === isoDay() ? nextAlertIn(times) : null;
  const flag = () => { if (!body.isConnected) return; if (ctx.dlg.open || document.activeElement?.id === 'attQ') { alertTimer = setTimeout(flag, 30000); return; } attendancePane(box, ctx); };
  if (wait) alertTimer = setTimeout(flag, wait);
  const skippedNote = reg.skipped ? `<p class="msg info small">No bookings on ${esc(new Date(reg.skipped + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))}, so showing the next booked day: <b>${esc(new Date(reg.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</b>.</p>` : '';
  body.innerHTML = skippedNote + (kids.length ? `${chaseBox}
    <div class="stats">
      <div class="stat click" data-stat="all" title="Click for the list. Booked: all children; AM = all-day and morning children, PM = all-day and afternoon children"><div class="v">${kids.length} <span class="muted" style="font-size:.6em">(${inAM} AM · ${inPM} PM)</span></div><div class="k">Booked</div></div>
      <div class="stat click" data-stat="Here" title="Click for the list"><div class="v">${arrived - left - outNow}</div><div class="k">Here now</div></div>
      ${outNow ? `<div class="stat click" data-stat="Out" title="Click for the list"><div class="v">${outNow}</div><div class="k">Out for now</div></div>` : ''}
      <div class="stat click" data-stat="notin" title="Click for the list. Not arrived yet: all-day and morning children (AM), afternoon-only children (PM)"><div class="v">${notIn.am}<span class="muted" style="font-size:.6em"> AM</span> · ${notIn.pm}<span class="muted" style="font-size:.6em"> PM</span></div><div class="k">Not arrived (${notIn.total})</div></div>
      <div class="stat click" data-stat="Absent" title="Click for the list"><div class="v">${absent}</div><div class="k">Absent</div></div>
      <div class="stat click" data-stat="Gone" title="Click for the list"><div class="v">${left}</div><div class="k">Checked out</div></div>
      ${kids.some(k => hasMedical(reg.details, k)) ? `<div class="stat medical click" data-stat="medical" title="Click for the list"><div class="v">${kids.filter(k => hasMedical(reg.details, k)).length}</div><div class="k">⚕ Medical needs</div></div>` : ''}
      ${kids.some(k => sendFor(k)) ? `<div class="stat needs click" data-stat="send" title="Click for the list"><div class="v">${kids.filter(k => sendFor(k)).length}</div><div class="k">⚠ SEND / allergy needs</div></div>` : ''}
    </div>
    <div class="toolbar"><label>Search<input type="search" id="attQ" value="${esc(reg.q)}" placeholder="first name or surname"></label>
      <button type="button" class="primary" id="attScan" title="Scan a child’s check-in code with the camera">📷 Scan</button>
      <button type="button" id="attCodes" title="Email the Important Information email, with their QR check-in code, to parents of children booked on this day who haven’t had it">✉ Email Important Information</button>
      <button type="button" id="attKeys" class="${noKey ? 'warn' : ''}" title="Choose each child’s key person for this day (Ofsted)">👤 Key people${noKey ? ` (${noKey} to choose)` : ''}</button>
      <button type="button" id="attPrint" title="The paper backup, or this day’s register as a PDF">🖨 Print register</button></div>
    ${groups.map(([g, list], i) => `<section class="att-group att-${g.toLowerCase()}" data-group="${g}">
      <h3 class="att-h">${label[g]} <span class="small muted">(${list.length})</span>${i === 0 ? sessions : ''}</h3>
      <div class="table-wrap"><table>
        <tr><th>Child</th><th>Age group</th><th>Activities</th><th>Arrived</th><th>Checkout</th><th></th></tr>
        ${list.map(k => { const r = A[k.key] || {}, sr = sendFor(k), med = hasMedical(reg.details, k); return `<tr data-name="${esc(k.name.toLowerCase())}"${sr ? ' class="needs"' : med ? ' class="medical"' : ''}>
          <td>${sendNameLink(sr, k.name)}${healthPills(reg.details?.get(k.key), k.key)}${k.socialWorker ? ' <span class="pill warn">social worker</span>' : ''}${g !== 'PM' && sessionOf[k.session] ? ` <span class="pill${k.session === 'All day' ? ' info' : ''}">${sessionOf[k.session]}</span>` : ''}${keyPersonOf(r, planned(k)) ? `<div class="small muted">👤 ${esc(keyPersonOf(r, planned(k)).name)}</div>` : ''}</td>
          <td class="small">${esc(k.ageGroup)}</td>
          <td class="small">${k.activities.map(esc).join('<br>')}</td>
          <td>${r.arrived_at ? `<button class="small" data-unarr="${esc(k.key)}">✅ ${hm(r.arrived_at)}${r.arrival_signature ? ' ✍️' : ''}${r.dropped_off_by ? `<div class="muted">${esc(r.dropped_off_by)}</div>` : ''}</button>${fixText(r, 'arrived') ? `<div class="small muted">✏ ${esc(fixText(r, 'arrived'))}</div>` : ''}${outsText(r).filter((_, i, a) => !r.out_at || i < a.length - 1).map(t => `<div class="small muted">↔ ${esc(t)}</div>`).join('')}${r.medicine_in_at ? `<div class="small">${r.medicine_returned_at ? `<span class="muted">💊 ${esc(r.medicine)} · given back</span>` : `<span class="pill med" title="Handed in at drop-off: give it back at collection">💊 ${esc(r.medicine)}</span>`}</div>` : ''}`
            : r.absent_at ? `<button class="small" data-abs="${esc(k.key)}" title="Change or undo">🚫 Absent${r.absent_note ? `<div class="muted">${esc(r.absent_note)}</div>` : ''}</button>${(r.absence_calls || []).map(c => `<div class="small muted">📞 ${esc(callText(c))}</div>`).join('')}`
            : `<button class="primary small" data-arr="${esc(k.key)}">Arrived</button> <button class="small" data-abs="${esc(k.key)}">Absent</button> <button class="small" data-call="${esc(k.key)}" title="Not here yet: log who you called and what they said">📞 Follow up</button>${(r.absence_calls || []).map(c => `<div class="small muted">📞 ${esc(callText(c))}</div>`).join('')}`}</td>
          <td>${r.absent_at && !r.arrived_at ? '' : r.departed_at ? `<button class="small" data-undep="${esc(k.key)}">✅ ${hm(r.departed_at)}${r.departure_signature ? ' ✍️' : ''}${r.collected_by ? `<div class="muted">${esc(r.collected_by)}</div>` : ''}</button>${fixText(r, 'departed') ? `<div class="small muted">✏ ${esc(fixText(r, 'departed'))}</div>` : ''}`
            : r.out_at ? `<div class="small"><span class="pill warn">⏸ ${esc(outsText(r).slice(-1)[0])}</span>${r.out_by ? `<div class="muted">with ${esc(r.out_by)}</div>` : ''}</div>
                <button class="primary small" data-back="${esc(k.key)}">▶ Back</button> <button class="small" data-dep="${esc(k.key)}" title="Not coming back today">Checkout</button>`
            : `<button class="small" data-dep="${esc(k.key)}" ${r.arrived_at ? '' : 'disabled'}>Checkout</button>${r.arrived_at ? ` <button class="small" data-out="${esc(k.key)}" title="Leaving for a while and coming back (e.g. a doctor’s appointment)">⏸ Out for now</button>` : ''}`}</td>
          <td><div class="actions">${r.arrived_at || r.absent_at ? `<button class="small" data-undo="${esc(k.key)}" title="Marked by mistake: clear ${r.arrived_at ? 'arrived (and departed)' : 'absent'} and put ${esc(k.name)} back in the list">↩ Undo</button>` : ''}${lateMinutes(r.departed_at, lateRules(org.details).closing) ? `<button class="small warn" data-late="${esc(k.key)}" title="Collected after closing: email the late collection fee">💷 Late fee (${lateMinutes(r.departed_at, lateRules(org.details).closing)} min)</button>` : ''}<button class="small" data-par="${esc(k.key)}" title="Parents, emergency contacts and the collection password">👪 Parents</button><button class="small" data-cmt="${esc(k.key)}" title="Notes on ${esc(k.name)}'s day, e.g. Parent was called">💬 Comments${(r.comments || []).length ? ` (${r.comments.length})` : ''}</button></div>${(r.comments || []).length ? `<div class="small muted">💬 ${esc(r.comments[r.comments.length - 1].text.length > 60 ? `${r.comments[r.comments.length - 1].text.slice(0, 60)}…` : r.comments[r.comments.length - 1].text)}</div>` : ''}</td></tr>`; }).join('')}
      </table></div></section>`).join('')}
    <p class="muted" id="attNone" hidden>No child matches that name.</p>` : `<p class="muted">No children booked at ${esc(clubLabel(reg.club))} on ${esc(reg.day)}.</p>`);

  const kid = key => kids.find(k => k.key === key);
  // search by first name or surname: hides the other children (and groups left empty)
  const search = () => {
    const q = reg.q.trim().toLowerCase();
    let any = false;
    body.querySelectorAll('section[data-group]').forEach(sec => {
      let n = 0;
      sec.querySelectorAll('tr[data-name]').forEach(tr => { const hit = !q || tr.dataset.name.split(/\s+/).some(w => w.startsWith(q)) || tr.dataset.name.includes(q); tr.hidden = !hit; if (hit) n++; });
      sec.hidden = !n; if (n) any = true;
    });
    const none = body.querySelector('#attNone'); if (none) none.hidden = any || !q;
  };
  const qBox = body.querySelector('#attQ');
  if (qBox) { qBox.oninput = () => { reg.q = qBox.value; search(); }; search(); }
  const save = async (k, patch) => {
    const { error } = await sb.from('attendance').upsert({ club: reg.club, day: reg.day, child_key: k.key, child_name: k.name, order_numbers: k.orders.join(', '), ...patch }, { onConflict: 'club,day,child_key' });
    if (error) toast(error.message, 6000);
    attendancePane(box, ctx);
  };
  // 📞 Follow up / Absent: who was contacted, what they said, and marking the child absent (or not)
  const follow = (key, absent) => { const k = kid(key); callDialog(ctx, k, A[key], { absent, contacts: () => loadContacts(reg.club, k) }, patch => save(k, patch)); };
  body.querySelectorAll('[data-abs]').forEach(b => b.onclick = () => follow(b.dataset.abs, true));
  body.querySelectorAll('[data-call]').forEach(b => b.onclick = () => follow(b.dataset.call, false));
  const onDay = () => staffOnDay(reg.club, reg.day, ctx);
  body.querySelector('#attKeys')?.addEventListener('click', () => keyPeopleDialog(ctx, { club: reg.club, day: reg.day, kids, att: A, onDay, planned }, () => attendancePane(box, ctx)));
  body.querySelector('#attPrint')?.addEventListener('click', () => printDialog(ctx, { club: reg.club, day: reg.day, kids, att: A, details: reg.details, onDay, planned,
    sendNote: k => { const sr = sendFor(k); return sr ? String(sr.details || '').trim() || 'details not received yet' : ''; } }));
  body.querySelectorAll('[data-unarr]').forEach(b => b.onclick = () => recordDialog(ctx, kid(b.dataset.unarr), A[b.dataset.unarr], 'arrive',
    () => save(kid(b.dataset.unarr), { arrived_at: null, dropped_off_by: null, arrival_signature: null, departed_at: null, collected_by: null, departure_signature: null, out_at: null, out_by: null, out_reason: null, out_signature: null, outs: [], medicine: null, medicine_in_at: null, medicine_in_by: null, medicine_returned_at: null, medicine_returned_to: null }), () => attendancePane(box, ctx)));
  body.querySelectorAll('[data-undep]').forEach(b => b.onclick = () => recordDialog(ctx, kid(b.dataset.undep), A[b.dataset.undep], 'depart',
    () => save(kid(b.dataset.undep), { departed_at: null, collected_by: null, departure_signature: null }), () => attendancePane(box, ctx)));
  // Medicine fields to save with a sign-in / sign-out (migration 074)
  const medFields = (key, m, by, arrive) => arrive
    ? (m?.given?.[key] ? { medicine: m.given[key], medicine_in_at: new Date().toISOString(), medicine_in_by: by || null, medicine_returned_at: null, medicine_returned_to: null } : {})
    : (m?.returned?.includes(key) ? { medicine_returned_at: new Date().toISOString(), medicine_returned_to: by || null } : {});
  // Sign several children in or out together (one signature): used by the QR scan and the group checkout
  const signMany = async (chosen, arrive) => {
    const who = { name: chosen.map(k => k.name).join(' and '), parent: chosen[0].parent };
    const forms = arrive ? [] : await openAccidents(reg.club, chosen.map(k => k.name), chosen.map(k => k.key));
    signDialog(ctx, who, arrive ? 'arrive' : 'depart', async (by, sig, signForms, m) => {
      if (signForms) await signAccidentsAtCollection(ctx, forms, by, sig, signForms.comments);
      const now = new Date().toISOString();
      const rows = chosen.map(k => ({ club: reg.club, day: reg.day, child_key: k.key, child_name: k.name, order_numbers: k.orders.join(', '),
        ...(arrive ? { arrived_at: now, dropped_off_by: by || null, arrival_signature: sig, absent_at: null, absent_note: null }
          : { departed_at: now, collected_by: by || null, departure_signature: sig }), ...medFields(k.key, m, by, arrive) }));
      const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'club,day,child_key' });
      if (error) toast(error.message, 6000); else toast(`${who.name} signed ${arrive ? 'in' : 'out'}`);
      attendancePane(box, ctx);
    }, forms, { kids: chosen, notes: reg.details, due: arrive ? [] : medicineDue(chosen, A), comments: chosen.map(k => ({ name: k.name, comments: A[k.key]?.comments })) });
  };
  const stillHere = o => !!(A[o.key]?.arrived_at && !A[o.key]?.departed_at);
  const famRow = k => ({ key: k.key, name: k.name, arrived_at: A[k.key]?.arrived_at, departed_at: A[k.key]?.departed_at, absent: !!(A[k.key]?.absent_at && !A[k.key]?.arrived_at) });
  // Arrived: if other children on the same booking haven't arrived yet, offer them too (all ticked; untick to leave one)
  const toCome = o => !A[o.key]?.arrived_at && !A[o.key]?.absent_at;
  body.querySelectorAll('[data-arr]').forEach(b => b.onclick = () => {
    const k = kid(b.dataset.arr), sibs = bookingSiblings(kids, k, toCome);
    if (sibs.length) {
      return familyDialog(ctx.dlg, { title: `Arriving: ${k.name} and the other children on the same booking`, children: [k, ...sibs].map(famRow),
        onAction: (action, keys) => signMany([k, ...sibs].filter(c => keys.includes(c.key)), action === 'arrive') });
    }
    signDialog(ctx, k, 'arrive', (who, sig, _f, m) => save(k, { arrived_at: new Date().toISOString(), dropped_off_by: who || null, arrival_signature: sig, absent_at: null, absent_note: null, ...medFields(k.key, m, who, true) }), [], { kids: [k], notes: reg.details });
  });
  // Checkout: if other children on the same booking are still at the club, offer them too (all ticked; untick to leave one)
  body.querySelectorAll('[data-dep]').forEach(b => b.onclick = async () => {
    const k = kid(b.dataset.dep), sibs = bookingSiblings(kids, k, stillHere);
    if (sibs.length) {
      return familyDialog(ctx.dlg, { title: `Checkout: ${k.name} and the other children on the same booking`, children: [k, ...sibs].map(famRow),
        onAction: (action, keys) => signMany([k, ...sibs].filter(c => keys.includes(c.key)), action === 'arrive') });
    }
    const forms = await openAccidents(reg.club, [k.name], [k.key]);
    signDialog(ctx, k, 'depart', async (who, sig, signForms, m) => {
      if (signForms) await signAccidentsAtCollection(ctx, forms, who, sig, signForms.comments);
      save(k, { departed_at: new Date().toISOString(), collected_by: who || null, departure_signature: sig, ...medFields(k.key, m, who, false) });
    }, forms, { kids: [k], due: medicineDue([k], A), comments: [{ name: k.name, comments: A[k.key]?.comments }] });
  });
  // ⏸ Out for now / ▶ Back (migration 071): leaving for a while (e.g. a doctor's appointment) and coming back
  body.querySelectorAll('[data-out]').forEach(b => b.onclick = () => { const k = kid(b.dataset.out);
    outDialog(ctx.dlg, { name: k.name, mode: 'out', who: k.parent?.name || '' }, async (who, reason, sig) => save(k, outPatch({ who, reason, sig }))); });
  body.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { const k = kid(b.dataset.back), r = A[b.dataset.back] || {};
    outDialog(ctx.dlg, { name: k.name, mode: 'back', who: r.out_by || '', since: hm(r.out_at), reason: r.out_reason }, async (who, reason, sig) => save(k, backPatch(r, { who, sig }))); });
  body.querySelectorAll('[data-cd]').forEach(b => b.onclick = async () => {
    const { childDetailsDialog } = await import('./childdetails.js');
    const k = kid(b.dataset.cd);
    childDetailsDialog(ctx, { club: reg.club, key: k.key, name: k.name }, () => attendancePane(box, ctx));
  });
  // A summary count opens the list of those children (Here now, Absent, …)
  const groupOf = Object.fromEntries(groups);
  const statLists = {
    all: ['Booked', [...kids].sort(bySurname)], Here: ['Here now', groupOf.Here || []], Out: ['Out for now', groupOf.Out || []],
    notin: ['Not arrived', [...(groupOf.AM || []), ...(groupOf.PM || [])]], Absent: ['Absent', groupOf.Absent || []], Gone: ['Checked out', groupOf.Gone || []],
    medical: ['⚕ Medical needs', kids.filter(k => hasMedical(reg.details, k)).sort(bySurname)], send: ['⚠ SEND / allergy needs', kids.filter(k => sendFor(k)).sort(bySurname)],
  };
  body.querySelectorAll('[data-stat]').forEach(el => el.onclick = () => { const [title, list] = statLists[el.dataset.stat] || []; if (title) statListDialog(ctx, title, list, A, reg.details); });
  body.querySelectorAll('[data-par]').forEach(b => b.onclick = () => parentDialog(ctx, reg.club, kid(b.dataset.par), () => codeDialog(ctx, reg.club, kid(b.dataset.par), kids)));
  body.querySelectorAll('[data-cmt]').forEach(b => b.onclick = () => commentsDialog(ctx, kid(b.dataset.cmt), A[b.dataset.cmt],
    list => save(kid(b.dataset.cmt), { comments: list })));
  body.querySelectorAll('[data-late]').forEach(b => b.onclick = () => lateFeeDialog(ctx, reg.club, reg.day, kid(b.dataset.late), A[b.dataset.late]));
  // QR check-in (admin/checkin.js): one code per family. A scan pops up the family's children booked that day; signing
  // them in or out uses the same signature step and saves the same way as tapping Arrived / Departed.
  body.querySelector('#attCodes')?.addEventListener('click', () => emailCodes(ctx, reg.club, kids));
  body.querySelector('#attScan')?.addEventListener('click', () => {
    if (reg.day !== isoDay() && !window.confirm(`You’re looking at ${reg.day}, not today. Scan children in for that day?`)) return; // eslint-disable-line no-alert
    scanDialog(ctx, reg.club, kids, (list, parent) => familyDialog(ctx.dlg, {
      title: list.length > 1 ? `${parent || 'Family'}: ${list.length} children` : list[0].name,
      children: list.map(famRow),
      onAction: (action, keys) => signMany(list.filter(k => keys.includes(k.key)), action === 'arrive'),
    }));
  });
  if (send.size) bindSendButtons(body, ctx.dlg, send, () => attendancePane(box, ctx));
  // ↩ Undo: marked arrived or absent by mistake → back to the list still to come
  body.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => {
    const k = kid(b.dataset.undo), r = A[b.dataset.undo] || {};
    if (!window.confirm(`Undo ${r.arrived_at ? `“arrived”${r.departed_at ? ' and “departed”' : ''}` : '“absent”'} for ${k.name}? Any signature taken is removed.`)) return; // eslint-disable-line no-alert
    save(k, { arrived_at: null, dropped_off_by: null, arrival_signature: null, departed_at: null, collected_by: null, departure_signature: null, absent_at: null, absent_note: null, out_at: null, out_by: null, out_reason: null, out_signature: null, outs: [], medicine: null, medicine_in_at: null, medicine_in_by: null, medicine_returned_at: null, medicine_returned_to: null });
  });
}

/** Under a highlighted child: the needs / allergies typed in on their SEND record (first line), or that details are awaited. */
export function needsNote(sr) {
  if (!sr) return '';
  const d = String(sr.details || '').trim().split(/\n+/)[0];
  return `<div class="needs-note">⚠ ${d ? esc(d.length > 90 ? `${d.slice(0, 90)}…` : d) : 'SEND booking: details not received yet'}</div>`;
}
// 💷 Late fee: the "Late collection" email (Setup › Email › Templates), filled from the register, Setup › Payments
// (closing time, £ per minute) and the club's bank details (Setup › Business and clubs › Edit club); checked before sending
// 📧 Email an accident form to the parent: the PDF attached, the 'accident' template, from the club's sender.
// The parent's email comes from the child's booking that day (register key, else name).
// (none found: {}, and the address is typed)
async function parentOf(a) {
  try {
    const kids = await bookedChildren(a.club, isoDay(new Date(a.occurred_at)));
    return (kids.find(x => a.child_key && x.key === a.child_key) || findChild(kids, a.child_name))?.parent || {};
  } catch { return {}; }
}

// 📧 Email parent to sign (migration 102): a private link to app/parent/, where the parent reads this form, can comment, and
// signs. The link is made when it's sent, so the message shows LINK in its place until then.
async function emailParentToSign(ctx, a, done) {
  const dlg = ctx.dlg, c = clubsLoaded.find(x => x.slug === a.club) || {}, LINK = '[private link]';
  const from = (CLUBS[a.club]?.sendFrom || '').trim() || defaultSender();
  const parent = await parentOf(a), v = accidentEmailVars(a, parent.name);
  const until = new Date(Date.now() + 13 * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const { subject, text } = renderTemplate('accident_sign', { ...v, sign_link: LINK, until }, a.club);
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>📧 Email parent to sign: ${esc(a.child_name || '')}</h2>
    <p class="small muted">They open the form from a private link, without logging in. They can’t change it: only add comments, type their name and sign. The link works for 14 days, or until it’s signed. From ${esc(from)}.</p>
    ${a.staff_signature ? '' : '<div class="msg warn small">Staff haven’t signed this form yet and can still correct it. It’s best to ask the parent once they have.</div>'}
    ${linkText(a) ? `<div class="msg info small">${linkText(a)}. Sending again makes a new link; the old one stops working.</div>` : ''}
    <label>To<input name="to" type="email" value="${esc(parent.email || a.parent_link_email || '')}" required placeholder="the parent’s email"></label>
    <label>Subject<input name="subject" value="${esc(subject)}" required></label>
    <label>Message<textarea name="text" rows="13" style="font-family:inherit">${esc(text)}</textarea></label>
    <p class="small muted">${LINK} is replaced by the parent’s own link when you send it.</p><div class="msgs"></div>
    <div class="row"><button class="primary">✉ Send</button><button type="button" id="psX">Cancel</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('#psX').onclick = () => dlg.close();
  const form = dlg.querySelector('form'), bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form)), btn = form.querySelector('button.primary');
    if (!isEmail(f.to)) return bad('Enter the parent’s email address.');
    if (!f.text.includes(LINK)) return bad(`Please keep ${LINK} in the message: it’s where the parent’s link goes.`);
    btn.disabled = true;
    try {
      const { token } = await gmailToken(from);
      const { data: t, error } = await sb.rpc('admin_accident_parent_link', { p_form: a.id, p_email: f.to.trim() });
      if (error) throw new Error(error.message);
      const link = `${new URL('../app/parent/', location.href).href.split(/[?#]/)[0]}#${t}`;
      await sendGmail({ token, from, fromName: c.name || brand(), to: f.to.trim(), subject: f.subject, text: f.text.replaceAll(LINK, link) });
      dlg.close(); toast(`Emailed to ${f.to.trim()} to sign`, 5000); done();
    } catch (e) { btn.disabled = false; bad(`Not sent: ${e.message}`); }
  };
}

async function emailAccident(ctx, a) {
  if (!a) return;
  const dlg = ctx.dlg, c = clubsLoaded.find(x => x.slug === a.club) || {};
  const from = (CLUBS[a.club]?.sendFrom || '').trim() || defaultSender();
  const parent = await parentOf(a);
  const { subject, text } = renderTemplate('accident', accidentEmailVars(a, parent.name), a.club);
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>📧 Email the accident form: ${esc(a.child_name || '')}</h2>
    <p class="small muted">The form is attached as a PDF${a.signed_at ? ' (signed)' : ' (not signed yet)'}. From ${esc(from)}.</p>
    <label>To<input name="to" type="email" value="${esc(parent.email || '')}" required placeholder="the parent’s email"></label>
    <label>Subject<input name="subject" value="${esc(subject)}" required></label>
    <label>Message<textarea name="text" rows="12" style="font-family:inherit">${esc(text)}</textarea></label>
    <div class="row"><button class="primary">✉ Send</button><button type="button" id="amX">Cancel</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('#amX').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    if (!isEmail(f.to)) return toast('Enter the parent’s email address');
    const btn = ev.submitter; btn.disabled = true;
    try {
      const doc = await accidentPdf(a, ctx);
      const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
      const { token } = await gmailToken(from);
      await sendGmail({ token, from, fromName: c.name || brand(), to: f.to.trim(), subject: f.subject, text: f.text, pdfBytes, filename: accidentFile(a) });
      toast(`Accident form emailed to ${f.to.trim()}`); dlg.close();
    } catch (e) { btn.disabled = false; toast(e.message, 7000); }
  };
}

function lateFeeDialog(ctx, club, day, k, r) {
  const dlg = ctx.dlg, c = clubsLoaded.find(x => x.slug === club) || {};
  const vars = lateVars({ parent: k.parent?.name, child: k.name, day, departedAt: r.departed_at, rules: lateRules(org.details), club: c });
  const { subject, text } = renderTemplate('late_collection', vars, club);
  const missing = bankMissing(c), from = (CLUBS[club]?.sendFrom || '').trim() || defaultSender();
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>Late collection: ${esc(k.name)}</h2>
    <p class="small muted">Collected at ${esc(vars.time)}, ${esc(vars.minutes)} minute${vars.minutes === '1' ? '' : 's'} after closing (${esc(vars.closing_time)}): ${esc(vars.fee)}. From ${esc(from)}.</p>
    ${missing.length ? `<div class="msg warn small">Bank details missing for ${esc(c.label || club)}: ${esc(missing.join(', '))}. Add them on Setup › Business and clubs › Edit ${esc(c.label || 'club')} › Invoice details.</div>` : ''}
    <label>To<input name="to" type="email" value="${esc(k.parent?.email || '')}" required></label>
    <label>Subject<input name="subject" value="${esc(subject)}" required></label>
    <label>Message<textarea name="text" rows="18" style="font-family:inherit">${esc(text)}</textarea></label>
    <div class="row"><button class="primary" ${missing.length ? 'disabled' : ''}>✉ Send</button><button type="button" id="lfX">Cancel</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('#lfX').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    if (!isEmail(f.to)) return toast('Enter the parent’s email address');
    const btn = ev.submitter; btn.disabled = true;
    try {
      const { token } = await gmailToken(from);
      await sendGmail({ token, from, fromName: c.name || brand(), to: f.to.trim(), subject: f.subject, text: f.text });
      toast(`Late collection email sent to ${f.to.trim()}`); dlg.close();
    } catch (e) { btn.disabled = false; toast(e.message, 7000); }
  };
}

// The children behind a summary count, in a pop-up (name, age group, session, and the time / note that fits)
function statListDialog(ctx, title, list, A, details) {
  const dlg = ctx.dlg;
  const sess = { 'All day': 'AM + PM', AM: 'AM', PM: 'PM' };
  const info = k => { const r = A[k.key] || {};
    return r.absent_at ? (r.absent_note || '') : r.departed_at ? `Out ${hm(r.departed_at)}${r.collected_by ? ` · ${r.collected_by}` : ''}`
      : r.out_at ? `Out since ${hm(r.out_at)}${r.out_reason ? ` · ${r.out_reason}` : ''}` : r.arrived_at ? `In ${hm(r.arrived_at)}` : ''; };
  dlg.innerHTML = `<div class="stack" style="min-width:min(520px,100%)">
    <h2>${esc(title)} <span class="small muted">(${list.length})</span></h2>
    ${list.length ? `<div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="small">
      <tr><th>#</th><th>Child</th><th>Age group</th><th>Session</th><th></th></tr>
      ${list.map((k, i) => `<tr${hasMedical(details, k) ? ' class="medical"' : ''}><td class="muted">${i + 1}</td><td><b>${esc(k.name)}</b></td><td>${esc(k.ageGroup || '')}</td>
        <td>${esc(sess[k.session] || '')}</td><td class="muted">${esc(info(k))}</td></tr>`).join('')}
    </table></div>` : '<p class="muted">No children.</p>'}
    <form method="dialog"><button class="primary">Close</button></form>
  </div>`;
  dlg.showModal();
}

// 💬 Comments on a child's day (migration 076): earlier comments, and a new one that starts as "Parent was called"
function commentsDialog(ctx, k, r = {}, done) {
  const dlg = ctx.dlg;
  const list = Array.isArray(r.comments) ? r.comments : [];
  dlg.innerHTML = `<form class="stack" id="cmtForm" style="min-width:min(460px,100%)">
    <h2>💬 Comments: ${esc(k.name)}</h2>
    ${list.length ? `<div class="stack small">${list.map(c => `<div class="card" style="padding:.5rem .7rem"><div>${esc(c.text)}</div>
      <div class="muted">${c.at ? esc(hm(c.at)) : ''}${c.by ? ` · ${esc(c.by)}` : ''}</div></div>`).join('')}</div>` : '<p class="small muted" style="margin:0">No comments yet today.</p>'}
    <label>New comment<textarea name="text" rows="3">${esc(COMMENT_DEFAULT)}</textarea></label>
    <div class="row"><button class="primary">Save comment</button><button type="button" id="cmtClose">Close</button></div>
  </form>`;
  const f = dlg.querySelector('#cmtForm');
  dlg.querySelector('#cmtClose').onclick = () => dlg.close();
  f.onsubmit = ev => {
    ev.preventDefault();
    const text = f.text.value.trim();
    if (!text) return toast('Type a comment first');
    dlg.close();
    done(addComment(list, text, ctx.me?.name));
  };
  dlg.showModal();
  f.text.select();
}

// The child's contacts and collection password (child_contacts, migration 087), read only when the pop-up opens
async function loadContacts(club, k) {
  const cols = 'child_key,child_name,parent_email,contacts,security_word,read_at';
  const email = String(k.parent?.email || '').trim().toLowerCase();
  const [a, b] = await Promise.all([
    sb.from('child_contacts').select(cols).eq('club', club).eq('child_key', k.key),
    email ? sb.from('child_contacts').select(cols).eq('club', club).eq('parent_email', email) : { data: [] },
  ]);
  if (a.error || b.error) throw new Error((a.error || b.error).message);
  return findContacts([...a.data, ...b.data], k.key, k.name, email);
}

function parentDialog(ctx, club, k, showCode) {
  const dlg = ctx.dlg;
  const p = k.parent;
  const telLink = (n, big) => n ? `<a href="tel:${esc(n.replace(/[^\d+]/g, ''))}"${big ? ' style="font-size:1.15rem;font-weight:700"' : ' style="font-weight:700"'}>📞 ${esc(n)}</a>` : '—';
  dlg.innerHTML = `<div class="stack" style="min-width:min(460px,100%)">
    <h2>${esc(k.name)}: parents</h2>
    <div id="parHo"><p class="muted small">Loading contacts…</p></div>
    <h3 style="margin:0">Booked by</h3>
    <table class="small">
      <tr><th style="width:38%">Name</th><td>${esc(p.name || '—')}</td></tr>
      <tr><th>Phone</th><td>${telLink(p.phone, true)}</td></tr>
      <tr><th>Email</th><td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '—'}</td></tr>
      <tr><th>Booking(s)</th><td>#${k.orders.map(esc).join(', #')}</td></tr>
      ${k.socialWorker ? `<tr><th>Social worker</th><td>${esc(k.socialWorker)}</td></tr>` : ''}
    </table>
    <div class="row"><button type="button" id="parCode" title="Show, print or email the family's check-in QR code">🔳 Check-in code</button>
      <form method="dialog"><button class="primary">Close</button></form></div>
  </div>`;
  dlg.querySelector('#parCode').onclick = () => { dlg.close(); showCode?.(); };
  dlg.showModal();
  const box = dlg.querySelector('#parHo');
  loadContacts(club, k).then(c => {
    box.innerHTML = !c ? '<p class="msg warn small">No contacts or collection password from head office yet: use <b>Load now</b> on Setup › Connections › Registers.</p>'
      : `<p style="margin:0 0 .6rem">🔑 Collection password: ${c.security_word ? '<b id="parWord" style="font-size:1.25rem" aria-live="polite">••••••</b> <button type="button" class="small" id="parShow">👁 Show</button>' : '<b>none at head office</b>'}</p>
        <table class="small"><tr><th>Contact</th><th>Phone</th></tr>${c.contacts.map(x => `<tr>
          <td><b>${esc(x.name || '—')}</b>${x.relationship ? ` <span class="muted">(${esc(x.relationship)})</span>` : ''}<div class="muted">${x.kind === 'parent' ? 'Parent / guardian' : 'Emergency contact'}</div>${x.legal ? `<div class="muted">Legal responsibility: ${esc(x.legal)}</div>` : ''}</td>
          <td>${telLink(x.phone)}</td></tr>`).join('')}</table>
        <p class="small muted">From head office, read ${esc(new Date(c.read_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}.</p>`;
    // hidden (not on the page at all) until someone clicks Show; Hide, or closing the pop-up, hides it again
    const btn = box.querySelector('#parShow');
    if (btn) btn.onclick = () => {
      const word = box.querySelector('#parWord'), show = btn.textContent.includes('Show');
      word.textContent = show ? c.security_word : '••••••';
      btn.textContent = show ? '🙈 Hide' : '👁 Show';
    };
  }).catch(e => { box.innerHTML = `<p class="msg bad small">Couldn't load the contacts: ${esc(e.message)}</p>`; });
}

// Drop-off / collection: the parent (or whoever brings or collects the child) signs on the club device
// Unsigned accident forms for these children at the club (shown at collection; migration 058)
async function openAccidents(club, names, keys = []) {
  const { data, error } = await sb.from('accident_reports').select('*').eq('club', club).is('signed_at', null);
  if (error) { toast(`Couldn't check accident forms: ${error.message}`, 6000); return []; }
  return accidentsFor(data, names, keys);
}
// The collecting parent's name and signature from the sign-out step go on the forms too
async function signAccidentsAtCollection(ctx, forms, who, sig, comments) {
  if (!forms?.length || !sig) return;
  const { error } = await sb.from('accident_reports').update({ parent_name: who || null, parent_signature: sig, witnessed_by: ctx.me?.id || null, parent_comments: comments || null })
    .in('id', forms.map(a => a.id)).is('signed_at', null);
  if (error) { toast(`The accident form wasn't signed: ${error.message}`, 8000); return; }
  toast(`Accident form${forms.length === 1 ? '' : 's'} signed ✓`);
}

// done(who, signature, signForms): signForms is { comments } when accident forms were shown, read and signed, else false
// opts.kids: the children being signed in / out ({ key, name }); opts.due: medicine to give back at collection.
// done(who, signature, accidentForms, medicine) — medicine: { given: { key: details } } at drop-off.
function signDialog(ctx, k, kind, done, accidents = [], opts = {}) {
  const dlg = ctx.dlg;
  const arrive = kind === 'arrive', acc = arrive ? [] : accidents;
  // only children with medical needs (a medical note on their record) are asked about medicine at drop-off
  const kidsMed = medicineKids(opts.kids || (k.key ? [k] : []), x => opts.notes?.get(x.key)?.medical_notes), due = arrive ? [] : (opts.due || []);
  dlg.innerHTML = `<form class="stack" style="min-width:min(${acc.length ? 640 : 460}px,100%)">
    <h2>${esc(k.name)} ${arrive ? 'has arrived' : 'is going home'}</h2>
    ${arrive ? '' : commentsBlock(opts.comments || [])}
    ${accidentSignBlock(acc)}
    ${arrive && kidsMed.length ? medicineInBlock(kidsMed) : medicineOutBlock(due)}
    <label>${arrive ? 'Dropped off by' : 'Collected by'}<input name="who" value="${esc(k.parent?.name || '')}" autocomplete="off"></label>
    ${arrive ? '' : '<p class="small muted">Check the person collecting is on the child’s collection list (👪 Parents shows the contacts and collection password).</p>'}
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">${arrive ? 'Parent’s signature (drop-off)' : 'Signature of the person collecting'}</div>
      <canvas id="sgPad" class="sigpad"></canvas><button type="button" id="sgClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="primary">✍️ ${arrive ? 'Sign in' : 'Sign out'}</button>
      <button type="button" id="sgNoSig">${arrive ? 'Arrived' : 'Checkout'} without signature</button>
      <button type="button" id="sgX">Cancel</button></div></form>`;
  if (acc.length) { dlg.style.maxWidth = '720px'; dlg.addEventListener('close', () => { dlg.style.maxWidth = ''; }, { once: true }); }
  dlg.showModal();
  wireMedicineIn(dlg);
  const pad = signaturePad(dlg.querySelector('#sgPad'));
  const who = () => dlg.querySelector('[name=who]').value.trim();
  const bad = m => { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${m}</div>`; };
  // the medicine question must be answered at drop-off; medicine handed in must be given back at collection
  const med = () => {
    if (arrive) { const r = kidsMed.length ? readMedicineIn(dlg, kidsMed) : { ok: true, given: {} }; if (!r.ok) { bad(esc(r.error)); return null; } return r; }
    if (!medicineOutOk(dlg)) { bad('Please give back the medicine and tick the box.'); return null; }
    return { returned: due.map(m => m.key) };
  };
  dlg.querySelector('#sgClear').onclick = () => pad.clear();
  dlg.querySelector('#sgX').onclick = () => dlg.close();
  dlg.querySelector('#sgNoSig').onclick = () => {
    if (acc.length && !window.confirm('Sign out without a signature? The accident form stays unsigned (sign it later on Dashboard › Accident forms).')) return; // eslint-disable-line no-alert
    const m = med(); if (!m) return;
    dlg.close(); done(who(), null, false, m);
  };
  dlg.querySelector('form').onsubmit = (ev) => {
    ev.preventDefault();
    if (acc.length && !who()) return bad('Please type the name of the person collecting (it goes on the accident form).');
    if (acc.length && !dlg.querySelector('[name=accOk]').checked) return bad('Please tick to confirm the accident form has been read.');
    const m = med(); if (!m) return;
    if (pad.isEmpty()) return bad('Please sign in the box (or use “without signature”).');
    const sig = pad.toDataURL();
    const comments = dlg.querySelector('[name=accComments]')?.value.trim() || '';
    dlg.close();
    done(who(), sig, acc.length > 0 ? { comments } : false, m);
  };
}

// What was recorded at drop-off / collection, with the signature; undo from here
function recordDialog(ctx, k, r, kind, undo, changed) {
  const dlg = ctx.dlg;
  const arrive = kind === 'arrive';
  const sig = arrive ? r.arrival_signature : r.departure_signature;
  const who = arrive ? r.dropped_off_by : r.collected_by;
  dlg.innerHTML = `<div class="stack" style="min-width:min(420px,100%)">
    <h2>${esc(k.name)}: ${arrive ? 'arrived' : 'went home'} ${hm(arrive ? r.arrived_at : r.departed_at)}</h2>
    <p>${arrive ? 'Dropped off by' : 'Collected by'}: <b>${esc(who || '—')}</b></p>
    ${sig ? `<img src="${sig}" alt="Signature" style="max-width:100%;border:1px solid var(--line);border-radius:8px;background:#fff">` : '<p class="muted">No signature.</p>'}
    ${fixText(r, arrive ? 'arrived' : 'departed') ? `<p class="small muted">✏ Time ${esc(fixText(r, arrive ? 'arrived' : 'departed'))}</p>` : ''}
    <div id="rdFixBox"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button type="button" id="rdFix">✏ Correct the time</button>
      <button type="button" id="rdUndo" class="danger">Undo ${arrive ? 'arrival' : 'departure'}</button>
      <button type="button" id="rdX" class="primary">Close</button></div></div>`;
  dlg.showModal();
  dlg.querySelector('#rdX').onclick = () => dlg.close();
  dlg.querySelector('#rdFix').onclick = ev => { ev.target.hidden = true;
    fixTimeForm(dlg.querySelector('#rdFixBox'), { club: reg.club, day: reg.day, k, arrive, time: hm(arrive ? r.arrived_at : r.departed_at) }, () => { dlg.close(); changed?.(); }); };
  dlg.querySelector('#rdUndo').onclick = () => {
    if (!window.confirm(`Undo ${k.name}'s ${arrive ? 'arrival (and departure)' : 'departure'}? The signature is removed too.`)) return; // eslint-disable-line no-alert
    dlg.close();
    undo();
  };
}
