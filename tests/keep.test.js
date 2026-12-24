import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeKeeper } from '../shared/keep.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };

test('a refresh puts back the sub-tab and the dates', () => {
  const s = mem(), day = () => '2026-12-24';
  let tab = 'children', range = null;
  const a = makeKeeper(s, day);
  a.remember('tab', () => tab, v => { tab = v; }); a.remember('range', () => range || undefined, v => { range = v; }, { daily: true });
  assert.equal(tab, 'children');
  tab = 'send'; range = ['2026-11-01', '2026-11-30']; a.save();
  tab = 'children'; range = null;   // the page loads again
  const b = makeKeeper(s, day);
  b.remember('tab', () => tab, v => { tab = v; }); b.remember('range', () => range, v => { range = v; }, { daily: true });
  assert.equal(tab, 'send'); assert.deepEqual(range, ['2026-11-01', '2026-11-30']);
});

test('dates left open overnight are not put back, the sub-tab is', () => {
  const s = mem(); let now = '2026-12-23', tab = 'children', d = '2026-12-23';
  const reg = k => { k.remember('tab', () => tab, v => { tab = v; }); k.remember('day', () => d, v => { d = v; }, { daily: true }); };
  const a = makeKeeper(s, () => now); reg(a); a.save();
  now = '2026-12-24'; tab = 'x'; d = now;
  reg(makeKeeper(s, () => now)); assert.equal(d, '2026-12-24'); assert.equal(tab, 'children');
  // the page itself was open overnight and is refreshed in the morning
  now = '2026-12-23'; d = '2026-12-23'; const c = makeKeeper(s, () => now); reg(c);
  now = '2026-12-24'; c.save(); d = now;
  reg(makeKeeper(s, () => now)); assert.equal(d, '2026-12-24');
});

test('signing out forgets, and leaving the page afterwards does not save again', () => {
  const s = mem(); let tab = 'send';
  const a = makeKeeper(s, () => 'd'); a.remember('tab', () => tab, v => { tab = v; }); a.save(); a.forget(); a.save();
  tab = 'children'; makeKeeper(s, () => 'd').remember('tab', () => tab, v => { tab = v; });
  assert.equal(tab, 'children');
});

test('every page in the admin menu can be refreshed', () => {
  const pages = readFileSync(new URL('../admin/admin.js', import.meta.url), 'utf8').match(/const PAGES = \[(.*?)\]/)[1];
  const html = readFileSync(new URL('../admin/index.html', import.meta.url), 'utf8');
  for (const [, t] of html.matchAll(/data-tab="(\w+)"/g)) assert.ok(pages.includes(`'${t}'`), t);
});
