// Reads the CSV files HSBC and Amex let you download, keeps the transactions, and works out the forecast from them.
// Pure (no page, no database), tested in tests/personal.test.js. Never put real transactions or names in this repo.
import { homeAhead, homeOf, homePayment } from './homes.js';

const DAY = 864e5;
const r2 = v => Math.round(v * 100) / 100;
const iso = t => new Date(t).toISOString().slice(0, 10);
const T = s => Date.parse(s);
const add = (s, n) => iso(T(s) + n * DAY);
export const key = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---- reading a CSV ----
export function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.replace(/\s+/g, ' ').trim())).filter(r => r.some(Boolean));
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function readDate(s) {
  let m, y, mo, d;
  if ((m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s))) [, y, mo, d] = m.map(Number);
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) [, d, mo, y] = m.map(Number);
  else if ((m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2}|\d{4})$/.exec(s))) { d = +m[1]; mo = MONTHS[m[2].toLowerCase()]; y = +m[3]; }
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return mo && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? iso(+t) : null;
}
export function readAmount(s) {
  const v = String(s ?? '').replace(/[£,\s]/g, '').replace('−', '-');
  if (!v) return null;
  const neg = /^\(.*\)$/.test(v), n = Number(v.replace(/[()]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** {tx: [{date, text, amount}], balance?} with money out negative, or {error}. kind: 'bank' or 'card'. */
export function readFile(text, kind) {
  if (/^PK|^\xD0\xCF|^%PDF/.test(text)) return { error: 'That isn\'t a CSV file. Download it again and choose CSV.' };
  const rows = csvRows(text);
  const h = rows.findIndex(r => r.some(c => /^date$/i.test(c)) && r.length >= 3);
  const col = (...names) => h < 0 ? -1 : rows[h].findIndex(c => names.some(n => n.test(c)));
  let c;
  if (h >= 0) c = { date: col(/^date$/i), text: col(/^description$/i, /^details?$/i), type: col(/^type$/i), amount: col(/^(amount|value)\b/i), out: col(/^(paid|money) out/i), in: col(/^(paid|money) in/i), bal: col(/^balance/i), member: col(/^card ?member$/i) };
  else if (rows[0]?.length >= 3 && readDate(rows[0][0])) c = { date: 0, text: 1, type: -1, amount: 2, out: -1, in: -1, bal: -1, member: -1 };
  else return { error: 'The columns weren\'t recognised. It needs a date, a description and an amount.' };
  if (c.text < 0 || (c.amount < 0 && (c.out < 0 || c.in < 0))) return { error: 'The columns weren\'t recognised. It needs a date, a description and an amount.' };
  if (kind === 'bank' && c.member >= 0) return { error: 'This looks like an Amex file. Choose it next to Amex instead.' };
  const tx = [], skipped = [], bals = [];
  for (const r of rows.slice(h + 1)) {
    const date = readDate(r[c.date] || '');
    let amount = c.amount >= 0 ? readAmount(r[c.amount]) : null;
    if (c.amount < 0) { const o = readAmount(r[c.out]), i = readAmount(r[c.in]); if (o !== null || i !== null) amount = r2(Math.abs(i || 0) - Math.abs(o || 0)); }
    if (/balance (brought|carried) forward/i.test(r[c.text] || '')) continue;
    if (!date || amount === null) { skipped.push(r.join(', ')); continue; }
    tx.push({ date, text: r[c.text] || '(no description)', amount: r2(amount) });
    if (c.bal >= 0) { const b = readAmount(r[c.bal]); if (b !== null) bals.push({ date, balance: b }); }
  }
  if (!tx.length) return { error: 'No transactions were found in that file.' };
  if (kind === 'card' && c.amount >= 0) {                       // Amex lists spending as positive, HSBC cards as negative
    const pay = tx.find(t => /PAYMENT ?RECEIVED|PAYMENT ?THANK/i.test(key(t.text)) || /payment received|thank you/i.test(t.text));
    const spendPositive = pay ? pay.amount < 0 : tx.filter(t => t.amount > 0).length * 2 >= tx.length;
    if (spendPositive) for (const t of tx) t.amount = r2(-t.amount);
  }
  tx.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const res = { tx, from: tx[0].date, to: tx.at(-1).date, skipped: skipped.length };
  const newest = bals.filter(b => b.date === res.to);
  if (kind === 'bank' && newest.length === 1) res.balance = newest[0].balance;   // more than one that day: the order isn't certain
  return res;
}

// ---- adding it to what's kept ----
/** The account's transactions once the file is added. A file holds everything between its first and last day, so it
 *  replaces what was there; on those two days, which it may hold only part of, nothing is lost or doubled. */
export function merge(old, file) {
  const kept = old.filter(t => t.date < file.from || t.date > file.to), fresh = file.tx.map(t => ({ ...t }));
  const count = new Map(), pdf = new Set(old.filter(t => t.src === 'statement').map(t => `${t.date}|${t.amount}`));
  const k = t => pdf.has(`${t.date}|${t.amount}`) ? `${t.date}|${t.amount}` : `${t.date}|${t.amount}|${key(t.text)}`;   // a PDF words them differently
  for (const t of fresh) count.set(k(t), (count.get(k(t)) || 0) + 1);
  for (const t of old) {
    if (t.date !== file.from && t.date !== file.to) continue;
    if (t.src === 'workbook') continue;                        // worded differently in the old workbook, so the bank's copy wins
    const n = count.get(k(t)) || 0;
    if (n) count.set(k(t), n - 1); else kept.push(t);
  }
  return [...kept, ...fresh].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

/** The transactions once a PDF statement is added. It has everything the bank processed from one statement to the next, but
 *  a card payment can be made a few days before it's processed, so near both ends old ones go only when they're on it. */
export function mergeStatement(all, s, kind) {
  const same = new Set(s.tx.map(t => `${t.date}|${t.amount}|${t.text}`));                      // (st: which statement; early ones have none)
  const other = all.filter(t => t.src === 'statement' && (t.st ? t.st !== s.date : !same.has(`${t.date}|${t.amount}|${t.text}`)));   // two statements never overlap
  const old = all.filter(t => t.src !== 'statement'), count = new Map(), k = t => `${t.date}|${t.amount}`;
  for (const t of s.tx) count.set(k(t), (count.get(k(t)) || 0) + 1);
  const whole = t => t.date >= s.from && t.date <= (kind === 'card' ? add(s.to, -5) : s.to);
  const near = t => t.date >= add(s.from, -5) && t.date <= add(s.to, 3);
  const take = i => { const n = count.get(i) || 0; if (n) count.set(i, n - 1); return n > 0; };
  let kept = old.filter(t => !(near(t) && take(k(t))) && !whole(t));
  kept = kept.filter(t => !(t.src === 'workbook' && near(t) && [-1, 1, -2, 2, -3, 3].some(n => take(`${add(t.date, n)}|${t.amount}`))));   // typed in by hand, so the day can be out
  return byDay([...other, ...kept, ...s.tx.map(({ date, text, amount }) => ({ date, text, amount, src: 'statement', st: s.date }))]);
}
export const accountOf = (d, issuer) => (issuer === 'bank' ? bank(d) : cards(d).find(c => /amex/i.test(c.name) === (issuer === 'amex')))?.id || '';
/** New data with a PDF statement added. The balance is only replaced when the statement is newer than it. */
export function addStatement(d, id, whole, today) {
  const n = structuredClone(d), a = n.accounts.find(x => x.id === id), before = a.date, oldest = n.start ? '' : add(today, -400), s = n.start ? fromDay(whole, n.start) : whole;
  a.statements = [...(a.statements || []).filter(x => x.date !== s.date), { date: s.date, from: s.from, open: s.open, close: s.close }].sort((x, y) => x.date < y.date ? -1 : 1);
  a.tx = mergeStatement(a.tx, s, a.kind).filter(t => t.date >= oldest);
  if (a.kind === 'card' && s.date >= (a.statement?.date || '')) a.statement = { amount: r2(-s.close), date: s.date, ...(a.statement?.date === s.date && a.statement.debit ? { debit: a.statement.debit } : {}) };
  if (a.kind === 'bank') learnWords(d, n);
  if (s.date > before) { a.balance = s.close; a.date = s.date; delete a.typed; }
  if (a.kind === 'bank') { const last = bank(d).tx.at(-1)?.date; followPayments(n, last ? add(last, 1) : before, d); }   // only payments newer than any seen
  return n;
}
/** A statement from its first day on: one that starts earlier loses those days, and opens with the balance after them. */
function fromDay(s, start) {
  if (s.from >= start) return s;
  const tx = s.tx.filter(t => t.posted >= start);
  return { ...s, from: start, tx, open: r2(s.close - tx.reduce((a, t) => a + t.amount, 0)) };
}

// ---- everything from the statements alone ----
/** Payments the statements show coming every month: [plan]. Names come from the list there now, when it has them. */
export function regulars(d, statements) {
  const b = bank(d), dd = new Set(statements.flatMap(s => s.tx).filter(t => t.dd).map(t => key(t.text))), groups = new Map(), lanes = new Map();
  const sign = t => key(t.text.replace(/\d{4,}/g, '')) + (t.amount < 0 ? '-' : '+');
  for (const t of b.tx) {
    if (cardBill(d, t)) continue;
    const p = owner(d, t);
    if (p) { if (!groups.has(p)) groups.set(p, []); groups.get(p).push(t); continue; }
    const k = sign(t), l = lanes.get(k) || lanes.set(k, []).get(k), m = t.date.slice(0, 7);          // the same payee twice a month: two payments
    const free = l.filter(x => x.at(-1).date.slice(0, 7) < m).sort((x, y) => Math.abs(x.at(-1).amount - t.amount) - Math.abs(y.at(-1).amount - t.amount))[0];
    if (free) free.push(t); else l.push([t]);
  }
  // the bank can start wording a payment differently: the same long word, or the same first word at about the same amount
  const words = s => s.split(/[^A-Za-z0-9]+/).map(key).filter(Boolean), extra = new Map();
  for (const [p, l] of groups) for (const [k, ls] of lanes) for (const x of ls) {
    const a = l.at(-1), t = x[0], w = words(a.text), v = words(t.text), long = v.find(y => w.includes(y) && (y.length >= 8 || (y.length >= 5 && y !== v[0] && t.amount === a.amount)));
    if (Math.sign(a.amount) !== Math.sign(t.amount) || x.some(y => l.some(z => Math.abs(T(y.date) - T(z.date)) < 10 * DAY)) || !(long || (v[0]?.length >= 3 && v[0] === w[0] && Math.abs(t.amount - a.amount) <= Math.abs(a.amount) * .1))) continue;
    l.push(...x); ls.splice(ls.indexOf(x), 1); extra.set(p, [...(extra.get(p) || []), long || x.map(y => y.text).sort((y, z) => y.length - z.length)[0]]);
    if (!ls.length) lanes.delete(k);
  }
  const out = [], start0 = '2000-01-01';
  const take = (l, p) => {
    l.sort((x, y) => x.date < y.date ? -1 : 1);
    const last = l.at(-1), near = l.slice(-3).map(t => Math.abs(t.amount));
    if (p?.fixed || l.filter(t => t.date > add(b.date, -103)).reduce((k, t) => t.date >= add(k.at || start0, 20) ? { n: k.n + 1, at: t.date } : k, { n: 0 }).n < (p ? 2 : 3) || last.date < add(b.date, -75)) return;   // on the list already: two will do
    if (!p && !dd.has(key(last.text)) && Math.max(...near) > 2 * Math.min(...near)) return;
    const days = l.slice(-4).map(t => +t.date.slice(8)), day = [...days].reverse().sort((x, y) => days.filter(z => z === y).length - days.filter(z => z === x).length)[0];
    out.push({ name: p?.name || last.text.slice(0, 60), group: p?.group || (last.amount > 0 ? 'Other regular income' : 'Household and property bills'), every: 'month', amount: last.amount, day, match: p ? [p.match, ...(extra.get(p) || [])].join('|') : last.text, ...(p?.early ? { early: true } : {}), last: last.date, late: last.date < add(b.date, last.dd || dd.has(key(last.text)) ? -34 : -45) });                   // a direct debit keeps its day; a tenant may not
  };
  for (const [p, l] of groups) take(l, p);
  for (const l of lanes.values()) for (const x of l) take(x);
  return out.sort((x, y) => x.day - y.day);
}
/** What was owed on a card the day before its CSV starts. The card company takes each statement's whole balance some days
 *  after making it, so every payment gives an answer; only one that two or more months agree on to the penny is used.
 *  {open, agree: [month]} (open negative when owed), or null. */
export function openingOf(card, tx) {
  const votes = new Map(), pays = tx.filter(t => t.amount > 0 && isPayment(t));
  for (let m = tx[0].date.slice(0, 7); m <= tx.at(-1).date.slice(0, 7); m = nextMonth(m)) for (let e = -2; e <= 2; e++) {
    const cut = add(monthDay(m, card.cutDay), e);
    if (cut < tx[0].date) continue;
    const net = r2(tx.filter(t => t.date <= cut).reduce((a, t) => a + t.amount, 0));
    for (const p of pays) if (p.date >= add(cut, 5) && p.date <= add(cut, 22)) { const o = r2(-p.amount - net); if (!votes.has(o)) votes.set(o, new Set()); votes.get(o).add(m); }
  }
  const best = [...votes].sort((a, b) => b[1].size - a[1].size);
  return best[0]?.[1].size >= 2 && best[0][1].size > (best[1]?.[1].size || 0) ? { open: best[0][0], agree: [...best[0][1]] } : null;
}
/** The account with its CSV files added after its statements: transactions, and the balance they make. typed: what the
 *  bank shows now, when there's no other way to know. False when it's needed. */
function addCsvs(a, files, start, typed) {
  const last = a.statements.at(-1);
  for (const f of [...files].sort((x, y) => x.to < y.to ? -1 : 1)) {
    const tx = f.tx.filter(t => t.date >= start);
    if (tx.length) a.tx = mergeInto(a, { ...f, tx, from: tx[0].date });
  }
  const own = a.tx.filter(t => !t.st), to = own.at(-1)?.date;
  if (!own.length) return true;
  a.csv = { from: own[0].date, to };
  const sum = l => l.reduce((x, t) => x + t.amount, 0);
  if (last) {                                                    // on from the last statement, when no days are missing in between
    const after = own.filter(t => t.date > (a.kind === 'card' ? add(last.date, -5) : last.date));   // a purchase can be processed later
    const joined = files.some(f => f.from <= add(last.date, 4) && f.to > last.date);
    if (to > last.date && typed !== undefined) { a.balance = r2(typed); a.date = to; } else if (to > last.date && joined) { a.balance = r2(last.close + sum(after)); a.date = to; }
    return true;
  }
  const o = typed !== undefined ? { open: r2(typed - sum(own)) } : a.kind === 'card' ? openingOf(a, own) : null;
  if (!o) return false;
  Object.assign(a.csv, o); a.balance = r2(o.open + sum(own)); a.date = to;
  return true;
}
/** New data made only from statements, from the start day on. list: [{id, st}], csvs: [{id, file}], typed: {id: balance}. Balances, transactions and regular payments
 *  all come from them. by_hand: payments on the list now that no statement can show. missing: accounts with none. ask: accounts whose balance must be typed. */
export function fromStatements(d, list, start, today, csvs = [], typed = {}) {
  const used = list.filter(f => f.st.date >= start).sort((x, y) => x.st.date < y.st.date ? -1 : 1);
  let n = { version: 2, start, accounts: d.accounts.map(({ id, name, kind, cutDay, payDay, match, yearly }) => ({ id, name, kind, ...(kind === 'card' ? { cutDay, payDay, match, ...(yearly ? { yearly } : {}) } : {}), balance: 0, date: add(start, -1), tx: [], statements: [] })),
    plans: [], excluded: [], ...(d.ignored ? { ignored: d.ignored } : {}), ...(d.changes ? { changes: d.changes } : {}), ...(d.noAllowance ? { noAllowance: true } : {}), ...(d.people ? { people: d.people } : {}), ...(d.homes ? { homes: d.homes } : {}) };
  for (const f of used) n = addStatement(n, f.id, f.st, today);
  const ask = [];
  for (const a of n.accounts) {
    const files = csvs.filter(c => c.id === a.id).map(c => c.file);
    if (files.length && !addCsvs(a, files, start, typed[a.id])) ask.push(a.id);
    const was = d.accounts.find(x => x.id === a.id).statement;                                    // its last statement's amount, already known
    if (a.kind === 'card' && !a.statement && was && was.date >= start && was.date <= a.date) a.statement = was;
    else if (was?.debit && a.statement?.date === was.date) a.statement.debit = was.debit;
  }
  const reg = regulars({ ...n, plans: d.plans }, used.map(f => f.st)), names = new Set(reg.map(p => p.name));
  n.plans = reg.map(({ last, late, ...p }) => p);
  return { data: n, regular: reg, by_hand: d.plans.filter(p => !names.has(p.name) && (p.fixed || p.mine || (p.every !== 'month' && p.date > today))), missing: n.accounts.filter(a => !a.statements.length && !a.csv).map(a => a.name), ask };
}
/** How an account's balance comes from its statements: {open, from, ins, outs, close, to, ok, gaps: [{from, to}], months: [{month, st}]}. */
export function trail(a, start, today) {
  const l = a.statements || [], gaps = [], months = [], inCsv = m => !!a.csv && m >= a.csv.from.slice(0, 7) && m <= (l.length ? a.csv.to : a.date).slice(0, 7);
  if (!l.length) {
    if (a.csv?.open === undefined) return null;
    for (let m = start.slice(0, 7); m <= today.slice(0, 7); m = nextMonth(m)) months.push({ month: m, csv: inCsv(m), due: m < a.csv.from.slice(0, 7) });
    const s = f => r2(a.tx.filter(f).reduce((x, t) => x + t.amount, 0)), ins = s(t => t.amount > 0), outs = s(t => t.amount < 0);
    return { csv: true, agree: a.csv.agree, open: a.csv.open, from: a.csv.from, ins, outs, change: 0, close: a.balance, to: a.date, ok: r2(a.csv.open + ins + outs) === a.balance, gaps, months };
  }
  l.forEach((s, i) => { if (i && l[i - 1].close !== s.open) gaps.push({ from: add(l[i - 1].date, 1), to: add(s.from, -1), change: r2(s.open - l[i - 1].close) }); });
  if (l[0].from > add(start, 20)) gaps.unshift({ from: start, to: add(l[0].from, -1), change: null });
  const cut = +l.at(-1).date.slice(8);
  for (let m = start.slice(0, 7); m <= today.slice(0, 7); m = nextMonth(m)) {
    const st = l.find(s => s.date.slice(0, 7) === m);
    months.push({ month: m, st, csv: !st && inCsv(m), due: !st && !inCsv(m) && add(monthDay(m, cut), 5) < today });
  }
  const tx = a.tx.filter(t => t.st), sum = f => r2(tx.filter(f).reduce((x, t) => x + t.amount, 0)), ins = sum(t => t.amount > 0), outs = sum(t => t.amount < 0);
  const change = r2(gaps.reduce((x, g) => x + (g.change || 0), 0));
  return { open: l[0].open, from: l[0].from, ins, outs, change, close: l.at(-1).close, to: l.at(-1).date, ok: r2(l[0].open + ins + outs + change) === l.at(-1).close, gaps, months };
}

/** When the bank's copy of a regular payment is worded differently from the one it replaces, its new words are added to the
 *  regular payment, so it's still recognised: a longer word both have, else all the new words. */
function learnWords(before, n) {
  const was = bank(before).tx.map(t => [t, owner(before, t)]).filter(([, p]) => p), used = new Set(), tx = bank(n).tx, found = [];
  for (const [t, p] of was) {
    const same = x => x.amount === t.amount && Math.abs(T(x.date) - T(t.date)) <= 3 * DAY;
    if (tx.some(x => x.date === t.date && x.text === t.text && x.amount === t.amount)) continue;
    const now = tx.find(x => same(x) && !used.has(x) && !owner(n, x) && !cardBill(n, x));
    if (!now) continue;
    used.add(now);
    const w = s => s.split(/[^A-Za-z0-9]+/).filter(x => x.length >= 5 && /[A-Za-z]/.test(x)), both = w(now.text).find(x => w(t.text).some(y => key(y) === key(x)));
    found.push([[both, now.text].filter(Boolean), p, now]);
  }
  for (const [options, p, now] of found.sort((a, b) => a[1] === b[1] ? a[2].text.length - b[2].text.length : 0)) {
    const q = n.plans[before.plans.indexOf(p)];
    if (!q || owner(n, now)) continue;
    const clash = k => tx.some(x => x !== now && Math.sign(x.amount) === Math.sign(now.amount) && key(x.text).includes(k)   // it would take in something else
      && (owner(n, x) ? owner(n, x) !== q : Math.abs(x.amount - now.amount) > Math.abs(now.amount) * .25));
    const words = options.find(o => key(o) && !clash(key(o)));
    if (words) q.match = [q.match, words].filter(Boolean).join('|');
  }
}
/** Notes when each account was last updated (accounts[].updated): now when its balance or transactions changed, or it's in
 *  sure (typed in or loaded again, even if nothing differed), else as before. at: when what was there before was saved. */
export function stamp(before, n, now, at, sure = []) {
  const out = structuredClone(n);
  for (const a of out.accounts || []) {
    const was = before?.accounts?.find(x => x.id === a.id), same = was && was.balance === a.balance && was.date === a.date && was.tx.length === a.tx.length;
    a.updated = same && !sure.includes(a.id) ? was.updated || at : now;
  }
  return out;
}
/** New data with the balances typed in today, {account id: amount} (cards: negative when money is owed). */
export function setBalances(d, balances, today) {
  const n = structuredClone(d);
  for (const a of n.accounts) if (Number.isFinite(balances[a.id])) { a.balance = r2(balances[a.id]); a.date = today; a.typed = true; }
  return n;
}
/** Regular amounts follow the latest real payment; one changed by hand (or from an email) stays until a newer payment than was already
 *  there, whichever account's file is loaded. was: the data before. */
function followPayments(n, since, was) {
  const old = { ...n, accounts: was.accounts };
  for (const p of n.plans) {
    if (p.every !== 'month' || p.fixed) continue;
    const m = paidBy(n, p).at(-1);
    if (m && m.date >= since && m.date > (paidBy(old, p).at(-1)?.date || '')) p.amount = m.amount;
  }
}

/** A CSV file without what the account's statements already hold, so those are never replaced or doubled. */
export function notInStatements(a, file) {
  const st = a.tx.filter(t => t.st), sts = a.statements || [], count = new Map(), k = t => `${t.date}|${t.amount}`;
  for (const t of st) count.set(k(t), (count.get(k(t)) || 0) + 1);
  return { ...file, tx: file.tx.filter(t => { const n = count.get(k(t)) || 0; if (n) count.set(k(t), n - 1); return !n && !sts.some(s => t.date >= s.from && t.date <= (a.kind === 'card' ? add(s.date, -5) : s.date)); }) };
}
/** The account's transactions with a CSV file added, whatever they came from. */
export function mergeInto(a, file) {
  const st = a.tx.filter(t => t.st);
  return st.length ? byDay([...st, ...merge(a.tx.filter(t => !t.st), notInStatements(a, file))]) : merge(a.tx, file);
}
const byDay = l => l.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** What the balance should be from the last one plus what came after it (null when it can't be known). */
export function expected(account, tx, to) {
  if (!account.date || account.date > to) return null;
  return r2(account.balance + tx.filter(t => t.date > account.date && t.date <= to).reduce((a, t) => a + t.amount, 0));
}

/** New data with the file added. balance: what the bank shows now (cards: negative when money is owed). */
export const addFiles = (d, id, files, balance, today, statement = null) => files.reduce((n, f, i) => addFile(n, id, f, balance, today, i === files.length - 1 ? statement : null, d.accounts.find(a => a.id === id).date), d);
export function addFile(d, id, file, balance, today, statement = null, since = null) {
  const n = structuredClone(d), a = n.accounts.find(x => x.id === id);
  const oldest = n.start ? '' : add(today, -400), before = since || a.date;
  a.tx = mergeInto(a, file).filter(t => t.date >= oldest);
  a.balance = r2(balance); a.date = today;
  if (a.kind === 'card' && statement !== null) a.statement = { amount: r2(statement), date: lastCut(a, today) };
  if (a.kind === 'bank') learnWords(d, n);
  followPayments(n, before, d);
  return n;
}

/** The balance an account's own files make: on from its last statement, or from the start its CSV gave. Null when unknown. */
function worked(a) {
  const last = a.statements?.at(-1), own = a.tx.filter(t => !t.st), sum = l => l.reduce((x, t) => x + t.amount, 0);
  if (last) return r2(last.close + sum(own.filter(t => t.date > (a.kind === 'card' ? add(last.date, -5) : last.date))));   // a purchase can be processed later
  return a.csv?.open === undefined ? null : r2(a.csv.open + sum(own));
}
/** New data with a CSV file added and the balance worked out, or null when days are missing before it (the person then says). */
export function addCsv(d, id, file) {
  const a = d.accounts.find(x => x.id === id);
  if (file.from > add(a.date, 4)) return null;
  const to = file.to > a.date ? file.to : a.date, sure = !a.typed && worked(a) === a.balance;       // nothing typed in since, so every transaction counts
  const tx = mergeInto(a, file), exp = expected(a, tx, to);
  const n = addFiles(d, id, [file], exp, to), b = n.accounts.find(x => x.id === id);
  if (a.csv || a.statements) b.csv = { ...a.csv, from: a.csv && a.csv.from < file.from ? a.csv.from : file.from, to };
  if (sure) b.balance = worked(b);
  return n;
}

const lastCut = (c, today) => { const ym = today.slice(0, 7), x = monthDay(ym, c.cutDay); return x <= today ? x : monthDay(nextMonth(ym, -1), c.cutDay); };

// ---- matching payments to the regular list ----
const fits = (p, t) => Math.sign(p.amount) === Math.sign(t.amount) && String(p.match || '').split('|').map(key).some(m => m && key(t.text).includes(m));
const owner = (d, t) => d.plans.filter(p => p.every === 'month' && fits(p, t)).reduce((a, p) => !a || Math.abs(p.amount - t.amount) < Math.abs(a.amount - t.amount) ? p : a, null);
const bank = d => d.accounts.find(a => a.kind === 'bank');
const cards = d => d.accounts.filter(a => a.kind === 'card');
const isOnce = (p, t) => p.every !== 'month' && fits(p, t) && Math.abs(p.amount - t.amount) <= Math.abs(p.amount) * .02 && Math.abs(T(t.date) - T(p.date)) <= 10 * DAY;
// a planned payment put on a card ({card: its id, bought: the day}; date is when that card's bill is paid) is part of the card's bill once it's there
const paidBy = (d, p) => p.card && p.every !== 'month' ? d.accounts.find(a => a.id === p.card)?.tx.filter(t => isOnce({ ...p, date: p.bought || p.date }, t)) || [] : bank(d).tx.filter(t => p.every === 'month' ? owner(d, t) === p : isOnce(p, t));
const cardBill = (d, t) => t.amount < 0 && cards(d).some(c => c.match.split('|').map(key).some(m => key(t.text).includes(m)));

export const LARGE = 1000;   // a single payment this big isn't treated as everyday spending
export function groupOf(d, t) {
  if (cardBill(d, t)) return 'Card bills';
  const p = owner(d, t) || d.plans.find(x => isOnce(x, t));
  if (p) return p.group;
  return Math.abs(t.amount) >= LARGE ? 'Large one-offs' : 'One-off transfers';
}

/** Payments that came twice or more, in different months, at about the same amount and day, and aren't on the list. */
export function suggestions(d) {
  const a = bank(d), from = add(a.date, -100), seen = new Map();
  for (const t of a.tx) {
    if (t.date < from || cardBill(d, t) || owner(d, t)) continue;
    const k = key(t.text).replace(/\d+/g, '') + (t.amount < 0 ? '-' : '+');
    if (!seen.has(k)) seen.set(k, []); seen.get(k).push(t);
  }
  return [...seen.values()].filter(l => new Set(l.map(t => t.date.slice(0, 7))).size === l.length && l.length >= 2)
    .filter(l => { const v = l.map(t => Math.abs(t.amount)), days = l.map(t => +t.date.slice(8)); return Math.max(...v) <= Math.min(...v) * 1.25 && Math.max(...days) - Math.min(...days) <= 6; })
    .map(l => { const t = l.at(-1); return { text: t.text, amount: t.amount, day: +t.date.slice(8), times: l.length, last: t.date }; })
    .filter(s => s.last > add(a.date, -45) && !(d.ignored || []).includes(key(s.text)));
}

/** Which account a file in the folder is for, or '' when that isn't clear (the person then says). */
export function whichAccount(d, name, text) {
  const n = key(name), byName = d.accounts.filter(a => a.kind === 'card' && key(a.name).split(/HSBC/).some(w => w && n.includes(w)));
  if (/card ?member/i.test(text.split('\n')[0])) return d.accounts.find(a => /amex/i.test(a.name))?.id || '';
  if (byName.length === 1) return byName[0].id;
  const asBank = readFile(text, 'bank');
  if (asBank.error) return '';
  const known = asBank.tx.filter(t => owner(d, t) || cardBill(d, t)).length;
  if (known >= 2 && known * 5 >= asBank.tx.length) return bank(d).id;
  const paid = cards(d).filter(c => !/amex/i.test(c.name));
  return asBank.tx.some(isPayment) && paid.length === 1 ? paid[0].id : '';
}

// ---- the forecast ----
const monthDay = (ym, day) => { const [y, m] = ym.split('-').map(Number); return iso(Date.UTC(y, m - 1, Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate()))); };
const nextMonth = (ym, n = 1) => { const [y, m] = ym.split('-').map(Number); return iso(Date.UTC(y, m - 1 + n, 1)).slice(0, 7); };
const working = (s, early) => { while ([0, 6].includes(new Date(T(s)).getUTCDay())) s = add(s, early ? -1 : 1); return s; };

/** A card's coming bills and what's spent on it a day, from its last whole statement (its real amount when known). The next bill is
 *  that statement's balance; every month after is expected to be the same, until a newer statement takes its place: without its once-a-year
 *  charges, never less than what's been spent since, and the first one less anything already paid off early. */
export function cardPlan(c, asOf, until) {
  const ref = c.date < asOf ? c.date : asOf;                                       // the card may be less up to date than the bank
  const cut = ym => monthDay(ym, c.cutDay), pays = ym => working(monthDay(c.payDay > c.cutDay ? ym : nextMonth(ym), c.payDay));
  let ym = ref.slice(0, 7); if (cut(ym) > ref) ym = nextMonth(ym, -1);             // the last statement made
  const end = cut(ym), start = cut(nextMonth(ym, -1)), first = c.tx[0]?.date || end;
  const known = d => c.statement && Math.abs(T(c.statement.date) - T(d)) <= 12 * DAY ? c.statement.amount : null, typed = known(end);
  // statement.debit {date, amount}: what the card's own email says it will take for that statement, less anything paid early
  const debitOf = d => known(d) !== null && c.statement.debit || null;
  const yearly = (c.yearly || []).map(key), once = t => yearly.some(y => key(t.text).includes(y));
  const cycle = c.tx.filter(t => t.date > start && t.date <= end && !isPayment(t)), from = first > add(start, 1) ? add(first, -1) : start;
  const sum = l => -l.reduce((a, t) => a + t.amount, 0);
  const days = Math.max(1, (T(end) - T(typed === null ? from : start)) / DAY);
  const rate = Math.max(0, ((typed === null ? sum(cycle) : typed) - sum(cycle.filter(once))) / days);
  const owed0 = -c.balance, bills = [], later = d => c.tx.filter(t => t.date > d), yearlyIn = (a, b) => sum(c.tx.filter(t => t.date > a && t.date <= b && !isPayment(t) && once(t)));
  let last = { cut: end, amount: typed ?? Math.max(0, owed0 - sum(later(end))) }, m = nextMonth(ym);      // what was owed when the statement was made
  const bill = (at, l) => { const e = debitOf(l.cut), date = e?.date || at, amount = e ? e.amount : l.amount; if (date > ref && amount > 0) bills.push({ date, amount: -r2(amount), basis: e ? "From the card's email" : 'Last statement' }); };
  bill(pays(ym), last);
  for (; pays(m) <= until && cut(m) <= c.date; m = nextMonth(m)) {                  // made since the bank was last updated, so it's already known
    last = { cut: cut(m), amount: known(cut(m)) ?? Math.max(0, owed0 - sum(later(cut(m)))) };
    bill(pays(m), last);
  }
  const paid = later(last.cut).filter(isPayment).reduce((a, t) => a + t.amount, 0), usual = Math.max(0, last.amount - yearlyIn(cut(nextMonth(last.cut.slice(0, 7), -1)), last.cut));
  const spent = owed0 - last.amount + paid, whole = later(last.cut).some(t => isPayment(t) && t.amount >= last.amount * .95);
  const debit = debitOf(last.cut), taken = debit && later(last.cut).some(t => isPayment(t) && Math.abs(t.amount - debit.amount) < .005 && t.date >= add(debit.date, -3));
  let early = Math.max(0, debit ? paid - (last.amount - debit.amount) - (taken ? debit.amount : 0) : paid - (whole ? last.amount : 0));      // paid on top of the statement's own payment
  for (let first = true; pays(m) <= until; m = nextMonth(m), first = false) {
    const amount = first ? Math.max(usual, spent) : usual, off = Math.min(early, amount); early -= off;
    if (amount - off > 0.005) bills.push({ date: pays(m), amount: -r2(amount - off), basis: `${first && spent > usual ? 'Spent since the last statement' : 'Same as the last statement'}${off > 0.005 ? `, less £${off.toFixed(2)} already paid` : ''}` });
  }
  return { rate, bills };
}
const isPayment = t => /payment received|thank you|direct debit payment/i.test(t.text);

/** New data with one payment ahead changed ({date, amount}), removed ({skip: true, was}), or put back as it was (null). */
export function changeAhead(d, key, to) {
  const n = structuredClone(d), old = add(bank(d).date, -60);
  n.changes = (n.changes || []).filter(c => c.key !== key && c.key.split('|')[1] >= old);      // long past ones go
  if (to) n.changes.push({ key, ...to });
  if (!n.changes.length) delete n.changes;
  return n;
}
/** An account's transactions, newest first: the last month of them, then the older ones by calendar month.
 *  {from, latest: part, months: [{month, to?, ...part}]}, part: {tx, ins, outs}. to: the last day in it, when the rest is in latest. */
export function byMonths(list) {
  const tx = [...list].reverse(), last = tx[0]?.date;
  const part = l => ({ tx: l, ins: r2(l.reduce((a, t) => a + Math.max(0, t.amount), 0)), outs: r2(l.reduce((a, t) => a + Math.min(0, t.amount), 0)) });
  if (!last) return { from: null, latest: part([]), months: [] };
  const from = add(monthDay(nextMonth(last.slice(0, 7), -1), +last.slice(8)), 1), groups = new Map();
  for (const t of tx) if (t.date < from) { const m = t.date.slice(0, 7); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(t); }
  return { from, latest: part(tx.filter(t => t.date >= from)), months: [...groups].map(([month, l]) => ({ month, ...(month === from.slice(0, 7) ? { to: add(from, -1) } : {}), ...part(l) })) };
}
/** The balances at the last n month ends the bank has reached, oldest first: [{month, bank, net: after what was owed on the cards then}].
 *  Worked back from today's balances; a month the transactions don't go back to is left out. */
export function monthEnds(d, n = 3) {
  const b = bank(d), first = d.start || d.accounts.map(a => a.tx[0]?.date || a.date).sort().at(-1), out = [];
  const at = (a, day) => a.balance - a.tx.reduce((x, t) => x + (t.date > day ? t.amount : 0), 0);
  let m = b.date.slice(0, 7); if (monthDay(m, 31) > b.date) m = nextMonth(m, -1);
  for (; out.length < n && monthDay(m, 31) >= first; m = nextMonth(m, -1)) { const e = monthDay(m, 31), v = at(b, e); out.unshift({ month: m, bank: r2(v), net: r2(v + cards(d).reduce((x, c) => x + at(c, e), 0)) }); }
  return out;
}
/** Everything to and from one person, newest first, across the accounts: {tx: [{..., account}], ins, outs, plan, missed}. p: {name,
 *  match}, from d.people. plan: the regular payment theirs is, or -1. missed: whole months with nothing from them, when it is one. */
export function personOf(d, p) {
  const words = String(p.match).split('|').map(key).filter(Boolean), b = bank(d);
  const tx = d.accounts.flatMap(a => a.tx.filter(t => words.some(w => key(t.text).includes(w))).map(t => ({ ...t, account: a.name }))).sort((x, y) => x.date < y.date ? 1 : x.date > y.date ? -1 : 0);
  const got = tx.filter(t => t.amount > 0), last = got[0], plan = last ? d.plans.indexOf(owner(d, last)) : -1, missed = [];
  if (plan >= 0) for (let m = got.at(-1).date.slice(0, 7); m < b.date.slice(0, 7); m = nextMonth(m)) if (!got.some(t => t.date.slice(0, 7) === m)) missed.push(m);
  const sum = f => r2(tx.filter(f).reduce((a, t) => a + t.amount, 0));
  return { tx, ins: sum(t => t.amount > 0), outs: sum(t => t.amount < 0), plan, missed };
}
/** A loan to a person (p.loan: {rate: a year, rows: [{date, what: 'borrowed' | 'interest' | 'paid' | 'missed', amount}]}, the record so
 *  far, oldest first), carried on from the bank: each payment from them after the record's last day pays it down, money to them adds to it.
 *  A month's interest (rate / 12 of what's left) goes on once, with that month's first payment; a month with none by the 7th of the next
 *  is missed and still gets its interest, and a payment by the 7th counts for the month before if that had none.
 *  Returns {rows: [{date, what, amount, left, auto?}], borrowed, interest, paid, left, ends: the month it's paid off at the last amount}. */
export function loanOf(d, p) {
  const rows = [], put = (date, what, amount, auto) => { left += what === 'paid' ? -amount : what === 'missed' ? 0 : amount; rows.push({ date, what, amount, left, ...(auto ? { auto } : {}) }); };
  let left = 0; for (const r of p.loan.rows) put(r.date, r.what, r.amount);
  const upTo = p.loan.rows.at(-1).date, end = bank(d).date, ym = s => s.slice(0, 7), month = new Map();
  for (const t of personOf(d, p).tx.filter(t => t.date > upTo).reverse()) {
    let m = ym(t.date); const before = nextMonth(m, -1);
    if (t.amount > 0 && +t.date.slice(8) <= 7 && before > ym(upTo) && !month.get(before)?.some(x => x.amount > 0)) m = before;
    month.set(m, [...(month.get(m) || []), t]);
  }
  const interest = date => { if (left > 0.005) put(date, 'interest', left * p.loan.rate / 12, true); };
  for (let m = ym(upTo); m <= ym(end); m = nextMonth(m)) {
    let done = m === ym(upTo);                                   // that month's interest is in the record already
    for (const t of month.get(m) || []) {
      if (t.amount < 0) { put(t.date, 'borrowed', -t.amount, true); continue; }
      if (!done) { interest(t.date); done = true; }
      put(t.date, 'paid', t.amount, true);
    }
    if (!done && end > `${nextMonth(m)}-07` && left > 0.005) { const e = monthDay(m, 31); interest(e); put(e, 'missed', 0, true); }
  }
  const sum = w => rows.reduce((a, r) => a + (r.what === w ? r.amount : 0), 0), each = rows.findLast(r => r.what === 'paid')?.amount;
  let ends = null, rest = left, m = ym(rows.at(-1).date);
  if (each > rest * p.loan.rate / 12) while (rest > 0.005) { m = nextMonth(m); rest += rest * p.loan.rate / 12 - each; ends = m; }
  return { rows, borrowed: r2(sum('borrowed')), interest: r2(sum('interest')), paid: r2(sum('paid')), left: r2(left) || 0, ends };
}
/** Everything the page shows, in the shape cashflow.js takes. */
export function figures(d) {
  const b = bank(d), asOf = b.date, until = monthDay(nextMonth(asOf.slice(0, 7), 3), 31), out = [];
  // each row has a key (what it is and when it was due), so one can be changed or removed on its own: d.changes
  const changes = new Map((d.changes || []).map(c => [c.key, c])), count = new Map();
  const keyOf = (item, due) => { const k = `${item.replaceAll('|', '/')}|${due}`, n = count.get(k) || 0; count.set(k, n + 1); return n ? `${k}|${n}` : k; };
  const put = (date, item, group, amount, basis, more = {}, key = keyOf(item, date)) => {
    const c = changes.get(key), at = c?.date || date;
    if (!c?.skip && at > asOf && at <= until) out.push({ date: at, item, group, amount: r2(c?.amount ?? amount), basis: c ? 'Changed by you' : basis, key, changed: !!c, ...more });
  };
  for (const [plan, p] of d.plans.entries()) {
    const paid = paidBy(d, p).map(t => t.date);
    if (p.every !== 'month') {
      if (paid.length) continue;
      put(p.date > asOf ? p.date : p.date > add(asOf, -5) ? add(asOf, 1) : '', p.name, p.group, p.amount, 'Planned', { kind: 'once', plan }, `once|${plan}`);
      continue;
    }
    const link = homeOf(d, p), bills = link && homeAhead(d, link.home, until.slice(0, 7));     // a home's bills decide it: its amount is each month's own
    for (let ym = nextMonth(asOf.slice(0, 7), -1); ym <= until.slice(0, 7); ym = nextMonth(ym)) {
      const own = link && homePayment(link, bills, ym, p.day), amount = own?.amount ?? p.amount, because = own?.basis || 'Repeats monthly';
      if (!amount) continue;                                                             // a tenant with no share
      const usual = working(monthDay(ym, p.day), p.early);
      if ((p.from && usual < p.from) || (p.until && usual > p.until)) continue;
      const id = keyOf(p.name, usual), due = changes.get(id)?.date || usual, more = { kind: 'month', plan };
      if (due > asOf) { if (!paid.some(x => x > add(due, -8))) put(due, p.name, p.group, amount, because, more, id); }
      else if (due > add(asOf, -5) && !changes.get(id)?.date && !paid.some(x => x > add(due, -8))) put(add(asOf, 1), p.name, p.group, amount, `Expected on ${due.slice(8)}/${due.slice(5, 7)}, not seen yet`, more, id);
    }
  }
  const rates = {};
  for (const c of cards(d)) { const p = cardPlan(c, asOf, until); rates[c.id] = p.rate; for (const x of p.bills) put(x.date, `${c.name} bill`, 'Card bills', x.amount, x.basis, { kind: 'bill' }); }

  const past = b.tx.filter(t => t.date > add(asOf, -30) && t.date <= asOf).map(t => ({ ...t, group: groupOf(d, t) }));
  const everyday = Math.min(0, past.filter(t => t.group === 'One-off transfers').reduce((a, t) => a + t.amount, 0));
  for (let x = add(asOf, 1); x <= until; x = add(x, 1)) if (new Date(T(x)).getUTCDay() === 5 && everyday && !d.noAllowance) put(x, 'One-off transfers (weekly allowance)', 'One-off transfers', everyday / 30 * 7, 'Past 30 days\' average', { kind: 'week' });
  out.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : 0);

  let run = b.balance; const ledger = [];
  for (const t of [...past].reverse()) { ledger.unshift({ date: t.date, item: t.text, group: t.group, amount: t.amount, balance: r2(run) }); run -= t.amount; }
  return { until, balances: [{ account: b.name, kind: 'bank', balance: b.balance, as_of: asOf }, ...cards(d).map(c => ({ account: c.name, kind: 'card', balance: c.balance, as_of: c.date, daily_spend: rates[c.id] }))],
    ledger, forecast: out, checks: [], excluded: d.excluded || [] };
}

/** The reason saved data or a backup can't be used, or ''. */
export function wrong(d) {
  const day = s => /^\d{4}-\d\d-\d\d$/.test(s || ''), num = v => typeof v === 'number' && Number.isFinite(v);
  if (!d || d.version !== 2 || !Array.isArray(d.accounts) || !Array.isArray(d.plans)) return 'It isn\'t a cash flow file.';
  if (d.accounts.filter(a => a.kind === 'bank').length !== 1) return 'It needs exactly one bank account.';
  for (const a of d.accounts) {
    if (!a.id || !a.name || !num(a.balance) || !day(a.date) || !Array.isArray(a.tx)) return 'An account is incomplete.';
    if (a.kind === 'card' && !(num(a.cutDay) && num(a.payDay) && a.match)) return 'A card has no statement or payment day.';
    if (!a.tx.every(t => day(t.date) && num(t.amount) && typeof t.text === 'string')) return 'A transaction has a wrong date or amount.';
  }
  if (d.people && !(Array.isArray(d.people) && d.people.every(p => p.name && key(p.match).length >= 3))) return 'A person\'s tab is incomplete.';
  if (d.people?.some(({ loan: l }) => l && !(l.rate >= 0 && l.rate < 1 && l.rows?.length && l.rows.every((r, i) => ['borrowed', 'interest', 'paid', 'missed'].includes(r.what) && r.amount >= 0 && /^\d{4}-\d\d-\d\d$/.test(r.date) && (!i || r.date >= l.rows[i - 1].date))))) return 'A loan\'s record is incomplete.';
  if (d.changes && !(Array.isArray(d.changes) && d.changes.every(c => typeof c.key === 'string' && (c.skip || (day(c.date) && num(c.amount) && c.amount))))) return 'A changed payment is incomplete.';
  if (!d.plans.every(p => p.name && num(p.amount) && p.amount && (p.every === 'month' ? num(p.day) && p.day >= 1 && p.day <= 31 : day(p.date)))) return 'A regular or planned payment is incomplete.';
  return '';
}
