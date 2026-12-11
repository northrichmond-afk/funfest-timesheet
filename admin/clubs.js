// Admin › Setup › Business and clubs: the franchisee's business details, its clubs (booking website, Ofsted,
// premises, invoice details, forwarded payments) and each club's clock-in venues (admin/setup.js puts the page together).
// Admin › Franchisees (platform owner only): set up a new franchisee and invite its owner.

import { esc, toast } from '../shared/ui.js';
import { loadClubs, ordersPage } from '../shared/clubs.js';
import { setClubsFromDb } from './invoice.js';
import { loadOrg, defaultRadius } from '../shared/org.js';

const DETAIL_FIELDS = [
  ['phone', 'Phone (on invoices)'], ['email', 'Email (on invoices)'], ['sendFrom', 'Send invoices from (Gmail address)'],
  ['settingRef', 'Childcare setting reference'], ['company', 'Company name'], ['companyNo', 'Company number'],
  ['signName', 'Signed by'], ['signRole', 'Signer’s role'],
];
// Payments for this club that someone else receives and passes on in bulk (e.g. a previous owner): the text in
// their bank line. Used by the payment checks (shared/recon.js FORWARDERS).
const FORWARDER_LABEL = 'Forwarded payments from (text in the bank line, e.g. “MRYJ”)';
const slugify = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').slice(0, 40);
const normSite = u => { let s = String(u || '').trim(); if (s && !/^https?:\/\//i.test(s)) s = 'https://' + s; return s.replace(/\/wp-admin.*$/i, '').replace(/\/+$/, ''); };

/** ctx: { sb, view, dlg, state, loadRef, editSite } */
export async function tabClubs(ctx) {
  const { sb, view } = ctx;
  await ctx.loadRef();
  const [{ data: clubs, error }, { data: org }, { data: wpSaved }] = await Promise.all([
    sb.from('clubs').select('*').order('sort').order('name'),
    sb.from('orgs').select('*').maybeSingle(),
    sb.rpc('recon_wp_login_saved'),
  ]);
  if (error) { view.innerHTML = `<div class="card msg bad">${esc(error.message)}</div>`; return; }
  const sites = ctx.state.sites;
  const staff = ctx.state.staff;
  ctx.onStatus?.({ org, clubs, wpSaved: !!wpSaved, venues: sites.some(s => s.club_slug), staff: staff.length });
  const od = org?.details || {};
  const missing = [!od.companyNo && 'company number', !od.phone && 'phone', !od.address && 'registered address', !od.sendFrom && 'send-from Gmail'].filter(Boolean);
  const defClub = clubs.find(c => c.slug === od.defaultClub) || clubs[0];
  view.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${esc(org?.name || 'Your business')}</h2><button id="orgEdit">Edit</button></div>
      <p class="small">${esc(org?.brand || 'Fun Fest')}${od.companyNo ? ` · Company no. ${esc(od.companyNo)}` : ''}${od.phone ? ` · ${esc(od.phone)}` : ''}${od.address ? `<br>${esc(od.address)}` : ''}
        ${od.sendFrom ? `<br>Emails sent from ${esc(od.sendFrom)}` : ''}${defClub ? `<br>Pages open on <b>${esc(defClub.label || defClub.name)}</b>` : ''}</p>
      ${missing.length ? `<div class="msg warn small">Still to fill in: ${esc(missing.join(', '))}.</div>` : ''}
    </div>

    ${clubs.map(c => {
      const vs = sites.filter(s => s.club_slug === c.slug);
      return `<div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
          <h2 style="margin:0">${esc(c.name)} ${c.active ? '' : '<span class="pill bad">Inactive</span>'}</h2>
          <div class="actions"><button data-test="${esc(c.slug)}">🔌 Test connection</button><button data-edit="${esc(c.slug)}">Edit</button></div>
        </div>
        <div class="small" style="margin:.4rem 0">
          Website: <a href="${esc(c.website)}" target="_blank" rel="noopener">${esc(c.website)}</a> ·
          <a href="${esc(ordersPage(c.website))}" target="_blank" rel="noopener">Orders page ↗</a>
          ${c.ofsted ? ` · Ofsted ${esc(c.ofsted)}` : ''}${c.premises ? `<br>${esc(c.premises)}` : ''}
          ${c.details?.signName ? `<br>Invoices signed by ${esc(c.details.signName)}${c.details.signRole ? `, ${esc(c.details.signRole)}` : ''}` : '<br><span class="muted">Invoice details not filled in yet (Edit).</span>'}
          ${c.details?.forwarder ? `<br>Forwarded payments from “${esc(c.details.forwarder)}”` : ''}
        </div>
        <div id="test-${esc(c.slug)}" class="small"></div>
        <h3>Clock-in venues</h3>
        <div class="table-wrap"><table>
          <tr><th>Name</th><th>Address</th><th>Location</th><th class="num">Radius</th><th>Status</th><th></th></tr>
          ${vs.map(s => venueRow(s)).join('') || '<tr><td colspan="6" class="muted">No venue yet: staff can’t clock in for this club.</td></tr>'}
        </table></div>
        <p><button data-addv="${esc(c.slug)}">+ Add venue</button></p>
      </div>`;
    }).join('')}

    ${sites.some(s => !s.club_slug || !clubs.some(c => c.slug === s.club_slug)) ? `<div class="card">
      <h3>Venues not linked to a club</h3>
      <div class="table-wrap"><table>${sites.filter(s => !s.club_slug || !clubs.some(c => c.slug === s.club_slug)).map(s => venueRow(s)).join('')}</table></div>
    </div>` : ''}

    <p><button class="primary" id="addClub">+ Add club</button></p>
    <p class="muted small">Staff can only start a shift within a venue’s radius. ${defaultRadius()} m suits most schools and halls; increase it for large sites or poor GPS.</p>`;

  const reload = async () => { setClubsFromDb(await loadClubs(sb)); tabClubs(ctx); };
  view.querySelector('#orgEdit').onclick = () => editOrg(ctx, org, clubs, () => tabClubs(ctx));
  view.querySelector('#addClub').onclick = () => editClub(ctx, null, clubs, reload);
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editClub(ctx, clubs.find(c => c.slug === b.dataset.edit), clubs, reload));
  view.querySelectorAll('[data-addv]').forEach(b => b.onclick = () => ctx.editSite({ geofence_radius_m: defaultRadius(), active: true, club_slug: b.dataset.addv }, () => tabClubs(ctx)));
  view.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => ctx.editSite(sites.find(s => s.id === b.dataset.ed), () => tabClubs(ctx)));
  view.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    const out = view.querySelector(`#test-${CSS.escape(b.dataset.test)}`);
    out.innerHTML = '<span class="muted">Testing…</span>'; b.disabled = true;
    const { data, error } = await sb.rpc('club_test_connection', { p_slug: b.dataset.test });
    b.disabled = false;
    out.innerHTML = error ? `<span class="msg bad">${esc(error.message)}</span>`
      : `<span class="pill ${data.ok ? 'ok' : 'bad'}">${data.ok ? '✓' : '✗'}</span> ${esc(data.message)}`;
  });
}

