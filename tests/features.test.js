import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasFeature, businessHas, featureOn, DEFAULT_FEATURES, FEATURE_KEYS } from '../shared/features.js';

test('a club with no list has every feature; a list limits it', () => {
  assert.equal(hasFeature({ features: null }, 'payments'), true);
  assert.equal(hasFeature({ features: ['rota'] }, 'payments'), false);
  assert.equal(hasFeature({ features: ['rota'] }, 'rota'), true);
});
test('new franchisees start with timesheets, rota, children register and onboarding, not payments', () => {
  for (const k of ['timesheets', 'rota', 'children', 'onboarding']) assert.ok(DEFAULT_FEATURES.includes(k), k);
  for (const k of ['payments', 'invoices', 'pnl']) assert.ok(!DEFAULT_FEATURES.includes(k), k);
  assert.equal(new Set(FEATURE_KEYS).size, FEATURE_KEYS.length);
});
test('business-wide features are on if any club has them; club features follow the club picked', () => {
  const a = { slug: 'a', features: ['rota'] }, b = { slug: 'b', features: ['rota', 'onboarding', 'payments'] };
  assert.equal(businessHas([a, b], 'onboarding'), true);
  assert.equal(featureOn('onboarding', a, [a, b]), true);
  assert.equal(featureOn('payments', a, [a, b]), false);
  assert.equal(featureOn('payments', b, [a, b]), true);
  assert.equal(businessHas([], 'onboarding'), true);
  assert.equal(businessHas([], 'payments'), false);
});
