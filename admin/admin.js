import { remember, rememberPlace, forgetView } from '../shared/keep.js';
import { ukPostcode, postcodeLatLng } from '../shared/postcode.js';
import { sb, configured, signOut, registerLogin, rpc, isPasswordRecovery } from '../shared/supabase.js';
import { SUPPORT_EMAIL } from '../shared/config.js';
import { renderLogin, renderNewPassword } from '../shared/login.js';
import { allRows } from '../shared/allrows.js';
import { staffBreakdown } from '../shared/breakdown.js';
import { calcEntry, explainEntry, plannedHours, monthRange, rangeLabel, rulesFor, getsHolidayPay, fmtHours, decimalHours, localDate, localTime, londonDateTime, toCSV, parseHours } from '../shared/hours.js';
import { breakSummary, breakLabel, byEntry } from '../shared/breaks.js';
import { phoneLabel, phoneByEntry } from '../shared/phone.js';
import { esc, toast, download, setRoleTitle } from '../shared/ui.js';
import { staffMatches } from '../shared/search.js';
import { tabAdmin, ensureConn, setClubsFromDb, CLUBS } from './invoice.js';
import { loadClubs, clubsLoaded } from '../shared/clubs.js';
import { tabClubs, tabFranchisees } from './clubs.js';
import { featureOn, TAB_FEATURE, TODAY_FEATURE } from '../shared/features.js';
import { safetyPane, safetyCount } from './safety.js';
import { riskPane } from './risk.js';
import { loadStatusColour } from './statusbtn.js';
import { tabSetup } from './setup.js';
import { setHelpContact } from '../shared/help.js';
import { JOB_ROLES, FULL_ACCESS, jobRole, roleLabel, ADMIN_AREAS, canAdmin } from '../shared/roles.js';
import { renderTemplate } from '../shared/templates.js';
import { tabStatus } from './status.js';
import { tabHistory } from './history.js';
import { activitiesPane, resetActivitiesWeek } from './activities.js';
import { loadRecruitment, recruitTicks, recruitDialog, pendingStatus } from './recruit.js';
import { CLUB_OPTIONS, clubLabel } from '../shared/accidents.js';
import { criticalIssues } from '../shared/staffdetails.js';
import { attendancePane, accidentsPane, nextBookedDay } from './today.js';
import { alertTimes } from '../shared/register.js';
import { sendChildrenPane } from './sendchildren.js';
import { yearGroupsPane } from './yeargroups.js';
import { openDays, liveLines, childrenByGroup, kidsTotal, staffNeeded, AGE_GROUPS, setAgeGroups, ageGroups } from '../shared/bookings.js';
import { copySources } from '../shared/rota.js';
import { tabForms } from './forms.js';
import { openStaffDetails } from './stafffiles.js';
import { dbsStatusHTML, dbsCheckForm } from './dbscheck.js';
import { remindersForm } from './reminders.js';
import { tabPayments, listenForPonchoPay } from './payments.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { importCard } from './staffimport.js';
import { payrollDialog } from './payrollperson.js';
import { rateOn, ratesIn, rateText, payByRate, holidayPence, salaryMonths, salaryPart, payDayText } from '../shared/payrate.js';
import { rateBox } from './ratebox.js';
import { loadOrg, brand, fileBrand, defaultSender, org, sessionTimes, defaultHours, breakRules, holidayPayRate, defaultRadius, selectedClub, setSelectedClub } from '../shared/org.js';

// Staff statuses: pending (applying) → invited → active; left; archived (invite withdrawn). Only invited/active can sign in.
const isCurrent = s => s.status === 'active' || s.status === 'invited';
const STATUS_PILL = { active: ['ok', 'Active'], invited: ['warn', 'Invited'], pending: ['info', 'Pending'], left: ['bad', 'Left'], archived: ['bad', 'Archived'] };
const staffPill = s => { const [c, l] = STATUS_PILL[s.status] || ['bad', s.status]; return `<span class="pill ${c}">${l}</span>`; };

// Pages that can be reopened from the address (#staff, #payments, …)
const PAGES = ['today', 'rota', 'entries', 'requests', 'reports', 'pnl', 'payroll', 'staff', 'forms', 'sites', 'franchisees', 'settings', 'invoices', 'payments', 'status', 'history'];
const view = document.getElementById('view');
const dlg = document.getElementById('dlg');
const APP_URL = new URL('../app/', location.href).href;
// Staff app link used in invites and application emails: the staff app on the address this admin page is on
// (e.g. https://funfesthub.co.uk/app/ or a franchisee's subdomain)
const INVITE_URL = APP_URL;

// allStaff / allSites: the whole franchisee. staff / sites: only the club picked in the header (see applyClub).
const state = { me: null, allStaff: [], allSites: [], staff: [], sites: [], settings: {}, tab: 'today' };
// Staff search on the Today page (kept when the page re-renders)
const staffSearch = { q: '', status: 'current' };

// ── Date helpers (all dates are London-local YYYY-MM-DD strings) ──
const today = () => localDate(new Date());
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const mondayOf = d => { const t = new Date(d + 'T12:00:00Z'); return addDays(d, -((t.getUTCDay() + 6) % 7)); };
const dayLabel = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rangeTs = (from, to) => [londonDateTime(from, '00:00').toISOString(), londonDateTime(addDays(to, 1), '00:00').toISOString()];
const staffName = id => (state.allStaff || state.staff).find(s => s.id === id)?.name || '—';
const siteName = id => (state.allSites || state.sites).find(s => s.id === id)?.name || '—';
const siteOptions = (sel, blank = false) =>
  (blank ? '<option value="">All venues</option>' : '') +
  state.sites.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}${s.active ? '' : ' (inactive)'}</option>`).join('');
/** Every venue of every club (for a person's own details, which aren't limited to the club picked in the header). */
const venueLabel = v => {
  const club = clubsLoaded.length > 1 ? clubLabel(v.club_slug) || 'No club' : '';
  return club && !String(v.name).toLowerCase().includes(club.toLowerCase()) ? `${club} · ${v.name}` : v.name;   // "Kingston · Habitat"; a venue named after its club isn't doubled
};
const allVenues = () => [...state.allSites].sort((a, b) => venueLabel(a).localeCompare(venueLabel(b)));
const allSiteOptions = sel => allVenues().filter(v => v.active || v.id === sel)
  .map(v => `<option value="${v.id}" ${v.id === sel ? 'selected' : ''}>${esc(venueLabel(v))}${v.active ? '' : ' (inactive)'}</option>`).join('');
const staffOptions = (sel, blank = false) =>
  (blank ? '<option value="">All staff</option>' : '') +
  state.staff.filter(s => isCurrent(s) || s.id === sel)
    .map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');

function statusPill(e) {
  const map = { open: 'info', closed: 'ok', approved: 'ok', flagged: 'warn' };
  const label = { open: 'On shift', closed: 'Closed', approved: 'Approved', flagged: 'Review' };
  return `<span class="pill ${map[e.status]}">${label[e.status]}</span>`;
}

function check(error) { if (error) { toast(error.message, 6000); throw error; } }

// ── The club picked in the header ──────────────────────────────
// Admin · <club ▾>: every page shows that club only (its venues, the staff who work there, their shifts, its
// children, orders and invoices), and emails are signed with its details (shared/templates.js signatureVars).
// It starts on the first club in Setup's list.
const clubKeys = () => clubsLoaded.map(c => c.slug);
const curClub = () => selectedClub(clubKeys());
let clubSiteIds = new Set();
/** Staff who belong to the club: admins, anyone with one of its venues, and people with no venue yet (e.g. applicants). */
const inClub = s => {
  if (s.role === 'admin') return true;
  const ids = [...(s.site_ids || []), s.default_site_id].filter(Boolean);
  return !ids.length || ids.some(id => clubSiteIds.has(id));
};
/** Shifts and time entries at the club's venues (an entry with no venue goes with its person). */
const forClub = rows => (rows || []).filter(r => (r.site_id ? clubSiteIds.has(r.site_id) : state.staff.some(s => s.id === r.staff_id)));
function applyClub() {
  const c = curClub();
  if (!clubKeys().length) { state.sites = state.allSites; state.staff = state.allStaff; clubSiteIds = new Set(state.sites.map(s => s.id)); return; }
  state.sites = state.allSites.filter(s => s.club_slug === c);
  clubSiteIds = new Set(state.sites.map(s => s.id));
  state.staff = state.allStaff.filter(inClub);
}
// Super user (migrations 081, 082): every franchisee with its clubs, for one picker in the header; empty for everyone else.
let superOrgs = [];   // [{ id, name, clubs: [{ slug, label, active }] }]
async function loadSuperOrgs() {
  const { data: isSuper } = await sb.rpc('is_super_user');
  if (!isSuper) return;
  const { data } = await sb.rpc('super_all_clubs');
  const by = new Map();
  for (const r of data || []) {
    const o = by.get(r.org_id) || by.set(r.org_id, { id: r.org_id, name: r.org_name, clubs: [] }).get(r.org_id);
    if (r.slug) o.clubs.push({ slug: r.slug, label: r.label, active: r.active });
  }
  superOrgs = [...by.values()];
}
// The super user's login is in one franchisee at a time (super_switch_org), for every tab and device. If another one
// was opened elsewhere, a tab still showing this one would find nothing, and could save to the wrong one: so before a
// page is drawn, and when coming back to the tab, the login is put back to the franchisee this tab shows (logged).
let orgCheck = null;
function ensureTabOrg() {
  if (!superOrgs.length || !org.id) return Promise.resolve();
  orgCheck ||= (async () => {
    const { data: now, error } = await sb.rpc('current_org_id');
    if (error || !now || now === org.id) return;
    const { error: e2 } = await sb.rpc('super_switch_org', { p_org: org.id });
    toast(e2 ? `This tab shows ${org.name}, but your login is in another franchisee: refresh the page.` : `Back in ${org.name}: another franchisee had been opened in a different tab or device.`, 6000);
  })().catch(() => {}).finally(() => { orgCheck = null; });
  return orgCheck;
}
/** A refresh, when the login was moved elsewhere: go back to the franchisee of the club this tab was on. */
async function backToTabClub() {
  let slug = ''; try { slug = sessionStorage.getItem('ff-club') || ''; } catch { /* storage off */ }
  if (!slug || !superOrgs.length || clubKeys().includes(slug)) return false;
  const o = superOrgs.find(x => x.id !== org.id && x.clubs.some(c => c.slug === slug));
  if (!o) return false;
  const { error } = await sb.rpc('super_switch_org', { p_org: o.id });
  if (error) return false;
  location.reload();
  return true;
}
function renderClubPicker() {
  const el = document.getElementById('roleTitle');
  const clubs = clubsLoaded;
  if (!el) return;
  if (superOrgs.length) return renderSuperPicker(el);
  if (!clubs.length) return;
  const cur = curClub();
  setSelectedClub(cur);
  el.innerHTML = `<select id="clubPick" class="club-pick" aria-label="Club" title="The club every page shows">${clubs.map(c =>
    `<option value="${esc(c.slug)}" ${c.slug === cur ? 'selected' : ''}>${esc(c.label || c.name)}</option>`).join('')}</select>`;
  el.querySelector('#clubPick').onchange = e => pickClub(e.target.value);
}
function pickClub(slug) {
  setSelectedClub(slug); applyClub();
  rotaWeek = null; shiftDay = null; resetActivitiesWeek();   // the rota, Staff shifts and Activities start again on the new club's next booking day
  try { sessionStorage.removeItem(ROTA_WEEK_KEY); } catch { /* storage off */ }
  go(state.tab);
}
// Super user: one list of every franchisee's clubs (grouped by franchisee). A club of another franchisee switches
// to it (super_switch_org, logged) and reloads on that club; a franchisee with no clubs yet can still be opened.
function renderSuperPicker(el) {
  const cur = clubsLoaded.length ? curClub() : '';
  if (cur) setSelectedClub(cur);
  el.innerHTML = `<select id="clubPick" class="club-pick" aria-label="Franchisee and club" title="Super user: any franchisee's club (switching franchisee is logged)">${superOrgs.map(o =>
    `<optgroup label="🛡 ${esc(o.name)}">${o.clubs.length ? o.clubs.map(c =>
      `<option value="${esc(o.id)}|${esc(c.slug)}" ${o.id === org.id && c.slug === cur ? 'selected' : ''}>${esc(c.label)}${c.active ? '' : ' (inactive)'}</option>`).join('')
      : `<option value="${esc(o.id)}|" ${o.id === org.id ? 'selected' : ''}>${esc(o.name)}: no clubs yet</option>`}</optgroup>`).join('')}</select>`;
  const sel = el.querySelector('#clubPick');
  sel.onchange = async () => {
    const [id, slug] = sel.value.split('|');
    if (id === org.id) { if (slug) pickClub(slug); return; }
    sel.disabled = true;
    const { error } = await sb.rpc('super_switch_org', { p_org: id });
    if (error) { sel.disabled = false; return toast(error.message); }
    try { if (slug) sessionStorage.setItem('ff-club', slug); else sessionStorage.removeItem('ff-club'); sessionStorage.removeItem(ROTA_WEEK_KEY); } catch { /* storage off */ }
    forgetView();   // dates, venues and staff picked belong to the other franchisee
    location.reload();
  };
}

// ── Boot ──────────────────────────────────────────────────────

boot();

async function boot() {
  if (!configured) {
    view.innerHTML = `<div class="card msg warn">Not configured yet: add the Supabase URL and key to <code>shared/config.js</code>.</div>`;
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (session && isPasswordRecovery) return renderNewPassword(view, () => location.replace(location.pathname));
  // One sign-in page for everyone: the staff app (its top bar shows 🛠 Admin to those allowed)
  if (!session && !isPasswordRecovery) return location.replace('../app/');
  if (!session) {
    renderLogin(view, { title: 'Sign in', intro: 'Use your Fun Fest account.' });
    return;
  }
  document.getElementById('signout').classList.remove('hidden');
  document.getElementById('signout').onclick = signOut;
  state.me = await registerLogin();
  setRoleTitle(state.me);
  // Managers / Deputies (or Staff) ticked for some admin pages get just those pages, for their own clubs (migration 052)
  if (state.me && state.me.role !== 'admin') {
    await loadOrg(sb).catch(() => {});
    state.areas = ADMIN_AREAS.map(([a]) => a).filter(a => canAdmin(state.me, a, org.details?.permissions));
    state.limited = state.areas.length > 0;
  }
  if (state.me && state.me.role !== 'admin' && !state.limited) return location.replace('../app/');   // no admin pages: the staff app
  if (!state.me || (state.me.role !== 'admin' && !state.limited)) {
    view.innerHTML = `<div class="card msg bad">${esc(session.user.email)} doesn't have admin access. <a href="#" id="so">Sign out</a> and use your admin account, or email <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> for help.</div>`;
    document.getElementById('so').onclick = (e) => { e.preventDefault(); signOut(); };
    return;
  }
  rememberPlace(() => state.tab);   // a refresh also comes back to the same scroll position and open sections
  document.getElementById('appBtn')?.classList.toggle('hidden', !(state.me?.job_role === 'tester' || state.limited));   // testers, and people here for their permitted menus only
  document.getElementById('nav').classList.remove('hidden');
  if (state.limited) {   // only the pages ticked for this role; no Dashboard, Staff, Admin menu or Status
    document.querySelectorAll('#nav > button[data-tab]').forEach(b => b.classList.toggle('hidden', !state.areas.includes(b.dataset.tab)));
    document.getElementById('navAdmin')?.classList.add('hidden');
  }
  const statusBtn = document.getElementById('statusBtn');   // Status sits next to Sign out, not in the tabs
  statusBtn.classList.remove('hidden');   // everyone: it says who is logged in (Managers / Deputies see only that)
  statusBtn.onclick = () => { closeAdminMenu(); statusBtn.blur(); go('status'); };
  if (!state.limited) { loadStatusColour(sb); setInterval(() => loadStatusColour(sb), 15 * 60000); }   // red / green ● Status
  document.querySelectorAll('#nav button[data-tab]').forEach(b => b.onclick = () => {
    closeAdminMenu(); b.blur();
    b.closest('.navmenu')?.classList.add('shut');   // the mouse is still over the menu: keep it shut until it leaves
    go(b.dataset.tab);
  });
  // Admin and Info menus: open on hover (mouse) or tap (touch)
  const menus = [...document.querySelectorAll('#nav .navmenu')];
  menus.forEach(menu => {
    const top = menu.querySelector('.navtop');
    menu.addEventListener('mouseleave', () => menu.classList.remove('shut'));
    top.onclick = (e) => {
      menu.classList.remove('shut');
      e.stopPropagation();
      const open = !menu.classList.contains('open');
      closeAdminMenu();
      menu.classList.toggle('open', open); top.setAttribute('aria-expanded', open);
    };
    menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => { closeAdminMenu(); a.blur(); }));
  });
  document.addEventListener('click', e => { if (!menus.some(m => m.contains(e.target))) closeAdminMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAdminMenu(); });
  const mine = state.limited ? (await sb.rpc('my_club_slugs')).data || [] : null;   // Managers / Deputies: their clubs only
  await Promise.all([loadRef(), loadClubs(sb, undefined, mine).then(setClubsFromDb), loadOrg(sb).then(() => state.limited ? null : ensureConn()),   // the WordPress login is kept per franchisee, so after loadOrg
    state.limited ? null : loadSuperOrgs().catch(() => {})]);
  if (await backToTabClub()) return;
  if (superOrgs.length) { window.addEventListener('focus', ensureTabOrg); document.addEventListener('visibilitychange', () => { if (!document.hidden) ensureTabOrg(); }); }
  renderClubPicker();
  applyClub();
  if (!state.limited) import('./recruitinbox.js').then(m => m.moveRecruitFiles()).then(n => { if (n) toast(`${n} recruitment file${n === 1 ? '' : 's'} from email added to Employees`); }).catch(() => {});   // migration 078
  setHelpContact({ name: org.name, phone: org.details?.phone, email: org.details?.sendFrom });
  sb.rpc('is_platform_owner').then(({ data }) => { if (data) document.getElementById('navFranchisees')?.classList.remove('hidden'); });   // clubs from the database   // ensureConn: restore the WordPress login if the browser cleared it
  if (location.hash === '#dob-import') {               // opened by the head office dates-of-birth bookmark
    const { listenForDobs } = await import('./dobimport.js');
    listenForDobs();
    return;
  }
  if (['#register-auto', '#register-now'].includes(location.hash)) {   // (register-now: Load now was pressed) opened by the Chrome extension for the automatic register load
    if (state.limited) return void window.postMessage({ ffx: 'to-ext', m: { type: 'ff-noadmin' } }, location.origin);
    const { listenForDobs } = await import('./dobimport.js');
    return listenForDobs(null, { auto: true, again: location.hash === '#register-now' });
  }
  if (['#payments-auto', '#payments-now'].includes(location.hash)) {   // the same for PonchoPay
    if (state.limited) return void window.postMessage({ ffx: 'to-ext', m: { type: 'ff-noadmin' } }, location.origin);
    return listenForPonchoPay(null, { auto: true, now: location.hash === '#payments-now' });
  }
  if (!state.limited) import('./registerauto.js').then(m => m.sendSchedule(sb, clubsLoaded.some(c => featureOn('payments', c, clubsLoaded)))).catch(() => {});   // the extension, if there is one, follows the order schedule
  if (location.hash === '#payments-import') {          // opened by the "PonchoPay Sync" bookmark on PonchoPay
    return listenForPonchoPay(() => go('payments'));
  }
  // Refreshing keeps you on the page you were on (its name is in the address after #); otherwise Dashboard › Register
  const page = decodeURIComponent(location.hash.slice(1));
  go(PAGES.includes(page) ? page : 'today');
}
const allowed = tab => !state.limited || state.areas.includes(tab) || tab === 'status';
// Features per club (migration 083, shared/features.js): what the super user switched on for the club picked
const feat = key => featureOn(key, clubsLoaded.find(c => c.slug === curClub()), clubsLoaded);
const todayTabs = () => TODAY_TABS.filter(([k]) => feat(TODAY_FEATURE[k]));
function tabOk(tab) {
  if (tab === 'reports' && !state.limited) return reportsOn().length > 0;
  if (tab === 'payroll') return !state.limited && canEditAdmin() && feat('payroll');   // Admins only, not Testers (the database checks too)
  if (TAB_FEATURE[tab]) return feat(TAB_FEATURE[tab]);
  if (tab === 'today' || tab === 'rota') return todayTabs().length > 0;
  if (tab === 'forms') return feat('onboarding') || feat('accidents');
  return true;
}
function applyFeatureNav() {
  document.querySelectorAll('#nav button[data-tab]').forEach(b => b.classList.toggle('feat-off', !tabOk(b.dataset.tab)));
}

