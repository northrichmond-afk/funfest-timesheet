// Staff notifications: what a staff member needs to do about their own critical information.
// Worked out from their own record (staff_profiles + latest suitability declaration), so they
// update themselves and disappear as soon as the information is added.
//
// Each item: { key, level: 'bad' | 'warn' | 'info', text, go: 'details' | 'forms' | null }

import { suitabilityStatus } from './suitability.js';
import { dbsCurrent } from './staffdetails.js';
import { esc } from './ui.js';
import { brand } from './org.js';
import { renderTemplate } from './templates.js';

const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addYears = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + n); return d.toISOString().slice(0, 10); };
const nice = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// active: the suitability declaration is only for Active staff (not Invited or applicants)
export function staffNotifications(p, { lastDeclarationAt = null, today = new Date().toISOString().slice(0, 10), active = true } = {}) {
  const out = [];
  const dbsParts = [];   // every DBS reminder, shown as one combined item
  p = p || {};
  const add = (key, level, text, go = 'details') => out.push({ key, level, text, go });
  const dbs = (key, level, text, go = 'details') => dbsParts.push({ key, level, text, go });

  if (!p.full_name && !p.address && !p.phone) {
    add('details', 'bad', 'Please fill in your details (name, address, phone, DBS) under My details.');
  }
  // DBS reference
  if (!p.dbs_certificate_number && !p.dbs_update_service_number) {
    dbs('dbs', 'bad', 'Add your DBS certificate number, and your DBS Update Service ID if you have one.');
  } else if (p.dbs_update_service && !p.dbs_update_service_number) {
    dbs('dbs_update_id', 'bad', 'You said you’re on the DBS Update Service: please add your Update Service ID.');
  } else if (!p.dbs_update_service_number) {
    dbs('dbs_update_id', 'bad', 'Please join the DBS Update Service at gov.uk/dbs-update-service and add your Update Service ID. If your certificate is too old to add, speak to the office.');
  }
  // Date of birth (needed for DBS checks)
  if (!p.date_of_birth) add('dob', 'warn', 'Add your date of birth: the office needs it to check your DBS.');

  // DBS expired / lapsed
  // A "Current: no new information" Update Service check overrides the expiry dates
  const current = dbsCurrent(p);
  const lapsed = p.dbs_update_service_number && p.dbs_update_renewal_date && p.dbs_update_renewal_date < today
    && !(current && String(p.dbs_status_checked_at || '').slice(0, 10) >= p.dbs_update_renewal_date);
  if (current && !lapsed) { /* expiry dates ignored */ } else if (lapsed) {
    dbs('update_lapsed', 'bad', `Your DBS Update Service subscription ran out on ${nice(p.dbs_update_renewal_date)}. Please renew it at gov.uk/dbs-update-service, then update the renewal date.`);
  } else if (p.dbs_expiry_date && p.dbs_expiry_date < today) {
    dbs('dbs_expired', 'bad', `Your DBS expired on ${nice(p.dbs_expiry_date)}. Please speak to the office about a new DBS check.`, null);
  } else if (!p.dbs_expiry_date && !p.dbs_update_service_number && p.dbs_issue_date && addYears(p.dbs_issue_date, 3) < today) {
    dbs('dbs_old', 'bad', `Your DBS certificate is over 3 years old and isn’t on the Update Service. Please speak to the office about a new DBS check.`, null);
  }
  // Update Service renewal date
  if (p.dbs_update_service_number && !lapsed) {
    if (!p.dbs_update_renewal_date) {
      dbs('renewal_date', p.dbs_renewal_requested_at ? 'warn' : 'info',
        `${p.dbs_renewal_requested_at ? 'The office has asked for' : 'Add'} your DBS Update Service renewal date (it’s in your Update Service account at gov.uk/dbs-update-service).`);
    } else if (p.dbs_update_renewal_date < today) {
      dbs('renewal_date', 'info', 'Please update your DBS Update Service renewal date: the one we have has passed (it’s in your Update Service account at gov.uk/dbs-update-service).');
    } else if (p.dbs_update_renewal_date <= addDays(today, 30)) {
      dbs('renewal_soon', 'warn', `Your DBS Update Service subscription renews on ${nice(p.dbs_update_renewal_date)}. Please make sure it renews, then update the date.`);
    }
  }
  // Result of the office's DBS status check
  if (p.dbs_status === 'NEW_INFO' || p.dbs_status === 'NO_MATCH') {
    dbs('dbs_status', 'bad', 'Please contact the office about your DBS: the latest Update Service check needs following up.', null);
  }
  if (dbsParts.length) {
    const worst = ['bad', 'warn', 'info'].find(l => dbsParts.some(i => i.level === l));
    const item = { key: 'dbs', level: worst, text: dbsParts.map(i => i.text).join(' '),
      go: dbsParts.some(i => i.go === 'details') ? 'details' : null, parts: dbsParts.map(i => i.key) };
    const at = out.findIndex(i => i.key === 'dob');
    at < 0 ? out.push(item) : out.splice(at, 0, item);
  }
  // Annual safeguarding (suitability) declaration: Active staff only, and only while their DBS isn't up to date
  const st = active && dbsParts.length ? suitabilityStatus(lastDeclarationAt, today) : { key: 'not_active' };
  if (st.key === 'never') add('suitability', 'bad', 'Please complete your Safeguarding (suitability) declaration under Forms.', 'forms');
  else if (st.key === 'overdue') add('suitability', 'bad', 'Your annual Safeguarding (suitability) declaration is due: please complete it under Forms.', 'forms');
  else if (st.key === 'soon') add('suitability', 'info', `Your annual Safeguarding declaration is due by ${nice(st.next)}.`, 'forms');

  return out;
}

/** Plain-text list for an email reminder. */
export function notificationsEmail(name, items, appUrl) {
  return renderTemplate('details_reminder', { first_name: String(name || '').split(' ')[0] || 'there', app_link: appUrl,
    items: items.map(i => `- ${i.text}`).join('\n') });
}

/** Notifications card (staff app). */
export function notificationsHTML(items, { buttons = true } = {}) {
  if (!items.length) return '';
  const worst = items.some(i => i.level === 'bad') ? 'bad' : items.some(i => i.level === 'warn') ? 'warn' : 'info';
  const label = { details: 'My details', forms: 'Forms', witness: 'the accident form' };
  return `<div class="card notif notif-${worst}">
    <h2>🔔 ${items.length === 1 ? '1 thing' : `${items.length} things`} to update</h2>
    <ul>${items.map(i => `<li class="lvl-${i.level}">${esc(i.text)}
      ${buttons && i.go ? ` <button type="button" class="small" data-go="${i.go}">Open ${label[i.go]}</button>` : ''}</li>`).join('')}</ul>
  </div>`;
}
