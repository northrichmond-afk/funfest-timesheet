// The Chrome extension "Fun Fest Hub Register Sync" (extension/) as seen by the admin pages: telling it when the orders
// are loaded (it reads head office's registers half an hour later), and its row on Setup › Connections › Registers.
// Talks only through window messages that the extension's own script on this page passes on; without it nothing shows.
import { esc, toast } from '../shared/ui.js';
import { DEFAULT_SCHEDULE } from '../shared/woosched.js';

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
export async function sendSchedule(sb) {
  if (!await askExtension({ type: 'status' })) return;
  const { data } = await sb.from('recon_settings').select('*').maybeSingle();
  await askExtension({ type: 'config', every: data?.woo_every_hours ?? DEFAULT_SCHEDULE.every, start: data?.woo_start_hour ?? DEFAULT_SCHEDULE.start });
}
const when = t => (t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');
export function autoStatusHtml(s) {
  const last = s.running ? 'Loading now…' : s.last ? `${s.last.ok ? '✅' : '⚠️'} ${when(s.last.at)}: ${s.last.text}` : 'Not run yet.';
  return `<div class="msg ${s.last && !s.last.ok && !s.running ? 'warn' : 'info'} small" style="margin:.6rem 0"><b>Automatic loading is on</b> in this browser. Next: ${esc(when(s.next))}, half an hour after the orders load.
    <div>${esc(last)}</div><button type="button" class="small" id="hoAutoRun" ${s.running ? 'disabled' : ''} style="margin-top:.4rem">Load now</button></div>`;
}
/** Draws the row and keeps it up to date while it's on the page: every few seconds during a load, else every half minute. */
export async function bindAuto(box, { busy = 3000, idle = 30000 } = {}) {
  if (!box) return;
  let shown = '', timer = null, first = true;
  async function draw() {
    clearTimeout(timer);
    const s = await askExtension({ type: 'status' });
    if (!box.isConnected || (!s && first)) return;   // left the page, or no extension in this browser
    first = false; clearTimeout(timer);
    timer = setTimeout(draw, s?.running ? busy : idle);
    const html = s ? autoStatusHtml(s) : shown;
    if (html === shown) return;
    box.innerHTML = shown = html;
    box.querySelector('#hoAutoRun').onclick = async () => {
      await askExtension({ type: 'run' }); toast('Loading the registers in a small window. It closes by itself.', 6000); setTimeout(draw, 1500);
    };
  }
  await draw();
}