async function loadRef() {
  const [st, si, se, rq] = await Promise.all([
    sb.from(state.limited ? 'staff_names' : 'staff').select('*').order('name'),   // Managers / Deputies: names only, no pay or contact details
    sb.from('sites').select('*').order('name'),
    sb.from('settings').select('*').single(),
    state.limited ? { count: 0 } : sb.from('correction_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  state.allStaff = (st.data || []).filter(x => !x.is_super); state.allSites = si.data || []; state.settings = se.data || {};
  applyClub();
  const rc = document.getElementById('reqCount');
  rc.textContent = rq.count || ''; rc.classList.toggle('hidden', !rq.count);
  const dot = document.getElementById('reqDot');   // the same count on the Admin menu, so it shows when the menu is closed
  if (dot) { dot.textContent = rq.count || ''; dot.classList.toggle('hidden', !rq.count); }
}

function closeAdminMenu() {   // closes every top-bar menu (Admin, Info)
  document.querySelectorAll('#nav .navmenu').forEach(m => { m.classList.remove('open'); m.querySelector('.navtop')?.setAttribute('aria-expanded', 'false'); });
}

function go(tab) {
  if (!allowed(tab)) tab = state.areas[0];   // Managers / Deputies: only the pages ticked for their role
  applyFeatureNav();
  if (!tabOk(tab)) tab = ['today', 'staff', 'history'].find(t => allowed(t) && tabOk(t)) || tab;   // switched off for this club
  state.tab = tab;
  location.hash = tab;
  document.querySelectorAll('#nav button[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('statusBtn')?.classList.toggle('active', tab === 'status');
  document.querySelector('#navAdmin .navtop')?.classList.toggle('active', !!document.querySelector(`#navAdmin [data-tab="${tab}"]`));
  view.innerHTML = '<p class="center muted">Loading…</p>';
  renderClubPicker();   // Setup may have added, renamed or removed a club
  // Managers / Deputies (limited mode): orders only for a club they're on shift at (migration 069; the database checks it too)
  if (state.limited && ['payments', 'invoices'].includes(tab)) return onShiftGate(tab);
  if (superOrgs.length) return ensureTabOrg().then(() => { if (state.tab === tab) runTab(tab); });
  runTab(tab);
}
async function onShiftGate(tab) {
  const slugs = await rpc('my_onshift_club_slugs').catch(() => null);
  if (state.tab !== tab) return;   // moved on while checking
  if (Array.isArray(slugs) && !slugs.includes(curClub())) {
    view.innerHTML = `<div class="card stack"><h2>${tab === 'payments' ? 'Payments' : 'Invoices'}</h2>
      <div class="msg info">🔒 Orders and payments for ${esc(clubLabel(curClub()) || 'this club')} can only be seen while you’re on shift there. Start your shift in the staff app first${slugs.length ? `, or pick ${esc(slugs.map(clubLabel).join(' / '))} at the top` : ''}.</div></div>`;
    return;
  }
  runTab(tab);
}
function runTab(tab) {
  ({ today: tabToday, rota: () => { todayTab = 'rota'; go('today'); }, entries: tabEntries, requests: tabRequests, reports: tabReports,
     staff: tabStaff, forms: () => tabForms({ view, dlg, me: state.me, staff: state.staff, staffName, open: (t, sub) => { if (t === 'today') todayTab = sub; if (t === 'staff') staffGroup = sub; go(t); } }), sites: tabSetupPage, franchisees: () => tabFranchisees({ sb, view, dlg }), settings: tabSetupPage, invoices: () => tabAdmin(view, dlg), pnl: () => import('./pnl.js').then(m => m.tabPnl({ sb, view, club: curClub(), clubLabel, sites: state.sites, allSites: state.allSites, staff: state.allStaff, rules: payRules() })), payroll: () => import('./payroll.js').then(m => m.tabPayroll({ sb, view, dlg, clubLabel, sites: state.allSites, holidayRate: holidayPayRate(), business: org.name || brand(),
       paidMins: e => calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id)).paidMins, range: rangeTs, openPerson: (id, after) => staffHub(state.allStaff.find(s => s.id === id), 'pay', after) })),
     payments: () => tabPayments({ view, dlg, me: state.me }), status: () => tabStatus({ view, email: state.me.email, limited: state.limited, club: CLUBS[curClub()]?.base, feat }), history: () => tabHistory({ sb, view, club: curClub(), clubLabel, staffName, siteName, clubSiteIds }), admin: () => go('invoices') }[tab] || tabToday)();
}

// ── Dashboard (was Today) ───────────────────────────────────

// ── Dashboard (sub-tabs: Staff shifts, Register, Accident forms, Activities) ──
const TODAY_TABS = [['children', 'Register'], ['shifts', 'Staff shifts'], ['accidents', 'Accident forms'], ['safety', 'Safety checks'], ['risk', 'Risk assessments'], ['rota', 'Rota'], ['activities', 'Activities'], ['send', 'Child details']];
let todayTab = 'children';   // the Register opens first
remember('todayTab', () => todayTab, v => { todayTab = v; });   // a refresh stays on the same sub-tab (shared/keep.js)
function todayTabsHTML() {
  return `<div class="subtabs">${todayTabs().map(([k, l]) => `<button data-tt="${k}" class="${todayTab === k ? 'active' : ''}">${l}</button>`).join('')}</div>`;
}
function wireTodayTabs() {
  view.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { todayTab = b.dataset.tt; tabToday(); });
  safetyBadge();
}
// Safety problems still to put right: the number on the Safety checks sub-tab
function safetyBadge() {
  const b = view.querySelector('[data-tt=safety]');
  if (b) safetyCount(sb, curClub()).then(n => { if (b.isConnected) b.innerHTML = `Safety checks${n ? ` <span class="pill bad" title="${n} with something to put right">${n}</span>` : ''}`; }).catch(() => {});
}
async function tabToday() {
  if (superOrgs.length) await ensureTabOrg();
  const tt = todayTabs();
  if (!tt.length) { view.innerHTML = '<div class="card msg info">Nothing on the Dashboard is switched on for this club.</div>'; return; }
  if (!tt.some(([k]) => k === todayTab)) todayTab = tt[0][0];
  if (todayTab === 'shifts') return todayShifts();
  if (todayTab === 'rota') return tabRota();
  if (todayTab === 'send') {
    view.innerHTML = `${todayTabsHTML()}<div id="todayPane"><p class="center muted">Loading…</p></div>`;
    wireTodayTabs();
    return sendChildrenPane(document.getElementById('todayPane'), { sb, dlg, club: curClub(), me: state.me });
  }
  if (todayTab === 'safety') {
    view.innerHTML = `${todayTabsHTML()}<div id="todayPane"><p class="center muted">Loading…</p></div>`;
    wireTodayTabs();
    return safetyPane(document.getElementById('todayPane'), { sb, dlg, club: curClub(), clubLabel, me: state.me, changed: safetyBadge });
  }
  if (todayTab === 'risk') {
    view.innerHTML = `${todayTabsHTML()}<div id="todayPane"><p class="center muted">Loading…</p></div>`;
    wireTodayTabs();
    return riskPane(document.getElementById('todayPane'), { sb, dlg, club: curClub(), clubLabel, me: state.me, nextDay: nextBookingDay, staff: state.staff.filter(s => s.status === 'active' || s.status === 'invited').map(s => s.name).sort() });
  }
  if (todayTab === 'activities') {
    view.innerHTML = `${todayTabsHTML()}<div id="todayPane"><p class="center muted">Loading…</p></div>`;
    wireTodayTabs();
    return activitiesPane(document.getElementById('todayPane'), { sb, club: curClub(), clubLabel, nextDay: nextBookingDay });
  }
  view.innerHTML = `${todayTabsHTML()}<div id="todayPane"><p class="center muted">Loading…</p></div>`;
  wireTodayTabs();
  const ctx = { dlg, me: state.me, staffName, staff: state.allStaff };
  const pane = document.getElementById('todayPane');
  return todayTab === 'accidents' ? accidentsPane(pane, ctx) : attendancePane(pane, ctx);
}

/** The club's next day with bookings, today or later (today when nothing is booked ahead). */
async function nextBookingDay() {
  const c = curClub();
  return (c && await nextBookedDay(c, addDays(today(), -1)).catch(() => null)) || today();
}

// Staff shifts: the day shown (starts on the club's next booking day; the date picker changes it)
let shiftDay = null;
remember('shiftDay', () => shiftDay || undefined, v => { shiftDay = v; }, { daily: true });

async function todayShifts() {
  if (!shiftDay) shiftDay = await nextBookingDay();
  const d = shiftDay, isToday = d === today(), past = d < today();
  const [from, to] = rangeTs(d, d);
  const [open, plans, done] = (await Promise.all([
    sb.from('time_entries').select('*').is('actual_end', null).order('actual_start'),
    sb.from('planned_shifts').select('*').eq('shift_date', d).order('expected_start'),
    sb.from('time_entries').select('*').gte('actual_start', from).lt('actual_start', to),
  ])).map(r => forClub(r.data));
  const startedIds = new Set((done || []).map(e => e.staff_id));
  const nowLocal = localTime(new Date());
  const notIn = (plans || []).filter(p => !startedIds.has(p.staff_id));

  view.innerHTML = `${todayTabsHTML()}
    <div class="card">
      <h2>Find staff</h2>
      <form id="search" class="toolbar" role="search">
        <label style="flex:1 1 260px">Search staff
          <input id="q" type="search" placeholder="Name, email, phone or venue" value="${esc(staffSearch.q)}" autocomplete="off"></label>
        <label>Status<select id="qs">
          ${[['current', 'Current (invited or active)'], ['', 'All'], ['pending', 'Pending'], ['active', 'Active'], ['invited', 'Invited'], ['left', 'Left'], ['archived', 'Archived'], ['admin', 'Admins']]
            .map(([v, l]) => `<option value="${v}" ${staffSearch.status === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <button class="primary">🔍 Search</button>
        <button type="button" id="qClear">Clear</button>
      </form>
      <div id="qResults"></div>
    </div>
    <div class="card">
      <div class="toolbar">
        <label>Day<span class="daynav"><button type="button" id="shPrev" title="Previous day" aria-label="Previous day">‹</button><input type="date" id="shDay" value="${d}"><button type="button" id="shNext" title="Next day" aria-label="Next day">›</button></span></label>
        <button type="button" id="shBooked" title="The next day with bookings at ${esc(clubLabel(curClub()))}">Next booking day</button>
        ${isToday ? '' : '<button type="button" id="shToday">Today</button>'}
      </div>
      <div class="stats">
        <div class="stat"><div class="v">${plans.length}</div><div class="k">On the rota ${isToday ? 'today' : dayLabel(d)}</div></div>
        <div class="stat"><div class="v">${open.length}</div><div class="k">On shift now</div></div>
        ${isToday || past ? `<div class="stat"><div class="v">${notIn.filter(p => past || p.expected_start.slice(0,5) < nowLocal).length}</div><div class="k">${past ? 'Didn’t clock in' : 'Late / not in yet'}</div></div>` : ''}
      </div>
      <h2>On the rota · ${isToday ? 'today, ' : ''}${dayLabel(d)}</h2>
      ${plans.length ? `<div class="table-wrap"><table><tr><th>Staff</th><th>Venue</th><th>Expected</th><th>${past ? 'Worked' : isToday ? 'Now' : ''}</th>${isToday ? '<th></th>' : ''}</tr>
        ${plans.map(p => {
          const on = open.find(e => e.staff_id === p.staff_id && localDate(e.actual_start) === d);
          const worked = done.filter(e => e.staff_id === p.staff_id && e.actual_end);
          const status = on ? `<span class="pill info">On shift</span> <span class="small">since ${localTime(on.actual_start)}</span>`
            : worked.length ? `<span class="pill ok">Worked</span> <span class="small">${worked.map(e => `${localTime(e.actual_start)}–${localTime(e.actual_end)}`).join(', ')}</span>`
            : past ? '<span class="pill bad">Didn’t clock in</span>'
            : isToday && p.expected_start.slice(0,5) < nowLocal ? '<span class="pill bad">Late</span>' : '';
          // today: start or stop their shift from here (e.g. when their phone won't clock in)
          const live = open.find(e => e.staff_id === p.staff_id);
          const btn = !isToday ? '' : `<td><div class="actions">${live
            ? `<button class="danger" data-stop="${live.id}">■ Stop shift</button>`
            : `<button class="primary" data-start="${p.staff_id}" data-site="${p.site_id || ''}">▶ Start shift</button>`}</div></td>`;
          return `<tr><td>${esc(staffName(p.staff_id))}</td><td>${esc(siteName(p.site_id))}</td>
            <td>${p.expected_start.slice(0,5)}–${p.expected_end.slice(0,5)}</td><td>${status}</td>${btn}</tr>`;
        }).join('')}</table></div>`
        : `<p class="muted">Nobody is on the rota at ${esc(clubLabel(curClub()))} on ${dayLabel(d)}. Add shifts on <b>Dashboard › Rota</b>.</p>`}
    </div>
    <div class="card"><h2>On shift now</h2>
      ${open.length ? `<table><tr><th>Staff</th><th>Venue</th><th>Started</th><th class="num">So far</th><th></th></tr>
        ${open.map(e => `<tr><td>${esc(staffName(e.staff_id))}</td><td>${esc(siteName(e.site_id))}</td>
          <td>${localDate(e.actual_start) === today() ? '' : dayLabel(localDate(e.actual_start)) + ' '}${localTime(e.actual_start)}</td>
          <td class="num">${fmtHours(Math.round((Date.now() - new Date(e.actual_start)) / 60000))}</td>
          <td><div class="actions"><button class="danger" data-stop="${e.id}">■ Stop shift</button><button data-edit="${e.id}">Edit</button></div></td></tr>`).join('')}</table>`
        : '<p class="muted">Nobody is on shift.</p>'}
    </div>`;
  wireTodayTabs();
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editEntry(open.find(e => e.id === b.dataset.edit), tabToday));
  // ▶ Start shift / ■ Stop shift: now, recorded as done by this admin (in the change history)
  view.querySelectorAll('[data-start]').forEach(b => b.onclick = async () => {
    const who = staffName(b.dataset.start), at = siteName(b.dataset.site);
    if (!confirmBox(`Start ${who}'s shift${b.dataset.site ? ` at ${at}` : ''} now (${localTime(new Date())})?`)) return;
    b.disabled = true;
    try {
      await rpc('admin_start_shift', { p_staff: b.dataset.start, p_site: b.dataset.site || null, p_reason: `Started on Staff shifts by ${state.me.name || state.me.email}` });
      toast(`${who}'s shift started`); todayShifts();
    } catch (x) {
      b.disabled = false;
      toast(/admin_start_shift|schema cache/i.test(x.message) ? 'Run supabase/040_admin_start_shift.sql in Supabase first.' : x.message, 6000);
    }
  });
  view.querySelectorAll('[data-stop]').forEach(b => b.onclick = async () => {
    const e = open.find(x => x.id === b.dataset.stop);
    if (!e || !confirmBox(`Stop ${staffName(e.staff_id)}'s shift now (${localTime(new Date())})? Started ${localTime(e.actual_start)}.`)) return;
    b.disabled = true;
    try {
      await rpc('admin_update_entry', { p_entry: e.id, p_start: e.actual_start, p_end: new Date().toISOString(), p_reason: `Stopped on Staff shifts by ${state.me.name || state.me.email}` });
      toast(`${staffName(e.staff_id)}'s shift stopped`); todayShifts();
    } catch (x) { b.disabled = false; toast(x.message, 6000); }
  });
  const showDay = day => { shiftDay = day || today(); todayShifts(); };
  document.getElementById('shDay').onchange = e => showDay(e.target.value);
  document.getElementById('shPrev').onclick = () => showDay(addDays(d, -1));
  document.getElementById('shNext').onclick = () => showDay(addDays(d, 1));
  document.getElementById('shToday')?.addEventListener('click', () => showDay(today()));
  document.getElementById('shBooked').onclick = async () => {
    const c = curClub(), next = c && await nextBookedDay(c, d).catch(() => null);
    if (!next) return toast('No later bookings found.');
    showDay(next);
  };

  // ── Staff search: details plus where each person is today ──
  const todayStatus = id => {
    const o = (open || []).find(e => e.staff_id === id);
    if (o) return `<span class="pill info">On shift</span> <span class="small">since ${localTime(o.actual_start)} · ${esc(siteName(o.site_id))}</span>`;
    const w = (done || []).filter(e => e.staff_id === id && e.actual_end);
    if (w.length) return `<span class="pill ok">Worked</span> <span class="small">${w.map(e => `${localTime(e.actual_start)}–${localTime(e.actual_end)}`).join(', ')}</span>`;
    const p = (plans || []).find(x => x.staff_id === id);
    if (p) return `${p.expected_start.slice(0,5) < nowLocal ? '<span class="pill bad">Late</span>' : '<span class="pill warn">Due</span>'} <span class="small">${p.expected_start.slice(0,5)}–${p.expected_end.slice(0,5)} · ${esc(siteName(p.site_id))}</span>`;
    return `<span class="small muted">Not working ${isToday ? 'today' : 'that day'}</span>`;
  };
  const results = document.getElementById('qResults');
  const runSearch = () => {
    const q = staffSearch.q.trim();
    if (!q && staffSearch.status === 'current') {
      results.innerHTML = '<p class="small muted">Type a name, email, phone number or venue, then press Search.</p>';
      return;
    }
    const found = state.staff.filter(s => staffMatches(s, q, staffSearch.status, s.default_site_id ? siteName(s.default_site_id) : ''));
    results.innerHTML = `
      <p class="small muted">Found ${found.length} of ${state.staff.length} staff</p>
      ${found.length ? `<div class="table-wrap"><table>
        <tr><th>Name</th><th>Login email</th><th>Phone</th><th>Venue</th><th>Status</th><th>${isToday ? 'Today' : esc(dayLabel(d))}</th><th></th></tr>
        ${found.map(s => `<tr>
          <td><strong>${esc(s.name)}</strong>${jobRole(s) !== 'play_worker' ? ` <span class="pill info">${roleLabel(jobRole(s))}</span>` : ''}</td>
          <td class="small">${esc(s.email)}</td>
          <td class="small">${s.phone ? `<a href="tel:${esc(s.phone.replace(/\s/g, ''))}">${esc(s.phone)}</a>` : ''}</td>
          <td>${esc(s.default_site_id ? siteName(s.default_site_id) : '')}</td>
          <td>${staffPill(s)}</td>
          <td>${todayStatus(s.id)}</td>
          <td><div class="actions">
            ${(open || []).some(e => e.staff_id === s.id) ? `<button data-sedit="${s.id}">End / edit shift</button>` : ''}
            ${isCurrent(s) ? `<button data-sinv="${s.id}">Invite</button>` : ''}
            <button data-sed="${s.id}">Admin</button>
          </div></td></tr>`).join('')}
      </table></div>` : '<p class="muted">No staff match your search.</p>'}`;
    results.querySelectorAll('[data-sed]').forEach(b => b.onclick = () => editStaff(state.staff.find(x => x.id === b.dataset.sed), tabToday, { readOnly: !canEditAdmin() }));
    results.querySelectorAll('[data-sinv]').forEach(b => b.onclick = () => invite(state.staff.find(x => x.id === b.dataset.sinv)));
    results.querySelectorAll('[data-sedit]').forEach(b => b.onclick = () => editEntry(open.find(e => e.staff_id === b.dataset.sedit), tabToday));
  };
  const qi = document.getElementById('q'), qs = document.getElementById('qs');
  const run = () => { staffSearch.q = qi.value; staffSearch.status = qs.value; runSearch(); };
  document.getElementById('search').onsubmit = (ev) => { ev.preventDefault(); run(); };
  qi.oninput = run;
  qs.onchange = run;
  document.getElementById('qClear').onclick = () => { qi.value = ''; qs.value = 'current'; run(); qi.focus(); };
  runSearch();
}

// ── Rota (expected shift times) ──────────────────────────────

// The week shown on the rota survives a refresh of this tab; a new tab or window starts at the week of the
// club's next booking day (today or later), or this week when there are no bookings ahead
const ROTA_WEEK_KEY = 'ff-rota-week';
let rotaWeek = (() => { try { const w = sessionStorage.getItem(ROTA_WEEK_KEY); return /^\d{4}-\d{2}-\d{2}$/.test(w || '') ? mondayOf(w) : null; } catch { return null; } })();
// The venue picked on the rota is remembered in this browser, so a refresh comes back to it
const ROTA_SITE_KEY = 'ff-rota-site';
let rotaSite = (() => { try { return localStorage.getItem(ROTA_SITE_KEY); } catch { return null; } })();
const rememberRotaSite = id => { try { localStorage.setItem(ROTA_SITE_KEY, id); } catch { /* storage off: just not remembered */ } };

