// Status: who is logged in, and is the club websites' connection (WordPress orders) working and up to date? PonchoPay and bank statements are on Setup › Connections.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { refreshOrders } from './payments.js';
import { judge, when } from '../shared/connstatus.js';
import { setStatusColour } from './statusbtn.js';


/** ctx = { view, email (who is logged in), limited (Managers / Deputies: only who is logged in, no connection checks) } */
export async function tabStatus({ view, email, limited }) {
  const who = `<p id="stWho">Logged in as <strong>${esc(email || '')}</strong></p>`;
  if (limited) { view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}</div>`; return; }
  view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}<p class="muted">Checking connections…</p></div>`;
  const render = async (note = '') => {
    const [{ data: clubs }, { data: set }] = await Promise.all([
      sb.from('clubs').select('slug,name,label,active').eq('active', true).order('sort'),
      sb.from('recon_settings').select('woo_synced_at,woo_last_error').maybeSingle(),
    ]);
    const tests = Object.fromEntries(await Promise.all((clubs || []).map(async c => {
      const { data, error } = await sb.rpc('club_test_connection', { p_slug: c.slug });
      return [c.slug, error ? { ok: false, message: error.message } : data];
    })));
    const s = judge({ clubs: clubs || [], tests, settings: set || {},  });
    setStatusColour(s.wp.ok);
    const card = (title, x, lastLabel) => `
      <div class="status-row ${x.ok ? 'ok' : 'bad'}">
        <span class="dot" aria-hidden="true"></span>
        <div><strong>${title}</strong> <span class="pill ${x.ok ? 'ok' : 'bad'}">${x.ok ? 'Connected' : 'Needs attention'}</span>
          <div class="small">${esc(x.detail)}</div>
          <div class="small muted">${lastLabel}: ${esc(when(x.last))}</div></div>
      </div>`;
    view.innerHTML = `
      <div class="card stack">
        <div class="toolbar"><h2 style="margin:0">Status</h2><button class="primary" id="stRefresh">↻ Refresh orders</button></div>
        ${who}
        ${note ? `<div class="msg info small">${note}</div>` : ''}
        ${card('WordPress (club websites)', s.wp, 'Orders last fetched')}
        <p class="small muted">Orders are also fetched automatically (Setup › Connections › WooCommerce Orders). PonchoPay and bank statements are updated on Setup › Connections › Data sources.</p>
      </div>`;
    view.querySelector('#stRefresh').onclick = refreshAll;
  };

  const refreshAll = async () => {
    const btn = view.querySelector('#stRefresh'); btn.disabled = true;
    const notes = [];
    // 3. WordPress: fetch new and changed orders
    btn.textContent = 'Fetching orders…';
    try {
      const { data: set } = await sb.from('recon_settings').select('woo_synced_at').maybeSingle();
      const n = await refreshOrders(set || {}, m => { btn.textContent = `Orders: ${m}`; });
      notes.push(`WordPress: ${n} orders fetched.`);
    } catch (e) { notes.push(`WordPress: ${esc(e.message)}`); }
    await render(notes.join('<br>'));
    toast('Refreshed ✓');
  };

  try { await render(); } catch (e) { view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}<div class="msg bad">${esc(e.message)}</div></div>`; }
}
