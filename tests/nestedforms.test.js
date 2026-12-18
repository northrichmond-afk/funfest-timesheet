import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The recruitment pop-up is itself a <form method="dialog">: a <form> put inside it is dropped by the browser,
// and its button then just closes the pop-up (the emailed-reference bug). Panels drawn inside it must not be forms.
test('no <form> is drawn inside the recruitment pop-up', () => {
  const src = readFileSync(new URL('../admin/recruit.js', import.meta.url), 'utf8');
  assert.equal(/box\.innerHTML\s*=\s*`\s*<form/.test(src), false);
});
