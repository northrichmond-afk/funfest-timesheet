// Admin › Setup: everything about a franchisee on one page, in the order a new club is set up.
//  1 Business and clubs (admin/clubs.js): business details, default club, clubs, invoice details, forwarded
//    payments, clock-in venues
//  2 Logo: the franchisee's logo (storage bucket "brand", migration 039; orgs.details.logoUrl), shown at the top of
//    every email the app sends (admin/gmail.js withLogo) unless switched off (orgs.details.emailLogo = false)
//  3 Connections (admin/connections.js): data sources, WordPress login, PonchoPay
//  3 Payments: start date, days before an order counts as missing, £ per day of credit (recon_settings)
//  4 Staff rules (admin.js rulesCard): hours rules, age groups and ratios, rota sessions, venue radius
//  6 Roles and permissions: staff app tabs per role (orgs.details.permissions, shared/roles.js, migration 050)
//  5 Recruitment: references needed, safeguarding phone and wording on the application form (orgs.details.recruitment)
//  8 Email: Templates (the wording of the emails the app sends, orgs.details.templates, shared/templates.js),
//    Automatic emails (welcome email, SEND emails) and External School Emails (contacts to email, admin/contacts.js)
//  9 Useful links: the franchisee's links to click, with ✏ Edit (orgs.details.links) and a button for each club's WordPress pages
//  9 Locked pay periods (admin.js locksCard)
import { esc, toast } from '../shared/ui.js';
import { org, loadOrg, franchiseFees } from '../shared/org.js';
import { TEMPLATES, templateText } from '../shared/templates.js';
import { wordpressLinks } from './info.js';
import { clubMissing } from './clubs.js';
import { clubsLoaded } from '../shared/clubs.js';
import { businessHas } from '../shared/features.js';
import { JOB_ROLES, FULL_ACCESS, PERMISSION_ROLES, STAFF_APP_AREAS, ADMIN_AREAS, canUse, canAdmin } from '../shared/roles.js';
import { lateRules } from '../shared/latefee.js';
import { recText, SAFEGUARDING, REHAB, CONSENTS, DECLARATION, REFERENCES_NEEDED, REFS_FROM } from '../shared/recruitment.js';

// Recruitment shows only when the business has Staff onboarding (features per club, migration 083)
const shownSections = () => SECTIONS.filter(([k]) => k !== 'recruitment' || businessHas(clubsLoaded, 'onboarding'));
export const SECTIONS = [
  ['business', '1. Business and clubs'],
  ['logo', '2. Logo'],
  ['connections', '3. Connections'],
  ['payments', '4. Payments'],
  ['rules', '5. Staff rules'],
  ['permissions', '6. Roles and permissions'],
  ['recruitment', '7. Recruitment'],
  ['email', '8. Email'],
  ['links', '9. Useful links'],
  ['locks', '10. Locked pay periods'],
];

/** The checklist (Onboarding Status, at the bottom of Setup): [title, done, section, how]. */
export function setupSteps(s) {
  const d = s.org?.details || {};
  return [
    ['Business details', !!(d.companyNo && d.phone && d.address && d.sendFrom), 'business', 'Edit your business: company number, phone, registered address and the Gmail address emails are sent from.'],
    ['Add your club(s)', (s.clubs?.length || 0) > 0, 'business', '“+ Add club” and paste the club’s booking website.'],
    ['Invoice details for each club', (s.clubs || []).length > 0 && s.clubs.every(c => !clubMissing(c).length), 'business',
      (s.clubs || []).filter(c => clubMissing(c).length).map(c => `Edit ${c.label}: ${clubMissing(c).join(', ')}.`).join(' ') || 'Edit each club: premises, Ofsted number, setting reference and invoice details.'],
    ['Clock-in venues', !!s.venues, 'business', 'Made when a club is added (from its premises address); else “Set up the venue” under the club.'],
    ['Website connection', !!s.wpSaved, 'connections', 'Save the WordPress login, then “🔌 Test connection” on each club.'],
    ['PonchoPay', !!s.ppKey, 'connections', 'Save the PonchoPay integration key and paste the webhook addresses into PonchoPay.'],
    ['Payments start date', !!s.startDate, 'payments', 'The date the payment checks start from.'],
    ['Safeguarding phone number', !!d.recruitment?.safeguardingPhone, 'recruitment', 'Your local council’s safeguarding number, shown on the job application form.'],
    ['Invite your staff', (s.staff || 0) > 1, null, 'Staff tab › “➕ Add Employee” (they get an invite email).'],
  ].filter(st => st[2] !== 'recruitment' || businessHas(s.clubs || clubsLoaded, 'onboarding'));
}

