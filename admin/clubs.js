// Admin › Setup › Business and clubs: the franchisee's business details, its clubs (booking website, Ofsted,
// premises, invoice details, forwarded payments) and each club's clock-in venues (admin/setup.js puts the page together).
// Admin › Franchisees (platform owner only): set up a new franchisee and invite its owner.

import { forgetView } from '../shared/keep.js';
import { templateText } from '../shared/templates.js';
import { esc, toast } from '../shared/ui.js';
import { loadClubs, ordersPage } from '../shared/clubs.js';
import { setClubsFromDb } from './invoice.js';
import { loadOrg, defaultRadius, org } from '../shared/org.js';
import { FEATURES, FEATURE_KEYS, hasFeature } from '../shared/features.js';

const DETAIL_FIELDS = [
  ['phone', 'Phone (on invoices)'], ['email', 'Email (on invoices)'], ['sendFrom', 'Send invoices from (Gmail address)'],
  ['settingRef', 'Childcare setting reference'], ['company', 'Company name'], ['companyNo', 'Company number'],
  ['signName', 'Signed by'], ['signRole', 'Signer’s role'],
  ['sortCode', 'Bank sort code (for late collection fees)'], ['accountNo', 'Bank account number (for late collection fees)'],
];
// What parents are told in the "Important information" email (Setup › Email › Templates), per club
const PARENT_FIELDS = [
  ['venue', 'Venue for parents (e.g. “Kings C of E Primary School (Cumberland Road, Richmond, TW9 3HJ)”; empty = the premises)'],
  ['hoursPhone', 'Phone during club hours (empty = the invoice phone)'], ['whatsapp', 'WhatsApp channel link'],
];
// Fields every club needs for its invoices and emails (sendFrom is optional: the business's send-from Gmail is used).
const REQUIRED = [['premises', 'premises'], ['ofsted', 'Ofsted number'], ['settingRef', 'childcare setting reference'], ['phone', 'phone'],
  ['email', 'email'], ['company', 'company name'], ['companyNo', 'company number'], ['signName', 'who signs invoices']];
