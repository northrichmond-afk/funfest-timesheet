import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cashflow, problem } from '../Personal/cashflow.js';
import { csvRows, readDate, readAmount, readFile, merge, expected, addFile, addFiles, whichAccount, suggestions, cardPlan, figures, wrong, groupOf, mergeStatement, addStatement, setBalances, fromStatements, trail, mergeInto, openingOf, addCsv, changeAhead, stamp, byMonths, monthEnds, personOf, loanOf, accountOf } from '../Personal/importer.js';
import { homeMonths, homeAhead, homeOf, setMonth, setSplit, splitWrong, billMessage, homesWrong } from '../Personal/homes.js';
import { readStatement } from '../Personal/statement.js';
import { matchFolder } from '../Personal/folder.js';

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
  assert.deepEqual(readdirSync(dir).sort(), ['cashflow.js', 'config.js', 'db.js', 'folder.js', 'homes.js', 'importer.js', 'index.html', 'pdf.js', 'personal.css', 'personal.js', 'statement.js', 'vendor']);
  assert.deepEqual(readdirSync(new URL('vendor/', dir)).sort(), ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdfjs-LICENSE.txt']);
  for (const f of readdirSync(dir).filter(x => x !== 'vendor')) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8').replace(/supabase-js@[\d.]+/, ''), /[\w.]+@[\w]+\.\w/, f);
  assert.doesNotMatch(readFileSync(new URL('../supabase-personal/setup.sql', import.meta.url), 'utf8').replaceAll('someone@example.com', ''), /[\w.]+@[\w]+\.\w/);
});

