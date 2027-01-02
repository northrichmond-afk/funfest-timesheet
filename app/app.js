import { remember, rememberPlace } from '../shared/keep.js';
import { sb, configured, signOut, registerLogin, rpc, isPasswordRecovery, listenForAuthLinks } from '../shared/supabase.js';
import { isNative, nativePosition } from '../shared/native.js';
import { renderLogin, renderNewPassword } from '../shared/login.js';
import { calcEntry, explainEntry, plannedHours, rulesFor, fmtHours, localDate, localTime, decimalHours, distanceM } from '../shared/hours.js';
import { esc, toast, setRoleTitle } from '../shared/ui.js';
import { SUPPORT_EMAIL } from '../shared/config.js';
import { loadOrg, org, breakRules } from '../shared/org.js';
import { businessHas, hasFeature } from '../shared/features.js';
let clubFeatures = null;   // [{ slug, features }] of the business's clubs (null: not loaded, everything shows)
import { canUse, canAdmin, ADMIN_AREAS } from '../shared/roles.js';
import { setHelpContact } from '../shared/help.js';
import { renderDetails } from './details.js';
import { renderForms } from './forms.js';
import { renderApplication } from './apply.js';
import { renderChildren } from './children.js';
import { witnessForms, signWitness } from './witness.js';
import { safetyCard } from './safety.js';
import { riskCard } from './risk.js';
import { witnessCard, witnessItem } from '../shared/accidents.js';
import { staffNotifications, notificationsHTML } from '../shared/notifications.js';
import { myRota } from '../shared/myrota.js';
import { breakSummary, breakLabel, byEntry } from '../shared/breaks.js';
import { PHONE_ASK, phoneStatus, phoneLabel, phoneByEntry } from '../shared/phone.js';

const view = document.getElementById('view');
const dlg = document.getElementById('dlg');
const QUEUE_KEY = 'ff_offline_queue';

let me = null;          // staff row
let settings = {};
const myPayRules = () => rulesFor({ ...settings, ...breakRules() }, me);   // with their own Deduct lunch break tick (migration 088)
let timer = null;

