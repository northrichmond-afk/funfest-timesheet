import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordpressLinks } from '../admin/info.js';

test('info: WordPress admin and orders links for each club with a website', () => {
  const l = wordpressLinks([{ name: 'North', label: 'North Richmond', website: 'https://fun-fest.co.uk/northrichmond/' }, { name: 'No site' }]);
  assert.deepEqual(l.map(x => x.url), ['https://fun-fest.co.uk/northrichmond/wp-admin/', 'https://fun-fest.co.uk/northrichmond/wp-admin/admin.php?page=wc-orders']);
  assert.match(l[0].title, /North Richmond: WordPress admin/);
});
