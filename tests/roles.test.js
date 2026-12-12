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
  assert.equal(jobRole({ role: 'staff' }), 'staff'); assert.equal(roleLabel('deputy'), 'Deputy Manager');
});