/** Lines "Title | https://…" → [{ title, url }] (a line with only a link uses the link as its title). */
export function parseLinks(text) {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.*?)\s*[|–-]?\s*(https?:\/\/\S+)\s*$/i);
    if (!m) return null;
    return { title: (m[1] || '').replace(/[|–-]\s*$/, '').trim() || m[2], url: m[2] };
  }).filter(Boolean);
}
export const linksText = links => (links || []).map(l => `${l.title} | ${l.url}`).join('\n');

/**
 * ctx = { sb, view, dlg, clubsTab(box, onStatus), rulesCard(box), locksCard(box) }
 */
export async function tabSetup(ctx) {
  const { sb, view } = ctx;
  view.innerHTML = `
    <div class="card" id="suTop"><h2>Setup</h2><p class="muted">Loading…</p></div>
    ${SECTIONS.map(([k, t]) => `<details id="su-${k}" class="setup-section card${shownSections().some(x => x[0] === k) ? '' : ' feat-off'}"><summary><h2 class="setup-h">${esc(t)}</h2></summary><div class="su-body"><p class="muted">Loading…</p></div></details>`).join('')}
    <div class="card" id="suStatus"><h2>Onboarding Status</h2><p class="muted">Loading…</p></div>`;   // sections closed until opened
  const body = k => view.querySelector(`#su-${k} .su-body`);
  const status = {};
  const drawTop = () => {
    const steps = setupSteps(status), done = steps.filter(s => s[1]).length;
    // top: title, how far along, and links to each section; the ticked list itself is at the bottom (Onboarding Status)
    view.querySelector('#suTop').innerHTML = `
      <h2>Setup</h2>
      <p class="small muted">Everything about your business and clubs, in the order a new club is set up.
        <a href="#" id="suToStatus">Onboarding status: ${done} of ${steps.length} done ↓</a></p>
      <p class="small">${shownSections().map(([k, t]) => `<a href="#" data-goto="${k}">${esc(t)}</a>`).join(' · ')}</p>`;
    view.querySelector('#suStatus').innerHTML = `
      <h2>Onboarding Status <span class="small muted">(${done} of ${steps.length} done)</span></h2>
      <ol class="setup">${steps.map(([t, ok, sec, how]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✅' : '⬜'} <b>${esc(t)}</b>
        ${ok ? '' : `<div class="small muted">${esc(how)}${sec ? ` <a href="#" data-goto="${sec}">Go there ↑</a>` : ''}</div>`}</li>`).join('')}</ol>`;
    view.querySelector('#suToStatus').onclick = e => { e.preventDefault(); view.querySelector('#suStatus').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    view.querySelectorAll('#suTop [data-goto], #suStatus [data-goto]').forEach(a => a.onclick = e => {
      e.preventDefault();
      const sec = view.querySelector(`#su-${a.dataset.goto}`);
      if (sec) { sec.open = true; sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  };
  const [{ data: pp }, { data: rs }] = await Promise.all([
    sb.rpc('recon_pp_key_saved').then(r => r, () => ({ data: false })),
    sb.from('recon_settings').select('*').maybeSingle(),
  ]);
  Object.assign(status, { ppKey: !!pp, startDate: rs?.start_date });

  // 1 Business and clubs
  await ctx.clubsTab(body('business'), s => { Object.assign(status, s); drawTop(); });
  drawTop();
  // 2 Logo
  logoCard(ctx, body('logo'));
  // 3 Connections
  const drawConnections = async () => {
    const m = await import('./connections.js');
    body('connections').innerHTML = await m.connectionsHtml().catch(e => `<div class="card msg warn">${esc(e.message)}</div>`);
    try { m.bindConnections(body('connections'), drawConnections); } catch { /* not loaded */ }
  };
  drawConnections();
  // 3 Payments
  paymentsCard(ctx, body('payments'), rs, s => { Object.assign(status, s); drawTop(); });
  // 4 Staff rules
  ctx.rulesCard(body('rules'));
  permissionsCard(ctx, body('permissions'));
  // 7 Recruitment
  recruitmentCard(ctx, body('recruitment'), () => { status.org = { ...(status.org || {}), details: org.details }; drawTop(); });
  // 8 Email: Templates (the wording), Automatic emails (welcome email: admin/welcome.js; SEND emails: admin/send.js)
  // and External School Emails (admin/contacts.js), each folded until opened
  const sub = (id, title, inner) => `<details class="setup-section card" id="${id}"><summary><h2 class="setup-h">${title}</h2></summary><div class="su-body">${inner}</div></details>`;
  body('email').innerHTML = sub('emTemplates', 'Templates', '<div id="tplBox"></div>')
    + sub('emAuto', 'Automatic emails', `<h3 style="margin-top:0">Welcome email</h3><div id="welcomeBox"><p class="muted">Loading…</p></div>
        <hr style="margin:1.2rem 0"><div id="sendCard"><p class="muted">Loading…</p></div>`)
    + sub('schoolEmails', 'External School Emails', '<div id="contacts"><p class="muted">Loading…</p></div>');
  const em = sel => body('email').querySelector(sel), failed = sel => e => { em(sel).innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; };
  templatesCard(ctx, em('#tplBox'));
  import('./welcome.js').then(m => m.welcomeCard(em('#welcomeBox'))).catch(failed('#welcomeBox'));
  import('./send.js').then(m => m.sendCard(em('#sendCard'), ctx.dlg)).catch(failed('#sendCard'));
  import('./contacts.js').then(m => m.contactsCard(em('#contacts'), ctx.dlg, { heading: false })).catch(failed('#contacts'));
  // 9 Useful links
  linksCard(ctx, body('links'));
  // 9 Locked pay periods
  ctx.locksCard(body('locks'));
}

