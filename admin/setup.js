// Admin › Setup: everything about a franchisee on one page, in the order a new club is set up.
//  1 Business and clubs (admin/clubs.js): business details, default club, clubs, invoice details, forwarded
//    payments, clock-in venues
//  2 Connections (admin/connections.js): data sources, WordPress login, PonchoPay
//  3 Payments: start date, days before an order counts as missing, £ per day of credit (recon_settings)
//  4 Staff rules (admin.js rulesCard): hours rules, staff ratios
//  5 SEND emails (admin/send.js)
//  6 Info links: the franchisee's own links on the Info page (orgs.details.links)
//  7 Locked pay periods (admin.js locksCard)
import { esc, toast } from '../shared/ui.js';
import { org, loadOrg } from '../shared/org.js';

export const SECTIONS = [
  ['business', '1. Business and clubs'],
  ['connections', '2. Connections'],
  ['payments', '3. Payments'],
  ['rules', '4. Staff rules'],
  ['send', '5. SEND emails'],
  ['links', '6. Info links'],
  ['locks', '7. Locked pay periods'],
];

/** The checklist at the top: [title, done, section, how]. */
export function setupSteps(s) {
  const d = s.org?.details || {};
  return [
    ['Business details', !!(d.companyNo && d.phone && d.address && d.sendFrom), 'business', 'Edit your business: company number, phone, registered address and the Gmail address emails are sent from.'],
    ['Add your club(s)', (s.clubs?.length || 0) > 0, 'business', '“+ Add club” and paste the club’s booking website.'],
    ['Invoice details for each club', (s.clubs || []).length > 0 && s.clubs.every(c => c.details?.signName && c.ofsted && c.premises), 'business', 'Edit each club: premises, Ofsted number and who signs invoices.'],
    ['Clock-in venues', !!s.venues, 'business', 'Under each club: “+ Add venue”, at the school or hall.'],
    ['Website connection', !!s.wpSaved, 'connections', 'Save the WordPress login, then “🔌 Test connection” on each club.'],
    ['PonchoPay', !!s.ppKey, 'connections', 'Save the PonchoPay integration key and paste the webhook addresses into PonchoPay.'],
    ['Payments start date', !!s.startDate, 'payments', 'The date the payment checks start from.'],
    ['Invite your staff', (s.staff || 0) > 1, null, 'Staff tab › “+ Add staff” (they get an invite email).'],
  ];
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
    ${SECTIONS.map(([k, t]) => `<section id="su-${k}" class="setup-section"><h2 class="setup-h">${esc(t)}</h2><div class="su-body"><p class="muted">Loading…</p></div></section>`).join('')}`;
  const body = k => view.querySelector(`#su-${k} .su-body`);
  const status = {};
  const drawTop = () => {
    const steps = setupSteps(status), done = steps.filter(s => s[1]).length;
    view.querySelector('#suTop').innerHTML = `
      <h2>Setup <span class="small muted">(${done} of ${steps.length} done)</span></h2>
      <p class="small muted">Everything about your business and clubs, in the order a new club is set up.</p>
      <ol class="setup">${steps.map(([t, ok, sec, how]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✅' : '⬜'} <b>${esc(t)}</b>
        ${ok ? '' : `<div class="small muted">${esc(how)}${sec ? ` <a href="#" data-goto="${sec}">Go there ↓</a>` : ''}</div>`}</li>`).join('')}</ol>
      <p class="small">${SECTIONS.map(([k, t]) => `<a href="#" data-goto="${k}">${esc(t)}</a>`).join(' · ')}</p>`;
    view.querySelectorAll('#suTop [data-goto]').forEach(a => a.onclick = e => {
      e.preventDefault(); view.querySelector(`#su-${a.dataset.goto}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  // 2 Connections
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
  // 5 SEND emails
  body('send').innerHTML = '<div class="card" id="sendCard"><p class="muted">Loading…</p></div>';
  import('./send.js').then(m => m.sendCard(body('send').querySelector('#sendCard'), ctx.dlg))
    .catch(e => { body('send').innerHTML = `<div class="card msg bad">${esc(e.message)}</div>`; });
  // 6 Info links
  linksCard(ctx, body('links'));
  // 7 Locked pay periods
  ctx.locksCard(body('locks'));
}

function paymentsCard({ sb }, box, rs, onStatus) {
  if (!rs) { box.innerHTML = '<div class="card msg warn">Payments aren’t set up in the database for this business yet.</div>'; return; }
  box.innerHTML = `<div class="card">
    <form class="stack" style="max-width:480px">
      <label>Check payments for orders from<input type="date" name="start_date" value="${esc(rs.start_date || '')}" required>
        <span class="small muted">Older orders are left out of Payments.</span></label>
      <label>An order counts as missing when no payment is found after (days)<input type="number" name="grace_days" min="1" max="120" value="${esc(rs.grace_days ?? 14)}"></label>
      <label>£ per day of credit<input type="number" name="credit_day_value" min="0" step="0.01" value="${esc(rs.credit_day_value ?? '')}">
        <span class="small muted">Turns days of credit into £ on Payments › Credits (you can change it each time).</span></label>
      <div><button class="primary">Save</button></div>
    </form></div>`;
  box.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const row = { start_date: f.start_date, grace_days: Math.max(1, Math.round(+f.grace_days || 14)), ...(f.credit_day_value !== '' ? { credit_day_value: +f.credit_day_value } : {}) };
    const { error } = await sb.from('recon_settings').update(row).eq('id', 1);
    toast(error ? error.message : 'Saved');
    if (!error) onStatus({ startDate: row.start_date });
  };
}

function linksCard({ sb }, box) {
  box.innerHTML = `<div class="card">
    <p class="small muted">Shown on the Info page for your admins: term dates of the schools you use, and so on. One per line: <code>Title | https://…</code></p>
    <form class="stack">
      <textarea name="links" rows="5" placeholder="Rosary school: term dates | https://…">${esc(linksText(org.details?.links))}</textarea>
      <div class="small muted" id="lkCount"></div>
      <div><button class="primary">Save</button></div>
    </form></div>`;
  const form = box.querySelector('form');
  const count = () => { const n = parseLinks(form.links.value).length; box.querySelector('#lkCount').textContent = n ? `${n} link${n === 1 ? '' : 's'}` : ''; };
  form.links.oninput = count; count();
  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!org.id) { toast('Your business isn’t loaded yet: refresh the page.'); return; }
    const links = parseLinks(form.links.value);
    const { error } = await sb.from('orgs').update({ details: { ...(org.details || {}), links } }).eq('id', org.id);
    toast(error ? error.message : `Saved ${links.length} link${links.length === 1 ? '' : 's'}`);
    if (!error) { await loadOrg(sb); form.links.value = linksText(org.details?.links); count(); }
  };
}