function venueRow(s) {
  return `<tr><td>${esc(s.name)}</td><td class="small">${esc(s.address || '')}</td>
    <td class="small"><a href="https://www.google.com/maps?q=${s.lat},${s.lng}" target="_blank" rel="noopener">${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}</a></td>
    <td class="num">${s.geofence_radius_m} m</td><td>${s.active ? '<span class="pill ok">Active</span>' : '<span class="pill bad">Inactive</span>'}</td>
    <td><button data-ed="${s.id}">Edit</button></td></tr>`;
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
    ${clubs.length > 1 ? `<label>Default club (pages such as Attending children open on it)<select name="defaultClub">${clubs.map(c => `<option value="${esc(c.slug)}" ${c.slug === (d.defaultClub || clubs[0].slug) ? 'selected' : ''}>${esc(c.label || c.name)}</option>`).join('')}</select></label>` : ''}
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    const f = Object.fromEntries(new FormData(form));
    const { error } = await sb.from('orgs').update({ name: f.name.trim(), brand: f.brand.trim() || 'Fun Fest',
      details: { ...d, companyNo: f.companyNo.trim(), phone: f.phone.trim(), address: f.address.trim(), sendFrom: f.sendFrom.trim(),
        ...(f.defaultClub ? { defaultClub: f.defaultClub } : {}) } }).eq('id', org.id);
    toast(error ? error.message : 'Business details saved');
    if (!error) await loadOrg(sb);
    after();
  };
}