async function tabRota() {
  if (!rotaWeek) rotaWeek = mondayOf(await nextBookingDay());
  try { sessionStorage.setItem(ROTA_WEEK_KEY, rotaWeek); } catch { /* storage off: just not remembered */ }
  if (!state.sites.length) { view.innerHTML = `${todayTabsHTML()}<div class="card msg warn">${esc(clubLabel(curClub()) || 'This club')} has no clock-in venues yet: <b>Setup › Business and clubs</b> › “Set up the venue” under the club.</div>`; wireTodayTabs(); return; }
  if (!state.sites.some(s => s.id === rotaSite)) rotaSite = state.sites.find(s => s.active)?.id || state.sites[0].id;
  const week = [...Array(7)].map((_, i) => addDays(rotaWeek, i));
  const club = state.sites.find(s => s.id === rotaSite)?.club_slug;
  const [{ data: plans }, booked] = await Promise.all([
    sb.from('planned_shifts').select('*').gte('shift_date', week[0]).lte('shift_date', week[6]),
    club ? openDays(sb, club, week).catch(() => week) : Promise.resolve(week),
  ]);
  // Only the club's opening days (days with bookings), plus any day already on this venue's rota
  const days = week.filter(d => booked.includes(d) || (plans || []).some(p => p.site_id === rotaSite && p.shift_date === d));
  // Active staff (not admins) ticked for this venue, plus anyone already on this week's rota here
  const plannedHere = s => (plans || []).some(p => p.staff_id === s.id && p.site_id === rotaSite);
  const worksHere = s => (s.site_ids || []).includes(rotaSite);
  // every active member of staff in the franchisee, not only the club picked in the header, so someone from
  // another club (or not ticked for any of this club's venues) can still be put on this rota
  const team = state.allStaff.filter(s => s.status === 'active' && s.role !== 'admin');
  // Grid rows: everyone who could work here. Those with no shift here this week start off the rota and are
  // listed at the bottom (venue's staff first, then other active staff); picking one brings their row up.
  const people = state.allStaff.filter(s => plannedHere(s) || team.includes(s))
    .sort((a, b) => (plannedHere(b) - plannedHere(a)) || (worksHere(b) - worksHere(a)) || a.name.localeCompare(b.name));
  const planOf = (sid, d) => (plans || []).find(p => p.staff_id === sid && p.shift_date === d);
  const { data: locks } = await sb.from('locked_periods').select('*');
  // classrooms used per day at this venue (P&L rent, migration 080); no row = 1
  const { data: roomRows } = await sb.from('venue_rooms').select('day,classrooms').eq('site_id', rotaSite).gte('day', week[0]).lte('day', week[6]);
  const roomsOf = d => { const r = (roomRows || []).find(x => x.day === d); return r ? +r.classrooms : 1; };
  const locked = d => (locks || []).some(l => d >= l.period_start && d <= l.period_end);
  // each age group's key person per day (migration 100), for clubs that use the Register
  const keysOn = !!club && feat('children');
  const { data: keyRows } = keysOn ? await sb.from('key_people_plan').select('day,age_group,staff_id,staff_name').eq('club', club).gte('day', week[0]).lte('day', week[6]) : { data: [] };
  const keyOf = (d, g) => (keyRows || []).find(r => r.day === d && r.age_group === g);
  // children booked per day in the two age groups, and the staff they need at the ratios in Setup › Staff rules
  setAgeGroups(org.details?.ageGroups, { '3-4': state.settings.ratio_3_4, '5-7': state.settings.ratio_5_7, '8-12': state.settings.ratio_8_12 });
  const kids = club ? childrenByGroup(await liveLines(sb, club, days).catch(() => [])) : {};
  const RATIO = Object.fromEntries(ageGroups().map(g => [g.label, g.ratio]));
  const { amBefore, pmAfter } = sessionTimes();
  // A grid under the day headings: children in each session per age group, staff needed, and staff on the rota
  const need = (d, sess) => { const k = kids[d]; return k ? AGE_GROUPS.reduce((n, g) => n + staffNeeded(k[g][sess], RATIO[g]), 0) : 0; };
  // one row per age group, each day showing "AM / PM"
  const ampm = (am, pm) => `<span class="am">${am}</span><span class="sep">/</span><span class="pm">${pm}</span>`;
  const kidRow = g => `<tr class="rota-kids"><td>Kids ${g} <span class="muted">(AM / PM)</span></td>${days.map(d => `<td>${ampm(kids[d]?.[g].am ?? 0, kids[d]?.[g].pm ?? 0)}</td>`).join('')}</tr>`;
  const kidsGrid = club && Object.keys(kids).length ? `
        ${AGE_GROUPS.map(kidRow).join('')}
        <tr class="rota-kids total"><td><b>Total children</b> <span class="muted">(AM / PM)</span></td>${days.map(d => { const t = kidsTotal(kids[d]); return `<td><b>${ampm(t.am, t.pm)}</b></td>`; }).join('')}</tr>
        <tr class="rota-kids need"><td title="${AGE_GROUPS.map(g => `1 staff per ${RATIO[g]} aged ${g}`).join(', ')} (Setup › Staff rules), for each group">Staff needed <span class="muted">(AM / PM)</span></td>${days.map(d => `<td>${ampm(need(d, 'am'), need(d, 'pm'))}</td>`).join('')}</tr>
        <tr class="rota-kids have"><td title="Staff on the rota below working that session (AM: starting before ${amBefore}, PM: finishing after ${pmAfter})">On rota <span class="muted">(AM / PM)</span></td>${days.map(d => `<td><span class="am" data-cover="${d}|am" data-need="${need(d, 'am')}"></span><span class="sep">/</span><span class="pm" data-cover="${d}|pm" data-need="${need(d, 'pm')}"></span></td>`).join('')}</tr>` : '';

  if (state.tab !== 'today' || todayTab !== 'rota') return;   // moved to another page while loading
  view.innerHTML = `${todayTabsHTML()}
    <div class="card">
      <div class="toolbar">
        <label>Venue<select id="site">${siteOptions(rotaSite)}</select></label>
        <label>Week starting<input type="date" id="week" value="${rotaWeek}"></label>
        <button id="prev">← Prev</button><button id="next">Next →</button>
        <button id="copyAny" title="Copy the shifts from one rota day into other days of this week">⧉ Copy rota day…</button>
      </div>
      <div class="toolbar">
        <label>Template start<input type="time" id="tS" value="${defaultHours().start}"></label>
        <label>Template end<input type="time" id="tE" value="${defaultHours().end}"></label>
        <label>Break (mins)<input type="number" id="tB" value="${breakRules().default_break_mins}" min="0" style="width:90px"></label>
        <button id="fill" title="Fills every open day for the staff on the rota">Fill open days for everyone on the rota</button>
        <button id="clear" class="danger">Clear this venue's week</button>
      </div>
      <div class="msg small" id="rotaEmpty" ${people.some(plannedHere) ? 'hidden' : ''}>Nobody is on the rota at ${esc(siteName(rotaSite))} this week yet: pick staff from <b>Active staff</b> below.</div>
      <p class="muted small">${club ? `Showing the days with bookings at ${esc(clubLabel(club))} and active staff only.` : 'This venue isn\'t linked to a club, so every day is shown (Clubs tab › edit venue).'} Press <b>✕ Not working</b> under a day to take someone off just that day (or <b>＋ Add day</b> to put it back), then <b>Save rota</b>. Cells planned at another venue are shown greyed out. Use <b>⧉ Copy rota day…</b> (or <b>⧉ Copy…</b> under a day) to copy shifts from the previous rota day or any rota day into the days you choose.</p>
      ${days.length ? '' : `<div class="msg warn">No bookings this week. <button id="nextOpen">Go to the next week with bookings</button></div>`}
      <div class="table-wrap" ${days.length ? '' : 'hidden'}><table class="rota">
        <tr><th>Staff</th>${days.map(d => `<th>${dayLabel(d)}${locked(d) ? ' 🔒' : `<br><button type="button" class="copyday small" data-day="${d}" title="Copy the shifts from another rota day into this day">⧉ Copy…</button>`}</th>`).join('')}</tr>
        ${kidsGrid}
        ${people.map(p => {
          const anyBreak = days.map(d => planOf(p.id, d)).find(x => x && x.site_id === rotaSite)?.unpaid_break_mins;
          return `<tr data-staff="${p.id}" ${plannedHere(p) ? '' : 'hidden'}><td class="name">${esc(p.name)}
              <button type="button" class="small rotaOff" title="Take ${esc(p.name)} off this week's rota at this venue (clears their times here; saved when you press Save rota)">✕</button>
              <input type="hidden" class="brk" value="${anyBreak ?? breakRules().default_break_mins}"></td>
            ${days.map(d => {
              const pl = planOf(p.id, d);
              if (pl && pl.site_id !== rotaSite) return `<td><div class="other">${esc(siteName(pl.site_id))}<br>${pl.expected_start.slice(0,5)}–${pl.expected_end.slice(0,5)}</div></td>`;
              const dis = locked(d) ? 'disabled' : '';
              return `<td><div class="cell ${pl ? '' : 'off'}" data-day="${d}">
                <input type="time" class="s" value="${pl ? pl.expected_start.slice(0,5) : ''}" ${dis}>
                <input type="time" class="e" value="${pl ? pl.expected_end.slice(0,5) : ''}" ${dis}>
                ${dis ? '' : `<button type="button" class="small daybtn"></button>`}</div></td>`;
            }).join('')}</tr>`;
        }).join('')}
        ${keysOn ? AGE_GROUPS.map(g => `<tr class="rota-keys"><td title="The key person for children aged ${esc(g)}: shown on the Register and in the staff app (Ofsted). Change it for one child on the Register › 👤 Key people.">👤 Key person ${esc(g)}<br><button type="button" class="small keyall" data-g="${esc(g)}" title="Use the first one chosen on the other days they're working">Copy across</button></td>
          ${days.map(d => `<td><select class="keyp" data-day="${d}" data-g="${esc(g)}" aria-label="Key person ${esc(g)}, ${esc(dayLabel(d))}">${keyOf(d, g) ? `<option value="${esc(keyOf(d, g).staff_id || 'gone')}" selected>${esc(keyOf(d, g).staff_name)}</option>` : ''}</select></td>`).join('')}</tr>`).join('') : ''}
        <tr class="rota-rooms"><td title="Classrooms used at ${esc(siteName(rotaSite))} that day (for the P&amp;L rent: classrooms × rent per day). 1 unless changed.">🏫 Classrooms</td>
          ${days.map(d => `<td><input type="number" class="rooms" data-day="${d}" min="0" max="50" step="0.5" value="${roomsOf(d)}" ${locked(d) ? 'disabled' : ''} style="width:4.5rem"></td>`).join('')}</tr>
      </table></div>
      <p><button class="primary" id="save">Save rota</button></p>
    </div>
    <div class="card" id="rotaPool">
      <h3 style="margin-top:0">Active staff</h3>
      <p class="small muted" style="margin-top:0">Pick someone to put them on this week's rota at ${esc(siteName(rotaSite))}, then give them their shifts above.</p>
      <div class="pool" data-pool="here"></div>
      <details class="pool-other"><summary class="small">Other active staff (not ticked to work at ${esc(siteName(rotaSite))})</summary><div class="pool" data-pool="other"></div></details>
    </div>`;

  const $ = id => document.getElementById(id);
  wireTodayTabs();
  $('site').onchange = e => { rotaSite = e.target.value; rememberRotaSite(rotaSite); tabRota(); };
  $('week').onchange = e => { rotaWeek = mondayOf(e.target.value); tabRota(); };
  $('prev').onclick = () => { rotaWeek = addDays(rotaWeek, -7); tabRota(); };
  $('next').onclick = () => { rotaWeek = addDays(rotaWeek, 7); tabRota(); };
  // ── On the rota (rows shown) / not yet (listed in Active staff at the bottom) ──
  const byId = new Map(people.map(p => [p.id, p]));
  const rowHasTimes = tr => [...tr.querySelectorAll('.cell input')].some(i => i.value);
  // staff on the rota for each session, from the times in the grid (updates as they're typed)
  // 👤 Key people: the staff with times that day, plus the one chosen (marked when they're no longer working that day)
  const keySels = d => [...view.querySelectorAll(`.keyp[data-day="${d}"]`)];
  const setKey = (sel, id, name) => { if (id && ![...sel.options].some(o => o.value === id)) sel.add(new Option(name || byId.get(id)?.name || '', id)); sel.value = id || ''; };
  const updateKeys = () => { if (!keysOn) return; days.forEach(d => {
    const on = gridShifts(d).map(x => byId.get(x.staff_id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    keySels(d).forEach(sel => {
      const v = sel.value, name = (sel.selectedOptions[0]?.text || '').replace(/ \(not on this day\)$/, ''), off = !!v && !on.some(p => p.id === v);
      sel.replaceChildren(new Option('–', ''), ...on.map(p => new Option(p.name, p.id)), ...(off ? [new Option(`${name} (not on this day)`, v)] : []));
      sel.value = v; sel.classList.toggle('bad', off && !sel.disabled);
    });
  }); };
  const updateCover = () => { updateKeys(); view.querySelectorAll('[data-cover]').forEach(td => {
    const [d, sess] = td.dataset.cover.split('|');
    const n = [...view.querySelectorAll(`tr[data-staff]:not([hidden]) .cell[data-day="${d}"]`)].filter(c => {
      const st = c.querySelector('.s').value, en = c.querySelector('.e').value;
      return st && en && (sess === 'am' ? st < amBefore : en > pmAfter);
    }).length;
    td.textContent = n;
    td.classList.toggle('bad', n < +td.dataset.need);
    td.classList.toggle('ok', n >= +td.dataset.need && +td.dataset.need > 0);
  }); };
  // ✕ on a day takes the person off that day only; ＋ puts the day back with the default hours (Setup › Staff rules)
  const dayState = c => {
    const on = !!(c.querySelector('.s').value || c.querySelector('.e').value);
    c.classList.toggle('off', !on);
    const b = c.querySelector('.daybtn');
    if (b) { b.textContent = on ? '✕ Not working' : '＋ Add day'; b.title = on ? 'Not working this day (clears the times)' : `Working this day (${defaultHours().start}–${defaultHours().end})`; }
  };
  const allDayStates = () => view.querySelectorAll('.rota .cell').forEach(dayState);
  view.querySelector('table.rota')?.addEventListener('click', e => {
    const b = e.target.closest('.daybtn'); if (!b) return;
    const c = b.closest('.cell'), st = c.querySelector('.s'), en = c.querySelector('.e');
    if (st.value || en.value) { st.value = ''; en.value = ''; } else { const dh = defaultHours(); st.value = dh.start; en.value = dh.end; }
    dayState(c); updateCover();
  });
  view.querySelector('table.rota')?.addEventListener('input', e => { const c = e.target.closest('.cell'); if (c) dayState(c); });
  view.querySelector('table.rota')?.addEventListener('input', updateCover);
  const drawPool = () => {
    updateCover(); allDayStates();
    for (const where of ['here', 'other']) {
      const box = view.querySelector(`[data-pool="${where}"]`);
      const off = [...view.querySelectorAll('tr[data-staff][hidden]')].map(tr => byId.get(tr.dataset.staff)).filter(p => p && (worksHere(p) === (where === 'here')));
      box.innerHTML = off.length ? off.map(p => `<button type="button" class="small" data-pick="${p.id}" title="Put ${esc(p.name)} on this week's rota">+ ${esc(p.name)}</button>`).join(' ')
        : `<span class="small muted">${where === 'here' ? 'Everyone who works here is on the rota.' : 'None.'}</span>`;
    }
    view.querySelector('.pool-other').hidden = !people.some(p => !worksHere(p));
    $('rotaEmpty').hidden = !!view.querySelector('tr[data-staff]:not([hidden])');
    view.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const tr = view.querySelector(`tr[data-staff="${b.dataset.pick}"]`);
      // their days start on the default hours (Setup › Staff rules); clear any they aren't working
      const dh = defaultHours();
      tr.querySelectorAll('.cell').forEach(c => {
        const st = c.querySelector('.s'), en = c.querySelector('.e');
        if (!st.disabled && !st.value && !en.value) { st.value = dh.start; en.value = dh.end; }
      });
      tr.hidden = false; drawPool();
      tr.querySelector('.cell input:not(:disabled)')?.focus();
    });
  };
  // rows that got times (copy, fill) come onto the rota
  const syncRows = () => { view.querySelectorAll('tr[data-staff][hidden]').forEach(tr => { if (rowHasTimes(tr)) tr.hidden = false; }); drawPool(); };
  view.querySelectorAll('.rotaOff').forEach(b => b.onclick = () => {
    const tr = b.closest('tr');
    tr.querySelectorAll('.cell input:not(:disabled)').forEach(i => { i.value = ''; });
    tr.hidden = true; drawPool();
  });
  drawPool();
  $('fill').onclick = () => {
    view.querySelectorAll('tr[data-staff]:not([hidden])').forEach(tr => {
      tr.querySelector('.brk').value = $('tB').value;
      tr.querySelectorAll('.cell').forEach((c, i) => {
        if (!c.querySelector('.s').disabled) { c.querySelector('.s').value = $('tS').value; c.querySelector('.e').value = $('tE').value; }
      });
    });
    updateCover(); allDayStates();
    toast('Filled. Press ✕ Not working on any days people aren\'t working, then Save.');
  };
  if ($('nextOpen')) $('nextOpen').onclick = async () => {
    const d = club && await nextBookedDay(club, week[6]);
    if (!d) return toast('No later bookings found.');
    rotaWeek = mondayOf(d); tabRota();
  };
  $('clear').onclick = () => { view.querySelectorAll('tr[data-staff]:not([hidden]) .cell input:not(:disabled)').forEach(i => i.value = ''); updateCover(); allDayStates(); };
  // ── Copy a rota day into one or more days of this week (this venue) ──
  // Days in this week are read from the grid (so unsaved changes count); other days from the saved rota.
  function gridShifts(d) { return [...view.querySelectorAll(`.cell[data-day="${d}"]`)].map(c => {
    const s = c.querySelector('.s').value, e = c.querySelector('.e').value;
    return s && e ? { staff_id: c.closest('tr').dataset.staff, expected_start: s, expected_end: e,
      unpaid_break_mins: +c.closest('tr').querySelector('.brk').value || 0 } : null;
  }).filter(Boolean); }
  // a day's key people [{ age_group, staff_id, staff_name }]: from the grid for days on screen, else as saved
  const gridKeys = d => keySels(d).filter(x => x.value && x.value !== 'gone' && !x.classList.contains('bad')).map(x => ({ age_group: x.dataset.g, staff_id: x.value, staff_name: x.selectedOptions[0].text }));
  const keysFor = async d => { if (!keysOn) return []; if (days.includes(d)) return gridKeys(d);
    const { data } = await sb.from('key_people_plan').select('age_group,staff_id,staff_name').eq('club', club).eq('day', d); return (data || []).filter(k => k.staff_id && AGE_GROUPS.includes(k.age_group)); };
  view.querySelectorAll('.keyall').forEach(b => b.onclick = () => {
    const sels = [...view.querySelectorAll('.keyp')].filter(x => x.dataset.g === b.dataset.g), from = sels.find(x => x.value && x.value !== 'gone' && !x.classList.contains('bad'));
    if (!from) return toast('Choose the key person for one day first.');
    let n = 0; sels.forEach(x => { if (!x.disabled && !x.value && [...x.options].some(o => o.value === from.value)) { x.value = from.value; n++; } });
    toast(n ? `Copied to ${n} more day${n === 1 ? '' : 's'}. Press Save rota.` : 'No other empty days they’re working.');
  });
  const openTargets = days.filter(d => !locked(d));
  // Copy shifts straight into the saved rota for a day that isn't on screen (replaces this venue's shifts that day)
  const copyIntoSaved = async (t, shifts, keys = []) => {
    if (locked(t)) return { error: 'that day is in a locked pay period' };
    const { data: existing, error } = await sb.from('planned_shifts').select('id,staff_id,site_id').eq('shift_date', t);
    if (error) return { error: error.message };
    const here = (existing || []).filter(p => p.site_id === rotaSite);
    const elsewhere = new Set((existing || []).filter(p => p.site_id !== rotaSite).map(p => p.staff_id));
    const ok = new Set(state.allStaff.filter(s => (s.status === 'active' && s.role !== 'admin' && (s.site_ids || []).includes(rotaSite))
      || here.some(p => p.staff_id === s.id)).map(s => s.id));
    const rows = [], missingHere = [];
    for (const p of shifts) {
      if (!ok.has(p.staff_id) || elsewhere.has(p.staff_id)) { missingHere.push(p.staff_id); continue; }
      rows.push({ staff_id: p.staff_id, site_id: rotaSite, shift_date: t, expected_start: p.expected_start, expected_end: p.expected_end, unpaid_break_mins: p.unpaid_break_mins || 0 });
    }
    const keep = new Set(rows.map(r => r.staff_id));
    const del = here.filter(p => !keep.has(p.staff_id)).map(p => p.id);
    if (rows.length) { const { error: e } = await sb.from('planned_shifts').upsert(rows, { onConflict: 'staff_id,shift_date' }); if (e) return { error: e.message }; }
    if (del.length) { const { error: e } = await sb.from('planned_shifts').delete().in('id', del); if (e) return { error: e.message }; }
    const kp = keys.filter(k => keep.has(k.staff_id)).map(k => ({ ...k, club, day: t }));
    if (kp.length) { const { error: e } = await sb.from('key_people_plan').upsert(kp, { onConflict: 'org_id,club,day,age_group' }); if (e) return { error: e.message }; }
    return { copied: rows.length, missing: missingHere.length };
  };
  const copyDialog = async (preset) => {
    const { data: saved, error } = await sb.from('planned_shifts').select('shift_date')
      .eq('site_id', rotaSite).gte('shift_date', addDays(today(), -400)).lte('shift_date', addDays(today(), 400)).limit(10000);
    if (error) return toast(error.message);
    const dates = (saved || []).map(r => r.shift_date).filter(d => !week.includes(d));
    for (const d of days) for (const _ of gridShifts(d)) dates.push(d);
    const { days: sources } = copySources(dates, null);
    if (!sources.length) return toast(`No rota days at ${siteName(rotaSite)} to copy from yet.`);
    const opt = x => `${dayLabel(x.day)} ${x.day.slice(0, 4)} (${x.shifts} shift${x.shifts === 1 ? '' : 's'})`;
    const prevOf = t => copySources(dates, t).previous;
    function targetRow(d, checked) {
      return `<label style="display:block"><input type="checkbox" name="to" value="${d}" ${checked ? 'checked' : ''}> ${esc(dayLabel(d))}${week.includes(d) ? '' : ` ${d.slice(0, 4)} <span class="pill info">saved straight away</span>`}
        <span class="small muted" data-prev="${d}"></span></label>`;
    }
    dlg.innerHTML = `<form method="dialog" class="stack" style="min-width:min(28rem,90vw)">
      <h3 style="margin:0">Copy rota shifts at ${esc(siteName(rotaSite))}</h3>
      <label>Copy from<select name="from">
        <option value="">Previous rota day (before each day ticked below)</option>
        <optgroup label="Rota days">${sources.map(x => `<option value="${x.day}">${esc(opt(x))}</option>`).join('')}</optgroup>
      </select></label>
      <fieldset style="border:0;padding:0;margin:0"><legend class="small"><b>Copy to</b></legend>
        <div class="targets">${openTargets.map(d => targetRow(d, d === preset)).join('')}</div>
        <div style="display:flex;gap:.5rem;align-items:end;margin-top:.4rem">
          <label class="small">Another date<input type="date" name="other"></label>
          <button type="button" class="adddate">+ Add date</button>
        </div>
      </fieldset>
      <p class="small muted">Copying replaces that day's times at this venue. Days in the week on screen are filled in for you to check, and saved when you press <b>Save rota</b>.
        Dates in other weeks are <b>saved straight away</b>. Staff who don't work at this venue, or are on another venue's rota that day, are skipped.</p>
      <div class="msgs"></div>
      <div style="display:flex;gap:.5rem"><button class="primary" value="copy">Copy</button><button value="cancel" formnovalidate>Cancel</button></div>
    </form>`;
    const form = dlg.querySelector('form');
    const showPrev = () => {
      const usePrev = !form.from.value;
      form.querySelectorAll('[data-prev]').forEach(el => {
        const pv = prevOf(el.dataset.prev);
        el.textContent = usePrev ? (pv ? `from ${dayLabel(pv.day)}` : '(no earlier rota day)') : '';
      });
    };
    form.from.onchange = showPrev; showPrev();
    form.querySelector('.adddate').onclick = () => {
      const d = form.other.value, msg = form.querySelector('.msgs');
      msg.innerHTML = '';
      if (!d) return;
      if (locked(d)) { msg.innerHTML = `<div class="msg bad">${esc(dayLabel(d))} is in a locked pay period.</div>`; return; }
      const box = form.querySelector(`[name=to][value="${d}"]`);
      if (box) box.checked = true;
      else form.querySelector('.targets').insertAdjacentHTML('beforeend', targetRow(d, true));
      form.other.value = '';
      showPrev();
    };
    dlg.showModal();
    form.onsubmit = async (ev) => {
      if (ev.submitter?.value !== 'copy') return;
      const targets = [...form.querySelectorAll('[name=to]:checked')].map(c => c.value);
      if (!targets.length) { ev.preventDefault(); form.querySelector('.msgs').innerHTML = '<div class="msg bad">Tick at least one day to copy to.</div>'; return; }
      // Work out every source first, so copying into one day doesn't change what another copies from
      const plan = [];
      for (const t of targets) {
        const from = form.from.value || prevOf(t)?.day;
        if (!from || from === t) { plan.push({ t, from: null }); continue; }
        let shifts;
        if (week.includes(from)) shifts = gridShifts(from);
        else {
          const { data, error: e2 } = await sb.from('planned_shifts').select('staff_id,expected_start,expected_end,unpaid_break_mins').eq('site_id', rotaSite).eq('shift_date', from);
          if (e2) return toast(e2.message);
          shifts = data || [];
        }
        plan.push({ t, from, shifts, keys: await keysFor(from) });
      }
      let copied = 0, missing = 0, none = 0, savedDays = 0;
      for (const { t, from, shifts, keys } of plan) {
        if (!from) { none++; continue; }
        if (!week.includes(t)) {           // another week: save straight to the rota
          const r = await copyIntoSaved(t, shifts, keys);
          if (r.error) return toast(`Couldn't save ${dayLabel(t)}: ${r.error}`);
          copied += r.copied; missing += r.missing; savedDays++;
          continue;
        }
        const cells = [...view.querySelectorAll(`.cell[data-day="${t}"]`)].filter(c => !c.querySelector('.s').disabled);
        cells.forEach(c => { c.querySelector('.s').value = ''; c.querySelector('.e').value = ''; });
        for (const p of shifts) {
          const c = cells.find(x => x.closest('tr').dataset.staff === p.staff_id);
          if (!c) { missing++; continue; }
          c.querySelector('.s').value = p.expected_start.slice(0, 5); c.querySelector('.e').value = p.expected_end.slice(0, 5);
          c.closest('tr').querySelector('.brk').value = p.unpaid_break_mins;
          copied++;
        }
        for (const k of keys || []) { const sel = keySels(t).find(x => x.dataset.g === k.age_group && !x.disabled); if (sel && gridShifts(t).some(x => x.staff_id === k.staff_id)) setKey(sel, k.staff_id, k.staff_name); }
      }
      const done = plan.length - none, onScreen = done - savedDays;
      toast(`Copied ${copied} shift${copied === 1 ? '' : 's'} into ${done} day${done === 1 ? '' : 's'}`
        + `${missing ? ` (${missing} skipped: not active here, or working elsewhere that day)` : ''}`
        + `${none ? `; ${none} day${none === 1 ? '' : 's'} had nothing to copy from` : ''}.`
        + `${savedDays ? ` ${savedDays} day${savedDays === 1 ? '' : 's'} in other weeks saved.` : ''}`
        + `${onScreen ? ' Review this week, then Save rota.' : ''}`);
      syncRows();
    };
  };
  view.querySelectorAll('.copyday').forEach(btn => btn.onclick = () => copyDialog(btn.dataset.day));
  $('copyAny').onclick = () => copyDialog(null);

  $('save').onclick = async (ev) => {
    ev.target.disabled = true;
    const upserts = [], deletes = [];
    let bad = 0;
    view.querySelectorAll('tr[data-staff]').forEach(tr => {
      const sid = tr.dataset.staff, brk = +tr.querySelector('.brk').value || 0;
      tr.querySelectorAll('.cell').forEach(c => {
        if (c.querySelector('.s').disabled) return;
        const s = c.querySelector('.s').value, e = c.querySelector('.e').value, d = c.dataset.day;
        const existing = planOf(sid, d);
        if (s && e) upserts.push({ staff_id: sid, site_id: rotaSite, shift_date: d, expected_start: s, expected_end: e, unpaid_break_mins: brk });
        else if (!s && !e) { if (existing) deletes.push(existing.id); }
        else bad++;
      });
    });
    if (bad) { toast(`${bad} cell(s) have only a start or only an end time.`); ev.target.disabled = false; return; }
    try {
      if (upserts.length) check((await sb.from('planned_shifts').upsert(upserts, { onConflict: 'staff_id,shift_date' })).error);
      if (deletes.length) check((await sb.from('planned_shifts').delete().in('id', deletes)).error);
      // classrooms: keep a row only where it differs from 1 (or one is already saved)
      const rooms = [...view.querySelectorAll('.rooms:not(:disabled)')].map(i => ({ site_id: rotaSite, day: i.dataset.day, classrooms: Math.max(0, +i.value || 0) }))
        .filter(r => r.classrooms !== 1 || (roomRows || []).some(x => x.day === r.day));
      if (rooms.length) { const { error: re } = await sb.from('venue_rooms').upsert(rooms, { onConflict: 'org_id,site_id,day' }); if (re && !/venue_rooms|schema cache/i.test(re.message)) check(re); }
      // key people: a day's choice is saved, changed or taken off; someone no longer working that day isn't kept
      let keysOff = 0; const keySave = [], keyDel = [];
      view.querySelectorAll('.keyp:not(:disabled)').forEach(x => {
        const d = x.dataset.day, g = x.dataset.g, was = keyOf(d, g), off = x.classList.contains('bad');
        if (off) keysOff++;
        if (x.value && !off) { if (was?.staff_id !== x.value || was.staff_name !== x.selectedOptions[0].text) keySave.push({ club, day: d, age_group: g, staff_id: x.value, staff_name: x.selectedOptions[0].text, updated_at: new Date().toISOString() }); }
        else if (was) keyDel.push([d, g]);
      });
      if (keySave.length) check((await sb.from('key_people_plan').upsert(keySave, { onConflict: 'org_id,club,day,age_group' })).error);
      for (const [d, g] of keyDel) check((await sb.from('key_people_plan').delete().eq('club', club).eq('day', d).eq('age_group', g)).error);
      toast(`Rota saved (${upserts.length} shifts)${keysOff ? `. ${keysOff} key ${keysOff === 1 ? 'person' : 'people'} taken off: not working that day` : ''}`, keysOff ? 6000 : undefined);
      tabRota();
    } catch { ev.target.disabled = false; }
  };
}

