// Admin › Payments: reconcile booking payments.
//   WooCommerce orders (both sites) ← the database fetches them daily; "Refresh orders" here too
//   PonchoPay payments + payouts    ← the Chrome extension (extension/), or an old "PonchoPay Sync" bookmark, on pay.ponchopay.com
//   HSBC bank transactions           ← CSVs in iCloud › FunFest › Accounts › Business Bank Account
// Matching rules: shared/recon.js.

import { remember } from '../shared/keep.js';
import { scheduleText } from '../shared/woosched.js';
import { sb } from '../shared/supabase.js';
import { esc, toast, download } from '../shared/ui.js';
import { toCSV } from '../shared/hours.js';
import { paymentsFromEvents, SITES, STATUS, csvRow, DISMISS_KEY, dismissedIds, CLOSED_KEY, closedUpTo, linkInfo, isFlagged, reconcile, parseHsbcCsv, mergeBank, compactPonchoPayment, compactPonchoPayout, ponchoSyncSince, FORWARDERS, forwarderFor } from '../shared/recon.js';
import { conn, CLUBS } from './invoice.js';
import { defaultClub, orgKey, org } from '../shared/org.js';
import { fileBrand, defaultSender, brand } from '../shared/org.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { renderTemplate } from '../shared/templates.js';
import { clubsLoaded } from '../shared/clubs.js';
import { canChase, chaseVars, chaseNote, chased } from '../shared/chase.js';
import { loadCredits, creditsCard, useCreditDialog, undoCredit, giveCreditForOrder } from './credits.js';
import { balances, creditUses, creditText, creditForOrder, creditGivenForOrder } from '../shared/credits.js';
import { loadSendRequests, sendButton, bindSendButtons, forChild } from './send.js';
import { loadAutopay, autopayCard } from './autopay.js';
import { bindAuto, siteLink } from './registerauto.js';
import { autopayUses } from '../shared/autopay.js';

const ADMIN_ORIGIN = location.origin;
const PP_ORIGIN = 'https://pay.ponchopay.com';
/** A PonchoPay reference (PP-…) as a link to that payment in PonchoPay (/provider/admin/payments/<payment id>). */
export const ppRefLink = (ref, uuid) => !ref ? '' : uuid
  ? `<a href="${PP_ORIGIN}/provider/admin/payments/${encodeURIComponent(uuid)}" target="_blank" rel="noopener" title="Open this payment in PonchoPay">${esc(ref)}</a>`
  : esc(ref);
const DB = 'ff-folders', STORE = 'handles', KEY = 'bankRoot';
const BANK_HINT = 'the folder where you keep your bank statement CSV files';
const canPick = () => typeof window.showDirectoryPicker === 'function';
const fmtD = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const fmtWhen = ts => (ts ? new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const gbp = v => '£' + Number(v || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addDays = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const SCHEME = { card: 'Card', 'tax-free-childcare': 'Tax-Free Childcare', 'childcare-voucher': 'Voucher' };

const filter = { site: '', status: 'problems', q: '', bank: '', view: 'orders' };   // view: 'orders', 'credits' or 'autopay'
remember('payments', () => ({ status: filter.status, view: filter.view }), v => Object.assign(filter, v));

// Bank search: plain text matches anywhere ("WIG" finds "NATIONAL SAVINGS A SWIG97510");
// * = any characters, ? = one character; a number also matches the amount
export function bankMatcher(q) {
  q = String(q || '').trim();
  if (!q) return null;
  const re = new RegExp(q.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'), 'i');
  const num = /^£?-?\d+(\.\d{1,2})?$/.test(q) ? Math.abs(+q.replace('£', '')) : null;
  return t => re.test(t.description || '') || re.test(t.date || '') || (num != null && Math.abs(Math.abs(t.amount) - num) < 0.005);
}

// A PonchoPay payments export (CSV) to check against the bank: kept in this browser
const PP_EXPORT_BASE = 'ff-pp-export';
const PP_EXPORT_KEY_ = () => orgKey(PP_EXPORT_BASE);   // per franchisee
const loadExport = () => { try { return JSON.parse(localStorage.getItem(PP_EXPORT_KEY_()) || 'null'); } catch { return null; } };
function parsePonchoExport(text, name) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  const head = csvRow(lines[0] || '').map(h => h.trim().toLowerCase());
  const ix = k => head.indexOf(k);
  if (ix('reference') < 0) throw new Error('That file has no "reference" column: use PonchoPay’s payments export.');
  const payments = lines.slice(1).map(csvRow).map(c => ({
    reference: c[ix('reference')], email: c[ix('user')] || '', amount: +c[ix('amount')] || 0, location: c[ix('location')] || '',
    created: (c[ix('created_date')] || '').slice(0, 10), method: c[ix('payment_method')] || '', inBank: c[ix('in_bank_date')] || '',
  })).filter(p => /^PP-/.test(p.reference || ''));
  return { name, at: new Date().toISOString(), payments };
}
// Is each exported payment in the bank, going by the reconciliation?
function checkExport(exp, res) {
  const subsByRef = new Map(); const rowByRef = new Map();
  for (const r of res.rows) for (const s of r.subs) {
    if (!s.reference) continue;
    subsByRef.set(s.reference, [...(subsByRef.get(s.reference) || []), s]); rowByRef.set(s.reference, r);
  }
  return exp.payments.map(p => {
    const subs = subsByRef.get(p.reference);
    const row = rowByRef.get(p.reference);
    const inBank = !!subs && subs.every(s => s.state === 'received' || s.state === 'refunded');
    const credit = subs?.flatMap(s => s.credits || [])[0]?.credit;
    return { ...p, row, found: !!row, inBank, bankDate: credit?.date || null };
  });
}
let ctxRef = null;

// ── Remembered bank folder (IndexedDB) ────────────────────────
function idb(mode, fn) {
  return new Promise((ok, fail) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => ok(req?.result);
      tx.onerror = () => fail(tx.error);
    };
  });
}
const getBankRoot = () => idb('readonly', s => s.get(KEY)).catch(() => null);
async function pickBankRoot() {
  try {
    const h = await window.showDirectoryPicker({ id: 'ff-bank', mode: 'read', startIn: 'documents' });
    await idb('readwrite', s => s.put(h, KEY));
    return h;
  } catch (e) {
    if (e.name !== 'AbortError') bankMsg = e.name === 'SecurityError' ? 'Chrome needs a fresh click to show the folder picker: click “Change folder”.' : e.message;
    return null;
  }
}
async function canRead(h, ask) {
  let p = await h.queryPermission({ mode: 'read' });
  if (p !== 'granted' && ask) { try { p = await h.requestPermission({ mode: 'read' }); } catch { /* needs a click */ } }
  return p === 'granted';
}
async function* csvFiles(dir, path = '') {
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'directory') yield* csvFiles(h, `${path}${name}/`);
    else if (/\.csv$/i.test(name)) yield [`${path}${name}`, h];
  }
}

// ── Saving in batches ─────────────────────────────────────────
async function upsertAll(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  return rows.length;
}
// PostgREST returns at most 1000 rows a time
async function selectAll(table, cols, apply = q => q) {
  // first page with the row count, then the rest of the pages at the same time (not one after another)
  const first = await apply(sb.from(table).select(cols, { count: 'exact' })).range(0, 999);
  if (first.error) throw new Error(`${table}: ${first.error.message}`);
  const total = first.count ?? first.data.length;
  if (total <= 1000) return first.data;
  const rest = await Promise.all(Array.from({ length: Math.ceil(total / 1000) - 1 }, (_, i) =>
    apply(sb.from(table).select(cols)).range((i + 1) * 1000, (i + 2) * 1000 - 1)));
  const err = rest.find(r => r.error);
  if (err) throw new Error(`${table}: ${err.error.message}`);
  return [first.data, ...rest.map(r => r.data)].flat();
}

// ── Sources ───────────────────────────────────────────────────

// Bank CSV files already read, by path → "size|last modified" (one recon_overrides row: site '_files')
const FILES_KEY = { site: '_files', order_id: 0 };
async function readFilesSeen() {
  const { data } = await sb.from('recon_overrides').select('note').eq('site', FILES_KEY.site).eq('order_id', FILES_KEY.order_id).maybeSingle();
  try { return JSON.parse(data?.note || '{}').read || {}; } catch { return {}; }
}