if (!isNative && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// iPhone app: sign-in / confirm / reset links come back into the app
listenForAuthLinks(({ recovery, error }) => {
  if (error) { toast(error, 6000); return; }
  if (recovery) { try { sessionStorage.setItem('ff_recovery', '1'); } catch {} }
  boot();
});
const recoveryPending = () => { try { return isPasswordRecovery || sessionStorage.getItem('ff_recovery') === '1'; } catch { return isPasswordRecovery; } };
document.getElementById('signout').onclick = signOut;
window.addEventListener('online', () => flushQueue().then(render));

boot();

async function boot() {
  if (!configured) {
    view.innerHTML = `<div class="card msg warn">The app isn't configured yet. Add the Supabase URL and key to <code>shared/config.js</code>.</div>`;
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (session && recoveryPending()) return renderNewPassword(view, () => location.replace(location.pathname));
  if (!session) return showLogin();

  try {
    me = await registerLogin();
  } catch (e) {
    view.innerHTML = `<div class="card msg bad">Couldn't connect: ${esc(e.message)}. Check your signal and try again.</div>`;
    return;
  }
  // Admins / Testers go straight to the admin pages; their 📱 Staff app button opens ?staff=1, kept for the browser tab
  if (new URLSearchParams(location.search).has('staff')) sessionStorage.setItem('ff-staff-view', '1');
  if (me?.role === 'admin' && !sessionStorage.getItem('ff-staff-view')) return location.replace('../admin/');
  document.getElementById('adminBtn')?.addEventListener('click', () => sessionStorage.removeItem('ff-staff-view'));
  document.getElementById('signout').classList.remove('hidden');
  setRoleTitle(me);
  if (me) await loadOrg(sb).then(o => setHelpContact({ name: o.name, phone: o.details?.phone, email: o.details?.sendFrom })).catch(() => {});
  // Features per club (migration 083): the Children tab shows only if one of the business's clubs has the register
  if (me) clubFeatures = (await sb.from('clubs').select('slug,features').eq('active', true).then(r => r.data).catch(() => null)) || null;
  if (!me) {
    // Pending staff (applicants) can only fill in their application
    const { data: applicant } = await sb.rpc('applicant_me');
    if (applicant) return renderApplication(view, applicant);
    return showNotRegistered(session.user.email);
  }
  if (!me.consent_location_at) return showConsent();

  const { data } = await sb.from('settings').select('*').single();
  settings = data || {};
  await flushQueue();
  render();
}

function showLogin() {
  renderLogin(view, {
    title: 'Welcome to Fun Fest',
    intro: 'Sign in with the Google account or email address your manager registered for you.',
    footer: installHint(),
  });
}

function showNotRegistered(email) {
  view.innerHTML = `
    <div class="card stack">
      <h1>You're not registered with Fun Fest Hub</h1>
      <p>You signed in as <strong>${esc(email)}</strong>, but this email isn't on the staff list.</p>
      <p class="muted">If you signed in with the wrong account, sign out and use the email your club has for you. For help, email <a href="mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Fun Fest Hub: sign-in help')}&body=${encodeURIComponent(`I signed in as ${email} but I'm not on the staff list.`)}">${SUPPORT_EMAIL}</a>.</p>
      <button class="primary" id="so">Sign out</button>
    </div>`;
  document.getElementById('so').onclick = signOut;
}

function showConsent() {
  view.innerHTML = `
    <div class="card stack">
      <h1>Hi ${esc(me.name.split(' ')[0])} 👋</h1>
      <h2>How we use your location</h2>
      <ul>
        <li>Your location is recorded <strong>only when you tap Start shift or End shift</strong>. We never track you in between or outside work.</li>
        <li>When you open the app, it also checks your location to show which venue you're at. That check stays on your phone and isn't saved or sent to us.</li>
        <li>It's used to confirm you're at the Fun Fest venue, so your hours are recorded accurately for pay.</li>
        <li>We store the time, your position and its accuracy at those two moments. Exact positions are deleted after about 3 months; your hours are kept for payroll records (6 years).</li>
        <li>Only Fun Fest admins can see your records. You can ask to see them at any time.</li>
        <li>We also store your name and email from your Google account, to sign you in.</li>
      </ul>
      <p class="muted small">Your phone will ask for location permission next. Choose <em>Allow</em> (or <em>Allow while using the app</em>).</p>
      <button class="primary" id="ok">I understand. Continue</button>
      <div id="out"></div>
    </div>`;
  document.getElementById('ok').onclick = async (ev) => {
    ev.target.disabled = true;
    const out = document.getElementById('out');
    try {
      await getPosition();
      await rpc('give_location_consent');
      me.consent_location_at = new Date().toISOString();
      out.innerHTML = `<div class="msg ok">Location works. You're all set!</div>`;
      setTimeout(boot, 900);
    } catch (e) {
      ev.target.disabled = false;
      out.innerHTML = `<div class="msg bad">${esc(locationErrorText(e))}</div>`;
    }
  };
}

// ── Main screen ─────────────────────────────────────────────

let tab = 'today';
remember('staffTab', () => tab, v => { tab = v; });   // a refresh stays on the same tab (shared/keep.js)
rememberPlace(() => (me ? tab : ''));
// Forms (the suitability declaration) are only for Active staff, not Invited
const isActive = () => me?.status === 'active';

