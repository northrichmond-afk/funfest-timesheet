import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cashflow, problem } from '../Personal/cashflow.js';
import { csvRows, readDate, readAmount, readFile, merge, expected, addFile, addFiles, whichAccount, suggestions, cardPlan, figures, wrong, groupOf } from '../Personal/importer.js';

// made-up figures
const sample = () => ({ until: '2030-02-28',
  balances: [{ account: 'Bank', kind: 'bank', balance: 1000, as_of: '2030-01-10' }, { account: 'Card', kind: 'card', balance: -200, as_of: '2030-01-10', daily_spend: 10 }],
  ledger: [{ date: '2030-01-09', item: 'Shop', group: 'Bills', amount: -50, balance: 950 }, { date: '2030-01-09', item: 'Pay', group: 'Pay', amount: 50, balance: 1000 }],
  forecast: [{ date: '2030-02-01', item: 'Pay', group: 'Pay', amount: 500 }, { date: '2030-01-12', item: 'Card', group: 'Card bills', amount: -200 }],
  checks: [], excluded: [] });

test('cash flow: balance after cards, running balance, lowest day and months', () => {
  const c = cashflow(sample());
  assert.equal(c.position.net, 800);
  assert.deepEqual(c.upcoming.map(r => r.balance), [800, 1300]);
  assert.equal(c.future.find(r => r.date === '2030-01-12').net, 780);   // paying the card moves nothing; two days' spending does
  assert.deepEqual([c.lowest.date, c.lowest.bank], ['2030-01-12', 800]);
  assert.deepEqual(c.months.map(m => [m.month, m.moneyIn, m.moneyOut, m.bank]), [['2030-01', 0, -200, 800], ['2030-02', 500, 0, 1300]]);
  assert.deepEqual(c.past, [{ date: '2030-01-09', bank: 1000 }]);
});

test('cash flow: a wrong file is refused', () => {
  assert.equal(problem(sample()), '');
  assert.ok(problem(null)); assert.ok(problem({}));
  const s = sample(); s.forecast[0].amount = '500'; assert.ok(problem(s));
  const u = sample(); u.until = '2099-01-01'; assert.ok(problem(u));
});

test('private page: no email addresses or data files in the public repo', () => {
  const dir = new URL('../Personal/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), ['cashflow.js', 'config.js', 'db.js', 'folder.js', 'importer.js', 'index.html', 'personal.css', 'personal.js']);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8').replace(/supabase-js@[\d.]+/, ''), /[\w.]+@[\w]+\.\w/, f);
  assert.doesNotMatch(readFileSync(new URL('../supabase-personal/setup.sql', import.meta.url), 'utf8').replaceAll('someone@example.com', ''), /[\w.]+@[\w]+\.\w/);
});

test('private page: never uses the Fun Fest Hub database', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const hub = read('shared/config.js').match(/https:\/\/(\w+)\.supabase\.co/)[1];
  for (const f of ['config.js', 'db.js', 'personal.js', 'cashflow.js', 'importer.js', 'folder.js', 'index.html']) {
    assert.ok(!read(`Personal/${f}`).includes(hub), f);
    assert.doesNotMatch(read(`Personal/${f}`), /from '\.\.\/shared\/(supabase|config)\.js'/, f);
  }
  assert.doesNotMatch(read('Personal/config.js'), /'sb_secret_/);
});

// ---- importing CSV files (made-up transactions) ----
const book = () => ({ version: 2, excluded: [], accounts: [
  { id: 'b', name: 'Bank', kind: 'bank', balance: 1000, date: '2030-01-10', tx: [{ date: '2030-01-01', text: 'DD - Old wording', amount: -40, src: 'workbook' }, { date: '2030-01-05', text: 'ACME PAY', amount: 900 }] },
  { id: 'c', name: 'Card', kind: 'card', balance: -200, date: '2030-01-10', cutDay: 24, payDay: 8, match: 'CARD CO', yearly: ['FEE'], tx: [] }],
  plans: [{ name: 'Pay', group: 'Salary', every: 'month', amount: 900, day: 5, match: 'ACME PAY' }, { name: 'Gas', group: 'Bills', every: 'month', amount: -40, day: 1, match: 'GAS CO' }, { name: 'Tax', group: 'Tax', every: 'once', amount: -300, date: '2030-02-20', match: 'HMRC' }] });

