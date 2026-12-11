// Info page: handy links for the admin team: the franchisee's own (Setup › Info links) and WordPress links
// from each club's website (Setup › Clubs).
// School emails: contacts kept in the database (table useful_contacts, migrations 029 and 036), never in the code.
import { esc } from '../shared/ui.js';
import { clubsLoaded, ordersPage } from '../shared/clubs.js';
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
  const wp = wordpressLinks(clubsLoaded);
  view.innerHTML = `
    <div class="card">
      <h2>Info</h2>
      ${orgLinks().length ? `<h3>Links</h3>${list(orgLinks())}` : '<p class="muted small">Add your own links (term dates and so on) on <b>Setup › Info links</b>.</p>'}
      <h3>WordPress</h3>
      ${wp.length ? list(wp) : '<p class="muted small">No club websites yet: add them on <b>Setup › Clubs</b>.</p>'}
    </div>
    <div class="card" id="contacts"><h2>School emails</h2><p class="muted">Loading…</p></div>`;
  import('./contacts.js').then(m => m.contactsCard(view.querySelector('#contacts'), dlg));   // loaded here so this file stays testable
}
