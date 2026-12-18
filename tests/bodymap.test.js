import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyMapSVG, cleanMarks, toggleMark } from '../shared/bodymap.js';

test('body map: marks are kept inside the picture, added and removed by tapping', () => {
  assert.deepEqual(cleanMarks([{ x: 10.4, y: 20.6 }, { x: -1, y: 5 }, { x: 'a', y: 1 }, null]), [{ x: 10, y: 21 }]);
  assert.deepEqual(cleanMarks('nope'), []);
  let m = toggleMark([], 100, 120);
  m = toggleMark(m, 300, 200);
  assert.equal(m.length, 2);
  m = toggleMark(m, 104, 124);   // close to the first dot: removes it
  assert.deepEqual(m, [{ x: 300, y: 200 }]);
});

test('body map: front and back with numbered dots', () => {
  const svg = bodyMapSVG([{ x: 100, y: 120 }, { x: 300, y: 80 }]);
  assert.match(svg, /^<svg/);
  assert.match(svg, />Front</);
  assert.match(svg, />Back</);
  assert.equal((svg.match(/data-mark=/g) || []).length, 2);
  assert.match(svg, /2 areas marked/);
});
