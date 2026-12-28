// Fun Fest Hub Register Sync. Half an hour after each order load it opens a small window with Fun Fest Hub
// (#register-auto) and head office's Registers page, both with the person's own sign-in, passes what the reader reads to
// the Hub, which saves it, and closes the window. No passwords and no children's details are kept in the extension: only the
// schedule and how the last load went. Missed while the computer was off or Chrome closed: it runs once Chrome is open.
import { lastDue, nextDue } from './schedule.js';

const HO = 'https://manage.fun-fest.co.uk';
const HO_URL = `${HO}/view/viewrouter/(view:today)?ionic:animated=false&ffsync=1`;
const QUIET = 4 * 60000, LONGEST = 3 * 3600000, RETRY = 15 * 60000;
const DEFAULTS = { hub: 'https://funfesthub.co.uk', every: 12, start: 5, done: 0, last: null, need: null, retryAt: 0, tries: 0, manual: false };
const store = () => chrome.storage.local.get(DEFAULTS);
const save = p => chrome.storage.local.set(p);
let run = null;   // { win, hub, ho, started, beat }, also in session storage in case Chrome restarts this worker
const getRun = async () => run || (run = (await chrome.storage.session.get('run')).run || null);
const setRun = async r => { run = r; await chrome.storage.session.set({ run: r }); };

async function status() {
  const s = await store();
  return { hub: s.hub, need: s.need, last: s.last, running: !!await getRun(), next: nextDue(s.every, s.start) };
}

let starting = false;
async function startRun() {
  if (starting || await getRun()) return;
  starting = true;
  try {
    const s = await store();
    await save({ done: lastDue(s.every, s.start), retryAt: 0 });
    const win = await chrome.windows.create({ url: `${s.hub}/admin/#${s.manual ? 'register-now' : 'register-auto'}`, focused: false, width: 760, height: 720 });
    await setRun({ win: win.id, hub: win.tabs[0].id, ho: null, started: Date.now(), beat: Date.now() });
  } catch (e) { await save({ last: { at: Date.now(), ok: false, text: `Couldn’t open a window: ${e.message}` }, retryAt: Date.now() + RETRY }); } finally { starting = false; }
}
/** need: 'ho' / 'hub' = the person has to sign in there; the load carries on by itself once they have. */
async function endRun(ok, text, need = null) {
  const r = await getRun(); if (!r) return;
  await setRun(null);
  const s = await store(), again = !ok && !need && s.tries < 1;
  await save({ last: { at: Date.now(), ok, text }, need, manual: ok || (!need && !again) ? false : s.manual, tries: again ? s.tries + 1 : 0, retryAt: again ? Date.now() + RETRY : 0 });
  await chrome.action.setBadgeText({ text: ok ? '' : '!' }); await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' });
  await chrome.windows.remove(r.win).catch(() => {});
  if (!ok && !again) chrome.notifications.create('ffsync', { type: 'basic', iconUrl: 'icons/128.png', title: need ? 'Please sign in' : 'Registers not loaded', message: text });
  if (ok) chrome.notifications.clear('ffsync');
}
const SIGN_IN = { ho: 'Sign in to head office’s Registers page, and the registers will load by themselves.', hub: 'Sign in to Fun Fest Hub as an admin, and the registers will load by themselves.' };

async function tick() {
  const r = await getRun();
  if (r) {
    if (Date.now() - r.beat > QUIET || Date.now() - r.started > LONGEST) await endRun(false, 'The page stopped answering. What was read is saved.');
    return;
  }
  const s = await store();
  if (s.done !== lastDue(s.every, s.start)) return void await save({ tries: 0, manual: false }).then(startRun);
  if (s.retryAt && Date.now() >= s.retryAt) await startRun();
}