/** What a club still needs (labels), from the club row (pure, tested). */
export function clubMissing(c) {
  const d = c?.details || {};
  return REQUIRED.filter(([k]) => !String((k === 'premises' || k === 'ofsted' ? c?.[k] : d[k]) || '').trim()).map(([, l]) => l);
}
const slugify = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const normSite = u => { let s = String(u || '').trim(); if (s && !/^https?:\/\//i.test(s)) s = 'https://' + s; return s.replace(/\/wp-admin.*$/i, '').replace(/\/+$/, ''); };

/** ctx: { sb, view, dlg, state, loadRef, editSite } */
export async function tabClubs(ctx) {
  const { sb, view } = ctx;
  await ctx.loadRef();
  const [{ data: clubs, error }, { data: org }, { data: wpSaved }, { data: deletions }] = await Promise.all([
    sb.from('clubs').select('*').order('sort').order('name'),
    sb.rpc('current_org_id').then(({ data: id }) => sb.from('orgs').select('*').eq('id', id).maybeSingle()),
    sb.rpc('recon_wp_login_saved'),
    sb.from('data_deletions').select('*').eq('kind', 'club').order('at', { ascending: false }),
  ]);
  if (error) { view.innerHTML = `<div class="card msg bad">${esc(error.message)}</div>`; return; }
  const sites = ctx.state.sites;
  const staff = ctx.state.staff;
  ctx.onStatus?.({ org, clubs, wpSaved: !!wpSaved, venues: sites.some(s => s.club_slug), staff: staff.length });
  const od = org?.details || {};
  const missing = [!od.companyNo && 'company number', !od.phone && 'phone', !od.address && 'registered address', !od.sendFrom && 'send-from Gmail'].filter(Boolean);
  const defClub = clubs.find(c => c.active !== false) || clubs[0];   // the club the header picker starts on
  view.innerHTML = `
    <div class="card biz-card">
      <div class="section-kicker">🏢 Business</div>
      <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${esc(org?.name || 'Your business')}</h2><button id="orgEdit">Edit</button></div>
      <p class="small">${esc(org?.brand || 'Fun Fest')}${od.companyNo ? ` · Company no. ${esc(od.companyNo)}` : ''}${od.phone ? ` · ${esc(od.phone)}` : ''}${od.address ? `<br>${esc(od.address)}` : ''}
        ${od.sendFrom ? `<br>Emails sent from ${esc(od.sendFrom)}` : ''}${defClub && clubs.length > 1 ? `<br>Admin pages open on <b>${esc(defClub.label || defClub.name)}</b> (the first club below); switch club at the top of the page` : ''}</p>
      ${missing.length ? `<div class="msg warn small">Still to fill in: ${esc(missing.join(', '))}.</div>` : ''}
    </div>

    <div class="clubs-head">
      <h2 style="margin:0">🏫 Clubs <span class="muted small">(${clubs.length})</span></h2>
      <button class="primary" id="addClub">+ Add club</button>
    </div>
    ${clubs.length ? '' : '<p class="muted">No clubs yet: “+ Add club” with the club’s booking website.</p>'}

    ${clubs.map(c => {
      const vs = sites.filter(s => s.club_slug === c.slug);
      return `<div class="card club-card">
        <div class="section-kicker">Club</div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
          <h2 style="margin:0">${esc(c.name)} ${c.active ? '' : '<span class="pill bad">Inactive</span>'}</h2>
          <div class="actions"><button data-test="${esc(c.slug)}">🔌 Test connection</button><button data-edit="${esc(c.slug)}">Edit</button><button class="danger" data-delclub="${esc(c.slug)}">🗑 Delete club data</button></div>
        </div>
        <div class="small" style="margin:.4rem 0">
          Website: <a href="${esc(c.website)}" target="_blank" rel="noopener">${esc(c.website)}</a> ·
          <a href="${esc(ordersPage(c.website))}" target="_blank" rel="noopener">Orders page ↗</a>
          ${c.ofsted ? ` · Ofsted ${esc(c.ofsted)}` : ''}${c.premises ? `<br>${esc(c.premises)}` : ''}
          ${c.details?.signName ? `<br>Invoices signed by ${esc(c.details.signName)}${c.details.signRole ? `, ${esc(c.details.signRole)}` : ''}` : ''}
        </div>
        ${clubMissing(c).length ? `<div class="msg warn small">Still to fill in (Edit): ${esc(clubMissing(c).join(', '))}.</div>` : ''}
        <div id="test-${esc(c.slug)}" class="small"></div>
        <h3>Clock-in venues</h3>
        <div class="table-wrap"><table>
          <tr><th>Name</th><th>Address</th><th>Location</th><th class="num">Radius</th><th class="num" title="Per classroom per day (P&amp;L)">Rent</th><th>Status</th><th></th></tr>
          ${vs.map(s => venueRow(s)).join('') || '<tr><td colspan="7" class="muted">No venue yet: staff can’t clock in for this club.</td></tr>'}
        </table></div>
        ${vs.length ? '' : `<p><button data-addv="${esc(c.slug)}">Set up the venue</button></p>`}
      </div>`;
    }).join('')}

    ${sites.some(s => !s.club_slug || !clubs.some(c => c.slug === s.club_slug)) ? `<div class="card">
      <h3>Venues not linked to a club</h3>
      <div class="table-wrap"><table>${sites.filter(s => !s.club_slug || !clubs.some(c => c.slug === s.club_slug)).map(s => venueRow(s)).join('')}</table></div>
    </div>` : ''}

    ${deletions?.length ? `<div class="card"><h3>Deleted clubs</h3>
      <p class="small muted">A permanent record of club data deleted here: it can’t be changed or removed.</p>
      <div class="table-wrap"><table><tr><th>When</th><th>Club</th><th>Deleted by</th><th>What was deleted</th></tr>
      ${deletions.map(x => `<tr><td class="small" style="white-space:nowrap">${esc(new Date(x.at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' }))}</td>
        <td>${esc(x.target_name || x.target)}</td><td class="small">${esc(x.by_name || '')}${x.by_email ? `<br>${esc(x.by_email)}` : ''}</td>
        <td class="small">${esc(countsText(x.counts) || 'nothing else')}</td></tr>`).join('')}
      </table></div></div>` : ''}
    <p class="muted small">Staff can only start a shift within a venue’s radius. ${defaultRadius()} m suits most schools and halls; increase it for large sites or poor GPS.</p>`;

  const reload = async () => { setClubsFromDb(await loadClubs(sb)); tabClubs(ctx); };
  view.querySelector('#orgEdit').onclick = () => editOrg(ctx, org, clubs, () => tabClubs(ctx));
  view.querySelector('#addClub').onclick = () => editClub(ctx, null, clubs, reload);
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editClub(ctx, clubs.find(c => c.slug === b.dataset.edit), clubs, reload));
  view.querySelectorAll('[data-addv]').forEach(b => b.onclick = () => { const c = clubs.find(x => x.slug === b.dataset.addv) || {};
    ctx.editSite(newVenue(c), () => tabClubs(ctx)); });
  view.querySelectorAll('[data-delv]').forEach(b => b.onclick = () => deleteVenue(ctx, sites.find(s => s.id === b.dataset.delv), () => tabClubs(ctx)));
  view.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => ctx.editSite(sites.find(s => s.id === b.dataset.ed), () => tabClubs(ctx)));
  view.querySelectorAll('[data-delclub]').forEach(b => b.onclick = () => deleteClub(ctx, clubs.find(c => c.slug === b.dataset.delclub)));
  view.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    const out = view.querySelector(`#test-${CSS.escape(b.dataset.test)}`);
    out.innerHTML = '<span class="muted">Testing…</span>'; b.disabled = true;
    const { data, error } = await sb.rpc('club_test_connection', { p_slug: b.dataset.test });
    b.disabled = false;
    out.innerHTML = error ? `<span class="msg bad">${esc(error.message)}</span>`
      : `<span class="pill ${data.ok ? 'ok' : 'bad'}">${data.ok ? '✓' : '✗'}</span> ${esc(data.message)}`;
  });
}