// ── Timesheets (actual times) ────────────────────────────────

// Pay rules: Setup › Staff rules (rounding, early arrival, late grace) plus the unpaid break for a full day
const payRules = () => ({ ...state.settings, ...breakRules() });
const payRulesOf = staffId => rulesFor(payRules(), (state.allStaff || []).find(s => s.id === staffId));   // their Deduct lunch break tick

const entryFilter = { ...monthRange(today()), staff: '', site: '', status: '' };
const openStaff = new Set();   // Summary by staff: the people whose days are open
remember('tsOpen', () => [...openStaff], v => v.forEach(id => openStaff.add(id)));
remember('timesheets', () => entryFilter, v => Object.assign(entryFilter, v), { daily: true });

// People ticked "Leave out of Timesheets" (Employees › Admin): not on the summary or in its totals, unless picked in the Staff filter
const leftOut = id => !!state.staff.find(s => s.id === id)?.no_timesheet;
async function fetchEntries(f) {
  const [from, to] = rangeTs(f.from, f.to);
  const all = forClub(await allRows(o => {
    let q = sb.from('time_entries').select('*, planned_shifts(*)', o).gte('actual_start', from).lt('actual_start', to).order('actual_start').order('id');
    if (f.staff) q = q.eq('staff_id', f.staff);
    if (f.site) q = q.eq('site_id', f.site);
    if (f.status) q = q.eq('status', f.status);
    return q;
  }));
  return f.staff ? all : all.filter(e => !leftOut(e.staff_id));
}
// Rows about these shifts, 100 shifts a request (a busy month's ids don't fit in one address)
async function forEntries(ids, q) {
  const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => q(ids.slice(i * 100, i * 100 + 100)).then(r => r, () => ({ data: [] }))));
  return parts.flatMap(r => r.data || []);
}

// ‹ December 2026 › on Timesheets and the hours report: whole months; From / To can still be any dates
const monthNav = f => `<div class="monthnav"><button type="button" id="mPrev" title="Month before" aria-label="Month before">‹</button><strong>${rangeLabel(f.from, f.to)}</strong><button type="button" id="mNext" title="Next month" aria-label="Next month">›</button>
  ${f.from === monthRange(today()).from && f.to === monthRange(today()).to ? '' : '<button type="button" class="small" id="mThis">This month</button>'}</div>`;
function wireMonthNav(f, set) {
  document.getElementById('mPrev').onclick = () => set(monthRange(f.from, -1));
  document.getElementById('mNext').onclick = () => set(monthRange(f.from, 1));
  document.getElementById('mThis')?.addEventListener('click', () => set(monthRange(today())));
}

async function tabEntries() {
  const f = entryFilter;
  const entries = await fetchEntries(f);
  const ids = entries.map(e => e.id);
  const [adj, brkRows, phRows] = await Promise.all([
    forEntries(ids, x => sb.from('adjustments').select('time_entry_id').in('time_entry_id', x)),
    forEntries(ids, x => sb.from('shift_breaks').select('*').in('time_entry_id', x)),
    forEntries(ids, x => sb.from('phone_events').select('*').in('time_entry_id', x)),
  ]);
  const edited = new Set(adj.map(a => a.time_entry_id)), breaksOf = byEntry(brkRows), phoneOf = phoneByEntry(phRows);
  if (f.staff) openStaff.add(f.staff);   // one person picked: their shifts are open
  const sum = await timesheetSummary(f, entries, { breaksOf, phoneOf, edited });   // each person's hours, with their shifts underneath

  view.innerHTML = `
    <div class="card">
      ${monthNav(f)}
      <div class="toolbar">
        <label>From<input type="date" id="from" value="${f.from}"></label>
        <label>To<input type="date" id="to" value="${f.to}"></label>
        <label>Staff<select id="fs">${staffOptions(f.staff, true)}</select></label>
        <label>Venue<select id="fv">${siteOptions(f.site, true)}</select></label>
        <label>Status<select id="fst">
          ${['', 'open', 'closed', 'flagged', 'approved'].map(s => `<option value="${s}" ${s === f.status ? 'selected' : ''}>${s ? s[0].toUpperCase() + s.slice(1) : 'Any status'}</option>`).join('')}
        </select></label>
        <button class="primary" id="add">+ Add manual entry</button>
        <button id="tsCsv" ${entries.length ? '' : 'disabled'}>⬇ Export CSV</button>
      </div>
    </div>
    ${sum.html}`;

  const $ = id => document.getElementById(id);
  const refilter = () => { Object.assign(f, { from: $('from').value, to: $('to').value, staff: $('fs').value, site: $('fv').value, status: $('fst').value }); tabEntries(); };
  ['from', 'to', 'fs', 'fv', 'fst'].forEach(id => $(id).onchange = refilter);
  wireMonthNav(f, r => { Object.assign(f, r); tabEntries(); });
  sum.bind(tabEntries);
  $('add').onclick = () => addEntry();
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editEntry(entries.find(e => e.id === b.dataset.edit), tabEntries));
  view.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => history(b.dataset.hist));
  view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteEntry(entries.find(e => e.id === b.dataset.del), tabEntries));
  view.querySelectorAll('[data-calc]').forEach(b => b.onclick = () => {
    const e = entries.find(x => x.id === b.dataset.calc);
    showCalc(`${staffName(e.staff_id)} · ${dayLabel(localDate(e.actual_start))}`, explainEntry(e, e.planned_shifts, payRulesOf(e.staff_id)));
  });
  view.querySelectorAll('[data-hrs]').forEach(b => b.onclick = () => editHours(entries.find(e => e.id === b.dataset.hrs), tabEntries));
  $('tsCsv').onclick = () => download(`${fileBrand()}-timesheets-${f.from}-to-${f.to}.csv`, toCSV(timesheetCsvRows(entries, breaksOf, phoneOf)));
  view.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => {
    try { await rpc('admin_set_status', { p_entry: b.dataset.ok, p_status: 'approved', p_reason: 'Approved' }); tabEntries(); }
    catch (e) { toast(e.message); }
  });
  if ($('okAll')) $('okAll').onclick = async () => {
    const todo = entries.filter(e => e.status !== 'approved' && e.actual_end);
    if (!confirmBox(`Approve ${todo.length} shift${todo.length === 1 ? '' : 's'}?`)) return;
    for (const e of todo) { try { await rpc('admin_set_status', { p_entry: e.id, p_status: 'approved', p_reason: 'Bulk approved' }); } catch (x) { toast(x.message); break; } }
    tabEntries();
  };
}

// Timesheets › Export CSV: the entries shown, one row each
function timesheetCsvRows(entries, breaksOf = {}, phoneOf = {}) {
  return [['Date', 'Staff', 'Venue', 'Planned start', 'Planned end', 'Start', 'End', 'Shift hours', 'Break (mins)', 'Actual hours', 'Calculated hours', 'Paid hours', 'Amended', 'Breaks taken (mins)', 'Break times', 'Phone', 'Status', 'Source', 'Notes'],
    ...entries.map(e => {
      const c = calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id)), p = e.planned_shifts, b = breakSummary(breaksOf[e.id]);
      return [localDate(e.actual_start), staffName(e.staff_id), siteName(e.site_id), p?.expected_start?.slice(0, 5) ?? '', p?.expected_end?.slice(0, 5) ?? '',
        localTime(e.actual_start), e.actual_end ? localTime(e.actual_end) : '', c.open ? '' : decimalHours(c.shiftMins), c.open ? '' : c.breakMins,
        c.open ? '' : decimalHours(c.actualMins), c.open ? '' : decimalHours(c.calcMins), c.open ? '' : decimalHours(c.paidMins), c.amended ? 'Yes' : '', b.count ? b.mins : '', b.times, phoneLabel(phoneOf[e.id]).replace(/^📱 /, ''), e.status, e.source ?? '', e.flag_reason ?? ''];
    })];
}

// Timesheets › 🗑: delete a shift, after a confirmation step (admin_delete_entry, migration 066)
function deleteEntry(e, done) {
  const c = calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id));
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Delete this shift?</h2>
      <div class="msg warn">
        <b>${esc(staffName(e.staff_id))}</b> · ${dayLabel(localDate(e.actual_start))} · ${localTime(e.actual_start)}–${e.actual_end ? localTime(e.actual_end) : '…'}
        · ${esc(siteName(e.site_id))}${c.open ? ' · <b>still on shift</b>' : ` · ${fmtHours(c.paidMins)} paid`}
      </div>
      <p class="small">The shift, its change history and its breaks are removed and won't be paid. This can't be undone. The deletion and your reason are kept in Admin › History.</p>
      <label>Reason (required)<textarea name="reason" rows="2" required></textarea></label>
      <div id="dlgErr"></div>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="danger" value="ok">🗑 Delete shift</button></div>
    </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault();
    const btn = ev.submitter; btn.disabled = true;
    try {
      await rpc('admin_delete_entry', { p_entry: e.id, p_reason: form.reason.value.trim() });
      dlg.close(); toast('Shift deleted'); done();
    } catch (x) { btn.disabled = false; dlg.querySelector('#dlgErr').innerHTML = `<div class="msg bad">${esc(x.message)}</div>`; }
  };
}

// Timesheets › 🧮: how the paid hours are worked out
function showCalc(title, lines) {
  dlg.innerHTML = `<form method="dialog" class="stack"><h2>🧮 Paid hours</h2><p class="muted">${esc(title)}</p>
    <ol>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
    <div class="row"><button class="primary" value="ok">Close</button></div></form>`;
  dlg.showModal();
}

// Timesheets › Hours: amend the hours actually worked (or go back to the calculated hours)
function editHours(e, done) {
  const c = calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id));
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Hours worked</h2>
      <p class="muted">${esc(staffName(e.staff_id))} · ${dayLabel(localDate(e.actual_start))} · ${localTime(e.actual_start)}–${localTime(e.actual_end)}</p>
      <p class="small">Shift ${fmtHours(c.shiftMins)}${c.breakMins ? ` − ${c.breakMins} min break` : ''} = <b>${fmtHours(c.calcMins)}</b> calculated.</p>
      <label>Hours actually worked (e.g. 7.5, 7:30 or 7h 30m)<input name="hrs" value="${esc(fmtHours(c.paidMins))}" required></label>
      <label>Reason (required, kept in the history)<textarea name="reason" rows="2" required></textarea></label>
      <div id="dlgErr"></div>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button>
        ${c.amended ? '<button type="button" id="hrsCalc">Use calculated hours</button>' : ''}
        <button class="primary" value="ok">Save</button></div>
    </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  const save = async mins => {
    const reason = form.reason.value.trim();
    if (!reason) { form.reason.reportValidity(); return; }
    try { await rpc('admin_set_entry_hours', { p_entry: e.id, p_mins: mins, p_reason: reason }); dlg.close(); toast('Hours saved'); done(); }
    catch (x) { dlg.querySelector('#dlgErr').innerHTML = `<div class="msg bad">${esc(x.message)}</div>`; }
  };
  form.onsubmit = ev => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault();
    const mins = parseHours(form.hrs.value.replace(/\s+/g, ' '));
    if (mins == null || mins > 1440) { dlg.querySelector('#dlgErr').innerHTML = '<div class="msg bad">Type the hours like 7.5, 7:30 or 7h 30m.</div>'; return; }
    save(mins);
  };
  dlg.querySelector('#hrsCalc')?.addEventListener('click', () => save(null));
}

function confirmBox(msg) { return window.confirm(msg); } // eslint-disable-line no-alert