/** 6 Roles and permissions: which staff app tabs each role can use. Admin and Tester have everything. */
function permissionsCard({ sb }, box) {
  const perms = org.details?.permissions || {};
  box.innerHTML = `<div class="card">
    <p class="small muted">Set each person’s role on Employees › <b>Admin</b>. <b>Admin</b> and <b>Tester</b> have full access. For the other roles, tick what each can use. Admin pages given to them show only the club(s) of their venues, and the database checks every tick. Reports shows hours only (no pay); invoices are fetched by the database, so the website login is never shown.</p>
    <form><div class="table-wrap"><table>
      <tr><th>Staff app</th>${JOB_ROLES.map(([, l]) => `<th class="center">${esc(l)}</th>`).join('')}</tr>
      ${STAFF_APP_AREAS.map(([a, label]) => `<tr><td>${esc(label)}</td>${JOB_ROLES.map(([k]) => FULL_ACCESS.includes(k)
        ? '<td class="center" title="Full access">✅</td>'
        : `<td class="center"><input type="checkbox" name="${k}" value="${a}" style="width:auto" ${canUse({ job_role: k }, a, perms) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
      <tr><th colspan="${JOB_ROLES.length + 1}">Admin pages</th></tr>
      ${ADMIN_AREAS.map(([a, label]) => `<tr><td>${esc(label)}</td>${JOB_ROLES.map(([k]) => FULL_ACCESS.includes(k)
        ? '<td class="center" title="Full access">✅</td>'
        : `<td class="center"><input type="checkbox" name="${k}" value="${a}" style="width:auto" ${canAdmin({ job_role: k }, a, perms) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
      <tr><td>Everything else (Dashboard, Staff, Rota, Timesheets, Setup…)</td>${JOB_ROLES.map(([k]) => `<td class="center">${FULL_ACCESS.includes(k) ? '✅' : '—'}</td>`).join('')}</tr>
    </table></div>
    <p><button class="primary">Save</button></p></form></div>`;
  const form = box.querySelector('form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const fd = new FormData(form);
    const permissions = Object.fromEntries(PERMISSION_ROLES.map(([k]) => [k, fd.getAll(k)]));
    if (PERMISSION_ROLES.some(([k]) => !permissions[k].includes('today'))
      && !window.confirm('A role without “Today” can’t clock in or out. Save anyway?')) return; // eslint-disable-line no-alert
    const { error } = await sb.from('orgs').update({ details: { ...(org.details || {}), permissions } }).eq('id', org.id);
    if (error) return toast(error.message);
    await loadOrg(sb); toast('Permissions saved'); permissionsCard({ sb }, box);
  };
}

function paymentsCard({ sb }, box, rs, onStatus) {
  const late = lateRules(org.details);
  const lateHtml = `<div class="card"><h3 style="margin-top:0">Late collection</h3>
    <form class="stack" id="lateForm" style="max-width:480px">
      <div class="row"><label>Closing time<input type="time" name="closing" value="${esc(late.closing)}" required></label>
        <label>Fee per minute late (£)<input type="number" name="perMinute" min="0.01" step="0.01" value="${esc(late.perMinute)}" required></label></div>
      <span class="small muted">Used by the “Late collection” email (Email › Templates) from 💷 Late fee on Attending children. The bank details come from each club’s invoice details (Business and clubs › Edit).</span>
      <div><button class="primary">Save</button></div>
    </form></div>`;
  const ff = franchiseFees();
  const feesHtml = `<div class="card"><h3 style="margin-top:0">Franchise fees</h3>
    <form class="stack" id="feesForm" style="max-width:480px">
      <div class="row"><label>Franchise fee (% of sales)<input type="number" name="feePct" min="0" max="100" step="0.01" value="${esc(ff.feePct)}" required></label>
        <label>Marketing levy (% of sales)<input type="number" name="levyPct" min="0" max="100" step="0.01" value="${esc(ff.levyPct)}" required></label>
        <label>VAT on these fees (%)<input type="number" name="vatPct" min="0" max="100" step="0.01" value="${esc(ff.vatPct)}" required></label></div>
      <span class="small muted">Taken off the revenue on the P&amp;L tab. Set VAT to 0 if the business reclaims it.</span>
      <div><button class="primary">Save</button></div>
    </form></div>`;
  const bindFees = () => box.querySelector('#feesForm').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const error = await saveDetails(sb, { franchiseFees: { feePct: +f.feePct, levyPct: +f.levyPct, vatPct: +f.vatPct } });
    toast(error ? error.message : 'Saved');
  };
  const bindLate = () => { bindFees(); box.querySelector('#lateForm').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const error = await saveDetails(sb, { lateCollection: { closing: f.closing, perMinute: Math.round(+f.perMinute * 100) / 100 } });
    toast(error ? error.message : 'Saved');
  }; };
  if (!rs) { box.innerHTML = `<div class="card msg warn">Payments aren’t set up in the database for this business yet.</div>${lateHtml}${feesHtml}`; bindLate(); return; }
  box.innerHTML = `<div class="card">
    <form class="stack" style="max-width:480px">
      <label>Check payments for orders from<input type="date" name="start_date" value="${esc(rs.start_date || '')}" required>
        <span class="small muted">Older orders are left out of Payments.</span></label>
      <label>An order counts as missing when no payment is found after (days)<input type="number" name="grace_days" min="1" max="120" value="${esc(rs.grace_days ?? 14)}"></label>
      <label>£ per day of credit<input type="number" name="credit_day_value" min="0" step="0.01" value="${esc(rs.credit_day_value ?? '')}">
        <span class="small muted">Turns days of credit into £ on Payments › Credits (you can change it each time).</span></label>
      <div><button class="primary">Save</button></div>
    </form></div>${lateHtml}${feesHtml}`;
  bindLate();
  box.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const row = { start_date: f.start_date, grace_days: Math.max(1, Math.round(+f.grace_days || 14)), ...(f.credit_day_value !== '' ? { credit_day_value: +f.credit_day_value } : {}) };
    const { error } = await sb.from('recon_settings').update(row).eq('id', 1);
    toast(error ? error.message : 'Saved');
    if (!error) onStatus({ startDate: row.start_date });
  };
}

// 9 Useful links: a list to click (term dates, WordPress and booking pages …), and ✏ Edit to change it
function linksCard({ sb }, box, editing = false) {
  const links = org.details?.links || [];
  if (!editing) {
    box.innerHTML = `<div class="card">
      ${links.length ? `<ul class="infolinks">${links.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a> <span class="muted small">↗</span></li>`).join('')}</ul>`
        : '<p class="muted small">No links yet: term dates of the schools you use, your WordPress and booking pages, and so on.</p>'}
      <div><button type="button" class="small" id="lkEdit">✏ Edit links</button></div></div>`;
    box.querySelector('#lkEdit').onclick = () => linksCard({ sb }, box, true);
    return;
  }
  box.innerHTML = `<div class="card">
    <p class="small muted">One per line: <code>Title | https://…</code></p>
    <form class="stack">
      <div><button type="button" class="small" id="lkWp">+ Add the WordPress links for my clubs</button></div>
      <textarea name="links" rows="8" placeholder="St Mary’s school: term dates | https://…">${esc(linksText(links))}</textarea>
      <div class="small muted" id="lkCount"></div>
      <div class="row"><button class="primary">Save</button><button type="button" id="lkCancel">Cancel</button></div>
    </form></div>`;
  const form = box.querySelector('form');
  const count = () => { const n = parseLinks(form.links.value).length; box.querySelector('#lkCount').textContent = n ? `${n} link${n === 1 ? '' : 's'}` : ''; };
  form.links.oninput = count; count();
  box.querySelector('#lkCancel').onclick = () => linksCard({ sb }, box, false);
  form.querySelector('#lkWp').onclick = async () => {
    const { data: clubs } = await sb.from('clubs').select('name,label,website').eq('active', true).order('sort');
    const have = new Set(parseLinks(form.links.value).map(l => l.url));
    const add = wordpressLinks(clubs || []).filter(l => !have.has(l.url));
    if (!add.length) { toast(clubs?.length ? 'They are already in the list' : 'Add your clubs first (Business and clubs)'); return; }
    form.links.value = [form.links.value.trim(), linksText(add)].filter(Boolean).join('\n'); count();
    toast(`Added ${add.length} link${add.length === 1 ? '' : 's'}: press Save to keep them`);
  };
  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!org.id) { toast('Your business isn’t loaded yet: refresh the page.'); return; }
    const list = parseLinks(form.links.value);
    const { error } = await sb.from('orgs').update({ details: { ...(org.details || {}), links: list } }).eq('id', org.id);
    toast(error ? error.message : `Saved ${list.length} link${list.length === 1 ? '' : 's'}`);
    if (!error) { await loadOrg(sb); linksCard({ sb }, box, false); }
  };
}

/** Save part of orgs.details (merged with the rest), then reload the business record. */
async function saveDetails(sb, patch) {
  if (!org.id) return { message: 'Your business isn’t loaded yet: refresh the page.' };
  const { error } = await sb.from('orgs').update({ details: { ...(org.details || {}), ...patch } }).eq('id', org.id);
  if (!error) await loadOrg(sb);
  return error;
}

function recruitmentCard({ sb }, box, onSaved) {
  const R = recText();
  box.innerHTML = `<div class="card">
    <p class="small muted">The job application form applicants fill in, and the references you collect. Empty boxes use the standard Fun Fest wording.</p>
    <form class="stack">
      <div class="row"><label>References needed<input name="refsNeeded" type="number" min="1" max="5" value="${R.refsNeeded}"></label>
        <label>Check references for staff who started from<input name="refsFrom" type="date" value="${esc(R.refsFrom)}"></label></div>
      <label>Safeguarding phone number (your local council)<input name="safeguardingPhone" value="${esc(R.safeguardingPhone)}" placeholder="e.g. the council’s children’s services line"></label>
      <label>Safeguarding statement<textarea name="safeguarding" rows="4">${esc(R.safeguarding)}</textarea></label>
      <label>Rehabilitation of Offenders statement<textarea name="rehab" rows="4">${esc(R.rehab)}</textarea></label>
      <label>Data protection statements the applicant ticks (one per line)<textarea name="consents" rows="4">${esc(R.consents.join('\n'))}</textarea></label>
      <label>Declaration<textarea name="declaration" rows="4">${esc(R.declaration)}</textarea></label>
      <div class="row"><button class="primary">Save</button><button type="button" id="recReset">Use the standard wording</button></div>
    </form></div><div id="recAuto"></div>`;
  import('./recruitinbox.js').then(m => m.recruitAutoCard(box.querySelector('#recAuto'))).catch(() => {});
  const form = box.querySelector('form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const same = (v, d) => String(v || '').trim() === String(d).trim();
    const consents = String(f.consents || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const recruitment = {
      ...(+f.refsNeeded && +f.refsNeeded !== REFERENCES_NEEDED ? { refsNeeded: Math.min(5, Math.max(1, Math.round(+f.refsNeeded))) } : {}),
      ...(f.safeguardingPhone.trim() ? { safeguardingPhone: f.safeguardingPhone.trim() } : {}),
      ...(f.refsFrom && f.refsFrom !== REFS_FROM ? { refsFrom: f.refsFrom } : {}),
      ...(!same(f.safeguarding, SAFEGUARDING) && f.safeguarding.trim() ? { safeguarding: f.safeguarding.trim() } : {}),
      ...(!same(f.rehab, REHAB) && f.rehab.trim() ? { rehab: f.rehab.trim() } : {}),
      ...(consents.length && consents.join('\n') !== CONSENTS.join('\n') ? { consents } : {}),
      ...(!same(f.declaration, DECLARATION) && f.declaration.trim() ? { declaration: f.declaration.trim() } : {}),
    };
    const error = await saveDetails(sb, { recruitment });
    toast(error ? error.message : 'Saved'); if (!error) { onSaved(); recruitmentCard({ sb }, box, onSaved); }
  };
  box.querySelector('#recReset').onclick = async () => {
    const keep = org.details?.recruitment?.safeguardingPhone ? { safeguardingPhone: org.details.recruitment.safeguardingPhone } : {};
    const error = await saveDetails(sb, { recruitment: keep });
    toast(error ? error.message : 'Standard wording restored (your safeguarding phone is kept)'); if (!error) { onSaved(); recruitmentCard({ sb }, box, onSaved); }
  };
}

function templatesCard({ sb }, box) {
  box.innerHTML = `<div class="card">
    <p class="small muted">The wording of the emails the app writes. Words in {curly brackets} are filled in for each email; you can still change each email before it is sent where the app shows it first. Every email ends with the signature below, then your logo (Setup › Logo). The signature fills in from each club’s details on Setup › Clubs (Signed by, phone, website).</p>
    ${Object.entries(TEMPLATES).map(([k, t]) => { const cur = templateText(k); return `<details class="tpl" data-k="${k}">
      <summary><b>${esc(t.title)}</b> <span class="small muted">${esc(t.when)}</span>${cur.custom ? ' <span class="pill info">your wording</span>' : ''}</summary>
      <div class="stack" style="margin-top:.6rem">
        ${k === 'signature' ? '<input type="hidden" name="subject" value="">' : `<label>Subject<input name="subject" value="${esc(cur.subject)}"></label>`}
        <label>${k === 'signature' ? 'Signature' : 'Message'}<textarea name="body" rows="${k === 'signature' ? 7 : 12}" style="font-family:inherit">${esc(cur.body)}</textarea></label>
        <p class="small muted" style="margin:0">${Object.entries({ brand: 'your brand', ...t.vars }).map(([v, d]) => `<code>{${v}}</code> ${esc(d)}`).join(' · ')}${k === 'signature' ? '' : ' · the signature is added at the end'}</p>
        <div class="row"><button type="button" class="primary" data-save="${k}">Save</button><button type="button" data-reset="${k}">Back to the standard wording</button></div>
      </div></details>`; }).join('')}
  </div>`;
  const saveTpl = async (k, val) => {
    const all = { ...(org.details?.templates || {}) };
    if (val) all[k] = val; else delete all[k];
    const error = await saveDetails(sb, { templates: all });
    toast(error ? error.message : val ? 'Saved' : 'Standard wording restored');
    if (!error) { const open = k; templatesCard({ sb }, box); box.querySelector(`details[data-k="${open}"]`)?.setAttribute('open', ''); }
  };
  box.querySelectorAll('[data-save]').forEach(b => b.onclick = () => {
    const d = b.closest('details'), k = b.dataset.save, t = TEMPLATES[k];
    const subject = d.querySelector('[name=subject]').value, body = d.querySelector('[name=body]').value;
    const custom = subject.trim() !== t.subject.trim() || body.trim() !== t.body.trim();
    saveTpl(k, custom ? { subject, body } : null);
  });
  box.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => saveTpl(b.dataset.reset, null));
}

const STANDARD_LOGO = new URL('../shared/brand/fun-fest-children.jpg', import.meta.url).href;
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };

function logoCard({ sb }, box) {
  const own = org.details?.logoUrl || '', on = org.details?.emailLogo !== false;
  box.innerHTML = `<div class="card">
    <div style="display:flex;gap:1.2rem;align-items:center;flex-wrap:wrap">
      <img src="${esc(own || STANDARD_LOGO)}" alt="logo" style="width:150px;height:auto;border:1px solid var(--line);border-radius:10px;padding:.4rem;background:#fff">
      <div class="stack" style="flex:1;min-width:240px">
        <p class="small" style="margin:0">${own ? 'Your logo.' : 'The standard Fun Fest logo (upload your own to replace it).'}</p>
        <label class="btn" style="cursor:pointer;align-self:flex-start;width:fit-content">⬆ Upload logo<input type="file" id="lgFile" accept="image/png,image/jpeg,image/gif" hidden></label>
        <p class="small muted" style="margin:0">PNG, JPG or GIF, up to 1 MB. A square or wide logo works best; it shows about 150 pixels wide.</p>
        ${own ? '<button type="button" id="lgReset" class="small" style="align-self:flex-start;width:fit-content">Use the standard Fun Fest logo</button>' : ''}
        <label class="inline"><input type="checkbox" id="lgOn" ${on ? 'checked' : ''}> Show the logo at the top of every email the app sends</label>
      </div>
    </div></div>`;
  const again = () => logoCard({ sb }, box);
  box.querySelector('#lgFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const ext = LOGO_TYPES[f.type];
    if (!ext) { toast('Choose a PNG, JPG or GIF picture'); return; }
    if (f.size > 1048576) { toast('That picture is over 1 MB: make it smaller first'); return; }
    if (!org.id) { toast('Your business isn’t loaded yet: refresh the page.'); return; }
    const path = `${org.id}/logo-${Date.now()}.${ext}`;   // a new name each time, so emails and browsers don't show an old copy
    const { error } = await sb.storage.from('brand').upload(path, f, { contentType: f.type, cacheControl: '31536000', upsert: false });
    if (error) { toast(/bucket|not found/i.test(error.message) ? 'Logos aren’t set up in the database yet: run supabase/039_brand_logo.sql.' : error.message, 6000); return; }
    const url = sb.storage.from('brand').getPublicUrl(path).data.publicUrl;
    const old = org.details?.logoUrl;
    const err = await saveDetails(sb, { logoUrl: url });
    if (err) { toast(err.message); return; }
    const oldPath = old && old.split('/brand/')[1];
    if (oldPath) sb.storage.from('brand').remove([decodeURIComponent(oldPath)]).catch(() => {});
    toast('Logo saved'); again();
  };
  box.querySelector('#lgReset')?.addEventListener('click', async () => {
    const old = org.details?.logoUrl, oldPath = old && old.split('/brand/')[1];
    const { logoUrl, ...rest } = org.details || {};   // eslint-disable-line no-unused-vars
    const { error } = await sb.from('orgs').update({ details: rest }).eq('id', org.id);
    if (error) { toast(error.message); return; }
    await loadOrg(sb);
    if (oldPath) sb.storage.from('brand').remove([decodeURIComponent(oldPath)]).catch(() => {});
    toast('Back to the standard logo'); again();
  });
  box.querySelector('#lgOn').onchange = async e => {
    const err = await saveDetails(sb, { emailLogo: e.target.checked });
    toast(err ? err.message : e.target.checked ? 'Emails will start with the logo' : 'Emails will have no logo');
  };
}
