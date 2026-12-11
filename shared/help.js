// The "? Help" menu at the top right of every page (home, staff app, admin): support email and phone.
// Loaded by each page; it adds itself to the purple top bar.
import { APP_NAME, SUPPORT_EMAIL, SUPPORT_PHONE } from './config.js';

const tel = p => 'tel:+44' + p.replace(/\D/g, '').replace(/^0/, '');

export function helpMenuHTML() {
  const subject = encodeURIComponent(`${APP_NAME}: help`);
  return `<details class="help-menu">
    <summary title="Help and support">? Help</summary>
    <div class="help-pop" role="dialog" aria-label="Help">
      <strong>Need help with ${APP_NAME}?</strong>
      <a href="mailto:${SUPPORT_EMAIL}?subject=${subject}">✉ ${SUPPORT_EMAIL}</a>
      <a href="${tel(SUPPORT_PHONE)}">☎ ${SUPPORT_PHONE}</a>
      <span class="small">Staff: for shifts and pay, ask your club manager first.</span>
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
