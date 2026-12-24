// Refreshing the web page comes back to the same place: the sub-tab, dates, filters, open sections and scroll position
// are written to this browser tab's sessionStorage as the page is left, and read back when it loads. Never search text
// or anything about a child or parent. Signing out, or switching franchisee, forgets it all (forgetView).
const KEY = 'ff-view';
const dayNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());

/** The store itself (separate so it can be tested): storage = sessionStorage-like, day = () => 'YYYY-MM-DD'. */
export function makeKeeper(storage, day = dayNow) {
  const loadedOn = day(), items = new Map();
  let off = false, saved = {};
  try { saved = JSON.parse(storage.getItem(KEY)) || {}; } catch { saved = {}; }
  return {
    /** get() → what to keep (undefined = nothing); set(value) puts it back, straight away if something was kept.
     *  daily: dates. They're only put back on the day they were picked, so a register left open overnight
     *  opens on the new day when refreshed in the morning. */
    remember(name, get, set, { daily = false } = {}) {
      items.set(name, { get, daily });
      const s = saved[name];
      if (!s || (daily && s.day !== day())) return;
      try { set(s.v); } catch { /* an older shape: start as normal */ }
    },
    save() {
      if (off) return;
      for (const [name, { get, daily }] of items) {
        const v = get();
        if (v === undefined || (daily && day() !== loadedOn)) delete saved[name];
        else saved[name] = { v, day: loadedOn };
      }
      try { storage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage off: just not remembered */ }
    },
    forget() { off = true; saved = {}; try { storage.removeItem(KEY); } catch { /* storage off */ } },
    peek: name => saved[name]?.v,
  };
}

const none = { getItem: () => null, setItem() {}, removeItem() {} };
const store = (() => { try { return globalThis.sessionStorage || none; } catch { return none; } })();
const keeper = makeKeeper(store);
export const remember = keeper.remember;
export const forgetView = keeper.forget;
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pagehide', () => keeper.save());

/** Scroll position and the folded sections left open, for the page named by page() ('' until it's known). Pages load
 *  bit by bit, so this keeps trying for a few seconds and stops as soon as the person touches anything. */
export function rememberPlace(page) {
  const was = keeper.peek('place');
  remember('place', () => (page() ? { page: page(), y: Math.round(window.scrollY),
    open: [...document.querySelectorAll('main details[id][open]')].map(d => d.id) } : undefined), () => {});
  if (!was) return;
  try { history.scrollRestoration = 'manual'; } catch { /* old browser */ }
  const todo = new Set(was.open || []), until = Date.now() + 8000;
  const stop = () => { clearInterval(t); for (const e of ['wheel', 'touchstart', 'mousedown', 'keydown']) window.removeEventListener(e, stop, true); };
  const t = setInterval(() => {
    if (Date.now() > until || (page() && page() !== was.page)) return stop();
    if (!page()) return;
    for (const id of [...todo]) { const d = document.getElementById(id); if (d) { d.open = true; todo.delete(id); } }
    if (Math.abs(window.scrollY - was.y) > 2 && document.documentElement.scrollHeight >= was.y + window.innerHeight) window.scrollTo(0, was.y);
  }, 120);
  for (const e of ['wheel', 'touchstart', 'mousedown', 'keydown']) window.addEventListener(e, stop, true);
}
