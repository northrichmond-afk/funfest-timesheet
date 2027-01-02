// Fun Fest Hub Sync. After each order load it opens a small window with Fun Fest Hub and, next to it, head office's
// Registers page (job 'ho', half an hour after) or PonchoPay (job 'pp', 5 minutes later), both with the person's own
// sign-in, passes what is read there to the Hub, which saves it, and closes the window. One load at a time. No passwords,
// children's details or payments are kept in the extension: only the schedule and how the last loads went. Missed while
// the computer was off or Chrome closed: it runs once Chrome is open.
import { lastDue, nextDue, AFTER } from './schedule.js';

const JOBS = {
  ho: { origin: 'https://manage.fun-fest.co.uk', url: 'https://manage.fun-fest.co.uk/view/viewrouter/(view:today)?ionic:animated=false&ffsync=1', open: 'https://manage.fun-fest.co.uk/view/viewrouter/(view:today)',
    hash: 'register', failed: 'Registers not loaded', signIn: 'Sign in to head office’s Registers page, and the registers will load by themselves.' },
  pp: { origin: 'https://pay.ponchopay.com', url: 'https://pay.ponchopay.com/provider/admin/payments', open: 'https://pay.ponchopay.com/provider/admin/payments',
    hash: 'payments', failed: 'PonchoPay not loaded', signIn: 'Sign in to PonchoPay, and the payments will load by themselves.' },
};
const HUB_SIGN_IN = 'Sign in to Fun Fest Hub as an admin, and it will load by itself.';
const QUIET = 4 * 60000, LONGEST = 3 * 3600000, RETRY = 15 * 60000;
// job state: done = the scheduled load last started, need = where the person has to sign in ('page' / 'hub'), manual = Load now was pressed
const JOB = { done: 0, last: null, need: null, retryAt: 0, tries: 0, manual: false };
const DEFAULTS = { hub: 'https://funfesthub.co.uk', every: 12, start: 5, ppOn: false, ho: JOB, pp: JOB };   // ppOn: the business uses Payments (the Hub says so)
const store = () => chrome.storage.local.get(DEFAULTS);
const save = p => chrome.storage.local.set(p);
const saveJob = async (job, p) => { const s = await store(); await save({ [job]: { ...JOB, ...s[job], ...p } }); };
const due = (s, job) => lastDue(s.every, s.start, Date.now(), AFTER[job]);
let run = null;   // { job, win, hub, page, since, started, beat }, also in session storage in case Chrome restarts this worker
const getRun = async () => run || (run = (await chrome.storage.session.get('run')).run || null);
const setRun = async r => { run = r; await chrome.storage.session.set({ run: r }); };

async function status() {
  const s = await store(), r = await getRun();
  const of = job => ({ need: s[job].need, last: s[job].last, running: r?.job === job, waiting: r?.job !== job && s[job].manual && !!s[job].retryAt && !!r, next: nextDue(s.every, s.start, Date.now(), AFTER[job]) });
  return { version: chrome.runtime.getManifest().version, hub: s.hub, ...of('ho'), pp: { on: s.ppOn, ...of('pp') } };
}

let starting = false;
async function startRun(job) {
  if (starting || await getRun()) return;
  starting = true;
  try {
    const s = await store();
    await saveJob(job, { done: due(s, job), retryAt: 0 });
    const win = await chrome.windows.create({ url: `${s.hub}/admin/#${JOBS[job].hash}-${s[job].manual ? 'now' : 'auto'}`, focused: false, width: 760, height: 720 });
    await setRun({ job, win: win.id, hub: win.tabs[0].id, page: null, since: null, started: Date.now(), beat: Date.now() });
  } catch (e) { await saveJob(job, { last: { at: Date.now(), ok: false, text: `Couldn’t open a window: ${e.message}` }, retryAt: Date.now() + RETRY }); } finally { starting = false; }
}
/** need: 'page' / 'hub' = the person has to sign in there; the load carries on by itself once they have. */
async function endRun(ok, text, need = null) {
  const r = await getRun(); if (!r) return;
  await setRun(null);
  const j = (await store())[r.job], again = !ok && !need && j.tries < 1;
  await saveJob(r.job, { last: { at: Date.now(), ok, text }, need, manual: ok || (!need && !again) ? false : j.manual, tries: again ? j.tries + 1 : 0, retryAt: again ? Date.now() + RETRY : 0 });
  const s = await store(), trouble = ['ho', 'pp'].some(k => s[k].last && !s[k].last.ok);
  await chrome.action.setBadgeText({ text: trouble ? '!' : '' }); await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' });
  await chrome.windows.remove(r.win).catch(() => {});
  // Asked to sign in once: not again at every load until it's done
  if (!ok && !again && !(need && need === j.need && !j.manual)) chrome.notifications.create(`ffsync-${r.job}`, { type: 'basic', iconUrl: 'icons/128.png', title: need ? 'Please sign in' : JOBS[r.job].failed, message: text });
  if (ok) chrome.notifications.clear(`ffsync-${r.job}`);
  setTimeout(tick, 1500);   // the other load, if it's waiting
}

