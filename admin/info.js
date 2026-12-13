// Info page: the franchisee's useful links (Setup › Useful links: term dates, WordPress and booking pages …), folded
// until opened. wordpressLinks() makes the WordPress links for Setup's button. External School Emails moved to
// Setup › Email › Templates.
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

export function tabInfo(view) {
  const list = links => `<ul class="infolinks">${links.map(l =>
    `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a> <span class="muted small">↗</span></li>`).join('')}</ul>`;
  // each section starts folded (same look as the Setup page)
  view.innerHTML = `
    <details class="setup-section card" id="infoLinks"><summary><h2 class="setup-h">Useful links</h2></summary><div class="su-body">
      ${orgLinks().length ? list(orgLinks()) : '<p class="muted small">No links yet: add them on <b>Setup › Useful links</b> (term dates, your WordPress and booking pages, and so on).</p>'}
    </div></details>`;
}