/** "2 venues, 120 website orders, …" from the counts the database returns (pure, tested). */
export function countsText(counts) {
  return Object.entries(counts || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${k}`).join(', ');
}

/** Delete all of one club's data, after the admin types the 6-digit code the database made for them. */
async function deleteClub(ctx, c) {
  const { dlg, sb } = ctx;
  const { data: p, error } = await sb.rpc('admin_club_delete_preview', { p_slug: c.slug });
  if (error) return toast(/function|schema cache/i.test(error.message) ? 'Run supabase/043_delete_club_data.sql in Supabase first' : error.message);
  const what = countsText(p.counts);
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>Delete all data for ${esc(c.name)}?</h2>
    <div class="msg bad">This permanently deletes the club and everything that belongs to it. It can’t be undone.</div>
    <p class="small"><b>Will be deleted:</b> the club, ${esc(what || 'no other data')}.</p>
    <p class="small muted">Kept: staff records and their files, External School Emails, useful links, bank statement lines and the other clubs. Staff linked to this club’s venues lose that link. A record of this deletion, with your name and the time, is kept permanently.</p>
    <p>To confirm, type this code: <b style="font-size:1.6rem;letter-spacing:.3rem;font-family:monospace">${esc(p.code)}</b></p>
    <label>Code<input name="code" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" required></label>
    <p class="small muted">The code works for 10 minutes.</p>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="danger" value="ok" id="delGo" disabled>Delete ${esc(c.label || c.name)} permanently</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form'), go = dlg.querySelector('#delGo'), inp = form.elements.code;
  inp.oninput = () => { go.disabled = inp.value.trim() !== p.code; };
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    ev.preventDefault(); go.disabled = true; go.textContent = 'Deleting…';
    const { error: e } = await sb.rpc('admin_delete_club', { p_slug: c.slug, p_code: inp.value.trim() });
    if (e) { go.textContent = `Delete ${c.label || c.name} permanently`; go.disabled = false; return toast(e.message); }
    dlg.close();
    try { if (sessionStorage.getItem('ff-club') === c.slug) sessionStorage.removeItem('ff-club'); } catch { /* no storage */ }
    toast(`${c.name} and its data deleted`);
    setTimeout(() => { forgetView(); location.reload(); }, 800);
  };
}

/** Why a venue can't be deleted, from how much uses it (pure, tested). '' when nothing does. */
export function venueInUse(n) {
  const parts = [n.entries && `${n.entries} timesheet entr${n.entries === 1 ? 'y' : 'ies'}`, n.shifts && `${n.shifts} rota shift${n.shifts === 1 ? '' : 's'}`,
    n.staff && `${n.staff} staff member${n.staff === 1 ? '' : 's'}`, n.accidents && `${n.accidents} accident form${n.accidents === 1 ? '' : 's'}`].filter(Boolean);
  return parts.length ? `It’s still used by ${parts.join(', ')}.` : '';
}

/** Delete a venue that nothing uses; otherwise say what uses it and suggest making it inactive. */
async function deleteVenue(ctx, v, after) {
  const { sb, dlg } = ctx;
  const count = q => q.then(r => r.count || 0);
  const [entries, shifts, staff, accidents] = await Promise.all([
    count(sb.from('time_entries').select('id', { count: 'exact', head: true }).eq('site_id', v.id)),
    count(sb.from('planned_shifts').select('id', { count: 'exact', head: true }).eq('site_id', v.id)),
    count(sb.from('staff').select('id', { count: 'exact', head: true }).or(`default_site_id.eq.${v.id},site_ids.cs.{${v.id}}`)),
    count(sb.from('accident_reports').select('id', { count: 'exact', head: true }).eq('site_id', v.id)),
  ]);
  const used = venueInUse({ entries, shifts, staff, accidents });
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>Delete ${esc(v.name)}?</h2>
    ${used ? `<div class="msg warn">${esc(used)} It can’t be deleted, so its history stays correct.
      ${v.active ? 'Make it <b>inactive</b> instead (Edit › Active): staff then can’t clock in there.' : 'It’s already inactive, so staff can’t clock in there.'}</div>`
      : `<p>Nothing uses this venue. It will be removed from the list permanently.</p>`}
    <div class="row"><button value="cancel" formnovalidate>${used ? 'Close' : 'Cancel'}</button>${used ? '' : '<button class="danger" value="ok">Delete venue</button>'}</div>
  </form>`;
  dlg.showModal();
  dlg.querySelector('form').onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    const { data, error } = await sb.from('sites').delete().eq('id', v.id).select('id');
    toast(error ? error.message : data?.length ? `${v.name} deleted` : 'Couldn’t delete the venue');
    after();
  };
}

