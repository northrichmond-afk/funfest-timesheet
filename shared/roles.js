// Staff roles and what each can use (Setup › Permissions, orgs.details.permissions; migration 050).
// Admin and Tester have full access, including the admin pages (staff.role = 'admin' in the database).
// The other roles use the staff app; Setup ticks which staff app tabs each can see. Children (QR check-in) is also
// checked by the database (has_staff_permission), the other tabs only ever show the person's own information.
// Play Leader and Play Worker replaced the single Staff role (migration 062).
export const JOB_ROLES = [['play_worker', 'Play Worker'], ['play_leader', 'Play Leader'], ['manager', 'Manager'], ['deputy', 'Deputy Manager'], ['admin', 'Admin'], ['tester', 'Tester']];
export const FULL_ACCESS = ['admin', 'tester'];
export const PERMISSION_ROLES = JOB_ROLES.filter(([k]) => !FULL_ACCESS.includes(k));   // the roles with ticks
export const STAFF_APP_AREAS = [
  ['today', 'Today: clock in and out'],
  ['children', 'Children: QR check-in of children'],
  ['hours', 'My hours'],
  ['details', 'My details'],
  ['forms', 'Forms'],
  ['safety', 'Safety checks and risk assessments: on Today, while on shift'],
];
export const roleLabel = r => (JOB_ROLES.find(([k]) => k === r)?.[1]) || (r === 'admin' ? 'Admin' : 'Play Worker');
/** The person's role: job_role ('staff' from before migration 062 reads as Play Worker), else from the older role field. */
export const jobRole = s => (s?.job_role === 'staff' ? 'play_worker' : s?.job_role) || (s?.role === 'admin' ? 'admin' : 'play_worker');
/** Can this person use a staff app area? Admin / Tester: always. No ticks saved yet for a role: everything. */
export function canUse(s, area, permissions) {
  const r = jobRole(s);
  if (FULL_ACCESS.includes(r)) return true;
  const list = permissions?.[r] ?? (r.startsWith('play_') ? permissions?.staff : undefined);   // ticks saved before the Staff role was split
  return !Array.isArray(list) || list.includes(area);
}

// Admin pages other roles can be given (Setup › Roles and permissions, migration 052). Unlike the staff app tabs,
// these need an explicit tick. Reports shows hours only; everything is limited to the clubs of their venues.
export const ADMIN_AREAS = [
  ['reports', 'Reports (hours only)'],
  ['invoices', 'Invoices'],
  ['payments', 'Payments'],
];
/** Can this person open an admin page? Admin / Tester: all. Others: only if ticked. */
export function canAdmin(s, area, permissions) {
  const r = jobRole(s);
  if (FULL_ACCESS.includes(r) || s?.role === 'admin') return true;
  const list = permissions?.[r] ?? (r.startsWith('play_') ? permissions?.staff : undefined);
  return Array.isArray(list) && list.includes(area);
}