async function tick() {
  const r = await getRun();
  if (r) {
    if (Date.now() - r.beat > QUIET || Date.now() - r.started > LONGEST) await endRun(false, 'The page stopped answering. What was read is saved.');
    return;
  }
  const s = await store();
  for (const job of ['ho', 'pp']) {
    if (job === 'pp' && !s.ppOn) continue;
    if (s[job].retryAt && Date.now() >= s[job].retryAt) return startRun(job);
    if (!s[job].done) { await saveJob(job, { done: due(s, job) }); continue; }   // just installed: waits for its next time (or Load now)
    if (s[job].done !== due(s, job)) { await saveJob(job, { tries: 0, manual: false }); return startRun(job); }
  }
}
/** Start this load now, or straight after the one that's running. */
const soon = async (job, p = {}) => { await saveJob(job, { ...p, retryAt: 1 }); tick(); };

const beat = async () => { const r = await getRun(); if (r) { r.beat = Date.now(); if (r.beat - (r.kept || 0) > 20000) { r.kept = r.beat; await setRun(r); } } };
async function onHub(m, tab, origin) {
  const r = await getRun(), s = await store();
  if (m.type === 'status') return status();
  if (m.type === 'run') {   // asked for by hand (registers: reads the last club day again when there's nothing new)
    const job = m.job === 'pp' ? 'pp' : 'ho';
    if (r?.job !== job) await soon(job, { tries: 0, manual: true });
    return status();
  }
  if (m.type === 'config') {
    const p = { hub: origin, every: +m.every, start: +m.start };
    if ('pp' in m) p.ppOn = !!m.pp;
    await save(p);
    if (s.every !== p.every || s.start !== p.start) for (const job of ['ho', 'pp']) if (s[job].done) await saveJob(job, { done: due(p, job) });
    if (!r) for (const job of ['ho', 'pp']) if (s[job].need === 'hub') await soon(job, { need: null });
    return status();
  }
  if (!r || tab !== r.hub) return {};
  await beat();
  if (m.type === 'ff-ready' && !r.page) { r.page = -1; r.since = m.since || null; await setRun(r); const t = await chrome.tabs.create({ windowId: r.win, url: JOBS[r.job].url, active: true }); r.page = t.id; await setRun(r); }
  else if (m.type === 'ff-days') chrome.tabs.sendMessage(r.page, m).catch(() => {});
  else if (m.type === 'ff-saved') await endRun(m.ok, m.text);
  else if (m.type === 'ff-error') await endRun(false, m.message);
  else if (m.type === 'ff-noadmin') await endRun(false, HUB_SIGN_IN, 'hub');
  return {};
}
const PASS_ON = ['ff-start', 'ff-day', 'ff-end', 'ff-finished', 'ff-progress', 'ff-ponchopay'];
async function onPage(job, m, tab, win) {
  const r = await getRun(), mine = r?.job === job && (tab === r.page || (r.page === -1 && win === r.win && tab !== r.hub));
  if (m.type === 'hello') return mine ? { go: true, since: r.since } : { signIn: (await store())[job].need === 'page' };
  if (m.type === 'signed-in') { if ((await store())[job].need === 'page' && r?.job !== job) await soon(job, { need: null }); return {}; }
  if (!mine) return {};
  await beat();
  if (m.type === 'sleep') return new Promise(done => setTimeout(() => done({}), Math.min(m.ms, 20000)));
  if (PASS_ON.includes(m.type)) chrome.tabs.sendMessage(r.hub, m).catch(() => {});
  if (m.type === 'ff-failed') await endRun(false, m.message);
  if (m.type === 'ff-signedout') await endRun(false, JOBS[job].signIn, 'page');
  return {};
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tab = sender.tab?.id, m = msg?.m || {};
  const go = msg?.from === 'hub' && tab ? onHub(m, tab, msg.origin) : JOBS[msg?.from] && tab ? onPage(msg.from, m, tab, sender.tab.windowId) : msg?.from === 'popup' ? onHub(m, null, null) : null;
  if (!go) return false;
  go.then(reply, () => reply({})); return true;
});

// Sent to a sign-in page instead: give it a moment (it may sign in by itself), then ask the person
const where = async (id, ok) => { const t = await chrome.tabs.get(id).catch(() => null); return !t || ok(t.url || ''); };
chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (change.status !== 'complete') return;
  const r = await getRun(); if (!r || (id !== r.hub && id !== r.page)) return;
  const hub = id === r.hub, job = JOBS[r.job], ok = u => (hub ? /\/admin\//.test(u) : u.startsWith(job.origin));
  if (await where(id, ok)) return;
  setTimeout(async () => { if (!await where(id, ok) && (await getRun())?.started === r.started) await endRun(false, hub ? HUB_SIGN_IN : job.signIn, hub ? 'hub' : 'page'); }, 12000);
});
chrome.tabs.onRemoved.addListener(async id => { const r = await getRun(); if (r && (id === r.hub || id === r.page)) { await saveJob(r.job, { tries: 1 }); await endRun(false, 'The window was closed before it finished. What was read is saved.'); } });
chrome.notifications.onClicked.addListener(async id => { const s = await store(), job = id.split('-')[1]; if (JOBS[job]) chrome.tabs.create({ url: s[job].need === 'page' ? JOBS[job].open : `${s.hub}/admin/` }); });
const clock = () => chrome.alarms.create('tick', { periodInMinutes: 1 });
chrome.runtime.onInstalled.addListener(clock);
chrome.runtime.onStartup.addListener(clock);
chrome.alarms.onAlarm.addListener(tick);
