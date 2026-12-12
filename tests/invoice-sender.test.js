import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceSender } from '../admin/invoice.js';

test('invoices are sent from the club sender, else the business send-from Gmail', () => {
  assert.equal(invoiceSender({ sendFrom: 'club@x.com' }, 'biz@x.com'), 'club@x.com');
  assert.equal(invoiceSender({ sendFrom: '' }, 'biz@x.com'), 'biz@x.com');
  assert.equal(invoiceSender({}, ''), '');
});