function editClub(ctx, c, clubs, after) {
  const { dlg, sb } = ctx;
  const isNew = !c;
  c = c || { active: true, details: {}, sort: (clubs.at(-1)?.sort || 0) + 1 };
  const d = c.details || {};
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form method="dialog" class="stack">
    <h2>${isNew ? 'Add club' : `Edit ${esc(c.label)}`}</h2>
    <div class="row"><label>Short name<input name="label" value="${esc(c.label || '')}" required placeholder="e.g. Kingston"></label>
      <label>Full name<input name="name" value="${esc(c.name || '')}" required placeholder="e.g. Fun Fest Kingston"></label></div>
    <label>Booking website<input name="website" value="${esc(c.website || '')}" required placeholder="https://fun-fest.co.uk/kingston">
      <span class="small muted">The club’s WordPress site. Pasting the orders page link (…/wp-admin/admin.php?page=wc-orders) is fine too.</span></label>
    ${isNew ? `<label>Club code<input name="slug" value="" pattern="[a-z0-9-]+" placeholder="filled in from the short name"><span class="small muted">Lower-case letters and numbers; can’t be changed later.</span></label>` : ''}
    <label>Premises (address on invoices)<input name="premises" value="${esc(c.premises || '')}"></label>
    <div class="row"><label>Ofsted number<input name="ofsted" value="${esc(c.ofsted || '')}"></label>
      <label>Status<select name="active"><option value="true" ${c.active ? 'selected' : ''}>Active</option><option value="false" ${!c.active ? 'selected' : ''}>Inactive</option></select></label></div>
    <details ${isNew ? '' : 'open'}><summary>Invoice details</summary>
      <div class="stack">${DETAIL_FIELDS.map(([k, l]) => `<label>${esc(l)}<input name="d_${k}" value="${esc(d[k] || '')}"></label>`).join('')}</div>
    </details>
    <details ${d.forwarder ? 'open' : ''}><summary>Payments</summary>
      <label>${esc(FORWARDER_LABEL)}<input name="d_forwarder" value="${esc(d.forwarder || '')}" placeholder="leave empty if all payments come to you">
        <span class="small muted">For Tax-Free Childcare or vouchers that are paid to someone else (e.g. the club’s previous owner) and passed on to you in bulk.</span></label>
    </details>
    <div class="row"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div>
  </form>`;
  dlg.showModal();
  const form = dlg.querySelector('form');
  if (isNew) form.label.oninput = () => { form.slug.placeholder = slugify(form.label.value) || 'filled in from the short name'; };
  form.website.onchange = () => { form.website.value = normSite(form.website.value); };
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== 'ok') return;
    const f = Object.fromEntries(new FormData(form));
    const details = { ...d };
    for (const [k] of [...DETAIL_FIELDS, ['forwarder']]) { const v = (f['d_' + k] || '').trim(); if (v) details[k] = v; else delete details[k]; }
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
    if (!error) after();
  };
}

// ── Franchisees (platform owner) ───────────────────────────────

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
    <div class="card">
      <h2>Set up a new franchisee</h2>
      <form id="nf" class="stack" style="max-width:520px">
        <label>Business name<input name="name" required placeholder="e.g. Kingston Fun Fest Ltd"></label>
        <label>Brand<input name="brand" value="Fun Fest"></label>
        <div class="row"><label>Owner’s name<input name="owner" required></label>
          <label>Owner’s email<input name="email" type="email" required placeholder="the Google account they’ll sign in with"></label></div>
        <button class="primary">Create franchisee</button>
      </form>
      <div id="nfDone"></div>
    </div>`;
  const form = view.querySelector('#nf');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const { error } = await sb.rpc('platform_create_org', { p_name: f.name, p_brand: f.brand, p_owner_name: f.owner, p_owner_email: f.email });
    if (error) return toast(error.message, 6000);
    const subject = `Your ${f.brand || 'Fun Fest'} club admin`;
    const body = `Hi ${f.owner.split(' ')[0]},

You've been set up as the admin for ${f.name} on the club admin app (staff timesheets, attending children, invoices and payments).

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