function entryForm(title, e = {}, withStaff = false) {
  const sd = e.actual_start ? localDate(e.actual_start) : today();
  const ed = e.actual_end ? localDate(e.actual_end) : sd;
  return `
    <form method="dialog" class="stack">
      <h2>${title}</h2>
      ${withStaff ? `<div class="row">
          <label>Staff<select name="staff" required>${staffOptions(null)}</select></label>
          <label>Venue<select name="site" required>${siteOptions(null)}</select></label></div>`
        : `<p class="muted">${esc(staffName(e.staff_id))}</p>
          <label>Venue<select name="site" required>${allSiteOptions(e.site_id)}${e.site_id && !state.allSites.some(v => v.id === e.site_id) ? `<option value="${e.site_id}" selected>${esc(siteName(e.site_id))}</option>` : ''}</select></label>`}
      <div class="row">
        <label>Start date<input type="date" name="sd" value="${sd}" required></label>
        <label>Start time<input type="time" name="st" value="${e.actual_start ? localTime(e.actual_start) : ''}" required></label>
      </div>
      <div class="row">
        <label>End date<input type="date" name="ed" value="${ed}"></label>
        <label>End time<input type="time" name="et" value="${e.actual_end ? localTime(e.actual_end) : ''}" ${withStaff ? 'required' : ''}></label>
      </div>
      <label>Reason for change (required, kept in the audit trail)<textarea name="reason" rows="2" required></textarea></label>
      <div id="dlgErr"></div>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
    </form>`;
}

function readTimes(f) {
  const start = londonDateTime(f.get('sd'), f.get('st'));
  const end = f.get('et') ? londonDateTime(f.get('ed') || f.get('sd'), f.get('et')) : null;
  return [start.toISOString(), end?.toISOString() ?? null];
}

function editEntry(e, after) {
  dlg.innerHTML = entryForm('Edit shift', e);
  dlg.showModal();
  dlg.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault();
    const f = new FormData(ev.target);
    const [s, en] = readTimes(f);
    try {
      const site = f.get('site');
      if (site && site !== e.site_id) {   // venue changed (migration 041); recorded in the history with the reason
        try { await rpc('admin_set_entry_site', { p_entry: e.id, p_site: site, p_reason: f.get('reason') }); }
        catch (x) { throw /admin_set_entry_site|schema cache|function/i.test(x.message) ? new Error('Changing the venue needs supabase/041_entry_venue.sql run in Supabase first') : x; }
      }
      const timesChanged = s !== new Date(e.actual_start).toISOString() || (en || null) !== (e.actual_end ? new Date(e.actual_end).toISOString() : null);
      if (timesChanged || !site || site === e.site_id) await rpc('admin_update_entry', { p_entry: e.id, p_start: s, p_end: en, p_reason: f.get('reason') });
      dlg.close(); toast('Saved'); after();
    } catch (x) { document.getElementById('dlgErr').innerHTML = `<div class="msg bad">${esc(x.message)}</div>`; }
  };
}

function addEntry() {
  dlg.innerHTML = entryForm('Add manual entry', {}, true);
  dlg.showModal();
  dlg.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault();
    const f = new FormData(ev.target);
    const [s, en] = readTimes(f);
    try {
      await rpc('admin_add_entry', { p_staff: f.get('staff'), p_site: f.get('site'), p_start: s, p_end: en, p_reason: f.get('reason') });
      dlg.close(); toast('Entry added'); tabEntries();
    } catch (x) { document.getElementById('dlgErr').innerHTML = `<div class="msg bad">${esc(x.message)}</div>`; }
  };
}