test('CSV: quotes, line breaks, dates and amounts', () => {
  assert.deepEqual(csvRows('\uFEFFa,"b ""x"", c"\r\n\r\nd,"two\nlines"\n'), [['a', 'b "x", c'], ['d', 'two lines']]);
  assert.deepEqual(['05/02/2030', '5 Feb 2030', '05-Feb-30', '2030-02-05', '31/02/2030', 'x'].map(readDate), ['2030-02-05', '2030-02-05', '2030-02-05', '2030-02-05', null, null]);
  assert.deepEqual(['"1,234.50"'.replaceAll('"', ''), '-£3', '(4.10)', '', 'abc'].map(readAmount), [1234.5, -3, -4.1, null, null]);
});

test('CSV: HSBC with and without headings, Amex, and files that are something else', () => {
  assert.deepEqual(readFile('02/01/2030,GAS CO,-40.00\n01/01/2030,ACME,"1,900.00"', 'bank').tx, [{ date: '2030-01-01', text: 'ACME', amount: 1900 }, { date: '2030-01-02', text: 'GAS CO', amount: -40 }]);
  const h = readFile('Date,Type,Description,Paid Out,Paid In,Balance\n01 Jan 2030,DD,GAS CO,40,,\n03 Jan 2030,CR,ACME,,900,1860.00', 'bank');
  assert.deepEqual([h.tx.map(t => t.amount), h.balance], [[-40, 900], 1860]);
  const amex = readFile('Date,Description,Card Member,Account #,Amount\n03/01/2030,SHOP,A N OTHER,-12345,20.00\n04/01/2030,PAYMENT RECEIVED - THANK YOU,A N OTHER,-12345,-50.00', 'card');
  assert.deepEqual(amex.tx, [{ date: '2030-01-03', text: 'SHOP', amount: -20 }, { date: '2030-01-04', text: 'PAYMENT RECEIVED - THANK YOU', amount: 50 }]);   // no card number or name kept
  assert.deepEqual(readFile('03/01/2030,SHOP,-20.00\n04/01/2030,CAFE,-5.00', 'card').tx.map(t => t.amount), [-20, -5]);
  assert.match(readFile('Date,Description,Card Member,Account #,Amount\n03/01/2030,SHOP,A,-1,20', 'bank').error, /Amex/);
  for (const bad of ['', 'hello', 'PK\u0003', 'Date,Description,Amount\n']) assert.ok(readFile(bad, 'bank').error, bad);
});

test('adding a file: overlaps never double, repeats in one file stay, the old workbook gives way', () => {
  const one = readFile('01/01/2030,GAS CO,-40\n03/01/2030,CAFE,-3\n03/01/2030,CAFE,-3', 'bank');
  const a = merge(book().accounts[0].tx, one);
  assert.deepEqual(a.map(t => t.text), ['GAS CO', 'CAFE', 'CAFE', 'ACME PAY']);
  assert.deepEqual(merge(a, one), a);
  const b = merge(a, readFile('03/01/2030,CAFE,-3\n04/01/2030,BOOK,-9', 'bank'));      // starts part-way through the 3rd
  assert.deepEqual(b.map(t => t.text), ['GAS CO', 'CAFE', 'CAFE', 'BOOK', 'ACME PAY']);
});

test('adding a file: the typed balance is used, regular amounts follow the newest payment, the original is untouched', () => {
  const d = book(), f = readFile('05/02/2030,ACME PAY,950\n01/02/2030,GAS CO,-44', 'bank');
  assert.equal(expected(d.accounts[0], merge(d.accounts[0].tx, f), '2030-02-06'), 1906);
  const n = addFile(d, 'b', f, 1900, '2030-02-06');
  assert.deepEqual([n.accounts[0].balance, n.accounts[0].date, n.plans[0].amount, n.plans[1].amount], [1900, '2030-02-06', 950, -44]);
  assert.equal(d.accounts[0].balance, 1000);
  assert.equal(wrong(n), '');
});

