import { test } from 'node:test';
import assert from 'node:assert/strict';
import { helpMenuHTML } from '../shared/help.js';

test('help menu: support email and phone links', () => {
  const h = helpMenuHTML();
  assert.match(h, /mailto:support@funfesthub\.co\.uk\?subject=/);
  assert.match(h, /href="tel:\+447545331344"/);
  assert.match(h, /07545 331344/);
});

test('help button: just a ? with a name for screen readers', () => {
  const [, attrs, text] = /<summary([^>]*)>(.*?)<\/summary>/.exec(helpMenuHTML());
  assert.equal(text, '?'); assert.match(attrs, /aria-label="Help and support"/);
});