async function history(entryId) {
  const { data } = await sb.from('adjustments').select('*').eq('time_entry_id', entryId).order('changed_at');
  const fmt = v => { if (!v) return '—'; const d = new Date(v); return isNaN(d) ? esc(v) : `${dayLabel(localDate(d))} ${localTime(d)}`; };
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Change history</h2>
      ${data?.length ? `<table><tr><th>When</th><th>By</th><th>Change</th><th>Reason</th></tr>
        ${data.map(a => `<tr><td class="small">${fmt(a.changed_at)}</td><td class="small">${esc(staffName(a.changed_by))}</td>
          <td class="small">${esc(a.field_changed)}: ${a.field_changed.startsWith('actual') ? `${fmt(a.old_value)} → ${fmt(a.new_value)}` : `${esc(a.old_value || '')} → ${esc(a.new_value || '')}`}</td>
          <td class="small">${esc(a.reason)}</td></tr>`).join('')}</table>`
        : '<p class="muted">No changes. This is the original record from the app.</p>'}
      <button value="close">Close</button>
    </form>`;
  dlg.showModal();
}

// ── Correction requests ──────────────────────────────────────

async function tabRequests() {
  const { data } = await sb.from('correction_requests')
    .select('*, time_entries(*)').order('created_at', { ascending: false }).limit(200);
  const mine = (data || []).filter(r => (r.time_entries?.site_id ? clubSiteIds.has(r.time_entries.site_id) : state.staff.some(s => s.id === r.staff_id)));
  const pending = mine.filter(r => r.status === 'pending');
  const done = mine.filter(r => r.status !== 'pending').slice(0, 30);
  const row = r => `<tr>
    <td>${esc(staffName(r.staff_id))}</td>
    <td>${r.time_entries ? dayLabel(localDate(r.time_entries.actual_start)) : ''}</td>
    <td>${r.time_entries ? `${localTime(r.time_entries.actual_start)}–${localTime(r.time_entries.actual_end) || '…'}` : ''}</td>
    <td><strong>${r.requested_start ? localTime(r.requested_start) : '(same)'}–${r.requested_end ? localTime(r.requested_end) : '(same)'}</strong></td>
    <td class="small">${esc(r.note)}</td>
    <td>${r.status === 'pending'
      ? `<div class="actions"><button class="primary" data-a="${r.id}">Approve</button><button class="danger" data-r="${r.id}">Reject</button></div>`
      : `<span class="pill ${r.status === 'approved' ? 'ok' : 'bad'}">${r.status}</span>`}</td></tr>`;
  const head = '<tr><th>Staff</th><th>Date</th><th>Recorded</th><th>Requested</th><th>Reason</th><th></th></tr>';
  view.innerHTML = `
    <div class="card"><h2>Pending</h2>
      ${pending.length ? `<div class="table-wrap"><table>${head}${pending.map(row).join('')}</table></div>` : '<p class="muted">No pending requests.</p>'}
    </div>
    <div class="card"><h2>Recently resolved</h2>
      ${done.length ? `<div class="table-wrap"><table>${head}${done.map(row).join('')}</table></div>` : '<p class="muted">None yet.</p>'}
    </div>`;
  const act = async (id, approve) => {
    try { await rpc('admin_resolve_request', { p_request: id, p_approve: approve }); toast(approve ? 'Approved and times updated' : 'Rejected'); await loadRef(); tabRequests(); }
    catch (e) { toast(e.message); }
  };
  view.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, true));
  view.querySelectorAll('[data-r]').forEach(b => b.onclick = () => act(b.dataset.r, false));
}

// ── Reports ──────────────────────────────────────────────────

const repFilter = { ...monthRange(today()), site: '' };   // timesheets are done by the month
remember('hoursMonths', () => repFilter, v => Object.assign(repFilter, v), { daily: true });

// ── Reports (sub-tabs: Missing Staff Info, Children by Year Group) ───────────────

// Admins: Missing Staff Info (the hours summary is at the top of Admin › Timesheets); Managers / Deputies: the hours report
// Children by Year Group: how many children attended, by term or school year (admin/yeargroups.js)
const REPORTS = [['critical', 'Missing Staff Info', 'timesheets'], ['years', 'Children by Year Group', 'children']];
const reportsOn = () => REPORTS.filter(([, , f]) => feat(f));   // Features per club
let reportTab = 'critical';
remember('reportTab', () => reportTab, v => { reportTab = v; });
function reportTabsHTML() {
  if (state.limited) return '';   // Managers / Deputies: Timesheets (hours) only
  return `<div class="subtabs">${reportsOn().map(([k, l]) => `<button data-rt="${k}" class="${reportTab === k ? 'active' : ''}">${l}</button>`).join('')}</div>`;
}
function wireReportTabs() {
  view.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { reportTab = b.dataset.rt; tabReports(); });
}
function tabReports() {
  view.innerHTML = '<p class="center muted">Loading…</p>';
  if (state.limited) reportTab = 'timesheets';
  else if (!reportsOn().some(([k]) => k === reportTab)) reportTab = reportsOn()[0]?.[0] || 'critical';
  if (reportTab === 'years') {
    view.innerHTML = `${reportTabsHTML()}<div id="repPane"><p class="center muted">Loading…</p></div>`;
    wireReportTabs();
    return yearGroupsPane(document.getElementById('repPane'), { sb, club: curClub(), clubLabel });
  }
  return reportTab === 'critical' ? reportCritical() : reportTimesheets();
}

// Missing Staff Info: DBS reference, Update Service ID, date of birth, DBS expiry, status checks, three references (starts from Sep 2026)
const criticalFilter = { status: 'active', only: '' };
remember('missingInfo', () => criticalFilter, v => Object.assign(criticalFilter, v));
async function reportCritical() {
  await loadRef();
  const [{ data: profiles, error }, { data: refDocs }] = await Promise.all([
    sb.from('staff_profiles').select('staff_id, full_name, phone, personal_email, start_date, date_of_birth, dbs_update_service, dbs_certificate_number, dbs_issue_date, dbs_update_service_number, dbs_update_renewal_date, dbs_expiry_date, dbs_status, dbs_status_checked_at, dbs_status_detail, ref1_received, ref2_received, ref3_received'),
    sb.from('staff_documents').select('staff_id, kind').eq('kind', 'Reference'),
  ]);
  const prof = Object.fromEntries((profiles || []).map(p => [p.staff_id, p]));
  const refCount = {};
  for (const d of refDocs || []) refCount[d.staff_id] = (refCount[d.staff_id] || 0) + 1;
  const f = criticalFilter;
  const people = state.staff
    .filter(s => f.status === 'all' || (s.role !== 'admin' && (f.status === 'current' ? isCurrent(s) : s.status === f.status)));
  const all = people.map(s => ({ s, p: prof[s.id] || {}, issues: criticalIssues(prof[s.id] || {}, refCount[s.id] || 0) }));
  const count = k => all.filter(r => r.issues.some(i => i.key === k)).length;
  const rows = all.filter(r => r.issues.length && (!f.only || r.issues.some(i => i.key === f.only)));
  const noStart = all.filter(r => !r.p.start_date).length;
  const fmtD = d => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
  const pillCls = { dbs: 'bad', noupdate: 'bad', dob: 'warn', expired: 'bad', refs: 'warn', dbsstatus: 'bad' };
  const checkable = all.filter(r => r.p.dbs_update_service_number);
  const miss = '<span class="pill warn">Missing</span>';
  view.innerHTML = `${reportTabsHTML()}
    <div class="card">
      <h2>Staff missing information</h2>
      ${error ? `<div class="msg warn small">${esc(error.message)}</div>` : ''}
      <div class="stats">
        ${[['', 'Need attention', all.filter(r => r.issues.length).length], ['dbs', 'No DBS reference', count('dbs')], ['noupdate', 'No Update Service ID', count('noupdate')], ['dob', 'No date of birth', count('dob')], ['expired', 'DBS expired', count('expired')], ['refs', 'Under 3 references (start from Sep 2026)', count('refs')], ['dbsstatus', 'DBS status check problem', count('dbsstatus')]]
          .map(([k, l, n]) => `<button class="stat ${f.only === k ? 'active' : ''}" data-only="${k}" style="text-align:left;cursor:pointer"><div class="v">${n || 0}</div><div class="k">${l}</div></button>`).join('')}
      </div>
      <div class="toolbar">
        <label>Show<select id="crStatus">${[['current', 'Current staff'], ['active', 'Active'], ['invited', 'Invited'], ['all', 'Everyone (incl. admins and leavers)']]
          .map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button id="crCsv">⬇️ CSV</button>
        <button id="crPrint">🖨 Print</button>
        <button id="crRemind">📨 Send reminders to staff</button>
        <button id="crCheck" class="primary">🔎 Check DBS status (${checkable.length} on Update Service)</button>
      </div>
      <div id="crCheckBox"></div>
      ${rows.length ? `<div class="table-wrap"><table>
        <tr><th>Name</th><th>Status</th><th>Contact</th><th>Start date</th><th>DBS certificate</th><th>Update Service ID</th><th>Date of birth</th><th>Missing / problem</th><th></th></tr>
        ${rows.map((r, i) => `<tr>
          <td>${esc(r.s.name)}</td>
          <td>${staffPill(r.s)}</td>
          <td class="small">${/\.invalid$/i.test(r.s.email) ? '<span class="pill warn">No email</span>' : esc(r.s.email)}${r.p.personal_email && r.p.personal_email.toLowerCase() !== r.s.email.toLowerCase() ? `<div class="muted">${esc(r.p.personal_email)}</div>` : ''}${r.p.phone || r.s.phone ? `<div class="muted">${esc(r.p.phone || r.s.phone)}</div>` : ''}</td>
          <td class="small">${fmtD(r.p.start_date) || '<span class="muted">not recorded</span>'}</td>
          <td class="small">${esc(r.p.dbs_certificate_number || '') || miss}${r.p.dbs_expiry_date ? `<div class="muted">expiry ${fmtD(r.p.dbs_expiry_date)}</div>` : ''}${r.p.dbs_status ? `<div>${dbsStatusHTML(r.p)}</div>` : ''}</td>
          <td class="small">${r.p.dbs_update_service_number ? esc(r.p.dbs_update_service_number) : miss}${r.p.dbs_update_renewal_date ? `<div class="muted">renews ${fmtD(r.p.dbs_update_renewal_date)}</div>` : ''}</td>
          <td class="small" style="white-space:nowrap">${r.p.date_of_birth ? fmtD(r.p.date_of_birth) : miss}</td>
          <td>${r.issues.map(x => `<span class="pill ${pillCls[x.key]}" style="margin:0 .2rem .2rem 0">${esc(x.text)}</span>`).join('')}</td>
          <td><button class="small" data-cr="${i}">Details</button></td></tr>`).join('')}
      </table></div>` : '<p>✅ Nobody is missing information.</p>'}
      <p class="small muted">Rules: <b>DBS reference</b> = certificate number or Update Service ID. <b>Update Service ID</b> and <b>date of birth</b> = everyone needs them (both are needed for a DBS status check). <b>DBS expired</b> = the DBS expiry / renewal date has passed, or with no expiry date, a certificate over 3 years old with no Update Service ID (ignored when the last Update Service check said “Current: no new information”).
        <b>DBS status check</b> = the last Update Service check found new information or no match. <b>3 references</b> applies to staff with a start date on or after 1 September 2026 and counts the “Reference received” dates in the office record.
        ${noStart ? `${noStart} ${noStart === 1 ? 'person has' : 'people have'} no start date, so the references rule can’t be checked for them.` : ''}
        Fix anything under <b>Details › Office record › Edit</b>.</p>
    </div>`;
  wireReportTabs();
  const $ = id => document.getElementById(id);
  $('crStatus').onchange = () => { f.status = $('crStatus').value; reportCritical(); };
  view.querySelectorAll('[data-only]').forEach(b => b.onclick = () => { f.only = b.dataset.only; reportCritical(); });
  $('crCsv').onclick = () => download(`${fileBrand()}-missing-info-${today()}.csv`, toCSV([
    ['Name', 'Status', 'Login email', 'Personal email', 'Phone', 'Start date', 'Date of birth', 'DBS certificate', 'Update Service ID', 'Update Service renewal', 'DBS expiry', 'DBS status check', 'Checked', 'Problems'],
    ...rows.map(r => [r.s.name, r.s.status, r.s.email, r.p.personal_email || '', r.p.phone || r.s.phone || '', r.p.start_date || '', r.p.date_of_birth || '', r.p.dbs_certificate_number || '', r.p.dbs_update_service_number || '', r.p.dbs_update_renewal_date || '', r.p.dbs_expiry_date || '', r.p.dbs_status || '', (r.p.dbs_status_checked_at || '').slice(0, 10), r.issues.map(x => x.text).join('; ')]),
  ]));
  $('crPrint').onclick = () => window.print();
  $('crRemind').onclick = () => { $('crCheckBox').innerHTML = ''; remindersForm($('crCheckBox'), people.filter(s => s.role !== 'admin'), null); };
  $('crCheck').onclick = () => { $('crCheckBox').innerHTML = ''; dbsCheckForm($('crCheckBox'), checkable, state.me, reportCritical); };
  view.querySelectorAll('[data-cr]').forEach(b => b.onclick = () => openStaffDetails(dlg, rows[+b.dataset.cr].s, { siteName, me: state.me }));
}

/** Net pay for Timesheets: { lines: Map(staff id → pay run line), note }, from the practice pay run for exactly these dates (approved, draft, or
 *  the next one), worked out as Payroll › Pay runs does, from every club's shifts. No lines when there's no such run; null if payroll can't be read. */
async function netPay(from, to) {
  try {
    const [{ data: d, error }, m] = await Promise.all([sb.rpc('payroll_home'), import('../shared/payroll/run.js')]);
    if (error || !d) return null;
    const hit = m.runForDates(d.runs, from, to, today(), d.settings.payDay || 'last');
    if (!hit) return { note: 'Net pay shows for whole months only, once the pay runs before them are approved (Payroll › Pay runs).' };
    const { run, kind } = hit, long = x => new Date(x.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    let lines = run.lines || [];
    if (kind !== 'approved') {
      const [a, b] = rangeTs(from, to), site = new Map(state.allSites.map(x => [x.id, x.club_slug]));
      const entries = await allRows(o => sb.from('time_entries').select('*, planned_shifts(*)', o).gte('actual_start', a).lt('actual_start', b).order('actual_start').order('id'));
      lines = m.buildRun({ people: d.people, entries, paidMins: e => calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id)).paidMins, clubOf: e => site.get(e.site_id),
        runs: d.runs, opening: d.opening, settings: { ...d.settings, holidayRate: holidayPayRate() }, run }).lines;
    }
    return { lines: new Map(lines.map(l => [l.staff_id, l])), note: kind === 'approved' ? `Net pay is from the practice pay run approved on ${long(run.approved_at || run.pay_date)}.` : 'Net pay is an estimate until the practice pay run for these dates is approved (Payroll › Pay runs).' };
  } catch (e) { console.error('Net pay', e); return null; }
}

/** The hours summary for a period (stats, summary by staff with CSV / print, exceptions, lock): at the top of Admin › Timesheets, and
 *  the Managers' / Deputies' Reports. f: { from, to, site }; entries: that period's shifts. shifts: { breaksOf, phoneOf, edited }
 *  on Timesheets, where each day also has the shift's status and buttons (bound in tabEntries); left out on the hours report. Returns { html, bind(rerender) }. */
async function timesheetSummary(f, entries, shifts = null) {
  const plans = (forClub((await sb.from('planned_shifts').select('*').gte('shift_date', f.from).lte('shift_date', f.to)).data) || [])
    .filter(p => (!f.site || p.site_id === f.site) && (f.staff ? p.staff_id === f.staff : !leftOut(p.staff_id)));   // the same people and venue as the shifts shown
  const { data: locks } = await sb.from('locked_periods').select('*').order('period_start', { ascending: false });
  const isLocked = (locks || []).some(l => l.period_start <= f.from && l.period_end >= f.to);

  const by = {};
  const get = id => (by[id] ??= { id, shifts: 0, planned: 0, paid: 0, worked: [], late: 0, early: 0, flagged: 0, open: 0, unapproved: 0, coming: 0 });
  const detail = [];
  for (const e of entries) {
    const c = calcEntry(e, e.planned_shifts, payRulesOf(e.staff_id));
    const r = get(e.staff_id);
    r.shifts++; r.paid += c.paidMins; r.worked.push({ day: localDate(e.actual_start), mins: c.paidMins });
    if (c.lateMins) r.late++;
    if (c.earlyFinishMins) r.early++;
    if (e.status === 'flagged') r.flagged++;
    if (c.open) r.open++;
    if (e.status !== 'approved') r.unapproved++;
    detail.push({ e, c });
  }
  for (const p of plans) {
    get(p.staff_id).planned += plannedHours(p, payRulesOf(p.staff_id)).mins;   // same break rule as Paid
  }
  const days = staffBreakdown(entries, plans, payRulesOf, today());   // each person's days (shared/breakdown.js)
  // Rota hours still to come this month are in Planned, but Variance compares Paid with the rota so far
  for (const [id, ls] of Object.entries(days)) get(id).coming = ls.filter(l => l.state === 'coming').reduce((a, l) => a + l.plannedMins, 0);
  const soFar = r => r.planned - r.coming;
  // Planned shifts with no clock-in at all
  const noShows = Object.values(days).flat().filter(l => l.state === 'missed').map(l => l.plan).sort((a, b) => a.shift_date.localeCompare(b.shift_date));

  // People on a salary (their Payroll tab; Admins only, checked in the database): at their default venue's club, for each month paid in these dates
  const { data: sal } = canEditAdmin() && !state.limited && feat('payroll') ? await sb.rpc('payroll_salaries') : { data: null };
  const salaries = new Map((sal || []).map(x => [x.staff_id, x]));
  for (const [id, x] of salaries) {
    const s = state.staff.find(p => p.id === id), months = salaryMonths(x, f.from, f.to, today()), part = salaryPart(x, f.from, f.to, today());
    if (!s || !(months || part) || f.status || (f.staff ? f.staff !== id : s.no_timesheet) || (f.site ? s.default_site_id !== f.site : s.default_site_id && !state.sites.some(v => v.id === s.default_site_id))) continue;
    Object.assign(get(id), { salary: months * Math.round(+x.monthly_salary * 100), part });   // part: some of the days are in a month paid outside them, which adds no salary
  }

  const rows = Object.values(by).sort((a, b) => staffName(a.id).localeCompare(staffName(b.id)));
  const totPaid = rows.reduce((s, r) => s + r.paid, 0);
  // Pay: each shift at the hourly rate for its own day (shared/payrate.js), in whole pence a person, as on a pay run
  const who = id => state.staff.find(s => s.id === id), rates = id => (salaries.has(id) ? [] : ratesIn(who(id), f.from, f.to).filter(Boolean)), rate = id => rates(id).length;
  for (const r of rows) r.pence = salaries.has(r.id) ? r.salary || 0 : payByRate(who(r.id), r.worked).reduce((a, g) => a + g.pence, 0);
  const totPay = rows.reduce((s, r) => s + r.pence, 0) / 100;
  const showPay = totPay || rows.some(r => r.part);
  // Holiday pay for staff with Holiday pay ticked (Employees › Admin), on payroll or not: pay × Setup › Staff rules › holiday pay rate
  const hpRate = holidayPayRate();
  const pay = id => by[id].pence / 100;
  const holiday = id => (getsHolidayPay(who(id)) && !salaries.has(id) ? holidayPence(by[id].pence, hpRate) / 100 : 0);
  const holidayCell = id => (getsHolidayPay(who(id)) ? '£' + holiday(id).toFixed(2) : '<span class="muted small">no holiday pay</span>');
  const totHoliday = rows.reduce((s, r) => s + holiday(r.id), 0);
  // Net pay for people on payroll, from the practice pay run for the same dates (netPay below): Admins with the payroll feature, every shift counted
  const net = showPay && canEditAdmin() && !state.limited && feat('payroll') && !f.site && !f.status ? await netPay(f.from, f.to) : null;
  const gross = r => Math.round((pay(r.id) + holiday(r.id)) * 100), netOf = id => net?.lines?.get(id);
  // Opening a person's row shows the days that make up their total
  const cols = id => (showPay ? 12 : 9) + (net?.lines && who(id)?.on_payroll !== false ? 2 : 0), hhmm = t => String(t).slice(0, 5);
  const buttons = e => `<div class="actions">
      <button class="small" data-edit="${e.id}">Edit</button>
      ${e.actual_end ? `<button class="small" data-hrs="${e.id}" title="Change the hours actually worked">Hours</button><button class="small" data-calc="${e.id}" title="How the paid hours are worked out">🧮</button>` : ''}
      ${e.actual_end && e.status !== 'approved' ? `<button class="small" data-ok="${e.id}">Approve</button>` : ''}
      <button class="small" data-hist="${e.id}">History</button><button class="small danger" data-del="${e.id}" title="Delete this shift">🗑</button></div>`;
  const dayRow = (l, id) => {
    const { entry: e, c, plan: p } = l, done = c && !c.open, rota = p || e?.planned_shifts;
    const notes = l.state === 'missed' ? (f.status ? '<span class="muted">No clock-in with this status</span>' : '<span class="pill bad">Didn’t clock in</span>') : l.state === 'coming' ? '<span class="muted">Not yet</span>'
      : [c.open ? '<span class="pill warn">No end time</span>' : '', c.amended ? `<span class="pill info" title="Calculated: ${fmtHours(c.calcMins)}">Amended</span>` : c.capped ? `<span class="pill warn" title="Rounded: ${fmtHours(c.roundedMins)}; the rota's hours are ${fmtHours(c.plannedMins)}">Rota limit</span>` : '',
        c.lateMins ? `Late ${c.lateMins} min` : '', c.earlyFinishMins ? `Left ${c.earlyFinishMins} min early` : '', esc(e.flag_reason || ''),
        ...(shifts ? [esc(shifts.breaksOf[e.id] ? breakLabel(shifts.breaksOf[e.id]) : ''), esc(shifts.phoneOf[e.id] ? phoneLabel(shifts.phoneOf[e.id]) : ''),
          shifts.edited.has(e.id) ? '<span class="pill info">Edited</span>' : '', e.source === 'admin' ? '<span class="pill info">Manual</span>' : '']
          : [e.status !== 'approved' ? statusPill(e) : ''])].filter(Boolean).join(' · ');
    return `<tr><td>${dayLabel(l.date)}</td><td>${esc(siteName((e || p).site_id))}</td><td>${rota ? `${hhmm(rota.expected_start)}–${hhmm(rota.expected_end)}` : '—'}</td>
      <td>${e ? `${localTime(e.actual_start)}–${e.actual_end ? localTime(e.actual_end) : '…'}${done ? `<div class="muted small">${fmtHours(c.shiftMins)}</div>` : ''}` : '—'}</td><td class="num">${done && c.breakMins ? c.breakMins + 'm' : '—'}</td>
      <td class="num">${done ? fmtHours(c.actualMins) : '—'}</td><td class="num">${l.plannedMins == null ? '—' : fmtHours(l.plannedMins)}</td><td class="num">${done ? `<strong>${fmtHours(c.paidMins)}</strong>` : '—'}</td>
      ${showPay && rate(id) ? `<td class="num">${done ? '£' + (payByRate(who(id), [{ day: l.date, mins: c.paidMins }])[0]?.pence / 100 || 0).toFixed(2) + (rate(id) > 1 ? `<div class="muted small">at £${rateOn(who(id), l.date).toFixed(2)}</div>` : '') : '—'}</td>` : ''}${shifts ? `<td>${e ? statusPill(e) : ''}</td>` : ''}<td class="small ts-notes">${notes}</td>${shifts ? `<td>${e ? buttons(e) : ''}</td>` : ''}</tr>`;
  };
  const daysRow = r => `<tr class="ts-days" data-days="${r.id}" ${openStaff.has(r.id) ? '' : 'hidden'}><td colspan="${cols(r.id)}"><table>
      <tr><th>Day</th><th>Venue</th><th>Rota</th><th>Clocked</th><th class="num">Break</th><th class="num" title="Time worked: the shift less the unpaid break, to the minute">Actual</th><th class="num">Planned</th><th class="num" title="Actual rounded to ${state.settings?.rounding_mins || 0} min (down, up from 5 min short), and no more than the rota's hours">Paid</th>${showPay && rate(r.id) ? '<th class="num">Pay</th>' : ''}${shifts ? '<th>Status</th>' : ''}<th>Notes</th>${shifts ? '<th></th>' : ''}</tr>
      ${(days[r.id] || []).map(l => dayRow(l, r.id)).join('')}
      ${salaries.has(r.id) ? `<tr><td colspan="${shifts ? 11 : 9}" class="muted">Paid a salary of £${(+salaries.get(r.id).monthly_salary).toFixed(2)} a month (Payroll tab), whatever hours they work.${r.salary ? '' : ` It’s paid on ${payDayText(salaries.get(r.id).pay_day)}, so it shows when the dates include that day.`}</td></tr>` : ''}
      <tr class="total-row"><td colspan="6"><strong>Total</strong></td><td class="num"><strong>${fmtHours(r.planned)}</strong></td><td class="num"><strong>${fmtHours(r.paid)}</strong></td>${showPay && rate(r.id) ? `<td class="num"><strong>£${pay(r.id).toFixed(2)}</strong></td>` : ''}<td colspan="${shifts ? 3 : 1}"></td></tr>
    </table></td></tr>`;
  const out = state.staff.filter(s => s.no_timesheet && ['active', 'invited'].includes(s.status));
  const exceptions = detail.filter(({ e, c }) => e.status === 'flagged' || c.open || c.lateMins || c.earlyFinishMins);

  // Two sections: on payroll, then everyone else (On payroll unticked: Employees › Admin), each with its own totals
  const offPay = rows.filter(r => who(r.id)?.on_payroll === false), onPay = rows.filter(r => !offPay.includes(r)), sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
  const p2 = x => `${x < 0 ? '−' : ''}£${(Math.abs(x) / 100).toFixed(2)}`, note = t => `<div class="muted small">${t}</div>`;
  const netCells = r => {
    const l = netOf(r.id);
    if (!l) return `<td></td><td class="num muted small">${gross(r) ? 'not in the pay run' : ''}</td>`;
    if (!l.ok) return `<td colspan="2" class="small"><span class="pill warn">needs sorting out</span>${note(esc(l.problems.join('; ')))}</td>`;
    const other = l.net - (l.gross - l.tax - l.ee), notes = [];   // expenses, less loans, pension and other deductions
    if (l.gross !== gross(r)) notes.push(note(`on ${p2(l.gross)} gross: ${Object.keys(l.clubs || {}).some(k => k && k !== curClub()) ? 'both clubs' : 'as on the pay run'}`));
    if (other) notes.push(note(other < 0 ? `after ${p2(-other)} pension, loans or other deductions` : `with ${p2(other)} expenses`));
    return `<td class="num">${p2(l.tax + l.ee)}</td><td class="num"><strong>${p2(l.net)}</strong>${notes.join('')}</td>`;
  };
  const table = (list, nets = false) => `<div class="table-wrap"><table>
        <tr><th>Staff</th><th class="num">Shifts</th><th class="num">Planned</th><th class="num">Paid</th><th class="num">Paid (dec)</th><th class="num">Variance</th><th class="num">Late</th><th class="num">Early finish</th><th class="num">To review</th>${showPay ? '<th class="num">Pay</th><th class="num">Holiday pay</th><th class="num" title="Before tax, National Insurance and other deductions">Gross</th>' : ''}${nets ? '<th class="num" title="Income tax and employee National Insurance">Tax &amp; NI</th><th class="num" title="Take-home pay">Net</th>' : ''}</tr>
        ${list.map(r => `<tr class="ts-staff${soFar(r) && r.paid > soFar(r) ? ' over-planned" title="Paid hours are more than the planned (rota) hours so far. Click for the days' : '" title="Click for the days'}" data-staff="${r.id}" tabindex="0" aria-expanded="${openStaff.has(r.id)}"><td><span class="ts-arrow" aria-hidden="true">▸</span> ${esc(staffName(r.id))}</td><td class="num">${r.shifts}</td><td class="num">${fmtHours(r.planned)}${r.coming ? `<div class="small muted">${fmtHours(r.coming)} to come</div>` : ''}</td>
          <td class="num"><strong>${fmtHours(r.paid)}</strong></td><td class="num">${decimalHours(r.paid)}</td>
          <td class="num">${soFar(r) ? fmtHours(r.paid - soFar(r)) : ''}</td><td class="num">${r.late || ''}</td><td class="num">${r.early || ''}</td>
          <td class="num">${r.unapproved ? `<span class="pill warn">${r.unapproved}</span>` : '<span class="pill ok">✓</span>'}</td>
          ${showPay ? r.salary ? `<td class="num">£${pay(r.id).toFixed(2)}<div class="muted small">salary${r.part ? `, paid on ${payDayText(salaries.get(r.id).pay_day)}` : ''}</div></td><td></td><td class="num"><strong>£${pay(r.id).toFixed(2)}</strong></td>` : r.part ? `<td class="num muted small" title="These dates don’t include the day it’s paid">salary: paid on ${payDayText(salaries.get(r.id).pay_day)}</td><td></td><td></td>` : `<td class="num">${rate(r.id) ? '£' + pay(r.id).toFixed(2) + (rate(r.id) > 1 ? `<div class="muted small">${rates(r.id).map(x => '£' + x.toFixed(2)).join(' then ')}</div>` : '') : ''}</td>
            <td class="num">${rate(r.id) ? holidayCell(r.id) : ''}</td>
            <td class="num">${rate(r.id) ? '<strong>£' + (pay(r.id) + holiday(r.id)).toFixed(2) + '</strong>' : ''}</td>` : ''}${nets ? netCells(r) : ''}</tr>${daysRow(r)}`).join('')
          || '<tr><td colspan="14" class="muted">No data for this period.</td></tr>'}
        ${showPay && list.length ? `<tr class="total-row"><th style="text-align:left">Total</th><th class="num">${sum(list, r => r.shifts)}</th><th class="num">${fmtHours(sum(list, r => r.planned))}</th><th class="num">${fmtHours(sum(list, r => r.paid))}</th><th class="num">${decimalHours(sum(list, r => r.paid))}</th><th colspan="4"></th><th class="num">£${sum(list, r => pay(r.id)).toFixed(2)}</th><th class="num">£${sum(list, r => holiday(r.id)).toFixed(2)}</th><th class="num">£${sum(list, r => pay(r.id) + holiday(r.id)).toFixed(2)}</th>${nets ? `<th class="num">${p2(sum(list, r => (netOf(r.id)?.ok ? netOf(r.id).tax + netOf(r.id).ee : 0)))}</th><th class="num">${p2(sum(list, r => netOf(r.id)?.net || 0))}</th>` : ''}</tr>` : ''}
      </table></div>`;
  const netNote = !net ? '' : `<p class="small muted">${esc(net.note)}</p>`;
  const html = `    <div class="stats">
      <div class="stat"><div class="v">${decimalHours(totPaid)}</div><div class="k">Paid hours</div></div>
      <div class="stat"><div class="v">${entries.length}</div><div class="k">Shifts</div></div>
      <div class="stat"><div class="v">${exceptions.length + noShows.length}</div><div class="k">Exceptions</div></div>
      ${showPay ? `<div class="stat"><div class="v">£${totPay.toFixed(2)}</div><div class="k">Pay</div></div>
        <div class="stat"><div class="v">£${totHoliday.toFixed(2)}</div><div class="k">Holiday pay (${hpRate}%)</div></div>
        <div class="stat"><div class="v">£${(totPay + totHoliday).toFixed(2)}</div><div class="k">Gross pay</div></div>` : ''}
    </div>
    <div class="card">
      <h2>Summary by staff: ${rangeLabel(f.from, f.to)}</h2>
      ${!f.staff && out.length ? `<p class="small muted">Left out of Timesheets: ${out.map(s => esc(s.name)).join(', ')}.${shifts ? ' Pick them under Staff to see their shifts.' : ''}</p>` : ''}
      ${rows.length ? `<p class="small muted">Click a person to see ${shifts ? 'and change their shifts' : 'the days that make up their total'}. <button type="button" class="small" id="tsAll"></button>${
        shifts && entries.some(e => e.status !== 'approved' && e.actual_end) ? ' <button type="button" class="small" id="okAll">Approve all closed shifts shown</button>' : ''}</p>` : ''}
      ${offPay.length ? `<h3>On payroll</h3>${onPay.length ? table(onPay, !!net?.lines) + netNote : '<p class="muted">Nobody on payroll for these dates.</p>'}<h3 style="margin-top:1.6rem">Not on payroll</h3>${table(offPay)}` : table(onPay, !!net?.lines && onPay.length > 0) + (onPay.length ? netNote : '')}
      <p class="row" style="max-width:640px">
        <button id="csvSum">Download summary (CSV)</button>
        <button id="csvDet">Download all shifts (CSV)</button>
        <button id="print">Print</button>
      </p>
      ${shifts ? `<details id="tsHow" class="small muted"><summary>How the hours are worked out</summary>
        <p>Actual is the time clocked less the unpaid break. The ${breakRules().default_break_mins} min break (or the rota's) is taken from full days only (more than ${breakRules().fullDayHours} hours, morning and afternoon); half days are paid in full (Setup › Staff rules), and so is anyone with <b>Deduct lunch break</b> unticked (Employees › double-click › Admin). <b>🧮</b> explains a shift's paid hours; <b>Hours</b> changes the hours actually worked; <b>🗑</b> deletes a shift (with a reason, kept in History).</p></details>` : ''}
    </div>
    <div class="card">
      <h2>Exceptions</h2>
      ${exceptions.length || noShows.length ? `<div class="table-wrap"><table>
        <tr><th>Date</th><th>Staff</th><th>Issue</th></tr>
        ${exceptions.map(({ e, c }) => `<tr><td>${dayLabel(localDate(e.actual_start))}</td><td>${esc(staffName(e.staff_id))}</td><td class="small">${[
          c.open ? 'No end time' : '', c.lateMins ? `Late ${c.lateMins} min` : '', c.earlyFinishMins ? `Left ${c.earlyFinishMins} min early` : '',
          e.flag_reason || ''].filter(Boolean).map(esc).join(' · ')}</td></tr>`).join('')}
        ${noShows.map(p => `<tr><td>${dayLabel(p.shift_date)}</td><td>${esc(staffName(p.staff_id))}</td><td class="small">Planned ${p.expected_start.slice(0,5)}–${p.expected_end.slice(0,5)} but never clocked in</td></tr>`).join('')}
      </table></div>` : '<p class="muted">No exceptions.</p>'}
    </div>
    <div class="card"${state.limited ? ' hidden' : ''}>
      <h2>Lock pay period</h2>
      ${isLocked ? `<p class="msg ok">🔒 ${rangeLabel(f.from, f.to)} is locked. Times can't be changed.</p>`
        : `<p class="muted">After payroll, lock this period so nobody can change its times or rota.</p>
           <button class="primary" id="lock" ${f.to > today() ? 'disabled title="These dates aren’t over yet"' : rows.some(r => r.unapproved) ? 'disabled title="Approve all entries first"' : ''}>Lock ${rangeLabel(f.from, f.to)}</button>
           ${f.to > today() ? '<p class="small muted">These dates aren’t over yet. Lock them once they are, or set <b>To</b> to today or earlier.</p>' : ''}
           ${rows.some(r => r.unapproved) ? '<p class="small muted">Approve every shift above before locking.</p>' : ''}`}
    </div>`;
  const bind = rerender => {
    const $ = id => document.getElementById(id);
  const staffRows = [...view.querySelectorAll('tr.ts-staff')];
  const label = () => { if ($('tsAll')) $('tsAll').textContent = staffRows.every(t => openStaff.has(t.dataset.staff)) ? '▾ Close all' : '▸ Open all'; };
  const show = (tr, on) => {
    openStaff[on ? 'add' : 'delete'](tr.dataset.staff);
    tr.setAttribute('aria-expanded', on); tr.nextElementSibling.hidden = !on; label();
  };
  staffRows.forEach(tr => {
    tr.onclick = () => show(tr, !openStaff.has(tr.dataset.staff));
    tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tr.onclick(); } };
  });
  if ($('tsAll')) $('tsAll').onclick = () => { const on = !staffRows.every(t => openStaff.has(t.dataset.staff)); staffRows.forEach(t => show(t, on)); };
  label();
  $('print').onclick = () => window.print();
  $('csvSum').onclick = () => download(`${fileBrand()}-hours-${f.from}-to-${f.to}.csv`, toCSV([
    ['Staff', 'Email', 'Shifts', 'Planned hours', 'Paid hours', 'Variance hours', 'Late count', 'Early finish count', 'Hourly rate', 'Pay', 'On payroll', 'Holiday pay', 'Gross pay', ...(net?.lines ? ['Tax and NI', 'Net pay'] : []), 'Planned hours still to come'],
    ...[...onPay, ...offPay].map(r => { const s = who(r.id) || {}, paid = rate(r.id) || r.salary;
      return [s.name, s.email, r.shifts, decimalHours(r.planned), decimalHours(r.paid), soFar(r) ? decimalHours(r.paid - soFar(r)) : '',
              r.late, r.early, r.salary || r.part ? `salary${r.part ? ` (paid on ${payDayText(salaries.get(r.id).pay_day)})` : ''}` : rates(r.id).join(' then '), paid ? pay(r.id).toFixed(2) : '',
              s.on_payroll === false ? 'No' : 'Yes', paid ? holiday(r.id).toFixed(2) : '', paid ? (pay(r.id) + holiday(r.id)).toFixed(2) : '', ...(net?.lines ? (s.on_payroll !== false && netOf(r.id)?.ok ? [((netOf(r.id).tax + netOf(r.id).ee) / 100).toFixed(2), (netOf(r.id).net / 100).toFixed(2)] : ['', '']) : []), r.coming ? decimalHours(r.coming) : '']; }),
  ]));
  $('csvDet').onclick = () => download(`${fileBrand()}-shifts-${f.from}-to-${f.to}.csv`, toCSV([
    ['Date', 'Staff', 'Email', 'Venue', 'Planned start', 'Planned end', 'Break mins', 'Actual start', 'Actual end', 'Paid hours', 'Status', 'Source', 'Notes'],
    ...detail.map(({ e, c }) => { const s = state.staff.find(x => x.id === e.staff_id) || {}; const p = e.planned_shifts;
      return [localDate(e.actual_start), s.name, s.email, siteName(e.site_id), p?.expected_start?.slice(0,5) ?? '', p?.expected_end?.slice(0,5) ?? '',
              c.breakMins, localTime(e.actual_start), localTime(e.actual_end), c.open ? '' : decimalHours(c.paidMins), e.status, e.source, e.flag_reason ?? '']; }),
  ]));
  if ($('lock')) $('lock').onclick = async () => {
    if (!confirmBox(`Lock ${rangeLabel(f.from, f.to)}? Times in this period can no longer be edited.`)) return;
    const { error } = await sb.from('locked_periods').insert({ period_start: f.from, period_end: f.to, locked_by: state.me.id });
    if (error) toast(error.message); else { toast('Period locked'); rerender(); }
  };
  };
  return { html, bind };
}

async function reportTimesheets() {   // Managers / Deputies (limited mode): Reports = this hours report
  const f = repFilter;
  const entries = await fetchEntries(f);
  const sum = await timesheetSummary(f, entries);
  view.innerHTML = `${reportTabsHTML()}
    <div class="card">
      ${monthNav(f)}
      <div class="toolbar">
        <label>From<input type="date" id="from" value="${f.from}"></label>
        <label>To<input type="date" id="to" value="${f.to}"></label>
        <label>Venue<select id="fv">${siteOptions(f.site, true)}</select></label>
      </div>
    </div>
    ${sum.html}`;
  const $ = id => document.getElementById(id);
  wireReportTabs();
  const set = (from, to) => { Object.assign(f, { from, to }); reportTimesheets(); };
  $('from').onchange = () => set($('from').value, f.to);
  $('to').onchange = () => set(f.from, $('to').value);
  $('fv').onchange = () => { f.site = $('fv').value; reportTimesheets(); };
  wireMonthNav(f, r => set(r.from, r.to));
  sum.bind(reportTimesheets);
}

// ── Staff & onboarding ───────────────────────────────────────

let recruitment = new Map();   // staff_id → application / references, for the ticks
async function tabStaff() {
  await loadRef();
  recruitment = await loadRecruitment().catch(() => new Map());
  view.innerHTML = `
    <div class="card" id="staffList"></div>
    <div class="card" id="staffImport"></div>`;

  renderStaffList();
  importCard(document.getElementById('staffImport'), async () => { await loadRef(); renderStaffList(); });

}

// ➕ Add Employee: the last sub-tab of the Employees page (after Archived)
function addStaffPane(box) {
  box.querySelector('#staffAddPane').innerHTML = `
      <h2 style="margin-top:.6rem">Add Employee</h2>
      <p class="muted small">Use the email the person will sign in with: their <strong>Google account</strong>, or any email if they'll use a password. Only emails on this list can sign in.</p>
      <form id="add" class="row">
        <label>Name<input name="name" required></label>
        <label>Login email<input name="email" type="email" required></label>
        <label>Phone<input name="phone"></label>
        <label>Default venue<select name="default_site_id"><option value="">—</option>${allSiteOptions(null)}</select></label>
        <label>Hourly rate £<input name="hourly_rate" type="number" step="0.01" min="0"></label>
        <label>Role<select name="job_role">${JOB_ROLES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <div><button class="primary">Add</button></div>
      </form>
      <details><summary class="small">Bulk import (paste CSV)</summary>
        <p class="muted small">One person per line: <code>name,email,phone,hourly_rate</code></p>
        <textarea id="bulk" rows="5" placeholder="Jane Smith,jane@gmail.com,07700900000,12.50"></textarea>
        <p><button id="bulkGo">Import</button></p>
      </details>
`;
  box.querySelector('#add').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    f.email = f.email.trim().toLowerCase();
    f.default_site_id ||= null; f.hourly_rate = f.hourly_rate ? +f.hourly_rate : null;
    f.site_ids = f.default_site_id ? [f.default_site_id] : [];
    f.status = 'pending';   // applying: send the application form, then Complete moves them to Invited
    const { error } = await sb.from('staff').insert(f).select().single();
    if (error) return toast(error.code === '23505' ? 'That email is already on the staff list' : error.message);
    toast(`${f.name} added to Pending`);
    staffGroup = 'pending';
    await loadRef(); renderStaffList();
  };
  box.querySelector('#bulkGo').onclick = async () => {
    const rows = box.querySelector('#bulk').value.split('\n').map(l => l.split(',').map(x => x.trim())).filter(r => r[0] && r[1]);
    if (!rows.length) return;
    const { error } = await sb.from('staff').insert(rows.map(([name, email, phone, rate]) =>
      ({ name, email: email.toLowerCase(), phone: phone || null, hourly_rate: rate ? +rate : null, status: 'pending' })));
    toast(error ? error.message : `Imported ${rows.length} staff into Pending`);
    if (!error) staffGroup = 'pending';
    await loadRef(); renderStaffList();
  };
}

// Staff list split into tabs: Admin, Active, Inactive (left), Invited
const STAFF_GROUPS = [
  ['pending', 'Pending', s => s.status === 'pending'],
  ['invited', 'Invited', s => s.role !== 'admin' && s.status === 'invited'],
  ['active', 'Active', s => s.role !== 'admin' && s.status === 'active'],
  ['admin', 'Admin', s => s.role === 'admin' && isCurrent(s)],
  ['inactive', 'Inactive', s => s.status === 'left'],
  ['archived', 'Archived', s => s.status === 'archived'],
];
let staffGroup = 'active';
remember('staffGroup', () => staffGroup, v => { staffGroup = v; });
let staffFind = '';   // Employees › Search: looks through every sub-tab (not kept on a refresh)

function renderStaffList() {
  const box = document.getElementById('staffList');
  if (!box) return;
  const [, label, test] = STAFF_GROUPS.find(g => g[0] === staffGroup) || ['add', 'Add Employee', () => false];
  const finding = !!staffFind.trim();
  // name, email, phone, status, role and any of their venues (shared/search.js)
  const list = finding ? state.staff.filter(s => staffMatches(s, staffFind, '', [...new Set([s.default_site_id, ...(s.site_ids || [])])].filter(Boolean).map(siteName).concat(roleLabel(jobRole(s)), s.status === 'left' ? 'inactive' : '').join(' ')))
    : state.staff.filter(test);
  const adding = staffGroup === 'add' && !finding;
  const pill = s => s.status === 'left' ? '<span class="pill bad">Inactive</span>' : staffPill(s);
  const showRecruit = !finding && ['pending', 'invited', 'archived'].includes(staffGroup);
  box.innerHTML = `
    <form id="staffFind" class="toolbar" role="search" style="margin-bottom:.7rem">
      <input type="search" name="q" value="${esc(staffFind)}" placeholder="Search employees: name, email, phone, role or venue" aria-label="Search employees" autocomplete="off" style="flex:1 1 220px">
      <button class="primary">🔍 Search</button>${finding ? '<button type="button" id="staffFindX">Clear</button>' : ''}
    </form>
    <div class="subtabs">${STAFF_GROUPS.filter(([k]) => k !== 'pending' || feat('onboarding')).map(([k, l, t]) => `<button data-sg="${k}" class="${k === staffGroup && !finding ? 'active' : ''}">${l} <span class="small">(${state.staff.filter(t).length})</span></button>`).join('')}<button data-sg="add" class="${adding ? 'active' : ''}">➕ Add Employee</button></div>
    ${finding ? `<p class="small muted">Found ${list.length} of ${state.staff.length} employees for “${esc(staffFind.trim())}”, in every list including Archived.</p>` : ''}
    ${adding ? '<div id="staffAddPane"></div>' : list.length ? `<div class="table-wrap"><table id="staffTable">
      <tr><th>Name</th><th>Login email</th><th>Phone</th><th>Role</th><th>Venue</th><th class="num">Rate</th><th>Status</th>${showRecruit ? '<th>Application / references</th>' : '<th>Location consent</th><th>Last sign-in</th>'}<th></th></tr>
      ${list.map(s => `<tr data-id="${s.id}" class="staff-row" title="Double-click to open ${esc(s.name)}">
        <td>${esc(s.name)}</td><td class="small">${esc(s.email)}</td><td class="small">${esc(s.phone || '')}</td>
        <td>${FULL_ACCESS.includes(jobRole(s)) ? `<span class="pill info">${roleLabel(jobRole(s))}</span>` : esc(roleLabel(jobRole(s)))}</td>
        <td>${esc(s.default_site_id ? siteName(s.default_site_id) : '')}</td><td class="num">${rateCell(s)}</td>
        <td>${pill(s)}</td>
        ${showRecruit ? `<td>${s.status === 'pending' ? pendingStatus(s, recruitment.get(s.id)) : recruitTicks(recruitment.get(s.id))}</td>` : `<td class="small">${s.consent_location_at ? '✓ ' + localDate(s.consent_location_at) : '—'}</td>
        <td class="small">${s.last_login_at ? dayLabel(localDate(s.last_login_at)) : 'Never'}</td>`}
        <td><div class="actions">
          ${s.status === 'pending' ? `<button data-app="${s.id}">📄 Send application form</button> <button class="primary" data-done="${s.id}">✓ Complete</button>` : ''}
          ${s.status === 'invited' ? `<button data-arch="${s.id}">Archive</button>` : ''}
          ${s.status === 'archived' ? `<button data-unarch="${s.id}">Restore</button> <button class="danger" data-delstaff="${s.id}" title="Delete this account">🗑 Delete</button>` : ''}
        </div></td></tr>`).join('')}
    </table></div>` : finding ? '' : `<p class="muted">No ${label.toLowerCase()} staff.</p>`}`;
  const findForm = box.querySelector('#staffFind');
  const find = q => { staffFind = q; renderStaffList(); const i = document.querySelector('#staffFind [name=q]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); };
  findForm.onsubmit = e => { e.preventDefault(); find(findForm.q.value); };
  findForm.q.addEventListener('search', () => { if (!findForm.q.value && staffFind) find(''); });   // the box's own ✕
  box.querySelector('#staffFindX')?.addEventListener('click', () => find(''));
  box.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => { staffGroup = b.dataset.sg; staffFind = ''; renderStaffList(); });
  if (adding) { addStaffPane(box); return; }
  const one = id => state.staff.find(s => s.id === id);
  const setStatus = async (s, status, msg, group) => {
    const { error } = await sb.from('staff').update({ status }).eq('id', s.id);
    if (error) { toast(error.message); return false; }
    s.status = status; toast(msg); staffGroup = group; renderStaffList(); return true;
  };
  box.querySelectorAll('[data-app]').forEach(b => b.onclick = () => sendApplicationForm(one(b.dataset.app)));
  // Double-click a person (not on a button) to open their pop-up on Details & files
  box.querySelectorAll('tr.staff-row').forEach(tr => tr.ondblclick = (e) => { if (e.target.closest('button, a, input, select')) return; window.getSelection()?.removeAllRanges(); staffHub(one(tr.dataset.id), 'det'); });
  box.querySelectorAll('[data-done]').forEach(b => b.onclick = async () => {
    const s = one(b.dataset.done);
    if (!window.confirm(`${s.name}'s application is complete? They move to Invited and can sign in to the staff app.`)) return; // eslint-disable-line no-alert
    if (await setStatus(s, 'invited', `${s.name} moved to Invited`, 'invited')) invite(s);
  });
  box.querySelectorAll('[data-arch]').forEach(b => b.onclick = async () => {
    const s = one(b.dataset.arch);
    if (!window.confirm(`Archive ${s.name}? Their invite is withdrawn and they can't sign in. You can restore them from Archived.`)) return; // eslint-disable-line no-alert
    await setStatus(s, 'archived', `${s.name} archived`, 'invited');
  });
  box.querySelectorAll('[data-delstaff]').forEach(b => b.onclick = () => deleteStaff(one(b.dataset.delstaff)));
  box.querySelectorAll('[data-unarch]').forEach(b => b.onclick = () => setStatus(one(b.dataset.unarch), 'invited', 'Restored to Invited', 'archived'));
}

