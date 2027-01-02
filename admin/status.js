// Status: who is logged in, and the three things that load by themselves: WordPress (the club websites' orders), Registers (head
// office) and PonchoPay. Each row has when it was last loaded, a link that opens its website and Load now. Registers and PonchoPay
// are loaded by the Chrome extension (registerauto.js), so their Load now shows only in a browser that has it.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { refreshOrders } from './payments.js';
import { judge, loadState, when } from '../shared/connstatus.js';
import { HO_REGISTERS } from '../shared/dobsync.js';
import { registersLast } from './dobimport.js';
import { bindAuto } from './registerauto.js';
import { setStatusColour } from './statusbtn.js';

const PP_PAYMENTS = 'https://pay.ponchopay.com/provider/admin/payments';
const PILL = { ok: ['ok', 'Up to date'], bad: ['bad', 'Needs attention'], busy: ['info', 'Loading…'] };

/** One row. r = { id, title, state: 'ok' | 'bad' | 'busy' | '', pill, detail, last, lastLabel, link: [text, address], button (html), auto } */
const row = r => `
  <div class="status-row ${r.state}" id="${r.id}">
    <span class="dot" aria-hidden="true"></span>
    <div class="grow"><strong>${esc(r.title)}</strong> <span class="pill ${PILL[r.state]?.[0] || 'hidden'}" data-pill>${esc(r.pill || PILL[r.state]?.[1] || '')}</span>
      ${r.detail ? `<div class="small" data-detail>${esc(r.detail)}</div>` : ''}
      <div class="small muted">${esc(r.lastLabel)}: <b data-at="${esc(r.last || '')}">${esc(when(r.last))}</b></div>
      ${r.auto ? '<div data-auto></div>' : ''}</div>
    <div class="actions">${r.link?.[1] ? `<a class="btn" href="${esc(r.link[1])}" target="_blank" rel="noopener">${esc(r.link[0])}</a>` : ''}${r.button}</div>
  </div>`;

/** ctx = { view, email (who is logged in), limited (Managers / Deputies: only who is logged in, no connection checks),
 *  club: the website of the club picked at the top, feat(key): is that feature on for it? } */
export async function tabStatus({ view, email, limited, club = '', feat = () => true }) {
  const who = `<p id="stWho">Logged in as <strong>${esc(email || '')}</strong></p>`;
  if (limited) { view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}</div>`; return; }
  view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}<p class="muted">Checking connections…</p></div>`;
  const render = async (note = '') => {
    const showPp = feat('payments'), showHo = feat('children');
    const [{ data: clubs }, { data: set }, hoLast, event] = await Promise.all([
      sb.from('clubs').select('slug,name,label,active').eq('active', true).order('sort'),
      sb.from('recon_settings').select('woo_synced_at,woo_last_error,pp_synced_at').maybeSingle(),
      showHo ? registersLast().catch(() => null) : null,
      showPp ? sb.from('pp_events').select('received_at').neq('event', 'selftest').order('received_at', { ascending: false }).limit(1).then(r => r.data?.[0]?.received_at || null) : null,
    ]);
    const tests = Object.fromEntries(await Promise.all((clubs || []).map(async c => {
      const { data, error } = await sb.rpc('club_test_connection', { p_slug: c.slug });
      return [c.slug, error ? { ok: false, message: error.message } : data];
    })));
    const s = judge({ clubs: clubs || [], tests, settings: set || {}, lastEventAt: event });
    setStatusColour(s.wp.ok);
    view.innerHTML = `
      <div class="card stack">
        <h2 style="margin:0">Status</h2>
        ${who}
        ${note ? `<div class="msg info small">${note}</div>` : ''}
        ${row({ id: 'stWp', title: 'WordPress (club websites)', state: s.wp.ok ? 'ok' : 'bad', pill: s.wp.ok ? 'Connected' : '', detail: s.wp.detail, last: s.wp.last, lastLabel: 'Orders last loaded',
          link: ['Open WordPress', club && `${club}/wp-admin/`], button: '<button type="button" id="stRefresh">Load now</button>' })}
        ${showHo ? row({ id: 'stHo', title: 'Registers (head office)', state: '', last: hoLast, lastLabel: 'Last loaded', auto: true,
          link: ['Open Registers', HO_REGISTERS], button: '<button type="button" data-run hidden>Load now</button>' }) : ''}
        ${showPp ? row({ id: 'stPp', title: 'PonchoPay (payments and payouts)', state: s.pp.ok ? 'ok' : 'bad', detail: s.pp.detail, last: s.pp.last, lastLabel: 'Last loaded', auto: true,
          link: ['Open PonchoPay', PP_PAYMENTS], button: '<button type="button" data-run hidden>Load now</button>' }) : ''}
        <p class="small muted">All of these also load by themselves. The times, logins and bank statements are on Setup › Connections.</p>
      </div>`;
    view.querySelector('#stRefresh').onclick = refreshAll;
    for (const [id, job, base] of [['stHo', 'ho', null], ['stPp', 'pp', s.pp.ok]]) {
      const el = view.querySelector(`#${id}`); if (!el) continue;
      // Green / red follows the extension's last load once it answers; without it, what the database knows
      const seen = x => { const st = loadState(x, base), p = el.querySelector('[data-pill]'); el.className = `status-row ${st}`; p.className = `pill ${PILL[st]?.[0] || 'hidden'}`; p.textContent = PILL[st]?.[1] || '';
        const d = el.querySelector('[data-detail]'); if (d && x?.last) d.hidden = true; };   // the extension says more, just below
      bindAuto(el.querySelector('[data-auto]'), el.querySelector('[data-run]'), { job, at: el.querySelector('[data-at]'), seen });
    }
  };

  const refreshAll = async () => {
    const btn = view.querySelector('#stRefresh'); btn.disabled = true;
    const notes = [];
    btn.textContent = 'Loading…';
    try {
      const { data: set } = await sb.from('recon_settings').select('woo_synced_at').maybeSingle();
      const n = await refreshOrders(set || {}, m => { btn.textContent = `Orders: ${m}`; });
      notes.push(`WordPress: ${n} orders loaded.`);
    } catch (e) { notes.push(`WordPress: ${esc(e.message)}`); }
    await render(notes.join('<br>'));
    toast('Orders loaded ✓');
  };

  try { await render(); } catch (e) { view.innerHTML = `<div class="card stack"><h2 style="margin:0">Status</h2>${who}<div class="msg bad">${esc(e.message)}</div></div>`; }
}
