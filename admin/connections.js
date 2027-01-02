// Admin › Setup › Connections: the WordPress login (moved from Invoices) and the PonchoPay integration key,
// with the addresses to paste into PonchoPay › Settings › API integration.
import { sb } from '../shared/supabase.js';
import { SUPABASE_URL } from '../shared/config.js';
import { esc, toast } from '../shared/ui.js';
import { org, defaultClub } from '../shared/org.js';
import { CLUBS, connectionCard, bindConnectionCard } from './invoice.js';
import { dataSourcesHtml, bindDataSources } from './payments.js';
import { registersRow, bindRegisters } from './dobimport.js';
import { syncRow, bindSync } from './registerauto.js';
import { bindConnHelp } from './connhelp.js';
import { EVERY_HOURS, DEFAULT_SCHEDULE, scheduleText } from '../shared/woosched.js';

// When orders are loaded from the website (recon_settings, migration 055)
function scheduleForm(rs) {
  if (!rs) return '';
  const every = rs.woo_every_hours ?? DEFAULT_SCHEDULE.every, start = rs.woo_start_hour ?? DEFAULT_SCHEDULE.start;
  const missing = !('woo_every_hours' in rs);
  return `<form id="wooSched" class="stack" style="max-width:520px;margin-top:1rem;border-top:1px solid var(--line, #ddd);padding-top:.8rem">
    <b>Load orders from the website</b>
    ${missing ? '<div class="msg warn small">Run supabase/055_order_fetch_schedule.sql in Supabase first.</div>' : ''}
    <div class="row"><label>How often<select name="every">${EVERY_HOURS.map(h => `<option value="${h}" ${h === +every ? 'selected' : ''}>${h === 24 ? 'Once a day' : h === 1 ? 'Every hour' : `Every ${h} hours`}</option>`).join('')}</select></label>
      <label>Starting at (UK time)<select name="start">${[...Array(24).keys()].map(h => `<option value="${h}" ${h === +start ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></label></div>
    <p class="small muted" style="margin:0"><span id="wooSchedText">${esc(scheduleText(every, start))}</span>. Last loaded: ${rs.woo_synced_at ? esc(when(rs.woo_synced_at)) : 'never'}${rs.woo_last_error ? ` · <span class="bad">${esc(rs.woo_last_error)}</span>` : ''}. 🔄 Refresh orders (above) loads them straight away.</p>
    <div><button class="primary" ${missing ? 'disabled' : ''}>Save schedule</button></div>
  </form>`;
}

// PonchoPay's callback boxes, in the order they appear on its API integration page → our event name
export const PP_EVENTS = [
  ['Payment captured', 'captured'], ['Payment updated', 'updated'], ['Payment completed', 'completed'],
  ['Payment in bank', 'in_bank'], ['Payment refunded', 'refunded'], ['Payment cancelled', 'cancelled'],
];
export const webhookUrl = (orgId, event) => `${SUPABASE_URL}/functions/v1/ponchopay-webhook?org=${encodeURIComponent(orgId)}&event=${event}`;
const when = ts => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export async function connectionsHtml() {
  const [{ data: saved }, { data: events }, { data: rs }, registers] = await Promise.all([
    sb.rpc('recon_pp_key_saved'),
    sb.from('pp_events').select('event,reference,received_at').order('received_at', { ascending: false }).limit(5),
    sb.from('recon_settings').select('*').maybeSingle(),
    registersRow().catch(e => ({ text: `<span class="bad">${esc(e.message)}</span>` })),
  ]);
  // One card: each source's row, with its login / key folded in underneath
  const ppKey = `<details class="ds-sub">
      <summary><b>PonchoPay integration key and messages</b> <span class="small muted">${saved ? 'key saved' : 'not set up'}</span></summary>
      <div class="stack" style="max-width:720px;margin-top:.8rem">
        <p class="small muted">PonchoPay tells the app straight away when a payment is completed, found in the bank, refunded, cancelled or changed.
          The integration key lets the app check each message really came from PonchoPay. It's kept in the database and can't be read back.</p>
        <form id="ppKey" class="toolbar">
          <label style="flex:1">Integration key<input name="key" type="password" autocomplete="new-password" placeholder="${saved ? '•••••••• saved (paste a new one to replace it)' : 'Paste it from PonchoPay › Settings › API integration'}" style="min-width:320px"></label>
          <button class="primary">Save key</button>
          ${saved ? '<button type="button" id="ppKeyForget">Remove</button>' : ''}
        </form>
        ${saved ? '<div class="toolbar"><button type="button" id="ppTest">🧪 Send test message</button><span id="ppTestMsg" class="small"></span></div><p class="small muted">Signs a test message with the saved key, as PonchoPay does, and sends it to the receiver: checks the app side only.</p>' : ''}
        <p class="small">Then, in PonchoPay › <a href="https://pay.ponchopay.com/provider/admin/settings/api-integration" target="_blank" rel="noopener">Settings › API integration</a>,
          paste each address below into the box with the same name and click Save there:</p>
        <div class="table-wrap"><table class="small">
          ${PP_EVENTS.map(([label, ev]) => `<tr><th style="white-space:nowrap">${esc(label)}</th>
            <td><code style="word-break:break-all">${esc(webhookUrl(org.id, ev))}</code></td>
            <td><button type="button" class="small" data-copy="${esc(webhookUrl(org.id, ev))}">Copy</button></td></tr>`).join('')}
        </table></div>
        <p class="small muted">Card payouts (PO-… references) aren't sent by PonchoPay: they come with <b>Load now</b> and the automatic load.</p>
        <div><b class="small">Latest messages from PonchoPay</b>
          ${events?.length ? `<ul class="small">${events.map(e => `<li>${esc(when(e.received_at))}: ${esc(e.event === 'selftest' ? 'test message' : e.event || 'event')}${e.reference ? ` · ${esc(e.reference)}` : ''}</li>`).join('')}</ul>`
            : '<p class="small muted">None yet.</p>'}</div>
      </div>
    </details>`;
  return dataSourcesHtml({ wordpress: connectionCard(scheduleForm(rs)), ponchopay: ppKey, registers, sync: syncRow() })
    .catch(e => `<div class="card msg warn">Data sources: ${esc(e.message)}</div>`);
}

export function bindConnections(root, redraw) {
  if (root.querySelector('#dataSources')) bindDataSources(redraw);
  bindConnectionCard(root, redraw);
  bindRegisters(root); bindSync(root); bindConnHelp(root, CLUBS[defaultClub(Object.keys(CLUBS))]?.base);
  const sched = root.querySelector('#wooSched');
  if (sched) {
    const show = () => { root.querySelector('#wooSchedText').textContent = scheduleText(+sched.every.value, +sched.start.value); };
    sched.every.onchange = show; sched.start.onchange = show;
    sched.onsubmit = async ev => {
      ev.preventDefault();
      const { error } = await sb.from('recon_settings').update({ woo_every_hours: +sched.every.value, woo_start_hour: +sched.start.value }).eq('id', 1);
      toast(error ? error.message : `Saved: ${scheduleText(+sched.every.value, +sched.start.value)}`, 5000);
    };
  }
  root.querySelector('#ppTest')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget, out = root.querySelector('#ppTestMsg');
    b.disabled = true; out.textContent = 'Sending…';
    const { data, error } = await sb.rpc('pp_webhook_selftest');
    b.disabled = false;
    out.innerHTML = error ? `<span class="pill bad">✗</span> ${esc(error.message)}` : `<span class="pill ${data.ok ? 'ok' : 'bad'}">${data.ok ? '✓' : '✗'}</span> ${esc(data.message)}`;
  });
  root.querySelector('#ppKey').onsubmit = async (ev) => {
    ev.preventDefault();
    const key = ev.target.key.value.trim();
    if (key.length < 20) return toast('Paste the whole integration key from PonchoPay (it is 64 characters).');
    const { error } = await sb.rpc('recon_set_pp_key', { p_key: key });
    ev.target.key.value = '';
    if (error) return toast(error.message, 8000);
    toast('PonchoPay key saved ✓'); redraw();
  };
  root.querySelector('#ppKeyForget')?.addEventListener('click', async () => {
    if (!window.confirm('Remove the PonchoPay key? Messages from PonchoPay will be refused until it is saved again.')) return; // eslint-disable-line no-alert
    const { error } = await sb.rpc('recon_set_pp_key', { p_key: '' });
    toast(error ? error.message : 'PonchoPay key removed'); redraw();
  });
  root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast('Select the address and copy it'); }
  });
}