// One pop-up per person with tabs: Details & files, Application & references, Admin (only an Admin can change
// the Admin tab; others see it read-only) and Payroll (Admins only). Each tab is the existing pop-up; the tab bar is kept on top as they redraw.
const canEditAdmin = () => jobRole(state.me) === 'admin';
let hubWatch = null;
async function staffHub(s, tab = 'det', onPay = null) {
  const TABS = [['det', 'Details & files'], ['rec', 'Application & references'], ['adm', 'Admin'], ['pay', 'Payroll']]
    .filter(([k]) => (k !== 'rec' || feat('onboarding')) && (k !== 'pay' || (canEditAdmin() && feat('payroll'))));   // payroll: Admins only, not Testers
  if (!TABS.some(([k]) => k === tab)) tab = 'det';
  const bar = () => { const d = document.createElement('div'); d.className = 'subtabs hub-tabs';
    d.innerHTML = `<div class="hub-top"><b>${esc(s.name)}</b><button type="button" data-hubx title="Close without saving">✕ Close</button></div>${TABS.map(([k, l]) => `<button type="button" data-hubtab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}${isCurrent(s) ? '<button type="button" data-hubinv title="Email, WhatsApp or copy their invite to the staff app">✉ Invite</button>' : ''}`;
    d.querySelectorAll('[data-hubtab]').forEach(b => b.onclick = () => staffHub(s, b.dataset.hubtab, onPay));
    d.querySelector('[data-hubx]').onclick = () => dlg.close();
    d.querySelector('[data-hubinv]')?.addEventListener('click', () => invite(s)); return d; };
  const put = () => { if (!dlg.open || dlg.querySelector('.hub-tabs')) return; const first = dlg.firstElementChild; if (first) first.prepend(bar()); };
  hubWatch?.disconnect();
  dlg.classList.remove('xwide'); dlg.style.maxWidth = '';
  const refresh = async () => { if (onPay) return onPay(); recruitment = await loadRecruitment().catch(() => recruitment); renderStaffList(); };
  if (tab === 'rec') await recruitDialog(dlg, s, { onChange: refresh });
  else if (tab === 'adm') editStaff(s, async () => { if (dlg.open) dlg.close(); await refresh(); }, { readOnly: !canEditAdmin() });   // Save closes the pop-up
  else if (tab === 'pay') await payrollDialog(dlg, s, { sb, onSaved: onPay });
  else await openStaffDetails(dlg, s, { siteName, me: state.me });
  put();
  hubWatch = new MutationObserver(put); hubWatch.observe(dlg, { childList: true });
  dlg.addEventListener('close', () => hubWatch?.disconnect(), { once: true });
}

/** Delete an archived person's account: their details, files, application, references and rota (not timesheets). */
async function deleteStaff(s) {
  const { data: c, error } = await sb.rpc('admin_staff_delete_check', { p_staff: s.id });
  if (error) return toast(/function|schema cache/i.test(error.message) ? 'Run supabase/045_delete_staff.sql in Supabase first' : error.message, 7000);
  const what = Object.entries(c.counts || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
  const why = c.me ? 'You can’t delete your own account.' : c.admin ? 'Admins can’t be deleted: change their role first (Admin button).'
    : c.status !== 'archived' ? 'Only archived staff can be deleted.'
    : c.timesheets ? `${s.name} has ${c.timesheets} timesheet entr${c.timesheets === 1 ? 'y' : 'ies'}. These are pay records and must be kept, so the account stays archived (they can’t sign in).` : '';
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>Delete ${esc(s.name)}?</h2>
    ${why ? `<div class="msg warn">${esc(why)}</div>` : `<div class="msg bad">This permanently deletes ${esc(s.name)}’s account and can’t be undone.</div>
      <p class="small"><b>Will be deleted:</b> their account (${esc(s.email)}), ${esc(what || 'no other records')}, and all their uploaded files.</p>
      <p class="small muted">A record that the account was deleted, with your name and the time, is kept permanently.</p>
      <label>Type their name to confirm<input name="confirm" autocomplete="off" placeholder="${esc(s.name)}"></label>`}
    <div class="row"><button value="cancel" formnovalidate>${why ? 'Close' : 'Cancel'}</button>${why ? '' : '<button class="danger" value="ok" id="dsGo" disabled>Delete account</button>'}</div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form'), go = dlg.querySelector('#dsGo');
  if (go) form.elements.confirm.oninput = e => { go.disabled = e.target.value.trim().toLowerCase() !== s.name.trim().toLowerCase(); };
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault(); go.disabled = true; go.textContent = 'Deleting…';
    // their files first (stored under their id), while the account still links them to this franchisee
    const { data: files } = await sb.storage.from('staff-docs').list(s.id, { limit: 1000 });
    if (files?.length) {
      const { error: fe } = await sb.storage.from('staff-docs').remove(files.map(f => `${s.id}/${f.name}`));
      if (fe) { go.disabled = false; go.textContent = 'Delete account'; return toast(`Couldn’t delete their files: ${fe.message}`, 7000); }
    }
    const { error: e } = await sb.rpc('admin_delete_staff', { p_staff: s.id });
    if (e) { go.disabled = false; go.textContent = 'Delete account'; return toast(e.message, 7000); }
    dlg.close();
    state.staff = state.staff.filter(x => x.id !== s.id);
    state.allStaff = (state.allStaff || []).filter(x => x.id !== s.id);
    toast(`${s.name}’s account deleted`);
    renderStaffList();
  };
}

function inviteText(s) {
  return renderTemplate('invite', { first_name: s.name.split(' ')[0], app_link: INVITE_URL, email: s.email });
}

// Invite text as HTML: the app link becomes a clickable hyperlink
function inviteHTML(text) {
  const link = `<a href="${INVITE_URL}">${INVITE_URL}</a>`;
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(text).split(esc(INVITE_URL)).join(link)}</div>`;
}
function inviteSender() { return defaultSender(CLUBS); }

function invite(s) {
  const { subject, text } = inviteText(s);
  const mailto = `mailto:${encodeURIComponent(s.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  const wa = s.phone ? `https://wa.me/${s.phone.replace(/\D/g, '').replace(/^0/, '44')}?text=${encodeURIComponent(text)}` : null;
  const from = inviteSender();
  const placeholder = /\.invalid$/i.test(s.email);
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Invite ${esc(s.name)}</h2>
      <label>To<input name="to" type="email" value="${placeholder ? '' : esc(s.email)}" placeholder="their email address"></label>
      ${placeholder ? '<p class="small"><span class="pill warn">No email on file</span> Enter their address above (and update their login email under Edit).</p>' : ''}
      <label>Subject<input name="subject" value="${esc(subject)}"></label>
      <div class="invite-preview" style="border:1px solid var(--line);border-radius:10px;padding:.8rem 1rem;max-height:46vh;overflow:auto;background:#fff">${inviteHTML(text)}</div>
      <div class="msgs"></div>
      <div class="row" style="flex-wrap:wrap">
        <button type="button" id="invSend" class="primary">📧 Send email${from ? ` from ${esc(from)}` : ''}</button>
        <a class="btn" href="${mailto}">Open in my email app</a>
        ${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}
        <button type="button" id="cp">Copy text</button>
        <button value="close">Close</button>
      </div>
    </form>`;
  dlg.showModal();
  document.getElementById('cp').onclick = () => navigator.clipboard.writeText(text).then(() => toast('Copied'));
  document.getElementById('invSend').onclick = async (ev) => {
    const btn = ev.currentTarget;
    const out = dlg.querySelector('.msgs');
    const to = dlg.querySelector('[name=to]').value.trim();
    const subj = dlg.querySelector('[name=subject]').value.trim() || subject;
    if (!isEmail(to) || /\.invalid$/i.test(to)) { out.innerHTML = '<div class="msg bad">Enter a valid email address.</div>'; return; }
    btn.disabled = true;
    try {
      const { token, email } = await gmailToken(from || undefined);   // first, while the click still counts (Google pop-up)
      await sendGmail({ token, from: from || email, fromName: brand(), to, subject: subj, text, html: inviteHTML(text) });
      dlg.close();
      toast(`Invite emailed to ${to} ✓`, 5000);
    } catch (e) {
      btn.disabled = false;
      out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`;
    }
  };
}

// Pending staff: email them how to fill in the Application for Employment online (they sign in to the staff app)
function applicationText(s) {
  return renderTemplate('application', { first_name: s.name.split(' ')[0], app_link: INVITE_URL, email: s.email });
}