test('forecast: regular payments once each, late ones flagged, one-offs until paid', () => {
  const d = book(), f = figures(d);
  assert.equal(problem(f), '');
  assert.equal(f.until, '2030-04-30');
  assert.deepEqual(f.forecast.filter(r => r.item === 'Pay').map(r => r.date), ['2030-02-05', '2030-03-05', '2030-04-05']);
  assert.equal(f.forecast.filter(r => r.item === 'Tax').length, 1);
  d.accounts[0].tx.push({ date: '2030-02-19', text: 'HMRC SA', amount: -300 }); d.accounts[0].date = '2030-02-19';
  assert.equal(figures(d).forecast.filter(r => r.item === 'Tax').length, 0);
  const late = book(); late.accounts[0].date = '2030-02-07';
  assert.deepEqual(figures(late).forecast.filter(r => r.item === 'Pay')[0].date, '2030-02-08');
});

test('cards: the statement, then spending at the same rate; yearly fees not repeated', () => {
  const c = book().accounts[1]; c.date = '2030-01-27'; c.balance = -360;
  c.tx = [{ date: '2029-12-28', text: 'SHOP', amount: -210 }, { date: '2030-01-10', text: 'YEARLY FEE', amount: -100 }, { date: '2030-01-26', text: 'SHOP', amount: -50 }];
  c.tx.unshift({ date: '2029-12-01', text: 'SHOP', amount: -1 });
  const p = cardPlan(c, '2030-01-27', '2030-03-31');
  assert.deepEqual(p.bills[0], { date: '2030-02-08', amount: -310, basis: 'Last statement' });
  assert.equal(Math.round(p.rate * 31), 210);
  assert.equal(p.bills[1].date, '2030-03-08');
  assert.equal(p.bills[1].amount, -Math.round((50 + p.rate * 28) * 100) / 100);
  c.statement = { amount: 300, date: '2030-01-24' };
  assert.equal(cardPlan(c, '2030-01-27', '2030-03-31').bills[0].amount, -300);
});

test('payments that look regular are suggested; card bills and listed ones are not', () => {
  const d = book(); d.accounts[0].date = '2030-02-10';
  d.accounts[0].tx = [['2030-01-03', 'GYM 001', -30], ['2030-02-04', 'GYM 002', -31], ['2030-01-08', 'CARD CO', -90], ['2030-02-08', 'CARD CO', -91], ['2030-01-01', 'GAS CO', -40], ['2030-02-01', 'GAS CO', -40], ['2030-01-04', 'CAFE', -3], ['2030-01-09', 'CAFE', -3]].map(([date, text, amount]) => ({ date, text, amount }));
  assert.deepEqual(suggestions(d).map(s => [s.text, s.day]), [['GYM 002', 4]]);
  assert.equal(groupOf(d, d.accounts[0].tx[2]), 'Card bills');
  d.ignored = ['GYM002']; assert.equal(suggestions(d).length, 0);
});

test('files in the folder: the account is worked out, or left for the person to say', () => {
  const d = book(); d.accounts[1].name = 'Amex'; d.accounts.push({ ...d.accounts[1], id: 'm', name: 'HSBC Mastercard', match: 'CARD PYMT' });
  assert.equal(whichAccount(d, 'activity.csv', 'Date,Description,Card Member,Account #,Amount\n03/01/2030,SHOP,A,-1,20'), 'c');
  assert.equal(whichAccount(d, 'TransHist.csv', '05/02/2030,ACME PAY,950\n01/02/2030,GAS CO,-44\n02/02/2030,CAFE,-4'), 'b');
  assert.equal(whichAccount(d, 'TransHist (1).csv', '05/02/2030,SHOP,-9\n03/02/2030,PAYMENT RECEIVED - THANK YOU,50'), 'm');
  assert.equal(whichAccount(d, 'mastercard feb.csv', '05/02/2030,SHOP,-9'), 'm');
  assert.equal(whichAccount(d, 'other.csv', '05/02/2030,SHOP,-9\n06/02/2030,CAFE,-3'), '');
  assert.equal(whichAccount(d, 'notes.csv', 'hello,there'), '');
});

test('several files for one account are added together, days between them kept', () => {
  const d = book(), read = t => readFile(t, 'bank');
  const n = addFiles(d, 'b', [read('01/01/2030,GAS CO,-41'), read('05/02/2030,ACME PAY,950')], 1859, '2030-02-06');
  assert.deepEqual(n.accounts[0].tx.map(t => t.amount), [-41, 900, 950]);
  assert.deepEqual([n.accounts[0].balance, n.plans[0].amount, n.plans[1].amount], [1859, 950, -40]);
});