function venueRow(s) {
  return `<tr><td>${esc(s.name)}</td><td class="small">${esc(s.address || '')}</td>
    <td class="small"><a href="https://www.google.com/maps?q=${s.lat},${s.lng}" target="_blank" rel="noopener">${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}</a></td>
    <td class="num">${s.geofence_radius_m} m</td><td class="num">${s.rent_per_day != null ? '£' + Number(s.rent_per_day).toFixed(2) : ''}</td><td>${s.active ? '<span class="pill ok">Active</span>' : '<span class="pill bad">Inactive</span>'}</td>
    <td class="actions"><button data-ed="${s.id}">Edit</button><button class="danger" data-delv="${s.id}" title="Delete this venue">🗑</button></td></tr>`;
}

function editOrg(ctx, org, clubs, after) {
  const { dlg, sb } = ctx;
  const d = org?.details || {};
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>Business details</h2>
    <label>Business name<input name="name" value="${esc(org?.name || '')}" required></label>
    <label>Brand (used in emails and invites)<input name="brand" value="${esc(org?.brand || 'Fun Fest')}"></label>
    <div class="row"><label>Company number<input name="companyNo" value="${esc(d.companyNo || '')}"></label>
      <label>Phone<input name="phone" value="${esc(d.phone || '')}"></label></div>
    <label>Registered address<input name="address" value="${esc(d.address || '')}"></label>
    <label>Send emails from (Gmail address)<input name="sendFrom" type="email" value="${esc(d.sendFrom || '')}" placeholder="the Google account you send invites and reminders from"></label>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    const f = Object.fromEntries(new FormData(form));
    const { error } = await sb.from('orgs').update({ name: f.name.trim(), brand: f.brand.trim() || 'Fun Fest',
      details: { ...d, companyNo: f.companyNo.trim(), phone: f.phone.trim(), address: f.address.trim(), sendFrom: f.sendFrom.trim() } }).eq('id', org.id);
    toast(error ? error.message : 'Business details saved');
    if (!error) await loadOrg(sb);
    after();
  };
}

/**
 * A new club's invoice details, from the franchisee's Business details: phone, email and send-from (the business's
 * send-from Gmail), company name (the business name) and company number; the childcare setting reference from the
 * franchisee's first club that has one. Empty values are left out. Pure, tested.
 */
export function newClubDetails(o, clubs = []) {
  const d = o?.details || {};
  const ref = (clubs.find(c => c.details?.settingRef) || {}).details?.settingRef;
  const out = { phone: d.phone, email: d.sendFrom, sendFrom: d.sendFrom, company: o?.name, companyNo: d.companyNo, settingRef: ref };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => String(v || '').trim()).map(([k, v]) => [k, String(v).trim()]));
}

/** A club's clock-in venue, made with the club: its short name and premises address (the location is found from the postcode). */
const newVenue = c => ({ name: c.label || c.name || '', address: c.premises || '', club_slug: c.slug, geofence_radius_m: defaultRadius(), active: true });

