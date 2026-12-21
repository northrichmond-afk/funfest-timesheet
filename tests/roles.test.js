import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUse, jobRole, roleLabel } from '../shared/roles.js';

test('roles: Admin and Tester can use everything; others follow the ticks (none saved = everything)', () => {
  const perms = { deputy: ['today', 'hours'], staff: ['today'] };
  assert.equal(canUse({ job_role: 'tester' }, 'children', perms), true);
  assert.equal(canUse({ role: 'admin' }, 'children', perms), true);           // older rows without job_role
  assert.equal(canUse({ job_role: 'deputy' }, 'children', perms), false);
  assert.equal(canUse({ job_role: 'deputy' }, 'hours', perms), true);
  assert.equal(canUse({ job_role: 'manager' }, 'children', perms), true);     // no ticks saved for Manager
  assert.equal(canUse({ job_role: 'staff' }, 'details', undefined), true);
  assert.equal(jobRole({ role: 'staff' }), 'play_worker'); assert.equal(roleLabel('deputy'), 'Deputy Manager');
});

test('roles: Play Leader and Play Worker replace Staff (migration 062)', () => {
  assert.equal(roleLabel('play_leader'), 'Play Leader');
  assert.equal(roleLabel('play_worker'), 'Play Worker');
  assert.equal(jobRole({ job_role: 'staff' }), 'play_worker');   // a row from before the migration
  const old = { staff: ['today'] };                                // ticks saved before the split
  assert.equal(canUse({ job_role: 'play_leader' }, 'children', old), false);
  assert.equal(canUse({ job_role: 'play_worker' }, 'today', old), true);
  assert.equal(canUse({ job_role: 'manager' }, 'children', old), true, 'other roles don’t borrow the old Staff ticks');
  assert.equal(canUse({ job_role: 'play_leader' }, 'children', { play_leader: ['today', 'children'], staff: ['today'] }), true);
});

test('the header strip shows no role or name (only who is signed in, on hover)', async () => {
  const el = { textContent: 'old', title: '' };
  globalThis.document = { getElementById: () => el };
  const { setRoleTitle } = await import('../shared/ui.js');
  setRoleTitle({ name: 'Karuna Mukunthan', email: 'k@example.com', role: 'staff', job_role: 'manager' });
  assert.equal(el.textContent, '');
  assert.equal(el.title, 'Signed in as Karuna Mukunthan (k@example.com)');
  setRoleTitle(null);
  assert.equal(el.title, '');
});

test('roles: admin pages need an explicit tick (unlike staff app tabs)', async () => {
  const { canAdmin } = await import('../shared/roles.js');
  assert.equal(canAdmin({ job_role: 'manager' }, 'payments', undefined), false);
  assert.equal(canAdmin({ job_role: 'manager' }, 'payments', { manager: ['today', 'payments'] }), true);
  assert.equal(canAdmin({ job_role: 'deputy' }, 'invoices', { manager: ['invoices'] }), false);
  assert.equal(canAdmin({ job_role: 'tester' }, 'info', {}), true);
});
