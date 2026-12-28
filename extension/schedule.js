// When each load runs: the registers half an hour after each order load (Setup › Connections › WordPress), PonchoPay
// 5 minutes after them. UK time.
import { fetchTimes } from './woosched.js';
export const AFTER = { ho: 30, pp: 35 };   // minutes after the order load
const TZ = 'Europe/London';
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
/** The moment it is `mins` past midnight in London on that day ('2026-12-28'), summer time included. */
function at(d, mins) {
  const guess = Date.parse(`${d}T00:00:00Z`) + mins * 60000;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  return guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess);
}
function around(every, start, now, after) {
  const out = [];
  for (const n of [-1, 0, 1]) { const d = day(new Date(now + n * 864e5)); for (const t of fetchTimes(every, start)) out.push(at(d, +t.slice(0, 2) * 60 + after)); }
  return out.sort((a, b) => a - b);
}
/** The last time a load was due, and the next one (ms). */
export const lastDue = (every, start, now = Date.now(), after = AFTER.ho) => around(every, start, now, after).filter(t => t <= now).at(-1);
export const nextDue = (every, start, now = Date.now(), after = AFTER.ho) => around(every, start, now, after).find(t => t > now);