function editClub(ctx, c, clubs, after) {
  const { dlg, sb } = ctx;
  const isNew = !c;
  c = c || { active: true, details: newClubDetails(org, clubs), sort: (clubs.at(-1)?.sort || 0) + 1 };
  const d = c.details || {};
  const needed = new Set(REQUIRED.map(([k]) => k));
  // empty required fields are outlined until filled in
  const miss = k => (needed.has(k) && !isNew && !String((k === 'premises' || k === 'ofsted' ? c[k] : d[k]) || '').trim()
    ? ' class="missing" placeholder="still to fill in"' : '');
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>${isNew ? 'Add club' : `Edit ${esc(c.label)}`}</h2>
    <div class="row"><label>Short name<input name="label" value="${esc(c.label || '')}" required placeholder="e.g. Kingston"></label>
      <label>Full name<input name="name" value="${esc(c.name || '')}" required placeholder="e.g. Fun Fest Kingston"></label></div>
    <label>Booking website<input name="website" value="${esc(c.website || '')}" required placeholder="https://fun-fest.co.uk/kingston">
      <span class="small muted">The club’s WordPress site. Pasting the orders page link (…/wp-admin/admin.php?page=wc-orders) is fine too.</span></label>
    ${isNew ? `<label>Club code<input name="slug" value="" pattern="[a-z0-9-]+" placeholder="filled in from the short name"><span class="small muted">Lower-case letters and numbers; can’t be changed later.</span></label>` : ''}
    <label>Premises (address on invoices)<input name="premises" value="${esc(c.premises || '')}"${miss('premises')}></label>
    <div class="row"><label>Ofsted number<input name="ofsted" value="${esc(c.ofsted || '')}"${miss('ofsted')}></label>
      <label>Status<select name="active"><option value="true" ${c.active ? 'selected' : ''}>Active</option><option value="false" ${!c.active ? 'selected' : ''}>Inactive</option></select></label></div>
    <label>Run by your business since<input type="date" name="d_since" value="${esc(d.since || '')}"><span class="small muted">Only for a club you took over: the P&amp;L leaves out everything before this date. Empty = always yours.</span></label>
    <details open><summary>Invoice details</summary>
      ${isNew ? '<p class="small muted">Filled in from the Business details (and the childcare setting reference from your other club): change anything that differs for this club.</p>' : ''}
      <div class="stack">${DETAIL_FIELDS.map(([k, l]) => `<label>${esc(l)}<input name="d_${k}" value="${esc(d[k] || '')}"${miss(k)}></label>`).join('')}</div>
    </details>
    <details ${PARENT_FIELDS.some(([k]) => d[k]) ? 'open' : ''}><summary>Parent information</summary>
      <div class="stack">${PARENT_FIELDS.map(([k, l]) => `<label>${esc(l)}<input name="d_${k}" value="${esc(d[k] || '')}"></label>`).join('')}
        <label>Welcome email subject for this club<input name="d_welcomeSubject" value="${esc(d.welcomeSubject || '')}" placeholder="empty = the standard subject (Setup › Email › Templates)"></label>
        <label>Welcome email wording for this club<textarea name="welcomeBody" rows="8" placeholder="empty = the standard wording (Setup › Email › Templates › Important information for parents)">${esc(d.welcomeBody || '')}</textarea>
          <span class="small muted">Used for this club’s Important information / welcome email. Keep <code>{qr_code}</code> where the family’s QR code goes; <code>{club}</code>, <code>{venue}</code>, <code>{hours_phone}</code>, <code>{club_email}</code>, <code>{club_website}</code>, <code>{whatsapp}</code> are filled in. The signature and logo are added at the end.</span></label>
        <div><button type="button" class="small" id="wbStd">Start from the standard wording</button></div></div>
    </details>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  if (isNew) form.label.oninput = () => { form.slug.placeholder = slugify(form.label.value) || 'filled in from the short name'; };
  form.website.onchange = () => { form.website.value = normSite(form.website.value); };
  form.querySelector('#wbStd').onclick = () => {
    if (form.welcomeBody.value.trim() && !window.confirm('Replace this club’s wording with the standard wording?')) return; // eslint-disable-line no-alert
    form.welcomeBody.value = templateText('parent_info').body;
  };
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    const f = Object.fromEntries(new FormData(form));
    const details = { ...d };
    if (String(f.welcomeBody || '').trim()) details.welcomeBody = f.welcomeBody.replace(/\s+$/, ''); else delete details.welcomeBody;
    for (const [k] of [...DETAIL_FIELDS, ...PARENT_FIELDS, ['welcomeSubject'], ['since']]) {   // details.forwarder (bulk-forwarded TFC/vouchers) is kept as it is: no longer edited here
      const v = (f['d_' + k] || '').trim(); if (v) details[k] = v; else delete details[k]; }
    const row = { label: f.label.trim(), name: f.name.trim(), website: normSite(f.website), premises: f.premises.trim() || null,
      ofsted: f.ofsted.trim() || null, active: f.active === 'true', details };
    if (!/^https:\/\/[^/]+\.[^/]+/.test(row.website)) return toast('Enter the club’s website, e.g. https://fun-fest.co.uk/kingston');
    let error;
    if (isNew) {
      const slug = slugify(f.slug || f.label);
      if (!slug) return toast('Give the club a short name');
      ({ error } = await sb.from('clubs').insert({ ...row, slug, sort: c.sort, file_tag: row.label.replace(/[^A-Za-z0-9]/g, '') }));
      if (error && /duplicate|unique/i.test(error.message)) error = { message: `The club code “${slug}” is taken: choose another` };
    } else {
      ({ error } = await sb.from('clubs').update(row).eq('slug', c.slug));
    }
    toast(error ? error.message : 'Club saved');
    if (error) return;
    if (isNew) {   // every club gets its clock-in venue straight away (the venue pop-up, filled in from the club)
      await after();
      ctx.editSite(newVenue({ ...row, slug: slugify(f.slug || f.label) }), after);
    } else after();
  };
}