async function render() {
  clearInterval(timer);
  if (tab === 'forms' && !isActive()) tab = 'today';
  // Setup › Roles and permissions: the tabs this person's role can use
  const can = a => canUse(me, a, org.details?.permissions) && (a !== 'children' || !clubFeatures || businessHas(clubFeatures, 'children'));
  const tabs = [['today', 'Today'], ['children', 'Children'], ['hours', 'My hours'], ['details', 'My details'], ...(isActive() ? [['forms', 'Forms']] : [])].filter(([t]) => can(t));
  if (!tabs.some(([t]) => t === tab)) tab = tabs[0]?.[0] || 'none';
  // One link for everyone: people with admin pages (Admin / Tester, or roles ticked on Setup › Roles and permissions)
  // get 🛠 Admin in the top bar; the admin pages have 📱 Staff app to come back
  // 🛠 Admin: testers, and staff / managers / deputies ticked for admin pages on Setup › Roles and permissions (they see only those menus)
  const limitedAdmin = me?.role !== 'admin' && ADMIN_AREAS.some(([x]) => canAdmin(me, x, org.details?.permissions));
  document.getElementById('adminBtn')?.classList.toggle('hidden', !(me?.job_role === 'tester' || limitedAdmin));
  view.innerHTML = `
    <div class="tabs">
      ${tabs.map(([t, l]) => `<button data-t="${t}" class="${tab === t ? 'active' : ''}">${l}</button>`).join('')}
    </div>
    <div id="witness"></div>
    <div id="pane"><p class="center muted">Loading…</p></div>
    ${installHint()}
    <p class="small muted center" id="loggedIn">Logged in as ${esc(me.email)}</p>`;
  // Notifications (critical information the staff member needs to add or act on): the 🔔 at the top right, with a count
  const witness = document.getElementById('witness');
  Promise.all([loadNotifications(me).catch(() => []), witnessForms().catch(() => [])]).then(([items, forms]) => {
    if (!witness.isConnected) return;   // another tab was opened meanwhile
    // Accident forms they were asked to sign: at the top of every tab, whatever their role, on shift or not
    witness.innerHTML = witnessCard(forms);
    witness.querySelectorAll('[data-witness]').forEach(b => b.onclick = () => signWitness(dlg, forms.find(f => f.id === b.dataset.witness), me, render));
    if (forms.length) items.unshift(witnessItem(forms));
    for (const [t, n] of [['details', items.filter(i => i.go === 'details').length], ['forms', items.filter(i => i.go === 'forms').length]]) {
      const b = view.querySelector(`[data-t=${t}]`);
      if (n && b && !b.querySelector('.dot')) b.insertAdjacentHTML('beforeend', ` <span class="dot" title="${n} to do">${n}</span>`);
    }
    showBell(items);
  }).catch(() => {});
  view.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
  if (tab === 'today') renderToday();
  else if (tab === 'details') renderDetails(document.getElementById('pane'), me);
  else if (tab === 'forms') renderForms(document.getElementById('pane'), me);
  else if (tab === 'children') renderChildren(document.getElementById('pane'), me, dlg);
  else if (tab === 'hours') renderHours();
  else document.getElementById('pane').innerHTML = '<div class="card msg warn">Nothing is switched on for your role yet. Ask your manager.</div>';
}

