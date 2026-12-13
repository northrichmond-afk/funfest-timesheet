// The WordPress links of each club (admin and booking orders pages), for Setup › Useful links' button.
// (The Info page that showed the links is gone: they are on Setup › Useful links, to click or edit.)
import { ordersPage } from '../shared/clubs.js';

export function wordpressLinks(clubs = []) {
  return clubs.filter(c => c.website).flatMap(c => {
    const base = String(c.website).replace(/\/+$/, ''), name = c.label || c.name;
    return [
      { title: `${name}: WordPress admin`, url: `${base}/wp-admin/` },
      { title: `${name}: booking orders`, url: ordersPage(base) },
    ];
  });
}
