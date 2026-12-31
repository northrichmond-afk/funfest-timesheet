// The private page. The database decides who sees anything (is_personal_user, supabase-personal/setup.sql),
// in a Supabase project of its own;
// this file holds no figures and no email addresses, as the repo is public.
import { sb, configured, signInWithGoogle, signOut } from './db.js';
import { esc, toast, download, GOOGLE_ICON } from '../shared/ui.js';
import { cashflow, problem } from './cashflow.js';
import { readFile, addFiles, mergeInto, whichAccount, accountOf, addStatement, addCsv, setBalances, stamp, byMonths, monthEnds, personOf, loanOf, changeAhead, fromStatements, trail, expected, figures, suggestions, wrong, key } from './importer.js';
import { canPick, savedFolder, pickFolder, forgetFolder, groupFolders, mayRead, insideFolder, filesIn, pickFile, contents, fingerprint, slot, DEFAULT } from './folder.js';
import { homeMonths, homeAhead, homeOf, setMonth, setSplit, splitWrong, billMessage, homesWrong } from './homes.js';
import { readPdf } from './pdf.js';

const view = document.getElementById('view');
const so = document.getElementById('so');
so.onclick = () => signOut();

const gbp = v => (v < 0 ? '−' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = (s, o) => new Date(s).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const when = s => new Date(s).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = s => fmt(s, { day: 'numeric', month: 'short', year: 'numeric' });

function signIn(notice = '') {
  view.innerHTML = `<div class="card stack login"><h1 class="center">Private page</h1>${notice}
    <div class="center"><button class="google-btn" id="g">${GOOGLE_ICON} Sign in with Google</button></div><div id="err"></div></div>`;
  view.querySelector('#g').onclick = () => signInWithGoogle().catch(() => {
    view.querySelector('#err').innerHTML = '<div class="msg bad">Google sign-in didn\'t open. Please try again.</div>';
  });
}

const cell = (v, t) => t === 'n' ? `<td class="n${v < 0 ? ' pf-low' : ''}">${gbp(v)}</td>` : t === 'm' ? `<td class="n">${gbp(v)}</td>` : t === 'r' ? `<td class="n">${esc(v)}</td>` : t === 'd' ? `<td class="d">${esc(day(v))}</td>` : `<td>${esc(v)}</td>`;
function table(rows, cols, tall) {
  return `<div class="pf-scroll${tall ? ' pf-tall' : ''}"><table class="pf-t"><thead><tr>${cols.map(([, h, t]) => `<th${'nmr'.includes(t || '-') ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${cols.map(([k, , t]) => cell(r[k], t)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/** Double-click (or Enter) on where the money went shows the transactions behind that figure; again hides them. */
function wireWent(el, spending) {
  for (const b of el.querySelectorAll('[data-went]')) {
    const s = spending[+b.dataset.went], list = el.querySelector(`[data-went-list="${b.dataset.went}"]`), back = s.rows.filter(r => r.amount > 0).length;
    const flip = () => {
      list.hidden = !list.hidden; b.setAttribute('aria-expanded', String(!list.hidden));
      if (!list.innerHTML) list.innerHTML = `${table(s.rows, [['date', 'Date', 'd'], ['item', 'Transaction'], ['amount', 'Amount', 'n']], true)}<p class="muted small">${s.rows.length} transaction${s.rows.length === 1 ? '' : 's'}${back ? `, ${back} of them money in` : ''}. Total ${gbp(-s.spent)}</p>`;
    };
    b.ondblclick = flip; b.onkeydown = e => { if (e.key === 'Enter') flip(); };
  }
}

// ---- saving ----
let saved = null;      // { data, updated_at, updated_by } as last read
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const why = d => d?.version === 2 ? wrong(d) || homesWrong(d.homes) || problem(figures(d)) : problem(d);

/** Saves, unless the other person saved something since this page was read. Returns the message to show, or ''. what: the change in a few words,
 *  kept with it for the Undo list. asIs: a version put back, so its own times stay. */
async function save(data, sure, what, asIs) {
  if (data.version === 2 && !asIs) data = stamp(saved?.data, data, new Date().toISOString(), saved?.updated_at, sure);
  data = { ...data, last: { what, at: new Date().toISOString() } };
  const t = sb.from('personal_pages');
  const { data: rows, error } = saved
    ? await t.update({ data }).eq('id', 'cashflow').eq('updated_at', saved.updated_at).select('data, updated_at, updated_by')
    : await t.insert({ id: 'cashflow', data }).select('data, updated_at, updated_by');
  if (error) return 'That wasn\'t saved. Please try again.';
  if (!rows.length) return 'Someone else changed the figures since you opened this page. Refresh, then do it again.';
  saved = rows[0];
  return '';
}
async function saveAndShow(data, el, done, sure, what = done, asIs = false) {
  const msg = await save(data, sure, what, asIs);
  if (msg) { el.innerHTML = `<div class="msg bad">${esc(msg)}</div>`; return false; }
  toast(done); render();
  return true;
}

// ---- undo, and a copy to keep ----
const loadCard = () => `<div class="card"><h2>No figures yet</h2><p class="muted">Choose the starting file (.json), such as a copy you downloaded.</p>
  <div class="pf-row"><label class="btn">Choose file<input type="file" id="file" accept=".json,application/json" class="hidden"></label></div><div id="fileMsg"></div></div>`;
const undoCard = () => fold('undoCard', 'Undo a change', '', `<p class="muted">The last 30 versions of this page are kept by themselves, for both of you.</p>
  <div id="undoList" aria-live="polite"></div><div id="undoBox"></div>
  <p class="small muted">To keep one somewhere else: <button class="pf-link" id="copy">Download a copy</button> <label class="pf-link">Put a copy back<input type="file" id="file" accept=".json,application/json" class="hidden"></label></p><div id="fileMsg"></div>`);
const didWhat = h => h.what || 'Changed outside this page';
/** Lists the kept versions when the section is open. Each row is a change; undoing it goes back to just before it. */
async function listChanges() {
  const el = view.querySelector('#undoList'); if (!el) return;
  if (!el.innerHTML) el.innerHTML = '<p class="muted">Loading…</p>';
  const { data: rows, error } = await sb.from('personal_history').select('id, what, changed_at, changed_by').eq('page_id', 'cashflow').order('id', { ascending: false }).limit(30);
  if (!el.isConnected) return;
  if (error) { el.innerHTML = '<div class="msg bad">The list couldn\'t load. Refresh to try again.</div>'; return; }
  el.innerHTML = rows.length ? `<ol class="pf-undo">${rows.map((h, i) => `<li><span><b>${esc(didWhat(h))}</b><br><span class="small muted">${esc(when(h.changed_at))}${h.changed_by ? ` by ${esc(h.changed_by)}` : ''}</span></span><button data-undo="${i}" aria-label="Undo ${esc(didWhat(h))}, ${esc(when(h.changed_at))}">${i ? 'Go back to before this' : 'Undo'}</button></li>`).join('')}</ol>`
    : '<p>Nothing to undo yet. Changes show here from now on.</p>';
  el.querySelectorAll('[data-undo]').forEach(b => { b.onclick = () => askUndo(rows, +b.dataset.undo); });
}
function askUndo(rows, i) {
  const box = view.querySelector('#undoBox'), h = rows[i];
  box.innerHTML = `<div class="pf-form"><h3>${i ? `Undo the last ${i + 1} changes?` : `Undo “${esc(didWhat(h))}”?`}</h3>
    <p>The page goes back to how it was just before ${esc(when(h.changed_at))}${i ? `, so these are undone: ${rows.slice(0, i + 1).map(x => esc(didWhat(x))).join('; ')}` : ''}. You can undo this too.</p>
    <p class="small muted">Statements and CSV files still in your folders load again by themselves.</p>
    <div class="pf-row"><button class="primary" id="uYes">${i ? 'Undo them' : 'Undo it'}</button><button id="uNo">Cancel</button></div><div id="uMsg"></div></div>`;
  box.scrollIntoView({ block: 'nearest' }); box.querySelector('#uYes').focus();
  box.querySelector('#uNo').onclick = () => { box.innerHTML = ''; };
  box.querySelector('#uYes').onclick = async ev => {
    const bad = t => { box.querySelector('#uMsg').innerHTML = `<div class="msg bad">${esc(t)}</div>`; ev.target.disabled = false; };
    ev.target.disabled = true;
    const { data: old, error } = await sb.from('personal_history').select('data').eq('id', h.id).maybeSingle();
    if (error || !old) return bad('That version couldn\'t be read. Refresh, then try again.');
    const no = why(old.data); if (no) return bad(`That version can't be used. ${no}`);
    if (!await saveAndShow(old.data, box.querySelector('#uMsg'), 'Undone', undefined, `Went back to just before ${when(h.changed_at)}`, true)) ev.target.disabled = false;
  };
}

const backup = () => download(`cash-flow-${today()}.json`, JSON.stringify(saved.data), 'application/json');
function wireLoad() {
  view.querySelector('#copy')?.addEventListener('click', backup);
  const undo = view.querySelector('#undoCard');
  if (undo) { undo.addEventListener('toggle', () => { if (undo.open) listChanges(); }); if (undo.open) listChanges(); }
  startInFolder(view.querySelector('#file'), () => shared || Object.values(folders).find(Boolean), { 'application/json': ['.json'] }, async (file) => putBack(await file.text(), view.querySelector('#fileMsg')));
}
function putBack(text, box) {
  const msg = t => { box.innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  let d; try { d = JSON.parse(text); } catch { return msg('That file couldn\'t be read.'); }
  const no = why(d);
  if (no) return msg(`That file can't be used. ${no}`);
  return saveAndShow(d, box, 'Copy put back', undefined, 'Copy put back', true);
}
/** A file button that opens in where(), a remembered folder, when there is one, else the browser's usual picker. */
function startInFolder(input, where, accept, use) {
  let plain = false;
  input.onchange = () => { const f = input.files[0]; input.value = ''; if (f) use(f); };
  input.onclick = async (e) => {
    const folder = where();
    if (plain || !folder || typeof window.showOpenFilePicker !== 'function') { plain = false; return; }
    e.preventDefault();
    const f = await pickFile(folder, accept);
    if (f) use(f); else if (f === undefined) { plain = true; input.click(); }
  };
}

// ---- sections that start folded ----
const unfolded = new Set();      // the ones opened, kept when the page is drawn again after a save
const fold = (id, title, note, body) => `<details class="card pf-fold" id="${id}"${unfolded.has(id) ? ' open' : ''}><summary><h2>${title}</h2>${note ? `<span class="pf-note">${note}</span>` : ''}</summary>${body}</details>`;
const wireFolds = () => view.querySelectorAll('.pf-fold').forEach(el => el.addEventListener('toggle', () => { if (el.open) unfolded.add(el.id); else unfolded.delete(el.id); }));

// ---- a folder for each account ----
let folders = {};      // account id -> its remembered folder
let shared = null;     // the main folder, e.g. Accounts, for accounts without their own
let inside = {};       // account id -> the folder named after it inside the main one, once the browser lets us look
const folderFor = id => folders[id] || inside[id] || shared;
const whereText = (a) => folders[a.id] ? esc(folders[a.id].name) : !shared ? 'No folder yet' : inside[a.id] ? `${esc(shared.name)} › ${esc(inside[a.id].name)}` : `In ${esc(shared.name)}`;
const folderCard = (d) => fold('folderCard', 'Folders', canPick() && !d.accounts.some(a => folderFor(a.id)) ? 'Not set yet' : '', `${!canPick() ? '<p class="muted">This browser can\'t remember folders. Open this page in Chrome or Edge on your computer to set them.</p>'
    : `<p class="muted">Choose the main folder that holds a folder for each account, such as Accounts. The ones named after your accounts are found for you, and this browser remembers it.</p>
      <div class="pf-folder"><b>Main folder</b><span class="${shared ? '' : 'muted'}">${shared ? esc(shared.name) : 'No folder yet'}</span>
        <span class="pf-row"><button${shared ? '' : ' class="primary"'} id="pickMain" aria-label="${shared ? 'Change' : 'Choose'} the main folder">${shared ? 'Change' : 'Choose folder'}</button>${shared ? '<button id="forgetMain" aria-label="Forget the main folder">Forget</button>' : ''}</span></div>
      ${d.accounts.map(a => { const h = folders[a.id]; return `<div class="pf-folder"><b>${esc(a.name)}</b><span class="${folderFor(a.id) ? '' : 'muted'}" data-where="${esc(a.id)}">${whereText(a)}</span>
        <span class="pf-row"><button data-pick="${esc(a.id)}" aria-label="${h ? 'Change' : 'Choose'} the ${esc(a.name)} folder">${h ? 'Change' : 'Use another folder'}</button>${h ? `<button data-forget="${esc(a.id)}" aria-label="Forget the ${esc(a.name)} folder">Forget</button>` : ''}</span></div>`; }).join('')}
      <p class="muted small">PDF statements and CSV files directly in an account's folder are read, not its subfolders. Nothing in them is ever changed, and no other folder is opened.</p>`}<div id="folderMsg" aria-live="polite"></div>`);
/** Finds the accounts' folders inside the main one, if the browser allows it (ask: show its question). */
async function lookInside(d, ask) {
  inside = {};
  if (shared && await mayRead(shared, ask)) try { inside = await insideFolder(shared, d.accounts); } catch { /* checkFolder says what's wrong */ }
  for (const a of d.accounts) { const el = view.querySelector(`[data-where="${a.id}"]`); if (el) el.innerHTML = whereText(a); }
}
function wireFolder(d) {
  const pick = async (k, name, use) => {
    try {
      const h = await pickFolder(k, shared || Object.values(folders).find(Boolean));
      if (!h) return;
      use(h); skipped = []; render(); toast(`${h.name} saved for ${name}`); checkFolder(false);
    } catch { view.querySelector('#folderMsg').innerHTML = '<div class="msg bad">The folder wasn\'t saved. Please try again.</div>'; }
  };
  view.querySelector('#pickMain')?.addEventListener('click', () => pick(DEFAULT, 'all accounts', h => { shared = h; inside = {}; }));
  view.querySelector('#forgetMain')?.addEventListener('click', async () => { await forgetFolder(DEFAULT); shared = null; inside = {}; render(); checkFolder(false); });
  view.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.pick; pick(slot(id), d.accounts.find(x => x.id === id).name, h => { folders[id] = h; }); }));
  view.querySelectorAll('[data-forget]').forEach(b => b.addEventListener('click', async () => {
    await forgetFolder(slot(b.dataset.forget)); folders[b.dataset.forget] = null; render(); checkFolder(false);
  }));
}

// ---- loading transactions ----
const owes = a => a.kind === 'card';
let justLoaded = [];   // statements loaded by themselves since the page was opened
let checking = false;
let skipped = [];      // files left for now, until the page is refreshed
const byHand = () => !canPick() || matchMedia('(pointer: coarse) and (max-width: 900px)').matches;      // a phone, or a browser that can't remember folders
function importCard(d) {
  const set = d.accounts.some(a => folderFor(a.id)), change = t => `<a href="#folderCard" id="toFolder">${t}</a>`;
  return `<div class="card" id="load"><h2>Load transactions</h2>
    <p class="muted">${set ? `New PDF statements and CSV files in your accounts' folders are loaded and saved by themselves when you open this page. If the browser asks to read the folder, choose to allow it on every visit. ${change('Change the folders')}`
      : canPick() ? `Set your folders ${change('at the bottom of the page')} and new statements are loaded for you.`
      : 'Add a PDF statement or CSV file here. On your computer, Chrome or Edge loads them from your folders by itself.'}</p>
    <div class="pf-row">${set ? '<button class="primary" id="checkF">Check for new files</button>' : ''}${byHand() ? `<button${set ? '' : ' class="primary"'} id="addF">Add a statement</button><input type="file" id="addI" hidden multiple accept=".pdf,.csv,application/pdf,text/csv,text/comma-separated-values,application/vnd.ms-excel">` : ''}<button id="balB">Update balances</button></div>
    <div id="found" aria-live="polite"></div><div id="loadBox"></div></div>`;
}

const readFor = (a, text) => {
  const f = readFile(text, a.kind);
  return !f.error && f.to > today() ? { error: 'It has dates in the future, so the day and month may be the wrong way round.' } : f;
};

/** Shows what's in the files for one account, asks for its balance, and saves. files: [{name, text}] */
async function openImport(d, id, files, after = () => {}) {
  const a = d.accounts.find(x => x.id === id), box = view.querySelector('#loadBox'), now = today();
  const read = files.map(f => ({ ...f, ...readFor(a, f.text) })), bad = read.find(f => f.error);
  if (bad) { box.innerHTML = `<div class="msg bad"><b>${esc(bad.name)}</b> (${esc(a.name)}): ${esc(bad.error)}</div>`; return; }
  read.sort((x, y) => x.to < y.to ? -1 : x.to > y.to ? 1 : 0);
  const marks = await Promise.all(read.map(f => fingerprint(f.text)));
  const merged = read.reduce((x, f) => ({ ...x, tx: mergeInto(x, f) }), a).tx, exp = expected(a, merged, now);
  const from = read.map(f => f.from).sort()[0], to = read.at(-1).to, lines = read.flatMap(f => f.tx).length, left = read.reduce((n, f) => n + f.skipped, 0);
  const inRange = merged.filter(t => t.date >= from && t.date <= to), sum = f => inRange.filter(f).reduce((x, t) => x + t.amount, 0);
  const gap = from > a.date && a.tx.length ? `<div class="msg warn">There may be missing days: what's here ends on ${esc(day(a.date))} and this starts on ${esc(day(from))}.</div>` : '';
  const follows = exp !== null && Date.parse(from) - Date.parse(a.date) <= 4 * 864e5;            // nothing missing in between, so it can be worked out
  const known = read.at(-1).balance ?? (follows ? (owes(a) ? -exp : exp) : undefined);
  box.innerHTML = `<form class="pf-form" id="imp"><h3>${esc(a.name)}: ${lines} transactions, ${esc(day(from))} to ${esc(day(to))}</h3>
    <p class="muted small">${owes(a) ? 'Spent' : 'Out'} ${gbp(-sum(t => t.amount < 0))}, ${owes(a) ? 'paid off or refunded' : 'in'} ${gbp(sum(t => t.amount > 0))}.${left ? ` ${left} line${left > 1 ? 's' : ''} without a date or amount left out.` : ''}</p>${gap}
    <div class="pf-fields"><label>${owes(a) ? `What ${esc(a.name)} says you owe now (£)` : `${esc(a.name)} balance now (£)`}<input name="bal" type="number" step="0.01" required value="${known ?? ''}"></label>
    ${owes(a) ? `<label>Latest statement amount (£), if you know it<input name="st" type="number" step="0.01" min="0"></label>` : ''}</div>
    <p class="small" id="diff" aria-live="polite"></p>
    <div class="pf-row"><button class="primary">Save</button><button type="button" id="no">Cancel</button></div><div id="impMsg"></div></form>`;
  const form = box.querySelector('#imp'), bal = () => { const v = form.bal.value.trim(); return v === '' || !Number.isFinite(+v) ? null : owes(a) ? -v : +v; };
  const check = () => {
    const v = bal(), el = box.querySelector('#diff');
    if (v === null || exp === null) { el.textContent = ''; return; }
    const gapBy = Math.round((v - exp) * 100) / 100;
    el.textContent = gapBy ? `The transactions add up to ${gbp(owes(a) ? -exp : exp)}, which is ${gbp(Math.abs(gapBy))} different. Pending payments can cause this; if not, some may be missing. The balance you type is the one used.` : 'This matches the transactions.';
  };
  form.bal.oninput = check; check(); form.bal.focus();
  box.querySelector('#no').onclick = () => { box.innerHTML = ''; };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const v = bal(); if (v === null) return;
    const st = form.st?.value.trim(), n = addFiles(saved.data, id, read, v, now, st ? +st : null);
    n.seen = [...new Set([...(n.seen || []), ...marks])].slice(-200);
    if (await saveAndShow(n, box.querySelector('#impMsg'), `${a.name} updated`, [id])) after();
  };
}

// ---- PDF statements: their own totals have been checked, so there's nothing to type ----
const aboutStatement = (d, id, st) => {
  const a = d.accounts.find(x => x.id === id), gap = a && st.date > a.date && Date.parse(st.from) - Date.parse(a.date) > 7 * 864e5;
  return `Statement to ${esc(day(st.date))}: ${st.tx.length} transactions, ${a && owes(a) ? `${gbp(-st.close)} owed` : `balance ${gbp(st.close)}`}. It adds up.${a ? st.date > a.date ? ` The balance will become this one.${gap ? ` There may be missing days after ${esc(day(a.date))}.` : ''}` : ` The balance stays as it is, from ${esc(day(a.date))}.` : ''}`;
};
const sureOf = files => files.filter(f => f.csv).map(f => f.id);      // a CSV says where the account is now; an old statement doesn't
/** What was loaded, for the Undo list: never the files' names, which can hold an account number. */
const aboutFiles = files => files.map(f => `${saved.data.accounts.find(a => a.id === f.id).name} ${f.st ? `statement to ${day(f.st.date)}` : `transactions to ${day(f.csv.to)}`}`).join(', ').slice(0, 180);
/** Saves what the files made, and remembers them as loaded. */
function saveLoaded(plan, marks, el, ids, about) {
  const n = structuredClone(plan);
  n.seen = [...new Set([...(n.seen || []), ...marks])].slice(-200);
  return saveAndShow(n, el, `${marks.length} file${marks.length > 1 ? 's' : ''} loaded`, ids, about ? `Loaded ${about}` : undefined);
}

/** Lists the statements and CSV files in the accounts' folders that haven't been loaded, each with the account it's for. */
async function checkFolder(ask, picked) {
  if (checking) return;
  checking = true;
  let again = false;
  try { again = await lookForFiles(ask, picked); } finally { checking = false; }
  if (again) await checkFolder(false, picked);
}
/** True when statements were just saved, so the page was drawn again and what's left needs listing. picked: files chosen by hand
 *  ([{name, bytes | text, mark}]) to go through instead of the folders. */
async function lookForFiles(ask, picked) {
  const el = view.querySelector('#found'), d = saved.data;
  if (!el) return false;
  if (!picked) await lookInside(d, ask);
  const groups = picked ? [] : await groupFolders(Object.fromEntries(d.accounts.map(a => [a.id, folderFor(a.id)])));
  if (!groups.length && !picked) return false;
  const names = g => g.ids.map(id => d.accounts.find(a => a.id === id).name).join(' and ');
  const seen = new Set([...(d.seen || []), ...skipped]), files = [], notes = [];
  for (const g of groups) {                                      // a problem with one folder doesn't stop the others
    try {
      if (!await mayRead(g.h, ask)) { if (ask) notes.push(`The browser needs your permission to read <b>${esc(g.h.name)}</b> (${esc(names(g))}). Click the button again and choose Allow.`); continue; }
      const got = await filesIn(g.h, d.start ? Date.parse(d.start) : undefined);
      for (const f of got.files) {
        const mark = await fingerprint(f.bytes || f.text);
        if (seen.has(mark)) continue;
        seen.add(mark);
        if (f.bytes) {                                           // a statement says whose it is
          const st = await readPdf(f.bytes), id = accountOf(d, st.issuer);
          if (st.date && (d.start ? st.date < d.start : Date.now() - Date.parse(st.date) > 120 * 864e5)) continue;
          if (st.error || !g.ids.includes(id)) notes.push(`<b>${esc(f.name)}</b> in ${esc(g.h.name)} was left out. ${esc(st.error || `It's a statement for ${d.accounts.find(a => a.id === id)?.name || 'another account'}, so move it to that folder.`)}`);
          else files.push({ ...f, mark, id, st });
          continue;
        }
        const guess = whichAccount(d, f.name, f.text);           // its own folder decides; a shared one goes by the contents
        files.push({ ...f, mark, id: g.ids.length === 1 ? g.ids[0] : g.ids.includes(guess) ? guess : '', odd: g.ids.length === 1 && guess && guess !== g.ids[0] ? guess : '' });
      }
      if (got.missed.length) notes.push(`Couldn't read ${got.missed.map(esc).join(', ')}. If it's still in iCloud, open it once in Finder so it downloads, then check again.`);
    } catch (e) { notes.push(`${e.name === 'NotFoundError' ? `<b>${esc(g.h.name)}</b> has been moved or deleted.` : `<b>${esc(g.h.name)}</b> couldn't be read.`} Choose the ${esc(names(g))} folder again at the bottom of the page.`); }
  }
  for (const f of picked || []) {
    if (f.loaded || skipped.includes(f.mark)) continue;
    if (seen.has(f.mark)) { notes.push(`<b>${esc(f.name)}</b> is loaded already.`); continue; }
    seen.add(f.mark);
    if (!f.bytes) { files.push({ ...f, from: f, id: whichAccount(d, f.name, f.text), odd: '' }); continue; }
    const st = await readPdf(f.bytes), id = accountOf(d, st.issuer);
    if (st.error || !id) notes.push(`<b>${esc(f.name)}</b> was left out. ${esc(st.error || 'It isn\'t a statement for one of your accounts.')}`);
    else if (d.start && st.date < d.start) notes.push(`<b>${esc(f.name)}</b> was left out. It's from before ${esc(day(d.start))}, where this page starts.`);
    else files.push({ ...f, from: f, id, st });
  }
  for (const f of files) if (f.odd) notes.push(`<b>${esc(f.name)}</b> looks like ${esc(d.accounts.find(a => a.id === f.odd).name)}, not ${esc(d.accounts.find(a => a.id === f.id).name)}. Check it before you load it.`);
  let plan = saved.data; const lines = [], ready = [];                                            // what needs nothing from the person
  const nameOf = id => esc(d.accounts.find(a => a.id === id).name);
  for (const f of files.filter(x => x.st).sort((x, y) => x.st.date < y.st.date ? -1 : 1)) { lines.push(`<b>${nameOf(f.id)}</b>, ${esc(f.name)}. ${aboutStatement(d, f.id, f.st)}`); plan = addStatement(plan, f.id, f.st, today()); ready.push(f); }
  for (const f of files.filter(x => !x.st && x.id && !x.odd)) f.csv = readFor(d.accounts.find(a => a.id === f.id), f.text);
  for (const f of files.filter(x => x.csv && !x.csv.error).sort((x, y) => x.csv.to < y.csv.to ? -1 : 1)) {
    const n = addCsv(plan, f.id, f.csv);
    if (!n) continue;                                            // days are missing before it: the person types the balance
    const a = n.accounts.find(x => x.id === f.id);
    lines.push(`<b>${nameOf(f.id)}</b>, ${esc(f.name)}. ${f.csv.tx.length} transactions to ${esc(day(f.csv.to))}. That makes ${owes(a) ? `${gbp(-a.balance)} owed` : `a balance of ${gbp(a.balance)}`}. If your app shows something else, use Update balances.`);
    plan = n; ready.push(f);
  }
  let failed = '';
  if (ready.length) {
    el.innerHTML = '<p class="muted">Loading new files…</p><div id="autoMsg"></div>';
    if (await saveLoaded(plan, ready.map(f => f.mark), el.querySelector('#autoMsg'), sureOf(ready), aboutFiles(ready))) { justLoaded.push(...lines); for (const f of ready) if (f.from) f.from.loaded = true; return true; }
    failed = el.querySelector('#autoMsg').innerHTML;
  }
  const done = justLoaded.length ? `<div class="msg ok"><b>Loaded and saved</b>${justLoaded.map(l => `<br>${l}`).join('')}</div>` : '';
  const missed = failed + done + notes.map(n => `<div class="msg warn">${n}</div>`).join('');
  if (!files.length) { el.innerHTML = missed + (ask ? '<p class="muted">No new files.</p>' : ''); return false; }
  el.innerHTML = `${missed}<h3>${files.length} new file${files.length > 1 ? 's' : ''}</h3>${files.map((f, i) => `<div class="pf-row pf-file"><span>${esc(f.name)}${f.st ? `<br><span class="muted small">${aboutStatement(d, f.id, f.st)}</span>` : ''}</span><select data-file="${i}" aria-label="Account for ${esc(f.name)}"><option value="">Leave it for now</option>${d.accounts.filter(a => !f.st || a.id === f.id).map(a => `<option value="${esc(a.id)}"${a.id === f.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>`).join('')}
    <div class="pf-row"><button class="primary" id="loadF">Load</button></div><div id="loadMsg"></div>`;
  el.querySelector('#loadF').onclick = async (ev) => {
    el.querySelectorAll('[data-file]').forEach(s => { files[+s.dataset.file].id = s.value; });
    skipped.push(...files.filter(f => !f.id).map(f => f.mark));
    if (ready.length) {                                           // saving them by themselves failed: try again
      ev.target.disabled = true;
      if (await saveLoaded(plan, ready.map(f => f.mark), el.querySelector('#loadMsg'), sureOf(ready), aboutFiles(ready))) { for (const f of ready) if (f.from) f.from.loaded = true; checkFolder(false, picked); } else ev.target.disabled = false;
      return;
    }
    const next = d.accounts.find(a => files.some(f => f.id === a.id));
    if (!next) { el.innerHTML = ''; return; }
    openImport(d, next.id, files.filter(f => f.id === next.id), () => { for (const f of files) if (f.id === next.id && f.from) f.from.loaded = true; checkFolder(false, picked); });   // then the next account's
  };
  return false;
}

// ---- everything from the statements ----
const START = '2026-01-01';
const monthName = (m, o = { month: 'short' }) => fmt(`${m}-01`, o);
function statementsCard(d) {
  if (!d.start) return fold('stCard', 'Statements', '', `<p class="muted">Build everything on this page from your statements alone (PDFs, or a CSV download), starting on ${esc(day(START))}. You see the result before it's saved.</p>
    <div class="pf-row"><button class="primary" id="rebuild">Build from statements</button></div><div id="stBox" aria-live="polite"></div>`);
  const rows = d.accounts.map(a => ({ a, t: trail(a, d.start, today()) })), months = rows.find(r => r.t)?.t.months || [];
  const missing = rows.reduce((n, { t }) => n + (t?.months || []).filter(m => m.due && !m.st && !m.csv).length, 0);
  return fold('stCard', 'Statements', missing ? `${missing} missing` : '', `<p class="muted">Balances come from these statements, starting on ${esc(day(d.start))}. Save a missing one in its folder and it's added when you next open this page.</p>
    ${trailTable(rows, months)}${rows.map(trailText).join('')}
    <div class="pf-row"><button id="rebuild">Build again from statements</button></div><div id="stBox" aria-live="polite"></div>`);
}
const trailTable = (rows, months) => `<div class="pf-scroll"><table class="pf-t"><thead><tr><th>Statement</th>${rows.map(({ a }) => `<th class="n">${esc(a.name)}</th>`).join('')}</tr></thead>
  <tbody>${months.map((m, i) => `<tr><td>${esc(monthName(m.month, { month: 'long', year: 'numeric' }))}</td>${rows.map(({ t }) => { const x = t?.months[i]; return `<td class="n${x?.due ? ' pf-low' : ''}">${x?.st ? gbp(x.st.close) : x?.csv ? 'In CSV' : x?.due ? 'Missing' : 'Not out yet'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
function trailText({ a, t }) {
  if (!t) return `<p class="small"><b>${esc(a.name)}:</b> no statements yet.</p>`;
  if (t.csv) return `<p class="small"><b>${esc(a.name)}</b> (from its CSV): ${gbp(t.open)} on ${esc(day(t.from))}, ${gbp(t.ins)} in and ${gbp(-t.outs)} out, makes ${gbp(t.close)} on ${esc(day(t.to))}. ${!t.ok ? 'That\'s not quite what the transactions add up to; the balance typed in is the one used.' : t.agree ? `The starting balance was worked out from the payments that cleared your ${esc(t.agree.map(m => monthName(m, { month: 'long' })).join(', ').replace(/, ([^,]*)$/, ' and $1'))} statements, which all agree.` : 'The starting balance was worked back from the balance you typed.'}</p>`;
  const gap = t.gaps.filter(g => g.change !== null);
  return `<p class="small"><b>${esc(a.name)}:</b> ${gbp(t.open)} on ${esc(day(t.from))}, ${gbp(t.ins)} in and ${gbp(-t.outs)} out${gap.length ? `, and ${gbp(t.change)} over the days with no statement (${gap.map(g => `${esc(day(g.from))} to ${esc(day(g.to))}`).join(', ')})` : ''}, makes ${gbp(t.close)} on ${esc(day(t.to))}. ${t.ok ? 'That matches the statement.' : '<span class="pf-low">That doesn\'t match the statement.</span>'}${a.csv && a.date > t.to ? ` Its CSV brings it to ${gbp(a.balance)} on ${esc(day(a.date))}.` : ''}</p>`;
}
/** Every statement in the accounts' folders and CSV file since the start day: {list: [{id, st, mark}], csvs: [{id, file, mark}], notes: [html]}. */
async function allStatements(d) {
  await lookInside(d, true);
  const groups = await groupFolders(Object.fromEntries(d.accounts.map(a => [a.id, folderFor(a.id)]))), list = [], csvs = [], notes = [], got = new Set();
  if (!groups.length) notes.push('Choose your main folder at the bottom of the page first.');
  for (const g of groups) try {
    if (!await mayRead(g.h, true)) { notes.push(`The browser needs your permission to read <b>${esc(g.h.name)}</b>. Click the button again and choose Allow.`); continue; }
    const { files, missed } = await filesIn(g.h, Date.parse(START));
    if (missed.length) notes.push(`Couldn't read ${missed.map(esc).join(', ')}. If it's still in iCloud, open it once in Finder so it downloads, then try again.`);
    for (const f of files.filter(x => !x.bytes)) {
      const id = g.ids.length === 1 ? g.ids[0] : whichAccount(d, f.name, f.text), a = d.accounts.find(x => x.id === id), file = a ? readFor(a, f.text) : { error: 'It isn\'t clear which account it\'s for.' };
      if (file.error) notes.push(`<b>${esc(f.name)}</b> in ${esc(g.h.name)} was left out. ${esc(file.error)}`);
      else if (file.to >= START) csvs.push({ id, file, mark: await fingerprint(f.text) });
    }
    for (const f of files.filter(x => x.bytes)) {
      const st = await readPdf(f.bytes), id = accountOf(d, st.issuer);
      if (st.date && st.date < START) continue;
      if (st.error || !g.ids.includes(id)) { notes.push(`<b>${esc(f.name)}</b> in ${esc(g.h.name)} was left out. ${esc(st.error || 'It\'s a statement for another account.')}`); continue; }
      if (got.has(`${id}|${st.date}`)) continue;                 // the same statement saved twice
      got.add(`${id}|${st.date}`); list.push({ id, st, mark: await fingerprint(f.bytes) });
    }
  } catch { notes.push(`<b>${esc(g.h.name)}</b> couldn't be read. Choose it again at the bottom of the page.`); }
  return { list, csvs, notes };
}
async function rebuild(d, typed = {}) {
  const box = view.querySelector('#stBox'), btn = view.querySelector('#rebuild');
  btn.disabled = true; box.innerHTML = '<p class="muted">Reading your statements…</p>';
  const { list, csvs, notes } = await allStatements(d);
  btn.disabled = false;
  const warn = notes.map(n => `<div class="msg warn">${n}</div>`).join('');
  if (!list.length && !csvs.length) { box.innerHTML = `${warn}<div class="msg warn">No statements since ${esc(day(START))} were found.</div>`; return; }
  const r = fromStatements(d, list, START, today(), csvs, typed);
  if (r.missing.length) { box.innerHTML = `${warn}<div class="msg bad">There's no statement for ${esc(r.missing.join(' or '))}. Add at least the latest one, or a CSV, then try again.</div>`; return; }
  if (r.ask.length) {                                             // a CSV on its own, with nothing to work the balance out from
    const who = r.ask.map(id => d.accounts.find(a => a.id === id));
    box.innerHTML = `${warn}<form class="pf-form"><p>A CSV file has no balance in it, so type what the bank shows now.</p><div class="pf-fields">${who.map(a => `<label>${owes(a) ? `Owed on ${esc(a.name)} (£)` : `${esc(a.name)} balance (£)`}<input name="${esc(a.id)}" type="number" step="0.01" required></label>`).join('')}</div><div class="pf-row"><button class="primary">Continue</button></div></form>`;
    const f = box.querySelector('form');
    f.onsubmit = (e) => { e.preventDefault(); rebuild(d, Object.fromEntries(who.map(a => [a.id, owes(a) ? -f.elements[a.id].value : +f.elements[a.id].value]))); };
    return;
  }
  const rows = r.data.accounts.map(a => ({ a, t: trail(a, START, today()) })), when = p => p.every === 'month' ? `${nth(p.day)} of the month` : day(p.date);
  const tick = (p, i, k, on, more) => `<label class="pf-tick"><input type="checkbox" name="${k}" value="${i}"${on ? ' checked' : ''}><span>${esc(p.name)}, ${esc(when(p))}${more}</span><span>${gbp(p.amount)}</span></label>`;
  box.innerHTML = `${warn}<form class="pf-form"><h3>${list.length} statement${list.length === 1 ? '' : 's'}${csvs.length ? ` and ${csvs.length} CSV file${csvs.length > 1 ? 's' : ''}` : ''}, ${r.data.accounts.reduce((n, a) => n + a.tx.length, 0)} transactions</h3>
    ${trailTable(rows, rows[0].t.months)}${rows.map(trailText).join('')}
    <h3>Regular payments found in them</h3><p class="muted small">Untick any that have stopped.</p>${r.regular.map((p, i) => tick(p, i, 'reg', !p.late, p.late ? ` (last on ${esc(day(p.last))})` : '')).join('')}
    ${r.by_hand.length ? `<h3>Not in any statement</h3><p class="muted small">These are still to come, so only you know about them. Untick any you don't want in the forecast.</p>${r.by_hand.map((p, i) => tick(p, i, 'hand', true, '')).join('')}` : ''}
    <p class="small">Saving replaces all the figures on this page, for both of you. You can go back afterwards with Undo a change.</p>
    <div class="pf-row"><button class="primary">Save</button><button type="button" id="keep">Download a copy of the old figures</button><button type="button" id="no">Cancel</button></div><div id="stMsg"></div></form>`;
  box.querySelector('#no').onclick = () => { box.innerHTML = ''; };
  box.querySelector('#keep').onclick = backup;
  box.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const on = k => [...box.querySelectorAll(`[name=${k}]:checked`)].map(x => +x.value), n = structuredClone(r.data);
    n.plans = [...on('reg').map(i => r.data.plans[i]), ...on('hand').map(i => r.by_hand[i])];
    n.seen = [...new Set([...list, ...csvs].map(f => f.mark))].slice(-200);
    const no = why(n), msg = box.querySelector('#stMsg');
    if (no) { msg.innerHTML = `<div class="msg bad">${esc(no)}</div>`; return; }
    justLoaded = []; skipped = [];
    saveAndShow(n, msg, 'Built from your statements', n.accounts.map(a => a.id)).then(ok => { if (ok) checkFolder(false); });
  };
}

/** Today's balances, as the banks' own apps show them. */
function openBalances(d) {
  const box = view.querySelector('#loadBox');
  box.innerHTML = `<form class="pf-form"><h3>Update balances</h3><p class="muted small">Type what your bank and card apps show now. Leave one empty to keep it as it is.</p><div class="pf-fields">
    ${d.accounts.map(a => `<label>${owes(a) ? `Owed on ${esc(a.name)} (£)` : `${esc(a.name)} balance (£)`}<input name="${esc(a.id)}" type="number" step="0.01" inputmode="decimal" placeholder="${owes(a) ? -a.balance : a.balance}"></label>`).join('')}</div>
    <div class="pf-row"><button class="primary">Save</button><button type="button" id="no">Cancel</button></div><div id="impMsg"></div></form>`;
  const f = box.querySelector('form'); box.scrollIntoView({ block: 'nearest' }); f.querySelector('input').focus();
  box.querySelector('#no').onclick = () => { box.innerHTML = ''; };
  f.onsubmit = (e) => {
    e.preventDefault();
    const b = {}; for (const a of d.accounts) { const v = f.elements[a.id].value.trim(); if (v !== '') b[a.id] = owes(a) ? -v : +v; }
    if (Object.keys(b).length) saveAndShow(setBalances(saved.data, b, today()), box.querySelector('#impMsg'), 'Balances updated', Object.keys(b));
  };
}

function wireImport(d) {
  view.querySelector('#rebuild')?.addEventListener('click', () => rebuild(d));
  view.querySelector('#balB')?.addEventListener('click', () => openBalances(d));
  view.querySelector('#checkF')?.addEventListener('click', () => { skipped = []; checkFolder(true); });
  const add = view.querySelector('#addI');
  view.querySelector('#addF')?.addEventListener('click', () => add.click());
  add?.addEventListener('change', async () => {
    const picked = [], bad = [], el = view.querySelector('#found'); el.innerHTML = '<p class="muted">Reading…</p>';
    for (const file of add.files) try {
      if (!/\.(csv|pdf)$/i.test(file.name) || file.size > 20e6) { bad.push(file.name); continue; }
      const c = await contents(file); picked.push({ name: file.name, ...c, mark: await fingerprint(c.bytes || c.text) });
    } catch { bad.push(file.name); }
    add.value = ''; justLoaded = []; skipped = []; el.innerHTML = '';
    if (picked.length) await checkFolder(false, picked);
    if (bad.length) view.querySelector('#found').insertAdjacentHTML('beforeend', `<div class="msg warn">Couldn't read ${bad.map(esc).join(', ')}. Choose a PDF statement or a CSV file; if it's in iCloud, open it once in Files so it downloads.</div>`);
  });
  view.querySelector('#toFolder')?.addEventListener('click', e => { e.preventDefault(); const f = view.querySelector('#folderCard'); f.open = true; f.scrollIntoView({ behavior: 'smooth' }); });
}

// ---- regular and planned payments ----
const GROUPS = ['Household and property bills', 'Mortgages', 'Rent', 'Salary', 'Other regular income', 'Tax', 'Other'];
const nth = n => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
function plansCard(d) {
  const sug = suggestions(d), rows = d.plans.map((p, i) => ({ p, i })).filter(({ p }) => p.every === 'month' || p.date > d.accounts.find(a => a.kind === 'bank').date)
    .sort((a, b) => (a.p.every === 'month') - (b.p.every === 'month') || (a.p.day || 0) - (b.p.day || 0) || String(a.p.date).localeCompare(String(b.p.date)));
  return fold('plans', 'Regular and planned payments', sug.length ? `${sug.length} to check` : '', `
    <p class="muted">The forecast uses this list. Regular amounts update themselves when you load newer transactions.</p>
    ${sug.length ? `<div class="msg warn"><b>These look regular. Add them?</b>${sug.map((s, i) => `<div class="pf-row"><span>${esc(s.text)}: ${gbp(s.amount)}, about the ${nth(s.day)}</span><button data-sug="${i}">Add</button><button data-ign="${i}">Ignore</button></div>`).join('')}</div>` : ''}
    <div class="pf-row"><button id="newPlan">Add a payment</button></div><div id="planBox"></div>
    <div class="pf-scroll pf-tall"><table class="pf-t"><thead><tr><th>Payment</th><th>When</th><th class="n">Amount</th><th></th></tr></thead><tbody>
    ${rows.map(({ p, i }) => `<tr><td>${esc(p.name)}</td><td class="d">${p.every === 'month' ? `${nth(p.day)} of the month${p.from && p.from > today() ? `, from ${esc(day(p.from))}` : ''}` : esc(day(p.date))}</td><td class="n">${homeOf(d, p) ? `<span class="muted small">From the ${esc(homeOf(d, p).home.name)} tab</span>` : gbp(p.amount)}</td><td class="d"><button class="pf-mini" data-edit="${i}" aria-label="Edit ${esc(p.name)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`);
}
/** The form for a payment on the list, drawn in box. i: its place on the list, null for a new one. */
function planForm(d, p, i, box) {
  const tomorrow = dayAfter(d.accounts.find(a => a.kind === 'bank').date);
  const m = p.every === 'month', home = homeOf(d, p)?.home, opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
  box.innerHTML = `<form class="pf-form"><h3>${i === null ? 'Add a payment' : 'Edit payment'}</h3><div class="pf-fields">
    <label>Name<input name="name" required maxlength="80" value="${esc(p.name || '')}"></label>
    <label>Money<select name="dir">${opt('-', 'Out', !(p.amount > 0))}${opt('+', 'In', p.amount > 0)}</select></label>
    <label>Amount (£)<input name="amount" type="number" step="0.01" min="0.01" required value="${p.amount ? Math.abs(p.amount) : ''}"${home ? ' readonly' : ''}>${home ? `<span class="muted small">Worked out for each month from the ${esc(home.name)} tab</span>` : ''}</label>
    <label>How often<select name="every">${opt('month', 'Every month', m)}${opt('once', 'Once', !m)}</select></label>
    <label data-for="month">Day of the month<input name="day" type="number" min="1" max="31" value="${p.day || ''}"></label>
    <label data-for="once">Date<input name="date" type="date" min="${esc(tomorrow)}" value="${esc(p.date || '')}"></label>
    <label>Type<select name="group">${[...new Set([...GROUPS, ...(p.group ? [p.group] : [])])].map(g => opt(g, g, g === p.group)).join('')}</select></label>
    <label>Words the bank uses for it<input name="match" maxlength="120" value="${esc(p.match || '')}"></label></div>
    <p class="muted small">Copy a few words from the bank's description, so the page can tell when it's been paid.</p>
    <div class="pf-row"><button class="primary">Save</button><button type="button" id="pNo">Cancel</button>${i === null ? '' : '<button type="button" class="danger" id="pDel">Remove</button>'}</div><div id="pMsg"></div></form>`;
  const f = box.querySelector('form'), msg = box.querySelector('#pMsg');
  const swap = () => box.querySelectorAll('[data-for]').forEach(l => { const on = l.dataset.for === f.every.value; l.classList.toggle('hidden', !on); l.querySelector('input').required = on; l.querySelector('input').disabled = !on; });
  f.every.onchange = swap; swap(); f.name.focus();
  box.scrollIntoView({ block: 'nearest' });
  const put = (fn, done, what) => { const n = structuredClone(saved.data); fn(n); const no = why(n); if (no) { msg.innerHTML = `<div class="msg bad">${esc(no)}</div>`; return; } saveAndShow(n, msg, done, undefined, what); };
  box.querySelector('#pNo').onclick = () => { box.innerHTML = ''; };
  box.querySelector('#pDel')?.addEventListener('click', () => put(n => n.plans.splice(i, 1), 'Payment removed', `${p.name}: removed`));
  f.onsubmit = ev => {
    ev.preventDefault();
    const month = f.every.value === 'month', q = { ...p, name: f.elements.name.value.trim(), group: f.group.value, every: f.every.value, amount: Math.round((f.dir.value === '-' ? -1 : 1) * f.amount.value * 100) / 100, match: f.match.value.trim() };
    if (month) { q.day = +f.day.value; delete q.date; } else { q.date = f.date.value; delete q.day; delete q.from; delete q.until; }
    put(n => { if (i === null) n.plans.push({ ...q, mine: true }); else n.plans[i] = q; }, 'Payment saved', `${q.name}: ${i === null ? 'added' : 'changed'}, ${gbp(q.amount)}${month ? ' a month' : ` on ${day(q.date)}`}`);
  };
}
function wirePlans(d) {
  const box = view.querySelector('#planBox'), sug = suggestions(d), open = (p, i) => planForm(d, p, i, box);
  view.querySelector('#newPlan').onclick = () => open({ every: 'month' }, null);
  view.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => open(d.plans[+b.dataset.edit], +b.dataset.edit); });
  view.querySelectorAll('[data-sug]').forEach(b => { b.onclick = () => { const s = sug[+b.dataset.sug]; open({ every: 'month', name: s.text, amount: s.amount, day: s.day, match: s.text, group: s.amount > 0 ? 'Other regular income' : GROUPS[0] }, null); }; });
  view.querySelectorAll('[data-ign]').forEach(b => { b.onclick = () => { const n = structuredClone(saved.data); n.ignored = [...(n.ignored || []), key(sug[+b.dataset.ign].text)]; saveAndShow(n, box, 'Ignored', undefined, `${sug[+b.dataset.ign].text}: ignored as a regular payment`); }; });
}
// ---- payments ahead: each one can be changed or removed by itself ----
const dayAfter = s => new Date(Date.parse(s) + 864e5).toISOString().slice(0, 10);
const COLS = [['date', 'Date', 'd'], ['item', 'Item'], ['amount', 'Amount', 'm'], ['balance', 'Balance', 'n'], ['basis', 'Based on']];
function aheadCard(d, rows) {
  if (!d) return `<div class="card"><h2>Payments ahead</h2>${table(rows, COLS, true)}</div>`;
  const gone = (d.changes || []).filter(c => c.skip && c.was?.date > d.accounts.find(a => a.kind === 'bank').date);
  return `<div class="card" id="ahead"><h2>Payments ahead</h2><div class="pf-row"><button id="addAhead">Add a payment</button></div><div id="aheadBox"></div>
    <div class="pf-scroll pf-tall"><table class="pf-t"><thead><tr>${COLS.map(([, h, t]) => `<th${'nmr'.includes(t || '-') ? ' class="n"' : ''}>${h}</th>`).join('')}<th></th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr>${COLS.map(([k, , t]) => cell(r[k], t)).join('')}<td class="d"><button class="pf-mini" data-aedit="${i}" aria-label="Edit ${esc(r.item)}, ${esc(day(r.date))}">Edit</button> <button class="pf-mini" data-adel="${i}" aria-label="Delete ${esc(r.item)}, ${esc(day(r.date))}">Delete</button></td></tr>`).join('')}</tbody></table></div>
    ${gone.length || d.noAllowance ? `<details><summary>Deleted (${gone.length + (d.noAllowance ? 1 : 0)})</summary>${gone.map(c => `<div class="pf-row"><span>${esc(c.was.item)}, ${esc(day(c.was.date))}: ${gbp(c.was.amount)}</span><button data-back="${esc(c.key)}">Put back</button></div>`).join('')}${d.noAllowance ? '<div class="pf-row"><span>One-off transfers, every week</span><button id="weekOn">Put back</button></div>' : ''}</details>` : ''}</div>`;
}
function wireAhead(d, rows) {
  const box = view.querySelector('#aheadBox'), clear = () => { box.innerHTML = ''; };
  const save = (n, done, what) => { const no = why(n), el = box.querySelector('#aMsg') || box; if (no) { el.innerHTML = `<div class="msg bad">${esc(no)}</div>`; return; } saveAndShow(n, el, done, undefined, what); };
  const edited = fn => { const n = structuredClone(saved.data); fn(n); return n; };
  const show = html => { box.innerHTML = html; box.querySelector('#aNo').onclick = clear; box.scrollIntoView({ block: 'nearest' }); };
  view.querySelector('#addAhead').onclick = () => planForm(d, { every: 'once' }, null, box);
  view.querySelectorAll('[data-aedit]').forEach(b => { b.onclick = () => {
    const r = rows[+b.dataset.aedit];
    if (r.kind === 'once') return planForm(d, d.plans[r.plan], r.plan, box);
    show(`<form class="pf-form"><h3>${esc(r.item)}, ${esc(day(r.date))}</h3><div class="pf-fields">
      <label>Money<select name="dir"><option value="-"${r.amount < 0 ? ' selected' : ''}>Out</option><option value="+"${r.amount > 0 ? ' selected' : ''}>In</option></select></label>
      <label>Amount (£)<input name="amount" type="number" step="0.01" min="0.01" required value="${Math.abs(r.amount)}"></label>
      <label>Date<input name="date" type="date" required min="${esc(dayAfter(d.accounts.find(a => a.kind === 'bank').date))}" value="${esc(r.date)}"></label></div>
      <p class="muted small">This changes only this one.</p>
      <div class="pf-row"><button class="primary">Save</button>${r.kind === 'month' ? '<button type="button" id="aAll">Change every month instead</button>' : ''}${r.changed ? '<button type="button" id="aUndo">Undo my change</button>' : ''}<button type="button" id="aNo">Cancel</button></div><div id="aMsg"></div></form>`);
    const f = box.querySelector('form'); f.amount.focus();
    box.querySelector('#aAll')?.addEventListener('click', () => planForm(d, d.plans[r.plan], r.plan, box));
    box.querySelector('#aUndo')?.addEventListener('click', () => save(changeAhead(saved.data, r.key, null), 'Change undone'));
    f.onsubmit = (e) => { e.preventDefault(); save(changeAhead(saved.data, r.key, { date: f.date.value, amount: Math.round((f.dir.value === '-' ? -1 : 1) * f.amount.value * 100) / 100 }), 'Payment changed', `${r.item} on ${day(r.date)}: only this one changed`); };
  }; });
  view.querySelectorAll('[data-adel]').forEach(b => { b.onclick = () => {
    const r = rows[+b.dataset.adel], many = { month: 'Delete every month', week: 'Delete every week' }[r.kind];
    show(`<div class="pf-form"><h3>Delete ${esc(r.item)}, ${esc(day(r.date))}?</h3><p class="muted small">It only leaves this forecast. The payment itself isn't cancelled.</p>
      <div class="pf-row"><button class="danger" id="aOne">${many ? 'Delete only this one' : 'Delete'}</button>${many ? `<button class="danger" id="aMany">${many}</button>` : ''}<button id="aNo">Cancel</button></div><div id="aMsg"></div></div>`);
    box.querySelector('#aOne').onclick = () => save(r.kind === 'once' ? edited(n => n.plans.splice(r.plan, 1)) : changeAhead(saved.data, r.key, { skip: true, was: { item: r.item, date: r.date, amount: r.amount } }), 'Payment deleted', `${r.item} on ${day(r.date)}: deleted`);
    box.querySelector('#aMany')?.addEventListener('click', () => save(edited(n => { if (r.kind === 'week') n.noAllowance = true; else n.plans.splice(r.plan, 1); }), 'Payments deleted', `${r.item}: deleted for every month`));
  }; });
  view.querySelectorAll('[data-back]').forEach(b => { b.onclick = () => save(changeAhead(saved.data, b.dataset.back, null), 'Payment put back', `${b.dataset.back.split('|')[0]}: put back`); });
  view.querySelector('#weekOn')?.addEventListener('click', () => save(edited(n => { delete n.noAllowance; }), 'Payments put back', 'One-off transfers: put back'));
}
// ---- transactions: a tab for each account, and for any person ----
let txTab = null;      // the tab shown (an account's id, or person:<place on the list>), kept while the page is open
const TX = [['date', 'Date', 'd'], ['text', 'Description'], ['amount', 'Amount', 'm']];
const moved = (a, p) => `${p.tx.length} transaction${p.tx.length === 1 ? '' : 's'}: ${gbp(-p.outs)} ${owes(a) ? 'spent' : 'out'}, ${gbp(p.ins)} ${owes(a) ? 'paid off or refunded' : 'in'}`;
const txTabs = d => [...d.accounts.map(a => ({ id: a.id, name: a.name })), ...(d.people || []).map((p, i) => ({ id: `person:${i}`, name: p.name, person: p }))];
/** What's in a person's tab. rows: the payments ahead, for when their next one is expected. */
function personHtml(d, p, rows) {
  const g = personOf(d, p), got = g.tx.filter(t => t.amount > 0), next = g.plan >= 0 ? rows.find(r => r.plan === g.plan) : null, bank = d.accounts.find(a => a.kind === 'bank');
  const tile = (h, v, more = '') => `<div class="card"><div class="small muted">${h}</div><div class="pf-num">${v}</div><div class="small muted">${more}</div></div>`;
  if (p.loan) {
    const l = loanOf(d, p), WHAT = { borrowed: 'Borrowed', interest: 'Interest', paid: 'Payment', missed: 'Missed payment' }, last = l.rows.findLast(r => r.what === 'paid'), years = [...new Set(l.rows.map(r => r.date.slice(0, 4)))].reverse();
    const list = y => table(l.rows.filter(r => r.date.startsWith(y)).reverse().map(r => ({ date: r.date, what: WHAT[r.what], add: r.what === 'borrowed' || r.what === 'interest' ? gbp(r.amount) : '', paid: r.what === 'paid' ? gbp(r.amount) : '', left: gbp(r.left) })), [['date', 'Date', 'd'], ['what', 'What'], ['add', 'Added', 'r'], ['paid', 'Paid', 'r'], ['left', 'Left to pay', 'r']], true);
    const about = y => { const s = w => l.rows.filter(r => r.what === w && r.date.startsWith(y)).reduce((a, r) => a + r.amount, 0); return `${gbp(s('paid'))} paid, ${gbp(s('interest'))} interest${s('borrowed') ? `, ${gbp(s('borrowed'))} borrowed` : ''}`; };
    return `<div class="pf-tiles">${tile('Left to pay', gbp(l.left), l.ends ? `Paid off around ${esc(fmt(`${l.ends}-01`, { month: 'long', year: 'numeric' }))}` : '')}${tile('Borrowed', gbp(l.borrowed))}${tile('Interest so far', gbp(l.interest), `${+(p.loan.rate * 100).toFixed(2)}% a year`)}${tile('Paid back', gbp(l.paid))}
        ${last ? tile('Last payment', gbp(last.amount), esc(day(last.date))) : ''}${next ? tile('Next expected', gbp(next.amount), esc(day(next.date))) : ''}</div>
      ${years.map((y, i) => `<details${i ? '' : ' open'}><summary>${y}<span class="muted small">${about(y)}</span></summary>${list(y)}</details>`).join('')}
      <p class="muted small">A new payment is added here, with that month's interest, when a newer bank file loads. Bank up to date to ${esc(day(bank.date))}, by the words the bank uses: ${esc(p.match.split('|').join(', '))}. Money paid to them with those words counts as borrowed.</p>
      <div class="pf-row"><button id="editPerson">Edit this tab</button></div><div id="personBox"></div>`;
  }
  return `<div class="pf-tiles">${tile('Received', gbp(g.ins), got.length ? `${got.length} payment${got.length === 1 ? '' : 's'} since ${esc(day(got.at(-1).date))}` : 'Nothing yet')}
      ${got.length ? tile('Last payment', gbp(got[0].amount), esc(day(got[0].date))) : ''}${next ? tile('Next expected', gbp(next.amount), esc(day(next.date))) : ''}${g.outs ? tile('Paid out to them', gbp(-g.outs)) : ''}</div>
    ${g.missed.length ? `<p class="small">Nothing came in ${esc(g.missed.map(m => fmt(`${m}-01`, { month: 'long', year: 'numeric' })).join(', '))}.</p>` : ''}
    ${g.tx.length ? table(g.tx, [['date', 'Date', 'd'], ['text', 'Description'], ['account', 'Account'], ['amount', 'Amount', 'm']], true) : '<p class="muted">No transactions with these words yet.</p>'}
    <p class="muted small">New payments appear here when you load a newer file. Up to date to ${esc(day(bank.date))}, by the words the bank uses: ${esc(p.match.split('|').join(', '))}.</p>
    <div class="pf-row"><button id="editPerson">Edit this tab</button></div><div id="personBox"></div>`;
}
function personForm(d, i, box) {
  const p = i === null ? { name: '', match: '' } : d.people[i];
  box.innerHTML = `<form class="pf-form"><h3>${i === null ? 'Add a tab for a person' : 'Edit this tab'}</h3><div class="pf-fields"><label>Name<input name="who" required maxlength="40" value="${esc(p.name)}"></label>
    <label>Words the bank uses for them<input name="match" required maxlength="120" value="${esc(p.match)}"></label></div><p class="muted small">Copy a few words from a transaction's description. Put | between different wordings.</p>
    <div class="pf-row"><button class="primary">Save</button><button type="button" id="hNo">Cancel</button>${i === null ? '' : '<button type="button" class="danger" id="hDel">Remove this tab</button>'}</div><div id="hMsg"></div></form>`;
  const f = box.querySelector('form'), msg = box.querySelector('#hMsg'), put = (fn, done, tab, what) => { const n = structuredClone(saved.data); n.people ??= []; fn(n.people); if (!n.people.length) delete n.people;
    const no = why(n); if (no) { msg.innerHTML = '<div class="msg bad">Type a name and at least three letters the bank uses.</div>'; return; } const was = txTab; txTab = tab; saveAndShow(n, msg, done, undefined, what).then(ok => { if (!ok) txTab = was; }); };
  f.who.focus(); box.scrollIntoView({ block: 'nearest' });
  box.querySelector('#hNo').onclick = () => { box.innerHTML = ''; };
  box.querySelector('#hDel')?.addEventListener('click', e => { if (p.loan && !e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Remove it and its loan record?'; return; } put(l => l.splice(i, 1), 'Tab removed', null, `${p.name}'s tab: removed`); });
  f.onsubmit = (e) => { e.preventDefault(); const q = { ...p, name: f.who.value.trim(), match: f.match.value.trim() }; put(l => { if (i === null) l.push(q); else l[i] = q; }, 'Tab saved', `person:${i ?? (d.people || []).length}`, `${q.name}'s tab: ${i === null ? 'added' : 'changed'}`); };
}
function txCard(d) {
  const tabs = txTabs(d);
  if (!tabs.some(t => t.id === txTab)) txTab = tabs[0].id;
  return `<div class="card" id="txCard"><div class="pf-tabs" role="tablist" aria-label="Accounts and people">
    ${tabs.map(t => `<button role="tab" id="tab-${esc(t.id)}" data-tx="${esc(t.id)}" aria-controls="txPane">${esc(t.name)}</button>`).join('')}</div><div id="txPane" role="tabpanel"></div><div class="pf-row"><button id="addPerson">Add a tab for a person</button></div><div id="addPersonBox"></div></div>`;
}
function wireTx(d, rows) {
  const tabs = [...view.querySelectorAll('[data-tx]')], pane = view.querySelector('#txPane');
  const show = (id) => {
    txTab = id;
    tabs.forEach(t => { const on = t.dataset.tx === id; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
    pane.setAttribute('aria-labelledby', `tab-${id}`);
    const person = txTabs(d).find(t => t.id === id).person;
    if (person) { pane.innerHTML = personHtml(d, person, rows); pane.querySelector('#editPerson').onclick = () => personForm(d, d.people.indexOf(person), pane.querySelector('#personBox')); return; }
    const a = d.accounts.find(x => x.id === id), g = byMonths(a.tx);
    pane.innerHTML = !g.from ? '<p class="muted">No transactions yet.</p>' : `<h3>Latest month: ${esc(day(g.from))} to ${esc(day(g.latest.tx[0].date))}</h3><p class="muted small">${moved(a, g.latest)}</p>${table(g.latest.tx, TX, true)}
      ${g.months.length ? `<h3>Older</h3>${g.months.map((m, i) => `<details data-month="${i}"><summary>${esc(fmt(`${m.month}-01`, { month: 'long', year: 'numeric' }))}${m.to ? `, up to ${esc(fmt(m.to, { day: 'numeric', month: 'short' }))}` : ''}<span class="muted small">${moved(a, m)}</span></summary></details>`).join('')}` : ''}`;
    pane.querySelectorAll('[data-month]').forEach(el => el.addEventListener('toggle', () => { if (el.open && !el.querySelector('table')) el.insertAdjacentHTML('beforeend', table(g.months[+el.dataset.month].tx, TX, true)); }));
  };
  tabs.forEach((t, i) => {
    t.onclick = () => show(t.dataset.tx);
    t.onkeydown = (e) => { const to = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (to === undefined) return; const n = tabs[(to + tabs.length) % tabs.length]; show(n.dataset.tx); n.focus(); };
  });
  view.querySelector('#addPerson').onclick = () => personForm(d, null, view.querySelector('#addPersonBox'));
  show(txTab);
}



// ---- a tab for each let home: the bills, each tenant's share and what to send them ----
const homeMonth = ym => fmt(`${ym}-01`, { month: 'long', year: 'numeric' });
const nextYm = ym => dayAfter(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).toISOString().slice(0, 10)).slice(0, 7);
/** The month to show first: the newest one whose bills are both in, else the newest. */
const homeNow = rows => rows.findLast(r => r.ready) || rows.at(-1);
function homePage(d, home, i) {
  const rows = homeMonths(d, home), now = homeNow(rows), wait = rows.slice(rows.indexOf(now) + 1), bank = d.accounts.find(a => a.kind === 'bank'), ahead = homeAhead(d, home, figures(d).until.slice(0, 7)).filter(r => r.month > now.month);
  const from = (f, w) => f === 'bank' ? 'From the bank' : f === 'expected' ? 'Same as last month until it\'s taken' : f === 'record' ? w : 'Not in yet';
  const paid = p => p.own ? 'You pay this' : p.paid ? `Paid ${esc(day(p.paid))}` : p.tracked ? `Not in ${esc(bank.name)} by ${esc(day(bank.date))}` : `Not looked for in ${esc(bank.name)}`;
  const bill = (h, v, f, w) => `<div class="card"><div class="small muted">${esc(h)}</div><div class="pf-num">${v === null ? '–' : gbp(v)}</div><div class="small muted">${from(f, w)}</div></div>`;
  const years = [...new Set(rows.map(r => r.month.slice(0, 4)))].reverse(), names = y => [...new Set(rows.filter(r => r.month.startsWith(y)).flatMap(r => r.parts.map(p => p.name)))];
  const list = y => { const n = names(y); return table(rows.filter(r => r.month.startsWith(y)).reverse().map(r => ({ month: homeMonth(r.month), e: r.energy === null ? 'Not in yet' : gbp(r.energy), w: r.water === null ? '' : gbp(r.water), t: r.ready ? gbp(r.total) : '',
    ...Object.fromEntries(n.map((x, k) => { const p = r.parts.find(q => q.name === x); return [`p${k}`, p && r.ready ? `${gbp(p.amount)}${p.paid ? ' ✓' : ''}` : '']; })) })), [['month', 'Month'], ['e', home.energy.name, 'r'], ['w', home.water.name, 'r'], ['t', 'Total', 'r'], ...n.map((x, k) => [`p${k}`, x, 'r'])]); };
  return `<div class="pf-head"><h1>${esc(home.name)}</h1>
      <p>${now.ready ? `<b>${esc(homeMonth(now.month))}</b>'s bills come to <b>${gbp(now.total)}</b>. The shares below are ready to send.` : `Waiting for ${esc(homeMonth(now.month))}'s bills.`}${wait.length ? ` ${esc(homeMonth(wait.at(-1).month))} is next, once its ${esc(home.energy.name)} bill and ${esc(home.water.name.toLowerCase())} payment are in.` : ''}</p></div>
    <form class="card" data-split><h2>Each tenant's share</h2><div class="pf-fields">${home.tenants.map(t => `<label>${esc(t.name)} (%)<input name="pct" inputmode="decimal" required value="${t.pct}"></label>`).join('')}
      <label>Starting with<select name="from">${[nextYm(now.month), now.month].map(m => `<option value="${m}">${esc(homeMonth(m))}'s bills</option>`).join('')}</select></label></div>
      <p class="muted small">Total: <b data-sum>100%</b>. Earlier months keep the shares they were billed at.</p><div class="pf-row"><button class="primary" disabled>Save shares</button></div><div data-smsg></div></form>
    <div class="pf-tiles">${bill(home.energy.name, now.energy, now.energyFrom, 'From the bill')}${bill(home.water.name, now.water, now.waterFrom, 'Typed in')}<div class="card"><div class="small muted">Total</div><div class="pf-num">${gbp(now.total)}</div></div></div>
    <div class="card"><h2>${esc(homeMonth(now.month))}: what each tenant pays</h2>${now.ready ? now.parts.map((p, k) => `<div class="pf-row pf-file"><span><b>${esc(p.name)}</b> (${p.pct}%)<br><span class="small muted">${paid(p)}</span></span><span class="pf-num">${gbp(p.amount)}</span>${p.own ? '' : `<button data-copy="${k}" aria-label="Copy the message for ${esc(p.name)}">Copy message</button>`}</div>`).join('') : '<p class="muted">They show here when both bills are in.</p>'}
      ${now.ready ? `<details><summary>See the message</summary><p class="pf-msg">${esc(billMessage(home, now, now.parts[0]))}</p></details>` : ''}
      <div class="pf-row"><button data-bills>Add or change a bill</button></div><div data-billbox></div></div>
    ${ahead.length ? `<div class="card"><h2>Coming months</h2><p class="muted small">${esc(home.energy.name)} is expected to be the same as that month last year until its bill comes, and ${esc(home.water.name.toLowerCase())} the same as now. The Cash flow tab uses these.</p>${table(ahead.map(r => ({ month: homeMonth(r.month), e: `${gbp(r.energy || 0)}${['last year', 'latest'].includes(r.energyFrom) ? '' : ' (bill in)'}`, w: gbp(r.water || 0), t: gbp(r.total), ...Object.fromEntries(r.parts.map((p, k) => [`p${k}`, gbp(p.amount)])) })), [['month', 'Month'], ['e', home.energy.name, 'r'], ['w', home.water.name, 'r'], ['t', 'Total', 'r'], ...ahead[0].parts.map((p, k) => [`p${k}`, p.name, 'r'])])}</div>` : ''}
    <div class="card"><h2>Every month</h2><p class="muted small">✓ means the payment is in ${esc(bank.name)}.</p>${years.map((y, k) => `<details${k ? '' : ' open'}><summary>${y}</summary>${list(y)}</details>`).join('')}</div>`;
}
function wireHome(d, home, i) {
  const el = view.querySelector(`#home-${i}`), rows = homeMonths(d, home), now = homeNow(rows), box = el.querySelector('[data-billbox]');
  el.querySelectorAll('[data-copy]').forEach(b => { b.onclick = async () => {
    const text = billMessage(home, now, now.parts[+b.dataset.copy]);
    try { await navigator.clipboard.writeText(text); toast('Message copied'); } catch { const m = el.querySelector('.pf-msg'); m.textContent = text; m.closest('details').open = true; toast('Copy it from the message below'); }
  }; });
  const s = el.querySelector('[data-split]'), pcts = () => [...s.querySelectorAll('[name=pct]')].map(x => x.value.trim() === '' ? NaN : Number(x.value.replace('%', ''))), out = s.querySelector('[data-smsg]');
  s.oninput = () => { const p = pcts(), sum = Math.round(p.reduce((a, x) => a + x, 0) * 100) / 100; s.querySelector('[data-sum]').textContent = Number.isFinite(sum) ? `${sum}%` : '–'; s.querySelector('button').disabled = p.every((x, k) => x === home.tenants[k].pct); out.innerHTML = ''; };
  s.onsubmit = e => { e.preventDefault(); const p = pcts(), no = splitWrong(p); if (no) { out.innerHTML = `<div class="msg bad">${esc(no)}</div>`; return; }
    const n = structuredClone(saved.data); n.homes[i] = setSplit(d, n.homes[i], p, s.from.value); saveAndShow(n, out, 'Shares saved', undefined, `${home.name} shares from ${homeMonth(s.from.value)}: ${home.tenants.map((q, k) => `${q.name} ${p[k]}%`).join(', ')}`); };
  el.querySelector('[data-bills]').onclick = () => {
    const pick = [...rows].reverse().slice(0, 12), first = pick.find(r => !r.ready) || pick[0];
    box.innerHTML = `<form class="pf-form"><h3>Add or change a bill</h3><div class="pf-fields"><label>Month<select name="month">${pick.map(r => `<option value="${r.month}"${r === first ? ' selected' : ''}>${esc(homeMonth(r.month))}</option>`).join('')}</select></label>
      <label>${esc(home.energy.name)} bill (£)<input name="energy" inputmode="decimal"></label><label>${esc(home.water.name)} (£)<input name="water" inputmode="decimal"></label></div>
      <p class="muted small">Leave one empty to take it from the bank.</p><div class="pf-row"><button class="primary">Save</button><button type="button" data-no>Cancel</button></div><div data-msg></div></form>`;
    const f = box.querySelector('form'), msg = box.querySelector('[data-msg]'), fill = () => { const r = rows.find(x => x.month === f.month.value); for (const k of ['energy', 'water']) f[k].value = r[`${k}From`] === 'record' ? r[k].toFixed(2) : ''; };
    fill(); f.month.onchange = fill; f.energy.focus(); box.querySelector('[data-no]').onclick = () => { box.innerHTML = ''; };
    f.onsubmit = e => { e.preventDefault(); const bills = {};
      for (const k of ['energy', 'water']) { const v = f[k].value.replace(/[£,\s]/g, ''); if (v && !/^\d+(\.\d{1,2})?$/.test(v)) { msg.innerHTML = '<div class="msg bad">Type an amount like 152.00.</div>'; return; } bills[k] = v ? Number(v) : null; }
      const n = structuredClone(saved.data); n.homes[i] = setMonth(n.homes[i], f.month.value, bills); saveAndShow(n, msg, 'Bills saved', undefined, `${home.name} bills for ${homeMonth(f.month.value)}: changed`); };
  };
}

// ---- the page's tabs; the one open is in the address, so a refresh keeps it ----
const PAGES = [['cashflow', 'Cash flow'], ['transactions', 'Transactions']];
const pagesOf = d => [...PAGES, ...(d.homes || []).map((h, i) => [`home-${i}`, h.name])];
function wirePages() {
  const tabs = [...view.querySelectorAll('[data-page]')], show = id => {
    for (const t of tabs) { const on = t.dataset.page === id; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; view.querySelector(`#${t.dataset.page}`).hidden = !on; }
    const hash = id === 'cashflow' ? '' : `#${id}`; if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
  };
  tabs.forEach((t, i) => {
    t.onclick = () => show(t.dataset.page);
    t.onkeydown = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault(); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; show(n.dataset.page); n.focus(); };
  });
  show(tabs.find(t => `#${t.dataset.page}` === location.hash)?.dataset.page || 'cashflow');
}

/** The balance at each month's end, moving on with the months: the last ones as they were, then the forecast. */
function endsCard(past, ahead, name) {
  const all = [...past, ...ahead.filter(m => !past.length || m.month > past.at(-1).month).map(m => ({ ...m, guess: true }))];
  return `<div class="card"><h2>Balance at each month end</h2><p class="muted small">What's left at the end of each month after the cards, with ${esc(name)} under it. Dashed ones are forecast: regular items repeat, each card's payment stays at its last statement's balance until a new one comes, and one-off transfers carry on at the past month's rate.</p>
    <ol class="pf-ends">${all.map(m => `<li${m.guess ? ' class="guess"' : ''}><div class="small">${esc(fmt(`${m.month}-01`, { month: 'short', year: 'numeric' }))}${m.guess ? ' <span class="muted">forecast</span>' : ''}</div><div class="small muted">After cards</div><b class="${m.net < 0 ? 'pf-low' : ''}">${gbp(m.net)}</b><div class="small muted">${esc(name)}<br><span class="${m.bank < 0 ? 'pf-low' : ''}">${gbp(m.bank)}</span></div></li>`).join('')}</ol></div>`;
}
/** Where an account's bank signs in, for the links on the balances (only links: this page never reads the banks' sites). */
const bankSite = name => /amex|american express/i.test(name) ? ['Amex', 'https://www.americanexpress.com/en-gb/account/login'] : /hsbc/i.test(name) ? ['HSBC', 'https://www.hsbc.co.uk/ways-to-bank/online-banking/'] : null;

function render() {
  const row = saved, v2 = row.data.version === 2 ? row.data : null, d = v2 ? figures(v2) : row.data, c = cashflow(d), top = c.spending[0]?.spent || 1;
  const newest = d.balances.map(b => b.as_of).sort().at(-1), old = d.balances.filter(b => Date.parse(newest) - Date.parse(b.as_of) > 7 * 864e5);
  const updated = a => a.updated || row.updated_at;
  const months = c.months.map(m => ({ ...m, month: fmt(`${m.month}-01`, { month: 'long', year: 'numeric' }) }));
  const at = view.querySelector('#ahead .pf-tall')?.scrollTop || 0;      // where the list was scrolled to
  view.innerHTML = `${v2 ? `<div class="pf-tabs pf-pages" role="tablist" aria-label="Pages">${pagesOf(v2).map(([id, name]) => `<button role="tab" id="page-${id}" data-page="${id}" aria-controls="${id}">${esc(name)}</button>`).join('')}</div>` : ''}
    <div id="cashflow"${v2 ? ' role="tabpanel" aria-labelledby="page-cashflow"' : ''}><div class="pf-head"><h1>Cash flow</h1>
    <p>After the credit cards you have <b>${gbp(c.position.net)}</b> as of ${day(c.position.asOf)}. The bank balance is forecast to reach its lowest point, <b>${gbp(c.lowest.bank)}</b>, on ${day(c.lowest.date)}.</p>${old.length ? `<p class="small pf-low">${old.map(b => `${esc(b.account)} only goes up to ${day(b.as_of)}`).join('. ')}.</p>` : ''}</div>
    <div class="pf-tiles"><div class="card"><div class="small muted">Balance after cards</div><div class="pf-num">${gbp(c.position.net)}</div>${v2 ? `<div class="small muted">Updated ${esc(when(v2.accounts.map(updated).sort().at(-1)))}</div>` : ''}</div>
      ${d.balances.map(b => { const a = v2?.accounts.find(x => x.name === b.account), last = a?.tx.at(-1)?.date, site = bankSite(b.account), tag = site ? 'a' : 'div'; return `<${tag} class="card${site ? ' pf-bank' : ''}"${site ? ` href="${site[1]}" target="_blank" rel="noopener noreferrer"` : ''}><div class="small muted">${esc(b.account)}</div><div class="pf-num">${gbp(b.balance)}</div>${a ? `<div class="small muted">Updated ${esc(when(updated(a)))}${last ? `<br>Last entry ${esc(day(last))}` : ''}</div>` : ''}${site ? `<div class="small pf-open">Open ${site[0]} ↗<span class="sr"> (new tab)</span></div>` : ''}</${tag}>`; }).join('')}
      <div class="card"><div class="small muted">Lowest ${esc(d.balances.find(b => b.kind === 'bank').account)} balance ahead</div><div class="pf-num${c.lowest.bank < 0 ? ' pf-low' : ''}">${gbp(c.lowest.bank)}</div><div class="small muted">Predicted for ${esc(day(c.lowest.date))}<br>Forecast to ${esc(day(d.until))}</div></div></div>
    ${endsCard(v2 ? monthEnds(v2) : [], c.months, d.balances.find(b => b.kind === 'bank').account)}
    ${v2 ? importCard(v2) : ''}
    <div class="pf-two"><div class="card"><h2>Month by month</h2><p class="muted small">The first month covers only the days after ${day(c.position.asOf)}.</p>
      ${table(months, [['month', 'Month'], ['moneyIn', 'In', 'm'], ['moneyOut', 'Out', 'm'], ['bank', 'Bank at end', 'n'], ['net', 'After cards', 'n']])}</div>
      <div class="card"><h2>Where the past month's money went</h2><p class="muted small">Double-click one to see its transactions.</p>${c.spending.map((s, i) => `<div class="pf-bar pf-open" data-went="${i}" tabindex="0" role="button" aria-expanded="false"><span>${esc(s.group)}</span><span>${gbp(s.spent)}</span><div style="max-width:${(100 * s.spent / top).toFixed(1)}%"></div></div><div data-went-list="${i}" hidden></div>`).join('')}</div></div>
    ${aheadCard(v2, c.upcoming)}
    ${v2 ? plansCard(v2) : ''}
    ${d.checks.length ? `<div class="card"><h2>Worth checking</h2>${table(d.checks, [['item', 'Entry'], ['what', 'What was found'], ['effect', 'What it changes']])}</div>` : ''}
    ${d.excluded.length ? `<div class="card"><h2>Accounts left out</h2>${table(d.excluded, [['account', 'Account'], ['balance', 'Last balance', 'n'], ['as_of', 'Statement date', 'd'], ['why', 'Why']])}</div>` : ''}
    ${v2 && (v2.start || canPick()) ? statementsCard(v2) : ''}
    ${v2 ? folderCard(v2) : ''}
    ${undoCard()}<p class="small muted">Last changed ${esc(new Date(row.updated_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' }))}${row.updated_by ? ` by ${esc(row.updated_by)}` : ''}.</p></div>
    ${v2 ? `<div id="transactions" role="tabpanel" aria-labelledby="page-transactions"><h1>Transactions</h1>${txCard(v2)}</div>${(v2.homes || []).map((h, i) => `<div id="home-${i}" role="tabpanel" aria-labelledby="page-home-${i}">${homePage(v2, h, i)}</div>`).join('')}` : ''}`;
  wireLoad(); wireWent(view, c.spending);
  if (v2) { wireFolder(v2); wireImport(v2); wirePlans(v2); wireAhead(v2, c.upcoming); wireTx(v2, c.upcoming); (v2.homes || []).forEach((h, i) => wireHome(v2, h, i)); view.querySelector('#ahead .pf-tall').scrollTop = at; }
  wireFolds();
  if (v2) wirePages();
}

async function load() {
  const { data, error } = await sb.from('personal_pages').select('data, updated_at, updated_by').eq('id', 'cashflow').maybeSingle();
  if (error) { view.innerHTML = '<div class="card msg bad">The page couldn\'t load. Please refresh to try again.</div>'; return; }
  saved = data;
  if (!data || why(data.data)) { view.innerHTML = loadCard(); wireLoad(); return; }
  const v2 = saved.data.version === 2;
  if (v2 && canPick()) { shared = await savedFolder(DEFAULT); for (const a of saved.data.accounts) folders[a.id] = await savedFolder(slot(a.id)); }
  render();
  if (v2) checkFolder(false);      // straight away when the browser still allows it
}

async function start() {
  if (!configured) { view.innerHTML = '<div class="card">This page isn\'t set up yet.</div>'; return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return signIn();
  so.classList.remove('hidden');
  const { data: ok, error } = await sb.rpc('is_personal_user');
  if (error) { view.innerHTML = '<div class="card msg bad">The page couldn\'t check your access. Please refresh to try again.</div>'; return; }
  if (ok !== true) return signIn(`<div class="msg warn">${esc(session.user.email || 'This account')} can't open this page. If you signed in with a password, or have access with another account, sign in with Google.</div>`);
  load();
}
start().catch(() => { view.innerHTML = '<div class="card msg bad">The page couldn\'t load. Please refresh to try again.</div>'; });