// 🔔 top right (all roles): the count, and the list in a pop-up with buttons to the right tab
function showBell(items) {
  const bell = document.getElementById('bell');
  if (!bell) return;
  bell.classList.remove('hidden');
  bell.classList.toggle('quiet', !items.length);
  bell.innerHTML = `🔔${items.length ? `<span class="dot">${items.length}</span>` : ''}`;
  bell.title = items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} to update` : 'No notifications';
  bell.onclick = () => {
    dlg.innerHTML = `<div class="stack" style="min-width:min(420px,100%)">
      ${items.length ? notificationsHTML(items) : '<div class="card"><h2>🔔 Notifications</h2><p class="muted">Nothing to update. You’re all set.</p></div>'}
      <form method="dialog"><button class="primary">Close</button></form></div>`;
    dlg.showModal();
    dlg.querySelectorAll('[data-go]').forEach(x => x.onclick = () => { dlg.close(); if (x.dataset.go === 'witness') return document.querySelector('[data-witness]')?.click(); tab = x.dataset.go; render(); });
  };
}

async function renderToday() {
  const pane = document.getElementById('pane');
  const today = localDate(new Date());
  const [{ data: planned }, { data: open }, { data: sites }] = await Promise.all([
    sb.from('planned_shifts').select('*, sites(name)').eq('staff_id', me.id).eq('shift_date', today).maybeSingle(),
    sb.from('time_entries').select('*, sites(name)').eq('staff_id', me.id).is('actual_end', null).maybeSingle(),
    sb.from('sites').select('id,name,address,lat,lng,geofence_radius_m').eq('active', true),
  ]);
  const queued = getQueue();
  const pendingIn = queued.find(q => q.action === 'clock_in');
  const pendingOut = queued.find(q => q.action === 'clock_out');
  const onShift = (open && !pendingOut) || (!open && pendingIn);
  const startedAt = open ? open.actual_start : pendingIn?.p_client_time;
  // Breaks the staff member records (recorded only; pay uses the unpaid break rule)
  const { data: breaks } = open && !pendingOut ? await sb.from('shift_breaks').select('*').eq('time_entry_id', open.id) : { data: [] };
  const brk = breakSummary(breaks);
  // Mobile phone: handed in at reception or with them (phone_events, migration 068)
  const { data: phoneRows } = open && !pendingOut ? await sb.from('phone_events').select('*').eq('time_entry_id', open.id).then(r => r, () => ({ data: [] })) : { data: [] };
  const ph = phoneStatus(phoneRows);

  const planBreak = planned ? plannedHours(planned, myPayRules()).breakMins : 0;   // none on half days, like the pay

  pane.innerHTML = `
    ${sites?.length ? `<div id="here" class="here card"><span class="muted">📍 Finding your location…</span></div>` : ''}
    <div class="card hero">
      <div class="muted">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      ${planned
        ? `<h2 style="margin-top:.4rem">Planned: ${planned.expected_start.slice(0,5)}–${planned.expected_end.slice(0,5)}</h2>
           <div class="muted">${esc(planned.sites?.name || '')}${planBreak ? ` · ${planBreak} min break` : ''}</div>`
        : `<h2 style="margin-top:.4rem">No shift planned today</h2>`}
      <button id="clock" class="clock-btn ${onShift ? 'end' : 'start'}">${onShift ? 'End shift' : 'Start shift'}</button>
      ${onShift ? `<div class="muted">On shift since ${localTime(startedAt)}${open?.sites ? ` at ${esc(open.sites.name)}` : ''}</div>
                   <div class="elapsed" id="elapsed"></div>` : ''}
      ${open && !pendingOut ? `<div class="phonebox">
        <div class="msg ${ph.status === 'in' ? 'ok' : 'warn'} small">${ph.status === 'in' ? `📱 Your phone is at reception (since ${localTime(ph.since)})`
          : ph.status === 'out' ? `📱 Your phone is with you${ph.since ? ` (since ${localTime(ph.since)})` : ''}` : '📱 Your phone hasn’t been handed in yet'}</div>
        <button id="phoneBtn" class="${ph.status === 'in' ? '' : 'primary'}">${ph.status === 'in' ? '📱 Take phone out' : '📱 Hand phone in at reception'}</button>
      </div>` : ''}
      ${open && !pendingOut ? `<div class="breakbox">
        ${brk.open ? `<div class="msg warn">☕ On a break since ${localTime(brk.open.started_at)}</div>` : ''}
        <button id="brkBtn" class="${brk.open ? 'primary' : ''}">${brk.open ? 'End break' : '☕ Start break'}</button>
        ${brk.count ? `<div class="small muted">${esc(breakLabel(breaks))}</div>` : ''}
      </div>` : ''}
      ${queued.length ? `<div class="msg warn small">${queued.length} action(s) saved offline. They'll sync when you have signal.</div>` : ''}
      ${!sites?.length ? `<div class="msg warn small">No venues have been set up yet. Ask your manager.</div>` : ''}
      <div id="out"></div>
    </div>
    <div id="risk"></div>
    <div id="safety"></div>`;

  // Risk assessments and safety checks of the club they're on shift at (migrations 106, 104)
  if (open && !pendingOut && canUse(me, 'safety', org.details?.permissions) && (!clubFeatures || clubFeatures.some(c => hasFeature(c, 'safety')))) { riskCard(document.getElementById('risk'), me, dlg); safetyCard(document.getElementById('safety'), me, dlg); }

  if (sites?.length) showNearbyVenue(sites, planned);

  if (onShift) {
    const tick = () => {
      const m = Math.floor((Date.now() - new Date(startedAt)) / 60000);
      const el = document.getElementById('elapsed');
      if (el) el.textContent = fmtHours(m);
    };
    tick(); timer = setInterval(tick, 30000);
  }
  document.getElementById('clock').onclick = (ev) => clockAction(onShift ? 'clock_out' : 'clock_in', ev.target);
  const pb = document.getElementById('phoneBtn');
  if (pb) pb.onclick = async () => {
    pb.disabled = true;
    try {
      const res = await rpc('staff_phone', { p_event: ph.status === 'in' ? 'check_out' : 'check_in' });
      if (!res.ok) { toast(res.error); pb.disabled = false; return; }
      toast(res.status === 'in' ? 'Phone handed in ✔' : 'Phone taken out: remember to hand it back in');
      render();
    } catch (e) {
      pb.disabled = false;
      toast(isNetworkError(e) ? 'No signal: try again when you have signal.' : e.message);
    }
  };
  const bb = document.getElementById('brkBtn');
  if (bb) bb.onclick = async () => {
    bb.disabled = true;
    try {
      const res = await rpc('staff_break', { p_action: brk.open ? 'end' : 'start' });
      if (!res.ok) { toast(res.error); bb.disabled = false; return; }
      toast(brk.open ? 'Break ended ✔' : 'Break started ☕');
      render();
    } catch (e) {
      bb.disabled = false;
      toast(isNetworkError(e) ? 'No signal: try again when you have signal.' : e.message);
    }
  };
}

/** After Start shift: ask the member of staff to hand their phone in at reception (Ofsted / EYFS mobile phone
 *  policy). Their answer (Yes / No) is recorded with the shift (staff_phone, migration 068). */
function askPhone() {
  return new Promise(resolve => {
    dlg.innerHTML = `<form method="dialog" class="stack" style="text-align:center">
      <div style="font-size:2.5rem">📱</div>
      <h2 style="margin:0">Mobile phone</h2>
      <p>${esc(PHONE_ASK)}</p>
      <p class="small muted">Have you handed your phone in at reception?</p>
      <div class="row" style="justify-content:center"><button class="primary" value="yes">Yes, handed in</button><button value="no">No</button></div>
    </form>`;
    dlg.returnValue = '';
    dlg.showModal();
    dlg.addEventListener('close', async () => {
      const answer = dlg.returnValue;   // closed without an answer: nothing recorded (the Today screen offers Hand phone in)
      if (answer !== 'yes' && answer !== 'no') return resolve();
      const yes = answer === 'yes';
      try {
        const res = await rpc('staff_phone', { p_event: yes ? 'asked_yes' : 'asked_no' });
        if (res && !res.ok && !/Already answered/.test(res.error || '')) toast(res.error);
      } catch (e) { if (!isNetworkError(e)) toast(e.message); }
      resolve();
    }, { once: true });
  });
}

async function clockAction(action, btn) {
  const out = document.getElementById('out');
  btn.disabled = true;
  out.innerHTML = `<div class="msg">Getting your location…</div>`;
  let pos;
  try {
    pos = await getPosition();
  } catch (e) {
    // a tester can end a shift anywhere, even when the phone can't find its location (migration 059 doesn't flag it)
    if (!(action === 'clock_out' && me?.job_role === 'tester')) {
      btn.disabled = false;
      out.innerHTML = `<div class="msg bad">${esc(locationErrorText(e))}</div>`;
      return;
    }
    pos = { coords: { latitude: null, longitude: null, accuracy: null } };
  }
  const args = { p_lat: pos.coords.latitude, p_lng: pos.coords.longitude,
                 p_accuracy: pos.coords.accuracy, p_client_time: new Date().toISOString() };

  if (!navigator.onLine) {
    queue({ action, ...args });
    toast('No signal: saved on your phone and will sync automatically.');
    return render();
  }
  try {
    const res = await rpc(action, args);
    if (!res.ok) {
      btn.disabled = false;
      out.innerHTML = `<div class="msg bad">${esc(clockErrorText(res))}</div>`;
      return;
    }
    toast(action === 'clock_in' ? `Shift started at ${res.site} ✔` :
          res.entry.status === 'flagged' ? 'Shift ended. Your manager will review it.' : 'Shift ended ✔');
    if (action === 'clock_in') await askPhone();
    render();
  } catch (e) {
    if (isNetworkError(e)) {
      queue({ action, ...args });
      toast('Connection dropped: saved on your phone and will sync automatically.');
      return render();
    }
    btn.disabled = false;
    out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`;
  }
}

