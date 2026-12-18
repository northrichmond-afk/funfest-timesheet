import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Admin › Forms › All forms lists every form, each opening a real page', async () => {
  const src = readFileSync(new URL('../admin/forms.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('export const ALL_FORMS'), src.indexOf('function allFormsPane'));
  const ALL_FORMS = new Function(`${block.replace('export const ALL_FORMS', 'const ALL_FORMS')}; return ALL_FORMS;`)();
  const titles = ALL_FORMS.map(f => f[0]);
  for (const t of ['Accident / incident / near miss form', 'Body map', 'Suitability declaration', 'Application for Employment', 'Reference form', 'Staff details']) assert.ok(titles.includes(t), t);
  const admin = readFileSync(new URL('../admin/admin.js', import.meta.url), 'utf8');
  for (const [, , , [, target]] of ALL_FORMS) {
    if (target === 'suitability') continue;
    const [tab, sub] = target;
    assert.ok(['today', 'staff'].includes(tab), tab);
    if (tab === 'today') assert.match(admin, new RegExp(`\\['${sub}', '`), `Dashboard sub-tab ${sub}`);
    if (tab === 'staff') assert.match(admin, new RegExp(`\\['${sub}', '`), `Employees sub-tab ${sub}`);
  }
});
