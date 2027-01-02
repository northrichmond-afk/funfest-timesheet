import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoMain, woosched, extensionZip, syncext } from '../scripts/build-extension.mjs';
import { lastDue, nextDue, AFTER } from '../extension/schedule.js';
import { autoDays } from '../shared/childcontacts.js';
import { helpHtml } from '../admin/connhelp.js';
import { autoStatusHtml, bindAuto, syncRow } from '../admin/registerauto.js';

const file = n => readFileSync(new URL(`../extension/${n}`, import.meta.url), 'utf8');
const iso = t => new Date(t).toISOString();

test('extension: the made files are up to date (npm run build:extension) and read what the bookmark reads, never addresses', () => {
  assert.equal(file('ho-main.js'), hoMain()); assert.equal(file('woosched.js'), woosched());
  assert.doesNotThrow(() => new Function(hoMain()));
  assert.match(hoMain(), /Security Word/); assert.doesNotMatch(hoMain(), /Address|School|Postcode/i);
  const m = JSON.parse(file('manifest.json'));
  assert.deepEqual(m.permissions, ['alarms', 'storage', 'notifications']);
  assert.ok(m.host_permissions.every(h => /^https:\/\/(manage\.fun-fest\.co\.uk|pay\.ponchopay\.com|(\*\.)?funfesthub\.co\.uk)\/\*$/.test(h)), 'only head office, PonchoPay and the Hub');
});

test('extension: the zip to download on Setup › Connections is the folder as it is now (npm run build:extension)', () => {
  const zip = extensionZip(), at = n => new URL(`../shared/${n}`, import.meta.url);
  assert.ok(zip.equals(readFileSync(at('downloads/fun-fest-hub-sync.zip')))); assert.equal(readFileSync(at('syncext.js'), 'utf8'), syncext());
  for (const n of ['manifest.json', 'background.js', 'icons/128.png']) { const i = zip.indexOf(`Fun Fest Hub Sync/${n}`), f = readFileSync(new URL(`../extension/${n}`, import.meta.url)); assert.ok(i > 0 && zip.subarray(i + `Fun Fest Hub Sync/${n}`.length).subarray(0, f.length).equals(f), n); }
  assert.ok(syncRow().includes(`Version ${JSON.parse(file('manifest.json')).version}`)); assert.match(syncRow(), /downloads\/fun-fest-hub-sync\.zip\?v=/);
});

test('connections help: the club’s own WordPress page, and the download', () => {
  const h = helpHtml('https://example.com/oak'); assert.match(h, /href="https:\/\/example\.com\/oak\/wp-admin\/profile\.php"/); assert.match(h, /Add Application Password/); assert.match(h, /fun-fest-hub-sync\.zip/);
  assert.doesNotMatch(helpHtml(''), /profile\.php/);
});

test('extension: due half an hour after each order load, UK time, summer and winter', () => {
  const now = Date.parse('2026-12-28T09:00:00Z');
  assert.equal(iso(lastDue(12, 5, now)), '2026-12-28T05:30:00.000Z'); assert.equal(iso(nextDue(12, 5, now)), '2026-12-28T17:30:00.000Z');
  assert.equal(iso(lastDue(12, 5, Date.parse('2026-12-28T05:29:00Z'))), '2026-12-27T17:30:00.000Z');
  assert.equal(iso(nextDue(24, 5, now)), '2026-12-29T05:30:00.000Z');
  assert.equal(iso(nextDue(24, 5, Date.parse('2026-07-01T00:00:00Z'))), '2026-07-01T04:30:00.000Z');
  assert.equal(iso(nextDue(24, 5, Date.parse('2027-03-27T12:00:00Z'))), '2027-03-28T04:30:00.000Z', 'the day the clocks change');
});

test('extension: PonchoPay loads 5 minutes after the registers, and is only ever read', () => {
  const now = Date.parse('2026-12-28T10:40:00Z');
  assert.equal(nextDue(2, 5, now, AFTER.pp) - nextDue(2, 5, now, AFTER.ho), 5 * 60000);
  assert.equal(iso(nextDue(2, 5, now, AFTER.pp)), '2026-12-28T11:35:00.000Z');
  assert.doesNotMatch(file('pp-main.js'), /method|POST|PUT|DELETE|PATCH/);
});