async function renderHours() {
  const pane = document.getElementById('pane');
  const since = new Date(Date.now() - 28 * 86400000).toISOString();
  const [{ data: entries }, { data: plans }] = await Promise.all([
    sb.from('time_entries').select('*, sites(name)').eq('staff_id', me.id).gte('actual_start', since).order('actual_start', { ascending: false }),
    sb.from('planned_shifts').select('*, sites(name)').eq('staff_id', me.id).gte('shift_date', since.slice(0, 10)),
  ]);
  // My rota: shifts an admin has put me on, today onwards
  const rota = myRota(plans, localDate(new Date()), myPayRules());
  const rotaRows = rota.map(r => `
      <div class="shift-line">
        <div>
          <strong>${new Date(r.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</strong>
          ${r.today ? ' <span class="pill ok">Today</span>' : ''}
          <div class="small muted">${r.start}–${r.end}${r.venue ? ' · ' + esc(r.venue) : ''}${r.breakMins ? ` · ${r.breakMins} min unpaid break` : ''}</div>
        </div>
        <div style="text-align:right"><strong>${fmtHours(r.mins)}</strong></div>
      </div>`).join('');
  const { data: requests } = await sb.from('correction_requests').select('time_entry_id,status').eq('staff_id', me.id);
  const ids = (entries || []).map(e => e.id);
  const { data: brkRows } = ids.length ? await sb.from('shift_breaks').select('*').in('time_entry_id', ids) : { data: [] };
  const breaksOf = byEntry(brkRows);
  const { data: phRows } = ids.length ? await sb.from('phone_events').select('*').in('time_entry_id', ids).then(r => r, () => ({ data: [] })) : { data: [] };
  const phoneOf = phoneByEntry(phRows);
  const planById = Object.fromEntries((plans || []).map(p => [p.id, p]));
  const reqByEntry = Object.fromEntries((requests || []).map(r => [r.time_entry_id, r.status]));

  // Week starting Monday
  const now = new Date();
  const monday = new Date(now); monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  let weekMins = 0;

  const rows = (entries || []).map(e => {
    const c = calcEntry(e, planById[e.planned_shift_id], myPayRules());
    if (new Date(e.actual_start) >= monday) weekMins += c.paidMins;
    const status = reqByEntry[e.id] === 'pending' ? '<span class="pill info">Change requested</span>'
      : e.status === 'flagged' ? '<span class="pill warn">Under review</span>'
      : e.status === 'approved' ? '<span class="pill ok">Approved</span>'
      : e.status === 'open' ? '<span class="pill info">On shift</span>' : '';
    return `
      <div class="shift-line">
        <div>
          <strong>${new Date(e.actual_start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</strong>
          <div class="small muted">${localTime(e.actual_start)}–${e.actual_end ? localTime(e.actual_end) : '…'} · ${esc(e.sites?.name || '')}</div>
          ${breaksOf[e.id] ? `<div class="small muted">${esc(breakLabel(breaksOf[e.id]))}</div>` : ''}
          ${phoneOf[e.id] ? `<div class="small muted">${esc(phoneLabel(phoneOf[e.id]))}</div>` : ''}
          <div>${status}</div>
        </div>
        <div style="text-align:right">
          <div><strong>${c.open ? '—' : fmtHours(c.paidMins)}</strong></div>
          ${c.breakMins && !c.amended ? `<div class="small muted">${c.breakMins} min break</div>` : ''}${c.amended ? '<div><span class="pill info">Amended by the office</span></div>' : ''}
          ${c.open ? '' : `<button class="small" data-calc="${e.id}" title="How your paid hours are worked out">🧮</button>`}
          ${reqByEntry[e.id] === 'pending' ? '' : `<button class="small" data-req="${e.id}">Request change</button>`}
        </div>
      </div>`;
  }).join('');

  pane.innerHTML = `
    <div class="card">
      <h2>My rota</h2>
      ${rotaRows || '<p class="muted">You’re not on the rota yet.</p>'}
    </div>
    <div class="card">
      <div class="muted small">This week (from Monday)</div>
      <div class="elapsed">${fmtHours(weekMins)} <span class="muted small">(${decimalHours(weekMins)} hrs)</span></div>
    </div>
    <div class="card">
      <h2>Last 4 weeks</h2>
      ${rows || '<p class="muted">No shifts yet.</p>'}
    </div>`;
  pane.querySelectorAll('[data-calc]').forEach(b => b.onclick = () => {
    const e = (entries || []).find(x => x.id === b.dataset.calc);
    dlg.innerHTML = `<form method="dialog" class="stack"><h2>🧮 Paid hours</h2>
      <p class="muted">${new Date(e.actual_start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <ol>${explainEntry(e, planById[e.planned_shift_id], myPayRules()).map(l => `<li>${esc(l)}</li>`).join('')}</ol>
      <div class="row"><button class="primary" value="ok">Close</button></div></form>`;
    dlg.showModal();
  });
  pane.querySelectorAll('[data-req]').forEach(b => b.onclick = () =>
    requestChange((entries || []).find(e => e.id === b.dataset.req)));
}

