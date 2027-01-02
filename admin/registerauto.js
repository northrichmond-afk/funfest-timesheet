// The Chrome extension "Fun Fest Hub Sync" (extension/) as seen by the admin pages: telling it when the orders are loaded (it
// reads head office's registers half an hour later and PonchoPay 5 minutes after that), and the status and Load now
// button on the Status page and Setup › Connections, for Registers ('ho') and PonchoPay ('pp').
// Talks only through window messages that the extension's own script on this page passes on; without it nothing shows.
import { esc, toast } from '../shared/ui.js';
import { DEFAULT_SCHEDULE } from '../shared/woosched.js';
import { SYNC_VERSION } from '../shared/syncext.js';

/** A source's name as a link that opens its website in a new tab (Status page and Setup › Connections); plain without an address. */
export const siteLink = (name, url) => (url ? `<a class="site-link" href="${esc(url)}" target="_blank" rel="noopener" title="Open ${esc(name)}">${esc(name)} <span aria-hidden="true">↗</span></a>` : esc(name));
/** Ask the extension; null when it isn't installed. */
export function askExtension(m, wait = 2500) {
  return new Promise(done => {
    const id = Math.random().toString(36).slice(2);
    const send = () => window.postMessage({ ffx: 'ask', id, m }, location.origin);
    const on = e => { if (e.source === window && e.data?.ffx === 'answer' && e.data.id === id) end(e.data.m || {}); };
    const again = setInterval(send, 400), stop = setTimeout(() => end(null), wait);
    function end(v) { clearInterval(again); clearTimeout(stop); window.removeEventListener('message', on); done(v); }
    window.addEventListener('message', on); send();
  });
}
/** Setup › Connections: the extension itself, to download, with how to install it. */
export const syncRow = () => `<tr><td><b>Fun Fest Hub Sync</b> (Chrome extension)<div class="small muted">Loads the registers and PonchoPay by itself. Needed on one computer only, with Chrome.</div><div id="syncHas" class="small"></div></td>
    <td class="small">Version ${esc(SYNC_VERSION)}</td>
    <td><div class="actions"><a class="btn" style="text-decoration:none" id="syncGet" href="${esc(new URL('../shared/downloads/fun-fest-hub-sync.zip', import.meta.url).href)}?v=${esc(SYNC_VERSION)}" download="Fun Fest Hub Sync.zip">⬇ Download</a></div></td></tr>
  <tr class="ds-subrow"><td colspan="3"><details class="ds-sub" id="syncHow"><summary><b>How to install it</b> <span class="small muted">about 5 minutes</span></summary>
    <ol class="small" style="margin:.8rem 0 0">
      <li>On the computer that will do the loading, press <b>Download</b> in Chrome.</li>
      <li>Open the downloaded file and take the <b>Fun Fest Hub Sync</b> folder out of it: on Windows, right-click it › <b>Extract All</b>; on a Mac, double-click it. Keep the folder somewhere permanent, such as Documents.</li>
      <li>In Chrome, type <code>chrome://extensions</code> in the address bar <button type="button" class="small" data-copy="chrome://extensions">Copy</button> and turn on <b>Developer mode</b> (top right).</li>
      <li>Press <b>Load unpacked</b> and choose the <b>Fun Fest Hub Sync</b> folder (the one with the file <i>manifest.json</i> in it).</li>
      <li>In the same Chrome, sign in to this Hub, to head office’s Registers and, if you use Payments, to PonchoPay (their names above open them).</li>
      <li>Refresh this page and press <b>Load now</b> next to each.</li></ol>
    <p class="small muted">Don’t move or delete the folder afterwards. <b>Updating:</b> download it again, put the new files in the same folder in place of the old ones, and press the reload arrow on the extension at <code>chrome://extensions</code>.</p></details></td></tr>`;
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** Says whether this browser has it, and when there's a newer one to download (versions before 1.1.2 don't tell theirs). */
export async function bindSync(root) {
  const box = root.querySelector('#syncHas'); if (!box) return;
  const s = await askExtension({ type: 'status' }); if (!box.isConnected || !s) return;
  box.innerHTML = s.version && newer(SYNC_VERSION, s.version) ? `<span class="pill warn">This browser has ${esc(s.version)}: a newer one is ready to download</span>` : '<span class="pill ok">✓ Installed in this browser</span>';
}
/** pp: the business uses Payments, so PonchoPay is loaded too. */
export async function sendSchedule(sb, pp = false) {
  if (!await askExtension({ type: 'status' })) return;
  const { data } = await sb.from('recon_settings').select('*').maybeSingle();
  await askExtension({ type: 'config', every: data?.woo_every_hours ?? DEFAULT_SCHEDULE.every, start: data?.woo_start_hour ?? DEFAULT_SCHEDULE.start, pp });
}
const short = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });   // as the Last updated column
const when = t => (t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');
/** The time of a good load isn't repeated here: it's in the row's Last updated column. */
export function autoStatusHtml(s, job = 'ho') {
  const busy = s.running || s.waiting, last = s.running ? 'Loading now…' : s.waiting ? 'Starts when the other load has finished…' : s.last ? s.last.ok ? `✅ ${s.last.text}` : `⚠️ ${when(s.last.at)}: ${s.last.text}` : 'Not run yet.';
  return `<div class="msg ${s.last && !s.last.ok && !busy ? 'warn' : 'info'} small" style="margin:.6rem 0"><b>Automatic loading is on</b> in this browser. Next: ${esc(when(s.next))}, ${job === 'pp' ? '35 minutes' : 'half an hour'} after the orders load.
    <div>${esc(last)}</div></div>`;
}
const note = html => `<div class="msg info small" style="margin:.6rem 0">${html}</div>`;
const WHAT = { ho: 'the registers', pp: 'PonchoPay' };
/** Draws the status and shows the Load now button (btn), and keeps both up to date while they're on the page: every few
 *  seconds during a load, else every half minute. at: the row's Last updated cell (data-at: the time it
 *  shows, from the database): shows the last good load when that's later, also one that found nothing new.
 *  seen(status): told each time the extension answers (the Status page's green / red). */
export async function bindAuto(box, btn, { job = 'ho', at = null, seen = null, busy = 3000, idle = 30000 } = {}) {
  if (!box || !btn) return;
  let shown = '', timer = null, first = true;
  const put = html => { if (html !== shown) box.innerHTML = shown = html; };
  async function draw() {
    clearTimeout(timer);
    const all = await askExtension({ type: 'status' }), s = all && (job === 'ho' ? all : all.pp);
    if (!box.isConnected) return;   // left the page
    if (!all && first) return put(note(`To load ${WHAT[job]}, use Chrome on the computer that has the <b>Fun Fest Hub Sync</b> extension: <b>Load now</b> shows there. Not installed yet? Download it on Setup › Connections.`));
    if (all && !s) return put(note(`To load ${WHAT[job]} by itself, install the newer <b>Fun Fest Hub Sync</b> extension (1.1.0) in this browser.`));
    first = false; clearTimeout(timer);
    const on = s && s.on !== false, now = s && (s.running || s.waiting);
    timer = setTimeout(draw, now || (s && !on) ? busy : idle);
    if (!s) return;
    btn.hidden = !on; btn.disabled = !!now; seen?.(on ? s : null);
    put(on ? autoStatusHtml(s, job) : '');
    if (at && s.last?.ok && s.last.at > (Date.parse(at.dataset.at) || 0)) { at.dataset.at = new Date(s.last.at).toISOString(); at.textContent = short(s.last.at); at.classList.remove('bad'); }
  }
  btn.onclick = async () => {
    btn.disabled = true;
    await askExtension({ type: 'run', job }); toast(`Loading ${WHAT[job]} in a small window. It closes by itself.`, 6000); setTimeout(draw, 1500);
  };
  await draw();
}