// ── Franchisees (platform owner) ───────────────────────────────

/** What a franchisee still has to do, from platform_onboarding_report() (pure, tested).
 *  [{ label, ok, how, optional }] — optional items don't count towards "ready". */
export function onboardingItems(r) {
  const k = r.checks || {}, list = a => (a || []).join(', ');
  const biz = [!k.companyNo && 'company number', !k.phone && 'phone', !k.address && 'registered address', !k.sendFrom && 'send-from Gmail'].filter(Boolean);
  const fetched = k.ordersFetched ? new Date(k.ordersFetched).toLocaleDateString('en-GB') : '';
  return [
    { label: 'Owner has signed in', ok: !!r.owner_signed_in, how: `${r.owner_email || 'The owner'} hasn’t signed in yet: resend the invitation.` },
    { label: 'Business details', ok: !biz.length, how: `Setup › Business and clubs › Edit: ${biz.join(', ')}.` },
    { label: 'Clubs added', ok: k.clubs > 0, how: 'Setup › Business and clubs › “+ Add club” with the booking website.' },
    { label: 'Invoice details for each club', ok: k.clubs > 0 && !(k.clubsNoInvoice || []).length, how: `Edit ${list(k.clubsNoInvoice) || 'each club'}: premises, Ofsted number and who signs invoices.` },
    { label: 'Clock-in venues', ok: k.clubs > 0 && !(k.clubsNoVenue || []).length, how: `“Set up the venue” under ${list(k.clubsNoVenue) || 'each club'} (made when a club is added).` },
    { label: 'WordPress login saved', ok: !!k.wpLogin, how: 'Setup › Connections: save the WordPress login, then “🔌 Test connection” on each club.' },
    { label: 'Website orders fetched', ok: k.orders > 0 && !k.fetchError,
      how: k.fetchError ? `The last order fetch failed: ${k.fetchError}` : k.wpLogin ? 'No orders yet: “🔌 Test connection”, or wait for the 5am fetch.' : 'Needs the WordPress login first.',
      note: fetched && `${k.orders} orders, last fetched ${fetched}` },
    { label: 'Safeguarding phone number', ok: !!k.safeguardingPhone, how: 'Setup › Recruitment: the local council’s safeguarding number.' },
    { label: 'Staff invited', ok: k.staff > 0, how: 'Staff tab › “➕ Add Employee”.', note: k.staff > 0 && `${k.staff} staff, ${k.staffSignedIn} signed in` },
    { label: 'PonchoPay key', ok: !!k.ppKey, optional: true, how: 'If they take card payments through PonchoPay: Setup › Connections, then paste the webhook addresses into PonchoPay.' },
    { label: 'Own logo', ok: !!k.logo, optional: true, how: 'Setup › Logo (otherwise the standard Fun Fest logo is used).' },
    { label: 'Rota started', ok: k.rota > 0, optional: true, how: 'Dashboard › Rota: add shifts for the first booking week.' },
  ];
}

/** The report as plain text, to copy or email to the owner. */
export function onboardingText(r) {
  const todo = onboardingItems(r).filter(i => !i.ok);
  return todo.length ? `Still to do for ${r.name}:\n` + todo.map(i => `• ${i.label}${i.optional ? ' (optional)' : ''}: ${i.how}`).join('\n')
    : `${r.name} is fully set up.`;
}

