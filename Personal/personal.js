// The private page. The database decides who sees anything (is_personal_user, supabase-personal/setup.sql),
// in a Supabase project of its own;
// this file holds no figures and no email addresses, as the repo is public.
import { sb, configured, signInWithGoogle, signOut } from './db.js';
import { esc, toast, GOOGLE_ICON } from '../shared/ui.js';
import { cashflow, problem } from './cashflow.js';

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

const loadCard = (first) => `<div class="card"><h2>${first ? 'No figures yet' : 'Update the figures'}</h2>
  <p class="muted">Choose the cash flow file (.json). It replaces what's shown here for both of you.</p>
  <label class="btn">Choose file<input type="file" id="file" accept=".json,application/json" class="hidden"></label><div id="fileMsg"></div></div>`;

function wireLoad() {
  view.querySelector('#file').onchange = async (e) => {
    const msg = t => { view.querySelector('#fileMsg').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    let d; try { d = JSON.parse(await file.text()); } catch { return msg('That file couldn\'t be read.'); }
    const why = problem(d);
    if (why) return msg(`That file can't be used. ${why}`);
    const { error } = await sb.from('personal_pages').upsert({ id: 'cashflow', data: d });
    if (error) return msg('The figures weren\'t saved. Please try again.');
    toast('Figures updated');
    load();
  };
}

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

function show(row) {
  const d = row.data, c = cashflow(d), top = c.spending[0]?.spent || 1;
  const months = c.months.map(m => ({ ...m, month: fmt(`${m.month}-01`, { month: 'long', year: 'numeric' }) }));
  view.innerHTML = `<div class="pf-head"><h1>Cash flow</h1>
    <p>After the credit cards you have <b>${gbp(c.position.net)}</b> as of ${day(c.position.asOf)}. The bank balance is forecast to reach its lowest point, <b>${gbp(c.lowest.bank)}</b>, on ${day(c.lowest.date)}.</p></div>
    <div class="pf-tiles"><div class="card"><div class="small muted">Balance after cards</div><div class="pf-num">${gbp(c.position.net)}</div></div>
      ${d.balances.map(b => `<div class="card"><div class="small muted">${esc(b.account)}</div><div class="pf-num">${gbp(b.balance)}</div></div>`).join('')}</div>
    <div class="card"><h2>Past month and forecast to ${day(d.until)}</h2>
      <p class="muted small">Regular items repeat, and card spending and one-off transfers continue at the past month's rate.</p>
      <div class="pf-key"><span><i></i>Bank balance</span><span><i class="dash"></i>Bank balance, forecast</span><span><i class="dash net"></i>After what's owed on cards, forecast</span></div>
      <div class="pf-chart"></div></div>
    <div class="pf-two"><div class="card"><h2>Month by month</h2><p class="muted small">The first month covers only the days after ${day(c.position.asOf)}.</p>
      ${table(months, [['month', 'Month'], ['moneyIn', 'In', 'm'], ['moneyOut', 'Out', 'm'], ['bank', 'Bank at end', 'n'], ['net', 'After cards', 'n']])}</div>
      <div class="card"><h2>Where the past month's money went</h2>${c.spending.map(s => `<div class="pf-bar"><span>${esc(s.group)}</span><span>${gbp(s.spent)}</span><div style="max-width:${(100 * s.spent / top).toFixed(1)}%"></div></div>`).join('')}</div></div>
    <div class="card"><h2>Payments ahead</h2>${table(c.upcoming, [['date', 'Date', 'd'], ['item', 'Item'], ['amount', 'Amount', 'm'], ['balance', 'Balance', 'n'], ['basis', 'Based on']], true)}</div>
    ${d.checks.length ? `<div class="card"><h2>Worth checking</h2>${table(d.checks, [['item', 'Entry'], ['what', 'What was found'], ['effect', 'What it changes']])}</div>` : ''}
    ${d.excluded.length ? `<div class="card"><h2>Accounts left out</h2>${table(d.excluded, [['account', 'Account'], ['balance', 'Last balance', 'n'], ['as_of', 'Statement date', 'd'], ['why', 'Why']])}</div>` : ''}
    ${loadCard(false)}<p class="small muted">Figures last loaded ${esc(new Date(row.updated_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' }))}${row.updated_by ? ` by ${esc(row.updated_by)}` : ''}.</p>`;
  wireLoad();
  redraw = () => chart(view.querySelector('.pf-chart'), c);
  redraw();
}

async function load() {
  const { data, error } = await sb.from('personal_pages').select('data, updated_at, updated_by').eq('id', 'cashflow').maybeSingle();
  if (error) { view.innerHTML = '<div class="card msg bad">The page couldn\'t load. Please refresh to try again.</div>'; return; }
  if (!data || problem(data.data)) { redraw = null; view.innerHTML = loadCard(true); wireLoad(); return; }
  show(data);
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