function requestChange(entry) {
  const d = localDate(entry.actual_start);
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Request a change</h2>
      <p class="muted small">Tell your manager what the correct times should be. They'll review it.</p>
      <div class="row">
        <label>Correct start<input type="time" name="s" value="${localTime(entry.actual_start)}"></label>
        <label>Correct end<input type="time" name="e" value="${entry.actual_end ? localTime(entry.actual_end) : ''}"></label>
      </div>
      <label>Reason<textarea name="note" rows="3" required placeholder="e.g. Forgot to tap End shift, left at 17:30"></textarea></label>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Send</button></div>
    </form>`;
  dlg.showModal();
  dlg.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ok') return;
    const f = new FormData(ev.target);
    const { londonDateTime } = await import('../shared/hours.js');
    const s = f.get('s') ? londonDateTime(d, f.get('s')) : null;
    let e = f.get('e') ? londonDateTime(d, f.get('e')) : null;
    if (s && e && e <= s) e = new Date(e.getTime() + 86400000);
    const { error } = await sb.from('correction_requests').insert({
      time_entry_id: entry.id, staff_id: me.id, note: f.get('note'),
      requested_start: s?.toISOString() ?? null, requested_end: e?.toISOString() ?? null,
    });
    toast(error ? `Couldn't send: ${error.message}` : 'Request sent to your manager');
    render();
  };
}

