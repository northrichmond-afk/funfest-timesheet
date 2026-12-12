import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingItems, onboardingText } from '../admin/clubs.js';

test('onboarding report: lists what a new franchisee still has to do', () => {
  const r = { name: 'Harrow Fun Fest Ltd', owner_email: 'owner@example.com', owner_signed_in: true,
    checks: { companyNo: true, phone: false, address: true, sendFrom: false, clubs: 1, clubsNoInvoice: ['Harrow'], clubsNoVenue: [],
      wpLogin: true, orders: 0, fetchError: null, safeguardingPhone: false, staff: 0, staffSignedIn: 0, ppKey: false, logo: false, rota: 0 } };
  const items = onboardingItems(r);
  const missing = items.filter(i => !i.ok && !i.optional).map(i => i.label);
  assert.deepEqual(missing, ['Business details', 'Invoice details for each club', 'Website orders fetched', 'Safeguarding phone number', 'Staff invited']);
  assert.match(items.find(i => i.label === 'Business details').how, /phone, send-from Gmail/);
  const text = onboardingText(r);
  assert.match(text, /^Still to do for Harrow Fun Fest Ltd:/);
  assert.match(text, /Edit Harrow: premises/);
  assert.match(text, /PonchoPay key \(optional\)/);
});

test('onboarding report: fully set up', () => {
  const r = { name: 'X Ltd', owner_signed_in: true, checks: { companyNo: true, phone: true, address: true, sendFrom: true, clubs: 2, clubsNoInvoice: [], clubsNoVenue: [],
    wpLogin: true, orders: 50, safeguardingPhone: true, staff: 4, staffSignedIn: 3, ppKey: true, logo: true, rota: 10 } };
  assert.equal(onboardingText(r), 'X Ltd is fully set up.');
});