async function onboardingCard(ctx, box) {
  const { sb } = ctx;
  const { data, error } = await sb.rpc('platform_onboarding_report');
  if (error) {
    box.innerHTML = `<div class="msg ${/function|schema cache/i.test(error.message) ? 'warn">Run <code>supabase/044_onboarding_report.sql</code> in Supabase to see the onboarding report.' : `bad">${esc(error.message)}`}</div>`;
    return;
  }
  box.innerHTML = `<h2>Onboarding report</h2>
    <p class="small muted">What each franchisee still has to set up. Only yes/no answers and counts: none of their staff, parent or child details.</p>
    ${data.map((r, i) => {
      const items = onboardingItems(r), need = items.filter(x => !x.optional), done = need.filter(x => x.ok).length;
      return `<details class="setup-section card" id="ob-${i}">
        <summary><b>${esc(r.name)}</b> <span class="pill ${done === need.length ? 'ok' : 'warn'}">${done} of ${need.length} done</span>
          <span class="small muted">· set up ${new Date(r.created_at).toLocaleDateString('en-GB')}</span></summary>
        <div class="table-wrap"><table>
          ${items.map(x => `<tr><td>${x.ok ? '✅' : x.optional ? '◻️' : '❌'}</td><td><b>${esc(x.label)}</b>${x.optional ? ' <span class="small muted">(optional)</span>' : ''}</td>
            <td class="small">${x.ok ? esc(x.note || '') : esc(x.how)}</td></tr>`).join('')}
        </table></div>
        <p class="actions"><button data-copy="${i}">Copy what’s missing</button>
          ${r.owner_email ? `<a class="btn" href="mailto:${encodeURIComponent(r.owner_email)}?subject=${encodeURIComponent(`Setting up ${r.brand || 'Fun Fest'} Hub`)}&body=${encodeURIComponent(`Hi,\n\n${onboardingText(r)}\n\nAny questions, just reply to this email.`)}">✉️ Email the owner</a>` : ''}</p>
      </details>`;
    }).join('')}`;
  box.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(onboardingText(data[+b.dataset.copy])).then(() => toast('Copied')));
}

// Features per club (super user only; migration 083, shared/features.js): a tick per feature group for every club
// of every franchisee. Unticked groups are hidden in that club's admin pages and staff app.
async function featuresCard(ctx, box) {
  const { sb } = ctx;
  const { data, error } = await sb.rpc('super_all_clubs');
  if (error) { box.innerHTML = `<div class="msg warn">${esc(/super_all_clubs|features/.test(error.message) ? 'Run supabase/083_club_features.sql in Supabase first.' : error.message)}</div>`; return; }
  const clubs = (data || []).filter(r => r.slug);
  const orgs = [...new Set((data || []).map(r => r.org_name))];
  box.innerHTML = `<h2 style="margin-top:0">Features per club</h2>
    <p class="small muted">Untick a feature to hide it in that club’s admin pages and staff app (nothing is deleted). <b>Staff onboarding</b> and <b>Payroll</b> are for the whole business: they show if any of its clubs has them.
      New franchisees’ first club starts with the ✳ features; a franchisee’s next club copies its other club.</p>
    <div class="table-wrap"><table>
      <tr><th>Club</th>${FEATURES.map(([k, l, what, scope, def]) => `<th class="center small" title="${esc(what)}">${esc(l)}${def ? ' ✳' : ''}${scope === 'business' ? '<br><span class="muted">(business)</span>' : ''}</th>`).join('')}<th></th></tr>
      ${orgs.map(o => `<tr><th colspan="${FEATURES.length + 2}" style="text-align:left">🛡 ${esc(o)}</th></tr>${clubs.filter(c => c.org_name === o).map(c => `
        <tr data-fslug="${esc(c.slug)}"><td>${esc(c.label)}${c.active ? '' : ' <span class="pill">inactive</span>'}</td>
          ${FEATURE_KEYS.map(k => `<td class="center"><input type="checkbox" data-fk="${k}" style="width:auto" ${hasFeature(c, k) ? 'checked' : ''}></td>`).join('')}
          <td><button class="small primary" data-fsave="${esc(c.slug)}">Save</button></td></tr>`).join('') || `<tr><td colspan="${FEATURES.length + 2}" class="small muted">No clubs yet.</td></tr>`}`).join('')}
    </table></div>`;
  box.querySelectorAll('[data-fsave]').forEach(b => b.onclick = async () => {
    const row = box.querySelector(`[data-fslug="${CSS.escape(b.dataset.fsave)}"]`);
    const features = [...row.querySelectorAll('[data-fk]')].filter(x => x.checked).map(x => x.dataset.fk);
    b.disabled = true;
    const { error: e } = await sb.rpc('super_set_club_features', { p_slug: b.dataset.fsave, p_features: features });
    b.disabled = false;
    toast(e ? e.message : 'Features saved: the club sees the change when its pages are refreshed');
  });
}

