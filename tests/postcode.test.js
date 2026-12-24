import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ukPostcode, postcodeLatLng } from '../shared/postcode.js';

test('ukPostcode finds the postcode in an address', () => {
  assert.equal(ukPostcode('Kings C of E Primary School, Cumberland Road, Richmond, TW9 3HJ'), 'TW9 3HJ');
  assert.equal(ukPostcode('10 The Green, Heston tw50rl'), 'TW5 0RL');
  assert.equal(ukPostcode('SW1A1AA'), 'SW1A 1AA');
  assert.equal(ukPostcode('no postcode here'), '');
});
test('postcodeLatLng reads postcodes.io', async () => {
  const fake = async () => ({ ok: true, json: async () => ({ result: { latitude: 51.47, longitude: -0.29 } }) });
  assert.deepEqual(await postcodeLatLng('TW9 3HJ', fake), { lat: 51.47, lng: -0.29 });
  assert.equal(await postcodeLatLng('', fake), null);
  assert.equal(await postcodeLatLng('XX1 1XX', async () => ({ ok: false })), null);
});