// ── Location ────────────────────────────────────────────────

// Shows which venue the person is at (or how far the nearest one is).
// Worked out on the phone only: this position is never sent to the server.
async function showNearbyVenue(sites, planned) {
  const box = document.getElementById('here');
  if (!box) return;
  let pos;
  try {
    pos = await getPosition({ maximumAge: 60000 });
  } catch (e) {
    if (box.isConnected) box.innerHTML = `<span class="muted small">📍 ${esc(locationErrorText(e))}</span>`;
    return;
  }
  if (!box.isConnected) return; // user switched tabs meanwhile
  const { latitude, longitude, accuracy } = pos.coords;
  const ranked = sites
    .map(s => ({ ...s, d: distanceM(latitude, longitude, s.lat, s.lng) }))
    .sort((a, b) => a.d - b.d);
  const near = ranked[0];
  const at = near.d <= near.geofence_radius_m;
  const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
  const wrongVenue = at && planned && planned.site_id !== near.id;

  box.className = `here card ${at ? 'at' : 'away'}`;
  box.innerHTML = at
    ? `<div class="here-icon">📍</div>
       <div><div class="small muted">You're at</div>
         <div class="here-name">${esc(near.name)}</div>
         ${near.address ? `<div class="small muted">${esc(near.address)}</div>` : ''}
         ${wrongVenue ? `<div class="small" style="color:var(--warn)">Your planned shift today is at ${esc(planned.sites?.name || 'another venue')}.</div>` : ''}
       </div>`
    : `<div class="here-icon">🧭</div>
       <div><div class="small muted">Not at a Fun Fest venue</div>
         <div class="here-name">Nearest: ${esc(near.name)}</div>
         <div class="small muted">About ${fmtDist(near.d)} away${accuracy > 100 ? ` · GPS accuracy ±${Math.round(accuracy)} m` : ''}</div>
         ${me?.job_role === 'tester' ? '<div class="small" style="color:var(--purple)">Tester: you can start a shift from here.</div>' : ''}
       </div>
       <button class="small here-refresh" aria-label="Check location again">↻</button>`;
  box.querySelector('.here-refresh')?.addEventListener('click', () => {
    box.innerHTML = `<span class="muted">📍 Finding your location…</span>`;
    showNearbyVenue(sites, planned);
  });
}

