// Makes the parts of the Chrome extension that come from the app: ho-main.js (the reader, the same code as the Register
// Sync bookmark) and woosched.js. Run `npm run build:extension` after changing shared/dobsync.js or shared/woosched.js
// (tests/extension.test.js fails until it's done). To load or upload it, zip the extension folder.
import { readFileSync, writeFileSync } from 'node:fs';
import { HO_READER } from '../shared/dobsync.js';
const root = new URL('../', import.meta.url);
export const hoMain = () => `// Made by scripts/build-extension.mjs from shared/dobsync.js (HO_READER): don't edit here.
// Reads head office's registers in the tab the extension opened (?ffsync=1), and does nothing anywhere else on the site.
(() => {
  if (!/[?&]ffsync=1/.test(location.search)) return;
  const pending = new Map(); let n = 0, days = null;
  const tell = m => window.postMessage({ ffx: 'to-ext', m }, location.origin);
  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.ffx !== 'to-page') return;
    const m = e.data.m;
    if (m?.type === 'slept') { const f = pending.get(m.id); pending.delete(m.id); f?.(); } else if (m?.type === 'ff-days') days = m.days || [];
  });
  // Chrome slows timers and stops drawing in a window nobody can see (screen off or locked), which is when this runs:
  // pauses are timed by the extension instead, and the page is told to draw anyway
  const S = ms => new Promise(r => { const id = ++n; pending.set(id, r); tell({ type: 'sleep', id, ms }); setTimeout(() => { if (pending.delete(id)) r(); }, ms + 15000); });   // (carries on if the answer is lost)
  const raf = window.requestAnimationFrame.bind(window), frames = new Map();
  const frame = id => { const f = frames.get(id); frames.delete(id); f?.(performance.now()); };
  window.requestAnimationFrame = f => { const id = ++n; frames.set(id, f); if (document.hidden) S(16).then(() => frame(id)); else raf(() => frame(id)); return id; };
  window.cancelAnimationFrame = id => frames.delete(id);
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const id of [...frames.keys()]) S(16).then(() => frame(id)); });
  const bad = () => false;
  ${HO_READER}
  const options = () => Q('ion-select-option', document.querySelector('ion-select') || document.createElement('i'));
  const pick = async name => {
    const s = document.querySelector('ion-select'), o = options().find(x => X(x) === name); if (!o) return false;
    s.value = o.value; s.dispatchEvent(new CustomEvent('ionChange', { detail: { value: o.value }, bubbles: true }));
    const ok = await until(() => loc() === name && document.querySelector('input[type=date]'), 15000); await S(2500); return ok;
  };
  (async () => {
    if (!await until(() => options().length, 90000)) throw Error('Head office’s Registers page didn’t load.');
    await S(500);
    const places = options().map(X).filter(Boolean);
    for (const place of places) {
      if (!await pick(place)) throw Error('Couldn’t choose ' + place + ' on head office’s page.');
      days = null; tell({ type: 'ff-start', location: place, day: day() });
      if (!await until(() => days, 60000)) throw Error('Fun Fest Hub didn’t answer.');
      const list = days;
      for (let i = 0; i < list.length; i++) {
        if (!await go(list[i])) continue;
        if (loc() !== place) throw Error('The location was changed.');
        const children = await read(i + 1, list.length);
        tell({ type: 'ff-day', location: place, day: list[i], children, i: i + 1, n: list.length });
      }
      tell({ type: 'ff-end' });
    }
    tell({ type: 'ff-finished' });
  })().catch(e => tell({ type: 'ff-failed', message: e.message }));
})();
`;
export const woosched = () => `// Copied from shared/woosched.js by scripts/build-extension.mjs: don't edit here.\n${readFileSync(new URL('shared/woosched.js', root), 'utf8')}`;
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').at(-1))) {
  writeFileSync(new URL('extension/ho-main.js', root), hoMain()); writeFileSync(new URL('extension/woosched.js', root), woosched());
  console.log('extension/ho-main.js and extension/woosched.js made');
}
