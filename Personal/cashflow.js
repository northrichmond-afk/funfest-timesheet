// Cash flow sums for the private page. Pure (no page, no database), tested in tests/personal.test.js.
// The figures themselves are never in this repo: they're a file the owners load on the page.
const r2 = v => Math.round(v * 100) / 100;
const DAY = 864e5;
const iso = t => new Date(t).toISOString().slice(0, 10);
const isDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));
const isNum = v => typeof v === 'number' && Number.isFinite(v);

/** The reason a file can't be used, or '' when it can. */
export function problem(d) {
  if (!d || typeof d !== 'object') return 'It isn\'t a cash flow file.';
  for (const k of ['balances', 'ledger', 'forecast', 'checks', 'excluded']) if (!Array.isArray(d[k])) return `It has no "${k}" list.`;
  if (!isDay(d.until)) return 'It has no end date.';
  if (d.balances.filter(b => b.kind === 'bank').length !== 1) return 'It needs exactly one bank account.';
  if (!d.balances.every(b => ['bank', 'card'].includes(b.kind) && isNum(b.balance) && isDay(b.as_of) && (b.kind === 'bank' || isNum(b.daily_spend)))) return 'A balance is missing or isn\'t a number.';
  if (!d.ledger.every(r => isDay(r.date) && isNum(r.amount) && isNum(r.balance))) return 'A past payment has a wrong date or amount.';
  if (!d.forecast.every(r => isDay(r.date) && isNum(r.amount))) return 'A future payment has a wrong date or amount.';
  const from = d.balances.find(b => b.kind === 'bank').as_of;
  if (d.until <= from || (Date.parse(d.until) - Date.parse(from)) / DAY > 800) return 'The end date is wrong.';
  return '';
}

export function cashflow(d) {
  const bankRow = d.balances.find(b => b.kind === 'bank');
  const cards = d.balances.filter(b => b.kind === 'card');
  const bank0 = bankRow.balance, cards0 = cards.reduce((a, c) => a + c.balance, 0);
  const position = { bank: bank0, cards: r2(cards0), net: r2(bank0 + cards0), asOf: bankRow.as_of };

  let run = bank0;
  const upcoming = d.forecast.filter(r => r.date > bankRow.as_of && r.date <= d.until)
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
    .map(r => ({ ...r, balance: r2(run += r.amount) }));

  // Past: the bank balance at the end of each day with a payment. Future: every day.
  const last = new Map(d.ledger.map(r => [r.date, r.balance]));
  const past = [...last].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([date, bank]) => ({ date, bank }));
  let bank = bank0, owed = -cards0;
  const rate = cards.reduce((a, c) => a + c.daily_spend, 0);
  const future = [{ date: bankRow.as_of, bank: bank0, net: position.net }];
  for (let t = Date.parse(bankRow.as_of) + DAY; t <= Date.parse(d.until); t += DAY) {
    const date = iso(t);
    owed += rate;                                  // card spending carries on at the past month's rate
    for (const r of upcoming) if (r.date === date) { bank += r.amount; if (r.group === 'Card bills') owed += r.amount; }
    future.push({ date, bank: r2(bank), net: r2(bank - owed) });
  }
  const lowest = future.reduce((a, r) => r.bank < a.bank ? r : a);

  const months = [...new Set(future.slice(1).map(r => r.date.slice(0, 7)))].map(m => {
    const rows = upcoming.filter(r => r.date.startsWith(m)), end = future.filter(r => r.date.startsWith(m)).at(-1);
    const sum = f => r2(rows.filter(f).reduce((a, r) => a + r.amount, 0));
    return { month: m, moneyIn: sum(r => r.amount > 0), moneyOut: sum(r => r.amount < 0), bank: end.bank, net: end.net };
  });

  const groups = {};
  for (const r of d.ledger) groups[r.group] = (groups[r.group] || 0) + r.amount;
  const spending = Object.entries(groups).filter(([, v]) => v < 0).map(([group, v]) => ({ group, spent: r2(-v), rows: d.ledger.filter(r => r.group === group).sort((x, y) => x.date < y.date ? 1 : x.date > y.date ? -1 : x.amount - y.amount) }))
    .sort((a, b) => b.spent - a.spent);      // rows: the transactions that make up the figure, newest first
  return { position, upcoming, past, future, lowest, months, spending };
}
