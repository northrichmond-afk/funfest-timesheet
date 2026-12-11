// The "? Help" menu at the top right of every page (home, staff app, admin): the signed-in person's own club
// (business name, phone and email from Setup › Business, added by setHelpContact after sign-in) and Fun Fest Hub
// support. Loaded by each page; it adds itself to the purple top bar.
import { APP_NAME, SUPPORT_EMAIL, SUPPORT_PHONE } from './config.js';

const tel = p => 'tel:+44' + String(p).replace(/\D/g, '').replace(/^0/, '');
const escH = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The club block of the Help menu: { name, phone, email } (empty when none is known). */
export function clubContactHTML({ name, phone, email } = {}) {
  if (!phone && !email) return '';
  return `<strong>Your club${name ? `: ${escH(name)}` : ''}</strong>
    ${phone ? `<a href="${tel(phone)}">☎ ${escH(phone)}</a>` : ''}
    ${email ? `<a href="mailto:${escH(email)}">✉ ${escH(email)}</a>` : ''}
    <hr style="border:0;border-top:1px solid #eee;margin:.3rem 0">`;
}
/** Show the signed-in person's club contact in the Help menu (Setup › Business: name, phone, send-from email). */
export function setHelpContact(c, doc = document) {
  const el = doc.querySelector('.help-menu .help-club');
  if (!el) return;
  const html = clubContactHTML(c);
  el.innerHTML = html; el.hidden = !html;
  if (html) { el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '.45rem'; }
}

export function helpMenuHTML() {
  const subject = encodeURIComponent(`${APP_NAME}: help`);
  return `<details class="help-menu">
    <summary title="Help and support">? Help</summary>
    <div class="help-pop" role="dialog" aria-label="Help">
      <div class="help-club" hidden></div>
      <strong>Need help with ${APP_NAME}?</strong>
      <a href="mailto:${SUPPORT_EMAIL}?subject=${subject}">✉ ${SUPPORT_EMAIL}</a>
      <a href="${tel(SUPPORT_PHONE)}">☎ ${SUPPORT_PHONE}</a>
      <span class="small">Staff: for shifts and pay, ask your club first.</span>
    </div>
  </details>`;
}

export function mountHelp(doc = document) {
  const bar = doc.querySelector('.topbar-inner');
  if (!bar || bar.querySelector('.help-menu')) return;
  const right = bar.lastElementChild && bar.lastElementChild !== bar.firstElementChild ? bar.lastElementChild : bar.appendChild(doc.createElement('span'));
  const firstBtn = right.querySelector('button');            // before Status / Sign out, after the signed-in email
  if (firstBtn) firstBtn.insertAdjacentHTML('beforebegin', helpMenuHTML()); else right.insertAdjacentHTML('beforeend', helpMenuHTML());
  const menu = right.querySelector('.help-menu');
  // close when clicking elsewhere or pressing Escape
  doc.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  doc.addEventListener('keydown', e => { if (e.key === 'Escape') menu.open = false; });
}

if (typeof document !== 'undefined') mountHelp();
