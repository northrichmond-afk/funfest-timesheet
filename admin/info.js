// Info page: the franchisee's useful links (Setup › Useful links: term dates, WordPress and booking pages …) and
// School emails, each section folded until opened. wordpressLinks() makes the WordPress links for Setup's button.
// School emails: contacts kept in the database (table useful_contacts, migrations 029 and 036), never in the code.
import { esc } from '../shared/ui.js';
import { ordersPage } from '../shared/clubs.js';
import { orgLinks } from '../shared/org.js';


export function wordpressLinks(clubs = []) {
  return clubs.filter(c => c.website).flatMap(c => {
    const base = String(c.website).replace(/\/+$/, ''), name = c.label || c.name;
    return [
      { title: `${name}: WordPress admin`, url: `${base}/wp-admin/` },
      { title: `${name}: booking orders`, url: ordersPage(base) },
    ];
  });
}

export function tabInfo(view, dlg) {
  const list = links => `<ul class="infolinks">${links.map(l =>
    `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a> <span class="muted small">↗</span></li>`).join('')}</ul>`;
  // each section starts folded (same look as the Setup page)
  view.innerHTML = `
    <details class="setup-section card" id="infoLinks"><summary><h2 class="setup-h">Useful links</h2></summary><div class="su-body">
      ${orgLinks().length ? list(orgLinks()) : '<p class="muted small">No links yet: add them on <b>Setup › Useful links</b> (term dates, your WordPress and booking pages, and so on).</p>'}
    </div></details>
    <details class="setup-section card" id="infoSchools"><summary><h2 class="setup-h">External School Emails</h2></summary><div class="su-body" id="contacts"><p class="muted">Loading…</p></div></details>`;
  import('./contacts.js').then(m => m.contactsCard(view.querySelector('#contacts'), dlg, { heading: false }));   // loaded here so this file stays testable
}