// Read only the statements not read before (new files, or files changed since); all = read every file again
export async function readBank(ask, all = false) {
  const root = canPick() ? await getBankRoot() : null;
  if (!root || !(await canRead(root, ask))) return null;
  const seen = all ? {} : await readFilesSeen();
  const lists = []; const bad = []; const sigs = {}; let skipped = 0;
  for await (const [path, h] of csvFiles(root)) {
    try {
      const f = await h.getFile();
      const sig = `${f.size}|${f.lastModified}`;
      if (seen[path] === sig) { skipped++; continue; }
      lists.push(parseHsbcCsv(await f.text(), path));
      sigs[path] = sig;   // only files that read cleanly count as read, so a failed one is tried again next time
    } catch (e) { bad.push(e.message); }
  }
  const added = await saveBank(lists);
  const { error } = await sb.from('recon_overrides').upsert({ ...FILES_KEY, status: 'files', note: JSON.stringify({ read: { ...seen, ...sigs } }), set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' });
  if (error) throw new Error(`Saving the list of statements read: ${error.message}`);
  return { files: lists.length, skipped, added, bad };
}

// Save parsed statements; returns how many transactions were new
async function saveBank(lists) {
  const rows = mergeBank(...lists).map(t => ({ id: t.id, date: t.date, type: t.type || null, description: t.description, amount: t.amount, source: t.source }));
  const ids = new Set();   // which of these are already saved (to count the new ones)
  for (let i = 0; i < rows.length; i += 150) {
    const { data, error } = await sb.from('bank_tx').select('id').in('id', rows.slice(i, i + 150).map(r => r.id));
    if (error) throw new Error(`bank_tx: ${error.message}`);
    (data || []).forEach(r => ids.add(r.id));
  }
  if (rows.length) await upsertAll('bank_tx', rows, 'org_id,id');
  await sb.from('recon_settings').update({ bank_synced_at: new Date().toISOString() }).eq('id', 1);
  return rows.filter(r => !ids.has(r.id)).length;
}
let bankMsg = '';   // the last bank read result, kept on screen after the page redraws

export async function refreshOrders(settings, onProgress) {
  const since = settings.woo_synced_at ? new Date(new Date(settings.woo_synced_at) - 3 * 86400000).toISOString() : null;
  const started = new Date().toISOString();
  let total = 0;
  for (const site of Object.keys(SITES)) {
    for (let page = 1; ; page++) {
      onProgress?.(`${SITES[site]}: page ${page}…`);
      const { data, error } = await sb.rpc('recon_sync_woo_page', { p_site: site, p_page: page, p_after: since });
      if (error) throw new Error(error.message);
      total += data.saved;
      if (page >= data.pages || !data.saved) break;
    }
  }
  await sb.from('recon_settings').update({ woo_synced_at: started, woo_last_error: null }).eq('id', 1);
  return total;
}

/** Called by admin.js on #payments-import, in the small window the PonchoPay Sync bookmark opens: shows how far it has got
 *  (messages ff-progress), saves what it read and says when it's done. Bookmarks made before this open a whole tab and send no progress.
 *  auto: opened by the Chrome extension (#payments-auto by the schedule, #payments-now by Load now) instead: messages come
 *  through the extension's own script on this page. Payments of a PonchoPay account that isn't this business's are refused. */
export function listenForPonchoPay(openPayments, { auto = false, now: byHand = false } = {}) {
  const say = (m, e) => (auto ? window.postMessage({ ffx: 'to-ext', m }, location.origin) : e?.source?.postMessage(m, PP_ORIGIN));
  let known = null;   // the payments saved already
  let done = false, heard = false, since = null;
  const box = document.getElementById('view'), day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const card = (title, html) => { box.innerHTML = `<div class="card" id="ppSync"><h2>${title}</h2>${html}</div>`; };
  const KEEP = auto ? '<p class="small muted">This is the automatic load: the window closes by itself when it’s done.</p>' : '<p class="small muted">Keep this window and the PonchoPay page open until it says done.</p>';
  const reading = (html, bar = '') => card('Reading PonchoPay', `<p><progress ${bar} style="width:100%"></progress><br>${html}</p>${KEEP}`);
  reading('Starting…');
  const fail = msg => card('PonchoPay: not finished', `<p class="msg bad">${esc(msg)}</p><p class="small muted">Nothing was changed by a sync that stops while reading. Close this window and click the bookmark again.</p>`);
  function progress(m) {
    heard = true;
    const payouts = m.step === 'payouts', from = since?.[payouts ? 'payouts' : 'payments'], n = +m.read || 0, now = Date.now();
    // Reading back to a date: how far back it has got; reading everything: how many of the total
    const part = from ? (m.oldest ? (now - Date.parse(m.oldest)) / (now - Date.parse(from)) : 0) : n / (+m.total || n || 1);
    reading(`Step ${payouts ? 2 : 1} of 3: <b>${n}</b>${!from && m.total ? ` of ${+m.total}` : ''} ${payouts ? 'payouts' : 'payments'} read${from ? `, going back to ${esc(day(from))}` : ''}.`,
      `max="1" value="${Math.min(1, Math.max(0, part || 0)).toFixed(3)}"`);
  }
  window.addEventListener('message', async (ev) => {
    if (done || (auto ? ev.source !== window || ev.data?.ffx !== 'to-page' : ev.origin !== PP_ORIGIN)) return;
    const e = auto ? { data: ev.data.m } : ev;
    if (e.data?.type === 'ff-progress') return progress(e.data);
    if (e.data?.type === 'ff-stop') { done = true; return fail(String(e.data.message || 'PonchoPay stopped')); }
    if (e.data?.type !== 'ff-ponchopay') return;
    done = true;
    try {
      if (!Array.isArray(e.data.payments) || !Array.isArray(e.data.payouts)) throw new Error('Unexpected data from PonchoPay');
      reading(`Step 3 of 3: saving ${e.data.payments.length} payments and ${e.data.payouts.length} payouts…`);
      const pays = e.data.payments.map(compactPonchoPayment).filter(p => p.uuid).map(p => ({ ...p, synced_at: new Date().toISOString() }));
      const outs = e.data.payouts.map(compactPonchoPayout).filter(p => p.id);
      if (known?.size && !pays.some(p => known.has(p.uuid))) throw new Error(`This PonchoPay account doesn’t look like ${org.name || 'this business'}’s: none of its payments are ones saved here before. Nothing was saved`);
      await upsertAll('pp_payments', pays, 'uuid');
      await upsertAll('pp_payouts', outs, 'id');
      await sb.from('recon_settings').update({ pp_synced_at: new Date().toISOString() }).eq('id', 1);
      if (auto) return say({ type: 'ff-saved', ok: true, text: `${pays.length} payments and ${outs.length} payouts read` });
      say({ type: 'ff-done', payments: pays.length, payouts: outs.length }, e);
      card('PonchoPay: done ✓', `<p><b>${pays.length}</b> payments and <b>${outs.length}</b> payouts read and saved${e.data.partial && since?.payments ? `, back to ${esc(day(since.payments))}` : ''}.</p>
        ${e.data.v ? '<p class="small muted">See them on Payments (refresh it if it\'s open). You can close this window.</p>' : '<p class="msg warn small">This is the old bookmark. To see progress in a small window, delete it and use <b>Load now</b> on Setup › Connections › PonchoPay (Chrome with the Fun Fest Hub Sync extension).</p><button id="ppOpen" class="primary">Open Payments</button>'}`);
      box.querySelector('#ppOpen')?.addEventListener('click', () => openPayments?.());
    } catch (err) {
      say({ type: 'ff-error', message: err.message }, e);
      card('PonchoPay: not saved', `<p class="msg bad">${esc(err.message)}</p><p class="small muted">Close this window and click the bookmark again.</p>`);
    }
  });
  // tell the PonchoPay tab we're ready, and where to start reading from (only what's new or may still change;
  // repeat until the data arrives: PonchoPay may still be reading). Bookmarks made before this only use 'ff-ready'.
  Promise.all([
    // every row: a plain select stops at 1000, which left out the newest payments and started months too early
    selectAll('pp_payments', 'uuid,created_at,completed_at,subsidies', q => q.gte('created_at', new Date(Date.now() - 400 * 864e5).toISOString()).order('created_at').order('uuid')),
    sb.from('pp_payouts').select('booked_at').order('booked_at', { ascending: false }).limit(1),
  ]).then(([p, o]) => {
    known = new Set(p.map(x => x.uuid)); since = ponchoSyncSince(p, o.data || []);
    if (!auto) return;
    // Nothing saved yet, so nothing to check the account against: the first load is by hand
    if (!known.size && !byHand) return say({ type: 'ff-saved', ok: true, text: 'Nothing loaded yet: sign in to this business’s PonchoPay and press Load now once. After that it loads by itself' });
    say({ type: 'ff-ready', since: { payments: since.payments, payouts: since.payouts } });
  }).catch(err => { since = { payments: null, payouts: null }; if (auto) say({ type: 'ff-error', message: err.message }); });
  if (auto) return;
  const ping = () => {
    if (done || heard) return;
    try {
      window.opener?.postMessage('ff-ready', PP_ORIGIN);
      if (since) window.opener?.postMessage({ type: 'ff-since', ...since }, PP_ORIGIN);
    } catch { /* opener gone */ }
    setTimeout(ping, 1500);
  };
  ping();
}

// The bookmark. Runs on pay.ponchopay.com (signed in): reads payments and payouts through
// PonchoPay's own pages' API, opens this page and hands the data over.
export function bookmarklet() {
  const target = `${ADMIN_ORIGIN}${location.pathname}#payments-import`;
  // Opens the admin page in a small window straight away (a pop-up needs the click), then reads PonchoPay, telling the window how far it has got (ff-progress), and
  // hands the data over when the admin page says it's ready.
  // Waits for the admin page's 'ff-since' (where to start: only payments that are new or may still change, and
  // recent payouts), up to 15 seconds, else reads everything. PonchoPay lists newest first, so reading stops at
  // the first page that is all older than that (if a page isn't newest first, it reads on to the end).
  const code = `(async()=>{const A=${JSON.stringify(target)},O=${JSON.stringify(ADMIN_ORIGIN)};if(location.origin!=='${PP_ORIGIN}'){document.title='Open PonchoPay first';return}`
    + `let since=null,data=null,sent=false,gotSince;const sinceP=new Promise(r=>{gotSince=r;setTimeout(()=>r(null),15000)});const w=window.open(A,'ffsync'+Date.now(),'popup,width=560,height=700');if(!w){alert('Your browser blocked Fun Fest Hub from opening. Allow pop-ups for this site, then click the bookmark again.');return}const say=m=>{if(!w.closed)w.postMessage(m,O)};const send=()=>{if(since!==null&&data&&!sent&&w){sent=true;w.postMessage(data,O)}};`
    + `const h=e=>{if(e.origin!==O)return;if(e.data&&e.data.type==='ff-since'&&since===null){since=e.data;gotSince(e.data);send()}if(e.data&&e.data.type==='ff-done'){document.title='PonchoPay Sync done: '+e.data.payments+' payments';removeEventListener('message',h)}if(e.data&&e.data.type==='ff-error')document.title='PonchoPay Sync failed: '+e.data.message};addEventListener('message',h);`
    + `const all=async(p,from,key,step)=>{const out=[];for(let o=0;;o+=100){const r=await fetch(p+(p.includes('?')?'&':'?')+'limit=100&offset='+o);if(!r.ok)throw new Error(p+' '+r.status);const j=await r.json();const res=j.results||[];out.push(...res);document.title='PonchoPay Sync '+out.length;if(w.closed)throw new Error('the Fun Fest Hub window was closed');say({type:'ff-progress',step,read:out.length,total:j.total,oldest:res.length?res[res.length-1][key]:null});if(out.length>=j.total||!res.length)break;`
    + `if(from){const d=res.map(x=>Date.parse(x[key])).filter(n=>n===n);const desc=d.every((n,i)=>!i||n<=d[i-1]);if(desc&&d.length&&d[d.length-1]<Date.parse(from))break}}return out};`
    + `try{const s=(await sinceP)||{};since=s;const payments=await all('/api/payment/search?guaranteed=true',s.payments,'createdDate','payments');const payouts=await all('/api/payout/search',s.payouts,'bookingDate','payouts');data={type:'ff-ponchopay',v:2,payments,payouts,partial:!!(s.payments||s.payouts)};send()}`
    + `catch(e){document.title='PonchoPay Sync failed: '+e.message;say({type:'ff-stop',message:e.message});console.error(e)}})()`;
  return 'javascript:' + encodeURIComponent(code);
}

// ── Data sources (shown on Admin › Setup › Connections) ──────────────────

let sourcesSettings = {};
/** Admin › Setup › Connections › Data sources, in order: WordPress (orders), PonchoPay, Registers (head office), bank statements, with their update buttons. */
export async function dataSourcesHtml(extra = {}) {   // extra: { wordpress, ponchopay, registers, sync }: folded parts (login, key), the Registers row and the extension's (connections.js)
  const count = (t, q = x => x) => q(sb.from(t).select('*', { count: 'exact', head: true })).then(r => r.count || 0);
  const { data: settings } = await sb.from('recon_settings').select('*').maybeSingle();
  sourcesSettings = settings || {};
  const from = sourcesSettings.start_date || '2026-01-01';
  const [orders, payments, payouts, bank, last, wpSaved] = await Promise.all([
    count('recon_orders', q => q.gte('created_at', from)), count('pp_payments'), count('pp_payouts'), count('bank_tx'),
    sb.from('bank_tx').select('date').order('date', { ascending: false }).limit(1).then(r => r.data?.[0]?.date || null),
    sb.rpc('recon_wp_login_saved').then(r => r.data),
  ]);
  const data = { orders: { length: orders }, payments: { length: payments }, payouts: { length: payouts }, bank: { length: bank }, wpSaved };
  const res = { bankTo: last };
  const c = conn(), wp = CLUBS[defaultClub(Object.keys(CLUBS))]?.base;   // the WordPress admin of the club picked at the top
  const stale = d => !d || (Date.now() - new Date(d)) > 2 * 86400000, sub = html => (html ? `<tr class="ds-subrow"><td colspan="3">${html}</td></tr>` : '');
  return `
    <div class="card" id="dataSources">
      <div style="display:flex;gap:.6rem;align-items:center"><h2 style="margin:0;flex:1">Data sources and connections</h2><button type="button" class="link" data-connhelp="">❓ Help</button></div>
      <p class="small muted" style="margin-top:0">Where the app's orders, payments, bank lines and children's details come from, and the logins and keys it uses to fetch them.</p>
      <div class="table-wrap"><table>
        <tr><th>Source</th><th>Last updated</th><th></th></tr>
        <tr><td><b>${siteLink('WordPress', wp && `${wp}/wp-admin/`)}</b> orders<div class="small muted">${data.orders.length} orders from ${fmtD(settings.start_date)}, from the clubs' WooCommerce shops. Fetched automatically: ${esc(scheduleText(settings.woo_every_hours ?? 12, settings.woo_start_hour ?? 5))}.</div>
            ${settings.woo_last_error ? `<div class="msg bad small">${esc(settings.woo_last_error)}</div>` : ''}
            ${data.wpSaved ? '' : `<div class="msg warn small">The daily fetch needs the WordPress login. ${c.user && c.pass ? 'Use the one saved in this browser:' : 'Add it below.'}</div>`}</td>
          <td class="small ${stale(settings.woo_synced_at) ? 'bad' : ''}">${fmtWhen(settings.woo_synced_at)}</td>
          <td><div class="actions">${!data.wpSaved && c.user && c.pass ? '<button id="pmWp" class="primary">Save login for daily fetch</button>' : ''}
            ${data.wpSaved ? '<button id="pmOrders">🔄 Refresh orders</button>' : ''}</div><div id="pmOrdersMsg" class="small muted"></div></td></tr>
        ${sub(extra.wordpress)}
        <tr><td><b>${siteLink('PonchoPay', `${PP_ORIGIN}/provider/admin/payments`)}</b> payments and payouts<div class="small muted">${data.payments.length} payments, ${data.payouts.length} payouts.</div></td>
          <td id="ppAutoAt" data-at="${esc(settings.pp_synced_at || '')}" class="small ${stale(settings.pp_synced_at) ? 'bad' : ''}">${fmtWhen(settings.pp_synced_at)}</td>
          <td><div class="actions"><button type="button" id="ppAutoRun" hidden>Load now</button></div></td></tr>
        ${sub('<div id="ppAuto"></div>')}
        ${sub(extra.ponchopay)}
        ${extra.registers ? `<tr><td><b>${siteLink('Registers', extra.registers.url)}</b> (head office)<div class="small muted">${extra.registers.text}</div></td>
          <td id="hoAutoAt" data-at="${esc(extra.registers.last || '')}" class="small">${'last' in extra.registers ? fmtWhen(extra.registers.last) : ''}</td>
          <td><div class="actions">${extra.registers.buttons || ''}</div></td></tr>
        ${sub(extra.registers.help)}` : ''}
        ${extra.sync || ''}
        <tr><td><b>Bank statements</b> (CSV)<div class="small muted">${data.bank.length} transactions${res.bankTo ? `, up to ${fmtD(res.bankTo)}` : ''}. Folder: ${BANK_HINT}. Save each new bank CSV download there.</div>
            ${canPick() ? '' : '<div class="msg warn small">Reading the whole folder needs Chrome or Edge on the Mac. Here, use Upload CSV.</div>'}</td>
          <td class="small">${fmtWhen(settings.bank_synced_at)}</td>
          <td>${canPick() ? '<button id="pmBank">📂 Read bank statements</button> <button id="pmBankPick" class="small">Change folder</button> <button id="pmBankAll" class="small" title="Read every statement again, including ones read before">Re-read all</button> ' : ''}<button id="pmBankUp" class="small" title="Choose bank statement CSV files to read (works in any browser)">⬆️ Upload CSV</button><input type="file" id="pmBankFile" accept=".csv,text/csv" multiple hidden><div id="pmBankMsg" class="small">${esc(bankMsg)}</div></td></tr>
      </table></div>
    </div>`;
}

export function bindDataSources(redraw) {
  const $ = id => document.getElementById(id);
  const c = conn();
  const settings = sourcesSettings;
  const again = redraw;
  $('pmWp')?.addEventListener('click', async () => {
    const { error } = await sb.rpc('recon_set_wp_login', { p_user: c.user, p_pass: c.pass });
    if (error) toast(error.message); else { toast('Saved: orders will be fetched every morning ✓'); again(); }
  });
  $('pmOrders')?.addEventListener('click', async (ev) => {
    ev.currentTarget.disabled = true;
    try { const n = await refreshOrders(settings, m => { $('pmOrdersMsg').textContent = m; }); toast(`${n} orders updated ✓`); again(); }
    catch (e) { $('pmOrdersMsg').textContent = ''; toast(e.message, 8000); ev.currentTarget.disabled = false; }
  });
  bindAuto($('ppAuto'), $('ppAutoRun'), { job: 'pp', at: $('ppAutoAt') });
  const say = m => { bankMsg = m; $('pmBankMsg').textContent = m; };
  const bankGo = async (pick, all = false) => {
    if (pick && !(await pickBankRoot())) return say(bankMsg || 'No folder chosen.');
    say('Reading…');
    try {
      const r = await readBank(true, all);
      if (!r) {
        if (!pick) return bankGo(true, all);   // no folder yet, or Chrome forgot the permission: choose it
        return say('Chrome didn’t allow reading that folder. Click “Change folder” and choose it again, or use Upload CSV.');
      }
      say(r.files
        ? `Read ${r.files} new statement${r.files === 1 ? '' : 's'}: ${r.added} new transaction${r.added === 1 ? '' : 's'} ✓${r.skipped ? ` (${r.skipped} already read)` : ''}${r.bad.length ? `. Couldn’t read: ${r.bad.join('; ')}` : ''}`
        : r.bad.length ? `Couldn’t read: ${r.bad.join('; ')}` : `No new statements: all ${r.skipped} have been read already. Use “Re-read all” to read them again.`);
      again();
    } catch (e) { say(`Couldn’t read the statements: ${e.message}`); }
  };
  $('pmBankUp')?.addEventListener('click', () => $('pmBankFile').click());
  $('pmBankFile')?.addEventListener('change', async (ev) => {
    const files = [...ev.target.files]; ev.target.value = '';
    if (!files.length) return;
    say('Reading…');
    const lists = [], bad = [];
    for (const f of files) { try { lists.push(parseHsbcCsv(await f.text(), f.name)); } catch (e) { bad.push(e.message); } }
    try {
      const added = await saveBank(lists);
      say(`Read ${lists.length} file${lists.length === 1 ? '' : 's'}: ${added} new transaction${added === 1 ? '' : 's'} ✓${bad.length ? `. Couldn’t read: ${bad.join('; ')}` : ''}`);
      again();
    } catch (e) { say(`Couldn’t save: ${e.message}`); }
  });
  $('pmBank')?.addEventListener('click', () => bankGo(false));
  $('pmBankAll')?.addEventListener('click', () => bankGo(false, true));
  $('pmBankPick')?.addEventListener('click', () => bankGo(true));
}

// ── Page ──────────────────────────────────────────────────────

export async function tabPayments(ctx) {
  ctxRef = ctx;
  const { view } = ctx;
  view.innerHTML = '<p class="center muted">Loading payments…</p>';
  const { data: settings, error: se } = await sb.from('recon_settings').select('*').eq('id', 1).maybeSingle();
  if (se || !settings) {
    view.innerHTML = `<div class="card msg warn">${se && !/recon_settings|schema cache/i.test(se.message) ? esc(se.message)
      : 'Payments aren’t set up in the database yet: run <code>supabase/012_payments_recon.sql</code> in Supabase.'}</div>`;
    return;
  }
  const from = settings.start_date;
  let data;
  try {
    const [orders, payments, payouts, bank, overrides, wpSaved] = await Promise.all([
      selectAll('recon_orders', 'site,order_id,number,status,created_at,total,refunded,parent,email,children,payment_title,payment_method,booking_id,previous_booking', q => q.gte('created_at', from).order('created_at').order('site').order('order_id')),
      selectAll('pp_payments', 'uuid,reference,site,order_id,email,children,amount,created_at,completed_at,subsidies', q => q.gte('created_at', addDays(from, -60)).order('created_at').order('uuid')),
      selectAll('pp_payouts', 'id,reference,amount,booked_at,payment_ids', q => q.gte('booked_at', addDays(from, -10)).order('booked_at').order('id')),
      selectAll('bank_tx', 'id,date,type,description,amount,source', q => q.gte('date', addDays(from, -10)).order('date').order('id')),
      selectAll('recon_overrides', '*', q => q.order('site').order('order_id')),
      sb.rpc('recon_wp_login_saved').then(r => r.data),
    ]);
    // payments PonchoPay has told us about by webhook since the last bookmark sync
    const { data: events } = await sb.from('pp_events').select('payload,received_at').gte('received_at', addDays(from, -60)).order('received_at');
    payments.push(...paymentsFromEvents(events || [], payments));
    // older orders an admin flagged 'unpaid' (before the start date) stay on the list
    const flagged = overrides.filter(isFlagged);
    for (const site of new Set(flagged.map(o => o.site))) {
      const ids = flagged.filter(o => o.site === site).map(o => +o.order_id);
      const [{ data: old }, { data: oldPays }] = await Promise.all([
        sb.from('recon_orders').select('*').eq('site', site).in('order_id', ids),
        sb.from('pp_payments').select('uuid,reference,site,order_id,email,children,amount,created_at,completed_at,subsidies').eq('site', site).in('order_id', ids),
      ]);
      for (const o of old || []) if (!orders.some(x => x.site === o.site && +x.order_id === +o.order_id)) orders.push(o);
      for (const p of oldPays || []) if (!payments.some(x => x.uuid === p.uuid)) payments.push(p);
    }
    // changed bookings: load the earlier booking(s) they replaced (even before the start date), with their
    // payments and the bank statements from then, so the payment carries over to the new order
    const PAY_COLS = 'uuid,reference,site,order_id,email,children,amount,created_at,completed_at,subsidies';
    for (let hop = 0; hop < 5; hop++) {
      const have = new Set(orders.map(o => `${o.site}|${o.booking_id}`));
      const missing = orders.filter(o => o.previous_booking && !have.has(`${o.site}|${o.previous_booking}`));
      if (!missing.length) break;
      let added = 0;
      for (const site of new Set(missing.map(o => o.site))) {
        const ids = [...new Set(missing.filter(o => o.site === site).map(o => o.previous_booking))];
        const { data: old } = await sb.from('recon_orders').select('*').eq('site', site).in('booking_id', ids);
        for (const o of old || []) if (!orders.some(x => x.site === o.site && +x.order_id === +o.order_id)) { orders.push(o); added++; }
        const oldIds = (old || []).map(o => +o.order_id);
        if (oldIds.length) {
          const { data: oldPays } = await sb.from('pp_payments').select(PAY_COLS).eq('site', site).in('order_id', oldIds);
          for (const p of oldPays || []) if (!payments.some(x => x.uuid === p.uuid)) payments.push(p);
        }
      }
      if (!added) break;
    }
    const earliest = payments.reduce((m, p) => (String(p.created_at) < m ? String(p.created_at) : m), addDays(from, -10)).slice(0, 10);
    if (earliest < addDays(from, -10)) {
      const older = await selectAll('bank_tx', 'id,date,type,description,amount,source', q => q.gte('date', addDays(earliest, -10)).lt('date', addDays(from, -10)).order('date').order('id'));
      bank.push(...older);
    }
    // bank payments linked by hand to an older order: load them too, however old
    const haveTx = new Set(bank.map(t => t.id));
    const linkedIds = [...new Set(overrides.flatMap(o => linkInfo(o)?.credits || []))].filter(id => !haveTx.has(id));
    for (let i = 0; i < linkedIds.length; i += 150) {
      const { data: tx } = await sb.from('bank_tx').select('id,date,type,description,amount,source').in('id', linkedIds.slice(i, i + 150));
      bank.push(...(tx || []));
    }
    data = { orders: orders.map(o => ({ ...o, total: +o.total, refunded: +o.refunded })), payments: payments.map(p => ({ ...p, amount: +p.amount })),
      payouts: payouts.map(p => ({ ...p, amount: +p.amount })), bank: bank.map(t => ({ ...t, amount: +t.amount })), overrides, wpSaved };
    // credit given to parents (Payments › Credits); [] until migration 030 is run
    const cr = await loadCredits();
    data.credits = cr.entries; data.creditsError = cr.error;
    data.creditUses = creditUses(cr.entries);
    // Bright Horizons AutoPay reports (Payments › AutoPay); [] until migration 035 is run
    const ap = await loadAutopay();
    data.autopayLines = ap.lines; data.autopayError = ap.error;
    data.autopay = autopayUses(ap.lines);
    data.send = await loadSendRequests().catch(() => new Map());   // SEND bookings (children who may need extra support)
  } catch (e) { view.innerHTML = `<div class="card msg bad">${esc(e.message)}</div>`; return; }

  const res = reconcile(data, { from, graceDays: settings.grace_days, autopayUnlinked: (data.autopayLines || []).filter(l => l.order_id == null).reduce((a, l) => { const k = /computershare/i.test(l.provider || '') ? 'computershare' : 'brighthorizons'; a[k] = (a[k] || 0) + l.amount; return a; }, {}) });
  render(view, settings, data, res);

  // read the bank folder automatically when Chrome still has permission
  const root = canPick() ? await getBankRoot() : null;
  if (root && !tabPayments.autoBank && (await root.queryPermission({ mode: 'read' })) === 'granted') {
    tabPayments.autoBank = true;
    try { const r = await readBank(false); if (r?.added) { toast(`Bank statements read: ${r.added} new transaction${r.added === 1 ? '' : 's'}`); tabPayments(ctx); } } catch (e) { toast(e.message); }
  }
}

/** The reconcile() totals for one club's orders (the same sums as shared/recon.js). */
export function clubTotals(rows, site) {
  const pounds = n => Math.round(n * 100) / 100;
  const sum = (list, f) => pounds(list.reduce((a, x) => a + f(x), 0));
  const due = rows.filter(r => (!site || r.order.site === site) && !['refunded', 'notdue', 'staff', 'closed'].includes(r.status));
  const owed = due.filter(r => r.status === 'missing' || r.status === 'part');
  return { orders: due.length, expected: sum(due, r => r.due), received: sum(due, r => Math.min(r.received, r.due)), transit: sum(due, r => r.transit),
    fees: sum(due, r => r.fees), missing: owed.length, missingAmount: sum(owed, r => r.due - r.received - r.credit - r.transit), credit: sum(due, r => r.credit),
    pending: due.filter(r => r.status === 'pending').length };
}

function render(view, settings, data, res) {
  // Only the club picked in the header (the bank account and PonchoPay are shared, so matching still uses every club)
  filter.site = defaultClub(Object.keys(SITES));
  const site = filter.site;
  const ONE = site ? { [site]: SITES[site] } : SITES;
  res = { ...res, rows: res.rows.filter(r => !site || r.order.site === site), unmatchedPayments: res.unmatchedPayments.filter(p => !site || p.site === site) };
  const t = clubTotals(res.rows, site);
  const c = conn();
  const counts = {}; for (const r of res.rows) counts[r.status] = (counts[r.status] || 0) + 1;
  const problems = r => ['missing', 'part'].includes(r.status);
  const creditList = balances(data.credits || []);
  const owing = r => ['missing', 'part', 'pending'].includes(r.status);
  const hasCredit = r => creditForOrder(r.order, creditList);   // by the parent's email, or their name
  const givenFor = r => creditGivenForOrder(data.credits || [], r.order.site, r.order.order_id);   // credit given for this (cancelled) order
  const toCheck = (data.credits || []).filter(e => e.review).length;
  // admin notes per order: kept in recon_overrides as site 'note:<club>' (separate from the paid / linked status)
  const notes = new Map((data.overrides || []).filter(o => String(o.site).startsWith('note:')).map(o => [`${o.site.slice(5)}|${o.order_id}`, o]));
  const noteOf = r => notes.get(`${r.order.site}|${r.order.order_id}`)?.note || '';
  const exp = loadExport();
  const expCheck = exp ? checkExport(exp, res) : [];
  const notInBankRefs = new Set(expCheck.filter(x => x.found && !x.inBank).map(x => x.reference));
  const hl = r => r.subs.some(s => notInBankRefs.has(s.reference));
  const expOutside = expCheck.filter(x => !x.found);
  const q = filter.q.trim().toLowerCase();
  const rows = res.rows.filter(r => (!filter.site || r.order.site === filter.site)
    && (filter.status === 'all' ? true : filter.status === 'problems' ? problems(r) : filter.status === 'export' ? hl(r) : filter.status === 'paid' ? ['paid', 'staff', 'credit'].includes(r.status) : r.status === filter.status)
    && (!q || [r.order.number, r.order.parent, r.order.email, r.order.children, noteOf(r), ...r.payments.map(p => p.reference)].join(' ').toLowerCase().includes(q)));
  if (filter.status === 'all') rows.sort((a, b) => (+b.order.number || 0) - (+a.order.number || 0) || a.order.site.localeCompare(b.order.site));   // All: newest order number first
  const stale = d => !d || (Date.now() - new Date(d)) > 2 * 86400000;
  const orderLink = o => `${CLUBS[o.site]?.base || ''}/wp-admin/admin.php?page=wc-orders&action=edit&id=${o.order_id}`;
  const paidBy = r => [
    ...r.subs.map(s => {
      const bank = s.credits?.[0]?.credit;
      const how = s.scheme === 'card' ? (s.payout ? `${esc(s.payout.reference)} ${s.payout.bank ? '→ bank ' + fmtD(s.payout.bank.date) : '(not in bank yet)'}` : 'not paid out yet')
        : bank ? `bank ${fmtD(bank.date)}${s.credits.length > 1 ? ` +${s.credits.length - 1}` : ''}${forwarderFor(bank.description) ? ` (via ${esc(forwarderFor(bank.description).match.trim())})` : ''}` : (s.inBank ? 'PonchoPay says paid, not found in bank' : 'not received');
      return `<div><span class="pill ${s.state === 'received' ? 'ok' : s.state === 'refunded' ? 'muted' : s.state === 'paidout' ? 'info' : 'warn'}">${esc(SCHEME[s.scheme] || s.scheme)} ${gbp(s.net)}</span> <b>${ppRefLink(s.reference, s.ppUuid)}</b> <span class="muted">${esc(s.childRef || s.provider || '')}</span> ${how}</div>`;
    }),
    ...(r.from.length ? [`<div class="muted">Paid on the earlier booking ${r.from.map(o => '#' + esc(o.number)).join(', ')} (changed booking)</div>`] : []),
    ...r.direct.map(u => `<div><span class="pill ok">${u.linked ? 'Linked by hand' : 'Bank transfer'} ${gbp(u.amount)}</span> ${fmtD(u.credit.date)} <span class="muted">${esc(u.credit.description)}</span></div>`),
    ...(r.credit ? [`<div><span class="pill ok">Parent's credit ${gbp(r.credit)}</span></div>`] : []),
    ...(r.autopay ? [`<div><span class="pill ok">Bright Horizons AutoPay ${gbp(r.autopay)}</span> <span class="muted">(Payments › AutoPay)</span></div>`] : []),
    ...(r.payments.length || r.direct.length || r.credit || r.autopay ? [] : [`<span class="muted">${esc(r.order.payment_title || 'No payment found')}</span>`]),
  ].join('');
  const statusPill = r => { const note = r.link ? r.link.text : r.override?.note; return `<span class="pill ${STATUS[r.status].cls}">${STATUS[r.status].label}</span>${r.link ? '<div class="small muted">🔗 bank linked by hand</div>' : ''}${note ? `<div class="small muted">${esc(note)}</div>` : ''}`; };
  const usedBy = new Map();   // bank credit → the bookings it paid
  for (const r of res.rows) {
    const label = `${SITES[r.order.site] || r.order.site} #${r.order.number}`;
    for (const s of r.subs) for (const c of [...(s.credits || []).map(u => u.credit), s.payout?.bank].filter(Boolean)) usedBy.set(c.id, [...new Set([...(usedBy.get(c.id) || []), label])]);
    for (const u of r.direct) usedBy.set(u.credit.id, [...new Set([...(usedBy.get(u.credit.id) || []), label])]);
  }
  function bankResults(q) {
    const m = bankMatcher(q);
    if (!m) return '';
    const hits = data.bank.filter(m).sort((a, b) => b.date.localeCompare(a.date));
    if (!hits.length) return '<p class="muted">No bank transactions match.</p>';
    const total = hits.reduce((a, t) => a + t.amount, 0);
    return `<p class="small"><b>${hits.length}</b> transaction${hits.length === 1 ? '' : 's'} · total ${gbp(total)}</p>
      <div class="table-wrap"><table><tr><th>Date</th><th>Description</th><th>Amount</th><th>Matched to</th></tr>
      ${hits.slice(0, 300).map(t => `<tr><td class="small" style="white-space:nowrap">${fmtD(t.date)}</td><td class="small">${esc(t.description)}</td>
        <td style="white-space:nowrap${t.amount < 0 ? ';color:#be123c' : ''}">${gbp(t.amount)}</td>
        <td class="small">${(usedBy.get(t.id) || []).map(esc).join(', ') || (t.amount > 0 ? '<span class="muted">not matched</span>' : '')}</td></tr>`).join('')}
      </table></div>${hits.length > 300 ? '<p class="small muted">Showing the latest 300.</p>' : ''}`;
  }
  const FILTERS = [['problems', `Missing / part paid (${(counts.missing || 0) + (counts.part || 0)})`], ['pending', `Waiting (${counts.pending || 0})`], ['transit', `In transit (${counts.transit || 0})`],
    ...(exp ? [['export', `⚠️ Not in bank, from export (${res.rows.filter(hl).length})`]] : []),
    ['paid', `Paid (${(counts.paid || 0) + (counts.staff || 0) + (counts.credit || 0)})`], ['manual', `Marked paid (${counts.manual || 0})`], ...(counts.closed ? [['closed', `Closed (${counts.closed})`]] : []), ['all', `All (${res.rows.length})`]];

  const viewTabs = `<div class="subtabs" style="margin-bottom:.6rem"><button data-pv="orders" class="${filter.view === 'orders' ? 'active' : ''}">Orders</button>
      <button data-pv="credits" class="${filter.view === 'credits' ? 'active' : ''}">Credits${toCheck ? ` <span class="pill warn">${toCheck} to check</span>` : ''}</button>
      <button data-pv="autopay" class="${filter.view === 'autopay' ? 'active' : ''}">AutoPay</button></div>`;
  if (filter.view === 'autopay') {
    view.innerHTML = `<div class="card"><h2>Payments</h2>${viewTabs}<h3 style="margin-top:0">Bright Horizons AutoPay reports</h3>
      ${data.autopayError ? `<div class="msg warn">${/autopay_lines|schema cache/i.test(data.autopayError.message) ? 'AutoPay reports aren’t set up in the database yet: run <code>supabase/035_autopay_reports.sql</code> in Supabase.' : esc(data.autopayError.message)}</div>` : '<div id="pmAutopay"></div>'}</div>`;
    view.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { filter.view = b.dataset.pv; render(view, settings, data, res); });
    const box = view.querySelector('#pmAutopay');
    if (box) autopayCard({ box, dlg: ctxRef.dlg, lines: (data.autopayLines || []).filter(l => !site || l.site === site), bank: data.bank, sites: ONE, again: () => tabPayments(ctxRef) });
    return;
  }
  if (filter.view === 'credits') {
    view.innerHTML = `<div class="card"><h2>Payments</h2>${viewTabs}<h3 style="margin-top:0">Credit given to parents</h3>
      ${data.creditsError ? `<div class="msg warn">${/parent_credits|schema cache/i.test(data.creditsError.message) ? 'Credits aren’t set up in the database yet: run <code>supabase/030_parent_credits.sql</code> in Supabase.' : esc(data.creditsError.message)}</div>` : '<div id="pmCredits"></div>'}</div>`;
    view.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { filter.view = b.dataset.pv; render(view, settings, data, res); });
    const box = view.querySelector('#pmCredits');
    if (box) creditsCard({ box, dlg: ctxRef.dlg, me: ctxRef.me, entries: data.credits, orders: data.orders, settings, sites: ONE, again: () => tabPayments(ctxRef) });
    return;
  }

  view.innerHTML = `
    <div class="card">
      <h2>Payments</h2>
      ${viewTabs}
      <div class="stats">
        <div class="stat"><div class="v">${gbp(t.expected)}</div><div class="k">Expected (${t.orders} orders)</div></div>
        <div class="stat"><div class="v">${gbp(t.received)}</div><div class="k">Received in bank</div></div>
        <div class="stat"><div class="v">${gbp(t.transit)}</div><div class="k">Paid out, not in bank yet</div></div>
        <div class="stat"><div class="v" style="color:#be123c">${t.missing}</div><div class="k">Missing · ${gbp(t.missingAmount)} outstanding</div></div>
        <div class="stat"><div class="v">${gbp(t.fees)}</div><div class="k">PonchoPay card fees</div></div>
      </div>
      <div class="toolbar">
        <label>From<input type="date" id="pmFrom" value="${esc(settings.start_date)}"></label>
        <label title="Orders up to and including this number are closed: they don't count in the totals">Reset up to #<span class="daynav">${Object.entries(ONE).map(([k, l]) => `<input type="number" class="pmClosed" data-site="${k}" value="${esc(String(closedUpTo(data.overrides)[k] || ''))}" placeholder="${esc(l)}" title="${esc(l)}" style="width:6.5em">`).join('')}</span></label>
        <label title="Put an older order (before the start date or the reset) back on the list as unpaid, then use 🔗 Link bank for any part payments">Flag unpaid #<span class="daynav"><select id="pmOldSite" hidden>${Object.entries(ONE).map(([k, l]) => `<option value="${k}" ${filter.site === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input type="number" id="pmOldNo" placeholder="order" style="width:6.5em"><button id="pmOld" class="small">Flag</button></span></label>
        <label>Search<input id="pmQ" value="${esc(filter.q)}" placeholder="order, PP- ref, parent, child"></label>
        <button id="pmCsv">⬇️ CSV</button>
        <button id="pmExp" title="Upload a PonchoPay payments export to see which of its payments aren’t in the bank">📄 Check PonchoPay export</button>
        <input type="file" id="pmExpFile" accept=".csv,text/csv" hidden>
      </div>
      ${exp ? `<div class="msg warn small">PonchoPay export <b>${esc(exp.name)}</b> (${expCheck.length} payments): <b>${expCheck.filter(x => x.inBank).length}</b> found in the bank,
        <b>${notInBankRefs.size}</b> not in the bank (highlighted below)${expOutside.length ? `, ${expOutside.length} not in this list (before ${fmtD(settings.start_date)} or no order)` : ''}.
        <button class="small" id="pmExpShow">Show not in bank</button> <button class="small" id="pmExpClear">Clear</button>
        ${expOutside.length ? `<details><summary>Not in this list (${expOutside.length})</summary>${expOutside.map(x => `${esc(x.reference)} · ${esc(x.location)} · ${fmtD(x.created)} · ${gbp(x.amount)} · ${esc(x.method)} · ${esc(x.email)}`).join('<br>')}</details>` : ''}</div>` : ''}
      <div class="subtabs">${FILTERS.map(([k, l]) => `<button data-pf="${k}" class="${filter.status === k ? 'active' : ''}">${l}</button>`).join('')}</div>
      ${rows.length ? `<div class="table-wrap"><table>
        <tr><th>Order</th><th>Date</th><th>Parent / child</th><th>Email</th><th>Due</th><th>Received</th><th>Paid by</th><th>Status</th><th>Notes</th><th></th></tr>
        ${rows.slice(0, 500).map(r => `<tr${hl(r) ? ' class="hl-export" title="In the PonchoPay export, not found in the bank"' : ''}>
          <td><a href="${esc(orderLink(r.order))}" target="_blank" rel="noopener">#${esc(r.order.number)}</a><div class="small muted">${esc(SITES[r.order.site] || r.order.site)}</div></td>
          <td class="small" style="white-space:nowrap">${fmtD(r.order.created_at)}</td>
          <td class="small">${esc(r.order.parent || '')} ${sendButton(data.send?.get(`${r.order.site}|${r.order.number}`) || (data.send && String(r.order.children || '').split(',').map(c => forChild(data.send.values(), r.order.email, c)).find(Boolean)))}${r.order.children ? `<div class="muted">${esc(r.order.children)}</div>` : ''}
            ${owing(r) && hasCredit(r) ? `<div><span class="pill info" title="Credit the parent has with us (Payments › Credits)">Credit: ${esc(creditText(hasCredit(r)))}</span></div>` : ''}
            ${givenFor(r) ? `<div><span class="pill warn" title="Credit given for this order (Payments › Credits)">Credit given: ${esc(creditText(givenFor(r)))}</span></div>` : ''}</td>
          <td class="small">${r.order.email ? `<a href="mailto:${esc(r.order.email)}">${esc(r.order.email)}</a>` : ''}</td>
          <td>${gbp(r.due)}${r.order.refunded ? `<div class="small muted">refunded ${gbp(r.order.refunded)}</div>` : ''}</td>
          <td>${gbp(r.received)}</td>
          <td class="small">${paidBy(r)}</td>
          <td>${statusPill(r)}</td>
          <td><textarea class="pmNote" rows="2" data-note="${r.order.site}|${r.order.order_id}" placeholder="Add a note…">${esc(noteOf(r))}</textarea>
            ${notes.get(`${r.order.site}|${r.order.order_id}`)?.set_at ? `<div class="small muted">${fmtD(notes.get(`${r.order.site}|${r.order.order_id}`).set_at)}</div>` : ''}</td>
          <td><div class="actions">${canChase(r) ? `<button class="small${chased(noteOf(r)).count || r.status === 'pending' ? '' : ' primary'}" data-chase="${r.order.site}|${r.order.order_id}" title="Email the parent a polite payment reminder (you check it first)">✉ ${chased(noteOf(r)).count ? 'Remind again' : 'Remind parent'}</button>` : ''}
            ${['staff'].includes(r.status) || data.creditsError ? '' : `<button class="small" data-givecredit="${r.order.site}|${r.order.order_id}" title="The parent cancelled: give them credit for this order">💷 Give credit</button>`}
            ${r.credit ? `<button class="small" data-uncredit="${r.order.site}|${r.order.order_id}" title="Give the credit back to the parent">Undo credit</button>` : ''}
            ${owing(r) && hasCredit(r) ? `<button class="small primary" data-usecredit="${r.order.site}|${r.order.order_id}" title="Take the order's cost off the parent's credit (${esc(creditText(hasCredit(r)))})">Apply credit</button>` : ''}
            ${r.status === 'manual' ? `<button class="small" data-undo="${r.order.site}|${r.order.order_id}">Undo</button>`
            : ['missing', 'part', 'pending', 'transit'].includes(r.status) && !r.link ? `<button class="small" data-mark="${r.order.site}|${r.order.order_id}">Mark paid</button>` : ''}
            ${['staff', 'notdue'].includes(r.status) ? '' : `<button class="small" data-link="${r.order.site}|${r.order.order_id}" title="Choose the bank payments for this order">🔗 ${r.link ? 'Change link' : 'Link bank'}</button>`}</div></td>
        </tr>`).join('')}
      </table></div>${rows.length > 500 ? `<p class="small muted">Showing the first 500 of ${rows.length}: narrow the search, or download the CSV.</p>` : ''}`
      : `<p>${filter.status === 'problems' ? '✅ Nothing missing.' : 'No orders here.'}</p>`}
      <p class="small muted">${STATUS.missing.label} = no payment found ${settings.grace_days} days after the order. Bank statements loaded: ${res.bankFrom ? `${fmtD(res.bankFrom)} to ${fmtD(res.bankTo)}` : 'none'}.
        Card payments go to the bank in PonchoPay’s daily payouts; Tax-Free Childcare and vouchers are paid to the bank directly${FORWARDERS.length ? ` (${FORWARDERS.map(f => `${esc(SITES[f.site] || f.site)}’s also via ${esc(f.match.trim())}`).join('; ')})` : ''}.</p>
    </div>

    <div class="card">
      <h2>Bank transactions</h2>
      <p class="small muted">The bank statements are shared by all your clubs, so every transaction is listed here.</p>
      <div class="toolbar">
        <label>Search<input id="pmBankQ" value="${esc(filter.bank)}" placeholder="e.g. WIG, SWIG*, NATIONAL*HUT, 40.00"></label>
      </div>
      <div id="pmBankRes">${bankResults(filter.bank)}</div>
      <p class="small muted">Text matches anywhere in the description. <b>*</b> = any characters, <b>?</b> = one character. A number also matches the amount.</p>
    </div>

    ${res.unmatchedBank.length || res.unmatchedPayments.length || res.dismissedCredits.length ? `<div class="card">
      <h2>Not matched to a booking</h2>
      ${res.unmatchedBank.length ? `<h3>Bank credits (${res.unmatchedBank.length})</h3><div class="table-wrap"><table>
        <tr><th>Date</th><th>From</th><th>Amount</th><th>Not yet allocated</th><th></th></tr>
        ${res.unmatchedBank.map(cr => `<tr><td class="small">${fmtD(cr.date)}</td><td class="small">${esc(cr.description)}</td><td>${gbp(cr.amount)}</td><td>${gbp(cr.left)}</td>
          <td><button class="small" data-dismiss="${esc(cr.id)}" title="Take this off the list (it stays in the bank data)">Remove</button></td></tr>`).join('')}
      </table></div>` : ''}
      ${res.dismissedCredits.length ? `<details><summary class="small">Removed from this list (${res.dismissedCredits.length})</summary>
        <div class="table-wrap"><table>${res.dismissedCredits.map(cr => `<tr><td class="small">${fmtD(cr.date)}</td><td class="small">${esc(cr.description)}</td><td>${gbp(cr.amount)}</td>
          <td><button class="small" data-restore="${esc(cr.id)}">Put back</button></td></tr>`).join('')}</table></div></details>` : ''}
      ${res.unmatchedPayments.length ? `<h3>PonchoPay payments with no order here (${res.unmatchedPayments.length})</h3>
        <p class="small muted">Their WooCommerce order isn’t in the list: refresh orders, or the order is before ${fmtD(settings.start_date)}.</p>
        <div class="table-wrap"><table><tr><th>Reference</th><th>Club / order</th><th>Date</th><th>Parent</th><th>Amount</th></tr>
        ${res.unmatchedPayments.slice(0, 100).map(p => `<tr><td class="small">${ppRefLink(p.reference, p.uuid)}</td><td class="small">${esc(SITES[p.site] || p.site)} #${esc(p.order_id)}</td><td class="small">${fmtD(p.created_at)}</td><td class="small">${esc(p.email || '')}</td><td>${gbp(p.amount)}</td></tr>`).join('')}
        </table></div>` : ''}
      ${res.otherCredits.length ? `<details><summary class="small">Other money in (${res.otherCredits.length}): not booking payments, or a transfer that couldn’t be matched</summary>
        <div class="table-wrap"><table>${res.otherCredits.map(cr => `<tr><td class="small">${fmtD(cr.date)}</td><td class="small">${esc(cr.description)}</td><td>${gbp(cr.amount)}</td></tr>`).join('')}</table></div></details>` : ''}
    </div>` : ''}

    <p class="small muted">Orders, PonchoPay and bank statements are updated on <b>Setup › Connections › Data sources</b> (and <b>Status</b> shows if any need attention).</p>`;

  const again = () => tabPayments(ctxRef);
  const $ = id => document.getElementById(id);
  view.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { filter.status = b.dataset.pf; render(view, settings, data, res); });
  view.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { filter.view = b.dataset.pv; render(view, settings, data, res); });
  const rowOf = key => res.rows.find(x => `${x.order.site}|${x.order.order_id}` === key);
  view.querySelectorAll('[data-usecredit]').forEach(b => b.onclick = () => useCreditDialog({ dlg: ctxRef.dlg, me: ctxRef.me, entries: data.credits, settings, sites: SITES, again: () => tabPayments(ctxRef) }, rowOf(b.dataset.usecredit)));
  view.querySelectorAll('[data-givecredit]').forEach(b => b.onclick = () => giveCreditForOrder({ dlg: ctxRef.dlg, me: ctxRef.me, orders: data.orders, again: () => tabPayments(ctxRef) }, rowOf(b.dataset.givecredit)));
  view.querySelectorAll('[data-uncredit]').forEach(b => b.onclick = () => undoCredit(rowOf(b.dataset.uncredit), () => tabPayments(ctxRef)));
  if (data.send?.size) bindSendButtons(view, ctxRef.dlg, data.send, () => tabPayments(ctxRef));
  $('pmOld').onclick = async () => {
    const site = $('pmOldSite').value, num = $('pmOldNo').value.trim();
    if (!num) return;
    const { data: o, error } = await sb.from('recon_orders').select('order_id').eq('site', site).eq('number', num).maybeSingle();
    if (error || !o) return toast(error?.message || `${SITES[site]} order #${num} isn’t in the orders list`);
    const cur = data.overrides.find(x => x.site === site && +x.order_id === +o.order_id);
    const li = linkInfo(cur);
    const row = li ? { site, order_id: +o.order_id, status: 'linked', note: JSON.stringify({ credits: li.credits, text: li.text, owed: true }) }
      : { site, order_id: +o.order_id, status: 'unpaid', note: null };
    const { error: e2 } = await sb.from('recon_overrides').upsert({ ...row, set_by: ctxRef.me?.id || null, set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' });
    if (e2) return toast(e2.message);
    toast(`${SITES[site]} #${num} flagged unpaid`);
    filter.q = num; again();
  };
  $('pmQ').onchange = () => { filter.q = $('pmQ').value; render(view, settings, data, res); };
  view.querySelectorAll('.pmClosed').forEach(i => i.onchange = async () => {
    const cut = closedUpTo(data.overrides);
    const v = parseInt(i.value, 10);
    if (v > 0) cut[i.dataset.site] = v; else delete cut[i.dataset.site];
    const { error } = await sb.from('recon_overrides').upsert({ ...CLOSED_KEY, status: 'closed', note: JSON.stringify(cut), set_by: ctxRef.me?.id || null, set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' });
    if (error) toast(error.message); else { toast(`Totals reset: ${Object.entries(cut).map(([k, n]) => `${SITES[k]} up to #${n}`).join(', ') || 'none'}`); again(); }
  });
  $('pmFrom').onchange = async () => {
    const { error } = await sb.from('recon_settings').update({ start_date: $('pmFrom').value || '2026-01-01' }).eq('id', 1);
    if (error) toast(error.message); else again();
  };
  $('pmExp').onclick = () => $('pmExpFile').click();
  $('pmExpFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const x = parsePonchoExport(await f.text(), f.name);
      if (!x.payments.length) throw new Error('No PonchoPay payments (PP-…) in that file.');
      localStorage.setItem(PP_EXPORT_KEY_(), JSON.stringify(x));
      filter.status = 'export'; render(view, settings, data, res);
    } catch (err) { toast(err.message); }
  };
  $('pmExpShow')?.addEventListener('click', () => { filter.status = 'export'; render(view, settings, data, res); });
  $('pmExpClear')?.addEventListener('click', () => { localStorage.removeItem(PP_EXPORT_KEY_()); if (filter.status === 'export') filter.status = 'problems'; render(view, settings, data, res); });
  let bankTimer;
  $('pmBankQ').oninput = () => { clearTimeout(bankTimer); bankTimer = setTimeout(() => { filter.bank = $('pmBankQ').value; $('pmBankRes').innerHTML = bankResults(filter.bank); }, 200); };
  const saveNote = async (site, id, text) => {
    const row = { site: 'note:' + site, order_id: +id, status: 'note', note: text, set_at: new Date().toISOString() };
    const { error } = text
      ? await sb.from('recon_overrides').upsert({ ...row, set_by: ctxRef.me?.id || null }, { onConflict: 'org_id,site,order_id' })
      : await sb.from('recon_overrides').delete().eq('site', row.site).eq('order_id', +id);
    if (error) throw new Error(error.message);
    if (text) notes.set(`${site}|${id}`, row); else notes.delete(`${site}|${id}`);
    data.overrides = [...data.overrides.filter(x => !(x.site === row.site && +x.order_id === +id)), ...(text ? [row] : [])];
  };
  view.querySelectorAll('[data-note]').forEach(t => t.onchange = async () => {
    const [site, id] = t.dataset.note.split('|'), text = t.value.trim();
    try { await saveNote(site, id, text); toast(text ? 'Note saved' : 'Note removed'); } catch (e) { toast(e.message); }
  });
  view.querySelectorAll('[data-chase]').forEach(b => b.onclick = () => chaseDialog(rowOf(b.dataset.chase), {
    note: () => noteOf(rowOf(b.dataset.chase)), bankTo: res.bankTo,
    sent: async (day, amount) => { const o = rowOf(b.dataset.chase).order; await saveNote(o.site, o.order_id, chaseNote(noteOf({ order: o }), day, amount)); render(view, settings, data, res); },
  }));
  $('pmCsv').onclick = () => download(`${fileBrand()}-payments-${new Date().toISOString().slice(0, 10)}.csv`, toCSV([
    ['Club', 'Order', 'PonchoPay reference', 'Order date', 'WooCommerce status', 'Parent', 'Email', 'Children', 'Due', 'Received', 'Parent credit', 'In transit', 'Card fees', 'Status', 'Paid by', 'Note', 'Admin notes'],
    ...rows.map(r => [SITES[r.order.site], r.order.number, r.payments.map(p => p.reference).join(', '), String(r.order.created_at).slice(0, 10), r.order.status, r.order.parent, r.order.email, r.order.children,
      r.due, r.received, r.credit, r.transit, r.fees, STATUS[r.status].label,
      [...r.subs.map(s => `${SCHEME[s.scheme] || s.scheme} ${s.net} ${s.state}${s.payout ? ' ' + s.payout.reference : ''}${s.credits?.[0] ? ' bank ' + s.credits[0].credit.date : ''}`), ...r.direct.map(u => `bank transfer ${u.amount} ${u.credit.date}`)].join('; '),
      (r.link ? r.link.text : r.override?.note) || '', noteOf(r)]),
  ]));
  const mark = async (key, undo) => {
    const [site, id] = key.split('|');
    if (undo) { await sb.from('recon_overrides').delete().eq('site', site).eq('order_id', +id); return again(); }
    const note = window.prompt(`Mark ${SITES[site]} order #${id} as paid. Note (e.g. "paid in cash 3 Mar"):`); // eslint-disable-line no-alert
    if (note === null) return;
    const { error } = await sb.from('recon_overrides').upsert({ site, order_id: +id, status: 'paid', note: note.trim() || null, set_by: ctxRef.me?.id || null, set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' });
    if (error) toast(error.message); else again();
  };
  view.querySelectorAll('[data-mark]').forEach(b => b.onclick = () => mark(b.dataset.mark, false));
  view.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => mark(b.dataset.undo, true));
  view.querySelectorAll('[data-link]').forEach(b => b.onclick = () => linkDialog(b.dataset.link));
  const setDismissed = async (id, on) => {
    const ids = new Set(dismissedIds(data.overrides));
    if (on) ids.add(id); else ids.delete(id);
    const { error } = await sb.from('recon_overrides').upsert({ ...DISMISS_KEY, status: 'dismissed', note: JSON.stringify({ dismissed: [...ids] }), set_by: ctxRef.me?.id || null, set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' });
    if (error) toast(error.message); else again();
  };
  view.querySelectorAll('[data-dismiss]').forEach(b => b.onclick = () => setDismissed(b.dataset.dismiss, true));
  view.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => setDismissed(b.dataset.restore, false));

  // Link bank payments to an order by hand (replaces the automatic matching for that order)
  function linkDialog(key) {
    const dlg = ctxRef.dlg;
    const r = res.rows.find(x => `${x.order.site}|${x.order.order_id}` === key);
    if (!dlg || !r) return;
    const label = `${SITES[r.order.site] || r.order.site} #${r.order.number}`;
    const chosen = new Set(r.link?.credits || []);
    const surname = String(r.order.parent || '').trim().split(/\s+/).at(-1) || '';
    const list = q => {
      const m = bankMatcher(q);
      const hits = data.bank.filter(t => t.amount > 0 && (chosen.has(t.id) || !m || m(t))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 150);
      return hits.length ? `<div class="table-wrap" style="max-height:320px;overflow:auto"><table>
        ${hits.map(t => { const other = (usedBy.get(t.id) || []).filter(x => x !== label); return `<tr>
          <td><input type="checkbox" data-cid="${esc(t.id)}" ${chosen.has(t.id) ? 'checked' : ''}></td>
          <td class="small" style="white-space:nowrap">${fmtD(t.date)}</td><td class="small">${esc(t.description)}</td><td>${gbp(t.amount)}</td>
          <td class="small ${other.length ? 'bad' : 'muted'}">${other.length ? 'now matched to ' + other.map(esc).join(', ') : ''}</td></tr>`; }).join('')}
      </table></div>` : '<p class="muted">No bank payments match.</p>';
    };
    const total = () => [...chosen].reduce((a, id) => a + (data.bank.find(t => t.id === id)?.amount || 0), 0);
    dlg.innerHTML = `<form method="dialog" class="card" style="min-width:min(720px,92vw)">
      <h2>🔗 Link bank payments to ${esc(label)}</h2>
      <p class="small">${esc(r.order.parent || '')}${r.order.children ? ' · ' + esc(r.order.children) : ''} · due <b>${gbp(r.due)}</b> · ${fmtD(r.order.created_at)}</p>
      <p class="small muted">The ticked payments count for this order only, and the automatic matching leaves this order alone.${r.override && !r.link ? ' This replaces its “Marked paid”.' : ''}</p>
      <label>Search bank<input id="lkQ" value="${esc(surname)}" placeholder="e.g. COMP VOUCHER, SWIG*, 172"></label>
      <div id="lkList">${list(surname)}</div>
      <p>Ticked: <b id="lkTotal">${gbp(total())}</b> of ${gbp(r.due)} due</p>
      <label>Note<input id="lkNote" value="${esc(r.link?.text || '')}" placeholder="e.g. Computershare remittance 18 Jun"></label>
      <div class="actions">
        <button value="save" class="primary" id="lkSave">Save</button>
        ${r.link ? '<button value="unlink" id="lkUnlink">Remove link</button>' : ''}
        <button value="cancel" formnovalidate>Cancel</button>
      </div></form>`;
    const wire = () => dlg.querySelectorAll('[data-cid]').forEach(c => c.onchange = () => {
      if (c.checked) chosen.add(c.dataset.cid); else chosen.delete(c.dataset.cid);
      dlg.querySelector('#lkTotal').textContent = gbp(total());
    });
    wire();
    let t;
    dlg.querySelector('#lkQ').oninput = e => { clearTimeout(t); t = setTimeout(() => { dlg.querySelector('#lkList').innerHTML = list(e.target.value); wire(); }, 200); };
    const [site, id] = key.split('|');
    dlg.querySelector('#lkSave').onclick = async ev => {
      ev.preventDefault();
      const text = dlg.querySelector('#lkNote').value.trim();
      const { error } = chosen.size
        ? await sb.from('recon_overrides').upsert({ site, order_id: +id, status: 'linked', note: JSON.stringify({ credits: [...chosen], text, ...(isFlagged(r.override) ? { owed: true } : {}) }), set_by: ctxRef.me?.id || null, set_at: new Date().toISOString() }, { onConflict: 'org_id,site,order_id' })
        : await sb.from('recon_overrides').delete().eq('site', site).eq('order_id', +id).eq('status', 'linked');
      if (error) return toast(error.message);
      dlg.close(); toast(chosen.size ? `Linked ${chosen.size} bank payment${chosen.size === 1 ? '' : 's'} to ${label}` : 'Link removed'); again();
    };
    dlg.querySelector('#lkUnlink')?.addEventListener('click', async ev => {
      ev.preventDefault();
      const { error } = await sb.from('recon_overrides').delete().eq('site', site).eq('order_id', +id).eq('status', 'linked');
      if (error) return toast(error.message);
      dlg.close(); toast('Link removed'); again();
    });
    dlg.showModal();
  }
}

/** ✉ Remind parent: the "Payment reminder" email (Setup › Email › Templates) filled in from the order, checked before it's sent from the
 *  club's sender. Each one sent is added to the order's note. */
async function chaseDialog(r, { note, bankTo, sent }) {
  const dlg = ctxRef.dlg, o = r.order, c = clubsLoaded.find(x => x.slug === o.site) || {}, from = (CLUBS[o.site]?.sendFrom || '').trim() || defaultSender();
  const { data: lines } = await sb.from('booking_lines').select('day,child,child_id,slot,refunded').eq('site', o.site).eq('order_id', +o.order_id);
  const vars = chaseVars(r, lines || []), mail = renderTemplate('payment_reminder', vars, o.site), subject = mail.subject, text = mail.text.replace(/\n{3,}/g, '\n\n'), before = chased(note());
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }), old = !bankTo || addDays(bankTo, 2) < today;
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)">
    <h2>Payment reminder: order #${esc(o.number)}</h2>
    <p class="small muted">${esc(o.parent || 'Parent')} · ${esc(vars.amount)} outstanding of ${esc(vars.total)}. From ${esc(from)}.</p>
    ${before.count ? `<div class="msg warn small">Already reminded ${before.count === 1 ? 'once' : `${before.count} times`}, last on ${esc(before.last)}.</div>` : ''}
    ${old ? `<div class="msg warn small">${bankTo ? `Bank statements are only loaded up to ${esc(fmtD(bankTo))}` : 'No bank statements are loaded'}, so it may have been paid since. Update them first on Setup › Connections if you can.</div>` : ''}
    <label>To<input name="to" type="email" value="${esc(o.email || '')}" required placeholder="the parent’s email"></label>
    <label>Subject<input name="subject" value="${esc(subject)}" required></label>
    <label>Message<textarea name="text" rows="18" style="font-family:inherit">${esc(text)}</textarea></label>
    <div class="row"><button class="primary">✉ Send</button><button type="button" id="chX">Cancel</button></div></form>`;
  dlg.showModal();
  dlg.querySelector('#chX').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target)), btn = ev.submitter || dlg.querySelector('button.primary');
    if (!isEmail(f.to)) return toast('Enter the parent’s email address');
    btn.disabled = true;
    try {
      const { token } = await gmailToken(from);
      await sendGmail({ token, from, fromName: c.name || brand(), to: f.to.trim(), subject: f.subject, text: f.text });
    } catch (e) { btn.disabled = false; return toast(e.message, 7000); }
    dlg.close();
    try { await sent(today, vars.amount); toast(`Payment reminder sent to ${f.to.trim()}`); }
    catch (e) { toast(`Sent to ${f.to.trim()}, but the order’s note couldn’t be saved: ${e.message}`, 9000); }
  };
}
