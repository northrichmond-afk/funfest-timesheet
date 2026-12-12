// Staff app › Children: today's totals for the staff member's club and a 📷 Scan button to check children in and
// out with their QR code (migration 047). Staff never see the list of children: only the child whose code they scan.
// A code is one per family: the scan pops up that family's children booked today, to sign in or out (one or all).
// Signing in / out asks the same things as the admin register: who dropped off / is collecting, and a signature.
import { sb, rpc } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { openScanner } from '../shared/scanner.js';
import { parseScan } from '../shared/checkin.js';
import { signaturePad } from '../shared/signature.js';
import { familyDialog } from '../shared/familydialog.js';
import { org, loadOrg } from '../shared/org.js';

let club = '';
let day = '';   // '' = today; another day only while Setup's testing switch is on (or for admins)
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const pDay = () => (day && day !== todayISO() ? day : null);

/** The clubs this person can check children in at: their venues' clubs (admins: every club). */
export async function staffClubs(me) {
  const [{ data: sites }, { data: clubs }] = await Promise.all([
    sb.from('sites').select('id,club_slug').eq('active', true),
    sb.from('clubs').select('slug,label,name,sort,active').order('sort').order('name'),
  ]);
  const mine = new Set([me.default_site_id, ...(me.site_ids || [])].filter(Boolean));
  const slugs = new Set((sites || []).filter(s => me.role === 'admin' || mine.has(s.id)).map(s => s.club_slug).filter(Boolean));
  return (clubs || []).filter(c => c.active !== false && slugs.has(c.slug)).map(c => ({ slug: c.slug, label: c.label || c.name }));
}

export async function renderChildren(pane, me, dlg) {
  const clubs = await staffClubs(me).catch(() => []);
  if (!clubs.length) { pane.innerHTML = '<div class="card msg warn">You’re not linked to a club’s venue yet. Ask your manager.</div>'; return; }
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
    <p class="small muted">Scan the code the parent shows you at drop-off and pick-up. You’ll then confirm who dropped off or is collecting and get a signature.</p>
  </div>`;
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
  loadStats();
  pane.querySelector('#chScan').onclick = () => scan(dlg, loadStats);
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

function markDialog(dlg, { code, parent, action, kids }, after) {
  const arrive = action === 'arrive', names = kids.map(c => c.name).join(' and ');
  dlg.innerHTML = `<form class="stack">
    <h2>${esc(names)} ${arrive ? (kids.length > 1 ? 'have arrived' : 'has arrived') : (kids.length > 1 ? 'are going home' : 'is going home')}</h2>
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
  const pad = signaturePad(dlg.querySelector('#sgPad'));
  const who = () => dlg.querySelector('[name=who]').value.trim();
  const save = async sig => {
    try {
      await rpc('staff_scan_mark', { p_club: club, p_code: code, p_action: action, p_keys: kids.map(c => c.key), p_who: who(), p_signature: sig, p_day: pDay() });
      dlg.close(); toast(`${names} signed ${arrive ? 'in' : 'out'}`); after();
    } catch (e) { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
  };
  dlg.querySelector('#sgClear').onclick = () => pad.clear();
  dlg.querySelector('#sgX').onclick = () => dlg.close();
  dlg.querySelector('#sgNoSig').onclick = () => save(null);
  dlg.querySelector('form').onsubmit = ev => {
    ev.preventDefault();
    if (pad.isEmpty()) { dlg.querySelector('.msgs').innerHTML = '<div class="msg bad">Please sign in the box (or use “without signature”).</div>'; return; }
    save(pad.toDataURL());
  };
}
