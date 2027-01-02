// Setup › Connections › ❓ Help: how to make the WordPress password the Hub uses, and how to install the Chrome extension.
import { esc } from '../shared/ui.js';
import { syncLink } from './registerauto.js';

/** base: the picked club's booking website (its profile page is where the password is made). */
export const helpHtml = base => `
  <div style="display:flex;gap:.6rem;align-items:start"><h2 style="margin:0;flex:1">❓ Help with connections</h2><button type="button" data-x aria-label="Close">✕</button></div>
  <details id="chWp" open><summary><b>1. Create a password in WordPress</b></summary>
    <p class="small">The Hub reads your bookings with a password made only for it, called an <b>application password</b>. It isn’t the password you sign in to WordPress with, and making one doesn’t change yours.</p>
    <ol>
      <li>${base ? `Open <a href="${esc(base)}/wp-admin/profile.php" target="_blank" rel="noopener">your WordPress profile page ↗</a> and sign in if it asks.` : 'Add your club on Setup › Business and clubs first. Then open your WordPress admin › <b>Users › Profile</b>.'}</li>
      <li>Under <b>Contact Info</b>, copy the <b>Email</b>. (The <b>Username</b> under <b>Name</b> works too.)</li>
      <li>Further down, find <b>Application Passwords</b>. In <b>New Application Password Name</b>, type <i>Fun Fest Hub</i>.</li>
      <li>Press <b>Add Application Password</b> and copy the password it shows. WordPress shows it only once.</li>
      <li>Back here, open <b>WordPress login and order schedule</b>. Paste the email and the application password into their boxes, and press <b>Save &amp; test</b>.</li></ol>
    <p class="small muted"><b>It doesn’t work?</b> Check you copied the whole password and that the login can see the orders in WordPress. If you’ve lost it, press <b>Revoke</b> next to it in WordPress and make a new one. Don’t send the password to anyone, and don’t use <b>Set New Password</b> on that page: that changes your own.</p></details>
  <details id="chSync"><summary><b>2. Install the Chrome sync extension</b></summary>
    <p class="small"><b>Fun Fest Hub Sync</b> loads the registers and PonchoPay by itself. Install it on one computer that’s usually on.</p>
    <ol>
      <li>On that computer, in Chrome: ${syncLink()}</li>
      <li>Take the <b>Fun Fest Hub Sync</b> folder out of the downloaded file. Windows: right-click the file › <b>Extract All</b>. Mac: double-click it. Keep the folder somewhere permanent, such as Documents.</li>
      <li>In Chrome’s address bar, type <code>chrome://extensions</code> <button type="button" class="small" data-copyit="chrome://extensions">Copy</button> and press Enter. Turn on <b>Developer mode</b> (top right).</li>
      <li>Press <b>Load unpacked</b> and choose the <b>Fun Fest Hub Sync</b> folder (the one with the file <i>manifest.json</i> in it).</li>
      <li>In the same Chrome, sign in to this Hub, to head office’s Registers and, if you use Payments, to PonchoPay.</li>
      <li>Refresh this page and press <b>Load now</b> next to Registers and PonchoPay.</li></ol>
    <p class="small muted">Don’t move or delete the folder afterwards. <b>Updating:</b> download it again, put the new files in the same folder in place of the old ones, and press the reload arrow on the extension at <code>chrome://extensions</code>.</p></details>
  <div class="toolbar"><button type="button" class="primary" data-x>Close</button></div>`;

/** Every [data-connhelp] in root opens the Help, at 'wp' or 'sync'. */
export function bindConnHelp(root, base) {
  root.querySelectorAll('[data-connhelp]').forEach(b => { b.onclick = () => {
    const d = document.createElement('dialog'); d.className = 'wide conn-help'; d.innerHTML = `<div class="stack">${helpHtml(base)}</div>`; document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.querySelectorAll('[data-x]').forEach(x => { x.onclick = () => d.close(); });
    d.querySelector('[data-copyit]').onclick = async e => { try { await navigator.clipboard.writeText(e.target.dataset.copyit); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Select it and copy'; } };
    if (b.dataset.connhelp) { d.querySelector('#chWp').open = b.dataset.connhelp === 'wp'; d.querySelector('#chSync').open = b.dataset.connhelp === 'sync'; }
    d.showModal(); d.scrollTop = 0;
  }; });
}