test('private page: never uses the Fun Fest Hub database', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const hub = read('shared/config.js').match(/https:\/\/(\w+)\.supabase\.co/)[1];
  for (const f of ['config.js', 'db.js', 'personal.js', 'cashflow.js', 'importer.js', 'folder.js', 'homes.js', 'pdf.js', 'statement.js', 'index.html']) {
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

test('cards: the statement, then the same each month until a new one; yearly fees not repeated', () => {
  const c = book().accounts[1]; c.date = '2030-01-27'; c.balance = -360;
  c.tx = [{ date: '2029-12-28', text: 'SHOP', amount: -210 }, { date: '2030-01-10', text: 'YEARLY FEE', amount: -100 }, { date: '2030-01-26', text: 'SHOP', amount: -50 }];
  c.tx.unshift({ date: '2029-12-01', text: 'SHOP', amount: -1 });
  const p = cardPlan(c, '2030-01-27', '2030-03-31');
  assert.deepEqual(p.bills[0], { date: '2030-02-08', amount: -310, basis: 'Last statement' });
  assert.equal(Math.round(p.rate * 31), 210);
  assert.equal(p.bills[1].date, '2030-03-08');
  assert.deepEqual([p.bills[1].amount, p.bills[1].basis], [-210, 'Same as the last statement']);
  c.statement = { amount: 300, date: '2030-01-24' };
  const bills = (until = '2030-04-30') => cardPlan(c, '2030-01-27', until).bills.map(b => [b.date, b.amount, b.basis]);
  assert.deepEqual(bills(), [['2030-02-08', -300, 'Last statement'], ['2030-03-08', -200, 'Same as the last statement'], ['2030-04-08', -200, 'Same as the last statement']]);
  c.tx.push({ date: '2030-01-27', text: 'SHOP', amount: -400 }); c.balance = -750;                                // more than usual already
  assert.deepEqual(bills().slice(1).map(b => b.slice(1)), [[-450, 'Spent since the last statement'], [-200, 'Same as the last statement']]);
  c.tx.at(-1).amount = 120; c.tx.at(-1).text = 'PAYMENT RECEIVED - THANK YOU'; c.balance = -230;                  // part of it paid early
  assert.deepEqual(bills().map(b => b.slice(1)), [[-300, 'Last statement'], [-80, 'Same as the last statement, less £120.00 already paid'], [-200, 'Same as the last statement']]);
  c.tx.at(-1).amount = 300; c.balance = -50; c.date = '2030-02-09';                                               // the statement's own payment
  assert.deepEqual(cardPlan(c, '2030-02-09', '2030-03-31').bills.map(b => b.amount), [-200]);
  c.date = '2030-02-24'; c.statement = { amount: 90, date: '2030-02-24' }; c.balance = -90;                       // a new statement takes its place
  assert.deepEqual(cardPlan(c, '2030-02-24', '2030-04-30').bills.map(b => [b.date, b.amount]), [['2030-03-08', -90], ['2030-04-08', -90]]);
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

// ---- PDF statements (made up): each line is [y, [x, width, text], ...] ----
const page = (...rows) => rows.flatMap(([y, ...c]) => c.map(([x, w, s]) => ({ p: 1, x, y, w, s })));
const bankPdf = (last = '1,859.00') => page([800, [360, 60, 'Ope ning Balance'], [507, 45, '£1,000.00']], [790, [360, 60, 'Paym e nts In'], [507, 45, '£900.00']], [780, [360, 60, 'Paym e nts Out'], [507, 45, '£41 .00']], [770, [360, 60, 'Clos ing Balance'], [507, 45, '£1,859.00']],
  [760, [50, 90, '31 December 2029 to 30 January 2030']], [700, [50, 34, '30 Dec 29'], [140, 90, 'BALANCE BROUGHT FORWARD'], [522, 28, '1,000.00']],
  [690, [50, 34, '01 Jan 30'], [113, 12, 'DD'], [140, 60, 'GAS CO']], [680, [140, 60, 'REF 1'], [371, 18, '40.00']], [670, [113, 12, ')))'], [140, 60, 'CAFE'], [371, 18, '1.00'], [529, 22, '959.00']],
  [660, [50, 34, '05 Jan 30'], [113, 12, 'CR'], [140, 60, 'ACME PAY'], [450, 22, '900.00'], [522, 28, last]], [650, [140, 90, 'BALANCE CARRIED FORWARD'], [522, 28, last]]);
const amexPdf = () => page([800, [400, 80, 'American Express']], [790, [487, 45, '24/01/30']], [780, [65, 69, 'Previous Closing Balance']], [770, [88, 46, '£50.00'], [143, 4, '-'], [182, 47, '£54.00'], [237, 6, '+'], [280, 45, '£30.00'], [333, 6, '='], [375, 6, '£'], [381, 40, '26.00']], [760, [14, 80, 'Statement Period'], [200, 200, 'From 25 December to 24 January 2030']],
  [700, [14, 29, 'Jan 6'], [57, 29, 'Jan 6'], [100, 90, 'PAYMENT RECEIVED - THANK YOU'], [510, 22, '50.00']], [692, [520, 10, 'CR']], [680, [14, 29, 'Dec 24'], [57, 29, 'Dec 25'], [100, 90, 'SHOP'], [420, 30, '35.00'], [510, 22, '30.00']], [670, [14, 29, 'Jan 8'], [57, 29, 'Jan 8'], [100, 90, 'SHOP'], [510, 22, '4.00']], [662, [520, 10, 'CR']]);
const hsbcCardPdf = () => page([800, [50, 200, 'Your HSBC Prem ier Credit Card Statem ent']], [790, [361, 70, 'Previous Balance'], [508, 35, '10.00']], [780, [361, 30, 'Debits'], [508, 35, '7.00']], [770, [361, 30, 'Credits'], [508, 35, '10.00']], [760, [361, 60, 'New Balance'], [508, 35, '7.00']], [750, [56, 62, 'Statement Date'], [125, 100, '08 January 2030']],
  [700, [54, 42, '03 Jan 30'], [119, 42, '02 Jan 30'], [197, 130, '))) CAFE'], [522, 22, '7.00']], [690, [54, 42, '04 Jan 30'], [119, 42, '04 Jan 30'], [197, 130, 'DIRECT DEBIT PAYMENT - THANK YOU'], [517, 35, '10.00CR']]);

test('PDF statements: HSBC current, HSBC card and Amex are read, and must add up', () => {
  const b = readStatement(bankPdf());
  assert.deepEqual([b.issuer, b.date, b.close, b.tx.map(t => [t.date, t.text, t.amount])], ['bank', '2030-01-30', 1859, [['2030-01-01', 'GAS CO REF 1', -40], ['2030-01-01', 'CAFE', -1], ['2030-01-05', 'ACME PAY', 900]]]);
  const a = readStatement(amexPdf());
  assert.deepEqual([a.issuer, a.date, a.from, a.close, a.tx.map(t => [t.date, t.amount])], ['amex', '2030-01-24', '2029-12-25', -26, [['2029-12-24', -30], ['2030-01-06', 50], ['2030-01-08', 4]]]);
  const c = readStatement(hsbcCardPdf());
  assert.deepEqual([c.issuer, c.date, c.close, c.tx.map(t => [t.date, t.text, t.amount])], ['hsbc-card', '2030-01-08', -7, [['2030-01-03', 'CAFE', -7], ['2030-01-04', 'DIRECT DEBIT PAYMENT - THANK YOU', 10]]]);
  assert.equal(readStatement(bankPdf().map(i => i.s === '£1,000.00' ? { ...i, s: '£1,00 0.0 0' } : i)).open, 1000);          // odd spaces inside a number
  assert.match(readStatement(bankPdf().filter(i => i.s !== '1.00')).error, /add up/);            // a line missed
  assert.match(readStatement(bankPdf('1,860.00')).error, /add up/);                              // a day's balance is wrong
  assert.match(readStatement(page([1, [1, 1, 'Dear customer']])).error, /doesn't look like/);
  assert.match(readStatement([]).error, /scan/);
});

test('a statement replaces what was typed in, keeps newer balances and learns the bank\'s wording', () => {
  const d = book(), s = readStatement(bankPdf()); d.plans[1].match = 'OLD WORDING';
  d.accounts[0].date = '2030-02-03'; d.accounts[0].tx.push({ date: '2030-02-02', text: 'LATER', amount: -5 });
  const n = addStatement(d, 'b', s, '2030-02-04');
  assert.deepEqual(n.accounts[0].tx.map(t => t.text), ['GAS CO REF 1', 'CAFE', 'ACME PAY', 'LATER']);
  assert.deepEqual([n.accounts[0].balance, n.accounts[0].date], [1000, '2030-02-03']);
  assert.equal(n.plans[1].match, 'OLD WORDING|GAS CO REF 1');
  assert.deepEqual(addStatement(n, 'b', s, '2030-02-04'), n);                                    // loading it twice changes nothing
  const m = addStatement(book(), 'b', s, '2030-02-04');
  assert.deepEqual([m.accounts[0].balance, m.accounts[0].date], [1859, '2030-01-30']);            // newer than what was there
  const csv = merge(m.accounts[0].tx, readFile('05/01/2030,ACME PAY CR,900\n06/02/2030,SHOP,-2', 'bank'));
  assert.equal(csv.filter(t => t.amount === 900).length, 1);                                     // a CSV after it, worded differently
});

test('a card statement: payments near its ends stay unless they\'re on it, and its amount is used', () => {
  const old = [['2029-12-24', 'LAST TIME', -9], ['2029-12-24', 'SHOP', -30], ['2030-01-10', 'WRONG', -1], ['2030-01-23', 'PENDING', -6]].map(([date, text, amount]) => ({ date, text, amount }));
  assert.deepEqual(mergeStatement(old, readStatement(amexPdf()), 'card').map(t => t.text), ['LAST TIME', 'SHOP', 'PAYMENT RECEIVED - THANK YOU', 'SHOP', 'PENDING']);
  const d = book(); d.accounts[1].name = 'Amex';
  assert.equal(accountOf(d, 'amex'), 'c'); assert.equal(accountOf(d, 'hsbc-card'), ''); assert.equal(accountOf(d, 'bank'), 'b');
  const c = addStatement(d, 'c', readStatement(amexPdf()), '2030-01-28').accounts[1];
  assert.deepEqual([c.statement, c.balance, c.date], [{ amount: 26, date: '2030-01-24' }, -26, '2030-01-24']);
});

test('a card more up to date than the bank: its paid bill isn\'t owed twice', () => {
  const c = { cutDay: 24, payDay: 8, date: '2030-02-24', balance: -80, tx: [{ date: '2030-01-10', text: 'SHOP', amount: -100 }, { date: '2030-02-08', text: 'PAYMENT RECEIVED - THANK YOU', amount: 100 }, { date: '2030-02-12', text: 'SHOP', amount: -80 }] };
  assert.deepEqual(cardPlan(c, '2030-02-05', '2030-03-20').bills.map(b => [b.date, b.amount]), [['2030-02-08', -100], ['2030-03-08', -80]]);
});

test('the accounts\' folders inside the main one are found by name', () => {
  const names = ['Amex', 'Backup', 'Barclays', 'HSBC Current', 'HSBC Mastercard'];
  assert.deepEqual(['HSBC current', 'Amex', 'HSBC Mastercard', 'Savings'].map(a => matchFolder(names, a)), ['HSBC Current', 'Amex', 'HSBC Mastercard', '']);
  assert.equal(matchFolder(['HSBC Current Account'], 'HSBC current'), 'HSBC Current Account');
  assert.equal(matchFolder(['Amex old', 'Amex new'], 'Amex'), '');                                // not clear, so not guessed
});

test('balances typed in today: only those given change, and older statements don\'t undo them', () => {
  const n = setBalances(book(), { c: -250.5 }, '2030-02-04');
  assert.deepEqual(n.accounts.map(a => [a.balance, a.date]), [[1000, '2030-01-10'], [-250.5, '2030-02-04']]);
  const d = setBalances(book(), { b: 700 }, '2030-02-04');
  d.accounts[0].tx = [{ date: '2029-12-05', text: 'ACME PAY', amount: 850 }]; d.plans[0].amount = 850;
  const m = addStatement(d, 'b', readStatement(bankPdf()), '2030-02-05');
  assert.deepEqual([m.accounts[0].balance, m.plans[0].amount], [700, 900]);                      // the regular amount still follows the newer payment
});

test('everything from statements: a day to start on, balances that follow on, gaps, and two statements never eat each other', () => {
  const st = (issuer, date, from, open, tx) => ({ issuer, date, from, to: date, open, close: Math.round((open + tx.reduce((a, t) => a + t[1], 0)) * 100) / 100, tx: tx.map(([d, amount, text = 'SHOP', dd]) => ({ date: d, posted: d < from ? from : d, amount, text, dd })) });
  const d = book(); d.accounts[1].name = 'Amex';
  const list = [
    { id: 'b', st: st('bank', '2030-01-10', '2029-12-11', 500, [['2029-12-20', -100], ['2030-01-05', 900, 'ACME PAY']]) },
    { id: 'b', st: st('bank', '2030-02-10', '2030-01-11', 1300, [['2030-02-05', 900, 'ACME PAY'], ['2030-02-06', -20, 'NEW GAS', true]]) },
    { id: 'b', st: st('bank', '2030-04-10', '2030-03-11', 2000, [['2030-03-20', -21, 'NEW GAS', true], ['2030-04-05', 950, 'ACME PAY'], ['2030-04-06', -29, 'NEW GAS', true]]) },
    { id: 'c', st: st('amex', '2030-03-24', '2030-02-25', 0, [['2030-03-23', -7.6]]) },
    { id: 'c', st: st('amex', '2030-04-24', '2030-03-25', -7.6, [['2030-03-23', -7.6], ['2030-03-25', -5]]) }];
  const r = fromStatements(d, [...list].reverse(), '2030-01-01', '2030-05-20'), [b, c] = r.data.accounts, t = trail(b, '2030-01-01', '2030-05-20');
  assert.equal(wrong(r.data), '');
  assert.deepEqual([b.balance, b.date, c.balance, c.date, c.statement.amount], [2900, '2030-04-10', -20.2, '2030-04-24', 20.2]);
  assert.deepEqual([t.open, t.from, t.close, t.ok], [400, '2030-01-01', 2900, true]);          // December's payment is before the start
  assert.deepEqual(t.gaps, [{ from: '2030-02-11', to: '2030-03-10', change: -180 }]);
  assert.deepEqual(t.months.map(m => (m.st ? 'y' : m.due ? 'missing' : '-')), ['y', 'y', 'missing', 'y', 'missing']);
  assert.equal(c.tx.filter(x => x.amount === -7.6).length, 2);                                  // the same fare, once on each statement
  assert.deepEqual([r.missing, r.by_hand.map(p => p.name)], [[], []]);
  const more = addStatement(r.data, 'b', st('bank', '2030-03-10', '2030-02-11', 2180, [['2030-03-05', -180, 'ROOF']]), '2030-05-20');   // the missing one turns up
  assert.deepEqual([trail(more.accounts[0], '2030-01-01', '2030-05-20').gaps, more.accounts[0].balance], [[], 2900]);
  const csv = readFile('06/04/2030,NEW GAS DD,-29\n12/04/2030,CAFE,-3', 'bank');                 // a download that overlaps a statement
  assert.deepEqual(mergeInto(more.accounts[0], csv).filter(x => x.date >= '2030-04-06').map(x => x.text), ['NEW GAS', 'CAFE']);
  assert.deepEqual(fromStatements(d, list.slice(0, 3), '2030-01-01', '2030-05-20').missing, ['Amex']);
});

test('regular payments are found in the statements: names kept, new wording followed, one-offs and stopped ones left out', () => {
  const pay = (text, amount, days, dd) => days.map(date => ({ date, posted: date, text, amount, dd }));
  const tx = [...pay('ACME PAY', 900, ['2030-01-31', '2030-03-01', '2030-03-31', '2030-05-01']), ...pay('GAS CO LTD', -40, ['2030-02-04', '2030-03-04'], true), ...pay('GAS HOLDINGS', -41, ['2030-04-04', '2030-05-04'], true),
    ...pay('WATER', -56, ['2030-03-08', '2030-04-08', '2030-05-08'], true), ...pay('WATER', -136, ['2030-03-08', '2030-04-08', '2030-05-08'], true), ...pay('OLD GYM', -30, ['2030-01-09', '2030-02-09', '2030-03-09'], true),
    ...pay('A FRIEND', -10, ['2030-03-02']), ...pay('A FRIEND', -300, ['2030-04-03', '2030-05-03'])].sort((a, b) => a.date < b.date ? -1 : 1);
  const d = book(); d.accounts = d.accounts.slice(0, 1); d.plans.push({ name: 'Allowance', group: 'Other', every: 'month', amount: -5, day: 1, match: 'ZZZ', fixed: true });
  const s = { issuer: 'bank', date: '2030-05-10', from: '2030-01-01', to: '2030-05-10', open: 0, close: tx.reduce((a, t) => a + t.amount, 0), tx }, r = fromStatements(d, [{ id: 'b', st: s }], '2030-01-01', '2030-05-12');
  assert.deepEqual(r.data.plans.map(p => [p.name, p.amount]).sort(), [['Gas', -41], ['Pay', 900], ['WATER', -136], ['WATER', -56]]);
  assert.equal(r.data.plans.find(p => p.name === 'Gas').match, 'GAS CO|GAS HOLDINGS');
  assert.deepEqual(r.by_hand.map(p => p.name), ['Allowance']);
});

test('a card known only from its CSV: the starting balance comes from the payments, when they agree', () => {
  const tx = [['2030-01-10', 'SHOP', -100], ['2030-01-23', 'SHOP', -20], ['2030-01-24', 'POSTED LATER', -7], ['2030-02-08', 'PAYMENT RECEIVED - THANK YOU', 170], ['2030-02-12', 'SHOP', -30], ['2030-03-08', 'PAYMENT RECEIVED - THANK YOU', 37],
    ['2030-03-15', 'SHOP', -60], ['2030-04-08', 'PAYMENT RECEIVED - THANK YOU', 60], ['2030-04-20', 'SHOP', -45], ['2030-04-26', 'SHOP', -5]].map(([date, text, amount]) => ({ date, text, amount }));
  const d = book(), card = d.accounts[1], file = { tx, from: tx[0].date, to: tx.at(-1).date };
  assert.deepEqual(openingOf(card, tx), { open: -50, agree: ['2030-01', '2030-02', '2030-03'] });    // January too: its cut-off was a day early
  assert.equal(openingOf(card, tx.slice(0, 4)), null);                                              // one payment alone isn't proof
  const bankSt = { issuer: 'bank', date: '2030-04-10', from: '2030-01-01', to: '2030-04-10', open: 0, close: 5, tx: [{ date: '2030-01-05', posted: '2030-01-05', text: 'X', amount: 5 }] };
  const r = fromStatements(d, [{ id: 'b', st: bankSt }], '2030-01-01', '2030-04-28', [{ id: 'c', file }]), c = r.data.accounts[1], t = trail(c, '2030-01-01', '2030-04-28');
  assert.deepEqual([r.missing, r.ask, wrong(r.data), c.balance, c.date, t.ok, t.months.every(m => m.csv)], [[], [], '', -50, '2030-04-26', true, true]);
  const short = { ...file, tx: tx.slice(0, 4), to: '2030-02-08' };
  assert.deepEqual(fromStatements(d, [{ id: 'b', st: bankSt }], '2030-01-01', '2030-04-28', [{ id: 'c', file: short }]).ask, ['c']);
  const typed = fromStatements(d, [{ id: 'b', st: bankSt }], '2030-01-01', '2030-04-28', [{ id: 'c', file: short }], { c: -12 });
  assert.deepEqual([typed.ask, typed.data.accounts[1].balance, typed.data.accounts[1].csv.open], [[], -12, -55]);
  const later = fromStatements(d, [{ id: 'b', st: bankSt }], '2030-01-01', '2030-04-28', [{ id: 'b', file: { tx: [{ date: '2030-01-05', text: 'X CR', amount: 5 }, { date: '2030-04-12', text: 'Y', amount: -2 }], from: '2030-01-05', to: '2030-04-12' } }, { id: 'c', file }]).data.accounts[0];
  assert.deepEqual([later.balance, later.date, later.tx.length], [3, '2030-04-12', 2]);              // a CSV carries on from the last statement
});

test('a card statement made since the bank was updated is billed at its own amount', () => {
  const c = { cutDay: 24, payDay: 8, date: '2030-02-27', balance: -100, statement: { amount: 80, date: '2030-02-24' }, tx: [{ date: '2030-02-10', text: 'SHOP', amount: -80 }, { date: '2030-02-26', text: 'SHOP', amount: -20 }] };
  assert.deepEqual(cardPlan(c, '2030-02-10', '2030-03-20').bills.map(b => [b.date, b.amount]), [['2030-03-08', -80]]);
});

test('a CSV loads by itself when no days are missing before it', () => {
  const file = rows => { const tx = rows.map(([date, text, amount]) => ({ date, text, amount })); return { tx, from: tx[0].date, to: tx.at(-1).date }; };
  const d = book(), n = addCsv(d, 'b', file([['2030-01-05', 'ACME PAY', 900], ['2030-01-12', 'CAFE', -3], ['2030-01-15', 'CAFE', -4]]));
  assert.deepEqual([n.accounts[0].balance, n.accounts[0].date], [993, '2030-01-15']);
  assert.deepEqual(addCsv(n, 'b', file([['2030-01-12', 'CAFE', -3], ['2030-01-15', 'CAFE', -4]])).accounts[0], n.accounts[0]);   // again: nothing changes
  assert.equal(addCsv(d, 'b', file([['2030-01-20', 'CAFE', -3]])), null);                           // 11 to 19 January are missing
  assert.equal(addCsv(d, 'b', file([['2030-01-02', 'CAFE', -3]])).accounts[0].balance, 1000);       // all before the balance
  const s = readStatement(bankPdf()), c = fromStatements(book(), [{ id: 'b', st: s }, { id: 'b', st: { ...s, date: '2030-01-30' } }], '2030-01-01', '2030-02-10', [{ id: 'c', file: file([['2030-01-03', 'SHOP', -5]]) }], { c: -5 }).data;
  const m = addCsv(c, 'b', file([['2030-01-05', 'ACME PAY CR', 900], ['2030-02-01', 'GAS CO', -41], ['2030-02-01', 'CAFE', -2]]));
  assert.deepEqual([m.accounts[0].balance, m.accounts[0].tx.length, m.accounts[0].csv.to], [1816, 5, '2030-02-01']);
  const late = addCsv(m, 'b', file([['2030-02-01', 'GAS CO', -41], ['2030-02-01', 'CAFE', -2], ['2030-02-01', 'LATE', -10]]));   // the same day, more payments
  assert.equal(late.accounts[0].balance, 1806);
  assert.equal(addCsv(setBalances(m, { b: 1500 }, '2030-02-03'), 'b', file([['2030-02-01', 'LATE', -10], ['2030-02-04', 'CAFE', -1]])).accounts[0].balance, 1499);   // a typed balance is kept, and carried on from
});

test('payments ahead: one can be changed, moved, removed and put back without touching the rest', () => {
  const d = book(); d.accounts[0].date = '2030-01-10'; d.plans[1].match = 'GAS CO';
  const gas = x => figures(x).forecast.filter(r => r.item === 'Gas').map(r => [r.date, r.amount]), all = gas(d), feb = figures(d).forecast.find(r => r.item === 'Gas');
  assert.deepEqual([all.length, feb.key, feb.kind, d.plans[feb.plan].name], [3, 'Gas|2030-02-01', 'month', 'Gas']);
  const moved = changeAhead(d, feb.key, { date: '2030-02-20', amount: -55 });
  assert.deepEqual(gas(moved).sort(), [['2030-02-20', -55], ...all.slice(1)].sort());
  assert.equal(figures(moved).forecast.find(r => r.date === '2030-02-20' && r.item === 'Gas').key, feb.key);      // so it can be changed again or undone
  moved.accounts[0].date = '2030-02-10';                                                                          // past its usual day, not yet its new one
  assert.ok(gas(moved).some(r => r[0] === '2030-02-20' && r[1] === -55));
  const gone = changeAhead(d, feb.key, { skip: true, was: { item: 'Gas', date: feb.date, amount: feb.amount } });
  assert.deepEqual([gas(gone), wrong(gone)], [all.slice(1), '']);
  assert.deepEqual(changeAhead(gone, feb.key, null), d);
  assert.ok(wrong(changeAhead(d, feb.key, { date: 'soon', amount: 1 })));
  const card = figures({ ...d, accounts: [d.accounts[0], { ...d.accounts[1], tx: [{ date: '2030-01-02', text: 'SHOP', amount: -200 }] }] }).forecast.find(r => r.kind === 'bill');
  assert.match(card.key, /^Card bill\|2030-0\d-\d\d$/);
  const spent = structuredClone(d); spent.accounts[0].tx.push({ date: '2030-01-08', text: 'CAFE', amount: -30 });
  assert.ok(figures(spent).forecast.some(r => r.kind === 'week'));
  assert.ok(!figures({ ...spent, noAllowance: true }).forecast.some(r => r.kind === 'week'));
});

test('each balance remembers when it was last updated', () => {
  const now = '2030-01-20T10:00:00.000Z', at = '2030-01-11T09:00:00.000Z', d = book(), t = n => n.accounts.map(a => a.updated);
  assert.deepEqual(t(stamp(d, setBalances(d, { b: 5 }, '2030-01-20'), now, at)), [now, at]);          // the other keeps the time it was saved before
  const one = stamp(null, d, at, undefined);
  assert.deepEqual(t(one), [at, at]);
  assert.deepEqual(t(stamp(one, changeAhead(one, 'Gas|2030-02-01', { skip: true }), now, now)), [at, at]);   // changing the forecast isn't a new balance
  assert.deepEqual(t(stamp(one, one, now, now, ['c'])), [at, now]);                                 // typed in again, the same
  assert.equal(wrong(one), '');
});

test('transactions: the last month first, then older ones by month', () => {
  const tx = [['2029-12-30', 5], ['2030-02-10', -1], ['2030-02-28', -2], ['2030-03-01', -4], ['2030-03-31', 3], ['2030-03-31', -7]].map(([date, amount]) => ({ date, text: 'X', amount })), g = byMonths(tx);
  assert.deepEqual([g.from, g.latest.tx.map(t => t.amount), g.latest.ins, g.latest.outs], ['2030-03-01', [-7, 3, -4], 3, -11]);   // 31 March back to 1 March
  assert.deepEqual(g.months.map(m => [m.month, m.to, m.tx.map(t => t.amount), m.ins, m.outs]), [['2030-02', undefined, [-2, -1], 0, -3], ['2029-12', undefined, [5], 5, 0]]);
  const part = byMonths(tx.map(t => t.date === '2030-03-31' ? { ...t, date: '2030-03-15' } : t));
  assert.deepEqual([part.from, part.months[0].to, part.months[0].tx.length], ['2030-02-16', '2030-02-15', 1]);      // February is shared
  assert.deepEqual(byMonths([]).months, []);
});

test('a person\'s tab: their payments from every account, the next one\'s plan, and months without any', () => {
  const d = book(); d.accounts[0].date = '2030-05-10'; d.people = [{ name: 'Sam', match: 'SAM J|S JONES' }];
  d.plans.push({ name: 'Sam repays', group: 'Other', every: 'month', amount: 50, day: 26, match: 'SAM J' });
  d.accounts[0].tx = [['2030-01-26', 'Sam J loan', 50], ['2030-03-02', 'SAM J', 50], ['2030-03-26', 'SAM J', 50], ['2030-04-02', 'SAM K', 9], ['2030-04-26', 'S JONES', 50], ['2030-04-27', 'SAM J', -20]].map(([date, text, amount]) => ({ date, text, amount }));
  d.accounts[1].tx = [{ date: '2030-02-01', text: 'SAMSUNG', amount: -5 }, { date: '2030-02-03', text: 'TO SAM J', amount: -7 }];
  const g = personOf(d, d.people[0]);
  assert.deepEqual(g.tx.map(t => [t.date, t.amount, t.account]), [['2030-04-27', -20, 'Bank'], ['2030-04-26', 50, 'Bank'], ['2030-03-26', 50, 'Bank'], ['2030-03-02', 50, 'Bank'], ['2030-02-03', -7, 'Card'], ['2030-01-26', 50, 'Bank']]);
  assert.deepEqual([g.ins, g.outs, g.missed], [200, -27, []]);                               // the last came worded so the list doesn't know it
  d.plans.at(-1).match = 'SAM J|S JONES';
  assert.deepEqual([personOf(d, d.people[0]).plan, personOf(d, d.people[0]).missed], [3, ['2030-02']]);
  assert.equal(wrong(d), ''); assert.ok(wrong({ ...d, people: [{ name: 'X', match: 'a' }] }));
  assert.deepEqual(fromStatements(d, [{ id: 'b', st: readStatement(bankPdf()) }], '2030-01-01', '2030-02-10').data.people, d.people);
});

test('a loan to a person carries on from its record: interest once a month, missed and late months, more borrowed', () => {
  const d = book(), rows = [['2030-01-05', 'borrowed', 1200], ['2030-02-26', 'interest', 10], ['2030-02-26', 'paid', 110]].map(([date, what, amount]) => ({ date, what, amount }));
  const p = { name: 'Sam', match: 'SAM J', loan: { rate: .1, rows } }; d.people = [p];
  const at = (date, tx) => { d.accounts[0].date = date; d.accounts[0].tx = tx.map(([date, amount]) => ({ date, text: 'SAM J', amount })); return loanOf(d, p); };
  const short = l => l.rows.slice(3).map(r => [r.date, r.what, Math.round(r.amount * 100) / 100, Math.round(r.left * 100) / 100]);
  assert.deepEqual([at('2030-03-20', [['2030-02-26', 110]]).left, short(at('2030-03-20', [['2030-02-26', 110]]))], [1100, []]);        // in the record already
  assert.deepEqual(short(at('2030-03-28', [['2030-03-26', 109.17], ['2030-03-27', 100]])), [['2030-03-26', 'interest', 9.17, 1109.17], ['2030-03-26', 'paid', 109.17, 1000], ['2030-03-27', 'paid', 100, 900]]);
  assert.deepEqual(short(at('2030-04-07', [])), []);                                                                                  // March could still come
  assert.deepEqual(short(at('2030-04-08', [])).map(r => r.slice(0, 2)), [['2030-03-31', 'interest'], ['2030-03-31', 'missed']]);
  assert.deepEqual(short(at('2030-04-27', [['2030-04-04', 100], ['2030-04-26', 100]])).map(r => r.slice(0, 2)), [['2030-04-04', 'interest'], ['2030-04-04', 'paid'], ['2030-04-26', 'interest'], ['2030-04-26', 'paid']]);
  assert.equal(at('2030-03-10', [['2030-03-09', -500]]).left, 1600);
  const done = at('2030-04-30', [['2030-03-26', 1109.17]]); assert.deepEqual([done.left, done.ends, done.paid], [0, null, 1219.17]);
  assert.equal(at('2030-03-01', []).ends, '2031-01');
  assert.equal(wrong(d), ''); assert.ok(wrong({ ...d, people: [{ ...p, loan: { rate: .1, rows: [{ date: '2030-01-05', what: 'odd', amount: 1 }] } }] }));
});

test('a let home: bills from the record or the bank, each tenant\'s share, and who has paid', () => {
  const d = book(), home = { name: 'Elm', energy: { name: 'Gas', match: 'GAS CO' }, water: { name: 'Water', match: 'WET CO' }, tenants: [{ name: 'Front', pct: 30, match: 'F TENANT' }, { name: 'Top', pct: 50, match: 'T TENANT' }, { name: 'Rear', pct: 20 }],
    months: [{ month: '2029-12', energy: 100, water: 50, parts: [{ name: 'Front', pct: 33 }, { name: 'Top', pct: 67 }] }, { month: '2030-01', energy: 300.11 }] };
  d.accounts[0].date = '2030-03-12';
  d.accounts[0].tx = [['2030-01-02', 'F TENANT', 49.5], ['2030-01-08', 'WET CO', -20], ['2030-01-08', 'WET CO', -55], ['2030-02-03', 'T TENANT', 177.56], ['2030-02-08', 'WET CO', -21], ['2030-02-08', 'WET CO', -60], ['2030-02-11', 'GAS CO', -300.11], ['2030-03-02', 'GAS CO', -100], ['2030-03-12', 'GAS CO', -40]].map(([date, text, amount]) => ({ date, text, amount }));
  const [dec, jan, feb, mar] = homeMonths(d, home);
  assert.deepEqual([dec.total, dec.parts.map(p => [p.name, p.amount, p.paid])], [150, [['Front', 49.5, '2030-01-02'], ['Top', 100.5, null]]]);
  assert.deepEqual([jan.water, jan.waterFrom, jan.total, jan.ready, jan.parts.map(p => p.amount)], [55, 'bank', 355.11, true, [106.53, 177.56, 71.02]]);
  assert.deepEqual(jan.parts.map(p => [p.tracked, p.paid]), [[true, null], [true, '2030-02-03'], [false, null]]);
  assert.deepEqual([feb.energy, feb.energyFrom, feb.water, feb.total], [140, 'bank', 60, 200]);                                   // taken in two goes
  assert.deepEqual([mar.energy, mar.water, mar.waterFrom, mar.ready], [null, 60, 'expected', false]);
  const n = setMonth(setMonth(home, '2030-03', { energy: 10.5, water: null }), '2030-01', { energy: null });
  assert.deepEqual(n.months.slice(1), [{ month: '2030-01' }, { month: '2030-03', energy: 10.5 }]);
  assert.equal(homeMonths(d, n)[1].energy, 300.11);                                                                             // back to the bank's
  assert.equal(billMessage(home, jan, jan.parts[0]), 'Elm bills for January 2030\nGas: £300.11\nWater: £55.00\nTotal: £355.11\n\nYour share (30%): £106.53');
  assert.equal(homesWrong([home]), ''); assert.equal(homesWrong(undefined), '');
  assert.ok(homesWrong([{ ...home, tenants: [{ name: 'Front', pct: 90 }] }])); assert.ok(homesWrong([{ ...home, months: [{ month: '2030-13' }] }]));
  assert.deepEqual(fromStatements({ ...d, homes: [home] }, [{ id: 'b', st: readStatement(bankPdf()) }], '2030-01-01', '2030-02-10').data.homes, [home]);
});

test('tenants\' bills ahead: each month\'s share of that home\'s bills, last year\'s energy until the bill comes', () => {
  const d = book(), home = { name: 'Elm', energy: { name: 'Gas', match: 'GAS CO' }, water: { name: 'Water', match: 'WET CO' }, tenants: [{ name: 'Front', pct: 30, match: 'F TENANT|FRONTFLAT' }, { name: 'Top', pct: 50, match: 'T TENANT BILLS' }, { name: 'Rear', pct: 20 }],
    months: [{ month: '2029-04', energy: 200, water: 50 }, { month: '2030-02', energy: 100, water: 60 }, { month: '2030-03', energy: 300, water: 60 }] };
  Object.assign(d, { homes: [home], changes: undefined, plans: [['Front bills', 'TENANT|F TENANT', 5, 1], ['Top bills', 'T TENANT', 25, 1], ['Gas', 'GAS CO', 10, -9], ['Water', 'WET CO', 8, -7], ['Rent', 'RENT', 3, 11]].map(([name, match, day, amount]) => ({ name, match, day, amount, every: 'month', group: 'Rent' })) });
  d.plans[0].match = 'F TENANT';
  Object.assign(d.accounts[0], { date: '2030-03-31', tx: [] });
  const f = figures(d).forecast, of = n => f.filter(x => x.item === n).map(x => [x.date.slice(0, 7), x.amount]);
  assert.deepEqual(of('Front bills'), [['2030-04', 108], ['2030-05', 78], ['2030-06', 78]]);            // March is billed; April as last April; May has no last year: as the latest
  assert.deepEqual(of('Top bills'), [['2030-04', 130], ['2030-05', 130], ['2030-06', 130]]);            // paid late in its own month
  assert.deepEqual(of('Gas'), [['2030-04', -300], ['2030-05', -200], ['2030-06', -200]]);
  assert.deepEqual([of('Water')[0][1], of('Rent')[0][1]], [-7, 11]);                                    // not decided by the home
  assert.deepEqual(f.filter(x => x.item === 'Front bills').map(x => x.basis), ["30% of Elm's bills for March 2030", "30% of Elm's bills for April 2030, expected as April 2029", "30% of Elm's bills for May 2030, expected as the latest bill"]);
  assert.deepEqual([homeOf(d, d.plans[0]).tenant.name, homeOf(d, d.plans[2]).tenant, homeOf(d, d.plans[4]), homeOf({ ...d, homes: undefined }, d.plans[0])], ['Front', undefined, null, null]);
  assert.deepEqual(homeAhead(d, home, '2030-05').slice(-2).map(r => [r.month, r.energyFrom, r.total]), [['2030-04', 'last year', 260], ['2030-05', 'latest', 260]]);
  const one = changeAhead(d, 'Front bills|2030-05-06', { date: '2030-05-06', amount: 1 });
  assert.equal(figures(one).forecast.filter(x => x.item === 'Front bills')[1].amount, 1);               // a change to only one still wins
});

test('new shares for a home\'s tenants start from a month; the ones before keep theirs', () => {
  const d = book(), T = (...p) => ['Front', 'Top'].map((name, i) => ({ name, pct: p[i], match: `${name} TENANT` })), P = l => l.map(p => p.pct);
  const home = { name: 'Elm', energy: { name: 'Gas', match: 'GAS CO' }, water: { name: 'Water', match: 'WET CO' }, tenants: T(40, 60), months: [{ month: '2030-01', energy: 100, water: 50, parts: [{ name: 'Front', pct: 100 }] }, { month: '2030-03', energy: 100, water: 50 }] };
  Object.assign(d.accounts[0], { date: '2030-03-31', tx: [] }); d.homes = [home];
  d.plans = [{ name: 'Front bills', match: 'FRONT TENANT', day: 5, amount: 1, every: 'month', group: 'Rent' }];
  const n = setSplit(d, home, [0, 100], '2030-04');
  assert.deepEqual(homeMonths(d, n).map(r => P(r.parts)), [[100], [40, 60], [40, 60]]); assert.equal(homesWrong([n]), '');
  assert.deepEqual(P(homeAhead(d, n, '2030-04').at(-1).parts), [0, 100]); assert.equal(home.tenants[0].pct, 40);
  assert.deepEqual(figures({ ...d, homes: [n] }).forecast.filter(x => x.item === 'Front bills').map(x => [x.date.slice(0, 7), x.amount]), [['2030-04', 60]]);   // no share, no payment
  assert.deepEqual(homeMonths(d, setSplit(d, home, [50, 50], '2030-03')).map(r => P(r.parts)), [[100], [40, 60], [50, 50]]);
  assert.deepEqual([splitWrong([40, 60]), splitWrong([33.3, 66.7])], ['', '']); assert.match(splitWrong([40, 50]), /90%/); assert.match(splitWrong([NaN, 100]), /number/);
});

test('a planned payment put on a card goes once the card has it', () => {
  const d = book(), card = d.accounts.find(a => a.kind === 'card'), p = { name: 'Cover', every: 'once', date: '2030-03-04', group: 'Tax', match: 'COVER CO', amount: -500, card: card.id, bought: '2030-01-28' };
  Object.assign(d, { plans: [p], homes: undefined }); d.accounts[0].date = '2030-02-01';
  const has = () => figures(d).forecast.some(x => x.item === 'Cover');
  assert.equal(has(), true);
  card.tx.push({ date: '2030-01-29', text: 'COVER CO TOWN', amount: -500 }); assert.equal(has(), false);
});

test('where the money went: each figure comes with the transactions that make it up', () => {
  const d = book(); Object.assign(d, { plans: [{ name: 'Gas', match: 'GAS CO', day: 3, amount: -40, every: 'month', group: 'Bills' }], homes: undefined, changes: undefined });
  Object.assign(d.accounts[0], { date: '2030-03-31', tx: [['2030-02-20', 'GAS CO', -99], ['2030-03-04', 'GAS CO', -40], ['2030-03-20', 'GAS CO', -10], ['2030-03-22', 'SHOP', -30], ['2030-03-25', 'A FRIEND', 5]].map(([date, text, amount]) => ({ date, text, amount })) });
  const all = cashflow(figures(d)).spending, s = all.find(x => x.group === 'Bills'), other = all.find(x => x.group === 'One-off transfers');
  assert.deepEqual([other.spent, other.rows.map(r => r.amount)], [25, [5, -30]]);                      // less what came in
  assert.deepEqual([s.spent, s.rows.map(r => r.amount)], [50, [-10, -40]]);                          // newest first; February's isn't in the past month
  for (const x of all) assert.equal(Math.round(x.rows.reduce((a, r) => a + r.amount, 0) * -100), Math.round(x.spent * 100));
});

test('an amount set by hand stays when any file is loaded, until that payment is made again', () => {
  const d = book(), read = (s, k) => readFile(s, k), gas = x => x.plans.find(p => p.name === 'Gas').amount;
  d.accounts[0].tx.push({ date: '2030-01-10', text: 'GAS CO', amount: -40 }); d.plans[1].amount = -45; d.accounts[1].date = '2030-01-05';
  assert.equal(gas(addFiles(d, 'c', [read('12/01/2030,SHOP,-5', 'bank')], -205, '2030-01-12')), -45);          // a card's file, whose last day was before the gas
  assert.equal(gas(addFiles(d, 'b', [read('10/01/2030,GAS CO,-40\n11/01/2030,SHOP,-5', 'bank')], 955, '2030-01-12')), -45);   // the same payment again
  assert.equal(gas(addFiles(d, 'b', [read('10/02/2030,GAS CO,-46', 'bank')], 954, '2030-02-11')), -46);        // the next one
});

test('a card\'s email gives its own date and amount: what was paid early comes off that bill, not the next', () => {
  const c = { name: 'Card', kind: 'card', balance: -160, date: '2030-01-30', cutDay: 24, payDay: 8, statement: { amount: 200, date: '2030-01-24' }, tx: [{ date: '2030-01-28', text: 'PAYMENT RECEIVED', amount: 50 }, { date: '2030-01-29', text: 'SHOP', amount: -10 }] };
  const bills = (x, asOf = '2030-01-30') => cardPlan(x, asOf, '2030-04-10').bills.map(b => [b.date, b.amount]);
  assert.deepEqual(bills(c), [['2030-02-08', -200], ['2030-03-08', -150], ['2030-04-08', -200]]);
  const e = { ...c, statement: { ...c.statement, debit: { date: '2030-02-05', amount: 150 } } };
  assert.deepEqual(bills(e), [['2030-02-05', -150], ['2030-03-08', -200], ['2030-04-08', -200]]);
  assert.equal(cardPlan(e, '2030-01-30', '2030-02-28').bills[0].basis, "From the card's email");
  const after = { ...e, balance: -10, date: '2030-02-06', tx: [...e.tx, { date: '2030-02-05', text: 'DIRECT DEBIT PAYMENT RECEIVED', amount: 150 }] };
  assert.deepEqual(bills(after, '2030-02-06'), [['2030-03-08', -200], ['2030-04-08', -200]]);                 // taken: the next ones stay whole
  const more = { ...after, balance: 20, tx: [...after.tx, { date: '2030-02-06', text: 'PAYMENT RECEIVED', amount: 30 }] };
  assert.deepEqual(bills(more, '2030-02-06')[0], ['2030-03-08', -170]);                                      // paid early after it: off the next one
  assert.deepEqual(bills({ ...e, statement: { amount: 90, date: '2030-02-24' }, balance: -90, date: '2030-02-25' }, '2030-02-25')[0], ['2030-03-08', -90]);   // a newer statement has none
});

test('month ends: worked back from today\'s balances, only whole months the transactions cover', () => {
  const d = book(); d.start = '2030-01-01';
  Object.assign(d.accounts[0], { date: '2030-04-10', balance: 500, tx: [['2030-01-20', 100], ['2030-02-28', 40], ['2030-03-31', -30], ['2030-04-01', 10]].map(([date, amount]) => ({ date, text: 'X', amount })) });
  Object.assign(d.accounts[1], { date: '2030-04-05', balance: -70, tx: [['2030-02-10', -20], ['2030-04-02', -50]].map(([date, amount]) => ({ date, text: 'Y', amount })) });
  assert.deepEqual(monthEnds(d), [{ month: '2030-01', bank: 480, net: 480 }, { month: '2030-02', bank: 520, net: 500 }, { month: '2030-03', bank: 490, net: 470 }]);
  d.accounts[0].date = '2030-04-30';
  assert.deepEqual(monthEnds(d, 9).map(m => m.month), ['2030-01', '2030-02', '2030-03', '2030-04']);                 // the last day counts
});