export async function tabFranchisees(ctx) {
  const { sb, view } = ctx;
  const { data, error } = await sb.rpc('platform_orgs');
  if (error) { view.innerHTML = `<div class="card msg bad">${esc(error.message)}</div>`; return; }
  const adminUrl = `${location.origin}${location.pathname}`;
  view.innerHTML = `
    <div class="card">
      <h2>Franchisees</h2>
      <p class="small muted">Each franchisee has its own clubs, staff and payments; they can’t see each other’s data, and you only see this summary.</p>
      <div class="table-wrap"><table>
        <tr><th>Business</th><th>Brand</th><th class="num">Clubs</th><th class="num">Staff</th><th>Admins</th><th>Last sign-in</th><th>Set up</th></tr>
        ${data.map(o => `<tr><td><b>${esc(o.name)}</b></td><td>${esc(o.brand)}</td><td class="num">${o.clubs}</td><td class="num">${o.staff}</td>
          <td class="small">${esc(o.admins || '')}</td><td class="small">${o.last_sign_in ? new Date(o.last_sign_in).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
          <td class="small">${new Date(o.created_at).toLocaleDateString('en-GB')}</td></tr>`).join('')}
      </table></div>
    </div>
    <div class="card" id="featCard"><p class="muted">Loading features per club…</p></div>
    <div class="card" id="onbReport"><p class="muted">Loading the onboarding report…</p></div>
    <div class="card">
      <h2>Set up a new franchisee</h2>
      <form id="nf" class="stack" style="max-width:520px">
        <label>Business name<input name="name" required placeholder="e.g. Kingston Fun Fest Ltd"></label>
        <label>Brand<input name="brand" value="Fun Fest"></label>
        <div class="row"><label>Owner’s name<input name="owner" required></label>
          <label>Owner’s email<input name="email" type="email" required placeholder="the Google account they’ll sign in with"></label></div>
        <p class="small muted" style="margin:0">They start with your <b>Setup › Roles and permissions</b> ticks; they can change theirs afterwards.</p>
        <button class="primary">Create franchisee</button>
      </form>
      <div id="nfDone"></div>
    </div>`;
  featuresCard(ctx, view.querySelector('#featCard'));
  onboardingCard(ctx, view.querySelector('#onbReport'));
  const form = view.querySelector('#nf');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const { error } = await sb.rpc('platform_create_org', { p_name: f.name, p_brand: f.brand, p_owner_name: f.owner, p_owner_email: f.email });
    if (error) return toast(error.message, 6000);
    const subject = `Your ${f.brand || 'Fun Fest'} club admin`;
    const body = `Hi ${f.owner.split(' ')[0]},

You've been set up as the admin for ${f.name} on the club admin app (staff timesheets, children's register, invoices and payments).

1. Open ${adminUrl}
2. Sign in with Google using ${f.email}
3. Go to the Setup tab and work down the list: your business details, your clubs, the website connection, venues, payments and staff rules.

Any questions, just reply to this email.`;
    view.querySelector('#nfDone').innerHTML = `<div class="msg ok">Created <b>${esc(f.name)}</b>. Send ${esc(f.owner)} this invitation:</div>
      <pre class="small" style="white-space:pre-wrap">${esc(body)}</pre>
      <p><a class="btn primary" href="mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}">✉️ Open in email</a>
      <button id="nfCopy">Copy text</button></p>`;
    view.querySelector('#nfCopy').onclick = () => navigator.clipboard.writeText(body).then(() => toast('Copied'));
    form.reset();
    const { data: again } = await sb.rpc('platform_orgs');
    if (again) tabFranchisees(ctx).then(() => { view.querySelector('#nfDone').innerHTML = `<div class="msg ok">Created <b>${esc(f.name)}</b>. Invitation:</div><pre class="small" style="white-space:pre-wrap">${esc(body)}</pre><p><a class="btn primary" href="mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}">✉️ Open in email</a></p>`; });
  };
}