function getPosition(opts = {}) {
  if (isNative) return nativePosition(opts);
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject({ code: 'unsupported' });
    navigator.geolocation.getCurrentPosition(resolve, reject,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0, ...opts });
  });
}

function locationErrorText(e) {
  if (e.code === 1) return isNative ? 'Location is switched off for Fun Fest. Go to Settings → Fun Fest → Location and choose "While Using the App", then try again.' : 'Location permission is blocked. Turn it on for this app in your phone settings (Settings → Privacy → Location), then try again.';
  if (e.code === 2) return "Your phone couldn't find your location. Step outside or near a window and try again.";
  if (e.code === 3) return 'Finding your location took too long. Please try again.';
  if (e.code === 'unsupported') return "This phone/browser doesn't support location.";
  return e.message || 'Location error';
}

function clockErrorText(res) {
  switch (res.error) {
    case 'outside_geofence': return `You're about ${res.distance_m} m from ${res.site}. You need to be at the venue to start your shift.`;
    case 'already_on_shift': return "You're already on shift.";
    case 'not_on_shift': return "You're not on shift.";
    case 'no_sites': return 'No venues have been set up yet. Ask your manager.';
    case 'no_consent': return 'Please accept the location notice first.';
    case 'not_registered': return "Your account isn't registered with Fun Fest.";
    default: return res.error || 'Something went wrong';
  }
}

// ── Offline queue ───────────────────────────────────────────

function getQueue() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { return []; } }
function setQueue(q) { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch {} }
function queue(item) { setQueue([...getQueue(), item]); }

async function flushQueue() {
  const q = getQueue();
  if (!q.length || !navigator.onLine) return;
  const remaining = [];
  for (const item of q) {
    const { action, ...args } = item;
    try {
      const res = await rpc(action, args);
      if (!res.ok) toast(`An offline ${action === 'clock_in' ? 'start' : 'end'} couldn't be saved: ${clockErrorText(res)}`);
    } catch (e) {
      if (isNetworkError(e)) { remaining.push(item); } else { toast(e.message); }
    }
  }
  setQueue(remaining);
}

function isNetworkError(e) {
  return !navigator.onLine || /fetch|network|load failed/i.test(e?.message || '');
}

// ── Install hint ────────────────────────────────────────────

function installHint() {
  if (isNative) return '';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return `
    <details class="card install">
      <summary><strong>Add Fun Fest to your home screen</strong></summary>
      ${ios
        ? `<ol><li>Open this page in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button (square with arrow).</li><li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li></ol>`
        : `<ol><li>Open this page in <strong>Chrome</strong>.</li><li>Tap the <strong>⋮</strong> menu.</li><li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li></ol>`}
    </details>`;
}

// ── Notifications ──
export async function loadNotifications(me) {
  const [{ data: p }, { data: decl }] = await Promise.all([
    sb.from('staff_profiles').select('*').eq('staff_id', me.id).maybeSingle(),
    sb.from('suitability_declarations').select('signed_at').eq('staff_id', me.id).order('signed_at', { ascending: false }).limit(1),
  ]);
  return staffNotifications(p, { lastDeclarationAt: decl?.[0]?.signed_at || null, active: me?.status === 'active' });
}