test('automatic load: the next club day every time, then days with new children', () => {
  const l = (day, k) => ({ day, child: k, child_id: k, email: `${k}@example.com` });
  const lines = [l('2026-12-22', 'a'), l('2026-12-29', 'a'), l('2026-12-29', 'b'), l('2026-12-30', 'a'), l('2027-02-15', 'c')], all = ['a', 'b', 'c'].map(child_key => ({ child_key, read_at: '2026-12-20T09:00:00Z' }));
  assert.deepEqual(autoDays(lines, all, '2026-12-28'), ['2026-12-29']);
  assert.deepEqual(autoDays(lines, all.slice(0, 2), '2026-12-28'), ['2026-12-29', '2027-02-15']);
  assert.deepEqual(autoDays(lines, all, '2027-01-05'), [], 'no club day within a week');
  assert.deepEqual(autoDays(lines, all, '2027-01-05', true), ['2026-12-30'], 'Load now: the last club day again');
  assert.deepEqual(autoDays(lines, all.map(r => ({ ...r, read_at: '2027-01-05T09:54:00Z' })), '2027-01-05', true), [], 'already read today: not again');
  assert.deepEqual(autoDays(lines.filter(l => l.day < '2027-01-01'), all, '2027-01-31', true), [], 'too long ago to read again');
  assert.deepEqual(autoDays(lines, all, '2026-12-28', true), ['2026-12-29']);
});

test('Setup shows how the last automatic load went', () => {
  const h = autoStatusHtml({ next: Date.parse('2026-12-28T17:30:00Z'), last: { at: Date.parse('2026-12-28T05:32:00Z'), ok: false, text: '<Sign in>' } });
  assert.match(h, /17:30/); assert.match(h, /⚠️/); assert.match(h, /&lt;Sign in/);
});

test('Setup stops saying Loading now… by itself when the load finishes', async () => {
  const was = { window: globalThis.window, location: globalThis.location }, w = new EventTarget();
  const next = Date.parse('2026-12-28T11:30:00Z'); let status = { running: true, next };
  w.postMessage = d => setTimeout(() => {   // stands in for the page and the extension's script on it
    const e = new Event('message'); e.source = w; e.data = d.ffx === 'ask' ? { ffx: 'answer', id: d.id, m: status } : d; w.dispatchEvent(e);
  }, 1);
  Object.defineProperty(globalThis, 'window', { value: w, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'location', { value: { origin: 'x' }, configurable: true, writable: true });
  const box = { isConnected: true, innerHTML: '', querySelector: () => null }, btn = { hidden: true }, at = { dataset: { at: '2026-12-28T10:20:00Z' }, textContent: 'old', classList: { remove() {} } }, pause = ms => new Promise(r => setTimeout(r, ms));
  try {
    await bindAuto(box, btn, { at, busy: 20, idle: 20 });
    assert.match(box.innerHTML, /Loading now/); assert.equal(btn.hidden, false); assert.equal(btn.disabled, true);
    status = { running: false, next, last: { at: next, ok: true, text: 'Club: nothing new' } }; await pause(500);
    assert.doesNotMatch(box.innerHTML, /Loading now/); assert.match(box.innerHTML, /Club: nothing new/); assert.equal(btn.disabled, false);
    assert.equal(at.dataset.at, '2026-12-28T11:30:00.000Z', 'Last updated follows a load that found nothing new'); assert.doesNotMatch(box.innerHTML, /✅ Mon/, 'the time is in one place');
    status = { running: true, next }; await pause(500);
    assert.match(box.innerHTML, /Loading now/, 'a load that starts by itself shows too');
  } finally {
    box.isConnected = false; await pause(500);
    for (const k of ['window', 'location']) Object.defineProperty(globalThis, k, { value: was[k], configurable: true, writable: true });
  }
});
