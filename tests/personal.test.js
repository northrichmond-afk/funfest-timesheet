import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cashflow, problem } from '../Personal/cashflow.js';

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
  assert.deepEqual(readdirSync(dir).sort(), ['cashflow.js', 'config.js', 'db.js', 'index.html', 'personal.css', 'personal.js']);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8').replace(/supabase-js@[\d.]+/, ''), /[\w.]+@[\w]+\.\w/, f);
  assert.doesNotMatch(readFileSync(new URL('../supabase-personal/setup.sql', import.meta.url), 'utf8').replaceAll('someone@example.com', ''), /[\w.]+@[\w]+\.\w/);
});

test('private page: never uses the Fun Fest Hub database', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const hub = read('shared/config.js').match(/https:\/\/(\w+)\.supabase\.co/)[1];
  for (const f of ['config.js', 'db.js', 'personal.js', 'cashflow.js', 'index.html']) {
    assert.ok(!read(`Personal/${f}`).includes(hub), f);
    assert.doesNotMatch(read(`Personal/${f}`), /from '\.\.\/shared\/(supabase|config)\.js'/, f);
  }
  assert.doesNotMatch(read('Personal/config.js'), /'sb_secret_/);
});