function sendApplicationForm(s) {
  const { subject, text: appText } = applicationText(s);
  const placeholder = /\.invalid$/i.test(s.email);
  const from = inviteSender();
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>Application form for ${esc(s.name)}</h2>
      <p class="small muted">They sign in to the staff app with <b>${esc(s.email)}</b> and see only the application form until you press ✓ Complete.</p>
      <label>To<input name="to" type="email" value="${placeholder ? '' : esc(s.email)}" placeholder="their email address"></label>
      <label>Subject<input name="subject" value="${esc(subject)}"></label>
      <label>Message<textarea name="text" rows="14">${esc(appText)}</textarea></label>
      <div class="msgs"></div>
      <div class="row" style="flex-wrap:wrap">
        <button type="button" id="appSend" class="primary">📧 Send email${from ? ` from ${esc(from)}` : ''}</button>
        <a class="btn" id="appMail" href="#">Open in my email app</a>
        ${s.phone ? '<a class="btn" id="appWa" href="#" target="_blank" rel="noopener">Send on WhatsApp</a>' : ''}
        <button value="close">Close</button>
      </div>
    </form>`;
  dlg.showModal();
  const f = dlg.querySelector('form'), out = dlg.querySelector('.msgs');
  // Remember that it was sent, for the Pending list's status
  const markSent = async via => {
    const at = new Date().toISOString();
    const { error } = await sb.from('staff').update({ application_sent_at: at, application_sent_via: via }).eq('id', s.id);
    if (!error) { s.application_sent_at = at; s.application_sent_via = via; renderStaffList(); }
  };
  dlg.querySelector('#appMail').onclick = (e) => {
    e.currentTarget.href = `mailto:${encodeURIComponent(f.to.value.trim())}?subject=${encodeURIComponent(f.subject.value)}&body=${encodeURIComponent(f.text.value)}`;
    markSent('email app');
  };
  dlg.querySelector('#appWa')?.addEventListener('click', (e) => {
    e.currentTarget.href = `https://wa.me/${s.phone.replace(/\D/g, '').replace(/^0/, '44')}?text=${encodeURIComponent(f.text.value)}`;
    markSent('WhatsApp');
  });
  dlg.querySelector('#appSend').onclick = async (ev) => {
    const btn = ev.currentTarget, to = f.to.value.trim();
    if (!isEmail(to) || /\.invalid$/i.test(to)) { out.innerHTML = '<div class="msg bad">Enter a valid email address.</div>'; return; }
    btn.disabled = true;
    try {
      const { token, email } = await gmailToken(from || undefined);   // first, while the click still counts (Google pop-up)
      await sendGmail({ token, from: from || email, fromName: brand(), to, subject: f.subject.value.trim() || subject, text: f.text.value, html: inviteHTML(f.text.value) });
      await markSent('email');
      dlg.close();
      toast(`Application form emailed to ${to} from ${from || email} ✓`, 6000);
    } catch (e) { btn.disabled = false; out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
  };
}

/** Employees list: today's hourly rate, with any later one under it. */
function rateCell(s) {
  const [now, ...later] = rateText(s, today()).split(', ');
  return now + (later.length ? `<div class="muted small">${later.join(', ')}</div>` : '');
}

function editStaff(s, after = tabStaff, { readOnly = false } = {}) {
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>${readOnly ? 'Admin settings' : 'Edit'}: ${esc(s.name)}</h2>
      ${readOnly ? '<p class="msg info small">Only an Admin can change these settings.</p>' : ''}
      <label>Name<input name="name" value="${esc(s.name)}" required></label>
      <label>Login email<input name="email" type="email" value="${esc(s.email)}" required></label>
      <p class="small muted">Changing the email unlinks their current login; they'll sign in again with the new email.</p>
      <div class="row">
        <label>Phone<input name="phone" value="${esc(s.phone || '')}"></label>
        <label>Hourly rate £<input name="hourly_rate" type="number" step="0.01" min="0"></label>
      </div>
      <div id="rateBox"></div>
      <div class="row">
        <label class="check" title="Unticked: they invoice you, or are paid some other way, so they're left out of pay runs"><input type="checkbox" name="on_payroll" style="width:auto" ${s.on_payroll === false ? '' : 'checked'}> On payroll</label>
        <label class="check" title="Unticked: no holiday pay is worked out for them on Timesheets or pay runs. The rate is on Setup › Staff rules"><input type="checkbox" name="holiday_pay" style="width:auto" ${s.holiday_pay === false ? '' : 'checked'}> Holiday pay (${holidayPayRate()}%)</label>
        <label class="check" title="Unticked: the unpaid lunch break is never taken off this person's hours"><input type="checkbox" name="deduct_break" style="width:auto" ${s.deduct_break === false ? '' : 'checked'}> Deduct lunch break (${breakRules().default_break_mins} min, full days)</label>
        <label class="check" title="Ticked: not on the Timesheets summary, its totals or pay runs' hours. They can still clock in, and their shifts are kept"><input type="checkbox" name="no_timesheet" style="width:auto" ${s.no_timesheet ? 'checked' : ''}> Leave out of Timesheets</label>
      </div>
      <div class="row">
        <label>Default venue<select name="default_site_id"><option value="">—</option>${allSiteOptions(s.default_site_id)}</select></label>
        <label>Role<select name="job_role" ${s.id === state.me.id ? 'title="You can switch yourself between Admin and Tester (both keep full access), not to a staff role"' : ''}>
          ${JOB_ROLES.filter(([k]) => s.id !== state.me.id || FULL_ACCESS.includes(k)).map(([k, l]) => `<option value="${k}" ${jobRole(s) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Status<select name="status" ${s.id === state.me.id ? 'disabled' : ''}>
          ${['pending', 'invited', 'active', 'left', 'archived'].map(x => `<option value="${x}" ${s.status === x ? 'selected' : ''}>${{ pending: 'Pending (applying, no sign-in)', invited: 'Invited', active: 'Active', left: 'Left (block sign-in)', archived: 'Archived (no sign-in)' }[x]}</option>`).join('')}</select></label>
      </div>
      <fieldset class="venues"><legend>Works at (shown on these venues' rotas)</legend>
        ${allVenues().filter(v => v.active || (s.site_ids || []).includes(v.id)).map(v => `<label class="inline"><input type="checkbox" name="site_ids" value="${v.id}" ${(s.site_ids || []).includes(v.id) ? 'checked' : ''}> ${esc(venueLabel(v))}${v.active ? '' : ' (inactive)'}</label>`).join(' ') || '<span class="muted small">No venues yet</span>'}
      </fieldset>
      <div class="row"><button value="cancel" formnovalidate>${readOnly ? 'Close' : 'Cancel'}</button>${readOnly ? '' : '<button class="primary" value="ok">Save</button>'}</div>
    </form>`;
  const rates = rateBox(dlg.querySelector('form'), s, { today: today(), by: state.me.name, readOnly });   // the hourly rate, and when a new one starts
  if (readOnly) dlg.querySelectorAll('form input, form select, form textarea').forEach(i => { i.disabled = true; });
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('form').onsubmit = async (ev) => {
    if (readOnly || ev.submitter?.value !== 'ok') return;
    const fd = new FormData(ev.target);
    const f = Object.fromEntries(fd);
    // every club's venues are shown here, so the ticks are the whole list (an inactive venue unticked is dropped)
    f.site_ids = [...fd.getAll('site_ids'), ...(s.site_ids || []).filter(id => !state.allSites.some(v => v.id === id))];
    if (f.default_site_id && !f.site_ids.includes(f.default_site_id)) f.site_ids.push(f.default_site_id);   // they work at their default venue
    f.email = f.email.trim().toLowerCase();
    f.default_site_id ||= null; f.phone ||= null;
    delete f.rateHow; Object.assign(f, rates());
    f.on_payroll = fd.has('on_payroll');
    f.holiday_pay = fd.has('holiday_pay');
    f.deduct_break = fd.has('deduct_break');
    f.no_timesheet = fd.has('no_timesheet');
    if (f.email !== s.email.toLowerCase()) f.auth_user_id = null;
    const { error } = await sb.from('staff').update(f).eq('id', s.id);
    if (error) toast(error.message, 8000); else toast('Saved');
    if (!error && s.id === state.me.id && f.job_role && f.job_role !== jobRole(s)) return location.reload();   // your own role: reload with it
    await loadRef(); after();
  };
}

// ── Clubs and venues: see clubs.js (venue editor below is shared) ──

async function tabSites() { return go('sites'); }
function editSite(s, after = tabSites) {
  dlg.innerHTML = `
    <form method="dialog" class="stack">
      <h2>${s.id ? 'Edit venue' : 'Add venue'}</h2>
      <label>Name<input name="name" value="${esc(s.name || '')}" required placeholder="e.g. St Mary’s school hall"></label>
      <label>Address<input name="address" value="${esc(s.address || '')}"></label>
      ${CLUB_OPTIONS.length ? `<label>Club<select name="club_slug">${CLUB_OPTIONS.map(([k, l]) => `<option value="${k}" ${s.club_slug === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
      <div class="row">
        <label>Latitude<input name="lat" type="number" step="any" value="${s.lat ?? ''}" required></label>
        <label>Longitude<input name="lng" type="number" step="any" value="${s.lng ?? ''}" required></label>
      </div>
      <p class="small muted">Stand at the venue entrance and tap <em>Use my location</em>, or in Google Maps right-click the spot and click the coordinates to copy them, then paste "lat, lng" into Latitude.</p>
      <div class="row">
        <button type="button" id="here">📍 Use my location</button>
        <button type="button" id="fromPc">📮 Find from postcode</button>
        <label>Radius (m)<input name="geofence_radius_m" type="number" min="20" max="2000" value="${s.geofence_radius_m}" required></label>
        <label title="For the P&amp;L: rent per classroom per day (the Rota's Classrooms row, 1 unless changed)">Rent £ per classroom per day<input name="rent_per_day" type="number" min="0" step="0.01" value="${s.rent_per_day ?? ''}" style="width:8rem"></label>
        <label>Status<select name="active"><option value="true" ${s.active ? 'selected' : ''}>Active</option><option value="false" ${!s.active ? 'selected' : ''}>Inactive</option></select></label>
      </div>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
    </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.lat.addEventListener('input', () => { // allow pasting "51.47, -0.30"
    const m = form.lat.value.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (m) { form.lat.value = m[1]; form.lng.value = m[2]; }
  });
  form.lat.type = 'text';
  // Find the location from the postcode in the address (api.postcodes.io); done straight away for a new venue
  const findPc = async (quiet) => {
    const pc = ukPostcode(form.address.value);
    if (!pc) { if (!quiet) toast('Put the postcode in the address first'); return; }
    const ll = await postcodeLatLng(pc);
    if (!ll) { if (!quiet) toast(`Couldn’t find ${pc}: use your location or paste it from Google Maps`); return; }
    form.lat.value = ll.lat.toFixed(6); form.lng.value = ll.lng.toFixed(6);
    toast(`Location set from ${pc} (the postcode’s centre: check the radius covers the entrance)`, 6000);
  };
  document.getElementById('fromPc').onclick = () => findPc(false);
  if (!s.id && !form.lat.value && form.address.value) findPc(true);
  document.getElementById('here').onclick = () => navigator.geolocation.getCurrentPosition(
    p => { form.lat.value = p.coords.latitude.toFixed(6); form.lng.value = p.coords.longitude.toFixed(6);
           toast(`Location set (accuracy ±${Math.round(p.coords.accuracy)} m)`); },
    e => toast(e.message), { enableHighAccuracy: true, timeout: 20000 });
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ok') return;
    const f = Object.fromEntries(new FormData(form));
    const row = { name: f.name, address: f.address || null, lat: +f.lat, lng: +f.lng,
                  geofence_radius_m: +f.geofence_radius_m, active: f.active === 'true', ...(f.club_slug ? { club_slug: f.club_slug } : {}),
                  rent_per_day: f.rent_per_day === '' || f.rent_per_day == null ? null : Math.max(0, +f.rent_per_day) };
    if (isNaN(row.lat) || isNaN(row.lng)) return toast('Latitude/longitude must be numbers');
    const { error } = s.id ? await sb.from('sites').update(row).eq('id', s.id) : await sb.from('sites').insert(row);
    toast(error ? error.message : 'Venue saved');
    after();
  };
}

// ── Setup › Staff rules and Locked pay periods ─────────────────

// Setup › Staff rules: hours rules (settings table), and the rota's age groups with their ratios, session times and
// the default venue radius (orgs.details: ageGroups, sessions, defaultRadius)
function rulesCard(box, draft = null) {   // draft: age groups being edited (added / removed rows, not saved yet)
  const s = state.settings;
  setAgeGroups(org.details?.ageGroups, { '3-4': s.ratio_3_4, '5-7': s.ratio_5_7, '8-12': s.ratio_8_12 });
  const groups = draft || ageGroups(), ses = sessionTimes();
  const groupRow = (g, i, last) => `<tr data-g>
      <td><input name="g_label" value="${esc(g.label)}" required style="width:6em"></td>
      <td>${last ? '<span class="small muted">every other timetable</span><input type="hidden" name="g_starts" value="">'
        : `<input name="g_starts" value="${esc(g.starts)}" placeholder="e.g. 3-4, Reception" style="width:12em">`}</td>
      <td><input name="g_ratio" type="number" min="1" value="${esc(g.ratio)}" style="width:5em"></td>
      <td>${groups.length > 1 ? `<button type="button" class="small" data-gdel="${i}" title="Remove this group">✕</button>` : ''}</td></tr>`;
  box.innerHTML = `
    <div class="card">
      <form class="stack" style="max-width:640px">
        <h3 style="margin:0">Hours</h3>
        <label>Round paid time to nearest
          <select name="rounding_mins">${[0, 5, 10, 15, 30].map(m => `<option value="${m}" ${s.rounding_mins === m ? 'selected' : ''}>${m ? m + ' minutes' : 'No rounding (exact minutes)'}</option>`).join('')}</select></label>
        <label>Early arrival
          <select name="count_early_arrival">
            <option value="false" ${!s.count_early_arrival ? 'selected' : ''}>Pay from planned start time</option>
            <option value="true" ${s.count_early_arrival ? 'selected' : ''}>Pay from actual arrival time</option></select></label>
        <label>Count as late after (minutes)<input name="late_grace_mins" type="number" min="0" value="${s.late_grace_mins}"></label>
        <h3 style="margin:.6rem 0 0">Unpaid break</h3>
        <p class="small muted" style="margin:0">Taken off a full day only: a shift longer than the hours below that covers both the morning and the afternoon session (Rota sessions, below). Half days and shorter shifts are paid in full, start to end. A break set on someone's rota is used instead of the default.</p>
        <div class="row"><label>Default break (minutes)<input name="breakMins" type="number" min="0" max="180" value="${breakRules().default_break_mins}"></label>
          <label>Take it from shifts of more than (hours)<input name="fullDayHours" type="number" min="1" max="24" step="0.5" value="${breakRules().fullDayHours}"></label></div>

        <h3 style="margin:.6rem 0 0">Holiday pay</h3>
        <label>Holiday pay rate (% of pay for hours worked)<input name="holidayPayRate" type="number" min="0" max="100" step="0.01" value="${holidayPayRate()}"></label>
        <p class="small muted" style="margin:0">12.07% is the usual rate for staff on irregular hours (5.6 weeks' holiday ÷ the 46.4 weeks worked). Added for everyone with <b>Holiday pay</b> ticked (Employees › double-click › Admin), on payroll or not.</p>

        <h3 style="margin:.6rem 0 0">Default shift hours</h3>
        <p class="small muted" style="margin:0">Filled in on each day when you put someone on the rota (change any day after), and used by the rota's template.</p>
        <div class="row"><label>Start<input name="dhStart" type="time" value="${esc(defaultHours().start)}"></label>
          <label>End<input name="dhEnd" type="time" value="${esc(defaultHours().end)}"></label></div>

        <h3 style="margin:.6rem 0 0">Age groups and staff ratios</h3>
        <p class="small muted" style="margin:0">Used on the rota to count the children booked and the staff they need. A booking goes to the first group whose timetable name it starts with (as on your booking website, e.g. “3-4 Years”); the last group takes the rest.</p>
        <div class="table-wrap"><table id="grpTable"><tr><th>Group</th><th>Timetable name starts with</th><th>1 staff per … children</th><th></th></tr>
          ${groups.map((g, i) => groupRow(g, i, i === groups.length - 1)).join('')}</table></div>
        <div><button type="button" class="small" id="grpAdd">+ Add group</button></div>

        <h3 style="margin:.6rem 0 0">Rota sessions</h3>
        <div class="row"><label>A shift is AM if it starts before<input name="amBefore" type="time" value="${esc(ses.amBefore)}"></label>
          <label>A shift is PM if it ends after<input name="pmAfter" type="time" value="${esc(ses.pmAfter)}"></label></div>

        <h3 style="margin:.6rem 0 0">Children who haven’t arrived</h3>
        <p class="small muted" style="margin:0">The Register flags a booked child not marked arrived or absent by these times, so someone calls the parent.</p>
        <div class="row"><label>All-day and morning children<input name="alertAm" type="time" value="${esc(alertTimes(org.details).am)}" required></label>
          <label>Afternoon-only children<input name="alertPm" type="time" value="${esc(alertTimes(org.details).pm)}" required></label></div>

        <h3 style="margin:.6rem 0 0">Clock-in venues</h3>
        <label>New venues start with a radius of (m)<input name="defaultRadius" type="number" min="20" max="2000" value="${esc(defaultRadius())}"></label>
        <h3 style="margin:.6rem 0 0">Staff app</h3>
        <label class="row" style="align-items:center;gap:.5rem"><input type="checkbox" name="staffScanAnyDay" value="true" style="width:auto" ${org.details?.staffScanAnyDay ? 'checked' : ''}> Let staff pick another day on the Children tab (for testing only; turn off for normal use)</label>
        <div><button class="primary">Save</button></div>
      </form>
    </div>`;
  const form = box.querySelector('form');
  const readGroups = () => [...form.querySelectorAll('tr[data-g]')].map(tr => ({
    label: tr.querySelector('[name=g_label]').value.trim(), starts: tr.querySelector('[name=g_starts]').value.trim(), ratio: Math.max(1, +tr.querySelector('[name=g_ratio]').value || 8) }));
  form.querySelector('#grpAdd').onclick = () => {
    const g = readGroups(); g.splice(g.length - 1, 0, { label: '', starts: '', ratio: 8 });
    rulesCard(box, g);   // shown now, saved on Save
  };
  form.querySelectorAll('[data-gdel]').forEach(b => b.onclick = () => {
    const g = readGroups(); g.splice(+b.dataset.gdel, 1);
    rulesCard(box, g);
  });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const groups = readGroups();
    if (groups.some(g => !g.label)) return toast('Give every age group a name');
    if (new Set(groups.map(g => g.label)).size < groups.length) return toast('Each age group needs a different name');
    if (f.amBefore && f.pmAfter && f.pmAfter < f.amBefore) return toast('The PM time should be after the AM time');
    if (f.dhStart && f.dhEnd && f.dhEnd <= f.dhStart) return toast('The default end time should be after the start time');
    const row = { rounding_mins: +f.rounding_mins, count_early_arrival: f.count_early_arrival === 'true', late_grace_mins: +f.late_grace_mins };
    const { error } = await sb.from('settings').update(row).eq('id', 1);
    if (error) return toast(error.message);
    Object.assign(state.settings, row);
    const details = { ...(org.details || {}), ageGroups: groups, sessions: { amBefore: f.amBefore || '12:00', pmAfter: f.pmAfter || '13:30' },
      defaultHours: { start: f.dhStart || '08:00', end: f.dhEnd || '18:00' }, arrivalAlert: { am: f.alertAm || '10:00', pm: f.alertPm || '14:00' },
      holidayPayRate: f.holidayPayRate === '' || !Number.isFinite(+f.holidayPayRate) ? 12.07 : Math.min(100, Math.max(0, Math.round(+f.holidayPayRate * 100) / 100)),
      breaks: { mins: Math.max(0, Math.round(+f.breakMins || 0)), fullDayHours: +f.fullDayHours > 0 ? +f.fullDayHours : 4 },
      defaultRadius: Math.min(2000, Math.max(20, Math.round(+f.defaultRadius) || 150)), staffScanAnyDay: f.staffScanAnyDay === 'true' };
    const { error: e2 } = await sb.from('orgs').update({ details }).eq('id', org.id);
    if (e2) return toast(e2.message);
    await loadOrg(sb); setAgeGroups(org.details?.ageGroups); toast('Saved'); rulesCard(box);
  };
}

// Setup › Locked pay periods
async function locksCard(box) {
  const { data: locks } = await sb.from('locked_periods').select('*').order('period_start', { ascending: false });
  box.innerHTML = `<div class="card">
      ${locks?.length ? `<table><tr><th>From</th><th>To</th><th>Locked by</th><th>When</th><th></th></tr>
        ${locks.map(l => `<tr><td>${l.period_start}</td><td>${l.period_end}</td><td>${esc(staffName(l.locked_by))}</td><td class="small">${localDate(l.locked_at)}</td>
          <td><button class="danger" data-un="${l.id}">Unlock</button></td></tr>`).join('')}</table>`
        : '<p class="muted">None. Lock periods from the Reports tab after payroll.</p>'}
    </div>`;
  box.querySelectorAll('[data-un]').forEach(b => b.onclick = async () => {
    if (!confirmBox('Unlock this period? Times will become editable again.')) return;
    const { error } = await sb.from('locked_periods').delete().eq('id', b.dataset.un);
    toast(error ? error.message : 'Unlocked'); locksCard(box);
  });
}

// Admin › Setup (admin/setup.js): business, clubs, venues, connections, payments, staff rules, email, links, locks
function tabSetupPage() {
  return tabSetup({ sb, view, dlg,
    // Setup covers every club, so it gets all the venues and staff, not just the picked club's
    clubsTab: (box, onStatus) => tabClubs({ sb, view: box, dlg, state: { get sites() { return state.allSites; }, get staff() { return state.allStaff; } }, loadRef, editSite, onStatus }),
    rulesCard, locksCard });
}