const beat = async () => { const r = await getRun(); if (r) { r.beat = Date.now(); if (r.beat - (r.kept || 0) > 20000) { r.kept = r.beat; await setRun(r); } } };
async function onHub(m, tab, origin) {
  const r = await getRun();
  if (m.type === 'status') return status();
  if (m.type === 'run') { if (!r) await save({ tries: 0, manual: true });   // asked for by hand: reads the last club day again when there's nothing new
    startRun(); return status(); }
  if (m.type === 'config') {
    const s = await store();
    if (s.every !== +m.every || s.start !== +m.start) await save({ every: +m.every, start: +m.start, done: lastDue(+m.every, +m.start) });
    await save({ hub: origin });
    if (s.need === 'hub' && !r) { await save({ need: null }); startRun(); }
    return status();
  }
  if (!r || tab !== r.hub) return {};
  await beat();
  if (m.type === 'ff-ready' && !r.ho) { r.ho = -1; const t = await chrome.tabs.create({ windowId: r.win, url: HO_URL, active: true }); r.ho = t.id; await setRun(r); }
  else if (m.type === 'ff-days') chrome.tabs.sendMessage(r.ho, m).catch(() => {});
  else if (m.type === 'ff-saved') await endRun(m.ok, m.text);
  else if (m.type === 'ff-error') await endRun(false, m.message);
  else if (m.type === 'ff-noadmin') await endRun(false, SIGN_IN.hub, 'hub');
  return {};
}
async function onHo(m, tab, win) {
  const r = await getRun();
  if (m.type === 'signed-in') { const s = await store(); if (s.need === 'ho' && !r) { await save({ need: null }); startRun(); } return {}; }
  if (!r || (tab !== r.ho && !(r.ho === -1 && win === r.win && tab !== r.hub))) return {};
  await beat();
  if (m.type === 'sleep') return new Promise(done => setTimeout(() => done({}), Math.min(m.ms, 20000)));
  if (['ff-start', 'ff-day', 'ff-end', 'ff-finished'].includes(m.type)) chrome.tabs.sendMessage(r.hub, m).catch(() => {});
  if (m.type === 'ff-failed') await endRun(false, m.message);
  return {};
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tab = sender.tab?.id, m = msg?.m || {};
  const go = msg?.from === 'hub' && tab ? onHub(m, tab, msg.origin) : msg?.from === 'ho' && tab ? onHo(m, tab, sender.tab.windowId) : msg?.from === 'popup' ? onHub(m, null, null) : null;
  if (!go) return false;
  go.then(reply, () => reply({})); return true;
});

// Sent to a sign-in page instead: give it a moment (it may sign in by itself), then ask the person
const where = async (id, ok) => { const t = await chrome.tabs.get(id).catch(() => null); return !t || ok(t.url || ''); };
chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (change.status !== 'complete') return;
  const r = await getRun(); if (!r || (id !== r.hub && id !== r.ho)) return;
  const hub = id === r.hub, ok = u => (hub ? /\/admin\//.test(u) : u.startsWith(HO));
  if (await where(id, ok)) return;
  setTimeout(async () => { if (!await where(id, ok) && (await getRun())?.started === r.started) await endRun(false, SIGN_IN[hub ? 'hub' : 'ho'], hub ? 'hub' : 'ho'); }, 12000);
});
chrome.tabs.onRemoved.addListener(async id => { const r = await getRun(); if (r && (id === r.hub || id === r.ho)) { await save({ tries: 1 }); await endRun(false, 'The window was closed before it finished. What was read is saved.'); } });
chrome.notifications.onClicked.addListener(async () => { const s = await store(); chrome.tabs.create({ url: s.need === 'ho' ? `${HO}/view/viewrouter/(view:today)` : `${s.hub}/admin/` }); });
const clock = () => chrome.alarms.create('tick', { periodInMinutes: 1 });
chrome.runtime.onInstalled.addListener(clock);
chrome.runtime.onStartup.addListener(clock);
chrome.alarms.onAlarm.addListener(tick);
