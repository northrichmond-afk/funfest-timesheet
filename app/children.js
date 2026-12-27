// Staff app › Children: today's totals for the staff member's club, a 📷 Scan button to check children in and out
// with their QR code (migration 047), and the day's register (migration 051): every child booked, their status, a
// SEND / allergy highlight, and Sign in / Sign out by tapping. Only for roles with the Children permission.
// A code is one per family: the scan pops up that family's children booked today, to sign in or out (one or all).
// Signing in / out asks the same things as the admin register: who dropped off / is collecting, and a signature.
import { remember } from '../shared/keep.js';
import { sb, rpc } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { openScanner } from '../shared/scanner.js';
import { parseScan, outsText, bookingSiblings, commentsBlock } from '../shared/checkin.js';
import { alertTimes, followUps } from '../shared/register.js';
import { outDialog } from '../shared/outdialog.js';
import { medicineInBlock, wireMedicineIn, readMedicineIn, medicineOutBlock, medicineOutOk, medicineKids } from '../shared/medicine.js';
import { signaturePad } from '../shared/signature.js';
import { familyDialog } from '../shared/familydialog.js';
import { accidentSignBlock } from '../shared/accidents.js';
import { org, loadOrg } from '../shared/org.js';

const hm = ts => (ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
let club = '';
let day = '';   // '' = today; another day only while Setup's testing switch is on (or for admins)
remember('children', () => ({ club, day }), v => { ({ club, day } = v); }, { daily: true });
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const pDay = () => (day && day !== todayISO() ? day : null);

/** The clubs this person can see children at: admins every club; everyone else only the club they're on shift at
 *  right now (my_onshift_club_slugs, migration 069; the database checks it too). */
export async function staffClubs(me) {
  const [{ data: clubs }, onShift] = await Promise.all([
    sb.from('clubs').select('slug,label,name,sort,active').order('sort').order('name'),
    me.role === 'admin' ? Promise.resolve(null) : rpc('my_onshift_club_slugs').catch(() => []),
  ]);
  const ok = onShift ? new Set(onShift) : null;
  return (clubs || []).filter(c => c.active !== false && (!ok || ok.has(c.slug))).map(c => ({ slug: c.slug, label: c.label || c.name }));
}

export async function renderChildren(pane, me, dlg) {
  const clubs = await staffClubs(me).catch(() => []);
  if (!clubs.length) {
    pane.innerHTML = `<div class="card stack"><h2>Children</h2>
      <div class="msg info">🔒 The children’s register can only be seen while you’re on shift. Start your shift at your club on the <b>Today</b> tab, then come back here.</div></div>`;
    return;
  }
  if (!clubs.some(c => c.slug === club)) club = clubs[0].slug;
  if (!org.id) await loadOrg(sb).catch(() => {});
  const anyDay = me.role === 'admin' || org.details?.staffScanAnyDay === true;
  if (!anyDay) day = '';
  const shown = day || todayISO();
  const today = new Date(shown + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  pane.innerHTML = `<div class="card">
    ${clubs.length > 1 ? `<label>Club<select id="chClub">${clubs.map(c => `<option value="${esc(c.slug)}" ${c.slug === club ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>` : `<h2>${esc(clubs[0].label)}</h2>`}
    ${anyDay ? `<label>Day (testing)<input type="date" id="chDay" value="${esc(shown)}"></label>
      ${shown !== todayISO() ? '<p class="msg warn small">Testing: showing another day, not today.</p>' : ''}` : ''}
    <p><b>${esc(today)}</b></p>
    <div id="chStats" class="muted">Loading…</div>
    <button class="primary big" id="chScan" style="width:100%;margin-top:1rem">📷 Scan a child’s code</button>
    <p class="small muted">Scan the code the parent shows you at drop-off and pick-up, or find the child below. You’ll then confirm who dropped off or is collecting and get a signature.</p>
  </div>
  <div class="card"><h2>Register</h2>
    <input type="search" id="chQ" placeholder="Search by first name or surname" style="margin-bottom:.6rem">
    <div id="chList" class="muted">Loading…</div></div>`;
  pane.querySelector('#chDay')?.addEventListener('change', e => { day = e.target.value; renderChildren(pane, me, dlg); });
  pane.querySelector('#chClub')?.addEventListener('change', e => { club = e.target.value; renderChildren(pane, me, dlg); });
  const stats = pane.querySelector('#chStats');
  const loadStats = async () => {
    try {
      const s = await rpc('staff_register_summary', { p_club: club, p_day: pDay() });
      stats.className = '';
      stats.innerHTML = `<div class="kids-stats">${[['Booked', s.booked], ['Here now', s.here], ['Not arrived', s.not_arrived], ['Absent', s.absent], ['Gone home', s.gone]]
        .map(([k, v]) => `<div class="kstat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')}</div>`;
    } catch (e) { stats.innerHTML = `<div class="msg bad">${esc(/function|schema cache/i.test(e.message) ? 'Children check-in isn’t switched on yet. Ask your manager.' : e.message)}</div>`; }
  };
  const list = pane.querySelector('#chList'), q = pane.querySelector('#chQ');
  let kids = [];
  const drawList = () => {
    const term = q.value.trim().toLowerCase();
    const shownKids = kids.filter(k => !term || k.name.toLowerCase().split(/\s+/).some(w => w.startsWith(term)) || k.name.toLowerCase().includes(term));
    const groups = [['Still to arrive', k => !k.arrived_at && !k.absent], ['Out for now (coming back)', k => k.arrived_at && !k.departed_at && k.out_at],
      ['Here now', k => k.arrived_at && !k.departed_at && !k.out_at], ['Gone home', k => k.departed_at], ['Absent', k => k.absent]];
    // not arrived by the alert time (Setup › Staff rules): a manager calls the parent from the admin Register
    const late = new Set(followUps(kids, Object.fromEntries(kids.map(k => [k.key, { arrived_at: k.arrived_at, absent_at: k.absent ? '1' : null, absent_note: '-' }])), shown, alertTimes(org.details)).late.map(k => k.key));
    list.className = '';
    list.innerHTML = !kids.length ? '<p class="muted">No children booked on this day.</p>' : !shownKids.length ? '<p class="muted">No child matches that name.</p>'
      : groups.map(([title, test]) => { const g = shownKids.filter(test); return g.length ? `<h3>${title} <span class="small muted">(${g.length})</span></h3>
        ${g.map(k => `<div class="kid${k.needs ? ' needs' : k.medical ? ' medical' : ''}">
          <div><b>${esc(k.name)}</b> <span class="small muted">${esc([k.age_group, k.session].filter(Boolean).join(' · '))}</span>
            ${late.has(k.key) ? '<div class="small warn-text">⏰ Not here yet: tell your manager</div>' : ''}
            ${k.key_person ? `<div class="small muted">👤 Key person: ${esc(k.key_person)}</div>` : ''}
            ${k.needs ? `<div class="needs-note">⚠ ${esc(k.needs_note || 'SEND booking: ask your manager about this child’s needs')}</div>` : ''}
            ${k.arrived_at ? `<div class="small muted">In ${esc(hm(k.arrived_at))}${k.dropped_off_by ? ` (${esc(k.dropped_off_by)})` : ''}${k.departed_at ? ` · Gone home ${esc(hm(k.departed_at))}${k.collected_by ? ` (${esc(k.collected_by)})` : ''}` : ''}</div>` : ''}
            ${outsText(k).map(t => `<div class="small${k.out_at ? ' warn-text' : ' muted'}">↔ ${esc(t)}${k.out_at && k.out_by && t.startsWith('Out since') ? ` with ${esc(k.out_by)}` : ''}</div>`).join('')}
            ${k.medical ? `<div class="small warn-text">⚕ ${esc(k.medical)}</div>` : ''}
            ${k.medicine_in_at ? `<div class="small${k.medicine_returned_at ? ' muted' : ' warn-text'}">💊 ${esc(k.medicine || 'medicine')}${k.medicine_returned_at ? ' · given back' : ': give back at collection'}</div>` : ''}</div>
          <div class="kid-btns">${k.departed_at || k.absent ? '' : k.out_at ? `<button class="primary small" data-back="${esc(k.key)}">▶ Back</button>`
            : `<button class="${k.arrived_at ? '' : 'primary'} small" data-mark="${esc(k.key)}">${k.arrived_at ? 'Sign out' : 'Sign in'}</button>${k.arrived_at ? `<button class="small" data-out="${esc(k.key)}">⏸ Out for now</button>` : ''}`}</div>
        </div>`).join('')}` : ''; }).join('');
    // ⏸ Out for now / ▶ Back (migration 071): e.g. a doctor's appointment, then back at the club
    list.querySelectorAll('[data-out],[data-back]').forEach(b => b.onclick = () => {
      const back = !!b.dataset.back, k = kids.find(x => x.key === (b.dataset.back || b.dataset.out));
      outDialog(dlg, { name: k.name, mode: back ? 'back' : 'out', who: back ? (k.out_by || '') : '', since: hm(k.out_at), reason: k.out_reason }, async (who, reason, sig) => {
        await rpc('staff_out_child', { p_club: club, p_key: k.key, p_action: back ? 'back' : 'out', p_who: who, p_reason: reason, p_signature: sig, p_day: pDay() });
        toast(`${k.name} ${back ? 'is back' : 'signed out for now'}`); refresh();
      });
    });
    list.querySelectorAll('[data-mark]').forEach(b => b.onclick = () => {
      const k = kids.find(x => x.key === b.dataset.mark);
      // checkout: other children on the same booking still at the club come up too (all ticked; untick to leave one)
      // sign in: the other children on the same booking not arrived yet come up too
      const sibs = k.arrived_at ? bookingSiblings(kids, k, o => o.arrived_at && !o.departed_at) : bookingSiblings(kids, k, o => !o.arrived_at && !o.absent);
      if (sibs.length) {
        const group = [k, ...sibs];
        return familyDialog(dlg, { title: `${k.arrived_at ? 'Checkout' : 'Arriving'}: ${k.name} and the other children on the same booking`, children: group,
          onAction: (action, keys) => markDialog(dlg, { action, kids: group.filter(c => keys.includes(c.key)) }, refresh) });
      }
      markDialog(dlg, { key: k.key, action: k.arrived_at ? 'depart' : 'arrive', kids: [k] }, refresh);
    });
  };
  const loadList = async () => {
    try { kids = (await rpc('staff_register_list', { p_club: club, p_day: pDay() })).children || []; drawList(); }
    catch (e) { list.innerHTML = `<div class="msg bad">${esc(/function|schema cache/i.test(e.message) ? 'The register isn’t switched on yet. Ask your manager.' : e.message)}</div>`; }
  };
  const refresh = () => { loadStats(); loadList(); };
  q.oninput = drawList;
  refresh();
  pane.querySelector('#chScan').onclick = () => scan(dlg, refresh);
}

async function scan(dlg, after) {
  let found = null;
  dlg.addEventListener('close', () => {
    if (!found) return;
    const { r, code } = found, list = r.children;
    familyDialog(dlg, {
      title: list.length > 1 ? `${r.parent || 'Family'}: ${list.length} children` : list[0].name,
      children: list,
      onAction: (action, keys) => markDialog(dlg, { code, parent: r.parent, action, kids: list.filter(c => keys.includes(c.key)) }, after),
    });
  }, { once: true });
  await openScanner(dlg, async text => {
    const code = parseScan(text);
    if (!code) return { msg: 'That isn’t a Fun Fest check-in code.', warn: true };
    const r = await rpc('staff_scan_lookup', { p_club: club, p_code: code, p_day: pDay() });
    if (r.status === 'unknown') return { msg: 'Code not recognised for this club.', warn: true };
    if (r.status === 'not_booked') return { msg: `${r.name}: no children booked ${pDay() ? 'that day' : 'today'}.`, warn: true };
    found = { r, code }; return { done: true };
  }).catch(e => toast(e.message, 7000));
}

// When a child goes home, any unsigned accident form for them at this club is shown for the parent to read; the same
// signature signs it (staff_accidents_unsigned / staff_sign_accidents, migration 058).
async function markDialog(dlg, opts, after) {
  let acc = [], due = [];
  if (opts.action !== 'arrive') {
    try { acc = await rpc('staff_accidents_unsigned', { p_club: club, p_names: opts.kids.map(c => c.name), p_keys: opts.kids.map(c => c.key).filter(Boolean) }) || []; }
    catch (e) { if (!/function|schema cache/i.test(e.message)) toast(`Couldn't check accident forms: ${e.message}`, 6000); }
    // medicine handed in at drop-off and not given back yet (migration 074)
    try { due = await rpc('staff_medicine_due', { p_club: club, p_keys: opts.kids.map(c => c.key).filter(Boolean), p_day: pDay() }) || []; }
    catch (e) { if (!/function|schema cache/i.test(e.message)) toast(`Couldn't check medicine: ${e.message}`, 6000); }
    // the day's comments (migration 077), shown so staff can tell the parent; a QR scan's list doesn't carry them
    if (opts.kids.some(c => !Array.isArray(c.comments))) {
      try { const reg = await rpc('staff_register_list', { p_club: club, p_day: pDay() }); const byKey = new Map((reg?.children || []).map(c => [c.key, c.comments]));
        opts = { ...opts, kids: opts.kids.map(c => ({ ...c, comments: Array.isArray(c.comments) ? c.comments : byKey.get(c.key) || [] })) }; } catch { /* no comments shown */ }
    }
  }
  // drop-off: only children with medical needs are asked about medicine; a QR scan's list doesn't carry their notes
  if (opts.action === 'arrive' && opts.kids.some(c => !('medical' in c))) {
    try { const reg = await rpc('staff_register_list', { p_club: club, p_day: pDay() }); const byKey = new Map((reg?.children || []).map(c => [c.key, c.medical]));
      opts = { ...opts, kids: opts.kids.map(c => ('medical' in c ? c : { ...c, medical: byKey.get(c.key) || null })) }; } catch { /* asked of no one */ }
  }
  markForm(dlg, { ...opts, due }, acc, after);
}

function markForm(dlg, { code, key, parent, action, kids, due = [] }, acc, after) {
  const arrive = action === 'arrive', names = kids.map(c => c.name).join(' and ');
  const medKids = medicineKids(kids, c => c.medical);   // asked about medicine: children with medical needs only
  dlg.innerHTML = `<form class="stack">
    <h2>${esc(names)} ${arrive ? (kids.length > 1 ? 'have arrived' : 'has arrived') : (kids.length > 1 ? 'are going home' : 'is going home')}</h2>
    ${arrive ? '' : commentsBlock(kids)}
    ${accidentSignBlock(acc)}
    ${arrive ? medicineInBlock(medKids) : medicineOutBlock(due)}
    <label>${arrive ? 'Dropped off by' : 'Collected by'}<input name="who" value="${arrive ? esc(parent || '') : ''}" autocomplete="off"></label>
    ${arrive ? '' : '<p class="small muted">Check the person collecting is allowed to collect. If you’re not sure, ask your manager before they leave.</p>'}
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">${arrive ? 'Parent’s signature (drop-off)' : 'Signature of the person collecting'}</div>
      <canvas id="sgPad" class="sigpad"></canvas><button type="button" id="sgClear" class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap">
      <button class="primary">✍️ ${arrive ? 'Sign in' : 'Sign out'}</button>
      <button type="button" id="sgNoSig">${arrive ? 'Arrived' : 'Gone home'} without signature</button>
      <button type="button" id="sgX">Cancel</button></div></form>`;
  dlg.showModal();
  wireMedicineIn(dlg);
  const pad = signaturePad(dlg.querySelector('#sgPad'));
  const who = () => dlg.querySelector('[name=who]').value.trim();
  const bad = m => { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(m)}</div>`; };
  const med = () => {   // the medicine question must be answered at drop-off; medicine must be given back at collection
    if (arrive) { const r = readMedicineIn(dlg, medKids); if (!r.ok) { bad(r.error); return null; } return r; }
    if (!medicineOutOk(dlg)) { bad('Please give back the medicine and tick the box.'); return null; }
    return { returned: due.map(m => m.key) };
  };
  const save = async sig => {
    const m = med(); if (!m) return;
    try {
      if (acc.length && sig) {
        await rpc('staff_sign_accidents', { p_club: club, p_ids: acc.map(a => a.id), p_parent: who(), p_signature: sig, p_comments: dlg.querySelector('[name=accComments]')?.value.trim() || null });
        toast(`Accident form${acc.length === 1 ? '' : 's'} signed ✓`);
      }
      if (code) await rpc('staff_scan_mark', { p_club: club, p_code: code, p_action: action, p_keys: kids.map(c => c.key), p_who: who(), p_signature: sig, p_day: pDay() });
      else for (const k of (key ? [{ key }] : kids)) await rpc('staff_mark_child', { p_club: club, p_key: k.key, p_action: action, p_who: who(), p_signature: sig, p_day: pDay() });
      if (arrive) for (const [k, details] of Object.entries(m.given || {})) await rpc('staff_child_medicine', { p_club: club, p_keys: [k], p_action: 'in', p_details: details, p_who: who(), p_day: pDay() });
      else if (m.returned?.length) await rpc('staff_child_medicine', { p_club: club, p_keys: m.returned, p_action: 'returned', p_details: null, p_who: who(), p_day: pDay() });
      dlg.close(); toast(`${names} signed ${arrive ? 'in' : 'out'}`); after();
    } catch (e) { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
  };
  dlg.querySelector('#sgClear').onclick = () => pad.clear();
  dlg.querySelector('#sgX').onclick = () => dlg.close();
  dlg.querySelector('#sgNoSig').onclick = () => {
    if (acc.length && !window.confirm('Sign out without a signature? The accident form stays unsigned: tell your manager.')) return; // eslint-disable-line no-alert
    save(null);
  };
  dlg.querySelector('form').onsubmit = ev => {
    ev.preventDefault();
    if (acc.length && !who()) return bad('Please type the name of the person collecting (it goes on the accident form).');
    if (acc.length && !dlg.querySelector('[name=accOk]').checked) return bad('Please tick to confirm the accident form has been read.');
    if (!med()) return;
    if (pad.isEmpty()) return bad('Please sign in the box (or use “without signature”).');
    save(pad.toDataURL());
  };
}
