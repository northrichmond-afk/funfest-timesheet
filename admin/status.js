// Status: are the three data sources connected and up to date? WordPress (orders), PonchoPay, bank statements.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { readBank, refreshOrders } from './payments.js';
import { judge, when } from '../shared/connstatus.js';

const PP_URL = 'https://pay.ponchopay.com/';

export async function tabStatus({ view }) {
  view.innerHTML = '<div class="card"><p class="muted">Checking connections…</p></div>';
  const render = async (note = '') => {
    const [{ data: clubs }, { data: set }, { data: last }, { data: ev }] = await Promise.all([
      sb.from('clubs').select('slug,name,label,active').eq('active', true).order('sort'),
      sb.from('recon_settings').select('woo_synced_at,woo_last_error,pp_synced_at,bank_synced_at').maybeSingle(),
      sb.from('bank_tx').select('date').order('date', { ascending: false }).limit(1),
      sb.from('pp_events').select('received_at').neq('event', 'selftest').order('received_at', { ascending: false }).limit(1),
    ]);
    const tests = Object.fromEntries(await Promise.all((clubs || []).map(async c => {
      const { data, error } = await sb.rpc('club_test_connection', { p_slug: c.slug });
      return [c.slug, error ? { ok: false, message: error.message } : data];
    })));
    const s = judge({ clubs: clubs || [], tests, settings: set || {}, lastBankDate: last?.[0]?.date, lastEventAt: ev?.[0]?.received_at });
    const card = (title, x, lastLabel) => `
      <div class="status-row ${x.ok ? 'ok' : 'bad'}">
        <span class="dot" aria-hidden="true"></span>
        <div><strong>${title}</strong> <span class="pill ${x.ok ? 'ok' : 'bad'}">${x.ok ? 'Connected' : 'Needs attention'}</span>
          <div class="small">${esc(x.detail)}</div>
          <div class="small muted">${lastLabel}: ${esc(when(x.last))}</div></div>
      </div>`;
    view.innerHTML = `
      <div class="card stack">
        <div class="toolbar"><h2 style="margin:0">Status</h2><button class="primary" id="stRefresh">↻ Refresh all</button></div>
        ${note ? `<div class="msg info small">${note}</div>` : ''}
        ${card('WordPress (club websites)', s.wp, 'Orders last fetched')}
        ${card('PonchoPay', s.pp, 'Last synced')}
        ${card('Bank statements', s.bank, 'Last read')}
        <p class="small muted">Orders are also fetched automatically every day at 5am. PonchoPay needs the Fun Fest sync bookmark clicked on PonchoPay (signed in), so Refresh all opens PonchoPay in a new tab for you to click it.</p>
      </div>`;
    view.querySelector('#stRefresh').onclick = refreshAll;
  };

  const refreshAll = async () => {
    const btn = view.querySelector('#stRefresh'); btn.disabled = true;
    const notes = [];
    // 1. PonchoPay: open it now, while the click still counts (pop-ups need it)
    const pp = window.open(PP_URL, 'ffponchopay');
    notes.push(pp ? 'PonchoPay opened in a new tab: click the <b>Fun Fest sync</b> bookmark there, leave the tab it opens until it says synced.' : 'Your browser blocked the PonchoPay tab: allow pop-ups for this site, or open PonchoPay and click the Fun Fest sync bookmark.');
    // 2. Bank statements: read any new files in the bank folder
    btn.textContent = 'Reading bank statements…';
    try {
      const r = await readBank(true);
      notes.push(!r ? 'Bank: no access to the bank folder in this browser: use Setup › Connections › Data sources › Read bank statements (or Upload CSV).'
        : r.files ? `Bank: read ${r.files} new statement${r.files === 1 ? '' : 's'}, ${r.added} new transaction${r.added === 1 ? '' : 's'}.`
          : 'Bank: no new statements in the folder.');
    } catch (e) { notes.push(`Bank: ${esc(e.message)}`); }
    // 3. WordPress: fetch new and changed orders
    btn.textContent = 'Fetching orders…';
    try {
      const { data: set } = await sb.from('recon_settings').select('woo_synced_at').maybeSingle();
      const n = await refreshOrders(set || {}, m => { btn.textContent = `Orders: ${m}`; });
      notes.push(`WordPress: ${n} orders fetched.`);
    } catch (e) { notes.push(`WordPress: ${esc(e.message)}`); }
    await render(notes.join('<br>'));
    toast('Refreshed ✓');
    // PonchoPay finishes in its own tab: look again for a few minutes
    let tries = 0;
    const was = (await sb.from('recon_settings').select('pp_synced_at').maybeSingle()).data?.pp_synced_at;
    const poll = setInterval(async () => {
      if (!document.getElementById('stRefresh') || ++tries > 20) return clearInterval(poll);
      const now = (await sb.from('recon_settings').select('pp_synced_at').maybeSingle()).data?.pp_synced_at;
      if (now && now !== was) { clearInterval(poll); render(notes.join('<br>') + '<br>PonchoPay: synced ✓'); }
    }, 10000);
  };

  try { await render(); } catch (e) { view.innerHTML = `<div class="card msg bad">${esc(e.message)}</div>`; }
}
