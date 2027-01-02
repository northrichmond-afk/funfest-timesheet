// Fun Fest Hub side of the head office bookmark (shared/dobsync.js): opened as #dob-import, it says it's ready, tells
// the bookmark which days to read and saves each day as it comes: dates of birth, medical and SEND notes not known yet
// (child_details, migration 073) and the contacts and collection password (child_contacts, migration 087).
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { clubsLoaded } from '../shared/clubs.js';
import { allRows } from '../shared/allrows.js';
import { CONTACTS_FROM, liveLines, contactDays, autoDays, contactRows } from '../shared/childcontacts.js';
import { featureOn } from '../shared/features.js';
import { bindAuto } from './registerauto.js';
import { HO_ORIGIN, HO_REGISTERS, HO_BY, registerDay, clubForLocation, mergeChildDetails } from '../shared/dobsync.js';

const clubList = () => clubsLoaded.flatMap(c => [[c.slug, c.name], [c.slug, c.label]]).filter(([, n]) => n);

// One day's children into their records (child_details): date of birth, medical and SEND notes that weren't known yet
async function saveDetails(list, dayLines, club) {
  const { data: have, error: e1 } = await sb.from('child_details').select('*').eq('club', club);
  if (e1) throw new Error(e1.message);
  const rows = mergeChildDetails(list, dayLines, club, new Map((have || []).map(r => [r.child_key, r])));
  if (rows.length) {
    const { error } = await sb.from('child_details').upsert(rows, { onConflict: 'org_id,club,child_key' });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}
const keptContacts = club => allRows(o => sb.from('child_contacts').select('child_key,read_at,tries', o).eq('club', club).order('child_key'));

/** auto: opened by the Chrome extension (#register-auto, extension/) instead of the bookmark: no opener window, messages
 *  come through the extension's own script on this page, and each of the franchisee's locations is read in turn. */
export function listenForDobs(onDone, { auto = false, again: rereadLast = false } = {}) {
  const report = [];
  let done = false, run = null, queue = Promise.resolve();
  const box = () => document.getElementById('view');
  const say = (m, e) => (auto ? window.postMessage({ ffx: 'to-ext', m }, location.origin) : e.source?.postMessage(m, HO_ORIGIN));
  const clubOf = loc => {
    const club = clubForLocation(loc, clubList());
    if (!club) throw new Error(`No club here matches head office's location “${loc || '?'}”. Pick that club's business in Fun Fest Hub first`);
    return club;
  };

  // The bookmark is ready: tell it which other days to read, so every child booked since CONTACTS_FROM is covered
  async function start(e) {
    if (auto) {   // a location that isn't one of this business's clubs, or a club without the Register, is passed over
      const slug = clubForLocation(e.data.location, clubList());
      if (!slug || !featureOn('children', clubsLoaded.find(c => c.slug === slug), clubsLoaded)) { run = null; return say({ type: 'ff-days', days: [] }, e); }
    }
    const club = clubOf(e.data.location);
    const [lines, orders, have] = await Promise.all([
      allRows(o => sb.from('booking_lines').select('line_id,order_id,day,child,child_id,refunded', o).eq('site', club).gte('day', CONTACTS_FROM).order('line_id')),
      allRows(o => sb.from('recon_orders').select('order_id,status,email', o).eq('site', club).order('order_id')),
      keptContacts(club),
    ]);
    const live = liveLines(lines, orders), days = auto ? autoDays(live, have, undefined, rereadLast) : contactDays(live, have, e.data.day);
    if (!auto && !contactDays(live, have).length && !again(club, e.data.day)) return upToDate(e, club, live);
    run = { club, label: e.data.location, live, filled: 0, contacts: new Set(), unsure: 0, i: 0, n: auto ? days.length : days.length + 1 };
    draw();
    say({ type: 'ff-days', days }, e);
  }
  // Nothing left to read: say so and stop the bookmark (it shows the message). Clicked again within 10 minutes, the day shown is read
  // again, for details changed at head office
  const AGAIN = 'ff-ho-again';
  function again(club, d) {
    let was = null; try { was = JSON.parse(localStorage.getItem(AGAIN)); localStorage.removeItem(AGAIN); } catch { /* storage off */ }
    return was?.club === club && was.day === d && Date.now() - was.at < 600000;
  }
  function upToDate(e, club, live) {
    try { localStorage.setItem(AGAIN, JSON.stringify({ club, day: e.data.day, at: Date.now() })); } catch { /* storage off */ }
    const long = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const last = live.reduce((m, l) => (l.day > m ? l.day : m), ''), upTo = last ? `, booked up to ${long(last)}` : '';
    const reread = e.data.day ? `Details changed at head office? Click the bookmark again in the next 10 minutes to read ${long(e.data.day)} again.` : '';
    run = { upToDate: true };
    box().innerHTML = `<div class="card"><h2>All up to date ✓</h2><p>${esc(e.data.location)}: nothing new to read${esc(upTo)}.</p>
      ${reread ? `<p class="small muted">${esc(reread)}</p>` : ''}<p class="small muted">You can close this window.</p></div>`;
    say({ type: 'ff-error', message: `All up to date. ${e.data.location}: nothing new to read${upTo}.${reread ? `\n\n${reread}` : ''}` }, e);
  }
  async function day(e) {
    const list = Array.isArray(e.data.children) ? e.data.children : [], dayLines = run.live.filter(l => l.day === e.data.day);
    run.filled += await saveDetails(list, dayLines, run.club);
    const r = contactRows(list, dayLines, run.club, await keptContacts(run.club), undefined, HO_BY);
    if (r.rows.length) {
      const { error } = await sb.from('child_contacts').upsert(r.rows, { onConflict: 'org_id,club,child_key' });
      if (error) throw new Error(error.message);
    }
    r.rows.filter(x => x.read_at).forEach(x => run.contacts.add(x.child_key)); run.unsure += r.unsure; run.i = e.data.i; run.n = e.data.n;
    draw();
  }
  function draw(end) {
    box().innerHTML = `<div class="card"><h2>${end ? 'Registers: done ✓' : `Reading head office: ${esc(run.label)}`}</h2>
      ${end ? '' : `<p><progress max="${run.n}" value="${run.i}" style="width:100%"></progress><br>Day ${Math.min(run.i + 1, run.n)} of ${run.n}${auto ? '. This is the automatic load: the window closes by itself when it’s done.' : ". Keep this window and the head office page open and showing. If you have to stop, what's been read is saved: click the bookmark again to carry on."}</p>`}
      <p><b>${run.contacts.size}</b> children's contacts and collection passwords saved; <b>${run.filled}</b> records filled in (date of birth, medical and SEND notes that weren't known yet).</p>
      ${run.unsure ? `<p class="small muted">${run.unsure} left out: two families' children share the name that day.</p>` : ''}
      ${end ? '<p class="small muted">See them on Dashboard › Register › 👪 Parents. You can close this window.</p>' : ''}</div>`;
  }
  // A bookmark dragged before contacts were added: one day, no contacts
  async function oldBookmark(e) {
    const list = Array.isArray(e.data.children) ? e.data.children : [], club = clubOf(e.data.location), d = registerDay(e.data.title);
    box().innerHTML = `<div class="card"><p>Saving dates of birth for ${list.length} children…</p></div>`;
    const { data: kids } = d ? await sb.from('booking_lines').select('child,child_id').eq('site', club).eq('day', d).eq('refunded', false) : { data: [] };
    const n = await saveDetails(list, kids, club);
    say({ type: 'ff-done', saved: n }, e);
    box().innerHTML = `<div class="card"><h2>Dates of birth from head office</h2>
      <p>${esc(e.data.location || club)}${d ? `, ${esc(d)}` : ''}: read ${list.length} children; <b>${n}</b> records filled in.</p>
      <p class="msg warn">This is the old bookmark: it doesn't read contacts or collection passwords. Delete it: Setup › Connections › Registers › <b>Load now</b> reads them.</p></div>`;
  }

  window.addEventListener('message', ev => {
    if (auto ? ev.source !== window || ev.data?.ffx !== 'to-page' : ev.origin !== HO_ORIGIN || ev.source !== window.opener) return;
    const e = auto ? { data: ev.data.m } : ev, t = e.data?.type;
    if (!['ff-dob', 'ff-start', 'ff-day', 'ff-end', 'ff-stop', ...(auto ? ['ff-finished'] : [])].includes(t)) return;
    if (t === 'ff-dob' || t === 'ff-start') { if (done && !auto) return; done = true; }
    queue = queue.then(async () => {   // one at a time, in order
      if (run?.failed || run?.upToDate) return;
      if (t === 'ff-finished') return say({ type: 'ff-saved', text: report.length ? report.join('. ') : 'No club here matches head office’s locations', ok: report.length > 0 }, e);
      if (t === 'ff-dob') { await oldBookmark(e); onDone?.(); }
      else if (t === 'ff-start') await start(e);
      else if (!run) return;
      else if (t === 'ff-day') await day(e);
      else if (t === 'ff-end') { report.push(`${run.label}: ${run.n ? `${run.contacts.size} children’s contacts loaded` : 'nothing new'}`); draw(true); toast('Head office details saved ✓', 6000); onDone?.(); }
      else box().insertAdjacentHTML('beforeend', `<div class="card msg warn">Stopped: ${esc(e.data.message)}. What was read is saved.</div>`);
    }).catch(err => {
      run = { ...(run || {}), failed: true };
      const msg = /child_contacts/.test(err.message) ? 'Run supabase/087_child_contacts.sql in Supabase first' : err.message;
      say({ type: 'ff-error', message: msg }, e);
      box().insertAdjacentHTML('beforeend', `<div class="card msg bad">Registers: ${esc(msg)}</div>`);
    });
  });
  const ping = () => { if (done) return; try { if (auto) say({ type: 'ff-ready' }); else window.opener?.postMessage('ff-ready', HO_ORIGIN); } catch { /* opener gone */ } setTimeout(ping, 1500); };
  ping();
}

/** When head office's registers last brought something new (null: never). */
export const registersLast = () => sb.from('child_contacts').select('read_at').not('read_at', 'is', null).order('read_at', { ascending: false }).limit(1).then(r => r.data?.[0]?.read_at || null);
/** Setup › Connections › Registers: the row's text, when it was last read, its buttons, and how the last load went (under it). */
export async function registersRow() {
  const [{ count }, { count: cc }, last] = await Promise.all([
    sb.from('child_details').select('*', { count: 'exact', head: true }).eq('updated_by', HO_BY),
    sb.from('child_contacts').select('id', { count: 'exact', head: true }).not('read_at', 'is', null),
    registersLast(),
  ]);
  return {
    last,
    text: `${cc || 0} children's contacts and collection passwords, ${count || 0} dates of birth and notes.`,
    buttons: `<a class="btn" href="${HO_REGISTERS}" target="_blank" rel="noopener">Open Registers</a>
      <button type="button" id="hoAutoRun" hidden>Load now</button>`,
    help: '<div id="hoAuto"></div>',
  };
}
export function bindRegisters(root) { bindAuto(root.querySelector('#hoAuto'), root.querySelector('#hoAutoRun'), { at: root.querySelector('#hoAutoAt') }); }
