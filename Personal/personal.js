// The private page. The database decides who sees anything (is_personal_user, supabase-personal/setup.sql),
// in a Supabase project of its own;
// this file holds no figures and no email addresses, as the repo is public.
import { sb, configured, signInWithGoogle, signOut } from './db.js';
import { esc, toast, download, GOOGLE_ICON } from '../shared/ui.js';
import { cashflow, problem } from './cashflow.js';
import { readFile, addFile, merge, expected, figures, suggestions, wrong, key } from './importer.js';

const view = document.getElementById('view');
const so = document.getElementById('so');
so.onclick = () => signOut();

const gbp = v => (v < 0 ? '−' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = (s, o) => new Date(s).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const day = s => fmt(s, { day: 'numeric', month: 'short', year: 'numeric' });

function signIn(notice = '') {
  view.innerHTML = `<div class="card stack login"><h1 class="center">Private page</h1>${notice}
    <div class="center"><button class="google-btn" id="g">${GOOGLE_ICON} Sign in with Google</button></div><div id="err"></div></div>`;
  view.querySelector('#g').onclick = () => signInWithGoogle().catch(() => {
    view.querySelector('#err').innerHTML = '<div class="msg bad">Google sign-in didn\'t open. Please try again.</div>';
  });
}

const cell = (v, t) => t === 'n' ? `<td class="n${v < 0 ? ' pf-low' : ''}">${gbp(v)}</td>` : t === 'm' ? `<td class="n">${gbp(v)}</td>` : t === 'd' ? `<td class="d">${esc(day(v))}</td>` : `<td>${esc(v)}</td>`;
function table(rows, cols, tall) {
  return `<div class="pf-scroll${tall ? ' pf-tall' : ''}"><table class="pf-t"><thead><tr>${cols.map(([, h, t]) => `<th${t === 'n' || t === 'm' ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${cols.map(([k, , t]) => cell(r[k], t)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---- saving ----
let saved = null;      // { data, updated_at, updated_by } as last read
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const why = d => d?.version === 2 ? wrong(d) || problem(figures(d)) : problem(d);

/** Saves, unless the other person saved something since this page was read. Returns the message to show, or ''. */
async function save(data) {
  const t = sb.from('personal_pages');
  const { data: rows, error } = saved
    ? await t.update({ data }).eq('id', 'cashflow').eq('updated_at', saved.updated_at).select('data, updated_at, updated_by')
    : await t.insert({ id: 'cashflow', data }).select('data, updated_at, updated_by');
  if (error) return 'That wasn\'t saved. Please try again.';
  if (!rows.length) return 'Someone else changed the figures since you opened this page. Refresh, then do it again.';
  saved = rows[0];
  return '';
}
async function saveAndShow(data, el, done) {
  const msg = await save(data);
  if (msg) { el.innerHTML = `<div class="msg bad">${esc(msg)}</div>`; return; }
  toast(done); render();
}

// ---- backup file ----
const loadCard = (first) => `<div class="card"><h2>${first ? 'No figures yet' : 'Backup'}</h2>
  <p class="muted">${first ? 'Choose the starting file (.json).' : 'Keep a copy of everything on this page, or put one back. Putting one back replaces what\'s shown for both of you.'}</p>
  <div class="pf-row">${first ? '' : '<button id="copy">Download a copy</button>'}
  <label class="btn">${first ? 'Choose file' : 'Put a copy back'}<input type="file" id="file" accept=".json,application/json" class="hidden"></label></div><div id="fileMsg"></div></div>`;

function wireLoad() {
  view.querySelector('#copy')?.addEventListener('click', () => download(`cash-flow-${today()}.json`, JSON.stringify(saved.data), 'application/json'));
  view.querySelector('#file').onchange = async (e) => {
    const box = view.querySelector('#fileMsg'), msg = t => { box.innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    let d; try { d = JSON.parse(await file.text()); } catch { return msg('That file couldn\'t be read.'); }
    const no = why(d);
    if (no) return msg(`That file can't be used. ${no}`);
    saveAndShow(d, box, 'Figures updated');
  };
}

// ---- loading transactions ----
const owes = a => a.kind === 'card';
function importCard(d) {
  return `<div class="card" id="load"><h2>Load transactions</h2>
    <p class="muted">Choose the CSV file you downloaded for each account. It's fine if it overlaps with what's already here.</p>
    <div class="pf-accts">${d.accounts.map(a => `<div><b>${esc(a.name)}</b><span class="muted small">Up to ${esc(day(a.date))}</span>
      <label class="btn">Choose CSV<input type="file" class="hidden" data-acct="${esc(a.id)}" accept=".csv,text/csv"></label></div>`).join('')}</div>
    <div id="loadBox"></div></div>`;
}
function wireImport(d) {
  view.querySelectorAll('[data-acct]').forEach(inp => {
    inp.onchange = async () => {
      const f = inp.files[0]; inp.value = '';
      if (!f) return;
      const a = d.accounts.find(x => x.id === inp.dataset.acct), box = view.querySelector('#loadBox'), now = today();
      const file = readFile(await f.text(), a.kind);
      if (!file.error && file.to > now) file.error = 'It has dates in the future, so the day and month may be the wrong way round.';
      if (file.error) { box.innerHTML = `<div class="msg bad"><b>${esc(a.name)}:</b> ${esc(file.error)}</div>`; return; }
      const merged = merge(a.tx, file), exp = expected(a, merged, now), sum = f => file.tx.filter(f).reduce((x, t) => x + t.amount, 0);
      const gap = file.from > a.date && a.tx.length ? `<div class="msg warn">There may be missing days: what's here ends on ${esc(day(a.date))} and this file starts on ${esc(day(file.from))}.</div>` : '';
      box.innerHTML = `<form class="pf-form" id="imp"><h3>${esc(a.name)}: ${file.tx.length} transactions, ${esc(day(file.from))} to ${esc(day(file.to))}</h3>
        <p class="muted small">${owes(a) ? 'Spent' : 'Out'} ${gbp(-sum(t => t.amount < 0))}, ${owes(a) ? 'paid off or refunded' : 'in'} ${gbp(sum(t => t.amount > 0))}.${file.skipped ? ` ${file.skipped} line${file.skipped > 1 ? 's' : ''} without a date or amount left out.` : ''}</p>${gap}
        <div class="pf-fields"><label>${owes(a) ? `What ${esc(a.name)} says you owe now (£)` : `${esc(a.name)} balance now (£)`}<input name="bal" type="number" step="0.01" required value="${file.balance ?? ''}"></label>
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
      form.onsubmit = (ev) => {
        ev.preventDefault();
        const v = bal(); if (v === null) return;
        const st = form.st?.value.trim();
        saveAndShow(addFile(saved.data, a.id, file, v, now, st ? +st : null), box.querySelector('#impMsg'), `${a.name} updated`);
      };
    };
  });
}

// ---- regular and planned payments ----
const GROUPS = ['Household and property bills', 'Mortgages', 'Rent', 'Salary', 'Other regular income', 'Tax', 'Other'];
const nth = n => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
function plansCard(d) {
  const sug = suggestions(d), rows = d.plans.map((p, i) => ({ p, i })).filter(({ p }) => p.every === 'month' || p.date > d.accounts.find(a => a.kind === 'bank').date)
    .sort((a, b) => (a.p.every === 'month') - (b.p.every === 'month') || (a.p.day || 0) - (b.p.day || 0) || String(a.p.date).localeCompare(String(b.p.date)));
  return `<div class="card" id="plans"><h2>Regular and planned payments</h2>
    <p class="muted">The forecast uses this list. Regular amounts update themselves when you load newer transactions.</p>
    ${sug.length ? `<div class="msg warn"><b>These look regular. Add them?</b>${sug.map((s, i) => `<div class="pf-row"><span>${esc(s.text)}: ${gbp(s.amount)}, about the ${nth(s.day)}</span><button data-sug="${i}">Add</button><button data-ign="${i}">Ignore</button></div>`).join('')}</div>` : ''}
    <div class="pf-row"><button id="newPlan">Add a payment</button></div><div id="planBox"></div>
    <div class="pf-scroll pf-tall"><table class="pf-t"><thead><tr><th>Payment</th><th>When</th><th class="n">Amount</th><th></th></tr></thead><tbody>
    ${rows.map(({ p, i }) => `<tr><td>${esc(p.name)}</td><td class="d">${p.every === 'month' ? `${nth(p.day)} of the month${p.from && p.from > today() ? `, from ${esc(day(p.from))}` : ''}` : esc(day(p.date))}</td><td class="n">${gbp(p.amount)}</td><td class="d"><button class="pf-mini" data-edit="${i}" aria-label="Edit ${esc(p.name)}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>`;
}
function wirePlans(d) {
  const box = view.querySelector('#planBox'), sug = suggestions(d);
  const open = (p, i) => {
    const m = p.every === 'month', opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
    box.innerHTML = `<form class="pf-form"><h3>${i === null ? 'Add a payment' : 'Edit payment'}</h3><div class="pf-fields">
      <label>Name<input name="name" required maxlength="80" value="${esc(p.name || '')}"></label>
      <label>Money<select name="dir">${opt('-', 'Out', !(p.amount > 0))}${opt('+', 'In', p.amount > 0)}</select></label>
      <label>Amount (£)<input name="amount" type="number" step="0.01" min="0.01" required value="${p.amount ? Math.abs(p.amount) : ''}"></label>
      <label>How often<select name="every">${opt('month', 'Every month', m)}${opt('once', 'Once', !m)}</select></label>
      <label data-for="month">Day of the month<input name="day" type="number" min="1" max="31" value="${p.day || ''}"></label>
      <label data-for="once">Date<input name="date" type="date" value="${esc(p.date || '')}"></label>
      <label>Type<select name="group">${[...new Set([...GROUPS, ...(p.group ? [p.group] : [])])].map(g => opt(g, g, g === p.group)).join('')}</select></label>
      <label>Words the bank uses for it<input name="match" maxlength="120" value="${esc(p.match || '')}"></label></div>
      <p class="muted small">Copy a few words from the bank's description, so the page can tell when it's been paid.</p>
      <div class="pf-row"><button class="primary">Save</button><button type="button" id="pNo">Cancel</button>${i === null ? '' : '<button type="button" class="danger" id="pDel">Remove</button>'}</div><div id="pMsg"></div></form>`;
    const f = box.querySelector('form'), msg = box.querySelector('#pMsg');
    const swap = () => box.querySelectorAll('[data-for]').forEach(l => { const on = l.dataset.for === f.every.value; l.classList.toggle('hidden', !on); l.querySelector('input').required = on; });
    f.every.onchange = swap; swap(); f.name.focus();
    box.scrollIntoView({ block: 'nearest' });
    const put = (fn, done) => { const n = structuredClone(saved.data); fn(n); const no = why(n); if (no) { msg.innerHTML = `<div class="msg bad">${esc(no)}</div>`; return; } saveAndShow(n, msg, done); };
    box.querySelector('#pNo').onclick = () => { box.innerHTML = ''; };
    box.querySelector('#pDel')?.addEventListener('click', () => put(n => n.plans.splice(i, 1), 'Payment removed'));
    f.onsubmit = ev => {
      ev.preventDefault();
      const month = f.every.value === 'month', q = { ...p, name: f.elements.name.value.trim(), group: f.group.value, every: f.every.value, amount: Math.round((f.dir.value === '-' ? -1 : 1) * f.amount.value * 100) / 100, match: f.match.value.trim() };
      if (month) { q.day = +f.day.value; delete q.date; } else { q.date = f.date.value; delete q.day; delete q.from; delete q.until; }
      put(n => { if (i === null) n.plans.push(q); else n.plans[i] = q; }, 'Payment saved');
    };
  };
  view.querySelector('#newPlan').onclick = () => open({ every: 'month' }, null);
  view.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => open(d.plans[+b.dataset.edit], +b.dataset.edit); });
  view.querySelectorAll('[data-sug]').forEach(b => { b.onclick = () => { const s = sug[+b.dataset.sug]; open({ every: 'month', name: s.text, amount: s.amount, day: s.day, match: s.text, group: s.amount > 0 ? 'Other regular income' : GROUPS[0] }, null); }; });
  view.querySelectorAll('[data-ign]').forEach(b => { b.onclick = () => { const n = structuredClone(saved.data); n.ignored = [...(n.ignored || []), key(sug[+b.dataset.ign].text)]; saveAndShow(n, box, 'Ignored'); }; });
}
const txCard = d => `<div class="card"><h2>Transactions</h2>${d.accounts.map(a => `<details><summary>${esc(a.name)} (${a.tx.length})</summary>${table([...a.tx].reverse().slice(0, 150), [['date', 'Date', 'd'], ['text', 'Description'], ['amount', 'Amount', 'm']], true)}${a.tx.length > 150 ? '<p class="muted small">The newest 150 are shown.</p>' : ''}</details>`).join('')}</div>`;

function chart(el, c) {
  const W = el.clientWidth, H = 320, M = { t: 14, r: 14, b: 28, l: 52 };
  const all = [...c.past, ...c.future], T = s => Date.parse(s);
  const t0 = T(all[0].date), t1 = T(all.at(-1).date);
  const vals = all.flatMap(r => r.net === undefined ? [r.bank] : [r.bank, r.net]);
  const step = [500, 1000, 2000, 5000, 10000, 20000, 50000].find(s => (Math.max(...vals) - Math.min(0, ...vals)) / s <= 9) || 100000;
  const lo = Math.floor(Math.min(0, ...vals) / step) * step, hi = Math.ceil(Math.max(...vals) / step) * step || step;
  const x = s => M.l + (T(s) - t0) / (t1 - t0) * (W - M.l - M.r), y = v => H - M.b - (v - lo) / (hi - lo) * (H - M.t - M.b);
  const path = (rows, k) => rows.map((r, i) => i ? `H${x(r.date).toFixed(1)}V${y(r[k]).toFixed(1)}` : `M${x(r.date).toFixed(1)},${y(r[k]).toFixed(1)}`).join('');
  let grid = ''; for (let v = lo; v <= hi; v += step) grid += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#999' : '#e7e3ec'}"/><text x="${M.l - 8}" y="${y(v) + 4}" text-anchor="end">${v < 0 ? '−' : ''}£${Math.abs(v) / 1000}k</text>`;
  const firsts = []; for (let d = new Date(t0); d <= t1; d = new Date(+d + 864e5)) if (d.getUTCDate() === 1) firsts.push(d.toISOString().slice(0, 10));
  grid += firsts.filter(d => x(d) < W - 25).map(d => `<text x="${x(d)}" y="${H - 8}" text-anchor="middle">${fmt(d, { day: 'numeric', month: 'short' })}</text>`).join('');
  const now = x(c.position.asOf);
  const past = [...c.past, c.future[0]];
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Bank balance over the past month and forecast, with the balance after credit cards">${grid}
    <line x1="${now}" x2="${now}" y1="${M.t}" y2="${H - M.b}" stroke="#777" stroke-dasharray="2 3"/>
    <g fill="none" stroke-width="2"><path d="${path(c.future, 'net')}" stroke="#c0392b" stroke-dasharray="5 3"/><path d="${path(past, 'bank')}" stroke="#7d4c9e"/><path d="${path(c.future, 'bank')}" stroke="#7d4c9e" stroke-dasharray="5 3"/></g>
    <circle cx="${x(c.lowest.date)}" cy="${y(c.lowest.bank)}" r="4" fill="#7d4c9e"/><line id="cur" y1="${M.t}" y2="${H - M.b}" stroke="#777" visibility="hidden"/></svg><div class="pf-tip hidden"></div>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('.pf-tip'), cur = el.querySelector('#cur');
  svg.onpointermove = e => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    const r = all.reduce((a, b) => Math.abs(x(b.date) - px) < Math.abs(x(a.date) - px) ? b : a);
    const items = c.upcoming.filter(i => i.date === r.date);
    tip.textContent = `${day(r.date)}\nBank ${gbp(r.bank)}${r.net === undefined ? '' : `\nAfter cards ${gbp(r.net)}`}${items.slice(0, 5).map(i => `\n${i.item} ${gbp(i.amount)}`).join('')}${items.length > 5 ? `\nand ${items.length - 5} more` : ''}`;
    tip.classList.remove('hidden');
    const at = x(r.date), w = tip.offsetWidth;
    tip.style.left = `${Math.max(0, at + 12 + w > W ? at - w - 12 : at + 12)}px`;
    cur.setAttribute('x1', at); cur.setAttribute('x2', at); cur.setAttribute('visibility', 'visible');
  };
  svg.onpointerleave = () => { tip.classList.add('hidden'); cur.setAttribute('visibility', 'hidden'); };
}

let redraw = null;
addEventListener('resize', () => redraw?.());

function render() {
  const row = saved, v2 = row.data.version === 2 ? row.data : null, d = v2 ? figures(v2) : row.data, c = cashflow(d), top = c.spending[0]?.spent || 1;
  const newest = d.balances.map(b => b.as_of).sort().at(-1), old = d.balances.filter(b => Date.parse(newest) - Date.parse(b.as_of) > 7 * 864e5);
  const months = c.months.map(m => ({ ...m, month: fmt(`${m.month}-01`, { month: 'long', year: 'numeric' }) }));
  view.innerHTML = `<div class="pf-head"><h1>Cash flow</h1>
    <p>After the credit cards you have <b>${gbp(c.position.net)}</b> as of ${day(c.position.asOf)}. The bank balance is forecast to reach its lowest point, <b>${gbp(c.lowest.bank)}</b>, on ${day(c.lowest.date)}.</p>${old.length ? `<p class="small pf-low">${old.map(b => `${esc(b.account)} was last updated on ${day(b.as_of)}`).join('. ')}.</p>` : ''}</div>
    <div class="pf-tiles"><div class="card"><div class="small muted">Balance after cards</div><div class="pf-num">${gbp(c.position.net)}</div></div>
      ${d.balances.map(b => `<div class="card"><div class="small muted">${esc(b.account)}</div><div class="pf-num">${gbp(b.balance)}</div></div>`).join('')}</div>
    ${v2 ? importCard(v2) : ''}
    <div class="card"><h2>Past month and forecast to ${day(d.until)}</h2>
      <p class="muted small">Regular items repeat, and card spending and one-off transfers continue at the past month's rate.</p>
      <div class="pf-key"><span><i></i>Bank balance</span><span><i class="dash"></i>Bank balance, forecast</span><span><i class="dash net"></i>After what's owed on cards, forecast</span></div>
      <div class="pf-chart"></div></div>
    <div class="pf-two"><div class="card"><h2>Month by month</h2><p class="muted small">The first month covers only the days after ${day(c.position.asOf)}.</p>
      ${table(months, [['month', 'Month'], ['moneyIn', 'In', 'm'], ['moneyOut', 'Out', 'm'], ['bank', 'Bank at end', 'n'], ['net', 'After cards', 'n']])}</div>
      <div class="card"><h2>Where the past month's money went</h2>${c.spending.map(s => `<div class="pf-bar"><span>${esc(s.group)}</span><span>${gbp(s.spent)}</span><div style="max-width:${(100 * s.spent / top).toFixed(1)}%"></div></div>`).join('')}</div></div>
    <div class="card"><h2>Payments ahead</h2>${table(c.upcoming, [['date', 'Date', 'd'], ['item', 'Item'], ['amount', 'Amount', 'm'], ['balance', 'Balance', 'n'], ['basis', 'Based on']], true)}</div>
    ${v2 ? plansCard(v2) : ''}
    ${d.checks.length ? `<div class="card"><h2>Worth checking</h2>${table(d.checks, [['item', 'Entry'], ['what', 'What was found'], ['effect', 'What it changes']])}</div>` : ''}
    ${d.excluded.length ? `<div class="card"><h2>Accounts left out</h2>${table(d.excluded, [['account', 'Account'], ['balance', 'Last balance', 'n'], ['as_of', 'Statement date', 'd'], ['why', 'Why']])}</div>` : ''}
    ${v2 ? txCard(v2) : ''}
    ${loadCard(false)}<p class="small muted">Last changed ${esc(new Date(row.updated_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' }))}${row.updated_by ? ` by ${esc(row.updated_by)}` : ''}.</p>`;
  wireLoad();
  if (v2) { wireImport(v2); wirePlans(v2); }
  redraw = () => chart(view.querySelector('.pf-chart'), c);
  redraw();
}

async function load() {
  const { data, error } = await sb.from('personal_pages').select('data, updated_at, updated_by').eq('id', 'cashflow').maybeSingle();
  if (error) { view.innerHTML = '<div class="card msg bad">The page couldn\'t load. Please refresh to try again.</div>'; return; }
  saved = data;
  if (!data || why(data.data)) { redraw = null; view.innerHTML = loadCard(true); wireLoad(); return; }
  render();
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
